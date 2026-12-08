from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from ..module03.test_production_setup import create_product, photo
from .conftest import login

API = "/api/v1"


def test_featured_cases_scope_search_and_recheck_published_prompt(
    client: TestClient, db: Session
) -> None:
    csrf = login(client)
    headers = {"X-CSRF-Token": csrf}
    product = create_product(client, csrf, "FEATURED")

    def add_case(identifier: str, category: str, purpose: str) -> str:
        photo(db, identifier, "alpha", "alice")
        response = client.post(
            f"{API}/cases",
            headers=headers,
            json={
                "name": f"棚拍 {identifier}",
                "file_id": identifier,
                "category": category,
                "source": "工作室",
                "usage_scope": "内部使用",
                "usage_purposes": [purpose],
            },
        )
        assert response.status_code == 201, response.text
        return str(response.json()["id"])

    other_category = add_case("beauty", "beauty", "detail")
    current = add_case("apparel", "apparel", "detail")
    add_case("main", "apparel", "main")
    reference_only = add_case("reference-only", "apparel", "detail")
    created = client.post(
        f"{API}/templates",
        headers=headers,
        json={
            "name": "详情模板",
            "category": "apparel",
            "purpose": "detail",
            "prompt": "以{{商品名称}}为主体，背景柔和。",
            "case_ids": [current],
            "case_prompt_reusable": True,
        },
    )
    assert created.status_code == 201, created.text
    template = f"{API}/templates/{created.json()['id']}"
    assert (
        client.post(
            f"{template}/publish", headers=headers, json={"expected_version": 1}
        ).status_code
        == 200
    )

    result = client.get(
        f"{API}/cases/featured",
        params={
            "q": "棚拍",
            "category": "apparel",
            "purpose": "detail",
        },
    )
    assert result.status_code == 200, result.text
    by_id = {item["id"]: item for item in result.json()["items"]}
    assert set(by_id) == {current, reference_only, other_category}
    assert result.json()["items"][-1]["id"] == other_category
    assert by_id[current]["can_import_prompt"] and by_id[current]["can_add_reference"]
    assert (
        not by_id[reference_only]["can_import_prompt"]
        and by_id[reference_only]["can_add_reference"]
    )
    assert not by_id[other_category]["can_add_reference"]

    path = f"{API}/cases/{current}/prompt"
    context = {"product_id": product["id"], "purpose": "detail"}
    reply = client.get(path, params=context)
    assert reply.status_code == 200, reply.text
    assert reply.json()["prompt"] == f"以{product['name']}为主体，背景柔和。"
    assert client.get(f"{API}/cases/{reference_only}/prompt", params=context).status_code == 404

    assert (
        client.patch(
            f"{API}/cases/{current}",
            headers=headers,
            json={
                "expected_version": 1,
                "usage_scope": None,
            },
        ).status_code
        == 200
    )
    assert client.get(path, params=context).status_code == 404


def test_quick_prompt_can_be_saved_with_missing_facts_but_cannot_submit(
    client: TestClient,
) -> None:
    csrf = login(client)
    headers = {"X-CSRF-Token": csrf}
    product = create_product(client, csrf, "FACT-STARTER")
    task = client.post(
        f"{API}/tasks",
        headers=headers,
        json={"product_ids": [product["id"]], "contents": ["detail"]},
    ).json()
    prompt = "按当前 SKU 资料展示规格：{{确认规格}}。"
    draft = client.post(
        f"{API}/tasks/{task['id']}/creations",
        headers=headers,
        json={
            "product_id": product["id"],
            "purpose": "detail",
            "prompt": prompt,
        },
    ).json()
    url = f"{API}/creations/{draft['id']}"
    assert client.get(url).json()["prompt"] == prompt
    submission = client.post(
        f"{url}/executions",
        headers=headers,
        json={
            "expected_version": draft["version"],
            "idempotency_key": "missing-specification",
        },
    )
    assert submission.status_code == 422, submission.text
    assert submission.json()["detail"]["code"] == "product_inputs_incomplete"
    assert submission.json()["detail"]["fields"] == ["size"]
    assert (
        client.post(
            f"{API}/products/{product['id']}/facts",
            headers=headers,
            json={
                "expected_version": product["version"],
                "facts": {"size": {"value": "39–42 码", "evidence": "商品包装"}},
            },
        ).status_code
        == 201
    )
    snapshot = client.get(f"{url}/input-snapshot")
    assert snapshot.status_code == 200, snapshot.text
    assert snapshot.json()["draft"]["prompt"] == "按当前 SKU 资料展示规格：39–42 码。"
    assert client.get(url).json()["prompt"] == prompt


def test_case_provenance_can_be_corrected_only_by_a_manager(client, db):
    csrf = login(client)
    headers = {"X-CSRF-Token": csrf}
    photo(db, "provenance", "alpha", "alice")
    case = client.post(
        f"{API}/cases",
        headers=headers,
        json={
            "name": "案例",
            "file_id": "provenance",
            "category": "apparel",
            "source": "旧来源",
            "usage_scope": "内部使用",
            "usage_purposes": ["detail"],
        },
    ).json()
    path = f"{API}/cases/{case['id']}"
    data = {
        "expected_version": case["version"],
        "source": "品牌自摄",
        "usage_scope": "内部使用",
        "usage_purposes": ["detail"],
    }
    assert (
        client.patch(path, headers={"X-CSRF-Token": login(client, "dina")}, json=data).status_code
        == 403
    )
    changed = client.patch(path, headers={"X-CSRF-Token": login(client)}, json=data)
    assert changed.status_code == 200, changed.text
    assert changed.json()["source"] == "品牌自摄"
