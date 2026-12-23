import { test, expect } from 'vitest'
import { createRng } from '../../src/game/rng.js'
import { DEFAULT_TUNING } from '../../src/game/tuning.js'
import { resolveSwing, resolveBunt, batterSide, sweetSpotX } from '../../src/game/bat.js'

const t = { ...DEFAULT_TUNING }
const base = (o = {}) => ({ ballX: 0, ballZ: t.swingPlaneZ, timingErr: 0, side: -1, bx: 0, contact: 99, power: 99, t, rng: createRng(1), ...o })

test('sweet spot sits over the plate by default for both sides', () => {
  expect(sweetSpotX(-1, 0, t)).toBe(0); expect(sweetSpotX(1, 0, t)).toBe(0)
})
test('perfect swing: solid contact at max exit speed', () => {
  const h = resolveSwing(base())
  expect(h.quality).toBeCloseTo(1, 5); expect(Math.abs(h.ev - t.exitVeloMax)).toBeLessThan(t.exitVeloMax * t.exitVeloNoise * 4)   // max speed, give or take the swing-to-swing variation; expect(h.foul).toBe(false); expect(h.bunt).toBe(false)
})
test('timing outside the window or ball out of reach misses', () => {
  expect(resolveSwing(base({ timingErr: 99 }))).toBeNull()
  expect(resolveSwing(base({ ballX: 5 }))).toBeNull()
  expect(resolveSwing(base({ ballZ: 0.5 }))).toBeNull()
})
test('worse contact rating means a smaller timing window', () => {
  const err = (t.timingWindowMin + t.timingWindowMax) / 2
  expect(resolveSwing(base({ timingErr: err, contact: 99 }))).not.toBeNull()
  expect(resolveSwing(base({ timingErr: err, contact: 1 }))).toBeNull()
})
test('early pulls, late goes the other way; lefties mirror', () => {
  expect(resolveSwing(base({ timingErr: -4, rng: createRng(2) })).spray).toBeLessThan(-10)
  expect(resolveSwing(base({ timingErr: 4, rng: createRng(2) })).spray).toBeGreaterThan(10)
  expect(resolveSwing(base({ timingErr: -4, side: 1, rng: createRng(2) })).spray).toBeGreaterThan(10)
})
test('low pitch launches lower than high pitch', () => {
  const low = resolveSwing(base({ ballZ: 1.6, rng: createRng(4) }))
  const high = resolveSwing(base({ ballZ: 3.6, rng: createRng(4) }))
  expect(low.launch).toBeLessThan(high.launch)
})
test('off the end of the bat is foul', () => { expect(resolveSwing(base({ ballX: t.reachHalfWidth * 0.95 })).foul).toBe(true) })
test('bunts are slow; good bunters deaden it more', () => {
  const good = resolveBunt({ ballX: 0, ballZ: 2.5, side: -1, bx: 0, bunt: 99, t, rng: createRng(1) })
  const bad = resolveBunt({ ballX: 0, ballZ: 2.5, side: -1, bx: 0, bunt: 1, t, rng: createRng(1) })
  expect(good.bunt).toBe(true); expect(good.ev).toBeLessThan(bad.ev); expect(bad.ev).toBeLessThanOrEqual(t.buntVeloMax)
  expect(resolveBunt({ ballX: 4, ballZ: 2.5, side: -1, bx: 0, bunt: 99, t, rng: createRng(1) })).toBeNull()
})
test('batter side: righty -1, lefty +1, switch hitter opposite the pitcher', () => {
  expect(batterSide('R', 'R')).toBe(-1); expect(batterSide('L', 'R')).toBe(1)
  expect(batterSide('S', 'R')).toBe(1); expect(batterSide('S', 'L')).toBe(-1)
})
