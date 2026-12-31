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
  bats: { at: 7, size: 1, mask: 0x01, shift: 0 }, // 0 = right, 1 = left (switch hitters are stored as left)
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
// Pitchers have no batting values of their own: when a pitcher comes up, the game (bank 5, code at $B3B1-$B3D3,
// run from $B37A) writes the same fixed values into his live batter copy. Each value is the operand of a
// load-immediate there; these are the file offsets of those operands (the byte before each is the opcode,
// LDA_IMMEDIATE, which we check before trusting the ROM). Read at run time; the values are not stored here.
export const LDA_IMMEDIATE = 0xa9
export const PITCHER_BATTING = { avg: 0xb3c2, hr: 0xb3c8, contact: 0xb3ce, power: [0xb3d4, 0xb3db], speed: 0xb3df }

export const LETTERS_AT = null

// The game's text font: 8x8 tiles in the CHR data, one per letter code (same codes as decodeLetter, plus '-' at
// 0x26), starting at tile FONT.firstTile of the CHR ROM (CHR file offset = 16 + 16 KB x PRG banks; each tile is 16
// bytes, two bit planes). Glyph pixels use colour FONT.ink on colour 0. Read at run time; no tile bytes here.
export const FONT = { firstTile: 0x400, tileBytes: 16, ink: 2, codes: 0x42 }

// Letter code for a character, or null if the game's font has no such glyph.
export function encodeLetter(ch) {
  if (ch >= '0' && ch <= '9') return ch.charCodeAt(0) - 48
  if (ch >= 'A' && ch <= 'Z') return 0x0a + ch.charCodeAt(0) - 65
  if (ch >= 'a' && ch <= 'z') return 0x28 + ch.charCodeAt(0) - 97
  return { ' ': 0x24, '.': 0x25, '-': 0x26 }[ch] ?? null
}

export function decodeLetter(b) {
  if (b < 0x0a) return String(b)
  if (b < 0x24) return String.fromCharCode(65 + b - 0x0a)
  if (b === 0x24) return ' '
  if (b === 0x25) return '.'
  if (b >= 0x28 && b < 0x42) return String.fromCharCode(97 + b - 0x28)
  return '?'
}

// Live game state in NES RAM (docs/rbi-ratings-notes.md, "Live game state in RAM"). Team A = team `$0116`
// (bats first), team B = `$0117`. Pairs are [team A, team B]. null = not found.
export const RAM = {
  mode: 0x21, // 16 while a game is being played; other values on menu screens
  phase: 0x22, // play phase; see PHASE
  battingSide: 0x115, // 0 = team A bats, 0x10 = team B bats
  inning: 0x114, // inning number, 1 at the start; +1 when team B's half ends (no cap: extra innings go on)
  teams: [0x116, 0x117], // team numbers 0-9 in team-select order
  battingSpot: [0x120, 0x121], // current batting-order spot 1-9 of each team
  lineup: [0x640, 0x650], // 16 bytes per team by roster slot: spot 1-9, 0 = bench, 0xFF = taken out
  pitcherRecord: [0x600, 0x610], // live copy of each team's current pitcher record (byte 0 = roster slot)
  batterRecord: [0x620, 0x630], // live copy of each team's current batter record (byte 0 = roster slot)
  stamina: [0x60d, 0x61d], // live stamina of each team's pitcher
  staminaStart: null, // not stored: ROM stamina byte, plus cpuLevel x 8 for team B in a 1P game
  strikes: 0x11c,
  balls: 0x11d,
  outs: 0x11e,
  pitchSpeed: 0x135, // 16-bit; changes once per pitch
  pitchType: 0x112, // last pitch: 0 slow, 1 normal, 2 fast
  pitchCount: null, // not kept by the game; use phase PITCH for the first pitch
  newBatter: null, // no single flag: (battingSide, battingSpot, batter slot) changes
  timeout: 0x198, // 1 while the TIME screen (and its substitution menus) is up
  ballState: 0x451, // 3-13 = batted ball in play
  gameMode: 0x90, // 0 = 1P, 1 = 2P, 2 = WATCH
  controller: [0xc5, 0xc6], // 0 = human, non-zero = computer
  cpuLevel: 0xe2, // team B's pitchers get cpuLevel x 8 extra stamina in a 1P game
  used: [0x640, 0x650], // same as lineup: 0xFF = used and taken out
  bases: [0xb3, 0xb4, 0xb5], // non-zero = a runner on first / second / third (the game keeps no runner identity)
  runnerSpeed: [0xb6, 0xb7, 0xb8], // that runner's speed value (copied from his batter record's speed byte)
}
// Field view (docs/rbi-fielding-notes.md "Coordinate system" and "RAM map"). Positions are in the view's own
// units: H to the right, U up the field; screen x = H - camH, screen y = 235 - U + camU (NES pixels, 240 lines).
export const FIELD = {
  pointers: 0x64, // + 2 x code: 16-bit pointer to the object record of fielder code 5 (P) .. 13 (RF), 6 = C
  codes: [5, 13],
  recordPage: 0x04, // object records live at $0400-$04FF
  u: 2, h: 4, // record offsets of U (lo, hi) and H (lo, hi)
  camU: 0x12c, camH: 0x12e, // camera U / H (lo, hi)
  screenTop: 235,
}
export const PLAYING_MODE = 16
// Play phases (`$0022`) as the app groups them. Not listed = 'other' (0-4 pre-game / between half-innings /
// half-inning start, and 5-6, when the next batter's spot has advanced but his record is not yet copied, so the
// previous batter would briefly show). 9 = the pitch arrives (1 frame); 11-14 = called ball/strike/foul display.
// 16 / 17 = a substitution menu (pinch hitter or relief pitcher) is up: 16 for a frame as it opens, then 17 until a
// player is chosen. With the timeout flag it is the TIME menu; without it the game requires a substitute (after the
// pitcher was pinch-hit for, his team must choose a new pitcher at the next half-inning; that menu has no cancel).
export const PHASES = { atbat: [7, 8, 9, 11, 12, 13, 14], play: [10, 15], pitchInFlight: 8, substitution: [16, 17] }
export const TAKEN_OUT = 0xff
export const PITCHER_SPOT = 9
