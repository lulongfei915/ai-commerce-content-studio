import logging
from collections.abc import Iterator
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Annotated, BinaryIO
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import StreamingResponse
from sqlalchemy import Select, or_, select
from starlette.concurrency import run_in_threadpool
from starlette.requests import ClientDisconnect

from app.adapters.media_probe import InvalidMedia, MediaUnavailable
from app.adapters.object_storage import ObjectStorage, StorageUnavailable, get_object_storage
from app.modules.identity.domain import Permission
from app.modules.identity.security import (
    ActiveIdentity,
    AppSettings,
    Database,
    WriteIdentity,
    require_permission,
)
from app.modules.products.models import ProductPhotoBinding

from .models import PrivateFile
from .preview import image_preview
from .schemas import MediaFile, UploadRequest, UploadReservation
from .service import (
    FileError,
    complete_upload,
    find_file,
    metadata,
    parse_byte_range,
    reserve_file,
    store_upload,
    upload_target,
)

router = APIRouter(prefix="/files", tags=["私有媒体"])
logger = logging.getLogger(__name__)


def get_storage() -> ObjectStorage:
    try:
        return get_object_storage()
    except StorageUnavailable as exc:
        raise HTTPException(503, "storage_unavailable") from exc


Storage = Annotated[ObjectStorage, Depends(get_storage)]


@router.post("/uploads", status_code=201, operation_id="createUpload")
def create_upload(
    data: UploadRequest,
    identity: WriteIdentity,
    db: Database,
    settings: AppSettings,
) -> UploadReservation:
    require_permission(identity, Permission.CREATE)
    try:
        return reserve_file(db, identity.tenant.id, identity.user.id, data, settings)
    except FileError as exc:
        raise HTTPException(exc.status, exc.code) from exc


def _personal_uploads(tenant: str, user: str, include_video: bool) -> Select[PrivateFile]:
    images = (
        PrivateFile.content_type.in_(("image/jpeg", "image/png", "image/webp"))
        & (PrivateFile.size_bytes <= 10 * 1024 * 1024)
    )
    return select(PrivateFile).where(
        PrivateFile.tenant_id == tenant,
        PrivateFile.created_by == user,
        PrivateFile.status == "ready",
        PrivateFile.width.is_not(None),
        PrivateFile.height.is_not(None),
        # Local uploads are stored under tenant/file; generated outputs use a separate prefix.
        PrivateFile.object_key.like(PrivateFile.tenant_id + "/" + PrivateFile.id + "/%"),
        ~select(ProductPhotoBinding.file_id).where(
            ProductPhotoBinding.tenant_id == tenant, ProductPhotoBinding.file_id == PrivateFile.id
        ).exists(),
        or_(images, PrivateFile.content_type == "video/mp4") if include_video else images,
    )


@router.get("/uploads", operation_id="listMyUploads")
def list_my_uploads(
    response: Response, identity: ActiveIdentity, db: Database, include_video: bool = False,
) -> list[MediaFile]:
    require_permission(identity, Permission.VIEW)
    response.headers["Cache-Control"] = "private, no-store"
    query = _personal_uploads(identity.tenant.id, identity.user.id, include_video)
    return [metadata(item) for item in db.scalars(query.order_by(
        PrivateFile.expires_at.desc(), PrivateFile.id,
    ))]


@router.get("/uploads/{file_id}/preview", response_class=Response, operation_id="previewMyUpload")
def preview_my_upload(
    file_id: str, request: Request, identity: ActiveIdentity, db: Database, storage: Storage,
    detailed: bool = False,
) -> Response:
    require_permission(identity, Permission.VIEW)
    query = _personal_uploads(identity.tenant.id, identity.user.id, True)
    item = db.scalar(query.where(PrivateFile.id == file_id))
    if item is None or item.object_key is None:
        raise HTTPException(404, "file_not_found")
    if item.content_type == "video/mp4":
        return stream_private_file(
            item, request, identity, db, storage, inline=True, permission=Permission.VIEW,
        )
    key = item.object_key
    db.rollback()
    return image_preview(storage, key, edge=2048 if detailed else 384)


@router.put(
    "/{file_id}/upload",
    status_code=204,
    operation_id="uploadFileContent",
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {
                "application/octet-stream": {"schema": {"type": "string", "format": "binary"}},
            },
        }
    },
)
async def put_content(
    file_id: str,
    request: Request,
    identity: WriteIdentity,
    db: Database,
    storage: Storage,
) -> Response:
    require_permission(identity, Permission.CREATE)
    try:
        target = await run_in_threadpool(
            upload_target, db, identity.tenant.id, identity.user.id, file_id
        )
        content_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
        if content_type not in {target.content_type, "application/octet-stream"}:
            raise FileError(415, "media_type_mismatch")
        announced = request.headers.get("content-length")
        if announced is not None and announced != str(target.size):
            raise FileError(413, "file_size_mismatch")
        with TemporaryDirectory(prefix="studio-media-") as directory:
            path = Path(directory) / "upload"
            count = 0
            with path.open("wb") as stream:
                async for chunk in request.stream():
                    count += len(chunk)
                    if count > target.size:
                        raise FileError(413, "file_size_mismatch")
                    if chunk:
                        await run_in_threadpool(stream.write, chunk)
            if count != target.size:
                raise FileError(400, "file_size_mismatch")
            await run_in_threadpool(store_upload, db, target, path, storage)
    except FileError as exc:
        raise HTTPException(exc.status, exc.code) from exc
    except InvalidMedia as exc:
        raise HTTPException(415, str(exc)) from exc
    except (MediaUnavailable, StorageUnavailable) as exc:
        raise HTTPException(503, "media_processing_unavailable") from exc
    except ClientDisconnect as exc:
        raise HTTPException(400, "upload_interrupted") from exc
    return Response(status_code=204)


@router.post("/{file_id}/complete", operation_id="completeUpload")
def complete(file_id: str, identity: WriteIdentity, db: Database) -> MediaFile:
    require_permission(identity, Permission.CREATE)
    try:
        return complete_upload(db, identity.tenant.id, identity.user.id, file_id)
    except FileError as exc:
        raise HTTPException(exc.status, exc.code) from exc


@router.get("/{file_id}", operation_id="getFileMetadata")
def get_metadata(
    file_id: str, response: Response, identity: ActiveIdentity, db: Database
) -> MediaFile:
    try:
        result = metadata(find_file(db, identity.tenant.id, file_id))
    except FileError as exc:
        raise HTTPException(exc.status, exc.code) from exc
    response.headers["Cache-Control"] = "private, no-store"
    return result


def _chunks(body: BinaryIO) -> Iterator[bytes]:
    with body:
        while chunk := body.read(256 * 1024):
            yield chunk


@router.get(
    "/{file_id}/content",
    operation_id="downloadFileContent",
    response_class=StreamingResponse,
    responses={
        200: {
            "content": {
                "application/octet-stream": {"schema": {"type": "string", "format": "binary"}}
            }
        },
        206: {"description": "经授权的部分内容"},
    },
)
def download(
    file_id: str,
    request: Request,
    identity: ActiveIdentity,
    db: Database,
    storage: Storage,
) -> StreamingResponse:
    from app.modules.creation.models import CreationOutput

    if db.scalar(select(CreationOutput.id).where(CreationOutput.file_id == file_id).limit(1)):
        raise HTTPException(404, "use_adopted_delivery")
    try:
        item = find_file(db, identity.tenant.id, file_id)
    except FileError as exc:
        raise HTTPException(exc.status, exc.code) from exc
    if item.content_type.startswith("audio/"):
        raise HTTPException(404, "use_canvas_audio")
    return stream_private_file(item, request, identity, db, storage)


def stream_private_file(
    item: PrivateFile,
    request: Request,
    identity: ActiveIdentity,
    db: Database,
    storage: Storage,
    *,
    inline: bool = False,
    audit: tuple[str, str] | None = None,
    permission: Permission | None = None,
) -> StreamingResponse:
    try:
        if item.status != "ready" or item.object_key is None:
            raise FileError(404, "file_not_found")
        if not item.content_type.startswith("audio/"):
            metadata(item)
        default_permission = (
            Permission.VIEW if inline and identity.shared_studio else Permission.DOWNLOAD
        )
        require_permission(identity, permission or default_permission)
        tenant_id, user_id, key = identity.tenant.id, identity.user.id, item.object_key
        file_id, filename = item.id, item.filename
        size, content_type = item.size_bytes, item.content_type
        byte_range = parse_byte_range(request.headers.get("range"), size)
    except FileError as exc:
        headers = {"Content-Range": f"bytes */{item.size_bytes}"} if exc.status == 416 else None
        raise HTTPException(exc.status, exc.code, headers=headers) from exc
    if not audit:
        db.rollback()
    try:
        body = storage.read(key, byte_range)
    except StorageUnavailable as exc:
        raise HTTPException(503, "storage_unavailable") from exc
    if audit:
        from app.modules.identity.team import record

        record(db, identity, *audit)
        try:
            db.commit()
        except Exception:
            body.close()
            raise
    disposition = "inline" if inline else "attachment"
    headers = {
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, no-store",
        "Content-Disposition": f"{disposition}; filename*=UTF-8''{quote(filename, safe='')}",
        "Content-Length": str(size),
        "X-Content-Type-Options": "nosniff",
    }
    if byte_range is not None:
        start, end = byte_range
        headers.update(
            {
                "Content-Range": f"bytes {start}-{end}/{size}",
                "Content-Length": str(end - start + 1),
            }
        )
    logger.info("private file read tenant=%s user=%s file=%s", tenant_id, user_id, file_id)
    return StreamingResponse(
        _chunks(body),
        status_code=206 if byte_range else 200,
        media_type=content_type,
        headers=headers,
    )
