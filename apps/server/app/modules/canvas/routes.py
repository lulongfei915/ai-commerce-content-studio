from typing import Any, cast

from fastapi import APIRouter, HTTPException, Query, Request, Response
from sqlalchemy import select, update
from sqlalchemy.engine import CursorResult
from sqlalchemy.exc import IntegrityError

from app.modules.assets.preview import image_preview
from app.modules.assets.routes import Storage, stream_private_file
from app.modules.creation.batch_domain import submitted
from app.modules.creation.models import CreationOutput
from app.modules.creation.service import get_creation
from app.modules.identity.domain import Permission
from app.modules.identity.security import (
    ActiveIdentity,
    Database,
    WriteIdentity,
    require_permission,
)
from app.modules.tasks.service import get_task
from app.shared.studio_errors import check_version

from .audio_routes import router as audio_router
from .models import CanvasLayout, CanvasViewport
from .node_routes import router as node_router
from .preview import preview_file
from .schemas import CanvasView, LayoutEdit, LayoutView, ViewportEdit, ViewportView
from .service import check_positions, layout_view, needs_position_validation, project
from .text_routes import router as text_router

router = APIRouter(prefix="/tasks/{task_id}/canvas", tags=["画布"])
router.include_router(audio_router)
router.include_router(node_router)
router.include_router(text_router)


@router.get("")
def get_canvas(task_id: str, identity: ActiveIdentity, db: Database) -> CanvasView:
    require_permission(identity, Permission.VIEW)
    tenant = identity.tenant.id
    task = get_task(db, tenant, task_id)
    row = db.get(CanvasLayout, (tenant, task_id))
    return project(db, task, identity.user.id, layout_view(row), row.node_edits if row else None)


@router.delete("/creations/{creation_id}", status_code=204)
def discard_canvas_creation(
    task_id: str, creation_id: str, identity: WriteIdentity, db: Database,
    expected_version: int = Query(ge=1),
) -> None:
    require_permission(identity, Permission.CREATE)
    tenant = identity.tenant.id
    get_task(db, tenant, task_id, lock=True)
    draft = get_creation(db, tenant, creation_id, user=identity.user.id)
    if draft.task_id != task_id or draft.entry != "canvas":
        raise HTTPException(404, "creation_not_found")
    draft = get_creation(db, tenant, creation_id, user=identity.user.id, lock=True)
    check_version(draft.version, expected_version)
    if submitted(db, draft) or db.scalar(
        select(CreationOutput.id).where(CreationOutput.creation_id == draft.id).limit(1)
    ) is not None:
        raise HTTPException(409, "canvas_creation_has_executions")
    draft.discarded = True
    draft.version += 1
    draft.slot = f"discarded-{draft.id[:25]}"
    db.commit()


@router.put("/layout")
def put_layout(task_id: str, data: LayoutEdit, identity: WriteIdentity, db: Database) -> LayoutView:
    require_permission(identity, Permission.CREATE)
    tenant = identity.tenant.id
    task = get_task(db, tenant, task_id, lock=True)
    row = db.get(CanvasLayout, (tenant, task_id), with_for_update=True)
    version = row.version if row else 0
    check_version(version, data.expected_version)
    updated = LayoutView(version=version + 1, positions=data.positions)
    edits = row.node_edits if row else None
    previous = layout_view(row)
    if needs_position_validation(updated, previous):
        check_positions(project(db, task, identity.user.id, updated, edits), previous)
    if row is None:
        row = CanvasLayout(tenant_id=tenant, task_id=task_id)
        db.add(row)
    row.positions = [point.model_dump() for point in data.positions]
    if edits:
        kept = {point.id for point in data.positions}
        row.node_edits = {
            key: edit for key, edit in edits.items() if "source" not in edit or key in kept
        }
    row.version = updated.version
    db.commit()
    return updated


@router.put("/viewport")
def put_viewport(
    task_id: str, data: ViewportEdit, identity: WriteIdentity, db: Database
) -> ViewportView:
    require_permission(identity, Permission.VIEW)
    tenant, user = identity.tenant.id, identity.user.id
    get_task(db, tenant, task_id, lock="shared")
    key = (tenant, task_id, user)
    version = data.expected_version + 1
    values = data.model_dump(exclude={"expected_version"})
    if data.expected_version == 0:
        try:
            with db.begin_nested():
                db.add(CanvasViewport(
                    tenant_id=tenant, task_id=task_id, user_id=user, version=version, **values,
                ))
        except IntegrityError:
            existing = db.get(
                CanvasViewport, key, with_for_update={"read": True}, populate_existing=True,
            )
            if existing is None:
                raise
            check_version(existing.version, 0)
    else:
        saved = cast(CursorResult[Any], db.execute(update(CanvasViewport).where(
            CanvasViewport.tenant_id == tenant, CanvasViewport.task_id == task_id,
            CanvasViewport.user_id == user, CanvasViewport.version == data.expected_version,
        ).values(**values, version=version)))
        if not saved.rowcount:
            existing = db.get(CanvasViewport, key, with_for_update=True, populate_existing=True)
            check_version(existing.version if existing else 0, data.expected_version)
    db.commit()
    return ViewportView(x=data.x, y=data.y, zoom=data.zoom, version=version)


@router.get("/preview/{node_id}", response_class=Response)
def preview(
    task_id: str,
    node_id: str,
    file_version: int,
    request: Request,
    identity: ActiveIdentity,
    db: Database,
    storage: Storage,
    source_version: int | None = None,
    detailed: bool = False,
    original: bool = False,
) -> Response:
    require_permission(identity, Permission.VIEW)
    tenant = identity.tenant.id
    get_task(db, tenant, task_id)
    file, is_result = preview_file(db, tenant, task_id, node_id, file_version, source_version)
    if file.object_key is None:
        raise HTTPException(404, "canvas_preview_unavailable")
    if file.content_type == "video/mp4":
        return stream_private_file(file, request, identity, db, storage, inline=True)
    if (
        original and not is_result and node_id.startswith("upload:")
        and Permission.CREATE in identity.grants
        and file.width is not None and file.height is not None
    ):
        # Match the existing permission for downloading a canvas asset.
        return stream_private_file(
            file, request, identity, db, storage, inline=True, permission=Permission.CREATE,
        )
    key = file.object_key
    revision = tenant, file.id, file.version
    db.rollback()
    if is_result:
        return image_preview(
            storage, key, max_bytes=20 * 1024 * 1024, edge=2048 if detailed else 384,
            revision=revision,
        )
    return image_preview(storage, key, revision=revision)
