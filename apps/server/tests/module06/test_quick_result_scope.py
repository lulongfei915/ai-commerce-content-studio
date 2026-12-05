from datetime import datetime

import pytest

from app.modules.assets.models import PrivateFile
from app.modules.creation.models import Creation, CreationOutput
from app.modules.delivery.models import Adoption
from app.modules.tasks.models import TaskReview
from app.shared.config import get_settings

from ..module02.conftest import login
from ..module03.test_production_setup import photo
from ..module05.test_canvas import API, create_draft, setup_task


def submit_quick(client, headers, task, product, key):
    draft = create_draft(client, headers, task, product, entry="quick")
    response = client.post(
        f"{API}/creations/{draft['id']}/executions",
        headers=headers,
        json={"expected_version": draft["version"], "idempotency_key": key},
    )
    assert response.status_code == 202, response.text
    return response.json()


def test_quick_results_restore_each_submitters_progress_and_completed_results(
    client, db, monkeypatch,
):
    headers, red, blue, task = setup_task(client, db)
    monkeypatch.setattr(get_settings(), "image_budget_unlimited", True)
    monkeypatch.setattr(get_settings(), "image_ceiling_cents", 1)
    old = submit_quick(client, headers, task, red, "alice-completed")["outputs"][0]["id"]
    mine = submit_quick(client, headers, task, blue, "alice-queued")["outputs"][0]["id"]
    photo(db, "submitted-image", "alpha", "alice")
    file = db.get(PrivateFile, "submitted-image")
    result = db.get(CreationOutput, old)
    result.file_id, result.file_version, result.status = file.id, file.version, "pending_review"
    db.commit()
    other_headers = {"X-CSRF-Token": login(client, "dina")}
    theirs = submit_quick(client, other_headers, task, red, "dina-queued")["outputs"][0]["id"]

    path = f"{API}/tasks/{task['id']}/results"
    personal = client.get(path, params={"scope": "mine"}).json()
    assert [(row["version_id"], row["status"]) for row in personal] == [(theirs, "queued")]
    assert personal[0]["progress"]["can_cancel"] is True
    team = {row["version_id"]: row for row in client.get(path, params={"scope": "team"}).json()}
    assert set(team) == {old, mine, theirs}
    assert team[old]["status"] == "pending_review"
    assert team[old]["submitter_name"] == "alice@example.test"
    assert team[mine]["progress"]["can_cancel"] is False
    assert team[theirs]["submitter_name"] == "dina@example.test"

    login(client)
    restored = client.get(path, params={"scope": "mine"}).json()
    assert {row["version_id"] for row in restored} == {old, mine}
    assert client.get(path, params={"scope": "mine", "version_id": theirs}).json() == []
    assert [row["version_id"] for row in client.get(path).json()] == [old]
    login(client, "bob", "beta")
    assert client.get(path, params={"scope": "team"}).status_code == 404


def test_operator_cannot_cancel_or_retry_a_colleagues_generation(client, db, monkeypatch):
    _, product, _, task = setup_task(client, db)
    monkeypatch.setattr(get_settings(), "image_budget_unlimited", True)
    monkeypatch.setattr(get_settings(), "image_ceiling_cents", 1)
    owner_headers = {"X-CSRF-Token": login(client, "dina")}
    job = submit_quick(client, owner_headers, task, product, "dina")
    queued = job["outputs"][0]["id"]
    failed = submit_quick(client, owner_headers, task, product, "dina-failed")["outputs"][0]["id"]
    db.get(CreationOutput, failed).status = "generation_failed"
    db.commit()
    cancel = f"{API}/executions/{job['id']}/cancel"
    retry = f"{API}/outputs/{failed}/retry"
    colleague = {"X-CSRF-Token": login(client, "denied")}

    assert client.post(cancel, headers=colleague).status_code == 403
    assert client.post(retry, headers=colleague).status_code == 403
    assert db.get(CreationOutput, queued).status == "queued"
    assert db.get(CreationOutput, failed).status == "generation_failed"

    owner_headers = {"X-CSRF-Token": login(client, "dina")}
    assert client.post(cancel, headers=owner_headers).json()["outputs"][0]["status"] == "cancelled"
    supervisor = {"X-CSRF-Token": login(client)}
    assert client.post(retry, headers=supervisor).json()["outputs"][0]["status"] == "queued"


@pytest.mark.parametrize("entry", ["quick", "canvas", "batch"])
def test_quick_result_deletion_hides_only_that_version_and_can_be_undone(
    client, db, monkeypatch, entry,
):
    _, product, _, task = setup_task(client, db)
    monkeypatch.setattr(get_settings(), "image_budget_unlimited", True)
    monkeypatch.setattr(get_settings(), "image_ceiling_cents", 1)
    owner = {"X-CSRF-Token": login(client, "dina")}
    saved = submit_quick(client, owner, task, product, "saved")
    version = saved["outputs"][0]["id"]
    failed = submit_quick(client, owner, task, product, "failed")["outputs"][0]["id"]
    photo(db, "draft-image", "alpha", "dina")
    file = db.get(PrivateFile, "draft-image")
    output = db.get(CreationOutput, version)
    output.file_id, output.file_version, output.status = file.id, file.version, "pending_review"
    failed_output = db.get(CreationOutput, failed)
    failed_output.status = "generation_failed"
    for result in (output, failed_output):
        db.get(Creation, result.creation_id).entry = entry
    db.commit()
    results = f"{API}/tasks/{task['id']}/results"
    target = f"{results}/{version}"
    supervisor = {"X-CSRF-Token": login(client)}
    assert client.delete(target, headers=supervisor).status_code == 403
    owner = {"X-CSRF-Token": login(client, "dina")}
    assert all(row["removal"] == "allowed" for row in client.get(f"{results}?scope=mine").json())
    assert client.delete(target, headers=owner).status_code == 204
    for scope in ("mine", "team"):
        remaining = client.get(f"{results}?scope={scope}").json()
        assert [row["version_id"] for row in remaining] == [failed]
    assert client.get(results).json() == []
    assert client.get(f"{API}/assets/{version}").status_code == 404
    archived = client.get(f"{API}/executions/{saved['id']}").json()["outputs"][0]
    assert archived["deleted"] is True
    assert archived["status"] == "pending_review"
    assert output.file_id == file.id

    assert client.post(f"{target}/restore", headers=owner).status_code == 204
    assert [row["version_id"] for row in client.get(results).json()] == [version]
    assert client.delete(f"{results}/{failed}", headers=owner).status_code == 204
    assert client.post(f"{API}/outputs/{failed}/retry", headers=owner).status_code == 404
    assert [row["version_id"] for row in client.get(f"{results}?scope=mine").json()] == [version]
    db.get(CreationOutput, failed).deleted_at = datetime(2000, 1, 1)
    db.commit()
    assert client.post(f"{results}/{failed}/restore", headers=owner).json() == {
        "detail": "result_restore_expired",
    }


def test_quick_results_protect_active_review_and_delivery(client, db, monkeypatch):
    _, product, _, task = setup_task(client, db)
    monkeypatch.setattr(get_settings(), "image_budget_unlimited", True)
    monkeypatch.setattr(get_settings(), "image_ceiling_cents", 1)
    owner = {"X-CSRF-Token": login(client, "dina")}
    version = submit_quick(client, owner, task, product, "protected")["outputs"][0]["id"]
    results = f"{API}/tasks/{task['id']}/results"
    target = f"{results}/{version}"
    assert client.delete(target, headers=owner).json() == {"detail": "result_delete_unavailable"}
    photo(db, "chosen-image", "alpha", "dina")
    file = db.get(PrivateFile, "chosen-image")
    output = db.get(CreationOutput, version)
    output.file_id, output.file_version, output.status = file.id, file.version, "pending_review"
    position_id = next(
        pos["id"] for pos in task["positions"]
        if pos["product_id"] == product["id"] and pos["purpose"] == "main"
    )
    review = TaskReview(
        tenant_id="alpha", task_id=task["id"], round=1, status="pending_review",
        selections={position_id: version}, submitted_by="dina",
    )
    db.add(review)
    db.commit()
    assert client.get(f"{results}?scope=mine").json()[0]["removal"] == "under_review"
    assert client.delete(target, headers=owner).json() == {"detail": "result_under_review"}
    review.status, output.status = "approved", "approved"
    db.add(Adoption(position_id=position_id, output_id=version, token="adopted"))
    db.commit()
    assert client.get(f"{results}?scope=mine").json()[0]["removal"] == "adopted"
    assert client.delete(target, headers=owner).json() == {"detail": "result_adopted"}
