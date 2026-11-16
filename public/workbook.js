import { strFromU8, strToU8, unzipSync, zipSync } from "./fflate.js";
import template from "./invoice-template.js";

const mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const namespace = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const billingSheet = "xl/worksheets/sheet1.xml";

export function makeWorkbook({ profile, group, plan, issueDate, summary }) {
  const archive = unzipSync(Uint8Array.from(atob(template), (character) => character.charCodeAt(0)));
  const xml = new DOMParser().parseFromString(strFromU8(archive[billingSheet]), "application/xml");
  const cells = new Map(Array.from(xml.getElementsByTagNameNS(namespace, "c"), (cell) => [cell.getAttribute("r"), cell]));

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
  const route = plan?.from && plan?.to ? `（${plan.from}～${plan.to}）` : "";
  const fare = Number(plan?.fare || 0);
  const description = `交通費${route}　往復${fare}円`;
  const issueSerial = Date.parse(issueDate + "T00:00:00Z") / 86400000 + 25569;
  const values = {
    B2: profile.recipient,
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
    J13: `${dueDate.getUTCFullYear()}年`,
    B14: String(month),
    D14: plan ? summary.commutingDays : 0,
    F14: fare,
    G14: summary.transport,
    I14: summary.transport,
    J14: `${dueDate.getUTCMonth() + 1}月末`,
    J15: `${dueDate.getUTCFullYear()}年`,
    B16: String(month),
    D16: summary.hours,
    F16: Number(profile.hourlyRate),
    G16: summary.labor - summary.tax,
    H16: summary.tax,
    I16: summary.labor,
    J16: `${dueDate.getUTCMonth() + 1}月末`,
    G37: summary.net,
    H37: summary.tax,
    I37: summary.total,
  };

  for (const [address, value] of Object.entries(values)) addValue(address, value);
  for (let row = 18; row <= 34; row += 2) {
    addValue(`G${row}`, 0);
    addValue(`H${row}`, 0);
  }
  addValue("G36", 0);
  addValue("H36", 0);
  archive[billingSheet] = strToU8(new XMLSerializer().serializeToString(xml));
  return new Blob([zipSync(archive, { level: 6 })], { type: mime });
}
