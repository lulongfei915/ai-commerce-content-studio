import logging
from pathlib import Path

import httpx
from fastapi import HTTPException
from pydantic import Field
from sqlalchemy import select

from app.adapters.object_storage import StorageUnavailable
from app.adapters.vision import AssistanceModelUnconfigured, assistance_model, suggest
from app.modules.assets.models import PrivateFile
from app.modules.assets.routes import Storage
from app.modules.creation.batch_prompt_imports import PromptImageBinding
from app.modules.creation.prompt_documents import image_mentions
from app.modules.creation.references import IMAGE_TYPES
from app.modules.creation.service import member_product
from app.modules.execution.service import lock_budget, require_budget
from app.modules.identity.models import new_id
from app.modules.identity.security import AppSettings, Database, WriteIdentity
from app.modules.products.facts import CATEGORIES
from app.modules.products.service import get_fact
from app.modules.quick_tools.provider import IMAGE_LIMIT, VISION_VIDEO_LIMIT, file_data
from app.modules.quick_tools.sources import upload_file
from app.modules.tasks.models import DeliveryPosition
from app.modules.tasks.service import get_task
from app.shared.config import DEFAULT_ARK_PROMPT_MODEL
from app.shared.entitlements import PaidCallBlocked, check_provider_send
from app.shared.studio_errors import reject

from .models import ExpertRun
from .schemas import EditedPrompts, Generate, GenerationResult, Kind

SKILL = Path(__file__).with_name("SKILL.md").read_text(encoding="utf-8")
logger = logging.getLogger(__name__)
KINDS: dict[Kind, str] = {
    "white": "白底图",
    "spec": "规格图",
    "selling": "卖点图",
    "scene": "场景图",
    "detail": "细节图",
    "comparison": "对比图",
    "main-set": "1:1 主图套图",
    "detail-set": "详情页套图",
    "video": "商品视频",
}


class ModelOutput(EditedPrompts):
    guidance: list[str] = Field(default_factory=list, max_length=4)


def generate(
    data: Generate,
    identity: WriteIdentity,
    db: Database,
    storage: Storage,
    settings: AppSettings,
) -> GenerationResult:
    tenant = identity.tenant.id
    task = get_task(db, tenant, data.task_id)
    if task.status == "archived":
        raise HTTPException(409, "task_archived")
    product = member_product(db, tenant, task.id, data.product_id)
    fact = get_fact(db, product, product.fact_version)
    photos = []
    bindings = []
    for photo in fact.photos:
        file = db.get(PrivateFile, str(photo["file_id"]))
        if (
            file is None
            or file.tenant_id != tenant
            or file.status != "ready"
            or not file.object_key
            or file.version != photo["version"]
            or file.content_type not in IMAGE_TYPES
            or file.size_bytes > IMAGE_LIMIT
        ):
            continue
        photos.append(file)
        bindings.append(
            PromptImageBinding(
                number=len(photos),
                kind="upload",
                usage="product",
                source_id=file.id,
                file_version=file.version,
                source_version=file.version,
            )
        )
    references = []
    for index, source in enumerate(data.references):
        file = upload_file(db, identity, source.id)
        field = f"references.{index}"
        if file is None or file.version != source.version:
            reject(field, "reference_not_ready")
        if (
            data.media == "image"
            and file.content_type not in IMAGE_TYPES
            or (data.media == "video" and file.content_type != "video/mp4")
        ):
            reject(field, "reference_media_unsupported")
        if file.size_bytes > (IMAGE_LIMIT if data.media == "image" else VISION_VIDEO_LIMIT):
            reject(field, "expert_reference_too_large")
        references.append(file)
    if sum(file.size_bytes for file in [*photos, *references]) > 64 * 1024 * 1024:
        reject("references", "expert_reference_too_large")
    positions = db.scalars(
        select(DeliveryPosition).where(
            DeliveryPosition.task_id == task.id,
            DeliveryPosition.product_id == product.id,
            (DeliveryPosition.purpose == "video") == (data.media == "video"),
        )
    )
    labels = {field.key: field.label for field in CATEGORIES[product.category].fields}
    context = {
        "media": data.media,
        "mode": data.mode,
        "kind": KINDS[data.kind],
        "count": data.count,
        "商品": {
            "名称": product.name,
            "SKU": product.sku,
            "品类": CATEGORIES[product.category].label,
        },
        "已确认事实": {labels.get(key, key): row for key, row in fact.facts.items()},
        "商品实拍": [f"@图{binding.number}" for binding in bindings],
        "拆解参考": [
            {"顺序": i, "类型": data.media, "宽": f.width, "高": f.height, "秒": f.duration_seconds}
            for i, f in enumerate(references, 1)
        ],
        "任务规格": [
            {
                "用途": p.purpose,
                "模块": p.module,
                "画幅": p.ratio,
                "清晰度": p.resolution,
                "秒": p.duration,
            }
            for p in positions
        ][:30],
        "创作要求": data.requirements,
    }
    if data.platform is not None:
        context["平台"] = "国内电商" if data.platform == "domestic" else "跨境电商"
    guidance = []
    if (
        data.kind == "spec"
        and not {"size", "dimensions", "capacity", "specification"} & fact.facts.keys()
    ):
        guidance.append("请在商品库补充已确认的尺码、尺寸或容量，再生成带具体数值的规格图。")
    if data.kind == "comparison":
        guidance.append(
            "如需展示具体差异，请先在商品库的规格说明中记录对比对象、维度和可核实的数据。"
        )
    if not photos:
        guidance.append("当前商品暂无可用实拍，可在商品库补充后重新生成。")
    model = assistance_model(settings, reference=bool(photos or references))
    # The built-in Doubao model accepts multimodal inputs. Custom text endpoints
    # require an explicit vision model.
    if not model and settings.ark_prompt_model.strip() == DEFAULT_ARK_PROMPT_MODEL:
        model = DEFAULT_ARK_PROMPT_MODEL
    lock_budget(db, tenant)
    require_budget(db, tenant, settings, settings.assistance_ceiling_cents)
    run = ExpertRun(
        id=new_id(),
        tenant_id=tenant,
        user_id=identity.user.id,
        task_id=task.id,
        product_id=product.id,
        media=data.media,
        count=data.count,
        fact_version=fact.version,
        request={
            **data.model_dump(),
            "skill_version": "0.1.0",
            "model": model,
        },
        bindings=[binding.model_dump() for binding in bindings],
        reserved_cents=settings.assistance_ceiling_cents,
    )
    db.add(run)
    db.commit()
    sent = False
    try:
        images = [file_data(storage, file, IMAGE_LIMIT) for file in photos]
        if data.media == "image":
            images.extend(file_data(storage, file, IMAGE_LIMIT) for file in references)
        video = (
            file_data(storage, references[0], VISION_VIDEO_LIMIT)
            if data.media == "video" and references
            else None
        )
        check_provider_send(settings)
        sent = True
        text, provider_id, _ = suggest(
            settings,
            SKILL,
            context,
            images,
            video=video,
            max_tokens=min(16384, data.count * 1100 + 500),
            model_override=model,
            json_output=True,
            timeout=max(settings.ark_timeout_seconds, 150) if video else None,
        )
        run.provider_id = provider_id[:200]
        result = ModelOutput.model_validate_json(text)
        numbers = {binding.number for binding in bindings}
        if len(result.items) != data.count or any(
            not set(image_mentions(item.prompt)) <= numbers for item in result.items
        ):
            raise ValueError("invalid_prompt_expert_output")
        reply = GenerationResult(
            id=run.id,
            fact_version=fact.version,
            items=result.items,
            bindings=bindings,
            guidance=guidance + [line[:240] for line in result.guidance if line.strip()],
        )
        run.result = reply.model_dump()
    except (AssistanceModelUnconfigured, PaidCallBlocked) as exc:
        run.reserved_cents = 0
        db.commit()
        if isinstance(exc, PaidCallBlocked):
            raise exc.as_http_error() from exc
        raise HTTPException(503, str(exc)) from exc
    except (
        httpx.HTTPError,
        StorageUnavailable,
        OSError,
        ValueError,
        IndexError,
        KeyError,
        TypeError,
    ) as exc:
        if not sent:
            run.reserved_cents = 0
        logger.warning("Prompt expert run %s failed (%s)", run.id, type(exc).__name__)
        db.commit()
        raise HTTPException(
            502 if sent else 422,
            "expert_generation_failed" if sent else "expert_reference_unreadable",
        ) from exc
    db.commit()
    return reply
