from collections.abc import Sequence

from fastapi import APIRouter, HTTPException, Request, Response
from sqlalchemy import select

from app.modules.assets.models import PrivateFile
from app.modules.assets.routes import Storage, stream_private_file
from app.modules.creation.results import TaskResult, file_ready, result_view
from app.modules.execution.models import Execution
from app.modules.execution.sources import task_reviewed_source, verify_sources
from app.modules.identity.domain import Permission
from app.modules.identity.models import new_id
from app.modules.identity.security import (
    ActiveIdentity,
    AppSettings,
    Database,
    WriteIdentity,
    require_permission,
)
from app.modules.identity.team import record
from app.modules.products.schemas import ResourceId, WriteSchema
from app.modules.reviews.routes import list_versions, version_for
from app.modules.reviews.submissions import current_review, review_positions
from app.modules.tasks.models import DeliveryPosition
from app.modules.tasks.service import get_task

from .models import Adoption
from .service import has_reservation, lock_adoption, matches_module, matches_spec

router = APIRouter(tags=["公司资产与交付"])


class AdoptInput(WriteSchema):
    version_id: ResourceId
    expected_version_id: ResourceId | None = None


@router.get("/assets")
def assets(
    identity: ActiveIdentity,
    db: Database,
    status: str | None = "approved",
    product_id: str | None = None,
    task_id: str | None = None,
) -> list[TaskResult]:
    require_permission(identity, Permission.VIEW)
    items = list_versions(db, identity.tenant.id, status, product_id, task_id)
    if task_id:
        positions = db.scalars(
            select(DeliveryPosition).where(
                DeliveryPosition.task_id == task_id,
                DeliveryPosition.tenant_id == identity.tenant.id,
            )
        ).all()
        jobs = {
            job.id: job
            for job in db.scalars(
                select(Execution).where(Execution.id.in_({i.execution_id for i in items}))
            )
        }
        for item in items:
            item.matching_positions = matching_positions(
                item, jobs.get(item.execution_id), positions,
            )
    return items


@router.get("/assets/{identifier}")
def asset(identifier: str, identity: ActiveIdentity, db: Database) -> TaskResult:
    require_permission(identity, Permission.VIEW)
    out, draft = version_for(db, identity.tenant.id, identifier)
    item = result_view(out, draft, db.get(PrivateFile, out.file_id) if out.file_id else None)
    if item.media == "video":
        positions = db.scalars(select(DeliveryPosition).where(
            DeliveryPosition.task_id == draft.task_id,
            DeliveryPosition.tenant_id == identity.tenant.id,
            DeliveryPosition.product_id == draft.product_id,
            DeliveryPosition.purpose == "video",
        )).all()
        item.matching_positions = matching_positions(
            item, db.get(Execution, out.execution_id), positions,
        )
    return item


def matching_positions(
    item: TaskResult, job: Execution | None, positions: Sequence[DeliveryPosition],
) -> list[str]:
    return [
        p.id for p in positions
        if p.purpose == item.purpose and p.product_id == item.product_id
        and matches_module(p, job) and matches_spec(p, item, job)
    ]


def position(
    db: Database, tenant: str, identifier: str, *, for_write: bool = False,
) -> DeliveryPosition:
    scope = (
        DeliveryPosition.tenant_id == tenant, DeliveryPosition.id == identifier,
    )
    if for_write:
        task_id = db.scalar(select(DeliveryPosition.task_id).where(*scope))
        if task_id is None:
            raise HTTPException(404, "position_not_found")
        get_task(db, tenant, task_id, lock=True)
    row = db.scalar(select(DeliveryPosition).where(*scope).with_for_update())
    if not row:
        raise HTTPException(404, "position_not_found")
    return row


def deliverable(
    db: Database, pos: DeliveryPosition, identifier: str, *, lock: bool = True,
) -> PrivateFile:
    out, draft = version_for(db, pos.tenant_id, identifier, lock)
    file = db.get(PrivateFile, out.file_id, populate_existing=lock) if out.file_id else None
    job = db.get(Execution, out.execution_id)
    if (
        not file
        or file.tenant_id != pos.tenant_id
        or out.status != "approved"
        or not file_ready(file, out.file_version)
        or not matches_spec(pos, file, job)
        or draft.product_id != pos.product_id
        or draft.purpose != pos.purpose
        or not matches_module(pos, job)
    ):
        raise HTTPException(409, "asset_not_deliverable")
    if job:
        verify_sources(
            db, pos.tenant_id, job.snapshot,
            allow_pending_canvas=task_reviewed_source(db, out.id),
        )
    return file


@router.get("/delivery-positions/{identifier}/adoption")
def adoption(
    identifier: str, identity: ActiveIdentity, db: Database, settings: AppSettings
) -> dict[str, str] | None:
    require_permission(identity, Permission.VIEW)
    position(db, identity.tenant.id, identifier)
    item = db.get(Adoption, identifier)
    if not item:
        return None
    return {
        "version_id": item.output_id,
        "download": f"{settings.api_prefix}/delivery-positions/{identifier}/download/{item.token}",
    }


@router.put("/delivery-positions/{identifier}/adoption")
def adopt(
    identifier: str, data: AdoptInput, identity: WriteIdentity, db: Database, settings: AppSettings
) -> dict[str, str]:
    require_permission(identity, Permission.ADOPT)
    pos = position(db, identity.tenant.id, identifier, for_write=True)
    if identity.shared_studio and current_review(db, pos.tenant_id, pos.task_id, lock=True):
        raise HTTPException(409, "task_review_manages_delivery")
    deliverable(db, pos, data.version_id)
    other = db.scalar(
        select(Adoption).where(Adoption.output_id == data.version_id).with_for_update()
    )
    if other and other.position_id != identifier:
        raise HTTPException(409, "version_already_adopted")
    item = lock_adoption(db, identifier)
    current = item.output_id if item else None
    if "expected_version_id" in data.model_fields_set and data.expected_version_id != current:
        raise HTTPException(409, "delivery_version_changed")
    if item and current != data.version_id and data.expected_version_id is None:
        _, draft = version_for(db, pos.tenant_id, data.version_id)
        if draft.entry == "batch" and draft.purpose != "video":
            raise HTTPException(409, "delivery_replacement_confirmation_required")
    if not item:
        item = Adoption(position_id=identifier, output_id=data.version_id, token=new_id())
        db.add(item)
        record(db, identity, "采用交付版本", f"{pos.task_id} · {identifier} · {data.version_id}")
    elif item.output_id != data.version_id:
        item.output_id, item.token = data.version_id, new_id()
        record(db, identity, "更换交付版本", f"{pos.task_id} · {identifier} · {data.version_id}")
    pos.status = "adopted"
    db.commit()
    return {
        "version_id": item.output_id,
        "download": f"{settings.api_prefix}/delivery-positions/{identifier}/download/{item.token}",
    }


@router.delete("/delivery-positions/{identifier}/adoption", status_code=204)
def withdraw(identifier: str, identity: WriteIdentity, db: Database) -> Response:
    require_permission(identity, Permission.ADOPT)
    pos = position(db, identity.tenant.id, identifier, for_write=True)
    if identity.shared_studio and current_review(db, pos.tenant_id, pos.task_id, lock=True):
        raise HTTPException(409, "task_review_manages_delivery")
    item = lock_adoption(db, identifier)
    if item:
        db.delete(item)
        pos.status = "reserved" if has_reservation(db, pos.id) else "unfilled"
        record(db, identity, "撤销交付采用", f"{pos.task_id} · {identifier} · {item.output_id}")
    db.commit()
    return Response(status_code=204)


@router.get("/delivery-positions/{identifier}/download/{token}", response_class=Response)
def download(
    identifier: str,
    token: str,
    request: Request,
    identity: ActiveIdentity,
    db: Database,
    storage: Storage,
) -> Response:
    require_permission(identity, Permission.DOWNLOAD)
    if identity.shared_studio:
        task_id = db.scalar(select(DeliveryPosition.task_id).where(
            DeliveryPosition.id == identifier, DeliveryPosition.tenant_id == identity.tenant.id,
        ))
        if task_id is None:
            raise HTTPException(404, "position_not_found")
        task = get_task(db, identity.tenant.id, task_id, lock=True, allow_archived=True)
        review = current_review(db, task.tenant_id, task.id, lock=True)
        positions = review_positions(db, task)
        if review and (review.status != "approved" or review.selections.keys() != positions.keys()):
            raise HTTPException(409, "task_review_required")
        for other in positions.values():
            receipt = db.get(Adoption, other.id, populate_existing=True, with_for_update=True)
            if not receipt or (review and review.selections[other.id] != receipt.output_id):
                raise HTTPException(409, "task_review_required")
            deliverable(db, other, receipt.output_id)
    pos = position(db, identity.tenant.id, identifier)
    item = db.get(Adoption, identifier)
    if not item or item.token != token:
        raise HTTPException(409, "adoption_withdrawn")
    file = deliverable(db, pos, item.output_id)
    return stream_private_file(
        file, request, identity, db, storage,
        audit=("下载交付版本", f"{identifier} · {item.output_id}"),
    )
