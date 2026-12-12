from io import BytesIO

from PIL import Image
from pydantic import SecretStr
from sqlalchemy import func, select

from app.adapters.ark_image import ArkImageClient, ImageGenerationResponse
from app.modules.assets.models import PrivateFile
from app.modules.creation.capabilities import ImageParameters
from app.modules.creation.models import Creation, CreationOutput
from app.modules.delivery.service import has_reservation
from app.modules.execution import runner
from app.modules.execution.models import Execution
from app.shared.config import get_settings

from ..module02.test_files import MemoryStorage
from ..module03.test_production_setup import API, create_product, photo
from ..module05.test_canvas import add_product_photo_reference, create_draft, setup_task


def test_submitted_batch_item_can_edit_its_prompt_and_run_again(client, db, monkeypatch):
    headers, product, _, task = setup_task(client, db)
    settings = get_settings()
    monkeypatch.setattr(settings, "image_budget_cents", 10)
    monkeypatch.setattr(settings, "image_ceiling_cents", 1)
    base = f"{API}/tasks/{task['id']}/batches/image"
    item = create_draft(client, headers, task, product, entry="batch", prompt="初始提示词")

    first = client.post(f"{base}/executions", headers=headers, json={
        "idempotency_key": "initial-prompt-run",
        "items": [{"id": item["id"], "expected_version": item["version"]}],
    })
    assert first.status_code == 202, first.text
    first_output = first.json()[0]["execution"]["outputs"][0]["id"]
    db.get_one(CreationOutput, first_output).status = "pending_review"
    db.commit()

    updated = client.patch(f"{base}/items/{item['id']}/prompt", headers=headers, json={
        "expected_version": item["version"], "prompt": "单独修改后的提示词",
    })
    assert updated.status_code == 200, updated.text
    assert updated.json()["prompt"] == "单独修改后的提示词"
    assert updated.json()["version"] == item["version"] + 1

    second = client.post(f"{base}/executions", headers=headers, json={
        "idempotency_key": "edited-prompt-run",
        "items": [{"id": item["id"], "expected_version": updated.json()["version"]}],
    })
    assert second.status_code == 202, second.text
    assert second.json()[0]["item_id"] == item["id"]
    assert second.json()[0]["execution"]["id"] != first.json()[0]["execution"]["id"]
    repeated = client.post(f"{base}/executions", headers=headers, json={
        "idempotency_key": "same-prompt-again",
        "items": [{"id": item["id"], "expected_version": updated.json()["version"]}],
    })
    assert repeated.status_code == 409
    assert repeated.json()["detail"]["code"] == "batch_item_running"
    editing_while_running = client.patch(f"{base}/items/{item['id']}/prompt", headers=headers, json={
        "expected_version": updated.json()["version"], "prompt": "运行中不能修改",
    })
    assert editing_while_running.status_code == 409
    assert editing_while_running.json()["detail"] == "batch_item_running"

    history = client.get(f"{base}/executions").json()
    records = [client.get(f"{base}/executions/{row['execution']['id']}/record").json()
               for row in history if row["item_id"] == item["id"]]
    assert [record["inputs"]["draft"]["prompt"] for record in records] == [
        "初始提示词", "单独修改后的提示词",
    ]


def test_batch_variants_are_candidates_for_the_same_position(client, db, monkeypatch):
    headers, red, _, task = setup_task(client, db)
    position = next(p for p in task["positions"] if p["product_id"] == red["id"]
                    and p["purpose"] == "main")
    batch = f"{API}/tasks/{task['id']}/batches/image"
    adoption = f"{API}/delivery-positions/{position['id']}/adoption"
    settings = get_settings()
    monkeypatch.setattr(settings, "image_budget_cents", 10)
    monkeypatch.setattr(settings, "image_ceiling_cents", 1)
    variants = [
        create_draft(client, headers, task, red, entry="batch", primary=False, prompt=prompt,
                     position_id=position["id"])
        for prompt in ("白底", "黑底", "红底")
    ]

    def submit(items, key):
        response = client.post(f"{batch}/executions", headers=headers, json={
            "idempotency_key": key,
            "items": [{"id": item["id"], "expected_version": item["version"]} for item in items],
        })
        assert response.status_code == 202, response.text
        return [row["execution"]["outputs"][0]["id"] for row in response.json()]

    def approve(output_id):
        file_id = f"file-{output_id}"
        photo(db, file_id, "alpha", "alice")
        file = db.get_one(PrivateFile, file_id)
        output = db.get_one(CreationOutput, output_id)
        output.status, output.file_id, output.file_version = "pending_review", file.id, file.version
        db.commit()
        response = client.post(f"{API}/assets/{output_id}/review", headers=headers,
                               json={"version": 1, "decision": "approved"})
        assert response.status_code == 200, response.text

    outputs = submit(variants, "three-backgrounds")
    assert not has_reservation(db, position["id"])
    for output_id in outputs:
        approve(output_id)
        assert client.get(adoption).json() is None
    first = client.put(adoption, headers=headers, json={"version_id": outputs[0]})
    assert first.status_code == 200, first.text

    copied = client.post(f"{batch}/items/{variants[0]['id']}/copy", headers=headers, json={
        "expected_version": variants[0]["version"],
    })
    assert copied.status_code == 201, copied.text
    assert copied.json()["batch_position_id"] == position["id"]
    [new_output] = submit([copied.json()], "after-adoption")
    approve(new_output)
    assert client.get(adoption).json() == first.json()
    for confirmation in ({}, {"expected_version_id": outputs[1]}):
        rejected = client.put(
            adoption, headers=headers, json={"version_id": new_output, **confirmation},
        )
        assert rejected.status_code == 409, rejected.text
        assert client.get(adoption).json() == first.json()
    replaced = client.put(adoption, headers=headers, json={
        "version_id": new_output, "expected_version_id": outputs[0],
    })
    assert replaced.status_code == 200, replaced.text
    assert replaced.json()["version_id"] == new_output


def test_using_public_parameters_keeps_the_prompt_and_references(client, db):
    headers, red, _, task = setup_task(client, db)
    batch = f"{API}/tasks/{task['id']}/batches/image"
    assert client.put(batch, headers=headers, json={
        "expected_version": 0, "prompt": "公共提示词", "count": 3,
        "ratio": "3:4", "resolution": "2K",
    }).status_code == 200
    draft = create_draft(client, headers, task, red, entry="batch", prompt="独立提示词",
                         parameters={"count": 2, "ratio": "1:1", "resolution": "1K"})
    draft = add_product_photo_reference(client, headers, draft, red["photos"][0])
    response = client.post(f"{batch}/items/{draft['id']}/restore", headers=headers, json={
        "expected_version": draft["version"], "field": "parameters",
    })
    assert response.status_code == 200, response.text
    item = response.json()
    assert item["prompt"] == draft["prompt"]
    assert item["references"] == draft["references"]
    assert [item["parameters"][key] for key in ("count", "ratio", "resolution")] == [1, "3:4", "2K"]
    assert set(item["batch_overrides"]).isdisjoint({"count", "ratio", "resolution"})


def test_five_batch_images_use_the_same_text_only_generation_as_quick(client, db, monkeypatch):
    headers, _, _, _ = setup_task(client, db)
    product = create_product(client, headers["X-CSRF-Token"], "BATCH-TEXT-ONLY")
    task_response = client.post(
        f"{API}/tasks", headers=headers,
        json={"product_ids": [product["id"]], "contents": ["main", "detail"]},
    )
    assert task_response.status_code == 201, task_response.text
    task = task_response.json()
    prompt = "柔和的棚拍光线，白色背景"
    quick = create_draft(client, headers, task, product, entry="quick", prompt=prompt)
    settings = get_settings()
    monkeypatch.setattr(settings, "image_budget_cents", 6)
    monkeypatch.setattr(settings, "image_ceiling_cents", 1)
    quick_job = client.post(
        f"{API}/creations/{quick['id']}/executions", headers=headers,
        json={"expected_version": quick["version"], "idempotency_key": "quick-text"},
    )
    assert quick_job.status_code == 202, quick_job.text
    drafts = [
        create_draft(
            client, headers, task, product, entry="batch", purpose=purpose,
            primary=False, prompt=prompt,
        )
        for purpose in ("main", "detail", "main", "detail", "detail")
    ]
    response = client.post(
        f"{API}/tasks/{task['id']}/batches/image/executions", headers=headers,
        json={
            "idempotency_key": "five-text-images",
            "items": [{"id": row["id"], "expected_version": row["version"]} for row in drafts],
        },
    )
    assert response.status_code == 202, response.text
    batch = response.json()
    assert [row["item_id"] for row in batch] == [draft["id"] for draft in drafts]
    jobs = [quick_job.json(), *(row["execution"] for row in batch)]
    assert len({job["id"] for job in jobs}) == 6
    assert all(len(job["outputs"]) == 1 for job in jobs)
    assert all(job["outputs"][0]["status"] == "queued" for job in jobs)

    requests = []

    def generate(_, request):
        requests.append(request.to_payload())
        return ImageGenerationResponse.model_validate(
            {"data": [{"url": "https://example.test/result.png"}]}
        )

    size = db.get_one(Execution, jobs[0]["id"]).snapshot["size"]
    png = BytesIO()
    Image.new("RGB", tuple(map(int, size.split("x")))).save(png, "PNG")
    monkeypatch.setattr(ArkImageClient, "generate", generate)
    monkeypatch.setattr(runner, "download", lambda *_: png.getvalue())
    storage = MemoryStorage({})
    for job in jobs:
        output = job["outputs"][0]["id"]
        runner.process(db, output, storage, settings)
        runner.process(db, output, storage, settings)

    assert len(requests) == 6
    assert requests[0]["prompt"] == prompt
    assert "image" not in requests[0]
    assert requests == [requests[0]] * 6
    results = client.get(f"{API}/tasks/{task['id']}/results").json()
    assert {row["version_id"] for row in results} == {job["outputs"][0]["id"] for job in jobs}
    assert all(row["status"] == "pending_review" for row in results)
    assert len(storage.objects) == 6


def test_batch_is_atomic_idempotent_and_freezes_each_output(client, db, monkeypatch):
    headers, red, blue, task = setup_task(client, db)
    base = f"{API}/tasks/{task['id']}/batches/image"
    drafts = [
        create_draft(client, headers, task, product, entry="batch", primary=False, **extra)
        for product, extra in (
            (red, {}),
            (blue, {"parameters": {"count": 2}}),
            (red, {"prompt": ""}),
        )
    ]
    settings = get_settings()
    monkeypatch.setattr(settings, "image_budget_cents", 3)
    monkeypatch.setattr(settings, "image_ceiling_cents", 1)
    legacy = db.get_one(Creation, drafts[1]["id"])
    legacy.parameters = {**legacy.parameters, "count": 6}
    db.commit()

    def payload():
        return {
            "idempotency_key": "first-batch",
            "items": [{"id": row["id"], "expected_version": row["version"]} for row in drafts],
        }

    failed = client.post(f"{base}/executions", headers=headers, json=payload())
    assert failed.status_code == 422, failed.text
    assert failed.json()["detail"] == {
        "item_id": drafts[2]["id"], "code": "prompt_required", "field": "prompt",
    }
    db.rollback()
    assert db.scalar(select(func.count()).select_from(Execution)) == 0
    path = f"{API}/creations/{drafts[2]['id']}"
    drafts[2] = client.patch(
        path, headers=headers, json={"expected_version": 1, "prompt": "独立配置"},
    ).json()
    accepted = client.post(f"{base}/executions", headers=headers, json=payload())
    assert accepted.status_code == 202, accepted.text
    jobs = accepted.json()
    assert [len(j["execution"]["outputs"]) for j in jobs] == [1, 1, 1]
    legacy_job = db.get_one(Execution, jobs[1]["execution"]["id"])
    assert legacy_job.snapshot["draft"]["parameters"]["count"] == 1
    assert client.post(f"{base}/executions", headers=headers, json=payload()).json() == jobs
    repeat = {**payload(), "idempotency_key": "another-key"}
    assert client.post(f"{base}/executions", headers=headers, json=repeat).status_code == 409
    assert {j["item_id"] for j in client.get(f"{base}/executions").json()} == {
        row["id"] for row in drafts
    }
    assert len(client.get(f"{API}/tasks/{task['id']}/canvas").json()["nodes"]) == 0
    assert db.get_one(Execution, jobs[0]["execution"]["id"]).snapshot["product_photos"] == []
    assert db.get(Execution, jobs[-1]["execution"]["id"]).snapshot["draft"]["prompt"] == "独立配置"
    record_url = f"{base}/executions/{jobs[-1]['execution']['id']}/record"
    record = client.get(record_url)
    assert record.status_code == 200, record.text
    assert record.json()["inputs"]["draft"]["id"] == drafts[2]["id"]
    assert record.json()["inputs"]["draft"]["prompt"] == "独立配置"
    assert record.json()["execution"] == jobs[-1]["execution"]
    assert client.get(f"{base}/executions/missing/record").status_code == 404
    assert client.get(record_url.replace("/image/", "/video/")).status_code == 404
    assert client.patch(
        path, headers=headers, json={"expected_version": drafts[2]["version"], "prompt": "覆盖"},
    ).status_code == 409
    monkeypatch.setattr(db, "autoflush", False)
    copy = client.post(
        f"{base}/items/{drafts[2]['id']}/copy", headers=headers,
        json={"expected_version": drafts[2]["version"]},
    )
    assert copy.status_code == 201, copy.text
    assert copy.json()["id"] != drafts[2]["id"]
    assert copy.json()["prompt"] == "独立配置"
    assert copy.json()["batch_position_id"] is None
    assert len(client.get(f"{base}/executions").json()) == 3


def test_batch_public_changes_preserve_field_overrides(client, db):
    headers, red, blue, task = setup_task(client, db)
    base = f"{API}/tasks/{task['id']}/batches"
    inherited = create_draft(client, headers, task, red, entry="batch", prompt="")
    manual = create_draft(
        client, headers, task, blue, entry="batch", prompt="单项正文", parameters={"count": 2},
    )
    video = create_draft(client, headers, task, red, entry="batch", purpose="video", prompt="")
    public = client.put(
        f"{base}/image", headers=headers,
        json={"expected_version": 0, "prompt": "公共正文", "count": 3,
              "ratio": "3:4", "resolution": "2K"},
    )
    assert public.status_code == 200, public.text
    read = lambda row: client.get(f"{API}/creations/{row['id']}").json()  # noqa: E731
    assert public.json()["count"] == 1
    assert (read(inherited)["prompt"], read(inherited)["parameters"]["count"]) == ("公共正文", 1)
    assert (read(manual)["prompt"], read(manual)["parameters"]["count"]) == ("单项正文", 1)
    assert read(video)["prompt"] == ""
    assert client.get(f"{base}/image").json()["version"] == 1
    parameters = read(inherited)["parameters"]
    assert (parameters["ratio"], parameters["resolution"]) == ("3:4", "2K")
    current = read(manual)
    result = client.post(
        f"{base}/image/items/{current['id']}/restore", headers=headers,
        json={"expected_version": current["version"], "field": "prompt"},
    )
    assert result.status_code == 200, result.text
    assert (result.json()["prompt"], result.json()["parameters"]["count"]) == ("公共正文", 1)


def test_batch_public_gpt_settings_apply_to_inheriting_items(client, db, monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "itaiapi_api_key", SecretStr("test-itaiapi"))
    monkeypatch.setattr(settings, "itaiapi_image_models", "gpt-image-2,gpt-image-2.6-sunburst")
    headers, red, blue, task = setup_task(client, db)
    inherited = create_draft(client, headers, task, red, entry="batch", prompt="")
    manual_parameters = {"provider": "gpt-image", "model": "gpt-image-2", "quality": "medium"}
    manual = create_draft(client, headers, task, blue, entry="batch", parameters=manual_parameters)
    path = f"{API}/tasks/{task['id']}/batches/image"
    parameters = {
        "provider": "gpt-image", "model": "gpt-image-2.6-sunburst",
        "ratio": "9:16", "resolution": "1K", "quality": "high", "count": 1,
    }
    response = client.put(path, headers=headers, json={"expected_version": 0, **parameters})
    assert response.status_code == 200, response.text
    assert response.json() == {"version": 1, "prompt": "", "reference_images": [], **parameters}
    assert client.get(f"{API}/creations/{inherited['id']}").json()["parameters"] == parameters
    assert client.get(f"{API}/creations/{manual['id']}").json()["parameters"] == {
        **manual_parameters, "ratio": "1:1", "resolution": "1K", "count": 1,
    }
    new_item = create_draft(client, headers, task, red, entry="batch", primary=False, prompt="")
    assert new_item["parameters"] == parameters
    restored = client.post(
        f"{path}/items/{manual['id']}/restore", headers=headers,
        json={"expected_version": manual["version"], "field": "parameters"},
    )
    assert restored.status_code == 200, restored.text
    assert restored.json()["parameters"] == parameters


def test_batch_public_settings_accept_twenty_references_and_reset_inherited_values(client, db):
    headers, red, _, task = setup_task(client, db)
    inherited = create_draft(client, headers, task, red, entry="batch", prompt="")
    manual = create_draft(client, headers, task, red, entry="batch", primary=False, prompt="自定义")
    manual = add_product_photo_reference(client, headers, manual, red["photos"][0])
    path = f"{API}/tasks/{task['id']}/batches/image"
    images = []
    for number in range(1, 22):
        source = f"public-{number}"
        photo(db, source, "alpha", "alice")
        images.append({"number": number, "kind": "upload", "source_id": source})
    settings = {"prompt": "公共提示词 @图20", "ratio": "3:4", "resolution": "2K"}
    saved = client.put(path, headers=headers, json={
        "expected_version": 0, **settings, "reference_images": images[:20],
    })
    assert saved.status_code == 200, saved.text
    assert len(saved.json()["reference_images"]) == 20
    inherited_url = f"{API}/creations/{inherited['id']}"
    current = client.get(inherited_url).json()
    ref, = current["references"]
    assert ref["file_id"] == "public-20"
    assert current["prompt"] == f"公共提示词 [[ref:{ref['id']}]]"
    assert create_draft(
        client, headers, task, red, entry="batch", primary=False, prompt="",
    )["references"] == [ref]
    rejected = client.put(path, headers=headers, json={
        "expected_version": saved.json()["version"], **settings, "reference_images": images,
    })
    assert rejected.status_code == 422, rejected.text
    assert client.get(path).json() == saved.json()

    reset = client.put(path, headers=headers, json={
        "expected_version": saved.json()["version"],
        "prompt": "", "count": 1, "reference_images": [],
    })
    assert reset.status_code == 200, reset.text
    assert reset.json()["reference_images"] == []
    assert client.get(path).json() == reset.json()
    cleared = client.get(inherited_url).json()
    assert cleared["prompt"] == ""
    assert cleared["references"] == []
    assert cleared["parameters"] == ImageParameters().model_dump()
    retained = client.get(f"{API}/creations/{manual['id']}").json()
    assert retained["prompt"] == manual["prompt"]
    assert retained["references"] == manual["references"]


def test_batch_scope_change_clears_old_sku_references_and_can_restore_defaults(client, db):
    from ..module05.test_canvas import add_product_photo_reference

    headers, red, blue, task = setup_task(client, db)
    draft = create_draft(client, headers, task, red, entry="batch", prompt="手写正文")
    path = f"{API}/creations/{draft['id']}"
    other_photo = blue["photos"][0]
    rejected = client.post(
        f"{path}/references", headers=headers,
        json={
            "expected_version": draft["version"], "kind": "upload", "usage": "product",
            "source_id": other_photo["file_id"], "file_version": other_photo["version"],
        },
    )
    assert rejected.status_code == 422, rejected.text
    assert rejected.json()["detail"]["code"] == "reference_other_sku"
    draft = add_product_photo_reference(client, headers, draft, red["photos"][0])
    assert client.get(f"{path}/input-snapshot").json()["product_photos"] == red["photos"]
    url = f"{API}/tasks/{task['id']}/batches/image"
    new_position = next(
        p for p in task["positions"] if p["product_id"] == blue["id"] and p["purpose"] == "main"
    )
    item = f"{url}/items/{draft['id']}"
    changed = client.patch(
        item, headers=headers,
        json={"expected_version": draft["version"], "position_id": new_position["id"]},
    )
    assert changed.status_code == 200, changed.text
    current = changed.json()
    assert current["references"] == []
    assert (current["product_id"], current["prompt"]) == (blue["id"], "手写正文")
    assert client.get(f"{path}/readiness").json() == {"issues": []}
    assert client.get(f"{path}/input-snapshot").json()["product_photos"] == []
    assert client.put(
        url, headers=headers, json={"expected_version": 0, "prompt": "默认正文", "count": 2},
    ).status_code == 200
    current = client.get(f"{API}/creations/{draft['id']}").json()
    restored = client.post(
        f"{item}/restore", headers=headers, json={"expected_version": current["version"]},
    )
    assert restored.status_code == 200, restored.text
    assert restored.json()["prompt"] == "默认正文"
    assert restored.json()["parameters"]["count"] == 1
    assert client.delete(
        f"{item}?expected_version={restored.json()['version']}", headers=headers,
    ).status_code == 204
    assert client.get(f"{API}/tasks/{task['id']}/creations?entry=batch").json() == []


def test_submitted_batch_item_accepts_reference_only_replacement(client, db, monkeypatch):
    headers, product, _, task = setup_task(client, db)
    photo(db, "replacement", "alpha", "alice")
    settings = get_settings()
    monkeypatch.setattr(settings, "image_budget_cents", 10)
    monkeypatch.setattr(settings, "image_ceiling_cents", 1)
    item = create_draft(client, headers, task, product, entry="batch")
    item = add_product_photo_reference(client, headers, item, product["photos"][0])
    ref, = item["references"]
    base = f"{API}/tasks/{task['id']}/batches/image"
    first = client.post(f"{base}/executions", headers=headers, json={
        "idempotency_key": "initial-reference-run",
        "items": [{"id": item["id"], "expected_version": item["version"]}],
    })
    assert first.status_code == 202, first.text
    db.get_one(CreationOutput, first.json()[0]["execution"]["outputs"][0]["id"]).status = (
        "pending_review"
    )
    db.commit()
    updated = client.patch(f"{base}/items/{item['id']}/prompt", headers=headers, json={
        "expected_version": item["version"], "prompt": item["prompt"],
        "reference_changes": [{"id": ref["id"], "source_id": "replacement"}],
    })
    assert updated.status_code == 200, updated.text
    latest, = updated.json()["references"]
    assert (latest["id"], latest["source_id"]) == (ref["id"], "replacement")
    record = client.get(f"{base}/executions/{first.json()[0]['execution']['id']}/record").json()
    assert record["inputs"]["draft"]["references"][0]["source_id"] == ref["source_id"]
    second = client.post(f"{base}/executions", headers=headers, json={
        "idempotency_key": "replaced-reference-run",
        "items": [{"id": item["id"], "expected_version": updated.json()["version"]}],
    })
    assert second.status_code == 202, second.text
    record = client.get(f"{base}/executions/{second.json()[0]['execution']['id']}/record").json()
    assert record["inputs"]["draft"]["references"][0]["source_id"] == "replacement"
