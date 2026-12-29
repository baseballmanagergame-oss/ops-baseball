// Finds the NES work RAM ($0000-$07FF) of the running game inside the emulator core's memory.
// Used by the app (src/emulator.js) and by the local research tool (via tools/ram-tools.js).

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

// Returns { base, read(addr), dump() } or null. Prefers the core's own memory export (libretro "system RAM");
// otherwise finds the RAM section of a save state in the heap and keeps the copy that changes while running.
// The game is paused (pause/resume) while the state is taken and searched, or the live RAM moves on before
// the search and only stale copies match. Reads go through module.HEAPU8 each time because the heap view is
// replaced when wasm memory grows.
export async function locateRam({ module, saveStateBytes, runBriefly, pause, resume }) {
  if (!module) return null
  const heap = () => module.HEAPU8
  const make = (base) => ({ base, read: (a) => heap()[base + a], dump: () => heap().slice(base, base + 0x800) })
  let paused = false
  const unpause = () => { if (paused) { paused = false; resume?.() } }
  try {
    if (module._retro_get_memory_data && module._retro_get_memory_size?.(0) === 0x800) {
      const base = module._retro_get_memory_data(0)
      if (base) return make(base)
    }
    if (!saveStateBytes) return null
    if (pause) { pause(); paused = true }
    const data = findRamInState(await unrzip(await saveStateBytes()))
    if (!data) return null
    const copy = data.slice()
    const found = []
    for (let i = findSequence(heap(), copy); i >= 0; i = findSequence(heap(), copy, i + 1)) found.push(i)
    if (!found.length) return null
    unpause()
    await runBriefly?.()
    const live = found.filter((i) => findSequence(heap().subarray(i, i + 0x800), copy) !== 0)
    return live.length === 1 ? make(live[0]) : null
  } catch {
    return null
  } finally {
    unpause()
  }
}
