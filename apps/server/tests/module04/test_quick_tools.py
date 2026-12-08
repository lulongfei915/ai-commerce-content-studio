from datetime import datetime
from io import BytesIO
from typing import BinaryIO
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.main import app
from app.modules.assets.models import PrivateFile
from app.modules.assets.routes import get_storage
from app.modules.creation.models import Creation

from .conftest import login

TOOLS = "/api/v1/quick-tools"


class MemoryStorage:
    def __init__(self) -> None:
        self.data: dict[str, bytes] = {}

    def put(self, key: str, body: BinaryIO, content_type: str, size: int) -> None:
        self.data[key] = body.read(size)

    def read(self, key: str, byte_range: tuple[int, int] | None) -> BinaryIO:
        return BytesIO(self.data[key])

    def delete(self, key: str) -> None:
        self.data.pop(key, None)


def test_precise_edit_returns_private_preview_and_saves_new_file_once(
    client: TestClient,
    db: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    headers = {"X-CSRF-Token": login(client)}
    storage = MemoryStorage()
    png = BytesIO()
    Image.new("RGB", (120, 80), "white").save(png, "PNG")
    body = png.getvalue()
    key = "alpha/input/own-upload"
    storage.data[key] = body
    app.dependency_overrides[get_storage] = lambda: storage
    db.add(
        PrivateFile(
            id="input",
            tenant_id="alpha",
            created_by="alice",
            filename="base.png",
            content_type="image/png",
            status="ready",
            size_bytes=len(body),
            version=1,
            object_key=key,
            width=120,
            height=80,
            expires_at=datetime.utcnow(),
        )
    )
    db.commit()
    original_count = db.scalar(select(func.count()).select_from(Creation))
    data = {
        "request_id": str(uuid4()),
        "kind": "image-edit",
        "prompt": "去掉右下角的道具",
        "source": {"kind": "upload", "id": "input", "version": 1},
        "regions": [{"kind": "box", "points": [[0.6, 0.6], [0.9, 0.9]]}],
    }
    headers_other = {"X-CSRF-Token": login(client, "dina")}
    assert client.post(TOOLS, headers=headers_other, json=data).status_code == 422
    headers = {"X-CSRF-Token": login(client)}

    import base64

    from app.adapters.ark_image import ArkImageClient, ImageGenerationResponse
    from app.modules.identity.security import get_settings
    from app.shared.config import Settings

    calls = []

    def edit(self, request):
        calls.append(request)
        return ImageGenerationResponse(data=[{"b64_json": base64.b64encode(body).decode()}])

    monkeypatch.setattr(ArkImageClient, "generate", edit)
    app.dependency_overrides[get_settings] = lambda: Settings(
        ark_api_key="test",
        image_budget_unlimited=True,
        paid_calls_paused=False,
    )
    response = client.post(TOOLS, headers=headers, json=data)
    assert response.status_code == 201, response.text
    run = response.json()
    assert run["status"] == "ready", run
    assert db.get(PrivateFile, run["id"]) is None
    assert len(calls[0].image) == 2
    assert "区域 1" in calls[0].prompt
    assert client.post(TOOLS, headers=headers, json=data).json() == run
    assert len(calls) == 1
    assert client.get(f"{TOOLS}/{run['id']}/preview").content == body

    headers_other = {"X-CSRF-Token": login(client, "dina")}
    assert client.get(f"{TOOLS}/{run['id']}/preview").status_code == 404
    assert client.post(f"{TOOLS}/{run['id']}/save", headers=headers_other).status_code == 404
    headers = {"X-CSRF-Token": login(client)}
    saved = client.post(f"{TOOLS}/{run['id']}/save", headers=headers)
    assert saved.status_code == 200, saved.text
    assert client.post(f"{TOOLS}/{run['id']}/save", headers=headers).json() == saved.json()
    assert db.get(PrivateFile, "input").object_key == key
    assert db.scalar(select(func.count()).select_from(Creation)) == original_count
    assert [item["id"] for item in client.get("/api/v1/files/uploads").json()] == [
        run["id"],
        "input",
    ]


@pytest.mark.parametrize(
    ("kind", "mime"),
    [
        ("image-reverse", "image/png"),
        ("video-reverse", "video/mp4"),
    ],
)
def test_reverse_uses_the_matching_vision_input_and_preserves_the_draft(
    kind,
    mime,
    client,
    db,
    monkeypatch,
):
    import httpx

    from app.adapters import vision
    from app.shared.config import Settings, get_settings

    headers = {"X-CSRF-Token": login(client)}
    storage = MemoryStorage()
    app.dependency_overrides[get_storage] = lambda: storage
    app.dependency_overrides[get_settings] = lambda: Settings(
        ark_api_key="fixture",
        ark_vision_model="vision-fixture",
        assistance_budget_unlimited=True,
        assistance_ceiling_cents=1,
        paid_calls_paused=False,
    )
    key = "alpha/source/owned"
    storage.data[key] = b"example media"
    db.add(
        PrivateFile(
            id="source",
            tenant_id="alpha",
            created_by="alice",
            filename="sample",
            content_type=mime,
            size_bytes=13,
            status="ready",
            version=1,
            object_key=key,
            width=600,
            height=400,
            duration_seconds=5,
            expires_at=datetime.utcnow(),
        )
    )
    db.commit()
    requests = []

    def vision_reply(url, **kwargs):
        requests.append(kwargs["json"])
        text = "柔和侧光、近景构图"
        if kind == "video-reverse":
            text = '```json\n{"prompt":"低角度推进","summary":"0–5 秒缓慢推进"}\n```'
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={
                "choices": [{"message": {"content": text}}],
                "id": "test-vision-reply",
            },
        )

    monkeypatch.setattr(vision.httpx, "post", vision_reply)
    result = client.post(
        TOOLS,
        headers=headers,
        json={
            "request_id": str(uuid4()),
            "kind": kind,
            "source": {"kind": "upload", "id": "source", "version": 1},
        },
    )
    assert result.status_code == 201, result.text
    body = result.json()
    assert body["status"] == "ready"
    assert not body["previewable"]
    assert requests[0]["model"] == "vision-fixture"
    system, user = requests[0]["messages"]
    if kind == "video-reverse":
        assert "运镜" in system["content"]
        assert user["content"][1]["video_url"]["url"].startswith("data:video/mp4;base64,")
        assert body["suggestion"] == "低角度推进" and body["summary"] == "0–5 秒缓慢推进"
    else:
        assert "构图" in system["content"]
        assert user["content"][1]["image_url"]["url"].startswith("data:image/png;base64,")
        assert body["suggestion"] == "柔和侧光、近景构图" and body["summary"] is None
    assert db.scalar(select(func.count()).select_from(Creation)) == 0


@pytest.mark.parametrize("kind", ["video-remake", "video-edit"])
def test_video_tools_poll_and_stage_a_real_mp4(client, db, monkeypatch, tmp_path, kind):
    import shutil
    import subprocess
    from datetime import timedelta

    from pydantic import HttpUrl

    from app.adapters.ark_video import ArkVideoClient, CreatedVideoTask, VideoTask
    from app.adapters.object_storage import S3Storage
    from app.modules.quick_tools import routes
    from app.modules.quick_tools.models import QuickToolRun
    from app.shared.config import Settings, get_settings

    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        pytest.skip("video decoding needs FFmpeg")
    file = tmp_path / "output.mp4"
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "color=c=blue:size=352x352:rate=24",
            "-t",
            "4",
            "-c:v",
            "mpeg4",
            str(file),
        ],
        check=True,
    )

    class SignedStorage(MemoryStorage, S3Storage):
        def provider_url(self, key):
            return f"https://media.example.test/{key}"

    storage = SignedStorage()
    app.dependency_overrides[get_storage] = lambda: storage
    app.dependency_overrides[get_settings] = lambda: Settings(
        ark_api_key="fixture",
        ark_video_model="video-fixture",
        video_budget_unlimited=True,
        paid_calls_paused=False,
        storage_signed_endpoint="https://media.example.test",
    )
    headers = {"X-CSRF-Token": login(client)}
    for identifier, mime, duration in (
        ("source", "video/mp4", 4),
        ("item", "image/jpeg", None),
        ("sound", "audio/mpeg", 4),
    ):
        db.add(
            PrivateFile(
                id=identifier,
                tenant_id="alpha",
                created_by="alice",
                filename=identifier,
                content_type=mime,
                status="ready",
                size_bytes=100,
                version=1,
                width=352,
                height=352,
                duration_seconds=duration,
                expires_at=datetime.utcnow(),
                object_key=f"alpha/{identifier}/owned",
            )
        )
    db.commit()

    payloads = []

    def create(_self, payload):
        payloads.append(payload.to_payload())
        return CreatedVideoTask("provider-job", 200, "start-request")

    monkeypatch.setattr(ArkVideoClient, "create_task", create)
    start = {
        "request_id": str(uuid4()),
        "kind": kind,
        "source": {
            "kind": "upload",
            "id": "source",
            "version": 1,
        },
    }
    item = {"kind": "upload", "id": "item", "version": 1}
    sound = {"kind": "upload", "id": "sound", "version": 1}
    if kind == "video-remake":
        start["replacements"] = {"object": item, "audio": sound}
    else:
        start["prompt"] = "2–3 秒移除杯子，保留运镜"
        start["references"] = [item, sound]
    response = client.post(TOOLS, headers=headers, json=start)
    assert response.status_code == 201, response.text
    run = response.json()
    assert run["status"] == "processing"
    assert client.post(TOOLS, headers=headers, json=start).json() == run
    assert len(payloads) == 1
    content = payloads[0]["content"]
    assert [piece["role"] for piece in content[1:]] == [
        "reference_video",
        "reference_image",
        "reference_audio",
    ]
    if kind == "video-remake":
        assert "用图片1替换视频1中的物品" in content[0]["text"]
        assert "用音频1替换视频1中的音频" in content[0]["text"]
        assert "替换视频1中的场景" not in content[0]["text"]
    else:
        assert start["prompt"] in content[0]["text"]
    assert payloads[0]["duration"] == 4 and payloads[0]["ratio"] == "1:1"

    state = db.get_one(QuickToolRun, run["id"])
    state.next_poll = datetime.utcnow() - timedelta(seconds=1)
    db.commit()

    def unavailable(*args):
        raise routes.ArkVideoError("timeout", category="provider_timeout")

    poll = f"{TOOLS}/{run['id']}/poll"
    monkeypatch.setattr(ArkVideoClient, "get_task", unavailable)
    assert client.post(poll, headers=headers).status_code == 503
    state = db.get_one(QuickToolRun, run["id"])
    assert state.status == "processing"
    state.next_poll = datetime.utcnow() - timedelta(seconds=1)
    db.commit()
    monkeypatch.setattr(
        ArkVideoClient,
        "get_task",
        lambda *_: VideoTask(
            "provider-job",
            "succeeded",
            "poll-request",
            HttpUrl("https://example.test/result.mp4"),
        ),
    )
    video = file.read_bytes()
    monkeypatch.setattr(routes, "download", lambda *_: video)
    ready = client.post(poll, headers=headers)
    assert ready.status_code == 200, ready.text
    assert ready.json()["status"] == "ready"
    preview = client.get(f"{TOOLS}/{run['id']}/preview")
    assert preview.content == video and preview.headers["Content-Type"] == "video/mp4"
    assert db.get(PrivateFile, run["id"]) is None
    saved = client.post(f"{TOOLS}/{run['id']}/save", headers=headers).json()
    assert saved["duration_seconds"] == 4 and saved["id"] == run["id"]
    assert db.scalar(select(func.count()).select_from(Creation)) == 0
