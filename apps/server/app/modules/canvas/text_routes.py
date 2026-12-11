from typing import Annotated

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import select

from app.adapters.ark_text import ArkTextError, generate_answer
from app.modules.identity.domain import Permission
from app.modules.identity.security import Database, WriteIdentity, require_permission
from app.modules.products.schemas import WriteSchema
from app.modules.tasks.service import get_task
from app.shared.config import get_settings
from app.shared.entitlements import require_paid_calls
from app.shared.studio_errors import check_version

from .models import CanvasLayout, CanvasTextNode
from .schemas import TextNodeContent

router = APIRouter(prefix="/text")


class TextNodeCreated(BaseModel):
    id: str


class TextGenerationRequest(WriteSchema):
    expected_version: int = Field(ge=1)
    question: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=6000)
    ]


def get_text_node(db: Database, tenant: str, task_id: str, node_id: str) -> CanvasTextNode:
    node = db.scalar(select(CanvasTextNode).where(
        CanvasTextNode.tenant_id == tenant, CanvasTextNode.task_id == task_id,
        CanvasTextNode.id == node_id,
    ).with_for_update().execution_options(populate_existing=True))
    if node is None:
        raise HTTPException(404, "canvas_node_not_found")
    return node


@router.post("", status_code=201)
def create_text(task_id: str, identity: WriteIdentity, db: Database) -> TextNodeCreated:
    require_permission(identity, Permission.CREATE)
    tenant = identity.tenant.id
    get_task(db, tenant, task_id, lock=True)
    node = CanvasTextNode(tenant_id=tenant, task_id=task_id)
    db.add(node)
    db.commit()
    return TextNodeCreated(id=node.id)


@router.post("/{node_id}/generate")
def generate_text(
    task_id: str, node_id: str, data: TextGenerationRequest, identity: WriteIdentity, db: Database,
) -> TextNodeContent:
    require_permission(identity, Permission.CREATE)
    tenant = identity.tenant.id
    get_task(db, tenant, task_id, lock=True)
    node = get_text_node(db, tenant, task_id, node_id)
    check_version(node.version, data.expected_version)
    layout = db.get(CanvasLayout, (tenant, task_id))
    if layout and any(point["id"] == f"creation:{node_id}" and point.get("hidden")
                      for point in layout.positions):
        raise HTTPException(409, "canvas_text_hidden")
    settings = get_settings()
    require_paid_calls(settings)
    api_key = settings.ark_api_key.get_secret_value().strip() if settings.ark_api_key else ""
    if not api_key:
        raise HTTPException(503, "text_provider_not_configured")
    # Release the database connection while awaiting the provider, then recheck the revision.
    db.rollback()
    try:
        answer = generate_answer(settings, api_key, data.question)
    except ArkTextError as cause:
        code = str(cause)
        raise HTTPException(504 if code == "text_generation_timeout" else 502, code) from cause
    get_task(db, tenant, task_id, lock=True)
    node = get_text_node(db, tenant, task_id, node_id)
    check_version(node.version, data.expected_version)
    node.question, node.answer = data.question, answer
    node.version += 1
    db.commit()
    return TextNodeContent.model_validate(node, from_attributes=True)
