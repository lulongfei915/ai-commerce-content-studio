from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.modules.creation.models import CreationOutput
from app.modules.delivery.models import Adoption
from app.modules.execution.models import Execution
from app.modules.tasks.models import Task, TaskReview

from ..module02.conftest import login
from .test_production_setup import API, create_product


def create_task(client: TestClient, headers: dict[str, str], sku: str) -> tuple[dict, dict]:
    product = create_product(client, headers["X-CSRF-Token"], sku)
    response = client.post(
        f"{API}/tasks", headers=headers, json={"product_ids": [product["id"]], "contents": ["main"]}
    )
    assert response.status_code == 201, response.text
    return response.json(), product


def change(
    client: TestClient, task: dict, headers: dict[str, str], action: str, version: int = 1,
):
    return client.post(
        f"{API}/tasks/{task['id']}/lifecycle", headers=headers,
        json={"action": action, "expected_version": version},
    )


def test_only_own_draft_or_company_supervisor_can_delete(client: TestClient) -> None:
    owner = {"X-CSRF-Token": login(client, "dina")}
    task, product = create_task(client, owner, "DELETE-SKU")
    draft = client.post(
        f"{API}/tasks/{task['id']}/creations", headers=owner,
        json={"product_id": product["id"], "purpose": "main", "prompt": "草稿提示词"},
    )
    assert draft.status_code == 201, draft.text
    item = client.get(f"{API}/tasks").json()["items"][0]
    assert item["lifecycle_action"] == "delete"
    assert item["lifecycle_reason"] is None
    assert datetime.fromisoformat(item["created_at"]).tzinfo == timezone.utc
    other = {"X-CSRF-Token": login(client, "denied")}
    item = client.get(f"{API}/tasks").json()["items"][0]
    assert item["lifecycle_action"] is None
    assert item["lifecycle_reason"] == "not_task_owner"
    assert change(client, task, other, "delete").status_code == 403
    foreign = {"X-CSRF-Token": login(client, "bob", "beta")}
    assert change(client, task, foreign, "delete").status_code == 404
    owner = {"X-CSRF-Token": login(client, "dina")}
    assert change(client, task, {}, "delete").status_code == 403
    assert change(client, task, owner, "delete", 2).status_code == 409
    assert change(client, task, owner, "delete").status_code == 204
    assert client.get(f"{API}/tasks/{task['id']}").status_code == 404
    assert client.get(f"{API}/creations/{draft.json()['id']}").status_code == 404
    assert client.get(f"{API}/products/{product['id']}").status_code == 200
    assert client.get(f"{API}/tasks").json()["items"] == []
    assert client.get(f"{API}/tasks?scope=archived").json()["items"] == []
    second, _ = create_task(client, owner, "ADMIN-DELETE")
    admin = {"X-CSRF-Token": login(client)}
    assert change(client, second, admin, "delete").status_code == 204


def add_execution(
    client: TestClient, db: Session, task: dict, product: dict, headers: dict[str, str],
    status: str,
) -> tuple[str, str]:
    response = client.post(
        f"{API}/tasks/{task['id']}/creations", headers=headers,
        json={"product_id": product["id"], "purpose": "main"},
    )
    assert response.status_code == 201, response.text
    draft_id = response.json()["id"]
    execution = Execution(
        tenant_id="alpha", user_id="alice", creation_id=draft_id, request_key=task["id"],
        snapshot={"draft": {"version": 1}},
    )
    db.add(execution)
    db.flush()
    output = CreationOutput(
        creation_id=draft_id, execution_id=execution.id, output_index=0, version=1, status=status,
    )
    db.add(output)
    db.commit()
    return draft_id, output.id


@pytest.mark.parametrize("status", ["queued", "generating", "saving", "pending_review", "unknown"])
def test_unfinished_task_cannot_be_deleted_or_archived(
    client: TestClient, db: Session, status: str,
) -> None:
    headers = {"X-CSRF-Token": login(client)}
    task, product = create_task(client, headers, status)
    add_execution(client, db, task, product, headers, status)
    assert client.get(f"{API}/tasks").json()["items"][0]["lifecycle_action"] == "blocked"
    assert change(client, task, headers, "archive").json()["detail"] == "task_work_in_progress"
    assert change(client, task, headers, "delete").status_code == 409


def test_zero_visible_progress_does_not_make_a_submitted_task_deletable(
    client: TestClient, db: Session,
) -> None:
    headers = {"X-CSRF-Token": login(client, "dina")}
    task, product = create_task(client, headers, "FAILED-GENERATION")
    add_execution(client, db, task, product, headers, "failed")

    item = client.get(f"{API}/tasks").json()["items"][0]
    assert item["progress"] == {
        "in_progress": 0, "pending_review": 0, "approved": 0, "adopted": 0, "positions": 1,
    }
    assert item["lifecycle_action"] is None
    assert item["lifecycle_reason"] == "task_has_history"
    assert change(client, task, headers, "delete").json()["detail"] == "task_has_history"


def test_review_record_alone_prevents_deletion(client: TestClient, db: Session) -> None:
    headers = {"X-CSRF-Token": login(client, "dina")}
    task, _ = create_task(client, headers, "REVIEW-HISTORY")
    db.add(TaskReview(
        tenant_id="alpha", task_id=task["id"], round=1, status="changes_requested",
        selections={}, submitted_by="dina",
    ))
    db.commit()

    item = client.get(f"{API}/tasks").json()["items"][0]
    assert item["lifecycle_action"] is None
    assert item["lifecycle_reason"] == "task_has_history"
    assert change(client, task, headers, "delete").json()["detail"] == "task_has_history"
    supervisor = {"X-CSRF-Token": login(client)}
    assert client.get(f"{API}/tasks").json()["items"][0]["lifecycle_action"] == "archive"
    assert change(client, task, supervisor, "archive").status_code == 204


def test_pending_review_record_alone_prevents_archiving(client: TestClient, db: Session) -> None:
    headers = {"X-CSRF-Token": login(client)}
    task, _ = create_task(client, headers, "REVIEW-PENDING")
    db.add(TaskReview(
        tenant_id="alpha", task_id=task["id"], round=1, status="pending_review",
        selections={}, submitted_by="alice",
    ))
    db.commit()

    assert client.get(f"{API}/tasks").json()["items"][0]["lifecycle_action"] == "blocked"
    assert change(client, task, headers, "archive").json()["detail"] == "task_work_in_progress"


def test_assigned_owner_takes_precedence_over_creator(client: TestClient, db: Session) -> None:
    creator = {"X-CSRF-Token": login(client, "dina")}
    task, _ = create_task(client, creator, "REASSIGNED")
    stored = db.get(Task, task["id"])
    assert stored is not None
    stored.owner_id = "denied"
    db.commit()

    assert client.get(f"{API}/tasks").json()["items"][0]["lifecycle_reason"] == "not_task_owner"
    assert change(client, task, creator, "delete").status_code == 403
    owner = {"X-CSRF-Token": login(client, "denied")}
    assert client.get(f"{API}/tasks").json()["items"][0]["lifecycle_action"] == "delete"
    assert change(client, task, owner, "delete").status_code == 204


def test_archiving_preserves_history_and_restore_reenables_task(
    client: TestClient, db: Session,
) -> None:
    headers = {"X-CSRF-Token": login(client)}
    task, product = create_task(client, headers, "ARCHIVE-SKU")
    draft_id, output_id = add_execution(client, db, task, product, headers, "approved")
    operator = {"X-CSRF-Token": login(client, "dina")}
    assert change(client, task, operator, "archive").status_code == 403
    headers = {"X-CSRF-Token": login(client)}
    assert client.get(f"{API}/tasks").json()["items"][0]["lifecycle_action"] == "archive"
    assert change(client, task, headers, "delete").status_code == 409
    assert change(client, task, headers, "archive").status_code == 204
    assert client.get(f"{API}/tasks", params={"ids": task["id"]}).json()["items"] == []
    archived = client.get(f"{API}/tasks?scope=archived&q=ARCHIVE-SKU").json()["items"][0]
    assert (archived["id"], archived["status"], archived["lifecycle_action"]) == (
        task["id"], "archived", "restore",
    )
    assert archived["progress"]["approved"] == 1
    assert client.get(f"{API}/tasks/{task['id']}").status_code == 200
    assert client.get(f"{API}/creations/{draft_id}").status_code == 200
    assert client.patch(
        f"{API}/creations/{draft_id}", headers=headers,
        json={"expected_version": 1, "prompt": "another draft"},
    ).json()["detail"] == "task_archived"
    assert client.post(
        f"{API}/creations/{draft_id}/executions", headers=headers,
        json={"expected_version": 1, "idempotency_key": "archive-blocks-generation"},
    ).json()["detail"] == "task_archived"
    assert db.get(CreationOutput, output_id).status == "approved"
    login(client, "dina")
    operator_archive = client.get(f"{API}/tasks?scope=archived").json()["items"][0]
    assert operator_archive["lifecycle_action"] is None
    assert operator_archive["lifecycle_reason"] == "restore_requires_supervisor"
    headers = {"X-CSRF-Token": login(client)}
    assert change(client, task, headers, "restore").status_code == 409
    assert change(client, task, headers, "restore", archived["version"]).status_code == 204
    assert client.get(f"{API}/tasks").json()["items"][0]["id"] == task["id"]


def test_archived_task_cannot_change_delivery_adoption(
    client: TestClient, db: Session,
) -> None:
    headers = {"X-CSRF-Token": login(client)}
    task, product = create_task(client, headers, "ARCHIVED-DELIVERY-SKU")
    _, output_id = add_execution(client, db, task, product, headers, "approved")
    position_id = task["positions"][0]["id"]
    db.add(Adoption(position_id=position_id, output_id=output_id, token="token"))
    db.commit()
    assert change(client, task, headers, "archive").status_code == 204

    response = client.delete(
        f"{API}/delivery-positions/{position_id}/adoption",
        headers=headers,
    )

    assert response.status_code == 409
    assert response.json()["detail"] == "task_archived"
    assert db.get(Adoption, position_id) is not None


def test_withdrawn_delivery_still_requires_archiving(client: TestClient, db: Session) -> None:
    headers = {"X-CSRF-Token": login(client)}
    source, product = create_task(client, headers, "DELIVERY-SOURCE")
    _, output_id = add_execution(client, db, source, product, headers, "approved")
    response = client.post(
        f"{API}/tasks", headers=headers, json={"product_ids": [product["id"]], "contents": ["main"]}
    )
    assert response.status_code == 201
    task = response.json()
    position_id = task["positions"][0]["id"]
    db.add(Adoption(position_id=position_id, output_id=output_id, token="token"))
    db.commit()

    response = client.delete(f"{API}/delivery-positions/{position_id}/adoption", headers=headers)
    assert response.status_code == 204
    items = client.get(f"{API}/tasks").json()["items"]
    assert next(item for item in items if item["id"] == task["id"])["lifecycle_action"] == "archive"
    assert change(client, task, headers, "delete").status_code == 409
    assert change(client, task, headers, "archive").status_code == 204
