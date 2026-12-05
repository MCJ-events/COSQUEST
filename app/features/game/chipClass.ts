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
 * Heat fix 3 (build 41): the iPads with a phone-class chip, A16 and older. Heat fix 2 only looked at
 * iPhones, so the A16 iPad (6 GB) still got the high look: the 3D at the iPad's full 2360x1640 with
 * MSAA 4x, depth of field, soft shadows and the grade, about 2.3x the pixels of the 12 Pro's mid
 * look before the extra passes. Wale's A16 iPad was one of the two devices that heated.
 * iPad identifiers do not follow the chip in order (M1 iPads are iPad13,4-11 and 13,16-17, next to
 * the A14 iPad Air 4 and iPad 10), so the capped ones are listed; everything older than iPad12 is
 * capped too. M-series and A17 Pro iPads are not capped.
 */
export const CAPPED_IPADS: ReadonlySet<string> = new Set([
  "iPad12,1", "iPad12,2", // iPad 9th generation (A13)
  "iPad13,1", "iPad13,2", // iPad Air 4th generation (A14)
  "iPad13,18", "iPad13,19", // iPad 10th generation (A14)
  "iPad14,1", "iPad14,2", // iPad mini 6th generation (A15)
  "iPad15,7", "iPad15,8", // iPad (A16)
]);

/** An iPad with an A16 or older phone-class chip. */
export function isOlderIPad(machine: string | null | undefined): boolean {
  const m = /^iPad(\d+),\d+$/.exec(machine ?? "");
  if (!m) return false;
  return Number(m[1]) <= 11 || CAPPED_IPADS.has(machine as string);
}

/** Any capped device: an A14-or-older iPhone or an A16-or-older iPad. What the fight's caps follow. */
export function isCappedChip(machine: string | null | undefined): boolean {
  return isOlderIPhone(machine) || isOlderIPad(machine);
}

/**
 * The fight config's frame-rate key on a capped phone, none elsewhere (Godot's default applies).
 * Not 30 on the A13: fight.gd's dynamic resolution counts frame intervals including the cap's wait,
 * so capped 33 ms frames read as "slow" (DYN_RES_SLOW_MS 30) and the 3D would step down to 30% scale.
 */
export function fightFpsConfig(machine: string | null | undefined): { max_fps?: number } {
  return isCappedChip(machine) ? { max_fps: CAPPED_FIGHT_MAX_FPS } : {};
}
