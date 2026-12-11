from contextlib import contextmanager
from json import dumps

import httpx
from pydantic import SecretStr

from app.shared.config import get_settings

from ..module02.conftest import login
from ..module03.test_production_setup import API
from .test_canvas import setup_task


def test_text_generation_stores_only_the_model_answer(client, db, monkeypatch):
    headers, _, _, task = setup_task(client, db)
    base = f"{API}/tasks/{task['id']}/canvas"
    settings = get_settings()
    monkeypatch.setattr(settings, "ark_api_key", SecretStr("test-key"))
    calls = []
    answer = "轻盈随行，\n冷热都好喝。"
    completed = {
        "type": "response.completed",
        "response": {"output": [
            {"type": "reasoning", "summary": [{"type": "summary_text", "text": "隐藏思考"}]},
            {"type": "web_search_call", "status": "completed"},
            {"type": "message", "role": "assistant", "content": [{
                "type": "output_text", "text": answer,
            }]},
        ]},
    }
    events = [
        {"type": "response.reasoning_summary_text.delta", "delta": "隐藏思考"},
        {"type": "response.output_text.delta", "delta": "未完成的回答"},
        {"type": "response.failed"},
    ]

    @contextmanager
    def stream(method, url, *, headers, json: dict, timeout):
        calls.append((method, url, headers, json))
        body = "".join(f"data: {dumps(event)}\n\n" for event in events)
        yield httpx.Response(
            200, request=httpx.Request(method, url), text=body + "data: [DONE]\n\n",
        )

    monkeypatch.setattr(httpx, "stream", stream)
    created = client.post(f"{base}/text", headers=headers)
    assert created.status_code == 201, created.text
    node_id = created.json()["id"]
    path = f"{base}/text/{node_id}/generate"
    blank = {"question": "   ", "expected_version": 1}
    assert client.post(path, headers=headers, json=blank).status_code == 422
    request = {"question": "写一句杯子卖点", "expected_version": 1}
    failed = client.post(path, headers=headers, json=request)
    assert failed.status_code == 502, failed.text
    events[-1] = completed
    response = client.post(path, headers=headers, json=request)
    assert response.status_code == 200, response.text
    assert response.json() == {"question": request["question"], "answer": answer, "version": 2}
    assert client.post(path, headers=headers, json=request).status_code == 409
    assert len(calls) == 2
    method, url, auth, payload = calls[-1]
    assert (method, url) == ("POST", f"{settings.ark_base_url.rstrip('/')}/responses")
    assert auth["Authorization"] == "Bearer test-key"
    assert payload["stream"] is True
    assert payload["model"] == "deepseek-v4-1-flash-261017"
    assert payload["tools"] == [{"type": "web_search", "max_keyword": 3}]
    assert payload["input"] == [{
        "role": "user", "content": [{"type": "input_text", "text": request["question"]}],
    }]
    canvas = client.get(base).json()
    node = next(node for node in canvas["nodes"] if node["id"] == f"creation:{node_id}")
    assert (node["media"], node["status"], node["text"]) == ("text", "ready", response.json())
    hidden = client.put(f"{base}/layout", headers=headers, json={
        "expected_version": canvas["layout"]["version"],
        "positions": [{"id": node["id"], "x": 10, "y": 20, "hidden": True}],
    })
    assert hidden.status_code == 200, hidden.text
    assert client.post(path, headers=headers, json={**request, "expected_version": 2}).json() == {
        "detail": "canvas_text_hidden",
    }
    login(client, "bob", "beta")
    assert client.get(base).status_code == 404
