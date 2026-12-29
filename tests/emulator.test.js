import { test, expect, vi } from 'vitest'

const { fake, launch } = vi.hoisted(() => {
  const fake = {
    pressDown: vi.fn(), pressUp: vi.fn(), pause: vi.fn(), resume: vi.fn(), restart: vi.fn(),
    saveState: vi.fn(async () => ({ state: new Blob(['s']), thumbnail: new Blob(['t']) })),
    loadState: vi.fn(async () => {}), screenshot: vi.fn(async () => new Blob(['p'])),
    sendCommand: vi.fn(), exit: vi.fn(),
  }
  return { fake, launch: vi.fn(async () => fake) }
})
vi.mock('nostalgist', () => ({ Nostalgist: { launch } }))

const { createEmulator } = await import('../src/emulator.js')

test('launches fceumm from self-hosted core with a File rom', async () => {
  const canvas = document.createElement('canvas')
  const emu = await createEmulator({ canvas, romBytes: new Uint8Array([1, 2]), romName: 'x.nes' })
  const opts = launch.mock.calls[0][0]
  expect(opts.core).toBe('fceumm')
  expect(opts.element).toBe(canvas)
  expect(opts.respondToGlobalEvents).toBe(false)
  expect(opts.rom).toBeInstanceOf(File)
  expect(opts.rom.name).toBe('x.nes')
  expect(String(opts.resolveCoreJs())).toMatch(/cores\/fceumm_libretro\.js$/)
  expect(String(opts.resolveCoreWasm())).toMatch(/cores\/fceumm_libretro\.wasm$/)
  expect(opts.state).toBeUndefined()

  emu.down('a', 2)
  expect(fake.pressDown).toHaveBeenCalledWith({ button: 'a', player: 2 })
  emu.up('a', 2)
  expect(fake.pressUp).toHaveBeenCalledWith({ button: 'a', player: 2 })
  await emu.reset()
  expect(fake.restart).toHaveBeenCalled()
  const saved = await emu.saveState()
  expect(await saved.state.text()).toBe('s')
  emu.toggleMute()
  expect(fake.sendCommand).toHaveBeenCalledWith('MUTE')
  emu.exit()
  expect(fake.exit).toHaveBeenCalledWith({ removeCanvas: false })
})

test('passes initial state when given', async () => {
  launch.mockClear()
  const state = new Blob(['st'])
  await createEmulator({ canvas: document.createElement('canvas'), romBytes: new Uint8Array([1]), romName: 'y.nes', state })
  expect(launch.mock.calls[0][0].state).toBe(state)
})

test('ram() reads live NES RAM through the core memory export, and re-locates after loadState and reset', async () => {
  const heap = new Uint8Array(0x2000); heap[0x400 + 0x115] = 1
  const getMem = vi.fn(() => 0x400)
  fake.getEmscriptenModule = () => ({ HEAPU8: heap, _retro_get_memory_data: getMem, _retro_get_memory_size: () => 0x800 })
  const emu = await createEmulator({ canvas: document.createElement('canvas'), romBytes: new Uint8Array([1]), romName: 'z.nes' })
  const ram = await emu.ram()
  expect(ram.read(0x115)).toBe(1)
  expect(ram.dump().length).toBe(0x800)
  await emu.ram()
  expect(getMem).toHaveBeenCalledTimes(1)
  await emu.loadState(new Blob(['x']))
  await emu.ram()
  expect(getMem).toHaveBeenCalledTimes(2)
  emu.reset()
  await emu.ram()
  expect(getMem).toHaveBeenCalledTimes(3)
})

test('ram() resolves to null when RAM cannot be found', async () => {
  fake.getEmscriptenModule = () => ({ HEAPU8: new Uint8Array(16) })
  const emu = await createEmulator({ canvas: document.createElement('canvas'), romBytes: new Uint8Array([1]), romName: 'z.nes' })
  expect(await emu.ram()).toBeNull()
})

test('ram() fallback pauses while searching, but never resumes a game the player paused', async () => {
  fake.getEmscriptenModule = () => ({ HEAPU8: new Uint8Array(16) })
  fake.pause.mockClear(); fake.resume.mockClear(); fake.saveState.mockClear()
  const running = await createEmulator({ canvas: document.createElement('canvas'), romBytes: new Uint8Array([1]), romName: 'z.nes' })
  expect(await running.ram()).toBeNull()
  expect(fake.pause).toHaveBeenCalledTimes(1)
  expect(fake.resume).toHaveBeenCalledTimes(1)

  fake.pause.mockClear(); fake.resume.mockClear()
  const paused = await createEmulator({ canvas: document.createElement('canvas'), romBytes: new Uint8Array([1]), romName: 'z.nes' })
  paused.pause()
  expect(await paused.ram()).toBeNull()
  expect(fake.resume).not.toHaveBeenCalled()
})

test('after a failed search, ram() waits 3 s before searching again; success is cached', async () => {
  fake.getEmscriptenModule = () => ({ HEAPU8: new Uint8Array(16) })
  fake.saveState.mockClear()
  let now = 1000
  const spy = vi.spyOn(Date, 'now').mockImplementation(() => now)
  const emu = await createEmulator({ canvas: document.createElement('canvas'), romBytes: new Uint8Array([1]), romName: 'z.nes' })
  expect(await emu.ram()).toBeNull()
  now += 1000
  expect(await emu.ram()).toBeNull()
  expect(fake.saveState).toHaveBeenCalledTimes(1)
  now += 2000
  await emu.ram()
  expect(fake.saveState).toHaveBeenCalledTimes(2)
  spy.mockRestore()
})

test('the retry wait grows 3, 6, 12 s ... up to 60 s, and loadState resets it', async () => {
  fake.getEmscriptenModule = () => ({ HEAPU8: new Uint8Array(16) })
  fake.saveState.mockClear()
  let now = 0
  const spy = vi.spyOn(Date, 'now').mockImplementation(() => now)
  const emu = await createEmulator({ canvas: document.createElement('canvas'), romBytes: new Uint8Array([1]), romName: 'z.nes' })
  const searches = () => fake.saveState.mock.calls.length
  const waitFor = async (ms) => { now += ms - 1; await emu.ram(); const before = searches(); now += 1; await emu.ram(); return searches() - before }
  await emu.ram() // fail 1 -> wait 3 s
  expect(await waitFor(3000)).toBe(1) // fail 2 -> 6 s
  expect(await waitFor(6000)).toBe(1) // fail 3 -> 12 s
  expect(await waitFor(12000)).toBe(1) // 24
  expect(await waitFor(24000)).toBe(1) // 48
  expect(await waitFor(48000)).toBe(1) // capped at 60
  expect(await waitFor(60000)).toBe(1)
  expect(await waitFor(60000)).toBe(1)
  await emu.loadState(new Blob([new Uint8Array([1])]))
  now += 500 // settle after the load
  const before = searches()
  await emu.ram() // searches once settled (no backoff left), then waits 3 s again
  expect(searches()).toBe(before + 1)
  expect(await waitFor(3000)).toBe(1)
  spy.mockRestore()
})

test('pause during runBriefly gives no cached null', async () => {
  fake.getEmscriptenModule = () => ({ HEAPU8: new Uint8Array(16) })
  fake.saveState.mockClear()
  let now = 0
  const spy = vi.spyOn(Date, 'now').mockImplementation(() => now)
  const emu = await createEmulator({ canvas: document.createElement('canvas'), romBytes: new Uint8Array([1]), romName: 'z.nes' })
  const first = emu.ram()
  emu.pause()
  expect(await first).toBeNull()
  emu.resume()
  now += 3000
  await emu.ram()
  expect(fake.saveState).toHaveBeenCalledTimes(2)
  spy.mockRestore()
})

test('a RAM search never runs during a state load (it waits), and a load waits for a running search', async () => {
  fake.getEmscriptenModule = () => ({ HEAPU8: new Uint8Array(16) })
  fake.saveState.mockClear(); fake.loadState.mockClear()
  let now = 0
  const spy = vi.spyOn(Date, 'now').mockImplementation(() => now)
  let finishLoad
  fake.loadState.mockImplementationOnce(() => new Promise((r) => { finishLoad = r }))
  const emu = await createEmulator({ canvas: document.createElement('canvas'), romBytes: new Uint8Array([1]), romName: 'z.nes' })
  const loading = emu.loadState(new Blob(['x']))
  await Promise.resolve(); await Promise.resolve()
  const search = emu.ram()
  await new Promise((r) => setTimeout(r, 20))
  expect(fake.loadState).toHaveBeenCalledTimes(1)
  expect(fake.saveState).not.toHaveBeenCalled() // the search waits for the load
  finishLoad()
  await loading
  expect(await search).toBeNull() // asked for mid-load: not searched (see the settle test)
  now += 500
  await emu.ram()
  expect(fake.saveState).toHaveBeenCalledTimes(1)

  // a load asked for during a search starts only when the search is done
  now += 60000
  let finishSave
  fake.saveState.mockImplementationOnce(() => new Promise((r) => { finishSave = r }))
  const s2 = emu.ram()
  await new Promise((r) => setTimeout(r, 20))
  const l2 = emu.loadState(new Blob(['y']))
  await new Promise((r) => setTimeout(r, 20))
  expect(fake.loadState).toHaveBeenCalledTimes(1)
  finishSave({ state: new Blob(['s']) })
  await s2; await l2
  expect(fake.loadState).toHaveBeenCalledTimes(2)
  spy.mockRestore()
})

test('after a load or reset, no RAM search until the game has run 500 ms (the core hangs otherwise)', async () => {
  fake.getEmscriptenModule = () => ({ HEAPU8: new Uint8Array(16) })
  fake.saveState.mockClear()
  let now = 0
  const spy = vi.spyOn(Date, 'now').mockImplementation(() => now)
  const emu = await createEmulator({ canvas: document.createElement('canvas'), romBytes: new Uint8Array([1]), romName: 'z.nes' })
  await emu.loadState(new Blob(['x']))
  expect(await emu.ram()).toBeNull()
  now += 499
  expect(await emu.ram()).toBeNull()
  expect(fake.saveState).not.toHaveBeenCalled()
  now += 1
  await emu.ram()
  expect(fake.saveState).toHaveBeenCalledTimes(1)

  // loaded while the player had it paused: the 500 ms count only starts at resume
  emu.pause()
  await emu.loadState(new Blob(['y']))
  now += 5000
  expect(await emu.ram()).toBeNull()
  emu.resume()
  now += 499
  expect(await emu.ram()).toBeNull()
  now += 1
  await emu.ram()
  expect(fake.saveState).toHaveBeenCalledTimes(2)

  await emu.reset()
  expect(await emu.ram()).toBeNull()
  now += 500
  await emu.ram()
  expect(fake.saveState).toHaveBeenCalledTimes(3)
  spy.mockRestore()
})

test('a button press brings the retry wait back to 3 s (the screen is about to change)', async () => {
  fake.getEmscriptenModule = () => ({ HEAPU8: new Uint8Array(16) })
  fake.saveState.mockClear()
  let now = 0
  const spy = vi.spyOn(Date, 'now').mockImplementation(() => now)
  const emu = await createEmulator({ canvas: document.createElement('canvas'), romBytes: new Uint8Array([1]), romName: 'z.nes' })
  await emu.ram(); now += 3000; await emu.ram(); now += 6000; await emu.ram() // waits now 12 s
  expect(fake.saveState).toHaveBeenCalledTimes(3)
  emu.down('start')
  now += 2999
  await emu.ram()
  expect(fake.saveState).toHaveBeenCalledTimes(3) // never sooner than 3 s after the last try
  now += 1
  await emu.ram()
  expect(fake.saveState).toHaveBeenCalledTimes(4)
  spy.mockRestore()
})

test('launching with a saved state counts as a load: no RAM search for the first 500 ms', async () => {
  fake.getEmscriptenModule = () => ({ HEAPU8: new Uint8Array(16) })
  fake.saveState.mockClear()
  let now = 0
  const spy = vi.spyOn(Date, 'now').mockImplementation(() => now)
  const emu = await createEmulator({ canvas: document.createElement('canvas'), romBytes: new Uint8Array([1]), romName: 'z.nes', state: new Blob(['s']) })
  expect(await emu.ram()).toBeNull()
  now += 499
  expect(await emu.ram()).toBeNull()
  expect(fake.saveState).not.toHaveBeenCalled()
  now += 1
  await emu.ram()
  expect(fake.saveState).toHaveBeenCalledTimes(1)
  // without a state there is nothing to wait for
  fake.saveState.mockClear()
  const fresh = await createEmulator({ canvas: document.createElement('canvas'), romBytes: new Uint8Array([1]), romName: 'z.nes' })
  await fresh.ram()
  expect(fake.saveState).toHaveBeenCalledTimes(1)
  spy.mockRestore()
})

test('after exit, ram() and queued searches give null', async () => {
  fake.getEmscriptenModule = () => ({ HEAPU8: new Uint8Array(16) })
  fake.saveState.mockClear()
  let now = 0
  const spy = vi.spyOn(Date, 'now').mockImplementation(() => now)
  const emu = await createEmulator({ canvas: document.createElement('canvas'), romBytes: new Uint8Array([1]), romName: 'z.nes' })
  const before = emu.ram() // searching now
  emu.exit()
  expect(await before).toBeNull()
  expect(await emu.ram()).toBeNull()
  now += 60000
  expect(await emu.ram()).toBeNull()
  expect(fake.saveState).toHaveBeenCalledTimes(0)
  spy.mockRestore()
})

test('a save right after a load waits until the game has run 500 ms (at most), and fails rather than hang when paused', async () => {
  fake.getEmscriptenModule = () => ({ HEAPU8: new Uint8Array(16) })
  fake.saveState.mockClear()
  vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] })
  try {
    const emu = await createEmulator({ canvas: document.createElement('canvas'), romBytes: new Uint8Array([1]), romName: 'z.nes' })
    await emu.loadState(new Blob(['x']))
    await vi.advanceTimersByTimeAsync(200)
    const saving = emu.saveState()
    await vi.advanceTimersByTimeAsync(250)
    expect(fake.saveState).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(60)
    await saving
    expect(fake.saveState).toHaveBeenCalledTimes(1)

    // settled saves do not wait
    await emu.saveState()
    expect(fake.saveState).toHaveBeenCalledTimes(2)

    // loaded while paused: the load has not happened in the core yet, so a save is refused
    emu.pause()
    await emu.loadState(new Blob(['y']))
    await expect(emu.saveState()).rejects.toThrow(/not ready/)
    expect(fake.saveState).toHaveBeenCalledTimes(2)
    // once it has run 500 ms it is settled for good, even if paused again
    emu.resume()
    await vi.advanceTimersByTimeAsync(500)
    emu.pause()
    await emu.saveState()
    expect(fake.saveState).toHaveBeenCalledTimes(3)
  } finally { vi.useRealTimers() }
})
