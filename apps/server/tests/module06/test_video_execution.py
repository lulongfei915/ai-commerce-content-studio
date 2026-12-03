import json
from io import BytesIO
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from pydantic import SecretStr

from app.adapters.ark_video import ArkVideoClient
from app.adapters.media_probe import InvalidMedia
from app.main import app
from app.modules.assets.routes import get_storage
from app.modules.execution import runner
from app.modules.identity.models import Tenant
from app.shared.config import Settings, get_settings

from ..module05.test_canvas import API, create_draft, setup_task


@pytest.mark.parametrize("entry", ["quick", "canvas"])
@pytest.mark.parametrize("unlimited", [False, True])
@pytest.mark.parametrize("studio", [False, True])
@pytest.mark.parametrize("archive,model,provider_model", [
    ("normal", "seedance-2.0", "doubao-seedance-2-0-260128"),
    ("retry", "seedance-2.0", "doubao-seedance-2-0-260128"),
    ("invalid", "seedance-2.0", "doubao-seedance-2-0-260128"),
    ("seedance_20_480p", "seedance-2.0", "doubao-seedance-2-0-260128"),
    ("normal", "seedance-2.0-fast", "doubao-seedance-2-0-fast-260128"),
    ("normal", "seedance-2.0-mini", "doubao-seedance-2-0-mini-260615"),
])
def test_video_submission_polls_existing_task_and_archives_result(
    client, db, monkeypatch, entry, unlimited, studio, archive, model, provider_model,
):
    headers, _, product, task = setup_task(client, db)
    if studio:
        db.get(Tenant, "alpha").slug = "studio"
        db.commit()
    resolution = "480p" if archive == "seedance_20_480p" else "720p"
    draft = create_draft(
        client, headers, task, product, entry=entry, purpose="video", prompt="散步",
        video_parameters={"model": model, "resolution": resolution, "ratio": "16:9"},
    )
    monkeypatch.setenv("VIDEO_BUDGET_UNLIMITED", str(unlimited))
    settings = Settings(
        ark_api_key=SecretStr("test-key"),
        video_budget_cents=0 if unlimited else 100,
        video_ceiling_cents=0 if unlimited else 50,
    )
    monkeypatch.setitem(app.dependency_overrides, get_settings, lambda: settings)
    path = f"{API}/creations/{draft['id']}/executions"
    data = {"expected_version": draft["version"], "idempotency_key": "video"}
    response = client.post(path, headers=headers, json=data)
    assert response.status_code == 202, response.text
    job = response.json()
    assert job["media"] == "video"
    assert job["outputs"][0]["reserved_cents"] == (0 if unlimited else 50)
    assert job["outputs"][0]["actual_cents"] is None
    assert client.post(path, headers=headers, json=data).json() == job
    duplicate = client.post(path, headers=headers, json={**data, "idempotency_key": "new"})
    assert duplicate.status_code == 409
    output = job["outputs"][0]["id"]
    calls = []

    def provider(request):
        calls.append(request.method)
        if request.method == "POST":
            payload = json.loads(request.content)
            assert payload["content"] == [{"type": "text", "text": "散步"}]
            assert payload["duration"] == 5
            assert payload["resolution"] == resolution
            assert payload["model"] == provider_model
            return httpx.Response(200, json={"id": "video-test-task"})
        assert request.url.path.endswith("/video-test-task")
        if len(calls) == 2:
            return httpx.Response(200, json={"id": "video-test-task", "status": "running"})
        return httpx.Response(200, json={
            "id": "video-test-task", "status": "succeeded",
            "content": {"video_url": "https://output.example/result.mp4"},
        })

    from app.modules.execution import video_runner
    from app.modules.execution.models import ImageStep

    init = ArkVideoClient.__init__
    monkeypatch.setattr(ArkVideoClient, "__init__", lambda self, settings: init(
        self, settings, transport=httpx.MockTransport(provider),
    ))
    attempts = 0

    def fetch_result(*_):
        nonlocal attempts
        attempts += 1
        if archive == "retry" and attempts == 1:
            raise httpx.ReadTimeout("temporary timeout")
        return b"mp4"

    monkeypatch.setattr(video_runner, "download", fetch_result)
    width, height = (864, 496) if archive == "seedance_20_480p" else (1280, 720)
    duration = 5.041667 if archive == "seedance_20_480p" else 5

    def inspect(*_, **_kwargs):
        if archive == "invalid":
            raise InvalidMedia("invalid_video")
        return SimpleNamespace(width=width, height=height, duration_seconds=duration)

    monkeypatch.setattr(video_runner, "inspect_media", inspect)

    class Store:
        def __init__(self):
            self.files = {}

        def put(self, key, body, mime, size):
            assert (Path(key).suffix, mime, size) == (".mp4", "video/mp4", 3)
            self.files[key] = body.read()

        def read(self, key, byte_range):
            body = self.files[key]
            if byte_range:
                body = body[byte_range[0]:byte_range[1] + 1]
            return BytesIO(body)

    store = Store()
    app.dependency_overrides[get_storage] = lambda: store
    final_status = "approved" if studio else "pending_review"
    for status, provider_status in (
        ("generating", "queued"), ("generating", "running"), ("saving", "succeeded"),
    ):
        runner.process(db, output, store, settings)
        actual = client.get(f"{API}/executions/{job['id']}").json()["outputs"][0]
        assert actual["status"] == status
        assert actual["provider_status"] == provider_status
        assert actual["updated_at"]
        step = db.get(ImageStep, output)
        step.lease = None
        db.commit()

    def current():
        return client.get(f"{API}/executions/{job['id']}").json()["outputs"][0]

    runner.process(db, output, store, settings)
    if archive == "invalid":
        assert (current()["status"], current()["error"]) == (
            "result_unavailable", "invalid_video",
        )
        assert client.post(f"{API}/outputs/{output}/retry", headers=headers).status_code == 409
        assert not store.files
        return
    if archive == "retry":
        assert (current()["status"], current()["error"]) == (
            "save_failed", "result_download_failed",
        )
        resumed = client.post(f"{API}/outputs/{output}/retry", headers=headers)
        assert resumed.status_code == 200, resumed.text
        runner.process(db, output, store, settings)
    assert current()["status"] == final_status
    assert calls == ["POST", "GET", "GET"]
    result = client.get(f"{API}/tasks/{task['id']}/results").json()[0]
    assert (result["media"], result["previewable"]) == ("video", True)
    assert (result["width"], result["height"], result["duration"]) == (width, height, duration)
    url = f"{API}/tasks/{task['id']}/results/{output}/preview?file_version=1"
    preview = client.get(url, headers={"Range": "bytes=0-1"})
    assert (preview.status_code, preview.content) == (206, b"mp")
    canvas = client.get(f"{API}/tasks/{task['id']}/canvas").json()
    assert any(node["id"] == f"result:{output}" for node in canvas["nodes"]) == (entry == "canvas")
    if model == "seedance-2.0" and archive == "normal" and entry == "canvas" and not any((
        unlimited, studio,
    )):
        results = f"{API}/tasks/{task['id']}/results"
        metadata = f"{results}/{output}/node-list"
        renamed = client.patch(metadata, headers=headers, json={"name": "咖啡杯演示"})
        assert renamed.status_code == 200, renamed.text
        assert client.get(f"{results}?node_list=true").json()[0]["display_name"] == "咖啡杯演示"
        assert client.delete(metadata, headers=headers).status_code == 204
        assert client.get(f"{results}?node_list=true").json() == []
        assert client.get(results).json()[0]["version_id"] == output
        assert any(node["id"] == f"result:{output}" for node in
                   client.get(f"{API}/tasks/{task['id']}/canvas").json()["nodes"])
