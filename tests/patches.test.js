import { test, expect } from 'vitest'
import { FIXES, MENU_FIXES, buildPatches, PATCHABLE_CRC, isOn, fixPatches } from '../src/patches/index.js'
import { glue, GLUE_END } from '../src/patches/bank3.js'

import { SPEED_HELPER_ADDR, SPEED_HELPER_OFFSET } from '../src/patches/faster-runners.js'
import { applyPatches } from '../src/rom-patcher.js'
import { ARC_ROUTINE_OFFSET, ARC_ROUTINE_END } from '../src/patches/throw-arc.js'
import { Cpu } from './tools/cpu6502.js'

const BANK7_FREE_END = 0xefdb // the end of the unused filler in bank 7 ($EEC4-$EFDB)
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

const ARM_OFFSETS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((k) => 0xda10 + 6 * k)

test('throw-arc replaces the angle code with our routine and speeds up the arms', () => {
  const [routine, ...arms] = byId('throw-arc').patches
  expect(routine.offset).toBe(ARC_ROUTINE_OFFSET)
  expect(routine.bytes).toEqual([
    0xa9, 0x20, 0x8d, 0x3b, 0x01, 0x20, 0xce, 0xe6, 0xa2, 0x02, 0x8a, 0xa8, 0xc8, 0xc8, 0x38, 0xbd, 0x44, 0x01,
    0xf1, 0x36, 0x85, 0x23, 0xc8, 0xbd, 0x45, 0x01, 0xf1, 0x36, 0xe0, 0x00, 0xf0, 0x05, 0xc9, 0x80, 0x6a, 0x66,
    0x23, 0xa8, 0x10, 0x09, 0x49, 0xff, 0xa8, 0xa5, 0x23, 0x49, 0xff, 0x85, 0x23, 0xa5, 0x23, 0xc0, 0x00, 0xf0,
    0x02, 0xa9, 0xff, 0x95, 0x25, 0xca, 0xca, 0x10, 0xcb, 0xa5, 0x25, 0xc5, 0x27, 0xb0, 0x05, 0xa6, 0x27, 0x85,
    0x27, 0x8a, 0x46, 0x27, 0x46, 0x27, 0x18, 0x65, 0x27, 0x90, 0x02, 0xa9, 0xff, 0x85, 0x24, 0xa2, 0x00, 0x86,
    0x23, 0xe8, 0xe0, 0x3f, 0xb0, 0x11, 0x38, 0xa5, 0x23, 0xed, 0x38, 0x01, 0x85, 0x23, 0xa5, 0x24, 0xed, 0x39,
    0x01, 0x85, 0x24, 0xb0, 0xea, 0x8a, 0x38, 0xe9, 0x02, 0xb0, 0x02, 0xa9, 0x00, 0x0a, 0x0a, 0x8d, 0x40, 0x01,
  ])
  expect(arms).toEqual(ARM_OFFSETS.map((offset, k) => ({ offset, bytes: [k >= 6 && k <= 8 ? 0x24 : 0x28] })))
})

test('the arc routine fills exactly the replaced angle code and overlaps no other patch', () => {
  const [routine, ...rest] = byId('throw-arc').patches
  expect(routine.offset + routine.bytes.length - 1).toBe(ARC_ROUTINE_END) // bank 6 $CF17-$CF94
  const others = [...rest, ...FIXES.filter((f) => f.id !== 'throw-arc').flatMap((f) => fixPatches(f, () => true))]
  for (const p of others) {
    const end = p.offset + p.bytes.length - 1
    expect(end < routine.offset || p.offset > ARC_ROUTINE_END).toBe(true)
  }
})

test('throw-arc touches only its routine and the 12 arm bytes', () => {
  const rom = new Uint8Array(0x18010).fill(0x5a)
  const out = applyPatches(rom, byId('throw-arc').patches)
  const changed = [...out.keys()].filter((i) => out[i] !== rom[i])
  const routine = Array.from({ length: ARC_ROUTINE_END - ARC_ROUTINE_OFFSET + 1 }, (_, i) => ARC_ROUTINE_OFFSET + i)
  expect(changed).toEqual([...routine, ...ARM_OFFSETS])
})

// The speed helper (our own code, assembled in faster-runners.js) sits at bank 7 $EFA0 (file 0xEFB0).
const helperPatch = () => byId('faster-runners').patches.find((p) => p.offset === SPEED_HELPER_OFFSET)

test('faster-runners hooks both runner-movement routines to our speed helper in free bank 7 space', () => {
  expect(byId('faster-runners').label).toBe('Faster runners')
  expect(SPEED_HELPER_ADDR).toBe(0xefa0)
  expect(SPEED_HELPER_OFFSET).toBe(0xefb0)
  const ps = byId('faster-runners').patches
  expect(ps.slice(0, 2)).toEqual([
    { offset: 0xd156, bytes: [0x20, 0xa0, 0xef, 0xea] }, // bank 6 $D146: JSR $EFA0; NOP
    { offset: 0xd16a, bytes: [0x20, 0xa0, 0xef, 0x49, 0xff, 0xa0, 0x07, 0x38, 0x71, 0x36, 0xea] }, // bank 6 $D15A
  ])
  expect(ps).toHaveLength(3)
  expect(SPEED_HELPER_ADDR + helperPatch().bytes.length - 1).toBeLessThanOrEqual(BANK7_FREE_END)
  expect(GLUE_END).toBeLessThan(SPEED_HELPER_ADDR) // the bank-3 glue stops short of it
})

test('faster-runners comes after throw-arc and touches only its own bytes', () => {
  const ids = FIXES.map((f) => f.id)
  expect(ids.indexOf('faster-runners')).toBe(ids.indexOf('throw-arc') + 1)
  const rom = new Uint8Array(0x18010).fill(0x5a)
  const out = applyPatches(rom, byId('faster-runners').patches)
  const changed = [...out.keys()].filter((i) => out[i] !== rom[i])
  const span = (from, n) => Array.from({ length: n }, (_, i) => from + i)
  expect(changed).toEqual([...span(0xd156, 4), ...span(0xd16a, 11), ...span(SPEED_HELPER_OFFSET, helperPatch().bytes.length)])
})

// Run the helper on the test CPU: the rating is pulled halfway to $80 (rounding toward $80), then x 19/16
// (s + s/8 + s/16); $FF (the game's "leave the field" speed) stays $FF; X kept.
function runHelper(speed, x = 0x37) {
  const mem = new Uint8Array(0x10000)
  mem.set(helperPatch().bytes, SPEED_HELPER_ADDR)
  mem[0x36] = 0x00; mem[0x37] = 0x04; mem[0x0409] = speed
  const { a, x: xOut } = new Cpu(mem).call(SPEED_HELPER_ADDR, { x })
  return { a, x: xOut }
}

test('the runner speed helper narrows the rating spread by half around $80, then x 1.1875, and keeps X', () => {
  const narrow = (r) => 0x80 + Math.trunc((r - 0x80) / 2)
  const boost = (s) => s + (s >> 3) + (s >> 4)
  for (const [r, n] of [[0x70, 0x78], [0x7c, 0x7e], [0x7d, 0x7f], [0x7f, 0x80], [0x80, 0x80], [0x81, 0x80], [0x8c, 0x86], [0x90, 0x88], [0x94, 0x8a]]) {
    expect(narrow(r)).toBe(n)
    const { a, x } = runHelper(r)
    expect(a, `rating ${r.toString(16)}`).toBe(boost(n))
    expect(x).toBe(0x37)
  }
  expect(runHelper(0x94).a).toBe(163) // Coleman: 0.637 px a frame (was 175 before the narrowing)
  expect(runHelper(0x7c).a).toBe(148)
  for (let r = 0; r < 0xff; r++) expect(runHelper(r).a, `rating ${r}`).toBe(boost(narrow(r))) // never past $FF
  expect(runHelper(0xfe).a).toBe(225)
  expect(runHelper(0x00).a).toBe(76)
  expect(runHelper(0xff).a).toBe(0xff)
})

test('no two fixes patch the same byte', () => {
  // Everything on (switches judged as buildPatches does), each fix's own build, plus the shared bank-7 glue when
  // any bank-3 fix is active.
  const on = (id) => isOn({}, id)
  const sources = FIXES.map((f) => [f.id, fixPatches(f, on)])
  if (FIXES.some((f) => f.bank3)) sources.push(['bank7-glue', [glue()]])
  expect(sources.flatMap(([, ps]) => ps)).toEqual(buildPatches(PATCHABLE_CRC, {}))
  const seen = new Map()
  for (const [id, patches] of sources) {
    for (const p of patches) {
      for (let i = 0; i < p.bytes.length; i++) {
        const at = p.offset + i
        expect(seen.get(at), `0x${at.toString(16)} patched by ${seen.get(at)} and ${id}`).toBeUndefined()
        seen.set(at, id)
      }
    }
  }
})

// Temporary fixes pushed onto the real list for one test, then removed.
function withFixes(extra, fn) {
  FIXES.push(...extra)
  try { fn() } finally { FIXES.splice(FIXES.length - extra.length, extra.length) }
}
const P = (offset) => ({ offset, bytes: [0xea] })

test('a sub-fix is on only when it and its parent are on; unlisted fixes count as on', () => {
  withFixes([{ id: 'parent', label: 'Parent', patches: [P(0x100)] }, { id: 'child', label: 'Child', requires: 'parent', patches: [P(0x101)] }], () => {
    expect(isOn({}, 'child')).toBe(true)
    expect(isOn({ parent: false }, 'child')).toBe(false)
    expect(isOn({ child: false }, 'child')).toBe(false)
    expect(isOn({ child: false }, 'parent')).toBe(true)
    expect(buildPatches(PATCHABLE_CRC, { parent: false })).not.toContainEqual(P(0x101))
    expect(buildPatches(PATCHABLE_CRC, { parent: true })).toContainEqual(P(0x101))
  })
})

test('an id that is not a fix is off, while a real fix missing from enabled is on', () => {
  expect(isOn({}, 'no-such-fix')).toBe(false)
  expect(isOn({ 'no-such-fix': true }, 'no-such-fix')).toBe(false)
  for (const f of FIXES) expect(isOn({}, f.id)).toBe(!f.experimental)
  expect(isOn({ 'throw-arc': true }, 'faster-runners')).toBe(true)
})

test('assisted fielding: "Aim ahead of the ball" sits right after its parent and sets FEATURES bit 0', () => {
  const ids = FIXES.map((f) => f.id)
  expect(ids.indexOf('assist-lead')).toBe(ids.indexOf('assist') + 1)
  expect(byId('assist-lead')).toMatchObject({ requires: 'assist', label: 'Aim ahead of the ball', patches: [] })
  const features = (enabled) => buildPatches(PATCHABLE_CRC, enabled).find((x) => x.offset === 0x6010)
  const off = { 'assist-autorun': false, 'assist-lock': false, 'assist-switch': false, 'assist-hole': false }
  expect(features({ ...off, 'assist-lead': true })).toEqual({ offset: 0x6010, bytes: [1] })
  expect(features({ ...off, 'assist-lead': false })).toEqual({ offset: 0x6010, bytes: [0] })
  expect(features({ assist: false, 'assist-lead': true })).toBeUndefined()
  expect(isOn({ assist: false, 'assist-lead': true }, 'assist-lead')).toBe(false)
})

test('assisted fielding: "Fielder starts running on his own" (bit 3) and "Keep control while steering" (bit 4) are menu sub-switches, on by default', () => {
  const ids = FIXES.map((f) => f.id)
  expect(ids.slice(ids.indexOf('assist'))).toEqual(['assist', 'assist-lead', 'assist-switch', 'assist-hole', 'assist-autorun', 'assist-lock', 'ratings'])
  expect(byId('assist-hole')).toMatchObject({ requires: 'assist', label: 'Covering infielders can make the play', patches: [] })
  expect(byId('assist-switch')).toMatchObject({ requires: 'assist', label: 'B switches fielder', patches: [] })
  expect(byId('assist-autorun')).toMatchObject({ requires: 'assist', label: 'Fielder starts running on his own', patches: [] })
  expect(byId('assist-lock')).toMatchObject({ requires: 'assist', label: 'Keep control while steering', patches: [] })
  expect(MENU_FIXES.map((f) => f.id)).toEqual(expect.arrayContaining(['assist-autorun', 'assist-lock']))
  const features = (enabled) => buildPatches(PATCHABLE_CRC, enabled).find((x) => x.offset === 0x6010)
  const no = { 'assist-lead': false, 'assist-switch': false, 'assist-hole': false }
  expect(features({ ...no, 'assist-lock': false })).toEqual({ offset: 0x6010, bytes: [8] })
  expect(features({ ...no, 'assist-autorun': false })).toEqual({ offset: 0x6010, bytes: [16] })
  expect(features({ 'assist-lead': false, 'assist-autorun': false, 'assist-lock': false, 'assist-hole': false, 'assist-switch': true })).toEqual({ offset: 0x6010, bytes: [2] })
  expect(features({ 'assist-lead': false, 'assist-autorun': false, 'assist-lock': false, 'assist-switch': false, 'assist-hole': true })).toEqual({ offset: 0x6010, bytes: [4] })
  expect(byId('assist-hole').experimental).toBeUndefined() // signed off 2026-12-27: on by default, in the menu
  expect(features({ assist: false, 'assist-autorun': true })).toBeUndefined()
  expect(isOn({ assist: false }, 'assist-lock')).toBe(false)
})

test('experimental fixes are off unless explicitly on, and not in the menu; assist-lead is signed off (on, in the menu)', () => {
  expect(byId('assist-lead').experimental).toBeUndefined()
  expect(isOn({}, 'assist-lead')).toBe(true)
  expect(isOn({ 'assist-lead': false }, 'assist-lead')).toBe(false)
  // Defaults: step 2 (lead), covering infielders (hole), autorun and lock on (FEATURES = 1 + 4 + 8 + 16 = 29).
  // "B switches fielder" (bit 1; owner: confusing, the automatic pick decides) is experimental: only when asked for.
  expect(buildPatches(PATCHABLE_CRC, {}).find((x) => x.offset === 0x6010)).toEqual({ offset: 0x6010, bytes: [29] })
  expect(buildPatches(PATCHABLE_CRC, { 'assist-switch': true }).find((x) => x.offset === 0x6010)).toEqual({ offset: 0x6010, bytes: [31] })
  expect(buildPatches(PATCHABLE_CRC, { 'assist-hole': false }).find((x) => x.offset === 0x6010)).toEqual({ offset: 0x6010, bytes: [25] })
  expect(isOn({}, 'assist-hole')).toBe(true)
  expect(byId('assist-switch').experimental).toBe(true)
  expect(MENU_FIXES.map((f) => f.id)).toEqual(FIXES.filter((f) => f.id !== 'assist-switch').map((f) => f.id))
  withFixes([{ id: 'exp-x', label: 'X', experimental: true, patches: [{ offset: 0x300, bytes: [1] }] }], () => {
    expect(buildPatches(PATCHABLE_CRC, {})).not.toContainEqual({ offset: 0x300, bytes: [1] })
    expect(buildPatches(PATCHABLE_CRC, { 'exp-x': true })).toContainEqual({ offset: 0x300, bytes: [1] })
  })
})

test('build(on) shapes a fix by its switches', () => {
  const fix = { id: 'shaped', label: 'Shaped', build: (on) => [{ offset: 0x200, bytes: [on('shaped-sub') ? 1 : 0] }] }
  withFixes([fix, { id: 'shaped-sub', label: 'Sub', requires: 'shaped', patches: [] }], () => {
    expect(buildPatches(PATCHABLE_CRC, {})).toContainEqual({ offset: 0x200, bytes: [1] })
    expect(buildPatches(PATCHABLE_CRC, { 'shaped-sub': false })).toContainEqual({ offset: 0x200, bytes: [0] })
  })
})

test('the bank-7 glue is added once, only when a bank-3 fix is active', () => {
  const g = glue()
  const realBank3Off = Object.fromEntries(FIXES.filter((f) => f.bank3).map((f) => [f.id, false]))
  expect(buildPatches(PATCHABLE_CRC, realBank3Off)).not.toContainEqual(g)
  withFixes([{ id: 'b3a', label: 'A', bank3: true, patches: [P(0x6010)] }, { id: 'b3b', label: 'B', bank3: true, patches: [P(0x6011)] }], () => {
    expect(buildPatches(PATCHABLE_CRC, {}).filter((p) => p.offset === g.offset)).toEqual([g])
    expect(buildPatches(PATCHABLE_CRC, { ...realBank3Off, b3a: true, b3b: false }).filter((p) => p.offset === g.offset)).toEqual([g])
    expect(buildPatches(PATCHABLE_CRC, { ...realBank3Off, b3a: false, b3b: false })).not.toContainEqual(g)
  })
})
