import { describe, it, expect } from 'vitest'
import { locateRam } from '../src/ram-locate.js'

const fakeModule = (heap, exportsMemory) => ({
  HEAPU8: heap,
  ...(exportsMemory ? { _retro_get_memory_data: () => 100, _retro_get_memory_size: () => 0x800 } : {}),
})

describe('locateRam', () => {
  it('uses the core memory export when present', async () => {
    const heap = new Uint8Array(0x1000); heap[100 + 0x10] = 7
    const ram = await locateRam({ module: fakeModule(heap, true) })
    expect(ram.read(0x10)).toBe(7)
  })
  it('falls back to matching a save state, keeping the copy that changes', async () => {
    const snap = new Uint8Array(0x800).map((_, i) => (i * 7) & 0xff)
    const heap = new Uint8Array(0x3000); heap.set(snap, 0x100); heap.set(snap, 0x1000)
    const state = new Uint8Array([0x52, 0x41, 0x4d, 0x00, 0x00, 0x08, 0x00, 0x00, ...snap])
    const ram = await locateRam({
      module: fakeModule(heap, false),
      saveStateBytes: async () => state,
      runBriefly: async () => { heap[0x1000 + 5] ^= 0xff },
    })
    expect(ram.base).toBe(0x1000)
  })
  it('pauses the game while it snapshots and searches, then resumes it to see which copy changes', async () => {
    const snap = new Uint8Array(0x800).map((_, i) => (i * 5) & 0xff)
    const heap = new Uint8Array(0x3000); heap.set(snap, 0x100); heap.set(snap, 0x1000)
    let running = true
    const tick = () => { if (running) heap[0x1000 + 9] = (heap[0x1000 + 9] + 1) & 0xff }
    const state = new Uint8Array([0x52, 0x41, 0x4d, 0x00, 0x00, 0x08, 0x00, 0x00, ...snap])
    const calls = []
    const ram = await locateRam({
      module: fakeModule(heap, false),
      pause: () => { calls.push('pause'); running = false },
      resume: () => { calls.push('resume'); running = true },
      saveStateBytes: async () => { tick(); return state },
      runBriefly: async () => { calls.push('run'); tick() },
    })
    expect(ram.base).toBe(0x1000)
    expect(calls).toEqual(['pause', 'resume', 'run'])
  })
  it('returns null when RAM cannot be found', async () => {
    const ram = await locateRam({ module: fakeModule(new Uint8Array(16), false), saveStateBytes: async () => new Uint8Array(4), runBriefly: async () => {} })
    expect(ram).toBeNull()
  })
})
