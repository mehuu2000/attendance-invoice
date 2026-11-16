import { validateProofImage } from "./proof-images.js";

export const storageKey = "attendance-invoice.profile.v1";
export const textFields = [
  "name", "kana", "postalCode", "address", "phone", "registration",
  "bank", "branchCode", "branch", "accountNumber", "aiPlan",
];
export const planFields = ["kind", "description", "from", "to", "fare"];

export function blankPlan() {
  return { kind: "commute", description: "", from: "", to: "", fare: "" };
}

export function blankProfile() {
  return {
    ...Object.fromEntries(textFields.map((key) => [key, ""])),
    hourlyRate: "",
    plans: [],
    transportProofs: [],
  };
}

function validatedText(value) {
  if (typeof value !== "string" || value.length > 200 || /[\u0000-\u001f\ud800-\udfff\ufffe\uffff]/u.test(value)) {
    throw new Error("設定ファイルの入力内容が正しくありません。");
  }
  return value.trim();
}

function amount(value) {
  if (value !== "" && !/^(0|[1-9]\d{0,7})$/.test(value)) {
    throw new Error("時給と往復料金は8桁までの整数で入力してください。");
  }
  return value;
}

export function validateProfile(input, version = 3) {
  if (!input || typeof input !== "object" || !Array.isArray(input.plans) || input.plans.length > 12) {
    throw new Error("設定ファイルの形式が正しくありません。");
  }

  const profile = Object.fromEntries(textFields.map((key) => [key, validatedText(
    key === "aiPlan" && version < 3 ? "" : input[key],
  )]));
  profile.hourlyRate = amount(validatedText(input.hourlyRate));
  const proofs = version < 3 ? [] : input.transportProofs;
  if (!Array.isArray(proofs)) throw new Error("証明画像の形式が正しくありません。");
  profile.transportProofs = proofs.map(validateProofImage);
  profile.plans = input.plans.map((plan) => {
    if (!plan || typeof plan !== "object") throw new Error("交通手段の形式が正しくありません。");
    let source = plan;
    if (version === 1) {
      const label = validatedText(plan.label);
      const normalized = label.normalize("NFKC").replace(/[\s\uFE0E\uFE0F]/gu, "");
      const commute = /^自宅(?:↔|⇔|<->|と)(?:会社|職場)$/u.test(normalized);
      source = { ...plan, kind: commute ? "commute" : "other", description: commute ? "" : label };
    }
    const fields = Object.fromEntries(planFields.map((key) => [key, validatedText(source[key])]));
    if (fields.kind !== "commute" && fields.kind !== "other") {
      throw new Error("交通手段の区分を選択してください。");
    }
    if (fields.kind === "commute") fields.description = "";
    fields.fare = amount(fields.fare);
    return fields;
  }).filter((plan) => plan.kind === "other" || plan.from || plan.to || plan.fare !== "");
  if (profile.plans.some((plan) => plan.kind === "other" && !plan.description)) {
    throw new Error("区分が「その他」の場合は、内容を入力してください。");
  }
  if (profile.plans.some((plan) => plan.fare === "" || Boolean(plan.from) !== Boolean(plan.to))) {
    throw new Error("往復料金を入力し、出発地と目的地は両方入力するか空欄にしてください。");
  }
  return profile;
}

export function serializeProfile(profile) {
  return JSON.stringify({ version: 3, profile }, null, 2);
}

export function deserializeProfile(json) {
  const data = JSON.parse(json);
  if (![1, 2, 3].includes(data?.version)) {
    throw new Error("このバックアップの形式には対応していません。");
  }
  return validateProfile(data.profile, data.version);
}

export function profileReady(profile) {
  return ["name", "hourlyRate", "kana", "postalCode", "address", "phone",
    "bank", "branchCode", "branch", "accountNumber"].every((field) => profile[field] !== "");
}
