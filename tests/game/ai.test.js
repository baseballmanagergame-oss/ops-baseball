import { test, expect } from 'vitest'
import { createRng } from '../../src/game/rng.js'
import { DEFAULT_TUNING } from '../../src/game/tuning.js'
import { createAtBat, stepAtBat } from '../../src/game/atbat.js'
import { createCpuPitcher, cpuPitcher, createCpuBatter, cpuBatter } from '../../src/game/ai.js'

const t = { ...DEFAULT_TUNING }
const avg = { contact: 50, power: 50, speed: 50, steal: 50, bunt: 50, arm: 50, range: 50, fielding: 50 }
function simulate(seed, pas) {
  const rng = createRng(seed)
  const lineup = Array.from({ length: 9 }, (_, i) => ({ name: 'H' + i, bats: i % 3 === 0 ? 'L' : 'R', r: avg }))
  const s = createAtBat({ lineup, pitcher: { name: 'P', throws: 'R', r: { velocity: 50, curve: 50, control: 50, stamina: 50 } } })
  const mp = createCpuPitcher(), mb = createCpuBatter()
  let guard = 0
  while (s.log.length < pas && guard++ < 3_000_000) {
    const b = cpuBatter(s, rng, t, mb)
    const p = cpuPitcher(s, rng, t, mp)
    stepAtBat(s, b, p, rng, t)
  }
  return s.log
}

test('computer vs computer produces believable variety', () => {
  const log = simulate(7, 300)
  expect(log).toHaveLength(300)
  const n = (r) => log.filter((x) => x.result === r).length
  const hits = n('SINGLE') + n('DOUBLE') + n('HOME RUN')
  const ab = 300 - n('WALK')
  expect(new Set(log.map((x) => x.result)).size).toBeGreaterThanOrEqual(3)
  expect(hits / ab).toBeGreaterThan(0.1); expect(hits / ab).toBeLessThan(0.6)
  expect(n('STRIKE OUT') / 300).toBeLessThan(0.5)
  expect(n('WALK') / 300).toBeLessThan(0.35)
})
test('same seed replays identically; different seed differs', () => {
  expect(simulate(5, 120)).toEqual(simulate(5, 120))
  expect(simulate(5, 120)).not.toEqual(simulate(6, 120))
})
