from typing import Any

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.modules.assets.models import PrivateFile
from app.modules.cases.service import licensed_case_file
from app.modules.creation.lineage import result_reference_status_allowed
from app.modules.creation.models import Creation, CreationOutput
from app.modules.products.service import get_product

from .models import Execution, ImageStep


def task_reviewed_source(db: Session, output_id: str) -> bool:
    step = db.get(ImageStep, output_id)
    return bool(step and step.decision and step.decision.get("task_review_id"))


def verify_sources(
    db: Session, tenant: str, snapshot: dict[str, Any], *, allow_pending_canvas: bool = False
) -> None:
    pending = [(snapshot, allow_pending_canvas)]
    visited: set[str] = set()
    while pending:
        snap, allow_internal = pending.pop()
        product = get_product(db, tenant, snap["draft"]["product_id"])
        if product.fact_version != snap["product_fact_version"]:
            raise HTTPException(409, "source_review_required")
        for photo in snap["product_photos"]:
            media = db.get(PrivateFile, photo["file_id"])
            if not media or (media.tenant_id, media.status, media.version) != (
                tenant,
                "ready",
                photo["version"],
            ):
                raise HTTPException(409, "source_review_required")
        for ref in snap["references"]:
            file = db.get(PrivateFile, ref["file_id"])
            if not file or (file.tenant_id, file.status, file.version) != (
                tenant,
                "ready",
                ref["file_version"],
            ):
                raise HTTPException(409, "source_review_required")
            if ref["kind"] == "case":
                case, media = licensed_case_file(
                    db,
                    tenant,
                    ref["source_id"],
                    product.category,
                    snap["draft"]["purpose"],
                    "references",
                )
                if case.version != ref["source_version"] or media.id != file.id:
                    raise HTTPException(409, "source_review_required")
            if ref["kind"] == "result":
                output = db.get(CreationOutput, ref["source_id"])
                source = db.get(Creation, output.creation_id) if output else None
                target = snap["draft"] if allow_internal else {}
                if (
                    not output
                    or not source
                    or source.tenant_id != tenant
                    or source.product_id != product.id
                    or (output.version, output.file_id, output.file_version)
                    != (ref["source_version"], file.id, file.version)
                    or not result_reference_status_allowed(output, source, file, target)
                ):
                    raise HTTPException(409, "source_review_required")
                if output.id not in visited:
                    visited.add(output.id)
                    parent = db.get(Execution, output.execution_id)
                    if parent:
                        pending.append((
                            parent.snapshot, allow_internal or task_reviewed_source(db, output.id),
                        ))
