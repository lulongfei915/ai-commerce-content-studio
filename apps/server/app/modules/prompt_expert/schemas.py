import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from typing_extensions import Self

from app.modules.creation.batch_prompt_imports import Media, PromptImageBinding
from app.modules.products.schemas import ResourceId, WriteSchema

Kind = Literal[
    "white", "spec", "selling", "scene", "detail", "comparison", "main-set", "detail-set", "video"
]
MAX_ITEMS = 12
MAX_IMAGES = 8


class Source(WriteSchema):
    id: ResourceId
    version: int = Field(ge=1)


class Generate(WriteSchema):
    task_id: ResourceId
    product_id: ResourceId
    media: Media
    mode: Literal["requirements", "reference"]
    kind: Kind
    platform: Literal["domestic", "crossborder"] | None = None
    requirements: str = Field(default="", max_length=2000)
    count: int = Field(default=1, ge=1, le=MAX_ITEMS)
    references: list[Source] = Field(default_factory=list, max_length=MAX_IMAGES)

    @model_validator(mode="after")
    def check_mode(self) -> Self:
        if self.media == "video" and self.mode == "reference":
            self.count = 1
            self.platform = None
        elif self.platform is None:
            raise ValueError("expert_platform_required")
        if (self.kind == "video") != (self.media == "video"):
            raise ValueError("expert_media_mismatch")
        if self.kind not in ("main-set", "detail-set", "video") and self.count != 1:
            raise ValueError("expert_count_mismatch")
        if self.kind in ("main-set", "detail-set") and self.count < 2:
            raise ValueError("expert_count_mismatch")
        if (
            (self.mode == "reference") != bool(self.references)
            or (self.kind not in ("main-set", "detail-set") and len(self.references) > 1)
            or len({source.id for source in self.references}) != len(self.references)
        ):
            raise ValueError("expert_reference_invalid")
        return self


class PromptItem(WriteSchema):
    model_config = ConfigDict(str_strip_whitespace=False)

    title: str = Field(max_length=80)
    prompt: str = Field(max_length=6000)

    @field_validator("title", "prompt")
    @classmethod
    def clean_text(cls, value: str) -> str:
        value = value.replace("\r\n", "\n").replace("\r", "\n").strip()
        if (
            not value
            or re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]", value)
            or any(marker in value for marker in ("[[ref:", "\u2028", "\u2029", "\x85"))
        ):
            raise ValueError("expert_text_invalid")
        return value


class EditedPrompts(WriteSchema):
    items: list[PromptItem] = Field(min_length=1, max_length=MAX_ITEMS)


class GenerationResult(EditedPrompts):
    id: str
    fact_version: int
    bindings: list[PromptImageBinding]
    guidance: list[str]


class ImportPrompts(EditedPrompts):
    position_id: ResourceId
    idempotency_key: str = Field(min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")
    destination: Literal["quick", "batch"]
    action: Literal["append", "replace"] = "replace"
    expected_version: int | None = Field(default=None, ge=1)
    ratio: Literal["1:1", "3:4", "9:16", "16:9"] | None = None


class ImportSpecification(BaseModel):
    ratio: str
    resolution: str
    duration: int | None = None
    model: str
