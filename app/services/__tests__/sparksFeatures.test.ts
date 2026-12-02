// Optional heavy Sparks work on older phones (services/sparksFeatures.ts, Sparks SDK 1.4.3).
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  FEATURE_COPY,
  PROMPT_NO,
  PROMPT_YES,
  SPARKS_FEATURES,
  choicesFromPrefs,
  featureChoiceValue,
  featurePrefKey,
  needsConfirm,
  parseFeatureChoice,
  phoneWord,
  settingsNote,
  showFirstUse,
  type FeatureState,
} from "../sparksFeatures.ts";

const lite = (over: Partial<FeatureState> = {}): FeatureState => ({
  feature: "callSummaries", enabled: false, defaultEnabled: false, chosen: false, strain: "heavy", available: true, ...over,
});
const full = (over: Partial<FeatureState> = {}): FeatureState => ({
  feature: "callSummaries", enabled: true, defaultEnabled: true, chosen: false, strain: "normal", available: true, ...over,
});

describe("Sparks optional features", () => {
  it("saves the choice per feature on this phone, as on/off", () => {
    assert.equal(featurePrefKey("callSummaries"), "sparks.feature.callSummaries");
    assert.equal(featureChoiceValue(true), "on");
    assert.equal(parseFeatureChoice("off"), false);
    assert.equal(parseFeatureChoice(null), undefined);
    assert.equal(parseFeatureChoice("yes"), undefined);
  });
  it("passes only what the person chose to the SDK (the rest keep the tier default)", () => {
    const prefs: Record<string, string> = { "sparks.feature.callSummaries": "on" };
    assert.deepEqual(choicesFromPrefs((k) => prefs[k] ?? null), { callSummaries: true });
    assert.deepEqual(choicesFromPrefs(() => null), {});
  });
  it("asks before turning on a heavy feature, never before turning off, never on newer phones", () => {
    assert.equal(needsConfirm(lite(), true), true);
    assert.equal(needsConfirm(lite({ enabled: true, chosen: true }), false), false);
    assert.equal(needsConfirm(full(), true), false);
  });
  it("shows the first-use card only on an older phone that hasn't been asked", () => {
    assert.equal(showFirstUse(lite()), true);
    assert.equal(showFirstUse(lite({ chosen: true })), false, "after Not now (saved off) it isn't shown again");
    assert.equal(showFirstUse(lite({ enabled: true, chosen: true })), false);
    assert.equal(showFirstUse(full()), false);
    assert.equal(showFirstUse(lite({ available: false })), false, "a phone without the AI has nothing to turn on");
    assert.equal(showFirstUse(null), false);
  });
  it("Settings says plainly what each state means", () => {
    assert.match(settingsNote(lite()), /^Off on this phone\. You'll still see summaries made by others on the call\.$/);
    assert.match(settingsNote(lite({ enabled: true, chosen: true })), /warm/);
    assert.doesNotMatch(settingsNote(full()), /warm/);
  });
  it("the prompt says it runs on the phone and what it costs, naming the phone", () => {
    const body = FEATURE_COPY.callSummaries.promptBody(phoneWord("ios"));
    assert.equal(body, "Call summaries run on your phone. On this iPhone they can make it warm and use more battery during long calls. Turn on anyway?");
    assert.match(FEATURE_COPY.chatSummaries.promptBody(phoneWord("android")), /On this phone they can make it warm/);
    assert.equal(PROMPT_YES, "Turn on");
    assert.equal(PROMPT_NO, "Not now");
  });
  it("the first-use card says where to change it later", () => {
    for (const f of ["callSummaries", "chatSummaries"] as const) assert.match(FEATURE_COPY[f].firstUse, /Settings/);
  });
  it("copy rules: short, no dashes as punctuation, no jargon", () => {
    const texts: string[] = [PROMPT_YES, PROMPT_NO];
    for (const f of SPARKS_FEATURES) {
      const c = FEATURE_COPY[f];
      texts.push(c.label, c.promptTitle, c.promptBody("iPhone"), c.promptBody("phone"), c.noteOn, c.noteOnHeavy, c.noteOff, c.firstUse);
    }
    for (const t of texts) {
      assert.doesNotMatch(t, /[—–]| - /, `no dashes: ${t}`);
      assert.doesNotMatch(t, /\b(tier|lite|KV|model|tokens?|inference|LLM|GPU|engine|chip)\b/i, `no jargon: ${t}`);
      assert.ok(t.length <= 140, `short: ${t}`);
    }
  });
});
