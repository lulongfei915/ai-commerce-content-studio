import json

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import select

from app.adapters import vision
from app.modules.commerce.models import ModelCall
from app.modules.execution.models import Execution
from app.shared.config import get_settings

from ..module05.test_canvas import API, add_product_photo_reference, create_draft, setup_task


@pytest.mark.parametrize(
    ("purpose", "role", "focus", "prompt", "suggestion"),
    [
        (
            "main", "电商主图设计师", "布光", "白底正面，不要文字。",
            "白底正面棚拍，柔光突出轮廓，不添加文字。",
        ),
        (
            "detail", "电商详情页设计师", "特写", "只展示鞋面细节。",
            "鞋面近景特写，柔和侧光呈现纹理。",
        ),
        (
            "video", "短视频带货运营脚本专家", "镜头", "先展示鞋面，再展示鞋底，全程无口播。",
            "0～4 秒展示鞋面，4～10 秒切到鞋底特写，全程无口播。",
        ),
    ],
    ids=["main", "detail", "video"],
)
def test_optimize_uses_draft_purpose_to_enhance_without_generating(
    client, db, monkeypatch, purpose, role, focus, prompt, suggestion,
):
    headers, product, _, task = setup_task(client, db)
    options = {"video_parameters": {"duration": 10}} if purpose == "video" else {}
    draft = create_draft(
        client, headers, task, product, entry="quick", purpose=purpose, prompt=prompt, **options,
    )
    draft = add_product_photo_reference(client, headers, draft, product["photos"][0])
    path = f"{API}/creations/{draft['id']}"
    tag = "[[ref:" + draft["references"][0]["id"] + "]]"
    original = f"{tag} {prompt}"
    edited = client.patch(path, headers=headers, json={
        "expected_version": draft["version"], "prompt": original,
    })
    assert edited.status_code == 200, edited.text
    draft = edited.json()
    suggestion = f"{tag} {suggestion}"
    settings = get_settings()
    monkeypatch.setattr(settings, "image_budget_cents", 10)
    monkeypatch.setattr(settings, "assistance_ceiling_cents", 1)
    monkeypatch.setattr(settings, "ark_prompt_model", "doubao-seed-2-1-pro-260915")
    monkeypatch.setattr(settings, "ark_api_key", SecretStr("test-key"))
    requests = []

    def post(url, *, headers, json, timeout):
        requests.append(json)
        return httpx.Response(200, request=httpx.Request("POST", url), json={
            "id": "mock-ark-request",
            "choices": [{"finish_reason": "stop", "message": {"content": suggestion}}],
            "usage": {"total_tokens": 42},
        })

    monkeypatch.setattr(vision.httpx, "post", post)
    response = client.post(f"{path}/assistances", headers=headers, json={
        "kind": "optimize", "expected_version": draft["version"],
    })
    assert response.status_code == 201, response.text
    assert len(requests) == 1
    system, user = requests[0]["messages"]
    assert system["role"] == "system"
    assert role in system["content"]
    assert focus in system["content"]
    assert user["role"] == "user"
    context = json.loads(user["content"])
    assert context["prompt"] == original
    assert context["sku"] == product["sku"]
    assert context["facts"] == product["facts"]
    assert context.get("duration_seconds") == (10 if purpose == "video" else None)
    item = response.json()
    assert item["status"] == "ready"
    assert item["suggestion"] == suggestion
    assert client.get(path).json() == draft
    assistance = f"{API}/assistances/{item['id']}"
    applied = client.post(f"{assistance}/apply", headers=headers).json()
    assert applied["prompt"] == suggestion
    assert applied["references"] == draft["references"]
    assert applied["video_parameters"] == draft["video_parameters"]
    assert applied["storyboard"] is None
    assert client.post(f"{assistance}/undo", headers=headers).json()["prompt"] == original
    assert len(requests) == 1
    assert db.scalar(select(Execution).where(Execution.creation_id == draft["id"])) is None
    model_call = db.get(ModelCall, item["id"])
    assert model_call.provider_id == "mock-ark-request"
    assert model_call.evidence["usage"] == {"total_tokens": 42}
