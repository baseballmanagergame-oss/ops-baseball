// The only module that knows about Nostalgist. Future: memory reads for stats go here.
import { Nostalgist } from 'nostalgist'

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

  return {
    down: (button, player = 1) => n.pressDown({ button, player }),
    up: (button, player = 1) => n.pressUp({ button, player }),
    pause: () => n.pause(),
    resume: () => n.resume(),
    reset: () => n.restart(),
    async saveState() {
      const { state, thumbnail } = await n.saveState()
      return { state, thumbnail }
    },
    loadState: (blob) => n.loadState(blob),
    screenshot: () => n.screenshot(),
    toggleMute: () => n.sendCommand('MUTE'),
    exit: () => n.exit({ removeCanvas: false }),
  }
}
