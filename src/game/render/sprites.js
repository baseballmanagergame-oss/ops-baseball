// Player sprites built from chunky rounded shapes and outlined in black. Original designs.
import { rgb } from './fb.js'

const OUTLINE = rgb('#000000')
const STIRRUP = rgb('#f4f4f4')
const SKIN = rgb('#fcbc8c'), SKIN_D = rgb('#d88c58'), SHOE = rgb('#202020'), BELT = rgb('#202020')
const BAT = rgb('#e0a850'), BAT_D = rgb('#a06820'), LABEL = rgb('#c08638'), GLOVE = rgb('#6a4420'), GEAR = rgb('#9a9aa8')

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
    // Thin oval outline (a ring one pixel wide) with its long axis along (ux, uy).
    ring(cx, cy, a, b, ux, uy, c) {
      cx *= k; cy *= k; a *= k; b *= k
      const R = Math.ceil(Math.max(a, b)) + 1
      for (let y = Math.floor(cy - R); y <= cy + R; y++) for (let x = Math.floor(cx - R); x <= cx + R; x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy, u = (dx * ux + dy * uy) / a, v = (-dx * uy + dy * ux) / b, r = u * u + v * v
        if (r <= 1.15 && r >= 0.35) set(x, y, c)
      }
    },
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
  stance: { hands: [14, 23], end: [7, 4], batLast: true },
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

function armTwoTone(d, sx, sy, hx, hy, u, edged, edge = 4.6) {
  const ex = sx + (hx - sx) * 0.5, ey = sy + (hy - sy) * 0.5
  if (edged) { d.line(sx, sy, hx, hy, edge, OUTLINE); d.ell(sx, sy, edge / 2 + 0.6, edge / 2 + 0.4, OUTLINE) }
  d.ell(sx, sy, 2.5, 2.3, u.jersey); d.line(sx, sy, ex, ey, 3, u.jersey); d.line(ex, ey, hx, hy, 3, u.sleeve)
}

export function batterSprite(u, pose) {
  const p = POSES[pose]
  const [hx, hy] = p.hands, [ex, ey] = p.end, toe = p.toe ?? 0, turn = p.turn ?? 0
  return shapeSprite(50, 49, (d0) => {
    const d = { ell: (x, y, rx, ry, c) => d0.ell(x + OX, y, rx, ry, c), rect: (x0, y0, x1, y1, c) => d0.rect(x0 + OX, y0, x1 + OX, y1, c),
      line: (x0, y0, x1, y1, w, c) => d0.line(x0 + OX, y0, x1 + OX, y1, w, c), px: (x, y, c) => d0.px(x + OX, y, c),
      ring: (cx, cy, a, b, ux, uy, c) => d0.ring(cx + OX, cy, a, b, ux, uy, c) }
    // One-piece bat: thin handle with a knob, wider barrel, and an oval maker's label on the barrel.
    const at = (k) => [hx + (ex - hx) * k, hy + (ey - hy) * k]
    const bat = () => {
      const len = Math.hypot(ex - hx, ey - hy) || 1, ux = (ex - hx) / len, uy = (ey - hy) / len
      d.ell(hx - ux * 1.5, hy - uy * 1.5, 1.6, 1.6, BAT)                 // knob
      d.line(hx - ux * 1.5, hy - uy * 1.5, ...at(0.5), 2.6, BAT)          // handle
      d.line(...at(0.4), ...at(0.97), 4.4, BAT)                            // barrel
      d.ring(...at(0.68), 2.4, 1.1, ux, uy, LABEL)                          // thin oval maker's label
    }
    if (!p.front && !p.batLast) bat()
    // Front leg: only its lower part and toe show past the back leg. Knickers to mid-calf, then team stirrups.
    d.rect(15 + toe, 31, 21 + toe, 35, u.pants); d.rect(16 + toe, 36, 20 + toe, 38, u.sleeve); d.ell(21.5 + toe, 39.5, 2.6, 1.6, u.cap)
    d.line(15 + toe, 31, 15 + toe, 38, 1, OUTLINE)                                          // edge where the legs overlap
    // Back leg: knickers, stirrup sock with its white cut-out, shoe in the helmet colour.
    d.rect(9, 32, 17, 37, u.pants); d.rect(9, 38, 17, 41, u.sleeve); d.rect(12, 40, 14, 41, STIRRUP); d.ell(12.5, 44, 6, 3, u.cap)
    d.ell(16, 31.5, 6.5, 4.5, u.pants)                                                       // seat
    d.ell(16.5 + turn * 0.5, 20.5, 7, 7.5, u.jersey)                                         // torso turns open on the swing
    d.rect(11, 27, 21, 28, u.trim); d.rect(15, 27, 16, 28, BELT)                             // belt across a narrow waist, with buckle
    d.line(17, 30, 17, 37, 1, OUTLINE)                                                      // crease between the legs
    if (turn < 2) { d.rect(14, 19, 17, 19, u.trim); d.rect(17, 20, 17, 21, u.trim); d.rect(16, 22, 16, 23, u.trim); d.rect(15, 24, 15, 25, u.trim) } // number
    // Arms: jersey sleeve on the upper arm, team-colour undershirt on the forearm. The back arm is nearest the
    // camera, so it is drawn last with a dark edge to keep the two arms apart.
    armTwoTone(d, 20.5 + turn, 14.5, hx + 1.5, hy + 1, u, false)   // front arm
    armTwoTone(d, 11.5 + turn, 16.5, hx, hy, u, true)              // back arm
    if (p.front) bat()
    if (p.bunt) { d.ell(hx, hy, 2.4, 2.1, SKIN); d.ell(hx + 6, hy - 0.5, 2.4, 2.1, SKIN) }
    else { d.ell(hx, hy - 0.5, 2.4, 2.1, SKIN); d.ell(hx + 1.6, hy + 1.4, 2.4, 2.1, SKIN); d.px(hx - 1, hy, SKIN_D) }
    d.ell(18.5, 8.5, 6.5, 6, u.cap); d.ell(16.5, 6.5, 2.6, 1.8, u.capLight)              // helmet from behind
    d.ell(24, 11.5, 1.6, 2.4, SKIN)                                                       // cheek sliver toward the pitcher
    d.rect(21, 4, 25, 5, u.cap); d.px(26, 4, u.cap)                                       // brim
    d.ell(22, 11, 2, 2.4, u.cap)                                                          // ear flap
    d.rect(16, 14, 20, 14, SKIN_D)
    if (p.batLast) { bat(); d.ell(hx, hy - 0.5, 2.4, 2.1, SKIN); d.ell(hx + 1.6, hy + 1.4, 2.4, 2.1, SKIN) }   // stance: bat over everything but the gripping hands
  }, BATTER_SCALE)
}

// Pitcher facing the camera (right-handed: throwing arm on the screen's left).
// Recorded from R.B.I. (art is ours): the personality is in a big, exaggerated delivery: hands high over the head,
// a high leg kick, a long low stride with the ball shown behind him, a tall over-the-top release, then a deep
// follow-through that ends in a fielding crouch a step in front of the rubber.
export const PITCHER_POSES = ['set', 'rock', 'kick', 'stride', 'release', 'follow', 'ready']
export const PITCHER_SCALE = 0.9
export const PITCHER_ANCHOR = { x: 18 * PITCHER_SCALE, y: 40 * PITCHER_SCALE }
// Each pitcher gets a face from his name: brows, eyes, and maybe a moustache or beard. Scowls on the mound.
export function faceOf(name = '') {
  let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return { hair: h % 3, brow: (h >> 2) % 2, tache: (h >> 3) % 3 === 0, beard: (h >> 5) % 5 === 0, dark: (h >> 7) % 4 === 0 }
}
const HAIR = [rgb('#3a2414'), rgb('#141414'), rgb('#9a5a20')]
const BALL_W = rgb('#ffffff')
export function pitcherSprite(u, pose, face = faceOf()) {
  return shapeSprite(37, 42, (d0) => {
    const OY = 4   // room above for the hands and ball over the head
    const d = { ell: (x, y, rx, ry, c) => d0.ell(x, y + OY, rx, ry, c), rect: (x0, y0, x1, y1, c) => d0.rect(x0, y0 + OY, x1, y1 + OY, c),
      line: (x0, y0, x1, y1, w, c) => d0.line(x0, y0 + OY, x1, y1 + OY, w, c), px: (x, y, c) => d0.px(x, y + OY, c) }
    const C = 18
    // Same rules as the batter: every limb has a dark edge so it reads against the body, knickers over
    // team stirrups, shoes in the cap colour, a narrow visible belt, a glove with its own outline.
    const leg = (hx, hy, fx, fy) => {
      d.line(hx, hy, fx, fy - 1, 5.6, OUTLINE); d.line(hx, hy, fx, fy - 1, 3.2, u.pants)
      const kx = hx + (fx - hx) * 0.7, ky = hy + (fy - hy) * 0.7
      d.line(kx, ky, fx, fy - 2, 3.2, u.sleeve); d.px(fx, fy - 3, STIRRUP); d.ell(fx + 0.5, fy, 2.6, 1.5, u.cap)
    }
    const arm = (sx, sy, hx, hy) => { armTwoTone(d, sx, sy, hx, hy, u, true, 5.6); d.ell(hx, hy, 2.4, 2.4, OUTLINE); d.ell(hx, hy, 1.6, 1.6, SKIN) }
    const glove = (sx, sy, hx, hy) => { armTwoTone(d, sx, sy, hx, hy, u, true, 5.6); d.ell(hx, hy, 3.6, 3.2, OUTLINE); d.ell(hx, hy, 2.7, 2.3, GLOVE) }
    const body = (cx, cy, rx = 6, ry = 7) => { d.ell(cx, cy, rx, ry, u.jersey); d.rect(cx - 1, cy - ry + 2, cx - 1, cy + ry - 3, u.trim); d.rect(cx - rx + 2, cy + ry - 2, cx + rx - 2, cy + ry - 2, u.trim); d.px(cx - 1, cy + ry - 2, BELT) }
    let hx = C, hy = 8
    if (pose === 'set') {
      leg(C - 3, 23, C - 4, 35); leg(C + 3, 23, C + 4, 35); body(C, 17)
      arm(C - 6, 12, C - 2, 18); glove(C + 6, 12, C + 2, 17)
    } else if (pose === 'rock') {                    // hands up over the head
      leg(C - 3, 23, C - 4, 35); leg(C + 3, 23, C + 4, 35); body(C, 17)
      arm(C - 6, 12, C - 3, 1); glove(C + 6, 12, C + 2, 1); hy = 8
    } else if (pose === 'kick') {                    // body turned, glove-side knee up high
      leg(C - 1, 23, C - 2, 35); d.line(C + 2, 22, C + 9, 17, 3.4, u.pants); d.line(C + 9, 17, C + 10, 24, 3.4, u.pants); d.ell(C + 10.5, 25.5, 2.4, 1.4, u.cap)
      body(C - 1, 17, 5, 7); arm(C - 5, 13, C, 15); glove(C + 3, 13, C + 1, 14); hx = C - 1
    } else if (pose === 'stride') {                  // long, low stride; ball held back behind him
      leg(C - 2, 26, C - 12, 35); leg(C + 2, 26, C + 11, 35); body(C, 21, 6.5, 6.5)
      arm(C - 5, 17, C - 14, 12); d.ell(C - 15, 10.5, 1.6, 1.6, BALL_W); glove(C + 5, 17, C + 11, 18); hy = 12
    } else if (pose === 'release') {                 // tall, over the top
      leg(C + 2, 24, C + 8, 35); d.line(C - 2, 24, C - 8, 30, 3.4, u.pants); d.ell(C - 9, 31, 2.4, 1.4, u.cap)
      body(C + 1, 17); arm(C - 3, 12, C - 1, 1); d.ell(C - 1, -0.5, 1.6, 1.6, BALL_W); glove(C + 6, 13, C + 9, 21); hx = C + 1
    } else if (pose === 'follow') {                  // bent way over toward the plate
      leg(C - 3, 27, C - 8, 35); leg(C + 3, 27, C + 8, 35); body(C, 23, 6.5, 6)
      arm(C - 5, 20, C + 7, 30); glove(C + 5, 19, C + 10, 24); hy = 15
    } else {                                         // ready: fielding crouch
      leg(C - 3, 26, C - 8, 35); leg(C + 3, 26, C + 8, 35); body(C, 21, 6.5, 6.5)
      arm(C - 5, 18, C - 9, 27); glove(C + 5, 18, C + 9, 27); hy = 13
    }
    const skin = face.dark ? SKIN_D : SKIN, y = hy - 8, X = hx
    d.ell(X, 8 + y, 4, 4.3, skin); d.ell(X, 5 + y, 4.6, 2.6, u.cap); d.rect(X - 4, 6 + y, X + 4, 6 + y, u.cap)   // head and cap
    d.px(X - 4, 8 + y, HAIR[face.hair]); d.px(X + 3, 8 + y, HAIR[face.hair])                                        // sideburns
    d.rect(X - 3, 7 + y, X - 1, 7 + y, HAIR[face.hair]); d.rect(X + 1, 7 + y, X + 2, 7 + y, HAIR[face.hair])          // brows
    if (face.brow) { d.px(X - 1, 8 + y, HAIR[face.hair]); d.px(X + 1, 8 + y, HAIR[face.hair]) }                       // scowl
    d.px(X - 2, 8 + y, OUTLINE); d.px(X + 1, 8 + y, OUTLINE)                                                          // eyes
    if (face.tache) d.rect(X - 2, 10 + y, X + 1, 10 + y, HAIR[face.hair])
    if (face.beard) { d.rect(X - 3, 10 + y, X + 2, 11 + y, HAIR[face.hair]); d.px(X - 1, 10 + y, skin) }
    else d.rect(X - 1, 11 + y, X, 11 + y, SKIN_D)                                                                     // mouth
  }, PITCHER_SCALE)
}

// Catcher crouched, seen from behind (mostly below the bottom edge: only the helmet and back show).
export const CATCHER_SCALE = 1.2
export const CATCHER_ANCHOR = { x: 12 * CATCHER_SCALE, y: 15 * CATCHER_SCALE }
export function catcherSprite(u) {
  return shapeSprite(25, 17, (d) => {
    d.ell(12, 10, 9, 5, GEAR); d.ell(12, 10, 7.5, 4, u.jersey)
    d.ell(12, 4.5, 5.5, 4, u.cap)
    d.ell(4, 14, 3, 2, u.cap); d.ell(20, 14, 3, 2, u.cap)
  }, CATCHER_SCALE)
}
