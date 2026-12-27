import { test, expect } from 'vitest'
import { FIXES, MENU_FIXES, buildPatches, PATCHABLE_CRC, isOn } from '../src/patches/index.js'
import { applyPatches } from '../src/rom-patcher.js'
import { QT, cpuQuickRelease, quickPivot } from '../src/patches/quick-throws.js'
import { Cpu } from './tools/cpu6502.js'
import { FAR_ADDR } from '../src/patches/bank3.js'

// Double plays (docs/rbi-fielding-notes.md, "Investigation: double plays"): the computer's throws now get the game's
// quick-release bonus, and a fielder who has just caught a throw winds up in 3 frames instead of 7.
const file = (bank, cpu) => 0x10 + bank * 0x2000 + (cpu & 0x1fff)
const byId = (id) => FIXES.find((f) => f.id === id)
const helper = (f) => f.patches.find((p) => p.offset >= file(7, 0xe000))
const hooks = (f) => f.patches.filter((p) => p.offset < file(7, 0xe000))

test('two switches, on by default, in the menu, right after faster-runners', () => {
  const ids = FIXES.map((f) => f.id)
  expect(ids.slice(ids.indexOf('faster-runners'), ids.indexOf('faster-runners') + 3)).toEqual(['faster-runners', 'cpu-quick-release', 'quick-pivot'])
  expect(cpuQuickRelease.label).toBe('Computer fielders throw quickly')
  expect(quickPivot.label).toBe('Quick release after catching a throw')
  for (const id of ['cpu-quick-release', 'quick-pivot']) {
    expect(isOn({}, id)).toBe(true)
    expect(byId(id).requires).toBeUndefined()
    expect(MENU_FIXES.map((f) => f.id)).toContain(id)
  }
  expect(buildPatches(PATCHABLE_CRC, {})).toEqual(expect.arrayContaining([...cpuQuickRelease.patches, ...quickPivot.patches]))
  expect(buildPatches(PATCHABLE_CRC, { 'cpu-quick-release': false })).not.toEqual(expect.arrayContaining(cpuQuickRelease.patches))
  expect(buildPatches(PATCHABLE_CRC, { 'quick-pivot': false })).not.toEqual(expect.arrayContaining(quickPivot.patches))
})

const jsr = (a) => [0x20, a & 255, a >> 8, 0xea]
test('hooks: a JSR + NOP over the game\'s 4-byte bonus check (6:$CEEC), catch-state load (6:$DDD0) and wind-up count load (6:$CFA2)', () => {
  expect(hooks(cpuQuickRelease)).toEqual([{ offset: file(6, 0xceec), bytes: jsr(QT.QR) }])
  expect(hooks(quickPivot)).toEqual([{ offset: file(6, 0xddd0), bytes: jsr(QT.CATCH) }, { offset: file(6, 0xcfa2), bytes: jsr(QT.PIV) }])
})

test('the helpers sit in spare bank-7 filler: $FFD0-$FFF9 (before the vectors) and $EEC4-$EEE0 (before the bank-3 glue)', () => {
  const a = helper(cpuQuickRelease), b = helper(quickPivot)
  expect(a.offset).toBe(file(7, 0xffd0))
  expect(a.offset + a.bytes.length - 1).toBeLessThanOrEqual(file(7, 0xfff9)) // $FFFA on: the vectors
  expect(b.offset).toBe(file(7, 0xeec4))
  expect(b.offset + b.bytes.length - 1).toBeLessThan(file(7, FAR_ADDR)) // the bank-3 glue
  expect(QT.PIV).toBeGreaterThan(QT.CATCH)
  expect(QT.PIV).toBeLessThan(0xeec4 + b.bytes.length)
})

test('each fix touches only its hook and its helper', () => {
  for (const f of [cpuQuickRelease, quickPivot]) {
    const rom = new Uint8Array(0x18010).fill(0x5a)
    const out = applyPatches(rom, f.patches)
    const changed = [...out.keys()].filter((i) => out[i] !== rom[i])
    const span = (p) => Array.from({ length: p.bytes.length }, (_, i) => p.offset + i)
    expect(changed).toEqual([...hooks(f), helper(f)].sort((x, y) => x.offset - y.offset).flatMap(span))
  }
})

// Quick release: in A the value the game compares with 4 ($C8, frames since the d-pad direction was pressed), carry
// as after CMP #4. A computer side (controller type $C6 when $0115 = 0, else $C5; non-zero = computer) gets 0: the
// full bonus. X and Y are kept.
function runQR({ side, c5, c6, c8 }) {
  const mem = new Uint8Array(0x10000)
  mem.set(helper(cpuQuickRelease).bytes, QT.QR)
  mem[0x0115] = side; mem[0xc5] = c5; mem[0xc6] = c6; mem[0xc8] = c8
  return new Cpu(mem).call(QT.QR, { x: 0x37, y: 0x0a })
}
const C = 1

test('quick release: a human side keeps its own count, a computer side gets 0', () => {
  for (const c8 of [0, 1, 3, 4, 5, 8, 0x40]) {
    for (const [side, c5, c6, cpu] of [[0, 0, 0, false], [0, 1, 0, false], [0, 0, 1, true], [0, 0, 0x80, true], [0x10, 0, 0, false], [0x10, 0, 1, false], [0x10, 1, 0, true], [0x10, 0x80, 1, true]]) {
      const r = runQR({ side, c5, c6, c8 })
      const want = cpu ? 0 : c8
      expect(r.a, `side ${side} c5 ${c5} c6 ${c6} c8 ${c8}`).toBe(want)
      expect(!!(r.p & C)).toBe(want >= 4)
      expect([r.x, r.y]).toEqual([0x37, 0x0a])
    }
  }
})

// Pivot. CATCH runs in the game's catch code with ($64) = the ball and ($36) = the catcher: it returns the ball's
// state in A with Y = 1, as the game's own two instructions did, and copies it into the ball record's +$0D. PIV runs
// at the wind-up with ($36) = the ball: count 4 (3 frames) when that marker says a thrown ball ($0B), else the game's 8.
function memWithPivot() {
  const mem = new Uint8Array(0x10000)
  mem.set(helper(quickPivot).bytes, QT.CATCH)
  return mem
}
function catchBall(mem, ballState, fielderState = 0x0b) {
  mem[0x64] = 0x50; mem[0x65] = 0x04; mem[0x0451] = ballState // ball record $0450
  mem[0x36] = 0x90; mem[0x37] = 0x04; mem[0x0491] = fielderState // the catcher, e.g. a 2B covering second
  return new Cpu(mem).call(QT.CATCH, { x: 0x37 })
}
function windUp(mem) {
  mem[0x36] = 0x50; mem[0x37] = 0x04 // the ball
  return new Cpu(mem).call(QT.PIV, { x: 0x37 })
}

test('catch hook: returns the ball state with Y = 1 (as the game\'s code did) and keeps it in the ball record +$0D', () => {
  for (const s of [3, 4, 5, 0x0b, 0]) {
    const mem = memWithPivot()
    expect(catchBall(mem, s)).toMatchObject({ a: s, y: 1, x: 0x37 })
    expect(mem[0x045d]).toBe(s)
    expect(mem[0x049d]).toBe(0) // the catcher's own record is not touched
  }
})

test('pivot: a throw caught at any base gives a 3-frame wind-up; any other catch keeps the game\'s 7', () => {
  // A throw caught at first, at second, at third, at home: whatever the catcher was doing (his own state).
  for (const fielderState of [0x07, 0x09, 0x0b, 0x0d, 0x0f, 0x02]) {
    const mem = memWithPivot()
    catchBall(mem, 0x0b, fielderState)
    expect(windUp(mem), `fielder state ${fielderState}`).toMatchObject({ a: 4, y: 0x0c, x: 0x37 })
  }
  // A batted ball (in the air, landing, on the ground) caught by the man covering second: the game's 7 frames.
  for (const ballState of [3, 4, 5]) {
    const mem = memWithPivot()
    catchBall(mem, ballState, 0x0b)
    expect(windUp(mem), `ball state ${ballState}`).toMatchObject({ a: 8, y: 0x0c, x: 0x37 })
  }
  // The marker follows the last catch: a relay caught, then a grounder on the next play.
  const mem = memWithPivot()
  catchBall(mem, 0x0b); expect(windUp(mem).a).toBe(4)
  catchBall(mem, 5); expect(windUp(mem).a).toBe(8)
  expect(windUp(memWithPivot()).a).toBe(8) // nothing caught yet (the game leaves +$0D at 0)
})
