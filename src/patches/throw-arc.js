// Throws carry: fast, flat throws that reach the receiver in the air (owner feedback, Dec 2026).
//
// The game picked each throw's launch angle in 2.8-degree steps from a rough distance (2|dU| + |dH|), and took
// up to 4 steps off for a quick release. One step moves the arrival height by about 10 px on a 3B -> 1B throw,
// more than the 12 px catch window allows, so long throws bounced (or, with a higher angle, sailed over).
//
// Our replacement for the angle code (written by us, placed over the game's own angle code at bank 6
// $CF17-$CF94; the code after it is untouched) does this instead:
//   1. Elevation = flat, and the game's own velocity routine sets the ground velocity (vertical speed 0).
//   2. Distance to the target base in 2 px units: max(a, b) + min(a, b) / 4, where a = |dU| (U units are
//      2 px) and b = |dH| / 2, each capped at 255.
//   3. Flight time: count how many times the actual throw speed fits in that distance (each count = 2 frames).
//   4. Vertical launch speed = 4/256 px/frame per count, less 2 counts (gravity 4/256 x frames / 2, aimed a
//      little short because the catch window reaches up to 12 U in front of the receiver), capped at 0x3F counts.
//      The ball then comes back down to about release height (6 px) as it reaches the base, at any distance
//      and any speed (quick-release bonus and future per-player arms included). Very long outfield throws
//      hit the cap and arrive on one hop.
// Plus faster arms (per-position table, file 0xDA10 + 6k): infielders and catcher 2.0 -> 2.5 px/frame,
// outfielders 1.875 -> 2.25 (first tried 3.0 / 2.75; the owner found those strong), about 4x a runner's speed.
// Offsets are file offsets in the licensed R.B.I. ROM (CRC 3C5C81D4).

// Our own 6502 code, assembled for $CF17 (126 bytes, falls through to $CF95).
const ARC_ROUTINE = [
  0xa9, 0x20, 0x8d, 0x3b, 0x01, // elevation = flat
  0x20, 0xce, 0xe6, //             let the game set ground velocity
  0xa2, 0x02, //                   X = 2 (H axis), then 0 (U axis)
  0x8a, 0xa8, 0xc8, 0xc8, //       Y = X + 2
  0x38, 0xbd, 0x44, 0x01, 0xf1, 0x36, 0x85, 0x23, // target - ball, low byte
  0xc8, 0xbd, 0x45, 0x01, 0xf1, 0x36, //            high byte
  0xe0, 0x00, 0xf0, 0x05, 0xc9, 0x80, 0x6a, 0x66, 0x23, // H axis: halve (signed)
  0xa8, 0x10, 0x09, 0x49, 0xff, 0xa8, 0xa5, 0x23, 0x49, 0xff, 0x85, 0x23, // absolute value
  0xa5, 0x23, 0xc0, 0x00, 0xf0, 0x02, 0xa9, 0xff, //  cap at 255
  0x95, 0x25, 0xca, 0xca, 0x10, 0xcb, //              store, next axis
  0xa5, 0x25, 0xc5, 0x27, 0xb0, 0x05, 0xa6, 0x27, 0x85, 0x27, 0x8a, // A = max, $27 = min
  0x46, 0x27, 0x46, 0x27, 0x18, 0x65, 0x27, 0x90, 0x02, 0xa9, 0xff, // + min / 4, capped
  0x85, 0x24, 0xa2, 0x00, 0x86, 0x23, //              distance -> $24 (fraction $23), count = 0
  0xe8, 0xe0, 0x3f, 0xb0, 0x11, //                    count, up to the cap
  0x38, 0xa5, 0x23, 0xed, 0x38, 0x01, 0x85, 0x23, 0xa5, 0x24, 0xed, 0x39, 0x01, 0x85, 0x24, 0xb0, 0xea, // distance -= speed
  0x8a, 0x38, 0xe9, 0x02, 0xb0, 0x02, 0xa9, 0x00, //  count - 2 (not below 0): the receiver takes the ball a few
  0x0a, 0x0a, 0x8d, 0x40, 0x01, //                    frames early, so aim a little lower; vertical speed = x 4 / 256
]

export const ARC_ROUTINE_OFFSET = 0xcf27 // bank 6 $CF17
export const ARC_ROUTINE_END = 0xcfa4 // last byte of the replaced angle code (bank 6 $CF94)

const ARM_INFIELD = 0x28 // 2.5 px/frame (was 0x20; first tried 3.0, which the owner found strong)
const ARM_OUTFIELD = 0x24 // 2.25 px/frame (was 0x1E; first tried 2.75)
// Position rows: P, C, 1B, 2B, 3B, SS, LF, CF, RF, then three alternate infield spots.
const armRows = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((k) => ({
  offset: 0xda10 + 6 * k,
  bytes: [k >= 6 && k <= 8 ? ARM_OUTFIELD : ARM_INFIELD],
}))

export const throwArc = {
  id: 'throw-arc',
  label: 'Throws carry to the base',
  patches: [{ offset: ARC_ROUTINE_OFFSET, bytes: ARC_ROUTINE }, ...armRows],
}
