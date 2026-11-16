export const storageKey = "attendance-invoice.profile.v1";
export const textFields = [
  "recipient", "name", "kana", "postalCode", "address", "phone", "registration",
  "bank", "branchCode", "branch", "accountNumber",
];
export const planFields = ["label", "from", "to", "method", "fare"];

export function blankPlan() {
  return Object.fromEntries(planFields.map((key) => [key, ""]));
}

export function blankProfile() {
  return {
    ...Object.fromEntries(textFields.map((key) => [key, ""])),
    hourlyRate: "",
    plans: [],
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

export function validateProfile(input) {
  if (!input || typeof input !== "object" || !Array.isArray(input.plans) || input.plans.length > 12) {
    throw new Error("設定ファイルの形式が正しくありません。");
  }

  const profile = Object.fromEntries(textFields.map((key) => [key, validatedText(input[key])]));
  profile.hourlyRate = amount(validatedText(input.hourlyRate));
  profile.plans = input.plans.map((plan) => {
    if (!plan || typeof plan !== "object") throw new Error("交通手段の形式が正しくありません。");
    const fields = Object.fromEntries(planFields.map((key) => [key, validatedText(plan[key])]));
    fields.fare = amount(fields.fare);
    return fields;
  }).filter((plan) => Object.values(plan).some(Boolean));
  if (profile.plans.some((plan) => !plan.label || plan.fare === "" || Boolean(plan.from) !== Boolean(plan.to))) {
    throw new Error("交通手段のプラン名と往復料金を入力し、出発地と目的地は両方入力するか空欄にしてください。");
  }
  return profile;
}

export function serializeProfile(profile) {
  return JSON.stringify({ version: 1, profile }, null, 2);
}

export function deserializeProfile(json) {
  const data = JSON.parse(json);
  if (data?.version !== 1) throw new Error("このバックアップの形式には対応していません。");
  return validateProfile(data.profile);
}

export function profileReady(profile) {
  return ["recipient", "name", "hourlyRate", "kana", "postalCode", "address", "phone",
    "bank", "branchCode", "branch", "accountNumber"].every((field) => profile[field] !== "");
}
