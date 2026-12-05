import assert from "node:assert/strict";
import { test } from "node:test";

import { CAPPED_FIGHT_MAX_FPS, fightFpsConfig, iPhoneMajor, isOlderIPhone } from "../chipClass.ts";

test("reads the generation from an iPhone hardware identifier", () => {
  assert.equal(iPhoneMajor("iPhone12,1"), 12);
  assert.equal(iPhoneMajor("iPhone13,3"), 13);
  assert.equal(iPhoneMajor("iPhone18,2"), 18);
  assert.equal(iPhoneMajor("iPad13,4"), null); // iPad Pro M1
  assert.equal(iPhoneMajor("arm64"), null); // simulator without a model id
  assert.equal(iPhoneMajor(""), null);
  assert.equal(iPhoneMajor(undefined), null);
  assert.equal(iPhoneMajor(null), null);
  assert.equal(iPhoneMajor("iPhone13"), null);
  assert.equal(iPhoneMajor("xiPhone13,3"), null);
});

test("iPhone 12 family (A14) and older are capped, iPhone 13 (A15) and newer are not", () => {
  for (const m of ["iPhone12,1", "iPhone12,3", "iPhone12,5", "iPhone12,8", "iPhone13,1", "iPhone13,2", "iPhone13,3", "iPhone13,4", "iPhone11,8"]) {
    assert.equal(isOlderIPhone(m), true, m);
  }
  for (const m of ["iPhone14,2", "iPhone14,5", "iPhone14,6", "iPhone14,7", "iPhone15,2", "iPhone15,4", "iPhone16,1", "iPhone17,3", "iPhone17,5", "iPhone18,3", "iPad13,4", "arm64", "", undefined]) {
    assert.equal(isOlderIPhone(m), false, String(m));
  }
});

test("the fight is capped at 60 fps on a capped phone, no key elsewhere", () => {
  assert.equal(CAPPED_FIGHT_MAX_FPS, 60);
  assert.deepEqual(fightFpsConfig("iPhone12,1"), { max_fps: 60 });
  assert.deepEqual(fightFpsConfig("iPhone13,3"), { max_fps: 60 });
  assert.deepEqual(fightFpsConfig("iPhone16,1"), {});
  assert.deepEqual(fightFpsConfig(undefined), {});
});

test("heat fix 3: A16 and older iPads are capped, M-series and A17 Pro iPads are not", async () => {
  const { isCappedChip, isOlderIPad } = await import("../chipClass.ts");
  for (const m of ["iPad15,7", "iPad15,8", "iPad13,18", "iPad13,19", "iPad12,1", "iPad12,2", "iPad13,1", "iPad13,2", "iPad14,1", "iPad14,2", "iPad11,6", "iPad8,1", "iPad7,11"]) {
    assert.equal(isOlderIPad(m), true, m);
    assert.equal(isCappedChip(m), true, m);
  }
  for (const m of ["iPad13,4", "iPad13,11", "iPad13,16", "iPad13,17", "iPad14,3", "iPad14,8", "iPad15,3", "iPad16,1", "iPad16,3", "iPhone15,2", "iPad15", "", undefined, null]) {
    assert.equal(isOlderIPad(m), false, String(m));
  }
  assert.equal(isCappedChip("iPhone13,3"), true);
  assert.equal(isCappedChip("iPhone16,1"), false);
  assert.deepEqual(fightFpsConfig("iPad15,7"), { max_fps: 60 });
  assert.deepEqual(fightFpsConfig("iPad16,3"), {});
});
