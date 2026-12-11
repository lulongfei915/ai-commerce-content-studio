from hashlib import sha256
from typing import cast

from fastapi import HTTPException
from pydantic import BaseModel, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.adapters.ark_video import video_models, video_resolutions
from app.modules.assets.models import PrivateFile
from app.modules.creation.batch_domain import BatchConfig
from app.modules.creation.batch_prompt_imports import (
    Media,
    PromptImageBinding,
    PromptImageSize,
    PromptImportInput,
    PromptImportItem,
    _apply_bindings,
    _specification,
    write_prompt_import,
)
from app.modules.creation.capabilities import MAX_REFERENCES, ImageParameters, validate_parameters
from app.modules.creation.models import Creation
from app.modules.creation.prompt_documents import IMAGE_MENTION, image_mentions, sync_image_ratio
from app.modules.creation.references import resolve_reference
from app.modules.creation.routes import entry_filter, primary_slots
from app.modules.creation.schemas import CreationView, ReferenceView, VideoParameters
from app.modules.creation.service import member_product, uses_explicit_references, view
from app.modules.identity.models import new_id
from app.modules.identity.service import Identity
from app.modules.products.models import Product
from app.modules.products.service import get_fact
from app.modules.tasks.models import DeliveryPosition
from app.modules.tasks.service import get_task
from app.shared.config import Settings
from app.shared.studio_errors import check_version, reject

from .models import ExpertRun, QuickExpertImport
from .schemas import ImportPrompts, ImportSpecification

FILENAME = "提示词专家.md"


class ImportPreview(BaseModel):
    draft: CreationView | None = None
    specification: ImportSpecification
    ready_images: list[int]
    missing_images: list[int]


def get_run(db: Session, identity: Identity, identifier: str) -> ExpertRun:
    run = db.get(ExpertRun, identifier)
    if run is None or (run.tenant_id, run.user_id) != (identity.tenant.id, identity.user.id):
        raise HTTPException(404, "expert_result_not_found")
    if run.result is None:
        raise HTTPException(409, "expert_result_not_ready")
    return run


def target_position(db: Session, run: ExpertRun, position_id: str) -> DeliveryPosition:
    position = db.scalar(
        select(DeliveryPosition).where(
            DeliveryPosition.id == position_id,
            DeliveryPosition.tenant_id == run.tenant_id,
            DeliveryPosition.task_id == run.task_id,
            DeliveryPosition.product_id == run.product_id,
            (DeliveryPosition.purpose == "video") == (run.media == "video"),
        )
    )
    if position is None:
        raise HTTPException(422, "position_unavailable")
    return position


def quick_target(
    db: Session, run: ExpertRun, position: DeliveryPosition, *, lock: bool
) -> Creation | None:
    query = select(Creation).where(
        Creation.tenant_id == run.tenant_id,
        Creation.task_id == run.task_id,
        Creation.product_id == run.product_id,
        Creation.purpose == position.purpose,
        Creation.owner_id == run.user_id,
        Creation.slot.in_(primary_slots("quick", run.user_id)),
        entry_filter("quick"),
    )
    return db.scalar(query.with_for_update() if lock else query)


def quick_specification(
    run: ExpertRun,
    position: DeliveryPosition,
    item: Creation | None,
    settings: Settings,
) -> tuple[ImageParameters, VideoParameters | None]:
    image = ImageParameters.model_validate(item.parameters if item else {})
    fixed: dict[str, str | int] = (
        {"ratio": position.ratio, "resolution": position.resolution}
        if position.ratio and position.resolution
        else {}
    )
    if run.media == "image":
        if run.request["kind"] == "main-set" and position.ratio not in (None, "1:1"):
            reject("position_id", "delivery_spec_mismatch")
        size = fixed or ({"ratio": "1:1"} if run.request["kind"] == "main-set" else {})
        image = ImageParameters.model_validate({**image.model_dump(), **size})
        validate_parameters(image, settings=settings)
        return image, None
    if position.duration is not None:
        fixed["duration"] = position.duration
    draft_video = item.video_parameters or {} if item else {}
    if (position.duration or 0) > 15:
        fixed["model"] = "seedance-2.5"
    try:
        video = VideoParameters.model_validate({**draft_video, **fixed})
    except ValidationError:
        reject("position_id", "delivery_spec_mismatch")
    models = video_models(settings)
    if video.model not in models:
        reject("video_parameters.model", "video_model_unavailable")
    if video.resolution not in video_resolutions(video.model, models[video.model]):
        reject("video_parameters.resolution", "resolution_unsupported")
    if video.duration > 15 and video.model != "seedance-2.5":
        reject("video_parameters.duration", "video_duration_unsupported")
    if video.ratio == "adaptive":
        reject("video_parameters.ratio", "video_frame_ratio_required")
    return image, video


def candidates(run: ExpertRun) -> dict[int, PromptImageBinding]:
    bindings = (PromptImageBinding.model_validate(raw) for raw in run.bindings)
    return {binding.number: binding for binding in bindings}


def usable_bindings(
    db: Session,
    draft: Creation,
    product: Product,
    prompt: str,
    bindings: dict[int, PromptImageBinding],
    settings: Settings,
) -> dict[int, PromptImageBinding]:
    existing = [ReferenceView.model_validate(row) for row in draft.references]
    files = {ref.file_id for ref in existing}
    limit = MAX_REFERENCES
    if draft.purpose == "video":
        params = VideoParameters.model_validate(draft.video_parameters or {})
        model = video_models(settings).get(params.model, "")
        limit = 10 if "flash" in model else 30 if params.model == "seedance-2.5" else 9
        files = {ref.file_id for ref in existing if ref.media == "image"}
        if any(ref.usage in ("first_frame", "last_frame") for ref in existing):
            return {}
    selected = {}
    for number in image_mentions(prompt):
        binding = bindings.get(number)
        if binding is None:
            continue
        try:
            ref = resolve_reference(db, product, binding, f"bindings.@图{number}", draft.purpose)
        except HTTPException as exc:
            if exc.status_code not in (404, 422):
                raise
            continue
        if (ref.file_version, ref.source_version) != (binding.file_version, binding.source_version):
            continue
        if draft.purpose == "video":
            file = db.get(PrivateFile, ref.file_id)
            if (
                file is None
                or not file.width
                or not file.height
                or min(file.width, file.height) < 300
                or max(file.width, file.height) > 6000
                or not 0.4 <= file.width / file.height <= 2.5
            ):
                continue
        same = next((row for row in existing if row.file_id == ref.file_id), None)
        if same and (same.file_version, same.source_version) != (
            ref.file_version,
            ref.source_version,
        ):
            continue
        if ref.file_id not in files and len(files) >= limit:
            continue
        files.add(ref.file_id)
        selected[number] = binding
    return selected


def batch_payload(
    db: Session,
    run: ExpertRun,
    position: DeliveryPosition,
    data: ImportPrompts,
    key: str,
    settings: Settings,
) -> PromptImportInput:
    media = cast(Media, run.media)
    image_size = None
    if data.ratio and position.ratio and position.ratio != data.ratio:
        reject("ratio", "delivery_spec_mismatch")
    if run.request["kind"] == "main-set" and data.ratio not in (None, "1:1"):
        reject("ratio", "delivery_spec_mismatch")
    if run.request["kind"] == "main-set":
        if position.ratio not in (None, "1:1"):
            reject("position_id", "delivery_spec_mismatch")
        config = db.get(BatchConfig, (run.task_id, media))
        resolution = position.resolution or str(
            config.values.get("resolution", "1K") if config else "1K"
        )
        if resolution not in ("1K", "1.5K", "2K"):
            resolution = "1K"
        image_size = PromptImageSize(ratio="1:1", resolution=resolution)
    if media == "image" and data.ratio:
        if data.ratio == "16:9":
            reject("ratio", "ratio_unsupported")
        resolution = position.resolution or (
            image_size.resolution if image_size else ("1K" if data.ratio == "1:1" else "2K")
        )
        image_size = PromptImageSize(ratio=data.ratio, resolution=resolution)
    video_parameters = None
    if media == "video":
        options = video_models(settings)
        fixed = {
            k: v
            for k, v in {
                "ratio": position.ratio or data.ratio,
                "resolution": position.resolution,
                "duration": position.duration,
            }.items()
            if v is not None
        }
        for model, endpoint in options.items():
            if model != "seedance-2.5" and position.duration and position.duration > 15:
                continue
            resolutions = video_resolutions(model, endpoint)
            if position.resolution and position.resolution not in resolutions:
                continue
            video_parameters = VideoParameters.model_validate(
                {
                    "model": model,
                    "resolution": "720p" if "720p" in resolutions else resolutions[0],
                    **fixed,
                }
            )
            break
        if video_parameters is None:
            reject(
                "position_id", "delivery_spec_mismatch" if options else "video_model_unavailable"
            )
        # Keep the existing batch public count when an expert supplies a delivery specification.
        video_parameters = VideoParameters.model_validate(
            video_parameters.model_dump(exclude={"count", "ratio", "duration"})
            | {k: v for k, v in fixed.items() if k != "resolution"}
        )
    return PromptImportInput(
        idempotency_key=key,
        filename=FILENAME,
        position_id=position.id,
        image_size=image_size,
        video_parameters=video_parameters,
        items=[
            PromptImportItem(number=i, prompt=row.prompt) for i, row in enumerate(data.items, 1)
        ],
        bindings=list(candidates(run).values()),
    )


def preview(
    db: Session,
    run: ExpertRun,
    position_id: str,
    data: ImportPrompts,
    destination: str,
    action: str,
    settings: Settings,
) -> ImportPreview:
    task = get_task(db, run.tenant_id, run.task_id)
    if task.status == "archived":
        raise HTTPException(409, "task_archived")
    if len(data.items) != run.count or (destination == "quick" and run.count != 1):
        reject("items", "expert_count_mismatch")
    position = target_position(db, run, position_id)
    product = member_product(db, run.tenant_id, run.task_id, run.product_id)
    draft = None
    if destination == "quick":
        if data.ratio is not None:
            reject("ratio", "delivery_spec_mismatch")
        draft = quick_target(db, run, position, lock=False)
        image, video = quick_specification(run, position, draft, settings)
    else:
        payload = batch_payload(db, run, position, data, "preview", settings)
        config = db.get(BatchConfig, (run.task_id, run.media))
        image, video, _ = _specification(
            cast(Media, run.media), payload, position, config, settings
        )
    staging = Creation(
        purpose=position.purpose,
        references=draft.references if draft and action == "append" else [],
        video_parameters=video.model_dump() if video else None,
    )
    prompt = "\n".join(row.prompt for row in data.items)
    if destination == "quick":
        ready = set(usable_bindings(db, staging, product, prompt, candidates(run), settings))
        missing = set(image_mentions(prompt)) - ready
    else:
        ready, missing = set(), set()
        for row in data.items:
            active = set(
                usable_bindings(db, staging, product, row.prompt, candidates(run), settings)
            )
            ready.update(active)
            missing.update(set(image_mentions(row.prompt)) - active)
    params = video or image
    return ImportPreview(
        draft=view(draft) if draft else None,
        specification=ImportSpecification(
            ratio=params.ratio,
            resolution=params.resolution,
            model=params.model,
            duration=video.duration if video else None,
        ),
        ready_images=sorted(ready),
        missing_images=sorted(missing),
    )


def quick_import(
    db: Session,
    run: ExpertRun,
    data: ImportPrompts,
    settings: Settings,
) -> list[CreationView]:
    fingerprint = sha256(data.model_dump_json().encode()).hexdigest()
    previous = db.get(QuickExpertImport, (run.id, data.idempotency_key))
    if previous is not None:
        if fingerprint != previous.fingerprint:
            raise HTTPException(409, "idempotency_conflict")
        saved = db.get(Creation, previous.draft_id)
        if saved is None or saved.discarded:
            raise HTTPException(404, "creation_not_found")
        return [view(saved)]
    if data.ratio is not None:
        reject("ratio", "delivery_spec_mismatch")
    if len(data.items) != 1 or run.count != 1:
        reject("items", "expert_quick_single_only")
    position = target_position(db, run, data.position_id)
    product = member_product(db, run.tenant_id, run.task_id, run.product_id)
    item = quick_target(db, run, position, lock=True)
    image, video = quick_specification(run, position, item, settings)
    if item is None:
        if data.expected_version is not None:
            raise HTTPException(409, "version_conflict")
        item = Creation(
            id=new_id(),
            tenant_id=run.tenant_id,
            task_id=run.task_id,
            product_id=run.product_id,
            owner_id=run.user_id,
            purpose=position.purpose,
            entry="quick",
            version=0,
            slot=primary_slots("quick", run.user_id)[-1],
            prompt="",
            references=[],
        )
        db.add(item)
    else:
        if data.expected_version is None:
            raise HTTPException(409, "version_conflict")
        check_version(item.version, data.expected_version)
    old_prompt = item.prompt if data.action == "append" else ""
    old_bindings = (item.batch_import or {}).get("bindings", {}) if old_prompt else {}
    if data.action == "replace":
        item.references = []
        item.template_id = item.template_version = None
    item.storyboard = None
    item.parameters = image.model_dump()
    item.video_parameters = video.model_dump() if video else None
    prompt = data.items[0].prompt
    if run.media == "image":
        prompt = sync_image_ratio(prompt, image.ratio)
    valid = usable_bindings(db, item, product, prompt, candidates(run), settings)
    # The old paragraph already uses stable reference IDs. Reserve its displayed numbers
    # before binding the new paragraph so that missing images also stay distinguishable.
    occupied = set(image_mentions(old_prompt)) | {int(key) for key in old_bindings}
    numbers = image_mentions(prompt)
    mapping = {number: number for number in numbers if number not in occupied}
    occupied.update(mapping.values())
    for number in numbers:
        if number in mapping:
            continue
        next_number = number
        while next_number in occupied:
            next_number += 1
            if next_number > 999_999:
                next_number = 1
        occupied.add(next_number)
        mapping[number] = next_number
    item.prompt = IMAGE_MENTION.sub(lambda match: f"@图{mapping[int(match[1])]}", prompt)
    item.batch_import = {"id": run.id, "filename": FILENAME, "number": 1}
    existing = [ReferenceView.model_validate(row) for row in item.references]
    reused_tags = {}
    for number, binding in valid.items():
        old_reference = next((ref for ref in existing if ref.file_id == binding.source_id), None)
        if old_reference and old_reference.id in old_bindings.values():
            reused_tags[mapping[number]] = f"[[ref:{old_reference.id}]]"
    item.prompt = IMAGE_MENTION.sub(
        lambda match: reused_tags.get(int(match[1]), match[0]),
        item.prompt,
    )
    _apply_bindings(
        db,
        item,
        product,
        {
            mapping[number]: binding.model_copy(update={"number": mapping[number]})
            for number, binding in valid.items()
        },
    )
    item.batch_import = {
        **item.batch_import,
        "bindings": {**old_bindings, **item.batch_import.get("bindings", {})},
    }
    item.prompt = "\n\n".join(text for text in (old_prompt, item.prompt) if text)
    if len(item.prompt) > 6000:
        reject("prompt", "import_prompt_too_long")
    if run.media == "image":
        files = {str(row["file_id"]) for row in item.references}
        if not uses_explicit_references(item.entry, item.purpose):
            files.update(
                str(row["file_id"]) for row in get_fact(db, product, product.fact_version).photos
            )
        validate_parameters(image, len(files), settings=settings)
    item.version += 1
    db.add(
        QuickExpertImport(
            run_id=run.id,
            key=data.idempotency_key,
            fingerprint=fingerprint,
            draft_id=item.id,
        )
    )
    db.commit()
    return [view(item)]


def import_prompts(
    db: Session,
    identity: Identity,
    run: ExpertRun,
    data: ImportPrompts,
    settings: Settings,
) -> list[CreationView]:
    get_task(db, run.tenant_id, run.task_id, lock=True)
    if len(data.items) != run.count:
        reject("items", "expert_count_mismatch")
    if data.destination == "quick":
        return quick_import(db, run, data, settings)
    position = target_position(db, run, data.position_id)
    product = member_product(db, run.tenant_id, run.task_id, run.product_id)
    key = f"{run.id}-{sha256(data.idempotency_key.encode()).hexdigest()[:40]}"
    payload = batch_payload(db, run, position, data, key, settings)
    return write_prompt_import(
        run.task_id,
        cast(Media, run.media),
        payload,
        identity,
        db,
        settings,
        select_bindings=lambda draft, bindings: usable_bindings(
            db,
            draft,
            product,
            draft.prompt,
            bindings,
            settings,
        ),
    )
