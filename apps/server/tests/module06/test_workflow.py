import json
import shutil
import subprocess
from importlib import import_module
from io import BytesIO
from zipfile import ZipFile

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.adapters.ark_image import ArkImageClient, ImageGenerationResponse
from app.main import app
from app.modules.assets.routes import get_storage
from app.modules.commerce.models import ModelCall
from app.modules.creation.models import CreationOutput
from app.modules.delivery.models import Adoption
from app.modules.execution.models import ImageStep
from app.modules.identity.models import Membership, Tenant
from app.shared.config import get_settings

from ..module02.conftest import login
from ..module03.test_production_setup import API, photo
from ..module05.test_canvas import add_product_photo_reference, create_draft, setup_task


@pytest.mark.parametrize("second_media", ["detail", "video"])
def test_shared_studio_operator_needs_supervisor_review(
    client, db, monkeypatch, tmp_path, second_media,
):
    from app.modules.execution import runner, video_runner

    lead_headers, product, _, task = setup_task(client, db)
    task = client.post(
        f"{API}/tasks", headers=lead_headers,
        json={"product_ids": [product["id"]], "contents": ["main", second_media]},
    ).json()
    db.get(Tenant, "alpha").slug = "studio"
    db.get(Membership, ("alpha", "dina")).download_allowed = False
    db.commit()
    settings = get_settings()
    monkeypatch.setattr(settings, "image_budget_cents", 50)
    monkeypatch.setattr(settings, "image_ceiling_cents", 10)
    png = BytesIO()
    Image.new("RGB", (1024, 1024), "red").save(png, format="PNG")
    monkeypatch.setattr(runner, "download", lambda *_: png.getvalue())
    if second_media == "video":
        if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
            pytest.skip("MP4 archive requires ffmpeg and ffprobe")
        from pydantic import SecretStr

        monkeypatch.setattr(settings, "video_budget_unlimited", True)
        monkeypatch.setattr(settings, "ark_api_key", SecretStr("test-key"))
        path = tmp_path / "result.mp4"
        subprocess.run([
            "ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=red:s=1280x720:r=24",
            "-t", "5", "-c:v", "libx264", "-preset", "ultrafast", str(path),
        ], check=True)
        video = path.read_bytes()
        monkeypatch.setattr(video_runner, "download", lambda *_: video)

    class Store:
        files = {}

        def put(self, key, stream, *_):
            self.files[key] = stream.read()

        def read(self, key, _range):
            return BytesIO(self.files[key])

    app.dependency_overrides[get_storage] = Store

    def generate(headers, position, key, purpose="main"):
        draft = create_draft(client, headers, task, product, purpose=purpose)
        response = client.post(f"{API}/creations/{draft['id']}/executions", headers=headers, json={
            "expected_version": draft["version"], "idempotency_key": key, "position_id": position,
        })
        assert response.status_code == 202, response.text
        output = db.get(CreationOutput, response.json()["outputs"][0]["id"])
        step = db.get(ImageStep, output.id)
        output.status, step.result_url = "saving", "https://example.test/result"
        db.commit()
        runner.process(db, output.id, Store(), settings)
        return output

    position = next(p["id"] for p in task["positions"] if
                    p["product_id"] == product["id"] and p["purpose"] == "main")
    detail = next(p["id"] for p in task["positions"] if p["purpose"] == second_media)
    task_review = f"{API}/tasks/{task['id']}/review-submission"
    package_url = f"{API}/tasks/{task['id']}/delivery-package"
    operator = {"X-CSRF-Token": login(client, "dina", "studio")}
    output = generate(operator, position, "operator")
    spare = generate(operator, None, "spare")
    second = generate(operator, detail, "second-v1", second_media)
    assert output.status == spare.status == second.status == "candidate"
    review = f"{API}/assets/{output.id}/review"
    decision = {"version": 1, "decision": "approved"}
    assert client.post(review, headers=operator, json=decision).status_code == 403
    body = {
        "expected_task_version": task["version"],
        "expected_submission_id": None,
        "selections": {position: output.id},
    }
    assert client.post(task_review, headers=operator, json=body).status_code == 409
    body["selections"][detail] = second.id
    submitted = client.post(task_review, headers=operator, json=body)
    assert submitted.status_code == 201, submitted.text
    submission = submitted.json()
    assert submission["status"] == "pending_review"
    assert client.get(package_url).status_code == 409
    assert client.put(
        f"{API}/tasks/{task['id']}/requirements", headers=operator,
        json={"expected_version": task["version"], "rows": [
            {"product_id": product["id"], "purpose": "main", "module": "商品主图", "count": 1},
        ]},
    ).json() == {"detail": "task_review_pending"}
    assert client.post(task_review, headers=operator, json=body).status_code == 409
    assert client.post(
        f"{task_review}/approve", headers=operator, json={"submission_id": submission["id"]},
    ).status_code == 403
    lead_headers["X-CSRF-Token"] = login(client, company="studio")
    assert {r["version_id"] for r in client.get(f"{API}/reviews").json()} == {
        output.id, second.id,
    }
    assert [r["task_id"] for r in client.get(f"{API}/review-submissions").json()] == [task["id"]]
    assert client.post(
        f"{API}/assets/{spare.id}/review", headers=lead_headers, json=decision,
    ).status_code == 409
    assert client.post(review, headers=lead_headers, json=decision).status_code == 200
    adoption = f"{API}/delivery-positions/{position}/adoption"
    assert client.get(adoption).json() is None
    assert client.get(package_url).status_code == 409
    assert client.post(
        f"{API}/assets/{second.id}/review", headers=lead_headers,
        json={"version": 1, "decision": "rejected", "reason": "需要重新制作"},
    ).status_code == 200
    assert client.get(task_review).json()["status"] == "changes_requested"
    operator["X-CSRF-Token"] = login(client, "dina", "studio")
    replacement = generate(operator, detail, "second-v2", second_media)
    body["selections"][detail] = replacement.id
    body["expected_submission_id"] = submission["id"]
    resubmit = client.post(task_review, headers=operator, json=body)
    assert resubmit.status_code == 201, resubmit.text
    assert resubmit.json()["round"] == 2
    lead_headers["X-CSRF-Token"] = login(client, company="studio")
    assert [r["version_id"] for r in client.get(f"{API}/reviews").json()] == [replacement.id]
    assert client.post(
        f"{task_review}/approve", headers=lead_headers, json={"submission_id": submission["id"]},
    ).status_code == 409
    approved = client.post(
        f"{task_review}/approve", headers=lead_headers,
        json={"submission_id": resubmit.json()["id"]},
    )
    assert approved.status_code == 200, approved.text
    assert approved.json()["status"] == "approved"
    login(client, "dina", "studio")
    receipt = client.get(adoption).json()
    assert receipt["version_id"] == output.id
    single = client.get(receipt["download"])
    assert single.status_code == 200, single.text
    assert single.headers["Content-Disposition"].startswith("attachment;")
    assert single.content == png.getvalue()
    package = client.get(package_url)
    assert package.status_code == 200, package.text
    with ZipFile(BytesIO(package.content)) as archive:
        manifest = json.loads(archive.read("manifest.json"))
        assert {row["version_id"] for row in manifest} == {output.id, replacement.id}
        if second_media == "video":
            video_file = next(row["file"] for row in manifest if row["purpose"] == "video")
            assert archive.read(video_file) == video
    lead_headers["X-CSRF-Token"] = login(client, company="studio")
    own = generate(lead_headers, None, "supervisor")
    assert own.status == "approved"
    assert db.get(ImageStep, own.id).decision["automatic"] is True
    assert client.get(adoption).json()["version_id"] == output.id
    assert client.post(
        f"{API}/assets/{own.id}/review", headers=lead_headers, json=decision,
    ).status_code == 403
    assert client.post(
        f"{API}/assets/{replacement.id}/revoke", headers=lead_headers,
        json={"version": 1, "reason": "需要更换"},
    ).status_code == 200
    login(client, "dina", "studio")
    assert client.get(receipt["download"]).status_code == 409
    assert client.get(package_url).status_code == 409


def test_worker_archives_once_and_delivery_checks_approval(
    client: TestClient, db: Session, monkeypatch
) -> None:
    headers, product, _, task = setup_task(client, db)
    draft = create_draft(client, headers, task, product)
    draft = add_product_photo_reference(client, headers, draft, product["photos"][0])
    settings = get_settings()
    monkeypatch.setattr(settings, "image_budget_cents", 10)
    monkeypatch.setattr(settings, "image_ceiling_cents", 10)
    monkeypatch.setattr(settings, "assistance_ceiling_cents", 5)
    path = f"{API}/creations/{draft['id']}/executions"
    job = client.post(
        path, headers=headers, json={"expected_version": draft["version"], "idempotency_key": "run"}
    )
    identifier = job.json()["outputs"][0]["id"]
    assert client.get(f"{API}/reviews").status_code == 200
    from app.modules.execution import runner

    png = BytesIO()
    Image.new("RGB", (1024, 1024), "red").save(png, format="PNG")
    files = {"sample-red-canvas": png.getvalue()}

    class Store:
        def put(self, key, body, content_type, size):
            if key not in files:
                files[key] = b""
                raise OSError("simulated archive interruption")
            files[key] = body.read()

        def read(self, key, byte_range):
            return BytesIO(files[key])

    calls = []

    def generate(self, request):
        calls.append(request)
        return ImageGenerationResponse.model_validate(
            {"data": [{"url": "https://example.test/one.png"}], "request_id": "test-request"}
        )

    monkeypatch.setattr(ArkImageClient, "generate", generate)
    monkeypatch.setattr(runner, "download", lambda *_: png.getvalue())
    app.dependency_overrides[get_storage] = Store
    runner.process(db, identifier, Store(), settings)
    runner.process(db, identifier, Store(), settings)
    assert (
        client.get(f"{API}/executions/{job.json()['id']}").json()["outputs"][0]["status"]
        == "save_failed"
    )
    retry = client.post(f"{API}/outputs/{identifier}/retry", headers=headers)
    assert retry.json()["outputs"][0]["status"] == "saving"
    runner.process(db, identifier, Store(), settings)
    assert len(calls) == 1
    assert calls[0].image[0].startswith("data:image/png;base64,")
    result = client.get(f"{API}/tasks/{task['id']}/results").json()[0]
    assert result["status"] == "pending_review"
    assert [item["version_id"] for item in client.get(f"{API}/reviews").json()] == [identifier]
    assert db.scalar(select(ModelCall.id)) is None
    pos = next(
        p for p in task["positions"] if p["product_id"] == product["id"] and p["purpose"] == "main"
    )
    adopt = f"{API}/delivery-positions/{pos['id']}/adoption"
    assert client.put(adopt, headers=headers, json={"version_id": identifier}).status_code == 409
    review = f"{API}/assets/{identifier}/review"
    decision = {"version": 1, "decision": "approved"}
    membership = db.get(Membership, ("alpha", "alice"))
    membership.role = "reviewer"
    db.commit()
    assert client.post(review, headers=headers, json=decision).status_code == 200
    assert client.post(review, headers=headers, json=decision).status_code == 409
    receipt = client.get(adopt).json()
    assert receipt is not None
    assert receipt["version_id"] == identifier
    assert client.get(receipt["download"]).content == png.getvalue()
    package = client.get(f"{API}/tasks/{task['id']}/delivery-package")
    assert package.status_code == 200
    with ZipFile(BytesIO(package.content)) as archive:
        manifest = json.loads(archive.read("manifest.json"))
        assert len(manifest) == len(task["positions"])
        ready = next(row for row in manifest if row["position"] == pos["id"])
        assert ready["version_id"] == identifier
        assert archive.read(ready["file"]) == png.getvalue()
    assert client.put(adopt, headers=headers, json={"version_id": identifier}).status_code == 403
    photo(db, "alternative", "alpha", "alice")
    db.add(
        CreationOutput(
            id="alternative",
            creation_id=draft["id"],
            execution_id=job.json()["id"],
            output_index=1,
            version=1,
            status="pending_review",
            file_id="alternative",
            file_version=2,
        )
    )
    db.flush()
    db.add(ImageStep(output_id="alternative", execution_id=job.json()["id"], reserved_cents=0))
    db.commit()
    alternative = f"{API}/assets/alternative/review"
    assert client.post(alternative, headers=headers, json=decision).status_code == 200
    assert client.get(adopt).json() == receipt
    membership.role = "admin"
    db.commit()
    preview = f"{API}/tasks/{task['id']}/requirements/preview"
    row = {"product_id": product["id"], "purpose": "main", "module": "商品主图", "count": 1}
    for changes, removed in [
        ({}, 0),
        ({"module": "侧面"}, 1),
        ({"ratio": "4:3", "resolution": "2K"}, 1),
    ]:
        body = {"expected_version": task["version"], "rows": [{**row, **changes}]}
        assert client.post(preview, headers=headers, json=body).json() == {"removed": removed}
    assert client.get(adopt).json() == receipt
    assert client.delete(adopt, headers=headers).status_code == 204
    assert client.get(receipt["download"]).status_code == 409
    second = client.put(adopt, headers=headers, json={"version_id": identifier}).json()
    assert second["download"] != receipt["download"]
    revoked = client.post(
        f"{API}/assets/{identifier}/revoke",
        headers=headers,
        json={"version": 1, "reason": "标签需重新核对"},
    )
    assert revoked.status_code == 200
    assert client.get(second["download"]).status_code == 409


def test_assistance_binds_draft_version_and_undo(client: TestClient, db: Session, monkeypatch):
    headers, product, _, task = setup_task(client, db)
    draft = create_draft(client, headers, task, product)
    cards = client.get(f"{API}/prompt-cards")
    assert cards.status_code == 200
    from app.modules.prompt_assist import routes

    monkeypatch.setattr(routes, "suggest", lambda *_: ("棚拍建议", "request-1", {}))
    settings = get_settings()
    monkeypatch.setattr(settings, "image_budget_cents", 10)
    monkeypatch.setattr(settings, "assistance_ceiling_cents", 0)
    source = f"{API}/creations/{draft['id']}/assistances"
    data = {"kind": "optimize", "expected_version": 1}
    rejected = client.post(source, headers=headers, json=data)
    assert rejected.status_code == 402
    assert rejected.json() == {"detail": "budget_not_configured"}
    assert client.get(source).json() == []
    monkeypatch.setattr(settings, "assistance_ceiling_cents", 5)
    response = client.post(source, headers=headers, json=data)
    assert response.status_code == 201, response.text
    item = response.json()
    base = f"{API}/assistances/{item['id']}"
    assert client.post(base + "/apply", headers=headers).json()["prompt"] == "棚拍建议"
    assert client.post(base + "/undo", headers=headers).json()["prompt"] == draft["prompt"]
    assert client.post(base + "/apply", headers=headers).status_code == 409


def test_missing_assistance_model_releases_reservation(
    client: TestClient, db: Session, monkeypatch,
):
    from app.modules.commerce.models import ModelCall

    headers, product, _, task = setup_task(client, db)
    draft = create_draft(client, headers, task, product)
    settings = get_settings()
    monkeypatch.setattr(settings, "assistance_budget_unlimited", True)
    monkeypatch.setattr(settings, "assistance_ceiling_cents", 5)
    monkeypatch.setattr(settings, "ark_prompt_model", "")
    monkeypatch.setattr(settings, "ark_vision_model", "")
    source = f"{API}/creations/{draft['id']}/assistances"
    response = client.post(
        source, headers=headers, json={"kind": "optimize", "expected_version": 1},
    )
    assert response.status_code == 503
    assert response.json() == {"detail": "assistance_model_not_configured"}
    item = client.get(source).json()[0]
    assert item["original"] == draft["prompt"]
    assert item["status"] == "blocked"
    assert db.get(ModelCall, item["id"]).reserved_cents == 0


def test_delivery_backfill_fills_only_unambiguous_empty_positions(client: TestClient, db: Session):
    headers, red, blue, task = setup_task(client, db)
    other = client.post(
        f"{API}/tasks",
        headers=headers,
        json={"product_ids": [red["id"]], "contents": ["main"]},
    ).json()
    for owner, product, ids in (
        (task, red, ["red-a", "red-b"]),
        (task, blue, ["blue-a"]),
        (other, red, ["other-red"]),
    ):
        draft = create_draft(client, headers, owner, product)
        for index, identifier in enumerate(ids):
            photo(db, identifier, "alpha", "alice")
            db.add(
                CreationOutput(
                    id=identifier,
                    creation_id=draft["id"],
                    execution_id=f"legacy-{identifier}",
                    output_index=index,
                    version=1,
                    status="approved",
                    file_id=identifier,
                    file_version=2,
                )
            )
            db.commit()
    position_ids = {p["product_id"]: p["id"] for p in task["positions"] if p["purpose"] == "main"}
    existing = Adoption(
        position_id=other["positions"][0]["id"], output_id="other-red", token="original"
    )
    db.add(existing)
    db.commit()
    migration = import_module("migrations.versions.0010_unique_delivery")
    with Operations.context(MigrationContext.configure(db.connection())):
        migration.upgrade()
        migration.upgrade()
    db.commit()
    assert db.get(Adoption, position_ids[red["id"]]) is None
    assert db.get(Adoption, position_ids[blue["id"]]).output_id == "blue-a"
    assert db.get(Adoption, existing.position_id).token == "original"


def test_legacy_archive_remains_reviewable_and_rework_creates_one_child(client, db, monkeypatch):
    from datetime import datetime

    from app.modules.assets.models import PrivateFile

    headers, product, _, task = setup_task(client, db)
    draft = create_draft(client, headers, task, product, parameters={"count": 3})
    monkeypatch.setattr(get_settings(), "image_ceiling_cents", 1)
    monkeypatch.setattr(get_settings(), "image_budget_cents", 4)
    job = client.post(
        f"{API}/creations/{draft['id']}/executions",
        headers=headers,
        json={"expected_version": 1, "idempotency_key": "pair"},
    ).json()
    parent_id = job["outputs"][1]["id"]
    parent = db.get(CreationOutput, parent_id)
    parent.status = "blocked"
    step = db.get(ImageStep, parent_id)
    step.quality = {"rule": "historical", "reason": "old flag"}
    step.error = "old_error"
    step.lease = datetime.utcnow()
    missing = db.get(CreationOutput, job["outputs"][2]["id"])
    missing.status = "check_error"
    db.add(
        PrivateFile(
            id=parent_id,
            tenant_id="alpha",
            created_by="alice",
            filename="archived.png",
            content_type="image/png",
            size_bytes=1,
            status="ready",
            version=1,
            object_key="archived.png",
            expires_at=datetime.utcnow(),
        )
    )
    db.flush()
    parent.file_id, parent.file_version = parent_id, 1
    db.commit()
    migration = import_module("migrations.versions.0009_manual_review")
    with Operations.context(MigrationContext.configure(db.connection())):
        migration.upgrade()
    db.commit()
    db.refresh(parent)
    db.refresh(step)
    db.refresh(missing)
    assert parent.status == "pending_review"
    assert step.lease is None and step.error is None
    assert step.quality == {"rule": "historical", "reason": "old flag"}
    assert missing.status == "result_unavailable"
    review = f"{API}/assets/{parent_id}/review"
    decision = {"decision": "rejected", "version": 1}
    assert client.post(review, headers=headers, json=decision).status_code == 422
    response = client.post(
        review,
        headers=headers,
        json={
            **decision,
            "reason": "结构不符",
            "regions": [{"x": 0.1, "y": 0.2, "width": 0.2, "height": 0.2, "note": "鞋面"}],
        },
    )
    assert response.status_code == 200
    child = client.post(
        f"{API}/assets/{parent_id}/rework",
        headers=headers,
        json={"expected_version": 1, "idempotency_key": "redo-one"},
    ).json()
    assert len(child["outputs"]) == 1
    version = db.get(CreationOutput, child["outputs"][0]["id"])
    assert (version.status, version.asset_id, version.version, version.output_index) == (
        "queued",
        parent.asset_id,
        2,
        1,
    )
    assert db.get(CreationOutput, job["outputs"][0]["id"]).status == "queued"
