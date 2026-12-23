function readRows(text) {
  const rows = [];
  let row = [];
  let field = "";
  let state = "start";

  function pushField() {
    row.push(field);
    field = "";
    state = "start";
  }

  function pushRow() {
    pushField();
    if (row.some((value) => value.trim() !== "")) rows.push(row);
    row = [];
  }

  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (state === "quoted") {
      if (character !== '"') field += character;
      else if (text[index + 1] === '"') {
        field += '"';
        index++;
      } else state = "closed";
    } else if (character === ",") {
      pushField();
    } else if (character === "\r" || character === "\n") {
      if (character === "\r" && text[index + 1] === "\n") index++;
      pushRow();
    } else if (character === '"' && state === "start") {
      state = "quoted";
    } else if (state === "closed" || character === '"') {
      throw new Error("CSVの引用符を読み取れませんでした。勤怠アプリから再出力してください。");
    } else {
      field += character;
      state = "unquoted";
    }
  }

  if (state === "quoted") throw new Error("CSVの引用符が閉じていません。");
  pushRow();
  return rows;
}

function normalize(value) {
  return value.normalize("NFKC").trim();
}

export function decodeAttendance(bytes) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("shift_jis", { fatal: true }).decode(bytes);
  }
}

export function parseAttendance(text) {
  const [header, ...rows] = readRows(text.replace(/^\uFEFF/, ""));
  const columns = ["氏名", "日付", "勤務（分）", "場所"].map(normalize);
  const normalizedHeader = (header || []).map(normalize);
  const positions = columns.map((name) => normalizedHeader.indexOf(name));
  const startPosition = normalizedHeader.indexOf(normalize("出勤（JST）"));
  if (positions.includes(-1) || columns.some((name) => normalizedHeader.lastIndexOf(name) !== normalizedHeader.indexOf(name))) {
    throw new Error("勤怠CSVの「氏名」「日付」「勤務（分）」「場所」を確認してください。");
  }

  const groups = new Map();
  for (const [index, row] of rows.entries()) {
    const line = index + 2;
    if (row.length !== header.length) throw new Error(`CSVのデータ行 ${line} の列数が一致しません。`);
    const [person, date, minutes, place] = positions.map((position) => normalize(row[position]));
    if (date === "月合計" || date === "合計") continue;
    const day = parseDate(date);
    if (!person || !day || !/^\d+$/.test(minutes) || Number(minutes) > 1440) {
      throw new Error(`CSVのデータ行 ${line} の氏名・日付・勤務分数を確認してください。`);
    }

    const key = JSON.stringify([person, day.slice(0, 7)]);
    if (!groups.has(key)) groups.set(key, { person, month: day.slice(0, 7), days: new Map() });
    const days = groups.get(key).days;
    const attendance = days.get(day) || { day, minutes: 0, office: false, segments: [] };
    const locations = place.split(/[・,/、+]/).map((location) => location.trim()).filter(Boolean);
    const office = locations.includes("オフィス");
    attendance.minutes += Number(minutes);
    attendance.office ||= office;
    attendance.segments.push({
      minutes: Number(minutes),
      office,
      start: normalize(row[startPosition] || ""),
    });
    days.set(day, attendance);
  }

  if (!groups.size) throw new Error("対象となる勤怠行がありません。");
  return Array.from(groups.values(), (group) => ({
    ...group,
    days: Array.from(group.days.values()).sort((left, right) => left.day.localeCompare(right.day))
      .map((attendance) => ({
        day: attendance.day,
        minutes: attendance.minutes,
        office: attendance.office,
        commutingEligible: canClaimTransport(group.month, attendance),
      })),
  }));
}

export function usesDecember2026Rules(month) {
  return month >= "2026-12";
}

export function formatWorkTime(month, { minutes, hours }) {
  if (usesDecember2026Rules(month)) return `${hours.toFixed(2)}時間`;
  return `${Math.floor(minutes / 60)}時間${minutes % 60}分`;
}

function canClaimTransport(month, { day, minutes, segments }) {
  const officeMinutes = segments.filter((segment) => segment.office)
    .reduce((sum, segment) => sum + segment.minutes, 0);
  if (minutes < 240 || officeMinutes === 0) return false;
  if (usesDecember2026Rules(month) || officeMinutes >= 240) return true;

  // Before December 2026, mixed days depended on the order of work segments.
  const worked = segments.filter((segment) => segment.minutes > 0);
  const ordered = worked.map((segment) => ({ ...segment, start: parseStartTime(segment.start) }))
    .sort((left, right) => left.start - right.start);
  if (ordered.some((segment, index) => !Number.isFinite(segment.start) ||
    (index > 0 && segment.start === ordered[index - 1].start && segment.office !== ordered[index - 1].office))) {
    throw new Error(`CSVの ${day} の「出勤（JST）」を確認してください。出社とリモートの順序を判定できません。`);
  }
  let workedMinutes = 0;
  for (const segment of ordered) {
    workedMinutes += segment.minutes;
    if (segment.office && workedMinutes >= 240) return true;
  }
  return false;
}

function parseStartTime(value) {
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value);
  if (!match || !parseDate(match[1]) || Number(match[2]) > 23 || Number(match[3]) > 59 || Number(match[4] || 0) > 59) {
    return NaN;
  }
  return Date.parse(`${match[1]}T${match[2]}:${match[3]}:${match[4] || "00"}+09:00`);
}

export function parseDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + "T00:00:00Z");
  if (!Number.isFinite(date.getTime()) || date.getUTCFullYear() < 1901 || date.getUTCFullYear() > 9998) return null;
  return date.toISOString().slice(0, 10) === value ? value : null;
}

export function calculateInvoice(group, hourlyRate, fare, aiUsage = 0) {
  const minutes = group.days.reduce((sum, day) => sum + day.minutes, 0);
  const commutingDays = group.days.filter((day) => day.commutingEligible).length;
  const decemberRules = usesDecember2026Rules(group.month);
  // Truncate only the invoice quantity. Round the monthly fee once, from the original minutes.
  const hours = decemberRules ? Math.floor(minutes * 100 / 60) / 100 : minutes / 60;
  const monthlyFee = minutes * hourlyRate / 60;
  const labor = decemberRules ? Math.ceil(monthlyFee) : monthlyFee;
  const transport = fare * commutingDays;
  const tax = labor * 0.1;
  const aiLabel = minutes >= 65 * 60 ? "全額補助" : minutes >= 33 * 60 ? "基本 or 半額補助" : "";
  let aiReimbursement = 0;
  if (aiUsage > 0 && aiLabel) {
    aiReimbursement = minutes >= 65 * 60 ? Math.min(aiUsage, 30000) :
      Math.max(3600, Math.min(Math.floor(aiUsage / 2), 15000));
  }
  const total = labor + transport + aiReimbursement;
  return { minutes, hours, commutingDays, labor, transport, tax, aiLabel, aiReimbursement, net: total - tax, total };
}
