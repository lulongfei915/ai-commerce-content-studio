import json

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import select

from app.adapters import vision
from app.modules.commerce.models import ModelCall
from app.modules.creation.models import Creation
from app.modules.execution.models import Execution
from app.shared.config import get_settings

from ..module03.test_production_setup import photo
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
@pytest.mark.parametrize("append", [False, True], ids=["rewrite", "append"])
def test_optimize_uses_draft_purpose_to_enhance_without_generating(
    client, db, monkeypatch, purpose, role, focus, prompt, suggestion, append,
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
    model_text = suggestion if append else f"[[ref:1]] {suggestion}"
    expected = f"{original}\n\n{suggestion}" if append else f"{tag} {suggestion}"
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
            "choices": [{"finish_reason": "stop", "message": {"content": model_text}}],
            "usage": {"total_tokens": 42},
        })

    monkeypatch.setattr(vision.httpx, "post", post)
    response = client.post(f"{path}/assistances", headers=headers, json={
        "kind": "optimize", "expected_version": draft["version"],
        **({"append": True} if append else {}),
    })
    assert response.status_code == 201, response.text
    assert len(requests) == 1
    system, user = requests[0]["messages"]
    assert system["role"] == "system"
    assert role in system["content"]
    assert focus in system["content"]
    assert user["role"] == "user"
    context = json.loads(user["content"])
    assert context["prompt"] == (original if append else f"[[ref:1]] {prompt}")
    assert context["sku"] == product["sku"]
    assert context["facts"] == product["facts"]
    assert context.get("duration_seconds") == (10 if purpose == "video" else None)
    item = response.json()
    assert item["status"] == "ready"
    assert item["suggestion"] == expected
    assert client.get(path).json() == draft
    assistance = f"{API}/assistances/{item['id']}"
    applied = client.post(f"{assistance}/apply", headers=headers).json()
    assert applied["prompt"] == expected
    assert applied["references"] == draft["references"]
    assert applied["video_parameters"] == draft["video_parameters"]
    assert applied["storyboard"] is None
    assert client.post(f"{assistance}/undo", headers=headers).json()["prompt"] == original
    assert len(requests) == 1
    assert db.scalar(select(Execution).where(Execution.creation_id == draft["id"])) is None
    model_call = db.get(ModelCall, item["id"])
    assert model_call.provider_id == "mock-ark-request"
    assert model_call.evidence["usage"] == {"total_tokens": 42}


@pytest.mark.parametrize(
    ("model_text", "valid", "entry"),
    [
        ("以[[ref:1]]为主体，参考[[ref:2]]布光，保持[[ref:1]]的商品外观。", True, "quick"),
        ("以[[ref:1]]为主体，参考[[ref:2]]布光，保持[[ref:1]]的商品外观。", True, None),
        ("以[[ref:1]]为主体，保持[[ref:1]]的商品外观。", False, "quick"),
        ("以[[ref:2]]为主体，参考[[ref:1]]布光，保持[[ref:1]]的商品外观。", False, "quick"),
        ("以[[ref:1]]为主体，参考[[ref:2]]布光，保持[[ref:1]]与[[ref:3]]的外观。", False, "quick"),
    ],
    ids=["preserved", "legacy", "missing", "swapped", "unknown"],
)
def test_quick_rewrite_checks_reference_positions_and_restores_ids(
    client, db, monkeypatch, model_text, valid, entry,
):
    headers, product, _, task = setup_task(client, db)
    draft = create_draft(client, headers, task, product, entry="quick", purpose="detail")
    draft = add_product_photo_reference(client, headers, draft, product["photos"][0])
    photo(db, "light-canvas", "alpha", "alice")
    path = f"{API}/creations/{draft['id']}"
    added = client.post(path + "/references", headers=headers, json={
        "expected_version": draft["version"], "kind": "upload", "source_id": "light-canvas",
    })
    assert added.status_code == 200, added.text
    draft = added.json()
    first, second = (f"[[ref:{ref['id']}]]" for ref in draft["references"])
    original = f"参照{first}的商品和{second}的光线，保留{first}的外观。"
    edited = client.patch(path, headers=headers, json={
        "expected_version": draft["version"], "prompt": original,
    })
    assert edited.status_code == 200, edited.text
    draft = edited.json()
    creation = db.get(Creation, draft["id"])
    assert creation is not None
    creation.entry = entry
    db.commit()
    settings = get_settings()
    monkeypatch.setattr(settings, "image_budget_cents", 10)
    monkeypatch.setattr(settings, "assistance_ceiling_cents", 1)
    monkeypatch.setattr(settings, "ark_api_key", SecretStr("test-key"))

    def post(url, *, headers, json, timeout):
        return httpx.Response(200, request=httpx.Request("POST", url), json={
            "id": "mock-ark-request", "choices": [{"message": {"content": model_text}}],
        })

    monkeypatch.setattr(vision.httpx, "post", post)
    response = client.post(path + "/assistances", headers=headers, json={
        "kind": "optimize", "expected_version": draft["version"],
    })
    assert response.status_code == 201, response.text
    item = response.json()
    applied = client.post(f"{API}/assistances/{item['id']}/apply", headers=headers)
    if valid:
        assert applied.status_code == 200, applied.text
        expected = f"以{first}为主体，参考{second}布光，保持{first}的商品外观。"
        assert applied.json()["prompt"] == expected
        assert applied.json()["references"] == draft["references"]
    else:
        assert item["status"] == "unverified"
        assert applied.status_code == 409
        assert client.get(path).json() == draft
