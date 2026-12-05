import json
import shutil
import subprocess
from datetime import datetime, timedelta
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

import httpx
from pydantic import BaseModel, Field, HttpUrl
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.adapters.object_storage import ObjectStorage
from app.modules.assets.models import PrivateFile
from app.modules.execution.runner import download
from app.modules.identity.models import Tenant
from app.shared.config import Settings
from app.shared.entitlements import PaidCallBlocked, check_provider_send, paid_call_block
from app.shared.generation_timing import generation_stage

from .audio import ACTIVE, MODEL_V1, audio_api_key
from .models import CanvasAudioNode, CanvasAudioRun

FORMATS = {
    "wav": ("wav", "wav", "audio/wav"),
    "mp3": ("mp3", "mp3", "audio/mpeg"),
    "ogg_opus": ("ogg", "ogg", "audio/ogg"),
}
AUDIO_TIMEOUT = 900
OPEN_SPEECH_CREATE = "https://openspeech.bytedance.com/api/v3/tts/create"


class AudioResult(BaseModel):
    url: HttpUrl


class AudioContent(BaseModel):
    audios: list[AudioResult] = Field(min_length=1, max_length=1)


class AudioResponse(BaseModel):
    content: AudioContent


def generate(settings: Settings, snapshot: dict[str, Any]) -> str:
    model = snapshot["model"]
    key = audio_api_key(settings, model)
    params = snapshot["parameters"]
    rate_fields = ("sample_rate", "speech_rate", "loudness_rate", "pitch_rate")
    audio_config = {field: params[field] for field in rate_fields}
    if model == MODEL_V1:
        endpoint = OPEN_SPEECH_CREATE
        headers = {"X-Api-Key": key}
        payload = {
            "model": model,
            "text_prompt": snapshot["prompt"],
            "audio_config": {**audio_config, "format": params["output_format"]},
            "watermark": {"aigc_watermark": params["watermark"]},
        }
    else:
        endpoint = f"{settings.ark_base_url.rstrip('/')}/contents/generations"
        headers = {"Authorization": f"Bearer {key}"}
        payload = {
            "model": model,
            "content": [{"type": "text", "text": snapshot["prompt"]}],
            "output_format": params["output_format"],
            "watermark": params["watermark"],
            "audio_config": audio_config,
        }
    response = httpx.post(
        endpoint, headers=headers, json=payload, timeout=httpx.Timeout(AUDIO_TIMEOUT, connect=10),
    )
    response.raise_for_status()
    if model == MODEL_V1:
        url = AudioResult.model_validate_json(response.content).url
    else:
        url = AudioResponse.model_validate_json(response.content).content.audios[0].url
    if url.scheme != "https" or url.username or url.password:
        raise ValueError("invalid_result_url")
    return str(url)


def inspect_audio(body: bytes, demuxer: str) -> float:
    ffprobe = shutil.which("ffprobe")
    if not ffprobe:
        raise OSError("ffprobe_unavailable")
    with TemporaryDirectory(prefix="studio-generated-audio-") as directory:
        path = Path(directory) / "audio"
        path.write_bytes(body)
        probe = subprocess.run([
            ffprobe, "-v", "error", "-protocol_whitelist", "file,pipe", "-f", demuxer,
            "-select_streams", "a:0", "-show_entries", "stream=codec_name:format=duration",
            "-of", "json", str(path),
        ], capture_output=True, timeout=10)
    if probe.returncode:
        raise ValueError("invalid_audio")
    result = json.loads(probe.stdout)
    streams = result.get("streams") or []
    duration = float(result.get("format", {}).get("duration", 0))
    if not streams or not 0 < duration <= 360.25:
        raise ValueError("invalid_audio")
    if demuxer == "ogg" and streams[0].get("codec_name") != "opus":
        raise ValueError("invalid_audio")
    return duration


def process(db: Session, identifier: str, storage: ObjectStorage, settings: Settings) -> str | None:
    db.execute(select(Tenant.id).order_by(Tenant.id).limit(1).with_for_update())
    run = db.get(CanvasAudioRun, identifier, with_for_update=True, populate_existing=True)
    now = datetime.utcnow()
    if not run or (run.lease and run.lease > now) or run.status not in ACTIVE:
        db.rollback()
        return None
    phase = run.status
    if phase == "generating":
        run.status, run.error, run.lease = "unknown", "provider_status_unknown", None
        db.commit()
        return run.status
    if phase == "queued":
        slots = db.scalar(select(func.count()).select_from(CanvasAudioRun).where(
            CanvasAudioRun.status == "generating", CanvasAudioRun.lease > now,
        )) or 0
        if slots >= 5 or paid_call_block(settings):
            db.rollback()
            return None
        run.status = "generating"
    lease = (now + timedelta(seconds=AUDIO_TIMEOUT + 120)).replace(microsecond=0)
    run.lease = lease
    db.commit()

    file = None
    try:
        if phase == "queued":
            check_provider_send(settings)
            with generation_stage("provider_call"):
                run.result_url = generate(settings, run.snapshot)
            run.status = "saving"
        else:
            node = db.get(CanvasAudioNode, run.node_id)
            assert node is not None
            demuxer, extension, mime = FORMATS[run.snapshot["parameters"]["output_format"]]
            with generation_stage("archive"):
                body = download(run.result_url or "", 128 * 1024 * 1024)
                duration = inspect_audio(body, demuxer)
                key = f"generated/{node.tenant_id}/{run.id}-{lease.timestamp():.0f}.{extension}"
                storage.put(key, BytesIO(body), mime, len(body))
            file = PrivateFile(
                id=run.id, tenant_id=node.tenant_id, created_by=run.user_id,
                filename=f"Seed Audio {run.id[:8]}.{extension}", content_type=mime,
                size_bytes=len(body), duration_seconds=duration, status="ready",
                version=1, object_key=key, expires_at=now,
            )
    except PaidCallBlocked:
        run.status = "queued"
    except httpx.HTTPStatusError as exc:
        code = exc.response.status_code
        if phase == "saving":
            run.status, run.error = ("result_unavailable", "audio_url_expired") if code in {
                401, 403, 404, 410,
            } else ("save_failed", "result_download_failed")
        elif code in {400, 401, 403, 404, 422, 429}:
            run.status, run.error = "generation_failed", {
                401: "authentication", 403: "authentication", 429: "rate_limited",
            }.get(code, "invalid_request")
        else:
            run.status, run.error = "unknown", "provider_status_unknown"
    except ValueError:
        run.status, run.error = ("result_unavailable", "invalid_audio") if phase == "saving" else (
            "unknown", "provider_status_unknown",
        )
    except Exception:
        run.status, run.error = ("save_failed", "saving_failed") if phase == "saving" else (
            "unknown", "provider_status_unknown",
        )
    with db.no_autoflush:
        owned = db.scalar(select(CanvasAudioRun.lease)
                          .where(CanvasAudioRun.id == identifier).with_for_update())
    if owned != lease:
        db.rollback()
        return None
    if file is not None:
        db.add(file)
        db.flush()
        run.status, run.file_id, run.result_url = "saved", run.id, None
    if run.status == "result_unavailable":
        run.result_url = None
    run.lease = None
    db.commit()
    return run.status
