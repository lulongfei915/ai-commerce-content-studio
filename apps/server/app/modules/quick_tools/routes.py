from datetime import datetime, timedelta
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import cast

import httpx
from fastapi import APIRouter, HTTPException, Request, Response
from sqlalchemy import select

from app.adapters.ark_image import ArkImageError
from app.adapters.ark_video import ArkVideoClient, ArkVideoError
from app.adapters.media_probe import InvalidMedia, MediaUnavailable, inspect_media
from app.adapters.object_storage import ObjectStorage, StorageUnavailable
from app.adapters.vision import AssistanceModelUnconfigured, assistance_model
from app.modules.assets.models import PrivateFile
from app.modules.assets.preview import image_preview
from app.modules.assets.routes import Storage, stream_private_file
from app.modules.assets.schemas import MediaFile
from app.modules.assets.service import metadata
from app.modules.creation.service import get_creation
from app.modules.execution.runner import download
from app.modules.execution.service import lock_budget, require_budget
from app.modules.identity.domain import Permission
from app.modules.identity.models import new_id
from app.modules.identity.security import (
    ActiveIdentity,
    AppSettings,
    Database,
    WriteIdentity,
    require_permission,
)
from app.modules.identity.service import Identity
from app.shared.entitlements import PaidCallBlocked

from . import provider
from .models import QuickToolRun
from .schemas import MediaKind, ToolContext, ToolKind, ToolRequest, ToolSource, ToolStatus, ToolView
from .sources import source_file, upload_file

router = APIRouter(prefix="/quick-tools", tags=["快捷工具"])
RUN_EXPIRY = timedelta(hours=24)
TEMP_PREVIEW_EXPIRY = timedelta(days=2)
POLL_INTERVAL = timedelta(seconds=3)


def view(run: QuickToolRun, saved: PrivateFile | None = None) -> ToolView:
    return ToolView(
        id=run.id,
        kind=cast(ToolKind, run.kind),
        status=cast(ToolStatus, run.status),
        suggestion=run.suggestion,
        summary=run.summary,
        error=run.error,
        previewable=run.preview is not None,
        file=metadata(saved) if saved else None,
    )


def own(db: Database, identity: Identity, identifier: str) -> QuickToolRun:
    require_permission(identity, Permission.CREATE)
    run = db.scalar(
        select(QuickToolRun)
        .where(
            QuickToolRun.tenant_id == identity.tenant.id,
            QuickToolRun.user_id == identity.user.id,
            QuickToolRun.id == identifier,
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if run is None:
        raise HTTPException(404, "quick_tool_not_found")
    return run


def preview_file(run: QuickToolRun) -> PrivateFile:
    if not run.preview:
        raise HTTPException(404, "quick_tool_preview_unavailable")
    return PrivateFile(
        id=run.id,
        tenant_id=run.tenant_id,
        created_by=run.user_id,
        status="ready",
        version=1,
        expires_at=datetime.utcnow(),
        **run.preview,
    )


def store_preview(
    storage: ObjectStorage,
    run: QuickToolRun,
    body: bytes,
    video: bool,
) -> None:
    ext, mime = ("mp4", "video/mp4") if video else ("png", "image/png")
    with TemporaryDirectory(prefix="studio-tool-result-") as folder:
        path = Path(folder) / f"preview.{ext}"
        path.write_bytes(body)
        info = inspect_media(path, mime, max_video_edge=6000)
    key = f"{run.tenant_id}/{run.id}/quick-tool.{ext}"
    storage.put(key, BytesIO(body), mime, len(body))
    run.preview = {
        "filename": f"{'视频编辑' if video else '精准编辑'}-{run.id[:8]}.{ext}",
        "content_type": mime,
        "size_bytes": len(body),
        "width": info.width,
        "height": info.height,
        "duration_seconds": info.duration_seconds,
        "object_key": key,
    }
    run.status = "ready"


def expire(run: QuickToolRun, now: datetime, settings: AppSettings) -> None:
    ttl = (
        RUN_EXPIRY
        if run.provider_id
        else timedelta(
            seconds=max(300, settings.ark_timeout_seconds * 3),
        )
    )
    if run.status == "processing" and now - run.created_at > ttl:
        run.status, run.error = "failed", "quick_tool_status_unknown"


def clear_preview(storage: ObjectStorage, run: QuickToolRun) -> None:
    if run.status == "ready" and run.preview:
        storage.delete(run.preview["object_key"])
        run.preview, run.status = None, "discarded"


@router.post("", status_code=201)
def start_tool(
    data: ToolRequest,
    identity: WriteIdentity,
    db: Database,
    storage: Storage,
    settings: AppSettings,
) -> ToolView:
    require_permission(identity, Permission.CREATE)
    tenant, user = identity.tenant.id, identity.user.id
    now = datetime.utcnow()
    fingerprint = sha256(data.model_dump_json().encode()).hexdigest()
    lock_budget(db, tenant)
    runs = select(QuickToolRun).where(
        QuickToolRun.tenant_id == tenant,
        QuickToolRun.user_id == user,
    )
    previous = db.scalar(
        runs.where(QuickToolRun.request_id == str(data.request_id)).with_for_update()
    )
    if previous is not None:
        if previous.fingerprint != fingerprint:
            raise HTTPException(409, "quick_tool_request_changed")
        expire(previous, now, settings)
        reply = view(
            previous, db.get(PrivateFile, previous.id) if previous.status == "saved" else None
        )
        db.commit()
        return reply
    for pending in db.scalars(runs.where(QuickToolRun.status == "processing").with_for_update()):
        expire(pending, now, settings)
        if pending.status == "processing":
            raise HTTPException(409, {"code": "quick_tool_active", "item_id": pending.id})

    base: MediaKind = "image" if data.kind.startswith("image-") else "video"
    source = source_file(db, identity, data, data.source, {base}, "source")
    allowed: set[MediaKind] = {"image"} if base == "image" else {"image", "video", "audio"}
    refs = [
        source_file(db, identity, data, ref, allowed, f"references.{index}")
        for index, ref in enumerate(data.references)
    ]
    replacements = {}
    if data.replacements:
        for key in provider.REPLACEMENT_LABELS:
            ref = getattr(data.replacements, key)
            if ref:
                replacements[key] = source_file(
                    db,
                    identity,
                    data,
                    ref,
                    {"audio"} if key == "audio" else {"image", "video"},
                    f"replacements.{key}",
                )
    inputs = provider.ToolInputs(source, refs, replacements)
    provider.validate_inputs(data, inputs, settings)
    reverse = data.kind.endswith("-reverse")
    if not settings.ark_api_key or not settings.ark_api_key.get_secret_value().strip():
        raise HTTPException(503, "quick_tool_model_not_configured")
    if reverse and not assistance_model(settings, reference=True):
        raise HTTPException(503, "assistance_model_not_configured")
    video = base == "video" and not reverse
    image = base == "image" and not reverse
    amount = (
        settings.assistance_ceiling_cents
        if reverse
        else settings.video_ceiling_cents
        if video
        else settings.image_ceiling_cents
    )
    require_budget(db, tenant, settings, amount, for_image=image, for_video=video)
    for previous in db.scalars(
        runs.where(
            QuickToolRun.status == "ready",
            QuickToolRun.preview.is_not(None),
            QuickToolRun.created_at < now - TEMP_PREVIEW_EXPIRY,
        )
        .limit(10)
        .with_for_update()
    ):
        try:
            clear_preview(storage, previous)
        except StorageUnavailable:
            continue
    run = QuickToolRun(
        id=new_id(),
        request_id=str(data.request_id),
        tenant_id=tenant,
        user_id=user,
        fingerprint=fingerprint,
        kind=data.kind,
        budget="assistance" if reverse else base,
        reserved_cents=amount,
        status="processing",
        created_at=now,
    )
    db.add(run)
    db.commit()

    try:
        result = provider.process(storage, settings, data, inputs)
        run.provider_id = result.id[:128] if result.id else None
        if result.suggestion is not None:
            run.status, run.suggestion, run.summary = "ready", result.suggestion, result.summary
        elif result.image is not None:
            store_preview(storage, run, result.image, video=False)
        else:
            run.next_poll = datetime.utcnow() + POLL_INTERVAL
    except (HTTPException, PaidCallBlocked, AssistanceModelUnconfigured) as exc:
        detail = exc.detail if isinstance(exc, HTTPException) else str(exc)
        run.status, run.error, run.reserved_cents = "failed", str(detail)[:80], 0
    except (
        ArkImageError,
        ArkVideoError,
        httpx.HTTPError,
        StorageUnavailable,
        MediaUnavailable,
        InvalidMedia,
        ValueError,
        OSError,
        KeyError,
        IndexError,
        TypeError,
    ) as exc:
        run.status, run.error = "failed", "quick_tool_processing_failed"
        if isinstance(exc, (ArkImageError, ArkVideoError)) and exc.category in {
            "configuration",
            "authentication",
            "invalid_request",
            "rate_limited",
        }:
            run.reserved_cents = 0
        elif isinstance(exc, httpx.HTTPStatusError) and exc.response.status_code in {
            400,
            401,
            403,
            429,
        }:
            run.reserved_cents = 0
    db.commit()
    return view(run)


@router.post("/{run_id}/poll")
def poll_tool(
    run_id: str,
    identity: WriteIdentity,
    db: Database,
    storage: Storage,
    settings: AppSettings,
) -> ToolView:
    run = own(db, identity, run_id)
    now = datetime.utcnow()
    expire(run, now, settings)
    if (
        run.status == "processing"
        and run.provider_id
        and (not run.next_poll or run.next_poll <= now)
    ):
        run.next_poll = now + POLL_INTERVAL
        try:
            with ArkVideoClient(settings) as client:
                result = client.get_task(run.provider_id)
            if result.status == "succeeded" and result.video_url:
                body = download(str(result.video_url), settings.max_video_bytes)
                store_preview(storage, run, body, video=True)
            elif result.status not in {"queued", "running"}:
                run.status, run.error = "failed", "quick_tool_processing_failed"
        except (ArkVideoError, httpx.RequestError, StorageUnavailable, MediaUnavailable):
            db.commit()
            raise HTTPException(503, "quick_tool_poll_failed") from None
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code not in (401, 403, 404, 410):
                db.commit()
                raise HTTPException(503, "quick_tool_poll_failed") from exc
            run.status, run.error = "failed", "quick_tool_preview_unavailable"
        except (InvalidMedia, ValueError, OSError):
            run.status, run.error = "failed", "quick_tool_preview_unavailable"
    db.commit()
    return view(run, db.get(PrivateFile, run.id) if run.status == "saved" else None)


@router.get("/current/{draft_id}/{reference_id}/preview", response_class=Response)
def tool_reference_preview(
    draft_id: str,
    reference_id: str,
    version: int,
    request: Request,
    identity: ActiveIdentity,
    db: Database,
    storage: Storage,
) -> Response:
    require_permission(identity, Permission.CREATE)
    draft = get_creation(db, identity.tenant.id, draft_id, user=identity.user.id)
    file = source_file(
        db,
        identity,
        ToolContext(task_id=draft.task_id, product_id=draft.product_id, draft_id=draft.id),
        ToolSource(kind="reference", id=reference_id, version=version),
        {"image", "video"},
        "source",
    )
    if file.content_type == "video/mp4":
        return stream_private_file(
            file,
            request,
            identity,
            db,
            storage,
            inline=True,
            permission=Permission.CREATE,
        )
    key = file.object_key
    assert key
    db.rollback()
    return image_preview(storage, key, edge=2048)


@router.get("/uploads/{file_id}/preview", response_class=Response)
def tool_upload_preview(
    file_id: str,
    request: Request,
    identity: ActiveIdentity,
    db: Database,
    storage: Storage,
) -> Response:
    require_permission(identity, Permission.CREATE)
    file = upload_file(db, identity, file_id)
    if file is None:
        raise HTTPException(404, "file_not_found")
    return stream_private_file(
        file, request, identity, db, storage, inline=True, permission=Permission.CREATE
    )


@router.get("/{run_id}/preview", response_class=Response)
def tool_preview(
    run_id: str,
    request: Request,
    identity: ActiveIdentity,
    db: Database,
    storage: Storage,
) -> Response:
    run = own(db, identity, run_id)
    return stream_private_file(
        preview_file(run), request, identity, db, storage, inline=True, permission=Permission.CREATE
    )


@router.post("/{run_id}/save")
def save_tool(run_id: str, identity: WriteIdentity, db: Database) -> MediaFile:
    run = own(db, identity, run_id)
    if run.status == "saved":
        current = db.get(PrivateFile, run.id)
        if current is not None:
            return metadata(current)
    if run.status != "ready" or not run.preview:
        raise HTTPException(409, "quick_tool_preview_unavailable")
    file = preview_file(run)
    db.add(file)
    run.status = "saved"
    db.commit()
    return metadata(file)


@router.delete("/{run_id}/preview", status_code=204)
def discard_tool_preview(
    run_id: str, identity: WriteIdentity, db: Database, storage: Storage
) -> Response:
    run = own(db, identity, run_id)
    try:
        clear_preview(storage, run)
    except StorageUnavailable as exc:
        raise HTTPException(503, "storage_unavailable") from exc
    db.commit()
    return Response(status_code=204)
