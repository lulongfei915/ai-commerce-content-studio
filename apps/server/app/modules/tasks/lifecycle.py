from collections.abc import Sequence
from typing import Literal

from fastapi import HTTPException
from sqlalchemy import Select, select, union
from sqlalchemy.orm import Session

from app.modules.creation.models import Creation, CreationOutput
from app.modules.delivery.models import Adoption
from app.modules.execution.models import Execution
from app.modules.identity.domain import Permission
from app.modules.identity.models import CompanyRecord
from app.modules.identity.service import Identity
from app.modules.identity.team import record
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


def can_delete(task: Task, identity: Identity) -> bool:
    return Permission.MANAGE in identity.grants or (
        Permission.CREATE in identity.grants
        and (task.owner_id or task.created_by) == identity.user.id
    )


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
        elif can_delete(task, identity):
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
    ))) if admin else set()
    for task in active:
        if task.id not in submitted:
            availability[task.id] = ("delete", None) if task.status == "draft" else (
                None, "task_not_draft",
            )
        elif admin:
            availability[task.id] = ("blocked" if task.id in unfinished else "archive", None)
        else:
            availability[task.id] = (None, "task_has_history")
    return availability


def change_lifecycle(
    db: Session, identity: Identity, task_id: str, data: TaskLifecycleChange,
) -> None:
    task = get_task(db, identity.tenant.id, task_id, lock=True, allow_archived=True)
    permitted = can_delete(task, identity) if data.action == "delete" else (
        Permission.MANAGE in identity.grants
    )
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
            task.status = "archived"
            label = "归档任务"
    task.version += 1
    record(db, identity, label, f"{task.id} · {task.name}")
    db.commit()
