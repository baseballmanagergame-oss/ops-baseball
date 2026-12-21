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
  emu.reset()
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
