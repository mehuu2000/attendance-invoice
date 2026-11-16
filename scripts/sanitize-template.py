"""Extract a blank, layout-faithful template from a local reference workbook."""
import sys
from pathlib import Path
from xml.dom.minidom import parseString
from zipfile import ZIP_DEFLATED, ZipFile

STATIC_TEXT = {
    "B1", "D2", "B3", "J2", "B5", "B6", "B7", "I6", "I7", "I8", "I9", "I10",
    "B9", "B12", "D12", "E12", "F12", "G12", "H12", "I12", "J12", "K12",
    "C14", "E14", "B15", "C16", "E16", "F37",
}
CONTENTS = "[Content_Types].xml"
ROOT_RELS = "_rels/.rels"
WORKBOOK = "xl/workbook.xml"
WORKBOOK_RELS = "xl/_rels/workbook.xml.rels"
SHEET = "xl/worksheets/sheet1.xml"
PARTS = (
    CONTENTS, ROOT_RELS, WORKBOOK, WORKBOOK_RELS, SHEET,
    "xl/worksheets/sheet2.xml", "xl/styles.xml", "xl/theme/theme1.xml",
)


def strip_children(document, tag, matches):
    for element in list(document.getElementsByTagName(tag)):
        if matches(element):
            element.parentNode.removeChild(element)


def blank_sheet(document, strings, keep_labels):
    for cell in document.getElementsByTagName("c"):
        value = next(iter(cell.getElementsByTagName("v")), None)
        keep = cell.getAttribute("r") in keep_labels and cell.getAttribute("t") == "s"
        if keep:
            source = strings[int(value.firstChild.data)]
            inline = document.createElement("is")
            for item in source.childNodes:
                inline.appendChild(document.importNode(item, True))
            cell.appendChild(inline)
        for tag in ("v", "is"):
            for child in list(cell.getElementsByTagName(tag)):
                if not keep or child is not inline:
                    cell.removeChild(child)
        if keep:
            cell.setAttribute("t", "inlineStr")
        elif cell.hasAttribute("t"):
            cell.removeAttribute("t")


def prepare(reference, output):
    with ZipFile(reference) as source:
        strings = parseString(source.read("xl/sharedStrings.xml")).getElementsByTagName("si")
        parts = {name: parseString(source.read(name)) for name in PARTS}
    strip_children(parts[CONTENTS], "Override", lambda el: el.getAttribute("PartName")[1:] not in PARTS)
    strip_children(parts[ROOT_RELS], "Relationship", lambda el: el.getAttribute("Target") != WORKBOOK)
    strip_children(parts[WORKBOOK_RELS], "Relationship",
                   lambda el: "xl/" + el.getAttribute("Target") not in PARTS)
    workbook = parts[WORKBOOK]
    strip_children(workbook, "xr:revisionPtr", lambda _: True)
    workbook.getElementsByTagName("calcPr")[0].setAttribute("fullCalcOnLoad", "1")
    sheets = workbook.getElementsByTagName("sheet")
    assert [sheet.getAttribute("name") for sheet in sheets] == ["請求書", "交通費"]
    sheets[1].setAttribute("name", "交通費+AI")
    blank_sheet(parts[SHEET], strings, STATIC_TEXT)
    blank_sheet(parts["xl/worksheets/sheet2.xml"], strings, set())
    with ZipFile(output, "w", ZIP_DEFLATED) as destination:
        for name, document in parts.items():
            destination.writestr(name, document.toxml(encoding="UTF-8"))


if __name__ == "__main__":
    prepare(Path(sys.argv[1]), Path(sys.argv[2]))
