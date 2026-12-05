// The game is parked behind the chat (heat fix, 30 Nov 2026).
//
// The game page stays mounted once opened, translated off screen behind the
// chat. Its looping animations (the reach ring's breath, a loading cell's
// shimmer, a Forge find's bob and sunburst) kept running there forever: each
// infinite Reanimated loop keeps the UI thread drawing a frame at the screen's
// rate, for a page nobody can see. GameRoot provides `parked`; the loops read
// it and stand still while it is true (as they do with Reduce motion), and
// polls that only feed what is on screen (NearbyRadar) stop.
import { createContext, useContext } from "react";

export const GameParkedContext = createContext(false);

/** True while the game is parked behind the chat: no looping animation, no on-screen polling. */
export function useGameParked(): boolean {
  return useContext(GameParkedContext);
}

// Heat fix 3 (build 41): the same loops also rest while the map is on screen but nobody has
// touched the phone for a while (utils/idleTouch.ts): the map left alone otherwise redrew 60
// frames a second forever. GameRoot provides it; polls keep following `parked` only.
export const GameRestingContext = createContext(false);

/** True while the game's looping animations should stand still: parked, or left untouched. */
export function useGameStill(): boolean {
  return useContext(GameParkedContext) || useContext(GameRestingContext);
}
