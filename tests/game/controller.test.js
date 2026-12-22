import { test, expect } from 'vitest'
import { BTN, has, pressed, createLiveController } from '../../src/game/controller.js'

test('has and pressed (edge only)', () => {
  const m = BTN.a | BTN.up
  expect(has(m, 'a')).toBe(true); expect(has(m, 'b')).toBe(false)
  expect(pressed(BTN.a, 0, 'a')).toBe(true)
  expect(pressed(BTN.a, BTN.a, 'a')).toBe(false)
})
test('live controller tracks held buttons', () => {
  const c = createLiveController()
  c.down('left'); c.down('a'); expect(c.read()).toBe(BTN.left | BTN.a)
  c.up('left'); expect(c.read()).toBe(BTN.a)
  c.down('nonsense'); expect(c.read()).toBe(BTN.a)
  c.clear(); expect(c.read()).toBe(0)
})
test('a tap between two reads still registers once', () => {
  const c = createLiveController()
  c.down('a'); c.up('a')
  expect(c.read()).toBe(BTN.a)
  expect(c.read()).toBe(0)
})
