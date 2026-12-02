from collections.abc import Sequence
from typing import Annotated, Literal, cast
from uuid import UUID, uuid5

from fastapi import APIRouter, HTTPException, Query, Request, Response
from pydantic import BaseModel, StringConstraints
from sqlalchemy import Select, func, or_, select
from sqlalchemy.orm import Session

from app.modules.assets.models import PrivateFile
from app.modules.assets.preview import image_preview
from app.modules.assets.routes import Storage, stream_private_file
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
from app.modules.tasks.service import get_task

from .models import Creation, CreationOutput

router = APIRouter(prefix="/tasks/{task_id}/results", tags=["任务产出"])
_ASSET_NAMESPACE = UUID("0b2805de-4e9a-4df7-9ffe-e572b7f31eb4")
IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp"}


class ResultProgress(BaseModel):
    index: int
    error: str | None = None
    result_size: str | None = None
    can_cancel: bool
    can_retry: bool


class TaskResult(BaseModel):
    category_label: str | None = None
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


def file_ready(file: PrivateFile | None, version: int | None) -> bool:
    return bool(
        file
        and file.status == "ready"
        and file.object_key
        and file.version == version
        and file.content_type in IMAGE_TYPES | {"video/mp4"}
    )


def pending_canvas_image(
    output: CreationOutput, owner: Creation, file: PrivateFile | None
) -> bool:
    return (
        owner.entry == "canvas"
        and owner.purpose != "video"
        and output.status in ("candidate", "pending_review")
        and file is not None
        and file.tenant_id == owner.tenant_id
        and file.content_type in IMAGE_TYPES
        and file.size_bytes <= 10 * 1024 * 1024
        and file_ready(file, output.file_version)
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
) -> Sequence[tuple[CreationOutput, Creation, PrivateFile | None]]:
    scope = Creation.task_id == task_id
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
    if newest_first:
        query = query.outerjoin(
            Execution,
            (Execution.id == CreationOutput.execution_id) & (Execution.tenant_id == tenant),
        ).order_by(Execution.created_at.desc())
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


def _scoped_results(
    db: Session, identity: Identity, task_id: str, scope: Literal["mine", "team"],
    version_ids: list[str] | None,
) -> list[TaskResult]:
    tenant = identity.tenant.id
    # Archived legacy results can still be attributed through their stored file.
    submitter = func.coalesce(Execution.user_id, PrivateFile.created_by)
    query = (
        _result_query(tenant)
        .add_columns(User.email, Execution.user_id, ImageStep)
        .outerjoin(
            Execution,
            (Execution.id == CreationOutput.execution_id)
            & (Execution.tenant_id == tenant)
            & (Execution.creation_id == Creation.id),
        )
        .outerjoin(User, User.id == submitter)
        .outerjoin(
            ImageStep, (ImageStep.output_id == CreationOutput.id)
            & (ImageStep.execution_id == Execution.id),
        )
        .where(
            Creation.task_id == task_id,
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
    # SQLAlchemy does not preserve the tuple type across add_columns.
    typed_query = cast(Select[
        CreationOutput, Creation, PrivateFile | None, str | None, str | None, ImageStep | None
    ], query)
    for output, owner, file, name, user_id, step in db.execute(typed_query):
        result = result_view(output, owner, file)
        result.submitter_name = name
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
) -> list[TaskResult]:
    require_permission(identity, Permission.VIEW)
    tenant = identity.tenant.id
    task = get_task(db, tenant, task_id)
    if scope is not None:
        response.headers["Cache-Control"] = "no-store"
        return _scoped_results(db, identity, task_id, scope, version_id)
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
