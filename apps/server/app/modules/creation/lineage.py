from collections.abc import Mapping

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.assets.models import PrivateFile
from app.shared.studio_errors import reject

from .models import Creation, CreationOutput
from .results import pending_canvas_image, quick_history_image


def output_files(db: Session, tenant: str, file_ids: set[str]) -> set[str]:
    if not file_ids:
        return set()
    return {
        file_id
        for file_id in db.scalars(
            select(CreationOutput.file_id)
            .join(Creation, Creation.id == CreationOutput.creation_id)
            .where(Creation.tenant_id == tenant, CreationOutput.file_id.in_(file_ids))
        )
        if file_id is not None
    }


def is_quick_history_source(
    output: CreationOutput, source: Creation, file: PrivateFile | None, target: Mapping[str, object]
) -> bool:
    return (
        target.get("entry") == "quick"
        and target.get("task_id") == source.task_id
        and target.get("product_id") == source.product_id
        and quick_history_image(output, source, file)
    )


def result_reference_status_allowed(
    output: CreationOutput, source: Creation, file: PrivateFile | None, target: Mapping[str, object]
) -> bool:
    if output.status == "approved" or is_quick_history_source(output, source, file, target):
        return True
    if target.get("task_id") != source.task_id or target.get("product_id") != source.product_id:
        return False
    if target.get("entry") == "batch":
        return quick_history_image(output, source, file)
    return target.get("entry") == "canvas" and pending_canvas_image(output, source, file)


def references_creation(
    db: Session, tenant: str, source: str, target: str, *, lock: bool = False,
) -> bool:
    pending = [source]
    visited: set[str] = set()
    while pending:
        identifier = pending.pop()
        if identifier == target:
            return True
        if identifier in visited:
            continue
        visited.add(identifier)
        ancestor = db.get(Creation, identifier, populate_existing=lock, with_for_update=lock)
        if ancestor is None:
            continue
        outputs = [ref["source_id"] for ref in ancestor.references if ref["kind"] == "result"]
        if outputs:
            query = select(CreationOutput.creation_id).join(
                Creation, Creation.id == CreationOutput.creation_id
            ).where(CreationOutput.id.in_(outputs), Creation.tenant_id == tenant)
            pending.extend(db.scalars(query.with_for_update() if lock else query))
    return False


def output_source(
    db: Session, draft: Creation, identifier: str, field: str, *, allow_pending_canvas: bool
) -> CreationOutput:
    output = db.scalar(
        select(CreationOutput)
        .join(Creation, Creation.id == CreationOutput.creation_id)
        .where(
            CreationOutput.id == identifier,
            CreationOutput.deleted_at.is_(None),
            Creation.tenant_id == draft.tenant_id,
        )
        .with_for_update()
    )
    if output is None:
        reject(field, "reference_not_ready")
    source = db.get(Creation, output.creation_id)
    if source is None or source.product_id != draft.product_id:
        reject(field, "reference_other_sku")
    target = (
        {"entry": draft.entry, "task_id": draft.task_id, "product_id": draft.product_id}
        if allow_pending_canvas
        else {}
    )
    file = db.get(PrivateFile, output.file_id) if output.file_id else None
    # Quick history points to a completed execution, which may belong to this same draft.
    if not is_quick_history_source(output, source, file, target) and references_creation(
        db, draft.tenant_id, source.id, draft.id, lock=True,
    ):
        reject(field, "reference_cycle")
    if output.file_id is None or not result_reference_status_allowed(output, source, file, target):
        reject(field, "reference_not_ready")
    from app.modules.execution.models import Execution
    from app.modules.execution.sources import verify_sources

    job = db.get(Execution, output.execution_id)
    if job:
        verify_sources(db, draft.tenant_id, job.snapshot, allow_pending_canvas=allow_pending_canvas)
    return output
