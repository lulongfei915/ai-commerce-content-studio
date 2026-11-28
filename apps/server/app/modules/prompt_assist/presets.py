import re
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import ColumnElement, and_, select

from app.modules.identity.domain import Permission
from app.modules.identity.models import Membership
from app.modules.identity.security import (
    ActiveIdentity,
    Database,
    WriteIdentity,
    require_permission,
)
from app.modules.identity.service import Identity
from app.modules.products.schemas import WriteSchema
from app.modules.templates.schemas import VersionInput
from app.shared.studio_errors import check_version

from .models import PromptPreset, PromptPresetHistory
from .routes import official_cards

router = APIRouter(prefix="/prompt-presets", tags=["预设提示词"])
Source = Literal["personal", "official"]
REFERENCE_TAG = re.compile(r"\[\[ref:[^\]\r\n]+\]\]")


class PresetInput(WriteSchema):
    title: str = Field(min_length=1, max_length=80)
    prompt: str = Field(min_length=1, max_length=6000)

    @field_validator("title", "prompt", mode="before")
    @classmethod
    def trim(cls, value: object) -> object:
        if isinstance(value, str):
            if "\0" in value:
                raise ValueError("plain_text_required")
            return value.strip()
        return value

    @field_validator("prompt")
    @classmethod
    def reject_reference_tags(cls, value: str) -> str:
        if REFERENCE_TAG.search(value):
            raise ValueError("draft_reference_not_allowed")
        return value


class PresetUpdate(PresetInput, VersionInput):
    pass


class PresetView(BaseModel):
    id: str
    version: int
    title: str
    prompt: str
    source: Source
    media: Literal["image", "video"] | None = None


class PresetUse(WriteSchema):
    id: str = Field(min_length=1, max_length=36)
    source: Source


def owner(identity: Identity) -> tuple[str, str]:
    require_permission(identity, Permission.CREATE)
    return identity.tenant.id, identity.user.id


def personal_scope(tenant: str, user: str) -> ColumnElement[bool]:
    return and_(PromptPreset.tenant_id == tenant, PromptPreset.user_id == user)


def own_preset(db: Database, key: tuple[str, str], identifier: str) -> PromptPreset:
    preset = db.scalar(
        select(PromptPreset).where(personal_scope(*key), PromptPreset.id == identifier)
        .with_for_update()
    )
    if not preset:
        raise HTTPException(404, "prompt_preset_not_found")
    return preset


def personal_view(preset: PromptPreset) -> PresetView:
    return PresetView(
        id=preset.id, version=preset.version, title=preset.title, prompt=preset.prompt,
        source="personal",
    )


def lock_history(db: Database, key: tuple[str, str]) -> PromptPresetHistory | None:
    # Serialize writes even before the first history row exists.
    db.get(Membership, key, with_for_update=True)
    return db.get(PromptPresetHistory, key, with_for_update=True)


@router.get("")
def list_presets(identity: ActiveIdentity, db: Database) -> list[PresetView]:
    query = (
        select(PromptPreset)
        .where(personal_scope(*owner(identity)))
        .order_by(PromptPreset.updated_at.desc(), PromptPreset.id)
    )
    return [personal_view(preset) for preset in db.scalars(query)]


@router.post("", status_code=201)
def create_preset(data: PresetInput, identity: WriteIdentity, db: Database) -> PresetView:
    tenant, user = owner(identity)
    preset = PromptPreset(tenant_id=tenant, user_id=user, **data.model_dump())
    db.add(preset)
    db.commit()
    return personal_view(preset)


@router.get("/recent")
def list_recent(identity: ActiveIdentity, db: Database) -> list[PresetView]:
    key = owner(identity)
    history = db.get(PromptPresetHistory, key)
    if not history:
        return []
    ids = [entry["id"] for entry in history.entries if entry["source"] == "personal"]
    query = select(PromptPreset).where(personal_scope(*key), PromptPreset.id.in_(ids))
    mine = {
        preset.id: personal_view(preset)
        for preset in db.scalars(query)
    }
    official = {
        card.id: PresetView(**card.model_dump(), source="official") for card in official_cards()
    }
    result = []
    for entry in history.entries:
        preset = (mine if entry["source"] == "personal" else official).get(entry["id"])
        if preset:
            result.append(preset)
    return result


@router.post("/recent", status_code=204)
def record_use(data: PresetUse, identity: WriteIdentity, db: Database) -> None:
    key = owner(identity)
    history = lock_history(db, key)
    if data.source == "personal":
        own_preset(db, key, data.id)
    elif not any(card.id == data.id for card in official_cards()):
        raise HTTPException(404, "prompt_preset_not_found")
    entry = data.model_dump()
    if history is None:
        db.add(PromptPresetHistory(tenant_id=key[0], user_id=key[1], entries=[entry]))
    else:
        history.entries = [entry, *(item for item in history.entries if item != entry)][:30]
    db.commit()


@router.patch("/{identifier}")
def update_preset(
    identifier: str, data: PresetUpdate, identity: WriteIdentity, db: Database
) -> PresetView:
    preset = own_preset(db, owner(identity), identifier)
    check_version(preset.version, data.expected_version)
    preset.title, preset.prompt = data.title, data.prompt
    preset.version += 1
    db.commit()
    return personal_view(preset)


@router.delete("/{identifier}", status_code=204)
def delete_preset(
    identifier: str,
    expected_version: Annotated[int, Query(ge=1)],
    identity: WriteIdentity,
    db: Database,
) -> None:
    key = owner(identity)
    history = lock_history(db, key)
    preset = own_preset(db, key, identifier)
    check_version(preset.version, expected_version)
    if history:
        entry = {"id": identifier, "source": "personal"}
        history.entries = [item for item in history.entries if item != entry]
    db.delete(preset)
    db.commit()
