// Faster runners: about 19% quicker on the bases, to balance the faster throws (owner feedback, Dec 2026).
//
// A runner's speed comes from the player's own rating (copied into his record +9 as he comes up and as he
// reaches base), and every frame the game moves him along the base path by that rating / 256 px. The computer's
// baserunning choices never compare speed with throw time; the only use of the rating in a decision is the
// computer's steal check. So we leave the rating alone and scale only where the runner actually moves:
// both movement routines (forward, bank 6 $D146, and back to a base, bank 6 $D15A) now fetch the speed through
// our helper, which returns rating + rating/8 + rating/16 (x 1.1875), or 0xFF if that would reach 0x100 (the
// game's own 0xFF "leave the field" speed stays 0xFF). Ratings, lead-offs, the steal check and all decision code
// are unchanged. Measured: with the stronger throws, infield grounders want about x1.1, long throws and steals
// x1.2-1.4; x1.1875 is the compromise (see docs/rbi-fielding-notes.md, E6).
// Offsets are file offsets in the licensed R.B.I. ROM (CRC 3C5C81D4).

// Our helper, assembled for bank 7 $EEC4 (unused filler between two routines; bank 7 is always mapped at
// $E000). In: ($36) = runner record. Out: A = scaled speed. Keeps X; changes Y and the flags.
const SPEED_HELPER = [
  0x8a, 0x48, //             save X
  0xa0, 0x09, 0xb1, 0x36, // A = speed (record +9)
  0x4a, 0x4a, 0x4a, 0x48, // push speed / 8
  0x4a, 0xba, 0x18, 0x7d, 0x01, 0x01, // speed / 16 + speed / 8
  0x18, 0x71, 0x36, //       + speed
  0x90, 0x02, 0xa9, 0xff, // 0xFF if it went past 0xFF
  0xa8, 0x68, 0x68, 0xaa, 0x98, 0x60, // drop the temp, restore X, return the result in A
]
export const SPEED_HELPER_OFFSET = 0xeed4 // bank 7 $EEC4

export const fasterRunners = {
  id: 'faster-runners',
  label: 'Faster runners',
  patches: [
    // Forward (bank 6 $D146): "load speed" becomes JSR helper; NOP. The game's add into the H fraction follows.
    { offset: 0xd156, bytes: [0x20, 0xc4, 0xee, 0xea] },
    // Back (bank 6 $D15A-$D164): fraction - scaled speed, as fraction + ~speed + 1, leaving Y = 7 and the
    // borrow in carry for the game's own store and high-byte subtract that follow.
    { offset: 0xd16a, bytes: [0x20, 0xc4, 0xee, 0x49, 0xff, 0xa0, 0x07, 0x38, 0x71, 0x36, 0xea] },
    { offset: SPEED_HELPER_OFFSET, bytes: SPEED_HELPER },
  ],
}
