import { describe, it, expect, vi } from 'vitest'
import { createRatingsRunner } from '../../src/ratings/runner.js'

const instance = () => ({ stop: vi.fn(), setSettings: vi.fn(), rosterOpen: () => false, canOpenRoster: () => true, openRoster: vi.fn() })

describe('ratings runner', () => {
  it('starts one instance and stops it', async () => {
    const inst = instance()
    const startRatings = vi.fn(() => inst)
    const r = createRatingsRunner({ load: async () => ({ startRatings }) })
    await r.start(() => ({ crc: 'x' }))
    expect(startRatings).toHaveBeenCalledWith({ crc: 'x' })
    expect(r.current()).toBe(inst)
    r.stop()
    expect(inst.stop).toHaveBeenCalled()
    expect(r.current()).toBeNull()
  })
  it('a stop (or newer start) during the module load wins: only one instance runs', async () => {
    let release
    const gate = new Promise((res) => { release = res })
    const made = []
    const startRatings = vi.fn(() => { const i = instance(); made.push(i); return i })
    const r = createRatingsRunner({ load: async () => { await gate; return { startRatings } } })
    const first = r.start(() => ({ n: 1 }))
    r.stop()
    const second = r.start(() => ({ n: 2 }))
    release()
    await Promise.all([first, second])
    expect(startRatings).toHaveBeenCalledTimes(1)
    expect(startRatings).toHaveBeenCalledWith({ n: 2 })
    expect(r.current()).toBe(made[0])
  })
  it('a failing import or start is logged, never thrown', async () => {
    const onError = vi.fn()
    const r = createRatingsRunner({ load: async () => { throw new Error('offline') }, onError })
    await expect(r.start(() => ({}))).resolves.toBeUndefined()
    expect(onError).toHaveBeenCalled()
    const r2 = createRatingsRunner({ load: async () => ({ startRatings: () => { throw new Error('bad rom') } }), onError })
    await expect(r2.start(() => ({}))).resolves.toBeUndefined()
    expect(onError).toHaveBeenCalledTimes(2)
    expect(r2.current()).toBeNull()
  })
  it('helpers are safe with nothing running', () => {
    const r = createRatingsRunner({ load: async () => ({}) })
    expect(r.rosterOpen()).toBe(false)
    expect(r.canOpenRoster()).toBe(false)
    expect(r.promptOpen()).toBe(false)
    expect(r.promptInput('a')).toBe(false)
    expect(r.takesUp('start', 1)).toBe(false)
    r.setSettings({}); r.openRoster(); r.stop()
  })
  it('passes the pinch-hit prompt through to the running instance', async () => {
    const inst = { ...instance(), promptOpen: () => true, promptInput: vi.fn(() => true), takesUp: vi.fn(() => true) }
    const r = createRatingsRunner({ load: async () => ({ startRatings: () => inst }) })
    await r.start(() => ({}))
    expect(r.promptOpen()).toBe(true)
    expect(r.promptInput('b')).toBe(true)
    expect(inst.promptInput).toHaveBeenCalledWith('b')
    expect(r.takesUp('start', 1)).toBe(true)
    expect(inst.takesUp).toHaveBeenCalledWith('start', 1)
  })
})
