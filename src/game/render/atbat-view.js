// The at-bat scene: a raised camera behind home plate looking out at the infield (original layout).
import { W, H, rgb, createFb, px, rect, darken } from './fb.js'
import { text, textWidth } from './font.js'
import { batterSprite, pitcherSprite, catcherSprite, uniform, mirror, blitSprite, BATTER_POSES, BATTER_ANCHOR, PITCHER_ANCHOR, CATCHER_ANCHOR } from './sprites.js'
import { BATTER_DIST } from '../bat.js'

// Depth y (ft from the plate) compresses toward the top of the screen; sideways scale shrinks faster than height.
const A = 290, B = 118.5, KX0 = 10, BX = 15, KZ0 = 10, HORIZON_TOP = 37
export function project(x, y, z = 0) {
  const kx = (KX0 * BX) / (y + BX), kz = (KZ0 * B) / (y + B)
  return { sx: 128 + x * kx, sy: 202 - (A * y) / (y + B) - z * kz }
}
function unproject(sx, sy) {
  const u = 202 - sy
  if (u >= A) return null
  const y = (B * u) / (A - u)
  return { x: (sx - 128) / ((KX0 * BX) / (y + BX)), y }
}

const C = {
  grass: rgb('#00a844'), grass2: rgb('#00c058'), dirt: rgb('#d86c20'), dirt2: rgb('#b04c08'), line: rgb('#fcfcfc'),
  crowdBg: rgb('#202070'), crowd: [rgb('#fc9838'), rgb('#f8f8f8'), rgb('#a4e4fc'), rgb('#fcbc8c'), rgb('#404090'), rgb('#404090'), rgb('#404090')],
  wall: rgb('#fcd878'), pad: rgb('#006830'), black: rgb('#000000'), white: rgb('#fcfcfc'), yellow: rgb('#fcd878'), gray: rgb('#7c7c7c'),
  ball: rgb('#ffffff'),
}

function isDirt(x, y) {
  if (x * x + y * y < 169) return true                                   // home plate circle, 13 ft
  const my = y - 60.5
  if (x * x + my * my < 81) return true                                  // mound, 9 ft
  const inGrass = Math.abs(x) + Math.abs(y - 63.64) < 60                 // infield grass diamond
  return !inGrass && y > 0 && x * x + my * my < 95 * 95                  // infield dirt arc, 95 ft from the rubber
}

function buildBackground() {
  const fb = createFb()
  for (let sy = 0; sy < H; sy++) for (let sx = 0; sx < W; sx++) {
    let c
    if (sy < 32) c = sy % 3 === 2 ? C.crowdBg : C.crowd[(((sx * 73856093) ^ (sy * 19349663)) >>> 0) % 7]
    else if (sy < 34) c = C.wall
    else if (sy < HORIZON_TOP) c = C.pad
    else {
      const p = unproject(sx + 0.5, sy + 0.5)
      if (!p) c = C.grass
      else if (isDirt(p.x, p.y)) c = (sx * 7 + sy * 13) % 17 === 0 ? C.dirt2 : C.dirt
      else c = Math.floor(Math.sqrt(p.x * p.x + p.y * p.y) / 18) % 2 ? C.grass : C.grass2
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
  const f = s.frame - s.swing.start
  if (f < 2) return 'load'
  if (f < t.swingContactFrame) return 'swing1'
  if (f < t.swingContactFrame + 3) return 'swing2'
  return 'swing3'
}
function pitcherPose(s, t) {
  if (s.phase === 'windup') return s.phaseFrame > t.windupFrames - 6 ? 'release' : 'windup'
  if (s.phase === 'flight' && s.pitch && s.pitch.frame < 8) return 'release'
  return 'set'
}

export function createAtBatView({ battingTeam, fieldingTeam }) {
  const bg = buildBackground()
  const fb = createFb()
  const ub = uniform(battingTeam), uf = uniform(fieldingTeam)
  const bat = {}
  for (const pose of BATTER_POSES) { const sp = batterSprite(ub, pose); bat[pose] = { R: sp, L: mirror(sp) } }
  const pit = { set: pitcherSprite(uf, 'set'), windup: pitcherSprite(uf, 'windup'), release: pitcherSprite(uf, 'release') }
  const catcher = catcherSprite(uf)

  function drawBall(b) {
    const g = project(b.x, b.y, 0); darken(fb, g.sx, g.sy, 0.6); darken(fb, g.sx + 1, g.sy, 0.6)
    const p = project(b.x, b.y, b.z)
    if (p.sy < HORIZON_TOP) return
    for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) px(fb, p.sx + ox, p.sy + oy, C.black)   // dark halo so the far ball shows on white jerseys
    px(fb, p.sx, p.sy, C.ball)
    if (b.y < 40) { px(fb, p.sx + 1, p.sy, C.ball); px(fb, p.sx, p.sy + 1, C.ball); px(fb, p.sx + 1, p.sy + 1, rgb('#bcbcbc')) }
  }

  function hud(s) {
    box(fb, 4, 40, 44, 32)
    text(fb, battingTeam.abbr ?? 'BAT', 8, 44, C.yellow); text(fb, 'OUT ' + s.count.outs, 8, 53, C.white); text(fb, 'PRAC', 8, 62, C.gray)
    box(fb, 206, 40, 46, 32)
    text(fb, 'B ' + s.count.balls, 210, 44, C.white); text(fb, 'S ' + s.count.strikes, 210, 53, C.white); text(fb, 'O ' + s.count.outs, 210, 62, C.white)
    box(fb, 2, 196, 74, 24)
    text(fb, 'P ' + last(s.pitcher.name), 6, 199, C.white); text(fb, 'ERA ' + Number(s.pitcher.era ?? 0).toFixed(2), 6, 209, C.yellow)
    box(fb, 180, 196, 74, 24)
    text(fb, s.order + 1 + ' ' + last(s.batter.name), 184, 199, C.white); text(fb, avg3(s.batter.avg ?? 0) + ' ' + (s.batter.hr ?? 0) + ' HR', 184, 209, C.yellow)
    if (s.phase === 'result' && s.result) {
      const w = textWidth(s.result) + 12
      box(fb, 128 - (w >> 1), 116, w, 15); text(fb, s.result, 128 - (w >> 1) + 6, 120, C.yellow)
    }
  }

  return {
    fb,
    draw(s, t) {
      fb.data.set(bg.data)
      const pp = project(s.releaseX, 60.5)
      shadow(fb, pp.sx, pp.sy, 6)
      blitSprite(fb, pit[pitcherPose(s, t)], pp.sx - PITCHER_ANCHOR.x, pp.sy - PITCHER_ANCHOR.y)
      const ball = s.phase === 'flight' ? s.pitch : s.phase === 'inplay' ? s.ball : null
      if (ball && ball.y > 2) drawBall(ball)
      const cp = project(0, -3.2)
      blitSprite(fb, catcher, cp.sx - CATCHER_ANCHOR.x, cp.sy - CATCHER_ANCHOR.y)
      const pose = batterPose(s, t)
      const spr = s.side < 0 ? bat[pose].R : bat[pose].L
      const ax = s.side < 0 ? BATTER_ANCHOR.x : spr.w - BATTER_ANCHOR.x
      const bp = project(s.side * BATTER_DIST + s.bx, s.by)
      shadow(fb, bp.sx, bp.sy, 12)
      blitSprite(fb, spr, bp.sx - ax, bp.sy - BATTER_ANCHOR.y)
      if (ball && ball.y <= 2) drawBall(ball)
      hud(s)
    },
  }
}
