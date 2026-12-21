import { test, expect } from 'vitest'
import { applyPatches } from '../src/rom-patcher.js'

test('no patches returns an equal copy, not the same array', () => {
  const rom = new Uint8Array([1, 2, 3])
  const out = applyPatches(rom)
  expect(out).toEqual(rom)
  expect(out).not.toBe(rom)
})

test('applies byte patches at file offsets without touching the input', () => {
  const rom = new Uint8Array(8)
  const out = applyPatches(rom, [{ offset: 2, bytes: [9, 9] }, { offset: 7, bytes: [5] }])
  expect([...out]).toEqual([0, 0, 9, 9, 0, 0, 0, 5])
  expect([...rom]).toEqual([0, 0, 0, 0, 0, 0, 0, 0])
})

test('rejects out-of-range patches', () => {
  expect(() => applyPatches(new Uint8Array(4), [{ offset: 3, bytes: [1, 2] }])).toThrow(RangeError)
})
