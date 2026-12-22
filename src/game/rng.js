// Seeded random numbers (mulberry32). All randomness in the simulation comes from here.
export function createRng(seed) {
  let s = seed >>> 0
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    range: (lo, hi) => lo + (hi - lo) * next(),
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    chance: (p) => next() < p,
    // Bell-curve value with mean 0, sd 1, from 4 uniforms (Irwin-Hall): plain arithmetic, so identical on every device.
    normal: () => (next() + next() + next() + next() - 2) * 1.7320508075688772,
    get state() { return s },
    set state(v) { s = v >>> 0 },
  }
}
