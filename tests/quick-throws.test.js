import { test, expect } from 'vitest'
import { FIXES, MENU_FIXES, buildPatches, PATCHABLE_CRC, isOn } from '../src/patches/index.js'
import { applyPatches } from '../src/rom-patcher.js'
import { QT, cpuQuickRelease, quickPivot } from '../src/patches/quick-throws.js'
import { Cpu } from './tools/cpu6502.js'

// Double plays (docs/rbi-fielding-notes.md, "Investigation: double plays"): the computer's throws now get the game's
// quick-release bonus, and a fielder who has just caught a throw winds up in 3 frames instead of 7.
const file = (bank, cpu) => 0x10 + bank * 0x2000 + (cpu & 0x1fff)
const byId = (id) => FIXES.find((f) => f.id === id)
const helper = (f) => f.patches.find((p) => p.offset >= file(7, 0xe000))
const hook = (f) => f.patches.find((p) => p.offset < file(7, 0xe000))

test('two switches, on by default, in the menu, right after faster-runners', () => {
  const ids = FIXES.map((f) => f.id)
  expect(ids.slice(ids.indexOf('faster-runners'), ids.indexOf('faster-runners') + 3)).toEqual(['faster-runners', 'cpu-quick-release', 'quick-pivot'])
  expect(cpuQuickRelease.label).toBe('Computer fielders throw quickly')
  expect(quickPivot.label).toBe('Quick relay throws')
  for (const id of ['cpu-quick-release', 'quick-pivot']) {
    expect(isOn({}, id)).toBe(true)
    expect(byId(id).requires).toBeUndefined()
    expect(MENU_FIXES.map((f) => f.id)).toContain(id)
  }
  expect(buildPatches(PATCHABLE_CRC, {})).toEqual(expect.arrayContaining([...cpuQuickRelease.patches, ...quickPivot.patches]))
  expect(buildPatches(PATCHABLE_CRC, { 'cpu-quick-release': false })).not.toEqual(expect.arrayContaining(cpuQuickRelease.patches))
  expect(buildPatches(PATCHABLE_CRC, { 'quick-pivot': false })).not.toEqual(expect.arrayContaining(quickPivot.patches))
})

test('hooks: a JSR + NOP over the game\'s 4-byte bonus check (6:$CEEC) and wind-up count load (6:$CFA2)', () => {
  expect(hook(cpuQuickRelease)).toEqual({ offset: file(6, 0xceec), bytes: [0x20, QT.QR & 255, QT.QR >> 8, 0xea] })
  expect(hook(quickPivot)).toEqual({ offset: file(6, 0xcfa2), bytes: [0x20, QT.PIV & 255, QT.PIV >> 8, 0xea] })
})

test('the helpers sit in bank 7 $FFD0-$FFF9 (spare, before the vectors) without overlapping', () => {
  expect(QT.QR).toBe(0xffd0)
  const a = helper(cpuQuickRelease), b = helper(quickPivot)
  expect(a.offset).toBe(file(7, QT.QR))
  expect(b.offset).toBe(file(7, QT.PIV))
  expect(a.offset + a.bytes.length).toBeLessThanOrEqual(b.offset)
  expect(b.offset + b.bytes.length - 1).toBeLessThanOrEqual(file(7, 0xfff9)) // $FFFA on: the vectors
})

test('each fix touches only its hook and its helper', () => {
  for (const f of [cpuQuickRelease, quickPivot]) {
    const rom = new Uint8Array(0x18010).fill(0x5a)
    const out = applyPatches(rom, f.patches)
    const changed = [...out.keys()].filter((i) => out[i] !== rom[i])
    const span = (p) => Array.from({ length: p.bytes.length }, (_, i) => p.offset + i)
    expect(changed).toEqual([...span(hook(f)), ...span(helper(f))])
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

// Pivot: in A the wind-up count, in Y the ball record's count slot ($0C), for the game's STA ($36),Y after the hook.
// The thrower is ($62); his +$0D holds the ball's state at his catch ($0B = he caught a throw).
function runPIV(caught) {
  const mem = new Uint8Array(0x10000)
  mem.set(helper(quickPivot).bytes, QT.PIV)
  mem[0x62] = 0x90; mem[0x63] = 0x04; mem[0x049d] = caught
  return new Cpu(mem).call(QT.PIV, { x: 0x37 })
}

test('pivot: a fielder who caught a throw winds up in 3 frames (count 4), anyone else in the game\'s 7 (count 8)', () => {
  expect(runPIV(0x0b)).toMatchObject({ a: 4, y: 0x0c, x: 0x37 })
  for (const s of [0, 3, 4, 5, 8, 9, 0x0d]) expect(runPIV(s)).toMatchObject({ a: 8, y: 0x0c, x: 0x37 })
})
