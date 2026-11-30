// When this phone does Sparks work for other people (heat fix, 30 Nov 2026).
//
// Once the model is on a phone, the SDK tells the backend the phone is free
// whenever the app is open, and the backend then leases it other people's
// jobs (sorting and detecting topics in group, community and faction chats,
// summaries, role pings, call write-ups): up to 3 minutes of model time an
// hour for chats plus 10 for calls on battery (SDK BUDGET_MS), stopping only
// once iOS calls the phone "serious"ly hot. Testers on iPhone 11 and 12 Pro
// (A13/A14) felt that as a hot phone with the app just open on the home
// screen, without ever opening Sparks.
//
// The rule now: background work for others only while the phone is on the
// charger, cool (thermal nominal) and not in Low Power Mode. A call this
// phone is on keeps its live call work (the SDK steps that down itself when
// the phone warms). Unknown power state (an older SDK native build, Android
// without the gates) keeps the old behaviour.
//
// Pure (no react-native) so node tests it: services/__tests__/sparksWorkPolicy.test.ts.

/** The SDK's GameState values this policy picks between. */
export type SparksWorkState = "idle" | "background";

export type SparksPower = {
  charging: boolean;
  lowPowerMode: boolean;
  /** nominal | fair | serious | critical */
  thermal: string;
};

export type SparksWorkInput = {
  /** AppState is "active". */
  appActive: boolean;
  /** A CosQuest call is ringing, live or minimized on this phone. */
  inCall: boolean;
  /** The SDK native's gates, or null when they could not be read. */
  power: SparksPower | null;
};

export type SparksWorkDecision = { state: SparksWorkState; reason: string };

/**
 * "idle" lets the SDK take jobs; "background" pauses background jobs (the
 * heartbeat then says unavailable, so the backend stops offering) and the
 * live call's model work.
 */
export function sparksWorkState(input: SparksWorkInput): SparksWorkDecision {
  if (!input.appActive) return { state: "background", reason: "app-background" };
  if (input.inCall) return { state: "idle", reason: "in-call" };
  const p = input.power;
  if (!p) return { state: "idle", reason: "power-unknown" };
  if (!p.charging) return { state: "background", reason: "on-battery" };
  if (p.lowPowerMode) return { state: "background", reason: "low-power" };
  if (p.thermal !== "nominal") return { state: "background", reason: "warm" };
  return { state: "idle", reason: "charging-cool" };
}

/**
 * May the model (about 1 GB on the full tier, hashed as it streams) download
 * by itself? Only on the charger; the "Set up Sparks" card and the Sparks
 * settings screen still download it the moment the person asks.
 */
export function autoDownloadAllowed(power: SparksPower | null): boolean {
  if (!power) return true;
  return power.charging && !power.lowPowerMode;
}

/**
 * What the call's Sparks panel says while the SDK has stopped the call's topic
 * work (its scheduler pausedReason). Build 35's memory guard stopped topics
 * without a word, so a tester saw Sparks "stop" with no reason; the captions
 * carry on either way. Null: nothing to say (live, or a reason that cannot
 * happen on a call screen).
 */
export function callRestingLine(pausedReason: string | null | undefined): string | null {
  switch (pausedReason) {
    case "memory":
      return "Topics paused to free up memory. Captions stay on.";
    case "thermal":
      return "Topics paused while your phone cools down. Captions stay on.";
    case "low_power_mode":
      return "Topics paused in Low Power Mode. Captions stay on.";
    case "low_battery":
      return "Topics paused, battery is low. Captions stay on.";
    default:
      return null;
  }
}
