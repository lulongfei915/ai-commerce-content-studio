import re
from io import BytesIO
from xml.sax.saxutils import escape
from zipfile import ZIP_DEFLATED, ZipFile

from .schemas import PromptItem

NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
PKG = "http://schemas.openxmlformats.org/package/2006"
REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml"


def markdown(items: list[PromptItem]) -> bytes:
    sections = []
    for index, item in enumerate(items, 1):
        title = " ".join(item.title.split())
        longest = max((len(match[0]) for match in re.finditer(r"`+", item.prompt)), default=0)
        fence = "`" * max(3, longest + 1)
        sections.append(f"## {index}. {title}\n\n{fence}text\n{item.prompt}\n{fence}")
    return ("\n\n".join(sections) + "\n").encode("utf-8")


def word(items: list[PromptItem]) -> bytes:
    buffer = BytesIO()
    with ZipFile(buffer, "w", ZIP_DEFLATED) as doc:
        doc.writestr(
            "[Content_Types].xml",
            f'<Types xmlns="{PKG}/content-types">'
            '<Default Extension="rels" '
            'ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            f'<Override PartName="/word/document.xml" ContentType="{MIME}.document.main+xml"/>'
            f'<Override PartName="/word/numbering.xml" ContentType="{MIME}.numbering+xml"/>'
            "</Types>",
        )
        doc.writestr(
            "_rels/.rels",
            f'<Relationships xmlns="{PKG}/relationships">'
            f'<Relationship Id="rId1" Type="{REL}/officeDocument" Target="word/document.xml"/>'
            "</Relationships>",
        )
        doc.writestr(
            "word/_rels/document.xml.rels",
            f'<Relationships xmlns="{PKG}/relationships">'
            f'<Relationship Id="rId1" Type="{REL}/numbering" Target="numbering.xml"/>'
            "</Relationships>",
        )
        doc.writestr(
            "word/numbering.xml",
            f'<w:numbering xmlns:w="{NS}">'
            '<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="singleLevel"/>'
            '<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/>'
            '<w:lvlText w:val="%1."/><w:lvlJc w:val="left"/></w:lvl></w:abstractNum>'
            '<w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num></w:numbering>',
        )
        paragraphs = []
        tab = '</w:t><w:tab/><w:t xml:space="preserve">'
        for item in items:
            lines = "<w:br/>".join(
                f'<w:t xml:space="preserve">{escape(line).replace(chr(9), tab)}</w:t>'
                for line in item.prompt.split("\n")
            )
            paragraphs.append(
                '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/>'
                f"</w:numPr></w:pPr><w:r>{lines}</w:r></w:p>"
            )
        doc.writestr(
            "word/document.xml",
            f'<w:document xmlns:w="{NS}"><w:body>{"".join(paragraphs)}</w:body></w:document>',
        )
    return buffer.getvalue()
