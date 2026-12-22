import { test, expect } from 'vitest'
import { TUNING_SCHEMA, DEFAULT_TUNING, loadTuning, saveTuning, resetTuning } from '../../src/game/tuning.js'

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) } }

test('schema keys unique and defaults in range', () => {
  const keys = TUNING_SCHEMA.map((r) => r[0])
  expect(new Set(keys).size).toBe(keys.length)
  for (const [key, , min, max, , def] of TUNING_SCHEMA) { expect(def, key).toBeGreaterThanOrEqual(min); expect(def, key).toBeLessThanOrEqual(max) }
})
test('load merges saved values, ignores junk and unknown keys', () => {
  const s = mem()
  expect(loadTuning(s)).toEqual(DEFAULT_TUNING)
  s.setItem('ops-tuning-v5', JSON.stringify({ windupFrames: 50, bogus: 1 }))
  const t = loadTuning(s)
  expect(t.windupFrames).toBe(50); expect(t.bogus).toBeUndefined()
  s.setItem('ops-tuning-v5', '{nope'); expect(loadTuning(s)).toEqual(DEFAULT_TUNING)
})
test('save and reset round-trip', () => {
  const s = mem(); const t = loadTuning(s); t.swingFrames = 20; saveTuning(t, s)
  expect(loadTuning(s).swingFrames).toBe(20)
  expect(resetTuning(s)).toEqual(DEFAULT_TUNING); expect(loadTuning(s)).toEqual(DEFAULT_TUNING)
})
