// The phone's chip generation, for the fight's detail caps (heat fix 2, 30 Nov 2026). RAM alone put
// the iPhone 12 Pro (A14, 6 GB) on the high look and motion tiers like an iPhone 15, and the iPhone 11
// (A13) and 12 Pro were the phones that heated. The native module's "machine" constant is the
// hardware identifier (hw.machine): "iPhone12,x" is the iPhone 11 family and SE 2 (A13), "iPhone13,x"
// the iPhone 12 family (A14), "iPhone14,x" the iPhone 13 / 14 / SE 3 (A15). The same line as the
// Sparks SDK 1.4.2 tier (SparksTierPolicy.lastLiteIPhoneMajor).
// Anything that is not an iPhone identifier (Android, an older native build without the constant,
// the web) is "not known" and changes nothing. Pure (no react-native) so node tests it.

/** The newest iPhone generation that is capped: iPhone13,x = the iPhone 12 family (A14). */
export const LAST_CAPPED_IPHONE_MAJOR = 13;
/** The 3D fight's frame-rate cap on a capped phone (game3d/fight.gd max_fps; its default is also 60). */
export const CAPPED_FIGHT_MAX_FPS = 60;

/** "iPhone13,3" -> 13; null for anything else. */
export function iPhoneMajor(machine: string | null | undefined): number | null {
  const m = /^iPhone(\d+),\d+$/.exec(machine ?? "");
  return m ? Number(m[1]) : null;
}

/** An iPhone with an A14 or older chip (iPhone 12 family and earlier). */
export function isOlderIPhone(machine: string | null | undefined): boolean {
  const major = iPhoneMajor(machine);
  return major != null && major <= LAST_CAPPED_IPHONE_MAJOR;
}

/**
 * The fight config's frame-rate key on a capped phone, none elsewhere (Godot's default applies).
 * Not 30 on the A13: fight.gd's dynamic resolution counts frame intervals including the cap's wait,
 * so capped 33 ms frames read as "slow" (DYN_RES_SLOW_MS 30) and the 3D would step down to 30% scale.
 */
export function fightFpsConfig(machine: string | null | undefined): { max_fps?: number } {
  return isOlderIPhone(machine) ? { max_fps: CAPPED_FIGHT_MAX_FPS } : {};
}
