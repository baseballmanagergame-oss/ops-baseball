// Player sprites built from chunky rounded shapes and outlined in black. Original designs.
import { rgb } from './fb.js'

const OUTLINE = rgb('#000000')
const SKIN = rgb('#fcbc8c'), SKIN_D = rgb('#d88c58'), SHOE = rgb('#202020'), BELT = rgb('#202020')
const BAT = rgb('#e0a850'), BAT_D = rgb('#a06820'), GLOVE = rgb('#6a4420'), GEAR = rgb('#9a9aa8')

// Shapes are drawn on a w x h design grid; `scale` enlarges the result (outline stays 1 pixel).
export function shapeSprite(w, h, draw, scale = 1) {
  const W = Math.ceil(w * scale), H = Math.ceil(h * scale), k = scale
  const g = new Uint32Array(W * H)
  const set = (x, y, c) => { x = Math.floor(x); y = Math.floor(y); if (x >= 0 && y >= 0 && x < W && y < H) g[y * W + x] = c }
  const ellRaw = (cx, cy, rx, ry, c) => {
    const x0 = Math.max(0, Math.floor(cx - rx - 1)), x1 = Math.min(W - 1, Math.ceil(cx + rx + 1))
    const y0 = Math.max(0, Math.floor(cy - ry - 1)), y1 = Math.min(H - 1, Math.ceil(cy + ry + 1))
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry; if (dx * dx + dy * dy <= 1) g[y * W + x] = c }
  }
  const d = {
    ell(cx, cy, rx, ry, c) { ellRaw(cx * k, cy * k, rx * k, ry * k, c) },
    rect(x0, y0, x1, y1, c) { for (let y = Math.floor(y0 * k); y < Math.floor((y1 + 1) * k); y++) for (let x = Math.floor(x0 * k); x < Math.floor((x1 + 1) * k); x++) set(x, y, c) },
    line(x0, y0, x1, y1, thick, c) { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2 * k || 1; for (let i = 0; i <= n; i++) { const t = i / n; ellRaw((x0 + (x1 - x0) * t) * k, (y0 + (y1 - y0) * t) * k, (thick * k) / 2, (thick * k) / 2, c) } },
    px(x, y, c) { d.rect(Math.floor(x), Math.floor(y), Math.floor(x), Math.floor(y), c) },
  }
  draw(d)
  const out = new Uint32Array(g)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (g[y * W + x]) continue
    if ((x > 0 && g[y * W + x - 1]) || (x < W - 1 && g[y * W + x + 1]) || (y > 0 && g[(y - 1) * W + x]) || (y < H - 1 && g[(y + 1) * W + x])) out[y * W + x] = OUTLINE
  }
  return { w: W, h: H, data: out }
}

export function mirror(s) {
  const out = new Uint32Array(s.w * s.h)
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) out[y * s.w + x] = s.data[y * s.w + (s.w - 1 - x)]
  return { w: s.w, h: s.h, data: out }
}

export function blitSprite(fb, s, x, y) {
  x = Math.round(x); y = Math.round(y)
  for (let j = 0; j < s.h; j++) {
    const fy = y + j; if (fy < 0 || fy >= fb.h) continue
    for (let i = 0; i < s.w; i++) { const c = s.data[j * s.w + i]; const fx = x + i; if (c && fx >= 0 && fx < fb.w) fb.data[fy * fb.w + fx] = c }
  }
}

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16)
  const ch = (v) => Math.max(0, Math.min(255, Math.round(v * f)))
  return '#' + [ch((n >> 16) & 255), ch((n >> 8) & 255), ch(n & 255)].map((v) => v.toString(16).padStart(2, '0')).join('')
}
// Team uniform, kept to two readable colours: the uniform itself (jersey and pants, one colour) and the team colour
// (helmet or cap, sleeves, belt, number). Outlines separate the parts; no extra shading.
export function uniform(team) {
  const p = team.colors.primary, s = team.colors.secondary
  const base = lum(s) > lum(p) ? s : p, accent = base === s ? p : s
  return { cap: rgb(accent), capLight: rgb(shade(accent, 1.5)), trim: rgb(accent), sleeve: rgb(accent),
    jersey: rgb(base), jerseyShade: rgb(base), pants: rgb(base), pantsShade: rgb(base) }
}
const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return 0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255) }

// Batter seen from high behind the plate (right-handed; mirror for lefties). The shoulder line points at the pitcher,
// the front leg hides behind the back leg (only its toe shows), hands by the back shoulder, a sliver of cheek visible.
// Swing shape measured frame by frame from R.B.I. (the art is ours): the hands drop from the back shoulder to the
// belt and stay low; the bat lags flat behind them, comes down through toward the catcher, then finishes level
// out over the plate, then follows through up and around to finish wrapped behind the back shoulder.
const OX = 5
const POSES = {
  stance: { hands: [14, 23], end: [7, 4] },
  lag: { hands: [18, 27], end: [-4, 26], front: true, toe: 1, turn: 1 },
  through: { hands: [21, 27], end: [38, 42], front: true, toe: 2, turn: 1 },
  extend: { hands: [22, 26], end: [45, 25], front: true, toe: 2, turn: 2 },
  follow: { hands: [24, 21], end: [38, 3], front: true, toe: 3, turn: 2 },
  finish: { hands: [21, 13], end: [6, -1], toe: 3, turn: 2 },
  wrap: { hands: [15, 13], end: [-3, 25], toe: 3, turn: 2 },
  bunt: { hands: [20, 21], end: [41, 19], front: true, bunt: true },
}
export const BATTER_POSES = Object.keys(POSES)
export const BATTER_SCALE = 1.3
export const BATTER_ANCHOR = { x: (12.5 + OX) * BATTER_SCALE, y: 46 * BATTER_SCALE }   // feet, for the right-handed sprite

export function batterSprite(u, pose) {
  const p = POSES[pose]
  const [hx, hy] = p.hands, [ex, ey] = p.end, toe = p.toe ?? 0, turn = p.turn ?? 0
  return shapeSprite(50, 49, (d0) => {
    const d = { ell: (x, y, rx, ry, c) => d0.ell(x + OX, y, rx, ry, c), rect: (x0, y0, x1, y1, c) => d0.rect(x0 + OX, y0, x1 + OX, y1, c),
      line: (x0, y0, x1, y1, w, c) => d0.line(x0 + OX, y0, x1 + OX, y1, w, c), px: (x, y, c) => d0.px(x + OX, y, c) }
    const bat = () => { d.line(hx, hy, ex, ey, 4, BAT); d.line(hx, hy, hx + (ex - hx) * 0.18, hy + (ey - hy) * 0.18, 3, BAT_D) }   // long bat, darker handle
    if (!p.front) bat()
    d.rect(15 + toe, 31, 21 + toe, 38, u.pants); d.ell(21.5 + toe, 39.5, 2.6, 1.6, SHOE)   // front leg: only the toe shows
    d.rect(9, 32, 17, 41, u.pants); d.rect(9, 39, 17, 41, u.sleeve); d.ell(12.5, 44, 6, 3, SHOE) // back leg and right shoe
    d.ell(16, 31.5, 7.5, 4.5, u.pants)
    d.rect(10, 27, 22, 28, u.trim)
    d.ell(16.5 + turn * 0.5, 20.5, 7, 8.5, u.jersey)   // torso turns open on the swing
    if (turn < 2) { d.rect(14, 19, 17, 19, u.trim); d.rect(17, 20, 17, 21, u.trim); d.rect(16, 22, 16, 23, u.trim); d.rect(15, 24, 15, 25, u.trim) } // number
    d.ell(20.5 + turn, 14, 2.4, 2.2, u.sleeve); d.line(20.5 + turn, 14.5, hx + 1.5, hy + 1, 3, u.sleeve) // front arm
    d.ell(11.5 + turn, 16, 2.6, 2.4, u.sleeve); d.line(11.5 + turn, 16.5, hx, hy, 3, u.sleeve)                 // back arm
    if (p.front) bat()
    if (p.bunt) { d.ell(hx, hy, 2.4, 2.1, SKIN); d.ell(hx + 6, hy - 0.5, 2.4, 2.1, SKIN) }
    else { d.ell(hx, hy - 0.5, 2.4, 2.1, SKIN); d.ell(hx + 1.6, hy + 1.4, 2.4, 2.1, SKIN); d.px(hx - 1, hy, SKIN_D) }
    d.ell(18.5, 8.5, 6.5, 6, u.cap); d.ell(16.5, 6.5, 2.6, 1.8, u.capLight)              // helmet from behind
    d.ell(24, 11.5, 1.6, 2.4, SKIN)                                                       // cheek sliver toward the pitcher
    d.rect(21, 4, 25, 5, u.cap); d.px(26, 4, u.cap)                                       // brim
    d.ell(22, 11, 2, 2.4, u.cap)                                                          // ear flap
    d.rect(16, 14, 20, 14, SKIN_D)
  }, BATTER_SCALE)
}

// Pitcher facing the camera (right-handed: throwing arm on the screen's left).
// Delivery: set -> kick (leg up, hands high) -> stride (arm back) -> release -> follow (bent over).
export const PITCHER_POSES = ['set', 'kick', 'stride', 'release', 'follow']
export const PITCHER_SCALE = 0.77
export const PITCHER_ANCHOR = { x: 13 * PITCHER_SCALE, y: 32 * PITCHER_SCALE }
// Each pitcher gets a face from his name: brows, eyes, and maybe a moustache or beard. Scowls on the mound.
export function faceOf(name = '') {
  let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return { hair: h % 3, brow: (h >> 2) % 2, tache: (h >> 3) % 3 === 0, beard: (h >> 5) % 5 === 0, dark: (h >> 7) % 4 === 0 }
}
const HAIR = [rgb('#3a2414'), rgb('#141414'), rgb('#9a5a20')]
export function pitcherSprite(u, pose, face = faceOf()) {
  return shapeSprite(27, 34, (d) => {
    const C = 13
    const bend = pose === 'follow' ? 3 : 0
    // legs
    if (pose === 'kick') { d.rect(C - 3, 22, C, 30, u.pants); d.ell(C - 1.5, 31, 2.6, 1.5, SHOE); d.ell(C + 3, 19, 3.5, 2.5, u.pants); d.rect(C + 4, 19, C + 6, 24, u.pants); d.ell(C + 5, 25, 2, 1.4, SHOE) }
    else if (pose === 'stride' || pose === 'release' || pose === 'follow') { d.rect(C - 7, 22, C - 4, 30, u.pants); d.ell(C - 5.5, 31, 2.6, 1.5, SHOE); d.rect(C + 2, 22, C + 6, 29, u.pants); d.ell(C + 5, 30, 2.6, 1.5, SHOE) }
    else { d.rect(C - 4, 22, C - 1, 30, u.pants); d.rect(C + 1, 22, C + 4, 30, u.pants); d.ell(C - 2.5, 31, 2.6, 1.5, SHOE); d.ell(C + 3, 31, 2.6, 1.5, SHOE) }
    // body
    d.ell(C, 16 + bend, 6, 7, u.jersey); d.rect(C - 5, 21, C + 5, 22, BELT); d.rect(C - 1, 12 + bend, C, 19, u.trim)
    // arms and hands
    if (pose === 'set') { d.line(C - 5, 13, C - 1, 15, 3, u.sleeve); d.line(C + 5, 13, C + 1, 15, 3, u.sleeve); d.ell(C, 15, 2.6, 2.2, GLOVE) }
    else if (pose === 'kick') { d.line(C - 5, 12, C - 2, 6, 3, u.sleeve); d.line(C + 5, 12, C + 2, 6, 3, u.sleeve); d.ell(C, 4.5, 3, 2.2, GLOVE) }
    else if (pose === 'stride') { d.line(C - 5, 12, C - 10, 5, 3, u.sleeve); d.ell(C - 10.5, 3.5, 1.8, 1.8, SKIN); d.px(C - 11, 2, rgb('#ffffff')); d.line(C + 5, 12, C + 10, 12, 3, u.sleeve); d.ell(C + 11, 12, 2.4, 2, GLOVE) }
    else if (pose === 'release') { d.line(C - 5, 12, C - 2, 6, 3, u.sleeve); d.ell(C - 1.5, 5, 1.8, 1.8, SKIN); d.line(C + 5, 12, C + 8, 18, 3, u.sleeve); d.ell(C + 8.5, 19, 2.4, 2, GLOVE) }
    else { d.line(C - 5, 13 + bend, C + 5, 24, 3, u.sleeve); d.ell(C + 6, 25, 1.8, 1.8, SKIN); d.line(C + 5, 12 + bend, C + 9, 17, 3, u.sleeve); d.ell(C + 9.5, 18, 2.4, 2, GLOVE) }
    // head
    const skin = face.dark ? SKIN_D : SKIN, y = bend
    d.ell(C, 8 + y, 4, 4.3, skin); d.ell(C, 5 + y, 4.6, 2.6, u.cap); d.rect(C - 4, 6 + y, C + 4, 6 + y, u.cap)   // head and cap
    d.px(C - 4, 8 + y, HAIR[face.hair]); d.px(C + 3, 8 + y, HAIR[face.hair])                                        // sideburns
    d.rect(C - 3, 7 + y, C - 1, 7 + y, HAIR[face.hair]); d.rect(C + 1, 7 + y, C + 2, 7 + y, HAIR[face.hair])          // brows
    if (face.brow) { d.px(C - 1, 8 + y, HAIR[face.hair]); d.px(C + 1, 8 + y, HAIR[face.hair]) }                       // scowl
    d.px(C - 2, 8 + y, OUTLINE); d.px(C + 1, 8 + y, OUTLINE)                                                          // eyes
    if (face.tache) d.rect(C - 2, 10 + y, C + 1, 10 + y, HAIR[face.hair])
    if (face.beard) { d.rect(C - 3, 10 + y, C + 2, 11 + y, HAIR[face.hair]); d.px(C - 1, 10 + y, skin) }
    else d.rect(C - 1, 11 + y, C, 11 + y, SKIN_D)                                                                     // mouth
  }, PITCHER_SCALE)
}

// Catcher crouched, seen from behind (mostly below the bottom edge: only the helmet and back show).
export const CATCHER_SCALE = 1.2
export const CATCHER_ANCHOR = { x: 12 * CATCHER_SCALE, y: 15 * CATCHER_SCALE }
export function catcherSprite(u) {
  return shapeSprite(25, 17, (d) => {
    d.ell(12, 10, 9, 5, GEAR); d.ell(12, 10, 7.5, 4, u.jersey)
    d.ell(12, 4.5, 5.5, 4, u.cap)
    d.ell(4, 14, 3, 2, SHOE); d.ell(20, 14, 3, 2, SHOE)
  }, CATCHER_SCALE)
}
