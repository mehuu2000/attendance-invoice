import assert from "node:assert/strict";
import test from "node:test";
import { calculateInvoice, parseAttendance } from "../public/attendance.js";
import { blankProfile, deserializeProfile, serializeProfile } from "../public/profile.js";

const header = "\uFEFF氏名,日付,勤務（分）,場所,確認事項\r\n";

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
    "試験用,2026-11-13,70,リモート,",
    "試験用,2026-11-13,240,オフィス,",
    "試験用,2026-11-14,120,オフィス,",
    "試験用,2026-11-14,120,リモート,",
    "試験用,2026-11-15,119,オフィス,",
    "試験用,2026-11-15,120,リモート,",
    "試験用,2026-11-16,120,オフィス,",
    "試験用,2026-11-16,120,オフィス,",
    "試験用,2026-11-17,240,リモート,",
    "試験用,2026-11-17,60,リモート,",
    "試験用,月合計,1329,,",
  ];
  for (const entries of [rows, rows.toReversed()]) {
    const [group] = parseAttendance(header + entries.join("\r\n"));
    assert.deepEqual(group.days, [
      { day: "2026-11-13", minutes: 310, office: true },
      { day: "2026-11-14", minutes: 240, office: true },
      { day: "2026-11-15", minutes: 239, office: true },
      { day: "2026-11-16", minutes: 240, office: true },
      { day: "2026-11-17", minutes: 300, office: false },
    ]);
    const summary = calculateInvoice(group, 1500, 580);
    assert.equal(summary.minutes, 1329);
    assert.equal(summary.commutingDays, 3);
    assert.equal(summary.transport, 1740);
    assert.equal(summary.labor, 33225);
  }
});

test("combines segments only within the same person and month", () => {
  const groups = parseAttendance(header + [
    "試験用A,2026-11-13,70,リモート,",
    "試験用B,2026-11-13,180,リモート,",
    "試験用A,2026-12-13,60,リモート,",
    "試験用A,2026-11-13,240,オフィス,",
    "試験用B,2026-11-13,120,オフィス,",
    "試験用A,2026-12-13,30,リモート,",
  ].join("\n"));
  assert.deepEqual(groups, [
    { person: "試験用A", month: "2026-11", days: [{ day: "2026-11-13", minutes: 310, office: true }] },
    { person: "試験用B", month: "2026-11", days: [{ day: "2026-11-13", minutes: 300, office: true }] },
    { person: "試験用A", month: "2026-12", days: [{ day: "2026-12-13", minutes: 90, office: false }] },
  ]);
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

test("calculates AI subsidies at each work-time boundary and applies both caps", () => {
  const invoice = (minutes, usage) => calculateInvoice({ days: [{ minutes }] }, 1500, 0, usage);
  assert.equal(invoice(1979, 20000).aiLabel, "");
  assert.equal(invoice(1979, 20000).aiReimbursement, 0);
  assert.equal(invoice(1980, 3000).aiReimbursement, 3600);
  assert.equal(invoice(1980, 20001).aiReimbursement, 10000);
  assert.equal(invoice(3899, 35000).aiReimbursement, 15000);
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
