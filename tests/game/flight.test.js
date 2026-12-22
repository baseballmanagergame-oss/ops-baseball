import { test, expect } from 'vitest'
import { createRng } from '../../src/game/rng.js'
import { DEFAULT_TUNING } from '../../src/game/tuning.js'
import { launchBall, stepBall, fenceAt, placeholderResult } from '../../src/game/flight.js'

const t = { ...DEFAULT_TUNING }
const fly = (ev, launch, spray = 0) => { const hit = { ev, launch, spray, quality: 1, foul: false, bunt: false }; const b = launchBall(hit, t); while (!b.done) stepBall(b, t); return { hit, b } }

test('fence is deepest in center', () => {
  expect(fenceAt(0, t)).toBe(t.fenceCenter); expect(fenceAt(45, t)).toBe(t.fenceLine); expect(fenceAt(-45, t)).toBe(t.fenceLine)
})
test('120 mph at 30 degrees is a home run', () => { expect(fly(120, 30).b.homer).toBe(true) })
test('100 mph at 30 degrees carries past 300 ft but stays in the park', () => {
  const { b } = fly(100, 30); expect(b.homer).toBe(false); expect(b.landed.dist).toBeGreaterThan(300)
})
test('grounder lands quickly', () => { expect(fly(90, -5).b.landed.frame).toBeLessThan(20) })
test('placeholder results', () => {
  const rng = createRng(1)
  const foul = { hit: { ev: 90, launch: 20, spray: 60, foul: true }, b: { landed: { dist: 100 } } }
  expect(placeholderResult(foul.hit, foul.b, rng)).toBe('FOUL')
  const hr = fly(120, 30); expect(placeholderResult(hr.hit, hr.b, rng)).toBe('HOME RUN')
  const gb = fly(70, -5); expect(['SINGLE', 'GROUND OUT']).toContain(placeholderResult(gb.hit, gb.b, rng))
  const pop = fly(80, 60); expect(placeholderResult(pop.hit, pop.b, rng)).toBe('POP OUT')
})
