import shutil
import wave
from datetime import datetime, timedelta
from io import BytesIO

import pytest
from pydantic import SecretStr

from app.main import app
from app.modules.assets.routes import get_storage
from app.shared.config import get_settings

from ..module03.test_production_setup import API
from .test_canvas import setup_task


def test_audio_canvas_generation_and_archive_retry(client, db, monkeypatch):
    headers, red, _, task = setup_task(client, db)
    base = f"{API}/tasks/{task['id']}/canvas"
    response = client.post(f"{base}/audio", headers=headers, json={"product_id": red["id"]})
    assert response.status_code == 201, response.text
    node = response.json()

    from app.modules.canvas import audio_runner

    settings = get_settings()
    monkeypatch.setattr(settings, "ark_api_key", SecretStr("fake-audio-key"))
    request = {
        "expected_version": node["version"], "idempotency_key": "run-audio-1",
        "prompt": "旁白说：今天试试这款新品。",
        "parameters": {"output_format": "wav", "sample_rate": 16000},
    }
    path = f"{base}/audio/{node['id']}"
    assert client.post(f"{path}/runs", headers=headers, json={
        **request, "parameters": {"output_format": "ogg_opus", "sample_rate": 16000},
    }).status_code == 422
    first = client.post(f"{path}/runs", headers=headers, json=request)
    assert first.status_code == 202, first.text
    identifier = first.json()["id"]
    assert client.post(f"{path}/runs", headers=headers, json=request).json()["id"] == identifier
    assert client.post(f"{path}/runs", headers=headers, json={
        **request, "idempotency_key": "different", "expected_version": node["version"] + 1,
    }).status_code == 409

    calls = []

    def generate(*args):
        calls.append(args[-1])
        return "https://example.com/audio.wav"

    monkeypatch.setattr(audio_runner, "generate", generate)
    if not shutil.which("ffprobe"):
        pytest.skip("audio inspection requires ffprobe")
    buffer = BytesIO()
    with wave.open(buffer, "wb") as out:
        out.setparams((1, 2, 16000, 0, "NONE", "not compressed"))
        out.writeframes(b"\0\0" * 1600)
    body = buffer.getvalue()
    class Storage:
        files = {}

        def put(self, key, stream, mime, size):
            self.files[key] = stream.read()

        def read(self, key, byte_range):
            data = self.files[key]
            if byte_range:
                data = data[byte_range[0]:byte_range[1] + 1]
            return BytesIO(data)

    storage = Storage()
    monkeypatch.setitem(app.dependency_overrides, get_storage, lambda: storage)
    assert audio_runner.process(db, identifier, storage, settings) == "saving"
    with monkeypatch.context() as failed:
        def download_failed(*_args):
            raise OSError("temporary storage failure")

        failed.setattr(audio_runner, "download", download_failed)
        assert audio_runner.process(db, identifier, storage, settings) == "save_failed"
    assert client.post(f"{path}/runs/{identifier}/retry", headers=headers).status_code == 200
    monkeypatch.setattr(audio_runner, "download", lambda *_args: body)
    assert audio_runner.process(db, identifier, storage, settings) == "saved"
    assert len(calls) == 1
    assert calls[0]["prompt"] == request["prompt"]
    canvas = client.get(base).json()
    assert canvas["audio_nodes"][0]["runs"][0]["status"] == "saved"
    assert canvas["audio_nodes"][0]["prompt"] == request["prompt"]
    assert canvas["nodes"][-1]["media"] == "audio"
    url = f"{path}/runs/{identifier}/content"
    playback = client.get(url, headers={"Range": "bytes=0-11"})
    assert playback.status_code == 206, playback.text
    assert playback.content == body[:12]
    attachment = client.get(url + "?download=true")
    assert attachment.headers["content-disposition"].startswith("attachment")
    assert client.get(f"{API}/tasks/{task['id']}/results").json() == []
    assert client.get(f"{API}/files/{identifier}/content").status_code == 404

    from app.modules.canvas.models import CanvasAudioRun

    second = client.post(f"{path}/runs", headers=headers, json={
        **request, "idempotency_key": "interrupted-audio", "expected_version": node["version"] + 1,
    })
    assert second.status_code == 202
    interrupted = db.get_one(CanvasAudioRun, second.json()["id"])
    interrupted.status = "generating"
    interrupted.lease = datetime.utcnow() - timedelta(seconds=1)
    db.commit()
    assert audio_runner.process(db, interrupted.id, storage, settings) == "unknown"
    assert len(calls) == 1
    assert client.get(url).status_code == 200
