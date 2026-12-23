// The at-bat scene: a close, raised camera behind home plate. Framing and player sizes match the measured R.B.I.
// at-bat view (plate near the bottom, mound in the top third, batter ~63 px, pitcher ~26 px); the art is original.
import { W, H, rgb, createFb, px, rect, darken } from './fb.js'
import { text, textWidth } from './font.js'
import { batterSprite, pitcherSprite, catcherSprite, uniform, mirror, blitSprite, faceOf, BATTER_POSES, PITCHER_POSES, BATTER_ANCHOR, PITCHER_ANCHOR, CATCHER_ANCHOR } from './sprites.js'
import { RELEASE_Y } from '../pitch.js'
import { BATTER_DIST } from '../bat.js'

// Depth y (ft from the plate) compresses toward the top: plate at screen y 202, mound 68, second base 32.
const PLATE_SY = 202, A = 224.7, B = 40.94, KX0 = 12, BX = 30.25, KZ0 = 10, BZ = 29.8, HORIZON_TOP = 0
export function project(x, y, z = 0) {
  const kx = (KX0 * BX) / (y + BX), kz = (KZ0 * BZ) / (y + BZ)
  return { sx: 128 + x * kx, sy: PLATE_SY - (A * y) / (y + B) - z * kz }
}
function unproject(sx, sy) {
  const u = PLATE_SY - sy
  if (u >= A) return null
  const y = (B * u) / (A - u)
  return { x: (sx - 128) / ((KX0 * BX) / (y + BX)), y }
}

const C = { seam: rgb('#d83030'),
  grass: rgb('#00a844'), grass2: rgb('#00c058'), dirt: rgb('#d86c20'), dirt2: rgb('#b04c08'), line: rgb('#fcfcfc'),
  crowdBg: rgb('#202070'), crowd: [rgb('#fc9838'), rgb('#f8f8f8'), rgb('#a4e4fc'), rgb('#fcbc8c'), rgb('#404090'), rgb('#404090'), rgb('#404090')],
  wall: rgb('#fcd878'), pad: rgb('#006830'), black: rgb('#000000'), white: rgb('#fcfcfc'), yellow: rgb('#fcd878'), gray: rgb('#7c7c7c'),
  ball: rgb('#ffffff'),
}

function isDirt(x, y) {
  if (x * x + (y + 2) * (y + 2) < 12 * 12) return true                   // home plate area
  const my = y - 60.5
  if (x * x + my * my < 9 * 9) return true                                // mound
  return Math.abs(x) + Math.abs(y - 127.28) < 13                          // around second base
}

function buildBackground() {
  const fb = createFb()
  for (let sy = 0; sy < H; sy++) for (let sx = 0; sx < W; sx++) {
    let c
    {
      const p = unproject(sx + 0.5, sy + 0.5)
      if (!p) c = C.grass
      else if (isDirt(p.x, p.y)) c = (sx * 7 + sy * 13) % 17 === 0 ? C.dirt2 : C.dirt
      else c = Math.floor(p.y / 12) % 2 ? C.grass : C.grass2
    }
    fb.data[sy * W + sx] = c
  }
  for (let d = 4; d < 420; d += 0.25) for (const s of [-1, 1]) {           // foul lines
    const p = project((s * d) / Math.SQRT2, d / Math.SQRT2)
    if (p.sy >= HORIZON_TOP) px(fb, p.sx, p.sy, C.line)
  }
  for (const [bx, by] of [[63.64, 63.64], [0, 127.28], [-63.64, 63.64]]) { const p = project(bx, by); rect(fb, Math.round(p.sx) - 3, Math.round(p.sy) - 1, 6, 3, C.white) }
  const rub = project(0, 60.5); rect(fb, Math.round(rub.sx) - 4, Math.round(rub.sy) - 1, 8, 2, C.white)
  const hp = project(0, 0.4); rect(fb, Math.round(hp.sx) - 7, Math.round(hp.sy) - 2, 14, 3, C.white); rect(fb, Math.round(hp.sx) - 4, Math.round(hp.sy) + 1, 8, 1, C.white)
  for (const s of [-1, 1]) {                                                // batter's boxes: 4 ft x 6 ft, 6 in from the plate
    const x0 = s * 1.21, x1 = s * 5.21
    for (let i = 0; i <= 40; i++) {
      const f = i / 40
      for (const [x, y] of [[x0 + (x1 - x0) * f, -3], [x0 + (x1 - x0) * f, 3], [x0, -3 + 6 * f], [x1, -3 + 6 * f]]) { const p = project(x, y); px(fb, p.sx, p.sy, C.white) }
    }
  }
  return fb
}

function box(fb, x, y, w, h) {
  rect(fb, x + 2, y, w - 4, h, C.black); rect(fb, x, y + 2, w, h - 4, C.black); rect(fb, x + 1, y + 1, w - 2, h - 2, C.black)
  rect(fb, x + 2, y, w - 4, 1, C.white); rect(fb, x + 2, y + h - 1, w - 4, 1, C.white); rect(fb, x, y + 2, 1, h - 4, C.white); rect(fb, x + w - 1, y + 2, 1, h - 4, C.white)
  px(fb, x + 1, y + 1, C.white); px(fb, x + w - 2, y + 1, C.white); px(fb, x + 1, y + h - 2, C.white); px(fb, x + w - 2, y + h - 2, C.white)
}
const last = (name) => String(name).split(' ').slice(-1)[0].toUpperCase().slice(0, 9)
const avg3 = (v) => (v >= 1 ? '1.000' : '.' + String(Math.round(v * 1000)).padStart(3, '0'))

function shadow(fb, cx, cy, rx) { for (let i = -rx; i <= rx; i++) for (let j = -1; j <= 1; j++) if ((i * i) / (rx * rx) + (j * j) / 2 <= 1) darken(fb, cx + i, cy + j, 0.65) }

function batterPose(s, t) {
  const live = s.phase === 'set' || s.phase === 'windup' || s.phase === 'flight'
  if (s.bunting && live) return 'bunt'
  if (!s.swing) return 'stance'
  if (!s.swing.held) return 'stance'      // checked swing: back to the stance
  const f = s.swing.f
  // Measured from R.B.I.: about 3 frames with the bat lagging flat behind the hands, 3 coming down through,
  // then the bat level out over the plate, held there until the pitch is over.
  if (f < 1) return 'stance'
  if (f <= 3) return 'lag'
  if (f <= 6) return 'through'
  if (f <= 9) return 'extend'
  if (f <= 12) return 'follow'               // follow-through: the bat keeps going around...
  if (f <= 15) return 'finish'
  return 'wrap'                               // ...and finishes wrapped toward the back shoulder
}
function pitcherPose(s, t) {
  if (s.phase === 'windup') { const f = s.phaseFrame / t.windupFrames; return f < 0.25 ? 'rock' : f < 0.5 ? 'kick' : f < 0.85 ? 'stride' : 'release' }
  if (s.phase === 'flight' && s.pitch) return s.pitch.frame < 4 ? 'release' : s.pitch.frame < 22 ? 'follow' : 'ready'
  if (s.phase === 'inplay' || s.phase === 'result') return 'ready'
  return 'set'
}
// The follow-through carries the pitcher a step toward the plate.
const PITCHER_STEP = { follow: 3, ready: 4 }
// Pitch speed readout: shorter flight = faster. Spans roughly 60-98 mph over the tuning range.
export const pitchMph = (frames) => Math.round(40 + 1150 / frames)

export function createAtBatView({ battingTeam, fieldingTeam }) {
  const bg = buildBackground()
  const fb = createFb()
  const ub = uniform(battingTeam), uf = uniform(fieldingTeam)
  const bat = {}
  for (const pose of BATTER_POSES) { const sp = batterSprite(ub, pose); bat[pose] = { R: sp, L: mirror(sp) } }
  const pitCache = new Map()   // each pitcher gets his own face, built once
  const pitFor = (name) => {
    if (!pitCache.has(name)) pitCache.set(name, Object.fromEntries(PITCHER_POSES.map((pose) => [pose, pitcherSprite(uf, pose, faceOf(name))])))
    return pitCache.get(name)
  }
  const catcher = catcherSprite(uf)

  function disc(cx, cy, r, c, outline) {
    const R = r + (outline ? 1 : 0)
    for (let j = -R - 1; j <= R + 1; j++) for (let i = -R - 1; i <= R + 1; i++) {
      const d = (i + 0.5) * (i + 0.5) + (j + 0.5) * (j + 0.5)
      if (d <= r * r + 0.5) px(fb, cx + i, cy + j, c)
      else if (outline && d <= R * R + 1.5) px(fb, cx + i, cy + j, C.black)
    }
  }
  // Batted balls use the field projection.
  function drawBall(b) {
    const g = project(b.x, b.y, 0); darken(fb, g.sx, g.sy, 0.6); darken(fb, g.sx + 1, g.sy, 0.6)
    const p = project(b.x, b.y, b.z)
    disc(Math.round(p.sx), Math.round(p.sy), b.y < 40 ? 1.5 : 1, C.ball, true)
  }
  // The pitch moves straight down the screen at a steady rate (as measured in R.B.I.), with its ground shadow
  // below it; it grows from 1 to 2.5 px radius as it comes in.
  function drawPitch(p, pp) {
    const prog = 1 - p.y / RELEASE_Y
    const relX = pp.sx - 5, relY = pp.sy - 1
    const kx = 4 + 8 * prog
    const shX = Math.round(relX + (128 - relX) * prog + p.x * kx - p.startX * 4 * (1 - prog)), shY = Math.round(relY + (PLATE_SY + 2 - relY) * prog)
    for (let i = -1; i <= 1; i++) darken(fb, shX + i, shY, 0.45)
    if (prog > 0.5) { darken(fb, shX - 2, shY, 0.6); darken(fb, shX + 2, shY, 0.6); darken(fb, shX, shY + 1, 0.6) }
    const by = Math.round(shY - p.z * (1.5 + 1.7 * prog))
    const r = 1 + 1.5 * prog
    disc(shX, by, r, C.ball, true)
    if (r >= 1.8) { px(fb, shX - 1, by - 1, C.seam); px(fb, shX - 1, by, C.seam); px(fb, shX + 1, by, C.seam); px(fb, shX + 1, by + 1, C.seam) }   // a hint of the seams
  }  function hud(s) {
    box(fb, 4, 40, 44, 32)
    text(fb, battingTeam.abbr ?? 'BAT', 8, 44, C.yellow); text(fb, 'OUT ' + s.count.outs, 8, 53, C.white); text(fb, 'PRAC', 8, 62, C.gray)
    box(fb, 206, 40, 46, 32)
    text(fb, 'B ' + s.count.balls, 210, 44, C.white); text(fb, 'S ' + s.count.strikes, 210, 53, C.white); text(fb, 'O ' + s.count.outs, 210, 62, C.white)
    box(fb, 2, 196, 74, 24)
    text(fb, 'P ' + last(s.pitcher.name), 6, 199, C.white); text(fb, 'ERA ' + Number(s.pitcher.era ?? 0).toFixed(2), 6, 209, C.yellow)
    box(fb, 180, 196, 74, 24)
    text(fb, s.order + 1 + ' ' + last(s.batter.name), 184, 199, C.white); text(fb, avg3(s.batter.avg ?? 0) + ' ' + (s.batter.hr ?? 0) + ' HR', 184, 209, C.yellow)
    if (s.phase === 'result' && s.result) {
      const mph = s.pitch ? pitchMph(s.pitch.total) + ' MPH' : ''
      const w = Math.max(textWidth(s.result), textWidth(mph)) + 12, h = mph ? 24 : 15
      box(fb, 128 - (w >> 1), 104, w, h); text(fb, s.result, 128 - (textWidth(s.result) >> 1), 108, C.yellow)
      if (mph) text(fb, mph, 128 - (textWidth(mph) >> 1), 117, C.white)
    }
  }

  return {
    fb,
    draw(s, t) {
      fb.data.set(bg.data)
      const pp = project(s.releaseX, 60.5)
      shadow(fb, pp.sx, pp.sy, 6)
      const ppose = pitcherPose(s, t)
      blitSprite(fb, pitFor(s.pitcher.name)[ppose], pp.sx - PITCHER_ANCHOR.x, pp.sy + (PITCHER_STEP[ppose] ?? 0) - PITCHER_ANCHOR.y)
      const pitchLive = s.phase === 'flight' && s.pitch
      const hit = s.phase === 'inplay' ? s.ball : null
      if (hit && hit.y > 2) drawBall(hit)
      const cp = project(0, -3.2)
      blitSprite(fb, catcher, cp.sx - CATCHER_ANCHOR.x, cp.sy + 6 - CATCHER_ANCHOR.y)   // low, so the plate stays visible
      const pose = batterPose(s, t)
      const spr = s.side < 0 ? bat[pose].R : bat[pose].L
      const ax = s.side < 0 ? BATTER_ANCHOR.x : spr.w - BATTER_ANCHOR.x
      const bp = project(s.side * BATTER_DIST + s.bx, s.by)
      shadow(fb, bp.sx, bp.sy, 14)
      blitSprite(fb, spr, bp.sx - ax, bp.sy - BATTER_ANCHOR.y)
      if (pitchLive) drawPitch(s.pitch, pp)
      if (hit && hit.y <= 2) drawBall(hit)
      hud(s)
    },
  }
}
