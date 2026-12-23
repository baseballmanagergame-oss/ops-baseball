import { test, expect } from 'vitest'
import { createRng } from '../../src/game/rng.js'
import { DEFAULT_TUNING } from '../../src/game/tuning.js'
import { BTN } from '../../src/game/controller.js'
import { RELEASE_Y } from '../../src/game/pitch.js'
import { createAtBat, stepAtBat, CONTACT_PLANE, perfectSwingFrame } from '../../src/game/atbat.js'

const t = { ...DEFAULT_TUNING }
const hitter = (name = 'Hitter', o = {}) => ({ name, bats: 'R', avg: 0.3, hr: 10, r: { contact: 99, power: 99, speed: 50, steal: 50, bunt: 99, arm: 50, range: 50, fielding: 50 }, ...o })
const pitcher = { name: 'Pitcher', throws: 'R', era: 3, r: { velocity: 50, curve: 99, control: 99, stamina: 50 } }
const setup = () => ({ s: createAtBat({ lineup: [hitter('A'), hitter('B')], pitcher }), rng: createRng(1) })
const events = []

function pitchOnce(s, rng, { kind = 'normal', curve = 0, bat = () => 0 } = {}) {
  stepAtBat(s, bat(s), BTN.a, rng, t); events.push(...s.events)
  const hold = kind === 'fast' ? BTN.down : kind === 'change' ? BTN.up : 0
  while (s.phase === 'windup') { stepAtBat(s, bat(s), hold, rng, t); events.push(...s.events) }
  const dir = curve > 0 ? BTN.right : curve < 0 ? BTN.left : 0
  while (s.phase === 'flight') { stepAtBat(s, bat(s), dir, rng, t); events.push(...s.events) }
  while (s.phase === 'inplay') { stepAtBat(s, 0, 0, rng, t); events.push(...s.events) }
}
function finishResult(s, rng) { while (s.phase === 'result') stepAtBat(s, 0, 0, rng, t) }
const perfectSwing = (s) => {
  if (s.phase !== 'flight' || !s.pitch) return 0
  const crossAt = Math.ceil(s.pitch.total * (1 - (CONTACT_PLANE + s.by) / RELEASE_Y))
  return s.pitch.frame >= crossAt - t.swingContactFrame ? BTN.a : 0   // press and hold A so the bat reaches the plate as the ball does
}

test('starts at 0-0 in the set position', () => {
  const { s } = setup(); expect(s.phase).toBe('set'); expect(s.count).toEqual({ balls: 0, strikes: 0, outs: 0 })
})
test('down the middle with no swing is a called strike; up at release is a fastball', () => {
  const { s, rng } = setup(); events.length = 0
  pitchOnce(s, rng, { kind: 'fast' })
  expect(s.pitch.kind).toBe('fast'); expect(s.result).toBe('STRIKE'); expect(s.count.strikes).toBe(1)
  expect(events.map((e) => e.type)).toEqual(expect.arrayContaining(['release', 'catch', 'call']))
})
test('curving hard all the way is a ball; four balls is a walk', () => {
  const { s, rng } = setup()
  for (let i = 0; i < 3; i++) { pitchOnce(s, rng, { curve: 1 }); expect(s.result).toBe('BALL'); finishResult(s, rng) }
  pitchOnce(s, rng, { curve: 1 }); expect(s.result).toBe('WALK'); finishResult(s, rng)
  expect(s.batter.name).toBe('B'); expect(s.count.balls).toBe(0); expect(s.log[0]).toEqual({ batter: 'A', result: 'WALK' })
})
test('three strikes is a strikeout and an out', () => {
  const { s, rng } = setup()
  for (let i = 0; i < 2; i++) { pitchOnce(s, rng); finishResult(s, rng) }
  pitchOnce(s, rng); expect(s.result).toBe('STRIKE OUT'); expect(s.count.outs).toBe(1)
})
test('a well-timed swing puts the ball in play with solid contact', () => {
  const { s, rng } = setup(); events.length = 0
  pitchOnce(s, rng, { bat: perfectSwing })
  expect(s.hit).not.toBeNull(); expect(s.hit.quality).toBeGreaterThan(0.9); expect(s.hit.ev).toBeGreaterThan(100)
  expect(events.some((e) => e.type === 'contact')).toBe(true)
})
test('swing and miss on a ball is still a strike', () => {
  const { s, rng } = setup()
  const early = (st) => (st.phase === 'windup' || st.phase === 'flight' ? BTN.a : 0)   // full swing, far too early
  pitchOnce(s, rng, { curve: 1, bat: early })
  expect(s.result).toBe('SWING STRIKE'); expect(s.count.strikes).toBe(1)
})
test('two-strike foul keeps the count; two-strike foul bunt is a strikeout', () => {
  const { s, rng } = setup()
  s.count.strikes = 2; s.bx = 0.86          // off the end of the bat: foul
  const box = t.batterBoxHalfWidth; t.batterBoxHalfWidth = 1.5   // default box (0.6) would clamp bx back inside reach
  try { pitchOnce(s, rng, { bat: perfectSwing }) } finally { t.batterBoxHalfWidth = box }
  expect(s.result).toBe('FOUL'); expect(s.count.strikes).toBe(2); finishResult(s, rng)
  s.hit = null
  // force a foul bunt via the end-of-play rule
  s.count.strikes = 2; s.phase = 'inplay'; s.hit = { foul: true, bunt: true }; s.ball = { done: true, frame: 1 }
  stepAtBat(s, 0, 0, rng, t)
  expect(s.result).toBe('STRIKE OUT'); expect(s.count.outs).toBe(1)
})
test('a late swing let go before the commit frame is a check swing, not a strike', () => {
  const { s, rng } = setup()
  let n = 0
  const check = (st) => (st.phase === 'flight' && st.pitch.frame >= perfectSwingFrame(st, t) && n++ < 2 ? BTN.a : 0)
  pitchOnce(s, rng, { curve: 1, bat: check })
  expect(s.swing.f).toBeLessThan(t.swingCommitFrame); expect(s.swing.held).toBe(false)
  expect(s.result).toBe('BALL'); expect(s.count.strikes).toBe(0)
})
test('a tap just before the ball gets close is held and timed; a tap well before is an early swing', () => {
  const { s, rng } = setup()
  stepAtBat(s, 0, BTN.a, rng, t)                                   // windup starts
  stepAtBat(s, BTN.a, 0, rng, t)                                   // tap during the windup: swings at once
  expect(s.swing).not.toBeNull(); expect(s.queued).toBe(false)
  const b = setup(); const s2 = b.s, rng2 = b.rng
  stepAtBat(s2, 0, BTN.a, rng2, t)
  while (s2.phase === 'windup') stepAtBat(s2, 0, 0, rng2, t)
  const gate = perfectSwingFrame(s2, t) - t.swingQueueEarly
  while (s2.pitch.frame < gate - 2) stepAtBat(s2, 0, 0, rng2, t)
  stepAtBat(s2, BTN.a, 0, rng2, t)                                 // tap 2 frames before the gate
  expect(s2.swing).toBeNull(); expect(s2.queued).toBe(true)
  let startedAt = null
  while (s2.phase === 'flight') { const f = s2.pitch.frame; stepAtBat(s2, 0, 0, rng2, t); if (s2.swing && startedAt === null) startedAt = f }
  expect(startedAt).toBe(gate)
  expect(s2.hit).not.toBeNull()
})
test('once past the commit frame the swing finishes even if A is let go', () => {
  const { s, rng } = setup()
  stepAtBat(s, 0, BTN.a, rng, t)
  while (s.phase === 'windup') stepAtBat(s, 0, 0, rng, t)
  while (s.pitch.frame < perfectSwingFrame(s, t)) stepAtBat(s, 0, 0, rng, t)
  for (let i = 0; i < t.swingCommitFrame; i++) stepAtBat(s, BTN.a, 0, rng, t)
  for (let i = 0; i < 20; i++) stepAtBat(s, 0, 0, rng, t)
  expect(s.swing.held).toBe(true); expect(s.swing.f).toBeGreaterThanOrEqual(t.swingContactFrame)   // the bat came through
})
test('outs reset after three in practice', () => {
  const { s, rng } = setup()
  for (let k = 0; k < 3; k++) { for (let i = 0; i < 3; i++) { pitchOnce(s, rng); finishResult(s, rng) } }
  expect(s.count.outs).toBe(0); expect(s.log).toHaveLength(3)
})
