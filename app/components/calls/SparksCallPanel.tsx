// ==========================================
// SPARKS PANEL (swipe the call screen right)
// ==========================================
// Sparks in a call works like Sparks in chat: as people talk, Sparks picks
// out the topics, each one a Spark, and the live transcription goes under
// the Spark it belongs to. The Spark the call is on now is marked Live; one
// the call comes back to picks up where it left off. After the call, the
// same Sparks are written up (the call's entry in the chat opens them).
// Above the Sparks: who is missing from the call's transcript (each phone
// writes down only its owner's voice), checked every 20 seconds and hidden
// when everyone is in; "Full transcript ›" sits in the header.
import Ionicons from "@expo/vector-icons/Ionicons";
import { router, type Href } from "expo-router";
import { memo, useEffect, useRef } from "react";
import { Animated, Easing, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { callNotesEnabled } from "@/components/calls/CallNotesSheet";
import { CALL_COLORS } from "@/components/calls/CallVisuals";
import { setCallMinimized, useCallMinimized } from "@/components/calls/callUi";
import { TOPIC_COLORS, nameOf } from "@/components/calls/SparksCallNotes";
import TranscriptCoverage, { useCallCoverage } from "@/components/calls/TranscriptCoverage";
import { useSparksFeatures } from "@/hooks/useSparksFeatures";
import {
  firstName,
  speakerLabel,
  type TranscriptParticipant,
  type TranscriptSpeakers,
} from "@/services/callTranscriptCopy";
import type { Call } from "@/services/calls";
import type { CallNotes, CallSpark } from "@/services/sparksCallNotes";
import { FEATURE_COPY, PROMPT_NO, PROMPT_YES, phoneWord, showFirstUse } from "@/services/sparksFeatures";
import { useAppSelector } from "@/store/hooks";

type Coverage = { participants: TranscriptParticipant[]; speakers: TranscriptSpeakers };

/** "Ben", "Amara (you)": first names on the Spark cards. */
function shortName(call: Call, userId: string, myUserId: string | null) {
  const person =
    call.members.find((m) => m.user.id === userId)?.user || (call.caller?.id === userId ? call.caller : null);
  const label = speakerLabel(userId, myUserId, null, person?.name || person?.username);
  const first = label.name === "You" ? "You" : firstName(label.name);
  return label.isMe && first !== "You" ? `${first} (you)` : first;
}

function LiveDot({ color }: { color: string }) {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(pulse, { toValue: 1, duration: 1200, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return (
    <View style={styles.liveDotWrap}>
      <Animated.View
        style={[
          styles.liveRing,
          { borderColor: color, opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.8, 0] }) },
          { transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2.2] }) }] },
        ]}
      />
      <View style={[styles.liveDot, { backgroundColor: color }]} />
    </View>
  );
}

// The call screen shows a Spark's last lines; "Full transcript ›" opens all of them.
const CARD_LINES = 30;

type SparkCardProps = { spark: CallSpark; call: Call; myUserId: string | null };

// The Sparks are rebuilt on every caption, but their line objects are kept:
// a card whose lines, title and state are unchanged skips rendering, so a
// live caption re-renders only its own card.
function sameCard(prev: SparkCardProps, next: SparkCardProps) {
  const a = prev.spark;
  const b = next.spark;
  if (prev.call !== next.call || prev.myUserId !== next.myUserId) return false;
  if (a.title !== b.title || a.live !== b.live || a.colorIndex !== b.colorIndex) return false;
  if (a.lines.length !== b.lines.length) return false;
  return a.lines.every((line, i) => line === b.lines[i]);
}

const SparkCard = memo(function SparkCard({ spark, call, myUserId }: SparkCardProps) {
  const color = spark.title ? TOPIC_COLORS[spark.colorIndex % TOPIC_COLORS.length] : CALL_COLORS.muted;
  const speakers = [...new Set(spark.lines.map((l) => shortName(call, l.userId, myUserId)))];
  const said = spark.lines.filter((l) => l.final).length;
  return (
    <View style={[styles.card, spark.live && { borderColor: color }]}>
      <View style={styles.cardHead}>
        {spark.live ? <LiveDot color={color} /> : <View style={[styles.dot, { backgroundColor: color }]} />}
        <Text style={styles.cardTitle} numberOfLines={2}>
          {spark.title ?? "Getting started"}
        </Text>
        {spark.live ? (
          <View style={[styles.badge, { backgroundColor: color }]}>
            <Text style={styles.badgeText}>Live</Text>
          </View>
        ) : spark.title ? (
          <Text style={styles.quiet}>Quiet</Text>
        ) : null}
      </View>
      {speakers.length ? (
        <Text style={styles.meta} numberOfLines={1}>
          {speakers.join(", ")} · {said === 1 ? "1 line" : `${said} lines`}
        </Text>
      ) : null}
      {spark.lines.slice(-CARD_LINES).map((line) => (
        <Text key={line.key} style={[styles.line, !line.final && styles.linePartial]}>
          <Text style={styles.speaker}>{nameOf(call, line.userId, myUserId)}: </Text>
          {line.text}
        </Text>
      ))}
    </View>
  );
}, sameCard);

// memo: re-renders when the call's Sparks change, not with the call timer.
export default memo(function SparksCallPanel({
  notes,
  call,
  myUserId,
  topInset,
  bottomInset,
  onBack,
  coverage: coverageOverride,
  onOpenTranscript,
  clearMinimize = false,
}: {
  notes: CallNotes;
  call: Call;
  myUserId: string | null;
  topInset: number;
  bottomInset: number;
  onBack: () => void;
  /** Fixed "who's in the transcript" (dev previews); otherwise it's fetched. */
  coverage?: Coverage | null;
  /** Default: minimizes the call and opens the transcript screen. */
  onOpenTranscript?: () => void;
  // 1:1 calls: ActiveCallOverlay's round minimize button sits in the top
  // left over every page, so "< Call" moves to its right instead of under it.
  clearMinimize?: boolean;
}) {
  const scroll = useRef<ScrollView>(null);
  const token = useAppSelector((state) => state.auth.token);
  // Older phones: call summaries start off; ask once, here, the first time (Sparks SDK 1.4.3).
  const features = useSparksFeatures();
  const summaries = features.get("callSummaries");
  const minimized = useCallMinimized();
  // Fetched while the call screen is up (not minimized), every 20 s.
  const fetched = useCallCoverage({
    callId: call.id,
    token,
    enabled: callNotesEnabled && coverageOverride === undefined && !minimized,
  });
  const coverage = coverageOverride === undefined ? fetched : coverageOverride;
  const openTranscript =
    onOpenTranscript ||
    (() => {
      // The call keeps going under the green "return to call" bar.
      setCallMinimized(true);
      router.push(`/call-transcript/${encodeURIComponent(call.id)}`);
    });
  const transcriptOn = callNotesEnabled || coverageOverride !== undefined;
  const named = notes.sparks.filter((s) => s.title).length;

  // Follow the conversation: keep the newest line in view.
  const lineCount = notes.sparks.reduce((n, s) => n + s.lines.length, 0);
  useEffect(() => {
    // Without animation: a new line about every second started a new scroll animation each time.
    const t = setTimeout(() => scroll.current?.scrollToEnd({ animated: false }), 50);
    return () => clearTimeout(t);
  }, [lineCount, notes.sparks.length]);

  const status =
    notes.phase === "on"
      ? notes.paused
        ? "Paused for you"
        : (notes.resting ?? "Live")
      : notes.phase === "declined"
        ? "Off for you"
        : notes.phase === "waiting"
          ? "Starts once Sparks AI has downloaded"
          : null;

  return (
    <View style={[styles.root, { paddingTop: topInset + 12, paddingBottom: bottomInset + 12 }]}>
      <View style={[styles.header, clearMinimize && styles.headerClearMinimize]}>
        <Pressable onPress={onBack} hitSlop={12} style={styles.back} accessibilityRole="button" accessibilityLabel="Back to the call">
          <Ionicons name="chevron-back" size={20} color={CALL_COLORS.text} />
          <Text style={styles.backText}>Call</Text>
        </Pressable>
        {transcriptOn ? (
          <Pressable
            onPress={openTranscript}
            hitSlop={10}
            style={styles.transcriptLink}
            accessibilityRole="link"
            accessibilityLabel="Open the full transcript">
            <Ionicons name="document-text-outline" size={15} color={CALL_COLORS.teal} />
            <Text style={styles.transcriptLinkText}>Full transcript ›</Text>
          </Pressable>
        ) : null}
      </View>

      <View style={styles.titleRow}>
        <Ionicons name="sparkles" size={20} color={CALL_COLORS.teal} />
        <Text style={styles.title}>Sparks</Text>
        {status ? <Text style={[styles.status, notes.phase === "on" && !notes.paused && notes.resting ? styles.statusResting : null]}>{status}</Text> : null}
      </View>
      <Text style={styles.sub}>
        {named
          ? `${named} ${named === 1 ? "topic" : "topics"} so far`
          : "Sparks picks out the topics as people talk."}
      </Text>

      {notes.phase === "declined" ? (
        <Pressable accessibilityLabel="Turn on Sparks for you" style={styles.turnOn} onPress={notes.accept} accessibilityRole="button">
          <Text style={styles.turnOnText}>Turn on Sparks for you</Text>
        </Pressable>
      ) : null}

      {notes.phase === "on" && showFirstUse(summaries) ? (
        <View style={styles.firstUse}>
          <Text style={styles.firstUseText}>{FEATURE_COPY.callSummaries.promptBody(phoneWord(Platform.OS))}</Text>
          <Text style={styles.firstUseHint}>{FEATURE_COPY.callSummaries.firstUse}</Text>
          <View style={styles.firstUseButtons}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Turn on call summaries on this phone"
              style={styles.firstUseYes}
              onPress={() => features.turnOn("callSummaries", true)}>
              <Text style={styles.firstUseYesText}>{PROMPT_YES}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Keep call summaries off on this phone"
              hitSlop={8}
              onPress={() => features.turnOff("callSummaries")}>
              <Text style={styles.firstUseNoText}>{PROMPT_NO}</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Who's missing from the transcript (nothing when everyone is in). */}
      {transcriptOn && coverage ? (
        <TranscriptCoverage
          tone="call"
          live
          hideUnlessMissing
          participants={coverage.participants}
          speakers={coverage.speakers}
          myUserId={myUserId}
          style={styles.coverage}
          onNavigate={(href) => {
            setCallMinimized(true);
            router.push(href as Href);
          }}
        />
      ) : null}

      <ScrollView ref={scroll} style={styles.list} contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
        {notes.sparks.length ? (
          notes.sparks.map((spark) => <SparkCard key={spark.key} spark={spark} call={call} myUserId={myUserId} />)
        ) : (
          <View style={styles.empty}>
            <Text style={styles.emptyText}>
              Each topic becomes a Spark here, with what was said under it, live. When the call ends, Sparks writes up
              each one.
            </Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
});

const styles = StyleSheet.create({
  firstUse: {
    marginTop: 12,
    padding: 12,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.08)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
  },
  firstUseText: { color: CALL_COLORS.text, fontSize: 13.5, lineHeight: 19 },
  firstUseHint: { color: CALL_COLORS.text, opacity: 0.7, fontSize: 12.5, lineHeight: 17, marginTop: 4 },
  firstUseButtons: { flexDirection: "row", alignItems: "center", gap: 16, marginTop: 10 },
  firstUseYes: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: CALL_COLORS.pink },
  firstUseYesText: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
  firstUseNoText: { color: CALL_COLORS.text, opacity: 0.75, fontSize: 14 },
  root: { flex: 1, paddingHorizontal: 20 },

  header: { flexDirection: "row", alignItems: "center", marginBottom: 14 },
  // Minimize button: left 14, 40 wide; this row starts at 20 (root padding).
  headerClearMinimize: { minHeight: 40, marginLeft: 44 },
  back: { flexDirection: "row", alignItems: "center", gap: 2 },
  backText: { color: CALL_COLORS.text, fontSize: 15, fontWeight: "600" },

  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { color: CALL_COLORS.text, fontSize: 28, fontWeight: "800", flexShrink: 1 },
  status: { color: CALL_COLORS.green, fontSize: 13, fontWeight: "700", marginLeft: 4, flexShrink: 1 },
  // Topics resting (memory, a hot phone, Low Power Mode): a calm note, not the green "Live".
  statusResting: { color: CALL_COLORS.muted, fontWeight: "600" },
  sub: { color: CALL_COLORS.muted, fontSize: 14, marginTop: 4, marginBottom: 16 },

  turnOn: {
    alignSelf: "flex-start",
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: CALL_COLORS.pink,
    marginBottom: 14,
  },
  turnOnText: { color: "#FFFFFF", fontWeight: "800", fontSize: 14 },

  list: { flex: 1 },

  coverage: { marginBottom: 14 },
  transcriptLink: { marginLeft: "auto", flexDirection: "row", alignItems: "center", gap: 5 },
  transcriptLinkText: { color: CALL_COLORS.teal, fontSize: 13, fontWeight: "700" },

  card: {
    borderRadius: 18,
    padding: 14,
    backgroundColor: "rgba(255,255,255,0.06)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
    gap: 6,
  },
  cardHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  cardTitle: { color: CALL_COLORS.text, fontSize: 16, fontWeight: "800", flex: 1 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  liveDotWrap: { width: 10, height: 10, alignItems: "center", justifyContent: "center" },
  liveDot: { width: 10, height: 10, borderRadius: 5 },
  liveRing: { position: "absolute", width: 10, height: 10, borderRadius: 5, borderWidth: 2 },
  badge: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  badgeText: { color: "#14060F", fontSize: 11, fontWeight: "800", textTransform: "uppercase" },
  quiet: { color: CALL_COLORS.muted, fontSize: 12, fontWeight: "600" },
  meta: { color: CALL_COLORS.muted, fontSize: 12, marginBottom: 2 },

  line: { color: CALL_COLORS.text, fontSize: 14, lineHeight: 20 },
  linePartial: { color: CALL_COLORS.muted, fontStyle: "italic" },
  speaker: { fontWeight: "700" },

  empty: { paddingVertical: 30 },
  emptyText: { color: CALL_COLORS.muted, fontSize: 14, lineHeight: 20, textAlign: "center" },
});
