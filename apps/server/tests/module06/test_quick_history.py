from app.modules.assets.models import PrivateFile
from app.modules.creation.models import CreationOutput
from app.modules.execution.models import Execution
from app.shared.config import get_settings

from ..module03.test_production_setup import photo
from ..module05.test_canvas import API, create_draft, setup_task


def test_quick_can_generate_again_with_its_own_previous_image(client, db, monkeypatch):
    headers, red, blue, task = setup_task(client, db)
    monkeypatch.setattr(get_settings(), "image_budget_unlimited", True)
    monkeypatch.setattr(get_settings(), "image_ceiling_cents", 1)
    draft = create_draft(client, headers, task, red, entry="quick")
    path = f"{API}/creations/{draft['id']}"

    def generate(version, key):
        response = client.post(
            f"{path}/executions", headers=headers,
            json={"expected_version": version, "idempotency_key": key},
        )
        assert response.status_code == 202, response.text
        return response.json()

    first = generate(draft["version"], "first")
    output = db.get(CreationOutput, first["outputs"][0]["id"])
    photo(db, "first-quick-image", "alpha", "alice")
    file = db.get(PrivateFile, "first-quick-image")
    output.file_id, output.file_version, output.status = file.id, file.version, "pending_review"
    db.commit()
    unfinished = generate(draft["version"], "unfinished")["outputs"][0]["id"]

    history = f"{API}/tasks/{task['id']}/results"
    listed = client.get(history, params={"history_product": red["id"]}).json()
    assert [item["version_id"] for item in listed] == [output.id]
    assert client.get(history, params={"history_product": blue["id"]}).json() == []
    assert unfinished != output.id
    assert client.get(history).json()[0]["referenceable"] is False

    request = {
        "expected_version": draft["version"], "kind": "result", "source_id": output.id,
        "file_version": file.version, "source_version": output.version,
    }
    added = client.post(f"{path}/references", headers=headers, json=request)
    assert added.status_code == 200, added.text
    updated = added.json()
    second = generate(updated["version"], "second")
    job = db.get(Execution, second["id"])
    assert job.snapshot["references"] == updated["references"]

    other_task = client.post(
        f"{API}/tasks", headers=headers, json={"product_ids": [red["id"]], "contents": ["main"]},
    ).json()
    other_draft = create_draft(client, headers, other_task, red, entry="quick")
    rejected = client.post(
        f"{API}/creations/{other_draft['id']}/references", headers=headers,
        json={**request, "expected_version": other_draft["version"]},
    )
    assert rejected.status_code == 422
    assert rejected.json()["detail"]["code"] == "reference_not_ready"
