// Batted-ball flight in feet per frame. Placeholder results stand in for fielding until plan 2.
import { dsin, dcos, len2 } from './fmath.js'

const FT_PER_FRAME_PER_MPH = 5280 / 3600 / 60
const FENCE_HEIGHT = 10

export const fenceAt = (spray, t) => t.fenceCenter + (t.fenceLine - t.fenceCenter) * (Math.min(Math.abs(spray), 45) / 45)

export function launchBall(hit, t) {
  const v = hit.ev * FT_PER_FRAME_PER_MPH
  const vh = v * dcos(hit.launch)
  return { x: 0, y: 1.5, z: 3, vx: vh * dsin(hit.spray), vy: vh * dcos(hit.spray), vz: v * dsin(hit.launch),
    frame: 0, fence: fenceAt(hit.spray, t), landed: null, homer: false, wall: false, done: false }
}

export function stepBall(b, t) {
  const g = t.gravity / 3600
  const keep = 1 - t.drag
  b.frame++
  b.vx *= keep; b.vy *= keep; b.vz = b.vz * keep - g
  b.x += b.vx; b.y += b.vy; b.z += b.vz
  if (!b.landed && !b.wall && len2(b.x, b.y) >= b.fence) {
    if (b.z > FENCE_HEIGHT) { b.homer = true; b.done = true; return }
    b.wall = true; b.vx *= -0.3; b.vy *= -0.3
  }
  if (b.z <= 0) {
    b.z = 0
    if (!b.landed) b.landed = { x: b.x, y: b.y, frame: b.frame, dist: len2(b.x, b.y) }
    if (b.vz < -0.05) { b.vz = -b.vz * 0.4; b.vx *= 0.75; b.vy *= 0.75 } else { b.vz = 0; b.vx *= 0.96; b.vy *= 0.96 }
    if (len2(b.vx, b.vy) < 0.05) b.done = true
  }
  if (b.frame >= 600) b.done = true
}

export function placeholderResult(hit, b, rng) {
  if (hit.foul) return 'FOUL'
  if (b.homer) return 'HOME RUN'
  if (b.wall) return 'DOUBLE'
  const d = b.landed ? b.landed.dist : 0
  if (hit.launch > 50) return 'POP OUT'
  if (hit.launch < 10) return rng.chance(hit.ev > 95 ? 0.45 : hit.ev > 80 ? 0.28 : 0.15) ? 'SINGLE' : 'GROUND OUT'
  if (d > 300) return rng.chance(0.35) ? 'DOUBLE' : 'FLY OUT'
  if (d > 150) return rng.chance(hit.launch < 25 ? 0.6 : 0.3) ? 'SINGLE' : hit.launch < 25 ? 'LINE OUT' : 'FLY OUT'
  return rng.chance(0.5) ? 'SINGLE' : 'LINE OUT'
}
