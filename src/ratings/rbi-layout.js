// Where R.B.I. Baseball keeps its player values, found by our own research (docs/rbi-ratings-notes.md).
// Offsets and our description of the encoding only: no names, values or tables from the game are stored here.
// The values themselves are read from the owner's ROM at run time.

// Player records: 10 teams x 16 players x 16 bytes, in team-select order, starting right after the 16-byte
// iNES header (bank 0, CPU $8000). Record of team t, roster slot s: PLAYER_TABLE + (t * 16 + s) * RECORD_SIZE.
export const PLAYER_TABLE = 0x10
export const RECORD_SIZE = 16
export const TEAMS = 10
export const PLAYERS_PER_TEAM = 16

// Roster slots: 0-7 starters (in starting batting order), 8-11 bench hitters, 12-13 starting pitchers,
// 14-15 relievers. The game treats a record as a pitcher when its slot byte is 12 or more.
export const FIRST_PITCHER_SLOT = 12

// Fields: byte offset `at`, `size` in bytes; `mask`/`shift` pick bits out of a shared byte.
// Multi-byte values are little-endian. See the notes, "Player records", for ranges and what each does.
export const FIELDS = {
  slot: { at: 0, size: 1 }, // roster slot number 0-15 (same as the record's place in the team)
  name: { at: 1, size: 6 }, // short name in the game's letter codes (see decodeLetter), padded with spaces
  // Hitters (slots 0-11)
  bats: { at: 7, size: 1 }, // 0 = right, 1 = left (switch hitters are stored as left)
  avg: { at: 8, size: 1 }, // shown batting average = (150 + value) / 1000
  hr: { at: 9, size: 1 }, // shown home runs
  contact: { at: 10, size: 1 }, // lower is better: launch speed lost per step of mis-hit
  power: { at: 11, size: 2 }, // launch speed of a squarely hit ball (16-bit)
  speed: { at: 13, size: 1 }, // run speed, 1/256 px per frame
  // Pitchers (slots 12-15)
  throws: { at: 7, size: 1, mask: 0x01, shift: 0 }, // 0 = right, 1 = left
  delivery: { at: 7, size: 1, mask: 0x02, shift: 1 }, // second pitching style (changes the pitch's sideways path); unconfirmed on screen
  sinker: { at: 7, size: 1, mask: 0xf0, shift: 4 }, // chance in 16 that a slow pitch suddenly halves its speed
  era: { at: 8, size: 1 }, // shown ERA = (100 + value) / 100
  slowSpeed: { at: 9, size: 1 }, // pitch speed with Up held at release
  normalSpeed: { at: 10, size: 1 }, // pitch speed with neither Up nor Down
  fastSpeed: { at: 11, size: 1 }, // pitch speed with Down held at release
  curveRight: { at: 12, size: 1, mask: 0xf0, shift: 4 }, // bend per frame while Right is held during the pitch
  curveLeft: { at: 12, size: 1, mask: 0x0f, shift: 0 }, // bend per frame while Left is held during the pitch
  stamina: { at: 13, size: 1 }, // pitches left before he tires (normal pitch costs 1, slow or fast 2)
  aimA: { at: 14, size: 1 }, // computer pitcher only: one of two preferred aim points (not a rating)
  aimB: { at: 15, size: 1 }, // computer pitcher only: the other aim point (not a rating)
}

// Letter codes are a simple rule, not a table in the ROM, so no table offset is needed.
export const LETTERS_AT = null
export function decodeLetter(b) {
  if (b < 0x0a) return String(b)
  if (b < 0x24) return String.fromCharCode(65 + b - 0x0a)
  if (b === 0x24) return ' '
  if (b === 0x25) return '.'
  if (b >= 0x28 && b < 0x42) return String.fromCharCode(97 + b - 0x28)
  return '?'
}
