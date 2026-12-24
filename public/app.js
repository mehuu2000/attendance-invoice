import { calculateInvoice, decodeAttendance, formatWorkTime, parseAttendance, parseDate } from "./attendance.js";
import {
  blankPlan, blankProfile, deserializeProfile, hasPlanInput, planFields, profileReady,
  requiredPlanFields, requiredProfileFields,
  serializeProfile, storageKey, textFields, validateProfile,
} from "./profile.js";
import { maxBackupBytes, readProofImage, restoreProofImage } from "./proof-images.js";
import { makeWorkbook } from "./workbook.js";

const byId = (id) => document.getElementById(id);
const yen = new Intl.NumberFormat("ja-JP", { style: "currency", currency: "JPY" });
const csvFile = byId("csv-file");
const groupSelect = byId("attendance-group");
const activePlan = byId("active-plan");
const issueDate = byId("issue-date");
const exportButton = byId("export-invoice");
const profileForm = byId("profile-form");
const planList = byId("plan-list");
const addPlan = byId("add-plan");
const backupFile = byId("backup-file");
const aiAmount = byId("ai-amount");
const transportProofs = setupProofPicker("transport");
const aiProofs = setupProofPicker("ai", refreshInvoice);

let profile = blankProfile();
let hasProfile = false;
let groups = [];
let importVersion = 0;
let aiGroupKey;

function message(id, text, error = false) {
  const element = byId(id);
  element.textContent = text;
  element.toggleAttribute("data-error", error);
}

function setupProofPicker(prefix, onChange = () => {}) {
  const input = byId(`${prefix}-image`);
  const choose = byId(`${prefix}-image-choose`);
  const list = byId(`${prefix}-image-list`);
  const status = `${prefix}-image-status`;
  let images = [];
  let generation = 0;

  function setPending(pending) {
    input.disabled = pending;
    choose.disabled = pending;
  }

  function set(next) {
    generation++;
    images = next;
    setPending(false);
    input.value = "";
    message(status, "");
    list.replaceChildren(...images.map((image, index) => {
      const item = document.createElement("li");
      const label = document.createElement("span");
      label.textContent = image.name || `画像 ${index + 1}`;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "text-button";
      remove.textContent = "外す";
      remove.setAttribute("aria-label", `${label.textContent}を外す`);
      remove.addEventListener("click", () => {
        set(images.filter((_, itemIndex) => itemIndex !== index));
        choose.focus();
      });
      item.append(label, remove);
      return item;
    }));
    onChange();
  }

  choose.addEventListener("click", () => input.click());
  input.addEventListener("change", async () => {
    const files = Array.from(input.files);
    if (!files.length) return;
    const operation = ++generation;
    setPending(true);
    message(status, "画像を読み込んでいます…");
    onChange();
    try {
      const added = [];
      for (const file of files) {
        added.push(await readProofImage(file));
        if (operation !== generation) return;
      }
      set([...images, ...added]);
    } catch (error) {
      if (operation !== generation) return;
      setPending(false);
      input.value = "";
      message(status, error.message, true);
      onChange();
    }
  });
  return { get images() { return images; }, get pending() { return input.disabled; }, set };
}

function showPage(page, focus = page + "-title") {
  for (const name of ["invoice", "profile"]) byId(name + "-page").hidden = name !== page;
  for (const button of document.querySelectorAll("nav [data-page]")) {
    if (button.dataset.page === page) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  byId(focus).focus();
}

function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function readPlan(plan) {
  return Object.fromEntries(planFields.map((key) => [key, plan.querySelector(`[data-field="${key}"]`).value]));
}

function markRequired(input, required) {
  input.setAttribute("aria-required", String(required));
  input.labels[0].classList.toggle("missing", required && !input.value.trim());
}

// The fields reflect edits immediately. The tab reflects the saved profile used for export.
function refreshProfileFields({ needsPlan, needsAiPlan } = getInvoice()) {
  for (const key of requiredProfileFields) markRequired(byId(key), true);
  markRequired(byId("aiPlan"), needsAiPlan);

  const rows = Array.from(planList.children);
  const plans = rows.map(readPlan);
  const needsFirstPlan = needsPlan && !plans.some(hasPlanInput);
  byId("plans-title").classList.toggle("missing", needsFirstPlan && !rows.length);
  rows.forEach((row, index) => {
    const plan = plans[index];
    const active = hasPlanInput(plan) || (needsFirstPlan && index === 0);
    const required = active ? requiredPlanFields(plan) : [];
    for (const input of row.querySelectorAll("input[data-field]")) {
      markRequired(input, required.includes(input.dataset.field));
    }
  });
}

function reflectPlans() {
  addPlan.disabled = planList.children.length >= 12;
  refreshProfileFields();
}

function insertPlan(values) {
  const fragment = byId("plan-template").content.cloneNode(true);
  const plan = fragment.querySelector(".plan");
  for (const input of plan.querySelectorAll("[data-field]")) input.value = values[input.dataset.field];
  const kind = plan.querySelector("[data-field=kind]");
  const other = plan.querySelector(".other-plan");
  const description = other.querySelector("input");
  function showOtherField() {
    other.hidden = kind.value !== "other";
    description.disabled = other.hidden;
  }
  kind.addEventListener("change", showOtherField);
  showOtherField();
  plan.querySelector(".remove-plan").addEventListener("click", () => {
    plan.remove();
    reflectPlans();
    addPlan.focus();
  });
  planList.append(fragment);
  return plan;
}

function writeProfileForm() {
  for (const key of [...textFields, "hourlyRate"]) profileForm.elements.namedItem(key).value = profile[key];
  planList.replaceChildren();
  for (const plan of profile.plans) insertPlan(plan);
  reflectPlans();
  transportProofs.set(profile.transportProofs);
}

function readProfileForm() {
  if (transportProofs.pending) throw new Error("交通経路のスクリーンショットの読み込みが終わってから保存してください。");
  const form = new FormData(profileForm);
  const fields = [...textFields, "hourlyRate"];
  const values = Object.fromEntries(fields.map((key) => [key, form.get(key)]));
  return validateProfile({
    ...values,
    transportProofs: transportProofs.images,
    plans: Array.from(planList.children, readPlan),
  });
}

function refreshPlans() {
  const initial = new Option("交通手段を選択", "");
  activePlan.replaceChildren(initial, ...profile.plans.map((plan, index) => {
    const kind = plan.kind === "commute" ? "自宅 ↔ 会社" : plan.description;
    const route = plan.from ? `・${plan.from} ↔ ${plan.to}` : "";
    return new Option(`${kind}${route}（往復 ${yen.format(Number(plan.fare))}）`, String(index));
  }));
  if (profile.plans.length === 1) activePlan.value = "0";
  byId("backup-save").disabled = !hasProfile;
  byId("clear-profile").disabled = !hasProfile;
  refreshInvoice();
}

function saveProfile(next) {
  try {
    localStorage.setItem(storageKey, serializeProfile(next));
  } catch (error) {
    if (error.name !== "QuotaExceededError") throw error;
    throw new Error("交通経路のスクリーンショットがブラウザの保存容量を超えています。画像を減らすか、小さい画像を選択してください。");
  }
  profile = next;
  hasProfile = true;
  refreshPlans();
}

function monthLabel(month) {
  const [year, number] = month.split("-").map(Number);
  return `${year}年${number}月`;
}

function getInvoice() {
  const group = groups[Number(groupSelect.value)];
  const plan = activePlan.value === "" ? null : profile.plans[Number(activePlan.value)];
  const usage = aiAmount.validity.valid ? Number(aiAmount.value) : 0;
  const summary = group && calculateInvoice(group, Number(profile.hourlyRate), Number(plan?.fare || 0), usage);
  return { profile, group, plan, issueDate: parseDate(issueDate.value), summary,
    needsPlan: Boolean(summary?.commutingDays),
    needsAiPlan: Boolean(summary?.aiLabel && (summary.aiReimbursement || aiProofs.images.length)),
    aiEvidence: summary?.aiReimbursement > 0 && profile.aiPlan ? aiProofs.images : [] };
}

function refreshAiGroup() {
  const group = groups[Number(groupSelect.value)];
  if (!group) return;
  const key = JSON.stringify([group.person, group.month]);
  if (aiGroupKey !== undefined && aiGroupKey !== key) {
    aiAmount.value = "";
    aiProofs.set([]);
  }
  aiGroupKey = key;
}

function refreshInvoice() {
  const invoice = getInvoice();
  const { group, plan, summary } = invoice;
  const selected = Boolean(group);
  const aiEligible = Boolean(summary?.aiLabel);
  const ready = profileReady(profile);
  const missingPlan = invoice.needsPlan && !profile.plans.length;
  const missingAiPlan = invoice.needsAiPlan && !profile.aiPlan;
  refreshProfileFields(invoice);
  byId("profile-missing").hidden = ready && !missingPlan && !missingAiPlan;
  byId("profile-notice").hidden = ready;
  byId("plan-notice").hidden = !missingPlan;
  byId("ai-fields").disabled = selected && !aiEligible;
  byId("ai-eligibility").textContent = selected ? (summary.aiLabel || "今月はAI補助の対象外です。") : "";
  const aiClaim = selected && aiAmount.value !== "" && aiAmount.validity.valid
    ? yen.format(summary.aiReimbursement) : "";
  byId("ai-claim").hidden = !aiClaim;
  byId("ai-claim-value").textContent = aiClaim;
  byId("group-field").hidden = groups.length < 2;
  byId("plan-field").hidden = !selected || !summary.commutingDays || !profile.plans.length;
  byId("summary-month").hidden = !selected;
  byId("summary-month").textContent = group ? `${monthLabel(group.month)} · ${group.person}` : "";
  byId("summary-hours").textContent = selected ? formatWorkTime(group.month, summary) : "—";
  byId("summary-days").textContent = selected ? `${summary.commutingDays}日` : "—";
  const hasFare = selected && (!summary.commutingDays || plan);
  const hasRate = selected && profile.hourlyRate !== "";
  byId("summary-labor").textContent = hasRate ? yen.format(summary.labor) : "—";
  byId("summary-fare").textContent = hasFare ? yen.format(summary.transport) : "—";
  byId("summary-ai-row").hidden = !summary?.aiReimbursement;
  byId("summary-ai").textContent = aiClaim || "—";
  byId("summary-total").textContent = hasFare && hasRate ? yen.format(summary.total) : "—";
  let hint = "";
  if (selected && !invoice.issueDate) hint = "有効な発行日を入力してください。";
  else if (selected && summary.commutingDays && !plan && profile.plans.length) {
    hint = "交通手段を選択してください。";
  } else if (aiEligible && !aiAmount.validity.valid) {
    hint = "AI等の合計額は8桁までの整数で入力してください。";
  } else if (aiEligible && aiProofs.pending) {
    hint = "AIツール利用料の領収書データを読み込んでいます…";
  } else if (missingAiPlan) {
    hint = "登録情報で「利用AIとプラン」を保存してください。";
  }
  byId("export-hint").textContent = hint;
  exportButton.hidden = !ready;
  exportButton.disabled = !ready || !selected || Boolean(hint) || Boolean(summary?.commutingDays && !plan);
}

async function loadAttendance(file) {
  if (!file) return;
  const version = ++importVersion;
  groups = [];
  groupSelect.replaceChildren();
  refreshInvoice();
  message("export-status", "");
  message("csv-status", "CSVを読み込んでいます…");
  try {
    if (file.size > 5_000_000) throw new Error("5MB以下の勤怠CSVを選んでください。");
    const text = decodeAttendance(await file.arrayBuffer());
    if (version !== importVersion) return;
    groups = parseAttendance(text);
    const options = groups.map((group, index) => new Option(`${monthLabel(group.month)} · ${group.person}`, String(index)));
    if (groups.length > 1) options.unshift(new Option("氏名と対象月を選択", "-1"));
    groupSelect.replaceChildren(...options);
    refreshAiGroup();
    message("csv-status", file.name);
  } catch (error) {
    if (version !== importVersion) return;
    message("csv-status", error instanceof Error ? error.message : "CSVを読み込めませんでした。", true);
  }
  refreshInvoice();
}

function confirmChange(heading, detail, action) {
  const dialog = byId("confirm-dialog");
  byId("confirm-heading").textContent = heading;
  byId("confirm-detail").textContent = detail;
  byId("confirm-action").textContent = action;
  dialog.returnValue = "";
  dialog.showModal();
  return new Promise((resolve) => dialog.addEventListener("close", () => resolve(dialog.returnValue === "confirm"), { once: true }));
}

for (const button of document.querySelectorAll("[data-page]")) {
  button.addEventListener("click", () => showPage(button.dataset.page, button.dataset.focus));
}
byId("choose-csv").addEventListener("click", () => csvFile.click());
csvFile.addEventListener("change", () => {
  void loadAttendance(csvFile.files[0]);
  csvFile.value = "";
});
const dropArea = byId("drop-area");
for (const event of ["dragenter", "dragover"]) dropArea.addEventListener(event, (drag) => {
  drag.preventDefault();
  dropArea.classList.add("dragging");
});
dropArea.addEventListener("dragleave", (event) => {
  if (!event.relatedTarget || !dropArea.contains(event.relatedTarget)) dropArea.classList.remove("dragging");
});
dropArea.addEventListener("drop", (event) => {
  event.preventDefault();
  dropArea.classList.remove("dragging");
  if (event.dataTransfer.files.length !== 1) {
    message("csv-status", "CSVを1ファイルずつ選んでください。", true);
    return;
  }
  void loadAttendance(event.dataTransfer.files[0]);
});

for (const control of [groupSelect, activePlan, issueDate]) control.addEventListener("change", () => {
  if (control === groupSelect) refreshAiGroup();
  message("export-status", "");
  refreshInvoice();
});
aiAmount.addEventListener("input", () => {
  message("export-status", "");
  refreshInvoice();
});
exportButton.addEventListener("click", () => {
  refreshInvoice();
  if (exportButton.disabled) return;
  try {
    const invoice = getInvoice();
    download(makeWorkbook(invoice), `${invoice.profile.name}_${Number(invoice.group.month.slice(5))}月請求書.xlsx`);
    message("export-status", "Excelをダウンロードしました。");
  } catch (error) {
    message("export-status", error.message || "Excelを生成できませんでした。", true);
  }
});

addPlan.addEventListener("click", () => {
  const plan = insertPlan(blankPlan());
  reflectPlans();
  plan.querySelector("select").focus();
});
profileForm.addEventListener("input", () => refreshProfileFields());
planList.addEventListener("change", () => refreshProfileFields());
profileForm.addEventListener("submit", (event) => {
  event.preventDefault();
  try {
    saveProfile(readProfileForm());
    writeProfileForm();
    message("profile-status", profileReady(profile) ? "登録情報を保存しました。" : "保存しました。請求書を作る前に未入力の項目を確認してください。");
  } catch (error) {
    message("profile-status", error.message, true);
  }
});

byId("backup-save").addEventListener("click", () => {
  download(new Blob([serializeProfile(profile)], { type: "application/json" }), "attendance-invoice.backup.json");
  message("backup-status", "保存済みの登録情報をダウンロードしました。");
});
byId("backup-open").addEventListener("click", () => backupFile.click());
backupFile.addEventListener("change", async () => {
  const file = backupFile.files[0];
  backupFile.value = "";
  if (!file) return;
  try {
    if (file.size > maxBackupBytes) throw new Error("バックアップのファイルサイズを確認してください。");
    let next;
    try {
      next = deserializeProfile(await file.text());
      const images = [];
      for (const proof of next.transportProofs) images.push(await restoreProofImage(proof));
      next.transportProofs = images;
    } catch (error) {
      throw new Error(error instanceof SyntaxError ? "バックアップJSONを読み込めませんでした。" : error.message);
    }
    if (!await confirmChange("登録情報を復元しますか？", "登録情報の入力内容をバックアップの内容で置き換えます。", "復元する")) return;
    saveProfile(next);
    writeProfileForm();
    message("profile-status", "");
    message("backup-status", "バックアップから登録情報を復元しました。");
  } catch (error) {
    message("backup-status", error.message, true);
  }
});

byId("clear-profile").addEventListener("click", async () => {
  if (!await confirmChange("登録情報を削除しますか？", "このブラウザに保存した登録情報を削除します。", "削除する")) return;
  try {
    localStorage.removeItem(storageKey);
    profile = blankProfile();
    hasProfile = false;
    writeProfileForm();
    refreshPlans();
    message("profile-status", "");
    message("backup-status", "登録情報を削除しました。");
  } catch {
    message("backup-status", "ブラウザの登録情報を削除できませんでした。", true);
  }
});

try {
  const saved = localStorage.getItem(storageKey);
  if (saved) {
    profile = deserializeProfile(saved);
    hasProfile = true;
  }
} catch {
  message("profile-status", "登録情報を読み込めませんでした。ブラウザの設定かバックアップを確認してください。", true);
}
issueDate.value = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
}).format(new Date());
writeProfileForm();
refreshPlans();
