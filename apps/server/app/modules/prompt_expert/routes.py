from typing import Literal

from fastapi import APIRouter, Response

from app.modules.assets.routes import Storage
from app.modules.creation.schemas import CreationView
from app.modules.identity.domain import Permission
from app.modules.identity.security import (
    AppSettings,
    Database,
    WriteIdentity,
    require_permission,
)

from .documents import MIME, markdown, word
from .generation import generate
from .imports import ImportPreview, get_run, import_prompts, preview
from .schemas import EditedPrompts, Generate, GenerationResult, ImportPrompts

router = APIRouter(prefix="/prompt-expert", tags=["提示词专家"])


@router.post("/generate", status_code=201)
def generate_expert_prompts(
    data: Generate,
    identity: WriteIdentity,
    db: Database,
    storage: Storage,
    settings: AppSettings,
) -> GenerationResult:
    require_permission(identity, Permission.CREATE)
    return generate(data, identity, db, storage, settings)


@router.post("/export/{extension}", response_class=Response)
def export_expert_prompts(
    extension: Literal["md", "docx"],
    data: EditedPrompts,
    identity: WriteIdentity,
) -> Response:
    require_permission(identity, Permission.CREATE)
    return Response(
        markdown(data.items) if extension == "md" else word(data.items),
        media_type="text/markdown; charset=utf-8" if extension == "md" else MIME,
        headers={"Content-Disposition": f'attachment; filename="prompts.{extension}"'},
    )


@router.post("/{run_id}/imports/preview")
def preview_expert_import(
    run_id: str,
    data: ImportPrompts,
    identity: WriteIdentity,
    db: Database,
    settings: AppSettings,
) -> ImportPreview:
    require_permission(identity, Permission.CREATE)
    return preview(
        db,
        get_run(db, identity, run_id),
        data.position_id,
        data,
        data.destination,
        data.action,
        settings,
    )


@router.post("/{run_id}/imports", status_code=201)
def confirm_expert_import(
    run_id: str,
    data: ImportPrompts,
    identity: WriteIdentity,
    db: Database,
    settings: AppSettings,
) -> list[CreationView]:
    require_permission(identity, Permission.CREATE)
    return import_prompts(db, identity, get_run(db, identity, run_id), data, settings)
