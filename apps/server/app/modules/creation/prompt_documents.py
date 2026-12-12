import re
from pathlib import PurePosixPath
from typing import Annotated

from fastapi import HTTPException, UploadFile
from pydantic import BaseModel, Field

from .word_numbering import InvalidWordDocument, word_paragraphs

MAX_DOCUMENT_BYTES = 5 * 1024 * 1024
MAX_DOCUMENT_ITEMS = 1000
IMAGE_MENTION = re.compile(r"[@＠]图[ \t]*([0-9]{1,6})(?![0-9])")
NUMBERED = re.compile(r"^([ \t]*)([0-9]{1,9})[.)](?:[ \t]+|$)(.*)$")
WORD_NUMBERED = re.compile(r"^([ \t]*)([0-9]{1,9})(?:[.)](?![0-9])|[、．）])[ \t]*(.*)$")
FENCE = re.compile(r"^[ \t]*(`{3,}|~{3,})(.*)$")
HEADING = re.compile(r"^ {0,3}#{1,6}(?:\s+|$)(.*)$")
PRODUCT_PROMPT_HEADING = re.compile(
    r"^([0-9]{1,6})[ \t]+·[ \t]+.+[ \t]+·[ \t]+(?:卖点图|规格说明图)$"
)
PRODUCT_IMAGE_LINK = re.compile(r"[ \t]*商品图[ \t]+\[[^\]]+\]\(.+\)[ \t]*")
INDEPENDENT = re.compile(
    r"^(?:\s*!\[[^\]]*\]\(|\s*(?:\*\*)?参考(?:图|素材)(?:说明)?(?:[：:*]|\s*$))",
)
_SHAPE = r"方形|横向|竖向|纵向|横版|竖版"
_OPENING = r"(^|[。！？；\n][ \t]*)((?:只?生成(?:一|1)张[ \t]*)?)"
_NAMED_RATIO = r"(?:画幅|宽高比|图片比例)[ \t]*[:：为]?[ \t]*"
_RATIO = r"[1-9][0-9]?[:：][1-9][0-9]?(?![0-9])"
_RATIO_WITH_SHAPE = re.compile(rf"{_OPENING}((?:{_NAMED_RATIO})?){_RATIO}([ \t]*)({_SHAPE})")
_STANDALONE_SHAPE = re.compile(
    rf"{_OPENING}({_SHAPE})(?=[ \t]*"
    r"(?:纯白底|白底|商品|成品|画幅|画面|图片|静物|特写|手持|容量|[，。；]|$))",
)
_LABELLED_RATIO = re.compile(rf"{_OPENING}({_NAMED_RATIO}){_RATIO}")
_BARE_RATIO = re.compile(rf"{_OPENING}{_RATIO}(?=[ \t]*(?:纯白底|白底|画幅|商品|成品|图片|构图))")
DocumentNumber = Annotated[int, Field(ge=0, le=999_999_999)]
ImageNumber = Annotated[int, Field(ge=0, le=999_999)]


def image_mentions(prompt: str) -> list[int]:
    return list(dict.fromkeys(int(match[1]) for match in IMAGE_MENTION.finditer(prompt)))


def sync_image_ratio(prompt: str, ratio: str) -> str:
    width, height = (int(value) for value in ratio.split(":"))
    orientation = "方形" if width == height else "竖向" if width < height else "横向"
    prompt = _RATIO_WITH_SHAPE.sub(
        lambda match: f"{match[1]}{match[2]}{match[3]}{ratio}{match[4] or ' '}{orientation}",
        prompt,
    )
    prompt = _STANDALONE_SHAPE.sub(lambda match: f"{match[1]}{match[2]}{orientation}", prompt)
    prompt = _LABELLED_RATIO.sub(lambda match: f"{match[1]}{match[2]}{match[3]}{ratio}", prompt)
    return _BARE_RATIO.sub(lambda match: f"{match[1]}{match[2]}{ratio}", prompt)


class DocumentItem(BaseModel):
    number: DocumentNumber
    prompt: str
    images: list[ImageNumber]


class PromptDocument(BaseModel):
    filename: str
    items: list[DocumentItem]


def document_filename(name: str) -> str:
    filename = PurePosixPath(name.replace("\\", "/")).name
    if PurePosixPath(filename).suffix.lower() not in (".md", ".docx"):
        raise HTTPException(415, "import_file_type")
    if len(filename) > 255 or any(ord(char) < 32 for char in filename):
        raise HTTPException(422, "import_file_invalid")
    return filename


def _markdown_items(source: str) -> list[tuple[int, list[str]]]:
    items: list[tuple[int, list[str]]] = []
    lines: list[str] | None = None
    content_indent = 0
    fence: str | None = None
    reference_section = False
    for line in source.splitlines():
        marker = FENCE.match(line)
        if fence is not None:
            if lines is not None:
                lines.append(line)
            if marker and marker[1].startswith(fence) and not marker[2].strip():
                fence = None
            continue
        indent = len(line.expandtabs(4)) - len(line.expandtabs(4).lstrip(" "))
        if marker:
            if lines is not None and indent < content_indent and not lines[-1].strip():
                lines = None
            fence = marker[1]
            if lines is not None:
                lines.append(line)
            continue
        if (heading := HEADING.match(line)) and (lines is None or indent < content_indent):
            lines = None
            reference_section = bool(INDEPENDENT.match(heading[1]))
        if reference_section:
            continue
        numbered = NUMBERED.match(line)
        if numbered and indent <= 3 and (lines is None or indent < content_indent):
            lines = [numbered[3]]
            items.append((int(numbered[2]), lines))
            content_indent = max(indent + len(numbered[2]) + 2, numbered.start(3))
        elif lines is not None:
            separated = not lines[-1].strip() and bool(line.strip())
            if indent < content_indent and (INDEPENDENT.match(line) or separated):
                lines = None
            else:
                lines.append(line)
    return items or _markdown_fenced_items(source)


def _markdown_fenced_items(source: str) -> list[tuple[int, list[str]]]:
    items: list[tuple[int, list[str]]] = []
    fence: str | None = None
    lines: list[str] | None = None
    prompt_section = False
    for line in source.splitlines():
        marker = FENCE.match(line)
        if fence is not None:
            if marker and marker[1].startswith(fence) and not marker[2].strip():
                if lines is not None:
                    items.append((len(items) + 1, lines))
                fence, lines = None, None
            elif lines is not None:
                lines.append(line)
            continue
        if heading := HEADING.match(line):
            prompt_section = not INDEPENDENT.match(heading[1])
        if marker:
            fence = marker[1]
            indent = len(line.expandtabs(4)) - len(line.expandtabs(4).lstrip(" "))
            if (
                prompt_section
                and indent <= 3
                and marker[2].strip().lower()
                in (
                    "",
                    "text",
                    "plaintext",
                )
            ):
                lines = []
    return items


def _markdown_product_items(source: str) -> list[tuple[int, list[str]]]:
    items: list[tuple[int, list[str]]] = []
    number: int | None = None
    lines: list[str] | None = None
    fence: str | None = None
    for line in source.splitlines():
        marker = FENCE.match(line)
        if fence is None:
            if heading := HEADING.match(line):
                product = PRODUCT_PROMPT_HEADING.fullmatch(heading[1].strip())
                number = int(product[1]) if product else None
                lines = None
                continue
            if number is not None and line.strip():
                if PRODUCT_IMAGE_LINK.fullmatch(line):
                    lines = []
                    items.append((number, lines))
                    number = None
                    continue
                number = None
            if marker:
                fence = marker[1]
        elif marker and marker[1].startswith(fence) and not marker[2].strip():
            fence = None
        if lines is not None:
            lines.append(line)

    for number, lines in items:
        while lines and not lines[-1].strip():
            lines.pop()
        if lines and not any(number in image_mentions(line) for line in lines):
            lines.extend(("", f"商品图参考：@图{number}。"))
    return items


def _word_items(source: bytes) -> list[tuple[int, list[str]]]:
    items: list[tuple[int, list[str]]] = []
    lines: list[str] | None = None
    number_indent = 0
    reference_section = False
    for paragraph in word_paragraphs(source):
        text = paragraph.text
        if paragraph.heading or (paragraph.level is None and INDEPENDENT.match(text)):
            lines = None
            reference_section = bool(INDEPENDENT.match(text))
            continue
        if reference_section:
            continue
        manual = WORD_NUMBERED.match(text)
        if paragraph.number is not None and paragraph.level == 0:
            lines = [text]
            number_indent = paragraph.indent
            items.append((paragraph.number, lines))
        elif (
            paragraph.level is None
            and manual
            and (lines is None or (not manual[1] and paragraph.indent <= number_indent))
        ):
            number_indent = paragraph.indent
            lines = [manual[3] + text[manual.end() :]]
            items.append((int(manual[2]), lines))
        elif lines is not None:
            prefix = (
                f"{'  ' * (paragraph.level or 0)}{paragraph.marker} " if paragraph.marker else ""
            )
            lines.append(prefix + text)
    return items


def read_prompt_document(file: UploadFile) -> PromptDocument:
    filename = document_filename(file.filename or "")
    payload = file.file.read(MAX_DOCUMENT_BYTES + 1)
    if len(payload) > MAX_DOCUMENT_BYTES:
        raise HTTPException(413, "import_file_too_large")
    try:
        if filename.lower().endswith(".md"):
            source = payload.decode("utf-8-sig")
            if "\x00" in source:
                raise ValueError("embedded null")
            parsed = _markdown_product_items(source) or _markdown_items(source)
        else:
            parsed = _word_items(payload)
    except (ValueError, InvalidWordDocument) as exc:
        raise HTTPException(422, "import_file_invalid") from exc
    if not parsed:
        raise HTTPException(422, "import_no_items")
    if len(parsed) > MAX_DOCUMENT_ITEMS:
        raise HTTPException(422, "import_document_item_limit")
    items = []
    for number, lines in parsed:
        prompt = "\n".join(lines).strip()
        items.append(DocumentItem(number=number, prompt=prompt, images=image_mentions(prompt)))
    return PromptDocument(filename=filename, items=items)
