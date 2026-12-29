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
  // state every time. Back to 3 s on a success, loadState, reset and any button press.
  const RETRY_MS = 3000, RETRY_MAX_MS = 60000
  let playerPaused = false
  let ramFound = null
  let failedAt = -Infinity
  let retryMs = RETRY_MS
  const forgetRam = () => { ramFound = null; failedAt = -Infinity; retryMs = RETRY_MS }
  // A RAM search (pause + save state) running at the same time as a state load or restart hangs the core, so
  // these take turns: each waits for the one before it to finish.
  let queue = Promise.resolve()
  const oneAtATime = (fn) => {
    const run = queue.then(fn, fn)
    queue = run.catch(() => {})
    return run
  }
  // A load or restart takes effect on the core's next frames; a search (pause + save state) before that hangs
  // the core for good. So after one, no search until the game has run SETTLE_MS (counted from resume if the
  // player had it paused). Not needed when the core exports its memory (no pause / save state then).
  const SETTLE_MS = 500
  let unsettled = false
  let runningSince = null
  const unsettle = () => { unsettled = true; runningSince = null }
  const settledNow = () => { if (unsettled && !playerPaused) runningSince = Date.now() }
  const settled = (module) => {
    if (!unsettled || module?._retro_get_memory_data) return true
    if (runningSince == null || Date.now() - runningSince < SETTLE_MS) return false
    unsettled = false
    return true
  }

  const ram = () => {
    if (ramFound) return ramFound
    if (Date.now() - failedAt < retryMs) return Promise.resolve(null)
    const module = n.getEmscriptenModule?.()
    if (!settled(module)) return Promise.resolve(null)
    const attempt = oneAtATime(() => locateRam({
      module,
      pause: () => n.pause(),
      resume: () => { if (!playerPaused) n.resume() },
      saveStateBytes: async () => new Uint8Array(await (await n.saveState()).state.arrayBuffer()),
      runBriefly: () => new Promise((r) => setTimeout(r, 300)),
    }))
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
    // A press usually changes the screen, and a search fails on a still screen (nothing changes), so a press
    // brings the retry wait back to its shortest.
    down: (button, player = 1) => { retryMs = RETRY_MS; return n.pressDown({ button, player }) },
    up: (button, player = 1) => n.pressUp({ button, player }),
    pause: () => { playerPaused = true; runningSince = null; return n.pause() },
    resume: () => { playerPaused = false; settledNow(); return n.resume() },
    // RAM is looked for again after a reset or load: forgotten now, so the next ram() call queues its search
    // behind the reset / load.
    reset: () => { forgetRam(); unsettle(); return oneAtATime(async () => { await n.restart(); settledNow() }) },
    saveState: () => oneAtATime(async () => {
      const { state, thumbnail } = await n.saveState()
      return { state, thumbnail }
    }),
    loadState: (blob) => { forgetRam(); unsettle(); return oneAtATime(async () => { await n.loadState(blob); settledNow() }) },
    ram,
    screenshot: () => n.screenshot(),
    toggleMute: () => n.sendCommand('MUTE'),
    exit: () => n.exit({ removeCanvas: false }),
  }
}
