// The only module that knows about Nostalgist. Also gives read access to the game's NES RAM (see src/ram-locate.js).
import { Nostalgist } from 'nostalgist'
import { locateRam } from './ram-locate.js'

const coreUrl = (file) => new URL(`${import.meta.env?.BASE_URL ?? './'}cores/${file}`, document.baseURI).href

export async function createEmulator({ canvas, romBytes, romName, state }) {
  const n = await Nostalgist.launch({
    core: 'fceumm',
    element: canvas,
    rom: new File([romBytes], romName, { type: 'application/octet-stream' }),
    ...(state ? { state } : {}),
    resolveCoreJs: () => coreUrl('fceumm_libretro.js'),
    resolveCoreWasm: () => coreUrl('fceumm_libretro.wasm'),
    respondToGlobalEvents: false,
    size: 'auto',
    retroarchConfig: {
      video_smooth: false,
      savestate_thumbnail_enable: true,
      menu_driver: 'null',
      notification_show_autoconfig: false,
    },
    retroarchCoreConfig: {
      fceumm_overscan_h: 'disabled',
      fceumm_overscan_v: 'enabled',
    },
  })

  // NES RAM is located once and again after loadState / reset; resolves to null if it cannot be found.
  // The fallback search pauses the game briefly; it never resumes a game the player paused. Only a success is
  // remembered: a failed try (player paused meanwhile, or anything transient) is retried on the next call.
  // After a failed search, wait before the next one (3 s, doubling up to 60 s), so polling can't pause and save
  // state every time. Reset by a success, loadState and reset.
  const RETRY_MS = 3000, RETRY_MAX_MS = 60000
  let playerPaused = false
  let ramFound = null
  let failedAt = -Infinity
  let retryMs = RETRY_MS
  const forgetRam = () => { ramFound = null; failedAt = -Infinity; retryMs = RETRY_MS }
  const ram = () => {
    if (ramFound) return ramFound
    if (Date.now() - failedAt < retryMs) return Promise.resolve(null)
    const attempt = locateRam({
      module: n.getEmscriptenModule?.(),
      pause: () => n.pause(),
      resume: () => { if (!playerPaused) n.resume() },
      saveStateBytes: async () => new Uint8Array(await (await n.saveState()).state.arrayBuffer()),
      runBriefly: () => new Promise((r) => setTimeout(r, 300)),
    })
    ramFound = attempt
    attempt.then((found) => {
      if (ramFound !== attempt) return
      if (found) { retryMs = RETRY_MS; return }
      if (failedAt > -Infinity) retryMs = Math.min(retryMs * 2, RETRY_MAX_MS)
      ramFound = null
      failedAt = Date.now()
    })
    return attempt
  }

  return {
    down: (button, player = 1) => n.pressDown({ button, player }),
    up: (button, player = 1) => n.pressUp({ button, player }),
    pause: () => { playerPaused = true; return n.pause() },
    resume: () => { playerPaused = false; return n.resume() },
    reset: () => { forgetRam(); return n.restart() },
    async saveState() {
      const { state, thumbnail } = await n.saveState()
      return { state, thumbnail }
    },
    async loadState(blob) {
      // Cleared before the load finishes: the heap base of RAM does not move, so a search racing the load
      // still finds the right place; this only makes sure we look again afterwards.
      forgetRam()
      return n.loadState(blob)
    },
    ram,
    screenshot: () => n.screenshot(),
    toggleMute: () => n.sendCommand('MUTE'),
    exit: () => n.exit({ removeCanvas: false }),
  }
}
