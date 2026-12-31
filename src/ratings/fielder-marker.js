// Active-fielder marker: a small ring at the feet of the fielder the human controls during a ball in play,
// drawn over the game picture. Which fielder: assisted fielding's CTRL byte (src/patches/assist-fielding.js); with
// assisted fielding off nothing is marked (in the original game every fielder follows the pad). Positions and
// camera: FIELD in rbi-layout.js. update() runs once per animation frame and reads a few RAM bytes.
import { RAM, FIELD, PLAYING_MODE } from './rbi-layout.js'
import { ASSIST } from '../patches/assist-fielding.js'

const NES_W = 256
const SHOWN_LINES = 224 // RetroArch shows lines 8-231
const FIRST_LINE = 8
const PICTURE_ASPECT = 64 / 49 // NES pixels are drawn 8:7 wide
// How far (NES pixels) below the record's point the ring is centred: the record's point is at the fielder's waist;
// his feet end about 6 px lower (measured on the PC, see the notes).
export const FEET_DROP = 5

const EDGE = 6 // NES pixels: the ring needs this much picture around its centre to show whole

const word = (read, a) => read(a) | (read(a + 1) << 8)

// { code, x, y } in NES screen pixels, or null when nothing should be marked.
export function controlledFielder(read) {
  if (read(RAM.mode) !== PLAYING_MODE || read(RAM.timeout) === 1) return null
  if (!read(ASSIST.PLAY)) return null
  const code = read(ASSIST.CTRL)
  if (code < FIELD.codes[0] || code > FIELD.codes[1]) return null
  const fielding = read(RAM.battingSide) ? 0 : 1
  if (read(RAM.controller[fielding]) !== 0) return null // the computer fields (also WATCH)
  const rec = word(read, FIELD.pointers + 2 * code)
  if (rec >> 8 !== FIELD.recordPage) return null
  const x = word(read, rec + FIELD.h) - word(read, FIELD.camH)
  const y = FIELD.screenTop - word(read, rec + FIELD.u) + word(read, FIELD.camU)
  return { code, x, y }
}

// The game picture inside the canvas: RetroArch fits the 8:7 picture and centres it.
export function pictureRect(c) {
  const height = Math.min(c.height, c.width / PICTURE_ASPECT)
  const width = height * PICTURE_ASPECT
  return { left: c.left + (c.width - width) / 2, top: c.top + (c.height - height) / 2, width, height }
}

export function toPage(pic, x, y) {
  return { x: pic.left + (x * pic.width) / NES_W, y: pic.top + ((y - FIRST_LINE) * pic.height) / SHOWN_LINES }
}

// el: the ring (absolutely positioned at the page origin, centred on its own point by CSS). getRead(): a RAM
// read function or null. update() returns true when it moved or showed / hid the ring.
export function createFielderMarker({ el, canvas, getRead, enabled = () => true, assist = true }) {
  let last = null // 'hidden' or the transform last written
  const set = (v) => {
    if (v === last) return false
    last = v
    if (v === 'hidden') el.hidden = true
    else { el.style.transform = v; el.hidden = false }
    return true
  }
  return {
    update() {
      const read = assist && enabled() ? getRead() : null
      const f = read ? controlledFielder(read) : null
      if (!f) return set('hidden')
      const x = f.x, y = f.y + FEET_DROP
      if (x < EDGE || x > NES_W - EDGE || y < FIRST_LINE + EDGE || y > FIRST_LINE + SHOWN_LINES - EDGE) return set('hidden')
      const p = toPage(pictureRect(canvas.getBoundingClientRect()), x, y)
      return set(`translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`)
    },
    hide() { set('hidden') },
  }
}
