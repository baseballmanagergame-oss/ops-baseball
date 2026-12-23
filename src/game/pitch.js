// Field coordinates in feet: origin at the middle of home plate, +y toward the pitcher, +x toward first base, z up.
import { clamp, lerp } from './fmath.js'

export const RELEASE_Y = 55
export const RELEASE_Z = 5.5
export const ZONE = Object.freeze({ halfWidth: 0.83, bottom: 1.5, top: 3.5 })

export function pitchFrames(velocity, kind, t) {
  const fast = lerp(t.pitchFramesFastMin, t.pitchFramesFastMax, velocity / 99)
  const f = kind === 'fast' ? 1 : kind === 'change' ? t.pitchChangeFactor : t.pitchNormalFactor
  return Math.max(1, Math.round(fast * f))
}

export function createPitch({ releaseX, kind, ratings, rng, tuning: t }) {
  const wander = t.wanderFeet * (1 - ratings.control / 99)
  return {
    kind, frame: 0, total: pitchFrames(ratings.velocity, kind, t),
    startX: releaseX,
    targetX: releaseX * 0.35 + rng.normal() * wander,   // stepping across the rubber shifts the pitch a little
    targetZ: 2.5 + rng.normal() * wander,
    x: releaseX, y: RELEASE_Y, z: RELEASE_Z, drift: 0, curveX: 0, sinkV: 0, sinkZ: 0, inDirt: false,
  }
}

// How strongly this pitcher can drop the ball (0..1). Only real sinkerballers get much.
export const dropPower = (ratings, t) => clamp(((ratings.sink ?? 50) - t.dropMinSink) / (99 - t.dropMinSink), 0, 1) * 0.85 + ((ratings.sink ?? 50) >= t.dropMinSink ? 0.15 : 0.05)

// One frame of flight. curveDir: -1 (left), 0, +1 (right) from the pitcher's controller; drop: up held, the ball
// sinks (into the dirt for the best sinkerballers). Returns true on arrival.
export function stepPitch(p, curveDir, ratings, t, drop = false) {
  p.frame++
  const prog = p.frame >= p.total ? 1 : p.frame / p.total
  const top = t.curveMaxSpeed * (0.35 + 0.65 * (ratings.curve / 99))   // steady sideways drift; better curve = faster drift
  p.drift = clamp(p.drift + curveDir * t.curveAccel, -top, top)
  p.curveX += p.drift
  p.x = lerp(p.startX, p.targetX, prog) + p.curveX
  p.y = prog === 1 ? 0 : lerp(RELEASE_Y, 0, prog)
  if (drop) p.sinkV += t.dropAccel * dropPower(ratings, t)
  p.sinkZ += p.sinkV
  p.z = lerp(RELEASE_Z, p.targetZ, prog) + 2.4 * prog * (1 - prog) - p.sinkZ
  if (p.z < 0.15) { p.z = 0.15; p.inDirt = true }                         // in the dirt: bounces along to the catcher
  return prog === 1
}

export const inZone = (x, z) => Math.abs(x) <= ZONE.halfWidth && z >= ZONE.bottom && z <= ZONE.top
