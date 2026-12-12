from ..module03.test_production_setup import API, photo
from ..module05.test_canvas import create_draft, setup_task
from .test_batch_prompt_import import import_scope


def test_imported_reference_updates_public_settings_and_keeps_its_tag_when_replaced(client, db):
    headers, red, _, task = setup_task(client, db)
    photo(db, "replacement", "alpha", "alice")
    path, target = import_scope(task, red)
    common = path.removesuffix("/prompt-imports")
    pending = create_draft(client, headers, task, red, entry="batch", prompt="参考@图7")
    file_id = red["photos"][0]["file_id"]
    payload = {
        **target,
        "filename": "prompts.md",
        "idempotency_key": "publish-images",
        "update_public_images": True,
        "items": [{"number": 1, "prompt": "参考@图7"}],
        "bindings": [{"number": 7, "kind": "upload", "usage": "product", "source_id": file_id}],
    }
    imported = client.post(path, headers=headers, json=payload)
    assert imported.status_code == 201, imported.text
    draft = imported.json()[0]
    public = client.get(common).json()
    assert public["reference_images"][0]["number"] == 7
    assert public["reference_images"][0]["file_id"] == file_id
    assert client.post(path, headers=headers, json=payload).json() == [draft]
    assert client.get(common).json()["version"] == public["version"]

    changed = client.put(common, headers=headers, json={
        "expected_version": public["version"],
        "reference_images": [{"number": 7, "kind": "upload", "source_id": "replacement"}],
    })
    assert changed.status_code == 200, changed.text
    for identifier in [pending["id"], draft["id"]]:
        current = client.get(f"{API}/creations/{identifier}").json()
        ref, = current["references"]
        assert ref["file_id"] == "replacement"
        assert current["prompt"] == f"参考[[ref:{ref['id']}]]"
    assert current["prompt"] == draft["prompt"]
    assert current["batch_import"]["missing_images"] == []


def test_prompt_import_shares_twenty_images_across_items_and_enforces_the_public_limit(client, db):
    headers, red, _, task = setup_task(client, db)
    path, target = import_scope(task, red)
    common = path.removesuffix("/prompt-imports")
    payload = {
        **target, "filename": "prompts.md", "idempotency_key": "share-twenty",
        "update_public_images": True, "items": [], "bindings": [],
    }
    for number in range(1, 21):
        source = f"shared-{number}"
        photo(db, source, "alpha", "alice")
        payload["items"].append({"number": number, "prompt": f"参考@图{number}"})
        payload["bindings"].append({"number": number, "kind": "upload", "source_id": source})
    imported = client.post(path, headers=headers, json=payload)
    assert imported.status_code == 201, imported.text
    drafts = imported.json()
    assert [[ref["file_id"] for ref in item["references"]] for item in drafts] == [
        [f"shared-{number}"] for number in range(1, 21)
    ]
    public = client.get(common).json()
    assert len(public["reference_images"]) == 20

    plain_prompt = client.post(path, headers=headers, json={
        **payload, "idempotency_key": "replace-shared",
        "items": [{"number": 1, "prompt": "白底图"}],
        "bindings": [payload["bindings"][0]],
    })
    assert plain_prompt.status_code == 201, plain_prompt.text
    assert [ref["file_id"] for ref in plain_prompt.json()[0]["references"]] == ["shared-1"]

    photo(db, "shared-21", "alpha", "alice")
    rejected = client.post(path, headers=headers, json={
        **payload, "idempotency_key": "share-one-too-many",
        "items": [{"number": 21, "prompt": "参考@图21"}],
        "bindings": [{"number": 21, "kind": "upload", "source_id": "shared-21"}],
    })
    assert rejected.status_code == 422, rejected.text
    assert rejected.json()["detail"]["code"] == "public_reference_limit"
    assert client.get(common).json() == public
