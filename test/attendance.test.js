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
    tax: 3000, net: 28160, total: 31160,
  });
});

test("rejects duplicate dates and invalid calendar dates", () => {
  const entry = "試験用,2026-11-01,240,オフィス,";
  assert.throws(() => parseAttendance(header + entry + "\n" + entry), /複数/);
  assert.throws(() => parseAttendance(header + "試験用,2026-11-31,240,オフィス,"), /日付/);
});

test("a backup preserves leading zeros and treats markup as plain text", () => {
  const profile = { ...blankProfile(), name: "<試験>", branchCode: "001", accountNumber: "0000042" };
  assert.deepEqual(deserializeProfile(serializeProfile(profile)), profile);
  assert.throws(() => deserializeProfile('{"version":3}'), /対応/);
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
