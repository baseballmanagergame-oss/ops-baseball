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
