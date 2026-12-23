import { test, expect } from 'vitest'
import { FIXES, buildPatches, PATCHABLE_CRC } from '../src/patches/index.js'
import { applyPatches } from '../src/rom-patcher.js'
import { ARC_ROUTINE_OFFSET, ARC_ROUTINE_END } from '../src/patches/throw-arc.js'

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
  expect(arms).toEqual(ARM_OFFSETS.map((offset, k) => ({ offset, bytes: [k >= 6 && k <= 8 ? 0x2c : 0x30] })))
})

test('the arc routine fills exactly the replaced angle code and overlaps no other patch', () => {
  const [routine, ...rest] = byId('throw-arc').patches
  expect(routine.offset + routine.bytes.length - 1).toBe(ARC_ROUTINE_END) // bank 6 $CF17-$CF94
  const others = [...rest, ...FIXES.filter((f) => f.id !== 'throw-arc').flatMap((f) => f.patches)]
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
