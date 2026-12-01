from collections.abc import Sequence
from datetime import datetime, timedelta

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.creation.models import Creation, CreationOutput
from app.modules.delivery.service import fill_open_position, lock_matching_positions
from app.modules.identity.domain import STUDIO_SLUG, Role
from app.modules.identity.models import Membership, Tenant, User
from app.modules.tasks.models import DeliveryPosition, Task, TaskReview

from .models import Execution, ImageStep
from .sources import verify_sources


def is_studio_supervisor(db: Session, tenant: str, user: str) -> bool:
    return db.scalar(
        select(Membership.user_id)
        .join(User, User.id == Membership.user_id)
        .join(Tenant, Tenant.id == Membership.tenant_id)
        .where(
            Tenant.slug == STUDIO_SLUG,
            Membership.tenant_id == tenant,
            Membership.user_id == user,
            Membership.role == Role.ADMIN,
            Membership.active.is_(True),
            User.active.is_(True),
        )
        .with_for_update()
    ) is not None


def approval_positions(db: Session, job: Execution) -> Sequence[DeliveryPosition] | None:
    if not job.snapshot.get("skip_review", True):
        return None
    studio = db.scalar(
        select(Tenant.id)
        .where(Tenant.id == job.tenant_id, Tenant.slug == STUDIO_SLUG)
        .with_for_update()
    )
    if studio is None or not is_studio_supervisor(db, studio, job.user_id):
        return None
    draft = db.get(Creation, job.creation_id)
    if draft is None or draft.tenant_id != studio:
        return None
    task = db.scalar(
        select(Task.id).where(Task.id == draft.task_id, Task.tenant_id == studio).with_for_update()
    )
    if task is None:
        return None
    try:
        verify_sources(db, studio, job.snapshot)
    except HTTPException as error:
        if error.status_code in (404, 409, 422):
            return None
        raise
    if draft.entry == "batch" and draft.purpose != "video":
        return []
    if db.scalar(
        select(TaskReview.id).where(TaskReview.task_id == task).limit(1).with_for_update()
    ):
        return []
    return lock_matching_positions(db, draft)


def commit_leased_step(
    db: Session, job: Execution, output: CreationOutput, step: ImageStep,
    lease: datetime, cooldown: int,
) -> bool:
    with db.no_autoflush:
        # Match the approval path's task and position lock order before claiming the output.
        positions = approval_positions(db, job) if output.status == "pending_review" else None
        owned = db.scalar(
            select(ImageStep.lease).where(ImageStep.output_id == output.id).with_for_update()
        )
    if owned != lease:
        db.rollback()
        return False
    if positions is None and output.status == "pending_review" and db.scalar(
        select(Tenant.id).where(Tenant.id == job.tenant_id, Tenant.slug == STUDIO_SLUG)
    ):
        output.status = "candidate"
    if positions is not None:
        output.status = "approved"
        step.decision = {
            "decision": "approved",
            "automatic": True,
            "user_id": job.user_id,
            "file_id": output.file_id,
            "file_version": output.file_version,
            "decided_at": datetime.utcnow().isoformat() + "Z",
        }
        db.flush()
        for position in positions:
            fill_open_position(db, position)
    step.lease = datetime.utcnow() + timedelta(seconds=cooldown) if cooldown else None
    db.commit()
    return True
