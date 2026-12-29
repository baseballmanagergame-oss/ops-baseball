# Ratings in the Game (current R.B.I. rosters) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show batter and pitcher cards (real stats + A-F grades + live stamina) at each at-bat and on timeout, plus a
three-tab roster screen, for R.B.I.'s current rosters.

**Architecture:** Static player values are read from the owner's ROM bytes at launch (never stored in our files);
live game state (batter, pitcher, timeout, stamina) is read from NES RAM every few frames. Pure modules under
`src/ratings/` turn these plus our own `data/rbi-stats.json` and `data/rbi-ratings.json` into view models; thin DOM
modules draw the cards and roster screen beside the game picture.

**Tech Stack:** Vite 7 PWA, ES modules, Vitest 3 + jsdom, Nostalgist 0.23 (fceumm core), Node scripts for data.

**User Verification:** YES. The owner signs off on the phone (look, timing, readability in landscape and portrait)
after it is published (Task 12). The owner also reviews research findings that change the design (Task 3 gate).

**Spec:** `docs/superpowers/specs/2026-12-29-rbi-ratings-display-design.md`

---

## Project rules every task must follow

- Never commit, publish or bundle the ROM (`roms/`, any `.nes`/`.zip`). `npm run build` runs `scripts/check-no-rom.mjs`.
- Never copy R.B.I.'s code, graphics, sound, names or data tables into our files. Our files hold our own numbers
  (BaseballSim) and addresses/offsets only. Player names and R.B.I.'s values are read from the owner's ROM at run
  time. Notes describe behaviour in our own words, addresses only, no disassembly listings or hex dumps.
- Research runs only on the owner's PC with the local tool `tools/feel-measure.html` (served by `npx vite`, never
  deployed). Leave other people's processes alone (a Vite on port 5237 is not ours); use port 5191.
- Tests use synthetic bytes (`tests/fixtures/make-test-rom.js`), never the real ROM.
- Commit trailer:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01Kbyv1R5za2CuAXydqjUix7
  ```
- Work on branch `rbi-ratings` (created in Task 0 from `rbi-defense-p0`).

## File structure

| File | Responsibility |
|---|---|
| `src/ram-locate.js` (new, moved from `tools/ram-tools.js`) | find NES RAM inside the core's heap (save-state match), `unrzip` |
| `src/emulator.js` | adds `ram()` → `{ read(addr), dump() }` |
| `src/ratings/rbi-layout.js` (new) | research results: ROM offsets of player records and fields, RAM addresses, letter-code table location; one place to change |
| `src/ratings/rom-players.js` (new) | read the 160 player records (names + values) from ROM bytes |
| `src/ratings/game-state.js` (new) | decode a RAM snapshot into `{ phase, batting, batter, pitcher, firstPitch, stamina, used, human }` |
| `scripts/build-rbi-stats.mjs` (new) → `data/rbi-stats.json` | our real 1986-87 stats per roster slot |
| `src/ratings/grades.js` (new) | A-F by rank, raw values |
| `src/ratings/view-model.js` (new) | card and roster rows, number formatting |
| `src/ratings/card-controller.js` (new) | when cards show/fade (pure state machine) |
| `src/ratings/cards.js`, `src/ratings/roster.js` (new) | DOM for cards and roster dialog |
| `src/ratings/index.js` (new) | wires it all to the running emulator |
| `src/app.js`, `index.html`, `src/styles.css` | menu switches, containers, styles |

---

### Task 0: Branch

**Goal:** A working branch for this feature.

**Files:** none

**Acceptance Criteria:**
- [ ] On branch `rbi-ratings`, all tests pass.

**Verify:** `npx vitest run` → all pass

**Steps:**
- [ ] `git checkout -b rbi-ratings` (from `rbi-defense-p0`, which holds the spec commit), then `npx vitest run`.

```json:metadata
{"files": [], "verifyCommand": "npx vitest run", "acceptanceCriteria": ["branch rbi-ratings exists", "tests pass"], "requiresUserVerification": false}
```

---

### Task 1: Live RAM access in the app

**Goal:** The shipped app can read NES RAM ($0000-$07FF) of the running game.

**Files:**
- Create: `src/ram-locate.js`
- Modify: `tools/ram-tools.js` (re-export `findSequence`, `findRamInState`, `unrzip` from `src/ram-locate.js`), `src/emulator.js`
- Test: `tests/ram-locate.test.js`, `tests/emulator.test.js`

**Acceptance Criteria:**
- [ ] `emu.ram()` resolves to `{ read(addr), dump() }` reading the live RAM.
- [ ] Prefer the core's own memory export if the fceumm build exposes it (`Module._retro_get_memory_data(0)` and
      `Module._retro_get_memory_size(0)` → size 0x800); otherwise fall back to the save-state match already used by
      `tools/feel-measure.html` (find the RAM section of a save state in the heap, keep the copy that changes).
- [ ] Located once per launch and again after `loadState` / `reset`; returns `null` (no crash) if neither works.
- [ ] The research tool keeps working unchanged.

**Verify:** `npx vitest run tests/ram-locate.test.js tests/emulator.test.js` → pass

**Steps:**

- [ ] **Step 1: failing tests** in `tests/ram-locate.test.js`:

```js
import { describe, it, expect } from 'vitest'
import { locateRam } from '../src/ram-locate.js'

const fakeModule = (heap, exportsMemory) => ({
  HEAPU8: heap,
  ...(exportsMemory ? { _retro_get_memory_data: () => 100, _retro_get_memory_size: () => 0x800 } : {}),
})

describe('locateRam', () => {
  it('uses the core memory export when present', async () => {
    const heap = new Uint8Array(0x1000); heap[100 + 0x10] = 7
    const ram = await locateRam({ module: fakeModule(heap, true) })
    expect(ram.read(0x10)).toBe(7)
  })
  it('falls back to matching a save state, keeping the copy that changes', async () => {
    const snap = new Uint8Array(0x800).map((_, i) => (i * 7) & 0xff)
    const heap = new Uint8Array(0x3000); heap.set(snap, 0x100); heap.set(snap, 0x1000)
    const state = new Uint8Array([0x52, 0x41, 0x4d, 0x00, 0x00, 0x08, 0x00, 0x00, ...snap])
    const ram = await locateRam({
      module: fakeModule(heap, false),
      saveStateBytes: async () => state,
      runBriefly: async () => { heap[0x1000 + 5] ^= 0xff },
    })
    expect(ram.base).toBe(0x1000)
  })
  it('returns null when RAM cannot be found', async () => {
    const ram = await locateRam({ module: fakeModule(new Uint8Array(16), false), saveStateBytes: async () => new Uint8Array(4), runBriefly: async () => {} })
    expect(ram).toBeNull()
  })
})
```

- [ ] **Step 2:** run, expect FAIL (module missing).
- [ ] **Step 3:** create `src/ram-locate.js`: move `findSequence`, `findRamInState`, `unrzip` from `tools/ram-tools.js`
  (make `tools/ram-tools.js` re-export them), and add:

```js
export async function locateRam({ module, saveStateBytes, runBriefly }) {
  const heap = () => module.HEAPU8
  const make = (base) => ({ base, read: (a) => heap()[base + a], dump: () => heap().slice(base, base + 0x800) })
  if (module._retro_get_memory_data && module._retro_get_memory_size?.(0) === 0x800) return make(module._retro_get_memory_data(0))
  if (!saveStateBytes) return null
  const data = findRamInState(await unrzip(await saveStateBytes()))
  if (!data) return null
  const copy = data.slice()
  const found = []
  for (let i = findSequence(heap(), copy); i >= 0; i = findSequence(heap(), copy, i + 1)) found.push(i)
  if (!found.length) return null
  await runBriefly()
  const live = found.filter((i) => findSequence(heap().subarray(i, i + 0x800), copy) !== 0)
  return live.length === 1 ? make(live[0]) : null
}
```

- [ ] **Step 4:** in `src/emulator.js` add `ram: () => locateRam({ module: n.getEmscriptenModule(), saveStateBytes: async () => new Uint8Array(await (await n.saveState()).state.arrayBuffer()), runBriefly: () => new Promise((r) => setTimeout(r, 300)) })`; extend `tests/emulator.test.js` (it mocks Nostalgist) to check `ram` exists.
- [ ] **Step 5:** in the browser tool, check whether the fceumm build exports `_retro_get_memory_data` (`emu.getEmscriptenModule()._retro_get_memory_data`); note the answer in `docs/rbi-ratings-notes.md`.
- [ ] **Step 6:** `npx vitest run` → all pass; commit `feat: live RAM access for the app`.

```json:metadata
{"files": ["src/ram-locate.js", "src/emulator.js", "tools/ram-tools.js", "tests/ram-locate.test.js", "tests/emulator.test.js"], "verifyCommand": "npx vitest run", "acceptanceCriteria": ["emu.ram() reads live RAM", "core export preferred, save-state match fallback", "null when not found", "research tool unchanged"], "requiresUserVerification": false}
```

---

### Task 2: Research the player records in the ROM

**Goal:** Know exactly where each player's name and values sit in the ROM and what each value does.

**Files:**
- Create: `docs/rbi-ratings-notes.md` (findings), `src/ratings/rbi-layout.js` (offsets only)

**Acceptance Criteria:**
- [ ] For the 10 teams × 16 players: file offset of the record table, record size (16 expected), and per field its
      byte offset, size and encoding: name (and the letter-code mapping, described as a rule, not copied as a
      table if it is a ROM table: store only its ROM offset), batting hand, average, home runs, contact, power
      (2 bytes), speed; pitcher hand, ERA, slow/normal/fast speeds, curve, stamina, the two unknown bytes.
- [ ] Each hidden value confirmed by changing it in memory (`?patch=OFF:HEX`) and watching the effect in the emulator:
      contact (contact rate on fixed swings), power (distance), speed (already known: runner speed), the three pitch
      speeds (which pad input picks each), curve (bend), stamina (how fast pitches slow), the unknown bytes (look
      for the drop the owner remembers). Values that cannot be confirmed are marked "unconfirmed".
- [ ] Whether pitchers have batting values.
- [ ] `src/ratings/rbi-layout.js` exports `PLAYER_TABLE` (file offset), `RECORD_SIZE`, `FIELDS` (`{ name, field: {at, size} }`), `LETTERS_AT` (offset of the game's letter graphics/code table, if needed) with comments pointing to the notes.
- [ ] Findings reported to the controller before Task 3 starts.

**Verify:** notes reviewed by the controller; `npx vitest run` still passes

**Steps:**
- [ ] Start `npx vite --port 5191 --strictPort`, open `tools/feel-measure.html?rom=MattsHomegrownRom.nes`.
- [ ] Find the table by searching the ROM for the 16-byte stride pattern described in the team-patch spec (starters 0-7, pinch hitters 8-11, pitchers 12-15; starters' stamina high, relievers' low); confirm by changing one player's name byte and seeing it on the batter display.
- [ ] Confirm each field as listed above; write each result (address, size, range seen across all 160, effect) to the notes in our own words.
- [ ] Write `src/ratings/rbi-layout.js`; commit `docs: R.B.I. player record findings`.

```json:metadata
{"files": ["docs/rbi-ratings-notes.md", "src/ratings/rbi-layout.js"], "verifyCommand": "npx vitest run", "acceptanceCriteria": ["record table, fields and encodings documented", "each hidden value confirmed or marked unconfirmed", "pitcher batting values answered", "rbi-layout.js exports offsets only"], "requiresUserVerification": false}
```

---

### Task 3: Research the live game state in RAM (with owner gate)

**Goal:** Know where RAM holds who is batting and pitching, the new-batter moment, the first pitch, the timeout
screen, the pitcher's stamina, used players and the human's side.

**Files:**
- Modify: `docs/rbi-ratings-notes.md`, `src/ratings/rbi-layout.js` (add `RAM` addresses)

**Acceptance Criteria:**
- [ ] Addresses (and value meanings) for: batting team (0/1), current lineup position and player slot of the batter,
      current pitcher slot per team, a value that changes when a new batter steps in, a value showing the first pitch
      of the at-bat has been thrown (or a pitch count), the timeout screen being up, the current pitcher's remaining
      stamina and its starting value, ball-in-play / between-innings / menu screens, used players (if tracked).
- [ ] Human side: confirm how `$0115` (side) and `$C5/$C6` (controller types, 0 = human) map to the batting team.
- [ ] Each found with `ram.record(n)` + `changedAddrs` over scripted at-bats and timeouts, then confirmed by watching
      the value across at least 3 at-bats and 2 pitching changes.
- [ ] Anything not found is listed as "not found"; the display then leaves that feature out (spec rule).
- [ ] **Owner gate:** if stamina, the new-batter moment or the timeout screen cannot be found, the controller tells
      the owner what that removes and asks how to proceed before Task 7.

**Verify:** notes reviewed by the controller

**Steps:**
- [ ] Record RAM across: a full at-bat (pitch by pitch), a new batter, a timeout (Start) and resume, a pitching change,
      a pinch hitter, an inning change.
- [ ] Narrow candidates with `changedAddrs`, confirm with `ram.read` over repeated situations.
- [ ] Add `export const RAM = { battingTeam, batterSlot: [..], pitcherSlot: [..], newBatter, pitchCount, timeout, stamina, staminaStart, phase, used }` (null for not found) to `rbi-layout.js`; commit `docs: R.B.I. live game state findings`.

```json:metadata
{"files": ["docs/rbi-ratings-notes.md", "src/ratings/rbi-layout.js"], "verifyCommand": "npx vitest run", "acceptanceCriteria": ["RAM addresses documented and in rbi-layout.js", "not-found items listed", "owner asked if a core item is missing"], "requiresUserVerification": false}
```

---

### Task 4: Read players from ROM and decode game state

**Goal:** Pure readers: `readPlayers(romBytes)` and `readGameState(ramBytes)`.

**Files:**
- Create: `src/ratings/rom-players.js`, `src/ratings/game-state.js`
- Test: `tests/ratings/rom-players.test.js`, `tests/ratings/game-state.test.js`

**Acceptance Criteria:**
- [ ] `readPlayers(bytes)` → array of 160 `{ team, slot, role: 'hitter'|'bench'|'pitcher', name, bats|throws, avg, hr, contact, power, speed, era, speeds: [slow, normal, fast], curve, stamina, sinker }` using `rbi-layout.js` only (fields absent for the role are `null`).
- [ ] Names decoded with the rule from the notes.
- [ ] `readGameState(ram)` → `{ phase: 'atbat'|'play'|'timeout'|'other', batting: 0|1, batter: {team, slot}, pitcher: {team, slot}, pitches, stamina, staminaStart, used: Set|null, humanTeam: 0|1|null }`; any address `null` in `RAM` gives `null` for that field.
- [ ] Tests build synthetic ROM/RAM bytes at the layout's offsets (no R.B.I. data).

**Verify:** `npx vitest run tests/ratings` → pass

**Steps:**
- [ ] **Step 1: failing tests**, e.g.:

```js
import { describe, it, expect } from 'vitest'
import { makeTestRom } from '../fixtures/make-test-rom.js'
import { PLAYER_TABLE, RECORD_SIZE, FIELDS } from '../../src/ratings/rbi-layout.js'
import { readPlayers } from '../../src/ratings/rom-players.js'

it('reads contact and power for team 2, slot 3', () => {
  const rom = makeTestRom({ prgBanks: 4, chrBanks: 4, mapper: 4, fill: 0 })
  const at = PLAYER_TABLE + (2 * 16 + 3) * RECORD_SIZE
  rom[at + FIELDS.contact.at] = 9
  rom[at + FIELDS.power.at] = 0x34; rom[at + FIELDS.power.at + 1] = 0x12
  const p = readPlayers(rom).find((q) => q.team === 2 && q.slot === 3)
  expect(p.contact).toBe(9)
  expect(p.power).toBe(0x1234) // byte order per notes; adjust the expectation to the documented order
  expect(p.role).toBe('hitter')
})
```

  and for `readGameState`: a 0x800 array with `RAM.timeout` set gives `phase: 'timeout'`; with `RAM.stamina = null` the result has `stamina: null`.
- [ ] **Step 2:** run, expect FAIL. **Step 3:** implement both modules (each field read via `FIELDS`/`RAM`, roles from slot: 0-7 hitter, 8-11 bench, 12-15 pitcher). **Step 4:** pass. **Step 5:** commit `feat(ratings): read players from ROM and game state from RAM`.

```json:metadata
{"files": ["src/ratings/rom-players.js", "src/ratings/game-state.js", "tests/ratings/rom-players.test.js", "tests/ratings/game-state.test.js"], "verifyCommand": "npx vitest run tests/ratings", "acceptanceCriteria": ["readPlayers returns 160 records via rbi-layout", "readGameState decodes phase/batter/pitcher/stamina, null when unknown", "synthetic test data only"], "requiresUserVerification": false}
```

---

### Task 5: Real stats data

**Goal:** `data/rbi-stats.json` with our real stats per roster slot.

**Files:**
- Create: `scripts/build-rbi-stats.mjs`, `data/rbi-stats.json`
- Modify: `package.json` (`"stats": "node scripts/build-rbi-stats.mjs"`)
- Test: `tests/rbi-stats-data.test.js`

**Acceptance Criteria:**
- [ ] Output `{ players: [160] }`, index `team × 16 + slot`, each `null` (unmatched) or
      hitters `{ avg, hr, rbi, ops, sb, cs }` (cs `null` if the season has no CS) /
      pitchers `{ w, l, sv, era, k, whip, role: 'SP'|'RP' }`. No names.
- [ ] Source: `data/rbi-roster-map.json` (`id` = BrID, `season` = BaseballSim folder) and BaseballSim
      `batting.csv` (`AVG`=`BA`, `HR`, `RBI`, `OPS`=`OBP`+`SLG`, `SB`, `CS`) / `pitching.csv` (`W`, `L`, `SV`, `ERA`,
      `WHIP`, K = round(`K/9` × `IP` / 9) with IP's `.1/.2` meaning thirds). Reuse `parseCsv` from `scripts/build-teams.mjs`.
- [ ] Role from R.B.I. slot (12-13 SP, 14-15 RP).
- [ ] A test checks the shape (160 entries, numbers in sane ranges: avg 0-0.5, era 0-15) and the pure row converters
      on hand-written rows.

**Verify:** `npm run stats && npx vitest run tests/rbi-stats-data.test.js` → pass

**Steps:**
- [ ] **Step 1: failing test** for `hitterStats({ BA: '0.29', OBP: '0.348', SLG: '0.457', HR: '22', RBI: '100', SB: '5', CS: '2' })` → `{ avg: 0.29, hr: 22, rbi: 100, ops: 0.805, sb: 5, cs: 2 }` and `pitcherStats({ W: '17', L: '9', SV: '0', ERA: '3.04', WHIP: '1.18', 'K/9': '7.1', IP: '200.2' }, 'SP')` → `k: 158` (200⅔ × 7.1 / 9 = 158.3).
- [ ] **Step 2-4:** implement, run, pass; run the script (local only: BaseballSim at `C:/Users/matty/BaseballSim/data/teams`, path as optional argument like `build-rbi-ratings.mjs`).
- [ ] **Step 5:** commit script, data and test `feat(ratings): real 1986-87 stats per R.B.I. roster slot`.

```json:metadata
{"files": ["scripts/build-rbi-stats.mjs", "data/rbi-stats.json", "package.json", "tests/rbi-stats-data.test.js"], "verifyCommand": "npx vitest run tests/rbi-stats-data.test.js", "acceptanceCriteria": ["160 entries keyed by slot, no names", "hitter and pitcher fields per spec", "K from K/9 and IP thirds", "converters tested"], "requiresUserVerification": false}
```

---

### Task 6: Grades and view models

**Goal:** A-F grades by rank and the exact rows the cards and roster screen show.

**Files:**
- Create: `src/ratings/grades.js`, `src/ratings/view-model.js`
- Test: `tests/ratings/grades.test.js`, `tests/ratings/view-model.test.js`

**Acceptance Criteria:**
- [ ] `gradeByRank(values)`: higher is better; percentile = (others strictly below + half the others equal) / (count - 1), over non-null values; cut points ≥0.90 A, ≥0.65 B, ≥0.35 C, ≥0.10 D, else F (so ties share a grade and an all-equal group is C); `null` stays `null` (shown as "—").
      ≥0.65 B, ≥0.35 C, ≥0.10 D, else F; ties get the same grade; `null` stays `null` (shown as "—").
- [ ] Populations: Contact/Power/Speed over the 120 hitter+bench records; Velocity (fast speed), Curve, Sinker,
      Stamina over the 40 pitchers; Range (`rbi-ratings.json` speed), Arm, Error (lower drop chance = better) over
      rated non-pitchers. Pitchers: "—" for batting (unless Task 2 found batting values) and fielding.
- [ ] Each grade carries its raw value (for "Show raw values").
- [ ] `batterCard(...)`, `pitcherCard(...)`, `rosterRows(team, tab)` with formatting: AVG `.290`, OPS `.805`,
      SB-CS `5-2` (or `5` if cs null), ERA `2.97`, WHIP `1.18`, W-L `17-9` for SP, `SV 12` for RP, missing stat `—`.
- [ ] Roster rows: Batting = 8 starters in lineup order then 4 bench; Fielding = position from `posmap`, out-of-position
      mark when the player's rated position differs; Pitching = 2 SP then 2 RP.

**Verify:** `npx vitest run tests/ratings` → pass

**Steps:**
- [ ] **Step 1: failing tests**, e.g.:

```js
import { gradeByRank } from '../../src/ratings/grades.js'
it('grades by rank with ties and nulls', () => {
  const v = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, null]
  // shares below/9 for 1..10: 0, .11, .22, .33, .44, .56, .67, .78, .89, 1
  expect(gradeByRank(v).map((g) => g?.grade ?? null)).toEqual(['F', 'D', 'D', 'D', 'C', 'C', 'B', 'B', 'B', 'A', null])
  expect(gradeByRank([5, 5, 5]).map((g) => g.grade)).toEqual(['C', 'C', 'C'])
  expect(gradeByRank([3, 7]).map((g) => [g.grade, g.raw])).toEqual([['F', 3], ['A', 7]])
})
```

- [ ] **Step 2-4:** implement, pass. **Step 5:** commit `feat(ratings): grades and view models`.

```json:metadata
{"files": ["src/ratings/grades.js", "src/ratings/view-model.js", "tests/ratings/grades.test.js", "tests/ratings/view-model.test.js"], "verifyCommand": "npx vitest run tests/ratings", "acceptanceCriteria": ["rank-based A-F with ties and nulls", "populations per spec", "raw values kept", "card and roster rows formatted per spec"], "requiresUserVerification": false}
```

---

### Task 7: When the cards show (controller)

**Goal:** A pure state machine deciding card visibility from game-state snapshots and time.

**Files:**
- Create: `src/ratings/card-controller.js`
- Test: `tests/ratings/card-controller.test.js`

**Acceptance Criteria:**
- [ ] `createCardController({ fadeMs = 5000 })` with `update(state, nowMs)` → `{ show: bool, mode: 'atbat'|'timeout'|null, batter, pitcher }`.
- [ ] New batter (batter changed while `phase === 'atbat'`) → show; hide after the first pitch (`pitches` increased) or `fadeMs`, whichever first.
- [ ] `phase === 'timeout'` → show with `mode: 'timeout'` until the phase changes.
- [ ] `phase` `play` or `other` → hidden.
- [ ] If `pitches` is null (not found), fade by time only; if the new-batter value is null, show on batter change.

**Verify:** `npx vitest run tests/ratings/card-controller.test.js` → pass

**Steps:**
- [ ] **Step 1: failing tests** for: new batter shows; first pitch hides; 5 s hides; timeout shows and stays 60 s; resume hides; ball in play hides; same batter after timeout does not re-show the at-bat card.
- [ ] **Step 2-4:** implement, pass. **Step 5:** commit `feat(ratings): card visibility controller`.

```json:metadata
{"files": ["src/ratings/card-controller.js", "tests/ratings/card-controller.test.js"], "verifyCommand": "npx vitest run tests/ratings/card-controller.test.js", "acceptanceCriteria": ["show on new batter", "hide on first pitch or 5 s", "show during timeout", "hidden during play/other", "degrades when addresses missing"], "requiresUserVerification": false}
```

---

### Task 8: Cards on screen

**Goal:** Batter and pitcher cards drawn beside the game (landscape) or between game and controls (portrait), with fade and a stamina bar.

**Files:**
- Create: `src/ratings/cards.js`
- Modify: `index.html` (add `<div id="ratings-cards"></div>` inside `#play`), `src/styles.css`
- Test: `tests/ratings/cards.test.js` (jsdom)

**Acceptance Criteria:**
- [ ] `mountCards(el)` → `{ render(batterCard, pitcherCard, { mode, raw }), hide(), destroy() }`.
- [ ] Batter card: "AT BAT", name, `POS · bats L`, stats line `AVG · HR · RBI · OPS · SB-CS`, rows Contact/Power/Speed with grade chips (A green … F red; "—" grey); raw value shown beside the chip when `raw`.
- [ ] Pitcher card: "PITCHING", name, `throws R`, `W-L (or SV) · ERA · K · WHIP`, rows Velocity/Curve/Sinker, stamina bar (width = stamina/staminaStart; green >50%, yellow >25%, red), hidden if stamina null.
- [ ] Timeout mode adds a **Full roster** button (`data-action="roster"`).
- [ ] Layout: landscape cards in the side bars between the top buttons (☰, Select/Start) and the stick / A-B; portrait side by side below the game above the controls. Fade with a 0.4 s opacity transition; `pointer-events: none` except the roster button.
- [ ] Never covers the game picture (check at 915×412 and 412×915 in the PC check, Task 11).

**Verify:** `npx vitest run tests/ratings/cards.test.js` → pass

**Steps:**
- [ ] **Step 1: failing tests**: render puts the name, `.290`, three chips; `raw: true` shows raw numbers; timeout mode has the roster button; stamina null hides the bar.
- [ ] **Step 2-4:** implement DOM + CSS (reuse the mockup layout at `.superpowers/ratings-card-mockup.png`), pass. **Step 5:** commit `feat(ratings): batter and pitcher cards`.

```json:metadata
{"files": ["src/ratings/cards.js", "index.html", "src/styles.css", "tests/ratings/cards.test.js"], "verifyCommand": "npx vitest run tests/ratings/cards.test.js", "acceptanceCriteria": ["cards show spec content", "grade chips and raw values", "stamina bar", "roster button in timeout", "landscape/portrait placement without covering the game"], "requiresUserVerification": false}
```

---

### Task 9: Roster screen

**Goal:** A dialog with tabs Batting · Fielding · Pitching, team switch, highlights.

**Files:**
- Create: `src/ratings/roster.js`
- Modify: `index.html` (add `<dialog id="roster" class="menu"></dialog>`), `src/styles.css`
- Test: `tests/ratings/roster.test.js` (jsdom)

**Acceptance Criteria:**
- [ ] `openRoster({ teams, humanTeam, battingTeam, current, used, raw, onClose })`.
- [ ] Tabs always in order Batting, Fielding, Pitching; opens on Batting if the human's team is batting, Pitching if fielding (Batting when `humanTeam` is null).
- [ ] Opens on the human's team (team 0 if null) with a switch to the other team.
- [ ] Columns: Batting = Pos, Name, B, AVG, HR, RBI, OPS, SB-CS, CON, POW, SPD; Fielding = Pos (out-of-position mark), Name, RNG, ARM, ERR; Pitching = Name, T, W-L/SV, ERA, K, WHIP, VEL, CRV, SNK, STA (+ live bar for the pitcher in the game).
- [ ] Current batter and pitcher rows highlighted; used players greyed when `used` is a Set.
- [ ] Close returns to the game's timeout screen (game stays paused while open: `emu.pause()` / `resume()` by the caller).

**Verify:** `npx vitest run tests/ratings/roster.test.js` → pass

**Steps:**
- [ ] **Step 1: failing tests**: tab order; default tab both ways; team switch; highlight; greyed when used given; no greying when `used` null.
- [ ] **Step 2-4:** implement, pass. **Step 5:** commit `feat(ratings): roster screen`.

```json:metadata
{"files": ["src/ratings/roster.js", "index.html", "src/styles.css", "tests/ratings/roster.test.js"], "verifyCommand": "npx vitest run tests/ratings/roster.test.js", "acceptanceCriteria": ["tabs in fixed order with correct default", "team switch", "columns per spec", "highlights and greying", "pause while open"], "requiresUserVerification": false}
```

---

### Task 10: Wire into the app and menu

**Goal:** Cards and roster run during play; menu switches for cards and raw values.

**Files:**
- Create: `src/ratings/index.js`
- Modify: `src/app.js`, `index.html`
- Test: `tests/ratings/index.test.js`

**Acceptance Criteria:**
- [ ] `startRatings({ emu, romBytes, crc, settings })` → `{ stop() }`; only when `crc === PATCHABLE_CRC` (recognised ROM); otherwise does nothing.
- [ ] Reads players once from the **unpatched** ROM bytes (`rom.bytes`), RAM via `emu.ram()`; polls every 100 ms (not every frame) while the game runs; stops on `stopGame`, re-locates RAM after `loadState`/`reset`.
- [ ] If RAM can't be located: no cards, no errors.
- [ ] Menu: new "Ratings" row with `ratings-cards` (default on) and `ratings-raw` (default off). `renderMenu`'s default becomes a lookup `{ forceTouch: false, 'ratings-raw': false }` instead of the `forceTouch` special case. Changing either applies immediately.
- [ ] Full roster button pauses the emulator and opens the roster; closing resumes.
- [ ] Works with all defense fixes on or off.

**Verify:** `npx vitest run` → all pass; `npm run build` → ok

**Steps:**
- [ ] **Step 1: failing tests** with a fake `emu` (`ram()` returning a scripted RAM sequence) and a synthetic ROM: unknown CRC starts nothing; new batter in the RAM script makes `#ratings-cards` visible; `ratings-cards` off keeps it hidden.
- [ ] **Step 2-4:** implement, pass; `npm run build`.
- [ ] **Step 5:** commit `feat(ratings): show ratings during play, menu switches`.

```json:metadata
{"files": ["src/ratings/index.js", "src/app.js", "index.html", "tests/ratings/index.test.js"], "verifyCommand": "npx vitest run && npm run build", "acceptanceCriteria": ["only for recognised ROM", "polls RAM at 100 ms, stops cleanly", "menu switches with correct defaults", "roster pauses/resumes", "independent of defense fixes"], "requiresUserVerification": false}
```

---

### Task 11: PC check in the emulator

**Goal:** Confirm timing and layout in the real game before publishing.

**Files:** notes only (`docs/rbi-ratings-notes.md`, section "PC check")

**Acceptance Criteria:**
- [ ] In the app on the PC (`npx vite --port 5191`), with the owner's ROM: cards appear for each new batter (5 at-bats), fade at the first pitch, return on timeout with the roster button, hide during play and between innings.
- [ ] Roster opens on the right tab for batting and fielding; names, stats and grades match the notes for 3 sample players.
- [ ] Screenshots at 915×412 and 412×915 kept in `.superpowers/` only (never committed or sent): cards don't cover the game.
- [ ] No extra slowdown: frame pacing compared with cards off (same saved state, 600 frames).

**Verify:** controller reviews the notes

**Steps:**
- [ ] Run the checks above; record results; fix anything found via the owning task's implementer.

```json:metadata
{"files": ["docs/rbi-ratings-notes.md"], "verifyCommand": "", "acceptanceCriteria": ["timing correct over 5 at-bats", "roster default tab and data correct", "layout checked both orientations", "no added slowdown"], "requiresUserVerification": false}
```

---

### Task 12: Publish and owner sign-off

**Goal:** Ratings live on the site; the owner approves on the phone.

**Files:** none

**Acceptance Criteria:**
- [ ] Final code review of the branch is clean; `npx vitest run` and `npm run build` pass.
- [ ] Merged to `main` (fast-forward) and pushed; the new bundle hash is live on
      `https://baseballmanagergame-oss.github.io/ops-baseball/sw.js`.
- [ ] Owner sign-off below.

**Verify:** live hash matches the build

**Steps:**
- [ ] `npx vitest run && npm run build; git checkout -q main && git merge -q --ff-only rbi-ratings && git push -q origin main && git checkout -q rbi-ratings`, then poll `sw.js` for the new `main-*.js` hash.

**User Verification Required:**
Before marking this task complete, you MUST call AskUserQuestion:
```yaml
AskUserQuestion:
  question: "Ratings are live (close and reopen the app, maybe twice). In a few at-bats on your phone, in landscape and portrait: do the batter and pitcher cards show and fade at the right moments, come back on timeout, and are they easy to read? Does the Full roster screen work?"
  header: "Verification"
  options:
    - label: "Looks good"
      description: "Sign off on in-game ratings"
    - label: "Needs changes"
      description: "Tell me what to change and I'll fix it and republish"
```

```json:metadata
{"files": [], "verifyCommand": "npx vitest run && npm run build", "acceptanceCriteria": ["final review clean", "published and live", "owner signs off on phone"], "requiresUserVerification": true, "userVerificationPrompt": "Ratings are live (close and reopen the app, maybe twice). In a few at-bats on your phone, in landscape and portrait: do the batter and pitcher cards show and fade at the right moments, come back on timeout, and are they easy to read? Does the Full roster screen work?"}
```
