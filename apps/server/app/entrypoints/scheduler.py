import logging
from argparse import ArgumentParser
from collections import Counter, deque
from collections.abc import Iterable
from datetime import datetime
from time import sleep
from typing import cast

from redis import Redis
from redis.exceptions import RedisError
from sqlalchemy import case, or_, select

from app.api.router import api_router  # noqa: F401
from app.modules.canvas.models import CanvasAudioNode, CanvasAudioRun
from app.modules.creation.models import Creation, CreationOutput
from app.modules.execution.image_capacity import ImageCapacity
from app.modules.execution.models import Execution, ImageStep
from app.modules.execution.video_capacity import VideoCapacity
from app.shared.config import get_settings
from app.shared.db import SessionLocal
from app.shared.entitlements import paid_call_block

from .generation_queue import DELIVERY_SECONDS, WAKE_KEY, claim_delivery, release_delivery
from .worker import AUDIO_QUEUE, IMAGE_QUEUE, VIDEO_QUEUE, celery_app

RECOVERY_SECONDS = 5
QUEUED_LIMIT = 32


def dispatch_order(
    rows: Iterable[tuple[str, str, str]], *,
    after_tenant: str = "", queued_limit: int = QUEUED_LIMIT,
) -> list[str]:
    recovery = []
    queued: dict[str, deque[str]] = {}
    for identifier, tenant, status in rows:
        if status in ("saving", "generating"):
            recovery.append(identifier)
        else:
            queued.setdefault(tenant, deque()).append(identifier)
    tenants = deque(sorted(queued, key=lambda tenant: (tenant <= after_tenant, tenant)))
    selected: list[str] = []
    while tenants and len(selected) < queued_limit:
        tenant = tenants.popleft()
        selected.append(queued[tenant].popleft())
        if queued[tenant]:
            tenants.append(tenant)
    return recovery + selected


def dispatch(after_tenant: str = "", *, held_executions: tuple[str, ...] = ()) -> str:
    settings = get_settings()
    statuses: tuple[str, ...] = ("saving", "generating")
    if not paid_call_block(settings):
        statuses += ("queued",)
    with SessionLocal() as db:
        query = (
            select(
                ImageStep.output_id, Execution.tenant_id, CreationOutput.status,
                Creation.entry, Execution.snapshot["media"].as_string(),
            )
            .join(CreationOutput, CreationOutput.id == ImageStep.output_id)
            .join(Execution, Execution.id == ImageStep.execution_id)
            .join(Creation, Creation.id == Execution.creation_id)
            .where(
                CreationOutput.status.in_(statuses),
                or_(ImageStep.lease.is_(None), ImageStep.lease <= datetime.utcnow()),
            )
            .order_by(
                case({"saving": 0, "generating": 1}, value=CreationOutput.status, else_=2),
                Execution.created_at, CreationOutput.output_index, ImageStep.output_id,
            )
        )
        if held_executions:
            query = query.where(Execution.id.not_in(held_executions))
        result = cast(list[tuple[str, str, str, str, str | None]], list(db.execute(query)))
        output_queues = {
            identifier: VIDEO_QUEUE if media == "video" else IMAGE_QUEUE
            for identifier, _, _, _, media in result
        }
        queued_media = {
            output_queues[identifier] for identifier, _, status, _, _ in result
            if status == "queued"
        }
        video_capacity = VideoCapacity(db, settings) if VIDEO_QUEUE in queued_media else None
        image_capacity = ImageCapacity(db, settings) if IMAGE_QUEUE in queued_media else None
        audio_query = (
            select(CanvasAudioRun.id, CanvasAudioNode.tenant_id, CanvasAudioRun.status)
            .join(CanvasAudioNode, CanvasAudioRun.node_id == CanvasAudioNode.id)
            .where(CanvasAudioRun.status.in_(statuses),
                   or_(CanvasAudioRun.lease.is_(None), CanvasAudioRun.lease <= datetime.utcnow()))
            .order_by(CanvasAudioRun.created_at, CanvasAudioRun.id)
        )
        if held_executions:
            audio_query = audio_query.where(CanvasAudioRun.id.not_in(held_executions))
        audio = [(identifier, tenant, status)
                 for identifier, tenant, status in db.execute(audio_query)]
    batch = {
        identifier for identifier, _, status, entry, _ in result
        if status == "queued" and entry == "batch"
    }
    rows = [(identifier, tenant, status) for identifier, tenant, status, _, _ in result]
    output_queues.update((identifier, AUDIO_QUEUE) for identifier, _, _ in audio)
    rows.extend(audio)
    rows.sort(key=lambda row: row[0] in batch)
    identifiers = dispatch_order(rows, after_tenant=after_tenant, queued_limit=len(rows))
    queued = {identifier: tenant for identifier, tenant, status in rows if status == "queued"}
    next_tenant = None
    queued_count: Counter[str] = Counter()
    for identifier in identifiers:
        tenant = queued.get(identifier)
        is_batch = identifier in batch
        queue = output_queues[identifier]
        if tenant is not None:
            if queued_count[queue] >= QUEUED_LIMIT:
                continue
            # Pending deliveries count until the worker claims them in the database.
            if queue == IMAGE_QUEUE and image_capacity is not None:
                if not image_capacity.allows(tenant):
                    continue
                image_capacity.occupy(tenant)
            if queue == VIDEO_QUEUE and video_capacity is not None:
                if not video_capacity.allows(tenant, is_batch=is_batch):
                    continue
                video_capacity.occupy(tenant, is_batch=is_batch)
            queued_count[queue] += 1
        token = claim_delivery(settings.redis_url, identifier)
        if token is None:
            continue
        try:
            celery_app.send_task(
                "studio.process_audio" if queue == AUDIO_QUEUE else "studio.process_image",
                args=[identifier, token], expires=DELIVERY_SECONDS,
                priority=6 if is_batch else 0, retry=False,
                queue=queue,
            )
        except Exception:
            release_delivery(settings.redis_url, identifier, token)
            raise
        next_tenant = next_tenant or tenant
    return next_tenant or after_tenant


def run(*, held_executions: tuple[str, ...] = ()) -> None:
    after_tenant = ""
    with Redis.from_url(
        get_settings().redis_url, socket_connect_timeout=1, socket_timeout=RECOVERY_SECONDS + 2,
    ) as broker:
        while True:
            try:
                after_tenant = dispatch(after_tenant, held_executions=held_executions)
                broker.brpop([WAKE_KEY], timeout=RECOVERY_SECONDS)
            except Exception:
                logging.getLogger(__name__).exception("Generation dispatch unavailable")
                sleep(RECOVERY_SECONDS)


def main() -> int:
    parser = ArgumentParser(description="Dispatch generation jobs to the Celery worker.")
    parser.add_argument("--check-broker", action="store_true", help="Check Redis and exit.")
    parser.add_argument(
        "--hold-execution", action="append", default=[], metavar="ID",
        help="Temporarily skip this execution while the scheduler is running. Repeat for more IDs.",
    )
    args = parser.parse_args()
    if args.check_broker:
        try:
            with Redis.from_url(
                get_settings().redis_url, socket_connect_timeout=3, socket_timeout=3,
            ) as broker:
                broker.ping()
        except (RedisError, ValueError):
            return 1
        return 0
    run(held_executions=tuple(args.hold_execution))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
