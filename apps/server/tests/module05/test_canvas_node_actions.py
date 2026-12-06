from io import BytesIO

import pytest
from fastapi.testclient import TestClient
from httpx import Response
from PIL import Image
from sqlalchemy.orm import Session

from app.main import app
from app.modules.assets.models import PrivateFile
from app.modules.assets.routes import get_storage
from app.modules.creation.models import CreationOutput

from ..module02.conftest import login
from ..module03.test_production_setup import API, photo
from .test_canvas import add_product_photo_reference, create_draft, setup_task


def test_canvas_preview_reuses_image_but_rechecks_access(
    client: TestClient, db: Session, monkeypatch: pytest.MonkeyPatch,
) -> None:
    headers, product, _, task = setup_task(client, db)
    draft = create_draft(client, headers, task, product)
    add_product_photo_reference(client, headers, draft, product["photos"][0])
    base = f"{API}/tasks/{task['id']}/canvas"
    url = f"{base}/preview/upload:red-canvas?file_version=2&source_version=2"
    encoded = BytesIO()
    Image.new("RGB", (512, 256)).save(encoded, format="PNG")
    reads = []

    class Storage:
        def read(self, key: str, byte_range: tuple[int, int] | None) -> BytesIO:
            reads.append(key)
            return BytesIO(encoded.getvalue())

    storage = Storage()
    monkeypatch.setitem(app.dependency_overrides, get_storage, lambda: storage)

    def unexpected_projection(*args: object) -> None:
        raise AssertionError("Preview should read only the requested media")

    monkeypatch.setattr("app.modules.canvas.routes.project", unexpected_projection)
    expected = client.get(url)
    assert expected.status_code == 200
    assert expected.headers["cache-control"] == "private, no-store"
    assert client.get(url).content == expected.content
    assert reads == ["sample-red-canvas"]
    login(client, "bob", "beta")
    assert client.get(url).status_code == 404
    login(client)
    file = db.get(PrivateFile, "red-canvas")
    assert file is not None
    file.version = 3
    db.commit()
    assert client.get(url).status_code == 404
    assert client.get(url.replace("=2", "=3")).status_code == 200
    assert reads == ["sample-red-canvas"] * 2


def test_coordinate_save_avoids_reprojecting_graph(
    client: TestClient, db: Session, monkeypatch: pytest.MonkeyPatch,
) -> None:
    headers, product, _, task = setup_task(client, db)
    draft = create_draft(client, headers, task, product)
    point = {"id": f"creation:{draft['id']}", "x": 12, "y": 30}
    url = f"{API}/tasks/{task['id']}/canvas/layout"
    def save(version: int, positions: list[dict]) -> Response:
        return client.put(url, headers=headers, json={
            "expected_version": version, "positions": positions,
        })

    assert save(0, [point]).status_code == 200

    def unexpected_projection(*args: object) -> None:
        pytest.fail("Moving a positioned node should not project the graph")

    monkeypatch.setattr("app.modules.canvas.routes.project", unexpected_projection)
    moved = {**point, "x": 40}
    response = save(1, [moved])
    assert response.status_code == 200
    assert response.json() == {"version": 2, "positions": [moved]}
    assert save(1, [point]).status_code == 409
    assert save(2, [moved, point]).status_code == 422


def test_canvas_image_copy_is_shared_and_independent(
    client: TestClient, db: Session, monkeypatch: pytest.MonkeyPatch,
) -> None:
    headers, product, _, task = setup_task(client, db)
    draft = create_draft(client, headers, task, product)
    photo(db, "candidate-file", "alpha", "alice")
    file = db.get(PrivateFile, "candidate-file")
    assert file is not None
    file.width, file.height = 32, 32
    db.add(CreationOutput(
        id="candidate", creation_id=draft["id"], execution_id="candidate-job",
        output_index=0, version=1, status="candidate",
        file_id="candidate-file", file_version=2,
    ))
    db.commit()
    base = f"{API}/tasks/{task['id']}/canvas"
    collaborator = {"X-CSRF-Token": login(client, "denied")}
    copied = client.post(
        f"{base}/nodes/creation:{draft['id']}/copy", headers=collaborator,
        json={"expected_version": 0, "x": 42, "y": 64, "output_id": "candidate"},
    )
    assert copied.status_code == 201, copied.text
    clone = copied.json()["id"]
    assert clone != "result:candidate"
    canvas = client.get(base).json()
    assert canvas["layout"]["positions"] == [{"id": clone, "x": 42, "y": 64}]
    copied_node = next(node for node in canvas["nodes"] if node["id"] == clone)
    assert copied_node["file_id"] == "candidate-file"
    assert all(edge["source"] != clone and edge["target"] != clone for edge in canvas["edges"])

    body = b"x" * 1200

    class Storage:
        def read(self, key: str, byte_range: tuple[int, int] | None) -> BytesIO:
            assert key == "sample-candidate-file"
            return BytesIO(body if byte_range is None else body[byte_range[0]:byte_range[1] + 1])

    monkeypatch.setitem(app.dependency_overrides, get_storage, Storage)
    download = client.get(f"{base}/nodes/{clone}/download")
    assert download.status_code == 200, download.text
    assert download.headers["content-disposition"].startswith("attachment;")
    assert download.content == body
    login(client, "vern")
    assert client.get(f"{base}/nodes/{clone}/download").status_code == 403

    original = {"X-CSRF-Token": login(client)}
    path = f"{base}/nodes/{clone}"
    assert client.patch(
        path, headers=original, json={"expected_version": 0, "name": "stale"},
    ).status_code == 409
    assert client.patch(
        path, headers=original, json={"expected_version": 1, "name": "副本主图"},
    ).status_code == 204
    nodes = {node["id"]: node for node in client.get(base).json()["nodes"]}
    assert nodes[clone]["display_name"] == "副本主图"
    assert not nodes["result:candidate"]["display_name"]
    removed = client.delete(f"{path}?expected_version=2&x=42&y=64", headers=original)
    assert removed.status_code == 204
    assert not any(node["id"] == clone for node in client.get(base).json()["nodes"])
    assert db.get(PrivateFile, "candidate-file") is not None
    assert db.get(CreationOutput, "candidate") is not None

    outsider = {"X-CSRF-Token": login(client, "bob", "beta")}
    assert client.post(
        f"{base}/nodes/result:candidate/copy", headers=outsider,
        json={"expected_version": 3, "x": 0, "y": 0},
    ).status_code == 404


def test_canvas_image_copies_get_unique_numbered_names(client: TestClient, db: Session) -> None:
    headers, product, _, task = setup_task(client, db)
    draft = create_draft(client, headers, task, product)
    add_product_photo_reference(client, headers, draft, product["photos"][0])
    base = f"{API}/tasks/{task['id']}/canvas"
    original = "upload:red-canvas"

    def copy(node_id: str, version: int, **fields: str) -> str:
        response = client.post(f"{base}/nodes/{node_id}/copy", headers=headers, json={
            "expected_version": version, "x": 42, "y": 64, **fields,
        })
        assert response.status_code == 201, response.text
        return response.json()["id"]

    first = copy(original, 0, source_name="图片3")
    second = copy(original, 1, source_name="图片3")
    third = copy(first, 2)
    renamed = client.patch(f"{base}/nodes/{original}", headers=headers, json={
        "expected_version": 3, "name": "咖啡杯",
    })
    assert renamed.status_code == 204
    fourth = copy(original, 4)

    nodes = {node["id"]: node["display_name"] for node in client.get(base).json()["nodes"]}
    assert nodes[original] == "咖啡杯"
    assert [nodes[key] for key in [first, second, third, fourth]] == [
        "图片3（1）", "图片3（2）", "图片3（3）", "咖啡杯（1）",
    ]
