from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, Field, model_validator

from app.modules.assets.schemas import MediaFile
from app.modules.products.schemas import ResourceId, WriteSchema

ToolKind = Literal["image-reverse", "video-reverse", "image-edit", "video-remake", "video-edit"]
ToolStatus = Literal["processing", "ready", "failed", "saved", "discarded"]
MediaKind = Literal["image", "video", "audio"]
Coordinate = Annotated[float, Field(ge=0, le=1)]
Point = tuple[Coordinate, Coordinate]


class ToolSource(WriteSchema):
    kind: Literal["upload", "photo", "reference"]
    id: ResourceId
    version: int = Field(ge=1)


class ToolRegion(WriteSchema):
    kind: Literal["box", "brush"]
    points: list[Point] = Field(min_length=1, max_length=160)

    @model_validator(mode="after")
    def check_box(self) -> "ToolRegion":
        if self.kind == "box":
            if len(self.points) != 2:
                raise ValueError("box requires two points")
            (x1, y1), (x2, y2) = self.points
            if abs(x2 - x1) < 0.005 or abs(y2 - y1) < 0.005:
                raise ValueError("box is too small")
        return self


class ToolReplacements(WriteSchema):
    object: ToolSource | None = None
    person: ToolSource | None = None
    scene: ToolSource | None = None
    audio: ToolSource | None = None


class ToolContext(WriteSchema):
    task_id: ResourceId | None = None
    product_id: ResourceId | None = None
    draft_id: ResourceId | None = None


class ToolRequest(ToolContext):
    request_id: UUID
    kind: ToolKind
    source: ToolSource
    prompt: str = Field(default="", max_length=2500)
    regions: list[ToolRegion] = Field(default_factory=list, max_length=8)
    references: list[ToolSource] = Field(default_factory=list, max_length=3)
    replacements: ToolReplacements | None = None

    @model_validator(mode="after")
    def check_options(self) -> "ToolRequest":
        if self.kind == "image-edit":
            if not (self.prompt and self.regions):
                raise ValueError("image edit requires regions and a prompt")
        elif self.regions:
            raise ValueError("regions are only accepted for image edit")
        if self.kind == "video-edit" and not self.prompt:
            raise ValueError("video edit requires a prompt")
        if self.kind == "video-remake":
            if not self.replacements or not self.replacements.model_dump(exclude_none=True):
                raise ValueError("at least one replacement is required")
        elif self.replacements is not None:
            raise ValueError("replacements are only accepted for video remake")
        if self.references and self.kind not in {"image-edit", "video-edit"}:
            raise ValueError("supplemental references are only accepted for editing")
        return self


class ToolView(BaseModel):
    id: str
    kind: ToolKind
    status: ToolStatus
    suggestion: str | None = None
    summary: str | None = None
    error: str | None = None
    previewable: bool = False
    file: MediaFile | None = None
