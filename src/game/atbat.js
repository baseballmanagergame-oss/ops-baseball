// The at-bat state machine. Only controller bitmasks and the seeded random-number generator change it.
// Phases: set -> windup -> flight -> (inplay) -> result -> set
import { createPitch, stepPitch, inZone, RELEASE_Y } from './pitch.js'
import { resolveSwing, resolveBunt, batterSide } from './bat.js'
import { launchBall, stepBall, placeholderResult } from './flight.js'
import { has, pressed } from './controller.js'
import { clamp } from './fmath.js'

export const CONTACT_PLANE = 1.5 // ft in front of the plate where bat meets ball

export function createAtBat({ lineup, pitcher }) {
  return {
    lineup, pitcher, order: 0, batter: lineup[0],
    phase: 'set', frame: 0, phaseFrame: 0,
    side: batterSide(lineup[0].bats, pitcher.throws),
    bx: 0, by: 0, swing: null, queued: false, bunting: false, buntTried: false, cross: null,
    releaseX: 0, pitch: null, ball: null, hit: null,
    count: { balls: 0, strikes: 0, outs: 0 },
    result: null, batterDone: false,
    prevBat: 0, prevPit: 0, events: [], log: [],
  }
}

const setPhase = (s, p) => { s.phase = p; s.phaseFrame = 0 }
const show = (s, text, batterDone) => { s.result = text; s.batterDone = batterDone; setPhase(s, 'result') }
// The pitch frame on which a swing must start to meet the ball perfectly.
export const perfectSwingFrame = (s, t) => Math.ceil(s.pitch.total * (1 - (CONTACT_PLANE + s.by) / RELEASE_Y)) - t.swingContactFrame
// A press a few frames before the gate is remembered and the swing starts on its own at the gate (a little help with
// timing). Earlier presses swing at once and are early; later presses swing at once and are late.
const swingGate = (s, t) => perfectSwingFrame(s, t) - t.swingQueueEarly

const dirX = (m) => (has(m, 'right') ? 1 : 0) - (has(m, 'left') ? 1 : 0)
const dirY = (m) => (has(m, 'up') ? 1 : 0) - (has(m, 'down') ? 1 : 0)

export function stepAtBat(s, batIn, pitIn, rng, t) {
  s.frame++; s.phaseFrame++; s.events = []
  const bPrev = s.prevBat, pPrev = s.prevPit
  s.prevBat = batIn; s.prevPit = pitIn

  const live = s.phase === 'set' || s.phase === 'windup' || s.phase === 'flight'
  if (live && !s.swing) {
    s.bx = clamp(s.bx + dirX(batIn) * t.batterMoveSpeed, -t.batterBoxHalfWidth, t.batterBoxHalfWidth)
    s.by = clamp(s.by + dirY(batIn) * t.batterMoveSpeed, -t.batterBoxHalfDepth, t.batterBoxHalfDepth)
    s.bunting = has(batIn, 'b')
    if (s.bunting) s.queued = false
    else if (s.phase !== 'set' && pressed(batIn, bPrev, 'a')) {
      // A press just before the gate is held and timed for you; a press well before it is simply an early swing.
      const close = s.phase === 'flight' && s.pitch.frame >= swingGate(s, t) - t.swingQueueWindow
      if (close && s.pitch.frame < swingGate(s, t)) s.queued = true
      else s.swing = { f: 0, held: true, auto: false, done: false }
    }
    if (s.queued && s.phase === 'flight' && s.pitch.frame >= swingGate(s, t)) {
      s.swing = { f: 0, held: true, auto: true, done: false }; s.queued = false
    }
  }
  // Letting go of A in the first few frames of a late swing stops it (a check swing). After the commit frame, or for
  // a remembered early press, the swing always finishes.
  // A committed swing keeps going into the follow-through even after the ball is hit.
  if (s.swing && s.swing.held && (live || s.swing.f >= t.swingCommitFrame)) {
    if (s.swing.auto || has(batIn, 'a') || s.swing.f >= t.swingCommitFrame) { if (s.swing.f < t.swingFrames) s.swing.f++ }
    else s.swing.held = false
  }

  if (s.phase === 'set') {
    s.releaseX = clamp(s.releaseX + dirX(pitIn) * t.pitcherMoveSpeed, -t.pitcherMoveFeet, t.pitcherMoveFeet)
    if (pressed(pitIn, pPrev, 'a')) setPhase(s, 'windup')
  } else if (s.phase === 'windup') {
    if (s.phaseFrame >= t.windupFrames) {
      const kind = has(pitIn, 'down') ? 'fast' : has(pitIn, 'up') ? 'change' : 'normal'   // as in R.B.I.: down = faster, up = slower
      s.pitch = createPitch({ releaseX: s.releaseX, kind, ratings: s.pitcher.r, rng, tuning: t })
      s.events.push({ type: 'release', kind })
      setPhase(s, 'flight')
    }
  } else if (s.phase === 'flight') {
    const prevY = s.pitch.y
    const arrived = stepPitch(s.pitch, dirX(pitIn), s.pitcher.r, t, has(pitIn, 'up'))
    const plane = CONTACT_PLANE + s.by
    if (!s.cross && prevY > plane && s.pitch.y <= plane) s.cross = { frame: s.frame, x: s.pitch.x, z: s.pitch.z }
    if (s.cross && !s.hit) tryContact(s, rng, t)
    if (s.phase === 'flight' && arrived) finishPitch(s, t)
  } else if (s.phase === 'inplay') {
    stepBall(s.ball, t)
    if (s.ball.homer && !s.ball.cheered) { s.ball.cheered = true; s.events.push({ type: 'homer' }) }
    const settled = s.ball.landed && s.ball.frame - s.ball.landed.frame > 45
    if (s.ball.done || settled || (s.hit.foul && s.ball.frame >= 60)) endPlay(s, placeholderResult(s.hit, s.ball, rng))
  } else if (s.phase === 'result') {
    if (s.phaseFrame >= (s.batterDone ? t.resultFrames : Math.round(t.resultFrames / 2))) nextPitch(s)
  }
}

function tryContact(s, rng, t) {
  if (s.bunting && !s.buntTried) {
    s.buntTried = true
    const hit = resolveBunt({ ballX: s.cross.x, ballZ: s.cross.z, side: s.side, bx: s.bx, bunt: s.batter.r.bunt, t, rng })
    if (hit) startPlay(s, hit, t)
    return
  }
  if (!s.swing || s.swing.done) return
  if (!s.swing.held) return                 // checked swing: the bat never came through
  s.swing.done = true
  // timingErr < 0 means the bat got there early (pull), > 0 late (other way).
  const hit = resolveSwing({ ballX: s.cross.x, ballZ: s.cross.z, timingErr: t.swingContactFrame - s.swing.f, side: s.side, bx: s.bx,
    contact: s.batter.r.contact, power: s.batter.r.power, t, rng })
  if (hit) startPlay(s, hit, t)
}

function startPlay(s, hit, t) {
  s.hit = hit
  s.ball = launchBall(hit, t)
  s.events.push({ type: hit.bunt ? 'bunt' : 'contact', quality: hit.quality })
  setPhase(s, 'inplay')
}

function finishPitch(s, t) {
  const c = s.count
  s.events.push({ type: 'catch' })
  const swung = (!!s.swing && s.swing.held) || s.buntTried   // a checked swing is not a strike
  if (swung || inZone(s.pitch.x, s.pitch.z)) {
    c.strikes++
    if (c.strikes >= 3) { c.outs++; s.events.push({ type: 'call', text: 'STRIKE' }); return show(s, 'STRIKE OUT', true) }
    s.events.push({ type: 'call', text: 'STRIKE' })
    return show(s, swung ? 'SWING STRIKE' : 'STRIKE', false)
  }
  c.balls++
  s.events.push({ type: 'call', text: 'BALL' })
  if (c.balls >= 4) return show(s, 'WALK', true)
  show(s, 'BALL', false)
}

function endPlay(s, text) {
  const c = s.count
  if (text === 'FOUL') {
    s.events.push({ type: 'foul' })
    if (c.strikes < 2) c.strikes++
    else if (s.hit.bunt) { c.strikes++; c.outs++; return show(s, 'STRIKE OUT', true) }
    return show(s, 'FOUL', false)
  }
  if (text.endsWith('OUT')) { c.outs++; s.events.push({ type: 'out' }) }
  show(s, text, true)
}

function nextPitch(s) {
  if (s.batterDone) {
    s.log.push({ batter: s.batter.name, result: s.result })
    s.order = (s.order + 1) % s.lineup.length
    s.batter = s.lineup[s.order]
    s.side = batterSide(s.batter.bats, s.pitcher.throws)
    s.count.balls = 0; s.count.strikes = 0
    if (s.count.outs >= 3) s.count.outs = 0
    s.bx = 0; s.by = 0
  }
  s.pitch = null; s.ball = null; s.hit = null; s.swing = null; s.queued = false; s.cross = null
  s.buntTried = false; s.bunting = false; s.result = null; s.batterDone = false; s.releaseX = 0
  setPhase(s, 'set')
}
