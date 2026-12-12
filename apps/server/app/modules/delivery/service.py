from collections.abc import Sequence
from typing import Any

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.assets.models import PrivateFile
from app.modules.creation.capabilities import GPT_SIZES, SIZES
from app.modules.creation.models import Creation, CreationOutput
from app.modules.creation.results import TaskResult, file_ready
from app.modules.execution.models import Execution
from app.modules.execution.sources import verify_sources
from app.modules.identity.models import new_id
from app.modules.tasks.models import DeliveryPosition

from .models import Adoption

LABELS = {"main": "商品主图", "detail": "详情素材", "video": "带货视频"}
VIDEO_DIMENSIONS = {
    "480p": ((864, 480), (736, 544), (640, 640), (960, 416)),
    "720p": ((1280, 720), (1112, 834), (960, 960), (1470, 630)),
    "1080p": ((1920, 1080), (1664, 1248), (1440, 1440), (2206, 946)),
    "4k": ((3840, 2160), (3326, 2494), (2880, 2880), (4398, 1886)),
}


def module_for(position: DeliveryPosition) -> str:
    return position.module or LABELS[position.purpose]


def matches_module(position: DeliveryPosition, job: Execution | None) -> bool:
    module = job.snapshot.get("delivery_module") if job else None
    if position.purpose == "video":
        return bool(job and job.snapshot.get("media") == "video" and (
            module is None or module_for(position) == module
        ))
    return module_for(position) == (module or LABELS[position.purpose])


def has_reservation(db: Session, position_id: str, *, exclude_creation: str | None = None) -> bool:
    query = (
        select(CreationOutput.id)
        .join(Execution, Execution.id == CreationOutput.execution_id)
        .where(
            Execution.position_id == position_id,
            CreationOutput.status.not_in(
                ("cancelled", "candidate", "rejected", "approved", "revoked")
            ),
        )
    )
    if exclude_creation is not None:
        query = query.where(Execution.creation_id != exclude_creation)
    return db.scalar(query.limit(1).with_for_update()) is not None


def matches_video_request(position: DeliveryPosition, snapshot: dict[str, Any]) -> bool:
    if not position.ratio:
        return True
    request = snapshot.get("video_request")
    if not request:
        return False
    ratio = request["ratio"]
    if ratio == "adaptive" and (frame_size := snapshot.get("frame_size")):
        width, height = frame_size
        numerator, denominator = map(int, position.ratio.split(":"))
        if abs(width / height / (numerator / denominator) - 1) < 0.01:
            ratio = position.ratio
    return (
        (ratio, request["resolution"].lower(), request["duration"])
        == (position.ratio, position.resolution, position.duration)
    )


def matches_spec(
    position: DeliveryPosition, file: PrivateFile | TaskResult, job: Execution | None = None,
) -> bool:
    if not position.ratio:
        return True
    if position.purpose == "video":
        duration = file.duration if isinstance(file, TaskResult) else file.duration_seconds
        sizes = VIDEO_DIMENSIONS.get((position.resolution or "").lower())
        if not sizes or duration is None or position.duration is None:
            return False
        if (position.resolution == "480p" and job
                and job.snapshot.get("video_request", {}).get("seedance_25")):
            sizes = ((854, 480), (752, 560), (640, 640), (992, 432))
        expected = dict(zip(("16:9", "4:3", "1:1", "21:9"), sizes, strict=True))
        expected.update({"9:16": sizes[0][::-1], "3:4": sizes[1][::-1]})
        return (
            (file.width, file.height) == expected.get(position.ratio)
            and abs(duration - position.duration) <= 0.25
        )
    return any(
        s["ratio"] == position.ratio
        and s["resolution"] == position.resolution
        and (s["width"], s["height"]) == (file.width, file.height)
        for s in SIZES + GPT_SIZES
    )


def lock_matching_positions(db: Session, draft: Creation) -> Sequence[DeliveryPosition]:
    return db.scalars(
        select(DeliveryPosition)
        .where(
            DeliveryPosition.tenant_id == draft.tenant_id,
            DeliveryPosition.task_id == draft.task_id,
            DeliveryPosition.product_id == draft.product_id,
            DeliveryPosition.purpose == draft.purpose,
        )
        .order_by(DeliveryPosition.id)
        .with_for_update()
    ).all()


def lock_adoption(db: Session, position_id: str) -> Adoption | None:
    return db.scalar(
        select(Adoption)
        .where(Adoption.position_id == position_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )


def fill_open_position(db: Session, position: DeliveryPosition) -> None:
    """Select a unique candidate while the caller holds the position lock."""
    if lock_adoption(db, position.id) is not None:
        return
    query = (
        select(CreationOutput, PrivateFile)
        .join(Creation, Creation.id == CreationOutput.creation_id)
        .join(PrivateFile, PrivateFile.id == CreationOutput.file_id)
        .outerjoin(Adoption, Adoption.output_id == CreationOutput.id)
        .where(
            Creation.tenant_id == position.tenant_id,
            Creation.task_id == position.task_id,
            Creation.product_id == position.product_id,
            Creation.purpose == position.purpose,
            CreationOutput.status == "approved",
            CreationOutput.deleted_at.is_(None),
            PrivateFile.tenant_id == position.tenant_id,
            Adoption.output_id.is_(None),
        )
        .with_for_update(of=CreationOutput)
    )
    if position.purpose != "video":
        query = query.where(Creation.entry != "batch")
    candidates = db.execute(query)
    selected: CreationOutput | None = None
    for output, file in candidates:
        if not file_ready(file, output.file_version):
            continue
        job = db.get(Execution, output.execution_id)
        if not matches_module(position, job) or not matches_spec(position, file, job):
            continue
        if position.purpose == "video" and (not job or job.position_id != position.id):
            continue
        if job:
            try:
                verify_sources(db, position.tenant_id, job.snapshot)
            except HTTPException as error:
                if error.status_code in (404, 409, 422):
                    continue
                raise
        if selected is not None:
            return
        selected = output
    if selected is not None:
        db.add(Adoption(position_id=position.id, output_id=selected.id, token=new_id()))
        position.status = "adopted"
