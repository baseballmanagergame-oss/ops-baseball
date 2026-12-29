// Pure helpers for local R.B.I. research (used by tools/feel-measure.html and tests). Nothing here ships.

// The RAM-finding helpers now live in the app (src/ram-locate.js); re-exported here for the research tool.
export { findSequence, findRamInState, unrzip } from '../src/ram-locate.js'

export function changedAddrs(frames) {
  const first = frames[0]
  const out = []
  for (let a = 0; a < first.length; a++) if (frames.some((f) => f[a] !== first[a])) out.push(a)
  return out
}

export const seriesOf = (frames, addr) => frames.map((f) => f[addr])

export function correlation(xs, ys) {
  const n = xs.length
  const mx = xs.reduce((s, v) => s + v, 0) / n
  const my = ys.reduce((s, v) => s + v, 0) / n
  let sxy = 0, sxx = 0, syy = 0
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my)
    sxx += (xs[i] - mx) ** 2
    syy += (ys[i] - my) ** 2
  }
  return sxx === 0 || syy === 0 ? 0 : sxy / Math.sqrt(sxx * syy)
}

// "OFFSET:HEXBYTES,..." with hex file offsets, e.g. "1A2B:FF00". Research only.
export function parsePatchArg(arg) {
  if (!arg) return []
  return arg.split(',').map((part) => {
    const m = /^([0-9a-fA-F]+):((?:[0-9a-fA-F]{2})+)$/.exec(part.trim())
    if (!m) throw new Error(`bad patch "${part}"`)
    return { offset: parseInt(m[1], 16), bytes: m[2].match(/../g).map((b) => parseInt(b, 16)) }
  })
}
