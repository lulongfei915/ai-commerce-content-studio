from collections.abc import Callable
from hashlib import sha256
from typing import Literal

from fastapi import APIRouter, HTTPException, UploadFile
from pydantic import ConfigDict, Field
from sqlalchemy import and_, select
from sqlalchemy.orm import Session

from app.adapters.ark_video import video_models, video_resolutions
from app.modules.execution.models import Execution
from app.modules.identity.domain import Permission
from app.modules.identity.models import new_id
from app.modules.identity.security import AppSettings, Database, WriteIdentity, require_permission
from app.modules.identity.service import Identity
from app.modules.products.models import Product
from app.modules.products.schemas import ResourceId, WriteSchema
from app.modules.tasks.models import DeliveryPosition
from app.modules.tasks.service import get_task
from app.shared.config import Settings
from app.shared.studio_errors import check_version, reject

from .batch_domain import (
    MAX_BATCH_ITEMS,
    BatchConfig,
    BatchPromptImport,
    apply_public,
    next_batch_sequence,
    override,
    require_unsubmitted,
)
from .batch_references import NumberedReferenceInput, apply_public_to_pending, public_images
from .capabilities import MAX_REFERENCES, ImageParameters, validate_parameters
from .models import Creation
from .prompt_documents import (
    IMAGE_MENTION,
    DocumentNumber,
    PromptDocument,
    document_filename,
    image_mentions,
    read_prompt_document,
    sync_image_ratio,
)
from .references import resolve_reference
from .schemas import CreationView, ReferenceView, VideoParameters
from .service import member_product, view

router = APIRouter(prefix="/tasks/{task_id}/batches/{media}/prompt-imports", tags=["批量制作"])
Media = Literal["image", "video"]


class PromptImportItem(WriteSchema):
    model_config = ConfigDict(str_strip_whitespace=False)

    number: DocumentNumber
    prompt: str = Field(min_length=1, max_length=6000)


class PromptImageSize(WriteSchema):
    ratio: Literal["1:1", "3:4", "4:3", "9:16", "16:9"]
    resolution: str


class PromptImageBinding(NumberedReferenceInput):
    pass


class PromptImportInput(WriteSchema):
    idempotency_key: str = Field(min_length=1, max_length=100, pattern=r"^[A-Za-z0-9_-]+$")
    filename: str = Field(min_length=1, max_length=255)
    position_id: ResourceId
    image_size: PromptImageSize | None = None
    video_parameters: VideoParameters | None = None
    items: list[PromptImportItem] = Field(min_length=1, max_length=MAX_BATCH_ITEMS)
    bindings: list[PromptImageBinding] = Field(default_factory=list, max_length=MAX_BATCH_ITEMS)
    update_public_images: bool = False


class PromptImportDraft(WriteSchema):
    id: ResourceId
    expected_version: int = Field(ge=1)


class PromptImportBind(WriteSchema):
    bindings: list[PromptImageBinding] = Field(min_length=1, max_length=MAX_BATCH_ITEMS)
    items: list[PromptImportDraft] = Field(min_length=1, max_length=MAX_BATCH_ITEMS)


@router.post("/preview")
def preview_prompt_import(
    task_id: str,
    media: Media,
    file: UploadFile,
    identity: WriteIdentity,
    db: Database,
) -> PromptDocument:
    require_permission(identity, Permission.CREATE)
    get_task(db, identity.tenant.id, task_id)
    return read_prompt_document(file)


def _bindings(rows: list[PromptImageBinding]) -> dict[int, PromptImageBinding]:
    values = {row.number: row for row in rows}
    if len(values) != len(rows):
        reject("bindings", "import_binding_duplicate")
    return values


def _apply_bindings(
    db: Session,
    item: Creation,
    product: Product,
    bindings: dict[int, PromptImageBinding],
) -> bool:
    assert item.batch_import is not None
    references = [ReferenceView.model_validate(row) for row in item.references]
    previous = {
        number: ref_id
        for number, ref_id in item.batch_import.get("bindings", {}).items()
        if f"[[ref:{ref_id}]]" in item.prompt
    }
    missing = set(image_mentions(item.prompt))
    active = {}
    for number, binding in bindings.items():
        old_id = previous.get(str(number))
        tag = f"[[ref:{old_id}]]" if old_id else ""
        if number not in missing and (not tag or tag not in item.prompt):
            continue
        field = f"bindings.@图{number}"
        ref = resolve_reference(
            db,
            product,
            binding,
            field,
            item.purpose,
            draft=item,
        )
        if ref.media != "image":
            reject(field, "reference_media_unsupported")
        if (binding.file_version is not None and binding.file_version != ref.file_version) or (
            binding.source_version is not None and binding.source_version != ref.source_version
        ):
            reject(field, "reference_version_invalid")
        existing = next((row for row in references if row.file_id == ref.file_id), None)
        if existing is not None:
            if any(key != str(number) and value == existing.id for key, value in previous.items()):
                reject(field, "reference_duplicate")
            if (existing.file_version, existing.source_version) != (
                ref.file_version,
                ref.source_version,
            ):
                reject(field, "reference_version_invalid")
            ref = existing
        else:
            references.append(ref)
        if tag and old_id != ref.id:
            item.prompt = item.prompt.replace(tag, f"[[ref:{ref.id}]]")
            references = [row for row in references if row.id != old_id]
        active[number] = ref.id
        previous[str(number)] = ref.id
    if not active:
        return False
    item.prompt = IMAGE_MENTION.sub(
        lambda match: f"[[ref:{active[int(match[1])]}]]" if int(match[1]) in active else match[0],
        item.prompt,
    )
    if len(item.prompt) > 6000:
        reject("prompt", "import_prompt_too_long")
    if item.purpose != "video":
        validate_parameters(ImageParameters.model_validate(item.parameters), len(references))
    item.references = [row.model_dump() for row in references]
    item.batch_import = {**item.batch_import, "bindings": previous}
    return True


def _specification(
    media: Media,
    data: PromptImportInput,
    position: DeliveryPosition,
    config: BatchConfig | None,
    settings: Settings,
) -> tuple[ImageParameters, VideoParameters | None, set[str]]:
    values = config.values if config else {}
    image = ImageParameters()
    fixed: dict[str, str | int] = (
        {"ratio": position.ratio, "resolution": position.resolution}
        if (position.ratio and position.resolution)
        else {}
    )
    if media == "image":
        if data.video_parameters is not None:
            reject("video_parameters", "parameters_media_mismatch")
        image_size = data.image_size.model_dump() if data.image_size else {}
        if fixed and image_size and image_size != fixed:
            reject("image_size", "delivery_spec_mismatch")
        size = fixed or image_size
        image = ImageParameters.model_validate(
            {
                **{
                    key: value
                    for key, value in values.items()
                    if key in ImageParameters.model_fields and key != "count"
                },
                **size,
            }
        )
        validate_parameters(image, settings=settings)
        return image, None, set(size)
    if data.image_size is not None:
        reject("image_size", "parameters_media_mismatch")
    if fixed and position.duration is not None:
        fixed["duration"] = position.duration
    video_values = (
        data.video_parameters.model_dump(exclude_unset=True) if data.video_parameters else {}
    )
    if any(key in fixed and fixed[key] != value for key, value in video_values.items()):
        reject("video_parameters", "delivery_spec_mismatch")
    video = VideoParameters.model_validate(
        {
            "count": values.get("count", 1),
            **fixed,
            **video_values,
        }
    )
    models = video_models(settings)
    if video.model not in models:
        reject("video_parameters.model", "video_model_unavailable")
    if video.resolution not in video_resolutions(video.model, models[video.model]):
        reject("video_parameters.resolution", "resolution_unsupported")
    if video.duration > 15 and video.model != "seedance-2.5":
        reject("video_parameters.duration", "video_duration_unsupported")
    if video.ratio == "adaptive":
        reject("video_parameters.ratio", "video_frame_ratio_required")
    return image, video, set(fixed) | set(video_values)


@router.post("", status_code=201)
def confirm_prompt_import(
    task_id: str,
    media: Media,
    data: PromptImportInput,
    identity: WriteIdentity,
    db: Database,
    settings: AppSettings,
) -> list[CreationView]:
    return write_prompt_import(task_id, media, data, identity, db, settings)


def write_prompt_import(
    task_id: str,
    media: Media,
    data: PromptImportInput,
    identity: Identity,
    db: Session,
    settings: Settings,
    *,
    select_bindings: Callable[
        [Creation, dict[int, PromptImageBinding]], dict[int, PromptImageBinding]
    ] | None = None,
) -> list[CreationView]:
    require_permission(identity, Permission.CREATE)
    tenant = identity.tenant.id
    task = get_task(db, tenant, task_id, lock=True)
    key = data.idempotency_key
    fingerprint = sha256(data.model_dump_json(exclude_unset=True).encode()).hexdigest()
    prior = db.get(BatchPromptImport, (task_id, media, key), with_for_update=True)
    if prior is not None:
        if prior.fingerprint != fingerprint:
            raise HTTPException(409, "idempotency_conflict")
        return [
            view(item)
            for identifier in prior.drafts
            if (item := db.get(Creation, identifier)) is not None and not item.discarded
        ]
    filename = document_filename(data.filename)
    if data.filename != filename:
        reject("filename", "import_file_invalid")
    if any(not row.prompt.strip() for row in data.items):
        reject("items", "import_prompt_empty")
    position = db.scalar(
        select(DeliveryPosition)
        .where(
            DeliveryPosition.id == data.position_id,
            DeliveryPosition.task_id == task_id,
            (DeliveryPosition.purpose == "video") == (media == "video"),
        )
        .with_for_update()
    )
    if position is None:
        raise HTTPException(422, "position_unavailable")
    product = member_product(db, tenant, task_id, position.product_id)
    pending = db.execute(
        select(Creation.batch_position_id)
        .outerjoin(
            Execution,
            and_(
                Execution.creation_id == Creation.id,
                Execution.parent_output.is_(None),
            ),
        )
        .where(
            Creation.task_id == task_id,
            Creation.entry == "batch",
            Creation.discarded.is_(False),
            (Creation.purpose == "video") == (media == "video"),
            Execution.id.is_(None),
        )
        .with_for_update()
    ).all()
    available = max(0, MAX_BATCH_ITEMS - len(pending))
    if len(data.items) > available:
        raise HTTPException(409, {"code": "import_batch_limit", "available": available})
    config = db.get(BatchConfig, (task_id, media), with_for_update=True)
    image, video, overridden = _specification(media, data, position, config, settings)
    free_video_position = position.status == "unfilled" and all(
        row[0] != position.id for row in pending
    )
    bindings = _bindings(data.bindings)
    share_images = data.update_public_images and bool(bindings)
    inherited = config.values if config else {}
    if share_images:
        previous = inherited.get("reference_images", [])
        needed = {number for row in data.items for number in image_mentions(row.prompt)}
        images = public_images(
            db, task, media, [
                binding for number, binding in bindings.items() if not needed or number in needed
            ],
            previous, product=product, merge=True,
        )
        if images != previous:
            if config is None:
                config = BatchConfig(task_id=task_id, media=media, version=0, values={})
                db.add(config)
            config.values = {**config.values, "reference_images": images}
            config.version += 1
            apply_public_to_pending(
                db, task_id, media, {"reference_images": images}, previous, settings,
            )
        inherited = config.values if config else {}
        if not needed and len(images) > MAX_REFERENCES:
            shared = [row for row in images if row["number"] in bindings]
            if len(shared) > MAX_REFERENCES:
                reject("references", "reference_limit")
            inherited = {**inherited, "reference_images": shared}
    batch_sequence = next_batch_sequence(db, task_id)
    instances = []
    for index, row in enumerate(data.items):
        prompt = (
            sync_image_ratio(row.prompt, image.ratio)
            if media == "image" and "ratio" in overridden
            else row.prompt
        )
        if len(prompt) > 6000:
            reject("prompt", "import_prompt_too_long")
        item = Creation(
            id=new_id(),
            tenant_id=tenant,
            task_id=task_id,
            product_id=product.id,
            purpose=position.purpose,
            slot=new_id(),
            entry="batch",
            prompt=prompt,
            parameters=image.model_dump(),
            video_parameters=video.model_dump() if video else None,
            batch_position_id=position.id
            if media == "image" or (index == 0 and free_video_position)
            else None,
            batch_sequence=batch_sequence + index,
            batch_import={"id": key, "filename": filename, "number": row.number},
            batch_overrides=[],
            references=[],
            version=1,
        )
        override(item, "prompt", *overridden)
        if inherited:
            apply_public(item, inherited)
        if not share_images:
            local = select_bindings(item, bindings) if select_bindings else bindings
            if _apply_bindings(db, item, product, local):
                override(item, "references")
        if media == "image":
            validate_parameters(image, len(item.references), settings=settings)
        instances.append(item)
    db.add_all(instances)
    db.add(
        BatchPromptImport(
            task_id=task_id,
            media=media,
            key=key,
            fingerprint=fingerprint,
            drafts=[item.id for item in instances],
        )
    )
    db.commit()
    return [view(item) for item in instances]


@router.patch("/{import_id}/references")
def bind_prompt_import_images(
    task_id: str,
    media: Media,
    import_id: str,
    data: PromptImportBind,
    identity: WriteIdentity,
    db: Database,
) -> list[CreationView]:
    require_permission(identity, Permission.CREATE)
    tenant = identity.tenant.id
    get_task(db, tenant, task_id, lock=True)
    bindings = _bindings(data.bindings)
    expected = {row.id: row.expected_version for row in data.items}
    if len(expected) != len(data.items):
        raise HTTPException(422, "batch_item_duplicate")
    rows = list(
        db.scalars(
            select(Creation)
            .where(
                Creation.task_id == task_id,
                Creation.entry == "batch",
                Creation.discarded.is_(False),
                (Creation.purpose == "video") == (media == "video"),
                Creation.id.in_(expected),
            )
            .order_by(Creation.batch_sequence)
            .with_for_update()
        )
    )
    if len(rows) != len(expected) or any(
        not row.batch_import or row.batch_import["id"] != import_id for row in rows
    ):
        raise HTTPException(404, "creation_not_found")
    products = {}
    for row in rows:
        check_version(row.version, expected[row.id])
        require_unsubmitted(db, row)
        if row.product_id not in products:
            products[row.product_id] = member_product(db, tenant, task_id, row.product_id)
        try:
            if _apply_bindings(db, row, products[row.product_id], bindings):
                override(row, "references")
                row.version += 1
        except HTTPException as exc:
            detail = exc.detail if isinstance(exc.detail, dict) else {"code": exc.detail}
            raise HTTPException(exc.status_code, {**detail, "item_id": row.id}) from exc
    db.commit()
    return [view(row) for row in rows]
