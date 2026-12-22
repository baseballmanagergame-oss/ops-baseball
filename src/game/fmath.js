// Deterministic math for the simulation. It uses only + - * / and Math.sqrt (exact under IEEE 754),
// so every device computes bit-identical results. Never use the built-in trig, log, exp, pow or hypot functions in the simulation.
const PI = 3.141592653589793
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)
export const lerp = (a, b, t) => a + (b - a) * t
export function dsin(deg) {
  let x = ((deg % 360) * PI) / 180
  if (x > PI) x -= 2 * PI
  if (x < -PI) x += 2 * PI
  const x2 = x * x
  let term = x, sum = x
  for (let n = 1; n <= 8; n++) { term = (-term * x2) / (2 * n * (2 * n + 1)); sum += term }
  return sum
}
export const dcos = (deg) => dsin(deg + 90)
export const len2 = (x, y) => Math.sqrt(x * x + y * y)
export const len3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z)
