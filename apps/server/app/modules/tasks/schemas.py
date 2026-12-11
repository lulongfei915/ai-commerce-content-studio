from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.modules.products.schemas import ProductResponse, ResourceId, WriteSchema

Purpose = Literal["main", "detail", "video"]
TaskLifecycleAction = Literal["delete", "archive", "restore"]
TaskLifecycleReason = Literal[
    "not_task_owner", "task_delivery_incomplete", "task_not_draft", "restore_requires_supervisor",
]


class TaskLifecycleChange(WriteSchema):
    action: TaskLifecycleAction
    expected_version: int = Field(ge=1)


class TaskScope(WriteSchema):
    product_ids: list[ResourceId] = Field(min_length=1, max_length=50)
    contents: list[Purpose] = Field(min_length=1, max_length=3)


class TaskCreate(TaskScope):
    name: str | None = Field(default=None, max_length=200)


class TaskNameSuggestion(BaseModel):
    name: str


class TaskProductAdd(WriteSchema):
    expected_version: int = Field(ge=1)
    product_ids: list[ResourceId] = Field(min_length=1, max_length=50)


class TaskUpdate(WriteSchema):
    expected_version: int = Field(ge=1)
    name: str = Field(min_length=1, max_length=200)


class PositionResponse(BaseModel):
    id: str
    product_id: str
    purpose: Purpose
    status: str
    sequence: int | None = None
    module: str | None = None
    ratio: str | None = None
    resolution: str | None = None
    duration: int | None = None


class TaskSummary(BaseModel):
    id: str
    name: str
    status: str
    version: int


class TaskResponse(TaskSummary):
    products: list[ProductResponse]
    positions: list[PositionResponse]


class TaskListProduct(BaseModel):
    name: str
    sku: str
    id: str | None = None
    cover_file_id: str | None = None


class TaskListProgress(BaseModel):
    in_progress: int = 0
    pending_review: int = 0
    approved: int = 0
    adopted: int = 0
    positions: int = 0


class TaskListItem(TaskSummary):
    created_at: datetime
    products: list[TaskListProduct]
    contents: list[Purpose]
    progress: TaskListProgress
    lifecycle_action: TaskLifecycleAction | Literal["blocked"] | None = None
    lifecycle_reason: TaskLifecycleReason | None = None


class TaskList(BaseModel):
    items: list[TaskListItem]
    next_cursor: str | None = None
