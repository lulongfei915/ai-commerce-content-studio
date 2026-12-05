import pytest
from fastapi import HTTPException

from app.modules.creation.models import CreationOutput
from app.modules.execution.models import Execution
from app.modules.execution.sources import verify_sources
from app.shared.config import get_settings

from ..module03.test_production_setup import API, photo
from .test_canvas import create_draft, setup_task


def test_pending_canvas_image_is_available_for_same_sku_iteration(client, db, monkeypatch):
    headers, red, blue, task = setup_task(client, db)
    source = create_draft(client, headers, task, red)
    target = create_draft(client, headers, task, red, primary=False)
    quick = create_draft(client, headers, task, red, entry="quick")
    other_sku = create_draft(client, headers, task, blue)
    other_task = client.post(
        f"{API}/tasks",
        headers=headers,
        json={"product_ids": [red["id"]], "contents": ["main"]},
    ).json()
    other_canvas = create_draft(client, headers, other_task, red)
    photo(db, "iteration-image", "alpha", "alice")
    output = CreationOutput(
        id="iteration-result",
        creation_id=source["id"],
        execution_id="iteration-source-job",
        output_index=0,
        version=1,
        status="pending_review",
        file_id="iteration-image",
        file_version=2,
    )
    db.add(output)
    db.commit()

    base = f"{API}/tasks/{task['id']}"
    canvas = client.get(f"{base}/canvas").json()
    node = next(node for node in canvas["nodes"] if node["id"] == f"result:{output.id}")
    assert node["previewable"] and node["referenceable"]
    assert not client.get(f"{base}/results").json()[0]["referenceable"]

    def bind(draft, **extra):
        return client.post(
            f"{API}/creations/{draft['id']}/references",
            headers=headers,
            json={
                "expected_version": draft["version"],
                "kind": "result",
                "source_id": output.id,
                "file_version": 2,
                "source_version": 1,
                **extra,
            },
        )

    for draft, options, issue in [
        (source, {}, "reference_cycle"),
        (other_sku, {}, "reference_other_sku"),
        (other_canvas, {}, "reference_not_ready"),
        (quick, {"company_library": True}, "reference_not_ready"),
        (target, {"company_library": True}, "reference_not_ready"),
    ]:
        response = bind(draft, **options)
        assert response.status_code == 422, response.text
        assert response.json()["detail"]["code"] == issue

    added = bind(target)
    assert added.status_code == 200, added.text
    ref = added.json()["references"][0]
    assert (ref["source_id"], ref["source_version"], ref["file_version"]) == (output.id, 1, 2)
    assert client.get(f"{base}/canvas").json()["edges"][0]["id"] == ref["id"]

    layout_path = f"{base}/canvas/layout"
    point = {"id": f"creation:{source['id']}", "x": 150, "y": 90}
    hidden = client.put(layout_path, headers=headers, json={
        "expected_version": 0, "positions": [{**point, "hidden": True}],
    })
    assert hidden.status_code == 200, hidden.text
    canvas = client.get(f"{base}/canvas").json()
    assert canvas["layout"]["positions"] == [{**point, "hidden": True}]
    assert canvas["edges"][0]["id"] == ref["id"]
    assert next(node for node in canvas["nodes"] if node["id"] == point["id"])["submitted"]
    assert client.get(f"{base}/results").json()[0]["status"] == "pending_review"
    assert client.put(layout_path, headers=headers, json={
        "expected_version": 1, "positions": [point],
    }).status_code == 200
    assert client.get(f"{base}/canvas").json()["layout"]["positions"] == [point]

    path = f"{API}/creations/{target['id']}"
    assert client.get(f"{path}/readiness").json() == {"issues": []}
    monkeypatch.setattr(get_settings(), "image_budget_cents", 2)
    monkeypatch.setattr(get_settings(), "image_ceiling_cents", 1)
    response = client.post(
        f"{path}/executions",
        headers=headers,
        json={"expected_version": added.json()["version"], "idempotency_key": "iterate-image"},
    )
    assert response.status_code == 202, response.text
    job = db.get(Execution, response.json()["id"])
    assert job.snapshot["references"] == [ref]
    with pytest.raises(HTTPException, match="source_review_required"):
        verify_sources(db, job.tenant_id, job.snapshot)

    output.status = "approved"
    db.commit()
    verify_sources(db, job.tenant_id, job.snapshot)

    output.status = "needs_review"
    db.commit()
    assert client.get(f"{path}/readiness").json()["issues"][0]["code"] == "reference_not_ready"
    with pytest.raises(HTTPException, match="source_review_required"):
        verify_sources(db, job.tenant_id, job.snapshot, allow_pending_canvas=True)
