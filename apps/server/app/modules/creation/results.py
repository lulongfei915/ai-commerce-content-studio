from collections.abc import Sequence
from datetime import datetime, timedelta
from typing import Annotated, Literal, cast
from uuid import UUID, uuid5

from fastapi import APIRouter, HTTPException, Query, Request, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import ColumnElement, Select, func, or_, select
from sqlalchemy.engine import Row
from sqlalchemy.orm import Session

from app.modules.assets.models import PrivateFile
from app.modules.assets.preview import image_preview
from app.modules.assets.routes import Storage, stream_private_file
from app.modules.delivery.models import Adoption
from app.modules.execution.access import can_control_execution
from app.modules.execution.models import Execution, ImageStep
from app.modules.identity.domain import Permission
from app.modules.identity.models import User
from app.modules.identity.security import (
    ActiveIdentity,
    Database,
    WriteIdentity,
    require_permission,
)
from app.modules.identity.service import Identity
from app.modules.identity.team import record
from app.modules.products.schemas import ResourceId
from app.modules.tasks.models import TaskReview
from app.modules.tasks.service import get_task

from .models import Creation, CreationOutput
from .result_archive import ArchiveFile, result_archive

router = APIRouter(prefix="/tasks/{task_id}/results", tags=["任务产出"])
_ASSET_NAMESPACE = UUID("0b2805de-4e9a-4df7-9ffe-e572b7f31eb4")
IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp"}
UNDO_WINDOW = timedelta(seconds=30)
REMOVABLE_STATUSES = {
    "candidate", "pending_selection", "pending_review", "approved", "rejected", "revoked",
    "generation_failed", "result_unavailable", "save_failed", "cancelled",
}
ResultRemoval = Literal["allowed", "under_review", "adopted"]


class ResultProgress(BaseModel):
    index: int
    error: str | None = None
    result_size: str | None = None
    can_cancel: bool
    can_retry: bool


class TaskResult(BaseModel):
    category_label: str | None = None
    product_name: str | None = None
    task_name: str | None = None
    scene: str | None = None
    matching_positions: list[str] | None = None
    width: int | None = None
    height: int | None = None
    duration: float | None = None
    sku: str = ""
    task_id: str
    purpose: str
    asset_id: str
    version_id: str
    version: int
    creation_id: str
    execution_id: str
    created_by: str | None = None
    product_id: str
    label: str
    media: Literal["image", "video"]
    status: str
    file_id: str | None
    file_version: int | None
    previewable: bool
    referenceable: bool
    submitter_name: str | None = None
    progress: ResultProgress | None = None
    display_name: str | None = None
    node_list_editable: bool | None = None
    removal: ResultRemoval | None = None
    downloadable: bool | None = None


def file_ready(file: PrivateFile | None, version: int | None) -> bool:
    return bool(
        file
        and file.status == "ready"
        and file.object_key
        and file.version == version
        and file.content_type in IMAGE_TYPES | {"video/mp4"}
    )


def _original_downloadable(
    output: CreationOutput, owner: Creation, file: PrivateFile | None,
) -> bool:
    if file is None:
        return False
    supported_media = (
        owner.entry == "batch" and file.content_type == "video/mp4"
        if owner.purpose == "video"
        else file.content_type in IMAGE_TYPES
    )
    return (
        supported_media
        and output.status in ("candidate", "pending_review", "approved", "rejected")
        and file.width is not None
        and file.height is not None
        and file_ready(file, output.file_version)
    )


def _result_execution(tenant: str) -> ColumnElement[bool]:
    return (
        (Execution.id == CreationOutput.execution_id)
        & (Execution.tenant_id == tenant)
        & (Execution.creation_id == Creation.id)
    )


def quick_history_image(
    output: CreationOutput, owner: Creation, file: PrivateFile | None
) -> bool:
    return (
        owner.purpose != "video"
        and output.status in ("candidate", "pending_review", "approved")
        and file is not None
        and file.tenant_id == owner.tenant_id
        and file.content_type in IMAGE_TYPES
        and file.size_bytes <= 10 * 1024 * 1024
        and file_ready(file, output.file_version)
    )


def pending_canvas_image(
    output: CreationOutput, owner: Creation, file: PrivateFile | None
) -> bool:
    return (
        owner.entry == "canvas"
        and output.status in ("candidate", "pending_review")
        and quick_history_image(output, owner, file)
    )


def _result_query(tenant: str) -> Select[CreationOutput, Creation, PrivateFile]:
    return (
        select(CreationOutput, Creation, PrivateFile)
        .join(Creation, Creation.id == CreationOutput.creation_id)
        .outerjoin(
            PrivateFile,
            (PrivateFile.id == CreationOutput.file_id) & (PrivateFile.tenant_id == tenant),
        )
        .where(Creation.tenant_id == tenant)
    )


def result_rows(
    db: Session, tenant: str, task_id: str, *,
    version_id: str | None = None, version_ids: list[str] | None = None,
    newest_first: bool = False,
    include_approved_versions: set[str] | None = None,
    product_id: str | None = None,
    canvas_local_versions: set[str] | None = None,
) -> Sequence[tuple[CreationOutput, Creation, PrivateFile | None]]:
    scope = Creation.task_id == task_id
    if canvas_local_versions is not None:
        scope = scope & or_(
            Creation.entry == "canvas", CreationOutput.id.in_(canvas_local_versions),
        )
    if include_approved_versions:
        scope = or_(
            scope,
            (CreationOutput.status == "approved")
            & CreationOutput.id.in_(include_approved_versions),
        )
    query = _result_query(tenant).where(scope)
    if version_id is not None:
        query = query.where(CreationOutput.id == version_id)
    if version_ids is not None:
        query = query.where(CreationOutput.id.in_(version_ids))
    if product_id is not None:
        query = query.where(Creation.product_id == product_id)
    if newest_first:
        query = query.outerjoin(
            Execution,
            (Execution.id == CreationOutput.execution_id) & (Execution.tenant_id == tenant),
        ).order_by(Execution.created_at.desc())
    query = query.where(CreationOutput.deleted_at.is_(None))
    return [
        (output, owner, file)
        for output, owner, file in db.execute(
            query.order_by(CreationOutput.output_index, CreationOutput.version, CreationOutput.id)
        )
    ]


def asset_id_for(output: CreationOutput) -> str:
    return output.asset_id or str(
        uuid5(_ASSET_NAMESPACE, f"{output.creation_id}/{output.execution_id}/{output.output_index}")
    )


def result_view(output: CreationOutput, owner: Creation, file: PrivateFile | None) -> TaskResult:
    ready = file_ready(file, output.file_version)
    return TaskResult(
        width=file.width if file else None,
        height=file.height if file else None,
        duration=file.duration_seconds if file else None,
        task_id=owner.task_id,
        purpose=owner.purpose,
        asset_id=asset_id_for(output),
        version_id=output.id,
        version=output.version,
        creation_id=owner.id,
        execution_id=output.execution_id,
        created_by=file.created_by if file is not None else None,
        product_id=owner.product_id,
        label=file.filename if file is not None else f"结果 {output.output_index + 1}",
        display_name=output.display_name,
        media="video" if owner.purpose == "video" else "image",
        status=output.status,
        file_id=file.id if file is not None else None,
        file_version=output.file_version,
        previewable=ready,
        referenceable=(
            ready
            and output.status == "approved"
            and file is not None
            and (file.content_type == "video/mp4" or file.size_bytes <= 10 * 1024 * 1024)
        ),
    )


def _under_review(
    db: Session, tenant: str, task_id: str, *, lock: bool = False,
) -> set[str]:
    query = select(TaskReview.selections).where(
        TaskReview.tenant_id == tenant,
        TaskReview.task_id == task_id,
        TaskReview.status == "pending_review",
    )
    if lock:
        query = query.with_for_update()
    return {identifier for selections in db.scalars(query) for identifier in selections.values()}


def _removal(
    output: CreationOutput, adopted: bool, under_review: set[str],
) -> ResultRemoval | None:
    if output.status not in REMOVABLE_STATUSES:
        return None
    if adopted:
        return "adopted"
    if output.id in under_review:
        return "under_review"
    return "allowed"


def _scoped_results(
    db: Session, identity: Identity, task_id: str, scope: Literal["mine", "team"],
    version_ids: list[str] | None, editable: bool,
) -> list[TaskResult]:
    tenant = identity.tenant.id
    submitter = func.coalesce(Execution.user_id, PrivateFile.created_by)
    query = (
        _result_query(tenant)
        .add_columns(User.email, submitter, ImageStep, Adoption.output_id)
        .outerjoin(Execution, _result_execution(tenant))
        .outerjoin(User, User.id == submitter)
        .outerjoin(
            ImageStep, (ImageStep.output_id == CreationOutput.id)
            & (ImageStep.execution_id == Execution.id),
        )
        .outerjoin(Adoption, Adoption.output_id == CreationOutput.id)
        .where(
            Creation.task_id == task_id,
            CreationOutput.deleted_at.is_(None),
            or_(PrivateFile.id.is_not(None), ImageStep.output_id.is_not(None)),
        )
        .order_by(
            Execution.created_at.desc(), Execution.id,
            CreationOutput.output_index, CreationOutput.id,
        )
    )
    if scope == "mine":
        query = query.where(submitter == identity.user.id)
    if version_ids is not None:
        query = query.where(CreationOutput.id.in_(version_ids))

    rows = []
    cancel_shown: set[str] = set()
    can_remove = editable and Permission.CREATE in identity.grants
    under_review = _under_review(db, tenant, task_id) if can_remove else set()
    # SQLAlchemy does not preserve the tuple type across add_columns.
    typed_query = cast(Select[
        CreationOutput, Creation, PrivateFile | None, str | None, str | None,
        ImageStep | None, str | None,
    ], query)
    for output, owner, file, name, user_id, step, adoption in db.execute(typed_query):
        result = result_view(output, owner, file)
        result.submitter_name = name
        result.downloadable = (
            Permission.DOWNLOAD in identity.grants
            and user_id == identity.user.id
            and _original_downloadable(output, owner, file)
        )
        if can_remove and user_id == identity.user.id:
            result.removal = _removal(output, adoption is not None, under_review)
        if file is None and step is not None and user_id is not None:
            can_control = can_control_execution(identity, user_id)
            can_cancel = (
                can_control and output.status == "queued"
                and output.execution_id not in cancel_shown
            )
            if can_cancel:
                cancel_shown.add(output.execution_id)
            can_retry = can_control and (
                output.status == "save_failed"
                or (output.status == "generation_failed" and (
                    result.media != "video" or (not step.provider_id and step.actual_cents == 0)
                ))
            )
            result.progress = ResultProgress(
                index=output.output_index, error=step.error, result_size=step.result_size,
                can_cancel=can_cancel, can_retry=can_retry,
            )
        rows.append(result)
    return rows


@router.get("")
def list_task_results(
    task_id: str, identity: ActiveIdentity, db: Database,
    response: Response,
    version_id: Annotated[list[ResourceId] | None, Query(max_length=100)] = None,
    scope: Literal["mine", "team"] | None = None,
    node_list: bool = False,
    history_product: ResourceId | None = None,
    history_creation: ResourceId | None = None,
) -> list[TaskResult]:
    require_permission(identity, Permission.VIEW)
    tenant = identity.tenant.id
    task = get_task(db, tenant, task_id)
    if history_creation is not None:
        from .lineage import references_creation, result_reference_status_allowed
        from .service import get_creation

        draft = get_creation(db, tenant, history_creation, user=identity.user.id)
        if draft.task_id != task_id or draft.entry != "canvas":
            raise HTTPException(404, "creation_not_found")
        response.headers["Cache-Control"] = "no-store"
        target = {"entry": draft.entry, "task_id": task_id, "product_id": draft.product_id}
        allowed_sources: dict[str, bool] = {}
        history = []
        for output, owner, file in result_rows(
            db, tenant, task_id, version_ids=version_id, newest_first=True,
            product_id=draft.product_id,
        ):
            if not quick_history_image(output, owner, file) or not result_reference_status_allowed(
                output, owner, file, target,
            ):
                continue
            if owner.id not in allowed_sources:
                allowed_sources[owner.id] = not references_creation(db, tenant, owner.id, draft.id)
            if allowed_sources[owner.id]:
                history.append(result_view(output, owner, file))
        return history
    if history_product is not None:
        response.headers["Cache-Control"] = "no-store"
        return [
            result_view(output, owner, file)
            for output, owner, file in result_rows(
                db, tenant, task_id, version_ids=version_id, newest_first=True,
                product_id=history_product,
            )
            if quick_history_image(output, owner, file)
        ]
    if scope is not None:
        response.headers["Cache-Control"] = "no-store"
        return _scoped_results(db, identity, task_id, scope, version_id, task.status != "archived")
    rows = result_rows(db, tenant, task_id, version_ids=version_id, newest_first=node_list)
    if node_list:
        response.headers["Cache-Control"] = "no-store"
    results = []
    for output, owner, file in rows:
        if file is None or (node_list and output.node_list_hidden):
            continue
        result = result_view(output, owner, file)
        if node_list and task.status != "archived":
            result.node_list_editable = can_control_execution(identity, file.created_by)
        results.append(result)
    return results


def _owned_result(
    task_id: str, version_id: str, identity: Identity, db: Session,
) -> CreationOutput:
    require_permission(identity, Permission.CREATE)
    tenant = identity.tenant.id
    get_task(db, tenant, task_id, lock=True)
    query = cast(Select[CreationOutput, Creation, PrivateFile | None, str | None], (
        _result_query(tenant)
        .add_columns(Execution.user_id)
        .outerjoin(Execution, _result_execution(tenant))
        .where(Creation.task_id == task_id, CreationOutput.id == version_id)
        .with_for_update(of=CreationOutput)
        .execution_options(populate_existing=True)
    ))
    row = db.execute(query).first()
    if row is None:
        raise HTTPException(404, "result_not_found")
    output, _, file, submitter = row
    if (submitter or (file.created_by if file else None)) != identity.user.id:
        raise HTTPException(403, "permission_denied")
    return output


@router.delete("/{version_id}", status_code=204)
def delete_task_result(
    task_id: str, version_id: str, identity: WriteIdentity, db: Database,
) -> Response:
    output = _owned_result(task_id, version_id, identity, db)
    if output.deleted_at is None:
        adopted = db.scalar(
            select(Adoption.output_id).where(Adoption.output_id == version_id).with_for_update()
        )
        review = _under_review(db, identity.tenant.id, task_id, lock=True)
        removal = _removal(output, adopted is not None, review)
        if removal != "allowed":
            raise HTTPException(409, {
                "adopted": "result_adopted",
                "under_review": "result_under_review",
            }.get(removal or "", "result_delete_unavailable"))
        output.deleted_at = datetime.utcnow()
        record(db, identity, "删除创作结果", version_id)
    db.commit()
    return Response(status_code=204)


@router.post("/{version_id}/restore", status_code=204)
def restore_task_result(
    task_id: str, version_id: str, identity: WriteIdentity, db: Database,
) -> Response:
    output = _owned_result(task_id, version_id, identity, db)
    if output.deleted_at is not None:
        if datetime.utcnow() - output.deleted_at >= UNDO_WINDOW:
            raise HTTPException(409, "result_restore_expired")
        output.deleted_at = None
        record(db, identity, "撤销删除创作结果", version_id)
    db.commit()
    return Response(status_code=204)


class ResultName(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


def editable_node_result(
    db: Session, identity: Identity, task_id: str, version_id: str,
) -> tuple[CreationOutput, Creation, PrivateFile]:
    require_permission(identity, Permission.CREATE)
    tenant = identity.tenant.id
    get_task(db, tenant, task_id, lock=True)
    rows = result_rows(db, tenant, task_id, version_id=version_id)
    if not rows:
        raise HTTPException(404, "result_not_found")
    output, owner, file = rows[0]
    if file is None or output.node_list_hidden:
        raise HTTPException(404, "result_not_found")
    if not can_control_execution(identity, file.created_by):
        raise HTTPException(403, "permission_denied")
    return output, owner, file


@router.patch("/{version_id}/node-list")
def rename_node_result(
    task_id: str, version_id: str, data: ResultName, identity: WriteIdentity, db: Database,
) -> TaskResult:
    output, owner, file = editable_node_result(db, identity, task_id, version_id)
    output.display_name = data.name
    record(db, identity, "重命名节点列表作品", version_id)
    db.commit()
    result = result_view(output, owner, file)
    result.node_list_editable = True
    return result


@router.delete("/{version_id}/node-list", status_code=204)
def remove_node_result(
    task_id: str, version_id: str, identity: WriteIdentity, db: Database,
) -> Response:
    output, _, _ = editable_node_result(db, identity, task_id, version_id)
    output.node_list_hidden = True
    record(db, identity, "从节点列表移除作品", version_id)
    db.commit()
    return Response(status_code=204)


@router.get("/{version_id}/preview", response_class=Response)
def preview_task_result(
    task_id: str,
    version_id: str,
    file_version: int,
    request: Request,
    identity: ActiveIdentity,
    db: Database,
    storage: Storage,
    source_version: int | None = None,
    detailed: bool = False,
) -> Response:
    require_permission(identity, Permission.VIEW)
    tenant = identity.tenant.id
    get_task(db, tenant, task_id)
    rows = result_rows(db, tenant, task_id, version_id=version_id)
    if not rows:
        raise HTTPException(404, "result_preview_unavailable")
    output, _, file = rows[0]
    if (
        not file_ready(file, output.file_version)
        or file is None
        or file.object_key is None
        or output.file_version != file_version
        or (source_version is not None and output.version != source_version)
    ):
        raise HTTPException(404, "result_preview_unavailable")
    if file.content_type == "video/mp4":
        return stream_private_file(file, request, identity, db, storage, inline=True)
    key = file.object_key
    db.rollback()
    return image_preview(storage, key, max_bytes=20 * 1024 * 1024, edge=2048 if detailed else 384)


DownloadRow = Row[CreationOutput, Creation, PrivateFile | None, str | None]


class ResultDownloadItem(BaseModel):
    version_id: ResourceId
    file_version: Annotated[int, Field(gt=0)]
    source_version: Annotated[int, Field(gt=0)]


class ResultBatchDownload(BaseModel):
    items: Annotated[list[ResultDownloadItem], Field(min_length=1, max_length=500)]


def _download_query(
    tenant: str, task_id: str,
) -> Select[CreationOutput, Creation, PrivateFile | None, str | None]:
    submitter = func.coalesce(Execution.user_id, PrivateFile.created_by)
    return cast(Select[CreationOutput, Creation, PrivateFile | None, str | None], (
        _result_query(tenant)
        .add_columns(submitter)
        .outerjoin(Execution, _result_execution(tenant))
        .where(
            Creation.task_id == task_id,
            CreationOutput.deleted_at.is_(None),
        )
    ))


def _original_file(
    row: DownloadRow | None, user: str, file_version: int, source_version: int,
) -> PrivateFile:
    if row is None:
        raise HTTPException(404, "result_download_unavailable")
    output, owner, file, user_id = row
    if user_id != user:
        raise HTTPException(403, "permission_denied")
    if (
        file is None
        or output.file_version != file_version
        or output.version != source_version
        or not _original_downloadable(output, owner, file)
    ):
        raise HTTPException(404, "result_download_unavailable")
    return file


@router.post(
    "/batch-download", response_class=StreamingResponse,
    responses={200: {"content": {"application/zip": {"schema": {
        "type": "string", "format": "binary",
    }}}}},
)
def download_task_results(
    task_id: str,
    data: ResultBatchDownload,
    identity: WriteIdentity,
    db: Database,
    storage: Storage,
) -> StreamingResponse:
    require_permission(identity, Permission.DOWNLOAD)
    tenant = identity.tenant.id
    get_task(db, tenant, task_id)
    ids = {item.version_id for item in data.items}
    if len(ids) != len(data.items):
        raise HTTPException(422, "result_batch_duplicates")
    query = _download_query(tenant, task_id).where(CreationOutput.id.in_(ids))
    rows = {row[0].id: row for row in db.execute(query)}
    files = []
    for item in data.items:
        try:
            file = _original_file(
                rows.get(item.version_id), identity.user.id, item.file_version, item.source_version,
            )
        except HTTPException as exc:
            raise HTTPException(exc.status_code, {
                "code": exc.detail, "item_id": item.version_id,
            }) from exc
        assert file.object_key is not None
        files.append(ArchiveFile(
            item.version_id, file.object_key, file.filename, file.content_type, file.size_bytes,
        ))
    db.rollback()
    return result_archive(files, storage)


@router.get("/{version_id}/download", response_class=Response)
def download_task_result(
    task_id: str,
    version_id: str,
    file_version: int,
    source_version: int,
    request: Request,
    identity: ActiveIdentity,
    db: Database,
    storage: Storage,
) -> Response:
    require_permission(identity, Permission.DOWNLOAD)
    tenant = identity.tenant.id
    get_task(db, tenant, task_id)
    query = _download_query(tenant, task_id).where(CreationOutput.id == version_id)
    file = _original_file(db.execute(query).first(), identity.user.id, file_version, source_version)
    return stream_private_file(file, request, identity, db, storage)
