import { test, expect, vi } from 'vitest'
import { dpadDirections, stickDirections, mountTouchControls } from '../src/touch-controls.js'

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

function setup() {
  const root = document.createElement('div')
  const sink = { down: vi.fn(), up: vi.fn(), menu: vi.fn() }
  const controls = mountTouchControls(root, sink, { vibrate: false })
  for (const el of root.querySelectorAll('*')) el.setPointerCapture = () => {}
  return { root, sink, controls }
}

test('stick directions from thumb offset', () => {
  expect(stickDirections(4, -4)).toEqual([])
  expect(stickDirections(0, -9)).toEqual(['up']) // a small thumb movement is enough
  expect(stickDirections(0, -40)).toEqual(['up'])
  expect(stickDirections(40, 40).sort()).toEqual(['down', 'right'])
})

test('diagonals have wide slices (60 degrees), straight directions narrow ones (30)', () => {
  const at = (deg) => stickDirections(Math.cos((deg * Math.PI) / 180) * 30, -Math.sin((deg * Math.PI) / 180) * 30).sort()
  expect(at(0)).toEqual(['right'])
  expect(at(14)).toEqual(['right'])
  expect(at(16)).toEqual(['right', 'up'])
  expect(at(74)).toEqual(['right', 'up'])
  expect(at(76)).toEqual(['up'])
  expect(at(200)).toEqual(['down', 'left'])
  expect(at(255)).toEqual(['down', 'left'])
  expect(at(265)).toEqual(['down'])
  expect(at(346)).toEqual(['right'])
  expect(at(330)).toEqual(['down', 'right'])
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
