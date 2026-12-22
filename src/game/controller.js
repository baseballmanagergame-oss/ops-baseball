// A controller is 8 NES-style buttons as a bitmask. The simulation only ever sees these numbers.
export const BTN = Object.freeze({ up: 1, down: 2, left: 4, right: 8, a: 16, b: 32, start: 64, select: 128 })
export const has = (mask, name) => (mask & BTN[name]) !== 0
export const pressed = (now, prev, name) => has(now, name) && !has(prev, name)

// Fed by the keyboard and touch controls; read once per simulation step.
export function createLiveController() {
  let mask = 0
  return {
    down(name) { if (BTN[name]) mask |= BTN[name] },
    up(name) { if (BTN[name]) mask &= ~BTN[name] },
    read: () => mask,
    clear() { mask = 0 },
  }
}
