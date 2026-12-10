import os
from contextlib import nullcontext
from datetime import datetime, timedelta
from io import BytesIO
from threading import Event, Lock
from time import monotonic, sleep
from types import SimpleNamespace
from uuid import uuid4

import httpx
import pytest
from celery.contrib.testing.worker import start_worker
from fastapi.testclient import TestClient
from PIL import Image
from pydantic import SecretStr
from redis import Redis
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

from app.adapters.ark_image import ArkImageClient, ImageGenerationResponse
from app.adapters.ark_video import ArkVideoClient
from app.entrypoints import generation_queue, scheduler, worker
from app.main import app
from app.modules.assets.models import PrivateFile
from app.modules.canvas.models import CanvasAudioNode, CanvasAudioRun
from app.modules.creation.models import Creation, CreationOutput
from app.modules.execution import runner, video_runner
from app.modules.execution.models import ImageStep
from app.modules.execution.video_capacity import VideoCapacity
from app.modules.identity.models import Membership, Tenant, User
from app.modules.identity.security import get_login_limiter
from app.modules.identity.service import hash_password
from app.shared.config import Settings, get_settings
from app.shared.db import Base, get_db

from ..module02.conftest import PASSWORD
from ..module02.test_files import MemoryStorage
from ..module05.test_canvas import API, create_draft, setup_task


def image_batch_drafts(client, headers, product, task, count):
    return [
        create_draft(client, headers, task, product, entry="batch", primary=False,
                     prompt=f"产品棚拍，纯白背景，单个无标识灰色咖啡杯，构图方案 {i + 1}",
                     parameters={"ratio": "1:1", "count": 1})
        for i in range(count)
    ]


def submit_batch(client, headers, product, task, *, count=3):
    batch = image_batch_drafts(client, headers, product, task, count)
    return submit_image_drafts(client, headers, task, batch)


def submit_image_drafts(client, headers, task, batch):
    response = client.post(f"{API}/tasks/{task['id']}/batches/image/executions",
                           headers=headers, json={
                               "idempotency_key": "batch",
                               "items": [
                                   {"id": item["id"], "expected_version": item["version"]}
                                   for item in batch
                               ],
                           })
    assert response.status_code == 202, response.text
    return [row["execution"]["outputs"][0]["id"] for row in response.json()]


def submit_interactive(client, headers, product, task):
    ids = []
    for entry in ("quick", "canvas"):
        draft = create_draft(client, headers, task, product, entry=entry, primary=False,
                             prompt=entry, parameters={"ratio": "1:1", "count": 1})
        response = client.post(f"{API}/creations/{draft['id']}/executions", headers=headers, json={
            "expected_version": draft["version"], "idempotency_key": entry,
        })
        assert response.status_code == 202, response.text
        ids.append(response.json()["outputs"][0]["id"])
    return ids


def submit_jobs(client, db):
    headers, product, _, task = setup_task(client, db)
    return [*submit_batch(client, headers, product, task),
            *submit_interactive(client, headers, product, task)]


def test_submission_wakes_scheduler_after_each_successful_commit(client, db, monkeypatch):
    events = []

    def wake(_):
        events.append(len(list(db.scalars(select(CreationOutput.id)))))

    # Stub the notification transport while exercising all submission transactions.
    monkeypatch.setattr("app.entrypoints.generation_queue.notify_scheduler", wake)
    submit_jobs(client, db)
    assert events == [3, 4, 5]


def test_scheduler_prefers_interactive_jobs_and_dedupes_redispatch(client, db, monkeypatch):
    ids = submit_jobs(client, db)
    seen = set()
    published = []

    def claim(_, identifier):
        if identifier in seen:
            return None
        seen.add(identifier)
        return "token"

    monkeypatch.setattr(scheduler, "SessionLocal", lambda: nullcontext(db))
    monkeypatch.setattr(scheduler, "claim_delivery", claim)
    monkeypatch.setattr(scheduler.celery_app, "send_task",
                        lambda name, **options: published.append(options))
    scheduler.dispatch()
    scheduler.dispatch()
    assert [task["args"][0] for task in published[:2]] == ids[3:]
    assert {task["args"][0] for task in published[2:]} == set(ids[:3])
    assert len(published) == 5
    assert all(published[i]["priority"] < published[2]["priority"] for i in range(2))
    assert {task["queue"] for task in published} == {scheduler.IMAGE_QUEUE}


def test_video_capacity_uses_video_specific_limits(db):
    settings = Settings(
        _env_file=None,
        image_provider_slots=8,
        image_tenant_slots=8,
        video_provider_slots=3,
        video_tenant_slots=2,
    )

    capacity = VideoCapacity(db, settings)

    assert (capacity.provider_limit, capacity.tenant_limit) == (3, 2)


def test_video_capacity_falls_back_to_legacy_image_limits(db):
    settings = Settings(
        _env_file=None,
        image_provider_slots=6,
        image_tenant_slots=3,
    )

    capacity = VideoCapacity(db, settings)

    assert (capacity.provider_limit, capacity.tenant_limit) == (6, 3)


def test_default_video_tenant_capacity_remains_four(db):
    settings = Settings(_env_file=None)

    assert settings.image_tenant_slots == 8
    assert VideoCapacity(db, settings).tenant_limit == 4


def test_scheduler_routes_each_media_to_its_own_queue(client, db, monkeypatch):
    settings = Settings(_env_file=None, ark_api_key=SecretStr("test-key"))
    monkeypatch.setitem(app.dependency_overrides, get_settings, lambda: settings)
    monkeypatch.setattr(scheduler, "get_settings", lambda: settings)
    monkeypatch.setattr(scheduler, "SessionLocal", lambda: nullcontext(db))
    monkeypatch.setattr(scheduler, "claim_delivery", lambda *_: "token")
    monkeypatch.setattr(generation_queue, "notify_scheduler", lambda *_: None)
    deliveries = {}

    def publish(name, *, args, queue, **kwargs):
        deliveries[args[0]] = (name, queue)

    monkeypatch.setattr(scheduler.celery_app, "send_task", publish)
    headers, product, _, task = setup_task(client, db)
    image, = submit_batch(client, headers, product, task, count=1)
    draft = create_draft(client, headers, task, product, purpose="video")
    response = client.post(f"{API}/creations/{draft['id']}/executions", headers=headers, json={
        "expected_version": draft["version"], "idempotency_key": "route-video",
    })
    assert response.status_code == 202, response.text
    video = response.json()["outputs"][0]["id"]
    node = CanvasAudioNode(tenant_id="alpha", task_id=task["id"], product_id=product["id"],
                           parameters={})
    db.add(node)
    db.flush()
    audio = CanvasAudioRun(node_id=node.id, user_id="alice", request_key="route-audio",
                           snapshot={}, status="queued")
    db.add(audio)
    db.commit()

    scheduler.dispatch()

    assert deliveries == {
        image: ("studio.process_image", "studio-image"),
        video: ("studio.process_image", "studio-video"),
        audio.id: ("studio.process_audio", "studio-audio"),
    }
    queues = worker.celery_app.amqp.queues
    for _, name in deliveries.values():
        assert queues[name].exchange.name == queues[name].routing_key == name


@pytest.mark.parametrize(("provider_slots", "tenant_slots"), [(1, 4), (4, 1), (4, 8), (8, 4)])
def test_video_batch_refills_slots_and_allows_interactive_submission(
    client, db, monkeypatch, provider_slots, tenant_slots,
):
    settings = Settings(
        ark_api_key=SecretStr("test-key"), video_budget_unlimited=True,
        video_provider_slots=provider_slots, video_tenant_slots=tenant_slots,
    )
    monkeypatch.setitem(app.dependency_overrides, get_settings, lambda: settings)
    monkeypatch.setattr(scheduler, "get_settings", lambda: settings)
    monkeypatch.setattr(worker, "settings", settings)
    monkeypatch.setattr("app.shared.db.SessionLocal", lambda: nullcontext(db))
    monkeypatch.setattr(scheduler, "SessionLocal", lambda: nullcontext(db))
    storage = MemoryStorage({})
    monkeypatch.setattr("app.adapters.object_storage.get_object_storage", lambda: storage)
    monkeypatch.setattr(generation_queue, "notify_scheduler", lambda *_: None)
    archive_events = []
    monkeypatch.setattr(worker, "notify_scheduler", lambda *_: archive_events.append("wake"))

    provider_calls = []

    def provider(request):
        if request.method == "POST":
            task_id = f"task-{len(provider_calls) + 1}"
            provider_calls.append(task_id)
            return httpx.Response(200, json={"id": task_id})
        return httpx.Response(200, json={
            "id": request.url.path.rsplit("/", 1)[-1], "status": "succeeded",
            "content": {"video_url": "https://provider.example/result.mp4"},
        })

    init = ArkVideoClient.__init__
    monkeypatch.setattr(ArkVideoClient, "__init__", lambda self, settings: init(
        self, settings, transport=httpx.MockTransport(provider),
    ))

    def download(*_):
        archive_events.append("download")
        return b"mp4"

    monkeypatch.setattr(video_runner, "download", download)
    monkeypatch.setattr(video_runner, "inspect_media", lambda *args, **kwargs: SimpleNamespace(
        width=1280, height=720, duration_seconds=5,
    ))
    deliveries = {}

    def publish(name, *, args, priority, queue, **kwargs):
        assert name == "studio.process_image"
        assert queue == scheduler.VIDEO_QUEUE
        deliveries[args[0]] = (priority, args)

    monkeypatch.setattr(scheduler, "claim_delivery",
                        lambda _, identifier: None if identifier in deliveries else "token")
    monkeypatch.setattr(worker, "release_delivery",
                        lambda _, identifier, token: deliveries.pop(identifier))
    monkeypatch.setattr(scheduler.celery_app, "send_task", publish)

    def consume():
        for _, args in sorted(deliveries.values()):
            worker.process_image(*args)

    def status(identifier):
        return db.get_one(CreationOutput, identifier).status

    def finish_provider_tasks(ids):
        for identifier in ids:
            db.get_one(ImageStep, identifier).lease = datetime.utcnow() - timedelta(seconds=1)
        db.commit()
        scheduler.dispatch()
        consume()

    headers, product, _, task = setup_task(client, db)
    drafts = [
        create_draft(client, headers, task, product, entry="batch", primary=False,
                     purpose="video", prompt=f"产品展示 {i}")
        for i in range(20)
    ]
    response = client.post(
        f"{API}/tasks/{task['id']}/batches/video/executions", headers=headers, json={
            "idempotency_key": "twenty-videos",
            "items": [
                {"id": draft["id"], "expected_version": draft["version"]} for draft in drafts
            ],
        },
    )
    assert response.status_code == 202, response.text
    batch = [row["execution"]["outputs"][0]["id"] for row in response.json()]
    slots = min(provider_slots, tenant_slots)
    batch_slots = max(1, slots - 1)
    scheduler.dispatch()
    assert len(deliveries) == batch_slots, "only publish the available batch capacity"
    scheduler.dispatch()
    assert len(deliveries) == batch_slots, "a repeat scan must not fill the broker with backlog"
    initial = set(deliveries)
    consume()
    assert len(provider_calls) == batch_slots
    assert all(status(identifier) == "generating" for identifier in initial)
    worker.process_image(next(iter(initial)))
    worker.process_image(next(identifier for identifier in batch if identifier not in initial))
    assert len(provider_calls) == batch_slots, "only jobs with a fresh slot can submit"

    draft = create_draft(client, headers, task, product, entry="canvas", primary=False,
                         purpose="video", prompt="即时视频")
    response = client.post(f"{API}/creations/{draft['id']}/executions", headers=headers, json={
        "expected_version": draft["version"], "idempotency_key": "interactive-video",
    })
    assert response.status_code == 202, response.text
    interactive = response.json()["outputs"][0]["id"]
    scheduler.dispatch()
    if slots == 1:
        assert not deliveries
        finish_provider_tasks(initial)
        scheduler.dispatch()
    assert set(deliveries) == {interactive}
    consume()
    assert status(interactive) == "generating"

    all_ids = [interactive, *batch]
    while queued := {identifier for identifier in all_ids if status(identifier) == "queued"}:
        active = {identifier for identifier in all_ids if status(identifier) == "generating"}
        assert 0 < len(active) <= slots
        finish_provider_tasks(active)
        assert all(status(identifier) == "pending_review" for identifier in active)
        scheduler.dispatch()
        scheduler.dispatch()
        assert len(deliveries) == min(len(queued), batch_slots)
        assert set(deliveries) <= queued
        consume()
    finish_provider_tasks([identifier for identifier in all_ids
                           if status(identifier) == "generating"])
    scheduler.dispatch()
    assert not deliveries
    assert len(provider_calls) == len(all_ids) == 21
    assert all(status(identifier) == "pending_review" for identifier in all_ids)
    assert len(storage.objects) == len(all_ids)
    assert archive_events == ["wake", "download"] * len(all_ids)


def test_image_generation_allows_eight_active_outputs_for_one_tenant(
    client, db, monkeypatch,
):
    headers, product, _, task = setup_task(client, db)
    identifiers = submit_batch(client, headers, product, task, count=12)
    settings = Settings(_env_file=None)
    published = []
    delivery_locks = set()

    def claim(_, identifier):
        if identifier in delivery_locks:
            return None
        delivery_locks.add(identifier)
        return "token"

    monkeypatch.setattr(scheduler, "get_settings", lambda: settings)
    monkeypatch.setattr(scheduler, "SessionLocal", lambda: nullcontext(db))
    monkeypatch.setattr(scheduler, "claim_delivery", claim)
    monkeypatch.setattr(
        scheduler.celery_app, "send_task",
        lambda name, **options: published.append((name, options)),
    )

    scheduler.dispatch()
    scheduler.dispatch()

    assert len(published) == 8
    assert all(options["queue"] == scheduler.IMAGE_QUEUE for _, options in published)

    running = [options["args"][0] for _, options in published]
    queued = next(identifier for identifier in identifiers if identifier not in running)
    lease = datetime.utcnow() + timedelta(minutes=5)
    for identifier in running:
        db.get_one(CreationOutput, identifier).status = "generating"
        db.get_one(ImageStep, identifier).lease = lease
        delivery_locks.remove(identifier)
    db.commit()

    scheduler.dispatch()
    assert len(published) == 8
    assert runner.process(db, queued, MemoryStorage({}), settings) is None
    assert db.get_one(CreationOutput, queued).status == "queued"

    db.get_one(CreationOutput, running[0]).status = "pending_review"
    db.commit()
    scheduler.dispatch()
    scheduler.dispatch()
    assert len(published) == 9
    assert published[-1][1]["args"][0] in set(identifiers) - set(running)


@pytest.mark.parametrize("job_index", range(5))
def test_worker_archives_valid_1k_image_without_another_scan(
    client, db, monkeypatch, job_index, caplog,
):
    identifier = submit_jobs(client, db)[job_index]
    storage = MemoryStorage({})
    body = BytesIO()
    Image.new("RGB", (1024, 1024), "red").save(body, format="PNG")
    calls = []

    def generate(_, request):
        calls.append(request)
        return ImageGenerationResponse.model_validate({
            "request_id": "test", "data": [{"url": "https://provider.example/result.png"}],
        })

    settings = get_settings()
    monkeypatch.setattr(worker, "settings", settings)
    monkeypatch.setattr("app.shared.db.SessionLocal", lambda: nullcontext(db))
    monkeypatch.setattr("app.adapters.object_storage.get_object_storage", lambda: storage)
    monkeypatch.setattr(ArkImageClient, "generate", generate)
    monkeypatch.setattr(runner, "download", lambda *_: body.getvalue())
    with caplog.at_level("INFO"):
        worker.process_image(identifier)
        assert db.get_one(CreationOutput, identifier).status == "pending_review"
        worker.process_image(identifier)
    file = db.get_one(PrivateFile, identifier)
    assert (file.width, file.height, len(calls)) == (1024, 1024, 1)
    assert "stage=queue_wait" in caplog.text
    assert "stage=provider_call" in caplog.text
    assert "stage=archive" in caplog.text


def test_result_lookup_returns_only_newly_archived_versions(client, db, monkeypatch):
    ids = submit_jobs(client, db)
    storage = MemoryStorage({})
    body = BytesIO()
    Image.new("RGB", (1024, 1024), "red").save(body, format="PNG")
    monkeypatch.setattr("app.shared.db.SessionLocal", lambda: nullcontext(db))
    monkeypatch.setattr("app.adapters.object_storage.get_object_storage", lambda: storage)
    result = ImageGenerationResponse.model_validate({
        "request_id": "test", "data": [{"url": "https://provider.example/result.png"}],
    })
    monkeypatch.setattr(ArkImageClient, "generate", lambda *_: result)
    monkeypatch.setattr(runner, "download", lambda *_: body.getvalue())
    for identifier in ids[:2]:
        worker.process_image(identifier)
    output = db.get_one(CreationOutput, ids[0])
    task_id = db.get_one(Creation, output.creation_id).task_id
    results = client.get(f"{API}/tasks/{task_id}/results", params={"version_id": ids[1]})
    assert results.status_code == 200, results.text
    assert [item["version_id"] for item in results.json()] == [ids[1]]


@pytest.mark.skipif(not os.getenv("STUDIO_LIVE_IMAGE_QUEUE"), reason="requires isolated Redis")
@pytest.mark.parametrize("mode", ["solo", "threads", "mixed", "batch-2", "batch-8", "ark"])
def test_live_generation_latency(tmp_path, monkeypatch, mode):
    live = mode == "ark"
    if live and os.environ.get("STUDIO_LATENCY_LIVE_PROVIDER") != "1":
        pytest.skip("requires explicit live provider opt-in")
    engine = create_engine(f"sqlite:///{tmp_path}/latency.db")
    Base.metadata.create_all(engine)
    sessions = sessionmaker(engine, expire_on_commit=False)
    settings = get_settings()
    batch_size = 12 if mode in {"batch-2", "batch-8"} else 3
    concurrency = {"solo": 1, "batch-8": 8}.get(mode, 2)
    pool = "solo" if mode == "solo" else "threads"
    if live:
        assert settings.ark_api_key
    monkeypatch.setattr(settings, "image_budget_unlimited", False)
    monkeypatch.setattr(settings, "image_ceiling_cents", 100)
    monkeypatch.setattr(settings, "image_budget_cents", max(500, batch_size * 100))
    if batch_size == 12:
        monkeypatch.setattr(settings, "image_provider_slots", concurrency)
        monkeypatch.setattr(settings, "image_tenant_slots", concurrency)
    monkeypatch.setattr(worker, "settings", settings)
    monkeypatch.setattr("app.shared.db.SessionLocal", sessions)
    monkeypatch.setattr(scheduler, "SessionLocal", sessions)
    monkeypatch.setattr("app.adapters.object_storage.get_object_storage", lambda: storage)
    monkeypatch.setitem(app.dependency_overrides, get_login_limiter, lambda: lambda *_: None)

    def get_session():
        with sessions() as session:
            yield session

    monkeypatch.setitem(app.dependency_overrides, get_db, get_session)
    storage = MemoryStorage({})
    queue = f"latency-{uuid4().hex}"
    real_send = worker.celery_app.send_task
    monkeypatch.setattr(worker.celery_app, "send_task",
                        lambda name, **kwargs: real_send(name, **(kwargs | {"queue": queue})))
    starts = []
    active = peak = 0
    lock = Lock()
    workers_busy = Event()
    release_batch = Event()
    real_generate = ArkImageClient.generate

    def generate(provider, request):
        nonlocal active, peak
        with lock:
            starts.append(request.prompt)
            active += 1
            peak = max(peak, active)
            first_wave = len(starts) <= 2
            if active == 2:
                workers_busy.set()
        try:
            if live:
                return real_generate(provider, request)
            if mode == "mixed" and first_wave:
                assert release_batch.wait(5)
            sleep(0.6)
            return ImageGenerationResponse.model_validate({
                "request_id": "fixture", "data": [{"url": "https://provider.example/result.png"}],
            })
        finally:
            with lock:
                active -= 1

    monkeypatch.setattr(ArkImageClient, "generate", generate)
    if not live:
        png = BytesIO()
        Image.new("RGB", (1024, 1024), "gray").save(png, format="PNG")
        monkeypatch.setattr(runner, "download", lambda *_: png.getvalue())
    try:
        with sessions.begin() as db:
            db.add_all([Tenant(id="alpha", slug="alpha", name="Alpha"),
                        User(id="alice", email="alice@example.test",
                             password_hash=hash_password(PASSWORD))])
            db.flush()
            db.add(Membership(tenant_id="alpha", user_id="alice", role="admin"))
        with Redis.from_url(settings.redis_url) as broker, TestClient(app) as client:
            broker.delete(generation_queue.WAKE_KEY)
            with sessions() as db:
                headers, product, _, task = setup_task(client, db)
            drafts = image_batch_drafts(client, headers, product, task, batch_size)
            submitted = monotonic()
            batch = submit_image_drafts(client, headers, task, drafts)
            assert broker.brpop([generation_queue.WAKE_KEY], timeout=1)
            scheduler.dispatch()
            scheduler.dispatch()
            with start_worker(worker.celery_app, pool=pool, concurrency=concurrency,
                              queues=[queue], perform_ping_check=False, shutdown_timeout=20):
                started = monotonic()
                output_ids = batch
                if mode == "mixed":
                    try:
                        assert workers_busy.wait(5)
                        output_ids = [*batch, *submit_interactive(client, headers, product, task)]
                        assert broker.brpop([generation_queue.WAKE_KEY], timeout=1)
                        scheduler.dispatch()
                    finally:
                        release_batch.set()
                finished = {}
                deadline = started + (75 if live else 12)
                while monotonic() < deadline and len(finished) < len(output_ids):
                    if broker.lpop(generation_queue.WAKE_KEY):
                        scheduler.dispatch()
                    with sessions() as db:
                        statuses = {
                            identifier: db.get_one(CreationOutput, identifier).status
                            for identifier in output_ids
                        }
                    assert set(statuses.values()) <= {"queued", "generating", "saving",
                                                      "pending_review"}, statuses
                    for identifier, status in statuses.items():
                        if status == "pending_review":
                            finished.setdefault(identifier, monotonic() - submitted)
                    sleep(0.025)
                assert len(finished) == len(starts) == len(output_ids), statuses
                assert len(storage.objects) == len(output_ids)
                print(f"{mode}: first={min(finished.values()):.3f}s "
                      f"all={max(finished.values()):.3f}s")
                assert peak == concurrency
                if mode == "mixed":
                    assert {prompt.splitlines()[0] for prompt in starts[2:4]} == {"quick", "canvas"}
    finally:
        with worker.celery_app.connection_for_read() as connection:
            connection.default_channel.queue_delete(queue)
        engine.dispose()
