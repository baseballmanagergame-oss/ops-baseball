# R.B.I. Defense Fixes, Part 2: Assisted Fielding and Defensive Ratings. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give R.B.I. Baseball modern assisted fielding (the game picks one fielder, you steer only him, the others back up or return to their spots; computer side uses the same pick) and per-player defensive ratings. These are switchable in-memory patches, signed off one step at a time on the owner's phone.

**Architecture:** All new 6502 code and tables live in the ROM's empty bank 3. A small bank-7 "far call" routine maps bank 3 at `$A000`, calls our routine, then restores the game's bank. The game's code is hooked with 3-byte `JSR`s to bank-7 stubs. The code is written as assembly source in JS modules and assembled at load by our own tiny assembler (`src/patches/asm6502.js`). Unit tests run our routines on our own 6502 interpreter (`tests/tools/cpu6502.js`) against synthetic RAM.

**Tech Stack:** Vite 7 PWA, plain ES modules, Vitest 3, Nostalgist/fceumm (emulator checks only, in the local tool `tools/feel-measure.html`).

**User Verification:** YES. The owner signs off on his phone after each step: (1) assisted pick plus backups/returns, (2) aim ahead of the ball, (3) B switches fielder, (4) infielders cover open bases, (5) defensive ratings. Each sign-off is its own task with `requiresUserVerification: true`.

---

## Background every task needs

Read `docs/rbi-fielding-notes.md` before starting any task. The sections that matter most are "Coordinate system", "RAM map", "Code", "Ratings fix design (Task 7)", "Owner decision: lower default arms", "Assisted fielder control design (Task 8)" and "Owner decisions: assisted control". Facts used throughout:

- **File offsets.** File offset = `16 + bank*0x2000 + (cpu & 0x1FFF)`.
  - Bank 6 is fixed at `$C000`, so `$DACC` is file `0xDADC`.
  - Bank 7 is fixed at `$E000`, so `$EEE1` is file `0xEEF1`.
  - Bank 3 is mapped by us at `$A000`, so `$A000` is file `0x6010`.
- **Objects.** Object records are 16 bytes each. `+0` is the position code (5 = P, 6 = C, 7 = 1B, 8 = 2B, 9 = 3B, 10 = SS, 11 = LF, 12 = CF, 13 = RF). `+1` is the state. `+2/+3` is U (16-bit), `+4/+5` is H (16-bit), and `+6/+7` are the fractions. On a fielder, `+9` is run speed and `+A` is arm.
- **Ball.** The ball record is `$0450`; its state is `$0451` (3 = batted and in the air or not yet bounced, 4 = landing, 5 = on the ground, 9 = held, 11 = thrown). Height is `$0458/$0459` (fraction, px). Velocity is dU `$013C/D`, dH `$013E/F` and dZ `$0140/1`, all signed 8.8. Gravity takes 4/256 off dZ every frame. Catch height is under 12 px.
- **Field geometry.** One U unit is about 2 H units of real distance, so all distances use `2*|dU|`. Home plate is (U 99, H 384).
- **Fielder pointers.** Zero page `$6E-$7F` holds 9 little-endian pointers to the fielder records, in order P, C, 1B, 2B, 3B, SS, LF, CF, RF.
- **Fielder states.** 2 = start chase, 3 = chase. 8/A/C/E = start covering 1st/2nd/3rd/home; 9/B/D/F = at that base. 4/5 = has the ball. 0x10/0x11 = error stumble.
- **Pad.** `$0128` is the defending side's pad (human pad, or the AI's virtual pad). Bits: 8 = up the field (+U), 4 = down (-U), 2 = left (-H), 1 = right (+H). The fielding side is human when its type byte is 0: `$C6` if `$0115` = 0, else `$C5`.
- **Frame counter.** `$01`.
- **Start spots.** The position table is at bank 6 `$D9FB`, row = code - 5, 6 bytes per row. Bytes 0-1 are U, bytes 2-3 are H, 4 is speed and 5 is arm. Confirm the byte order with the disassembler before relying on it.
- **Free RAM.** `$06BE-$06FF` is never touched by the game. This plan uses:
  - `$06E0-$06F7` for assisted fielding;
  - `$06F8-$06FF` for the far-call scratch;
  - `$06C0-$06DF` spare.
- **Free ROM.**
  - Bank 7: `$EEE1-$EFDB` (251 bytes), after the E6 runner helper at `$EEC4-$EEE0`.
  - Bank 3: entirely free, 8 KB.
  - Bank 6 `$CF17-$CF94` is the E5 arc routine (in use).

### Hard rules (legal and privacy), for every task

- **Never commit, copy or publish the ROM or any part of it.** `*.nes`, `*.zip` and `roms/` are gitignored, and `npm run build` ends with the `check-no-rom` check, which must say `ok`.
- **No R.B.I. code, data tables, names or disassembly listings** in any committed file. Patches contain only our own code and values, plus file offsets. Notes describe behaviour in our own words, with addresses only.
- **Disassembler output goes to the terminal only:** `node tools/disasm6502.mjs roms/MattsHomegrownRom.nes dis <bank> <hexaddr> <count>`.
- **Emulator checks run on this PC only,** in the local tool. Each agent:
  - starts its own Vite (`npx vite --port <free port> --strictPort`, in the background);
  - opens its own new Chrome tab;
  - at the end, closes that tab and stops the server it started, by its own task or process id.
- **No downloads or installs.**
- **Throwaway files** go in `C:/Users/matty/AppData/Local/Temp/claude/s/430531429011/scratchpad`. Keepers go in the repo.
- **Commit trailer:** every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Push only in the "Publish" tasks** (pushing to `main` deploys the live app; the owner authorised this).

### Emulator recipe (local tool)

- **URL:** `http://localhost:<port>/tools/feel-measure.html?rom=MattsHomegrownRom.nes`. The page exposes `emu` (Nostalgist) and `ram` (`ram.locate()` finds live NES RAM in the WASM heap); read the page source for its helpers.
- **Fixes:** the page must load the ROM with our patches applied the same way the app does (`applyPatches(rom, buildPatches(crc, enabled))`). If it doesn't yet, add a `?fixes=` query parameter to the tool in Task 3.
- **Helpers to define in the page:**
  ```js
  sl = ms => new Promise(r => setTimeout(r, ms))
  tap = async (b, p = 1, h = 150, a = 600) => { emu.pressDown(b, p); await sl(h); emu.pressUp(b, p); await sl(a) }
  ```
- **WATCH mode (computer vs computer):** about 8 s after load, tap select, select, start (wait 3000), a (1500), right, a (3000), a (1500), a (1500).
- **1P game:** start, a, right, a, a. You bat first, as Ca vs Dt. Controller 2 doesn't work.
- If Chrome draws under ~30 frames/s (check with a requestAnimationFrame counter), it is probably covered by another window. Say so in the report.

## File structure

| File | Responsibility |
|---|---|
| `src/patches/opcodes6502.js` (new) | The official 6502 opcode table (mnemonic + addressing mode -> byte), shared by assembler and test CPU |
| `src/patches/asm6502.js` (new) | Two-pass assembler: source text + origin -> bytes + labels |
| `tests/tools/cpu6502.js` (new) | 6502 interpreter for unit tests (official opcodes, flags, stack; no decimal mode) |
| `src/patches/bank3.js` (new) | Layout constants for bank 3 and the bank-7 glue, the far-call routine, hook-stub builder, `bank3Patch()` helper |
| `src/patches/index.js` (modify) | Registry: `requires` (sub-switches), `build(on)`, shared bank-7 glue added once when any bank-3 fix is on |
| `src/patches/assist-fielding.js` (new) | Assisted fielding: hooks H1/H2, bank-3 routines, feature byte for steps 2-4 |
| `src/patches/defense-ratings.js` (new) | Ratings: hooks at `0xD9E8`/`0xDDFF`, bank-3 routines and tables |
| `data/rbi-roster-map.json` (new) | Our own data: per R.B.I. team slot, the season, 16 BaseballSim playerIDs in roster order, position map |
| `data/rbi-ratings.json` (new) | Built bytes: speed/arm/error deltas (160 each) and position map (80) |
| `scripts/match-rbi-rosters.mjs` (new) | Local-only: reads the owner's ROM names and BaseballSim and writes `data/rbi-roster-map.json` (IDs only, no names) |
| `scripts/build-rbi-ratings.mjs` (new) | BaseballSim + roster map -> `data/rbi-ratings.json` |
| `src/app.js` (modify) | Menu shows sub-switches indented under their parent |
| `tools/feel-measure.html` (modify) | `?fixes=` parameter to load with patches |
| tests: `tests/asm6502.test.js`, `tests/cpu6502.test.js`, `tests/bank3.test.js`, `tests/assist-fielding.test.js`, `tests/defense-ratings.test.js`, `tests/rbi-ratings-data.test.js`; `tests/patches.test.js` (modify) | |

**Bank 3 layout** (CPU address when mapped at `$A000`; file = `0x6010 + (cpu - 0xA000)`):

| CPU | Use |
|---|---|
| `$A000` | FEATURES byte for assisted fielding. Bit 0 = aim ahead (step 2), bit 1 = B switch (step 3), bit 2 = covering infielders field balls in the hole (step 4), bit 3 = autorun, bit 4 = lock |
| `$A010-$B7FF` | Assisted fielding code, first segment (limit raised from $A7FF, then $AFFF, on 2026-12-25) |
| `$B800-$B84F` | POSMAP (80) |
| `$B850-$B8EF` | SPEED deltas (160) |
| `$B8F0-$B98F` | ARM deltas (160) |
| `$B990-$BA2F` | ERROR bytes (160) |
| `$BA30-$BBFF` | Ratings code |
| `$BC00-$BFFF` | Assisted fielding code, second segment (the landing simulation; added 2026-12-26, assembled with `.org`; the bank is all $FF in the ROM and nothing else uses it) |

**Bank 7 glue** at `$EEE1-$EFDB`: the far-call routine plus one stub per hook (see Task 3).

---

### Task 1: 6502 opcode table and assembler

**Goal:** Write new ROM code as readable assembly, assembled at load into bytes.

**Files:**
- Create: `src/patches/opcodes6502.js`, `src/patches/asm6502.js`
- Test: `tests/asm6502.test.js`

**Acceptance Criteria:**
- [ ] Every official opcode and addressing mode in the table below assembles to the right byte.
- [ ] Labels (forward and backward), constants (`NAME = $1234`), `.byte`, `.word`, `<expr` / `>expr`, `expr+n`/`expr-n`, `*` (current address), comments (`;`), relative branches with range errors.
- [ ] Zero-page form is used when the value is known in pass 1 and < 0x100, otherwise absolute (forward references are always absolute). Fails loudly for an unknown mnemonic, mode or symbol, or a branch out of range.
- [ ] Re-assembling the faster-runners helper from source gives exactly the bytes in `src/patches/faster-runners.js`.

**Verify:** `npx vitest run tests/asm6502.test.js` → all pass

**Steps:**

- [ ] **Step 1: Write the opcode table** `src/patches/opcodes6502.js`:

```js
// Official 6502 opcodes: OPCODES[mnemonic][mode] = byte. Modes: imp, acc, imm, zp, zpx, zpy, abs, absx, absy,
// ind, indx, indy, rel. Our own table, from the public 6502 instruction set.
const g8 = (b) => ({ imm: b + 0x08, zp: b + 0x04, zpx: b + 0x14, abs: b + 0x0c, absx: b + 0x1c, absy: b + 0x18, indx: b, indy: b + 0x10 })
const sh = (b) => ({ acc: b + 0x08, zp: b + 0x04, zpx: b + 0x14, abs: b + 0x0c, absx: b + 0x1c })
export const OPCODES = {
  ORA: g8(0x01), AND: g8(0x21), EOR: g8(0x41), ADC: g8(0x61), CMP: g8(0xc1), SBC: g8(0xe1), LDA: g8(0xa1),
  STA: { zp: 0x85, zpx: 0x95, abs: 0x8d, absx: 0x9d, absy: 0x99, indx: 0x81, indy: 0x91 },
  ASL: sh(0x02), ROL: sh(0x22), LSR: sh(0x42), ROR: sh(0x62),
  LDX: { imm: 0xa2, zp: 0xa6, zpy: 0xb6, abs: 0xae, absy: 0xbe },
  LDY: { imm: 0xa0, zp: 0xa4, zpx: 0xb4, abs: 0xac, absx: 0xbc },
  STX: { zp: 0x86, zpy: 0x96, abs: 0x8e }, STY: { zp: 0x84, zpx: 0x94, abs: 0x8c },
  CPX: { imm: 0xe0, zp: 0xe4, abs: 0xec }, CPY: { imm: 0xc0, zp: 0xc4, abs: 0xcc },
  INC: { zp: 0xe6, zpx: 0xf6, abs: 0xee, absx: 0xfe }, DEC: { zp: 0xc6, zpx: 0xd6, abs: 0xce, absx: 0xde },
  BIT: { zp: 0x24, abs: 0x2c }, JMP: { abs: 0x4c, ind: 0x6c }, JSR: { abs: 0x20 },
  BPL: { rel: 0x10 }, BMI: { rel: 0x30 }, BVC: { rel: 0x50 }, BVS: { rel: 0x70 },
  BCC: { rel: 0x90 }, BCS: { rel: 0xb0 }, BNE: { rel: 0xd0 }, BEQ: { rel: 0xf0 },
  BRK: { imp: 0x00 }, RTI: { imp: 0x40 }, RTS: { imp: 0x60 }, PHP: { imp: 0x08 }, PLP: { imp: 0x28 },
  PHA: { imp: 0x48 }, PLA: { imp: 0x68 }, DEY: { imp: 0x88 }, TAY: { imp: 0xa8 }, INY: { imp: 0xc8 },
  INX: { imp: 0xe8 }, CLC: { imp: 0x18 }, SEC: { imp: 0x38 }, CLI: { imp: 0x58 }, SEI: { imp: 0x78 },
  TYA: { imp: 0x98 }, CLV: { imp: 0xb8 }, CLD: { imp: 0xd8 }, SED: { imp: 0xf8 }, TXA: { imp: 0x8a },
  TXS: { imp: 0x9a }, TAX: { imp: 0xaa }, TSX: { imp: 0xba }, DEX: { imp: 0xca }, NOP: { imp: 0xea },
}
export const MODE_SIZE = { imp: 1, acc: 1, imm: 2, zp: 2, zpx: 2, zpy: 2, abs: 3, absx: 3, absy: 3, ind: 3, indx: 2, indy: 2, rel: 2 }
// byte -> [mnemonic, mode], for the test CPU and for checks
export const DECODE = new Map(Object.entries(OPCODES).flatMap(([m, modes]) => Object.entries(modes).map(([mode, b]) => [b, [m, mode]])))
```

- [ ] **Step 2: Write the failing tests** `tests/asm6502.test.js`:

```js
import { test, expect } from 'vitest'
import { assemble } from '../src/patches/asm6502.js'
import { OPCODES, DECODE } from '../src/patches/opcodes6502.js'
import { fasterRunners, SPEED_HELPER_OFFSET } from '../src/patches/faster-runners.js'

const asm = (src, org = 0xa000, symbols) => assemble(src, org, symbols).bytes

test('the table has 151 official opcodes, all distinct', () => {
  expect(DECODE.size).toBe(151)
})

test('addressing modes', () => {
  expect(asm('LDA #$12')).toEqual([0xa9, 0x12])
  expect(asm('LDA $12')).toEqual([0xa5, 0x12])
  expect(asm('LDA $12,X')).toEqual([0xb5, 0x12])
  expect(asm('LDX $12,Y')).toEqual([0xb6, 0x12])
  expect(asm('LDA $1234')).toEqual([0xad, 0x34, 0x12])
  expect(asm('LDA $1234,X')).toEqual([0xbd, 0x34, 0x12])
  expect(asm('LDA $1234,Y')).toEqual([0xb9, 0x34, 0x12])
  expect(asm('LDA ($12,X)')).toEqual([0xa1, 0x12])
  expect(asm('LDA ($12),Y')).toEqual([0xb1, 0x12])
  expect(asm('JMP ($06FB)')).toEqual([0x6c, 0xfb, 0x06])
  expect(asm('ASL A')).toEqual([0x0a])
  expect(asm('LSR')).toEqual([0x4a])
  expect(asm('STA $0128')).toEqual([0x8d, 0x28, 0x01])
  expect(asm('LDA 18')).toEqual([0xa5, 0x12])
  expect(asm('LDA #%00001111')).toEqual([0xa9, 0x0f])
})

test('labels, constants, branches, lo/hi, .byte/.word, *', () => {
  const src = `
    CTRL = $06E0
    start: LDA #<target
           LDX #>target
           BNE start      ; backward
           BEQ target     ; forward
           STA CTRL
    target: .byte 1, $02, <CTRL
            .word target, $1234
            JMP *`
  const { bytes, labels } = assemble(src, 0xa000)
  expect(labels.target).toBe(0xa00b)
  expect(bytes).toEqual([0xa9, 0x0b, 0xa2, 0xa0, 0xd0, 0xfa, 0xf0, 0x03, 0x8d, 0xe0, 0x06,
    0x01, 0x02, 0xe0, 0x0b, 0xa0, 0x34, 0x12, 0x4c, 0x12, 0xa0])
})

test('forward references use the absolute form even if the value turns out small', () => {
  expect(asm('LDA later\nlater = $10')).toEqual([0xad, 0x10, 0x00])
})

test('external symbols and expressions', () => {
  expect(asm('JSR far+3', 0xa000, { far: 0xeee1 })).toEqual([0x20, 0xe4, 0xee])
  expect(asm('LDA rec+9,X', 0xa000, { rec: 0x0400 })).toEqual([0xbd, 0x09, 0x04])
  expect(asm('LDA #2*6+1')).toEqual([0xa9, 13])
})

test('errors', () => {
  expect(() => asm('FOO #1')).toThrow(/FOO/)
  expect(() => asm('STA #1')).toThrow(/mode/)
  expect(() => asm('LDA nowhere')).toThrow(/nowhere/)
  expect(() => asm('here: ' + 'NOP\n'.repeat(130) + 'BNE here')).toThrow(/range/)
})

test('re-assembles the faster-runners helper exactly', () => {
  const src = `
    TXA
    PHA
    LDY #$09
    LDA ($36),Y
    LSR
    LSR
    LSR
    PHA
    LSR
    TSX
    CLC
    ADC $0101,X
    CLC
    ADC ($36),Y
    BCC ok
    LDA #$FF
  ok: TAY
    PLA
    PLA
    TAX
    TYA
    RTS`
  const helper = fasterRunners.patches.find((p) => p.offset === SPEED_HELPER_OFFSET).bytes
  expect(asm(src, 0xeec4)).toEqual(helper)
})
```

Note: `ADC $0101,X` must stay absolute (value > 0xFF). That is the case already.

- [ ] **Step 3: Run the tests.** `npx vitest run tests/asm6502.test.js`. Expected: FAIL, because `asm6502.js` doesn't exist yet.

- [ ] **Step 4: Implement** `src/patches/asm6502.js` with `export function assemble(source, origin, symbols = {})`, which returns `{ bytes: number[], labels: Record<string, number> }`. Design:
  - Split lines and strip `;` comments.
  - A line is: optional `label:`, then either `NAME = expr` or `mnemonic operand` or `.byte list` / `.word list`.
  - Mnemonics are case-insensitive. Symbols are case-sensitive.
  - Expressions: numbers `$hex`, `%bin` and decimal; symbols; `*`; unary `<` (low byte) and `>` (high byte) only at the start; binary `+ - *`, evaluated left to right.
  - Operand forms, checked in order:
    - `#e` → imm
    - `(e,X)` → indx
    - `(e),Y` → indy
    - `(e)` → ind
    - `e,X` → zpx/absx
    - `e,Y` → zpy/absy
    - empty or `A` → acc if the mnemonic has acc, else imp
    - `e` → zp/abs, or rel for branches
  - Pick zp only when the expression is fully known in pass 1, is < 0x100, and the mnemonic has that zp mode. Otherwise use abs, so instruction sizes never change between passes.
  - Pass 1 assigns addresses. Pass 2 emits bytes; a still-unknown symbol is an error naming it.
  - Branches: offset = target - (pc + 2), which must fit in -128..127, else throw `branch out of range`.
  - Throw on an unknown mnemonic (message includes it), or a mode the mnemonic lacks (message includes `mode`).

- [ ] **Step 5: Run the tests.** `npx vitest run tests/asm6502.test.js`. Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/patches/opcodes6502.js src/patches/asm6502.js tests/asm6502.test.js
git commit -m "feat(patches): our own 6502 opcode table and assembler

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

```json:metadata
{"files": ["src/patches/opcodes6502.js", "src/patches/asm6502.js", "tests/asm6502.test.js"], "verifyCommand": "npx vitest run tests/asm6502.test.js", "acceptanceCriteria": ["151 official opcodes", "all addressing modes assemble", "labels/constants/.byte/.word/lo/hi/*", "forward refs absolute", "clear errors", "faster-runners helper re-assembles byte-exact"], "requiresUserVerification": false}
```

---

### Task 2: Test CPU (6502 interpreter for unit tests)

**Goal:** Run our ROM routines in unit tests against synthetic memory.

**Files:**
- Create: `tests/tools/cpu6502.js`
- Test: `tests/cpu6502.test.js`
- Modify: `tests/patches.test.js` (replace the hand-rolled `runHelper` with the new CPU)

**Acceptance Criteria:**
- [ ] `new Cpu(mem)` exposes `step()` (one instruction) and runs all 151 official opcodes with correct N, Z, C and V flags, the stack, JSR/RTS, BRK (stops with an error) and indirect JMP (including the 6502 page-wrap bug).
- [ ] `cpu.call(addr, { a, x, y, maxSteps })` pushes a sentinel return address and runs until the matching RTS. It returns `{ a, x, y, p, steps, cycles }`. It throws on BRK, an unknown opcode, or more than `maxSteps` steps (default 200000).
- [ ] Optional write hook `onWrite(addr, value)` (used to record MMC3 bank writes to `$8000-$9FFF`); writes at or above `$8000` never change `mem`.
- [ ] Cycle counting uses the documented base cycles per opcode. Page-cross extras are optional; say in a comment whether they are counted.
- [ ] `tests/patches.test.js` runner-helper test now uses `Cpu`, with the same expectations.

**Verify:** `npx vitest run tests/cpu6502.test.js tests/patches.test.js` → all pass

**Steps:**

- [ ] **Step 1: Write the failing tests** `tests/cpu6502.test.js`:

```js
import { test, expect } from 'vitest'
import { Cpu } from './tools/cpu6502.js'
import { assemble } from '../src/patches/asm6502.js'

function load(src, org = 0xa000, symbols) {
  const mem = new Uint8Array(0x10000)
  const { bytes, labels } = assemble(src, org, symbols)
  mem.set(bytes, org)
  return { mem, cpu: new Cpu(mem), labels }
}

test('ADC/SBC with carry and overflow', () => {
  const { cpu } = load('CLC\nADC #$50\nRTS')
  let r = cpu.call(0xa000, { a: 0x50 })
  expect(r.a).toBe(0xa0); expect(r.p & 0x40).toBe(0x40); expect(r.p & 0x01).toBe(0) // V set, C clear
  const s = load('SEC\nSBC #$01\nRTS')
  r = s.cpu.call(0xa000, { a: 0x00 })
  expect(r.a).toBe(0xff); expect(r.p & 0x01).toBe(0); expect(r.p & 0x80).toBe(0x80)
})

test('CMP sets carry when A >= operand; branches; loops', () => {
  const { cpu } = load(`
      LDX #0
      LDY #10
  l:  INX
      DEY
      BNE l
      CPX #10
      BCC bad
      TXA
      RTS
  bad: LDA #$EE
      RTS`)
  expect(cpu.call(0xa000).a).toBe(10)
})

test('JSR/RTS nesting, stack, indirect pointer', () => {
  const { cpu, mem } = load(`
      LDA #$34
      STA $36
      LDA #$12
      STA $37
      LDY #2
      JSR sub
      RTS
  sub: LDA ($36),Y
      PHA
      PLA
      RTS`)
  mem[0x1236] = 0x77
  expect(cpu.call(0xa000).a).toBe(0x77)
})

test('JMP (ind) page-wrap bug and write hook ignores ROM writes', () => {
  const writes = []
  const { cpu, mem } = load('LDA #7\nSTA $8000\nJMP ($02FF)')
  mem[0x02ff] = 0x00; mem[0x0200] = 0xa1; mem[0x0300] = 0xff // wraps to $0200 for the high byte
  mem[0xa100] = 0x60 // RTS at $A100 (sentinel return lands back in call())
  cpu.onWrite = (a, v) => writes.push([a, v])
  cpu.call(0xa000)
  expect(writes).toEqual([[0x8000, 7]])
  expect(mem[0x8000]).toBe(0)
})

test('BRK and runaway code throw', () => {
  expect(() => load('BRK').cpu.call(0xa000)).toThrow(/BRK/)
  expect(() => load('l: JMP l').cpu.call(0xa000, { maxSteps: 1000 })).toThrow(/steps/)
})
```

- [ ] **Step 2: Run the tests.** `npx vitest run tests/cpu6502.test.js`. Expected: FAIL (module missing).

- [ ] **Step 3: Implement** `tests/tools/cpu6502.js`.
  - Export `class Cpu { constructor(mem) ; call(addr, opts) }` plus public registers `a x y sp p pc`.
  - Decode with `DECODE` from `src/patches/opcodes6502.js`.
  - Implement every mnemonic: binary arithmetic only (decimal flag ignored), BIT sets N/V from memory, and the stack lives at `$0100 + sp`.
  - `call()`: set `sp = 0xFD`, push `0xFFFF - 1` as the return address, set the registers, then step until `pc === 0xFFFF`.
  - Store `mem[addr] = v` only when `addr < 0x8000`. Always call `onWrite` if set.

- [ ] **Step 4: Replace `runHelper`** in `tests/patches.test.js`. Load `RUNNER_HELPER` at `$EEC4`, set `mem[0x36..37]` and `mem[0x0409]`, call with `x: 0x37`, and keep the existing expectations.

- [ ] **Step 5: Run.** `npx vitest run`. Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add tests/tools/cpu6502.js tests/cpu6502.test.js tests/patches.test.js
git commit -m "test: 6502 interpreter for running our patch routines in unit tests

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

```json:metadata
{"files": ["tests/tools/cpu6502.js", "tests/cpu6502.test.js", "tests/patches.test.js"], "verifyCommand": "npx vitest run", "acceptanceCriteria": ["all official opcodes and flags", "call() with sentinel return", "BRK/runaway throw", "ROM writes go to onWrite only", "runner helper test uses Cpu"], "requiresUserVerification": false}
```

---

### Task 3: Bank-3 far call, registry support for sub-switches, tool `?fixes=`

**Goal:** Shared bank-7 glue that lets any hook call our code in bank 3, plus a fix registry that supports sub-switches and building patches from enabled state.

**Files:**
- Create: `src/patches/bank3.js`
- Modify: `src/patches/index.js`, `src/app.js` (menu), `tools/feel-measure.html`
- Test: `tests/bank3.test.js`; modify `tests/patches.test.js`

**Acceptance Criteria:**
- [ ] `FAR` routine in bank 7 at `$EEE1`:
  - saves A, X and Y;
  - saves the game's R7 shadow and maps bank 3 at `$A000` exactly the way the game's own routine at 7:`F28A` does, including its NMI-safety handling;
  - calls the target in `$06FB/$06FC`, then restores the previous bank the way 7:`F2AE` does;
  - returns with the routine's A and the routine's carry, and the caller's original X and Y.
- [ ] `stub(name, target, { before })` builds a bank-7 stub: optional preceding instruction(s), then `STA SAVEA; LDA #<t; STA TGT; LDA #>t; STA TGT+1; JMP FAR`. Stubs are packed after FAR. `glue()` returns one patch for the whole bank-7 region with all registered stubs, and throws if it would pass `$EFDB`.
- [ ] `bank3Patch(cpuAddr, bytes)` → `{ offset: 0x6010 + cpuAddr - 0xA000, bytes }`; throws outside `$A000-$BFFF`.
- [ ] Registry:
  - a fix may have `requires` (parent id), `build(on)` (returns patches) and `bank3` (needs glue);
  - `buildPatches` turns a fix on only if it and its parent are on;
  - it adds the bank-7 glue once when any active fix has `bank3: true`;
  - an unlisted fix still counts as on.
- [ ] The "no two fixes patch the same byte" test runs over `buildPatches(PATCHABLE_CRC, {})` (everything on) and treats each fix's own `build`.
- [ ] Menu: a fix with `requires` is shown indented (CSS class `fix-sub`) right after its parent.
- [ ] `tools/feel-measure.html?fixes=throw-arc,faster-runners,...` loads the ROM with those fixes applied, using the app's code path. `?fixes=none` loads it unpatched.
- [ ] Emulator smoke test: with a temporary test-only fix whose hook calls a bank-3 routine that only returns `$0128`, a WATCH game plays 5 minutes without a hang or crash. Report this; don't commit that temporary fix.

**Verify:** `npx vitest run` → all pass; `npm run build` → ends `check-no-rom: ok`

**Steps:**

- [ ] **Step 1: Study the game's bank switch.**
  - Run `node tools/disasm6502.mjs roms/MattsHomegrownRom.nes dis 7 F28A 30` and `... dis 7 F2AE 20` (terminal only).
  - Note:
    - which zero-page shadow holds R7 (the notes say `$20`);
    - the value written to `$8000` (bank-select with mode bits);
    - the order of the writes;
    - any flag the game sets so the NMI doesn't clobber the select register between the `$8000` and `$8001` writes.
  - Also run `... dis 7 F05B 60` (NMI) to see what it saves and restores. Write the facts (in your own words) into the plan-2 section of `docs/rbi-fielding-notes.md` under a new heading "Far call to bank 3".

- [ ] **Step 2: Write the failing tests** `tests/bank3.test.js`:

```js
import { test, expect } from 'vitest'
import { Cpu } from './tools/cpu6502.js'
import { assemble } from '../src/patches/asm6502.js'
import { FAR_ADDR, glue, stub, bank3Patch, resetStubs, RAM } from '../src/patches/bank3.js'

function machine() {
  const mem = new Uint8Array(0x10000)
  const banks = { r7: 5 }
  const cpu = new Cpu(mem)
  let select = 0
  cpu.onWrite = (a, v) => { if (a === 0x8000) select = v & 7; if (a === 0x8001 && select === 7) banks.r7 = v }
  return { mem, cpu, banks }
}

test('far call maps bank 3, runs the target, restores the bank, keeps X/Y, returns A and carry', () => {
  resetStubs()
  const s = stub('test', 0xa010)
  const g = glue()
  const { mem, cpu, banks } = machine()
  mem.set(g.bytes, 0xeee1)
  // target: SEC; LDA #$42; LDX #0; LDY #0; RTS, and it checks it really runs with bank 3 mapped
  mem.set(assemble('SEC\nLDA #$42\nLDX #0\nLDY #0\nRTS', 0xa010).bytes, 0xa010)
  let seenBank
  const step = cpu.step.bind(cpu)
  cpu.step = () => { if (cpu.pc === 0xa010) seenBank = banks.r7; return step() }
  const r = cpu.call(s.addr, { a: 1, x: 0x11, y: 0x22 })
  expect(seenBank).toBe(3)
  expect(banks.r7).toBe(5)
  expect(r.a).toBe(0x42); expect(r.x).toBe(0x11); expect(r.y).toBe(0x22); expect(r.p & 1).toBe(1)
})

test('stub with a preceding instruction keeps the caller A for the target', () => {
  resetStubs()
  const s = stub('pre', 0xa010, { before: 'JSR $E100' })
  const { mem, cpu } = machine()
  mem.set(glue().bytes, 0xeee1)
  mem[0xe100] = 0x60
  mem.set(assemble('LDA $06F8\nRTS', 0xa010).bytes, 0xa010) // SAVEA holds the A the stub saw
  expect(cpu.call(s.addr, { a: 0x5c }).a).toBe(0x5c)
})

test('glue stays inside $EEE1-$EFDB and bank3Patch maps addresses', () => {
  resetStubs()
  for (let i = 0; i < 6; i++) stub('s' + i, 0xa010 + i)
  const g = glue()
  expect(g.offset).toBe(0xeef1)
  expect(0xeee1 + g.bytes.length - 1).toBeLessThanOrEqual(0xefdb)
  expect(bank3Patch(0xa000, [1])).toEqual({ offset: 0x6010, bytes: [1] })
  expect(bank3Patch(0xbfff, [1]).offset).toBe(0x800f)
  expect(() => bank3Patch(0x9fff, [1])).toThrow()
  expect(RAM.SAVEA).toBe(0x06f8)
})
```

(The test's MMC3 model is simple. If Step 1 shows the game uses a different select protocol, change `machine()` to match it, and record why in a comment.)

- [ ] **Step 3: Implement** `src/patches/bank3.js`:

```js
// Shared far call: lets a hook in the game's fixed banks run our code in the ROM's empty bank 3.
// Bank 3 is mapped at $A000 (MMC3 R7) for the call and the game's bank is put back afterwards, the same way the
// game itself calls its computer-player module (see docs/rbi-fielding-notes.md, "Far call to bank 3").
import { assemble } from './asm6502.js'

export const RAM = { SAVEA: 0x06f8, SAVEX: 0x06f9, SAVEY: 0x06fa, TGT: 0x06fb, OLDR7: 0x06fd }
export const FAR_ADDR = 0xeee1
export const GLUE_END = 0xefdb
const BANK7_FILE = (cpu) => 0xe010 + (cpu - 0xe000)

// FILL IN FROM STEP 1: shadow address and exact $8000 select value / write order / NMI guard of 7:F28A.
const R7_SHADOW = 0x20
const SELECT_R7 = 0x07 // plus the game's mode bits, from 7:F28A

const FAR_SRC = `
  SAVEX = ${RAM.SAVEX}
  SAVEY = ${RAM.SAVEY}
  SAVEA = ${RAM.SAVEA}
  TGT = ${RAM.TGT}
  far:  STX SAVEX
        STY SAVEY
        LDA ${R7_SHADOW}
        PHA
        LDA #3
        JSR setr7
        LDA SAVEA
        LDX SAVEX
        LDY SAVEY
        JSR callt
        STA SAVEA
        PLA
        JSR setr7
        LDA SAVEA
        LDX SAVEX
        LDY SAVEY
        RTS
  callt: JMP (TGT)
  setr7: STA ${R7_SHADOW}          ; shadow first, as the game does
        PHA
        LDA #${SELECT_R7}
        STA $8000
        PLA
        STA $8001
        RTS
`
// setr7 must not change carry (only LDA/STA/PHA/PLA), so a routine's carry result reaches the caller.
// If Step 1 shows the game guards the select/data pair against the NMI differently, copy that guard here.

let stubs = []
export function resetStubs() { stubs = [] }
export function stub(name, target, { before = '' } = {}) {
  const s = { name, target, before, addr: null }
  stubs.push(s)
  layout()
  return s
}
function stubSrc(s) {
  return `${s.before}\n STA ${RAM.SAVEA}\n LDA #<${s.target}\n STA ${RAM.TGT}\n LDA #>${s.target}\n STA ${RAM.TGT + 1}\n JMP ${FAR_ADDR}`
}
function layout() {
  let pc = FAR_ADDR + assemble(FAR_SRC, FAR_ADDR).bytes.length
  for (const s of stubs) { s.addr = pc; pc += assemble(stubSrc(s), pc).bytes.length }
  if (pc - 1 > GLUE_END) throw new Error('bank 7 glue overflows $EFDB')
}
export function glue() {
  layout()
  const bytes = [...assemble(FAR_SRC, FAR_ADDR).bytes]
  for (const s of stubs) bytes.push(...assemble(stubSrc(s), s.addr).bytes)
  return { offset: BANK7_FILE(FAR_ADDR), bytes }
}
export function bank3Patch(cpu, bytes) {
  if (cpu < 0xa000 || cpu + bytes.length - 1 > 0xbfff) throw new Error('outside bank 3')
  return { offset: 0x6010 + (cpu - 0xa000), bytes }
}
```

Stub registration order must be the same every time, because stub addresses are baked into the hook bytes. Each bank-3 fix module calls `stub()` at module load, in a fixed order: assist-fielding first, then defense-ratings. `index.js` imports them in that order. Because all stubs are always registered, the glue (and so every stub address) is the same whichever fixes are on.

- [ ] **Step 4: Update the registry** `src/patches/index.js`:

```js
import { throwArc } from './throw-arc.js'
import { fasterRunners } from './faster-runners.js'
import { glue } from './bank3.js'

export const PATCHABLE_CRC = '3C5C81D4'
export const FIXES = [throwArc, fasterRunners]
const byId = (id) => FIXES.find((f) => f.id === id)

// enabled: { [fixId]: boolean }; a fix that isn't listed counts as on. A fix with `requires` is on only when its
// parent is on too. `build(on)` lets a fix shape its bytes by which switches are on (e.g. a feature byte).
export function isOn(enabled, id) {
  const f = byId(id)
  return enabled[id] !== false && (!f.requires || isOn(enabled, f.requires))
}
export function buildPatches(crc, enabled = {}) {
  if (crc !== PATCHABLE_CRC) return []
  const on = (id) => isOn(enabled, id)
  const active = FIXES.filter((f) => on(f.id))
  const patches = active.flatMap((f) => (f.build ? f.build(on) : f.patches ?? []))
  if (active.some((f) => f.bank3)) patches.push(glue())
  return patches
}
```

Update `tests/patches.test.js`:
- "no two fixes patch the same byte" should iterate over `buildPatches(PATCHABLE_CRC, {})`, tracking which fix each patch came from (build per fix with `f.build ? f.build(() => true) : f.patches`, plus the glue).
- Add tests: a sub-fix is off when its parent is off; the glue is included only when a `bank3` fix is active. Use a small fake fix list via a test-only export, or test `isOn` on the real list once Task 4 adds a sub-fix (for now, test `isOn` with a temporary fix pushed onto `FIXES` and removed after).

- [ ] **Step 5: Menu.** In `src/app.js` where fixes are listed, add `class="fix-sub"` to the label when `f.requires`. In `src/styles.css`, add `.fix-sub { padding-left: 1.5em; font-size: 0.95em; }`. Fixes are already listed in `FIXES` order; sub-fixes are declared right after their parent.

- [ ] **Step 6: Tool `?fixes=`.** In `tools/feel-measure.html`:
  - after reading the ROM bytes, if `fixes` is present, compute the CRC with the app's own CRC helper (find it via `grep -rn "crc" src/*.js`);
  - call `applyPatches(bytes, buildPatches(crc, enabled))`, where `enabled` maps every listed id to true and every other id to false (`none` = all false);
  - log the patch count to the console.

- [ ] **Step 7: Run** `npx vitest run`. Expected: all pass. Run `npm run build`. Expected: ends with `check-no-rom: ok`.

- [ ] **Step 8: Emulator smoke test (not committed).**
  - In a scratch copy (or with a temporary local edit you revert), add a fix whose hook replaces `LDA $0128` at file `0xDADC` with `JSR <stub>`, where the stub targets a bank-3 routine `LDA $0128 / RTS`.
  - Load it with `?fixes=throw-arc,faster-runners,<temp>` and play WATCH mode for 5 minutes.
  - Expected: play looks exactly as without it, with no hang and frame rate unchanged.
  - Revert the temporary fix and confirm `git status` shows only the intended files.

- [ ] **Step 9: Commit**

```bash
git add src/patches/bank3.js src/patches/index.js src/app.js src/styles.css tools/feel-measure.html tests/bank3.test.js tests/patches.test.js docs/rbi-fielding-notes.md
git commit -m "feat(patches): bank-3 far call, sub-switches, tool ?fixes= parameter

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

```json:metadata
{"files": ["src/patches/bank3.js", "src/patches/index.js", "src/app.js", "src/styles.css", "tools/feel-measure.html", "tests/bank3.test.js", "tests/patches.test.js", "docs/rbi-fielding-notes.md"], "verifyCommand": "npx vitest run && npm run build", "acceptanceCriteria": ["far call matches the game's own bank switch incl. NMI safety", "returns A and carry, keeps X/Y", "glue within $EEE1-$EFDB", "requires/build/bank3 in registry", "indented sub-switches in menu", "tool ?fixes=", "5-minute emulator smoke test with a bank-3 hook passes"], "requiresUserVerification": false}
```

---

### Task 4: Assisted fielding, step 1 (pick, one fielder follows the pad, others back up or return)

**Goal:** Only the picked fielder follows the pad (human) or steers to the ball (computer). Other chasing outfielders back up the play and then drift back, and other chasing infielders return to their spots.

**Files:**
- Create: `src/patches/assist-fielding.js`
- Modify: `src/patches/index.js` (add to `FIXES` after `fasterRunners`)
- Test: `tests/assist-fielding.test.js`

**Acceptance Criteria:**
- [ ] Fix `{ id: 'assist', label: 'Assisted fielding (game picks the fielder)', bank3: true, build(on) }`.
- [ ] Hooks:
  - **H1:** file `0xDADC` (bank 6 `$DACC`, `LDA $0128`) → `JSR <PADSEL stub>`.
  - **H2:** file `0xC9A7` (bank 6 `$C997`, `JSR $EA33`) → `JSR <CONTACT stub>`, where that stub's `before` is `JSR $EA33`. Before writing H2, confirm with the disassembler that the 3 bytes at 6:`C997` are `JSR $EA33`, and that the record pointer used at 6:`DACC` is the zero-page pair `$36/$37`. If it isn't, use the one the code uses and document it.
- [ ] RAM (all within `$06E0-$06F7`, and initialised by CONTACT):

  | Name | Address | Size |
  |---|---|---|
  | CTRL | `$06E0` | code, 0 = none |
  | HOLD | `$06E1` | frames |
  | LASTF | `$06E2` | copy of `$01` |
  | PLAY | `$06E3` | 1 = batted-ball play active |
  | TGTU | `$06E4` | 2 |
  | TGTH | `$06E6` | 2 |
  | LASTBS | `$06E8` | last ball state |
  | LASTV | `$06E9` | sign bits of ball dU/dH |
  | MANUAL | `$06EA` | |
  | SCORE | `$06EB` | 9 (to `$06F3`) |
  | spare | `$06F4-$06F7` | |

- [ ] **PADSEL** behaviour (A = pad byte the chaser should obey; X/Y are restored by FAR):
  1. If ball state is 0 or 1: PLAY = 0, CTRL = 0, return `$0128` (game unchanged outside batted-ball plays).
  2. If PLAY = 0: return `$0128`.
  3. Once per frame (`$01` ≠ LASTF): run UPDATE (below).
  4. Current record code (`($36)+0`) = CTRL:
     - human side (type byte 0) → return `$0128`;
     - computer side → return STEER(TGTU/H).
  5. Otherwise return AUTO for this record:
     - **Outfielder (code 11-13):**
       - while CTRL ≠ 0 and CTRL is an outfielder: STEER to the backup point, which is CTRL's position plus (dU/4 clamped ±12 U, dH/4 clamped ±24 H), where (dU, dH) = CTRL position - home plate (99, 384);
       - while CTRL is an infielder: STEER to TGT, but with U not below (his start U - 48);
       - while CTRL = 0 (ball held or thrown): STEER to his start spot.
     - **Infielders, C and P (codes 5-10):** STEER to their start spot. The pitcher holds (returns 0).
- [ ] **UPDATE** (once per frame):
  - **Target.** If the ball is in the air (state 3 and Z ≥ 12 px or dZ > 0), TGT = the landing point (the first frame Z < 12 px on the way down), simulated from the current Z, dZ, U, H and velocity, with gravity 4/256 per frame, at most 255 frames. Do this only when the ball state or LASTV changed since the last computation, or at contact; otherwise keep the cached TGT. If the ball is on the ground, TGT = the ball's current U/H.
  - **Candidates.** Fielders (pointers `$6E-$7F`) in state 2 or 3 with codes 5-13. Score = min(255, octile(2|dU|, |dH|)/2) to TGT, where octile(a, b) = max + 3/8 min. Subtract the bias CF 8, LF/RF 6, SS 4, 2B/3B 2. Add 8 for C and P.
  - **Hysteresis.**
    - Switch to the best candidate if CTRL is 0 or not a candidate.
    - Also switch if HOLD ≥ 20 and best + margin < score(CTRL), with margin 20 on a human side and 12 on a computer side.
    - Switch immediately (skip HOLD) when the ball state or the LASTV signs change.
    - HOLD increments, capped at 255, and resets on a switch.
  - **Ball not loose.** If the ball state is not 3, 4 or 5 (held, thrown...): CTRL = 0.
- [ ] **CONTACT:** PLAY = 1, CTRL = 0, HOLD = 0, MANUAL = 0, LASTF = `$01` - 1 (forces an UPDATE), LASTBS = 0xFF.
- [ ] **STEER(tU, tH):**
  - for the current record, dU2 = 2*(tU - U) and dH = tH - H, 16-bit signed;
  - if both |·| ≤ 4, return 0;
  - otherwise, with major/minor = the larger and smaller of |dU2|, |dH|: if major > 2*minor + minor/2, return only the major axis's bit; else return both bits;
  - bits: dU2 > 0 → 8, < 0 → 4; dH > 0 → 1, < 0 → 2.
- [ ] FEATURES byte at `$A000` is built from `on('assist-lead')`, `on('assist-switch')` and `on('assist-cover')` (bits 0/1/2). In step 1 these fixes don't exist yet, so FEATURES = 0.
- [ ] Code size fits `$A010-$B7FF`. Unit tests on the test CPU cover:
  - STEER: 16 directions and the dead zone;
  - PADSEL:
    - `$0128` returned outside plays;
    - human CTRL gets `$0128`;
    - computer CTRL gets STEER;
    - others never get `$0128`;
  - UPDATE:
    - picks SS for a grounder between SS and 3B at their start spots;
    - picks CF on a shallow fly equidistant from LF and CF (bias);
    - landing-point prediction within 2 px of a brute-force JS simulation for 5 fly balls;
    - hysteresis: no switch inside 20 frames; immediate switch on a velocity sign flip;
    - CTRL = 0 when the ball state is 9.
- [ ] Emulator checks (report numbers, don't commit logs):
  - **WATCH, 20+ batted balls:**
    - exactly one chaser follows the pad per frame (compare positions frame to frame);
    - non-picked outfielders move toward the backup point or their start spot, and nobody stands still for the whole play unless he is already at his target;
    - no hang;
    - flies still caught at least as often as with `assist` off (same session, both settings, about 15 balls each).
  - **1P fielding:** only one fielder moves with the thumbstick; throws after a catch still go where aimed.

**Verify:** `npx vitest run` → all pass; `npm run build` → `check-no-rom: ok`

**Steps:**

- [ ] **Step 1: Confirm the hook sites** with the disassembler: 6:`DACC` area (record pointer, what X/Y hold and whether they're needed after), and 6:`C997`. Confirm the position table row layout at 6:`D9FB` (bytes 0-3 = U lo/hi, H lo/hi). Record the facts in the notes under "Assisted fielding: implementation facts".

- [ ] **Step 2: Write the failing tests** in `tests/assist-fielding.test.js`. Use this harness:

```js
import { test, expect, beforeEach } from 'vitest'
import { Cpu } from './tools/cpu6502.js'
import { assist, ASSIST } from '../src/patches/assist-fielding.js'
import { glue } from '../src/patches/bank3.js'

// Build a 64 KB memory image: our bank-3 code at $A000, the bank-7 glue at $EEE1, and a synthetic world.
const CODES = { P: 5, C: 6, '1B': 7, '2B': 8, '3B': 9, SS: 10, LF: 11, CF: 12, RF: 13 }
// Start spots (U, H) for the synthetic world; the test writes them into a fake position table at $D9FB.
const START = { P: [124, 384], C: [92, 384], '1B': [152, 470], '2B': [196, 430], '3B': [152, 298], SS: [196, 338], LF: [300, 250], CF: [330, 384], RF: [300, 518] }

export function world({ human = true, ball, fielders }) {
  const mem = new Uint8Array(0x10000)
  for (const p of assist.build(() => true).concat([glue()])) {
    const cpu = p.offset >= 0xe010 ? 0xe000 + (p.offset - 0xe010) : p.offset >= 0xc010 ? 0xc000 + (p.offset - 0xc010) : 0xa000 + (p.offset - 0x6010)
    mem.set(p.bytes, cpu)
  }
  Object.entries(START).forEach(([pos, [u, h]], k) => {
    const row = 0xd9fb + k * 6
    mem[row] = u & 255; mem[row + 1] = u >> 8; mem[row + 2] = h & 255; mem[row + 3] = h >> 8
  })
  mem[0x0115] = 0; mem[0xc6] = human ? 0 : 1; mem[0xc5] = human ? 0 : 1
  Object.keys(CODES).forEach((pos, k) => {
    const rec = 0x0470 + k * 0x10 // synthetic placement; pointers $6E-$7F point at them
    mem[0x6e + 2 * k] = rec & 255; mem[0x6f + 2 * k] = rec >> 8
    const f = fielders[pos] ?? { state: 0x0b, at: START[pos] }
    mem[rec] = CODES[pos]; mem[rec + 1] = f.state ?? 3
    const [u, h] = f.at ?? START[pos]
    mem[rec + 2] = u & 255; mem[rec + 3] = u >> 8; mem[rec + 4] = h & 255; mem[rec + 5] = h >> 8
    mem[rec + 9] = 0x80
  })
  const b = 0x0450
  mem[b + 1] = ball.state; mem[b + 2] = ball.u & 255; mem[b + 3] = ball.u >> 8; mem[b + 4] = ball.h & 255; mem[b + 5] = ball.h >> 8
  mem[b + 8] = 0; mem[b + 9] = ball.z ?? 0
  const w16 = (a, v) => { v = Math.round(v * 256) & 0xffff; mem[a] = v & 255; mem[a + 1] = v >> 8 }
  w16(0x013c, ball.du ?? 0); w16(0x013e, ball.dh ?? 0); w16(0x0140, ball.dz ?? 0)
  const cpu = new Cpu(mem)
  const recOf = (pos) => 0x0470 + Object.keys(CODES).indexOf(pos) * 0x10
  return {
    mem, cpu,
    contact: () => cpu.call(ASSIST.contactStub),
    padFor(pos, pad = 0) { mem[0x0128] = pad; mem[0x36] = recOf(pos) & 255; mem[0x37] = recOf(pos) >> 8; return cpu.call(ASSIST.padselStub).a },
    nextFrame() { mem[0x01] = (mem[0x01] + 1) & 255 },
    ctrl: () => mem[0x06e0],
  }
}
```

The `ASSIST` export holds `contactStub` and `padselStub` (the bank-7 stub addresses) plus the RAM addresses.

Tests to write, with these exact names and expectations:

```js
test('outside a batted-ball play PADSEL returns the pad unchanged', () => {
  const w = world({ ball: { state: 0, u: 99, h: 384 }, fielders: {} })
  expect(w.padFor('SS', 0x09)).toBe(0x09)
})

test('grounder between SS and 3B: SS is picked; human SS gets the pad, 3B returns to his spot', () => {
  const w = world({ ball: { state: 5, u: 190, h: 330, du: 0, dh: 0 }, fielders: { SS: { state: 3 }, '3B': { state: 3, at: [160, 300] }, LF: { state: 3 }, CF: { state: 3 }, RF: { state: 3 } } })
  w.contact(); w.nextFrame()
  expect(w.padFor('SS', 0x08)).toBe(0x08)
  expect(w.ctrl()).toBe(10)
  expect(w.padFor('3B', 0x08)).toBe(0x04) // back down toward his start U 152, never the human's pad
})

test('computer side: the picked fielder steers to the target, not the virtual pad', () => {
  const w = world({ human: false, ball: { state: 5, u: 196, h: 300, du: 0, dh: 0 }, fielders: { SS: { state: 3 }, LF: { state: 3 }, CF: { state: 3 }, RF: { state: 3 } } })
  w.contact(); w.nextFrame()
  expect(w.ctrl()).toBe(10)
  expect(w.padFor('SS', 0x01)).toBe(0x02) // ball is to his left (H 300 < 338): left bit, not the AI's right
})

test('shallow fly about equidistant from LF and CF goes to CF (bias)', () => {
  // lands near (315, 318) after 116 frames: LF octile 79, CF 77 before bias
  const w = world({ ball: { state: 3, u: 99, h: 384, du: 1.862, dh: -0.569, z: 0, dz: 1.0 }, fielders: { LF: { state: 3 }, CF: { state: 3 }, RF: { state: 3 }, SS: { state: 3 } } })
  w.contact(); w.nextFrame(); w.padFor('CF')
  expect(w.ctrl()).toBe(12)
})

test('landing point matches a brute-force simulation within 2 px', () => {
  for (const [du, dh, dz] of [[1.5, 0, 2.5], [2.0, 1.0, 3.0], [1.0, -1.2, 1.5], [2.5, 0.4, 3.5], [0.8, 0.8, 4.0]]) {
    const w = world({ ball: { state: 3, u: 99, h: 384, du, dh, z: 0, dz }, fielders: { LF: { state: 3 }, CF: { state: 3 }, RF: { state: 3 } } })
    w.contact(); w.nextFrame(); w.padFor('CF')
    let u = 99 * 256, h = 384 * 256, z = 0, vz = Math.round(dz * 256)
    const vu = Math.round(du * 256), vh = Math.round(dh * 256)
    for (let t = 0; t < 255; t++) { u += vu; h += vh; z += vz; vz -= 4; if (vz < 0 && z < 12 * 256) break }
    const tu = w.mem[0x06e4] | (w.mem[0x06e5] << 8), th = w.mem[0x06e6] | (w.mem[0x06e7] << 8)
    expect(Math.abs(tu - (u >> 8))).toBeLessThanOrEqual(2)
    expect(Math.abs(th - (h >> 8))).toBeLessThanOrEqual(2)
  }
})

test('hysteresis: a slightly better candidate does not take over within 20 frames; a direction change switches at once', () => {
  const w = world({ ball: { state: 5, u: 200, h: 360, du: 0, dh: 0 }, fielders: { SS: { state: 3, at: [196, 338] }, '2B': { state: 3, at: [196, 400] } } })
  w.contact(); w.nextFrame(); w.padFor('SS')
  const first = w.ctrl()
  w.mem[0x0454] = 380 & 255 // ball drifts slightly toward 2B
  for (let i = 0; i < 10; i++) { w.nextFrame(); w.padFor('SS') }
  expect(w.ctrl()).toBe(first)
  w.mem[0x013f] = 0xff; w.mem[0x013e] = 0x00 // dH now negative: velocity sign flip
  w.nextFrame(); w.padFor('SS')
  expect([8, 10]).toContain(w.ctrl()) // re-picked immediately by score (may stay the same fielder, but HOLD reset)
  expect(w.mem[0x06e1]).toBeLessThanOrEqual(1)
})

test('when the ball is held nobody is controlled and outfielders head back to their spots', () => {
  const w = world({ ball: { state: 9, u: 300, h: 384 }, fielders: { LF: { state: 3, at: [280, 300] }, CF: { state: 3 } } })
  w.contact(); w.mem[0x0451] = 9; w.nextFrame()
  expect(w.padFor('LF', 0x01)).toBe(0x0a) // up (+U toward 300) and left (-H toward 250)
  expect(w.ctrl()).toBe(0)
})

test('STEER: dead zone and 8 directions', () => {
  // place SS as CTRL on a human side? No: use a computer side so CTRL gets STEER(TGT); move the ball around him.
  const dirs = [[40, 0, 0x08], [-40, 0, 0x04], [0, 40, 0x01], [0, -40, 0x02], [30, 30, 0x09], [30, -30, 0x0a], [-30, 30, 0x05], [-30, -30, 0x06], [1, 2, 0x00]]
  for (const [du, dh, want] of dirs) {
    const w = world({ human: false, ball: { state: 5, u: 196 + du, h: 338 + dh }, fielders: { SS: { state: 3 } } })
    w.contact(); w.nextFrame()
    expect(w.padFor('SS', 0)).toBe(want)
  }
})
```

(In the diagonal cases dU2 = 60 against dH = 30: 60 > 2*30 + 15 is false, so both bits are set. Keep the inputs as given.)

- [ ] **Step 3: Run the tests.** Expected: FAIL (module missing).

- [ ] **Step 4: Implement** `src/patches/assist-fielding.js`.
  - Structure:

```js
// Assisted fielding (owner request, Dec 2026): the game picks the one fielder with the best chance at the ball;
// only he follows the pad (or, on a computer side, steers to the ball), the others back up or go back to their
// spots instead of all copying the same pad. Code lives in bank 3 (see bank3.js); see docs/rbi-fielding-notes.md,
// "Assisted fielder control design (Task 8)".
import { assemble } from './asm6502.js'
import { stub, bank3Patch } from './bank3.js'

export const ASSIST = { CTRL: 0x06e0, HOLD: 0x06e1, LASTF: 0x06e2, PLAY: 0x06e3, TGTU: 0x06e4, TGTH: 0x06e6, LASTBS: 0x06e8, LASTV: 0x06e9, MANUAL: 0x06ea, SCORE: 0x06eb, FEATURES: 0xa000, CODE: 0xa010 }
const SRC = `...` // full assembly, see below
const { bytes, labels } = assemble(SRC, ASSIST.CODE)
const padsel = stub('assist-padsel', labels.padsel)
const contact = stub('assist-contact', labels.contact, { before: 'JSR $EA33' })
ASSIST.padselStub = padsel.addr
ASSIST.contactStub = contact.addr

export const assist = {
  id: 'assist',
  label: 'Assisted fielding (game picks the fielder)',
  bank3: true,
  build(on) {
    const features = (on('assist-lead') ? 1 : 0) | (on('assist-switch') ? 2 : 0) | (on('assist-cover') ? 4 : 0)
    return [
      { offset: 0xdadc, bytes: [0x20, padsel.addr & 255, padsel.addr >> 8] },
      { offset: 0xc9a7, bytes: [0x20, contact.addr & 255, contact.addr >> 8] },
      bank3Patch(ASSIST.FEATURES, [features]),
      bank3Patch(ASSIST.CODE, bytes),
    ]
  },
}
```

  - `on('assist-lead')` etc. must return false while those fixes don't exist. Make `isOn` return false for unknown ids, and keep a regression test that a fix missing from `enabled` still counts as on.
  - Write SRC as commented assembly with these labels: `padsel`, `contact`, `update`, `target`, `land`, `pick`, `score1`, `steer`, `auto`, `startspot`, `backup`.
  - Use zero-page scratch only where the game already treats it as scratch at the hook points (`$23`/`$24` per the notes); otherwise use spare RAM `$06C0-$06DF`, and name the spare RAM you use in a constant block at the top.
  - Comment every routine with its inputs and outputs.
  - Read the record through `($36),Y` (or the pointer Step 1 found).

- [ ] **Step 5: Register** in `src/patches/index.js`. Import `assist` after `fasterRunners` and set `FIXES = [throwArc, fasterRunners, assist]`. `bank3.js` stub order is then assist-padsel, assist-contact, which is stable.

- [ ] **Step 6: Run the tests.** `npx vitest run`. Expected: all pass. Fix the assembly until every test in Step 2 passes. Don't weaken a test; if one is wrong because of game geometry, fix the test's input and explain the change in the commit message.

- [ ] **Step 7: Emulator checks.**
  - Load `?fixes=throw-arc,faster-runners,assist` and run the WATCH and 1P checks from the Acceptance Criteria.
  - In the page, log per frame the positions of fielders in state 2/3 and `$06E0`.
  - Also run the same WATCH count with `?fixes=throw-arc,faster-runners` for the fly-ball comparison.
  - Report the numbers.

- [ ] **Step 8: Build and commit**

```bash
npm run build
git add src/patches/assist-fielding.js src/patches/index.js tests/assist-fielding.test.js docs/rbi-fielding-notes.md
git commit -m "feat(patches): assisted fielding step 1, one fielder follows the pad, others back up or return

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

```json:metadata
{"files": ["src/patches/assist-fielding.js", "src/patches/index.js", "tests/assist-fielding.test.js", "docs/rbi-fielding-notes.md"], "verifyCommand": "npx vitest run && npm run build", "acceptanceCriteria": ["H1/H2 hooks via bank-7 stubs", "PADSEL/UPDATE/CONTACT/STEER as specified", "landing point within 2 px", "hysteresis", "others back up or return, never copy the pad", "emulator: one chaser follows the pad, flies still caught, no hang", "1P throws unchanged"], "requiresUserVerification": false}
```

---

### Task 5: Publish step 1 and owner sign-off

**Goal:** Put step 1 on the live app and get the owner's verdict from his phone.

**Files:** none (merge and deploy)

**Acceptance Criteria:**
- [ ] `npx vitest run` passes and `npm run build` ends with `check-no-rom: ok` on `rbi-defense-p0`.
- [ ] `main` is fast-forwarded to `rbi-defense-p0` and pushed. The live service worker references the new `main-*.js` hash.
- [ ] Owner sign-off recorded.

**Verify:** the deploy check below prints `live <hash>`

**Steps:**

- [ ] **Step 1: Merge and push**

```bash
cd /c/Users/matty/ClaudeProjects/RBIBaseball
npx vitest run && npm run build
want=$(ls dist/assets | grep -o 'main-[A-Za-z0-9_-]*\.js' | head -1)
git checkout -q main && git merge -q --ff-only rbi-defense-p0 && git push -q origin main && git checkout -q rbi-defense-p0
for i in $(seq 1 40); do sleep 15; h=$(curl -s "https://baseballmanagergame-oss.github.io/ops-baseball/sw.js?t=$i$RANDOM" | grep -o 'main-[A-Za-z0-9_-]*\.js' | head -1); [ "$h" = "$want" ] && { echo live $h; break; }; done; echo want $want got $h
```

- [ ] **Step 2: Tell the owner.**
  - Close the app completely and reopen it, maybe twice.
  - The switch is ☰ → Defense fixes → "Assisted fielding (game picks the fielder)".
  - What to look for: one fielder follows the stick; outfielders back him up; infielders go back to their spots; the computer's fielding.

**User Verification Required:**
Before marking this task complete, you MUST call AskUserQuestion:
```yaml
AskUserQuestion:
  question: "Assisted fielding step 1 on your phone: does the game pick the right fielder, does steering only him feel good, and do the others back up or return sensibly?"
  header: "Verification"
  options:
    - label: "Feels right"
      description: "Sign off step 1; move on to aiming ahead of the ball"
    - label: "Needs changes"
      description: "Tell me what's off (wrong fielder, switching too often/late, others' movement, computer fielding) and I'll adjust and republish"
```

```json:metadata
{"files": [], "verifyCommand": "", "acceptanceCriteria": ["tests and build pass", "deployed and live hash confirmed", "owner signs off step 1"], "requiresUserVerification": true, "userVerificationPrompt": "Assisted fielding step 1 on your phone: does the game pick the right fielder, does steering only him feel good, and do the others back up or return sensibly?"}
```

---

### Task 6: Assisted fielding, step 2 (aim ahead of the ball: intercept pick)

**Goal:** Pick by who can reach the ball's path first, and have the computer's picked fielder steer to that intercept point. This fixes the "no real attempt on routine grounders" problem.

**Files:**
- Modify: `src/patches/assist-fielding.js`, `src/patches/index.js`
- Test: `tests/assist-fielding.test.js`

**Acceptance Criteria:**
- [ ] New sub-fix `{ id: 'assist-lead', label: 'Aim ahead of the ball', requires: 'assist', patches: [] }`, listed right after `assist`. It sets FEATURES bit 0.
- [ ] With bit 0 set, UPDATE instead does the following:
  - **t0:** 0 for a ball on the ground; for a ball in the air, the frames until it comes below 12 px on the way down (reuse `land`).
  - **Intercept time per candidate:** walk the ball's ground line from t0 in 8-frame steps (incremental adds of 8×velocity), stopping at the fence box (U > 360, or H < 150, or H > 620; confirm these bounds from the notes' landmarks or by measuring, and record them).
    - His reach radius grows by 8×speed/256 per step. Intercept time = the first t where octile(2|dU|, |dH|) ≤ radius + 8.
    - If there's no intercept within 16 steps: score 0xFF, and if no candidate intercepts, use the step-1 distance pick to the last point.
  - **Bias in frames:** CF 8, LF/RF 6, SS 4, 2B/3B 2. C and P get +8 unless they are the only candidates with a time < 0xFF.
  - **Target:** TGT = CTRL's intercept point.
  - **Round robin:** evaluate one candidate per frame (round robin, index in spare RAM). Evaluate all at contact, and again on a ball-state or LASTV change.
  - **Hysteresis:**
    - switch when best time + margin < CTRL time, with margin 40 frames on a human side and 24 on a computer side, after HOLD ≥ 20;
    - switch immediately if CTRL is no longer a candidate, or on a ball-state or LASTV change.
- [ ] Without bit 0, step-1 behaviour is unchanged. The existing tests still pass with FEATURES = 0, set by building with `on('assist-lead')` false.
- [ ] New unit tests (FEATURES = 1):
  - grounder through the SS-3B hole at 1.5 px/frame → SS;
  - the same line at 3.0 px/frame → LF (no infielder can reach it in time);
  - a ball rolling toward 2B's left at 1.2 px/frame, where 1B is nearer now but 2B cuts it off first → 2B;
  - deep gap ball no one can reach → the outfielder nearest the last point;
  - bunt (slow 0.4 px/frame toward 3B, with P, C, 1B and 3B chasing) → the one with the smallest time, and C/P only when they are best by more than 8 frames;
  - computer CTRL steers toward the intercept point, not the ball's current position;
  - the cycle cost of one round-robin UPDATE step is under 2500 cycles (`r.cycles` from the test CPU).
- [ ] Emulator, WATCH: the E4 grounder metric with `assist` alone vs `assist`+`assist-lead`, about 20 infield grounders each: attempts (an infielder reaches the ball's line) and outs. Report both. The fix is expected to improve both; if it doesn't, report honestly and stop for a decision instead of tuning blindly. No hang; game frame counter `$01` advances once per emulator frame during plays (no lag frames).

**Verify:** `npx vitest run && npm run build`

**Steps:**

- [ ] **Step 1: Write the failing tests.** Add them to `tests/assist-fielding.test.js`. Use the `world()` harness, building with `on = (id) => id !== 'assist-switch' && id !== 'assist-cover'`, so FEATURES = 1. Add a `features` option to `world()` that is passed into `build(on)`, and expose `w.cycles` from the last call. Write each test listed in the acceptance criteria with concrete numbers, starting from the START spots in the harness:
  - **Hole grounder:** ball at (99, 384), du 1.2, dh -0.9 (true speed about 2.6: 2×1.2 ≈ 2.4 in U, plus H). Expected `ctrl()` = 10.
  - **Fast hole grounder:** du 2.4, dh -1.8. Expected 11.

  Compute the expected winner for each case with a small JS reference model in the test (same rules), and assert that the 6502 result equals the model. Assert the specific expected codes above too, so the model itself is checked.

- [ ] **Step 2: Run.** Expected: FAIL.

- [ ] **Step 3: Implement** the intercept path in the assembly behind `LDA $A000 / AND #1`. Add `assist-lead` to `FIXES` after `assist`.

- [ ] **Step 4: Run.** Expected: PASS, including all step-1 tests.

- [ ] **Step 5: Emulator grounder metric** as in the acceptance criteria. Add a results paragraph to the notes under "Assisted fielding: measurements".

- [ ] **Step 6: Commit**

```bash
git add src/patches/assist-fielding.js src/patches/index.js tests/assist-fielding.test.js docs/rbi-fielding-notes.md
git commit -m "feat(patches): assisted fielding step 2, pick and steer by intercept time

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

```json:metadata
{"files": ["src/patches/assist-fielding.js", "src/patches/index.js", "tests/assist-fielding.test.js", "docs/rbi-fielding-notes.md"], "verifyCommand": "npx vitest run && npm run build", "acceptanceCriteria": ["assist-lead sub-switch sets FEATURES bit 0", "intercept pick per spec with bias and hysteresis", "round robin under 2500 cycles", "unit tests incl. JS reference model", "emulator grounder metric reported vs step 1", "no lag frames"], "requiresUserVerification": false}
```

---

### Task 7: Publish step 2 and owner sign-off

**Goal:** Put step 2 on the live app and get the owner's verdict.

**Files:** none

**Acceptance Criteria:**
- [ ] Tests and build pass, deployed, live hash confirmed (same commands as Task 5, Step 1).
- [ ] Owner sign-off recorded.

**Verify:** deploy check prints `live <hash>`

**Steps:**

- [ ] **Step 1: Merge, push and confirm the deploy:**

```bash
cd /c/Users/matty/ClaudeProjects/RBIBaseball
npx vitest run && npm run build
want=$(ls dist/assets | grep -o 'main-[A-Za-z0-9_-]*\.js' | head -1)
git checkout -q main && git merge -q --ff-only rbi-defense-p0 && git push -q origin main && git checkout -q rbi-defense-p0
for i in $(seq 1 40); do sleep 15; h=$(curl -s "https://baseballmanagergame-oss.github.io/ops-baseball/sw.js?t=$i$RANDOM" | grep -o 'main-[A-Za-z0-9_-]*\.js' | head -1); [ "$h" = "$want" ] && { echo live $h; break; }; done; echo want $want got $h
```

- [ ] **Step 2: Tell the owner** about the new switch "Aim ahead of the ball" under Assisted fielding, and the grounder numbers from Task 6.

**User Verification Required:**
Before marking this task complete, you MUST call AskUserQuestion:
```yaml
AskUserQuestion:
  question: "With 'Aim ahead of the ball' on: does the right fielder go after grounders and gappers now, for you and for the computer, without the computer becoming too good?"
  header: "Verification"
  options:
    - label: "Feels right"
      description: "Sign off step 2; move on to the B switch button"
    - label: "Needs changes"
      description: "Tell me what's off and I'll adjust (e.g. slow the computer's reaction) and republish"
```

```json:metadata
{"files": [], "verifyCommand": "", "acceptanceCriteria": ["deployed", "owner signs off step 2"], "requiresUserVerification": true, "userVerificationPrompt": "With 'Aim ahead of the ball' on: does the right fielder go after grounders and gappers now, for you and for the computer, without the computer becoming too good?"}
```

---

### Task 8: Assisted fielding, step 3 (B switches fielder)

**Goal:** On a human fielding side, a new B press during the chase moves control to the next-best fielder. Auto switching then stops until the next batted ball.

**Files:**
- Modify: `src/patches/assist-fielding.js`, `src/patches/index.js`
- Test: `tests/assist-fielding.test.js`

**Acceptance Criteria:**
- [ ] Sub-fix `{ id: 'assist-switch', label: 'B switches fielder', requires: 'assist', patches: [] }`, listed after `assist-lead`. It sets FEATURES bit 1.
- [ ] Find the new-press byte and B's bit for the defending side.
  - The notes say `$012A` holds new presses and 6:`DE8B` tests B on it. Confirm with the disassembler which side `$012A` belongs to during fielding, and which bit is B.
  - Record this in the notes.
- [ ] In UPDATE, if bit 1 is set, the side is human, PLAY = 1, and a new B press is seen (debounced by a once-per-frame check):
  - CTRL = the candidate with the next-best score after the current CTRL (wrapping to the best);
  - HOLD = 0, MANUAL bit 0 = 1 (bits 6 and 7 of $06EA belong to step 1: pop-up flag and one-shot window; always mask);
  - while MANUAL bit 0 = 1, automatic switching is off, except when CTRL stops being a candidate (then pick the best and clear MANUAL).
- [ ] B while holding the ball (states 4/5, where B + direction = run with the ball) is unaffected, because PADSEL only runs for chasers. Confirm this in the emulator.
- [ ] Unit tests:
  - B cycles SS → 3B → SS among two candidates;
  - no switch on a held B (no new press);
  - no switch on a computer side;
  - MANUAL blocks auto switching, and clears when CTRL catches the ball (state 4).
- [ ] Emulator 1P: pressing B in the field moves control; throwing and B-run with the ball still work.

**Verify:** `npx vitest run && npm run build`

**Steps:**

- [ ] **Step 1: Confirm `$012A`.** Disassemble 6:`DE8B`, 6:`CE50` and 7:`F99B` to confirm `$012A` and the B bit (terminal only). Note it.
- [ ] **Step 2: Write the failing tests.** In the harness, add `w.press(bits)`, which writes the new-press byte before `padFor`, and the four tests from the acceptance criteria with concrete positions (SS and 3B both chasing a grounder at (170, 318) with zero velocity).
- [ ] **Step 3: Run.** Expected: FAIL.
- [ ] **Step 4: Implement** behind `LDA $A000 / AND #2`. Add `assist-switch` to `FIXES`.
- [ ] **Step 5: Run.** Expected: PASS. Then do the emulator 1P check.
- [ ] **Step 6: Commit**

```bash
git add src/patches/assist-fielding.js src/patches/index.js tests/assist-fielding.test.js docs/rbi-fielding-notes.md
git commit -m "feat(patches): assisted fielding step 3, B switches fielder

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

```json:metadata
{"files": ["src/patches/assist-fielding.js", "src/patches/index.js", "tests/assist-fielding.test.js", "docs/rbi-fielding-notes.md"], "verifyCommand": "npx vitest run && npm run build", "acceptanceCriteria": ["assist-switch sets FEATURES bit 1", "B new press cycles control on a human side only", "MANUAL blocks auto switching until CTRL drops out", "B-run with the ball unaffected", "emulator 1P check"], "requiresUserVerification": false}
```

---

### Task 9: Publish step 3 and owner sign-off

**Goal:** Put the B switch on the live app and get the owner's verdict.

**Files:** none

**Acceptance Criteria:**
- [ ] Deployed and live hash confirmed.
- [ ] Owner sign-off recorded.

**Verify:** deploy check prints `live <hash>`

**Steps:**

- [ ] **Step 1: Merge, push and confirm the deploy:**

```bash
cd /c/Users/matty/ClaudeProjects/RBIBaseball
npx vitest run && npm run build
want=$(ls dist/assets | grep -o 'main-[A-Za-z0-9_-]*\.js' | head -1)
git checkout -q main && git merge -q --ff-only rbi-defense-p0 && git push -q origin main && git checkout -q rbi-defense-p0
for i in $(seq 1 40); do sleep 15; h=$(curl -s "https://baseballmanagergame-oss.github.io/ops-baseball/sw.js?t=$i$RANDOM" | grep -o 'main-[A-Za-z0-9_-]*\.js' | head -1); [ "$h" = "$want" ] && { echo live $h; break; }; done; echo want $want got $h
```

- [ ] **Step 2: Tell the owner:** press B while a ball is loose to switch fielders.

**User Verification Required:**
Before marking this task complete, you MUST call AskUserQuestion:
```yaml
AskUserQuestion:
  question: "Does pressing B in the field switch to the fielder you expect, without getting in the way of throwing or running with the ball?"
  header: "Verification"
  options:
    - label: "Works well"
      description: "Sign off step 3; move on to infielders covering bases"
    - label: "Needs changes"
      description: "Tell me what's off and I'll adjust and republish"
```

```json:metadata
{"files": [], "verifyCommand": "", "acceptanceCriteria": ["deployed", "owner signs off step 3"], "requiresUserVerification": true, "userVerificationPrompt": "Does pressing B in the field switch to the fielder you expect, without getting in the way of throwing or running with the ball?"}
```

---

### Task 10: Assisted fielding, step 4 (infielders cover open bases)

**Goal:** Once the pick has settled, a non-controlled infielder whose base nobody covers switches to the game's own cover state, so force outs and double plays have a man at the bag.

**Files:**
- Modify: `src/patches/assist-fielding.js`, `src/patches/index.js`
- Test: `tests/assist-fielding.test.js`

**Acceptance Criteria:**
- [ ] **Audit first (no code until done).** Disassemble bank 1 (the computer player) and bank 6's runner/throw-choice code for reads of fielder `+1` (`($xx),Y` with Y = 1, or `$04x1` absolute).
  - List each in the notes and say whether converting a chaser to a cover state at mid-play could confuse it.
  - If any reader would break, stop and report instead of building.
- [ ] Sub-fix `{ id: 'assist-cover', label: 'Infielders cover open bases', requires: 'assist', patches: [] }`, listed after `assist-switch`. It sets FEATURES bit 2.
- [ ] **COMMIT** happens when bit 2 is set, PLAY = 1, CTRL ≠ 0, and either HOLD ≥ 20 or the ball's U > 220 (past the infield). Then, once per frame, for each non-CTRL chaser with code 6-10 (C, 1B, 2B, 3B, SS), in that order:
  - his base is 1B → first, 2B → second, SS → second (only if 2B isn't covering second and 2B isn't CTRL), 3B → third, C → home;
  - if no fielder record is in that base's cover states (8/9 first, A/B second, C/D third, E/F home), write `+1` = 8/A/C/E (start covering), exactly as 6:`DA43` does at contact;
  - never change a fielder already in a cover state;
  - never convert CTRL;
  - never convert on special plays (`$BA`/`$BB` non-zero, or the 7th zone row; check `$011A` per the notes).
- [ ] Unit tests:
  - with 2B as CTRL and SS chasing, after COMMIT, SS is in state 0x0A (covering second);
  - with 1B already in state 9, nobody else is converted to cover first;
  - the pitcher is never converted;
  - nothing is converted before HOLD 20 on an infield ball;
  - nothing is converted when bit 2 is clear.
- [ ] Emulator WATCH, about 25 batted balls with all assist steps on:
  - double plays still happen, or at least force outs at second with a fielder at the bag;
  - no throw goes to an empty base where a cover was expected;
  - no hang.
  - Compare with `assist-cover` off. Report the numbers.

**Verify:** `npx vitest run && npm run build`

**Steps:**

- [ ] **Step 1: Audit and notes** (see the acceptance criteria). Commit the notes alone if the audit says stop.
- [ ] **Step 2: Write the failing tests** for the five cases, using the harness with `features` = 7.
- [ ] **Step 3: Run.** Expected: FAIL.
- [ ] **Step 4: Implement** behind `LDA $A000 / AND #4`, and add `assist-cover` to `FIXES`.
- [ ] **Step 5: Run.** Expected: PASS. Then do the emulator check.
- [ ] **Step 6: Commit**

```bash
git add src/patches/assist-fielding.js src/patches/index.js tests/assist-fielding.test.js docs/rbi-fielding-notes.md
git commit -m "feat(patches): assisted fielding step 4, infielders cover open bases

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

```json:metadata
{"files": ["src/patches/assist-fielding.js", "src/patches/index.js", "tests/assist-fielding.test.js", "docs/rbi-fielding-notes.md"], "verifyCommand": "npx vitest run && npm run build", "acceptanceCriteria": ["state-reader audit in notes before code", "assist-cover sets FEATURES bit 2", "only uncovered bases, never CTRL/P/cover-state fielders/special plays", "unit tests for 5 cases", "emulator: force outs and double plays still work"], "requiresUserVerification": false}
```

---

### Task 11: Publish step 4 and owner sign-off

**Goal:** Put base covering on the live app and get the owner's verdict.

**Files:** none

**Acceptance Criteria:**
- [ ] Deployed and live hash confirmed.
- [ ] Owner sign-off recorded.

**Verify:** deploy check prints `live <hash>`

**Steps:**

- [ ] **Step 1: Merge, push and confirm the deploy:**

```bash
cd /c/Users/matty/ClaudeProjects/RBIBaseball
npx vitest run && npm run build
want=$(ls dist/assets | grep -o 'main-[A-Za-z0-9_-]*\.js' | head -1)
git checkout -q main && git merge -q --ff-only rbi-defense-p0 && git push -q origin main && git checkout -q rbi-defense-p0
for i in $(seq 1 40); do sleep 15; h=$(curl -s "https://baseballmanagergame-oss.github.io/ops-baseball/sw.js?t=$i$RANDOM" | grep -o 'main-[A-Za-z0-9_-]*\.js' | head -1); [ "$h" = "$want" ] && { echo live $h; break; }; done; echo want $want got $h
```

- [ ] **Step 2: Tell the owner** about the new switch "Infielders cover open bases" and what to watch: force outs, double plays, whether anyone is left uncovered.

**User Verification Required:**
Before marking this task complete, you MUST call AskUserQuestion:
```yaml
AskUserQuestion:
  question: "With 'Infielders cover open bases' on: are the bases covered when you need to throw, and do force outs and double plays still work?"
  header: "Verification"
  options:
    - label: "Works well"
      description: "Sign off step 4; move on to defensive ratings"
    - label: "Needs changes"
      description: "Tell me what's off and I'll adjust and republish"
```

```json:metadata
{"files": [], "verifyCommand": "", "acceptanceCriteria": ["deployed", "owner signs off step 4"], "requiresUserVerification": true, "userVerificationPrompt": "With 'Infielders cover open bases' on: are the bases covered when you need to throw, and do force outs and double plays still work?"}
```

---

### Task 12: Ratings data (roster map and rating bytes)

**Goal:** Our own data files: which BaseballSim player-season fills each R.B.I. roster slot and plays each position, and the resulting speed/arm/error bytes.

**Files:**
- Create: `scripts/match-rbi-rosters.mjs`, `scripts/build-rbi-ratings.mjs`, `data/rbi-roster-map.json`, `data/rbi-ratings.json`
- Test: `tests/rbi-ratings-data.test.js`
- Modify: `package.json` (script `"ratings": "node scripts/build-rbi-ratings.mjs"`)

**Acceptance Criteria:**
- [ ] `match-rbi-rosters.mjs` runs only locally.
  - It reads the owner's ROM from `roms/MattsHomegrownRom.nes` (exits with a clear message if it's missing) and BaseballSim from `C:/Users/matty/BaseballSim/data/teams/<YEAR>_<TEAM>/batting.csv` and `pitching.csv`.
  - It matches the 16 names per team as in notes section 4 (first letter + letter subsequence of the surname, within the franchise or league, then the season that explains the whole team). The table there gives the expected season per slot.
  - It writes `data/rbi-roster-map.json`: `{ teams: [{ slot, season: "1986_BOS", players: [ { id: "<BrID>", season: "1986_BOS" } x16 ], posmap: [spot of C, 1B, 2B, 3B, SS, LF, CF, RF] }] }`.
  - It writes **no names and no ROM bytes**. Unmatched slots are a hard error listing slot indexes only. A manual override table in the script (by team slot and roster slot → BrID) is allowed; note any you needed.
- [ ] Position map: assign the 8 starters (roster slots whose game-start lineup spot is 1-8, which is slots 0-7 per the notes) to C-RF.
  - Prefer each player's `Pos`, then any position he has a Range/Fielding entry for that isn't the placeholder 35.
  - Every team gets a full, distinct set.
- [ ] `build-rbi-ratings.mjs` reads the map and BaseballSim and writes `data/rbi-ratings.json` `{ speed: [160], arm: [160], err: [160], posmap: [80] }` (signed values as numbers; the patch module encodes them).
  - **Formulas** (notes section 3, re-centred on the 2.5 infield / 2.25 outfield defaults):
    - speed delta = round(8 × clamp(0.7 zRange + 0.3 zSpeed, -2, 2));
    - arm delta = round(4 × clamp((Arm - mean[pos]) / sd[pos], -2, 2)), where mean and sd come from all players at that position in the 1986-87 BaseballSim seasons;
    - error byte = clamp(round(8 × 1.6^(-zFielding)), 3, 20).
  - **Out of position** (rating 35 or missing at his assigned position; owner: small penalty): speed delta = round(4 × zSpeed) - 3, arm delta = -2, error byte = 12.
  - **Pitchers** (lineup spot 9 or any pitching.csv player): speed 0, arm 0, error 0 (game defaults; owner choice).
  - **Bench hitters:** the delta at their primary position. The patch applies it at whatever position they fill.
- [ ] Tests (`tests/rbi-ratings-data.test.js`) read the two JSON files and check:
  - 10 teams;
  - 16 players each;
  - posmap values distinct 1-8 per team;
  - speed in -16..16 and arm in -8..8;
  - err 0 or 3..20;
  - all pitchers 0/0/0;
  - the average speed and arm delta over the 80 starters is within ±1 of 0 (centring);
  - the JSON holds no strings except BrIDs (pattern `^[a-z]{2,7}\d{2}$`) and season keys (`^\d{4}_[A-Z]{3}$`).
- [ ] Formula unit tests: export the pure functions from `build-rbi-ratings.mjs` (`speedDelta`, `armDelta`, `errByte`) and test the clamps, rounding, the 35 placeholder and the pitcher rule.

**Verify:** `node scripts/match-rbi-rosters.mjs && npm run ratings && npx vitest run tests/rbi-ratings-data.test.js`

**Steps:**

- [ ] **Step 1: Look at the inputs.** Run `head -3 /c/Users/matty/BaseballSim/data/teams/1986_BOS/batting.csv`. The columns are `Name,...,BrID,Pos,...,Speed,Steal,Arm,Range,Bunt,Fielding,...`. `Arm`, `Range` and `Fielding` are JSON dicts keyed by position, such as `{"2B": 73}`. Find how the all-star teams are stored. They may not exist as team dirs, in which case match all-stars against the 1987 AL/NL team dirs by league; the BaseballSim `Teams.csv` has `lgID`.
- [ ] **Step 2: Write the failing tests** (formula tests first, with the exact expectations from the acceptance criteria; for example `speedDelta({ range: 85, speed: 70 })` = round(8 × 0.7) = 6, and `errByte(70)` = 8).
- [ ] **Step 3: Implement both scripts**, run them, and run the tests.
- [ ] **Step 4: Check** `git diff --stat` shows only the intended files, and that `data/rbi-roster-map.json` holds no names (`grep -c '"name"' data/rbi-roster-map.json` → 0).
- [ ] **Step 5: Commit**

```bash
git add scripts/match-rbi-rosters.mjs scripts/build-rbi-ratings.mjs data/rbi-roster-map.json data/rbi-ratings.json tests/rbi-ratings-data.test.js package.json
git commit -m "feat(data): R.B.I. roster map and defensive rating bytes from BaseballSim

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

```json:metadata
{"files": ["scripts/match-rbi-rosters.mjs", "scripts/build-rbi-ratings.mjs", "data/rbi-roster-map.json", "data/rbi-ratings.json", "tests/rbi-ratings-data.test.js", "package.json"], "verifyCommand": "npm run ratings && npx vitest run tests/rbi-ratings-data.test.js", "acceptanceCriteria": ["160 slots matched, IDs only, no names/ROM bytes", "full distinct position map per team", "formulas re-centred on 2.5/2.25, off-position penalty, pitchers default", "centring within ±1", "formula unit tests"], "requiresUserVerification": false}
```

---

### Task 13: Defensive ratings patch

**Goal:** Each fielder plays with his own run speed, arm and error chance.

**Files:**
- Create: `src/patches/defense-ratings.js`
- Modify: `src/patches/index.js`
- Test: `tests/defense-ratings.test.js`

**Acceptance Criteria:**
- [ ] Fix `{ id: 'ratings', label: 'Defensive ratings (real players)', bank3: true, build }`, listed after the assist sub-fixes. Its stubs are registered after assist's (stable stub order).
- [ ] Tables in bank 3, built from `data/rbi-ratings.json` (imported as JSON through Vite; signed values stored as two's-complement bytes):

  | Table | Address |
  |---|---|
  | POSMAP | `$B800` |
  | SPEED | `$B850` |
  | ARM | `$B8F0` |
  | ERR | `$B990` |

  Code goes at `$BA30-$BBFF`.
- [ ] Hooks:
  - **RATE:** file `0xD9E8-0xD9F5` (bank 6 `$D9D8-$D9E5`, 14 bytes) → `JSR <rate stub>` + 11 × NOP. Confirm the 14 bytes and that X = row×6 on entry and isn't used after `$D9E6`.
  - **ERRCHK:** file `0xDDFF` (bank 6 `$DDEF`, `CMP $DA82,X`) → `JSR <errchk stub>`.
- [ ] **RATE** (bank 3):
  - do what the replaced bytes did: `+9` = `$D9FF,X`, `+A` = `$DA00,X`, with X = row×6 from the caller;
  - then FIND the player:
    - p = code - 5;
    - fielding team = `$0117` if `$0115` = 0, else `$0116`;
    - lineup base = `$0640 + ($0115 XOR $10)`;
    - spot = 9 for P, else POSMAP[team×8 + p - 1];
    - scan 16 lineup bytes for the spot → slot;
    - if not found, return unchanged;
  - then `+9` = clamp(`+9` + SPEED[i], 0x40, 0xF0) and `+A` = clamp(`+A` + ARM[i], 0x1C, 0x40), with i = team×16 + slot.
  - Pitchers: skip (their table bytes are 0 anyway).
  - X restored by FAR. Uses the record pointer the reset routine uses (confirm it).
- [ ] **ERRCHK** (bank 3):
  - in: A = random byte, X = team;
  - threshold = `$DA82,X`; if FIND gives a slot and ERR[i] ≠ 0, threshold = ERR[i];
  - finish with `CMP threshold` and RTS, so carry is the answer, as before;
  - FAR preserves carry (Task 3).
- [ ] Unit tests on the test CPU with synthetic RAM (reuse a world harness like Task 4's):
  - RATE gives table + delta, and clamps at both ends;
  - a pinch hitter in spot 3 gets his own deltas;
  - the pitcher keeps the defaults;
  - spot not found → defaults;
  - ERRCHK: carry is set/clear exactly as `CMP` against the player's byte, or the team byte when ERR = 0;
  - X is preserved through the stubs;
  - all ratings patches lie in their reserved ranges.
- [ ] Emulator WATCH with all fixes on:
  - after each batted ball, every fielder's `+9`/`+A` = table value + his delta (computed in the page from `$0640`/`$0650`, `$0115-$0117` and the JSON), across both half-innings and after a pitching change if one happens;
  - throws at the strongest arm (0x30 + quick bonus) still caught in the air;
  - error check: the ROM can't be poked live, so load a test variant where one starter's ERR byte is 0xFF (the tool may accept a `?ratingsOverride=<teamSlot>:<rosterSlot>:err=255` parameter that edits the built tables before patching; local tool only, not the app): every pre-bounce catch by him is a drop, and nobody else's.
  - Report the numbers.

**Verify:** `npx vitest run && npm run build`

**Steps:**

- [ ] **Step 1: Confirm the hook bytes and registers** with the disassembler (6:`D9D8-D9E5`, 6:`DDEC-DDF2`). Note them.
- [ ] **Step 2: Write the failing tests** (cases above, with concrete synthetic data: team 1 fielding, SS in roster slot 4 with spot 6, POSMAP[1×8 + 5 - 1] = 6, SPEED[20] = +10, so `+9` = 0x80 + 10 = 0x8A).
- [ ] **Step 3: Run.** Expected: FAIL.
- [ ] **Step 4: Implement** `src/patches/defense-ratings.js` (assembly in a template string, assembled at `$BA30`; tables via `bank3Patch`). Register it in `index.js`.
- [ ] **Step 5: Run.** Expected: PASS. Then do the emulator checks.
- [ ] **Step 6: Commit**

```bash
git add src/patches/defense-ratings.js src/patches/index.js tests/defense-ratings.test.js docs/rbi-fielding-notes.md
git commit -m "feat(patches): defensive ratings, per-player run speed, arm and error chance

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

```json:metadata
{"files": ["src/patches/defense-ratings.js", "src/patches/index.js", "tests/defense-ratings.test.js", "docs/rbi-fielding-notes.md"], "verifyCommand": "npx vitest run && npm run build", "acceptanceCriteria": ["RATE and ERRCHK hooks via bank-7 stubs", "tables at $B800-$BA2F from data/rbi-ratings.json", "clamps speed 0x40-0xF0, arm 0x1C-0x40", "pinch hitters, pitchers, not-found handled", "carry semantics preserved", "emulator: values match per player, drops follow ERR"], "requiresUserVerification": false}
```

---

### Task 14: Publish ratings and owner sign-off

**Goal:** Put defensive ratings on the live app and get the owner's verdict.

**Files:** none

**Acceptance Criteria:**
- [ ] Deployed and live hash confirmed.
- [ ] Owner sign-off recorded. The 0b tasks file is updated, so Task 9 ("Plan part 2") is complete.

**Verify:** deploy check prints `live <hash>`

**Steps:**

- [ ] **Step 1: Merge, push and confirm the deploy:**

```bash
cd /c/Users/matty/ClaudeProjects/RBIBaseball
npx vitest run && npm run build
want=$(ls dist/assets | grep -o 'main-[A-Za-z0-9_-]*\.js' | head -1)
git checkout -q main && git merge -q --ff-only rbi-defense-p0 && git push -q origin main && git checkout -q rbi-defense-p0
for i in $(seq 1 40); do sleep 15; h=$(curl -s "https://baseballmanagergame-oss.github.io/ops-baseball/sw.js?t=$i$RANDOM" | grep -o 'main-[A-Za-z0-9_-]*\.js' | head -1); [ "$h" = "$want" ] && { echo live $h; break; }; done; echo want $want got $h
```

- [ ] **Step 2: Tell the owner** about the switch "Defensive ratings (real players)" and a few players to watch: the fastest and slowest outfielders, the best and worst arms, and the surest and shakiest gloves among the R.B.I. teams (from `data/rbi-ratings.json` joined with BaseballSim names, shown in chat only).

**User Verification Required:**
Before marking this task complete, you MUST call AskUserQuestion:
```yaml
AskUserQuestion:
  question: "With defensive ratings on: can you feel the difference between good and poor fielders (range, arms, dropped balls), and is the overall balance still right?"
  header: "Verification"
  options:
    - label: "Feels right"
      description: "Sign off ratings; Phase 0 defense is done, and next is the team patch"
    - label: "Needs changes"
      description: "Tell me what's off (ranges too wide or narrow, arms, errors) and I'll adjust and republish"
```

```json:metadata
{"files": [], "verifyCommand": "", "acceptanceCriteria": ["deployed", "owner signs off ratings", "0b tasks file Task 9 marked complete"], "requiresUserVerification": true, "userVerificationPrompt": "With defensive ratings on: can you feel the difference between good and poor fielders (range, arms, dropped balls), and is the overall balance still right?"}
```
