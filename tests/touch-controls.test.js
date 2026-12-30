import { test, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { dpadDirections, stickDirections, mountTouchControls, MIN_HOLD_MS } from '../src/touch-controls.js'

const rect = { left: 0, top: 0, width: 100, height: 100 }

test('dead zone', () => { expect(dpadDirections(52, 49, rect)).toEqual([]) })
test('cardinals', () => {
  expect(dpadDirections(50, 5, rect)).toEqual(['up'])
  expect(dpadDirections(95, 50, rect)).toEqual(['right'])
  expect(dpadDirections(50, 95, rect)).toEqual(['down'])
  expect(dpadDirections(5, 50, rect)).toEqual(['left'])
})
test('diagonals', () => {
  expect(dpadDirections(90, 10, rect).sort()).toEqual(['right', 'up'])
  expect(dpadDirections(10, 90, rect).sort()).toEqual(['down', 'left'])
})

function pointer(el, type, x, y, id = 1) {
  const e = new Event(type, { bubbles: true })
  Object.assign(e, { clientX: x, clientY: y, pointerId: id })
  el.dispatchEvent(e)
}

// minHoldMs 0: the older tests check press/release order without the minimum hold.
function setup(opts = { minHoldMs: 0 }) {
  const root = document.createElement('div')
  const sink = { down: vi.fn(), up: vi.fn(), menu: vi.fn() }
  const controls = mountTouchControls(root, sink, { vibrate: false, ...opts })
  for (const el of root.querySelectorAll('*')) el.setPointerCapture = () => {}
  return { root, sink, controls }
}

test('stick directions from thumb offset', () => {
  expect(stickDirections(4, -4)).toEqual([])
  expect(stickDirections(0, -9)).toEqual(['up']) // a small thumb movement is enough
  expect(stickDirections(0, -40)).toEqual(['up'])
  expect(stickDirections(40, 40).sort()).toEqual(['down', 'right'])
})

test('stick is relative to where the thumb lands', () => {
  const { root, sink } = setup()
  const zone = root.querySelector('[data-role=stick]')
  zone.getBoundingClientRect = () => ({ left: 0, top: 0, width: 300, height: 300 })
  pointer(zone, 'pointerdown', 200, 200)
  expect(sink.down).not.toHaveBeenCalled()
  pointer(zone, 'pointermove', 200, 150)
  expect(sink.down).toHaveBeenLastCalledWith('up', 1)
  pointer(zone, 'pointermove', 250, 200)
  expect(sink.up).toHaveBeenLastCalledWith('up', 1)
  expect(sink.down).toHaveBeenLastCalledWith('right', 1)
  expect(zone.querySelector('.tc-knob').style.transform).toMatch(/^translate\(26px/)
  pointer(zone, 'pointerup', 250, 200)
  expect(sink.up).toHaveBeenLastCalledWith('right', 1)
  expect(zone.querySelector('.tc-knob').style.transform).toBe('')
})

test('buttons press and release; menu calls sink.menu', () => {
  const { root, sink } = setup()
  const a = root.querySelector('[data-button=a]')
  a.setPointerCapture = () => {}
  pointer(a, 'pointerdown', 0, 0, 2)
  pointer(a, 'pointercancel', 0, 0, 2)
  expect(sink.down).toHaveBeenCalledWith('a', 1)
  expect(sink.up).toHaveBeenCalledWith('a', 1)
  pointer(root.querySelector('[data-role=menu]'), 'pointerdown', 0, 0, 3)
  expect(sink.menu).toHaveBeenCalled()
})

test('A stays held until the last pointer releases', () => {
  const { root, sink } = setup()
  const a = root.querySelector('[data-button=a]')
  pointer(a, 'pointerdown', 0, 0, 1)
  pointer(a, 'pointerdown', 0, 0, 2)
  expect(sink.down).toHaveBeenCalledTimes(1)
  pointer(a, 'pointerup', 0, 0, 1)
  expect(sink.up).not.toHaveBeenCalled()
  pointer(a, 'pointerup', 0, 0, 2)
  expect(sink.up).toHaveBeenCalledWith('a', 1)
})

test('destroy releases held dpad and buttons and empties root', () => {
  const { root, sink, controls } = setup()
  const zone = root.querySelector('[data-role=stick]')
  zone.getBoundingClientRect = () => ({ left: 0, top: 0, width: 300, height: 300 })
  pointer(zone, 'pointerdown', 50, 50)
  pointer(zone, 'pointermove', 50, 5)
  pointer(root.querySelector('[data-button=b]'), 'pointerdown', 0, 0, 4)
  controls.destroy()
  expect(sink.up).toHaveBeenCalledWith('up', 1)
  expect(sink.up).toHaveBeenCalledWith('b', 1)
  expect(root.innerHTML).toBe('')
})

test('a quick tap still reaches the game: the release waits until the press has lasted MIN_HOLD_MS', () => {
  vi.useFakeTimers()
  try {
    const { root, sink } = setup({})
    const a = root.querySelector('[data-button=a]')
    pointer(a, 'pointerdown', 0, 0, 1)
    pointer(a, 'pointerup', 0, 0, 1) // same instant
    expect(sink.down).toHaveBeenCalledWith('a', 1)
    expect(sink.up).not.toHaveBeenCalled()
    vi.advanceTimersByTime(MIN_HOLD_MS - 1)
    expect(sink.up).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(sink.up).toHaveBeenCalledWith('a', 1)
    expect(a.classList.contains('pressed')).toBe(false)
  } finally { vi.useRealTimers() }
})

test('a long press releases at once; a new press during the wait keeps the button down', () => {
  vi.useFakeTimers()
  try {
    const { root, sink } = setup({})
    const b = root.querySelector('[data-button=b]')
    pointer(b, 'pointerdown', 0, 0, 1)
    vi.advanceTimersByTime(200)
    pointer(b, 'pointerup', 0, 0, 1)
    expect(sink.up).toHaveBeenCalledTimes(1)
    pointer(b, 'pointerdown', 0, 0, 2)
    pointer(b, 'pointerup', 0, 0, 2)
    pointer(b, 'pointerdown', 0, 0, 3) // tapped again before the delayed release
    vi.advanceTimersByTime(MIN_HOLD_MS * 2)
    expect(sink.up).toHaveBeenCalledTimes(1) // still held by pointer 3
    expect(sink.down).toHaveBeenCalledTimes(2)
    pointer(b, 'pointerup', 0, 0, 3)
    vi.advanceTimersByTime(MIN_HOLD_MS)
    expect(sink.up).toHaveBeenCalledTimes(2)
  } finally { vi.useRealTimers() }
})

test('a quick flick of the stick also lasts MIN_HOLD_MS', () => {
  vi.useFakeTimers()
  try {
    const { root, sink } = setup({})
    const zone = root.querySelector('[data-role=stick]')
    zone.getBoundingClientRect = () => ({ left: 0, top: 0, width: 300, height: 300 })
    pointer(zone, 'pointerdown', 100, 100)
    pointer(zone, 'pointermove', 100, 50)
    pointer(zone, 'pointerup', 100, 50)
    expect(sink.down).toHaveBeenCalledWith('up', 1)
    expect(sink.up).not.toHaveBeenCalled()
    vi.advanceTimersByTime(MIN_HOLD_MS)
    expect(sink.up).toHaveBeenCalledWith('up', 1)
  } finally { vi.useRealTimers() }
})

test('vibration and the press come from the same touch: every buzz is a press', () => {
  const buzz = vi.fn()
  const old = navigator.vibrate
  navigator.vibrate = buzz
  try {
    const root = document.createElement('div')
    const sink = { down: vi.fn(), up: vi.fn(), menu: vi.fn() }
    mountTouchControls(root, sink, { vibrate: true })
    for (const el of root.querySelectorAll('*')) el.setPointerCapture = () => {}
    for (const name of ['a', 'b', 'select', 'start']) pointer(root.querySelector(`[data-button=${name}]`), 'pointerdown', 0, 0, name.length)
    pointer(root.querySelector('[data-role=menu]'), 'pointerdown', 0, 0, 9)
    expect(sink.down).toHaveBeenCalledTimes(4)
    expect(buzz).toHaveBeenCalledTimes(5) // the 4 presses and the menu
    expect(sink.menu).toHaveBeenCalledTimes(1)
  } finally { navigator.vibrate = old }
})

test('every touch button has a generous invisible hit area around it (CSS)', () => {
  const css = readFileSync('src/styles.css', 'utf8')
  expect(css).toMatch(/\.tc-round::before \{[^}]*inset: -1[0-9]px/)
  expect(css).toMatch(/\.tc-small::before \{[^}]*inset: -[0-9]+px/)
  expect(css).toMatch(/\.tc-round, \.tc-small \{[^}]*position: relative/)
})
