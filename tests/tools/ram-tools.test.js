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

test('unrzip decompresses RetroArch RZIP chunks and passes raw states through', async () => {
  const { deflateSync } = await import('node:zlib')
  const { unrzip } = await import('../../tools/ram-tools.js')
  const raw = new Uint8Array(300).map((_, i) => (i * 7) & 0xff)
  const parts = [raw.subarray(0, 200), raw.subarray(200)].map((p) => deflateSync(p))
  const head = new Uint8Array(20)
  head.set([0x23, 0x52, 0x5a, 0x49, 0x50, 0x76, 0x01, 0x23])
  const dv = new DataView(head.buffer)
  dv.setUint32(8, 200, true)
  dv.setBigUint64(12, 300n, true)
  const chunks = parts.flatMap((p) => { const l = new Uint8Array(4); new DataView(l.buffer).setUint32(0, p.length, true); return [l, p] })
  const file = new Uint8Array(await new Blob([head, ...chunks]).arrayBuffer())
  expect([...(await unrzip(file))]).toEqual([...raw])
  const plain = Uint8Array.from([1, 2, 3])
  expect(await unrzip(plain)).toBe(plain)
})
