// ==========================================
// SPARKS: OPTIONAL HEAVY WORK ON OLDER PHONES (Sparks SDK 1.4.3)
// ==========================================
// Two kinds of Sparks work are heavy for the oldest phones we support
// (iPhone 11, 12, 12 mini, SE; 3 to 4 GB Android): call summaries (the live
// topic summaries in a call and the write-up after it) and chat summaries.
// On those phones ("lite" in the SDK) they start OFF and the person can turn
// them on, after a plain note about what it costs. On newer phones ("full")
// they start ON. The choice is saved on this phone (not synced) and can be
// changed in Settings > Sparks AI on this phone.
//
// Turning one off hides nothing: this phone just stops doing that work,
// other phones on the call or in the chat do it, and it still shows theirs.
//
// Pure logic and words only (no React Native), so it is unit tested
// (services/__tests__/sparksFeatures.test.ts).

export type SparksFeatureName = "callSummaries" | "chatSummaries";

export const SPARKS_FEATURES: SparksFeatureName[] = ["callSummaries", "chatSummaries"];

/** What the SDK reports for one feature (SparksFeatureState in @cosquest/sparks-sdk 1.4.3). */
export type FeatureState = {
  feature: SparksFeatureName;
  enabled: boolean;
  defaultEnabled: boolean;
  chosen: boolean;
  strain: "normal" | "heavy";
  available: boolean;
};

/** Where the choice is saved on this phone (utils/prefsStorage). */
export function featurePrefKey(feature: SparksFeatureName) {
  return `sparks.feature.${feature}`;
}

/** A saved choice: "on" or "off". Anything else means the person hasn't chosen. */
export function parseFeatureChoice(raw: string | null | undefined): boolean | undefined {
  if (raw === "on") return true;
  if (raw === "off") return false;
  return undefined;
}

export function featureChoiceValue(enabled: boolean) {
  return enabled ? "on" : "off";
}

/** Saved choices for the SDK's start config: only the features the person chose. */
export function choicesFromPrefs(read: (key: string) => string | null | undefined) {
  const out: Partial<Record<SparksFeatureName, boolean>> = {};
  for (const f of SPARKS_FEATURES) {
    const v = parseFeatureChoice(read(featurePrefKey(f)));
    if (v !== undefined) out[f] = v;
  }
  return out;
}

/** "iPhone" or "phone", for the copy. */
export function phoneWord(platform: string | null | undefined) {
  return platform === "ios" ? "iPhone" : "phone";
}

type Copy = {
  label: string;
  promptTitle: string;
  promptBody: (phone: string) => string;
  noteOn: string;
  noteOnHeavy: string;
  noteOff: string;
  firstUse: string;
};

export const FEATURE_COPY: Record<SparksFeatureName, Copy> = {
  callSummaries: {
    label: "Call summaries",
    promptTitle: "Call summaries on this phone",
    promptBody: (phone) =>
      `Call summaries run on your phone. On this ${phone} they can make it warm and use more battery during long calls. Turn on anyway?`,
    noteOn: "Runs on your phone during calls.",
    noteOnHeavy: "Runs on your phone. Can make it warm in long calls.",
    noteOff: "Off on this phone. You'll still see summaries made by others on the call.",
    firstUse: "Off for now to keep it cool. Others on the call can still make them. You can change this in Settings.",
  },
  chatSummaries: {
    label: "Chat summaries",
    promptTitle: "Chat summaries on this phone",
    promptBody: (phone) =>
      `Chat summaries run on your phone. On this ${phone} they can make it warm and use more battery when chats are busy. Turn on anyway?`,
    noteOn: "Runs on your phone while you're not busy in the game.",
    noteOnHeavy: "Runs on your phone. Can make it warm when chats are busy.",
    noteOff: "Off on this phone. You'll still see summaries made by other members' phones.",
    firstUse: "Off for now to keep it cool. Other members' phones can still make them. You can change this in Settings.",
  },
};

export const PROMPT_YES = "Turn on";
export const PROMPT_NO = "Not now";

/** Turning a feature on needs the person's OK first on a phone where it's heavy. Turning off never asks. */
export function needsConfirm(state: FeatureState, turningOn: boolean) {
  return turningOn && state.strain === "heavy";
}

/**
 * Show the first-use card (in the call's Sparks panel): an older phone where
 * the feature is off only because of the default, and the person hasn't been
 * asked yet. "Not now" saves off, so it isn't shown again.
 */
export function showFirstUse(state: FeatureState | null | undefined) {
  return !!state && state.available && state.strain === "heavy" && !state.enabled && !state.chosen;
}

/** The small line under the switch in Settings. */
export function settingsNote(state: FeatureState) {
  const copy = FEATURE_COPY[state.feature];
  if (!state.enabled) return copy.noteOff;
  return state.strain === "heavy" ? copy.noteOnHeavy : copy.noteOn;
}
