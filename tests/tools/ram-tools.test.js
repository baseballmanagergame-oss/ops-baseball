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
