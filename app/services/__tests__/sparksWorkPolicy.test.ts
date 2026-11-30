// When this phone does Sparks work for others (services/sparksWorkPolicy.ts, heat fix 30 Nov 2026).
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { autoDownloadAllowed, callRestingLine, sparksWorkState } from "../sparksWorkPolicy.ts";

const cool = { charging: true, lowPowerMode: false, thermal: "nominal" };

describe("Sparks work policy", () => {
  it("takes no jobs for others on battery with the app open on the home screen", () => {
    const d = sparksWorkState({ appActive: true, inCall: false, power: { ...cool, charging: false } });
    assert.deepEqual(d, { state: "background", reason: "on-battery" });
  });
  it("takes jobs on the charger while cool", () => {
    assert.equal(sparksWorkState({ appActive: true, inCall: false, power: cool }).state, "idle");
  });
  it("stops on the charger once the phone is warm or in Low Power Mode", () => {
    for (const thermal of ["fair", "serious", "critical"]) {
      assert.equal(sparksWorkState({ appActive: true, inCall: false, power: { ...cool, thermal } }).reason, "warm");
    }
    assert.equal(sparksWorkState({ appActive: true, inCall: false, power: { ...cool, lowPowerMode: true } }).reason, "low-power");
  });
  it("keeps live call work on a call, even on battery (the SDK steps it down when warm)", () => {
    assert.deepEqual(sparksWorkState({ appActive: true, inCall: true, power: { ...cool, charging: false } }), { state: "idle", reason: "in-call" });
  });
  it("nothing in the background", () => {
    assert.equal(sparksWorkState({ appActive: false, inCall: true, power: cool }).state, "background");
  });
  it("unknown power keeps the old behaviour", () => {
    assert.equal(sparksWorkState({ appActive: true, inCall: false, power: null }).state, "idle");
    assert.equal(autoDownloadAllowed(null), true);
  });
  it("downloads the model by itself only on the charger", () => {
    assert.equal(autoDownloadAllowed(cool), true);
    assert.equal(autoDownloadAllowed({ ...cool, charging: false }), false);
    assert.equal(autoDownloadAllowed({ ...cool, lowPowerMode: true }), false);
  });
});

describe("call panel line while topics rest", () => {
  it("says why topics stopped and that captions carry on", () => {
    assert.match(callRestingLine("memory") ?? "", /memory/);
    assert.match(callRestingLine("thermal") ?? "", /cools/);
    assert.match(callRestingLine("low_power_mode") ?? "", /Low Power/);
    for (const r of ["memory", "thermal", "low_power_mode", "low_battery"]) assert.match(callRestingLine(r) ?? "", /Captions stay on/);
  });
  it("nothing while live or for reasons a call screen never has", () => {
    assert.equal(callRestingLine(null), null);
    assert.equal(callRestingLine(undefined), null);
    assert.equal(callRestingLine("game_state"), null);
    assert.equal(callRestingLine("app_background"), null);
  });
});
