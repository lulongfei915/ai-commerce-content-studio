from collections.abc import Sequence
from typing import Literal

from fastapi import HTTPException
from sqlalchemy import Select, select, union
from sqlalchemy.orm import Session

from app.modules.creation.models import Creation, CreationOutput
from app.modules.delivery.models import Adoption
from app.modules.delivery.routes import deliverable
from app.modules.execution.models import Execution
from app.modules.identity.domain import Permission
from app.modules.identity.models import CompanyRecord
from app.modules.identity.service import Identity
from app.modules.identity.team import record
from app.modules.reviews.submissions import current_review
from app.shared.studio_errors import check_version

from .models import DeliveryPosition, Task, TaskReview
from .schemas import TaskLifecycleAction, TaskLifecycleChange, TaskLifecycleReason
from .service import get_task

UNFINISHED = ("queued", "generating", "saving", "pending_review", "unknown")
DELIVERY_ACTIONS = ("采用交付版本", "更换交付版本", "撤销交付采用", "清单调整移除采用")
AvailableAction = TaskLifecycleAction | Literal["blocked"] | None
LifecycleAvailability = tuple[AvailableAction, TaskLifecycleReason | None]


def activity(
    tenant: str, ids: Sequence[str],
) -> tuple[Select[str], Select[str], Select[str]]:
    creations = select(Creation.task_id).where(
        Creation.tenant_id == tenant, Creation.task_id.in_(ids),
    )
    executions = creations.join(Execution, Execution.creation_id == Creation.id).where(
        Execution.tenant_id == tenant,
    )
    outputs = creations.join(CreationOutput, CreationOutput.creation_id == Creation.id)
    deliveries = (
        select(DeliveryPosition.task_id)
        .join(Adoption, Adoption.position_id == DeliveryPosition.id)
        .where(DeliveryPosition.tenant_id == tenant, DeliveryPosition.task_id.in_(ids))
    )
    return executions, outputs, deliveries


def delivery_history(tenant: str, ids: Sequence[str]) -> tuple[Select[str], Select[str]]:
    records = (CompanyRecord.tenant_id == tenant, CompanyRecord.action.in_(DELIVERY_ACTIONS))
    by_task = (
        select(Task.id)
        .join(CompanyRecord, CompanyRecord.detail.startswith(Task.id + " · "))
        .where(Task.tenant_id == tenant, Task.id.in_(ids), *records)
    )
    # Older adoption records identify the position rather than the task.
    by_position = (
        select(DeliveryPosition.task_id)
        .join(CompanyRecord, CompanyRecord.detail.startswith(DeliveryPosition.id + " · "))
        .where(DeliveryPosition.tenant_id == tenant, DeliveryPosition.task_id.in_(ids), *records)
    )
    return by_task, by_position


def review_history(tenant: str, ids: Sequence[str]) -> Select[str]:
    return select(TaskReview.task_id).where(
        TaskReview.tenant_id == tenant, TaskReview.task_id.in_(ids),
    )


def can_manage_task(task: Task, identity: Identity) -> bool:
    return Permission.MANAGE in identity.grants or (
        Permission.CREATE in identity.grants
        and (task.owner_id or task.created_by) == identity.user.id
    )


def completed_deliveries(
    db: Session, identity: Identity, ids: set[str], *, lock: bool = False,
) -> set[str]:
    if not ids:
        return set()
    tenant = identity.tenant.id
    query = (
        select(DeliveryPosition, Adoption.output_id)
        .outerjoin(Adoption, Adoption.position_id == DeliveryPosition.id)
        .where(DeliveryPosition.tenant_id == tenant, DeliveryPosition.task_id.in_(ids))
        .order_by(DeliveryPosition.task_id, DeliveryPosition.id)
    )
    if lock:
        query = query.with_for_update().execution_options(populate_existing=True)
    positions: dict[str, list[tuple[DeliveryPosition, str | None]]] = {}
    for position, output_id in db.execute(query):
        positions.setdefault(position.task_id, []).append((position, output_id))

    completed = set()
    for task_id, rows in positions.items():
        if any(output_id is None for _, output_id in rows):
            continue
        review = (
            current_review(db, tenant, task_id, lock=lock) if identity.shared_studio else None
        )
        if review and (
            review.status != "approved"
            or review.selections != {position.id: output_id for position, output_id in rows}
        ):
            continue
        try:
            for position, output_id in rows:
                assert output_id is not None
                deliverable(db, position, output_id, lock=lock)
        except HTTPException as error:
            if error.status_code not in (404, 409, 422):
                raise
        else:
            completed.add(task_id)
    return completed


def lifecycle_availability(
    db: Session, identity: Identity, tasks: list[Task],
) -> dict[str, LifecycleAvailability]:
    availability: dict[str, LifecycleAvailability] = {}
    admin = Permission.MANAGE in identity.grants
    active = []
    for task in tasks:
        if task.status == "archived":
            availability[task.id] = ("restore", None) if admin else (
                None, "restore_requires_supervisor",
            )
        elif can_manage_task(task, identity):
            active.append(task)
        else:
            availability[task.id] = (None, "not_task_owner")
    if not active:
        return availability

    tenant = identity.tenant.id
    ids = [task.id for task in active]
    executions, outputs, deliveries = activity(tenant, ids)
    reviews = review_history(tenant, ids)
    submitted = set(db.scalars(union(executions, outputs, deliveries, reviews)))
    remaining = [task_id for task_id in ids if task_id not in submitted]
    if remaining:
        submitted.update(db.scalars(union(*delivery_history(tenant, remaining))))
    unfinished_outputs = outputs.where(
        CreationOutput.status.in_(UNFINISHED), CreationOutput.deleted_at.is_(None),
    )
    unfinished = set(db.scalars(union(
        unfinished_outputs, reviews.where(TaskReview.status == "pending_review"),
    )))
    completed = set() if admin else completed_deliveries(db, identity, submitted - unfinished)
    for task in active:
        if task.id in unfinished:
            availability[task.id] = ("blocked", None)
        elif task.id not in submitted:
            availability[task.id] = ("delete", None) if task.status == "draft" else (
                None, "task_not_draft",
            )
        elif admin or task.id in completed:
            availability[task.id] = ("archive", None)
        else:
            availability[task.id] = (None, "task_delivery_incomplete")
    return availability


def change_lifecycle(
    db: Session, identity: Identity, task_id: str, data: TaskLifecycleChange,
) -> None:
    task = get_task(db, identity.tenant.id, task_id, lock=True, allow_archived=True)
    admin = Permission.MANAGE in identity.grants
    permitted = admin if data.action == "restore" else can_manage_task(task, identity)
    if not permitted:
        raise HTTPException(403, "permission_denied")
    check_version(task.version, data.expected_version)

    if data.action == "restore":
        if task.status != "archived":
            raise HTTPException(409, "task_not_archived")
        task.status = "draft"
        label = "恢复任务"
    else:
        if task.status == "archived":
            raise HTTPException(409, "task_archived")
        tenant = identity.tenant.id
        ids = [task.id]
        executions, outputs, deliveries = activity(tenant, ids)
        reviews = review_history(tenant, ids)
        # Locking reads see submissions and output transitions committed while waiting on the task.
        def present(query: Select[str]) -> bool:
            return db.scalar(query.limit(1).with_for_update()) is not None

        if present(outputs.where(
            CreationOutput.status.in_(UNFINISHED), CreationOutput.deleted_at.is_(None),
        )) or present(reviews.where(TaskReview.status == "pending_review")):
            raise HTTPException(409, "task_work_in_progress")
        history = (executions, outputs, deliveries, reviews, *delivery_history(tenant, ids))
        submitted = any(present(query) for query in history)
        if data.action == "delete":
            if submitted or task.status != "draft":
                raise HTTPException(409, "task_has_history")
            task.status = "deleted"
            label = "删除任务草稿"
        else:
            if not submitted:
                raise HTTPException(409, "task_has_no_history")
            if not admin and task.id not in completed_deliveries(
                db, identity, {task.id}, lock=True,
            ):
                raise HTTPException(409, "task_delivery_incomplete")
            task.status = "archived"
            label = "归档任务"
    task.version += 1
    record(db, identity, label, f"{task.id} · {task.name}")
    db.commit()
