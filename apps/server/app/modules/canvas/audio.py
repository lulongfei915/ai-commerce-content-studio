from datetime import datetime, timezone
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.products.schemas import ResourceId, WriteSchema
from app.shared.config import Settings

from .models import CanvasAudioNode, CanvasAudioRun

MODEL_V1 = "seed-audio-1.0"
MODEL_V15 = "doubao-seed-audio-1-5-261128"
AudioModel = Literal["seed-audio-1.0", "doubao-seed-audio-1-5-261128"]
ACTIVE = ("queued", "generating", "saving")
AudioRate = Annotated[int, Field(ge=-50, le=100, strict=True)]


def audio_api_key(settings: Settings, model: AudioModel) -> str:
    secret = settings.seed_audio_1_0_api_key if model == MODEL_V1 else settings.ark_api_key
    return secret.get_secret_value().strip() if secret else ""


class AudioParameters(WriteSchema):
    model: AudioModel = MODEL_V15
    output_format: Literal["wav", "mp3", "ogg_opus"] = "wav"
    sample_rate: Literal[8000, 16000, 24000, 32000, 40000, 44100, 48000] = 44100
    speech_rate: AudioRate = 0
    loudness_rate: AudioRate = 0
    pitch_rate: int = Field(default=0, ge=-12, le=12, strict=True)
    watermark: bool = False

    @model_validator(mode="after")
    def compatible_sample_rate(self) -> "AudioParameters":
        if self.output_format == "ogg_opus" and self.sample_rate != 48000:
            raise ValueError("OGG Opus requires 48000 Hz")
        if self.sample_rate == 40000 and (self.model != MODEL_V1 or self.output_format != "wav"):
            raise ValueError("40000 Hz requires Seed Audio 1.0 and WAV")
        return self


class AudioNodeCreate(WriteSchema):
    product_id: ResourceId


class AudioNodeEdit(WriteSchema):
    expected_version: int = Field(ge=1)
    prompt: Annotated[str, StringConstraints(strip_whitespace=True, max_length=10000)]
    parameters: AudioParameters


class AudioSubmit(AudioNodeEdit):
    idempotency_key: str = Field(min_length=1, max_length=100)


class AudioRunView(BaseModel):
    id: str
    status: str
    error: str | None
    updated_at: datetime
    playable: bool
    submitted_by: str


class AudioNodeView(BaseModel):
    id: str
    product_id: str
    version: int
    prompt: str
    parameters: AudioParameters
    runs: list[AudioRunView]


def run_view(run: CanvasAudioRun) -> AudioRunView:
    return AudioRunView(
        id=run.id, status=run.status, error=run.error,
        playable=run.status == "saved" and bool(run.file_id),
        updated_at=run.updated_at.replace(tzinfo=timezone.utc), submitted_by=run.user_id,
    )


def node_view(node: CanvasAudioNode, runs: list[AudioRunView]) -> AudioNodeView:
    return AudioNodeView(
        id=node.id, product_id=node.product_id, version=node.version, prompt=node.prompt,
        parameters=AudioParameters.model_validate(node.parameters), runs=runs,
    )


def task_audio(db: Session, tenant: str, task: str) -> list[AudioNodeView]:
    nodes = list(db.scalars(select(CanvasAudioNode).where(
        CanvasAudioNode.tenant_id == tenant, CanvasAudioNode.task_id == task,
    ).order_by(CanvasAudioNode.id)))
    if not nodes:
        return []
    history: dict[str, list[AudioRunView]] = {node.id: [] for node in nodes}
    for run in db.scalars(select(CanvasAudioRun).where(
        CanvasAudioRun.node_id.in_(history),
    ).order_by(CanvasAudioRun.created_at.desc(), CanvasAudioRun.id.desc())):
        history[run.node_id].append(run_view(run))
    return [node_view(node, history[node.id]) for node in nodes]
