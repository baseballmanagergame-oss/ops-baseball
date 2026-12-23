// Pure helpers for local R.B.I. research (used by tools/feel-measure.html and tests). Nothing here ships.

export function findSequence(hay, needle, from = 0) {
  const n = needle.length
  outer: for (let i = from; i <= hay.length - n; i++) {
    for (let j = 0; j < n; j++) if (hay[i + j] !== needle[j]) continue outer
    return i
  }
  return -1
}

// FCEUX-style save states store sections as a 4-byte name, a 32-bit little-endian size, then the data.
const RAM_TAG = [0x52, 0x41, 0x4d, 0x00]
export function findRamInState(state) {
  for (let i = findSequence(state, RAM_TAG); i >= 0; i = findSequence(state, RAM_TAG, i + 1)) {
    const size = (state[i + 4] | (state[i + 5] << 8) | (state[i + 6] << 16) | (state[i + 7] << 24)) >>> 0
    if (size === 0x800 && i + 8 + 0x800 <= state.length) return state.subarray(i + 8, i + 8 + 0x800)
  }
  return null
}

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

// RetroArch compresses save states as RZIP: "#RZIPv" + version + "#", a 32-bit chunk size, a 64-bit total size,
// then chunks of [32-bit compressed length][zlib data]. Uncompressed states are returned unchanged.
const RZIP = [0x23, 0x52, 0x5a, 0x49, 0x50, 0x76]
export async function unrzip(bytes) {
  if (findSequence(bytes.subarray(0, 6), RZIP) !== 0) return bytes
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const total = Number(dv.getBigUint64(12, true))
  const out = new Uint8Array(total)
  let pos = 20
  let at = 0
  while (pos + 4 <= bytes.length && at < total) {
    const len = dv.getUint32(pos, true)
    pos += 4
    const chunk = bytes.subarray(pos, pos + len)
    pos += len
    const stream = new Blob([chunk]).stream().pipeThrough(new DecompressionStream('deflate'))
    const part = new Uint8Array(await new Response(stream).arrayBuffer())
    out.set(part, at)
    at += part.length
  }
  return out
}
