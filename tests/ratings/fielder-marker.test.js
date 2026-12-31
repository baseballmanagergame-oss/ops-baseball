import { describe, it, expect } from 'vitest'
import { RAM, FIELD, PLAYING_MODE } from '../../src/ratings/rbi-layout.js'
import { ASSIST } from '../../src/patches/assist-fielding.js'
import { controlledFielder, pictureRect, toPage, createFielderMarker, FEET_DROP } from '../../src/ratings/fielder-marker.js'

// Synthetic RAM: team A bats (side 0), so team B (side 1) fields; human on side 1 in this setup.
function ram({ ctrl = 9, play = 1, u = 200, h = 300, camU = 60, camH = 200, side = 0, humans = [false, true], timeout = 0, mode = PLAYING_MODE } = {}) {
  const m = new Uint8Array(0x800)
  m[RAM.mode] = mode; m[RAM.battingSide] = side ? 0x10 : 0; m[RAM.timeout] = timeout
  m[RAM.controller[0]] = humans[0] ? 0 : 0x80; m[RAM.controller[1]] = humans[1] ? 0 : 0x80
  m[ASSIST.CTRL] = ctrl; m[ASSIST.PLAY] = play
  const rec = 0x490
  m[FIELD.pointers + 2 * 9] = rec & 0xff; m[FIELD.pointers + 2 * 9 + 1] = rec >> 8
  m[rec + FIELD.u] = u & 0xff; m[rec + FIELD.u + 1] = u >> 8
  m[rec + FIELD.h] = h & 0xff; m[rec + FIELD.h + 1] = h >> 8
  m[FIELD.camU] = camU & 0xff; m[FIELD.camU + 1] = camU >> 8
  m[FIELD.camH] = camH & 0xff; m[FIELD.camH + 1] = camH >> 8
  return m
}
const read = (m) => (a) => m[a]

describe('controlledFielder', () => {
  it('screen position of the fielder the human controls (NES pixels)', () => {
    expect(controlledFielder(read(ram()))).toEqual({ code: 9, x: 100, y: 235 - 200 + 60 })
  })
  it('16-bit positions and camera', () => {
    expect(controlledFielder(read(ram({ h: 0x1f0, camH: 0x100, u: 0x150, camU: 0x100 })))).toMatchObject({ x: 0xf0, y: 235 - 0x150 + 0x100 })
  })
  it('nothing when no play, no CTRL, the computer fields, a timeout, a menu, or the pointer is not a record', () => {
    expect(controlledFielder(read(ram({ play: 0 })))).toBeNull()
    expect(controlledFielder(read(ram({ ctrl: 0 })))).toBeNull()
    expect(controlledFielder(read(ram({ ctrl: 14 })))).toBeNull()
    expect(controlledFielder(read(ram({ humans: [true, false] })))).toBeNull() // the human bats
    expect(controlledFielder(read(ram({ humans: [false, false] })))).toBeNull() // WATCH
    expect(controlledFielder(read(ram({ timeout: 1 })))).toBeNull()
    expect(controlledFielder(read(ram({ mode: 14 })))).toBeNull()
    const m = ram(); m[FIELD.pointers + 2 * 9 + 1] = 0x05
    expect(controlledFielder(read(m))).toBeNull()
  })
  it('2P: the fielding side is the human one either way', () => {
    expect(controlledFielder(read(ram({ humans: [true, true] })))).not.toBeNull()
    expect(controlledFielder(read(ram({ humans: [true, true], side: 1 })))).not.toBeNull()
  })
})

describe('picture geometry', () => {
  it('the 8:7 picture is centred in the canvas, 224 lines tall', () => {
    const close = (a, b) => Object.keys(b).forEach((k) => expect(a[k]).toBeCloseTo(b[k], 6))
    close(pictureRect({ left: 0, top: 0, width: 1000, height: 490 }), { left: (1000 - 640) / 2, top: 0, width: 640, height: 490 })
    close(pictureRect({ left: 0, top: 10, width: 640, height: 1000 }), { left: 0, top: 10 + (1000 - 490) / 2, width: 640, height: 490 })
  })
  it('NES pixel to page pixel (line 8 is the top of the picture)', () => {
    const pic = { left: 100, top: 0, width: 512, height: 448 }
    expect(toPage(pic, 0, 8)).toEqual({ x: 100, y: 0 })
    expect(toPage(pic, 128, 120)).toEqual({ x: 100 + 256, y: 224 })
  })
})

describe('createFielderMarker', () => {
  const setup = (opts = {}) => {
    document.body.innerHTML = '<div id="stage"><canvas></canvas></div><div id="mk"></div>'
    const el = document.querySelector('#mk')
    const canvas = document.querySelector('canvas')
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 512, height: 448 })
    let m = ram()
    const marker = createFielderMarker({ el, canvas, getRead: () => (m ? read(m) : null), ...opts })
    return { el, marker, set: (x) => { m = x } }
  }
  it('places the ring at the fielder\'s feet and hides it when there is nothing to mark', () => {
    const { el, marker, set } = setup()
    marker.update()
    expect(el.hidden).toBe(false)
    const p = toPage(pictureRect({ left: 0, top: 0, width: 512, height: 448 }), 100, 235 - 200 + 60 + FEET_DROP)
    expect(el.style.transform).toBe(`translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`)
    set(ram({ ctrl: 0 })); marker.update()
    expect(el.hidden).toBe(true)
    set(null); marker.update()
    expect(el.hidden).toBe(true)
  })
  it('hidden when the fielder is off the picture or on its edge (the ring would be cut)', () => {
    const { el, marker, set } = setup()
    set(ram({ u: 300, camU: 300 - 235 + 8 + 2 - FEET_DROP })) // feet 2 lines below the top edge: not whole
    marker.update()
    expect(el.hidden).toBe(true)
    set(ram({ h: 200 + 1, camH: 200 })); marker.update() // 1 px from the left edge
    expect(el.hidden).toBe(true)
    set(ram()); marker.update()
    expect(el.hidden).toBe(false)
  })
  it('off when the switch is off or assisted fielding is off', () => {
    const a = setup({ enabled: () => false }); a.marker.update(); expect(a.el.hidden).toBe(true)
    const b = setup({ assist: false }); b.marker.update(); expect(b.el.hidden).toBe(true)
  })
  it('only touches the DOM when the position changes', () => {
    const { el, marker } = setup()
    expect(marker.update()).toBe(true)
    expect(marker.update()).toBe(false) // same spot: no DOM write
    expect(el.hidden).toBe(false)
  })
})
