import logging

from celery import Celery

from ..shared.config import get_settings
from ..shared.generation_timing import output_context
from .generation_queue import notify_scheduler, release_delivery

settings = get_settings()
IMAGE_QUEUE = "studio-image"
VIDEO_QUEUE = "studio-video"
AUDIO_QUEUE = "studio-audio"
LEGACY_QUEUE = "celery"
celery_app = Celery("studio", broker=settings.redis_url, backend=settings.redis_url)
celery_app.conf.update(
    task_track_started=True,
    task_serializer="json",
    result_serializer="json",
    worker_disable_prefetch=True,
    broker_transport_options={"queue_order_strategy": "priority"},
    task_default_queue=IMAGE_QUEUE,
    task_queues={
        name: {"exchange": name, "exchange_type": "direct", "routing_key": name}
        for name in (IMAGE_QUEUE, VIDEO_QUEUE, AUDIO_QUEUE, LEGACY_QUEUE)
    },
    task_routes={
        "studio.process_image": {"queue": IMAGE_QUEUE},
        "studio.process_audio": {"queue": AUDIO_QUEUE},
    },
)


@celery_app.task(name="studio.process_image", ignore_result=True)  # type: ignore[untyped-decorator]
def process_image(output_id: str, delivery: str | None = None) -> None:
    from app.adapters.object_storage import get_object_storage
    from app.api.router import api_router  # noqa: F401
    from app.modules.execution.runner import process
    from app.shared.db import SessionLocal

    logging.getLogger("httpx").setLevel(logging.WARNING)
    advanced = None
    context = output_context.set(output_id)
    try:
        with SessionLocal() as db:
            storage = get_object_storage()
            advanced = process(db, output_id, storage, settings)
            if advanced == "saving":
                # The provider slot is free as soon as the saving state is committed.
                notify_scheduler(settings.redis_url)
                process(db, output_id, storage, settings)
    finally:
        output_context.reset(context)
        if delivery:
            release_delivery(settings.redis_url, output_id, delivery)
        if advanced and advanced not in ("queued", "generating", "saving"):
            notify_scheduler(settings.redis_url)


@celery_app.task(name="studio.process_audio", ignore_result=True)  # type: ignore[untyped-decorator]
def process_audio(run_id: str, delivery: str | None = None) -> None:
    from app.adapters.object_storage import get_object_storage
    from app.api.router import api_router  # noqa: F401
    from app.modules.canvas.audio_runner import process
    from app.shared.db import SessionLocal

    logging.getLogger("httpx").setLevel(logging.WARNING)
    context = output_context.set(run_id)
    advanced = None
    try:
        with SessionLocal() as db:
            storage = get_object_storage()
            advanced = process(db, run_id, storage, settings)
            if advanced == "saving":
                advanced = process(db, run_id, storage, settings)
    finally:
        output_context.reset(context)
        if delivery:
            release_delivery(settings.redis_url, run_id, delivery)
        if advanced and advanced != "queued":
            notify_scheduler(settings.redis_url)
