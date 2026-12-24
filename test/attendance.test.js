import assert from "node:assert/strict";
import test from "node:test";
import { calculateInvoice, formatWorkTime, parseAttendance } from "../public/attendance.js";
import { blankProfile, deserializeProfile, serializeProfile } from "../public/profile.js";

const header = "\uFEFF氏名,日付,勤務（分）,場所,確認事項\r\n";
const timedHeader = "\uFEFF氏名,日付,勤務（分）,場所,出勤（JST）\r\n";

test("counts only office days at or above 240 minutes, including mixed days", () => {
  const [group] = parseAttendance(header + [
    '試験用,2026-11-01,240,オフィス,"備考, 続き"',
    "試験用,2026-11-02,239,オフィス,",
    "試験用,2026-11-03,241,オフィス・リモート,",
    "試験用,2026-11-04,480,リモート,",
    "試験用,月合計,1200,,",
  ].join("\r\n"));
  assert.equal(group.month, "2026-11");
  assert.equal(group.days.length, 4);
  assert.deepEqual(calculateInvoice(group, 1500, 580), {
    minutes: 1200, hours: 20, commutingDays: 2, labor: 30000, transport: 1160,
    tax: 3000, aiLabel: "", aiReimbursement: 0, net: 28160, total: 31160,
  });
});

test("combines same-day work segments before checking commuting eligibility", () => {
  const rows = [
    "試験用,2026-11-13,70,リモート,2026-11-13 10:00",
    "試験用,2026-11-13,240,オフィス,2026-11-13 16:29",
    "試験用,2026-11-14,120,オフィス,2026-11-14 09:00",
    "試験用,2026-11-14,120,リモート,2026-11-14 13:00",
    "試験用,2026-11-15,119,オフィス,2026-11-15 09:00",
    "試験用,2026-11-15,120,リモート,2026-11-15 13:00",
    "試験用,2026-11-16,120,オフィス,",
    "試験用,2026-11-16,120,オフィス,",
    "試験用,2026-11-17,240,リモート,",
    "試験用,2026-11-17,60,リモート,",
    "試験用,月合計,1329,,",
  ];
  for (const entries of [rows, rows.toReversed()]) {
    const [group] = parseAttendance(timedHeader + entries.join("\r\n"));
    assert.deepEqual(group.days, [
      { day: "2026-11-13", minutes: 310, office: true, commutingEligible: true },
      { day: "2026-11-14", minutes: 240, office: true, commutingEligible: false },
      { day: "2026-11-15", minutes: 239, office: true, commutingEligible: false },
      { day: "2026-11-16", minutes: 240, office: true, commutingEligible: true },
      { day: "2026-11-17", minutes: 300, office: false, commutingEligible: false },
    ]);
    const summary = calculateInvoice(group, 1500, 580);
    assert.equal(summary.minutes, 1329);
    assert.equal(summary.commutingDays, 2);
    assert.equal(summary.transport, 1160);
    assert.equal(summary.hours, 22.15);
    assert.equal(summary.labor, 33225);
  }
});

test("combines segments only within the same person and month", () => {
  const groups = parseAttendance(timedHeader + [
    "試験用A,2026-11-13,70,リモート,2026-11-13 08:00",
    "試験用B,2026-11-13,180,リモート,2026-11-13 08:00",
    "試験用A,2026-12-13,60,リモート,",
    "試験用A,2026-11-13,240,オフィス,",
    "試験用B,2026-11-13,120,オフィス,2026-11-13 13:00",
    "試験用A,2026-12-13,30,リモート,",
  ].join("\n"));
  assert.deepEqual(groups, [
    { person: "試験用A", month: "2026-11", days: [{ day: "2026-11-13", minutes: 310, office: true, commutingEligible: true }] },
    { person: "試験用B", month: "2026-11", days: [{ day: "2026-11-13", minutes: 300, office: true, commutingEligible: true }] },
    { person: "試験用A", month: "2026-12", days: [{ day: "2026-12-13", minutes: 90, office: false, commutingEligible: false }] },
  ]);
});

test("through November 2026 commuting depends on the time worked by the end of an office segment", () => {
  const cases = [
    { segments: [["08:00", 120, "リモート"], ["12:00", 120, "オフィス"]], eligible: true },
    { segments: [["08:00", 120, "オフィス"], ["12:00", 120, "リモート"]], eligible: false },
    { segments: [["08:00", 1, "リモート"], ["12:00", 239, "オフィス"]], eligible: true },
    { segments: [["08:00", 239, "オフィス"], ["13:00", 1, "リモート"]], eligible: false },
    { segments: [["08:00", 120, "リモート"], ["12:00", 119, "オフィス"]], eligible: false },
    { segments: [["08:00", 240, "オフィス"], ["14:00", 120, "リモート"]], eligible: true },
    { segments: [["07:00", 60, "リモート"], ["09:00", 240, "オフィス"], ["16:00", 90, "リモート"]], eligible: true },
    { segments: [["08:00", 120, "オフィス"], ["11:00", 120, "リモート"], ["14:00", 1, "オフィス"]], eligible: true },
    { segments: [["08:00", 120, "オフィス"], ["11:00", 120, "リモート"], ["14:00", 0, "オフィス"]], eligible: false },
    { segments: [["08:00", 120, "オフィス"], ["11:00", 120, "リモート"], ["14:00", 120, "オフィス"]], eligible: true },
    { segments: [["08:00", 240, "リモート"], ["14:00", 0, "オフィス"]], eligible: false },
  ];
  for (const { segments, eligible } of cases) {
    const rows = segments.map(([time, minutes, place]) => `試験用,2026-11-13,${minutes},${place},2026-11-13 ${time}`);
    for (const entries of [rows, rows.toReversed()]) {
      const [group] = parseAttendance(timedHeader + entries.join("\n"));
      const summary = calculateInvoice(group, 1500, 580);
      assert.equal(summary.commutingDays, eligible ? 1 : 0, JSON.stringify(segments));
      assert.equal(summary.minutes, segments.reduce((sum, [, minutes]) => sum + minutes, 0));
    }
  }
});

test("requires valid chronological data only when remote and office order affects November transport", () => {
  for (const start of ["", "不明", "2026-11-31 10:00", "2026-11-13 24:00", "2026-11-13 10:60", "2026-11-13 10:00:60", "2026-11-13 13:00"]) {
    assert.throws(() => parseAttendance(timedHeader + [
      `試験用,2026-11-13,120,リモート,${start}`,
      "試験用,2026-11-13,120,オフィス,2026-11-13 13:00",
    ].join("\n")), /出勤（JST）/);
  }
  assert.throws(() => parseAttendance(header + [
    "試験用,2026-11-13,120,リモート,",
    "試験用,2026-11-13,120,オフィス,",
  ].join("\n")), /出勤（JST）/);
  const [group] = parseAttendance(header + [
    "試験用,2026-11-13,120,リモート,",
    "試験用,2026-11-13,240,オフィス,",
  ].join("\n"));
  assert.equal(calculateInvoice(group, 1500, 580).commutingDays, 1);
});

test("switches transport rules by work month, even within the same CSV", () => {
  const [november, december] = parseAttendance(timedHeader + [
    "試験用,2026-11-30,120,オフィス,2026-11-30 09:00",
    "試験用,2026-11-30,120,リモート,2026-11-30 13:00",
    "試験用,2026-12-01,120,オフィス,2026-12-01 09:00",
    "試験用,2026-12-01,120,リモート,2026-12-01 13:00",
    "試験用,2026-12-02,120,リモート,2026-12-02 09:00",
    "試験用,2026-12-02,120,オフィス,2026-12-02 13:00",
  ].join("\n"));
  assert.equal(calculateInvoice(november, 1500, 580).transport, 0);
  assert.equal(calculateInvoice(december, 1500, 580).transport, 1160);
});

test("from December 2026 one fare requires positive office work and 240 daily minutes, without timestamps", () => {
  const rows = [
    "試験用,2027-01-01,239,リモート,",
    "試験用,2027-01-01,1,オフィス,",
    "試験用,2027-01-02,120,オフィス,",
    "試験用,2027-01-02,119,リモート,",
    "試験用,2027-01-03,240,リモート,",
    "試験用,2027-01-03,0,オフィス,",
    "試験用,2027-01-04,480,リモート,",
    "試験用,2027-01-05,240,オフィス,",
    "試験用,2027-01-06,100,オフィス,",
    "試験用,2027-01-06,100,リモート,",
    "試験用,2027-01-06,100,オフィス,",
  ];
  for (const entries of [rows, rows.toReversed()]) {
    const [group] = parseAttendance(header + entries.join("\n"));
    assert.deepEqual(group.days.map((day) => day.commutingEligible), [true, false, false, false, true, true]);
    assert.equal(calculateInvoice(group, 1500, 580).transport, 1740);
  }
});

test("truncates monthly hours to hundredths from December, but bills the original minutes", () => {
  const month = "2026-12";
  for (const [minutes, label, labor] of [
    [0, "0.00", 0], [1, "0.01", 25], [59, "0.98", 1475], [69, "1.15", 1725],
    [3914, "65.23", 97850], [3916, "65.26", 97900], [3930, "65.50", 98250], [3960, "66.00", 99000],
  ]) {
    const invoice = calculateInvoice({ month, days: [{ minutes }] }, 1500, 0);
    assert.equal(invoice.hours, Number(label));
    assert.equal(formatWorkTime(month, invoice), label + "時間");
    assert.equal(invoice.labor, labor);
  }
});

test("Excel can recover every minute of a 31-day month from the displayed hours", () => {
  const group = { month: "2026-12", days: [{ minutes: 0 }] };
  for (let minutes = 0; minutes <= 31 * 24 * 60; minutes++) {
    group.days[0].minutes = minutes;
    const { hours, labor } = calculateInvoice(group, 1100, 0);
    const billedMinutes = Math.round(hours * 60);
    assert.equal(billedMinutes, minutes);
    assert.equal(Math.ceil(billedMinutes * 1100 / 60), labor);
  }
});

test("rounds fractional yen up only once after combining all work in the month", () => {
  const days = [{ minutes: 1 }, { minutes: 1 }, { minutes: 1 }];
  const invoice = calculateInvoice({ month: "2027-01", days }, 1000, 0);
  assert.equal(invoice.hours, 0.05);
  assert.equal(invoice.labor, 50);
  const fractional = calculateInvoice({ month: "2026-12", days: [
    { minutes: 3900, commutingEligible: true }, { minutes: 16 },
  ] }, 1100, 580, 5000);
  assert.equal(fractional.hours, 65.26);
  assert.equal(fractional.labor, 71794);
  assert.equal(fractional.tax, 71794 * 0.1);
  assert.equal(fractional.total, 71794 + 580 + 5000);
  assert.equal(fractional.net, fractional.total - fractional.tax);
});

test("keeps November hours and fractional yen unchanged on reissue", () => {
  const month = "2026-11";
  const invoice = calculateInvoice({ month, days: [{ minutes: 3916 }] }, 1100, 0);
  assert.equal(formatWorkTime(month, invoice), "65時間16分");
  assert.equal(invoice.hours, 3916 / 60);
  assert.equal(invoice.labor, 3916 * 1100 / 60);
});

test("rejects invalid dates and invalid minutes in additional same-day rows", () => {
  assert.throws(() => parseAttendance(header + "試験用,2026-11-31,240,オフィス,"), /日付/);
  for (const minutes of ["-1", "240.5", "1441", "不明"]) {
    assert.throws(() => parseAttendance(header + [
      "試験用,2026-11-13,70,リモート,",
      `試験用,2026-11-13,${minutes},オフィス,`,
    ].join("\n")), /勤務分数/);
  }
});

test("a backup preserves leading zeros and treats markup as plain text", () => {
  const profile = { ...blankProfile(), name: "<試験>", branchCode: "001", accountNumber: "0000042" };
  assert.deepEqual(deserializeProfile(serializeProfile(profile)), profile);
  assert.throws(() => deserializeProfile('{"version":4}'), /対応/);
});

test("bills the exact monthly minutes without rounding work time", () => {
  for (const [minutes, labor] of [
    [0, 0], [1, 25], [14, 350], [15, 375], [16, 400], [19, 475],
    [29, 725], [30, 750], [31, 775], [44, 1100], [45, 1125],
    [46, 1150], [59, 1475], [60, 1500], [3900, 97500], [3914, 97850],
  ]) {
    const summary = calculateInvoice({ days: [{ minutes }] }, 1500, 0);
    assert.equal(summary.minutes, minutes);
    assert.ok(Math.abs(summary.hours * 60 - minutes) < 1e-9);
    assert.equal(summary.labor, labor);
    assert.equal(summary.total, summary.labor);
  }
  const monthly = calculateInvoice({ days: [{ minutes: 1 }, { minutes: 1 }] }, 1500, 0);
  assert.equal(monthly.minutes, 2);
  assert.equal(monthly.hours, 1 / 30);
  assert.equal(monthly.labor, 50);
});

test("keeps 239 office minutes below the four-hour transport threshold", () => {
  const [group] = parseAttendance(header + "試験用,2026-11-13,239,オフィス,");
  const summary = calculateInvoice(group, 1500, 580);
  assert.equal(summary.hours, 239 / 60);
  assert.equal(summary.labor, 5975);
  assert.equal(summary.commutingDays, 0);
  assert.equal(summary.transport, 0);
});

test("calculates AI subsidies at each work-time boundary and applies both caps", () => {
  const invoice = (minutes, usage) => calculateInvoice({ days: [{ minutes }] }, 1500, 0, usage);
  assert.equal(invoice(1979, 20000).aiLabel, "");
  assert.equal(invoice(1979, 20000).aiReimbursement, 0);
  assert.equal(invoice(1980, 3000).hours, 33);
  assert.equal(invoice(1980, 3000).aiReimbursement, 3600);
  assert.equal(invoice(1981, 20001).aiLabel, "基本 or 半額補助");
  assert.equal(invoice(1981, 20001).aiReimbursement, 10000);
  assert.equal(invoice(3885, 35000).aiReimbursement, 15000);
  assert.equal(invoice(3886, 25000).aiLabel, "基本 or 半額補助");
  assert.equal(invoice(3886, 25000).aiReimbursement, 12500);
  assert.equal(invoice(3899, 25000).hours, 3899 / 60);
  assert.equal(invoice(3899, 25000).aiLabel, "基本 or 半額補助");
  assert.equal(invoice(3899, 25000).aiReimbursement, 12500);
  assert.equal(invoice(3899, 45000).aiReimbursement, 15000);
  assert.equal(invoice(3900, 25000).aiLabel, "全額補助");
  assert.equal(invoice(3900, 25000).aiReimbursement, 25000);
  assert.equal(invoice(3900, 45000).aiReimbursement, 30000);
  assert.equal(invoice(3900, 45000).total - invoice(3900, 0).total, 30000);
});

test("upgrades version 2 profiles that do not have AI settings or proof images", () => {
  const { aiPlan, transportProofs, ...profile } = blankProfile();
  const restored = deserializeProfile(JSON.stringify({ version: 2, profile }));
  assert.equal(restored.aiPlan, "");
  assert.deepEqual(restored.transportProofs, []);
});

test("restores older backups with commute and custom routes", () => {
  const profile = {
    ...blankProfile(),
    recipient: "旧請求先",
    plans: [
      { label: "自宅↔︎会社", from: "A駅", to: "B駅", method: "電車", fare: "580" },
      { label: "イベント会場", from: "", to: "", method: "", fare: "0" },
    ],
  };
  const restored = deserializeProfile(JSON.stringify({ version: 1, profile }));
  assert.deepEqual(restored, {
    ...blankProfile(),
    plans: [
      { kind: "commute", description: "", from: "A駅", to: "B駅", fare: "580" },
      { kind: "other", description: "イベント会場", from: "", to: "", fare: "0" },
    ],
  });
  assert.deepEqual(deserializeProfile(serializeProfile(restored)), restored);
});
