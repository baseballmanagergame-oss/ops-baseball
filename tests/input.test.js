import { test, expect, vi } from 'vitest'
import { DEFAULT_KEYMAP, lookup, remap, attachKeyboard } from '../src/input.js'

test('default lookups', () => {
  expect(lookup(DEFAULT_KEYMAP, 'ArrowUp')).toEqual({ player: 1, button: 'up' })
  expect(lookup(DEFAULT_KEYMAP, 'KeyX')).toEqual({ player: 1, button: 'a' })
  expect(lookup(DEFAULT_KEYMAP, 'ShiftRight')).toEqual({ player: 1, button: 'select' })
  expect(lookup(DEFAULT_KEYMAP, 'KeyN')).toEqual({ player: 2, button: 'a' })
  expect(lookup(DEFAULT_KEYMAP, 'KeyQ')).toBeNull()
  expect(lookup(DEFAULT_KEYMAP, 'toString')).toBeNull()
})

test('remap moves a key and does not mutate the original', () => {
  const m = remap(DEFAULT_KEYMAP, 1, 'a', 'KeyZ') // Z was P1 b
  expect(lookup(m, 'KeyZ')).toEqual({ player: 1, button: 'a' })
  expect(lookup(m, 'KeyX')).toBeNull()
  expect(lookup(DEFAULT_KEYMAP, 'KeyZ')).toEqual({ player: 1, button: 'b' })
})

test('attachKeyboard sends down/up once, ignores repeat, handles menu', () => {
  const target = new EventTarget()
  const sink = { down: vi.fn(), up: vi.fn() }
  const onMenu = vi.fn()
  const detach = attachKeyboard(target, sink, () => DEFAULT_KEYMAP, onMenu)
  const fire = (type, code, repeat = false) => {
    const e = new KeyboardEvent(type, { code, repeat, cancelable: true })
    target.dispatchEvent(e)
    return e
  }
  expect(fire('keydown', 'KeyX').defaultPrevented).toBe(true)
  fire('keydown', 'KeyX', true)
  fire('keyup', 'KeyX')
  expect(sink.down).toHaveBeenCalledTimes(1)
  expect(sink.down).toHaveBeenCalledWith('a', 1)
  expect(sink.up).toHaveBeenCalledWith('a', 1)
  fire('keydown', 'Escape')
  expect(onMenu).toHaveBeenCalledTimes(1)
  detach()
  fire('keydown', 'KeyX')
  expect(sink.down).toHaveBeenCalledTimes(1)
})

test('attachKeyboard forwards nothing while blocked (e.g. the roster is open), and lets the page have the keys', () => {
  const target = new EventTarget()
  const sink = { down: vi.fn(), up: vi.fn() }
  const onMenu = vi.fn()
  let blocked = true
  attachKeyboard(target, sink, () => DEFAULT_KEYMAP, onMenu, { blocked: () => blocked })
  for (const code of ['KeyX', 'Enter', 'Escape']) {
    const e = new KeyboardEvent('keydown', { code, cancelable: true })
    target.dispatchEvent(e)
    expect(e.defaultPrevented).toBe(false) // Escape reaches the dialog (cancel), Enter its buttons
  }
  target.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyX', cancelable: true }))
  expect(sink.down).not.toHaveBeenCalled()
  expect(sink.up).not.toHaveBeenCalled()
  expect(onMenu).not.toHaveBeenCalled()
  blocked = false
  target.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyX', cancelable: true }))
  expect(sink.down).toHaveBeenCalledWith('a', 1)
})
