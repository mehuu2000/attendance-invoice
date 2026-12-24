import { strFromU8, strToU8, unzipSync, zipSync } from "./fflate.js";
import template from "./invoice-template.js";
import { addDefinedName, attachEvidence } from "./evidence-sheet.js";
import { usesDecember2026Rules } from "./attendance.js";

const mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const namespace = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const billingSheet = "xl/worksheets/sheet1.xml";

function formatDecimalHours(archive, cell) {
  const path = "xl/styles.xml";
  const xml = new DOMParser().parseFromString(strFromU8(archive[path]), "application/xml");
  const formats = xml.getElementsByTagNameNS(namespace, "cellXfs")[0];
  // Clone the existing style so only the hours cell displays two decimal places.
  const style = formats.children[Number(cell.getAttribute("s"))].cloneNode(true);
  style.setAttribute("numFmtId", "2"); // Excel's built-in 0.00 format.
  style.setAttribute("applyNumberFormat", "1");
  cell.setAttribute("s", String(formats.children.length));
  formats.append(style);
  formats.setAttribute("count", String(formats.children.length));
  archive[path] = strToU8(new XMLSerializer().serializeToString(xml));
}

export function makeWorkbook({ profile, group, plan, issueDate, summary, aiEvidence }) {
  const archive = unzipSync(Uint8Array.from(atob(template), (character) => character.charCodeAt(0)));
  const xml = new DOMParser().parseFromString(strFromU8(archive[billingSheet]), "application/xml");
  const cells = new Map(Array.from(xml.getElementsByTagNameNS(namespace, "c"), (cell) => [cell.getAttribute("r"), cell]));

  // Set formulas before writing cached values. User-provided text stays in inline strings.
  function setFormula(address, expression) {
    const formula = xml.createElementNS(namespace, "f");
    formula.textContent = expression;
    cells.get(address).replaceChildren(formula);
  }

  function addValue(address, value) {
    const cell = cells.get(address);
    if (!cell) throw new Error(`ひな形にセル ${address} がありません。`);
    const oldValue = cell.getElementsByTagNameNS(namespace, "v")[0] ||
      cell.getElementsByTagNameNS(namespace, "is")[0];
    oldValue?.remove();
    cell.removeAttribute("t");
    if (typeof value === "string") {
      if (!value) return;
      cell.setAttribute("t", "inlineStr");
      const inline = xml.createElementNS(namespace, "is");
      const content = xml.createElementNS(namespace, "t");
      content.setAttributeNS("http://www.w3.org/XML/1998/namespace", "xml:space", "preserve");
      content.textContent = value;
      inline.append(content);
      cell.append(inline);
    } else {
      const content = xml.createElementNS(namespace, "v");
      content.textContent = String(value);
      cell.append(content);
    }
  }

  const [year, month] = group.month.split("-").map(Number);
  const dueDate = new Date(Date.UTC(year, month, 1));
  const dueYear = `${dueDate.getUTCFullYear()}年`;
  const dueMonth = `${dueDate.getUTCMonth() + 1}月末`;
  const route = plan?.from && plan?.to ? `（${plan.from}～${plan.to}）` : "";
  const fare = Number(plan?.fare || 0);
  const description = `交通費${route}　往復${fare}円`;
  const issueSerial = Date.parse(issueDate + "T00:00:00Z") / 86400000 + 25569;
  const values = {
    B2: "株式会社アルファオメガ",
    K2: issueSerial,
    C5: `${profile.bank}    店番：${profile.branchCode}(${profile.branch})`,
    C6: profile.accountNumber,
    C7: profile.kana,
    J6: profile.postalCode,
    J7: profile.address,
    J8: profile.registration,
    J9: profile.name,
    J10: profile.phone,
    C9: summary.total,
    B13: description,
    J13: dueYear,
    B14: String(month),
    D14: plan ? summary.commutingDays : 0,
    F14: fare,
    G14: summary.transport,
    I14: summary.transport,
    J14: dueMonth,
    J15: dueYear,
    B16: month,
    C16: "月分",
    D16: summary.hours,
    F16: Number(profile.hourlyRate),
    G16: summary.labor - summary.tax,
    H16: summary.tax,
    I16: summary.labor,
    J16: dueMonth,
    G37: summary.net,
    H37: summary.tax,
    I37: summary.total,
  };

  const monthNumberStyle = cells.get("B14").getAttribute("s");
  cells.get("B16").setAttribute("s", monthNumberStyle);
  cells.get("B18").setAttribute("s", monthNumberStyle);

  if (usesDecember2026Rules(group.month)) {
    formatDecimalHours(archive, cells.get("D16"));
    addDefinedName(archive, "WorkMinutes", summary.minutes);
    setFormula("D16", "INT(WorkMinutes*100/60)/100");
    // Truncating whole minutes to hundredths of an hour loses at most 0.4 minutes.
    // Rounding back recovers every minute and also respects manual edits to D16.
    setFormula("I16", "ROUNDUP(ROUND(D16*60,0)*F16/60,0)");
  }

  const aiAmount = summary.aiReimbursement;
  const includeAi = aiAmount > 0 && summary.aiLabel && profile.aiPlan;
  if (includeAi) {
    setFormula("I18", "D18*F18");
    setFormula("G18", "I18");
    cells.get("H18").replaceChildren(); // No tax on the AI reimbursement.
    Object.assign(values, {
      B17: `${profile.aiPlan} ${summary.aiLabel}`,
      J17: dueYear,
      B18: month,
      C18: "月分",
      D18: 1,
      E18: "個",
      F18: aiAmount,
      G18: aiAmount,
      I18: aiAmount,
      J18: dueMonth,
    });
  } else {
    values.G18 = 0;
    values.H18 = 0;
  }
  // Expand the template's shared subtotal into a standalone formula in each column.
  for (const column of ["G", "H", "I"]) {
    setFormula(`${column}37`, `SUM(${column}13:${column}36)`);
  }
  for (const [address, value] of Object.entries(values)) addValue(address, value);
  for (let row = 20; row <= 34; row += 2) {
    addValue(`G${row}`, 0);
    addValue(`H${row}`, 0);
  }
  addValue("G36", 0);
  addValue("H36", 0);
  archive[billingSheet] = strToU8(new XMLSerializer().serializeToString(xml));
  attachEvidence(archive, profile.transportProofs, includeAi ? aiEvidence : []);
  return new Blob([zipSync(archive, { level: 6 })], { type: mime });
}
