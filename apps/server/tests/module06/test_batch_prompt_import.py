from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

from app.modules.creation.capabilities import ImageParameters
from app.modules.creation.models import CreationOutput
from app.modules.tasks.models import DeliveryPosition
from app.shared.config import get_settings

from ..module03.test_production_setup import API, photo
from ..module05.test_canvas import create_draft, setup_task

SAMPLE = Path(__file__).with_name("fixtures") / "cup-prompts.md"
NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


def word_document():
    buffer = BytesIO()
    with ZipFile(buffer, "w") as file:
        file.writestr(
            "word/document.xml",
            f'<w:document xmlns:w="{NS}"><w:body>'
            "<w:p><w:r><w:t>脚本标题</w:t></w:r></w:p>"
            '<w:p><w:pPr><w:pStyle w:val="ListNumber"/></w:pPr>'
            "<w:r><w:t>00:00 产品入镜</w:t><w:br/><w:t>对白：打开杯盖</w:t></w:r></w:p>"
            '<w:p><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="9"/>'
            "</w:numPr></w:pPr><w:r><w:t>特写</w:t></w:r></w:p>"
            '<w:p><w:pPr><w:pStyle w:val="ListNumber"/></w:pPr>'
            "<w:r><w:t>00:05 切换镜头</w:t></w:r></w:p>"
            "<w:p><w:r><w:t>3、结束镜头</w:t></w:r></w:p>"
            "</w:body></w:document>",
        )
        file.writestr(
            "word/styles.xml",
            f'<w:styles xmlns:w="{NS}">'
            '<w:style w:styleId="ListNumber"><w:pPr><w:numPr><w:numId w:val="9"/>'
            "</w:numPr></w:pPr></w:style></w:styles>",
        )
        file.writestr(
            "word/numbering.xml",
            f'<w:numbering xmlns:w="{NS}">'
            '<w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0">'
            '<w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/>'
            '</w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="decimal"/>'
            '<w:lvlText w:val="%1.%2"/></w:lvl></w:abstractNum>'
            '<w:num w:numId="9"><w:abstractNumId w:val="1"/></w:num></w:numbering>',
        )
    return buffer.getvalue()


def import_scope(task, red, media="image"):
    purpose = "video" if media == "video" else "main"
    position = next(
        p for p in task["positions"] if p["product_id"] == red["id"] and p["purpose"] == purpose
    )
    path = f"{API}/tasks/{task['id']}/batches/{media}/prompt-imports"
    return path, {"position_id": position["id"]}


def test_sample_import_preserves_order_in_storage_and_can_bind_and_submit(client, db, monkeypatch):
    headers, red, _, task = setup_task(client, db)
    path, target = import_scope(task, red)
    existing = create_draft(client, headers, task, red, entry="batch", primary=False)
    preview = client.post(
        f"{path}/preview", headers=headers, files={"file": (SAMPLE.name, SAMPLE.read_bytes())}
    )
    assert preview.status_code == 200, preview.text
    doc = preview.json()
    assert [item["number"] for item in doc["items"]] == list(range(8))
    assert doc["items"][0]["prompt"].startswith("生成时上传")
    assert "参考图，从左到右" not in str(doc["items"])
    assert [item["images"] for item in doc["items"]] == [[], *([[1]] * 7)]
    items = [{"number": item["number"], "prompt": item["prompt"]} for item in doc["items"]]
    items[2]["prompt"] += "\n补充文字"
    payload = {
        **target,
        "filename": doc["filename"],
        "idempotency_key": "cup",
        "items": [item for item in items if item["number"] not in (1, 6)],
        "image_size": {"ratio": "1:1", "resolution": "1K"},
    }
    response = client.post(path, headers=headers, json=payload)
    assert response.status_code == 201, response.text
    drafts = response.json()
    assert [item["batch_import"]["number"] for item in drafts] == [0, 2, 3, 4, 5, 7]
    assert "1:1 方形纯白底商品图" in drafts[0]["prompt"]
    assert "杯口处横向伸出" in drafts[0]["prompt"]
    assert drafts[1]["prompt"].endswith("\n补充文字")
    assert drafts[1]["batch_import"]["filename"] == SAMPLE.name
    assert all(
        (row["parameters"]["ratio"], row["parameters"]["resolution"]) == ("1:1", "1K")
        for row in drafts
    )
    assert client.post(path, headers=headers, json=payload).json() == drafts
    conflict = client.post(path, headers=headers, json={**payload, "filename": "other.md"})
    assert conflict.status_code == 409
    listing = client.get(f"{API}/tasks/{task['id']}/creations?entry=batch&primary=false").json()
    assert [row["id"] for row in listing] == [existing["id"], *[row["id"] for row in drafts]]
    entries = [{"id": item["id"], "expected_version": item["version"]} for item in drafts]
    submit = path.replace("/prompt-imports", "/executions")
    settings = get_settings()
    monkeypatch.setattr(settings, "image_budget_cents", 20)
    monkeypatch.setattr(settings, "image_ceiling_cents", 1)
    blocked = client.post(
        submit, headers=headers, json={"idempotency_key": "blocked", "items": entries}
    )
    assert blocked.status_code == 422
    assert blocked.json()["detail"]["code"] == "import_reference_missing"
    photo = red["photos"][0]
    request = {
        "bindings": [
            {
                "number": 1,
                "kind": "upload",
                "usage": "product",
                "source_id": photo["file_id"],
                "file_version": photo["version"],
            }
        ],
        "items": entries[1:],
    }
    filled = client.patch(f"{path}/cup/references", headers=headers, json=request)
    assert filled.status_code == 200, filled.text
    for row in filled.json():
        assert row["batch_import"]["missing_images"] == []
        assert len(row["references"]) == 1
        assert f"[[ref:{row['references'][0]['id']}]]" in row["prompt"]
    entries[1:] = [{"id": row["id"], "expected_version": row["version"]} for row in filled.json()]
    assert (
        client.post(
            submit, headers=headers, json={"idempotency_key": "ready", "items": entries}
        ).status_code
        == 202
    )


def test_word_native_and_manual_numbering_import_as_video(client, db):
    headers, red, _, task = setup_task(client, db)
    image = create_draft(client, headers, task, red, entry="batch", primary=False)
    path, target = import_scope(task, red, "video")
    result = client.post(
        f"{path}/preview", headers=headers, files={"file": ("视频.docx", word_document())}
    )
    assert result.status_code == 200, result.text
    doc = result.json()
    assert [row["number"] for row in doc["items"]] == [1, 2, 3]
    assert doc["items"][0]["prompt"] == "00:00 产品入镜\n对白：打开杯盖\n  1.1 特写"
    response = client.post(
        path,
        headers=headers,
        json={
            **target,
            "filename": doc["filename"],
            "idempotency_key": "video",
            "items": [{"number": row["number"], "prompt": row["prompt"]} for row in doc["items"]],
            "video_parameters": {"duration": 6, "count": 2},
        },
    )
    assert response.status_code == 201, response.text
    assert [row["purpose"] for row in response.json()] == ["video"] * 3
    assert all(row["video_parameters"]["count"] == 2 for row in response.json())
    assert client.get(f"{API}/creations/{image['id']}").json() == image


def test_selling_point_heading_document_previews_and_imports_full_prompts(client, db):
    headers, red, _, task = setup_task(client, db)
    path, target = import_scope(task, red)
    sample = SAMPLE.with_name("selling-point-prompts.md")
    preview = client.post(
        f"{path}/preview",
        headers=headers,
        files={"file": ("卖点商品图提示词.md", sample.read_bytes())},
    )
    assert preview.status_code == 200, preview.text
    document = preview.json()
    assert [item["number"] for item in document["items"]] == list(range(1, 7))
    items = [{"number": item["number"], "prompt": item["prompt"]} for item in document["items"]]
    response = client.post(
        path,
        headers=headers,
        json={
            **target,
            "filename": document["filename"],
            "idempotency_key": "selling-points",
            "items": items,
            "image_size": {"ratio": "1:1", "resolution": "1K"},
        },
    )
    assert response.status_code == 201, response.text
    drafts = response.json()
    assert [row["prompt"] for row in drafts] == [item["prompt"] for item in items]
    assert [row["batch_import"]["number"] for row in drafts] == list(range(1, 7))
    assert all(row["batch_import"]["filename"] == "卖点商品图提示词.md" for row in drafts)
    assert all(row["batch_import"]["missing_images"] == [] for row in drafts)


def test_single_image_expert_document_can_import_bind_and_submit(client, db, monkeypatch):
    headers, product, _, task = setup_task(client, db)
    path, target = import_scope(task, product)
    filename = "单图提示词专家-逐条生成提示词.md"
    source = """# 单图提示词专家 · 逐条生成提示词

图片比例统一为 1:1。每条提示词搭配该条链接的商品图提交。

## 01 · 深棕 POLO 衫 · 卖点图

商品图 [深棕 POLO 衫](<../../素材库/卖点/深棕 POLO 衫.png>)

生成一张宽高比为 1:1 的商品卖点图。

展示领口与落肩细节。

## 08 · 深棕 POLO 衫 · 规格说明图

商品图 [深棕 POLO 衫](<../../素材库/规格/深棕 POLO 衫.png>)

生成一张宽高比为 1:1 的尺码说明图。

保留「胸宽（in）」和「衣长（in）」。

## 备注

核对商品资料。
"""
    preview = client.post(f"{path}/preview", headers=headers, files={"file": (filename, source)})
    assert preview.status_code == 200, preview.text
    assert preview.json() == {
        "filename": filename,
        "items": [
            {
                "number": 1,
                "images": [1],
                "prompt": (
                    "生成一张宽高比为 1:1 的商品卖点图。\n\n"
                    "展示领口与落肩细节。\n\n商品图参考：@图1。"
                ),
            },
            {
                "number": 8,
                "images": [8],
                "prompt": (
                    "生成一张宽高比为 1:1 的尺码说明图。\n\n"
                    "保留「胸宽（in）」和「衣长（in）」。\n\n商品图参考：@图8。"
                ),
            },
        ],
    }
    photo(db, "spec-photo", "alpha", "alice")
    photo_ids = [product["photos"][0]["file_id"], "spec-photo"]
    rows = preview.json()["items"]
    response = client.post(
        path,
        headers=headers,
        json={
            **target,
            "filename": filename,
            "idempotency_key": "single-image-expert",
            "items": [{"number": row["number"], "prompt": row["prompt"]} for row in rows],
            "bindings": [
                {"number": row["number"], "kind": "upload", "source_id": file_id}
                for row, file_id in zip(rows, photo_ids, strict=True)
            ],
            "image_size": {"ratio": "3:4", "resolution": "2K"},
        },
    )
    assert response.status_code == 201, response.text
    drafts = response.json()
    assert [row["batch_import"]["number"] for row in drafts] == [1, 8]
    for draft, file_id in zip(drafts, photo_ids, strict=True):
        assert draft["batch_import"]["missing_images"] == []
        assert [reference["file_id"] for reference in draft["references"]] == [file_id]
        assert draft["prompt"].startswith("生成一张宽高比为 3:4 的")
        assert draft["prompt"].endswith(f"商品图参考：[[ref:{draft['references'][0]['id']}]]。")

    settings = get_settings()
    monkeypatch.setattr(settings, "image_budget_cents", 10)
    monkeypatch.setattr(settings, "image_ceiling_cents", 1)
    queued = client.post(
        path.replace("/prompt-imports", "/executions"),
        headers=headers,
        json={
            "idempotency_key": "single-image-ready",
            "items": [{"id": row["id"], "expected_version": row["version"]} for row in drafts],
        },
    )
    assert queued.status_code == 202, queued.text
    assert [row["item_id"] for row in queued.json()] == [draft["id"] for draft in drafts]


def test_fixed_delivery_spec_rejects_conflict_and_binding_is_saved_at_confirmation(client, db):
    headers, red, _, task = setup_task(client, db)
    path, target = import_scope(task, red)
    position = db.get_one(DeliveryPosition, target["position_id"])
    position.ratio, position.resolution = "9:16", "2K"
    db.commit()
    photo = red["photos"][0]
    payload = {
        **target,
        "filename": "商品.md",
        "idempotency_key": "shared",
        "items": [
            {"number": 0, "prompt": "方形商品图，参考@图1。"},
            {"number": 1, "prompt": "画幅 1:1。沿横向摆放，参考@图1。"},
        ],
        "bindings": [
            {
                "number": 1,
                "source_id": photo["file_id"],
                "kind": "upload",
                "usage": "product",
            }
        ],
    }
    conflict = client.post(
        path,
        headers=headers,
        json={
            **payload,
            "image_size": {"ratio": "3:4", "resolution": "2K"},
        },
    )
    assert conflict.status_code == 422
    assert conflict.json()["detail"]["code"] == "delivery_spec_mismatch"
    response = client.post(
        path,
        headers=headers,
        json={
            **payload,
            "image_size": {"ratio": "9:16", "resolution": "2K"},
        },
    )
    assert response.status_code == 201, response.text
    first, second = response.json()
    assert first["prompt"].startswith("竖向商品图")
    assert second["prompt"].startswith("画幅 9:16。沿横向摆放")
    assert all(item["batch_import"]["missing_images"] == [] for item in [first, second])
    reference_id = first["references"][0]["id"]
    detached = client.delete(
        f"{API}/creations/{first['id']}/references/{reference_id}",
        headers=headers,
        params={"expected_version": first["version"]},
    )
    assert detached.status_code == 200, detached.text
    assert detached.json()["batch_import"]["missing_images"] == [1]
    assert detached.json()["prompt"].endswith("参考@图1。")


def test_import_can_bind_and_generate_with_history_from_the_same_task(client, db, monkeypatch):
    headers, product, _, task = setup_task(client, db)
    draft = create_draft(client, headers, task, product, entry="quick")
    photo(db, "history-image", "alpha", "alice")
    db.add(CreationOutput(
        id="history-image", creation_id=draft["id"], execution_id="history-job",
        output_index=0, version=1, status="pending_review", file_id="history-image", file_version=2,
    ))
    db.commit()
    history = client.get(
        f"{API}/tasks/{task['id']}/results", params={"history_product": product["id"]},
    )
    assert [row["version_id"] for row in history.json()] == ["history-image"]
    path, scope = import_scope(task, product)
    payload = {
        "filename": "商品.md", "idempotency_key": "history-import",
        "items": [{"number": 1, "prompt": "参考@图1"}],
        "bindings": [{
            "number": 1, "kind": "result", "source_id": "history-image",
            "source_version": 1, "file_version": 2,
        }],
    }
    other_task = client.post(f"{API}/tasks", headers=headers, json={
        "product_ids": [product["id"]], "contents": ["main"],
    }).json()
    other_path, other_scope = import_scope(other_task, product)
    rejected = client.post(other_path, headers=headers, json={**payload, **other_scope})
    assert rejected.status_code == 422, rejected.text
    assert rejected.json()["detail"]["code"] == "reference_not_ready"

    response = client.post(path, headers=headers, json={**payload, **scope})
    assert response.status_code == 201, response.text
    item = response.json()[0]
    assert item["references"][0]["source_id"] == "history-image"
    assert item["batch_import"]["missing_images"] == []
    monkeypatch.setattr(get_settings(), "image_budget_unlimited", True)
    monkeypatch.setattr(get_settings(), "image_ceiling_cents", 1)
    generation = client.post(path.replace("/prompt-imports", "/executions"), headers=headers, json={
        "idempotency_key": "generate-history-import",
        "items": [{"id": item["id"], "expected_version": item["version"]}],
    })
    assert generation.status_code == 202, generation.text


def test_preview_reports_invalid_documents_and_keeps_nested_content(client, db):
    headers, red, _, task = setup_task(client, db)
    path, _ = import_scope(task, red)
    for name, source, status, code in [
        ("a.txt", b"1. invalid", 415, "import_file_type"),
        ("a.docx", b"bad", 422, "import_file_invalid"),
        ("a.md", b"no list", 422, "import_no_items"),
        ("a.md", b"x" * (5 * 1024 * 1024 + 1), 413, "import_file_too_large"),
    ]:
        response = client.post(f"{path}/preview", headers=headers, files={"file": (name, source)})
        assert response.status_code == status, response.text
        assert response.json()["detail"] == code
    response = client.post(
        f"{path}/preview",
        headers=headers,
        files={
            "file": (
                "a.md",
                """
# 介绍
1. 第一项
   1. 子镜头
   2. 子镜头
   ```text
1. 代码中的编号
   ```
   续行
2.
3. 结尾 @图2
# 参考图说明
1. 独立的参考图说明
""".encode(),
            )
        },
    )
    assert response.status_code == 200, response.text
    assert [item["number"] for item in response.json()["items"]] == [1, 2, 3]
    assert "代码中的编号" in response.json()["items"][0]["prompt"]
    assert response.json()["items"][1]["prompt"] == ""
    assert response.json()["items"][2]["images"] == [2]


def test_import_enforces_pending_capacity_and_validates_every_item_atomically(
    client, db, monkeypatch
):
    headers, red, blue, task = setup_task(client, db)
    path, target = import_scope(task, red)
    config_path = path.removesuffix("/prompt-imports")
    assert (
        client.put(
            config_path, headers=headers, json={"expected_version": 0, "count": 3}
        ).status_code
        == 200
    )
    payload = {
        **target,
        "filename": "素材.md",
        "idempotency_key": "large",
        "items": [{"number": index, "prompt": "白底"} for index in range(99)],
    }
    response = client.post(path, headers=headers, json=payload)
    assert response.status_code == 201, response.text
    assert response.json()[0]["parameters"] == ImageParameters().model_dump()
    small = {**payload, "idempotency_key": "small", "items": payload["items"][:2]}
    limited = client.post(path, headers=headers, json=small)
    assert limited.status_code == 409
    assert limited.json()["detail"] == {"code": "import_batch_limit", "available": 1}
    one = {**small, "items": [{"number": 0, "prompt": "参考@图1"}]}
    invalid = client.post(
        path,
        headers=headers,
        json={
            **one,
            "bindings": [
                {
                    "number": 1,
                    "kind": "upload",
                    "source_id": blue["photos"][0]["file_id"],
                }
            ],
        },
    )
    assert invalid.status_code == 422, invalid.text
    assert invalid.json()["detail"]["code"] == "reference_other_sku"
    recovered = client.post(path, headers=headers, json=one)
    assert recovered.status_code == 201, recovered.text
