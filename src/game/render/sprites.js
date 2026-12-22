// Player sprites built from chunky rounded shapes and outlined in black. Original designs.
import { rgb } from './fb.js'

const OUTLINE = rgb('#000000')
const SKIN = rgb('#fcbc8c'), SKIN_D = rgb('#d88c58'), SHOE = rgb('#202020'), BELT = rgb('#202020')
const BAT = rgb('#e0a850'), BAT_D = rgb('#a06820'), GLOVE = rgb('#6a4420'), GEAR = rgb('#9a9aa8')

export function shapeSprite(w, h, draw) {
  const g = new Uint32Array(w * h)
  const set = (x, y, c) => { x = Math.floor(x); y = Math.floor(y); if (x >= 0 && y >= 0 && x < w && y < h) g[y * w + x] = c }
  const d = {
    ell(cx, cy, rx, ry, c) { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry; if (dx * dx + dy * dy <= 1) g[y * w + x] = c } },
    rect(x0, y0, x1, y1, c) { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, c) },
    line(x0, y0, x1, y1, thick, c) { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2 || 1; for (let i = 0; i <= n; i++) { const t = i / n; d.ell(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, thick / 2, thick / 2, c) } },
    px: set,
  }
  draw(d)
  const out = new Uint32Array(g)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (g[y * w + x]) continue
    if ((x > 0 && g[y * w + x - 1]) || (x < w - 1 && g[y * w + x + 1]) || (y > 0 && g[(y - 1) * w + x]) || (y < h - 1 && g[(y + 1) * w + x])) out[y * w + x] = OUTLINE
  }
  return { w, h, data: out }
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
// Team uniform: cap and trim in the primary colour, jersey in the secondary.
export function uniform(team) {
  const p = team.colors.primary, s = team.colors.secondary
  return { cap: rgb(p), capLight: rgb(shade(p, 1.6)), trim: rgb(p), jersey: rgb(s), jerseyShade: rgb(shade(s, 0.78)), pants: rgb('#e8e8f0'), pantsShade: rgb('#a8a8c0') }
}

// Batter seen from high behind the plate (right-handed; mirror for lefties). The shoulder line points at the pitcher,
// the front leg hides behind the back leg (only its toe shows), hands by the back shoulder, a sliver of cheek visible.
const POSES = {
  stance: { hands: [14, 17], end: [10, 2] },
  load: { hands: [12, 18], end: [5, 5] },
  swing1: { hands: [16, 21], end: [2, 22] },
  swing2: { hands: [20, 20], end: [36, 19], front: true },
  swing3: { hands: [23, 13], end: [13, 3] },
  bunt: { hands: [20, 18], end: [36, 17], front: true, bunt: true },
}
export const BATTER_POSES = Object.keys(POSES)
export const BATTER_ANCHOR = { x: 12.5, y: 46 }   // feet, for the right-handed sprite

export function batterSprite(u, pose) {
  const p = POSES[pose]
  const [hx, hy] = p.hands, [ex, ey] = p.end
  return shapeSprite(39, 49, (d) => {
    if (!p.front) { d.line(hx, hy, ex, ey, 3, BAT); d.ell(hx + 1, hy + 1.5, 1.6, 1.4, BAT_D) }
    d.rect(15, 31, 21, 38, u.pantsShade); d.ell(21.5, 39.5, 2.6, 1.6, SHOE)             // front leg: only the toe shows
    d.rect(9, 32, 17, 41, u.pants); d.rect(9, 37, 11, 41, u.pantsShade); d.ell(12.5, 44, 6, 3, SHOE) // back leg and right shoe
    d.ell(16, 31.5, 7.5, 4.5, u.pants); d.ell(11.5, 33, 3, 2.5, u.pantsShade)
    d.rect(10, 27, 22, 28, BELT)
    d.ell(16.5, 20.5, 7, 8.5, u.jersey); d.ell(12, 22.5, 3.2, 6, u.jerseyShade)          // torso
    d.rect(14, 19, 17, 19, u.trim); d.rect(17, 20, 17, 21, u.trim); d.rect(16, 22, 16, 23, u.trim); d.rect(15, 24, 15, 25, u.trim) // number
    d.ell(21, 13.5, 3, 2.6, u.jerseyShade); d.line(21, 14, hx + 1.5, hy + 1.5, 3.5, u.jerseyShade) // front arm
    d.ell(11, 16.5, 3.5, 3, u.jersey); d.line(11, 16.5, hx, hy, 3.5, u.jersey)                 // back arm
    if (p.front) d.line(hx, hy, ex, ey, 3, BAT)
    if (p.bunt) { d.ell(hx, hy, 2.4, 2.1, SKIN); d.ell(hx + 6, hy - 0.5, 2.4, 2.1, SKIN) }
    else { d.ell(hx, hy - 0.5, 2.5, 2.2, SKIN); d.ell(hx + 1.8, hy + 1.6, 2.5, 2.2, SKIN); d.px(hx - 1, hy, SKIN_D) }
    d.ell(18.5, 8.5, 6.5, 6, u.cap); d.ell(16.5, 6.5, 2.6, 1.8, u.capLight)              // helmet from behind
    d.ell(24, 11.5, 1.6, 2.4, SKIN)                                                       // cheek sliver toward the pitcher
    d.rect(21, 4, 25, 5, u.cap); d.px(26, 4, u.cap)                                       // brim
    d.ell(22, 11, 2, 2.4, u.cap)                                                          // ear flap
    d.rect(16, 14, 20, 14, SKIN_D)
  })
}

// Pitcher facing the camera. Poses: set, windup, release.
export const PITCHER_ANCHOR = { x: 13, y: 32 }
export function pitcherSprite(u, pose) {
  return shapeSprite(27, 34, (d) => {
    const C = 13
    if (pose === 'windup') { d.rect(C - 4, 21, C - 1, 30, u.pants); d.ell(C + 3, 20, 3.5, 2.5, u.pants) }
    else if (pose === 'release') { d.rect(C - 6, 22, C - 3, 30, u.pants); d.rect(C + 2, 22, C + 5, 28, u.pants) }
    else { d.rect(C - 4, 22, C - 1, 30, u.pants); d.rect(C + 1, 22, C + 4, 30, u.pants) }
    d.ell(pose === 'release' ? C - 4.5 : C - 2.5, 31, 2.6, 1.5, SHOE)
    if (pose !== 'windup') d.ell(pose === 'release' ? C + 4 : C + 3, pose === 'release' ? 29 : 31, 2.6, 1.5, SHOE)
    d.ell(C, 16, 6, 7, u.jersey); d.rect(C - 5, 21, C + 5, 22, BELT); d.rect(C - 1, 12, C, 19, u.trim)
    if (pose === 'set') d.ell(C, 15, 2.6, 2.2, GLOVE)
    else if (pose === 'windup') { d.line(C - 5, 12, C - 2, 4, 3, u.jersey); d.line(C + 5, 12, C + 2, 4, 3, u.jersey); d.ell(C, 2.5, 3, 2.2, GLOVE) }
    else { d.line(C + 5, 12, C + 9, 20, 3, u.jersey); d.ell(C + 9, 21, 1.8, 1.8, SKIN); d.line(C - 5, 12, C - 9, 15, 3, u.jersey); d.ell(C - 9.5, 15.5, 2.4, 2, GLOVE) }
    d.ell(C, 7.5, 4, 4, SKIN); d.ell(C, 5, 4.4, 2.6, u.cap); d.rect(C - 3, 6, C + 3, 6, u.cap)
    d.px(C - 2, 8, OUTLINE); d.px(C + 1, 8, OUTLINE)
  })
}

// Catcher crouched, seen from behind.
export const CATCHER_ANCHOR = { x: 12, y: 15 }
export function catcherSprite(u) {
  return shapeSprite(25, 17, (d) => {
    d.ell(12, 10, 9, 5, GEAR); d.ell(12, 10, 7.5, 4, u.jersey)
    d.ell(12, 4.5, 5.5, 4, u.cap)
    d.ell(4, 14, 3, 2, SHOE); d.ell(20, 14, 3, 2, SHOE)
  })
}
