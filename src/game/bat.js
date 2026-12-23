import { clamp, lerp } from './fmath.js'

export const BATTER_DIST = 3 // ft from the plate's centre line to where the batter stands

// -1: stands on the third-base side (bats right). +1: first-base side (bats left). Switch hitters bat opposite the pitcher.
export function batterSide(bats, pitcherThrows) {
  if (bats === 'L') return 1
  if (bats === 'S') return pitcherThrows === 'L' ? -1 : 1
  return -1
}
export const sweetSpotX = (side, bx, t) => side * BATTER_DIST + bx - side * t.sweetSpotX

// timingErr = (frame the bat reaches the hitting point) - (frame the ball reaches it). Negative = early.
export function resolveSwing({ ballX, ballZ, timingErr, side, bx, contact, power, t, rng }) {
  const win = lerp(t.timingWindowMin, t.timingWindowMax, contact / 99)
  if (Math.abs(timingErr) > win) return null
  const off = Math.abs(ballX - sweetSpotX(side, bx, t))
  if (off > t.reachHalfWidth || ballZ < 0.8 || ballZ > 4.3) return null
  const q = clamp((1 - off / t.reachHalfWidth) * (1 - (0.5 * Math.abs(timingErr)) / Math.max(win, 0.5)), 0, 1)
  // Squared-up contact varies a little from swing to swing, so average hitters sometimes run into one.
  const ev = lerp(t.exitVeloMin, t.exitVeloMax, power / 99) * (0.55 + 0.45 * q) * (1 + rng.normal() * t.exitVeloNoise * q)
  const spray = clamp(-side * timingErr * t.sprayPerFrame + rng.normal() * 4, -85, 85)   // degrees; negative = left field
  const launch = t.launchBase + (ballZ - t.swingPlaneZ) * t.launchPerFoot + rng.normal() * t.launchNoise * (2 - q)
  return { ev, launch, spray, quality: q, foul: Math.abs(spray) > 45 || q < 0.12, bunt: false }
}

export function resolveBunt({ ballX, ballZ, side, bx, bunt, t, rng }) {
  const off = Math.abs(ballX - sweetSpotX(side, bx, t))
  if (off > t.reachHalfWidth * 1.2 || ballZ < 1 || ballZ > 4) return null
  const skill = bunt / 99
  const spray = clamp(rng.normal() * 18, -60, 60)
  return {
    ev: lerp(t.buntVeloMax, t.buntVeloMin, skill), launch: -12 + rng.normal() * 4, spray, quality: skill,
    foul: Math.abs(spray) > 45 || rng.chance(0.25 * (1 - skill)), bunt: true,
  }
}
