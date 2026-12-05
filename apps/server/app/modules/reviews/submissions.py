from datetime import datetime

from fastapi import HTTPException
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.modules.assets.models import PrivateFile
from app.modules.creation.models import Creation, CreationOutput
from app.modules.creation.results import file_ready
from app.modules.delivery.models import Adoption
from app.modules.delivery.service import matches_module, matches_spec
from app.modules.execution.models import Execution, ImageStep
from app.modules.execution.sources import task_reviewed_source, verify_sources
from app.modules.identity.models import new_id
from app.modules.identity.service import Identity
from app.modules.identity.team import record
from app.modules.tasks.models import DeliveryPosition, Task, TaskReview


class ReviewSubmission(BaseModel):
    id: str
    task_id: str
    task_name: str
    round: int
    status: str
    selections: dict[str, str]
    item_statuses: dict[str, str]
    submitted_at: datetime


def current_review(
    db: Session, tenant: str, task_id: str, *, lock: bool = False,
) -> TaskReview | None:
    query = (
        select(TaskReview)
        .where(TaskReview.tenant_id == tenant, TaskReview.task_id == task_id)
        .order_by(TaskReview.round.desc())
        .limit(1)
    )
    if lock:
        query = query.with_for_update().execution_options(populate_existing=True)
    return db.scalar(query)


def ensure_review_editable(db: Session, task: Task) -> None:
    review = current_review(db, task.tenant_id, task.id, lock=True)
    if review and review.status == "pending_review":
        raise HTTPException(409, "task_review_pending")


def review_queue(db: Session, tenant: str, task_id: str | None) -> list[ReviewSubmission]:
    latest = select(TaskReview.task_id, func.max(TaskReview.round).label("round")).where(
        TaskReview.tenant_id == tenant,
    )
    if task_id:
        latest = latest.where(TaskReview.task_id == task_id)
    rounds = latest.group_by(TaskReview.task_id).subquery()
    rows = db.execute(
        select(TaskReview, Task.name)
        .join(
            rounds, (rounds.c.task_id == TaskReview.task_id) & (rounds.c.round == TaskReview.round)
        )
        .join(Task, Task.id == TaskReview.task_id)
        .where(TaskReview.tenant_id == tenant, Task.status != "deleted")
        .order_by(TaskReview.submitted_at.desc(), TaskReview.id)
    )
    return [review_view(db, review, name) for review, name in rows]


def review_view(db: Session, review: TaskReview, name: str) -> ReviewSubmission:
    statuses = {
        identifier: status for identifier, status in db.execute(
            select(CreationOutput.id, CreationOutput.status)
            .where(CreationOutput.id.in_(review.selections.values()))
        )
    }
    status = review.status
    if status == "approved":
        current_positions = set(db.scalars(
            select(DeliveryPosition.id).where(DeliveryPosition.task_id == review.task_id)
        ))
        if (
            len(statuses) != len(review.selections)
            or any(s != "approved" for s in statuses.values())
            or current_positions != review.selections.keys()
        ):
            status = "changes_requested"
    return ReviewSubmission(
        id=review.id, task_id=review.task_id, task_name=name, round=review.round,
        status=status, selections=review.selections, item_statuses=statuses,
        submitted_at=review.submitted_at,
    )


def review_positions(db: Session, task: Task) -> dict[str, DeliveryPosition]:
    return {
        pos.id: pos for pos in db.scalars(
            select(DeliveryPosition)
            .where(
                DeliveryPosition.tenant_id == task.tenant_id, DeliveryPosition.task_id == task.id,
            )
            .order_by(DeliveryPosition.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    }


def validate_selection(
    db: Session, task: Task, pos: DeliveryPosition, output_id: str, allowed: tuple[str, ...],
) -> CreationOutput:
    row = db.execute(
        select(CreationOutput, Creation)
        .join(Creation)
        .where(
            Creation.tenant_id == task.tenant_id,
            CreationOutput.id == output_id,
            CreationOutput.deleted_at.is_(None),
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    ).first()
    if row is None:
        raise HTTPException(409, "task_review_invalid_selection")
    output, draft = row
    file = db.get(PrivateFile, output.file_id, populate_existing=True) if output.file_id else None
    job = db.get(Execution, output.execution_id)
    adopted = db.scalar(
        select(Adoption).where(Adoption.output_id == output_id)
        .with_for_update().execution_options(populate_existing=True)
    )
    same_position = adopted is not None and adopted.position_id == pos.id
    if (
        output.status not in allowed
        or (draft.task_id != task.id and not same_position)
        or (adopted is not None and not same_position)
        or draft.product_id != pos.product_id or draft.purpose != pos.purpose
        or not file or file.tenant_id != task.tenant_id or not file_ready(file, output.file_version)
        or (file.content_type == "video/mp4") != (pos.purpose == "video")
        or not matches_module(pos, job) or not matches_spec(pos, file, job)
    ):
        raise HTTPException(409, "task_review_invalid_selection")
    if output.status == "candidate":
        step = db.get(ImageStep, output.id)
        if not job or not step or step.decision:
            raise HTTPException(409, "task_review_invalid_selection")
    if job:
        verify_sources(
            db, task.tenant_id, job.snapshot,
            allow_pending_canvas=(
                output.status == "candidate" or task_reviewed_source(db, output.id)
            ),
        )
    return output


def finish_review(db: Session, identity: Identity, task: Task, review: TaskReview) -> None:
    db.flush()
    states = db.scalars(
        select(CreationOutput.status).where(CreationOutput.id.in_(review.selections.values()))
        .with_for_update()
    ).all()
    if "pending_review" in states:
        return
    positions = review_positions(db, task)
    if (
        len(states) != len(review.selections) or any(status != "approved" for status in states)
        or positions.keys() != review.selections.keys()
    ):
        review.status = "changes_requested"
        return
    try:
        for position_id, output_id in review.selections.items():
            validate_selection(db, task, positions[position_id], output_id, ("approved",))
    except HTTPException as error:
        if error.status_code not in (404, 409, 422):
            raise
        review.status = "changes_requested"
        return
    for position_id, output_id in review.selections.items():
        adoption = db.get(Adoption, position_id, populate_existing=True, with_for_update=True)
        if adoption is None:
            db.add(Adoption(position_id=position_id, output_id=output_id, token=new_id()))
        elif adoption.output_id != output_id:
            adoption.output_id, adoption.token = output_id, new_id()
        positions[position_id].status = "adopted"
    review.status = "approved"
    record(db, identity, "整套通过", f"{task.id} · {review.id}")
