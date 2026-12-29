// Keyboard -> NES buttons. A keymap is { [code]: { player, button } }.
export const BUTTONS = ['up', 'down', 'left', 'right', 'a', 'b', 'start', 'select']

export const DEFAULT_KEYMAP = Object.freeze({
  ArrowUp: { player: 1, button: 'up' },
  ArrowDown: { player: 1, button: 'down' },
  ArrowLeft: { player: 1, button: 'left' },
  ArrowRight: { player: 1, button: 'right' },
  KeyX: { player: 1, button: 'a' },
  KeyZ: { player: 1, button: 'b' },
  Enter: { player: 1, button: 'start' },
  ShiftLeft: { player: 1, button: 'select' },
  ShiftRight: { player: 1, button: 'select' },
  KeyI: { player: 2, button: 'up' },
  KeyK: { player: 2, button: 'down' },
  KeyJ: { player: 2, button: 'left' },
  KeyL: { player: 2, button: 'right' },
  KeyN: { player: 2, button: 'a' },
  KeyM: { player: 2, button: 'b' },
  Digit7: { player: 2, button: 'start' },
  Digit8: { player: 2, button: 'select' },
})

export function lookup(map, code) {
  return Object.hasOwn(map, code) ? map[code] : null
}

// Assign `code` to player/button: drops any other key bound to that player/button and any old use of `code`.
export function remap(map, player, button, code) {
  const out = {}
  for (const [k, v] of Object.entries(map)) {
    if (k === code) continue
    if (v.player === player && v.button === button) continue
    out[k] = v
  }
  out[code] = { player, button }
  return out
}

// blocked(): while true (e.g. the roster screen is open) no key reaches the game or the menu, and none is
// prevented, so the open dialog gets Escape (cancel), Enter, Tab and the arrows itself.
export function attachKeyboard(target, sink, getMap, onMenu, { blocked = () => false } = {}) {
  const onDown = (e) => {
    if (blocked()) return
    if (e.code === 'Escape') { e.preventDefault(); onMenu?.(); return }
    const hit = lookup(getMap(), e.code)
    if (!hit) return
    e.preventDefault()
    if (!e.repeat) sink.down(hit.button, hit.player)
  }
  const onUp = (e) => {
    if (blocked()) return
    const hit = lookup(getMap(), e.code)
    if (!hit) return
    e.preventDefault()
    sink.up(hit.button, hit.player)
  }
  target.addEventListener('keydown', onDown)
  target.addEventListener('keyup', onUp)
  return () => {
    target.removeEventListener('keydown', onDown)
    target.removeEventListener('keyup', onUp)
  }
}
