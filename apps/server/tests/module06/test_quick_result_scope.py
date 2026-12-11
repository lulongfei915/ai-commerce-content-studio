from datetime import datetime
from io import BytesIO
from zipfile import ZipFile

import pytest
from PIL import Image

from app.main import app
from app.modules.assets.models import PrivateFile
from app.modules.assets.routes import get_storage
from app.modules.creation.models import Creation, CreationOutput
from app.modules.delivery.models import Adoption
from app.modules.identity.models import Membership, Tenant
from app.modules.tasks.models import TaskReview
from app.shared.config import get_settings

from ..module02.conftest import login
from ..module02.test_files import MemoryStorage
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


def test_shared_studio_operator_can_download_own_archived_image(client, db, monkeypatch):
    _, product, _, task = setup_task(client, db)
    db.get(Tenant, "alpha").slug = "studio"
    db.get(Membership, ("alpha", "dina")).download_allowed = False
    db.commit()
    monkeypatch.setattr(get_settings(), "image_budget_unlimited", True)
    monkeypatch.setattr(get_settings(), "image_ceiling_cents", 1)
    owner = {"X-CSRF-Token": login(client, "dina", "studio")}
    version = submit_quick(client, owner, task, product, "image-download")["outputs"][0]["id"]
    results = f"{API}/tasks/{task['id']}/results"
    target = f"{results}/{version}"
    query = {"file_version": 2, "source_version": 1}
    image = BytesIO()
    Image.new("RGB", (1024, 768), "yellow").save(image, format="PNG")
    original = image.getvalue()
    storage = MemoryStorage({})
    app.dependency_overrides[get_storage] = lambda: storage

    output = db.get(CreationOutput, version)
    output.status = "saving"
    db.commit()
    assert client.get(f"{results}?scope=mine").json()[0]["downloadable"] is False
    assert client.get(f"{target}/download", params=query).status_code == 404

    # A file may be saved by a different account than the execution submitter.
    photo(db, "generated-image", "alpha", "alice")
    file = db.get(PrivateFile, "generated-image")
    file.filename = "创作原图.png"
    file.size_bytes = len(original)
    file.width, file.height = 1024, 768
    storage.objects[file.object_key] = original
    output.file_id, output.file_version, output.status = file.id, file.version, "candidate"
    db.commit()

    assert client.get(f"{results}?scope=mine").json()[0]["downloadable"] is True
    response = client.get(f"{target}/download", params=query)
    assert response.status_code == 200, response.text
    assert response.content == original
    assert response.headers["Content-Type"] == "image/png"
    assert response.headers["Content-Disposition"] == (
        "attachment; filename*=UTF-8''%E5%88%9B%E4%BD%9C%E5%8E%9F%E5%9B%BE.png"
    )
    assert response.headers["Cache-Control"] == "private, no-store"
    assert output.status == "candidate"
    assert client.get(f"{target}/download", params={**query, "file_version": 1}).status_code == 404
    stale = client.get(f"{target}/download", params={**query, "source_version": 2})
    assert stale.status_code == 404

    login(client, "denied", "studio")
    assert client.get(f"{results}?scope=team").json()[0]["downloadable"] is False
    assert client.get(f"{target}/download", params=query).status_code == 403
    login(client, "alice", "studio")
    assert client.get(f"{target}/download", params=query).status_code == 403
    login(client, "bob", "beta")
    assert client.get(f"{target}/download", params=query).status_code == 404

    owner = {"X-CSRF-Token": login(client, "dina", "studio")}
    file.content_type = "video/mp4"
    db.commit()
    assert client.get(f"{results}?scope=mine").json()[0]["downloadable"] is False
    assert client.get(f"{target}/download", params=query).status_code == 404
    file.content_type = "image/png"
    db.commit()
    assert client.delete(target, headers=owner).status_code == 204
    assert client.get(f"{target}/download", params=query).status_code == 404
    assert client.post(f"{target}/restore", headers=owner).status_code == 204

    db.get(Tenant, "alpha").slug = "alpha"
    db.commit()
    login(client, "dina")
    assert client.get(f"{results}?scope=mine").json()[0]["downloadable"] is False
    assert client.get(f"{target}/download", params=query).status_code == 403


def test_batch_download_contains_only_selected_originals(client, db, monkeypatch):
    headers, product, _, task = setup_task(client, db)
    monkeypatch.setattr(get_settings(), "image_budget_unlimited", True)
    monkeypatch.setattr(get_settings(), "image_ceiling_cents", 1)
    storage = MemoryStorage({})
    app.dependency_overrides[get_storage] = lambda: storage

    def ready_image(owner, index):
        version = submit_quick(client, owner, task, product, f"batch-{index}")["outputs"][0]["id"]
        file_id = f"batch-image-{index}"
        photo(db, file_id, "alpha", "alice")
        file = db.get(PrivateFile, file_id)
        image = BytesIO()
        Image.new("RGB", (3, 3), (index, 0, 0)).save(image, format="PNG")
        original = image.getvalue()
        file.filename, file.size_bytes = "原图.png", len(original)
        file.width, file.height = 3, 3
        storage.objects[file.object_key] = original
        output = db.get(CreationOutput, version)
        output.file_id, output.file_version, output.status = file.id, file.version, "candidate"
        db.commit()
        return {"version_id": version, "file_version": 2, "source_version": 1}, original

    first, first_bytes = ready_image(headers, 1)
    ready_image(headers, 2)
    third, third_bytes = ready_image(headers, 3)
    target = f"{API}/tasks/{task['id']}/results/batch-download"
    response = client.post(target, headers=headers, json={"items": [first, third]})
    assert response.status_code == 200, response.text
    assert response.headers["content-type"] == "application/zip"
    assert response.headers["cache-control"] == "private, no-store"
    with ZipFile(BytesIO(response.content)) as archive:
        assert len(set(archive.namelist())) == 2
        assert all(name.endswith(".png") for name in archive.namelist())
        assert [archive.read(name) for name in archive.namelist()] == [first_bytes, third_bytes]

    single = client.post(target, headers=headers, json={"items": [third]})
    assert single.status_code == 200, single.text
    with ZipFile(BytesIO(single.content)) as archive:
        assert len(archive.namelist()) == 1
        assert archive.read(archive.namelist()[0]) == third_bytes
    assert client.post(target, headers=headers, json={"items": []}).status_code == 422

    stale = client.post(
        target, headers=headers, json={"items": [first, {**third, "file_version": 1}]},
    )
    assert stale.status_code == 404
    assert stale.json()["detail"]["item_id"] == third["version_id"]
    assert client.post(target, headers=headers, json={"items": [first, first]}).status_code == 422

    other_headers = {"X-CSRF-Token": login(client, "dina")}
    their_image, _ = ready_image(other_headers, 4)
    headers = {"X-CSRF-Token": login(client)}
    forbidden = client.post(target, headers=headers, json={"items": [first, their_image]})
    assert forbidden.status_code == 403
    assert forbidden.json()["detail"]["item_id"] == their_image["version_id"]


def test_batch_video_original_download_uses_the_requested_version(client, db, monkeypatch):
    headers, product, _, task = setup_task(client, db)
    monkeypatch.setattr(get_settings(), "image_budget_unlimited", True)
    monkeypatch.setattr(get_settings(), "image_ceiling_cents", 1)
    storage = MemoryStorage({})
    app.dependency_overrides[get_storage] = lambda: storage
    items = []
    originals = [b"video original 1", b"video original 2"]
    for index, original in enumerate(originals):
        job = submit_quick(client, headers, task, product, f"video-{index}")
        output_id = job["outputs"][0]["id"]
        output = db.get(CreationOutput, output_id)
        owner = db.get(Creation, output.creation_id)
        owner.entry, owner.purpose, owner.slot = "batch", "video", f"video-{index}"
        file_id = f"batch-video-{index}"
        photo(db, file_id, "alpha", "alice")
        file = db.get(PrivateFile, file_id)
        file.filename, file.content_type = "作品.mp4", "video/mp4"
        file.size_bytes, file.width, file.height = len(original), 1280, 720
        storage.objects[file.object_key] = original
        output.file_id, output.file_version, output.status = file.id, file.version, "pending_review"
        db.commit()
        items.append({
            "version_id": output.id, "file_version": file.version, "source_version": output.version,
        })

    path = f"{API}/tasks/{task['id']}/results"
    rows = client.get(path, params={"scope": "mine"}).json()
    assert len(rows) == 2 and all(row["downloadable"] for row in rows)
    response = client.post(f"{path}/batch-download", headers=headers, json={"items": items})
    assert response.status_code == 200, response.text
    with ZipFile(BytesIO(response.content)) as archive:
        assert all(name.endswith(".mp4") for name in archive.namelist())
        assert [archive.read(name) for name in archive.namelist()] == originals

    first = items[0]
    single = client.get(f"{path}/{first['version_id']}/download", params={
        "file_version": first["file_version"], "source_version": first["source_version"],
    })
    assert single.status_code == 200
    assert single.content == originals[0]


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


def test_completed_pending_selection_result_can_be_deleted(client, db, monkeypatch):
    _, product, _, task = setup_task(client, db)
    monkeypatch.setattr(get_settings(), "image_budget_unlimited", True)
    monkeypatch.setattr(get_settings(), "image_ceiling_cents", 1)
    owner = {"X-CSRF-Token": login(client, "dina")}
    job = submit_quick(client, owner, task, product, "completed selection")
    version = job["outputs"][0]["id"]
    photo(db, "pending-selection-image", "alpha", "dina")
    file = db.get(PrivateFile, "pending-selection-image")
    output = db.get_one(CreationOutput, version)
    output.file_id, output.file_version, output.status = file.id, file.version, "pending_selection"
    db.commit()

    results = f"{API}/tasks/{task['id']}/results"
    listed = client.get(f"{results}?scope=mine").json()
    assert listed[0]["removal"] == "allowed"
    assert client.delete(f"{results}/{version}", headers=owner).status_code == 204
