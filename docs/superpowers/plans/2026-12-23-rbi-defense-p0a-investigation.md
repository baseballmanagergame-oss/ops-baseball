# R.B.I. Defense Phase 0a (Investigation) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build local-only research tools (6502 disassembler, emulator RAM reader/recorder, test-patch loader) and use them to document how R.B.I.'s fielding and throwing work, ending in an owner checkpoint that picks which defense fixes to build.

**Architecture:** Pure, unit-tested helpers live in `tools/` (`disasm6502.mjs` for Node, `ram-tools.js` shared by Node tests and the browser). `tools/feel-measure.html` (dev server only, never built) gains a `ram` object that finds the NES's 2 KB of RAM inside the emulator's WebAssembly heap via a save state, plus a `?patch=` URL option to try ROM byte changes in memory. Findings are written in our own words to `docs/rbi-fielding-notes.md`.

**Tech Stack:** Node 24 ES modules, Vitest 3 (jsdom), Vite 7 dev server, Nostalgist 0.23 with the fceumm core, Claude in Chrome for driving the local tool.

**User Verification:** YES — the owner reviews the findings at the Phase 0a checkpoint (Task 6) and picks which 0b fixes to build. Each 0b fix later gets its own phone playtest sign-off; those tasks belong to the 0b plan written in Task 7.

**Ground rules (apply to every task):**
- Never commit, upload or bundle any ROM (`roms/`, `*.nes`, `*.zip`). `scripts/check-no-rom.mjs` must still pass.
- Nothing from R.B.I. (code bytes, graphics, sound, data tables) is copied into committed files. Notes describe addresses and behaviour in our own words. Short addresses and our own measured numbers are fine; disassembly listings and hex dumps are not committed.
- Raw recordings/dumps stay in the page's memory or in the gitignored `.superpowers/` folder.
- Facts about the ROM: iNES header `4E 45 53 1A 04 04 41 00` → 64 KB PRG (8 banks of 8 KB), 32 KB CHR, mapper 4 (MMC3). The last PRG bank is fixed at CPU `$E000`, the second-last normally at `$C000`; other banks are swapped into `$8000`/`$A000`. File offset of a PRG byte = `16 + bank*0x2000 + (cpuAddr & 0x1FFF)`.
- Known RAM (community map): `$0116`/`$0117` chosen away/home team (0=Ca … 9=Na), `$0600–$061F` current pitchers, `$0627–$063D` current batters.

---

### Task 0: Branch

**Goal:** Work on a dedicated branch.

**Files:** none

**Acceptance Criteria:**
- [ ] Branch `rbi-defense-p0` exists, created from the current `play-ball-m1` head, and is checked out.

**Verify:** `git branch --show-current` → `rbi-defense-p0`

**Steps:**
- [ ] **Step 1:** `git checkout -b rbi-defense-p0` then `npx vitest run` → all existing tests pass (96).

```json:metadata
{"files": [], "verifyCommand": "git branch --show-current", "acceptanceCriteria": ["on branch rbi-defense-p0", "existing tests pass"], "requiresUserVerification": false}
```

---

### Task 1: 6502 disassembler

**Goal:** A Node tool that disassembles R.B.I.'s code by bank and address, finds every instruction that references a given address, and finds byte patterns.

**Files:**
- Create: `tools/disasm6502.mjs`
- Test: `tests/tools/disasm6502.test.js`

**Acceptance Criteria:**
- [ ] `decodeOne` decodes all 151 official opcodes with correct lengths and operand text; unknown bytes become `.db $XX`.
- [ ] Branch targets are absolute (`BNE $C000`).
- [ ] `xrefs` finds absolute and zero-page references to a target in every bank.
- [ ] CLI: `dis <bank> <addr> [count]`, `xref <addr>`, `find <hexbytes>` work on the owner's ROM (output printed, never saved to git).

**Verify:** `npx vitest run tests/tools/disasm6502.test.js` → all pass

**Steps:**

- [ ] **Step 1: Write the failing tests** — `tests/tools/disasm6502.test.js`

```js
import { test, expect } from 'vitest'
import { decodeOne, disassemble, xrefs, bankOffset, windowFor, OPCODES } from '../../tools/disasm6502.mjs'

const d = (arr, pc = 0x8000) => decodeOne(Uint8Array.from(arr), 0, pc)

test('151 official opcodes are defined', () => {
  expect(OPCODES.filter(Boolean).length).toBe(151)
})

test('decodes each addressing mode', () => {
  expect(d([0xa9, 0x10]).text).toBe('LDA #$10')
  expect(d([0x8d, 0x00, 0x06]).text).toBe('STA $0600')
  expect(d([0xbd, 0x34, 0x12]).text).toBe('LDA $1234,X')
  expect(d([0xb9, 0x34, 0x12]).text).toBe('LDA $1234,Y')
  expect(d([0x85, 0x20]).text).toBe('STA $20')
  expect(d([0xb5, 0x20]).text).toBe('LDA $20,X')
  expect(d([0xb6, 0x20]).text).toBe('LDX $20,Y')
  expect(d([0xa1, 0x20]).text).toBe('LDA ($20,X)')
  expect(d([0xb1, 0x20]).text).toBe('LDA ($20),Y')
  expect(d([0x6c, 0xfc, 0xff]).text).toBe('JMP ($FFFC)')
  expect(d([0x0a]).text).toBe('ASL A')
  expect(d([0x60]).text).toBe('RTS')
})

test('lengths and operands', () => {
  expect(d([0x8d, 0x00, 0x06])).toMatchObject({ len: 3, mnem: 'STA', mode: 'abs', operand: 0x0600 })
  expect(d([0xea])).toMatchObject({ len: 1, operand: null })
})

test('relative branches resolve to absolute targets', () => {
  expect(d([0xd0, 0xfe], 0xc000).text).toBe('BNE $C000')
  expect(d([0x10, 0x05], 0xc000).text).toBe('BPL $C007')
})

test('unknown or truncated bytes become .db', () => {
  expect(d([0x02])).toMatchObject({ len: 1, text: '.db $02' })
  expect(d([0x8d, 0x00])).toMatchObject({ len: 1, text: '.db $8D' })
})

test('disassemble walks instructions with addresses', () => {
  const out = disassemble(Uint8Array.from([0xa9, 0x01, 0x8d, 0x00, 0x06, 0x60]), 0, 0xc000, 10)
  expect(out.map((l) => `${l.pc.toString(16)} ${l.text}`)).toEqual(['c000 LDA #$01', 'c002 STA $0600', 'c005 RTS'])
})

test('bank mapping for MMC3 with 8 banks', () => {
  expect(bankOffset(7, 0xe010)).toBe(16 + 7 * 0x2000 + 0x10)
  expect(windowFor(7, 8)).toBe(0xe000)
  expect(windowFor(6, 8)).toBe(0xc000)
  expect(windowFor(2, 8)).toBe(0x8000)
})

test('xrefs finds absolute and zero-page references in any bank', () => {
  const prg = new Uint8Array(0x2000 * 2).fill(0xea)
  prg.set([0x8d, 0x00, 0x06], 0x10) // bank 0: STA $0600
  prg.set([0xa5, 0x16], 0x2000 + 0x20) // bank 1: LDA $16
  prg.set([0xa9, 0x16], 0x2000 + 0x30) // immediate #$16 is not a reference
  expect(xrefs(prg, 0x0600).map((r) => [r.bank, r.addr, r.text])).toEqual([[0, 0xc010, 'STA $0600']])
  expect(xrefs(prg, 0x16).map((r) => [r.bank, r.addr, r.text])).toEqual([[1, 0xe020, 'LDA $16']])
})
```

(With 2 banks, bank 0 is the second-last → `$C000`, bank 1 the last → `$E000`.)

- [ ] **Step 2: Run to verify failure:** `npx vitest run tests/tools/disasm6502.test.js` → FAIL (module not found).

- [ ] **Step 3: Implement** — `tools/disasm6502.mjs`

```js
// Local research tool: a small 6502 disassembler for reading an NES ROM on the owner's PC.
// Output is printed only; it is never committed. Usage:
//   node tools/disasm6502.mjs <rom.nes> dis <bank> <hexAddr> [count]
//   node tools/disasm6502.mjs <rom.nes> xref <hexAddr>
//   node tools/disasm6502.mjs <rom.nes> find <hexbytes>
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const OPS = `
00BRK imp 01ORA izx 05ORA zp 06ASL zp 08PHP imp 09ORA imm 0AASL acc 0DORA abs 0EASL abs
10BPL rel 11ORA izy 15ORA zpx 16ASL zpx 18CLC imp 19ORA aby 1DORA abx 1EASL abx
20JSR abs 21AND izx 24BIT zp 25AND zp 26ROL zp 28PLP imp 29AND imm 2AROL acc 2CBIT abs 2DAND abs 2EROL abs
30BMI rel 31AND izy 35AND zpx 36ROL zpx 38SEC imp 39AND aby 3DAND abx 3EROL abx
40RTI imp 41EOR izx 45EOR zp 46LSR zp 48PHA imp 49EOR imm 4ALSR acc 4CJMP abs 4DEOR abs 4ELSR abs
50BVC rel 51EOR izy 55EOR zpx 56LSR zpx 58CLI imp 59EOR aby 5DEOR abx 5ELSR abx
60RTS imp 61ADC izx 65ADC zp 66ROR zp 68PLA imp 69ADC imm 6AROR acc 6CJMP ind 6DADC abs 6EROR abs
70BVS rel 71ADC izy 75ADC zpx 76ROR zpx 78SEI imp 79ADC aby 7DADC abx 7EROR abx
81STA izx 84STY zp 85STA zp 86STX zp 88DEY imp 8ATXA imp 8CSTY abs 8DSTA abs 8ESTX abs
90BCC rel 91STA izy 94STY zpx 95STA zpx 96STX zpy 98TYA imp 99STA aby 9ATXS imp 9DSTA abx
A0LDY imm A1LDA izx A2LDX imm A4LDY zp A5LDA zp A6LDX zp A8TAY imp A9LDA imm AATAX imp ACLDY abs ADLDA abs AELDX abs
B0BCS rel B1LDA izy B4LDY zpx B5LDA zpx B6LDX zpy B8CLV imp B9LDA aby BATSX imp BCLDY abx BDLDA abx BELDX aby
C0CPY imm C1CMP izx C4CPY zp C5CMP zp C6DEC zp C8INY imp C9CMP imm CADEX imp CCCPY abs CDCMP abs CEDEC abs
D0BNE rel D1CMP izy D5CMP zpx D6DEC zpx D8CLD imp D9CMP aby DDCMP abx DEDEC abx
E0CPX imm E1SBC izx E4CPX zp E5SBC zp E6INC zp E8INX imp E9SBC imm EANOP imp ECCPX abs EDSBC abs EEINC abs
F0BEQ rel F1SBC izy F5SBC zpx F6INC zpx F8SED imp F9SBC aby FDSBC abx FEINC abx`

export const OPCODES = new Array(256).fill(null)
const toks = OPS.trim().split(/\s+/)
for (let i = 0; i < toks.length; i += 2) {
  OPCODES[parseInt(toks[i].slice(0, 2), 16)] = { m: toks[i].slice(2), mode: toks[i + 1] }
}
const LEN = { imp: 1, acc: 1, imm: 2, zp: 2, zpx: 2, zpy: 2, izx: 2, izy: 2, rel: 2, abs: 3, abx: 3, aby: 3, ind: 3 }
const NOT_REFS = new Set(['imp', 'acc', 'imm', 'rel'])
const h2 = (n) => n.toString(16).toUpperCase().padStart(2, '0')
const h4 = (n) => n.toString(16).toUpperCase().padStart(4, '0')

export function decodeOne(bytes, i, pc) {
  const op = OPCODES[bytes[i]]
  if (!op || i + LEN[op.mode] > bytes.length) {
    return { len: 1, text: `.db $${h2(bytes[i])}`, mnem: null, mode: null, operand: null }
  }
  const lo = bytes[i + 1]
  const w = lo | ((bytes[i + 2] ?? 0) << 8)
  let operand = null
  let arg = ''
  switch (op.mode) {
    case 'acc': arg = 'A'; break
    case 'imm': operand = lo; arg = `#$${h2(lo)}`; break
    case 'zp': operand = lo; arg = `$${h2(lo)}`; break
    case 'zpx': operand = lo; arg = `$${h2(lo)},X`; break
    case 'zpy': operand = lo; arg = `$${h2(lo)},Y`; break
    case 'izx': operand = lo; arg = `($${h2(lo)},X)`; break
    case 'izy': operand = lo; arg = `($${h2(lo)}),Y`; break
    case 'rel': operand = (pc + 2 + ((lo << 24) >> 24)) & 0xffff; arg = `$${h4(operand)}`; break
    case 'abs': operand = w; arg = `$${h4(w)}`; break
    case 'abx': operand = w; arg = `$${h4(w)},X`; break
    case 'aby': operand = w; arg = `$${h4(w)},Y`; break
    case 'ind': operand = w; arg = `($${h4(w)})`; break
  }
  return { len: LEN[op.mode], text: arg ? `${op.m} ${arg}` : op.m, mnem: op.m, mode: op.mode, operand }
}

export function disassemble(bytes, start, pc, count) {
  const out = []
  let i = start
  while (out.length < count && i < bytes.length) {
    const ins = decodeOne(bytes, i, pc)
    out.push({ pc, bytes: [...bytes.subarray(i, i + ins.len)], ...ins })
    i += ins.len
    pc = (pc + ins.len) & 0xffff
  }
  return out
}

export const bankOffset = (bank, addr) => 16 + bank * 0x2000 + (addr & 0x1fff)
export const windowFor = (bank, nBanks) => (bank === nBanks - 1 ? 0xe000 : bank === nBanks - 2 ? 0xc000 : 0x8000)

// Every instruction (linear sweep of each 8 KB bank) whose memory operand equals target.
export function xrefs(prg, target) {
  const nBanks = prg.length / 0x2000
  const hits = []
  for (let bank = 0; bank < nBanks; bank++) {
    const base = windowFor(bank, nBanks)
    const bytes = prg.subarray(bank * 0x2000, (bank + 1) * 0x2000)
    for (const ins of disassemble(bytes, 0, base, Infinity)) {
      if (ins.mnem && !NOT_REFS.has(ins.mode) && ins.operand === target) hits.push({ bank, addr: ins.pc, text: ins.text })
    }
  }
  return hits
}

function main([romPath, cmd, ...args]) {
  const file = readFileSync(romPath)
  const prg = new Uint8Array(file.buffer, file.byteOffset + 16, file[4] * 16384)
  const nBanks = prg.length / 0x2000
  const show = (bank, l) => `${bank}:${h4(l.pc)}  ${l.bytes.map(h2).join(' ').padEnd(9)} ${l.text}`
  if (cmd === 'dis') {
    const bank = Number(args[0])
    const addr = parseInt(args[1], 16)
    const bytes = prg.subarray(bank * 0x2000, (bank + 1) * 0x2000)
    for (const l of disassemble(bytes, addr & 0x1fff, addr, Number(args[2] ?? 40))) console.log(show(bank, l))
  } else if (cmd === 'xref') {
    for (const r of xrefs(prg, parseInt(args[0], 16))) console.log(`${r.bank}:${h4(r.addr)}  ${r.text}`)
  } else if (cmd === 'find') {
    const pat = args[0].match(/../g).map((b) => parseInt(b, 16))
    for (let i = 0; i + pat.length <= prg.length; i++) {
      if (pat.every((b, j) => prg[i + j] === b)) {
        const bank = Math.floor(i / 0x2000)
        console.log(`${bank}:${h4(windowFor(bank, nBanks) + (i & 0x1fff))}  file offset ${(i + 16).toString(16)}`)
      }
    }
  } else {
    console.log('usage: disasm6502.mjs <rom> dis <bank> <hexAddr> [count] | xref <hexAddr> | find <hexbytes>')
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2))
```

- [ ] **Step 4: Run tests:** `npx vitest run tests/tools/disasm6502.test.js` → PASS.
- [ ] **Step 5: Smoke-test the CLI on the owner's ROM (local only, output not saved):** `node tools/disasm6502.mjs roms/MattsHomegrownRom.nes dis 7 FFFA 3` prints three lines; the reset vector region at `$FFFA–$FFFF` should decode as data bytes. Then `node tools/disasm6502.mjs roms/MattsHomegrownRom.nes xref 0116` prints at least one hit (the code that reads the chosen team).
- [ ] **Step 6: Commit**

```bash
git add tools/disasm6502.mjs tests/tools/disasm6502.test.js
git commit -m "feat(tools): local 6502 disassembler for R.B.I. research"
```

```json:metadata
{"files": ["tools/disasm6502.mjs", "tests/tools/disasm6502.test.js"], "verifyCommand": "npx vitest run tests/tools/disasm6502.test.js", "acceptanceCriteria": ["151 official opcodes decode with correct text and length", "relative branches resolve to absolute targets", "xrefs finds abs and zp references per bank", "CLI dis/xref/find run on the owner's ROM"], "requiresUserVerification": false}
```

---

### Task 2: RAM and patch helpers (pure, tested)

**Goal:** Pure helpers for finding the NES RAM block in a save state and in the emulator heap, analysing per-frame RAM recordings, and parsing test patches from a URL.

**Files:**
- Create: `tools/ram-tools.js`
- Test: `tests/tools/ram-tools.test.js`

**Acceptance Criteria:**
- [ ] `findSequence` finds the first match at or after `from`, or -1.
- [ ] `findRamInState` returns the 2048 bytes after a `RAM\0` tag whose 32-bit little-endian size is `0x800`, skipping tags with other sizes; null if absent.
- [ ] `changedAddrs(frames)` lists addresses whose value differs in any frame from frame 0.
- [ ] `seriesOf(frames, addr)` and `correlation(xs, ys)` (Pearson; 0 when either side is constant).
- [ ] `parsePatchArg('1A2B:FF00,10:01')` → `[{offset:0x1a2b, bytes:[255,0]}, {offset:0x10, bytes:[1]}]`; throws on malformed input.

**Verify:** `npx vitest run tests/tools/ram-tools.test.js` → all pass

**Steps:**

- [ ] **Step 1: Write the failing tests** — `tests/tools/ram-tools.test.js`

```js
import { test, expect } from 'vitest'
import { findSequence, findRamInState, changedAddrs, seriesOf, correlation, parsePatchArg } from '../../tools/ram-tools.js'

test('findSequence', () => {
  const hay = Uint8Array.from([1, 2, 3, 1, 2, 3])
  expect(findSequence(hay, [2, 3])).toBe(1)
  expect(findSequence(hay, [2, 3], 2)).toBe(4)
  expect(findSequence(hay, [9])).toBe(-1)
})

test('findRamInState picks the RAM section with size 0x800', () => {
  const ram = new Uint8Array(0x800).map((_, i) => i & 0xff)
  const state = new Uint8Array(32 + 0x800)
  state.set([0x52, 0x41, 0x4d, 0, 4, 0, 0, 0], 0) // RAM\0 with size 4: decoy
  state.set([0x52, 0x41, 0x4d, 0, 0x00, 0x08, 0, 0], 16)
  state.set(ram, 24)
  expect([...findRamInState(state)]).toEqual([...ram])
  expect(findRamInState(new Uint8Array(10))).toBeNull()
})

test('changedAddrs and seriesOf', () => {
  const frames = [Uint8Array.from([1, 2, 3]), Uint8Array.from([1, 5, 3]), Uint8Array.from([1, 2, 4])]
  expect(changedAddrs(frames)).toEqual([1, 2])
  expect(seriesOf(frames, 1)).toEqual([2, 5, 2])
})

test('correlation', () => {
  expect(correlation([1, 2, 3], [2, 4, 6])).toBeCloseTo(1)
  expect(correlation([1, 2, 3], [3, 2, 1])).toBeCloseTo(-1)
  expect(correlation([1, 1, 1], [1, 2, 3])).toBe(0)
})

test('parsePatchArg', () => {
  expect(parsePatchArg('1A2B:FF00,10:01')).toEqual([{ offset: 0x1a2b, bytes: [255, 0] }, { offset: 0x10, bytes: [1] }])
  expect(parsePatchArg('')).toEqual([])
  expect(() => parsePatchArg('zz:01')).toThrow()
  expect(() => parsePatchArg('10:0')).toThrow()
})
```

- [ ] **Step 2: Run to verify failure:** `npx vitest run tests/tools/ram-tools.test.js` → FAIL.

- [ ] **Step 3: Implement** — `tools/ram-tools.js`

```js
// Pure helpers for local R.B.I. research (used by tools/feel-measure.html and tests). Nothing here ships.

export function findSequence(hay, needle, from = 0) {
  const n = needle.length
  outer: for (let i = from; i <= hay.length - n; i++) {
    for (let j = 0; j < n; j++) if (hay[i + j] !== needle[j]) continue outer
    return i
  }
  return -1
}

// FCEUX-style save states store sections as a 4-byte name, a 32-bit little-endian size, then the data.
const RAM_TAG = [0x52, 0x41, 0x4d, 0x00]
export function findRamInState(state) {
  for (let i = findSequence(state, RAM_TAG); i >= 0; i = findSequence(state, RAM_TAG, i + 1)) {
    const size = (state[i + 4] | (state[i + 5] << 8) | (state[i + 6] << 16) | (state[i + 7] << 24)) >>> 0
    if (size === 0x800 && i + 8 + 0x800 <= state.length) return state.subarray(i + 8, i + 8 + 0x800)
  }
  return null
}

export function changedAddrs(frames) {
  const first = frames[0]
  const out = []
  for (let a = 0; a < first.length; a++) if (frames.some((f) => f[a] !== first[a])) out.push(a)
  return out
}

export const seriesOf = (frames, addr) => frames.map((f) => f[addr])

export function correlation(xs, ys) {
  const n = xs.length
  const mx = xs.reduce((s, v) => s + v, 0) / n
  const my = ys.reduce((s, v) => s + v, 0) / n
  let sxy = 0, sxx = 0, syy = 0
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my)
    sxx += (xs[i] - mx) ** 2
    syy += (ys[i] - my) ** 2
  }
  return sxx === 0 || syy === 0 ? 0 : sxy / Math.sqrt(sxx * syy)
}

// "OFFSET:HEXBYTES,..." with hex file offsets, e.g. "1A2B:FF00". Research only.
export function parsePatchArg(arg) {
  if (!arg) return []
  return arg.split(',').map((part) => {
    const m = /^([0-9a-fA-F]+):((?:[0-9a-fA-F]{2})+)$/.exec(part.trim())
    if (!m) throw new Error(`bad patch "${part}"`)
    return { offset: parseInt(m[1], 16), bytes: m[2].match(/../g).map((b) => parseInt(b, 16)) }
  })
}
```

- [ ] **Step 4: Run tests:** `npx vitest run tests/tools/ram-tools.test.js` → PASS.
- [ ] **Step 5: Commit**

```bash
git add tools/ram-tools.js tests/tools/ram-tools.test.js
git commit -m "feat(tools): RAM-state, recording and test-patch helpers"
```

```json:metadata
{"files": ["tools/ram-tools.js", "tests/tools/ram-tools.test.js"], "verifyCommand": "npx vitest run tests/tools/ram-tools.test.js", "acceptanceCriteria": ["findSequence", "findRamInState skips wrong-size tags", "changedAddrs/seriesOf", "correlation", "parsePatchArg parses and rejects malformed"], "requiresUserVerification": false}
```

---

### Task 3: RAM reader and test patches in the local tool

**Goal:** In `tools/feel-measure.html`, add `?patch=` (apply test byte changes to the in-memory ROM copy) and a `window.ram` object that locates the NES RAM in the emulator heap and reads, records and pokes it.

**Files:**
- Modify: `tools/feel-measure.html` (the script block; the ROM fetch and `Nostalgist.launch` lines)

**Acceptance Criteria:**
- [ ] `?patch=OFF:HEX` changes only the in-memory copy (the file in `roms/` is untouched).
- [ ] `await ram.locate()` returns a heap offset; it throws a clear error if the RAM section isn't in the save state or the heap match isn't unique.
- [ ] After locating, `ram.read(0x116)` and `ram.read(0x117)` equal the away/home team numbers of the game on screen (0=Ca, 1=Bo, 2=Dt, 3=Mn, 4=Ho, 5=NY, 6=SL, 7=SF, 8=Am, 9=Na).
- [ ] `ram.record(n)` returns `n` 2048-byte snapshots, one per animation frame.
- [ ] `npm run build` still passes (feel-measure is not part of the build).

**Verify:** manual in Chrome against the dev server (Step 3), then `npm run build` → ends with `check-no-rom: ok`.

**Steps:**

- [ ] **Step 1: Edit the script block.** Replace the two lines that fetch the ROM and launch:

```js
const name = new URLSearchParams(location.search).get('rom') || 'MattsHomegrownRom.nes'
const rom = await (await fetch('/roms/' + name)).blob()
```

with:

```js
import { applyPatches } from '/src/rom-patcher.js'
import { findRamInState, findSequence, parsePatchArg } from '/tools/ram-tools.js'
const params = new URLSearchParams(location.search)
const name = params.get('rom') || 'MattsHomegrownRom.nes'
const romBytes = applyPatches(new Uint8Array(await (await fetch('/roms/' + name)).arrayBuffer()), parsePatchArg(params.get('patch')))
const rom = new Blob([romBytes])
```

(Move the two `import` lines to the top of the module with the existing `import { Nostalgist }`.) Then, after `window.emu = emu`, add:

```js
// NES RAM ($0000-$07FF) lives in the core's WebAssembly heap. Find it once by matching the RAM section of a
// save state, then read it directly every frame. Research only.
const heap = () => emu.getEmscriptenModule().HEAPU8
let ramBase = -1
window.ram = {
  async locate() {
    emu.pause()
    try {
      const { state } = await emu.saveState()
      const data = findRamInState(new Uint8Array(await state.arrayBuffer()))
      if (!data) throw new Error('RAM section not found in save state')
      const h = heap()
      const first = findSequence(h, data)
      if (first < 0) throw new Error('RAM not found in heap')
      if (findSequence(h, data, first + 1) >= 0) throw new Error('RAM match not unique; try again mid-play')
      ramBase = first
      return ramBase
    } finally {
      emu.resume()
    }
  },
  read: (a) => heap()[ramBase + a],
  dump: () => heap().slice(ramBase, ramBase + 0x800),
  poke: (a, v) => { heap()[ramBase + a] = v & 0xff },
  record: (n) => new Promise((resolve) => {
    const out = []
    const tick = () => { out.push(window.ram.dump()); if (out.length < n) requestAnimationFrame(tick); else resolve(out) }
    requestAnimationFrame(tick)
  }),
}
```

Update the "Ready" line to mention `ram.locate()`, `ram.read(addr)`, `ram.record(frames)`, `ram.poke(addr, v)` and `?patch=OFF:HEX`.

- [ ] **Step 2: Start the dev server** (background): `npx vite --port 5191 --strictPort`.
- [ ] **Step 3: Check in Chrome** (Claude in Chrome; bring Chrome to the front first): open `http://localhost:5191/tools/feel-measure.html?rom=MattsHomegrownRom.nes`, start a game (A on "1P PLAY", wait through team pages), then in the console via javascript_tool: `await ram.locate()` → a number; `[ram.read(0x116), ram.read(0x117)]` → matches the two teams shown. If `getEmscriptenModule().HEAPU8` is undefined, report BLOCKED with what `Object.keys(emu.getEmscriptenModule())` shows. If the save state has no `RAM\0` section, report BLOCKED with the first 64 bytes of the state as hex (these are the core's format header, not game data).
- [ ] **Step 4: Check patches:** reload with `&patch=10:00` (changes the first record's index byte only in memory); confirm the page still loads; then confirm `roms/MattsHomegrownRom.nes` is unchanged (`git status` shows nothing under roms; its size is still 98320).
- [ ] **Step 5: Stop the dev server** (only the one you started: find the port-5191 owner whose command line contains `RBIBaseball` and `vite`, then stop it). Run `npm run build` → `check-no-rom: ok`.
- [ ] **Step 6: Commit**

```bash
git add tools/feel-measure.html
git commit -m "feat(tools): RAM reader/recorder and in-memory test patches in the local tool"
```

```json:metadata
{"files": ["tools/feel-measure.html"], "verifyCommand": "npm run build", "acceptanceCriteria": ["?patch applies only in memory", "ram.locate finds a unique heap offset", "ram.read(0x116/0x117) match teams on screen", "ram.record returns per-frame snapshots", "build still passes check-no-rom"], "requiresUserVerification": false}
```

---

### Task 4: Map fielding RAM (research session)

**Goal:** Identify the RAM addresses for ball position/height/speed, each fielder's position, the selected fielder, throw state/target and runner state, with evidence.

**Files:**
- Create: `docs/rbi-fielding-notes.md` (sections "Method", "RAM map", "Open questions")

**Acceptance Criteria:**
- [ ] Each listed address has evidence: what changed, during which play, and the check used (correlation with on-screen position, or a poke that visibly moved something).
- [ ] At least: ball X, ball Y, ball height, fielder X/Y table (9 fielders), which fielder is controlled, and a "throw in progress" flag or target base. Anything not found goes under "Open questions".
- [ ] No hex dumps or code listings in the notes; addresses and our own descriptions only.

**Verify:** `docs/rbi-fielding-notes.md` exists with the RAM map table; `git status` shows no ROM or recording files staged.

**Steps:**

- [ ] **Step 1: Set up a controllable play.** Dev server on 5191, open the tool in Chrome (front window). Start **2P PLAY** (the owner may need to help here; ask in chat if the automation can't reach it), so controller 1 bats and controller 2 fields and no computer side swings unprompted. `await ram.locate()`.
- [ ] **Step 2: Record a ground ball.** `const rec = ram.record(600)` (10 s), bat with controller 1 until a ball is put in play, then `const frames = await rec`. Find candidates: `changedAddrs(frames)` (import `/tools/ram-tools.js` in the console).
- [ ] **Step 3: Match to the screen.** Track the ball on the canvas each frame alongside the recording (sample the canvas inside requestAnimationFrame; the ball is the bright near-white sprite) and rank changed addresses by `Math.abs(correlation(seriesOf(frames, a), ballX))`. Repeat for ballY. Height: the address that rises then falls on a fly ball while ball X/Y move smoothly.
- [ ] **Step 4: Fielders.** Look for runs of 9 (or 18) consecutive addresses that move during the play; confirm by `ram.poke`-ing one fielder's X while paused and seeing that fielder jump on screen.
- [ ] **Step 5: Throws.** Record a play with a throw to first; find the address that changes when the throw starts and holds the target base; measure the throw's ball speed in pixels per frame from ball X/Y.
- [ ] **Step 6: Write findings** to `docs/rbi-fielding-notes.md`: a table `Address | What it holds | Evidence`, plus measured numbers (e.g. "throw from SS to 1B: N frames, about M px/frame, ball bounced at frame K"). Stop the dev server you started.
- [ ] **Step 7: Commit**

```bash
git add docs/rbi-fielding-notes.md
git commit -m "docs: R.B.I. fielding RAM map (research notes)"
```

```json:metadata
{"files": ["docs/rbi-fielding-notes.md"], "verifyCommand": "git status --short", "acceptanceCriteria": ["ball X/Y/height addresses with evidence", "fielder position table confirmed by poke", "controlled-fielder and throw state found or listed as open", "no dumps or code in notes"], "requiresUserVerification": false}
```

---

### Task 5: Find the fielding code and data (research session)

**Goal:** Locate the code that sets throw speed/arc, moves computer fielders and picks who chases the ball, and any per-team or per-player fielding data; try each likely fix in memory with `?patch=`.

**Files:**
- Modify: `docs/rbi-fielding-notes.md` (add "Code", "Data", "Fix experiments", "Fixability" sections)

**Acceptance Criteria:**
- [ ] For throws, fielder movement and chase choice: the bank:address of the routine and, in our own words, what it does.
- [ ] Per-team/per-player fielding data: where it is and what each value appears to control (or a clear statement that none exists beyond a team error rate).
- [ ] At least one in-memory experiment per problem (e.g. raise the throw-speed constant via `?patch=` and measure whether throws now arrive in the air), with before/after numbers.
- [ ] A "Fixability" table: problem → what a fix would change → effort (small/medium/large) → risk.

**Verify:** the notes contain the four new sections; `git status` shows only the notes file changed.

**Steps:**

- [ ] **Step 1: Cross-reference.** For each address from Task 4: `node tools/disasm6502.mjs roms/MattsHomegrownRom.nes xref <addr>`; read the writers with `dis <bank> <addr> 60`. Writers of ball X/Y during a throw lead to the throw routine; writers of fielder X/Y lead to fielder movement.
- [ ] **Step 2: Throw speed.** In the throw routine, find the immediate values or table loaded into the ball's speed/height. Note the file offset with `bankOffset` (Task 1). Try `?patch=<offset>:<new value>` and re-measure a throw (frames to the base, bounced or not).
- [ ] **Step 3: Chase choice and fielder movement.** Find where the computer picks the chasing fielder and how others move; describe why they "move together" and why some routine grounders get no attempt. Test a hypothesis with a poke or patch if cheap.
- [ ] **Step 4: Fielding data.** Search the team records (players start at file offset 16, 16 bytes each, 16 per team) and nearby tables for anything read by the fielding routines (xref the table addresses).
- [ ] **Step 5: Write the sections and the Fixability table**; stop any dev server you started.
- [ ] **Step 6: Commit**

```bash
git add docs/rbi-fielding-notes.md
git commit -m "docs: R.B.I. fielding code, data and fix experiments"
```

```json:metadata
{"files": ["docs/rbi-fielding-notes.md"], "verifyCommand": "git status --short", "acceptanceCriteria": ["routines for throws, fielder movement, chase choice located and described", "fielding data documented or ruled out", "in-memory experiment per problem with before/after numbers", "Fixability table"], "requiresUserVerification": false}
```

---

### Task 6: Owner checkpoint

**Goal:** Present what's fixable, how hard, and how risky, and get the owner's pick of which 0b fixes to build.

**Files:** none (decisions recorded in Task 7's plan)

**Acceptance Criteria:**
- [ ] The owner has seen a plain-language summary of the Fixability table.
- [ ] The owner has chosen which fixes to build (and in what order).

**Verify:** the owner's answer is recorded in the conversation.

**User Verification Required:**
Before marking this task complete, you MUST call AskUserQuestion:
```yaml
AskUserQuestion:
  question: "Phase 0a checkpoint: based on the findings, which R.B.I. defense fixes should I build? (throws that carry, defensive ratings, smarter computer fielding)"
  header: "Verification"
  options:
    - label: "Build the chosen fixes"
      description: "Go ahead with the fixes I pick; write the 0b plan for them"
    - label: "Need more investigation"
      description: "Findings aren't enough to decide; dig further on what I name"
```

**If the owner picks "Need more investigation":** do the named digging (repeat Task 4/5 steps), update the notes, and ask again.

```json:metadata
{"files": [], "verifyCommand": "", "acceptanceCriteria": ["owner reviewed fixability summary", "owner chose fixes and order"], "requiresUserVerification": true, "userVerificationPrompt": "Phase 0a checkpoint: based on the findings, which R.B.I. defense fixes should I build? (throws that carry, defensive ratings, smarter computer fielding)"}
```

---

### Task 7: Write the 0b plan

**Goal:** Turn the owner's chosen fixes into an implementation plan, using the addresses and experiments from the notes.

**Files:**
- Create: `docs/superpowers/plans/2026-12-<dd>-rbi-defense-p0b-fixes.md` (date of writing) and its `.tasks.json`

**Acceptance Criteria:**
- [ ] Invoke `superpowers-extended-cc:writing-plans` with the notes and the owner's choices.
- [ ] Each fix is its own switchable patch built by our code (`src/patches/…`), applied through `applyPatches` only when `identifyRom` recognises the ROM (CRC `3C5C81D4`; other versions play unpatched).
- [ ] Each fix has unit tests (bytes written only where intended) and its own owner phone-playtest verification task.

**Verify:** the 0b plan file exists and contains a `requiresUserVerification: true` task per fix.

```json:metadata
{"files": ["docs/superpowers/plans/"], "verifyCommand": "", "acceptanceCriteria": ["0b plan written via writing-plans", "each fix is a switchable patch gated on a known ROM CRC", "unit tests and a phone sign-off task per fix"], "requiresUserVerification": false}
```
