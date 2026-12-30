// Starts and stops the ratings for the app. Loading or starting them can fail (offline, an odd ROM): that is
// logged and the game plays on without ratings. A generation count makes sure a stop, or a newer start, that
// happens while the module is still loading wins, so at most one instance ever runs.
export function createRatingsRunner({ load = () => import('./index.js'), onError = (err) => console.warn('ratings off:', err) } = {}) {
  let gen = 0
  let inst = null

  function stop() {
    gen++
    const i = inst
    inst = null
    try { i?.stop() } catch (err) { onError(err) }
  }

  // args(): the startRatings options (or a promise of them), read once the module is loaded.
  async function start(args) {
    stop()
    const mine = gen
    try {
      const { startRatings } = await load()
      if (mine !== gen) return
      const opts = await args()
      if (mine !== gen) return
      const i = startRatings(opts)
      if (mine !== gen) { i?.stop(); return }
      inst = i
    } catch (err) {
      onError(err)
    }
  }

  return {
    start,
    stop,
    current: () => inst,
    setSettings: (s) => inst?.setSettings(s),
    rosterOpen: () => !!inst?.rosterOpen(),
    canOpenRoster: () => !!inst?.canOpenRoster(),
    openRoster: () => inst?.openRoster(),
    promptOpen: () => !!inst?.promptOpen?.(),
    promptInput: (button) => !!inst?.promptInput?.(button),
    takesUp: (button, player) => !!inst?.takesUp?.(button, player),
  }
}
