from collections.abc import Sequence
from typing import Any

from fastapi import HTTPException
from sqlalchemy import JSON, ForeignKey, String, select
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.modules.execution.models import Execution
from app.shared.db import Base
from app.shared.studio_errors import reject

from .capabilities import MAX_REFERENCES
from .models import Creation, CreationOutput
from .prompt_documents import IMAGE_MENTION, image_mentions

MAX_BATCH_ITEMS = 100


class BatchConfig(Base):
    __tablename__ = "batch_configs"

    task_id: Mapped[str] = mapped_column(ForeignKey("tasks.id"), primary_key=True)
    media: Mapped[str] = mapped_column(String(5), primary_key=True)
    version: Mapped[int] = mapped_column(default=1)
    values: Mapped[dict[str, Any]] = mapped_column(JSON)


class BatchRequest(Base):
    __tablename__ = "batch_requests"

    task_id: Mapped[str] = mapped_column(ForeignKey("tasks.id"), primary_key=True)
    key: Mapped[str] = mapped_column(String(100), primary_key=True)
    items: Mapped[list[dict[str, Any]]] = mapped_column(JSON)
    executions: Mapped[list[str]] = mapped_column(JSON)


class BatchPromptImport(Base):
    __tablename__ = "batch_prompt_imports"

    task_id: Mapped[str] = mapped_column(ForeignKey("tasks.id"), primary_key=True)
    media: Mapped[str] = mapped_column(String(5), primary_key=True)
    key: Mapped[str] = mapped_column(String(100), primary_key=True)
    fingerprint: Mapped[str] = mapped_column(String(64))
    drafts: Mapped[list[str]] = mapped_column(JSON)


def next_batch_sequence(db: Session, task_id: str) -> int:
    """Allocate after acquiring the task lock used by batch mutations."""
    latest = db.scalar(select(Creation.batch_sequence).where(
        Creation.task_id == task_id, Creation.entry == "batch",
        Creation.batch_sequence.is_not(None),
    ).order_by(Creation.batch_sequence.desc()).limit(1).with_for_update())
    return (latest or 0) + 1


def media_for(item: Creation) -> str:
    return "video" if item.purpose == "video" else "image"


def submitted(db: Session, item: Creation) -> bool:
    return db.scalar(
        select(Execution.id).where(Execution.creation_id == item.id).limit(1).with_for_update()
    ) is not None


def require_unsubmitted(db: Session, item: Creation) -> None:
    if item.entry == "batch" and submitted(db, item):
        raise HTTPException(409, "batch_item_submitted")


def latest_batch_execution(db: Session, item: Creation) -> Execution | None:
    executions = db.scalars(
        select(Execution)
        .where(Execution.creation_id == item.id, Execution.parent_output.is_(None))
        .with_for_update()
    ).all()
    return max(
        executions,
        key=lambda execution: (
            execution.snapshot.get("draft", {}).get("version", 0),
            execution.created_at,
            execution.id,
        ),
        default=None,
    )


def require_no_active_batch_execution(db: Session, item: Creation) -> None:
    active = db.scalar(
        select(Execution.id)
        .join(CreationOutput, CreationOutput.execution_id == Execution.id)
        .where(
            Execution.creation_id == item.id,
            CreationOutput.status.in_(("queued", "running", "generating", "saving")),
        )
        .limit(1)
        .with_for_update()
    )
    if active:
        raise HTTPException(409, "batch_item_running")


def require_prompt_rework(db: Session, item: Creation, *, changed: bool) -> None:
    previous = latest_batch_execution(db, item)
    if previous is None:
        raise HTTPException(409, "batch_item_not_submitted")
    require_no_active_batch_execution(db, item)
    if not changed and previous.snapshot["draft"]["version"] >= item.version:
        raise HTTPException(409, "batch_item_prompt_unchanged")


def require_batch_resubmission(db: Session, item: Creation) -> None:
    previous = latest_batch_execution(db, item)
    if previous is None:
        return
    require_no_active_batch_execution(db, item)
    if previous.snapshot["draft"]["version"] >= item.version:
        raise HTTPException(409, "batch_item_prompt_unchanged")


def override(item: Creation, *fields: str) -> None:
    if item.entry == "batch":
        current = item.batch_overrides
        if current is None:
            current = ["prompt", "references", *item.parameters, *(item.video_parameters or {})]
        changes = set(fields)
        if changes & {"ratio", "resolution", "model", "provider"}:
            changes.update(("ratio", "resolution"))
        changes.update(current)
        if media_for(item) == "image":
            changes.discard("count")
        item.batch_overrides = sorted(changes)


def apply_public(
    item: Creation, values: dict[str, Any], previous_images: Sequence[dict[str, Any]] = (),
) -> bool:
    if item.batch_overrides is None:
        return False  # Legacy items are explicitly configured.
    overrides = set(item.batch_overrides)
    inherited = {k: v for k, v in values.items() if k not in overrides}
    images = inherited.pop("reference_images", None)
    if {"ratio", "resolution"} & overrides:
        inherited.pop("ratio", None)
        inherited.pop("resolution", None)
    changed = "prompt" in inherited and item.prompt != inherited["prompt"]
    if "prompt" in inherited:
        item.prompt = inherited.pop("prompt")
    if images is not None and "references" not in overrides:
        changed = apply_public_images(item, images, previous_images) or changed
    current = item.video_parameters if item.purpose == "video" else item.parameters
    assert current is not None
    if {"provider", "model"} & overrides:
        model_fields = ("provider", "model")
        if any(field in values and values[field] != current.get(field) for field in model_fields):
            inherited.pop("quality", None)
        for field in model_fields:
            inherited.pop(field, None)
    if inherited.get("provider") == "ark" and current.get("provider") != "ark":
        inherited["quality"] = None
    updated = {**current, **inherited}
    if media_for(item) == "image":
        updated["count"] = 1
    if current != updated:
        changed = True
        if item.purpose == "video":
            item.video_parameters = updated
        else:
            item.parameters = updated
    return changed


def apply_public_images(
    item: Creation, images: list[dict[str, Any]], previous_images: Sequence[dict[str, Any]],
) -> bool:
    current = item.references or []
    known = {ref["id"]: ref["number"] for ref in [*previous_images, *images]}
    if any(ref["id"] not in known for ref in current):
        return False  # Preserve references set before public images were introduced.
    prompt = item.prompt
    for ref in current:
        prompt = prompt.replace(f"[[ref:{ref['id']}]]", f"@图{known[ref['id']]}")
    numbers = set(image_mentions(prompt))
    compatible = [row for row in images if row.get("product_id") in (None, item.product_id)]
    allowed: set[int] | None
    if len(compatible) > MAX_REFERENCES:
        # Existing implicit references still belong to drafts without numbered mentions.
        allowed = numbers or {known[ref["id"]] for ref in current}
    else:
        allowed = numbers if item.batch_import and numbers else None
    selected = {
        row["number"]: {
            key: value for key, value in row.items() if key not in ("number", "product_id")
        }
        for row in compatible
        if allowed is None or row["number"] in allowed
    }
    prompt = IMAGE_MENTION.sub(
        lambda match: f"[[ref:{selected[int(match[1])]['id']}]]"
        if int(match[1]) in selected else match[0],
        prompt,
    )
    if len(prompt) > 6000:
        reject("prompt", "import_prompt_too_long")
    references = list(selected.values())
    if prompt == item.prompt and references == current:
        return False
    item.prompt, item.references = prompt, references
    if item.batch_import:
        item.batch_import = {
            **item.batch_import,
            "bindings": {
                str(number): ref["id"] for number, ref in selected.items() if number in numbers
            },
        }
    return True
