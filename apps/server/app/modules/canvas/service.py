from typing import Literal

from sqlalchemy import Select, select
from sqlalchemy.orm import Session

from app.modules.assets.models import PrivateFile
from app.modules.cases.models import Case
from app.modules.creation.lineage import output_files
from app.modules.creation.models import Creation
from app.modules.creation.results import file_ready, pending_canvas_image, result_rows, result_view
from app.modules.creation.schemas import ReferenceView
from app.modules.creation.service import view
from app.modules.execution.models import Execution
from app.modules.products.models import ProductPhotoBinding
from app.modules.tasks.models import Task, TaskProduct
from app.shared.studio_errors import reject

from .audio import ACTIVE as AUDIO_ACTIVE
from .audio import task_audio
from .models import CanvasLayout, CanvasTextNode, CanvasViewport
from .schemas import CanvasEdge, CanvasNode, CanvasView, LayoutView, TextNodeContent, ViewportView


def layout_view(row: CanvasLayout | None) -> LayoutView:
    return LayoutView.model_validate(row, from_attributes=True) if row else LayoutView()


def query_files(db: Session, tenant: str, ids: set[str]) -> dict[str, PrivateFile]:
    if not ids:
        return {}
    return {
        file.id: file
        for file in db.scalars(
            select(PrivateFile).where(PrivateFile.tenant_id == tenant, PrivateFile.id.in_(ids))
        )
    }


def canvas_drafts(tenant: str, task_id: str) -> Select[Creation]:
    return (
        select(Creation)
        .where(
            Creation.tenant_id == tenant, Creation.task_id == task_id,
            Creation.entry == "canvas", Creation.discarded.is_(False),
        )
        .order_by(Creation.id)
    )


def project(
    db: Session, task: Task, user_id: str, layout: LayoutView,
    node_edits: dict[str, dict[str, str]] | None = None,
) -> CanvasView:
    tenant, task_id = task.tenant_id, task.id
    edits = node_edits or {}
    personal = db.get(CanvasViewport, (tenant, task_id, user_id))
    creations = [view(item) for item in db.scalars(canvas_drafts(tenant, task_id))]
    edges: list[CanvasEdge] = []
    references: dict[str, ReferenceView] = {}
    result_products: dict[str, str] = {}
    for draft in creations:
        for ref in draft.references:
            source_key = f"{ref.kind}:{ref.source_id}"
            references[source_key] = ref
            if ref.kind == "result":
                result_products[ref.source_id] = draft.product_id
            edges.append(
                CanvasEdge(
                    id=ref.id, source=source_key, target=f"creation:{draft.id}", usage=ref.usage,
                )
            )
    explicit = {point.id for point in layout.positions} | references.keys()
    sources = {
        edit["source"] for key, edit in edits.items() if key in explicit and "source" in edit
    }
    resolved = explicit | sources
    outputs = result_rows(
        db, tenant, task_id, newest_first=True, include_approved_versions=set(result_products),
        canvas_local_versions={key[7:] for key in resolved if key.startswith("result:")},
    )
    creation_ids = {draft.id for draft in creations}
    submitted_ids = {owner.id for _, owner, _ in outputs if owner.id in creation_ids}
    without_outputs = creation_ids - submitted_ids
    if without_outputs:
        submitted_ids.update(db.scalars(
            select(Execution.creation_id).where(
                Execution.tenant_id == tenant, Execution.creation_id.in_(without_outputs),
            ).distinct()
        ))
    active_status = {
        output.creation_id: output.status
        for output, owner, _ in outputs
        if owner.task_id == task_id
        and owner.entry == "canvas"
        and output.status in {"queued", "running", "generating", "saving"}
    }
    lookup_only = {key for key in sources - explicit if key.startswith(("upload:", "case:"))}
    case_ids = {key.split(":", 1)[1] for key in resolved if key.startswith("case:")}
    upload_ids = {key.split(":", 1)[1] for key in resolved if key.startswith("upload:")}
    cases = (
        list(db.scalars(select(Case).where(Case.tenant_id == tenant, Case.id.in_(case_ids))))
        if case_ids
        else []
    )
    hidden_files = output_files(db, tenant, upload_ids | {case.file_id for case in cases})
    files = query_files(
        db,
        tenant,
        upload_ids | {case.file_id for case in cases},
    )
    member_ids = set(
        db.scalars(
            select(TaskProduct.product_id).where(
                TaskProduct.tenant_id == tenant,
                TaskProduct.task_id == task_id,
            )
        )
    )
    bindings = (
        {
            binding.file_id: binding.product_id
            for binding in db.scalars(
                select(ProductPhotoBinding).where(
                    ProductPhotoBinding.tenant_id == tenant,
                    ProductPhotoBinding.file_id.in_(upload_ids),
                )
            )
        }
        if upload_ids
        else {}
    )
    nodes = [
        CanvasNode(
            id=f"creation:{draft.id}",
            kind="creation",
            source_id=draft.id,
            label="视频生成" if draft.purpose == "video" else "图片生成",
            media="video" if draft.purpose == "video" else "image",
            product_id=draft.product_id,
            status=active_status.get(draft.id, "draft"),
            submitted=True if draft.id in submitted_ids else None,
        )
        for draft in creations
    ]
    for source_id in sorted(upload_ids):
        file = files.get(source_id)
        product_id = bindings.get(source_id)
        if (
            file is None
            or source_id in hidden_files
            or (product_id is not None and product_id not in member_ids)
        ):
            continue
        media: Literal["image", "video"] = "video" if file.content_type == "video/mp4" else "image"
        ready = file_ready(file, file.version)
        nodes.append(
            CanvasNode(
                id=f"upload:{source_id}",
                kind="upload",
                source_id=source_id,
                label=file.filename,
                media=media,
                product_id=product_id,
                status=file.status,
                file_id=file.id,
                file_version=file.version,
                source_version=file.version,
                width=file.width if ready and media == "image" else None,
                height=file.height if ready and media == "image" else None,
                previewable=ready,
                referenceable=ready and (media == "video" or file.size_bytes <= 10 * 1024 * 1024),
            )
        )
    for case in cases:
        if case.file_id in hidden_files:
            continue
        file = files.get(case.file_id)
        ready = file_ready(file, case.file_version)
        nodes.append(
            CanvasNode.model_validate(
                {
                    "id": f"case:{case.id}",
                    "kind": "case",
                    "source_id": case.id,
                    "label": case.name,
                    "media": case.media,
                    "status": "licensed" if case.usage_scope else "unlicensed",
                    "file_id": case.file_id,
                    "file_version": case.file_version,
                    "source_version": case.version,
                    "width": file.width if file and ready and case.media == "image" else None,
                    "height": file.height if file and ready and case.media == "image" else None,
                    "allowed_purposes": case.usage_purposes,
                    "previewable": ready,
                    "referenceable": ready and bool(case.usage_scope),
                }
            )
        )
    for output, owner, file in outputs:
        node_id = f"result:{output.id}"
        local = owner.task_id == task_id
        if not local:
            ref = references[node_id]
            if (
                owner.product_id != result_products[output.id]
                or output.file_id != ref.file_id
                or output.file_version != ref.file_version
                or output.version != ref.source_version
                or not file_ready(file, ref.file_version)
            ):
                continue
        elif owner.entry != "canvas" and node_id not in explicit:
            if node_id not in sources:
                continue
            lookup_only.add(node_id)
        result = result_view(output, owner, file)
        nodes.append(
            CanvasNode(
                id=node_id,
                kind="result",
                source_id=output.id,
                label=result.label,
                display_name=result.display_name,
                media=result.media,
                product_id=result.product_id,
                source_creation_id=owner.id if local and owner.entry == "canvas" else None,
                status=result.status,
                file_id=result.file_id,
                file_version=result.file_version,
                source_version=result.version,
                width=result.width if result.previewable and result.media == "image" else None,
                height=result.height if result.previewable and result.media == "image" else None,
                execution_id=result.execution_id,
                previewable=result.previewable,
                referenceable=result.referenceable or pending_canvas_image(output, owner, file),
            )
        )
    existing = {node.id for node in nodes}
    for key, ref in references.items():
        if key not in existing:
            nodes.append(
                CanvasNode(
                    id=key,
                    kind=ref.kind,
                    source_id=ref.source_id,
                    label=ref.label,
                    media=ref.media,
                    file_id=ref.file_id,
                    file_version=ref.file_version,
                    source_version=ref.source_version,
                    status="unavailable",
                )
            )
    audio = task_audio(db, tenant, task_id)
    nodes.extend(
        CanvasNode(
            id=f"creation:{node.id}", kind="creation", source_id=node.id, label="音频生成",
            media="audio", product_id=node.product_id, submitted=True if node.runs else None,
            status=next((run.status for run in node.runs if run.status in AUDIO_ACTIVE),
                        node.runs[0].status if node.runs else "draft"),
        )
        for node in audio
    )
    nodes.extend(
        CanvasNode(
            id=f"creation:{node.id}", kind="creation", source_id=node.id, label="生成文本",
            media="text", status="ready" if node.answer else "draft",
            text=TextNodeContent.model_validate(node, from_attributes=True),
        )
        for node in db.scalars(select(CanvasTextNode).where(
            CanvasTextNode.tenant_id == tenant, CanvasTextNode.task_id == task_id,
        ).order_by(CanvasTextNode.id))
    )
    by_id = {node.id: node for node in nodes}
    for point in layout.positions:
        edit = edits.get(point.id, {})
        source = by_id.get(edit.get("source", ""))
        if source and source.media == "image":
            same_file = (
                source.file_id == edit.get("file")
                and str(source.file_version) == edit.get("version")
            )
            nodes.append(source.model_copy(update={
                "id": point.id,
                "kind": "result",
                "source_id": point.id.split(":", 1)[1],
                "source_creation_id": None,
                "execution_id": None,
                "display_name": edit.get("name"),
                "previewable": source.previewable and same_file,
                "referenceable": False,
            }))
    for node in nodes:
        if name := edits.get(node.id, {}).get("name"):
            node.display_name = name
    return CanvasView(
        layout=layout,
        viewport=ViewportView.model_validate(personal, from_attributes=True) if personal else None,
        nodes=[node for node in nodes if node.id not in lookup_only],
        edges=edges,
        creations=creations,
        audio_nodes=audio,
    )


def check_positions(canvas: CanvasView, previous: LayoutView) -> None:
    existing = {point.id for point in previous.positions}
    previously_hidden = {point.id for point in previous.positions if point.hidden}
    referenced = {edge.source for edge in canvas.edges}
    nodes = {node.id: node for node in canvas.nodes if node.status != "unavailable"}
    incoming = [point.id for point in canvas.layout.positions]
    added = set(incoming) - existing
    if added - nodes.keys():
        reject("positions", "canvas_node_unknown")
    for point in canvas.layout.positions:
        node = nodes.get(point.id)
        if not point.hidden or node is None or point.id in previously_hidden:
            continue
        failed_result = (
            node.kind == "result" and node.source_creation_id is not None
            and node.status in {
                "generation_failed", "result_unavailable", "save_failed", "unknown", "failed",
            }
            and node.id not in referenced
        )
        hideable_creation = node.kind == "creation" and (node.submitted or node.media == "text")
        if not (failed_result or hideable_creation):
            reject("positions", "canvas_node_not_hideable")
    for identifier in added:
        node = nodes[identifier]
        if (node.kind == "result" and not identifier.startswith("copy:")
                and node.source_creation_id is None and not node.referenceable):
            reject("positions", "reference_not_ready")


def needs_position_validation(updated: LayoutView, previous: LayoutView) -> bool:
    existing = {point.id: point for point in previous.positions}
    if len({point.id for point in updated.positions}) != len(updated.positions):
        reject("positions", "canvas_node_duplicate")
    return any(
        point.id not in existing or (point.hidden and not existing[point.id].hidden)
        for point in updated.positions
    )
