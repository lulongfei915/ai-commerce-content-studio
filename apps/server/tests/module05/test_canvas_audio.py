import shutil
import wave
from datetime import datetime, timedelta
from io import BytesIO

import httpx
import pytest
from pydantic import SecretStr

from app.main import app
from app.modules.assets.routes import get_storage
from app.shared.config import get_settings

from ..module03.test_production_setup import API
from .test_canvas import setup_task


@pytest.mark.parametrize("model", ["doubao-seed-audio-1-5-261128", "seed-audio-1.0"])
def test_audio_canvas_generation_and_archive_retry(client, db, monkeypatch, model):
    headers, red, _, task = setup_task(client, db)
    base = f"{API}/tasks/{task['id']}/canvas"
    response = client.post(f"{base}/audio", headers=headers, json={"product_id": red["id"]})
    assert response.status_code == 201, response.text
    node = response.json()

    from app.modules.canvas import audio_runner

    settings = get_settings()
    assert node["parameters"].get("model") == "doubao-seed-audio-1-5-261128"
    is_legacy = model == "seed-audio-1.0"
    monkeypatch.setattr(settings, "ark_api_key", None if is_legacy else SecretStr("fake-ark-key"))
    monkeypatch.setattr(settings, "seed_audio_1_0_api_key", SecretStr("fake-speech-key"))
    request = {
        "expected_version": node["version"], "idempotency_key": "run-audio-1",
        "prompt": "旁白说：今天试试这款新品。",
        "parameters": {"output_format": "wav", "sample_rate": 16000},
    }
    if is_legacy:
        request["parameters"]["model"] = model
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

    def post(url, *, headers, json, timeout):
        calls.append((url, headers, json))
        result_url = "https://example.com/audio.wav"
        body = (
            {"url": result_url, "audio": "AA==", "duration": 0.1, "original_duration": 0.1}
            if is_legacy else {"content": {"audios": [{"url": result_url}]}}
        )
        return httpx.Response(200, request=httpx.Request("POST", url), json=body)

    monkeypatch.setattr(audio_runner.httpx, "post", post)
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
    endpoint, auth, payload = calls[0]
    assert payload["model"] == model
    if is_legacy:
        assert endpoint == "https://openspeech.bytedance.com/api/v3/tts/create"
        assert auth == {"X-Api-Key": "fake-speech-key"}
        assert payload["text_prompt"] == request["prompt"]
        assert payload["audio_config"]["format"] == "wav"
        assert payload["audio_config"]["sample_rate"] == 16000
        assert payload["watermark"] == {"aigc_watermark": False}
    else:
        assert endpoint == f"{settings.ark_base_url.rstrip('/')}/contents/generations"
        assert auth == {"Authorization": "Bearer fake-ark-key"}
        assert payload["content"] == [{"type": "text", "text": request["prompt"]}]
        assert payload["output_format"] == "wav"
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

    assert db.get_one(CanvasAudioRun, identifier).snapshot["model"] == model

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


def test_audio_model_validation_credentials_and_replay(client, db, monkeypatch):
    headers, red, _, task = setup_task(client, db)
    base = f"{API}/tasks/{task['id']}/canvas/audio"
    node = client.post(base, headers=headers, json={"product_id": red["id"]}).json()
    path = f"{base}/{node['id']}"
    settings = get_settings()
    monkeypatch.setattr(settings, "ark_api_key", SecretStr("ark-only"))
    monkeypatch.setattr(settings, "seed_audio_1_0_api_key", None)
    legacy = {"model": "seed-audio-1.0", "output_format": "wav", "sample_rate": 40000}
    inputs = {"expected_version": node["version"], "prompt": "旁白", "parameters": legacy}
    updated = client.put(path, headers=headers, json={**inputs, "prompt": "台" * 3001})
    assert updated.status_code == 200, updated.text
    assert updated.json()["parameters"] == {**node["parameters"], **legacy}
    inputs.update(expected_version=updated.json()["version"], idempotency_key="legacy-run")

    def submit(**changes):
        return client.post(f"{path}/runs", headers=headers, json={**inputs, **changes})

    assert submit(prompt="台" * 3001).json()["detail"] == "audio_prompt_too_long"
    assert submit(parameters={**legacy, "output_format": "mp3"}).status_code == 422
    assert submit(parameters={**legacy, "model": "doubao-seed-audio-1-5-261128"}).status_code == 422
    assert submit().status_code == 503
    monkeypatch.setattr(settings, "seed_audio_1_0_api_key", SecretStr("speech-only"))
    accepted = submit(prompt="台" * 3000)
    assert accepted.status_code == 202, accepted.text
    assert submit(prompt="台" * 3000).json()["id"] == accepted.json()["id"]
    assert submit(prompt="台" * 3000, parameters={"sample_rate": 44100}).status_code == 409
