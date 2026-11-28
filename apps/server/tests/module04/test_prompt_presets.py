from fastapi.testclient import TestClient

from .conftest import login

API = "/api/v1"
LIBRARY = f"{API}/prompt-presets"
CONTENT = {"title": "  布光  ", "prompt": " 局部柔光\n保留商品实际纹理 "}


def auth(client: TestClient, user: str = "alice", company: str = "alpha") -> dict[str, str]:
    return {"X-CSRF-Token": login(client, user, company)}


def test_personal_presets_require_permissions_and_validate_text(client: TestClient) -> None:
    assert client.get(LIBRARY).status_code == 401
    headers = auth(client)
    assert client.post(LIBRARY, json=CONTENT).status_code == 403
    for invalid in (
        {"title": " "},
        {"title": "x" * 81},
        {"prompt": " "},
        {"prompt": "x" * 6001},
        {"prompt": "[[ref:other-draft]]"},
        {"prompt": "空\x00字符"},
    ):
        assert client.post(LIBRARY, headers=headers, json={**CONTENT, **invalid}).status_code == 422
    viewer = auth(client, "vern")
    assert client.get(LIBRARY).status_code == 403
    assert client.post(LIBRARY, headers=viewer, json=CONTENT).status_code == 403
    assert client.post(
        f"{LIBRARY}/recent", headers=viewer, json={"source": "official", "id": "studio"},
    ).status_code == 403
    assert client.get(f"{API}/prompt-cards").status_code == 200


def test_personal_presets_are_versioned_and_isolated(client: TestClient) -> None:
    headers = auth(client, "dina")
    response = client.post(LIBRARY, headers=headers, json=CONTENT)
    assert response.status_code == 201, response.text
    item = response.json()
    assert item["title"] == "布光"
    assert item["prompt"] == "局部柔光\n保留商品实际纹理"
    path = f"{LIBRARY}/{item['id']}"
    update = {**CONTENT, "title": "定向柔光", "expected_version": 1}
    for user, company in (("alice", "alpha"), ("bob", "beta")):
        other = auth(client, user, company)
        assert client.get(LIBRARY).json() == []
        assert client.patch(path, headers=other, json=update).status_code == 404
        assert client.post(
            f"{LIBRARY}/recent", headers=other, json={"source": "personal", "id": item["id"]},
        ).status_code == 404
    headers = auth(client, "dina")
    assert client.get(LIBRARY).json() == [item]
    response = client.patch(path, headers=headers, json=update)
    assert response.json()["version"] == 2
    assert client.patch(path, headers=headers, json=update).status_code == 409
    assert client.delete(f"{path}?expected_version=1", headers=headers).status_code == 409
    assert client.delete(f"{path}?expected_version=2", headers=headers).status_code == 204
    assert client.get(LIBRARY).json() == []


def test_recent_uses_latest_content_and_deduplicates(client: TestClient) -> None:
    headers = auth(client)
    item = client.post(LIBRARY, headers=headers, json=CONTENT).json()
    recent = f"{LIBRARY}/recent"
    assert client.get(recent).json() == []
    entries = [("official", "studio"), ("personal", item["id"]), ("official", "studio")]
    for source, identifier in entries:
        assert client.post(
            recent, headers=headers, json={"source": source, "id": identifier},
        ).status_code == 204
    assert client.post(
        recent, headers=headers, json={"source": "official", "id": "unknown"},
    ).status_code == 404
    path = f"{LIBRARY}/{item['id']}"
    assert client.patch(
        path, headers=headers, json={**CONTENT, "title": "更新", "expected_version": 1},
    ).status_code == 200
    history = client.get(recent).json()
    assert [row["id"] for row in history] == ["studio", item["id"]]
    assert history[1]["title"] == "更新"
    auth(client, "dina")
    assert client.get(recent).json() == []
    headers = auth(client)
    assert client.delete(f"{path}?expected_version=2", headers=headers).status_code == 204
    assert [row["id"] for row in client.get(recent).json()] == ["studio"]


def test_recent_keeps_latest_thirty_distinct_presets(client: TestClient) -> None:
    headers = auth(client)
    ids = []
    for index in range(31):
        item = client.post(LIBRARY, headers=headers, json={**CONTENT, "title": str(index)}).json()
        ids.append(item["id"])
        assert client.post(
            f"{LIBRARY}/recent", headers=headers, json={"source": "personal", "id": item["id"]},
        ).status_code == 204
    assert [row["id"] for row in client.get(f"{LIBRARY}/recent").json()] == ids[:0:-1]
