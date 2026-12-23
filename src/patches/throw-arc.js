// Throws carry: a slightly higher launch angle so a good throw reaches the base in the air.
// The game picks a throw's angle as base + distance/32, clamped to a maximum. We raise the base one step
// (about 2.8 degrees) and the maximum one step. Offsets are file offsets in the licensed R.B.I. ROM.
export const throwArc = {
  id: 'throw-arc',
  label: 'Throws carry to the base',
  patches: [
    { offset: 0xcf87, bytes: [0x21] }, // base angle
    { offset: 0xcf96, bytes: [0x29] }, // maximum angle (first check)
    { offset: 0xcf9a, bytes: [0x29] }, // maximum angle (value used)
  ],
}
