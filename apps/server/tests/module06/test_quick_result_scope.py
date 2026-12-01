from app.modules.assets.models import PrivateFile
from app.modules.creation.models import CreationOutput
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
