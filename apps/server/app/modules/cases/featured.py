from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import Select, case, or_, select
from sqlalchemy.orm import Session

from app.modules.assets.models import PrivateFile
from app.modules.creation.references import IMAGE_TYPES
from app.modules.creation.service import render_template_prompt
from app.modules.identity.domain import Permission
from app.modules.identity.security import ActiveIdentity, Database, require_permission
from app.modules.products.schemas import Category, ResourceId
from app.modules.products.service import get_product
from app.modules.templates.models import Template, TemplateVersion
from app.modules.templates.schemas import TemplateContent

from .models import Case
from .schemas import CaseView, UsagePurpose
from .service import case_purpose

router = APIRouter(prefix="/cases", tags=["案例"])


class FeaturedCase(CaseView):
    can_add_reference: bool
    can_import_prompt: bool


class FeaturedCasePage(BaseModel):
    items: list[FeaturedCase]
    next_cursor: str | None


class FeaturedPrompt(BaseModel):
    prompt: str


def eligible_cases(tenant: str, purpose: UsagePurpose) -> Select[Case, PrivateFile]:
    return (
        select(Case, PrivateFile)
        .join(PrivateFile, PrivateFile.id == Case.file_id)
        .where(
            Case.tenant_id == tenant,
            Case.usage_scope.is_not(None),
            case_purpose(purpose),
            PrivateFile.tenant_id == tenant,
            PrivateFile.status == "ready",
            PrivateFile.version == Case.file_version,
            PrivateFile.object_key.is_not(None),
            Case.media.in_(("image", "video") if purpose == "video" else ("image",)),
        )
    )


def reusable_prompts(
    db: Session, tenant: str, category: str, purpose: UsagePurpose, identifiers: set[str]
) -> dict[str, str]:
    if not identifiers:
        return {}
    versions = db.scalars(
        select(TemplateVersion)
        .join(Template, Template.id == TemplateVersion.template_id)
        .where(
            Template.tenant_id == tenant,
            Template.enabled.is_(True),
            Template.published_version == TemplateVersion.number,
            TemplateVersion.content["category"].as_string() == category,
            TemplateVersion.content["purpose"].as_string() == purpose,
            TemplateVersion.content["case_prompt_reusable"].as_boolean().is_(True),
        )
        .order_by(Template.id)
    )
    prompts: dict[str, str] = {}
    for version in versions:
        content = TemplateContent.model_validate(version.content)
        if content.prompt and "[[ref:" not in content.prompt:
            for identifier in identifiers.intersection(content.case_ids):
                prompts.setdefault(identifier, content.prompt)
    return prompts


def compatible(item: Case, file: PrivateFile, category: str) -> bool:
    if item.category != category:
        return False
    return file.content_type == "video/mp4" or (
        file.content_type in IMAGE_TYPES and file.size_bytes <= 10 * 1024 * 1024
    )


@router.get("/featured")
def list_featured_cases(
    category: Category,
    purpose: UsagePurpose,
    identity: ActiveIdentity,
    db: Database,
    q: Annotated[str, Query(max_length=100)] = "",
    cursor: Annotated[str | None, Query(max_length=38)] = None,
) -> FeaturedCasePage:
    require_permission(identity, Permission.VIEW)
    tenant = identity.tenant.id
    rank = case((Case.category == category, 0), else_=1)
    query = eligible_cases(tenant, purpose)
    if q:
        query = query.where(
            or_(
                Case.name.contains(q, autoescape=True),
                Case.source.contains(q, autoescape=True),
            )
        )
    if cursor:
        group, separator, identifier = cursor.partition(":")
        if not separator or group not in {"0", "1"} or not identifier:
            raise HTTPException(422, "invalid_cursor")
        query = query.where(or_(rank > int(group), (rank == int(group)) & (Case.id > identifier)))
    page = db.execute(query.order_by(rank, Case.id).limit(31)).all()
    visible = page[:30]
    prompts = reusable_prompts(
        db, tenant, category, purpose, {item.id for item, _ in visible if item.category == category}
    )
    items = [
        FeaturedCase(
            **CaseView.model_validate(item, from_attributes=True).model_dump(),
            can_add_reference=compatible(item, file, category),
            can_import_prompt=item.id in prompts,
        )
        for item, file in visible
    ]
    last = visible[-1][0] if len(page) > 30 else None
    return FeaturedCasePage(
        items=items,
        next_cursor=f"{int(last.category != category)}:{last.id}" if last else None,
    )


@router.get("/{case_id}/prompt")
def featured_prompt(
    case_id: ResourceId,
    product_id: ResourceId,
    purpose: UsagePurpose,
    identity: ActiveIdentity,
    db: Database,
) -> FeaturedPrompt:
    require_permission(identity, Permission.CREATE)
    tenant = identity.tenant.id
    product = get_product(db, tenant, product_id)
    item = db.execute(
        eligible_cases(tenant, purpose).where(Case.id == case_id, Case.category == product.category)
    ).first()
    if item is None:
        raise HTTPException(404, "case_prompt_unavailable")
    prompt = reusable_prompts(db, tenant, product.category, purpose, {case_id}).get(case_id)
    if not prompt:
        raise HTTPException(404, "case_prompt_unavailable")
    return FeaturedPrompt(prompt=render_template_prompt(db, product, prompt, keep_fact_slots=True))
