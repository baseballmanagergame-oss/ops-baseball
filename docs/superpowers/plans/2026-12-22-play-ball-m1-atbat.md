# Play Ball, Milestone 1: At-Bat Feel Prototype Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a playable at-bat loop for O.P.S. Baseball's original game: the pitch, the swing, and the ball off the bat. It uses real 1927 Yankees and 1975 Reds ratings, smoothed 8-bit graphics, and tuning sliders. It ends with the owner confirming on their phone that it feels like R.B.I. Baseball.

**Architecture:**
- **The simulation.** A deterministic, fixed-step simulation in `src/game/`:
  - one seeded random-number generator
  - math restricted so results are identical on every device
  - driven only by controller button bitmasks
- **Rendering.** It reads the simulation's state and never changes it. It draws a 256×224 framebuffer of packed pixels, runs Scale2x twice, and shows the result on a canvas.
- **Team data.** Converted locally from the owner's BaseballSim folders into `public/teams/*.json`.
- **App integration.** The game is lazy-loaded from the existing O.P.S. Baseball app as a "Play Ball (preview)" screen, reusing the existing keyboard and touch input.

**Tech Stack:** Vite 7, plain ES modules, Vitest 3 + jsdom, vite-plugin-pwa (Workbox runtime caching), Web Audio API, Nostalgist.js (only for the local measuring tool).

**User Verification:** YES. The owner signs off three times:
- **Checkpoint 1, in this plan (Task 10):** does the at-bat feel like R.B.I. on their phone?
- **Checkpoint 2, in plan 2:** do fielding and running feel right?
- **Playability sign-off, in plan 3:** game physics and fun factor, required before the real release.

**Spec:** `docs/superpowers/specs/2026-12-22-ops-play-ball-design.md`

**Follow-on plans (written after Checkpoint 1, since their details depend on its results):**
- **Plan 2, fielding and running:** the field view, assisted fielders, throws, runners, outs. Ends with owner Checkpoint 2 (requires user verification).
- **Plan 3, full game:**
  - innings and rules, the team picker for all teams, the time-out menu
  - the Easy / Normal / Hard computer opponent, watch mode, the box score
  - the era balance check
  - **owner playability sign-off on game physics and fun factor (requires user verification; release is blocked until it passes)**, then the release

---

## Ground rules for every task

- **Never commit or publish a ROM.** That covers `roms/`, `*.nes` and `*.zip`. Measurement screenshots stay in the gitignored `.superpowers/` folder.
- **Simulation determinism.** These files may use only `+ - * /`, `Math.sqrt`, `Math.abs`, `Math.min`, `Math.max`, `Math.floor`, `Math.ceil`, `Math.round`, `Math.sign`, and the helpers in `src/game/fmath.js`. That applies to every `.js` file directly in `src/game/` except `loop.js`, `ratings.js`, `main.js`, `audio.js`, `tune-panel.js` and `teams.js`.
  - **Forbidden:** `Math.sin/cos/tan/atan/atan2/log/exp/pow/hypot/random/cbrt`, `Date.now` and `performance.now`.
  - A test enforces this (Task 1).
- **Paths and commands.**
  - The project root is `C:\Users\matty\ClaudeProjects\RBIBaseball`.
  - Run commands with Git Bash from the root. Tests run with `npx vitest run <path>`.
- **Commit trailer.** End every commit message with:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`

## File map

| File | Responsibility |
|---|---|
| `src/game/rng.js` | Seeded random-number generator (mulberry32) and a deterministic bell-curve value |
| `src/game/fmath.js` | Deterministic math: `clamp`, `lerp`, `dsin`, `dcos`, `len2`, `len3` |
| `src/game/controller.js` | Button bitmask constants, edge detection, the live controller fed by input |
| `src/game/loop.js` | Fixed 60 Hz step loop driven by requestAnimationFrame |
| `src/game/tuning.js` | Every feel number: schema, defaults, load/save/reset (localStorage) |
| `src/game/ratings.js` | Converts real stats into 1–99 ratings (used by the converter) |
| `scripts/build-teams.mjs` | Converts BaseballSim folders into `public/teams/*.json` and `index.json` |
| `src/game/teams.js` | Fetch team files; lineup and starting-pitcher helpers |
| `src/game/pitch.js` | Pitch creation, flight, curve, strike zone |
| `src/game/bat.js` | Batter side, sweet spot, swing and bunt contact |
| `src/game/flight.js` | Batted-ball flight, fence, placeholder results (until plan 2) |
| `src/game/atbat.js` | At-bat state machine: count, results, lineup rotation, events |
| `src/game/ai.js` | Simple computer pitcher and batter for the prototype |
| `src/game/render/fb.js` | 256×224 framebuffer of packed pixels and colors |
| `src/game/render/scale2x.js` | Scale2x (EPX) smoothing |
| `src/game/render/screen.js` | Framebuffer, smoothing ×2, then the canvas |
| `src/game/render/font.js` | 5×7 pixel font |
| `src/game/render/sprites.js` | Shape-built, outlined sprites (batter poses, pitcher, catcher), team uniforms |
| `src/game/render/atbat-view.js` | Projection, baked field background, per-frame at-bat scene and HUD |
| `src/game/audio.js` | Synthesized 8-bit sound effects |
| `src/game/tune-panel.js` | Slider panel built from the tuning schema |
| `src/game/main.js` | Wires everything into the `#ball` screen |
| `tools/feel-measure.html` | Local-only page for measuring R.B.I. timings from the owner's ROM |
| `docs/feel-targets.md` | Measured target numbers |

---

### Task 1: Deterministic core (random numbers, math, controller, loop)

**Goal:** The foundation every simulation module uses: seeded random numbers, deterministic trig, controller bitmasks and a fixed-step loop.

**Files:**
- Create: `src/game/rng.js`, `src/game/fmath.js`, `src/game/controller.js`, `src/game/loop.js`
- Test: `tests/game/rng.test.js`, `tests/game/fmath.test.js`, `tests/game/controller.test.js`, `tests/game/loop.test.js`

**Acceptance Criteria:**
- [ ] The same seed gives the same sequence. The bell-curve values have mean ≈ 0 and spread (standard deviation) ≈ 1. The generator state can be saved and restored.
- [ ] `dsin`/`dcos` match `Math.sin`/`Math.cos` within 1e-6 between −720° and 720°.
- [ ] A test fails if any simulation file uses a forbidden Math function.
- [ ] The loop runs fixed steps however frames are timed, and caps catch-up at 5 steps per frame.

**Verify:** `npx vitest run tests/game` → all pass

**Steps:**

- [ ] **Step 1: Write the failing tests**

`tests/game/rng.test.js`:
```js
import { test, expect } from 'vitest'
import { createRng } from '../../src/game/rng.js'

test('same seed, same sequence', () => {
  const a = createRng(42), b = createRng(42)
  for (let i = 0; i < 100; i++) expect(a.next()).toBe(b.next())
})
test('different seeds differ', () => { expect(createRng(1).next()).not.toBe(createRng(2).next()) })
test('values in [0,1) and int is inclusive', () => {
  const r = createRng(7); const seen = new Set()
  for (let i = 0; i < 2000; i++) {
    const v = r.next(); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1)
    seen.add(r.int(1, 3))
  }
  expect([...seen].sort()).toEqual([1, 2, 3])
})
test('normal has mean ~0 and sd ~1', () => {
  const r = createRng(9); let s = 0, s2 = 0; const n = 20000
  for (let i = 0; i < n; i++) { const v = r.normal(); s += v; s2 += v * v }
  expect(Math.abs(s / n)).toBeLessThan(0.05)
  expect(Math.abs(Math.sqrt(s2 / n) - 1)).toBeLessThan(0.05)
})
test('state can be saved and restored', () => {
  const r = createRng(5); r.next(); const saved = r.state; const x = r.next()
  r.state = saved; expect(r.next()).toBe(x)
})
```

`tests/game/fmath.test.js`:
```js
import { test, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { dsin, dcos, clamp, lerp, len2, len3 } from '../../src/game/fmath.js'

test('dsin/dcos match Math within 1e-6', () => {
  for (let d = -720; d <= 720; d += 7.5) {
    expect(Math.abs(dsin(d) - Math.sin((d * Math.PI) / 180))).toBeLessThan(1e-6)
    expect(Math.abs(dcos(d) - Math.cos((d * Math.PI) / 180))).toBeLessThan(1e-6)
  }
})
test('clamp, lerp, len2, len3', () => {
  expect(clamp(5, 0, 3)).toBe(3); expect(clamp(-1, 0, 3)).toBe(0); expect(clamp(2, 0, 3)).toBe(2)
  expect(lerp(10, 20, 0.25)).toBe(12.5)
  expect(len2(3, 4)).toBe(5); expect(len3(2, 3, 6)).toBe(7)
})
test('simulation files avoid non-deterministic functions', () => {
  const skip = ['loop.js', 'ratings.js', 'main.js', 'audio.js', 'tune-panel.js', 'teams.js']
  const files = readdirSync('src/game').filter((f) => f.endsWith('.js') && !skip.includes(f))
  expect(files.length).toBeGreaterThan(0)
  for (const f of files) {
    const src = readFileSync(`src/game/${f}`, 'utf8')
    expect(src, f).not.toMatch(/Math\.(sin|cos|tan|atan2?|log\d*|exp|pow|hypot|random|cbrt)\b|Date\.now|performance\.now/)
  }
})
```

`tests/game/controller.test.js`:
```js
import { test, expect } from 'vitest'
import { BTN, has, pressed, createLiveController } from '../../src/game/controller.js'

test('has and pressed (edge only)', () => {
  const m = BTN.a | BTN.up
  expect(has(m, 'a')).toBe(true); expect(has(m, 'b')).toBe(false)
  expect(pressed(BTN.a, 0, 'a')).toBe(true)
  expect(pressed(BTN.a, BTN.a, 'a')).toBe(false)
})
test('live controller tracks held buttons', () => {
  const c = createLiveController()
  c.down('left'); c.down('a'); expect(c.read()).toBe(BTN.left | BTN.a)
  c.up('left'); expect(c.read()).toBe(BTN.a)
  c.down('nonsense'); expect(c.read()).toBe(BTN.a)
  c.clear(); expect(c.read()).toBe(0)
})
```

`tests/game/loop.test.js`:
```js
import { test, expect } from 'vitest'
import { createLoop } from '../../src/game/loop.js'

test('runs fixed steps regardless of frame timing, capped catch-up', () => {
  let t = 0, cb = null, steps = 0, renders = 0
  const loop = createLoop({ step: () => steps++, render: () => renders++, now: () => t, raf: (f) => { cb = f; return 1 }, caf: () => {} })
  loop.start()
  t += 51; cb(); expect(steps).toBe(3)
  t += 1000; cb(); expect(steps).toBe(8)   // capped at 5 steps
  expect(renders).toBe(2)
  loop.stop(); expect(loop.running).toBe(false)
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run tests/game`
Expected: FAIL (modules not found)

- [ ] **Step 3: Implement**

`src/game/rng.js`:
```js
// Seeded random numbers (mulberry32). All randomness in the simulation comes from here.
export function createRng(seed) {
  let s = seed >>> 0
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    range: (lo, hi) => lo + (hi - lo) * next(),
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    chance: (p) => next() < p,
    // Bell-curve value with mean 0, sd 1, from 4 uniforms (Irwin-Hall): plain arithmetic, so identical on every device.
    normal: () => (next() + next() + next() + next() - 2) * 1.7320508075688772,
    get state() { return s },
    set state(v) { s = v >>> 0 },
  }
}
```

`src/game/fmath.js`:
```js
// Deterministic math for the simulation. It uses only + - * / and Math.sqrt (exact under IEEE 754),
// so every device computes bit-identical results. Never use Math.sin/cos/log/exp/pow/hypot in the simulation.
const PI = 3.141592653589793
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)
export const lerp = (a, b, t) => a + (b - a) * t
export function dsin(deg) {
  let x = ((deg % 360) * PI) / 180
  if (x > PI) x -= 2 * PI
  if (x < -PI) x += 2 * PI
  const x2 = x * x
  let term = x, sum = x
  for (let n = 1; n <= 8; n++) { term = (-term * x2) / (2 * n * (2 * n + 1)); sum += term }
  return sum
}
export const dcos = (deg) => dsin(deg + 90)
export const len2 = (x, y) => Math.sqrt(x * x + y * y)
export const len3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z)
```

`src/game/controller.js`:
```js
// A controller is 8 NES-style buttons as a bitmask. The simulation only ever sees these numbers.
export const BTN = Object.freeze({ up: 1, down: 2, left: 4, right: 8, a: 16, b: 32, start: 64, select: 128 })
export const has = (mask, name) => (mask & BTN[name]) !== 0
export const pressed = (now, prev, name) => has(now, name) && !has(prev, name)

// Fed by the keyboard and touch controls; read once per simulation step.
export function createLiveController() {
  let mask = 0
  return {
    down(name) { if (BTN[name]) mask |= BTN[name] },
    up(name) { if (BTN[name]) mask &= ~BTN[name] },
    read: () => mask,
    clear() { mask = 0 },
  }
}
```

`src/game/loop.js`:
```js
// Fixed-step loop: the simulation always advances in 1/hz steps, whatever the display's frame rate.
export function createLoop({ step, render, hz = 60, maxStepsPerFrame = 5, now = () => performance.now(),
  raf = (f) => requestAnimationFrame(f), caf = (id) => cancelAnimationFrame(id) }) {
  const dt = 1000 / hz
  let acc = 0, last = 0, id = 0, running = false
  function frame() {
    const t = now()
    acc += Math.min(t - last, dt * maxStepsPerFrame)
    last = t
    let n = 0
    while (acc >= dt && n < maxStepsPerFrame) { step(); acc -= dt; n++ }
    render(acc / dt)
    if (running) id = raf(frame)
  }
  return {
    start() { if (running) return; running = true; last = now(); acc = 0; id = raf(frame) },
    stop() { running = false; caf(id) },
    get running() { return running },
  }
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/game`
Expected: PASS (all tests in the 4 files)

- [ ] **Step 5: Commit**

```bash
git add src/game/rng.js src/game/fmath.js src/game/controller.js src/game/loop.js tests/game
git commit -m "feat(game): deterministic core - seeded random numbers, fixed math, controller, fixed-step loop

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

```json:metadata
{"files": ["src/game/rng.js", "src/game/fmath.js", "src/game/controller.js", "src/game/loop.js", "tests/game/rng.test.js", "tests/game/fmath.test.js", "tests/game/controller.test.js", "tests/game/loop.test.js"], "verifyCommand": "npx vitest run tests/game", "acceptanceCriteria": ["seeded random numbers repeatable, bell curve mean~0 sd~1", "dsin/dcos within 1e-6", "forbidden-function scan test", "fixed-step loop with capped catch-up"], "requiresUserVerification": false}
```

---

### Task 2: Ratings and team data converter (all 3,081 teams)

**Goal:** Convert BaseballSim's team folders into compact game files with 1–99 ratings adjusted for each era, and generate them all.

**Files:**
- Create: `src/game/ratings.js`, `scripts/build-teams.mjs`, `src/game/teams.js`
- Create (generated): `public/teams/index.json`, `public/teams/<YEAR>_<TEAM>.json`
- Modify: `package.json` (add the `teams` script)
- Test: `tests/game/ratings.test.js`, `tests/game/build-teams.test.js`, `tests/game/teams.test.js`

**Acceptance Criteria:**
- [ ] Ratings are integers from 1 to 99, and 50 is about that year and league's average.
- [ ] Better stats give higher ratings. Tiny samples are pulled toward 40.
- [ ] The DH rule is correct: AL from 1973, all of MLB in 2020 and from 2022.
- [ ] The converter parses quoted JSON fields in the CSVs, skips `playable:false` and incomplete teams (with a warning), and writes the team files and a sorted index.
- [ ] Generating from the real BaseballSim folder produces about 3,000 team files.

**Verify:** `npx vitest run tests/game/ratings.test.js tests/game/build-teams.test.js tests/game/teams.test.js` → PASS; `npm run teams` → prints `wrote N teams` with N > 2900

**Steps:**

- [ ] **Step 1: Write the failing tests**

`tests/game/ratings.test.js`:
```js
import { test, expect } from 'vitest'
import { leagueAverages, hitterRatings, pitcherRatings, regress, usesDH, hex } from '../../src/game/ratings.js'

const hit = (o) => ({ PA: '600', AB: '540', H: '150', SO: '80', HR: '15', '2B': '25', '3B': '4', Pos: 'LF', Speed: '60', Steal: '55', Bunt: '50', Arm: '{"LF": 70}', Range: '{"LF": 65}', Fielding: '{"LF": 60}', ...o })
const pit = (o) => ({ IP: '200', G: '32', 'K/9': '6', 'BB/9': '3', 'HR/9': '0.8', ...o })
const lg = leagueAverages([hit(), hit({ H: '130', HR: '8' })], [pit(), pit({ 'K/9': '5' })])

test('league averages', () => {
  expect(lg.ba).toBeCloseTo(280 / 1080, 5)
  expect(lg.k9).toBeCloseTo(5.5, 5)
})
test('better hitter rates higher; all ratings 1..99 integers', () => {
  const star = hitterRatings(hit({ H: '190', HR: '45', '2B': '40' }), lg)
  const scrub = hitterRatings(hit({ H: '110', HR: '2', '2B': '10', SO: '130' }), lg)
  expect(star.contact).toBeGreaterThan(scrub.contact)
  expect(star.power).toBeGreaterThan(80)
  for (const v of Object.values(star)) { expect(Number.isInteger(v)).toBe(true); expect(v).toBeGreaterThanOrEqual(1); expect(v).toBeLessThanOrEqual(99) }
  expect(star.arm).toBe(70); expect(star.range).toBe(65); expect(star.fielding).toBe(60)
})
test('position value falls back to best listed, then 50', () => {
  expect(hitterRatings(hit({ Pos: 'C', Arm: '{"1B": 40, "3B": 72}' }), lg).arm).toBe(72)
  expect(hitterRatings(hit({ Arm: '' }), lg).arm).toBe(50)
})
test('small samples regress toward 40', () => {
  expect(regress(90, 15, 150)).toBe(45)
  expect(regress(90, 300, 150)).toBe(90)
})
test('pitchers: strikeouts drive velocity, walks drive control', () => {
  const ace = pitcherRatings(pit({ 'K/9': '10', 'BB/9': '1.5' }), lg)
  const wild = pitcherRatings(pit({ 'K/9': '3', 'BB/9': '6' }), lg)
  expect(ace.velocity).toBeGreaterThan(wild.velocity)
  expect(ace.control).toBeGreaterThan(wild.control)
  expect(pitcherRatings(pit({ IP: '240', G: '30' }), lg).stamina).toBeGreaterThan(pitcherRatings(pit({ IP: '60', G: '60' }), lg).stamina)
})
test('DH rule and colors', () => {
  expect(usesDH(1972, 'AL')).toBe(false); expect(usesDH(1973, 'AL')).toBe(true)
  expect(usesDH(2019, 'NL')).toBe(false); expect(usesDH(2020, 'NL')).toBe(true)
  expect(usesDH(2021, 'NL')).toBe(false); expect(usesDH(2022, 'NL')).toBe(true)
  expect(hex([12, 35, 64])).toBe('#0c2340')
})
```

`tests/game/build-teams.test.js`:
```js
import { test, expect, beforeAll } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseCsv, buildTeams } from '../../scripts/build-teams.mjs'

const BAT_HEAD = 'Name,Number,BrID,Pos,Bats,Age,order_slot,PA,AB,H,2B,3B,HR,R,RBI,BB,SO,SB,CS,SH,BA,Speed,Steal,Arm,Range,Bunt,Fielding'
const PIT_HEAD = 'Name,Number,BrID,Pos,Throws,Age,W,L,SV,G,IP,ERA,WHIP,K/9,BB/9,HR/9'
const POS = ['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF']
function team(dir, id, { year = 1927, league = 'AL', playable, slots = 9 } = {}) {
  const d = join(dir, id); mkdirSync(d)
  writeFileSync(join(d, 'meta.json'), JSON.stringify({ name: `${year} Test ${id}`, abbreviation: id.slice(5), year, league, w: 90, l: 64, color_primary: [12, 35, 64], color_secondary: [255, 255, 255], ...(playable === false ? { playable: false } : {}) }))
  const rows = POS.map((p, i) => `Hitter ${id} ${i},${i + 1},x${i},${p},${i % 2 ? 'L' : 'R'},28,${i + 1},500,450,${120 + i * 5},20,3,${5 + i},60,60,40,50,5,2,1,0.28,60,50,"{""${p}"": 70}","{""${p}"": 65}",50,"{""${p}"": 60}"`)
  if (slots === 9) rows.push(`Ace ${id},20,p1,SP,R,30,9,90,80,15,2,0,0,5,5,2,30,0,0,5,0.18,30,20,,,40,`)
  rows.push(`Bench ${id},30,b1,1B,S,25,0,100,90,22,4,0,2,10,10,8,20,1,0,0,0.24,40,30,,,40,`)
  writeFileSync(join(d, 'batting.csv'), [BAT_HEAD, ...rows].join('\n') + '\n')
  writeFileSync(join(d, 'pitching.csv'), [PIT_HEAD, `Ace ${id},20,p1,SP,R,30,20,10,0,35,250.0,3.10,1.20,4.5,2.5,0.5`, `Pen ${id},40,p2,RP,L,29,4,3,10,50,70.0,3.50,1.30,6.0,3.5,0.7`].join('\n') + '\n')
}
let src, out
beforeAll(() => {
  src = mkdtempSync(join(tmpdir(), 'teams-src-')); out = mkdtempSync(join(tmpdir(), 'teams-out-'))
  team(src, '1927_TSA'); team(src, '1927_TSB'); team(src, '1927_OFF', { playable: false }); team(src, '1927_BAD', { slots: 8 })
  writeFileSync(join(src, '_team_index.json'), '{}')
})

test('parseCsv handles quoted fields with commas and doubled quotes, and CRLF', () => {
  const rows = parseCsv('\uFEFFa,b,c\r\n1,"{""x"": 1, ""y"": 2}",3\r\n')
  expect(rows).toEqual([{ a: '1', b: '{"x": 1, "y": 2}', c: '3' }])
})
test('builds index and team files; skips unplayable and incomplete teams', () => {
  const index = buildTeams(src, out, { log: () => {} })
  expect(index.map((t) => t.id)).toEqual(['1927_TSA', '1927_TSB'])
  expect(existsSync(join(out, '1927_OFF.json'))).toBe(false)
  expect(existsSync(join(out, '1927_BAD.json'))).toBe(false)
  const t = JSON.parse(readFileSync(join(out, '1927_TSA.json'), 'utf8'))
  expect(t.name).toBe('Test 1927_TSA')
  expect(t.dh).toBe(false)
  expect(t.colors).toEqual({ primary: '#0c2340', secondary: '#ffffff' })
  expect(t.lineup).toHaveLength(9)
  expect(t.lineup[8]).toEqual({ pitcher: true })
  expect(t.hitters).toHaveLength(9)                // 8 starters + bench, no pitchers
  expect(t.hitters[t.lineup[0].hitter].pos).toBe('C')
  expect(t.hitters[0].r.arm).toBe(70)
  expect(t.pitchers.map((p) => p.role)).toEqual(['SP', 'RP'])
  expect(t.pitchers[0].so).toBe(125)
  const idx = JSON.parse(readFileSync(join(out, 'index.json'), 'utf8'))
  expect(idx[0]).toMatchObject({ id: '1927_TSA', year: 1927, league: 'AL', dh: false })
})
```

`tests/game/teams.test.js`:
```js
import { test, expect } from 'vitest'
import { loadTeam, lineupPlayers, startingPitcher } from '../../src/game/teams.js'

const team = { lineup: [{ hitter: 1 }, { hitter: 0 }, { pitcher: true }], hitters: [{ name: 'A' }, { name: 'B' }], pitchers: [{ name: 'R', role: 'RP' }, { name: 'S', role: 'SP' }] }
test('lineup skips the pitcher slot and keeps batting order', () => { expect(lineupPlayers(team).map((h) => h.name)).toEqual(['B', 'A']) })
test('starting pitcher is the first SP', () => { expect(startingPitcher(team).name).toBe('S') })
test('loadTeam fetches the team file and reports failures', async () => {
  const ok = await loadTeam('1927_NYA', async (url) => ({ ok: true, json: async () => ({ url }) }))
  expect(ok.url).toMatch(/teams\/1927_NYA\.json$/)
  await expect(loadTeam('X', async () => ({ ok: false, status: 404 }))).rejects.toThrow('404')
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run tests/game/ratings.test.js tests/game/build-teams.test.js tests/game/teams.test.js`
Expected: FAIL (modules not found)

- [ ] **Step 3: Implement**

`src/game/ratings.js`:
```js
// Converts real season stats (BaseballSim CSV rows) into 1-99 game ratings.
// 50 = that season's league average. Used by scripts/build-teams.mjs, never by the simulation.
const clamp99 = (v) => Math.max(1, Math.min(99, Math.round(v)))
const num = (v, d = 0) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d }
const ratio = (a, b) => (b > 0 ? a / b : 0)
const logScore = (r, k) => 50 + k * Math.log2(Math.max(r, 0.05))

export function leagueAverages(hitters, pitchers) {
  let ab = 0, h = 0, pa = 0, so = 0, hr = 0, xbh = 0
  for (const r of hitters) {
    ab += num(r.AB); h += num(r.H); pa += num(r.PA); so += num(r.SO); hr += num(r.HR)
    xbh += num(r['2B']) + num(r['3B']) + num(r.HR)
  }
  let ip = 0, k = 0, bb = 0, hra = 0
  for (const r of pitchers) {
    const i = num(r.IP); ip += i
    k += (num(r['K/9']) * i) / 9; bb += (num(r['BB/9']) * i) / 9; hra += (num(r['HR/9']) * i) / 9
  }
  return { ba: ratio(h, ab), soRate: ratio(so, pa), hrRate: ratio(hr, ab), xbhRate: ratio(xbh, ab), k9: ratio(k * 9, ip), bb9: ratio(bb * 9, ip), hr9: ratio(hra * 9, ip) }
}

// Pull small samples toward `toward` in proportion to how far short of `full` they are.
export function regress(rating, sample, full, toward = 40) {
  if (sample >= full) return clamp99(rating)
  return clamp99(toward + (rating - toward) * (sample / full))
}

function posValue(jsonText, pos) {
  if (!jsonText) return null
  try {
    const m = JSON.parse(jsonText)
    if (m[pos] != null) return m[pos]
    const v = Object.values(m).filter((x) => typeof x === 'number')
    return v.length ? Math.max(...v) : null
  } catch { return null }
}

export function hitterRatings(r, lg) {
  const ab = num(r.AB), pa = num(r.PA)
  const ba = ratio(num(r.H), ab), soRate = ratio(num(r.SO), pa)
  const contactZ = (0.7 * (ba - lg.ba)) / 0.03 - (0.3 * (soRate - lg.soRate)) / 0.05
  const hrRatio = lg.hrRate > 0 ? ratio(num(r.HR), ab) / lg.hrRate : 1
  const xbhRatio = lg.xbhRate > 0 ? ratio(num(r['2B']) + num(r['3B']) + num(r.HR), ab) / lg.xbhRate : 1
  const power = 0.7 * logScore(hrRatio, 14) + 0.3 * logScore(xbhRatio, 25)
  return {
    contact: regress(50 + contactZ * 15, pa, 150),
    power: regress(power, pa, 150),
    speed: clamp99(num(r.Speed, 50)),
    steal: clamp99(num(r.Steal, 50)),
    bunt: clamp99(num(r.Bunt, 50)),
    arm: clamp99(posValue(r.Arm, r.Pos) ?? 50),
    range: clamp99(posValue(r.Range, r.Pos) ?? 50),
    fielding: clamp99(posValue(r.Fielding, r.Pos) ?? 50),
  }
}

export function pitcherRatings(r, lg) {
  const ip = num(r.IP), g = Math.max(num(r.G), 1)
  const velocity = logScore(lg.k9 > 0 ? num(r['K/9']) / lg.k9 : 1, 30)
  const control = 50 - 30 * Math.log2(Math.max(lg.bb9 > 0 ? num(r['BB/9']) / lg.bb9 : 1, 0.05))
  const keepsInPark = 50 - 25 * Math.log2(Math.max(lg.hr9 > 0 ? num(r['HR/9']) / lg.hr9 : 1, 0.25))
  const curve = 0.5 * velocity + 0.5 * keepsInPark
  const stamina = 15 + (ip / g - 1) * 10.5
  return { velocity: regress(velocity, ip, 40), control: regress(control, ip, 40), curve: regress(curve, ip, 40), stamina: clamp99(stamina) }
}

export function toHitter(r, lg) {
  return {
    name: r.Name, num: num(r.Number), pos: r.Pos,
    bats: r.Bats === 'S' ? 'S' : r.Bats === 'L' ? 'L' : 'R',
    avg: num(r.BA), hr: num(r.HR), rbi: num(r.RBI),
    r: hitterRatings(r, lg),
  }
}

export function toPitcher(r, lg) {
  const ip = num(r.IP)
  return {
    name: r.Name, num: num(r.Number), role: r.Pos, throws: r.Throws === 'L' ? 'L' : 'R',
    w: num(r.W), l: num(r.L), sv: num(r.SV), era: num(r.ERA), ip, so: Math.round((num(r['K/9']) * ip) / 9),
    r: pitcherRatings(r, lg),
  }
}

export const usesDH = (year, league) => year >= 2022 || year === 2020 || (league === 'AL' && year >= 1973)
export const hex = (rgb) => '#' + rgb.map((v) => Math.max(0, Math.min(255, v | 0)).toString(16).padStart(2, '0')).join('')
```

`scripts/build-teams.mjs`:
```js
// Converts BaseballSim team folders into compact game files. Runs locally only (CI can't see the source):
//   node scripts/build-teams.mjs [sourceDir] [outDir]
// Default source: C:/Users/matty/BaseballSim/data/teams   Default out: public/teams
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { leagueAverages, toHitter, toPitcher, usesDH, hex } from '../src/game/ratings.js'

export function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '')
  const rows = []; let row = [], field = '', q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++ } else q = false } else field += c
    } else if (c === '"') q = true
    else if (c === ',') { row.push(field); field = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field); rows.push(row); row = []; field = ''
    } else field += c
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row) }
  const [head, ...body] = rows.filter((r) => !(r.length === 1 && r[0] === ''))
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])))
}

const isPitcherRow = (r) => r.Pos === 'SP' || r.Pos === 'RP' || r.Pos === 'CL'

export function buildTeams(src, out, { log = console.log } = {}) {
  const teams = []
  for (const id of readdirSync(src)) {
    const dir = join(src, id)
    if (!/^\d{4}_[A-Z0-9]+$/.test(id) || !statSync(dir).isDirectory()) continue
    if (!['meta.json', 'batting.csv', 'pitching.csv'].every((f) => existsSync(join(dir, f)))) { log(`skip ${id}: missing files`); continue }
    const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'))
    if (meta.playable === false) continue
    teams.push({ id, meta, bat: parseCsv(readFileSync(join(dir, 'batting.csv'), 'utf8')), pit: parseCsv(readFileSync(join(dir, 'pitching.csv'), 'utf8')) })
  }
  const groups = new Map()
  for (const t of teams) {
    const k = `${t.meta.year}|${t.meta.league}`
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(t)
  }
  const lgAvg = new Map()
  for (const [k, list] of groups) lgAvg.set(k, leagueAverages(list.flatMap((t) => t.bat.filter((r) => !isPitcherRow(r))), list.flatMap((t) => t.pit)))

  mkdirSync(out, { recursive: true })
  const index = []
  let skipped = 0
  for (const t of teams) {
    const m = t.meta, lg = lgAvg.get(`${m.year}|${m.league}`)
    const hitterRows = t.bat.filter((r) => !isPitcherRow(r))
    const hitters = hitterRows.map((r) => toHitter(r, lg))
    const pitchers = t.pit.map((r) => toPitcher(r, lg))
    const lineup = t.bat
      .filter((r) => +r.order_slot >= 1 && +r.order_slot <= 9)
      .sort((a, b) => +a.order_slot - +b.order_slot)
      .map((r) => (isPitcherRow(r) ? { pitcher: true } : { hitter: hitterRows.indexOf(r) }))
    if (lineup.length !== 9 || hitters.length < 8 || pitchers.length < 1) { skipped++; log(`skip ${t.id}: incomplete roster`); continue }
    const name = String(m.name).replace(/^\d{4}\s+/, '')
    const colors = { primary: hex(m.color_primary ?? [40, 40, 40]), secondary: hex(m.color_secondary ?? [255, 255, 255]) }
    const dh = usesDH(m.year, m.league)
    writeFileSync(join(out, `${t.id}.json`), JSON.stringify({ id: t.id, year: m.year, name, abbr: m.abbreviation, league: m.league, w: m.w, l: m.l, colors, dh, lineup, hitters, pitchers }))
    index.push({ id: t.id, year: m.year, name, abbr: m.abbreviation, league: m.league, w: m.w, l: m.l, colors, dh })
  }
  index.sort((a, b) => a.year - b.year || a.name.localeCompare(b.name))
  writeFileSync(join(out, 'index.json'), JSON.stringify(index))
  log(`wrote ${index.length} teams (${skipped} skipped)`)
  return index
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  buildTeams(process.argv[2] ?? 'C:/Users/matty/BaseballSim/data/teams', process.argv[3] ?? 'public/teams')
}
```

`src/game/teams.js`:
```js
// Loads converted team files from public/teams (cached by the service worker after first use).
const base = () => import.meta.env?.BASE_URL ?? './'

export async function loadTeam(id, fetchImpl = fetch) {
  const res = await fetchImpl(`${base()}teams/${id}.json`)
  if (!res.ok) throw new Error(`team ${id}: ${res.status}`)
  return res.json()
}
export async function loadIndex(fetchImpl = fetch) {
  const res = await fetchImpl(`${base()}teams/index.json`)
  if (!res.ok) throw new Error(`team index: ${res.status}`)
  return res.json()
}
// Prototype: the batting order without the pitcher's slot.
export const lineupPlayers = (team) => team.lineup.filter((s) => !s.pitcher).map((s) => team.hitters[s.hitter])
export const startingPitcher = (team) => team.pitchers.find((p) => p.role === 'SP') ?? team.pitchers[0]
```

Add to `package.json` `"scripts"`: `"teams": "node scripts/build-teams.mjs"`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/game/ratings.test.js tests/game/build-teams.test.js tests/game/teams.test.js`
Expected: PASS

- [ ] **Step 5: Generate the real data and spot-check it**

Run: `npm run teams`
Expected: the last line reads `wrote N teams (M skipped)` with N > 2900.

Then:
```bash
node -e "const t=require('./public/teams/1927_NYA.json');const h=t.hitters.find(x=>x.name==='Babe Ruth');console.log(t.name,t.dh,h.r);console.log(t.pitchers[0].name,t.pitchers[0].r)"
```
Expected: `New York Yankees false`, with Babe Ruth's `power` ≥ 95 and `contact` ≥ 75. The first pitcher's ratings are all integers from 1 to 99. If Ruth's power is under 95, raise the `logScore(hrRatio, 14)` multiplier in `hitterRatings` to 16 and regenerate. 1927 had a low home-run rate, so Ruth's ratio is very high.

- [ ] **Step 6: Commit**

```bash
git add src/game/ratings.js src/game/teams.js scripts/build-teams.mjs package.json tests/game/ratings.test.js tests/game/build-teams.test.js tests/game/teams.test.js public/teams
git commit -m "feat(game): convert all BaseballSim team-seasons to game files with era-adjusted ratings

Data: Lahman Baseball Database (SABR) and Retrosheet via BaseballSim.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

```json:metadata
{"files": ["src/game/ratings.js", "scripts/build-teams.mjs", "src/game/teams.js", "package.json", "public/teams/index.json", "tests/game/ratings.test.js", "tests/game/build-teams.test.js", "tests/game/teams.test.js"], "verifyCommand": "npx vitest run tests/game/ratings.test.js tests/game/build-teams.test.js tests/game/teams.test.js && npm run teams", "acceptanceCriteria": ["ratings 1-99, era-adjusted, small samples regressed", "DH rule correct", "converter skips unplayable/incomplete teams", ">2900 team files generated", "Babe Ruth power >= 95"], "requiresUserVerification": false}
```

---

### Task 3: Tuning values (every feel number in one place)

**Goal:** One schema holding every number that affects feel, with labels and ranges for the slider panel, and values saved per device.

**Files:**
- Create: `src/game/tuning.js`
- Test: `tests/game/tuning.test.js`

**Acceptance Criteria:**
- [ ] Every schema key is unique, and every default lies within its min and max.
- [ ] `loadTuning` merges saved values over the defaults, ignores corrupt JSON, and ignores unknown keys.
- [ ] `saveTuning` and `resetTuning` round-trip through the given storage.

**Verify:** `npx vitest run tests/game/tuning.test.js` → PASS

**Steps:**

- [ ] **Step 1: Write the failing test**

`tests/game/tuning.test.js`:
```js
import { test, expect } from 'vitest'
import { TUNING_SCHEMA, DEFAULT_TUNING, loadTuning, saveTuning, resetTuning } from '../../src/game/tuning.js'

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) } }

test('schema keys unique and defaults in range', () => {
  const keys = TUNING_SCHEMA.map((r) => r[0])
  expect(new Set(keys).size).toBe(keys.length)
  for (const [key, , min, max, , def] of TUNING_SCHEMA) { expect(def, key).toBeGreaterThanOrEqual(min); expect(def, key).toBeLessThanOrEqual(max) }
})
test('load merges saved values, ignores junk and unknown keys', () => {
  const s = mem()
  expect(loadTuning(s)).toEqual(DEFAULT_TUNING)
  s.setItem('ops-tuning-v1', JSON.stringify({ windupFrames: 50, bogus: 1 }))
  const t = loadTuning(s)
  expect(t.windupFrames).toBe(50); expect(t.bogus).toBeUndefined()
  s.setItem('ops-tuning-v1', '{nope'); expect(loadTuning(s)).toEqual(DEFAULT_TUNING)
})
test('save and reset round-trip', () => {
  const s = mem(); const t = loadTuning(s); t.swingFrames = 20; saveTuning(t, s)
  expect(loadTuning(s).swingFrames).toBe(20)
  expect(resetTuning(s)).toEqual(DEFAULT_TUNING); expect(loadTuning(s)).toEqual(DEFAULT_TUNING)
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run tests/game/tuning.test.js`
Expected: FAIL (module not found)

- [ ] **Step 3: Implement** `src/game/tuning.js`:
```js
// Every number that affects how the game feels. Units: feet, frames (60 per second), mph, degrees.
// [key, slider label, min, max, step, default]. Task 9 replaces defaults with values measured from R.B.I.
export const TUNING_SCHEMA = [
  ['pitchFramesFastMax', 'Fastball frames to plate (best arm)', 15, 90, 1, 38],
  ['pitchFramesFastMin', 'Fastball frames to plate (weakest arm)', 15, 120, 1, 52],
  ['pitchNormalFactor', 'Normal pitch: x fastball time', 1, 1.6, 0.01, 1.18],
  ['pitchChangeFactor', 'Change-up: x fastball time', 1, 2, 0.01, 1.45],
  ['windupFrames', 'Windup length (frames)', 6, 90, 1, 36],
  ['curveAccel', 'Curve push per frame (best curve)', 0, 0.01, 0.0001, 0.0035],
  ['curveMaxSpeed', 'Max sideways drift (ft/frame)', 0, 0.2, 0.005, 0.06],
  ['wanderFeet', 'Pitch wander at worst control (ft)', 0, 2, 0.05, 0.7],
  ['pitcherMoveFeet', 'Pitcher side-step range (ft)', 0, 3, 0.1, 1.5],
  ['pitcherMoveSpeed', 'Pitcher side-step speed (ft/frame)', 0, 0.2, 0.01, 0.05],
  ['batterMoveSpeed', 'Batter move speed in box (ft/frame)', 0, 0.2, 0.005, 0.04],
  ['batterBoxHalfWidth', 'Batter move range sideways (ft)', 0, 1.5, 0.05, 0.6],
  ['batterBoxHalfDepth', 'Batter move range up/back (ft)', 0, 2, 0.05, 1],
  ['swingFrames', 'Swing length (frames)', 4, 40, 1, 14],
  ['swingContactFrame', 'Swing frame that can hit', 1, 20, 1, 6],
  ['timingWindowMin', 'Hit window, worst contact (frames each side)', 0, 10, 0.5, 2],
  ['timingWindowMax', 'Hit window, best contact (frames each side)', 0, 12, 0.5, 5],
  ['reachHalfWidth', 'Bat reach half-width (ft)', 0.2, 2, 0.05, 0.9],
  ['sweetSpotX', 'Sweet spot distance from batter (ft)', 1, 5, 0.05, 3],
  ['swingPlaneZ', 'Bat swing height (ft)', 1, 4, 0.05, 2.6],
  ['exitVeloMin', 'Exit speed, weakest power (mph)', 40, 120, 1, 78],
  ['exitVeloMax', 'Exit speed, best power (mph)', 60, 130, 1, 108],
  ['sprayPerFrame', 'Spray angle per frame early/late (deg)', 0, 15, 0.5, 7],
  ['launchPerFoot', 'Launch angle per ft above/below bat (deg)', 0, 60, 1, 28],
  ['launchBase', 'Base launch angle (deg)', -10, 30, 1, 12],
  ['launchNoise', 'Launch angle randomness (deg)', 0, 20, 0.5, 6],
  ['buntVeloMin', 'Bunt speed, best bunter (mph)', 5, 50, 1, 18],
  ['buntVeloMax', 'Bunt speed, worst bunter (mph)', 5, 60, 1, 30],
  ['gravity', 'Gravity (ft/s^2)', 10, 60, 0.5, 32.2],
  ['drag', 'Air drag per frame', 0, 0.02, 0.0005, 0.004],
  ['resultFrames', 'Pause after a play (frames)', 10, 240, 5, 75],
  ['fenceLine', 'Fence distance down the lines (ft)', 250, 400, 5, 330],
  ['fenceCenter', 'Fence distance to center (ft)', 300, 460, 5, 400],
]
export const DEFAULT_TUNING = Object.freeze(Object.fromEntries(TUNING_SCHEMA.map((r) => [r[0], r[5]])))
const KEY = 'ops-tuning-v1'

export function loadTuning(storage = globalThis.localStorage) {
  let saved = {}
  try { saved = JSON.parse(storage?.getItem(KEY) || '{}') || {} } catch { saved = {} }
  const t = { ...DEFAULT_TUNING }
  for (const k of Object.keys(DEFAULT_TUNING)) if (typeof saved[k] === 'number' && Number.isFinite(saved[k])) t[k] = saved[k]
  return t
}
export function saveTuning(t, storage = globalThis.localStorage) { storage?.setItem(KEY, JSON.stringify(t)) }
export function resetTuning(storage = globalThis.localStorage) { storage?.removeItem(KEY); return { ...DEFAULT_TUNING } }
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run tests/game/tuning.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/game/tuning.js tests/game/tuning.test.js
git commit -m "feat(game): tuning schema for every feel number, saved per device

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

```json:metadata
{"files": ["src/game/tuning.js", "tests/game/tuning.test.js"], "verifyCommand": "npx vitest run tests/game/tuning.test.js", "acceptanceCriteria": ["unique keys, defaults in range", "load merges and ignores junk", "save/reset round-trip"], "requiresUserVerification": false}
```

---

### Task 4: Pitch, swing and batted-ball physics

**Goal:** The pure physics behind the at-bat: pitch travel and curve, contact quality and direction from timing and position, and the ball's flight with a fence check.

**Files:**
- Create: `src/game/pitch.js`, `src/game/bat.js`, `src/game/flight.js`
- Test: `tests/game/pitch.test.js`, `tests/game/bat.test.js`, `tests/game/flight.test.js`

**Acceptance Criteria:**
- [ ] A faster arm and a fastball reach the plate sooner, and a pitch arrives in exactly `total` frames.
- [ ] Holding right curves the pitch toward first base, more with a better curve rating. A pitcher with perfect control hits the target.
- [ ] A perfect swing gives quality 1 and the top exit speed. Swinging early pulls the ball and swinging late pushes it the other way, mirrored for lefties. A low pitch produces a lower launch than a high one. Hits off the end of the bat go foul.
- [ ] Bunts are slow. A switch hitter bats from the side opposite the pitcher's throwing hand.
- [ ] A 120 mph ball at 30° is a home run, a 100 mph ball at 30° carries more than 300 ft, and a grounder lands within 20 frames.

**Verify:** `npx vitest run tests/game/pitch.test.js tests/game/bat.test.js tests/game/flight.test.js` → PASS

**Steps:**

- [ ] **Step 1: Write the failing tests**

`tests/game/pitch.test.js`:
```js
import { test, expect } from 'vitest'
import { createRng } from '../../src/game/rng.js'
import { DEFAULT_TUNING } from '../../src/game/tuning.js'
import { pitchFrames, createPitch, stepPitch, inZone } from '../../src/game/pitch.js'

const t = { ...DEFAULT_TUNING }
const ace = { velocity: 99, curve: 99, control: 99, stamina: 50 }
const scrub = { velocity: 1, curve: 1, control: 1, stamina: 50 }

test('faster arm and fastball reach the plate sooner', () => {
  expect(pitchFrames(99, 'fast', t)).toBeLessThan(pitchFrames(1, 'fast', t))
  expect(pitchFrames(50, 'fast', t)).toBeLessThan(pitchFrames(50, 'normal', t))
  expect(pitchFrames(50, 'normal', t)).toBeLessThan(pitchFrames(50, 'change', t))
})
test('a pitch arrives in exactly total frames', () => {
  const p = createPitch({ releaseX: 0, kind: 'fast', ratings: ace, rng: createRng(1), tuning: t })
  let n = 1; while (!stepPitch(p, 0, ace, t)) n++
  expect(n).toBe(p.total); expect(p.y).toBe(0)
})
test('holding right curves toward first base, more with a better curve', () => {
  const run = (r) => { const p = createPitch({ releaseX: 0, kind: 'normal', ratings: r, rng: createRng(3), tuning: t }); while (!stepPitch(p, 1, r, t)); return p.x - p.targetX }
  expect(run(ace)).toBeGreaterThan(0.3)
  expect(run(ace)).toBeGreaterThan(run({ ...ace, curve: 1 }))
})
test('perfect control hits the target; poor control wanders', () => {
  const spread = (r) => { const rng = createRng(11); let s = 0; for (let i = 0; i < 300; i++) { const p = createPitch({ releaseX: 0, kind: 'fast', ratings: r, rng, tuning: t }); s += Math.abs(p.targetX) + Math.abs(p.targetZ - 2.5) } return s }
  expect(spread(ace)).toBe(0)
  expect(spread(scrub)).toBeGreaterThan(30)
})
test('strike zone', () => {
  expect(inZone(0, 2.5)).toBe(true); expect(inZone(0.9, 2.5)).toBe(false); expect(inZone(0, 1.2)).toBe(false); expect(inZone(0, 3.7)).toBe(false)
})
```

`tests/game/bat.test.js`:
```js
import { test, expect } from 'vitest'
import { createRng } from '../../src/game/rng.js'
import { DEFAULT_TUNING } from '../../src/game/tuning.js'
import { resolveSwing, resolveBunt, batterSide, sweetSpotX } from '../../src/game/bat.js'

const t = { ...DEFAULT_TUNING }
const base = (o = {}) => ({ ballX: 0, ballZ: t.swingPlaneZ, timingErr: 0, side: -1, bx: 0, contact: 99, power: 99, t, rng: createRng(1), ...o })

test('sweet spot sits over the plate by default for both sides', () => {
  expect(sweetSpotX(-1, 0, t)).toBe(0); expect(sweetSpotX(1, 0, t)).toBe(0)
})
test('perfect swing: solid contact at max exit speed', () => {
  const h = resolveSwing(base())
  expect(h.quality).toBeCloseTo(1, 5); expect(h.ev).toBeCloseTo(t.exitVeloMax, 5); expect(h.foul).toBe(false); expect(h.bunt).toBe(false)
})
test('timing outside the window or ball out of reach misses', () => {
  expect(resolveSwing(base({ timingErr: 99 }))).toBeNull()
  expect(resolveSwing(base({ ballX: 5 }))).toBeNull()
  expect(resolveSwing(base({ ballZ: 0.5 }))).toBeNull()
})
test('worse contact rating means a smaller timing window', () => {
  expect(resolveSwing(base({ timingErr: 4, contact: 99 }))).not.toBeNull()
  expect(resolveSwing(base({ timingErr: 4, contact: 1 }))).toBeNull()
})
test('early pulls, late goes the other way; lefties mirror', () => {
  expect(resolveSwing(base({ timingErr: -4, rng: createRng(2) })).spray).toBeLessThan(-10)
  expect(resolveSwing(base({ timingErr: 4, rng: createRng(2) })).spray).toBeGreaterThan(10)
  expect(resolveSwing(base({ timingErr: -4, side: 1, rng: createRng(2) })).spray).toBeGreaterThan(10)
})
test('low pitch launches lower than high pitch', () => {
  const low = resolveSwing(base({ ballZ: 1.6, rng: createRng(4) }))
  const high = resolveSwing(base({ ballZ: 3.6, rng: createRng(4) }))
  expect(low.launch).toBeLessThan(high.launch)
})
test('off the end of the bat is foul', () => { expect(resolveSwing(base({ ballX: t.reachHalfWidth * 0.95 })).foul).toBe(true) })
test('bunts are slow; good bunters deaden it more', () => {
  const good = resolveBunt({ ballX: 0, ballZ: 2.5, side: -1, bx: 0, bunt: 99, t, rng: createRng(1) })
  const bad = resolveBunt({ ballX: 0, ballZ: 2.5, side: -1, bx: 0, bunt: 1, t, rng: createRng(1) })
  expect(good.bunt).toBe(true); expect(good.ev).toBeLessThan(bad.ev); expect(bad.ev).toBeLessThanOrEqual(t.buntVeloMax)
  expect(resolveBunt({ ballX: 4, ballZ: 2.5, side: -1, bx: 0, bunt: 99, t, rng: createRng(1) })).toBeNull()
})
test('batter side: righty -1, lefty +1, switch hitter opposite the pitcher', () => {
  expect(batterSide('R', 'R')).toBe(-1); expect(batterSide('L', 'R')).toBe(1)
  expect(batterSide('S', 'R')).toBe(1); expect(batterSide('S', 'L')).toBe(-1)
})
```

`tests/game/flight.test.js`:
```js
import { test, expect } from 'vitest'
import { createRng } from '../../src/game/rng.js'
import { DEFAULT_TUNING } from '../../src/game/tuning.js'
import { launchBall, stepBall, fenceAt, placeholderResult } from '../../src/game/flight.js'

const t = { ...DEFAULT_TUNING }
const fly = (ev, launch, spray = 0) => { const hit = { ev, launch, spray, quality: 1, foul: false, bunt: false }; const b = launchBall(hit, t); while (!b.done) stepBall(b, t); return { hit, b } }

test('fence is deepest in center', () => {
  expect(fenceAt(0, t)).toBe(t.fenceCenter); expect(fenceAt(45, t)).toBe(t.fenceLine); expect(fenceAt(-45, t)).toBe(t.fenceLine)
})
test('120 mph at 30 degrees is a home run', () => { expect(fly(120, 30).b.homer).toBe(true) })
test('100 mph at 30 degrees carries past 300 ft but stays in the park', () => {
  const { b } = fly(100, 30); expect(b.homer).toBe(false); expect(b.landed.dist).toBeGreaterThan(300)
})
test('grounder lands quickly', () => { expect(fly(90, -5).b.landed.frame).toBeLessThan(20) })
test('placeholder results', () => {
  const rng = createRng(1)
  const foul = { hit: { ev: 90, launch: 20, spray: 60, foul: true }, b: { landed: { dist: 100 } } }
  expect(placeholderResult(foul.hit, foul.b, rng)).toBe('FOUL')
  const hr = fly(120, 30); expect(placeholderResult(hr.hit, hr.b, rng)).toBe('HOME RUN')
  const gb = fly(70, -5); expect(['SINGLE', 'GROUND OUT']).toContain(placeholderResult(gb.hit, gb.b, rng))
  const pop = fly(80, 60); expect(placeholderResult(pop.hit, pop.b, rng)).toBe('POP OUT')
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run tests/game/pitch.test.js tests/game/bat.test.js tests/game/flight.test.js`
Expected: FAIL (modules not found)

- [ ] **Step 3: Implement**

`src/game/pitch.js`:
```js
// Field coordinates in feet: origin at the middle of home plate, +y toward the pitcher, +x toward first base, z up.
import { clamp, lerp } from './fmath.js'

export const RELEASE_Y = 55
export const RELEASE_Z = 5.5
export const ZONE = Object.freeze({ halfWidth: 0.83, bottom: 1.5, top: 3.5 })

export function pitchFrames(velocity, kind, t) {
  const fast = lerp(t.pitchFramesFastMin, t.pitchFramesFastMax, velocity / 99)
  const f = kind === 'fast' ? 1 : kind === 'change' ? t.pitchChangeFactor : t.pitchNormalFactor
  return Math.max(1, Math.round(fast * f))
}

export function createPitch({ releaseX, kind, ratings, rng, tuning: t }) {
  const wander = t.wanderFeet * (1 - ratings.control / 99)
  return {
    kind, frame: 0, total: pitchFrames(ratings.velocity, kind, t),
    startX: releaseX,
    targetX: releaseX * 0.35 + rng.normal() * wander,   // stepping across the rubber shifts the pitch a little
    targetZ: 2.5 + rng.normal() * wander,
    x: releaseX, y: RELEASE_Y, z: RELEASE_Z, drift: 0, curveX: 0,
  }
}

// One frame of flight. curveDir: -1 (left), 0, +1 (right) from the pitcher's controller. Returns true on arrival.
export function stepPitch(p, curveDir, ratings, t) {
  p.frame++
  const prog = p.frame >= p.total ? 1 : p.frame / p.total
  p.drift = clamp(p.drift + curveDir * t.curveAccel * (ratings.curve / 99), -t.curveMaxSpeed, t.curveMaxSpeed)
  p.curveX += p.drift
  p.x = lerp(p.startX, p.targetX, prog) + p.curveX
  p.y = prog === 1 ? 0 : lerp(RELEASE_Y, 0, prog)
  p.z = lerp(RELEASE_Z, p.targetZ, prog) + 2.4 * prog * (1 - prog)
  return prog === 1
}

export const inZone = (x, z) => Math.abs(x) <= ZONE.halfWidth && z >= ZONE.bottom && z <= ZONE.top
```

`src/game/bat.js`:
```js
import { clamp, lerp } from './fmath.js'

export const BATTER_DIST = 3 // ft from the plate's centre line to where the batter stands

// -1: stands on the third-base side (bats right). +1: first-base side (bats left). Switch hitters bat opposite the pitcher.
export function batterSide(bats, pitcherThrows) {
  if (bats === 'L') return 1
  if (bats === 'S') return pitcherThrows === 'L' ? -1 : 1
  return -1
}
export const sweetSpotX = (side, bx, t) => side * BATTER_DIST + bx - side * t.sweetSpotX

// timingErr = (frame the bat reaches the hitting point) - (frame the ball reaches it). Negative = early.
export function resolveSwing({ ballX, ballZ, timingErr, side, bx, contact, power, t, rng }) {
  const win = lerp(t.timingWindowMin, t.timingWindowMax, contact / 99)
  if (Math.abs(timingErr) > win) return null
  const off = Math.abs(ballX - sweetSpotX(side, bx, t))
  if (off > t.reachHalfWidth || ballZ < 0.8 || ballZ > 4.3) return null
  const q = clamp((1 - off / t.reachHalfWidth) * (1 - (0.5 * Math.abs(timingErr)) / Math.max(win, 0.5)), 0, 1)
  const ev = lerp(t.exitVeloMin, t.exitVeloMax, power / 99) * (0.55 + 0.45 * q)
  const spray = clamp(-side * timingErr * t.sprayPerFrame + rng.normal() * 4, -85, 85)   // degrees; negative = left field
  const launch = t.launchBase + (ballZ - t.swingPlaneZ) * t.launchPerFoot + rng.normal() * t.launchNoise * (2 - q)
  return { ev, launch, spray, quality: q, foul: Math.abs(spray) > 45 || q < 0.12, bunt: false }
}

export function resolveBunt({ ballX, ballZ, side, bx, bunt, t, rng }) {
  const off = Math.abs(ballX - sweetSpotX(side, bx, t))
  if (off > t.reachHalfWidth * 1.2 || ballZ < 1 || ballZ > 4) return null
  const skill = bunt / 99
  const spray = clamp(rng.normal() * 18, -60, 60)
  return {
    ev: lerp(t.buntVeloMax, t.buntVeloMin, skill), launch: -12 + rng.normal() * 4, spray, quality: skill,
    foul: Math.abs(spray) > 45 || rng.chance(0.25 * (1 - skill)), bunt: true,
  }
}
```

`src/game/flight.js`:
```js
// Batted-ball flight in feet per frame. Placeholder results stand in for fielding until plan 2.
import { dsin, dcos, len2 } from './fmath.js'

const FT_PER_FRAME_PER_MPH = 5280 / 3600 / 60
const FENCE_HEIGHT = 10

export const fenceAt = (spray, t) => t.fenceCenter + (t.fenceLine - t.fenceCenter) * (Math.min(Math.abs(spray), 45) / 45)

export function launchBall(hit, t) {
  const v = hit.ev * FT_PER_FRAME_PER_MPH
  const vh = v * dcos(hit.launch)
  return { x: 0, y: 1.5, z: 3, vx: vh * dsin(hit.spray), vy: vh * dcos(hit.spray), vz: v * dsin(hit.launch),
    frame: 0, fence: fenceAt(hit.spray, t), landed: null, homer: false, wall: false, done: false }
}

export function stepBall(b, t) {
  const g = t.gravity / 3600
  const keep = 1 - t.drag
  b.frame++
  b.vx *= keep; b.vy *= keep; b.vz = b.vz * keep - g
  b.x += b.vx; b.y += b.vy; b.z += b.vz
  if (!b.landed && !b.wall && len2(b.x, b.y) >= b.fence) {
    if (b.z > FENCE_HEIGHT) { b.homer = true; b.done = true; return }
    b.wall = true; b.vx *= -0.3; b.vy *= -0.3
  }
  if (b.z <= 0) {
    b.z = 0
    if (!b.landed) b.landed = { x: b.x, y: b.y, frame: b.frame, dist: len2(b.x, b.y) }
    if (b.vz < -0.05) { b.vz = -b.vz * 0.4; b.vx *= 0.75; b.vy *= 0.75 } else { b.vz = 0; b.vx *= 0.96; b.vy *= 0.96 }
    if (len2(b.vx, b.vy) < 0.05) b.done = true
  }
  if (b.frame >= 600) b.done = true
}

export function placeholderResult(hit, b, rng) {
  if (hit.foul) return 'FOUL'
  if (b.homer) return 'HOME RUN'
  if (b.wall) return 'DOUBLE'
  const d = b.landed ? b.landed.dist : 0
  if (hit.launch > 50) return 'POP OUT'
  if (hit.launch < 10) return rng.chance(hit.ev > 95 ? 0.45 : hit.ev > 80 ? 0.28 : 0.15) ? 'SINGLE' : 'GROUND OUT'
  if (d > 300) return rng.chance(0.35) ? 'DOUBLE' : 'FLY OUT'
  if (d > 150) return rng.chance(hit.launch < 25 ? 0.6 : 0.3) ? 'SINGLE' : hit.launch < 25 ? 'LINE OUT' : 'FLY OUT'
  return rng.chance(0.5) ? 'SINGLE' : 'LINE OUT'
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/game/pitch.test.js tests/game/bat.test.js tests/game/flight.test.js tests/game/fmath.test.js`
Expected: PASS. That includes the forbidden-function scan, which now covers the new files.

- [ ] **Step 5: Commit**

```bash
git add src/game/pitch.js src/game/bat.js src/game/flight.js tests/game/pitch.test.js tests/game/bat.test.js tests/game/flight.test.js
git commit -m "feat(game): pitch flight and curve, swing contact, batted-ball physics

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

```json:metadata
{"files": ["src/game/pitch.js", "src/game/bat.js", "src/game/flight.js", "tests/game/pitch.test.js", "tests/game/bat.test.js", "tests/game/flight.test.js"], "verifyCommand": "npx vitest run tests/game/pitch.test.js tests/game/bat.test.js tests/game/flight.test.js tests/game/fmath.test.js", "acceptanceCriteria": ["pitch timing by velocity/kind, exact arrival", "curve and control behave", "contact quality/spray/launch rules", "bunts slow, switch hitter side", "flight: HR/fly/grounder distances"], "requiresUserVerification": false}
```

---

### Task 5: At-bat state machine

**Goal:** One function, `stepAtBat`, advances the at-bat by a frame:
- **Phases:** set, windup, flight, ball in play, result.
- **Rules:** the count, walks, strikeouts, fouls (including foul bunts with two strikes), rotating through the lineup, and events for sound.

**Files:**
- Create: `src/game/atbat.js`
- Test: `tests/game/atbat.test.js`

**Acceptance Criteria:**
- [ ] A pitch down the middle with no swing is a called strike. Holding up at release throws a fastball.
- [ ] A pitch that curves hard all the way is a ball. Four balls is a walk and moves to the next batter. Three strikes is a strikeout and adds an out.
- [ ] A well-timed swing puts the ball in play with solid contact. A swing and miss is a strike even on a ball.
- [ ] A foul with two strikes doesn't change the count, but a foul bunt with two strikes is a strikeout.
- [ ] The outs reset after 3 (practice mode). Events are emitted for release, contact, catch and calls.

**Verify:** `npx vitest run tests/game/atbat.test.js` → PASS

**Steps:**

- [ ] **Step 1: Write the failing test**

`tests/game/atbat.test.js`:
```js
import { test, expect } from 'vitest'
import { createRng } from '../../src/game/rng.js'
import { DEFAULT_TUNING } from '../../src/game/tuning.js'
import { BTN } from '../../src/game/controller.js'
import { RELEASE_Y } from '../../src/game/pitch.js'
import { createAtBat, stepAtBat, CONTACT_PLANE } from '../../src/game/atbat.js'

const t = { ...DEFAULT_TUNING }
const hitter = (name = 'Hitter', o = {}) => ({ name, bats: 'R', avg: 0.3, hr: 10, r: { contact: 99, power: 99, speed: 50, steal: 50, bunt: 99, arm: 50, range: 50, fielding: 50 }, ...o })
const pitcher = { name: 'Pitcher', throws: 'R', era: 3, r: { velocity: 50, curve: 99, control: 99, stamina: 50 } }
const setup = () => ({ s: createAtBat({ lineup: [hitter('A'), hitter('B')], pitcher }), rng: createRng(1) })
const events = []

function pitchOnce(s, rng, { kind = 'normal', curve = 0, bat = () => 0 } = {}) {
  stepAtBat(s, bat(s), BTN.a, rng, t); events.push(...s.events)
  const hold = kind === 'fast' ? BTN.up : kind === 'change' ? BTN.down : 0
  while (s.phase === 'windup') { stepAtBat(s, bat(s), hold, rng, t); events.push(...s.events) }
  const dir = curve > 0 ? BTN.right : curve < 0 ? BTN.left : 0
  while (s.phase === 'flight') { stepAtBat(s, bat(s), dir, rng, t); events.push(...s.events) }
  while (s.phase === 'inplay') { stepAtBat(s, 0, 0, rng, t); events.push(...s.events) }
}
function finishResult(s, rng) { while (s.phase === 'result') stepAtBat(s, 0, 0, rng, t) }
const perfectSwing = (s) => {
  if (s.phase !== 'flight' || !s.pitch) return 0
  const crossAt = Math.ceil(s.pitch.total * (1 - (CONTACT_PLANE + s.by) / RELEASE_Y))
  return s.pitch.frame === crossAt - t.swingContactFrame - 1 ? BTN.a : 0
}

test('starts at 0-0 in the set position', () => {
  const { s } = setup(); expect(s.phase).toBe('set'); expect(s.count).toEqual({ balls: 0, strikes: 0, outs: 0 })
})
test('down the middle with no swing is a called strike; up at release is a fastball', () => {
  const { s, rng } = setup(); events.length = 0
  pitchOnce(s, rng, { kind: 'fast' })
  expect(s.pitch.kind).toBe('fast'); expect(s.result).toBe('STRIKE'); expect(s.count.strikes).toBe(1)
  expect(events.map((e) => e.type)).toEqual(expect.arrayContaining(['release', 'catch', 'call']))
})
test('curving hard all the way is a ball; four balls is a walk', () => {
  const { s, rng } = setup()
  for (let i = 0; i < 3; i++) { pitchOnce(s, rng, { curve: 1 }); expect(s.result).toBe('BALL'); finishResult(s, rng) }
  pitchOnce(s, rng, { curve: 1 }); expect(s.result).toBe('WALK'); finishResult(s, rng)
  expect(s.batter.name).toBe('B'); expect(s.count.balls).toBe(0); expect(s.log[0]).toEqual({ batter: 'A', result: 'WALK' })
})
test('three strikes is a strikeout and an out', () => {
  const { s, rng } = setup()
  for (let i = 0; i < 2; i++) { pitchOnce(s, rng); finishResult(s, rng) }
  pitchOnce(s, rng); expect(s.result).toBe('STRIKE OUT'); expect(s.count.outs).toBe(1)
})
test('a well-timed swing puts the ball in play with solid contact', () => {
  const { s, rng } = setup(); events.length = 0
  pitchOnce(s, rng, { bat: perfectSwing })
  expect(s.hit).not.toBeNull(); expect(s.hit.quality).toBeGreaterThan(0.9); expect(s.hit.ev).toBeGreaterThan(100)
  expect(events.some((e) => e.type === 'contact')).toBe(true)
})
test('swing and miss on a ball is still a strike', () => {
  const { s, rng } = setup()
  let pressedOnce = false
  const early = (st) => { if (st.phase === 'windup' && !pressedOnce) { pressedOnce = true; return BTN.a } return 0 }
  pitchOnce(s, rng, { curve: 1, bat: early })
  expect(s.result).toBe('SWING STRIKE'); expect(s.count.strikes).toBe(1)
})
test('two-strike foul keeps the count; two-strike foul bunt is a strikeout', () => {
  const { s, rng } = setup()
  s.count.strikes = 2; s.bx = 0.86          // off the end of the bat: foul
  pitchOnce(s, rng, { bat: perfectSwing }); expect(s.result).toBe('FOUL'); expect(s.count.strikes).toBe(2); finishResult(s, rng)
  s.hit = null
  // force a foul bunt via the end-of-play rule
  s.count.strikes = 2; s.phase = 'inplay'; s.hit = { foul: true, bunt: true }; s.ball = { done: true, frame: 1 }
  stepAtBat(s, 0, 0, rng, t)
  expect(s.result).toBe('STRIKE OUT'); expect(s.count.outs).toBe(1)
})
test('outs reset after three in practice', () => {
  const { s, rng } = setup()
  for (let k = 0; k < 3; k++) { for (let i = 0; i < 3; i++) { pitchOnce(s, rng); finishResult(s, rng) } }
  expect(s.count.outs).toBe(0); expect(s.log).toHaveLength(3)
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run tests/game/atbat.test.js`
Expected: FAIL (module not found)

- [ ] **Step 3: Implement** `src/game/atbat.js`:
```js
// The at-bat state machine. Only controller bitmasks and the seeded random-number generator change it.
// Phases: set -> windup -> flight -> (inplay) -> result -> set
import { createPitch, stepPitch, inZone } from './pitch.js'
import { resolveSwing, resolveBunt, batterSide } from './bat.js'
import { launchBall, stepBall, placeholderResult } from './flight.js'
import { has, pressed } from './controller.js'
import { clamp } from './fmath.js'

export const CONTACT_PLANE = 1.5 // ft in front of the plate where bat meets ball

export function createAtBat({ lineup, pitcher }) {
  return {
    lineup, pitcher, order: 0, batter: lineup[0],
    phase: 'set', frame: 0, phaseFrame: 0,
    side: batterSide(lineup[0].bats, pitcher.throws),
    bx: 0, by: 0, swing: null, bunting: false, buntTried: false, cross: null,
    releaseX: 0, pitch: null, ball: null, hit: null,
    count: { balls: 0, strikes: 0, outs: 0 },
    result: null, batterDone: false,
    prevBat: 0, prevPit: 0, events: [], log: [],
  }
}

const setPhase = (s, p) => { s.phase = p; s.phaseFrame = 0 }
const show = (s, text, batterDone) => { s.result = text; s.batterDone = batterDone; setPhase(s, 'result') }
const dirX = (m) => (has(m, 'right') ? 1 : 0) - (has(m, 'left') ? 1 : 0)
const dirY = (m) => (has(m, 'up') ? 1 : 0) - (has(m, 'down') ? 1 : 0)

export function stepAtBat(s, batIn, pitIn, rng, t) {
  s.frame++; s.phaseFrame++; s.events = []
  const bPrev = s.prevBat, pPrev = s.prevPit
  s.prevBat = batIn; s.prevPit = pitIn

  const live = s.phase === 'set' || s.phase === 'windup' || s.phase === 'flight'
  if (live && !s.swing) {
    s.bx = clamp(s.bx + dirX(batIn) * t.batterMoveSpeed, -t.batterBoxHalfWidth, t.batterBoxHalfWidth)
    s.by = clamp(s.by + dirY(batIn) * t.batterMoveSpeed, -t.batterBoxHalfDepth, t.batterBoxHalfDepth)
    s.bunting = has(batIn, 'b')
    if (!s.bunting && s.phase !== 'set' && pressed(batIn, bPrev, 'a')) s.swing = { start: s.frame, done: false }
  }

  if (s.phase === 'set') {
    s.releaseX = clamp(s.releaseX + dirX(pitIn) * t.pitcherMoveSpeed, -t.pitcherMoveFeet, t.pitcherMoveFeet)
    if (pressed(pitIn, pPrev, 'a')) setPhase(s, 'windup')
  } else if (s.phase === 'windup') {
    if (s.phaseFrame >= t.windupFrames) {
      const kind = has(pitIn, 'up') ? 'fast' : has(pitIn, 'down') ? 'change' : 'normal'
      s.pitch = createPitch({ releaseX: s.releaseX, kind, ratings: s.pitcher.r, rng, tuning: t })
      s.events.push({ type: 'release', kind })
      setPhase(s, 'flight')
    }
  } else if (s.phase === 'flight') {
    const prevY = s.pitch.y
    const arrived = stepPitch(s.pitch, dirX(pitIn), s.pitcher.r, t)
    const plane = CONTACT_PLANE + s.by
    if (!s.cross && prevY > plane && s.pitch.y <= plane) s.cross = { frame: s.frame, x: s.pitch.x, z: s.pitch.z }
    if (s.cross && !s.hit) tryContact(s, rng, t)
    if (s.phase === 'flight' && arrived) finishPitch(s)
  } else if (s.phase === 'inplay') {
    stepBall(s.ball, t)
    if (s.ball.homer && !s.ball.cheered) { s.ball.cheered = true; s.events.push({ type: 'homer' }) }
    const settled = s.ball.landed && s.ball.frame - s.ball.landed.frame > 45
    if (s.ball.done || settled || (s.hit.foul && s.ball.frame >= 60)) endPlay(s, placeholderResult(s.hit, s.ball, rng))
  } else if (s.phase === 'result') {
    if (s.phaseFrame >= (s.batterDone ? t.resultFrames : Math.round(t.resultFrames / 2))) nextPitch(s)
  }
}

function tryContact(s, rng, t) {
  if (s.bunting && !s.buntTried) {
    s.buntTried = true
    const hit = resolveBunt({ ballX: s.cross.x, ballZ: s.cross.z, side: s.side, bx: s.bx, bunt: s.batter.r.bunt, t, rng })
    if (hit) startPlay(s, hit, t)
    return
  }
  if (!s.swing || s.swing.done) return
  const contactAt = s.swing.start + t.swingContactFrame
  if (s.frame < contactAt) return
  s.swing.done = true
  const hit = resolveSwing({ ballX: s.cross.x, ballZ: s.cross.z, timingErr: contactAt - s.cross.frame, side: s.side, bx: s.bx,
    contact: s.batter.r.contact, power: s.batter.r.power, t, rng })
  if (hit) startPlay(s, hit, t)
}

function startPlay(s, hit, t) {
  s.hit = hit
  s.ball = launchBall(hit, t)
  s.events.push({ type: hit.bunt ? 'bunt' : 'contact', quality: hit.quality })
  setPhase(s, 'inplay')
}

function finishPitch(s) {
  const c = s.count
  s.events.push({ type: 'catch' })
  const swung = !!s.swing || s.buntTried
  if (swung || inZone(s.pitch.x, s.pitch.z)) {
    c.strikes++
    if (c.strikes >= 3) { c.outs++; s.events.push({ type: 'call', text: 'STRIKE' }); return show(s, 'STRIKE OUT', true) }
    s.events.push({ type: 'call', text: 'STRIKE' })
    return show(s, swung ? 'SWING STRIKE' : 'STRIKE', false)
  }
  c.balls++
  s.events.push({ type: 'call', text: 'BALL' })
  if (c.balls >= 4) return show(s, 'WALK', true)
  show(s, 'BALL', false)
}

function endPlay(s, text) {
  const c = s.count
  if (text === 'FOUL') {
    s.events.push({ type: 'foul' })
    if (c.strikes < 2) c.strikes++
    else if (s.hit.bunt) { c.strikes++; c.outs++; return show(s, 'STRIKE OUT', true) }
    return show(s, 'FOUL', false)
  }
  if (text.endsWith('OUT')) { c.outs++; s.events.push({ type: 'out' }) }
  show(s, text, true)
}

function nextPitch(s) {
  if (s.batterDone) {
    s.log.push({ batter: s.batter.name, result: s.result })
    s.order = (s.order + 1) % s.lineup.length
    s.batter = s.lineup[s.order]
    s.side = batterSide(s.batter.bats, s.pitcher.throws)
    s.count.balls = 0; s.count.strikes = 0
    if (s.count.outs >= 3) s.count.outs = 0
    s.bx = 0; s.by = 0
  }
  s.pitch = null; s.ball = null; s.hit = null; s.swing = null; s.cross = null
  s.buntTried = false; s.bunting = false; s.result = null; s.batterDone = false; s.releaseX = 0
  setPhase(s, 'set')
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/game/atbat.test.js tests/game/fmath.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/game/atbat.js tests/game/atbat.test.js
git commit -m "feat(game): at-bat state machine - count, walks, strikeouts, fouls, lineup, sound events

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

```json:metadata
{"files": ["src/game/atbat.js", "tests/game/atbat.test.js"], "verifyCommand": "npx vitest run tests/game/atbat.test.js tests/game/fmath.test.js", "acceptanceCriteria": ["called strike / fastball", "ball, walk, next batter", "strikeout adds out", "well-timed swing in play", "swing-and-miss strike", "foul rules incl. 2-strike foul bunt", "outs reset after 3", "events emitted"], "requiresUserVerification": false}
```

---

### Task 6: Prototype computer pitcher and batter, plus the determinism check

**Goal:** A simple computer opponent, so the owner can bat against the computer or pitch to it. A computer-vs-computer run proves that replays come out identical.

**Files:**
- Create: `src/game/ai.js`
- Test: `tests/game/ai.test.js`

**Acceptance Criteria:**
- [ ] The computer pitcher sets up, throws, mixes pitch types and sometimes curves the ball.
- [ ] The computer batter moves toward the expected pitch location, swings at most strikes, sometimes chases, and its timing scatters around perfect.
- [ ] 300 computer-vs-computer plate appearances produce at least 3 kinds of result, a batting average between .100 and .600, strikeouts under 50% and walks under 35%.
- [ ] The same seed gives an identical log, and a different seed gives a different log.

**Verify:** `npx vitest run tests/game/ai.test.js` → PASS

**Steps:**

- [ ] **Step 1: Write the failing test**

`tests/game/ai.test.js`:
```js
import { test, expect } from 'vitest'
import { createRng } from '../../src/game/rng.js'
import { DEFAULT_TUNING } from '../../src/game/tuning.js'
import { createAtBat, stepAtBat } from '../../src/game/atbat.js'
import { createCpuPitcher, cpuPitcher, createCpuBatter, cpuBatter } from '../../src/game/ai.js'

const t = { ...DEFAULT_TUNING }
const avg = { contact: 50, power: 50, speed: 50, steal: 50, bunt: 50, arm: 50, range: 50, fielding: 50 }
function simulate(seed, pas) {
  const rng = createRng(seed)
  const lineup = Array.from({ length: 9 }, (_, i) => ({ name: 'H' + i, bats: i % 3 === 0 ? 'L' : 'R', r: avg }))
  const s = createAtBat({ lineup, pitcher: { name: 'P', throws: 'R', r: { velocity: 50, curve: 50, control: 50, stamina: 50 } } })
  const mp = createCpuPitcher(), mb = createCpuBatter()
  let guard = 0
  while (s.log.length < pas && guard++ < 3_000_000) {
    const b = cpuBatter(s, rng, t, mb)
    const p = cpuPitcher(s, rng, t, mp)
    stepAtBat(s, b, p, rng, t)
  }
  return s.log
}

test('computer vs computer produces believable variety', () => {
  const log = simulate(7, 300)
  expect(log).toHaveLength(300)
  const n = (r) => log.filter((x) => x.result === r).length
  const hits = n('SINGLE') + n('DOUBLE') + n('HOME RUN')
  const ab = 300 - n('WALK')
  expect(new Set(log.map((x) => x.result)).size).toBeGreaterThanOrEqual(3)
  expect(hits / ab).toBeGreaterThan(0.1); expect(hits / ab).toBeLessThan(0.6)
  expect(n('STRIKE OUT') / 300).toBeLessThan(0.5)
  expect(n('WALK') / 300).toBeLessThan(0.35)
})
test('same seed replays identically; different seed differs', () => {
  expect(simulate(5, 120)).toEqual(simulate(5, 120))
  expect(simulate(5, 120)).not.toEqual(simulate(6, 120))
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run tests/game/ai.test.js`
Expected: FAIL (module not found)

- [ ] **Step 3: Implement** `src/game/ai.js`:
```js
// Prototype computer opponent. It returns controller bitmasks exactly like a human, so replays stay deterministic.
// The Easy/Normal/Hard levels come in plan 3.
import { BTN } from './controller.js'
import { inZone, RELEASE_Y } from './pitch.js'
import { CONTACT_PLANE } from './atbat.js'
import { BATTER_DIST } from './bat.js'

export const createCpuPitcher = () => ({ wait: null, target: 0, kind: 'normal', curve: 0, curveFrames: 0 })

export function cpuPitcher(s, rng, t, m) {
  if (s.phase === 'set') {
    if (m.wait === null) {
      m.wait = s.frame + rng.int(25, 70)
      m.target = rng.range(-1, 1) * t.pitcherMoveFeet * 0.6
      const k = rng.next(); m.kind = k < 0.45 ? 'fast' : k < 0.8 ? 'normal' : 'change'
      const c = rng.next(); m.curve = c < 0.5 ? 0 : c < 0.75 ? -1 : 1
      m.curveFrames = rng.int(5, 25)
    }
    if (s.frame >= m.wait) return BTN.a
    if (s.releaseX < m.target - t.pitcherMoveSpeed) return BTN.right
    if (s.releaseX > m.target + t.pitcherMoveSpeed) return BTN.left
    return 0
  }
  if (s.phase === 'windup') return m.kind === 'fast' ? BTN.up : m.kind === 'change' ? BTN.down : 0
  if (s.phase === 'flight') { m.wait = null; return m.curve && s.pitch.frame < m.curveFrames ? (m.curve > 0 ? BTN.right : BTN.left) : 0 }
  m.wait = null
  return 0
}

export const createCpuBatter = () => ({ plan: null })

export function cpuBatter(s, rng, t, m, skill = { timingSd: 1.8, chase: 0.25, take: 0.12 }) {
  if (s.phase !== 'flight' || !s.pitch) { m.plan = null; return 0 }
  if (!m.plan) {
    const p = s.pitch
    const crossAt = Math.ceil(p.total * (1 - (CONTACT_PLANE + s.by) / RELEASE_Y))
    const swing = inZone(p.targetX, p.targetZ) ? !rng.chance(skill.take) : rng.chance(skill.chase)
    const err = Math.round(rng.normal() * skill.timingSd)
    m.plan = { swing, pressAt: crossAt - t.swingContactFrame - 1 + err, wantBx: p.targetX - s.side * (BATTER_DIST - t.sweetSpotX) }
  }
  let mask = 0
  if (s.bx < m.plan.wantBx - t.batterMoveSpeed) mask |= BTN.right
  else if (s.bx > m.plan.wantBx + t.batterMoveSpeed) mask |= BTN.left
  if (m.plan.swing && s.pitch.frame === m.plan.pressAt) mask |= BTN.a
  return mask
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/game/ai.test.js tests/game/fmath.test.js`
Expected: PASS. If the batting average falls outside .100–.600, adjust `skill.timingSd` (wider means fewer hits) and nothing else. Tuning the feel happens with the owner at Checkpoint 1.

- [ ] **Step 5: Commit**

```bash
git add src/game/ai.js tests/game/ai.test.js
git commit -m "feat(game): prototype computer pitcher and batter; deterministic replay test

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

```json:metadata
{"files": ["src/game/ai.js", "tests/game/ai.test.js"], "verifyCommand": "npx vitest run tests/game/ai.test.js tests/game/fmath.test.js", "acceptanceCriteria": ["CPU pitcher throws/mixes/curves", "CPU batter tracks and swings", "300 PA sanity ranges", "same seed identical log"], "requiresUserVerification": false}
```

---

### Task 7: Renderer (framebuffer, Scale2x, font, sprites, at-bat scene)

**Goal:** Draw the approved look: an original smoothed 8-bit scene seen from high behind the plate, with the batter pose the owner signed off on, team-colored uniforms and rounded HUD boxes.

**Files:**
- Create: `src/game/render/fb.js`, `src/game/render/scale2x.js`, `src/game/render/screen.js`, `src/game/render/font.js`, `src/game/render/sprites.js`, `src/game/render/atbat-view.js`
- Test: `tests/game/render.test.js`

**Acceptance Criteria:**
- [ ] `rgb('#ff0000')` packs to `0xff0000ff`, and drawing outside the framebuffer is ignored.
- [ ] Scale2x leaves flat color unchanged and rounds a diagonal step (EPX rule).
- [ ] Text draws pixels in 6-pixel character cells.
- [ ] Shape sprites have black outlines, mirroring flips them, and blitting skips transparent pixels.
- [ ] The projection puts the plate at screen y 202, the mound at about 104 and second base at about 52.
- [ ] The at-bat view draws every phase without errors. During flight the ball shows near its projected spot.

**Verify:** `npx vitest run tests/game/render.test.js` → PASS

**Steps:**

- [ ] **Step 1: Write the failing test**

`tests/game/render.test.js`:
```js
import { test, expect } from 'vitest'
import { rgb, createFb, px } from '../../src/game/render/fb.js'
import { scale2x } from '../../src/game/render/scale2x.js'
import { text } from '../../src/game/render/font.js'
import { shapeSprite, mirror, blitSprite, batterSprite, BATTER_POSES, uniform } from '../../src/game/render/sprites.js'
import { project, createAtBatView } from '../../src/game/render/atbat-view.js'
import { createAtBat, stepAtBat } from '../../src/game/atbat.js'
import { createRng } from '../../src/game/rng.js'
import { DEFAULT_TUNING } from '../../src/game/tuning.js'
import { BTN } from '../../src/game/controller.js'

test('rgb packs little-endian ABGR; px ignores out of bounds', () => {
  expect(rgb('#ff0000')).toBe(0xff0000ff); expect(rgb('#0000ff')).toBe(0xffff0000)
  const fb = createFb(4, 4); px(fb, -1, 0, 5); px(fb, 9, 9, 5); px(fb, 1, 1, 7)
  expect(fb.data.filter(Boolean)).toEqual(new Uint32Array([7]))
})
test('scale2x: flat stays flat; diagonal step is rounded', () => {
  const flat = new Uint32Array(9).fill(3); const out = new Uint32Array(36)
  scale2x(flat, 3, 3, out); expect([...out].every((v) => v === 3)).toBe(true)
  const X = 9, src = new Uint32Array([0, X, 0, X, 0, 0, 0, 0, 0]); const o = new Uint32Array(36)
  scale2x(src, 3, 3, o)
  expect(o[2 * 6 + 2]).toBe(X)        // top-left quarter of the centre pixel takes the shared up/left colour
  expect(o[2 * 6 + 3]).toBe(0); expect(o[3 * 6 + 2]).toBe(0); expect(o[3 * 6 + 3]).toBe(0)
})
test('font draws in 6px cells', () => {
  const fb = createFb(20, 8); text(fb, 'I1', 0, 0, 1)
  const cols = new Set(); for (let i = 0; i < fb.data.length; i++) if (fb.data[i]) cols.add(i % 20)
  expect([...cols].some((c) => c < 5)).toBe(true); expect([...cols].some((c) => c >= 6 && c < 11)).toBe(true)
})
test('sprites: outlined, mirrored, transparent blit', () => {
  const red = rgb('#ff0000'), black = rgb('#000000')
  const s = shapeSprite(9, 9, (d) => d.ell(4.5, 4.5, 2.5, 2.5, red))
  expect(s.data[4 * 9 + 4]).toBe(red); expect(s.data[4 * 9 + 1]).toBe(black); expect(s.data[0]).toBe(0)
  const half = shapeSprite(4, 1, (d) => d.px(0, 0, red)); expect(mirror(half).data[3]).toBe(red)
  const fb = createFb(9, 9); fb.data.fill(5); blitSprite(fb, s, 0, 0); expect(fb.data[0]).toBe(5); expect(fb.data[4 * 9 + 4]).toBe(red)
  const u = uniform({ colors: { primary: '#0c2340', secondary: '#ffffff' } })
  for (const pose of BATTER_POSES) expect(batterSprite(u, pose).data.some(Boolean)).toBe(true)
})
test('projection landmarks', () => {
  expect(project(0, 0).sy).toBeCloseTo(202, 0)
  expect(Math.abs(project(0, 60.5).sy - 104)).toBeLessThan(2)
  expect(Math.abs(project(0, 127.28).sy - 52)).toBeLessThan(2)
  expect(project(-3, 0).sx).toBeCloseTo(98, 0)
})
test('at-bat view draws every phase; ball appears in flight', () => {
  const t = { ...DEFAULT_TUNING }
  const team = { abbr: 'NYA', colors: { primary: '#0c2340', secondary: '#ffffff' } }
  const opp = { abbr: 'CIN', colors: { primary: '#c6011f', secondary: '#ffffff' } }
  const view = createAtBatView({ battingTeam: team, fieldingTeam: opp })
  const r = { contact: 50, power: 50, speed: 50, steal: 50, bunt: 50, arm: 50, range: 50, fielding: 50 }
  const s = createAtBat({ lineup: [{ name: 'Babe Ruth', bats: 'L', avg: 0.356, hr: 60, r }], pitcher: { name: 'Don Gullett', throws: 'L', era: 2.42, r: { velocity: 60, curve: 60, control: 99, stamina: 60 } } })
  const rng = createRng(1); const seen = new Set()
  view.draw(s, t); seen.add(s.phase)
  stepAtBat(s, 0, BTN.a, rng, t)
  for (let i = 0; i < 400 && seen.size < 4; i++) {
    stepAtBat(s, 0, 0, rng, t); view.draw(s, t); seen.add(s.phase)
    if (s.phase === 'flight' && s.pitch.frame === 10) {
      const p = project(s.pitch.x, s.pitch.y, s.pitch.z), W = 256
      let found = false
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (view.fb.data[(Math.round(p.sy) + dy) * W + Math.round(p.sx) + dx] === rgb('#ffffff')) found = true
      expect(found).toBe(true)
    }
  }
  expect([...seen]).toEqual(expect.arrayContaining(['set', 'windup', 'flight', 'result']))
  expect(view.fb.data.every(Boolean)).toBe(true)   // every pixel painted
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run tests/game/render.test.js`
Expected: FAIL (modules not found)

- [ ] **Step 3: Implement**

`src/game/render/fb.js`:
```js
// 256x224 framebuffer of packed pixels (little-endian ABGR, ready for ImageData).
export const W = 256, H = 224
export function rgb(hex) {
  const n = parseInt(hex.slice(1), 16)
  return (0xff000000 | ((n & 0xff) << 16) | (n & 0xff00) | ((n >> 16) & 0xff)) >>> 0
}
export const createFb = (w = W, h = H) => ({ w, h, data: new Uint32Array(w * h) })
export function px(fb, x, y, c) { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < fb.w && y < fb.h) fb.data[y * fb.w + x] = c }
export function rect(fb, x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) px(fb, x + i, y + j, c) }
// Darken a pixel by factor f (0..1): used for shadows.
export function darken(fb, x, y, f) {
  x = Math.round(x); y = Math.round(y)
  if (x < 0 || y < 0 || x >= fb.w || y >= fb.h) return
  const i = y * fb.w + x, c = fb.data[i]
  const r = (c & 0xff) * f, g = ((c >> 8) & 0xff) * f, b = ((c >> 16) & 0xff) * f
  fb.data[i] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0
}
```

`src/game/render/scale2x.js`:
```js
// Scale2x (EPX): doubles the image and rounds stair-step diagonals while keeping edges crisp.
export function scale2x(src, sw, sh, dst) {
  const dw = sw * 2
  for (let y = 0; y < sh; y++) {
    const up = (y > 0 ? y - 1 : y) * sw, row = y * sw, dn = (y < sh - 1 ? y + 1 : y) * sw
    for (let x = 0; x < sw; x++) {
      const l = x > 0 ? x - 1 : x, r = x < sw - 1 ? x + 1 : x
      const P = src[row + x], A = src[up + x], B = src[row + r], C = src[row + l], D = src[dn + x]
      const o = y * 2 * dw + x * 2
      dst[o] = C === A && C !== D && A !== B ? A : P
      dst[o + 1] = A === B && A !== C && B !== D ? B : P
      dst[o + dw] = D === C && D !== B && C !== A ? C : P
      dst[o + dw + 1] = B === D && B !== A && D !== C ? D : P
    }
  }
  return dst
}
```

`src/game/render/screen.js`:
```js
// Presents the 256x224 framebuffer on a canvas, smoothed with Scale2x `passes` times (default 2 -> 1024x896).
import { W, H } from './fb.js'
import { scale2x } from './scale2x.js'

export function createScreen(canvas, passes = 2) {
  const f = 1 << passes
  canvas.width = W * f; canvas.height = H * f
  const ctx = canvas.getContext('2d')
  const img = ctx.createImageData(W * f, H * f)
  const out = new Uint32Array(img.data.buffer)
  const mid = passes === 2 ? new Uint32Array(W * 2 * H * 2) : null
  return {
    present(fb) {
      if (passes === 0) out.set(fb.data)
      else if (passes === 1) scale2x(fb.data, W, H, out)
      else { scale2x(fb.data, W, H, mid); scale2x(mid, W * 2, H * 2, out) }
      ctx.putImageData(img, 0, 0)
    },
  }
}
```

`src/game/render/font.js`:
```js
// 5x7 pixel font in 6px cells (columns, bit 0 = top row). Uppercase, digits, '.', space.
import { px } from './fb.js'
const FONT = {
  0: [0x3e, 0x51, 0x49, 0x45, 0x3e], 1: [0x00, 0x42, 0x7f, 0x40, 0x00], 2: [0x42, 0x61, 0x51, 0x49, 0x46], 3: [0x21, 0x41, 0x45, 0x4b, 0x31],
  4: [0x18, 0x14, 0x12, 0x7f, 0x10], 5: [0x27, 0x45, 0x45, 0x45, 0x39], 6: [0x3c, 0x4a, 0x49, 0x49, 0x30], 7: [0x01, 0x71, 0x09, 0x05, 0x03],
  8: [0x36, 0x49, 0x49, 0x49, 0x36], 9: [0x06, 0x49, 0x49, 0x29, 0x1e],
  A: [0x7e, 0x11, 0x11, 0x11, 0x7e], B: [0x7f, 0x49, 0x49, 0x49, 0x36], C: [0x3e, 0x41, 0x41, 0x41, 0x22], D: [0x7f, 0x41, 0x41, 0x22, 0x1c],
  E: [0x7f, 0x49, 0x49, 0x49, 0x41], F: [0x7f, 0x09, 0x09, 0x09, 0x01], G: [0x3e, 0x41, 0x49, 0x49, 0x7a], H: [0x7f, 0x08, 0x08, 0x08, 0x7f],
  I: [0x00, 0x41, 0x7f, 0x41, 0x00], J: [0x20, 0x40, 0x41, 0x3f, 0x01], K: [0x7f, 0x08, 0x14, 0x22, 0x41], L: [0x7f, 0x40, 0x40, 0x40, 0x40],
  M: [0x7f, 0x02, 0x0c, 0x02, 0x7f], N: [0x7f, 0x04, 0x08, 0x10, 0x7f], O: [0x3e, 0x41, 0x41, 0x41, 0x3e], P: [0x7f, 0x09, 0x09, 0x09, 0x06],
  Q: [0x3e, 0x41, 0x51, 0x21, 0x5e], R: [0x7f, 0x09, 0x19, 0x29, 0x46], S: [0x46, 0x49, 0x49, 0x49, 0x31], T: [0x01, 0x01, 0x7f, 0x01, 0x01],
  U: [0x3f, 0x40, 0x40, 0x40, 0x3f], V: [0x1f, 0x20, 0x40, 0x20, 0x1f], W: [0x3f, 0x40, 0x38, 0x40, 0x3f], X: [0x63, 0x14, 0x08, 0x14, 0x63],
  Y: [0x07, 0x08, 0x70, 0x08, 0x07], Z: [0x61, 0x51, 0x49, 0x45, 0x43], '.': [0x00, 0x60, 0x60, 0x00, 0x00], ' ': [0, 0, 0, 0, 0],
}
export const textWidth = (str) => str.length * 6 - 1
export function text(fb, str, x, y, c) {
  ;[...String(str).toUpperCase()].forEach((ch, n) => {
    const cols = FONT[ch] ?? FONT[' ']
    cols.forEach((bits, i) => { for (let j = 0; j < 7; j++) if ((bits >> j) & 1) px(fb, x + n * 6 + i, y + j, c) })
  })
}
```

`src/game/render/sprites.js`:
```js
// Player sprites built from chunky rounded shapes and outlined in black. Original designs.
import { rgb } from './fb.js'

const OUTLINE = rgb('#000000')
const SKIN = rgb('#fcbc8c'), SKIN_D = rgb('#d88c58'), SHOE = rgb('#202020'), BELT = rgb('#202020')
const BAT = rgb('#e0a850'), BAT_D = rgb('#a06820'), GLOVE = rgb('#6a4420'), GEAR = rgb('#9a9aa8')

export function shapeSprite(w, h, draw) {
  const g = new Uint32Array(w * h)
  const set = (x, y, c) => { x = Math.floor(x); y = Math.floor(y); if (x >= 0 && y >= 0 && x < w && y < h) g[y * w + x] = c }
  const d = {
    ell(cx, cy, rx, ry, c) { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry; if (dx * dx + dy * dy <= 1) g[y * w + x] = c } },
    rect(x0, y0, x1, y1, c) { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, c) },
    line(x0, y0, x1, y1, thick, c) { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2 || 1; for (let i = 0; i <= n; i++) { const t = i / n; d.ell(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, thick / 2, thick / 2, c) } },
    px: set,
  }
  draw(d)
  const out = new Uint32Array(g)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (g[y * w + x]) continue
    if ((x > 0 && g[y * w + x - 1]) || (x < w - 1 && g[y * w + x + 1]) || (y > 0 && g[(y - 1) * w + x]) || (y < h - 1 && g[(y + 1) * w + x])) out[y * w + x] = OUTLINE
  }
  return { w, h, data: out }
}

export function mirror(s) {
  const out = new Uint32Array(s.w * s.h)
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) out[y * s.w + x] = s.data[y * s.w + (s.w - 1 - x)]
  return { w: s.w, h: s.h, data: out }
}

export function blitSprite(fb, s, x, y) {
  x = Math.round(x); y = Math.round(y)
  for (let j = 0; j < s.h; j++) {
    const fy = y + j; if (fy < 0 || fy >= fb.h) continue
    for (let i = 0; i < s.w; i++) { const c = s.data[j * s.w + i]; const fx = x + i; if (c && fx >= 0 && fx < fb.w) fb.data[fy * fb.w + fx] = c }
  }
}

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16)
  const ch = (v) => Math.max(0, Math.min(255, Math.round(v * f)))
  return '#' + [ch((n >> 16) & 255), ch((n >> 8) & 255), ch(n & 255)].map((v) => v.toString(16).padStart(2, '0')).join('')
}
// Team uniform: cap and trim in the primary colour, jersey in the secondary.
export function uniform(team) {
  const p = team.colors.primary, s = team.colors.secondary
  return { cap: rgb(p), capLight: rgb(shade(p, 1.6)), trim: rgb(p), jersey: rgb(s), jerseyShade: rgb(shade(s, 0.78)), pants: rgb('#e8e8f0'), pantsShade: rgb('#a8a8c0') }
}

// Batter seen from high behind the plate (right-handed; mirror for lefties). The shoulder line points at the pitcher,
// the front leg hides behind the back leg (only its toe shows), hands by the back shoulder, a sliver of cheek visible.
const POSES = {
  stance: { hands: [14, 17], end: [10, 2] },
  load: { hands: [12, 18], end: [5, 5] },
  swing1: { hands: [16, 21], end: [2, 22] },
  swing2: { hands: [20, 20], end: [36, 19], front: true },
  swing3: { hands: [23, 13], end: [13, 3] },
  bunt: { hands: [20, 18], end: [36, 17], front: true, bunt: true },
}
export const BATTER_POSES = Object.keys(POSES)
export const BATTER_ANCHOR = { x: 12.5, y: 46 }   // feet, for the right-handed sprite

export function batterSprite(u, pose) {
  const p = POSES[pose]
  const [hx, hy] = p.hands, [ex, ey] = p.end
  return shapeSprite(39, 49, (d) => {
    if (!p.front) { d.line(hx, hy, ex, ey, 3, BAT); d.ell(hx + 1, hy + 1.5, 1.6, 1.4, BAT_D) }
    d.rect(15, 31, 21, 38, u.pantsShade); d.ell(21.5, 39.5, 2.6, 1.6, SHOE)             // front leg: only the toe shows
    d.rect(9, 32, 17, 41, u.pants); d.rect(9, 37, 11, 41, u.pantsShade); d.ell(12.5, 44, 6, 3, SHOE) // back leg and right shoe
    d.ell(16, 31.5, 7.5, 4.5, u.pants); d.ell(11.5, 33, 3, 2.5, u.pantsShade)
    d.rect(10, 27, 22, 28, BELT)
    d.ell(16.5, 20.5, 7, 8.5, u.jersey); d.ell(12, 22.5, 3.2, 6, u.jerseyShade)          // torso
    d.rect(14, 19, 17, 19, u.trim); d.rect(17, 20, 17, 21, u.trim); d.rect(16, 22, 16, 23, u.trim); d.rect(15, 24, 15, 25, u.trim) // number
    d.ell(21, 13.5, 3, 2.6, u.jerseyShade); d.line(21, 14, hx + 1.5, hy + 1.5, 3.5, u.jerseyShade) // front arm
    d.ell(11, 16.5, 3.5, 3, u.jersey); d.line(11, 16.5, hx, hy, 3.5, u.jersey)                 // back arm
    if (p.front) d.line(hx, hy, ex, ey, 3, BAT)
    if (p.bunt) { d.ell(hx, hy, 2.4, 2.1, SKIN); d.ell(hx + 6, hy - 0.5, 2.4, 2.1, SKIN) }
    else { d.ell(hx, hy - 0.5, 2.5, 2.2, SKIN); d.ell(hx + 1.8, hy + 1.6, 2.5, 2.2, SKIN); d.px(hx - 1, hy, SKIN_D) }
    d.ell(18.5, 8.5, 6.5, 6, u.cap); d.ell(16.5, 6.5, 2.6, 1.8, u.capLight)              // helmet from behind
    d.ell(24, 11.5, 1.6, 2.4, SKIN)                                                       // cheek sliver toward the pitcher
    d.rect(21, 4, 25, 5, u.cap); d.px(26, 4, u.cap)                                       // brim
    d.ell(22, 11, 2, 2.4, u.cap)                                                          // ear flap
    d.rect(16, 14, 20, 14, SKIN_D)
  })
}

// Pitcher facing the camera. Poses: set, windup, release.
export const PITCHER_ANCHOR = { x: 13, y: 32 }
export function pitcherSprite(u, pose) {
  return shapeSprite(27, 34, (d) => {
    const C = 13
    if (pose === 'windup') { d.rect(C - 4, 21, C - 1, 30, u.pants); d.ell(C + 3, 20, 3.5, 2.5, u.pants) }
    else if (pose === 'release') { d.rect(C - 6, 22, C - 3, 30, u.pants); d.rect(C + 2, 22, C + 5, 28, u.pants) }
    else { d.rect(C - 4, 22, C - 1, 30, u.pants); d.rect(C + 1, 22, C + 4, 30, u.pants) }
    d.ell(pose === 'release' ? C - 4.5 : C - 2.5, 31, 2.6, 1.5, SHOE)
    if (pose !== 'windup') d.ell(pose === 'release' ? C + 4 : C + 3, pose === 'release' ? 29 : 31, 2.6, 1.5, SHOE)
    d.ell(C, 16, 6, 7, u.jersey); d.rect(C - 5, 21, C + 5, 22, BELT); d.rect(C - 1, 12, C, 19, u.trim)
    if (pose === 'set') d.ell(C, 15, 2.6, 2.2, GLOVE)
    else if (pose === 'windup') { d.line(C - 5, 12, C - 2, 4, 3, u.jersey); d.line(C + 5, 12, C + 2, 4, 3, u.jersey); d.ell(C, 2.5, 3, 2.2, GLOVE) }
    else { d.line(C + 5, 12, C + 9, 20, 3, u.jersey); d.ell(C + 9, 21, 1.8, 1.8, SKIN); d.line(C - 5, 12, C - 9, 15, 3, u.jersey); d.ell(C - 9.5, 15.5, 2.4, 2, GLOVE) }
    d.ell(C, 7.5, 4, 4, SKIN); d.ell(C, 5, 4.4, 2.6, u.cap); d.rect(C - 3, 6, C + 3, 6, u.cap)
    d.px(C - 2, 8, OUTLINE); d.px(C + 1, 8, OUTLINE)
  })
}

// Catcher crouched, seen from behind.
export const CATCHER_ANCHOR = { x: 12, y: 15 }
export function catcherSprite(u) {
  return shapeSprite(25, 17, (d) => {
    d.ell(12, 10, 9, 5, GEAR); d.ell(12, 10, 7.5, 4, u.jersey)
    d.ell(12, 4.5, 5.5, 4, u.cap)
    d.ell(4, 14, 3, 2, SHOE); d.ell(20, 14, 3, 2, SHOE)
  })
}
```

`src/game/render/atbat-view.js`:
```js
// The at-bat scene: a raised camera behind home plate looking out at the infield (original layout).
import { W, H, rgb, createFb, px, rect, darken } from './fb.js'
import { text, textWidth } from './font.js'
import { batterSprite, pitcherSprite, catcherSprite, uniform, mirror, blitSprite, BATTER_POSES, BATTER_ANCHOR, PITCHER_ANCHOR, CATCHER_ANCHOR } from './sprites.js'
import { BATTER_DIST } from '../bat.js'

// Depth y (ft from the plate) compresses toward the top of the screen; sideways scale shrinks faster than height.
const A = 290, B = 118.5, KX0 = 10, BX = 15, KZ0 = 10, HORIZON_TOP = 37
export function project(x, y, z = 0) {
  const kx = (KX0 * BX) / (y + BX), kz = (KZ0 * B) / (y + B)
  return { sx: 128 + x * kx, sy: 202 - (A * y) / (y + B) - z * kz }
}
function unproject(sx, sy) {
  const u = 202 - sy
  if (u >= A) return null
  const y = (B * u) / (A - u)
  return { x: (sx - 128) / ((KX0 * BX) / (y + BX)), y }
}

const C = {
  grass: rgb('#00a844'), grass2: rgb('#00c058'), dirt: rgb('#d86c20'), dirt2: rgb('#b04c08'), line: rgb('#fcfcfc'),
  crowdBg: rgb('#202070'), crowd: [rgb('#fc9838'), rgb('#f8f8f8'), rgb('#a4e4fc'), rgb('#fcbc8c'), rgb('#404090'), rgb('#404090'), rgb('#404090')],
  wall: rgb('#fcd878'), pad: rgb('#006830'), black: rgb('#000000'), white: rgb('#fcfcfc'), yellow: rgb('#fcd878'), gray: rgb('#7c7c7c'),
  ball: rgb('#ffffff'),
}

function isDirt(x, y) {
  if (x * x + y * y < 169) return true                                   // home plate circle, 13 ft
  const my = y - 60.5
  if (x * x + my * my < 81) return true                                  // mound, 9 ft
  const inGrass = Math.abs(x) + Math.abs(y - 63.64) < 60                 // infield grass diamond
  return !inGrass && y > 0 && x * x + my * my < 95 * 95                  // infield dirt arc, 95 ft from the rubber
}

function buildBackground() {
  const fb = createFb()
  for (let sy = 0; sy < H; sy++) for (let sx = 0; sx < W; sx++) {
    let c
    if (sy < 32) c = sy % 3 === 2 ? C.crowdBg : C.crowd[(((sx * 73856093) ^ (sy * 19349663)) >>> 0) % 7]
    else if (sy < 34) c = C.wall
    else if (sy < HORIZON_TOP) c = C.pad
    else {
      const p = unproject(sx + 0.5, sy + 0.5)
      if (!p) c = C.grass
      else if (isDirt(p.x, p.y)) c = (sx * 7 + sy * 13) % 17 === 0 ? C.dirt2 : C.dirt
      else c = Math.floor(Math.sqrt(p.x * p.x + p.y * p.y) / 18) % 2 ? C.grass : C.grass2
    }
    fb.data[sy * W + sx] = c
  }
  for (let d = 4; d < 420; d += 0.25) for (const s of [-1, 1]) {           // foul lines
    const p = project((s * d) / Math.SQRT2, d / Math.SQRT2)
    if (p.sy >= HORIZON_TOP) px(fb, p.sx, p.sy, C.line)
  }
  for (const [bx, by] of [[63.64, 63.64], [0, 127.28], [-63.64, 63.64]]) { const p = project(bx, by); rect(fb, Math.round(p.sx) - 3, Math.round(p.sy) - 1, 6, 3, C.white) }
  const rub = project(0, 60.5); rect(fb, Math.round(rub.sx) - 4, Math.round(rub.sy) - 1, 8, 2, C.white)
  const hp = project(0, 0.4); rect(fb, Math.round(hp.sx) - 7, Math.round(hp.sy) - 2, 14, 3, C.white); rect(fb, Math.round(hp.sx) - 4, Math.round(hp.sy) + 1, 8, 1, C.white)
  for (const s of [-1, 1]) {                                                // batter's boxes: 4 ft x 6 ft, 6 in from the plate
    const x0 = s * 1.21, x1 = s * 5.21
    for (let i = 0; i <= 40; i++) {
      const f = i / 40
      for (const [x, y] of [[x0 + (x1 - x0) * f, -3], [x0 + (x1 - x0) * f, 3], [x0, -3 + 6 * f], [x1, -3 + 6 * f]]) { const p = project(x, y); px(fb, p.sx, p.sy, C.white) }
    }
  }
  return fb
}

function box(fb, x, y, w, h) {
  rect(fb, x + 2, y, w - 4, h, C.black); rect(fb, x, y + 2, w, h - 4, C.black); rect(fb, x + 1, y + 1, w - 2, h - 2, C.black)
  rect(fb, x + 2, y, w - 4, 1, C.white); rect(fb, x + 2, y + h - 1, w - 4, 1, C.white); rect(fb, x, y + 2, 1, h - 4, C.white); rect(fb, x + w - 1, y + 2, 1, h - 4, C.white)
  px(fb, x + 1, y + 1, C.white); px(fb, x + w - 2, y + 1, C.white); px(fb, x + 1, y + h - 2, C.white); px(fb, x + w - 2, y + h - 2, C.white)
}
const last = (name) => String(name).split(' ').slice(-1)[0].toUpperCase().slice(0, 10)
const avg3 = (v) => (v >= 1 ? '1.000' : '.' + String(Math.round(v * 1000)).padStart(3, '0'))

function shadow(fb, cx, cy, rx) { for (let i = -rx; i <= rx; i++) for (let j = -1; j <= 1; j++) if ((i * i) / (rx * rx) + (j * j) / 2 <= 1) darken(fb, cx + i, cy + j, 0.65) }

function batterPose(s, t) {
  const live = s.phase === 'set' || s.phase === 'windup' || s.phase === 'flight'
  if (s.bunting && live) return 'bunt'
  if (!s.swing) return 'stance'
  const f = s.frame - s.swing.start
  if (f < 2) return 'load'
  if (f < t.swingContactFrame) return 'swing1'
  if (f < t.swingContactFrame + 3) return 'swing2'
  return 'swing3'
}
function pitcherPose(s, t) {
  if (s.phase === 'windup') return s.phaseFrame > t.windupFrames - 6 ? 'release' : 'windup'
  if (s.phase === 'flight' && s.pitch && s.pitch.frame < 8) return 'release'
  return 'set'
}

export function createAtBatView({ battingTeam, fieldingTeam }) {
  const bg = buildBackground()
  const fb = createFb()
  const ub = uniform(battingTeam), uf = uniform(fieldingTeam)
  const bat = {}
  for (const pose of BATTER_POSES) { const sp = batterSprite(ub, pose); bat[pose] = { R: sp, L: mirror(sp) } }
  const pit = { set: pitcherSprite(uf, 'set'), windup: pitcherSprite(uf, 'windup'), release: pitcherSprite(uf, 'release') }
  const catcher = catcherSprite(uf)

  function drawBall(b) {
    const g = project(b.x, b.y, 0); darken(fb, g.sx, g.sy, 0.6); darken(fb, g.sx + 1, g.sy, 0.6)
    const p = project(b.x, b.y, b.z)
    if (p.sy < HORIZON_TOP) return
    px(fb, p.sx, p.sy, C.ball)
    if (b.y < 40) { px(fb, p.sx + 1, p.sy, C.ball); px(fb, p.sx, p.sy + 1, C.ball); px(fb, p.sx + 1, p.sy + 1, rgb('#bcbcbc')) }
  }

  function hud(s) {
    box(fb, 4, 40, 44, 32)
    text(fb, battingTeam.abbr ?? 'BAT', 8, 44, C.yellow); text(fb, 'OUT ' + s.count.outs, 8, 53, C.white); text(fb, 'PRAC', 8, 62, C.gray)
    box(fb, 206, 40, 46, 32)
    text(fb, 'B ' + s.count.balls, 210, 44, C.white); text(fb, 'S ' + s.count.strikes, 210, 53, C.white); text(fb, 'O ' + s.count.outs, 210, 62, C.white)
    box(fb, 2, 196, 74, 24)
    text(fb, 'P ' + last(s.pitcher.name), 6, 199, C.white); text(fb, 'ERA ' + Number(s.pitcher.era ?? 0).toFixed(2), 6, 209, C.yellow)
    box(fb, 180, 196, 74, 24)
    text(fb, s.order + 1 + ' ' + last(s.batter.name), 184, 199, C.white); text(fb, avg3(s.batter.avg ?? 0) + ' ' + (s.batter.hr ?? 0) + ' HR', 184, 209, C.yellow)
    if (s.phase === 'result' && s.result) {
      const w = textWidth(s.result) + 12
      box(fb, 128 - (w >> 1), 116, w, 15); text(fb, s.result, 128 - (w >> 1) + 6, 120, C.yellow)
    }
  }

  return {
    fb,
    draw(s, t) {
      fb.data.set(bg.data)
      const pp = project(s.releaseX, 60.5)
      shadow(fb, pp.sx, pp.sy, 6)
      blitSprite(fb, pit[pitcherPose(s, t)], pp.sx - PITCHER_ANCHOR.x, pp.sy - PITCHER_ANCHOR.y)
      const ball = s.phase === 'flight' ? s.pitch : s.phase === 'inplay' ? s.ball : null
      if (ball && ball.y > 2) drawBall(ball)
      const cp = project(0, -3.2)
      blitSprite(fb, catcher, cp.sx - CATCHER_ANCHOR.x, cp.sy - CATCHER_ANCHOR.y)
      const pose = batterPose(s, t)
      const spr = s.side < 0 ? bat[pose].R : bat[pose].L
      const ax = s.side < 0 ? BATTER_ANCHOR.x : spr.w - BATTER_ANCHOR.x
      const bp = project(s.side * BATTER_DIST + s.bx, s.by)
      shadow(fb, bp.sx, bp.sy, 12)
      blitSprite(fb, spr, bp.sx - ax, bp.sy - BATTER_ANCHOR.y)
      if (ball && ball.y <= 2) drawBall(ball)
      hud(s)
    },
  }
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/game/render.test.js`
Expected: PASS. If the "ball appears in flight" check fails because a HUD box covers the ball at frame 10, change that frame to 6 in the test. Don't move the HUD.

- [ ] **Step 5: Commit**

```bash
git add src/game/render tests/game/render.test.js
git commit -m "feat(game): smoothed 8-bit renderer - framebuffer, Scale2x, pixel font, outlined sprites, at-bat scene

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

```json:metadata
{"files": ["src/game/render/fb.js", "src/game/render/scale2x.js", "src/game/render/screen.js", "src/game/render/font.js", "src/game/render/sprites.js", "src/game/render/atbat-view.js", "tests/game/render.test.js"], "verifyCommand": "npx vitest run tests/game/render.test.js", "acceptanceCriteria": ["rgb packing / bounds", "scale2x EPX rule", "6px font cells", "outlined + mirrored sprites", "projection landmarks", "every phase draws, ball visible in flight"], "requiresUserVerification": false}
```

---

### Task 8: Sound, tuning panel and the "Play Ball (preview)" screen

**Goal:** A playable preview inside O.P.S. Baseball:
- **Home screen:** a new **Play Ball (preview)** button opens the game.
- **Before play:** choose **You bat** or **You pitch**.
- **The game:** 1927 Yankees vs 1975 Reds, with keyboard or on-screen touch controls and synthesized sound.
- **Pause menu:** Resume, Swap, Exit, and the tuning sliders.
- **Offline:** team files are cached after first use.

**Files:**
- Create: `src/game/audio.js`, `src/game/tune-panel.js`, `src/game/main.js`
- Modify: `index.html` (home button and `#ball` section), `src/styles.css` (#ball and tuning styles), `src/app.js` (launch Play Ball), `vite.config.js` (runtime-cache team files)
- Test: `tests/game/tune-panel.test.js`

**Acceptance Criteria:**
- [ ] The tuning panel shows one slider per schema entry. Moving a slider updates the live tuning object and saves it, and Reset restores the defaults.
- [ ] Home shows **Play Ball (preview)**, which opens `#ball` with the role choice, the controls summary and the Lahman/Retrosheet credits.
- [ ] Choosing a role starts the at-bat loop: the human controls one side and the computer the other. Arrows/X/Z/Esc work on a PC; the thumbstick, A/B and ☰ work on a phone.
- [ ] The ☰ button or Esc pauses and opens the menu: Resume, Swap (bat/pitch), Exit (back to Home), and a Tuning section.
- [ ] The game pauses when the app is hidden and resumes when it's shown again (unless the menu is open).
- [ ] Sounds play for release, contact, catch, calls, fouls, outs and home runs.
- [ ] `npm run build` passes, and the ROM check reports `check-no-rom: ok`.

**Verify:** `npx vitest run` → all pass; `npm run build` → ends with `check-no-rom: ok`

**Steps:**

- [ ] **Step 1: Write the failing test**

`tests/game/tune-panel.test.js`:
```js
import { test, expect } from 'vitest'
import { TUNING_SCHEMA, DEFAULT_TUNING } from '../../src/game/tuning.js'
import { mountTunePanel } from '../../src/game/tune-panel.js'

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k), m } }

test('one slider per schema entry; input updates and saves; reset restores', () => {
  const root = document.createElement('div'); const storage = mem(); const tuning = { ...DEFAULT_TUNING }
  mountTunePanel(root, tuning, { storage })
  const sliders = root.querySelectorAll('input[type=range]')
  expect(sliders).toHaveLength(TUNING_SCHEMA.length)
  const s = root.querySelector('input[data-key=windupFrames]')
  s.value = '50'; s.dispatchEvent(new Event('input'))
  expect(tuning.windupFrames).toBe(50)
  expect(JSON.parse(storage.m.get('ops-tuning-v1')).windupFrames).toBe(50)
  root.querySelector('button[data-reset]').click()
  expect(tuning.windupFrames).toBe(DEFAULT_TUNING.windupFrames)
  expect(s.value).toBe(String(DEFAULT_TUNING.windupFrames))
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run tests/game/tune-panel.test.js`
Expected: FAIL (module not found)

- [ ] **Step 3: Implement the panel and sound**

`src/game/tune-panel.js`:
```js
// Slider panel for every tuning value. Changes apply immediately and are saved on this device.
import { TUNING_SCHEMA, saveTuning, resetTuning } from './tuning.js'

export function mountTunePanel(root, tuning, { storage = globalThis.localStorage } = {}) {
  root.innerHTML = ''
  const rows = TUNING_SCHEMA.map(([key, label, min, max, step]) => {
    const row = document.createElement('label')
    row.className = 'tune-row'
    row.innerHTML = '<span></span><input type="range"><output></output>'
    row.querySelector('span').textContent = label
    const input = row.querySelector('input')
    Object.assign(input, { min, max, step }); input.value = tuning[key]; input.dataset.key = key
    const out = row.querySelector('output'); out.textContent = tuning[key]
    input.addEventListener('input', () => { tuning[key] = Number(input.value); out.textContent = input.value; saveTuning(tuning, storage) })
    root.append(row)
    return { key, input, out }
  })
  const reset = document.createElement('button')
  reset.textContent = 'Reset to defaults'; reset.dataset.reset = ''
  reset.addEventListener('click', () => {
    const d = resetTuning(storage)
    for (const r of rows) { tuning[r.key] = d[r.key]; r.input.value = d[r.key]; r.out.textContent = d[r.key] }
  })
  root.append(reset)
}
```

`src/game/audio.js`:
```js
// Original 8-bit style sound effects, synthesized with Web Audio (no sound files).
export function createAudio() {
  let ctx = null, muted = false
  const ac = () => { if (!ctx) { const AC = window.AudioContext || window.webkitAudioContext; ctx = AC ? new AC() : null } return ctx }
  function tone(freq, dur, { type = 'square', vol = 0.1, slide = 0, delay = 0 } = {}) {
    const c = ac(); if (!c) return
    const t0 = c.currentTime + delay, o = c.createOscillator(), g = c.createGain()
    o.type = type; o.frequency.setValueAtTime(freq, t0)
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur)
    g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur)
    o.connect(g).connect(c.destination); o.start(t0); o.stop(t0 + dur + 0.02)
  }
  function noise(dur, { vol = 0.2, delay = 0, lowpass = 4000 } = {}) {
    const c = ac(); if (!c) return
    const n = Math.max(1, Math.floor(c.sampleRate * dur)), buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0)
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n)
    const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain()
    f.type = 'lowpass'; f.frequency.value = lowpass; g.gain.value = vol
    src.buffer = buf; src.connect(f).connect(g).connect(c.destination); src.start(c.currentTime + delay)
  }
  return {
    unlock() { ac()?.resume?.() },
    get muted() { return muted },
    set muted(v) { muted = !!v },
    play(e) {
      if (muted || !e) return
      switch (e.type) {
        case 'release': tone(900, 0.08, { type: 'triangle', vol: 0.05, slide: -500 }); break
        case 'contact': noise(0.12, { vol: 0.35, lowpass: 2500 + 3000 * (e.quality ?? 0.5) }); tone(220, 0.06, { vol: 0.08 }); break
        case 'bunt': noise(0.05, { vol: 0.15, lowpass: 1200 }); break
        case 'catch': noise(0.06, { vol: 0.25, lowpass: 900 }); break
        case 'call': tone(e.text === 'BALL' ? 330 : 523, 0.15, { vol: 0.07 }); break
        case 'foul': tone(196, 0.12, { type: 'triangle', vol: 0.08 }); break
        case 'out': tone(262, 0.2, { type: 'triangle', vol: 0.07 }); break
        case 'homer': noise(1.2, { vol: 0.12, lowpass: 1800 }); [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.18, { vol: 0.06, delay: 0.15 * i })); break
      }
    },
  }
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run tests/game/tune-panel.test.js`
Expected: PASS

- [ ] **Step 5: Add the screen markup**

In `index.html`, inside `<section id="home">`, put this directly **before** `<label class="big-btn">Load ROM`:
```html
    <button id="play-ball" class="big-btn">Play Ball <small>(preview)</small></button>
    <p class="hint">Or play your own NES ROM:</p>
```
Then add this new section directly **after** the closing `</section>` of `#play`:
```html
  <section id="ball" class="screen" hidden>
    <div class="stage"><canvas id="ball-screen"></canvas></div>
    <div id="ball-touch"></div>
    <div id="ball-start" class="overlay guide">
      <div class="guide-card">
        <h2>At-bat practice</h2>
        <p>1927 New York vs 1975 Cincinnati. A feel test: pitching and hitting only.</p>
        <p id="ball-error" class="error" hidden></p>
        <div class="menu-row">
          <button class="big-btn" data-role="bat">You bat</button>
          <button class="big-btn" data-role="pitch">You pitch</button>
          <button data-role="back">Back</button>
        </div>
        <h3>Controls</h3>
        <ul>
          <li><b>Pitch:</b> A throws. Hold up (fastball) or down (change-up) as you let go. Push left/right while the ball flies to curve it. Before the pitch, left/right moves you on the mound.</li>
          <li><b>Bat:</b> move in the box with the stick or arrows. A swings. Hold B to bunt.</li>
          <li><b>Menu:</b> ☰ or Esc for tuning sliders, swapping sides, exit.</li>
        </ul>
        <p class="hint">Data: Lahman Baseball Database (SABR). The information used here was obtained free of charge from and is copyrighted by Retrosheet. Interested parties may contact Retrosheet at www.retrosheet.org.</p>
      </div>
    </div>
    <dialog id="ball-menu" class="menu">
      <h2>Paused</h2>
      <div class="menu-row">
        <button data-ball="resume" class="big-btn">Resume</button>
        <button data-ball="swap">Swap: bat / pitch</button>
        <button data-ball="exit">Exit</button>
      </div>
      <details><summary>Tuning (feel sliders)</summary><div id="tune" class="tune"></div></details>
    </dialog>
  </section>
```

Append to `src/styles.css`:
```css
/* Play Ball */
#ball { position: fixed; inset: 0; height: 100dvh; background: #000; overflow: hidden; touch-action: none; user-select: none; -webkit-user-select: none; --game-h: 100dvh; }
#ball .stage { position: absolute; left: 0; right: 0; top: 0; height: var(--game-h); display: grid; place-items: center; background: #000; }
#ball .stage canvas { width: min(100%, calc(var(--game-h) * 256 / 224)); height: auto; aspect-ratio: 256 / 224; image-rendering: pixelated; }
@media (orientation: portrait) { body.has-touch #ball { --game-h: min(100dvh, calc(100vw * 224 / 256)); } }
body:not(.has-touch) #ball-touch { display: none; }
#ball-start { touch-action: auto; }
.tune { display: grid; gap: .35rem; max-height: 50vh; overflow: auto; padding: .25rem; }
.tune-row { display: grid; grid-template-columns: 1fr 8rem 3.5rem; gap: .5rem; align-items: center; font-size: .8rem; }
```

- [ ] **Step 6: Wire up the game**

`src/game/main.js`:
```js
// Play Ball (preview): wires the simulation, the computer opponent, rendering, input, sound and the menu into #ball.
import { createRng } from './rng.js'
import { createLoop } from './loop.js'
import { createLiveController } from './controller.js'
import { loadTuning } from './tuning.js'
import { createAtBat, stepAtBat } from './atbat.js'
import { createCpuPitcher, cpuPitcher, createCpuBatter, cpuBatter } from './ai.js'
import { loadTeam, lineupPlayers, startingPitcher } from './teams.js'
import { createScreen } from './render/screen.js'
import { createAtBatView } from './render/atbat-view.js'
import { createAudio } from './audio.js'
import { mountTunePanel } from './tune-panel.js'
import { attachKeyboard, DEFAULT_KEYMAP } from '../input.js'
import { mountTouchControls } from '../touch-controls.js'

export async function startBall({ getKeymap = () => DEFAULT_KEYMAP, vibrate = true, forceTouch = false, onExit = () => {} } = {}) {
  const root = document.querySelector('#ball')
  const startBox = root.querySelector('#ball-start')
  const errBox = root.querySelector('#ball-error')
  const menu = root.querySelector('#ball-menu')
  const tuning = loadTuning()
  mountTunePanel(menu.querySelector('#tune'), tuning)
  const screen = createScreen(root.querySelector('#ball-screen'), 2)
  const audio = createAudio()
  const human = createLiveController()
  startBox.hidden = false
  errBox.hidden = true

  let teams
  try { teams = await Promise.all([loadTeam('1927_NYA'), loadTeam('1975_CIN')]) } catch (err) {
    console.error(err)
    errBox.textContent = "Couldn't load the teams. Connect to the internet once to download them, then try again."
    errBox.hidden = false
  }
  const [nya, cin] = teams ?? []

  let role = 'bat', sim = null, view = null, rng = null, cpuP = null, cpuB = null, hiddenPause = false
  function newGame() {
    const battingTeam = role === 'bat' ? nya : cin, fieldingTeam = role === 'bat' ? cin : nya
    rng = createRng((Date.now() ^ 0x5bd1e995) >>> 0)
    sim = createAtBat({ lineup: lineupPlayers(battingTeam), pitcher: startingPitcher(fieldingTeam) })
    view = createAtBatView({ battingTeam, fieldingTeam })
    cpuP = createCpuPitcher(); cpuB = createCpuBatter()
  }
  const loop = createLoop({
    step() {
      const me = human.read()
      const bat = role === 'bat' ? me : cpuBatter(sim, rng, tuning, cpuB)
      const pit = role === 'pitch' ? me : cpuPitcher(sim, rng, tuning, cpuP)
      stepAtBat(sim, bat, pit, rng, tuning)
      for (const e of sim.events) audio.play(e)
    },
    render() { view.draw(sim, tuning); screen.present(view.fb) },
  })

  function openMenu() { if (!sim) return; loop.stop(); human.clear(); if (!menu.open) menu.showModal() }
  function resume() { menu.close(); loop.start() }
  const sink = { down: (b, p = 1) => { if (p === 1) human.down(b) }, up: (b, p = 1) => { if (p === 1) human.up(b) }, menu: openMenu }
  const detachKeys = attachKeyboard(window, sink, getKeymap, openMenu)
  const touchWanted = matchMedia('(pointer: coarse)').matches || forceTouch
  const touch = touchWanted ? mountTouchControls(root.querySelector('#ball-touch'), sink, { vibrate }) : null
  document.body.classList.toggle('has-touch', touchWanted)

  function start(r) {
    if (!nya || !cin) return
    role = r; audio.unlock(); newGame(); startBox.hidden = true
    if (touchWanted && !document.fullscreenElement) document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {})
    loop.start()
  }
  function exit() {
    loop.stop(); detachKeys?.(); touch?.destroy(); menu.close()
    document.removeEventListener('visibilitychange', onVis)
    startBox.onclick = null; menu.onclick = null
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {})
    onExit()
  }
  function onVis() {
    if (document.hidden && loop.running) { loop.stop(); human.clear(); hiddenPause = true }
    else if (!document.hidden && hiddenPause && !menu.open) { hiddenPause = false; loop.start() }
  }
  document.addEventListener('visibilitychange', onVis)

  startBox.onclick = (e) => {
    const r = e.target.closest('[data-role]')?.dataset.role
    if (r === 'back') exit()
    else if (r === 'bat' || r === 'pitch') start(r)
  }
  menu.onclick = (e) => {
    const a = e.target.closest('[data-ball]')?.dataset.ball
    if (a === 'resume') resume()
    if (a === 'swap') { role = role === 'bat' ? 'pitch' : 'bat'; newGame(); resume() }
    if (a === 'exit') exit()
  }
  menu.addEventListener('cancel', (e) => { e.preventDefault(); resume() })
  return { exit }
}
```

In `src/app.js`, inside `startApp()`, add this right after the `$('#rom-file').addEventListener('change', …)` block:
```js
  $('#play-ball').addEventListener('click', async () => {
    show('ball')
    const { startBall } = await import('./game/main.js')
    startBall({
      getKeymap: () => state.keymap,
      vibrate: await store.getSetting('vibrate', true),
      forceTouch: await store.getSetting('forceTouch', false),
      onExit: () => renderHome(),
    })
  })
```

In `vite.config.js`, add `runtimeCaching` inside the existing `workbox: { … }` object so team files work offline after first use:
```js
        runtimeCaching: [{
          urlPattern: /\/teams\/[^/]+\.json$/,
          handler: 'StaleWhileRevalidate',
          options: { cacheName: 'ops-teams', expiration: { maxEntries: 500 } },
        }],
```

- [ ] **Step 7: Run everything and build**

Run: `npx vitest run`
Expected: every test file passes (the existing 30 tests plus the new game tests).

Run: `npm run build`
Expected: the build finishes, and the last line is `check-no-rom: ok`.

- [ ] **Step 8: Check it in Chrome (controller-run)**

1. Run `npx vite preview --port 4173 --strictPort` in the background.
2. In Chrome, open `http://localhost:4173/` and click **Play Ball (preview)**, then **You bat**.
3. Confirm the at-bat scene renders smoothed: crowd, field, pitcher, batter, the HUD with real names, and the count changing.
4. Press X to swing at a few pitches. Confirm at least one ball is put in play and a result banner appears.
5. Press Esc. Confirm the menu opens with the tuning sliders. Click Swap, then confirm you can pitch with Enter-free controls (X throws, arrows curve).
6. Click Exit and confirm you're back on Home.
7. Stop the preview server, by its task id only.

- [ ] **Step 9: Commit**

```bash
git add src/game/audio.js src/game/tune-panel.js src/game/main.js tests/game/tune-panel.test.js index.html src/styles.css src/app.js vite.config.js
git commit -m "feat(game): Play Ball preview screen - at-bat practice vs computer, sound, tuning sliders

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

```json:metadata
{"files": ["src/game/audio.js", "src/game/tune-panel.js", "src/game/main.js", "tests/game/tune-panel.test.js", "index.html", "src/styles.css", "src/app.js", "vite.config.js"], "verifyCommand": "npx vitest run && npm run build", "acceptanceCriteria": ["tuning sliders update/save/reset", "Play Ball button opens #ball with roles + credits", "human vs CPU at-bat loop with keyboard and touch", "pause menu with resume/swap/exit/tuning", "pause on hide", "sounds", "build passes ROM check"], "requiresUserVerification": false}
```

---

### Task 9: Measure R.B.I.'s feel and set the defaults (controller-run)

**Goal:** Replace the guessed default tuning values with numbers measured from the owner's own copy of R.B.I. Baseball, running locally.

**Files:**
- Create: `tools/feel-measure.html`, `docs/feel-targets.md`
- Modify: `src/game/tuning.js` (defaults only)

**Acceptance Criteria:**
- [ ] `docs/feel-targets.md` lists the measured values, each with the method and its accuracy:
  - pitch travel frames for fastball, normal pitch and change-up
  - how far a curve moves
  - windup length
  - swing length and the hitting window
  - exit speeds for grounders, liners and fly balls
  - runner time from home to first
  - the delay before the view switches to the field
- [ ] The matching `TUNING_SCHEMA` defaults are updated to those values, and every test still passes.
- [ ] No ROM bytes and no screenshots are committed. Screenshots stay under `.superpowers/`.

**Verify:** `npx vitest run` → all pass; `git status --short` shows no `roms/`, `*.nes`, `*.zip` or images

**Steps:**

- [ ] **Step 1: Create the local-only measuring page** `tools/feel-measure.html`:
```html
<!doctype html>
<meta charset="utf-8" />
<title>Feel measure (local only)</title>
<body style="background:#111;color:#eee;font:14px monospace">
<p>Local-only tool. Loads the owner's ROM from /roms on the dev server. Never deployed (Vite builds only index.html).</p>
<canvas id="c" width="512" height="480" style="image-rendering:pixelated"></canvas>
<script type="module">
import { Nostalgist } from 'nostalgist'
const name = new URLSearchParams(location.search).get('rom') || 'MattsHomegrownRom.nes'
const rom = await (await fetch('/roms/' + name)).blob()
const emu = await Nostalgist.launch({
  element: document.getElementById('c'), core: 'fceumm', rom: new File([rom], 'game.nes'),
  resolveCoreJs: () => '/cores/fceumm_libretro.js', resolveCoreWasm: () => '/cores/fceumm_libretro.wasm',
  respondToGlobalEvents: false, retroarchConfig: { menu_driver: 'null' },
})
window.emu = emu
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
// Advance exactly n frames while paused (RetroArch FRAMEADVANCE).
window.advance = async (n = 1) => { for (let i = 0; i < n; i++) { emu.sendCommand('FRAMEADVANCE'); await sleep(25) } }
// Centre of near-white pixels inside a region of the current frame (finds the ball), or null.
window.find = async ({ x = 0, y = 0, w = 256, h = 240, min = 225 } = {}) => {
  const bmp = await createImageBitmap(await emu.screenshot())
  const c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d'); g.drawImage(bmp, 0, 0)
  const d = g.getImageData(x, y, w, h).data; let sx = 0, sy = 0, n = 0
  for (let i = 0; i < d.length; i += 4) if (d[i] > min && d[i + 1] > min && d[i + 2] > min) { const p = i / 4; sx += p % w; sy += Math.floor(p / w); n++ }
  return n ? { x: x + sx / n, y: y + sy / n, n } : null
}
// Step frame by frame, recording find(region) each frame, until stop(result) is true or max frames pass.
window.track = async (region, max = 200, stop = () => false) => {
  const out = []
  for (let f = 0; f < max; f++) { await advance(1); const r = await find(region); out.push({ f, ...r }); if (stop(r, out)) break }
  return out
}
document.body.insertAdjacentHTML('beforeend', '<p>Ready: use emu.pause(), emu.pressDown("a"), advance(n), track(region) in the console.</p>')
</script>
```

- [ ] **Step 2: Measure.** Start `npx vite --port 5173 --strictPort` in the background and open `http://localhost:5173/tools/feel-measure.html` in Chrome. Then measure with `javascript_tool`:
  1. Reach an at-bat. Use 1P Play: Enter, Enter, then X and X to pick the teams.
  2. **Pitch travel time:** pause with `emu.pause()`. For each pitch type, hold the pitch direction (`emu.pressDown('up')` for fast, `'down'` for change-up, nothing for normal) and press A with `emu.pressDown('a')`. Then run `track({x:96,y:40,w:64,h:180}, 150, (r, out) => out.length > 5 && !r)`. Travel frames = the frames from the first sighting of the ball near the mound to its last sighting before it disappears into the catcher's glove. Repeat 3 times for each type and record the median.
  3. **Curve:** the same as step 2 while holding right during flight. Record the sideways pixel movement at the plate compared with no curve, and convert pixels to feet with the plate width, 17 inches.
  4. **Windup:** the frames from pressing A to the first sighting of the ball.
  5. **Swing:** press A as the batter, advance frame by frame, and screenshot each frame (save them under `.superpowers/measure/`, which is gitignored). Count the frames from the start of the swing to the bat being level, and to the end of the swing.
  6. **Hitting window:** across about 20 pitches, press A one frame earlier or later each time relative to the contact you just measured. Note the earliest and latest frames that still make contact.
  7. **Ball off the bat:** for one grounder, one liner and one fly ball, record the ball's screen speed in the field view and the frames until it lands.
  8. **Runner and camera timing:** the frames from contact to the runner reaching first, and from contact to the switch to the field view.

  If `FRAMEADVANCE` doesn't advance the frame (`find` returns identical results), fall back to real-time capture. Run `find()` repeatedly without pausing, timestamping each call with `performance.now()`, and convert milliseconds to frames by multiplying by 60/1000. Record the accuracy as ±2 frames.
- [ ] **Step 3: Write `docs/feel-targets.md`.** Use a table with the columns: measure | R.B.I. value | method | accuracy | tuning key | new default. The mapping:

  | Measure | Tuning key |
  |---|---|
  | Average fastball frames | `pitchFramesFastMax` (fastest arm) and `pitchFramesFastMin` (slowest arm); if only one value can be measured, use it for the middle and spread ±15% |
  | Normal / fast ratio | `pitchNormalFactor` |
  | Change / fast ratio | `pitchChangeFactor` |
  | Windup | `windupFrames` |
  | Swing length | `swingFrames` |
  | Frames to a level bat | `swingContactFrame` |
  | Hitting window half-width | `timingWindowMax` (best) and `timingWindowMin` (about 40% of best) |
  | Curve movement in feet | Tune `curveAccel` so that a 99-curve pitcher holding the direction for the whole pitch moves the ball that much. Simulate it with `node -e` using `src/game/pitch.js` until it matches. |

  Write that the views and controls are only described here. Nothing from the game is copied.
- [ ] **Step 4: Update the defaults** in `TUNING_SCHEMA` (the 6th value in each row), keeping every value within its min and max. Run `npx vitest run`. If `tests/game/ai.test.js` or `tests/game/atbat.test.js` fail purely because of the new timings, adjust only that test's thresholds and helper timings (for example the `perfectSwing` frame), never the rules. Re-run until everything passes.
- [ ] **Step 5: Check for ROM or image leaks, then commit.** Stop the dev server by its task id.
```bash
git status --short   # must show no roms/, .nes, .zip, .png, .jpg
git add tools/feel-measure.html docs/feel-targets.md src/game/tuning.js tests/game
git commit -m "feat(game): measured feel targets from the owner's local copy; tuning defaults set to match

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

```json:metadata
{"files": ["tools/feel-measure.html", "docs/feel-targets.md", "src/game/tuning.js"], "verifyCommand": "npx vitest run", "acceptanceCriteria": ["feel-targets.md with measured values + method + accuracy", "tuning defaults updated to targets", "all tests pass", "no ROM/screenshot committed"], "requiresUserVerification": false, "controllerRun": true}
```

---

### Task 10: Publish the preview and Checkpoint 1 (owner plays the at-bat)

**Goal:** Put the preview on the live site and have the owner confirm on their phone that the at-bat feels like R.B.I. Their slider tweaks feed straight back into the defaults.

**Files:**
- Modify (only if the owner tunes): `src/game/tuning.js` defaults, `docs/feel-targets.md` (adds a "Checkpoint 1 tuning" section)

**Acceptance Criteria:**
- [ ] The GitHub Actions deploy succeeds, and `https://baseballmanagergame-oss.github.io/ops-baseball/` shows **Play Ball (preview)**.
- [ ] `…/teams/1927_NYA.json` and `…/teams/1975_CIN.json` return 200.
- [ ] The owner confirms the at-bat feel on their phone, using AskUserQuestion. If they say it doesn't feel right, their feedback is applied and they're asked again.

**Verify:** `curl -s -o /dev/null -w "%{http_code}" https://baseballmanagergame-oss.github.io/ops-baseball/teams/1927_NYA.json` → `200`

**Steps:**

- [ ] **Step 1: Push and watch the deploy.**
```bash
git push origin main
```
Check the newest run on the repository's Actions page until it succeeds, then:
```bash
curl -s https://baseballmanagergame-oss.github.io/ops-baseball/ | grep -o "play-ball"
curl -s -o /dev/null -w "%{http_code}\n" https://baseballmanagergame-oss.github.io/ops-baseball/teams/1927_NYA.json
```
Expected: `play-ball`, then `200`.

- [ ] **Step 2: Give the owner the test steps.**
  1. Open the app from the home-screen icon. If an old version shows, close the app and reopen it once so it updates.
  2. Tap **Play Ball (preview)**, then **You bat**. Take at least 15 pitches: swing early, late and on time, and try bunting.
  3. Open ☰, tap **Swap**, and pitch to at least 5 batters: fastballs, change-ups, curves, and moving on the mound.
  4. Optionally, open ☰ → Tuning and move any slider that feels off. The change applies immediately and is saved on the phone. Tell Claude which ones you changed.

- [ ] **Step 3: User verification.**

**User Verification Required:**
Before marking this task complete, you MUST call AskUserQuestion:
```yaml
AskUserQuestion:
  question: "Checkpoint 1: on your phone, does the at-bat (pitch speed and curve, swing timing, ball off the bat) feel like R.B.I. Baseball?"
  header: "Checkpoint 1"
  options:
    - label: "Feels right"
      description: "Lock these values in and move on to plan 2 (fielding and running)"
    - label: "Needs tuning"
      description: "Tell Claude what feels off (or which sliders you moved); Claude adjusts and you test again"
```
**If the owner chooses "Needs tuning":** the task is NOT complete.
1. Translate their notes or slider values into the `TUNING_SCHEMA` defaults. Change code only if a slider can't fix it.
2. Re-run `npx vitest run`, commit, push, and wait for the deploy.
3. Ask again.

- [ ] **Step 4: When the owner says "Feels right", lock it in.** If the owner moved sliders, ask them to read out the values from ☰ → Tuning. Copy them into the defaults, record them in `docs/feel-targets.md` under "Checkpoint 1 tuning", then commit and push:
```bash
git add src/game/tuning.js docs/feel-targets.md
git commit -m "tune(game): lock in Checkpoint 1 at-bat feel values

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push origin main
```

```json:metadata
{"files": ["src/game/tuning.js", "docs/feel-targets.md"], "verifyCommand": "curl -s -o /dev/null -w \"%{http_code}\" https://baseballmanagergame-oss.github.io/ops-baseball/teams/1927_NYA.json", "acceptanceCriteria": ["preview deployed and reachable", "team files served", "owner confirms at-bat feel on phone"], "requiresUserVerification": true, "userVerificationPrompt": "Checkpoint 1: on your phone, does the at-bat (pitch speed and curve, swing timing, ball off the bat) feel like R.B.I. Baseball?"}
```

---

## Self-review notes

- **Spec coverage, milestone 1 part:**
  - Team data, ratings, DH and credits: Tasks 2 and 8.
  - Online-ready engine (fixed step, seeded random numbers, input-only, replay): Tasks 1, 5 and 6.
  - Tuning panel: Tasks 3 and 8.
  - Pitching, hitting and bunting controls: Tasks 4 and 5.
  - Approved art: Task 7.
  - Sound: Task 8.
  - Measuring the original: Task 9.
  - Checkpoint 1: Task 10.
  - Offline caching of team files: Task 8.
  - Pause on hide: Task 8.
- **Not in this plan:**
  - The at-bat preview has no saved progress. In-game save/resume belongs with the full game.
  - Plan 2 covers fielding and running, the field view and the switch to it, throws, the time-out menu stub, and Checkpoint 2.
  - Plan 3 covers innings, the team picker, substitutions, difficulty, watch mode, the box score, the balance check, saving and resuming a game, and the **owner playability sign-off on physics and fun (required before release)**.
- **Names are consistent across tasks:**
  - `stepAtBat(s, batIn, pitIn, rng, t)`, `CONTACT_PLANE`, `RELEASE_Y`, `BATTER_DIST`, `sweetSpotX`
  - player ratings under `.r`
  - `createCpuPitcher`/`cpuPitcher`, `createCpuBatter`/`cpuBatter`
  - `createAtBatView({ battingTeam, fieldingTeam }).draw(s, t)` / `.fb`
  - `createScreen(canvas, passes).present(fb)`
