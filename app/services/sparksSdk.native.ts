// ==========================================
// SPARKS SDK (Subomi's on-phone AI) - PHONES ONLY
// ==========================================
// The website uses services/sparksSdk.ts instead (it can't run the SDK).
// OFF unless EXPO_PUBLIC_SPARKS_ENGINE=module (and the backend has SPARKS_ENGINE=module).
//
// What it does on a phone:
//  - starts the SDK once per login, over our existing socket ("sparks" channel),
//    and wipes it on logout (Subomi: sdk.wipe(); the model files stay)
//  - feeds it each open chat's members and messages (it does AI work for the group)
//  - downloads the model by itself after login, Wi-Fi only and on the charger
//    (about 1 GB full, 336 MB lite); the "Sparks AI on this phone" screen shows
//    progress; the model is loaded lazily, on the first job that needs it
//  - works for other people (their chats' topics, call write-ups) only on the
//    charger and cool, or on this phone's own call (services/sparksWorkPolicy.ts)
// Sparks themselves are still shown by our own screens, from our backend.
import { AppState } from "react-native";

import NativeSparks from "@cosquest/sparks-sdk/src/NativeSparks";

import { getSocket } from "@/services/socket";
import {
  SPARKS_FEATURES,
  choicesFromPrefs,
  featureChoiceValue,
  featurePrefKey,
  type FeatureState,
  type SparksFeatureName,
} from "@/services/sparksFeatures";
import { getPref, setPref } from "@/utils/prefsStorage";
import { autoDownloadAllowed, type SparksPower, sparksWorkState } from "@/services/sparksWorkPolicy";
import { store } from "@/store/store";

import type {
  BackendToSdk,
  ChatMember as SparksMember,
  ChatMessage as SparksMessage,
  DeviceCapabilities,
  ModelStatus,
  SparksSdk,
} from "@cosquest/sparks-sdk";

export type { ModelStatus, DeviceCapabilities };

// "module" (the backend's name for it) or "qlm": on. Anything else: off.
const ENABLED = ["module", "qlm"].includes(String(process.env.EXPO_PUBLIC_SPARKS_ENGINE || ""));

// Our backend (it redirects /v1/model to the model list Subomi publishes, so
// moving the model to our own domain later needs no app update).
// Task 059: from the build's env only (no Render fallback in the code).
const API = (process.env.EXPO_PUBLIC_API_URL || "").replace(/\/$/, "");

// The model list, through our backend (override with EXPO_PUBLIC_SPARKS_MODEL_MANIFEST).
export const SPARKS_MODEL_MANIFEST = process.env.EXPO_PUBLIC_SPARKS_MODEL_MANIFEST || `${API}/v1/model`;

let sdk: SparksSdk | null = null;
let sdkUserId: string | null = null;
let starting: Promise<SparksSdk | null> | null = null;
let listeningOn: unknown = null;
const early: BackendToSdk[] = [];
const fedMembers = new Set<string>();

export function sparksEnabled() {
  return ENABLED;
}

export function getSparksSdk() {
  return sdk;
}

// A new session id for every login (Subomi): it opens a clean local store.
// Each login gets a new token, so the id is derived from it.
function sessionIdFor(userId: string, token: string | null | undefined) {
  let hash = 2166136261;
  for (const char of `${userId}:${token || ""}`) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return `s_${userId.slice(-6)}_${hash.toString(36)}`;
}

// LOGOUT: when the login token goes away, wipe this user's Sparks data and
// device key from the phone (the model files stay, so no second download).
// A different token (a new login) closes the old session first.
let watching = false;
let lastToken: string | null = null;
function watchLogin() {
  if (watching) return;
  watching = true;
  lastToken = (store.getState() as any).auth?.token || null;
  store.subscribe(() => {
    const token = (store.getState() as any).auth?.token || null;
    if (token === lastToken) return;
    const previous = lastToken;
    lastToken = token;
    if (previous && !token) stopSparks({ wipe: true }).catch(() => {});
    else if (previous && token) stopSparks({ wipe: false }).catch(() => {});
  });
}

// A call is on screen (ringing, live or minimized).
function inCall() {
  return Boolean((store.getState() as any).call?.active);
}

// Runs `then` once no call is active any more.
function afterCall(then: () => void) {
  const unsubscribe = store.subscribe(() => {
    if (inCall()) return;
    unsubscribe();
    then();
  });
}

// ---------------------------------------------------------------------
// When this phone works for others (heat fix, 30 Nov 2026)
// ---------------------------------------------------------------------
// The SDK native's own gates (charging, Low Power Mode, thermal), read once
// and then followed through its onGates event (it starts observing when the
// SDK starts). Null until read, or when this native build lacks them: the
// policy then keeps the old behaviour.
let power: SparksPower | null = null;
let policyWatched = false;
let lastWorkState: string | null = null;
const chargingWaiters: (() => void)[] = [];

function toPower(g: { charging?: unknown; lowPowerMode?: unknown; thermal?: unknown } | null | undefined): SparksPower | null {
  if (!g || typeof g.charging !== "boolean") return null;
  return { charging: g.charging, lowPowerMode: g.lowPowerMode === true, thermal: typeof g.thermal === "string" ? g.thermal : "nominal" };
}

function applyWorkPolicy() {
  const d = sparksWorkState({ appActive: AppState.currentState === "active", inCall: inCall(), power });
  if (sdk && lastWorkState !== d.state) {
    lastWorkState = d.state;
    if (__DEV__) console.log(`[sparks] work for others: ${d.state} (${d.reason})`);
    sdk.setGameState(d.state);
  }
  if (autoDownloadAllowed(power) && chargingWaiters.length) chargingWaiters.splice(0).forEach((run) => run());
}

function whenCharging(run: () => void) {
  chargingWaiters.push(run);
}

/** Resolves once the gates were read (or could not be, or after 2 s), so the first decision has them. */
let gatesRead: Promise<void> = Promise.resolve();
function watchWorkPolicy(): Promise<void> {
  lastWorkState = null;
  if (policyWatched) return gatesRead;
  policyWatched = true;
  AppState.addEventListener("change", applyWorkPolicy);
  let wasInCall = inCall();
  store.subscribe(() => {
    const now = inCall();
    if (now === wasInCall) return;
    wasInCall = now;
    applyWorkPolicy();
  });
  const native = NativeSparks as unknown as {
    getGates?: () => Promise<unknown>;
    onGates?: (listener: (e: { gates: unknown }) => void) => unknown;
  } | null;
  if (!native?.getGates) return gatesRead;
  const read = native
    .getGates()
    .then((g) => {
      power = toPower(g as never);
      applyWorkPolicy();
    })
    .catch(() => undefined);
  gatesRead = Promise.race([read, new Promise<void>((resolve) => setTimeout(resolve, 2000))]);
  try {
    native.onGates?.((e) => {
      const next = toPower(e?.gates as never);
      if (!next) return;
      const changed = !power || next.charging !== power.charging || next.lowPowerMode !== power.lowPowerMode || next.thermal !== power.thermal;
      power = next;
      if (changed) applyWorkPolicy();
    });
  } catch {
    // An older native build without the event: the policy follows the app state and calls only.
  }
  return gatesRead;
}

// Start the model download by itself on capable phones (Subomi: after login,
// Wi-Fi only; the SDK waits for Wi-Fi on its own), then load it.
//
// Never starts a download during a call: answering a call straight from a
// cold start boots Sparks from the call screen, and the download (about
// 1 GB, hashed as it streams) then fought the call for Wi-Fi and CPU. It
// starts when the call ends. A model that is already on the phone still
// loads at once (that is only a file mapping), so call notes work.
//
// Heat fix (30 Nov 2026): only on the charger (a 1 GB download hashed as it
// streams warmed phones at every launch until it finished), and the model is
// no longer loaded straight after: the SDK loads it lazily on the first
// generate, so an idle phone does not hold the ~1 GB mapping.
async function autoDownload(created: SparksSdk) {
  try {
    const caps = await created.getCapabilities();
    if (!caps) return;
    if (!autoDownloadAllowed(power)) {
      whenCharging(() => {
        if (sdk === created) void autoDownload(created);
      });
      return;
    }
    // Phones whose AI is built in (SDK 1.5, engine "system") download no model:
    // ensure() fetches just the speech files, so they don't wait for a call to end.
    if (caps.engine === "system") return void (await created.model.ensure({ allowCellular: false }));
    // (Phones too old for the model only fetch the speech files, which call
    // notes need now, so they don't wait.)
    if (inCall() && caps.tier !== "none" && created.model.status().phase !== "ready") {
      afterCall(() => {
        if (sdk === created) void autoDownload(created);
      });
      return;
    }
    // Phones too old for the model still note their owner's speech on calls:
    // ensure() fetches just the speech files for them.
    if (caps.tier === "none") return void (await created.model.ensure({ allowCellular: false }));
    const status = created.model.status();
    // ensure() also when the model is already here: it checks the speech
    // files too (call notes) and fetches any that are missing or were never
    // verified (SDK 1.2.1 could leave one unfinished). Files already verified
    // are not downloaded again.
    if (!["ready", "not_downloaded", "download_paused", "error"].includes(status.phase)) return;
    await created.model.ensure({ allowCellular: false });
  } catch (error: any) {
    console.warn("[sparks] model download:", error?.message || error);
  }
}

// Listen BEFORE creating the SDK: the backend answers device.register at once.
function listen(socket: any) {
  if (!socket || listeningOn === socket) return;
  listeningOn = socket;
  socket.on("sparks", (msg: BackendToSdk) => {
    if (sdk) sdk.receive(msg);
    else early.push(msg);
  });
  // A reconnected socket is a new connection to the backend, which no longer
  // knows this device: the SDK registers again (SDK 1.2.4).
  let connectedBefore = !!socket.connected;
  socket.on("connect", () => {
    if (connectedBefore) void sdk?.transportReconnected().catch(() => undefined);
    connectedBefore = true;
  });
}

/** Start the SDK for this user (once). Safe to call from many screens. */
export async function startSparks(
  userId: string | null | undefined,
  getToken?: () => string | null | undefined,
): Promise<SparksSdk | null> {
  if (!ENABLED || !userId) return null;
  if (sdk && sdkUserId === userId) return sdk;
  if (sdk && sdkUserId !== userId) await stopSparks({ wipe: true });
  if (starting) return starting;

  starting = (async () => {
    const socket: any = getSocket();
    if (!socket) return null;
    watchLogin();
    listen(socket);

    const { createSparks } = await import("@cosquest/sparks-sdk");
    // Call and chat summaries: what the person chose on this phone (saved, not
    // synced). Unchosen ones get the SDK's default: on for newer phones, off
    // for the oldest ones (services/sparksFeatures.ts).
    const saved: Record<string, string | null> = {};
    for (const f of SPARKS_FEATURES) saved[featurePrefKey(f)] = await getPref(featurePrefKey(f));
    const created = await createSparks({
      features: choicesFromPrefs((key) => saved[key]),
      userId,
      sessionId: sessionIdFor(userId, getToken?.()),
      modelManifestUrl: SPARKS_MODEL_MANIFEST,
      getAuthToken: async () => getToken?.() || "",
      // Through our socket. No answer in 10 s: emitWithAck rejects and the SDK
      // retries with backoff. An answer with `error` is a refusal; it is
      // returned so the SDK can act on it (on "register first" it registers
      // again by itself, SDK 1.2.4).
      transport: {
        send: async (msg) => {
          const reply = await socket.timeout(10_000).emitWithAck("sparks", msg);
          if (reply?.error) console.warn("[sparks] refused:", reply.error);
          return reply;
        },
      },
      // Dev builds log every job step (offer, accepted or refused and why, each
      // model call with its timing, result or release).
      logLevel: __DEV__ ? "info" : "warn",
    });

    sdk = created;
    sdkUserId = userId;
    created.on("error", (error: any) => console.warn("[sparks]", error?.message || error));
    for (const msg of early.splice(0)) created.receive(msg);

    // Work for others only on the charger and cool, or on this phone's own call
    // (services/sparksWorkPolicy.ts, heat fix 30 Nov 2026).
    await watchWorkPolicy();
    applyWorkPolicy();

    // Download the model by itself (Wi-Fi, on the charger). It is NOT loaded
    // here: the SDK maps it on the first job that needs it.
    autoDownload(created);
    return created;
  })()
    .catch((error) => {
      console.warn("[sparks] could not start:", error?.code || error?.message || error);
      return null;
    })
    .finally(() => {
      starting = null;
    });

  return starting;
}

/** Logout (wipe): delete this user's Sparks data and device key (model files stay). */
export async function stopSparks({ wipe = false } = {}) {
  const current = sdk;
  sdk = null;
  sdkUserId = null;
  fedMembers.clear();
  if (!current) return;
  try {
    if (wipe) {
      await current.wipe();
    } else {
      await current.shutdown();
    }
  } catch {}
}

// ---------------------------------------------------------------------
// Feeding chats (same mapping as Subomi's examples/expo-chat/sparks.js)
// ---------------------------------------------------------------------
// Backend message kinds -> the SDK's five (as the backend's messageRow.js).
const KIND: Record<string, SparksMessage["kind"]> = {
  text: "text",
  image: "media",
  video: "media",
  file: "media",
  sticker: "media",
  album: "media",
  audio: "voice",
  call: "system",
};

// A message as our API / message:new returns it -> the SDK's ChatMessage.
// Messages without a seq (sent before the backend had Sparks) are skipped.
export function toSparksMessage(chatId: string, message: any): SparksMessage | null {
  if (typeof message?.seq !== "number" || !message?.id) return null;
  const deleted = Boolean(message.deleted);
  const text = deleted
    ? ""
    : message.kind === "audio"
      ? message.media?.transcript || message.content || ""
      : message.kind === "call"
        ? ""
        : message.content || "";
  return {
    messageId: String(message.id),
    chatId,
    seq: message.seq,
    senderId: String(message.sender?.id ?? ""),
    kind: KIND[message.kind] || "text",
    text,
    sentAt: new Date(message.createdAt || Date.now()).toISOString(),
    ...(message.replyTo?.id ? { replyToMessageId: String(message.replyTo.id) } : {}),
    sparkId: message.spark?.id || null,
    ...(message.spark ? { sparkRevivalIndex: message.spark.era } : {}),
    ...(message.spark?.postedInSpark ? { postedInSpark: true } : {}),
    ...(deleted ? { deleted: true } : {}),
  } as SparksMessage;
}

/**
 * Members of a chat, as the backend's GET /api/chats/:id/sparks/members gives
 * them (already in the SDK's shape: roles, ranks, admin flags). The first
 * call for a chat also makes the SDK catch up on its Sparks and history.
 */
export async function feedMembers(chatId: string, members: SparksMember[]) {
  if (!sdk || !members?.length) return;
  const key = `${chatId}:${members.length}`;
  if (fedMembers.has(key)) return;
  fedMembers.add(key);
  await sdk.sparks.setMembers(chatId, members).catch(() => fedMembers.delete(key));
}

/** Every message the screen shows (order and repeats don't matter). */
export async function feedMessages(chatId: string, messages: any[]) {
  if (!sdk || !messages.length) return;
  const rows = messages.map((m) => toSparksMessage(chatId, m)).filter(Boolean) as SparksMessage[];
  if (rows.length) await sdk.sparks.ingest(chatId, rows).catch(() => {});
}

// ---------------------------------------------------------------------
// The model on this phone
// ---------------------------------------------------------------------
export async function getCapabilities(): Promise<DeviceCapabilities | null> {
  return sdk ? sdk.getCapabilities().catch(() => null) : null;
}

export function modelStatus(): ModelStatus | null {
  return sdk ? sdk.model.status() : null;
}

export function onModelStatus(listener: (status: ModelStatus) => void) {
  return sdk ? sdk.on("model.status", listener as any) : () => {};
}

/** Download (Wi-Fi unless allowed), verify, then load the model. */
export async function downloadModel(allowCellular = false) {
  if (!sdk) throw new Error("Sparks isn't running on this phone yet.");
  const status = await sdk.model.ensure({ allowCellular });
  if (status.phase === "ready") return sdk.model.load();
  return status;
}

export function cancelModelDownload() {
  sdk?.model.cancelDownload();
}

export async function deleteModel() {
  await sdk?.model.deleteFiles();
}

// ---- call and chat summaries on this phone (services/sparksFeatures.ts) ----

/** Each optional feature's state on this phone, or [] before the SDK has started (or with an SDK older than 1.4.3). */
export function featureStates(): FeatureState[] {
  const features = (sdk as any)?.features;
  return features?.list ? (features.list() as FeatureState[]) : [];
}

/** The person's choice: applied at once (a running call summary hands its work to another phone) and saved on this phone. */
export async function setSparksFeature(feature: SparksFeatureName, enabled: boolean) {
  const features = (sdk as any)?.features;
  if (!features?.set) return false;
  features.set(feature, enabled);
  return setPref(featurePrefKey(feature), featureChoiceValue(enabled));
}

export function onFeatureStates(listener: (states: FeatureState[]) => void) {
  return sdk ? sdk.on("features" as any, listener as any) : () => {};
}
