import { test, expect } from 'vitest'
import { createRng } from '../../src/game/rng.js'
import { DEFAULT_TUNING } from '../../src/game/tuning.js'
import { pitchFrames, createPitch, stepPitch, inZone } from '../../src/game/pitch.js'

const t = { ...DEFAULT_TUNING }
const ace = { velocity: 99, curve: 99, control: 99, stamina: 50 }
const scrub = { velocity: 1, curve: 1, control: 1, stamina: 50 }

test('faster arm and fastball reach the plate sooner', () => {
  expect(pitchFrames(99, 'fast', t)).toBeLessThan(pitchFrames(1, 'fast', t))
  expect(pitchFrames(50, 'fast', t)).toBeLessThan(pitchFrames(50, 'normal', t))
  expect(pitchFrames(50, 'normal', t)).toBeLessThan(pitchFrames(50, 'change', t))
})
test('a pitch arrives in exactly total frames', () => {
  const p = createPitch({ releaseX: 0, kind: 'fast', ratings: ace, rng: createRng(1), tuning: t })
  let n = 1; while (!stepPitch(p, 0, ace, t)) n++
  expect(n).toBe(p.total); expect(p.y).toBe(0)
})
test('holding right curves toward first base, more with a better curve', () => {
  const run = (r) => { const p = createPitch({ releaseX: 0, kind: 'normal', ratings: r, rng: createRng(3), tuning: t }); while (!stepPitch(p, 1, r, t)); return p.x - p.targetX }
  expect(run(ace)).toBeGreaterThan(0.3)
  expect(run(ace)).toBeGreaterThan(run({ ...ace, curve: 1 }))
})
test('perfect control hits the target; poor control wanders', () => {
  const spread = (r) => { const rng = createRng(11); let s = 0; for (let i = 0; i < 300; i++) { const p = createPitch({ releaseX: 0, kind: 'fast', ratings: r, rng, tuning: t }); s += Math.abs(p.targetX) + Math.abs(p.targetZ - 2.5) } return s }
  expect(spread(ace)).toBe(0)
  expect(spread(scrub)).toBeGreaterThan(30)
})
test('strike zone', () => {
  expect(inZone(0, 2.5)).toBe(true); expect(inZone(0.9, 2.5)).toBe(false); expect(inZone(0, 1.2)).toBe(false); expect(inZone(0, 3.7)).toBe(false)
})

test('drop pitch: a sinkerballer holding up buries it in the dirt; a non-sinkerballer barely drops it', () => {
  const run = (sink, drop) => {
    const r = { ...ace, sink }, p = createPitch({ releaseX: 0, kind: 'normal', ratings: r, rng: createRng(3), tuning: t })
    while (!stepPitch(p, 0, r, t, drop));
    return p
  }
  const flat = run(90, false), sinker = run(90, true), weak = run(30, true)
  expect(sinker.inDirt).toBe(true)
  expect(inZone(sinker.x, sinker.z)).toBe(false)
  expect(flat.z - weak.z).toBeLessThan(1)        // a pitcher without sink can't do much with it
  expect(flat.z - sinker.z).toBeGreaterThan(1.5)
})
