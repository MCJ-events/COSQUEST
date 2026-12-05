// The Home hero idles in place (features/waleui/heroIdle.ts: Wale, 13 Nov). Wraps the hero picture: a slow breath
// (the body a little taller) and a small weight shift (a sway), both about the feet so the feet stay planted. On the
// native driver: no JavaScript runs per frame. A still picture on low-memory phones and with Reduce motion.
// Heat fix (30 Nov 2026): the loop also stops whenever nobody can see it (another tab, a pushed screen, the
// game page in front, the app not active, a call on screen): the native driver still drives a display link
// at the screen's rate for as long as the loop runs.
import { useIsFocused } from "expo-router";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { AccessibilityInfo, Animated, AppState, Easing } from "react-native";

import { useWorldSelector } from "@/components/world/useWorld";
import { useAppSelector } from "@/store/hooks";

import { HERO_IDLE, heroIdleOn } from "@/features/waleui/heroIdle";
import { CostQuestGame } from "@/modules/costquest-game/src";
import { useRecentlyTouched } from "@/utils/idleTouch";

export function HeroIdle({ children, testID }: { children: ReactNode; testID?: string }) {
  const [reduce, setReduce] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((r) => live && setReduce(r))
      .catch(() => live && setReduce(false));
    return () => {
      live = false;
    };
  }, []);
  const focused = useIsFocused();
  const chatInFront = useWorldSelector((s) => s.page === "chat");
  const inCall = useAppSelector((s) => s.call?.active != null);
  const [appActive, setAppActive] = useState(AppState.currentState === "active");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => setAppActive(s === "active"));
    return () => sub.remove();
  }, []);
  // Heat fix 3 (build 41): and it rests once nobody has touched the phone for a while
  // (utils/idleTouch.ts): Home left open drew 60 frames a second in the simulator for as long as it was up.
  const touched = useRecentlyTouched();
  const seen = focused && chatInFront && appActive && !inCall && touched;
  const on = reduce !== null && heroIdleOn({ physicalMemory: CostQuestGame?.physicalMemory, reduceMotion: reduce });
  const moving = on && seen;
  const breath = useMemo(() => new Animated.Value(0), []);
  const shift = useMemo(() => new Animated.Value(0), []);
  useEffect(() => {
    if (!moving) return;
    const ease = Easing.inOut(Easing.sin);
    const half = (v: Animated.Value, to: number, ms: number) => Animated.timing(v, { toValue: to, duration: ms, easing: ease, useNativeDriver: true });
    const b = Animated.loop(Animated.sequence([half(breath, 1, HERO_IDLE.breathMs / 2), half(breath, 0, HERO_IDLE.breathMs / 2)]));
    const s = Animated.loop(Animated.sequence([half(shift, 1, HERO_IDLE.shiftMs / 4), half(shift, -1, HERO_IDLE.shiftMs / 2), half(shift, 0, HERO_IDLE.shiftMs / 4)]));
    b.start();
    s.start();
    return () => {
      b.stop();
      s.stop();
      // Settle to the standing pose instead of freezing mid-breath (a short, one-off animation).
      half(breath, 0, 400).start();
      half(shift, 0, 400).start();
    };
  }, [moving, breath, shift]);
  if (!on) return <>{children}</>;
  const scaleY = breath.interpolate({ inputRange: [0, 1], outputRange: [1, 1 + HERO_IDLE.breathScale] });
  const rotate = shift.interpolate({ inputRange: [-1, 1], outputRange: [`${-HERO_IDLE.shiftDeg}deg`, `${HERO_IDLE.shiftDeg}deg`] });
  return (
    <Animated.View testID={testID} style={{ transformOrigin: "bottom", transform: [{ rotate }, { scaleY }] }}>
      {children}
    </Animated.View>
  );
}
