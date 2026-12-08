from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.assets.models import PrivateFile
from app.modules.cases.models import Case
from app.modules.cases.service import ready_file
from app.modules.creation.references import IMAGE_TYPES, resolve_reference
from app.modules.creation.schemas import ReferenceInput
from app.modules.creation.service import get_creation, member_product, view
from app.modules.identity.service import Identity
from app.modules.products.models import ProductPhotoBinding
from app.modules.tasks.service import get_task
from app.shared.studio_errors import reject

from .schemas import MediaKind, ToolContext, ToolSource

AUDIO_TYPES = {"audio/mpeg", "audio/wav"}


def upload_file(db: Session, identity: Identity, identifier: str) -> PrivateFile | None:
    tenant = identity.tenant.id
    return db.scalar(
        select(PrivateFile).where(
            PrivateFile.id == identifier,
            PrivateFile.tenant_id == tenant,
            PrivateFile.created_by == identity.user.id,
            PrivateFile.status == "ready",
            PrivateFile.object_key.like(PrivateFile.tenant_id + "/" + PrivateFile.id + "/%"),
            ~select(ProductPhotoBinding.file_id)
            .where(
                ProductPhotoBinding.tenant_id == tenant,
                ProductPhotoBinding.file_id == PrivateFile.id,
            )
            .exists(),
            ~select(Case.id)
            .where(Case.tenant_id == tenant, Case.file_id == PrivateFile.id)
            .exists(),
        )
    )


def source_file(
    db: Session,
    identity: Identity,
    data: ToolContext,
    source: ToolSource,
    media: set[MediaKind],
    field: str,
) -> PrivateFile:
    tenant = identity.tenant.id
    if source.kind == "upload":
        file = upload_file(db, identity, source.id)
        if file is None:
            reject(field, "reference_not_ready")
    else:
        if not data.task_id or not data.product_id:
            reject(field, "reference_not_ready")
        get_task(db, tenant, data.task_id)
        product = member_product(db, tenant, data.task_id, data.product_id)
        if source.kind == "photo":
            resolved = resolve_reference(
                db,
                product,
                ReferenceInput(kind="upload", source_id=source.id, usage="product"),
                field,
                "main",
            )
        else:
            if not data.draft_id:
                reject(field, "reference_not_ready")
            draft = get_creation(db, tenant, data.draft_id, user=identity.user.id)
            if (draft.entry, draft.task_id, draft.product_id) != (
                "quick",
                data.task_id,
                product.id,
            ):
                raise HTTPException(404, "creation_not_found")
            ref = next((ref for ref in view(draft).references if ref.id == source.id), None)
            if ref is None:
                reject(field, "reference_not_ready")
            resolved = resolve_reference(db, product, ref, field, draft.purpose, draft=draft)
            if (resolved.file_id, resolved.file_version, resolved.source_version) != (
                ref.file_id,
                ref.file_version,
                ref.source_version,
            ):
                reject(field, "reference_version_invalid")
        file = ready_file(db, tenant, resolved.file_id, field)
    if file.version != source.version:
        reject(field, "reference_version_invalid")
    if (
        ("image" in media and file.content_type in IMAGE_TYPES)
        or ("video" in media and file.content_type == "video/mp4")
        or ("audio" in media and file.content_type in AUDIO_TYPES)
    ):
        return file
    reject(field, "quick_tool_media_unsupported")
