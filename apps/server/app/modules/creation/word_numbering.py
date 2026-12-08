from dataclasses import dataclass
from io import BytesIO
from xml.etree import ElementTree as ET
from zipfile import BadZipFile, ZipFile
from zlib import error as CompressionError

NS = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
MAX_XML_BYTES = 12 * 1024 * 1024
NUMBER_FORMATS = {
    "decimal",
    "decimalZero",
    "chineseCounting",
    "chineseCountingThousand",
    "ideographTraditional",
    "ideographLegalTraditional",
    "taiwaneseCounting",
}


class InvalidWordDocument(Exception):
    pass


@dataclass
class WordParagraph:
    text: str
    indent: int = 0
    heading: bool = False
    number: int | None = None
    level: int | None = None
    marker: str = ""


def _value(node: ET.Element, path: str, name: str = "val", default: str = "") -> str:
    found = node.find("/".join(NS + part for part in path.split("/"))) if path else node
    return default if found is None else found.get(NS + name, default)


def _part(package: ZipFile, name: str, *, optional: bool = False) -> ET.Element:
    try:
        part = package.getinfo(f"word/{name}.xml")
    except KeyError:
        if optional:
            return ET.Element(name)
        raise
    if part.file_size > MAX_XML_BYTES:
        raise InvalidWordDocument()
    with package.open(part) as stream:
        payload = stream.read(MAX_XML_BYTES + 1)
    if len(payload) > MAX_XML_BYTES:
        raise InvalidWordDocument()
    encoding = "utf-16" if payload.startswith((b"\xff\xfe", b"\xfe\xff")) else "utf-8-sig"
    source = payload.decode(encoding)
    if "<!DOCTYPE" in source or "<!ENTITY" in source or "\x00" in source:
        raise InvalidWordDocument()
    return ET.fromstring(source)


def _paragraph_text(paragraph: ET.Element) -> str:
    pieces = []
    for part in paragraph.iter():
        if part.tag == NS + "t":
            pieces.append(part.text or "")
        elif part.tag == NS + "tab":
            pieces.append("\t")
        elif part.tag in (NS + "br", NS + "cr"):
            pieces.append("\n")
    return "".join(pieces)


class Numbering:
    def __init__(self, root: ET.Element):
        self.abstract = {
            node.get(NS + "abstractNumId"): node for node in root.findall(NS + "abstractNum")
        }
        self.instances = {node.get(NS + "numId"): node for node in root.findall(NS + "num")}
        self.counters: dict[str, dict[int, int]] = {}

    def mark(self, paragraph: WordParagraph, num_id: str, level: int) -> None:
        instance = self.instances.get(num_id)
        if instance is None or not 0 <= level <= 8:
            raise InvalidWordDocument()
        abstract = self.abstract.get(_value(instance, "abstractNumId"))
        if abstract is None:
            raise InvalidWordDocument()
        override = instance.find(f"{NS}lvlOverride[@{NS}ilvl='{level}']")
        definition = override.find(NS + "lvl") if override is not None else None
        if definition is None:
            definition = abstract.find(f"{NS}lvl[@{NS}ilvl='{level}']")
        if definition is None:
            raise InvalidWordDocument()
        fmt = _value(definition, "numFmt", default="decimal")
        start = _value(override, "startOverride") if override is not None else ""
        first = int(start or _value(definition, "start", default="1"))
        counters = self.counters.setdefault(num_id, {})
        number = counters.get(level, first - 1) + 1
        for deeper in tuple(counters):
            if deeper > level:
                del counters[deeper]
        counters[level] = number
        paragraph.level = level
        if 0 <= number <= 999_999_999 and fmt in NUMBER_FORMATS:
            paragraph.number = number
        marker = _value(definition, "lvlText", default="•" if fmt == "bullet" else f"%{level + 1}.")
        for depth, ordinal in counters.items():
            marker = marker.replace(f"%{depth + 1}", str(ordinal))
        paragraph.marker = marker


def _style_chain(style_id: str, styles: dict[str, ET.Element]) -> list[ET.Element]:
    chain = []
    visited = set()
    while style_id in styles and style_id not in visited:
        visited.add(style_id)
        style = styles[style_id]
        chain.append(style)
        style_id = _value(style, "basedOn")
    return chain


def _inherited(chain: list[ET.Element], path: str, name: str = "val") -> str:
    return next((value for source in chain if (value := _value(source, path, name))), "")


def word_paragraphs(source: bytes) -> list[WordParagraph]:
    try:
        with ZipFile(BytesIO(source)) as package:
            document = _part(package, "document")
            numbering = Numbering(_part(package, "numbering", optional=True))
            styles = {
                _value(node, "", "styleId"): node
                for node in _part(package, "styles", optional=True).findall(NS + "style")
            }
        body = document.find(NS + "body")
        if document.tag != NS + "document" or body is None:
            raise InvalidWordDocument()
        paragraphs = []
        for node in body.findall(NS + "p"):
            style_id = _value(node, "pPr/pStyle")
            chain = [node, *_style_chain(style_id, styles)]

            outline = _inherited(chain, "pPr/outlineLvl")
            indent = _inherited(chain, "pPr/ind", "left") or _inherited(chain, "pPr/ind", "start")
            paragraph = WordParagraph(
                _paragraph_text(node),
                int(indent or "0"),
                bool(outline and outline != "9")
                or style_id.lower().startswith(("heading", "title")),
            )
            num_id = _inherited(chain, "pPr/numPr/numId")
            if num_id and num_id != "0" and not paragraph.heading:
                level = int(_inherited(chain, "pPr/numPr/ilvl") or "0")
                numbering.mark(paragraph, num_id, level)
            paragraphs.append(paragraph)
        return paragraphs
    except (
        BadZipFile,
        ET.ParseError,
        KeyError,
        ValueError,
        OSError,
        RuntimeError,
        CompressionError,
    ) as exc:
        raise InvalidWordDocument() from exc
