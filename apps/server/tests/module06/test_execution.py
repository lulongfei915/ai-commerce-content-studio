from io import BytesIO

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy.orm import Session

from app.adapters.ark_image import ArkImageClient, ImageGenerationResponse
from app.modules.assets.models import PrivateFile
from app.modules.execution import runner
from app.modules.execution.models import Execution
from app.shared.config import get_settings

from ..module03.test_production_setup import API, create_product
from ..module03.test_production_setup import photo as seed_photo
from ..module05.test_canvas import add_product_photo_reference, create_draft, setup_task


def test_quick_image_can_submit_twice_to_the_same_delivery_position(client, db, monkeypatch):
    headers, product, _, task = setup_task(client, db)
    draft = create_draft(client, headers, task, product, entry="quick")
    position = next(row for row in task["positions"] if row["product_id"] == product["id"]
                    and row["purpose"] == draft["purpose"])
    monkeypatch.setattr(get_settings(), "image_budget_cents", 2)
    monkeypatch.setattr(get_settings(), "image_ceiling_cents", 1)
    path = f"{API}/creations/{draft['id']}/executions"
    jobs = []
    for key in ("first-quick-image", "second-quick-image"):
        response = client.post(path, headers=headers, json={
            "expected_version": draft["version"], "idempotency_key": key,
            "position_id": position["id"],
        })
        assert response.status_code == 202, response.text
        jobs.append(response.json())
    assert jobs[0]["id"] != jobs[1]["id"]
    assert all(job["outputs"][0]["status"] == "queued" for job in jobs)
    assert all(db.get(Execution, job["id"]).position_id == position["id"] for job in jobs)


@pytest.mark.parametrize("entry", ["quick", "canvas"])
def test_image_without_product_inputs_reaches_provider_as_text(client, db, monkeypatch, entry):
    headers, _, _, _ = setup_task(client, db)
    product = create_product(client, headers["X-CSRF-Token"], "TEXT-ONLY")
    response = client.post(
        f"{API}/tasks",
        headers=headers,
        json={"product_ids": [product["id"]], "contents": ["main"]},
    )
    assert response.status_code == 201, response.text
    task = response.json()
    prompt = "生成一只猫"
    draft = create_draft(client, headers, task, product, entry=entry, prompt=prompt)
    path = f"{API}/creations/{draft['id']}"
    assert client.get(path + "/readiness").json() == {"issues": []}
    assert client.get(path + "/input-snapshot").json()["product_photos"] == []

    settings = get_settings()
    monkeypatch.setattr(settings, "image_budget_cents", 2)
    monkeypatch.setattr(settings, "image_ceiling_cents", 1)
    response = client.post(
        path + "/executions",
        headers=headers,
        json={"expected_version": 1, "idempotency_key": "text"},
    )
    assert response.status_code == 202, response.text
    job = response.json()
    assert job["outputs"][0]["status"] == "queued"
    requests = []

    def generate(_, request):
        requests.append(request.to_payload())
        return ImageGenerationResponse.model_validate(
            {"data": [{"url": "https://example.test/cat.png"}]}
        )

    monkeypatch.setattr(ArkImageClient, "generate", generate)
    runner.process(db, job["outputs"][0]["id"], None, settings)
    assert len(requests) == 1
    assert requests[0]["prompt"] == prompt
    assert requests[0]["watermark"] is False
    assert "image" not in requests[0]

@pytest.mark.parametrize("entry", ["quick", "canvas"])
def test_image_sends_only_explicitly_selected_product_photos(client, db, monkeypatch, entry):
    headers, other_product, product, task = setup_task(client, db)
    draft = create_draft(client, headers, task, product, entry=entry)
    monkeypatch.setattr(get_settings(), "image_budget_cents", 3)
    monkeypatch.setattr(get_settings(), "image_ceiling_cents", 1)
    path = f"{API}/creations/{draft['id']}"
    data = {"expected_version": 1, "idempotency_key": "photo"}
    response = client.post(path + "/executions", headers=headers, json=data)
    assert response.status_code == 202, response.text
    job = db.get(Execution, response.json()["id"])
    assert runner.frozen_media(db, job.tenant_id, job.snapshot) == []
    assert job.snapshot["product_fact_version"] == product["fact_version"]

    def select_photo(source):
        return client.post(
            path + "/references",
            headers=headers,
            json={
                "expected_version": 1,
                "kind": "upload",
                "usage": "product",
                "source_id": source["file_id"],
                "file_version": source["version"],
            },
        )

    other = select_photo(other_product["photos"][0])
    assert other.status_code == 422
    assert other.json()["detail"]["code"] == "reference_other_sku"
    added = select_photo(product["photos"][0])
    assert added.status_code == 200, added.text
    response = client.post(
        path + "/executions",
        headers=headers,
        json={"expected_version": added.json()["version"], "idempotency_key": "selected"},
    )
    assert response.status_code == 202, response.text
    job = db.get(Execution, response.json()["id"])
    assert job.snapshot["references"] == added.json()["references"]
    assert runner.frozen_media(db, job.tenant_id, job.snapshot) == [
        ("sample-blue-canvas", "image/png"),
    ]

    photo = db.get(PrivateFile, "blue-canvas")
    assert photo is not None
    photo.status = "inactive"
    db.commit()
    assert client.get(path + "/readiness").json()["issues"][0]["code"] == "reference_not_ready"
    ref = added.json()["references"][0]["id"]
    removed = client.delete(f"{path}/references/{ref}?expected_version=2", headers=headers)
    assert removed.status_code == 200, removed.text
    assert client.get(path + "/readiness").json() == {"issues": []}


def test_quick_image_resolves_mentions_in_provider_image_order(client, db, monkeypatch):
    headers, _, product, task = setup_task(client, db)
    seed_photo(db, "quick-style", "alpha", "alice")
    draft = create_draft(client, headers, task, product, entry="quick")
    path = f"{API}/creations/{draft['id']}"
    added = client.post(
        path + "/references",
        headers=headers,
        json={"expected_version": 1, "kind": "upload", "source_id": "quick-style"},
    )
    assert added.status_code == 200, added.text
    draft = add_product_photo_reference(client, headers, added.json(), product["photos"][0])
    style, product_ref = draft["references"]
    text = f"用[[ref:{style['id']}]]的背景展示[[ref:{product_ref['id']}]]"
    saved = client.patch(
        path, headers=headers, json={"expected_version": draft["version"], "prompt": text}
    )
    assert saved.status_code == 200, saved.text
    settings = get_settings()
    monkeypatch.setattr(settings, "image_budget_cents", 2)
    monkeypatch.setattr(settings, "image_ceiling_cents", 1)
    submitted = client.post(
        path + "/executions",
        headers=headers,
        json={"expected_version": saved.json()["version"], "idempotency_key": "mentions"},
    )
    assert submitted.status_code == 202, submitted.text
    requests = []

    def generate(_, request):
        requests.append(request.to_payload())
        return ImageGenerationResponse.model_validate({"data": [{"url": "https://example.test/image.png"}]})

    class Storage:
        def read(self, key, _):
            return BytesIO(key.encode())

    monkeypatch.setattr(ArkImageClient, "generate", generate)
    runner.process(db, submitted.json()["outputs"][0]["id"], Storage(), settings)
    assert len(requests) == 1
    assert requests[0]["watermark"] is False
    assert requests[0]["image"] == [
        runner.data_url("image/png", b"sample-blue-canvas"),
        runner.data_url("image/png", b"sample-quick-style"),
    ]
    assert requests[0]["prompt"] == "用图2的背景展示图1"
    assert client.get(path).json()["prompt"] == text


def test_quick_removing_an_image_removes_its_saved_mentions(client, db):
    headers, _, product, task = setup_task(client, db)
    draft = create_draft(client, headers, task, product, entry="quick")
    draft = add_product_photo_reference(client, headers, draft, product["photos"][0])
    ref = draft["references"][0]["id"]
    path = f"{API}/creations/{draft['id']}"
    saved = client.patch(
        path,
        headers=headers,
        json={"expected_version": draft["version"], "prompt": f"展示[[ref:{ref}]]"},
    )
    assert saved.status_code == 200, saved.text
    removed = client.delete(
        f"{path}/references/{ref}", headers=headers,
        params={"expected_version": saved.json()["version"]},
    )
    assert removed.status_code == 200, removed.text
    assert removed.json()["prompt"] == "展示"
    assert client.get(path + "/readiness").json() == {"issues": []}


def test_idempotent_submission_reserves_budget_and_cancel_releases_it(
    client: TestClient, db: Session, monkeypatch
) -> None:
    headers, product, _, task = setup_task(client, db)
    draft = create_draft(client, headers, task, product)
    path = f"{API}/creations/{draft['id']}/executions"
    body = {"expected_version": draft["version"], "idempotency_key": "first-click"}
    settings = get_settings()
    monkeypatch.setattr(settings, "image_budget_unlimited", False)
    for budget, ceiling in ((0, 0), (5, 0), (0, 5)):
        monkeypatch.setattr(settings, "image_budget_cents", budget)
        monkeypatch.setattr(settings, "image_ceiling_cents", ceiling)
        rejected = client.post(path, headers=headers, json=body)
        assert rejected.status_code == 402
        assert rejected.json() == {"detail": "budget_not_configured"}
    assert client.get(path).json() == []
    monkeypatch.setattr(settings, "image_budget_cents", 5)
    monkeypatch.setattr(settings, "image_ceiling_cents", 5)
    first = client.post(path, headers=headers, json=body)
    assert first.status_code == 202, first.text
    job = first.json()
    assert job["outputs"][0]["status"] == "queued"
    assert client.post(path, headers=headers, json=body).json() == job
    another = {**body, "idempotency_key": "another"}
    rejected = client.post(path, headers=headers, json=another)
    assert rejected.status_code == 402
    assert rejected.json() == {"detail": "budget_unavailable"}
    cancelled = client.post(f"{API}/executions/{job['id']}/cancel", headers=headers)
    assert cancelled.json()["outputs"][0]["status"] == "cancelled"
    assert client.post(path, headers=headers, json=another).status_code == 202


def test_lost_worker_moves_to_unknown_and_requires_reconciliation(client, db, monkeypatch):
    from app.modules.creation.models import CreationOutput
    from app.modules.execution.runner import process

    headers, product, _, task = setup_task(client, db)
    draft = create_draft(client, headers, task, product)
    settings = get_settings()
    monkeypatch.setattr(settings, "image_budget_cents", 10)
    monkeypatch.setattr(settings, "image_ceiling_cents", 10)
    job = client.post(
        f"{API}/creations/{draft['id']}/executions",
        headers=headers,
        json={"expected_version": 1, "idempotency_key": "crash"},
    ).json()
    identifier = job["outputs"][0]["id"]
    output = db.get(CreationOutput, identifier)
    output.status = "generating"
    db.commit()
    process(db, identifier, None, settings)
    assert output.status == "unknown"
    path = f"{API}/outputs/{identifier}"
    assert client.post(path + "/retry", headers=headers).status_code == 409
    evidence = {
        "outcome": "not_accepted",
        "actual_cents": 0,
        "provider_id": "test-original",
        "evidence": "测试账单核对，原请求未受理",
    }
    r = client.post(path + "/reconcile", headers=headers, json=evidence)
    assert r.status_code == 200, r.text
    assert client.post(path + "/reconcile", headers=headers, json=evidence).status_code == 409
    assert client.post(path + "/retry", headers=headers).json()["outputs"][0]["status"] == "queued"


def test_unlimited_images_still_reserve_and_can_retry(client, db, monkeypatch):
    from app.modules.creation.models import CreationOutput
    from app.modules.execution.models import ImageStep

    headers, product, _, task = setup_task(client, db)
    draft = create_draft(client, headers, task, product, entry="quick")
    settings = get_settings()
    monkeypatch.setattr(settings, "image_budget_unlimited", True)
    monkeypatch.setattr(settings, "image_budget_cents", 0)
    monkeypatch.setattr(settings, "image_ceiling_cents", 18)
    path = f"{API}/creations/{draft['id']}"
    body = {"expected_version": draft["version"], "idempotency_key": "unlimited"}
    response = client.post(path + "/executions", headers=headers, json=body)
    assert response.status_code == 202, response.text
    item = response.json()["outputs"][0]
    assert (item["status"], item["reserved_cents"], item["fee_state"]) == ("queued", 18, "reserved")

    output = db.get(CreationOutput, item["id"])
    step = db.get(ImageStep, item["id"])
    output.status, step.actual_cents, step.fee_state = "generation_failed", 0, "released"
    db.commit()
    retry = client.post(f"{API}/outputs/{output.id}/retry", headers=headers)
    assert retry.status_code == 200, retry.text
    assert retry.json()["outputs"][0] == item

    monkeypatch.setattr(settings, "assistance_ceiling_cents", 1)
    monkeypatch.setattr(settings, "assistance_budget_unlimited", False)
    monkeypatch.setattr(settings, "ark_api_key", SecretStr("mock-key"))
    assistance = client.post(
        path + "/assistances",
        headers=headers,
        json={"kind": "optimize", "expected_version": draft["version"]},
    )
    assert assistance.json() == {"detail": "budget_not_configured"}


def test_unlimited_assistance_still_requires_a_cost_reservation(client, db, monkeypatch):
    from app.modules.commerce.models import ModelCall
    from app.shared.config import Settings

    headers, product, _, task = setup_task(client, db)
    draft = create_draft(client, headers, task, product, entry="quick")
    monkeypatch.setenv("ASSISTANCE_BUDGET_UNLIMITED", "true")
    settings = Settings(
        _env_file=None,
        image_budget_cents=0,
        assistance_ceiling_cents=0,
    )
    monkeypatch.setitem(client.app.dependency_overrides, get_settings, lambda: settings)
    path = f"{API}/creations/{draft['id']}/assistances"
    body = {"kind": "optimize", "expected_version": draft["version"]}
    rejected = client.post(path, headers=headers, json=body)
    assert rejected.json() == {"detail": "budget_not_configured"}

    monkeypatch.setattr(settings, "assistance_ceiling_cents", 20)
    monkeypatch.setattr(
        "app.modules.prompt_assist.routes.suggest",
        lambda *args: ("优化后的提示词", "test-request", {}),
    )
    accepted = client.post(path, headers=headers, json=body)
    assert accepted.status_code == 201, accepted.text
    assert accepted.json()["status"] == "ready"
    assert db.get(ModelCall, accepted.json()["id"]).reserved_cents == 20
