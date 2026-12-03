import logging
from datetime import datetime, timedelta
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any, Literal

import httpx
from sqlalchemy.orm import Session

from app.adapters.ark_video import (
    ArkVideoClient,
    ArkVideoError,
    VideoGenerationRequest,
    VideoReference,
)
from app.adapters.media_probe import InvalidMedia, MediaUnavailable, inspect_media
from app.adapters.object_storage import ObjectStorage, S3Storage
from app.adapters.vision import data_url
from app.modules.assets.models import PrivateFile
from app.modules.creation.models import Creation, CreationOutput
from app.shared.config import Settings
from app.shared.entitlements import PaidCallBlocked, check_provider_send
from app.shared.generation_timing import generation_stage, log_duration

from .archive import commit_leased_step
from .models import Execution, ImageStep
from .runner import download, read_object
from .sources import verify_sources
from .video_capacity import VideoCapacity

logger = logging.getLogger(__name__)

REJECTED = {"configuration", "authentication", "invalid_request", "rate_limited"}
POLL_RETRY = {"provider_timeout", "provider_unavailable", "rate_limited", "invalid_response"}
VIDEO_PROVIDER_ERRORS = {
    "OutputVideoSensitiveContentDetected.PolicyViolation": "video_output_copyright_restricted",
}
VIDEO_VALIDATION_ERRORS = {
    "invalid_video", "media_type_mismatch", "unsupported_video_dimensions_or_duration",
    "invalid_result_url", "result_too_large", "video_result_url_unavailable",
}


class VideoResultDownloadFailed(Exception):
    pass


def reference_payload(
    storage: ObjectStorage, files: list[tuple[dict[str, Any], str, str]]
) -> list[VideoReference]:
    refs = []
    for ref, key, mime in files:
        role: Literal["first_frame", "last_frame", "reference_image", "reference_video"]
        if mime == "video/mp4":
            role = "reference_video"
        elif ref["usage"] in {"first_frame", "last_frame"}:
            role = ref["usage"]
        else:
            role = "reference_image"
        url = storage.provider_url(key) if isinstance(storage, S3Storage) else None
        if not url or not url.startswith("https://"):
            if role == "reference_video":
                raise ValueError("video_reference_storage_not_configured")
            url = data_url(mime, read_object(storage, key, 10 * 1024 * 1024))
        refs.append(VideoReference(role=role, url=url))
    return refs


def save_result(
    db: Session, job: Execution, output: CreationOutput, step: ImageStep,
    storage: ObjectStorage, settings: Settings, now: datetime,
) -> None:
    try:
        body = download(step.result_url or "", settings.max_video_bytes)
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code in (401, 403, 404, 410):
            raise InvalidMedia("video_result_url_unavailable") from exc
        raise VideoResultDownloadFailed from exc
    except httpx.RequestError as exc:
        raise VideoResultDownloadFailed from exc
    except ValueError as exc:
        raise InvalidMedia(str(exc)) from exc
    with TemporaryDirectory(prefix="studio-generated-video-") as directory:
        path = Path(directory) / "result.mp4"
        path.write_bytes(body)
        info = inspect_media(path, "video/mp4", max_video_edge=6000)
    step.result_size = f"{info.width}x{info.height}"
    key = f"generated/{job.tenant_id}/{output.id}.mp4"
    storage.put(key, BytesIO(body), "video/mp4", len(body))
    db.add(PrivateFile(
        id=output.id,
        tenant_id=job.tenant_id,
        created_by=job.user_id,
        filename=f"视频 {output.output_index + 1} · {output.id[:8]}.mp4",
        content_type="video/mp4",
        size_bytes=len(body),
        width=info.width,
        height=info.height,
        duration_seconds=info.duration_seconds,
        status="ready",
        version=1,
        object_key=key,
        expires_at=now,
    ))
    step.result_object_key = key
    step.result_url = None
    output.file_id, output.file_version, output.status = output.id, 1, "pending_review"


def process_video(
    db: Session, job: Execution, output: CreationOutput, step: ImageStep,
    storage: ObjectStorage, settings: Settings, now: datetime,
) -> str | None:
    phase = output.status
    if phase not in ("queued", "generating", "saving"):
        db.rollback()
        return None
    if phase == "generating" and (
        not step.provider_id or now - job.created_at > timedelta(hours=24)
    ):
        output.status, step.fee_state, step.error = (
            "unknown", "unverified", "provider_status_unknown",
        )
        step.lease = None
        db.commit()
        return output.status

    files = []
    if phase == "queued":
        creation = db.get_one(Creation, job.creation_id)
        is_batch = creation.entry == "batch"
        if not VideoCapacity(db, settings).allows(job.tenant_id, is_batch=is_batch):
            db.rollback()
            return None
        try:
            verify_sources(db, job.tenant_id, job.snapshot, allow_pending_canvas=True)
            for ref in job.snapshot["references"]:
                file = db.get(PrivateFile, ref["file_id"])
                if not file or not file.object_key:
                    raise ValueError("input_unavailable")
                files.append((ref, file.object_key, file.content_type))
        except Exception:
            output.status, step.error = "generation_failed", "input_unavailable"
            step.fee_state, step.actual_cents = "released", 0
            db.commit()
            return output.status
        output.status = "generating"
    lease = now + timedelta(seconds=max(300, settings.ark_timeout_seconds * 3))
    lease = lease.replace(microsecond=0)
    step.lease = lease
    db.commit()
    if phase == "queued":
        log_duration("queue_wait", (now - job.created_at).total_seconds(), output_id=output.id)

    sent = False
    cooldown = 0
    step.error = None
    draft = job.snapshot.get("draft") or {}
    single_video = (draft.get("entry") in {"quick", "canvas"}
                    and (draft.get("video_parameters") or {}).get("count", 1) == 1)
    # A four-second cooldown makes single videos eligible on the next five-second scan.
    poll_cooldown = 4 if single_video else 10
    try:
        if phase == "queued":
            request = VideoGenerationRequest(
                model=job.snapshot["model"],
                **job.snapshot["video_request"],
                references=reference_payload(storage, files),
            )
            with ArkVideoClient(settings) as provider:
                check_provider_send(settings)
                sent = True
                with generation_stage("provider_call"):
                    step.provider_id = provider.create_task(request).id
                    step.provider_status = "queued"
            step.fee_state = "unverified"
            cooldown = poll_cooldown
        elif phase == "generating":
            with ArkVideoClient(settings) as provider:
                with generation_stage("provider_poll"):
                    task = provider.get_task(step.provider_id or "")
            step.provider_status = task.status
            if task.status == "succeeded":
                step.result_url = str(task.video_url)
                output.status = "saving"
            elif task.status in ("queued", "running"):
                cooldown = poll_cooldown
            else:
                output.status = "generation_failed"
                step.error = f"video_provider_{task.status}"
                if task.status == "failed":
                    step.error = VIDEO_PROVIDER_ERRORS.get(task.error_code or "", step.error)
                    logger.warning(
                        "video_provider_failed execution_id=%s task_id=%s request_id=%s code=%s",
                        job.id, task.id, task.request_id, task.error_code,
                    )
        else:
            with generation_stage("archive"):
                save_result(db, job, output, step, storage, settings, now)
    except PaidCallBlocked:
        output.status = "queued"
    except ArkVideoError as exc:
        step.error = exc.category
        if phase == "queued" and exc.category in REJECTED:
            output.status = "generation_failed"
            step.fee_state, step.actual_cents = "released", 0
            if exc.category == "rate_limited":
                cooldown = 30
        elif phase == "generating" and exc.category in POLL_RETRY:
            cooldown = 30
        else:
            output.status, step.fee_state = "unknown", "unverified"
    except InvalidMedia as exc:
        reason = str(exc)
        if reason == "media_probe_timeout":
            output.status, step.error = "save_failed", reason
        else:
            output.status = "result_unavailable"
            step.error = reason if reason in VIDEO_VALIDATION_ERRORS else "invalid_result"
            step.result_url = None
    except VideoResultDownloadFailed:
        output.status, step.error = "save_failed", "result_download_failed"
    except MediaUnavailable:
        output.status, step.error = "save_failed", "media_probe_unavailable"
    except Exception:
        if phase == "saving":
            output.status, step.error = "save_failed", "saving_failed"
        elif phase == "queued" and not sent:
            output.status, step.error = "generation_failed", "input_unavailable"
            step.fee_state, step.actual_cents = "released", 0
        else:
            output.status, step.fee_state, step.error = (
                "unknown", "unverified", "provider_status_unknown",
            )

    if commit_leased_step(db, job, output, step, lease, cooldown):
        return output.status
    return None
