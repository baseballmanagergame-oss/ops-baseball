// Prototype computer opponent. It returns controller bitmasks exactly like a human, so replays stay deterministic.
// The Easy/Normal/Hard levels come in plan 3.
import { BTN } from './controller.js'
import { inZone, RELEASE_Y } from './pitch.js'
import { CONTACT_PLANE } from './atbat.js'
import { BATTER_DIST } from './bat.js'

export const createCpuPitcher = () => ({ wait: null, target: 0, kind: 'normal', curve: 0, curveFrames: 0 })

export function cpuPitcher(s, rng, t, m) {
  if (s.phase === 'set') {
    if (m.wait === null) {
      m.wait = s.frame + rng.int(45, 100)   // time for the batter to set up in the box
      m.target = rng.range(-1, 1) * t.pitcherMoveFeet * 0.6
      const k = rng.next(); m.kind = k < 0.45 ? 'fast' : k < 0.8 ? 'normal' : 'change'
      const c = rng.next(); m.curve = c < 0.5 ? 0 : c < 0.75 ? -1 : 1
      // About 1 pitch in 3 is a waste pitch curved off the plate the whole way, so batters can draw walks.
      if (rng.chance(0.33)) { m.curve = rng.chance(0.5) ? 1 : -1; m.curveFrames = 999 } else m.curveFrames = rng.int(5, 25)
      // Sinkerballers sometimes bury one in the dirt, mostly with two strikes, hoping for a chase.
      const sinker = (s.pitcher.r.sink ?? 50) >= t.dropMinSink
      m.drop = sinker && rng.chance(s.count.strikes === 2 ? 0.35 : 0.1)
    }
    if (s.frame >= m.wait) return BTN.a
    if (s.releaseX < m.target - t.pitcherMoveSpeed) return BTN.right
    if (s.releaseX > m.target + t.pitcherMoveSpeed) return BTN.left
    return 0
  }
  if (s.phase === 'windup') return m.kind === 'fast' ? BTN.down : m.kind === 'change' ? BTN.up : 0
  if (s.phase === 'flight') {
    m.wait = null
    let mask = m.curve && s.pitch.frame < m.curveFrames ? (m.curve > 0 ? BTN.right : BTN.left) : 0
    if (m.drop && s.pitch.frame > s.pitch.total * 0.3) mask |= BTN.up
    return mask
  }
  m.wait = null
  return 0
}

export const createCpuBatter = () => ({ plan: null })

export function cpuBatter(s, rng, t, m, skill = { timingSd: 1.8, chase: 0.25, take: 0.12 }) {
  if (s.phase !== 'flight' || !s.pitch) { m.plan = null; return 0 }
  if (!m.plan) {
    const p = s.pitch
    const crossAt = Math.ceil(p.total * (1 - (CONTACT_PLANE + s.by) / RELEASE_Y))
    const swing = inZone(p.targetX, p.targetZ) ? !rng.chance(skill.take) : rng.chance(skill.chase)
    const err = Math.abs(Math.round(rng.normal() * skill.timingSd))   // early presses are forgiven, so CPU misses come late
    m.plan = { swing, pressAt: crossAt - t.swingContactFrame + err, wantBx: p.targetX - s.side * (BATTER_DIST - t.sweetSpotX) }
  }
  let mask = 0
  if (s.bx < m.plan.wantBx - t.batterMoveSpeed) mask |= BTN.right
  else if (s.bx > m.plan.wantBx + t.batterMoveSpeed) mask |= BTN.left
  if (m.plan.swing && s.pitch.frame >= m.plan.pressAt) mask |= BTN.a   // hold A through the swing
  return mask
}
