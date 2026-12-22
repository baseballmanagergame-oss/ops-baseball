import { test, expect } from 'vitest'
import { createRng } from '../../src/game/rng.js'

test('same seed, same sequence', () => {
  const a = createRng(42), b = createRng(42)
  for (let i = 0; i < 100; i++) expect(a.next()).toBe(b.next())
})
test('different seeds differ', () => { expect(createRng(1).next()).not.toBe(createRng(2).next()) })
test('values in [0,1) and int is inclusive', () => {
  const r = createRng(7); const seen = new Set()
  for (let i = 0; i < 2000; i++) {
    const v = r.next(); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1)
    seen.add(r.int(1, 3))
  }
  expect([...seen].sort()).toEqual([1, 2, 3])
})
test('normal has mean ~0 and sd ~1', () => {
  const r = createRng(9); let s = 0, s2 = 0; const n = 20000
  for (let i = 0; i < n; i++) { const v = r.normal(); s += v; s2 += v * v }
  expect(Math.abs(s / n)).toBeLessThan(0.05)
  expect(Math.abs(Math.sqrt(s2 / n) - 1)).toBeLessThan(0.05)
})
test('state can be saved and restored', () => {
  const r = createRng(5); r.next(); const saved = r.state; const x = r.next()
  r.state = saved; expect(r.next()).toBe(x)
})
