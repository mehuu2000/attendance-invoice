import { strFromU8, strToU8 } from "./fflate.js";
import { proofImageBytes } from "./proof-images.js";

const worksheetPart = "xl/worksheets/sheet2.xml";
const drawingPart = "xl/drawings/drawing1.xml";
const workbookPart = "xl/workbook.xml";
const contentTypesPart = "[Content_Types].xml";
const relationshipNs = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const drawingNs = "http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing";
const drawingMainNs = "http://schemas.openxmlformats.org/drawingml/2006/main";
const packageNs = "http://schemas.openxmlformats.org/package/2006/relationships";
const emuPerPixel = 9525;
const rowHeight = 20;
const pageHeight = 920;
const inset = 12;
// The template specifies a default column width of 14.5, about 101 pixels with Calibri 11.
const imageWidth = 5 * 101 - 2 * inset;

function xmlPart(archive, path, edit) {
  const xml = new DOMParser().parseFromString(strFromU8(archive[path]), "application/xml");
  edit(xml, xml.documentElement.namespaceURI);
  archive[path] = strToU8(new XMLSerializer().serializeToString(xml));
}

export function addDefinedName(archive, name, value, sheetId) {
  xmlPart(archive, workbookPart, (xml, ns) => {
    const workbook = xml.documentElement;
    let names = workbook.getElementsByTagNameNS(ns, "definedNames")[0];
    if (!names) {
      names = xml.createElementNS(ns, "definedNames");
      workbook.insertBefore(names, workbook.getElementsByTagNameNS(ns, "calcPr")[0]);
    }
    const entry = xml.createElementNS(ns, "definedName");
    entry.setAttribute("name", name);
    if (sheetId !== undefined) entry.setAttribute("localSheetId", String(sheetId));
    entry.textContent = String(value);
    names.append(entry);
  });
}

function relationship(id, type, target) {
  return `<Relationship Id="rId${id}" Type="${relationshipNs}/${type}" Target="${target}"/>`;
}

function relationshipPart(entries) {
  return strToU8(`<Relationships xmlns="${packageNs}">${entries.join("")}</Relationships>`);
}

export function attachEvidence(archive, transport, ai) {
  const images = [...transport.map((image) => ({ image, name: "交通経路のスクリーンショット" })),
    ...ai.map((image) => ({ image, name: "AIツール利用料の領収書データ" }))];
  if (!images.length) return;

  const sizes = images.map(({ image }) => {
    const factor = Math.min(1, imageWidth / image.width);
    return { width: image.width * factor, height: image.height * factor };
  });
  const gap = Math.min(16, pageHeight / (4 * images.length));
  let remainingHeight = pageHeight - 2 * inset - gap * (images.length - 1);
  let heightLimit = remainingHeight;
  const heights = sizes.map(({ height }) => height).sort((a, b) => a - b);
  // Keep shorter images at their fitted width and share the remaining height among taller ones.
  for (const [index, height] of heights.entries()) {
    const share = remainingHeight / (heights.length - index);
    if (height >= share) {
      heightLimit = share;
      break;
    }
    remainingHeight -= height;
  }
  const relations = [];
  let top = inset;
  const drawings = images.map(({ image, name }, index) => {
    const id = index + 1;
    const { width, height } = sizes[index];
    const scale = Math.min(1, heightLimit / height);
    const row = Math.floor(top / rowHeight);
    const rowOffset = Math.round((top % rowHeight) * emuPerPixel);
    const cx = Math.max(1, Math.round(width * scale * emuPerPixel));
    const cy = Math.max(1, Math.round(height * scale * emuPerPixel));
    top += height * scale + gap;
    const filename = `proof-${id}.jpeg`;
    archive[`xl/media/${filename}`] = proofImageBytes(image);
    relations.push(relationship(id, "image", `../media/${filename}`));
    return `<xdr:oneCellAnchor>
      <xdr:from><xdr:col>0</xdr:col><xdr:colOff>${inset * emuPerPixel}</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>${rowOffset}</xdr:rowOff></xdr:from>
      <xdr:ext cx="${cx}" cy="${cy}"/>
      <xdr:pic>
        <xdr:nvPicPr><xdr:cNvPr id="${id}" name="${name} ${id}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>
        <xdr:blipFill><a:blip r:embed="rId${id}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>
        <xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>
      </xdr:pic>
      <xdr:clientData/>
    </xdr:oneCellAnchor>`;
  });
  const lastRow = Math.ceil((top - gap + inset) / rowHeight);
  archive[drawingPart] = strToU8(`<xdr:wsDr xmlns:xdr="${drawingNs}" xmlns:a="${drawingMainNs}" xmlns:r="${relationshipNs}">${drawings.join("")}</xdr:wsDr>`);
  archive["xl/drawings/_rels/drawing1.xml.rels"] = relationshipPart(relations);
  archive["xl/worksheets/_rels/sheet2.xml.rels"] = relationshipPart([relationship(1, "drawing", "../drawings/drawing1.xml")]);

  xmlPart(archive, worksheetPart, (xml, ns) => {
    const worksheet = xml.documentElement;
    const properties = worksheet.getElementsByTagNameNS(ns, "sheetPr")[0];
    let pageProperties = properties.getElementsByTagNameNS(ns, "pageSetUpPr")[0];
    if (!pageProperties) {
      pageProperties = xml.createElementNS(ns, "pageSetUpPr");
      properties.append(pageProperties);
    }
    pageProperties.setAttribute("fitToPage", "1");
    worksheet.getElementsByTagNameNS(ns, "dimension")[0].setAttribute("ref", `A1:E${lastRow}`);
    const pageSetup = xml.createElementNS(ns, "pageSetup");
    pageSetup.setAttribute("paperSize", "9");
    pageSetup.setAttribute("orientation", "portrait");
    pageSetup.setAttribute("fitToWidth", "1");
    pageSetup.setAttribute("fitToHeight", "1");
    const drawing = xml.createElementNS(ns, "drawing");
    drawing.setAttributeNS(relationshipNs, "r:id", "rId1");
    worksheet.append(pageSetup, drawing);
  });

  addDefinedName(archive, "_xlnm.Print_Area", `'交通費+AI'!$A$1:$E$${lastRow}`, 1);

  xmlPart(archive, contentTypesPart, (xml, ns) => {
    const types = xml.documentElement;
    const jpeg = xml.createElementNS(ns, "Default");
    jpeg.setAttribute("Extension", "jpeg");
    jpeg.setAttribute("ContentType", "image/jpeg");
    types.insertBefore(jpeg, types.getElementsByTagNameNS(ns, "Override")[0]);
    const drawing = xml.createElementNS(ns, "Override");
    drawing.setAttribute("PartName", `/${drawingPart}`);
    drawing.setAttribute("ContentType", "application/vnd.openxmlformats-officedocument.drawing+xml");
    types.append(drawing);
  });
}
