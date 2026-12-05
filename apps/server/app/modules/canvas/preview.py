from typing import Any, cast

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.assets.models import PrivateFile
from app.modules.cases.models import Case
from app.modules.creation.lineage import output_files
from app.modules.creation.models import Creation
from app.modules.creation.results import file_ready, result_rows
from app.modules.products.models import ProductPhotoBinding
from app.modules.tasks.models import TaskProduct

from .models import CanvasLayout
from .service import canvas_drafts, query_files


def preview_file(
    db: Session, tenant: str, task_id: str, node_id: str,
    file_version: int, source_version: int | None,
) -> tuple[PrivateFile, bool]:
    unavailable = HTTPException(404, "canvas_preview_unavailable")
    layout = db.get(CanvasLayout, (tenant, task_id))
    placed = {point["id"] for point in layout.positions} if layout else set()
    edits = (layout.node_edits or {}) if layout else {}
    copy = edits.get(node_id, {}) if node_id in placed else {}
    source = copy.get("source", node_id)
    placed_source = source in placed or source != node_id
    kind, _, identifier = source.partition(":")
    if kind not in {"case", "upload", "result"} or not identifier:
        raise unavailable

    def reference() -> tuple[str, dict[str, Any]] | None:
        # Placed nodes only need draft reads to prove a cross-task result reference.
        match = None
        query = canvas_drafts(tenant, task_id).with_only_columns(
            Creation.product_id, Creation.references,
        )
        for row in db.execute(query):
            product, references = cast(tuple[str, list[dict[str, Any]]], tuple(row))
            for ref in references:
                if ref["kind"] == kind and ref["source_id"] == identifier:
                    match = product, ref
        return match

    if kind == "result":
        rows = result_rows(
            db, tenant, task_id, version_id=identifier, include_approved_versions={identifier},
        )
        if not rows:
            raise unavailable
        output, owner, file = rows[0]
        if owner.task_id != task_id:
            match = reference()
            if match is None:
                raise unavailable
            product, ref = match
            if (
                owner.product_id != product or output.file_id != ref["file_id"]
                or output.file_version != ref["file_version"]
                or output.version != ref["source_version"]
            ):
                raise unavailable
        elif owner.entry != "canvas" and not placed_source and not reference():
            raise unavailable
        actual_file, actual_source = output.file_version, output.version
        is_image = owner.purpose != "video"
    else:
        if not placed_source and not reference():
            raise unavailable
        if kind == "case":
            case = db.scalar(select(Case).where(Case.tenant_id == tenant, Case.id == identifier))
            if case is None:
                raise unavailable
            file = query_files(db, tenant, {case.file_id}).get(case.file_id)
            actual_file, actual_source = case.file_version, case.version
            is_image = case.media == "image"
        else:
            file = query_files(db, tenant, {identifier}).get(identifier)
            product_id = db.scalar(select(ProductPhotoBinding.product_id).where(
                ProductPhotoBinding.tenant_id == tenant, ProductPhotoBinding.file_id == identifier,
            ))
            if product_id is not None and db.scalar(select(TaskProduct.id).where(
                TaskProduct.tenant_id == tenant, TaskProduct.task_id == task_id,
                TaskProduct.product_id == product_id,
            )) is None:
                raise unavailable
            if file is None:
                raise unavailable
            actual_file = actual_source = file.version
            is_image = file.content_type != "video/mp4"
        if file and output_files(db, tenant, {file.id}):
            raise unavailable

    if (
        file is None or not file_ready(file, file_version) or actual_file != file_version
        or (source_version is not None and actual_source != source_version)
        or (source != node_id and (
            not is_image or copy.get("file") != file.id or copy.get("version") != str(file_version)
        ))
    ):
        raise unavailable
    return file, kind == "result" or source != node_id

