import { test, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { dsin, dcos, clamp, lerp, len2, len3 } from '../../src/game/fmath.js'

test('dsin/dcos match Math within 1e-6', () => {
  for (let d = -720; d <= 720; d += 7.5) {
    expect(Math.abs(dsin(d) - Math.sin((d * Math.PI) / 180))).toBeLessThan(1e-6)
    expect(Math.abs(dcos(d) - Math.cos((d * Math.PI) / 180))).toBeLessThan(1e-6)
  }
})
test('clamp, lerp, len2, len3', () => {
  expect(clamp(5, 0, 3)).toBe(3); expect(clamp(-1, 0, 3)).toBe(0); expect(clamp(2, 0, 3)).toBe(2)
  expect(lerp(10, 20, 0.25)).toBe(12.5)
  expect(len2(3, 4)).toBe(5); expect(len3(2, 3, 6)).toBe(7)
})
test('simulation files avoid non-deterministic functions', () => {
  const skip = ['loop.js', 'ratings.js', 'main.js', 'audio.js', 'tune-panel.js', 'teams.js']
  const files = readdirSync('src/game').filter((f) => f.endsWith('.js') && !skip.includes(f))
  expect(files.length).toBeGreaterThan(0)
  for (const f of files) {
    const src = readFileSync(`src/game/${f}`, 'utf8')
    expect(src, f).not.toMatch(/Math\.(sin|cos|tan|atan2?|log\d*|exp|pow|hypot|random|cbrt)\b|Date\.now|performance\.now/)
  }
})
