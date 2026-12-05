// Idle rest for decorative loops (heat fix 3, build 41).
//
// A looping animation (the map's reach ring breathing, a Forge find bobbing, the Home hero's
// idle) makes the phone draw and composite a new frame at the screen's rate for as long as it
// runs. Measured in the simulator, the map left alone drew 60 frames a second forever; on an
// iPhone 12 Pro or an A16 iPad that is steady GPU work with nobody touching the phone, which is
// the heat Mark's testers felt "just in the game".
//
// So these loops run while someone is using the app and rest once nobody has touched it for
// IDLE_REST_MS: they ease to their still pose and the screen stops redrawing. The first touch
// anywhere (app/_layout.tsx calls noteTouch from the root view's onTouchStart) starts them again.
// While playing, the look is exactly as before.
import { useEffect, useState } from "react";

/** Loops rest after this long without a touch (ms). */
export const IDLE_REST_MS = 20_000;

let lastTouch = Date.now();
const listeners = new Set<() => void>();

/** A touch somewhere in the app (cheap: listeners run only when a rested hook wakes up). */
export function noteTouch(now: number = Date.now()) {
  const wasIdle = now - lastTouch >= IDLE_REST_MS;
  lastTouch = now;
  if (wasIdle) listeners.forEach((l) => l());
}

/** Whether `now` is within `restMs` of the last touch. Pure, for tests. */
export function touchedRecently(last: number, now: number, restMs: number = IDLE_REST_MS): boolean {
  return now - last < restMs;
}

/**
 * True while the app was touched within the last IDLE_REST_MS; false once it has been left alone.
 * Re-renders only on the change (one timer while awake, one listener while resting).
 */
export function useRecentlyTouched(): boolean {
  const restMs = IDLE_REST_MS;
  const [awake, setAwake] = useState(() => touchedRecently(lastTouch, Date.now(), restMs));
  useEffect(() => {
    if (awake) {
      // Check again when the rest would start; a touch in between moves it on.
      const check = () => {
        const left = restMs - (Date.now() - lastTouch);
        if (left <= 0) setAwake(false);
        else timer = setTimeout(check, left);
      };
      let timer = setTimeout(check, Math.max(0, restMs - (Date.now() - lastTouch)));
      return () => clearTimeout(timer);
    }
    const wake = () => setAwake(true);
    listeners.add(wake);
    // A touch that landed between the render and this effect.
    if (touchedRecently(lastTouch, Date.now(), restMs)) setAwake(true);
    return () => {
      listeners.delete(wake);
    };
  }, [awake, restMs]);
  return awake;
}
