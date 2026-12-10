import re
from io import BytesIO
from pathlib import Path

import pytest
from fastapi import HTTPException, UploadFile

from app.modules.creation.prompt_documents import read_prompt_document


def markdown(source: str):
    return read_prompt_document(UploadFile(filename="商品.md", file=BytesIO(source.encode())))


def test_selling_point_document_reads_six_complete_fenced_prompts():
    source = (Path(__file__).with_name("fixtures") / "selling-point-prompts.md").read_text()
    document = markdown(source)
    expected = [part.split("```", 1)[0].strip() for part in source.split("```text\n")[1:]]
    assert len(document.items) == 6
    assert [item.number for item in document.items] == list(range(1, 7))
    assert [item.prompt for item in document.items] == expected
    assert all(item.images == [] for item in document.items)
    assert "\n\n顶部居中" in document.items[0].prompt
    assert "1. CARAFE" in document.items[2].prompt


def test_specification_document_reads_all_six_complete_prompt_blocks():
    sample = Path(__file__).resolve().parents[4] / "素材库/亚马逊/规格说明/规格说明商品图提示词.md"
    source = sample.read_text()
    expected = re.findall(r"```text\n(.*?)\n```", source, flags=re.DOTALL)

    document = read_prompt_document(
        UploadFile(filename=sample.name, file=BytesIO(source.encode()))
    )

    assert document.filename == sample.name
    assert [item.number for item in document.items] == list(range(1, 7))
    assert [item.prompt for item in document.items] == expected
    assert all(item.images == [] for item in document.items)


@pytest.mark.parametrize("fence,language", [("```", "text"), ("~~~~", "plaintext"), ("```", "")])
def test_heading_fences_keep_multiline_content_and_ignore_reference_sections(fence, language):
    document = markdown(f"""# 商品提示词
介绍文字。
## 商品一
{fence}{language}
参考@图2。第一段。

1. 画面里的编号
## 画面里的标题
{fence}
## 商品二
{fence}{language}
第二条提示词。
{fence}
## 参考图说明
{fence}{language}
独立参考说明
{fence}
## 商品三
{fence}{language}
第三条提示词。
{fence}
""")
    assert [item.number for item in document.items] == [1, 2, 3]
    assert document.items[0].prompt == "参考@图2。第一段。\n\n1. 画面里的编号\n## 画面里的标题"
    assert document.items[0].images == [2]
    assert document.items[2].prompt == "第三条提示词。"


def test_numbered_documents_keep_existing_fence_handling():
    document = markdown("""# 编号示例
## 示例代码
```text
这段不属于编号项。
```
0. 第一条。
   ```text
   1. 项内编号
   ```
1. 第二条。
""")
    assert [item.number for item in document.items] == [0, 1]
    assert document.items[0].prompt == "第一条。\n   ```text\n   1. 项内编号\n   ```"


@pytest.mark.parametrize(
    "source",
    [
        "# 标题\n普通介绍，没有提示词块。",
        "# 代码示例\n```python\nprint('example')\n```",
        "```text\n未分组的代码示例\n```",
        "# 商品\n```text\n尚未闭合的提示词",
    ],
)
def test_unstructured_or_unclosed_code_is_not_imported(source):
    with pytest.raises(HTTPException) as error:
        markdown(source)
    assert error.value.detail == "import_no_items"
