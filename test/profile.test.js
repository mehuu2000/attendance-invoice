import assert from "node:assert/strict";
import test from "node:test";
import {
  blankPlan, blankProfile, hasPlanInput, profileReady, requiredPlanFields,
  requiredProfileFields, validateProfile,
} from "../public/profile.js";

test("the required registration fields match a profile ready for a basic invoice", () => {
  const values = {
    name: "テスト", kana: "テスト", postalCode: "0000000", phone: "0000000000", address: "テスト住所",
    bank: "テスト銀行", branch: "テスト支店", branchCode: "001", accountNumber: "0000001", hourlyRate: "1500",
  };
  const profile = validateProfile({ ...blankProfile(), ...values });
  assert.deepEqual(new Set(requiredProfileFields), new Set(Object.keys(values)));
  assert.equal(profileReady(profile), true);
  for (const key of requiredProfileFields) {
    assert.equal(profileReady(validateProfile({ ...profile, [key]: "　 " })), false, key);
  }
});

test("transport field requirements follow the same rules as saving a plan", () => {
  const save = (plan) => validateProfile({ ...blankProfile(), plans: [plan] }).plans;
  const empty = { ...blankPlan(), from: "　" };
  assert.equal(hasPlanInput(empty), false);
  assert.deepEqual(save(empty), []);

  const fareOnly = { ...blankPlan(), fare: "0" };
  assert.deepEqual(requiredPlanFields(fareOnly), ["fare"]);
  assert.deepEqual(save(fareOnly), [fareOnly]);
  for (const endpoint of ["from", "to"]) {
    const partial = { ...fareOnly, [endpoint]: "A駅" };
    assert.deepEqual(requiredPlanFields(partial), ["fare", "from", "to"]);
    assert.throws(() => save(partial), /出発地と目的地/);
  }

  const other = { ...blankPlan(), kind: "other" };
  assert.deepEqual(requiredPlanFields(other), ["fare", "description"]);
  assert.throws(() => save(other), /その他/);
  assert.throws(() => save({ ...other, description: "訪問先" }), /往復料金/);
});
