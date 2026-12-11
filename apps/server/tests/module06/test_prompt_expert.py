from datetime import datetime

from app.modules.assets.models import PrivateFile
from app.modules.creation.prompt_documents import image_mentions

from ..module03.test_production_setup import API
from ..module05.test_canvas import create_draft, setup_task

EXPERT = f"{API}/prompt-expert"


def generate(client, headers, task, product, **kwargs):
    response = client.post(
        f"{EXPERT}/generate",
        headers=headers,
        json={
            "task_id": task["id"],
            "product_id": product["id"],
            "media": "image",
            "mode": "requirements",
            "kind": "white",
            "platform": "domestic",
            **kwargs,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def model(monkeypatch):
    import json

    from app.modules.prompt_expert import generation
    from app.shared.config import get_settings

    monkeypatch.setattr(get_settings(), "assistance_ceiling_cents", 1)
    monkeypatch.setattr(get_settings(), "assistance_budget_unlimited", True)
    monkeypatch.setattr(get_settings(), "deployment_mode", "saas")
    monkeypatch.setattr(get_settings(), "paid_calls_paused", False)
    calls = []
    monkeypatch.setattr(generation, "file_data", lambda storage, file, limit: file.id)
    monkeypatch.setattr(generation, "check_provider_send", lambda settings: None)

    def suggest(settings, instruction, context, images, **kwargs):
        calls.append((context, images, kwargs.get("video")))
        return (
            json.dumps(
                {
                    "items": [
                        {"title": f"构图 {i}", "prompt": f"以 @图1 还原主体 {i}。\n\n2. 保留结构"}
                        for i in range(context["count"])
                    ]
                }
            ),
            "mock",
            {},
        )

    monkeypatch.setattr(generation, "suggest", suggest)
    return calls


def test_expert_video_reference_and_edited_document_round_trip(client, db, monkeypatch):
    headers, red, _, task = setup_task(client, db)
    calls = model(monkeypatch)
    db.add(
        PrivateFile(
            id="demo-clip",
            tenant_id="alpha",
            created_by="alice",
            filename="clip.mp4",
            content_type="video/mp4",
            status="ready",
            size_bytes=1,
            object_key="alpha/demo-clip/clip.mp4",
            version=1,
            expires_at=datetime(2030, 1, 1),
        )
    )
    db.commit()
    result = generate(
        client,
        headers,
        task,
        red,
        media="video",
        mode="reference",
        kind="video",
        count=2,
        references=[{"id": "demo-clip", "version": 1}],
    )
    assert calls[0][1:] == (["red-canvas"], "demo-clip")
    assert "平台" not in calls[0][0]
    assert len(result["items"]) == calls[0][0]["count"] == 1
    assert result["bindings"][0]["source_id"] == "red-canvas"
    items = list(reversed(result["items"]))
    items[0]["prompt"] += "\n\n```\n留在正文\n```"
    for extension in ("md", "docx"):
        export = client.post(f"{EXPERT}/export/{extension}", headers=headers, json={"items": items})
        assert export.status_code == 200, export.text
        base = f"{API}/tasks/{task['id']}/batches/video/prompt-imports"
        document = client.post(
            f"{base}/preview",
            headers=headers,
            files={"file": (f"prompts.{extension}", export.content)},
        )
        assert document.status_code == 200, document.text
        assert [item["prompt"] for item in document.json()["items"]] == [
            row["prompt"] for row in items
        ]


def test_expert_quick_import_checks_version_and_deduplicates_append(client, db, monkeypatch):
    headers, red, _, task = setup_task(client, db)
    model(monkeypatch)
    existing = create_draft(client, headers, task, red, entry="quick")
    result = generate(client, headers, task, red)
    position = next(
        p for p in task["positions"] if p["purpose"] == "main" and p["product_id"] == red["id"]
    )
    base = f"{EXPERT}/{result['id']}/imports"
    payload = {
        "items": result["items"],
        "position_id": position["id"],
        "destination": "quick",
        "action": "append",
        "expected_version": existing["version"] + 1,
        "idempotency_key": "append-1",
    }
    preview = client.post(f"{base}/preview", headers=headers, json=payload)
    assert preview.status_code == 200, preview.text
    assert preview.json()["draft"]["id"] == existing["id"]
    conflict = client.post(base, headers=headers, json=payload)
    assert conflict.status_code == 409, conflict.text
    payload["expected_version"] = existing["version"]
    response = client.post(base, headers=headers, json=payload)
    assert response.status_code == 201, response.text
    item = response.json()[0]
    assert item["id"] == existing["id"]
    assert item["prompt"].startswith(existing["prompt"] + "\n\n")
    assert image_mentions(item["prompt"]) == []
    assert item["references"][0]["file_id"] == "red-canvas"
    assert client.post(base, headers=headers, json=payload).json() == [item]


def test_expert_batch_preserves_edits_and_retries_with_stale_photo(client, db, monkeypatch):
    headers, red, blue, task = setup_task(client, db)
    model(monkeypatch)
    result = generate(client, headers, task, red, kind="detail-set", count=2)
    items = list(reversed(result["items"]))
    items[0]["prompt"] += "\n另加 @图12。"
    position = next(
        p for p in task["positions"] if p["purpose"] == "main" and p["product_id"] == red["id"]
    )
    other = next(
        p for p in task["positions"] if p["purpose"] == "main" and p["product_id"] == blue["id"]
    )
    payload = {
        "items": items,
        "position_id": position["id"],
        "destination": "batch",
        "ratio": "9:16",
        "idempotency_key": "import-1",
    }
    source = db.get(PrivateFile, "red-canvas")
    assert source is not None
    source.version += 1
    db.commit()
    base = f"{EXPERT}/{result['id']}/imports"
    incorrect = client.post(base, headers=headers, json={**payload, "position_id": other["id"]})
    assert incorrect.status_code == 422, incorrect.text
    preview = client.post(base + "/preview", headers=headers, json=payload)
    assert preview.status_code == 200, preview.text
    assert preview.json()["missing_images"] == [1, 12]
    assert preview.json()["specification"]["ratio"] == "9:16"
    saved = client.post(base, headers=headers, json=payload)
    assert saved.status_code == 201, saved.text
    assert [row["prompt"] for row in saved.json()] == [item["prompt"] for item in items]
    assert [row["batch_import"]["missing_images"] for row in saved.json()] == [[1, 12], [1]]
    assert all(not row["references"] for row in saved.json())
    assert client.post(base, headers=headers, json=payload).json() == saved.json()
    assert (
        client.post(
            base, headers=headers, json={**payload, "items": list(reversed(items))}
        ).status_code
        == 409
    )


def test_expert_quick_reuses_bound_photo_and_replaces_text(client, db, monkeypatch):
    headers, red, _, task = setup_task(client, db)
    model(monkeypatch)
    result = generate(client, headers, task, red)
    position = next(
        p for p in task["positions"] if p["purpose"] == "main" and p["product_id"] == red["id"]
    )
    base = f"{EXPERT}/{result['id']}/imports"
    payload = {
        "items": result["items"],
        "position_id": position["id"],
        "destination": "quick",
        "action": "replace",
        "idempotency_key": "first-1",
    }
    first = client.post(base, headers=headers, json=payload)
    assert first.status_code == 201, first.text
    draft = first.json()[0]
    assert draft["slot"] == "primary"
    assert draft["references"][0]["file_id"] == "red-canvas"
    updated = client.post(
        base,
        headers=headers,
        json={
            **payload,
            "action": "append",
            "idempotency_key": "append-1",
            "expected_version": draft["version"],
            "items": [{"title": "第二段", "prompt": "细节参考 @图1，以及尚未绑定的 @图2。"}],
        },
    )
    assert updated.status_code == 201, updated.text
    new = updated.json()[0]
    assert new["id"] == draft["id"]
    assert new["references"] == draft["references"]
    assert new["prompt"].count(f"[[ref:{draft['references'][0]['id']}]]") == 2
    assert new["batch_import"]["missing_images"] == [2]
    replaced = client.post(
        base,
        headers=headers,
        json={
            **payload,
            "idempotency_key": "replace-1",
            "expected_version": new["version"],
            "items": [{"title": "白底图", "prompt": "使用商品轮廓作为构图。"}],
        },
    )
    assert replaced.status_code == 201, replaced.text
    assert replaced.json()[0]["prompt"] == "使用商品轮廓作为构图。"
    assert replaced.json()[0]["references"] == []


def test_expert_rejects_references_from_another_owner_or_current_product(client, db, monkeypatch):
    headers, red, _, task = setup_task(client, db)
    calls = model(monkeypatch)
    response = client.post(
        f"{EXPERT}/generate",
        headers=headers,
        json={
            "task_id": task["id"],
            "product_id": red["id"],
            "media": "image",
            "mode": "reference",
            "kind": "white",
            "platform": "domestic",
            "references": [{"id": "red-canvas", "version": red["photos"][0]["version"]}],
        },
    )
    assert response.status_code == 422
    assert calls == []
