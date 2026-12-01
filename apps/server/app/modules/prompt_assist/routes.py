from collections import Counter
from logging import getLogger
from typing import Literal

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from sqlalchemy import select

from app.adapters.object_storage import get_object_storage
from app.adapters.vision import AssistanceModelUnconfigured, assistance_model, suggest
from app.modules.assets.models import PrivateFile
from app.modules.commerce.models import ModelCall
from app.modules.creation.batch_domain import override, require_unsubmitted
from app.modules.creation.references import resolve_reference
from app.modules.creation.schemas import CreationView, ReferenceInput, VideoParameters
from app.modules.creation.service import REFERENCE_TAG, get_creation, view
from app.modules.execution.runner import read_media
from app.modules.execution.service import lock_budget, require_budget
from app.modules.identity.domain import Permission
from app.modules.identity.security import (
    ActiveIdentity,
    AppSettings,
    Database,
    WriteIdentity,
    require_permission,
)
from app.modules.products.service import get_fact, get_product
from app.modules.templates.schemas import VersionInput
from app.shared.entitlements import PaidCallBlocked, check_provider_send
from app.shared.studio_errors import check_version

from .optimization import APPEND_RULES, COMMON_RULES, QUICK_REWRITE_RULES, REWRITE_RULES, ROLE_RULES

router = APIRouter(tags=["提示词辅助"])
logger = getLogger(__name__)


class AssistanceInput(VersionInput):
    kind: Literal["optimize", "reference"]
    reference: ReferenceInput | None = None
    append: bool = False


class AssistanceView(BaseModel):
    id: str
    creation_id: str
    source_version: int
    original: str
    suggestion: str | None
    status: str


class Card(BaseModel):
    id: str
    version: int
    title: str
    prompt: str
    media: Literal["image", "video"] = "image"


@router.get("/prompt-cards")
def cards(identity: ActiveIdentity) -> list[Card]:
    require_permission(identity, Permission.VIEW)
    return official_cards()


def official_cards() -> list[Card]:
    return [
        Card(
            id="studio",
            version=1,
            title="白底棚拍",
            prompt="纯白背景，柔和侧光，保留实拍商品外观。",
        ),
        Card(
            id="detail", version=1, title="细节特写", prompt="局部近景，清晰呈现已确认的商品结构。"
        ),
        Card(
            id="video-overview", version=1, media="video", title="商品全貌",
            prompt="镜头平稳环绕商品，从全貌过渡到实拍可见的细节，以完整商品画面收尾。",
        ),
        Card(
            id="video-detail", version=1, media="video", title="细节推进",
            prompt="镜头缓慢推进，依次展示商品外轮廓与已确认的材质、结构细节。",
        ),
    ]


@router.post("/creations/{identifier}/assistances", status_code=201)
def assist(
    identifier: str,
    data: AssistanceInput,
    identity: WriteIdentity,
    db: Database,
    settings: AppSettings,
) -> AssistanceView:
    require_permission(identity, Permission.CREATE)
    tenant = identity.tenant.id
    lock_budget(db, tenant)
    draft = get_creation(db, tenant, identifier, user=identity.user.id, lock=True)
    require_unsubmitted(db, draft)
    check_version(draft.version, data.expected_version)
    product = get_product(db, tenant, draft.product_id)
    append = data.kind == "optimize" and data.append
    quick_rewrite = data.kind == "optimize" and draft.entry in (None, "quick") and not append
    if data.kind == "optimize" and not draft.prompt.strip():
        raise HTTPException(422, "prompt_required")
    sources: list[tuple[str, str]] = []
    context: dict[str, object] = {
        "prompt": draft.prompt,
        "sku": product.sku,
        "facts": get_fact(db, product, product.fact_version).facts,
    }
    reference_aliases: dict[str, str] = {}
    expected_aliases: list[str] = []
    if data.kind == "reference":
        if not data.reference:
            raise HTTPException(422, "reference_required")
        ref = resolve_reference(db, product, data.reference, "reference", "main", draft=draft)
        file = db.get(PrivateFile, ref.file_id)
        assert file and file.object_key
        sources.append((file.object_key, file.content_type))
        medium = "视频" if draft.purpose == "video" else "图片"
        instruction = (
            f"为电商商品{medium}输出一份可直接生成的中文提示词，只返回正文。"
            "保持用户原意和当前SKU已核实事实，不编造商品属性、功效或承诺。"
            "原样保留 [[ref:...]] 素材标签，不添加或删除标签。"
            + (
                "按主体、场景、镜头运动和时间顺序组织画面。"
                if medium == "视频" else "按主体、构图、光线和背景组织画面。"
            )
            + "只借鉴参考图的构图、光线和背景。"
        )
    else:
        rules = APPEND_RULES if append else REWRITE_RULES
        if quick_rewrite:
            rules = QUICK_REWRITE_RULES
            reference_ids = REFERENCE_TAG.findall(draft.prompt)
            reference_aliases = {
                ref_id: str(index)
                for index, ref_id in enumerate(dict.fromkeys(reference_ids), 1)
            }
            expected_aliases = [reference_aliases[ref_id] for ref_id in reference_ids]
            context["prompt"] = REFERENCE_TAG.sub(
                lambda match: f"[[ref:{reference_aliases[match[1]]}]]", draft.prompt,
            )
        instruction = COMMON_RULES + rules + ROLE_RULES[draft.purpose]
        if draft.purpose == "video":
            context["duration_seconds"] = VideoParameters.model_validate(
                draft.video_parameters or {}
            ).duration
    require_budget(db, tenant, settings, settings.assistance_ceiling_cents)
    item = ModelCall(
        tenant_id=tenant,
        creation_id=identifier,
        user_id=identity.user.id,
        kind=data.kind,
        source_version=draft.version,
        original=draft.prompt,
        reserved_cents=settings.assistance_ceiling_cents,
        evidence={
            "model": assistance_model(settings, reference=bool(sources)),
            "method_version": (
                "prompt-assist-v5" if quick_rewrite else
                "prompt-assist-v4" if append else
                "prompt-assist-v3" if data.kind == "optimize" else "prompt-assist-v2"
            ),
            "fact_version": product.fact_version,
            "reference": ref.model_dump() if sources else None,
        },
    )
    db.add(item)
    db.commit()
    try:
        media = read_media(get_object_storage(), sources) if sources else []
        check_provider_send(settings)
        text, request, usage = suggest(settings, instruction, context, media)
        if append:
            text = f"{item.original}\n\n{text}"
        if quick_rewrite:
            if REFERENCE_TAG.findall(text) != expected_aliases:
                raise ValueError("suggestion_reference_mismatch")
            original_ids = {alias: ref_id for ref_id, alias in reference_aliases.items()}
            text = REFERENCE_TAG.sub(lambda match: f"[[ref:{original_ids[match[1]]}]]", text)
        if len(text) > 6000:
            raise ValueError("suggestion_too_long")
        if Counter(REFERENCE_TAG.findall(text)) != Counter(REFERENCE_TAG.findall(item.original)):
            raise ValueError("suggestion_reference_mismatch")
        item.suggestion, item.provider_id, item.status = text, request, "ready"
        item.evidence = {**item.evidence, "usage": usage}
    except PaidCallBlocked as exc:
        item.status, item.reserved_cents = "blocked", 0
        db.commit()
        raise exc.as_http_error() from exc
    except AssistanceModelUnconfigured as exc:
        item.status, item.reserved_cents = "blocked", 0
        db.commit()
        raise HTTPException(503, str(exc)) from exc
    except Exception as exc:
        item.status = "unverified"
        reason = exc.args[0] if type(exc) is ValueError and exc.args else None
        logger.warning(
            "Prompt assistance %s failed (%s, reason=%s, status=%s)",
            item.id,
            type(exc).__name__,
            reason if reason in (
                "empty_response", "suggestion_too_long", "suggestion_reference_mismatch",
            ) else None,
            exc.response.status_code if isinstance(exc, httpx.HTTPStatusError) else None,
        )
    db.commit()
    return AssistanceView.model_validate(item, from_attributes=True)


@router.get("/creations/{identifier}/assistances")
def recent(identifier: str, identity: ActiveIdentity, db: Database) -> list[AssistanceView]:
    require_permission(identity, Permission.CREATE)
    get_creation(db, identity.tenant.id, identifier, user=identity.user.id)
    records = db.scalars(
        select(ModelCall)
        .where(
            ModelCall.tenant_id == identity.tenant.id,
            ModelCall.creation_id == identifier,
            ModelCall.user_id == identity.user.id,
            ModelCall.kind.in_(("optimize", "reference")),
        )
        .order_by(ModelCall.source_version.desc(), ModelCall.id.desc())
        .limit(10)
    )
    return [AssistanceView.model_validate(item, from_attributes=True) for item in records]


def own(db: Database, tenant: str, user: str, identifier: str) -> ModelCall:
    item = db.scalar(
        select(ModelCall)
        .where(
            ModelCall.tenant_id == tenant,
            ModelCall.user_id == user,
            ModelCall.id == identifier,
            ModelCall.kind.in_(("reference", "optimize")),
        )
        .with_for_update()
    )
    if not item:
        raise HTTPException(404, "assistance_not_found")
    return item


@router.get("/assistances/{identifier}")
def read(identifier: str, identity: ActiveIdentity, db: Database) -> AssistanceView:
    return AssistanceView.model_validate(
        own(db, identity.tenant.id, identity.user.id, identifier), from_attributes=True
    )


def change(identifier: str, identity: WriteIdentity, db: Database, undo: bool) -> CreationView:
    require_permission(identity, Permission.CREATE)
    item = own(db, identity.tenant.id, identity.user.id, identifier)
    draft = get_creation(db, identity.tenant.id, item.creation_id, user=identity.user.id, lock=True)
    require_unsubmitted(db, draft)
    if not item.suggestion or item.status != ("applied" if undo else "ready"):
        raise HTTPException(409, "assistance_unavailable")
    check_version(draft.version, (item.applied_version or 0) if undo else item.source_version)
    draft.prompt = item.original if undo else item.suggestion
    override(draft, "prompt")
    draft.version += 1
    item.status = "undone" if undo else "applied"
    item.applied_version = draft.version
    db.commit()
    return view(draft)


@router.post("/assistances/{identifier}/apply")
def apply(identifier: str, identity: WriteIdentity, db: Database) -> CreationView:
    return change(identifier, identity, db, False)


@router.post("/assistances/{identifier}/undo")
def undo(identifier: str, identity: WriteIdentity, db: Database) -> CreationView:
    return change(identifier, identity, db, True)
