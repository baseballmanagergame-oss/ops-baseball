import { test, expect } from 'vitest'
import { TUNING_SCHEMA, DEFAULT_TUNING } from '../../src/game/tuning.js'
import { mountTunePanel } from '../../src/game/tune-panel.js'

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k), m } }

test('one slider per schema entry; input updates and saves; reset restores', () => {
  const root = document.createElement('div'); const storage = mem(); const tuning = { ...DEFAULT_TUNING }
  mountTunePanel(root, tuning, { storage })
  const sliders = root.querySelectorAll('input[type=range]')
  expect(sliders).toHaveLength(TUNING_SCHEMA.length)
  const s = root.querySelector('input[data-key=windupFrames]')
  s.value = '50'; s.dispatchEvent(new Event('input'))
  expect(tuning.windupFrames).toBe(50)
  expect(JSON.parse(storage.m.get('ops-tuning-v1')).windupFrames).toBe(50)
  root.querySelector('button[data-reset]').click()
  expect(tuning.windupFrames).toBe(DEFAULT_TUNING.windupFrames)
  expect(s.value).toBe(String(DEFAULT_TUNING.windupFrames))
})
