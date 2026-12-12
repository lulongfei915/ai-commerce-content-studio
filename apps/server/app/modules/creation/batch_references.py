from typing import Any, Literal

from pydantic import Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.products.models import Product, ProductPhotoBinding
from app.modules.products.schemas import ResourceId, WriteSchema
from app.modules.tasks.models import DeliveryPosition, Task
from app.shared.config import Settings
from app.shared.studio_errors import reject

from .batch_domain import apply_public, submitted
from .capabilities import MAX_REFERENCES, ImageParameters, validate_parameters
from .models import Creation
from .prompt_documents import ImageNumber
from .references import resolve_reference, validate_references
from .schemas import ReferenceInput, ReferenceView
from .service import member_product

MAX_PUBLIC_REFERENCES = 20


class NumberedReferenceInput(ReferenceInput):
    kind: Literal["upload", "result"]
    usage: Literal["product", "expression"] = "expression"
    number: ImageNumber
    file_version: int | None = Field(default=None, ge=1)
    source_version: int | None = Field(default=None, ge=1)


class PublicReference(ReferenceView):
    number: ImageNumber
    product_id: str | None = None


class BatchReferenceChange(WriteSchema):
    id: ResourceId
    source_id: ResourceId | None = None


def public_images(
    db: Session, task: Task, media: str, bindings: list[NumberedReferenceInput],
    previous: list[dict[str, Any]], *, product: Product | None = None, merge: bool = False,
) -> list[dict[str, Any]]:
    numbers = {binding.number for binding in bindings}
    if len(numbers) != len(bindings):
        reject("reference_images", "import_binding_duplicate")
    existing = {row["number"]: PublicReference.model_validate(row) for row in previous}
    images = existing.copy() if merge else {}
    if len(numbers | images.keys()) > MAX_PUBLIC_REFERENCES:
        reject("reference_images", "public_reference_limit")
    for binding in bindings:
        field = f"reference_images.@图{binding.number}"
        old = existing.get(binding.number)
        if old and (old.kind, old.source_id, old.usage) == (
            binding.kind, binding.source_id, binding.usage,
        ) and (
            binding.file_version in (None, old.file_version)
            and binding.source_version in (None, old.source_version)
            and (product is None or old.product_id in (None, product.id))
        ):
            images[binding.number] = old
            continue
        attached = db.scalar(select(ProductPhotoBinding).where(
            ProductPhotoBinding.tenant_id == task.tenant_id,
            ProductPhotoBinding.file_id == binding.source_id,
        )) if binding.kind == "upload" else None
        sku = product.id if product else attached.product_id if attached else None
        slots = select(DeliveryPosition).where(
            DeliveryPosition.task_id == task.id,
            (DeliveryPosition.purpose == "video") == (media == "video"),
        )
        if sku:
            slots = slots.where(DeliveryPosition.product_id == sku)
        position = db.scalar(slots.order_by(DeliveryPosition.id).limit(1))
        if position is None:
            reject(field, "reference_other_sku")
        target_product = product or member_product(db, task.tenant_id, task.id, position.product_id)
        target = Creation(tenant_id=task.tenant_id, task_id=task.id, product_id=target_product.id,
                          purpose=position.purpose, entry="batch")
        ref = resolve_reference(db, target_product, binding, field, position.purpose, draft=target)
        if ref.media != "image":
            reject(field, "reference_media_unsupported")
        if binding.file_version not in (None, ref.file_version) or binding.source_version not in (
            None, ref.source_version,
        ):
            reject(field, "reference_version_invalid")
        images[binding.number] = PublicReference.model_validate({
            **ref.model_dump(), "id": old.id if old else ref.id, "number": binding.number,
            "product_id": target_product.id if attached or binding.kind == "result" else None,
        })
    if len({row.file_id for row in images.values()}) != len(images):
        reject("reference_images", "reference_duplicate")
    return [images[number].model_dump() for number in sorted(images)]


def apply_public_to_pending(
    db: Session, task_id: str, media: str, values: dict[str, Any],
    previous_images: list[dict[str, Any]], settings: Settings,
) -> None:
    items = db.scalars(select(Creation).where(
        Creation.task_id == task_id, Creation.entry == "batch", Creation.discarded.is_(False),
        (Creation.purpose == "video") == (media == "video"),
    ).order_by(Creation.id).with_for_update())
    for item in items:
        if not submitted(db, item) and apply_public(item, values, previous_images):
            if "reference_images" in values and "references" not in (item.batch_overrides or ()):
                references = [ReferenceView.model_validate(ref) for ref in item.references]
                if any(ref.kind == "result" for ref in references):
                    product = member_product(db, item.tenant_id, task_id, item.product_id)
                    validate_references(db, product, references, item)
            if media == "image":
                validate_parameters(
                    ImageParameters.model_validate(item.parameters), len(item.references),
                    settings=settings,
                )
            item.version += 1


def revise_references(
    db: Session, item: Creation, edits: list[BatchReferenceChange],
) -> list[ReferenceView]:
    refs = {row["id"]: ReferenceView.model_validate(row) for row in item.references}
    product = member_product(db, item.tenant_id, item.task_id, item.product_id)
    if len({edit.id for edit in edits}) != len(edits):
        reject("references", "reference_duplicate")
    for edit in edits:
        current = refs.get(edit.id)
        if current and (current.origin == "template" or current.media != "image"):
            reject("references", "reference_usage_unsupported")
        if edit.source_id is None:
            refs.pop(edit.id, None)
            continue
        usage = current.usage if current and current.usage != "product" else "expression"
        ref = resolve_reference(
            db, product, ReferenceInput(kind="upload", source_id=edit.source_id, usage=usage),
            "references", item.purpose, draft=item,
        )
        if ref.media != "image":
            reject("references", "reference_media_unsupported")
        refs[edit.id] = ref.model_copy(update={"id": edit.id})
    references = list(refs.values())
    if sum(ref.media == "image" for ref in references) > MAX_REFERENCES:
        reject("references", "reference_limit")
    validate_references(db, product, references, item)
    if item.purpose != "video":
        validate_parameters(ImageParameters.model_validate(item.parameters), len(references))
    return references
