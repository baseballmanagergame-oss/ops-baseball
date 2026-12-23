# R.B.I. Defense Phase 0b (Fixes, part 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the two small defense fixes (throws that carry, computer grounder tweaks) as switchable in-memory ROM patches, get the owner's phone sign-off on each, and do the investigation needed to plan the two larger fixes (defensive ratings, assisted fielder control).

**Architecture:** Each fix is a small module in `src/patches/` exporting `{ id, label, patches }` where `patches` is a list of `{ offset, bytes }` (our own values only). `src/patches/index.js` lists the fixes and `buildPatches(crc, enabled)` returns the patches for enabled fixes only when the ROM's CRC is the known licensed R.B.I. (`3C5C81D4`); any other ROM gets none. `src/app.js` applies them through the existing `applyPatches` at launch, and the pause menu gets one checkbox per fix (stored as settings `fix-<id>`, default on, taking effect the next time a game starts).

**Tech Stack:** Vite 7 PWA, plain ES modules, Vitest 3 (jsdom), Nostalgist (fceumm). Research tools: `tools/disasm6502.mjs`, `tools/feel-measure.html` (`ram`, `?patch=`).

**User Verification:** YES — the owner playtests each fix on the phone and signs off (Task 5 throws, Task 6 grounders). Ratings and assisted control get their own sign-offs in the next plan.

**Ground rules:**
- No ROM in git or the build (`scripts/check-no-rom.mjs` must pass). Patch modules hold only our new values and file offsets, never bytes copied from the game.
- Research findings go in `docs/rbi-fielding-notes.md` in our own words; no disassembly listings or dumps.
- Background facts (from `docs/rbi-fielding-notes.md`): throw arc = base angle + distance/32, clamped min..max; base angle byte at file `0xCF87`, max angle bytes at `0xCF96` and `0xCF9A`; experiment E2 (base +1, max 0x2A) made all infield throws arrive in the air, but some long throws went too high, so this plan uses max 0x29. Computer fielding: the lead used after the ball lands is the byte at `0x2767` (E3 tried 0x20 = 32 frames); the re-plan interval is the operand of an `AND` at `0x273B` (0x07 = every 8 frames; 0x03 = every 4, 0x01 = every 2).

---

### Task 1: Patch registry and the throw-arc fix

**Goal:** `src/patches/` with the registry and the first fix, fully unit-tested.

**Files:**
- Create: `src/patches/index.js`, `src/patches/throw-arc.js`
- Test: `tests/patches.test.js`

**Acceptance Criteria:**
- [ ] `buildPatches('3C5C81D4', {})` returns the throw-arc patches (fixes default on).
- [ ] `buildPatches('3C5C81D4', { 'throw-arc': false })` returns `[]`.
- [ ] `buildPatches('DEADBEEF', {})` returns `[]` (unknown ROM, nothing patched).
- [ ] Throw-arc writes exactly: `0xCF87 ← 0x21`, `0xCF96 ← 0x29`, `0xCF9A ← 0x29`, and nothing else.
- [ ] Every fix has a unique `id` and a non-empty `label`.

**Verify:** `npx vitest run tests/patches.test.js` → all pass

**Steps:**

- [ ] **Step 1: Write the failing test** — `tests/patches.test.js`

```js
import { test, expect } from 'vitest'
import { FIXES, buildPatches, PATCHABLE_CRC } from '../src/patches/index.js'
import { applyPatches } from '../src/rom-patcher.js'

const byId = (id) => FIXES.find((f) => f.id === id)

test('fixes have unique ids and labels', () => {
  const ids = FIXES.map((f) => f.id)
  expect(new Set(ids).size).toBe(ids.length)
  for (const f of FIXES) expect(f.label.length).toBeGreaterThan(0)
})

test('only the known R.B.I. ROM is patched', () => {
  expect(PATCHABLE_CRC).toBe('3C5C81D4')
  expect(buildPatches('DEADBEEF', {})).toEqual([])
})

test('fixes are on by default and can be switched off', () => {
  expect(buildPatches(PATCHABLE_CRC, {})).toEqual(expect.arrayContaining(byId('throw-arc').patches))
  expect(buildPatches(PATCHABLE_CRC, { 'throw-arc': false })).not.toEqual(expect.arrayContaining(byId('throw-arc').patches))
})

test('throw-arc raises the base angle one step and the maximum one step', () => {
  expect(byId('throw-arc').patches).toEqual([
    { offset: 0xcf87, bytes: [0x21] },
    { offset: 0xcf96, bytes: [0x29] },
    { offset: 0xcf9a, bytes: [0x29] },
  ])
})

test('throw-arc touches only its three bytes', () => {
  const rom = new Uint8Array(0x18010)
  const out = applyPatches(rom, byId('throw-arc').patches)
  const changed = [...out.keys()].filter((i) => out[i] !== rom[i])
  expect(changed).toEqual([0xcf87, 0xcf96, 0xcf9a])
})
```

- [ ] **Step 2: Run to verify failure:** `npx vitest run tests/patches.test.js` → FAIL (module not found).

- [ ] **Step 3: Implement**

`src/patches/throw-arc.js`:

```js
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
```

`src/patches/index.js`:

```js
// Defense fixes for R.B.I. Baseball, applied in memory at launch. Only our own values; the owner's ROM file is
// never changed, and any ROM other than the known licensed release is left alone.
import { throwArc } from './throw-arc.js'

export const PATCHABLE_CRC = '3C5C81D4'
export const FIXES = [throwArc]

// enabled: { [fixId]: boolean }; a fix that isn't listed counts as on.
export function buildPatches(crc, enabled = {}) {
  if (crc !== PATCHABLE_CRC) return []
  return FIXES.filter((f) => enabled[f.id] !== false).flatMap((f) => f.patches)
}
```

- [ ] **Step 4: Run tests:** `npx vitest run tests/patches.test.js` → PASS; `npx vitest run` → all pass.
- [ ] **Step 5: Commit**

```bash
git add src/patches/index.js src/patches/throw-arc.js tests/patches.test.js
git commit -m "feat(patches): fix registry and throws-carry patch"
```

```json:metadata
{"files": ["src/patches/index.js", "src/patches/throw-arc.js", "tests/patches.test.js"], "verifyCommand": "npx vitest run tests/patches.test.js", "acceptanceCriteria": ["known CRC gets patches, unknown gets none", "fixes default on and switch off", "throw-arc writes exactly 0xCF87=0x21, 0xCF96=0x29, 0xCF9A=0x29", "unique ids and labels"], "requiresUserVerification": false}
```

---

### Task 2: Apply fixes at launch, with menu switches

**Goal:** The app patches the ROM copy at launch with the enabled fixes, and the pause menu has a checkbox per fix.

**Files:**
- Modify: `src/app.js` (imports; `launch()` around line 113; `renderMenu()` settings loop around line 200; menu `change` handler around line 216)
- Modify: `index.html` (pause menu, after the `toggles` row)

**Acceptance Criteria:**
- [ ] `launch()` calls `applyPatches(rom.bytes, buildPatches(rom.crc, enabled))`, where `enabled[id]` comes from setting `fix-<id>` (default true).
- [ ] The pause menu shows a "Defense fixes" row with one checkbox per fix (label from the fix), plus the note "Takes effect next time a game starts."
- [ ] Toggling saves the setting (via the existing `data-setting` change handler).
- [ ] `npx vitest run` passes; `npm run build` ends with `check-no-rom: ok`.

**Verify:** `npx vitest run && npm run build` → all pass, `check-no-rom: ok`

**Steps:**

- [ ] **Step 1:** In `src/app.js` add the import after the `applyPatches` import:

```js
import { FIXES, buildPatches } from './patches/index.js'
```

- [ ] **Step 2:** In `launch()`, replace `const romBytes = applyPatches(rom.bytes, [])` with:

```js
      const enabled = {}
      for (const f of FIXES) enabled[f.id] = await store.getSetting(`fix-${f.id}`, true)
      const romBytes = applyPatches(rom.bytes, buildPatches(rom.crc, enabled))
```

- [ ] **Step 3:** In `index.html`, after the `<div class="menu-row toggles">…</div>` block inside `<dialog id="menu">`, add:

```html
    <div class="menu-row toggles" id="fixes">
      <strong>Defense fixes</strong>
      <small>Takes effect next time a game starts.</small>
    </div>
```

- [ ] **Step 4:** In `renderMenu()`, just before the `for (const input of menu.querySelectorAll('[data-setting]'))` loop, add (builds the checkboxes once; the existing loop then sets them from settings, defaulting to on):

```js
    const fixBox = $('#fixes')
    if (!fixBox.querySelector('input')) {
      for (const f of FIXES) {
        const label = document.createElement('label')
        label.innerHTML = `<input type="checkbox" data-setting="fix-${f.id}" /> `
        label.append(f.label)
        fixBox.append(label)
      }
    }
```

The existing change handler already saves any `data-setting` checkbox, so nothing else is needed there.

- [ ] **Step 5:** Run `npx vitest run` → all pass; `npm run build` → `check-no-rom: ok`.
- [ ] **Step 6: Commit**

```bash
git add src/app.js index.html
git commit -m "feat(app): apply defense fixes at launch, with switches in the pause menu"
```

```json:metadata
{"files": ["src/app.js", "index.html"], "verifyCommand": "npx vitest run && npm run build", "acceptanceCriteria": ["launch applies buildPatches(rom.crc, enabled)", "menu shows one checkbox per fix with note", "toggle saved as fix-<id>, default on", "tests and build pass"], "requiresUserVerification": false}
```

---

### Task 3: Computer grounder tweaks

**Goal:** A second fix that makes the computer lead rolling balls and re-plan more often, tuned by measurement.

**Files:**
- Create: `src/patches/grounder-ai.js`
- Modify: `src/patches/index.js` (add to `FIXES`)
- Modify: `tests/patches.test.js` (add tests)
- Modify: `docs/rbi-fielding-notes.md` (add an "E4 grounder tweaks" result under "Fix experiments")

**Acceptance Criteria:**
- [ ] `grounder-ai` writes exactly `0x2767 ← lead` and `0x273B ← replanMask`, with the values chosen in Step 4 (starting values: lead 0x20, replanMask 0x03).
- [ ] Measured in WATCH mode in the local tool, with throw-arc also applied: at least 5 infield grounders observed with and without the fix; the notes record how many got a real attempt (a fielder reaches the ball's path before it passes) in each case.
- [ ] The computer doesn't become perfect: note any grounder that should have been a hit but was fielded.

**Verify:** `npx vitest run tests/patches.test.js` → all pass; the notes contain the E4 table.

**Steps:**

- [ ] **Step 1: Add the failing test** to `tests/patches.test.js`:

```js
test('grounder-ai sets the post-landing lead and the re-plan interval', () => {
  const f = byId('grounder-ai')
  expect(f.patches.map((p) => p.offset)).toEqual([0x2767, 0x273b])
  const [lead, mask] = f.patches.map((p) => p.bytes[0])
  expect(lead).toBeGreaterThan(0)
  expect([0x00, 0x01, 0x03]).toContain(mask) // re-plan every 1, 2 or 4 frames (game default is every 8)
})
```

- [ ] **Step 2:** `npx vitest run tests/patches.test.js` → FAIL.

- [ ] **Step 3: Implement** `src/patches/grounder-ai.js`:

```js
// Computer fielding on grounders: once the ball has landed, aim ahead of it instead of at where it is now,
// and re-plan more often than every 8 frames. Offsets are file offsets in the licensed R.B.I. ROM.
export const grounderAi = {
  id: 'grounder-ai',
  label: 'Computer plays grounders',
  patches: [
    { offset: 0x2767, bytes: [0x20] }, // lead after landing, in frames
    { offset: 0x273b, bytes: [0x03] }, // re-plan when (frame AND this) = 0: every 4 frames
  ],
}
```

and in `src/patches/index.js`: `import { grounderAi } from './grounder-ai.js'` and `export const FIXES = [throwArc, grounderAi]`. Run tests → PASS.

- [ ] **Step 4: Measure and tune (local only).** Start `npx vite --port 5191 --strictPort` in the background; bring Chrome to the front; open `http://localhost:5191/tools/feel-measure.html?rom=MattsHomegrownRom.nes&patch=CF87:21,CF96:29,CF9A:29` (throw-arc only) and start WATCH mode (after ~8 s: tap select, select, start; A; right; A; A; A — short 150 ms taps). Then `await ram.locate()`. Watch for infield grounders (ball state `$0451` goes 3 → 4/5 with low height and the ball inside the infield) and count real attempts for at least 5. Repeat with `&patch=CF87:21,CF96:29,CF9A:29,2767:20,273B:03`. If attempts don't clearly improve, try `273B:01`, then lead `2767:10` or `2767:30`; keep the smallest change that clearly helps. Update the two values in `grounder-ai.js` to the chosen ones, re-run tests. Record a table under "E4 grounder tweaks" in `docs/rbi-fielding-notes.md`: setting | grounders | real attempts | outs | notes. Stop only the dev server you started.
- [ ] **Step 5: Commit**

```bash
git add src/patches/grounder-ai.js src/patches/index.js tests/patches.test.js docs/rbi-fielding-notes.md
git commit -m "feat(patches): computer leads and re-plans on grounders (measured)"
```

```json:metadata
{"files": ["src/patches/grounder-ai.js", "src/patches/index.js", "tests/patches.test.js", "docs/rbi-fielding-notes.md"], "verifyCommand": "npx vitest run tests/patches.test.js", "acceptanceCriteria": ["grounder-ai writes only 0x2767 and 0x273B", "values chosen by measurement over >=5 infield grounders each way", "E4 table in notes", "computer not perfect"], "requiresUserVerification": false}
```

---

### Task 4: Publish for the phone playtest

**Goal:** Put both fixes on the live site so the owner can try them on the phone.

**Files:** none (merge and push)

**Acceptance Criteria:**
- [ ] `npx vitest run` and `npm run build` pass on the branch.
- [ ] Branch merged into `main` (fast-forward if possible) and pushed; GitHub Pages serves the new build (the `main-*.js` named in the live `sw.js` matches `dist/assets`).
- [ ] The owner is told the link, to close and reopen the app, that both fixes are on by default, and where the switches are (☰ → Defense fixes).

**Verify:** live check as in the criteria.

**Steps:**
- [ ] **Step 1:** `npx vitest run && npm run build`.
- [ ] **Step 2:** `git checkout main && git merge --ff-only rbi-defense-p0 && git push origin main && git checkout rbi-defense-p0` (if fast-forward fails, `git merge --no-ff rbi-defense-p0 -m "Merge rbi-defense-p0: defense fixes part 1"`).
- [ ] **Step 3:** Poll `https://baseballmanagergame-oss.github.io/ops-baseball/sw.js` every 30 s (up to ~6 min) until the `main-*.js` name it lists matches the one in `dist/assets`.

```json:metadata
{"files": [], "verifyCommand": "npx vitest run && npm run build", "acceptanceCriteria": ["tests and build pass", "merged to main and pushed", "live sw.js lists the new main bundle", "owner told how to test"], "requiresUserVerification": false}
```

---

### Task 5: Owner sign-off — throws carry

**Goal:** The owner confirms throws now reach bases in the air and feel right.

**Files:** none

**Acceptance Criteria:**
- [ ] The owner has played at least a few innings with "Throws carry to the base" on, and compared with it off if they wish.

**User Verification Required:**
Before marking this task complete, you MUST call AskUserQuestion:
```yaml
AskUserQuestion:
  question: "On your phone, with 'Throws carry to the base' on: do throws now reach the base in the air and feel right (not too high or floaty)?"
  header: "Verification"
  options:
    - label: "Throws feel right"
      description: "Sign off on the throws fix"
    - label: "Needs tuning"
      description: "Tell me what's off (too high, too low, outfield throws, speed) and I'll adjust and republish"
```

**If "Needs tuning":** adjust the three values in `src/patches/throw-arc.js` (and its test) per the feedback, re-measure in the local tool, republish (Task 4 steps), and ask again.

```json:metadata
{"files": [], "verifyCommand": "", "acceptanceCriteria": ["owner signs off on throws fix"], "requiresUserVerification": true, "userVerificationPrompt": "On your phone, with 'Throws carry to the base' on: do throws now reach the base in the air and feel right (not too high or floaty)?"}
```

---

### Task 6: Owner sign-off — computer grounders

**Goal:** The owner confirms the computer now makes real attempts on routine grounders without becoming unbeatable.

**Files:** none

**Acceptance Criteria:**
- [ ] The owner has batted against the computer with "Computer plays grounders" on.

**User Verification Required:**
Before marking this task complete, you MUST call AskUserQuestion:
```yaml
AskUserQuestion:
  question: "Batting against the computer with 'Computer plays grounders' on: do its fielders now go after routine grounders, while hits still get through?"
  header: "Verification"
  options:
    - label: "Grounders feel right"
      description: "Sign off on the computer grounder fix"
    - label: "Needs tuning"
      description: "Tell me what's off (still ignores grounders, or too good) and I'll adjust and republish"
```

**If "Needs tuning":** change the lead/re-plan values in `src/patches/grounder-ai.js` per the feedback, re-measure (Task 3 Step 4), republish, and ask again.

```json:metadata
{"files": [], "verifyCommand": "", "acceptanceCriteria": ["owner signs off on grounder fix"], "requiresUserVerification": true, "userVerificationPrompt": "Batting against the computer with 'Computer plays grounders' on: do its fielders now go after routine grounders, while hits still get through?"}
```

---

### Task 7: Investigate defensive ratings (research)

**Goal:** Find everything needed to write the ratings fix: where to hook in after the fielder reset, free ROM space, and where per-player values can come from.

**Files:**
- Modify: `docs/rbi-fielding-notes.md` (new section "Ratings fix design")

**Acceptance Criteria:**
- [ ] The reset routine (6:`D973` per the notes) is described: where it loads run speed (+9) and arm (+A) per fielder, and a safe point to add a call afterwards.
- [ ] Free space found and verified unused: in the fixed banks (6/7) or a reachable bank, with its size and how it was shown to be unused (e.g. no xrefs into it, filled with one repeated value, and a `?patch=` filling it with BRK doesn't break 2 minutes of WATCH play).
- [ ] How to know which player is at each position during fielding (the RAM that maps positions to roster slots, if any) — or a statement that it must be built from the lineup data at `$0600`-area / team `$0116/$0117`.
- [ ] Team error-rate table order mapped to team numbers (0 = Ca … 9 = Na).
- [ ] A proposed design in plain words: hook, table layout (per team slot × 16 players: run speed, arm), and the expected size; plus the risks.

**Verify:** the new section exists; `git status` shows only the notes changed.

**Steps:**
- [ ] **Step 1:** `node tools/disasm6502.mjs roms/MattsHomegrownRom.nes dis 6 D973 80` and follow it; xref `$0480`-area record writes and the per-position table read.
- [ ] **Step 2:** Find runs of a repeated byte (e.g. `FF` or `00`) of 64+ bytes in each PRG bank with a small Node one-off (printed only); xref the candidate addresses; confirm with the BRK-fill test in the local tool.
- [ ] **Step 3:** In WATCH mode, find where the current fielding team's lineup (who plays which position) lives in RAM (compare with the pitcher/batter areas `$0600`–`$063D` and the lineup screen).
- [ ] **Step 4:** Map the error-rate entries to teams by patching one entry to 0x00/0xFF in turn and watching fly-ball errors for a known team, or by matching the order to `$0116/$0117` values from the code that indexes it.
- [ ] **Step 5:** Write the section; commit:

```bash
git add docs/rbi-fielding-notes.md
git commit -m "docs: design notes for the defensive ratings fix"
```

```json:metadata
{"files": ["docs/rbi-fielding-notes.md"], "verifyCommand": "git status --short", "acceptanceCriteria": ["reset routine and hook point described", "free space found and verified", "position-to-player mapping found or derivation stated", "error-rate table mapped to teams", "plain-language design with size and risks"], "requiresUserVerification": false}
```

---

### Task 8: Investigate assisted fielder control (research)

**Goal:** Find what's needed for the owner's preferred control: the game picks the fielder who should play the ball, the human steers only that one, and the others go to their positions or bases on their own.

**Files:**
- Modify: `docs/rbi-fielding-notes.md` (new section "Assisted control design")

**Acceptance Criteria:**
- [ ] In human play (1P, the owner's side fielding), the per-fielder state that decides "follows the pad" vs. "goes to a base/spot" is identified (record bytes and the routine that sets them; the notes point at the zone table at 7:`EA33` / `$9EE6` and the d-pad copy at `$0128`).
- [ ] A way to pick one fielder (e.g. the nearest to the ball's predicted landing point, reusing the computer AI's choice at 1:`A6A9`) and put every other chaser into "go to own spot".
- [ ] An in-memory experiment (RAM pokes during a play, or a small `?patch=`) showing only one fielder following the pad while the others hold or cover, with what happened.
- [ ] A proposed design in plain words, its size (bytes of new code, where it fits), how the human switches fielder if the pick is wrong (or whether that's needed), and the risks (computer side shares this code).

**Verify:** the new section exists; `git status` shows only the notes changed.

**Steps:**
- [ ] **Step 1:** Start a 1P game in the local tool with controller 1 fielding (pick the home team for player 1 so the computer bats first), `await ram.locate()`, and record fielder record states (+C, +D and the state byte the notes call "move with pad") during several balls in play while holding a direction.
- [ ] **Step 2:** Read the routines that set those states (xref the bytes) and the zone table code at 7:`EA33`.
- [ ] **Step 3:** Experiment: at the moment a ball is hit, poke the other chasers' state to "go to own spot" and watch whether only the chosen fielder follows the pad.
- [ ] **Step 4:** Write the section; commit:

```bash
git add docs/rbi-fielding-notes.md
git commit -m "docs: design notes for assisted fielder control"
```

```json:metadata
{"files": ["docs/rbi-fielding-notes.md"], "verifyCommand": "git status --short", "acceptanceCriteria": ["follow-pad vs go-to-spot state identified in human play", "single-fielder pick method", "in-memory experiment result", "plain-language design with size, switching and risks"], "requiresUserVerification": false}
```

---

### Task 9: Plan part 2

**Goal:** Turn Tasks 7–8 into the implementation plan for defensive ratings and assisted control.

**Files:**
- Create: `docs/superpowers/plans/2026-12-<dd>-rbi-defense-p0b2-ratings-assist.md` and its `.tasks.json`

**Acceptance Criteria:**
- [ ] Written with `superpowers-extended-cc:writing-plans` from the two new note sections.
- [ ] Ratings and assisted control are each a switchable fix in `src/patches/` (registered in `FIXES`, gated by the CRC), with unit tests and their own owner phone sign-off task.
- [ ] Ratings source for R.B.I.'s own rosters stated (e.g. BaseballSim ratings matched by player and season, or neutral defaults), ready to carry into the team patch later.

**Verify:** the plan file exists with a `requiresUserVerification: true` task per fix.

```json:metadata
{"files": ["docs/superpowers/plans/"], "verifyCommand": "", "acceptanceCriteria": ["plan written via writing-plans", "each fix switchable, CRC-gated, unit-tested", "owner sign-off task per fix", "ratings source stated"], "requiresUserVerification": false}
```
