import re
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field, StringConstraints

from app.modules.assets.routes import Storage, stream_private_file
from app.modules.creation.results import file_ready
from app.modules.identity.domain import Permission
from app.modules.identity.models import new_id
from app.modules.identity.security import (
    ActiveIdentity,
    Database,
    WriteIdentity,
    require_permission,
)
from app.modules.identity.team import record
from app.modules.products.schemas import WriteSchema
from app.modules.tasks.service import get_task
from app.shared.studio_errors import check_version

from .audio_routes import get_node, get_run
from .models import CanvasLayout
from .schemas import CanvasNode, CanvasView, Coordinate, NodeId, NodePosition, Point
from .service import layout_view, project, query_files

router = APIRouter(prefix="/nodes")
OutputId = Annotated[str, StringConstraints(min_length=1, max_length=36)]
NodeName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


class CopyRequest(Point):
    expected_version: int = Field(ge=0)
    output_id: OutputId | None = None
    source_name: NodeName | None = None


class CopyResponse(BaseModel):
    id: str


class NameRequest(WriteSchema):
    expected_version: int = Field(ge=0)
    name: NodeName


def find_node(canvas: CanvasView, node_id: str) -> CanvasNode:
    if any(point.id == node_id and point.hidden for point in canvas.layout.positions):
        raise HTTPException(404, "canvas_node_not_found")
    node = next((node for node in canvas.nodes if node.id == node_id), None)
    if node is None:
        raise HTTPException(404, "canvas_node_not_found")
    return node


def media_node(canvas: CanvasView, node: CanvasNode, output_id: str | None) -> CanvasNode:
    if node.kind == "creation":
        output = find_node(canvas, f"result:{output_id}")
        if output.source_creation_id != node.source_id:
            raise HTTPException(404, "canvas_node_not_found")
        return output
    return node


def edit_layout(
    task_id: str, node_id: str, expected_version: int, identity: WriteIdentity, db: Database,
) -> tuple[CanvasLayout, CanvasView, CanvasNode]:
    require_permission(identity, Permission.CREATE)
    tenant = identity.tenant.id
    task = get_task(db, tenant, task_id, lock=True)
    row = db.get(CanvasLayout, (tenant, task_id), with_for_update=True)
    layout = layout_view(row)
    check_version(layout.version, expected_version)
    canvas = project(db, task, identity.user.id, layout, row.node_edits if row else None)
    node = find_node(canvas, node_id)
    if row is None:
        row = CanvasLayout(tenant_id=tenant, task_id=task_id, version=0, positions=[])
        db.add(row)
    row.version += 1
    return row, canvas, node


def numbered_copy_name(canvas: CanvasView, node: CanvasNode, source_name: str | None) -> str:
    base = node.display_name or source_name or node.label
    if node.id.startswith("copy:"):
        base = re.sub(r"（[1-9][0-9]*）$", "", base) or base
    names = {item.display_name or item.label for item in canvas.nodes}
    index = 1
    while True:
        suffix = f"（{index}）"
        name = f"{base[:120 - len(suffix)]}{suffix}"
        if name not in names:
            return name
        index += 1


@router.post("/{node_id}/copy", status_code=201)
def copy_node(
    task_id: str, node_id: NodeId, data: CopyRequest, identity: WriteIdentity, db: Database,
) -> CopyResponse:
    row, canvas, node = edit_layout(task_id, node_id, data.expected_version, identity, db)
    source = media_node(canvas, node, data.output_id)
    if source.media != "image" or not source.previewable or not source.file_id:
        raise HTTPException(409, "canvas_image_unavailable")
    if len(row.positions) >= 1000:
        raise HTTPException(409, "canvas_layout_full")
    edits = row.node_edits or {}
    original = edits.get(source.id, {}).get("source", source.id)
    key = f"copy:{new_id()}"
    row.node_edits = {
        **edits,
        key: {
            "source": original, "file": source.file_id, "version": str(source.file_version),
            "name": numbered_copy_name(canvas, node, data.source_name),
        },
    }
    row.positions = [*row.positions, NodePosition(id=key, x=data.x, y=data.y).model_dump()]
    record(db, identity, "复制画布节点", key)
    db.commit()
    return CopyResponse(id=key)


@router.patch("/{node_id}", status_code=204)
def rename_node(
    task_id: str, node_id: NodeId, data: NameRequest, identity: WriteIdentity, db: Database,
) -> None:
    row, _, _ = edit_layout(task_id, node_id, data.expected_version, identity, db)
    edits = row.node_edits or {}
    row.node_edits = {**edits, node_id: {**edits.get(node_id, {}), "name": data.name}}
    record(db, identity, "重命名画布节点", node_id)
    db.commit()


@router.delete("/{node_id}", status_code=204)
def remove_node(
    task_id: str, node_id: NodeId, identity: WriteIdentity, db: Database,
    expected_version: Annotated[int, Query(ge=0)], x: Coordinate, y: Coordinate,
) -> None:
    row, _, _ = edit_layout(task_id, node_id, expected_version, identity, db)
    positions = [point for point in row.positions if point["id"] != node_id]
    if node_id.startswith("copy:"):
        edits = dict(row.node_edits or {})
        edits.pop(node_id, None)
        row.node_edits = edits
    else:
        if len(positions) >= 1000:
            raise HTTPException(409, "canvas_layout_full")
        positions.append(NodePosition(id=node_id, x=x, y=y, hidden=True).model_dump())
    row.positions = positions
    record(db, identity, "移除画布节点", node_id)
    db.commit()


@router.get("/{node_id}/download", response_class=Response)
def download_node(
    task_id: str, node_id: NodeId, request: Request,
    identity: ActiveIdentity, db: Database, storage: Storage,
    output_id: OutputId | None = None, run_id: OutputId | None = None,
) -> Response:
    require_permission(identity, Permission.CREATE)
    tenant = identity.tenant.id
    task = get_task(db, tenant, task_id)
    row = db.get(CanvasLayout, (tenant, task_id))
    canvas = project(db, task, identity.user.id, layout_view(row), row.node_edits if row else None)
    node = find_node(canvas, node_id)
    if node.media == "audio" and node.kind == "creation" and run_id:
        run = get_run(db, get_node(db, tenant, task_id, node.source_id), run_id)
        file_id = run.file_id if run.status == "saved" else None
        file = query_files(db, tenant, {file_id}).get(file_id) if file_id else None
        version = file.version if file else None
    else:
        source = media_node(canvas, node, output_id)
        file_id = source.file_id if source.previewable else None
        file = query_files(db, tenant, {file_id}).get(file_id) if file_id else None
        version = source.file_version
    if file is None or not file_ready(file, version):
        raise HTTPException(404, "canvas_media_unavailable")
    return stream_private_file(
        file, request, identity, db, storage,
        permission=Permission.CREATE, audit=("下载画布素材", file.id),
    )
