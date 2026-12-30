import { test, expect } from 'vitest'
import { Cpu } from './tools/cpu6502.js'
import { assist, ASSIST } from '../src/patches/assist-fielding.js'
import { glue } from '../src/patches/bank3.js'

// Build a 64 KB memory image: our bank-3 code at $A000, the bank-7 glue at $EEE1, and a synthetic world.
const CODES = { P: 5, C: 6, '1B': 7, '2B': 8, '3B': 9, SS: 10, LF: 11, CF: 12, RF: 13 }
// Start spots (U, H) for the synthetic world; the test writes them into a fake position table at $D9FB.
const START = { P: [124, 384], C: [92, 384], '1B': [152, 470], '2B': [196, 430], '3B': [152, 298], SS: [196, 338], LF: [300, 250], CF: [330, 384], RF: [300, 518] }

// on: which switches are on when the patch is built (default: none of the sub-switches, so FEATURES = 0).
function world({ human = true, ball, fielders, on = () => false }) {
  const mem = new Uint8Array(0x10000)
  for (const p of assist.build(on).concat([glue()])) {
    const cpu = p.offset >= 0xe010 ? 0xe000 + (p.offset - 0xe010) : p.offset >= 0xc010 ? 0xc000 + (p.offset - 0xc010) : 0xa000 + (p.offset - 0x6010)
    mem.set(p.bytes, cpu)
  }
  mem[0xea33] = 0x60 // the game's chase/cover routine that the CONTACT stub calls first: a bare RTS here
  Object.entries(START).forEach(([pos, [u, h]], k) => {
    const row = 0xd9fb + k * 6
    mem[row] = u & 255; mem[row + 1] = u >> 8; mem[row + 2] = h & 255; mem[row + 3] = h >> 8
  })
  mem[0x0115] = 0; mem[0xc6] = human ? 0 : 1; mem[0xc5] = human ? 0 : 1
  Object.keys(CODES).forEach((pos, k) => {
    const rec = 0x0470 + k * 0x10 // synthetic placement; pointers $6E-$7F point at them
    mem[0x6e + 2 * k] = rec & 255; mem[0x6f + 2 * k] = rec >> 8
    const f = fielders[pos] ?? { state: 0x0b, at: START[pos] }
    mem[rec] = CODES[pos]; mem[rec + 1] = f.state ?? 3
    const [u, h] = f.at ?? START[pos]
    mem[rec + 2] = u & 255; mem[rec + 3] = u >> 8; mem[rec + 4] = h & 255; mem[rec + 5] = h >> 8
    mem[rec + 9] = f.speed ?? (CODES[pos] >= 11 ? 0x90 : 0x80) // the game's run speeds: 0.5 infield, 0.5625 outfield
  })
  const b = 0x0450
  mem[b + 1] = ball.state; mem[b + 2] = ball.u & 255; mem[b + 3] = ball.u >> 8; mem[b + 4] = ball.h & 255; mem[b + 5] = ball.h >> 8
  mem[b + 8] = 0; mem[b + 9] = ball.z ?? 0
  const w16 = (a, v) => { v = Math.round(v * 256) & 0xffff; mem[a] = v & 255; mem[a + 1] = v >> 8 }
  w16(0x013c, ball.du ?? 0); w16(0x013e, ball.dh ?? 0); w16(0x0140, ball.dz ?? 0)
  const cpu = new Cpu(mem)
  const recOf = (pos) => 0x0470 + Object.keys(CODES).indexOf(pos) * 0x10
  const w = {
    mem, cpu, cycles: 0,
    contact: () => cpu.call(ASSIST.contactStub),
    padFor(pos, pad = 0) {
      mem[0x0128] = pad; mem[0x36] = recOf(pos) & 255; mem[0x37] = recOf(pos) >> 8
      const r = cpu.call(ASSIST.padselStub)
      w.cycles = r.cycles
      return r.a
    },
    nextFrame() { mem[0x01] = (mem[0x01] + 1) & 255 },
    ctrl: () => mem[0x06e0],
  }
  return w
}

test('outside a batted-ball play PADSEL returns the pad unchanged', () => {
  const w = world({ ball: { state: 0, u: 99, h: 384 }, fielders: {} })
  expect(w.padFor('SS', 0x09)).toBe(0x09)
})

test('grounder between SS and 3B: SS is picked; human SS gets the pad, 3B returns to his spot', () => {
  const w = world({ ball: { state: 5, u: 190, h: 330, du: 0, dh: 0 }, fielders: { SS: { state: 3 }, '3B': { state: 3, at: [160, 300] }, LF: { state: 3 }, CF: { state: 3 }, RF: { state: 3 } } })
  w.contact(); w.nextFrame()
  expect(w.padFor('SS', 0x08)).toBe(0x08)
  expect(w.ctrl()).toBe(10)
  expect(w.padFor('3B', 0x08)).toBe(0x04) // back down toward his start U 152, never the human's pad
})

test('computer side: the picked fielder steers to the target, not the virtual pad', () => {
  const w = world({ human: false, ball: { state: 5, u: 196, h: 300, du: 0, dh: 0 }, fielders: { SS: { state: 3 }, LF: { state: 3 }, CF: { state: 3 }, RF: { state: 3 } } })
  w.contact(); w.nextFrame()
  // (Order swapped from the plan: CONTACT only resets; the pick is made by the first chaser's PADSEL of the frame.)
  expect(w.padFor('SS', 0x01)).toBe(0x02) // ball is to his left (H 300 < 338): left bit, not the AI's right
  expect(w.ctrl()).toBe(10)
})

test('shallow fly about equidistant from LF and CF goes to CF (bias)', () => {
  // Lands at (315, 316) after 116 frames. Before bias LF is 1 nearer (score 38 vs CF 39); the bias (LF -6, CF -8)
  // gives it to CF. (The plan's dH -0.569 landed at H 317, a dead tie that passed without the bias.)
  const w = world({ ball: { state: 3, u: 99, h: 384, du: 1.862, dh: -0.582, z: 0, dz: 1.0 }, fielders: { LF: { state: 3 }, CF: { state: 3 }, RF: { state: 3 }, SS: { state: 3 } } })
  w.contact(); w.nextFrame(); w.padFor('CF')
  expect([w.mem[0x06e4] | (w.mem[0x06e5] << 8), w.mem[0x06e6] | (w.mem[0x06e7] << 8)]).toEqual([315, 316])
  expect(w.mem[0x06eb + 11 - 5]).toBe(38 - 6) // LF
  expect(w.mem[0x06eb + 12 - 5]).toBe(39 - 8) // CF
  expect(w.ctrl()).toBe(12)
})

test('landing point matches a brute-force simulation within 2 px', () => {
  for (const [du, dh, dz] of [[1.5, 0, 2.5], [2.0, 1.0, 3.0], [1.0, -1.2, 1.5], [2.5, 0.4, 3.5], [0.8, 0.8, 4.0]]) {
    const w = world({ ball: { state: 3, u: 99, h: 384, du, dh, z: 0, dz }, fielders: { LF: { state: 3 }, CF: { state: 3 }, RF: { state: 3 } } })
    w.contact(); w.nextFrame(); w.padFor('CF')
    let u = 99 * 256, h = 384 * 256, z = 0, vz = Math.round(dz * 256)
    const vu = Math.round(du * 256), vh = Math.round(dh * 256)
    for (let t = 0; t < 255; t++) { u += vu; h += vh; z += vz; vz -= 4; if (vz < 0 && z < 12 * 256) break }
    const tu = w.mem[0x06e4] | (w.mem[0x06e5] << 8), th = w.mem[0x06e6] | (w.mem[0x06e7] << 8)
    expect(Math.abs(tu - (u >> 8))).toBeLessThanOrEqual(2)
    expect(Math.abs(th - (h >> 8))).toBeLessThanOrEqual(2)
  }
})

test('a fly longer than the 255-frame cap gets its real landing point once it is within reach', () => {
  const [du, dh, dz] = [1.0, 0.3, 3.5] // peaks near 390 px (height high byte in use), comes down after about 450 frames
  const vu = Math.round(du * 256), vh = Math.round(dh * 256)
  const path = [] // brute force, no cap: position after each frame
  let u = 99 * 256, h = 384 * 256, z = 0, vz = Math.round(dz * 256)
  for (let t = 0; t < 1000; t++) { u += vu; h += vh; z += vz; vz -= 4; path.push({ u, h, z, vz }); if (vz < 0 && z < 12 * 256) break }
  const land = path.at(-1)
  expect(path.length).toBeGreaterThan(300)
  const w = world({ ball: { state: 3, u: 99, h: 384, du, dh, z: 0, dz }, fielders: { LF: { state: 3 }, CF: { state: 3 }, RF: { state: 3 } } })
  w.contact(); w.nextFrame(); w.padFor('CF')
  const tgt = () => [w.mem[0x06e4] | (w.mem[0x06e5] << 8), w.mem[0x06e6] | (w.mem[0x06e7] << 8)]
  expect(tgt()[0]).toBeLessThan((land.u >> 8) - 20) // capped: short of the real landing point
  // Put the ball 120 frames before its landing (same state and direction, so no re-pick is forced), then run 8 frames.
  const p = path[path.length - 120]
  const m = w.mem
  m[0x0452] = (p.u >> 8) & 255; m[0x0453] = p.u >> 16; m[0x0456] = p.u & 255
  m[0x0454] = (p.h >> 8) & 255; m[0x0455] = p.h >> 16; m[0x0457] = p.h & 255
  m[0x0458] = p.z & 255; m[0x0459] = (p.z >> 8) & 255; m[0x045a] = p.z >> 16 // height is 24-bit in the game
  m[0x0140] = p.vz & 255; m[0x0141] = (p.vz >> 8) & 255
  for (let i = 0; i < 8; i++) { w.nextFrame(); w.padFor('CF') }
  expect(Math.abs(tgt()[0] - (land.u >> 8))).toBeLessThanOrEqual(2)
  expect(Math.abs(tgt()[1] - (land.h >> 8))).toBeLessThanOrEqual(2)
})

test('ball drag: the landing point follows dU shrinking by DRAG every 4th frame', () => {
  const [du, dh, dz, drag] = [1.5, 0.3, 1.8, 7]
  const run = (frame) => {
    const w = world({ ball: { state: 3, u: 99, h: 384, du, dh, z: 0, dz }, fielders: { LF: { state: 3 }, CF: { state: 3 }, RF: { state: 3 } } })
    w.mem[0x017e] = drag
    w.mem[0x01] = frame - 1
    w.contact(); w.nextFrame(); w.padFor('CF')
    // The game: position += velocity; on frame counter & 3 = 0, dU -= DRAG while dU >= 0 (else DRAG stops); dZ -= 4.
    let u = 99 * 256, h = 384 * 256, z = 0, vz = Math.round(dz * 256), vu = Math.round(du * 256), d = drag, plain = 99 * 256
    const vh = Math.round(dh * 256)
    for (let t = 1; t <= 255; t++) {
      u += vu; h += vh; z += vz; plain += Math.round(du * 256)
      if (((frame + t) & 3) === 0) { if (vu >= 0) vu -= d; else d = 0 }
      vz -= 4
      if (vz < 0 && z < 12 * 256) break
    }
    const tu = w.mem[0x06e4] | (w.mem[0x06e5] << 8), th = w.mem[0x06e6] | (w.mem[0x06e7] << 8)
    expect((plain >> 8) - (u >> 8)).toBeGreaterThan(30) // without drag the prediction would be far too deep
    expect(Math.abs(tu - (u >> 8))).toBeLessThanOrEqual(1)
    expect(Math.abs(th - (h >> 8))).toBeLessThanOrEqual(1)
  }
  for (const frame of [0, 1, 2, 3, 6]) run(frame)
})

test('a landing point off the low H edge is clamped to 0 and steered toward', () => {
  // Lands at H 60 - 116 < 0: TGTH must be 0, and the computer's LF (picked) heads left, not right.
  const w = world({ human: false, ball: { state: 3, u: 99, h: 60, du: 1.75, dh: -1.0, z: 0, dz: 1.0 }, fielders: { LF: { state: 3 } } })
  w.contact(); w.nextFrame()
  expect(w.padFor('LF')).toBe(0x02)
  expect(w.mem[0x06e6] | (w.mem[0x06e7] << 8)).toBe(0)
  expect(w.ctrl()).toBe(11)
})

// Step 1 switches freely (HOLD back to 0) in the contact frame and the 11 after it (frame counter - contact < 12);
// the hysteresis tests start after that.
function pastWindow(w, pos) { for (let i = 2; i <= 11; i++) { w.nextFrame(); w.padFor(pos) } }

test('hysteresis: a slightly better candidate does not take over within 20 frames, nor on a direction change', () => {
  const w = world({ ball: { state: 5, u: 200, h: 360, du: 0, dh: 0 }, fielders: { SS: { state: 3, at: [196, 338] }, '2B': { state: 3, at: [196, 400] } } })
  w.contact(); w.nextFrame(); w.padFor('SS')
  pastWindow(w, 'SS')
  const first = w.ctrl()
  expect(first).toBe(10)
  w.mem[0x0454] = 380 & 255 // ball drifts slightly toward 2B
  for (let i = 0; i < 10; i++) { w.nextFrame(); w.padFor('SS') }
  expect(w.ctrl()).toBe(first)
  w.mem[0x013f] = 0xff; w.mem[0x013e] = 0x00 // dH now negative: velocity sign flip
  w.nextFrame(); w.padFor('SS')
  expect(w.ctrl()).toBe(first) // a change skips only the HOLD wait: 2B (9) beats SS (18), but not by the margin
})

// As holdCase, but after one frame with the ball at H the velocity sign flips (a change): HOLD is still small.
function changeCase(human, h) {
  const w = world({ human, ball: { state: 5, u: 196, h: 340 }, fielders: { SS: { state: 3 }, '2B': { state: 3 } } })
  w.contact(); w.nextFrame(); w.padFor('SS')
  pastWindow(w, 'SS')
  w.mem[0x0454] = h & 255; w.mem[0x0455] = h >> 8
  w.nextFrame(); w.padFor('SS')
  const before = w.ctrl()
  w.mem[0x013f] = 0xff; w.mem[0x013e] = 0x00
  w.nextFrame(); w.padFor('SS')
  return [before, w.mem[0x06e1] < 20 ? 'hold<20' : 'hold>=20', w.ctrl()]
}

test('hysteresis on a change (ball state or direction): no HOLD wait, but the margin still applies; a tie keeps CTRL', () => {
  expect(changeCase(true, 402)).toEqual([10, 'hold<20', 10]) // gap 16, human margin 20: CTRL stays
  expect(changeCase(true, 428)).toEqual([10, 'hold<20', 8]) // gap 41: switches on the change frame
  expect(changeCase(false, 398)).toEqual([10, 'hold<20', 10]) // gap 12 = computer margin: a tie keeps him
  expect(changeCase(false, 402)).toEqual([10, 'hold<20', 8]) // gap 16 > 12
})

// SS at (196, 338) and 2B at (196, 430); a ground ball at U 196 and the given H. Scores: SS (H - 338) / 2 - 4,
// 2B (430 - H) / 2 - 2. SS is picked first with the ball at H 340, then the ball moves to H.
function holdCase(human, h) {
  const w = world({ human, ball: { state: 5, u: 196, h: 340 }, fielders: { SS: { state: 3 }, '2B': { state: 3 } } })
  w.contact(); w.nextFrame(); w.padFor('SS')
  pastWindow(w, 'SS')
  expect(w.ctrl()).toBe(10)
  w.mem[0x0454] = h & 255; w.mem[0x0455] = h >> 8
  const ctrlAfter = []
  for (let i = 1; i <= 25; i++) { w.nextFrame(); w.padFor('SS'); ctrlAfter.push(w.ctrl()) }
  return ctrlAfter
}

test('hysteresis, human side: a candidate more than 20 better takes over only once HOLD reaches 20', () => {
  const c = holdCase(true, 428) // SS 41, 2B 0: gap 41
  expect(c.slice(0, 19)).toEqual(Array(19).fill(10))
  expect(c[19]).toBe(8)
  expect(holdCase(true, 402).every((x) => x === 10)).toBe(true) // SS 28, 2B 12: gap 16 is not over 20
})

test('hysteresis, computer side: the margin is 12', () => {
  const c = holdCase(false, 402) // gap 16 > 12
  expect(c.slice(0, 19)).toEqual(Array(19).fill(10))
  expect(c[19]).toBe(8)
  expect(holdCase(false, 398).every((x) => x === 10)).toBe(true) // SS 26, 2B 14: gap 12 is not over 12
})

test('when the ball is held nobody is controlled and outfielders head back to their spots', () => {
  const w = world({ ball: { state: 9, u: 300, h: 384 }, fielders: { LF: { state: 3, at: [280, 300] }, CF: { state: 3 } } })
  w.contact(); w.mem[0x0451] = 9; w.nextFrame()
  expect(w.padFor('LF', 0x01)).toBe(0x0a) // up (+U toward 300) and left (-H toward 250)
  expect(w.ctrl()).toBe(0)
})

test('STEER: dead zone and 8 directions', () => {
  // A computer side's CTRL gets STEER toward 6 U below the ball (where the game lets him pick it up): the ball is
  // placed 6 U above the offsets.
  const dirs = [[40, 0, 0x08], [-40, 0, 0x04], [0, 40, 0x01], [0, -40, 0x02], [30, 30, 0x09], [30, -30, 0x0a], [-30, 30, 0x05], [-30, -30, 0x06], [1, 2, 0x00]]
  for (const [du, dh, want] of dirs) {
    const w = world({ human: false, ball: { state: 5, u: 202 + du, h: 338 + dh }, fielders: { SS: { state: 3 } } })
    w.contact(); w.nextFrame()
    expect(w.padFor('SS', 0)).toBe(want)
  }
})

// Extra coverage beyond the plan's list.

test('STEER: 16 directions around a fielder (cardinal only when one axis is over 2.5x the other)', () => {
  // [dU, dH] offsets of the steer point (6 U below the ball) from SS; dU counts double. Cardinal when major >
  // 2*minor + minor/2.
  const dirs = [
    [40, 0, 0x08], [40, 20, 0x08], [30, 30, 0x09], [10, 40, 0x09], [0, 40, 0x01], [-10, 40, 0x05], [-30, 30, 0x05], [-40, 20, 0x04],
    [-40, 0, 0x04], [-40, -20, 0x04], [-30, -30, 0x06], [-10, -40, 0x06], [0, -40, 0x02], [5, -40, 0x02], [30, -30, 0x0a], [40, -20, 0x08],
    [2, 0, 0x00], [-2, -4, 0x00], [3, 0, 0x08], [0, 5, 0x01],
  ]
  for (const [du, dh, want] of dirs) {
    const w = world({ human: false, ball: { state: 5, u: 202 + du, h: 338 + dh }, fielders: { SS: { state: 3 } } })
    w.contact(); w.nextFrame()
    expect(w.padFor('SS', 0), `dU ${du} dH ${dh}`).toBe(want)
  }
})

test('non-picked chasers never get the human pad; the pitcher goes back to his spot', () => {
  const w = world({ ball: { state: 5, u: 190, h: 330 }, fielders: { P: { state: 3, at: [140, 384] }, SS: { state: 3 }, '3B': { state: 3, at: [160, 300] }, LF: { state: 3 }, CF: { state: 3 }, RF: { state: 3 } } })
  w.contact(); w.nextFrame()
  for (const pad of [0x01, 0x02, 0x04, 0x08, 0x05, 0x0a]) {
    expect(w.padFor('SS', pad)).toBe(pad)
    expect(w.padFor('P', pad)).toBe(0x04) // from U 140 back down to 124
    expect(w.padFor('3B', pad)).toBe(0x04)
  }
})

test('outfielders back up an outfielder who has the play, and steer at most 48 U in when an infielder has it', () => {
  // CF picked on a ball at his spot: LF backs up behind CF (CF + (dU/4 -> 12, 0) = (342, 384)), up and right.
  const w = world({ ball: { state: 5, u: 330, h: 380 }, fielders: { LF: { state: 3 }, CF: { state: 3 }, RF: { state: 3 } } })
  w.contact(); w.nextFrame()
  expect(w.padFor('CF')).toBe(0)
  expect(w.ctrl()).toBe(12)
  expect(w.padFor('LF')).toBe(0x09)
  expect(w.padFor('RF')).toBe(0x0a)
  // A grounder to short: CF heads in toward the ball, but U stops at 330 - 48 = 282.
  const g = world({ ball: { state: 5, u: 190, h: 384 }, fielders: { SS: { state: 3, at: [190, 380] }, CF: { state: 3, at: [290, 384] } } })
  g.contact(); g.nextFrame()
  expect(g.padFor('SS')).toBe(0)
  expect(g.ctrl()).toBe(10)
  expect(g.padFor('CF')).toBe(0x04)
  g.mem[0x04e2] = 282 & 255; g.mem[0x04e3] = 282 >> 8 // CF now at U 282: holds there
  // (pads are worked out once a frame, by UPDATE; a moving fielder's every 4th frame: so it shows within 4 frames)
  for (let i = 0; i < 4; i++) { g.nextFrame(); g.padFor('SS') }
  expect(g.padFor('CF')).toBe(0)
})

test('a new play resets the state at contact', () => {
  const w = world({ ball: { state: 5, u: 190, h: 330 }, fielders: { SS: { state: 3 } } })
  w.contact(); w.nextFrame(); w.padFor('SS')
  expect(w.ctrl()).toBe(10)
  w.mem[0x0451] = 1; w.nextFrame()
  expect(w.padFor('SS', 0x04)).toBe(0x04) // dead ball: game unchanged, play over
  expect(w.mem[0x06e3]).toBe(0)
  expect(w.ctrl()).toBe(0)
  w.mem[0x0451] = 5
  expect(w.padFor('SS', 0x04)).toBe(0x04) // no contact yet: still the game's pad
  w.contact()
  expect(w.mem[0x06e3]).toBe(1)
  expect(w.mem[0x06e8]).toBe(0xff)
})

test('patch layout: hooks, FEATURES byte and code inside $A010-$B7FF and $BC00-$BFFF', () => {
  const ps = assist.build(() => false)
  expect(ps[0]).toEqual({ offset: 0xdadc, bytes: [0x20, ASSIST.padselStub & 255, ASSIST.padselStub >> 8] })
  expect(ps[1]).toEqual({ offset: 0xc9a7, bytes: [0x20, ASSIST.contactStub & 255, ASSIST.contactStub >> 8] })
  // the main loop's "set the wait flag" (7:F037, file 0xF047) -> JSR <IDLE stub>, NOP
  expect(ps[2]).toEqual({ offset: 0xf047, bytes: [0x20, ASSIST.idleStub & 255, ASSIST.idleStub >> 8, 0xea] })
  expect(ps[3]).toEqual({ offset: 0x6010, bytes: [0] })
  expect(ps[4].offset).toBe(0x6020)
  expect(ps[4].bytes.length).toBeLessThanOrEqual(0xb800 - 0xa010) // ratings tables start at $B800
  // the rest of the code after the ratings code (which ends at $BBFF), up to the end of the bank
  expect(ps[5].offset).toBe(0x6010 + 0x1c00)
  expect(ps[5].bytes.length).toBeGreaterThan(0)
  expect(ps[5].bytes.length).toBeLessThanOrEqual(0x400)
  expect(ps).toHaveLength(6)
  expect(assist.build((id) => id === 'assist-lead')[3].bytes).toEqual([1])
  expect(assist.build((id) => id === 'assist-switch')[3].bytes).toEqual([2])
})

test('IDLE (main loop, before the NMI wait) runs UPDATE for the coming frame; its chasers then skip the far call', () => {
  const w = world({ ball: { state: 5, u: 190, h: 330, du: 0, dh: 0 }, fielders: { SS: { state: 3 }, '3B': { state: 3, at: [160, 300] }, LF: { state: 3 }, CF: { state: 3 }, RF: { state: 3 } } })
  // no play yet: the stub only sets the wait flag
  w.mem[0x02] = 0
  const r0 = w.cpu.call(ASSIST.idleStub)
  expect(w.mem[0x02]).toBe(1)
  expect(r0.cycles).toBeLessThan(40)
  w.contact(); w.nextFrame()
  expect(w.padFor('SS', 0x08)).toBe(0x08) // contact frame: UPDATE from the first chaser, as before
  w.mem[0x02] = 0
  w.cpu.call(ASSIST.idleStub)
  expect(w.mem[0x06e2]).toBe((w.mem[0x01] + 1) & 255) // LASTF = the coming frame
  const hold = w.mem[0x06e1]
  w.nextFrame()
  expect(w.padFor('3B', 0x08)).toBe(0x04) // from the cache: back toward his spot
  expect(w.cycles).toBeLessThan(80) // fast path, no far call
  expect(w.padFor('SS', 0x09)).toBe(0x09) // the human CTRL: the pad itself
  expect(w.mem[0x06e1]).toBe(hold) // no UPDATE ran in the frame
  expect(w.ctrl()).toBe(10)
})

test('IDLE: if the NMI comes during the scoring, the pads phase waits (last frame\'s pads stay for one frame)', () => {
  const w = world({ ball: { state: 5, u: 190, h: 330, du: 0, dh: 0 }, fielders: { SS: { state: 3 }, '3B': { state: 3, at: [160, 300] } } })
  w.contact(); w.nextFrame(); w.padFor('SS')
  // the wait flag is already clear when the scoring ends: the NMI came. (The stub sets it, so start IDLE itself.)
  // A pads phase would see CTRL changed from the 9 we put in PCTRL ($06BF) and put back 10 (and bit 7).
  w.mem[0x06bf] = 0x89
  w.mem[0x06eb + 9 - 5] = 0x77 // 3B's score: the scoring writes it again
  w.mem[0x02] = 0
  w.cpu.call(ASSIST.labels.idle)
  expect(w.mem[0x06eb + 9 - 5]).not.toBe(0x77) // the scoring ran
  expect(w.mem[0x06bf]).toBe(0x89) // pads phase skipped
  expect(w.mem[0x06e2]).toBe((w.mem[0x01] + 1) & 255) // but the frame still takes the fast path
  w.nextFrame()
  expect(w.padFor('3B', 0x08)).toBe(0x04) // last frame's pad
})

test('per-frame cost stays small', () => {
  // A fly in the air with five chasers. The contact frame's first PADSEL runs UPDATE (landing simulation, the pick,
  // and every chaser's pad once). After that UPDATE runs in IDLE, in the main loop's wait for the NMI, and a frame's
  // chasers take the bank-7 fast path. Long flight (hits the 255-frame cap): the worst case for the simulation.
  const chasers = ['P', 'SS', 'LF', 'CF', 'RF']
  const cost = (drag) => {
    const w = world({ ball: { state: 3, u: 99, h: 384, du: 1.5, dh: 0.5, z: 0, dz: 2.5 }, fielders: { P: { state: 3 }, SS: { state: 3 }, LF: { state: 3 }, CF: { state: 3 }, RF: { state: 3 } } })
    w.mem[0x017e] = drag
    const contact = w.contact().cycles
    w.nextFrame()
    w.padFor('CF'); const first = w.cycles // UPDATE with the landing simulation
    const idle = [], frame = []
    for (let f = 0; f < 8; f++) {
      w.mem[0x02] = 0; idle.push(w.cpu.call(ASSIST.idleStub).cycles)
      w.nextFrame()
      let c = 0
      for (const pos of chasers) { w.padFor(pos); c += w.cycles }
      frame.push(c)
    }
    const sorted = [...idle].sort((a, b) => a - b)
    return { contact, first, idle: sorted[sorted.length - 2], rerun: sorted[sorted.length - 1], frame: Math.max(...frame) }
  }
  const plain = cost(0), dragged = cost(7)
  console.log(`assist cycles: contact ${plain.contact}, first update ${plain.first} (with drag ${dragged.first}), idle ${plain.idle} (capped-flight rerun ${plain.rerun}, with drag ${dragged.rerun}), in-frame (5 chasers) max ${plain.frame}`)
  // A frame is about 29,800 CPU cycles. The landing simulation runs once per flight (cached after that; a capped
  // flight reruns it every 8 frames until it lands inside the cap). The contact frame also works out every chaser's
  // pad once (about 1,000 more than before the pad cache).
  // Limits sit about 5% above the measured cost (11274, 15991, 4813, 14118 on 2026-12-26), so a real increase shows
  // up here; they are a tripwire, not the budget. The budget is the emulator lag check (frames the game drops over
  // the saved-state lag set: 37 before the intercept search, 42 with it), since UPDATE runs in the game's idle loop.
  expect(plain.first).toBeLessThan(11900) // (11300 before the intercept search; 11000 before step 4)
  expect(dragged.first).toBeLessThan(16800) // (16000 before the intercept search)
  expect(plain.idle).toBeLessThan(5100) // (4900 before the intercept search; 4500 before step 4)
  expect(dragged.rerun).toBeLessThan(14900) // (14300 before the intercept search)
  expect(plain.frame).toBeLessThan(5 * 70)
})

// ---------------------------------------------------------------------------------------------------------------
// Step 2 (FEATURES bit 0, switch 'assist-lead'): pick and steer by intercept time.
// Reference model in plain JS, same rules and the same integer steps as the 6502 code, so the tests can compare the
// 6502 result with it. "R" values are 1/256 px with U doubled (one U unit is two H units of real distance).
const FENCE = { U: 361, HLO: 150, HHI: 621 } // the walk stops before the ball reaches U >= 361, H < 150 or H >= 621
const BIAS1 = [8, 8, 0, -2, -2, -4, -6, -8, -6] // step 1's score bias (the no-intercept fallback uses step 1's score)
const BIAS2 = [0, 0, 0, 2, 2, 4, 6, 8, 6] // frames taken off an intercept time: CF 8, LF/RF 6, SS 4, 2B/3B 2
const ORDER = [2, 3, 4, 5, 6, 7, 8, 0, 1] // selection order (ties go to the earlier one, so P and C come last)
const intPart = (r) => Math.floor(r / 256)
const near = (r) => { const i = intPart(r); return i >= 0 && i <= 255 ? i : i < 0 && i >= -255 ? -i : null }
function score1(slot, f, su, sh) {
  const du = Math.abs(2 * (su - f.u)), dh = Math.abs(sh - f.h)
  const t = (Math.max(du, dh) + ((3 * Math.min(du, dh)) >> 3)) >> 1
  return Math.max(0, Math.min(255, Math.min(255, t) + BIAS1[slot]))
}
// One candidate: walk the ball's ground line from the base point b in 8-frame steps (16 points), his reach growing by
// 8 x speed / 256 a step from speed x t0 / 256 + 8. Score = 8 x the first step he reaches; else 0xB0 + step 1's score
// to the last point / 4. The point is where he meets the ball (or the last point). bound: his effective score
// matters only below it (0xB0 and up: no bound); the walk then stops at the last step that could beat it (score 0xFD).
function walkModel(slot, f, b, du, dh, drag, t0, bound = 0xff) {
  let km = 15
  if (bound < 0xb0) {
    const v = bound + BIAS2[slot] - 9
    if (v < 0) return { score: 0xfd }
    km = Math.min(15, v >> 3)
  }
  let ru = 2 * ((b.u * 256 + b.uf) - f.u * 256), rh = (b.h * 256 + b.hf) - f.h * 256
  let svu = 16 * (drag && du >= 0 ? Math.max(0, du - (t0 >> 2) * drag) : du)
  const svh = 8 * dh, ds = drag && du >= 0 ? 32 * drag : 0
  let rad = Math.min(0xffff, f.speed * t0 + 0x800)
  const checkU = svu > 0, up = svh >= 0
  const lu = 2 * (FENCE.U - f.u), lh = up ? FENCE.HHI - f.h : FENCE.HLO - f.h
  let frozen = false, hit = -1
  // Under a bound a far axis (256 px or more) that can no longer close ends the walk: stopped at the fence, or the
  // ball moving away on it (U only without drag).
  const far = (r) => intPart(r) > 255 || intPart(r) < -256
  for (let k = 0; k <= km; k++) {
    const a = near(ru), c = near(rh)
    if (bound < 0xb0) {
      if (far(ru) && (frozen || ((ru < 0) === (svu < 0) && !ds))) return { score: 0xfd }
      if (a !== null && far(rh) && (frozen || (rh < 0) === (svh < 0))) return { score: 0xfd }
    }
    if (a !== null && c !== null) {
      const mx = Math.max(a, c), mn = Math.min(a, c), oct = mx + (mn >> 2) + (mn >> 3)
      if (oct < 256 && oct <= rad >> 8) { hit = k; break }
    }
    if (k === km) break
    rad = Math.min(0xffff, rad + 8 * f.speed)
    if (frozen) continue
    ru += svu; rh += svh
    if ((checkU && intPart(ru) >= lu) || (up ? intPart(rh) >= lh : intPart(rh) < lh)) { ru -= svu; rh -= svh; frozen = true }
    else if (ds && svu >= 0) svu -= ds
  }
  if (hit < 0 && bound < 0xb0) return { score: 0xfd } // under a bound only a reach can matter
  const pt = () => [Math.max(0, f.u + (intPart(ru) >> 1)), Math.max(0, f.h + intPart(rh))]
  const point = pt()
  if (hit < 0) return { score: 0xb0 + (score1(slot, f, ...point) >> 2), point }
  // CTRL's steering point on the ground (the search): on from the first reach while his slack (reach - distance,
  // whole px) grows; stop at the first point with 12 or more, at the point before the slack fell or he lost the reach,
  // or at step 15.
  const octOf = () => { const a = near(ru), c = near(rh); if (a === null || c === null) return 256; const mx = Math.max(a, c), mn = Math.min(a, c); return mx + (mn >> 2) + (mn >> 3) }
  let prev = 0, k = hit
  for (;;) {
    const oct = octOf(), slack = (rad >> 8) - oct
    if (oct > 255 || slack < 0 || slack < prev) { ru -= svu; rh -= svh; break }
    if (slack >= 12 || k === 15) break
    prev = slack; k++
    rad = Math.min(0xffff, rad + 8 * f.speed)
    if (frozen) continue
    ru += svu; rh += svh
    if ((checkU && intPart(ru) >= lu) || (up ? intPart(rh) >= lh : intPart(rh) < lh)) { ru -= svu; rh -= svh; frozen = true }
    else if (ds && svu >= 0) svu -= ds
  }
  return { score: 8 * hit, point, aim: pt() }
}
const effOf = (slot, score, others) => score < 0xb0 ? score + 8 - BIAS2[slot] + (slot < 2 && others ? 8 : 0) : score
// The pick on a change (all candidates scored), read from the test world's memory (ball on the ground, so t0 = 0):
// in the order 1B..RF, P, C, each walk bounded by the best so far (branch and bound). raw: the unbounded walks.
function modelPick(w) {
  const m = w.mem, s16 = (a) => { const v = m[a] | (m[a + 1] << 8); return v >= 0x8000 ? v - 0x10000 : v }
  const b = { u: m[0x0452] | (m[0x0453] << 8), h: m[0x0454] | (m[0x0455] << 8), uf: m[0x0456], hf: m[0x0457] }
  const cands = {}
  Object.keys(CODES).forEach((pos, slot) => {
    const rec = 0x0470 + slot * 16
    if (m[rec + 1] === 2 || m[rec + 1] === 3) cands[slot] = { u: m[rec + 2] | (m[rec + 3] << 8), h: m[rec + 4] | (m[rec + 5] << 8), speed: m[rec + 9] }
  })
  const run = (slot, bound) => walkModel(slot, cands[slot], b, s16(0x013c), s16(0x013e), m[0x017e], 0, bound)
  const walks = {}, raw = {}
  let code = 0, best = 0xff, others = false
  for (const slot of ORDER) {
    if (slot === 0) others = best < 0xb0
    if (!cands[slot]) continue
    raw[slot] = run(slot, 0xff)
    walks[slot] = run(slot, slot < 2 && others ? Math.max(0, best - 8) : best)
    const e = effOf(slot, walks[slot].score, others)
    if (e < best) { best = e; code = slot + 5 }
  }
  return { code, walks, raw }
}

const LEAD = (id) => id === 'assist-lead' // build with FEATURES = 1
// Run frames until the re-pick after a change is done (one candidate a frame; PEND $06F7 back to 0).
function repick(w, pos) {
  let frames = 0
  do { w.nextFrame(); w.padFor(pos); frames++ } while (w.mem[0x06f7] !== 0 && frames < 10)
  expect(w.mem[0x06f7]).toBe(0)
  return frames
}
const ALLC = (...ps) => Object.fromEntries(ps.map((p) => [p, { state: 3 }]))
const tgtOf = (w) => [w.mem[0x06e4] | (w.mem[0x06e5] << 8), w.mem[0x06e6] | (w.mem[0x06e7] << 8)]
// Right after a pick, RR is the slot before CTRL's (wrapping from P, slot 0, to RF, slot 8), so the round robin
// scores him, with his intercept search, in the very next frame; returns the model for that frame.
function toSearch(w, pos) {
  const slot = CODES[pos] - 5
  expect(w.mem[ASSIST.RR]).toBe(slot === 0 ? 8 : slot - 1)
  const model = modelPick(w)
  w.nextFrame(); w.padFor(pos)
  expect(w.mem[ASSIST.RR]).toBe(slot)
  return model
}
function leadPick(ball, chasers, extra = {}, human = true) {
  const fielders = { ...ALLC(...chasers), ...extra }
  const w = world({ human, on: LEAD, ball: { state: 5, ...ball }, fielders })
  w.contact()
  repick(w, chasers[0])
  const model = modelPick(w)
  expect(w.ctrl()).toBe(model.code)
  // SCORE holds the score with the position bias applied (P's and C's penalty is added when picking).
  Object.keys(model.walks).forEach((slot) => expect(w.mem[0x06eb + +slot], `score of slot ${slot}`).toBe(effOf(+slot, model.walks[slot].score, false)))
  return { w, model }
}
const INF = ['P', '3B', 'SS', 'LF', 'CF', 'RF']

test('step 2: grounder through the SS-3B hole at about 2.6 true px/frame goes to SS', () => {
  const { w } = leadPick({ u: 99, h: 384, du: 1.2, dh: -1.0 }, INF)
  expect(w.ctrl()).toBe(10)
})

test('step 2: the same line twice as fast goes to LF (no infielder can reach it in time)', () => {
  // (The plan's dH -1.8 passes 26 px from SS after 40 frames, inside his reach of 20 + 8, so the line is moved a bit
  // further toward third: dH = -2.0.)
  const { w, model } = leadPick({ u: 99, h: 384, du: 2.4, dh: -2.0 }, INF)
  expect(model.raw[5].score).toBeGreaterThanOrEqual(0xb0) // SS cannot reach it
  expect(w.ctrl()).toBe(11)
})

test('step 2: 1B is nearer now, but 2B cuts the ball off first', () => {
  const { w, model } = leadPick({ u: 150, h: 440, du: 0.6, dh: 0 }, ['P', '1B', '2B', 'LF', 'CF', 'RF'])
  expect(w.ctrl()).toBe(8)
  // Distance to the ball now would have taken 1B (step 1 on a standing ball).
  const s1 = world({ ball: { state: 5, u: 150, h: 440 }, fielders: ALLC('P', '1B', '2B', 'LF', 'CF', 'RF') })
  s1.contact(); s1.nextFrame(); s1.padFor('1B')
  expect(s1.ctrl()).toBe(7)
  expect(model.raw[3]).toMatchObject({ score: 56, point: [183, 440] }) // 2B meets it 56 frames on
})

test('step 2: a ball into the gap that nobody can reach goes to the outfielder nearest the last point', () => {
  const { w, model } = leadPick({ u: 220, h: 345, du: 3.0, dh: -0.93 }, ['P', 'SS', 'LF', 'CF', 'RF'])
  for (const slot of [0, 5, 6, 7, 8]) expect(model.raw[slot].score).toBeGreaterThanOrEqual(0xb0)
  expect(model.raw[7].point[0]).toBeLessThan(FENCE.U) // the walk stopped at the fence box
  expect(w.ctrl()).toBe(12)
})

test('step 2: bunt: the smallest time wins, but C and P only when they are better by more than 8 frames', () => {
  // 3B charging at (125, 330); P, C, 1B and 3B chase a 0.4 px/frame ball toward third.
  const a = leadPick({ u: 99, h: 384, du: 0.15, dh: -0.35 }, ['P', 'C', '1B', '3B'], { '3B': { state: 3, at: [125, 330] } })
  expect([a.model.raw[1].score, a.model.raw[4].score]).toEqual([64, 72]) // C 8 frames better than 3B: not enough
  expect(a.w.ctrl()).toBe(9)
  const b = leadPick({ u: 99, h: 384, du: 0.1, dh: -0.38 }, ['P', 'C', '1B', '3B'], { '3B': { state: 3, at: [125, 330] } })
  expect([b.model.raw[1].score, b.model.raw[4].score]).toEqual([32, 80])
  expect(b.w.ctrl()).toBe(6)
  // Only C and P can reach it: no penalty, C (earlier time) wins outright.
  const c = leadPick({ u: 99, h: 384, du: 0.1, dh: -0.38 }, ['P', 'C'])
  expect(c.w.ctrl()).toBe(6)
})

test('step 2: the computer steers its pick at the intercept point, not at the ball', () => {
  const { w, model } = leadPick({ u: 99, h: 384, du: 1.2, dh: -1.0 }, INF, {}, false)
  expect(w.ctrl()).toBe(10)
  // He first reaches the ball at (185, 312); with 12 px of slack at (194, 304), one step on, across from him
  expect(model.raw[5].point).toEqual([185, 312])
  expect(model.raw[5].aim).toEqual([194, 304])
  // Just picked: TGT is his first in-time point; the search runs at his next round-robin turn
  expect(tgtOf(w)).toEqual(model.raw[5].point)
  const m2 = toSearch(w, 'SS')
  expect(tgtOf(w)).toEqual(m2.raw[5].aim)
  expect(m2.raw[5].aim).not.toEqual(m2.raw[5].point)
  expect(w.padFor('SS', 0x01)).toBe(0x06) // down and left toward his point, 6 U below it; toward the ball would be down only
})

test('step 2: cost of the round robin and of a full re-pick', () => {
  // Cycles of the first PADSEL call of a frame (far call + UPDATE; the caller is CTRL on a human side, so his own
  // decision is just the pad). A re-pick after a change scores one candidate a frame. The plan's target was 2500 a frame; a full 16-step walk costs about 150 cycles a
  // step, so only frames whose walk is cut short by the bound get there (see the notes, "Assisted fielding, step 2").
  const rr = [], full = []
  for (const [ball, chasers] of [
    [{ u: 99, h: 384, du: 1.2, dh: -1.0 }, INF],
    [{ u: 99, h: 384, du: 2.4, dh: -2.0 }, INF],
    [{ u: 220, h: 345, du: 3.0, dh: -0.93 }, ['P', 'SS', 'LF', 'CF', 'RF']],
    [{ u: 150, h: 440, du: 0.6, dh: 0 }, ['P', '1B', '2B', 'LF', 'CF', 'RF']],
    [{ u: 99, h: 384, du: 0.15, dh: -0.35 }, ['P', 'C', '1B', '3B']],
  ]) {
    const w = world({ on: LEAD, ball: { state: 5, ...ball }, fielders: ALLC(...chasers) })
    w.contact()
    do { w.nextFrame(); w.padFor(chasers[0]); full.push(w.cycles) } while (w.mem[0x06f7] !== 0)
    for (let i = 0; i < 9; i++) { w.nextFrame(); w.padFor(Object.keys(CODES)[w.ctrl() - 5]); rr.push(w.cycles) }
  }
  // A fly: the frame that runs the landing simulation scores nobody; the next one re-picks everything.
  const f = world({ on: LEAD, ball: { state: 3, u: 99, h: 384, du: 1.5, dh: 0.5, z: 0, dz: 2.5 }, fielders: ALLC('P', 'SS', 'LF', 'CF', 'RF') })
  f.contact(); f.nextFrame(); f.padFor('CF'); const land = f.cycles
  expect(f.mem[0x06f7]).not.toBe(0) // PEND
  do { f.nextFrame(); f.padFor('CF'); full.push(f.cycles) } while (f.mem[0x06f7] !== 0)
  expect(f.ctrl()).toBe(12)
  const mean = (a) => Math.round(a.reduce((x, y) => x + y) / a.length)
  console.log(`step 2 cycles: round robin max ${Math.max(...rr)} mean ${mean(rr)}; full re-pick ${full.join(" ")}; fly landing frame ${land}`)
  // (These first calls now also run the pads phase for every chaser, which the chasers' own calls used to do.)
  // About 5% above the measured cost (6979, 4498, 9407 on 2026-12-26); see the note in the cost test above. The
  // intercept search walks on past the first in-time step (up to 15 steps) when the evaluated fielder is CTRL.
  expect(Math.max(...rr)).toBeLessThan(7400) // (6650 before the intercept search; 6500 before padwatch / lock)
  expect(mean(rr)).toBeLessThan(4750) // (4300 before the intercept search; 4000 before the loose-ball checks)
  // the last re-pick frame may also work out the new CTRL's point (7500 before the loose-ball checks)
  expect(Math.max(...full)).toBeLessThan(9900) // (8500 before the intercept search; 8100 before step 4)
})

test('step 2: round robin evaluates one candidate a frame and keeps the pick without a change', () => {
  const { w } = leadPick({ u: 99, h: 384, du: 1.2, dh: -1.0 }, INF)
  expect(w.mem[0x06e1]).toBe(0) // HOLD starts once the re-pick is done
  const seen = new Set()
  for (let i = 0; i < 12; i++) { w.nextFrame(); w.padFor('SS'); seen.add(w.mem[0x06f5]); expect(w.ctrl()).toBe(10) }
  expect([...seen].sort()).toEqual([0, 4, 5, 6, 7, 8]) // RR index visits every chasing slot
})

test('step 2 off: FEATURES = 0 keeps step 1 (pick by distance to the ball now)', () => {
  const w = world({ ball: { state: 5, u: 150, h: 440 }, fielders: ALLC('P', '1B', '2B') })
  expect(w.mem[0xa000]).toBe(0)
  w.contact(); w.nextFrame(); w.padFor('1B')
  expect(w.ctrl()).toBe(7)
})

// SS at (196, 338) and 2B at (196, 430), a ball standing at U 196 (state 5, no speed). SS is picked with the ball at
// H 340, then it moves to H. Effective scores there: 8 x ceil((distance - 8) / 4) + 8 - bias, or no reach past 15
// steps. The round robin re-scores both within two frames; a switch needs HOLD >= 20 and best + margin < CTRL's.
function holdCase2(human, h) {
  const w = world({ human, on: LEAD, ball: { state: 5, u: 196, h: 340 }, fielders: ALLC('SS', '2B') })
  w.contact(); repick(w, 'SS')
  expect(w.ctrl()).toBe(10)
  w.mem[0x0454] = h & 255; w.mem[0x0455] = h >> 8
  const ctrlAfter = []
  for (let i = 1; i <= 25; i++) { w.nextFrame(); w.padFor('SS'); ctrlAfter.push(w.ctrl()) }
  return { ctrlAfter, ss: w.mem[0x06eb + 5], b2: w.mem[0x06eb + 3] }
}

test('step 2 hysteresis: a better candidate takes over only after HOLD 20 and by more than the margin (40 human, 24 computer)', () => {
  const far = holdCase2(true, 420) // SS cannot reach it any more, 2B is right there
  expect([far.ss >= 0xb0, far.b2]).toEqual([true, 14])
  expect(far.ctrlAfter.slice(0, 19)).toEqual(Array(19).fill(10))
  expect(far.ctrlAfter[19]).toBe(8)
  const near = holdCase2(true, 394) // SS 100, 2B 62: 38 better, not over the human margin
  expect([near.ss, near.b2]).toEqual([100, 0xfd]) // (2B's walk stops once he cannot beat SS by the margin)
  expect(near.ctrlAfter.every((x) => x === 10)).toBe(true)
  const cpu = holdCase2(false, 394) // ... but over the computer's
  expect(cpu.b2).toBe(62)
  expect(cpu.ctrlAfter.slice(0, 19)).toEqual(Array(19).fill(10))
  expect(cpu.ctrlAfter[19]).toBe(8)
})

test('step 2: a change within the margin re-picks but keeps CTRL; beyond it, switches when the re-pick ends', () => {
  const run = (h, human = true) => {
    const w = world({ human, on: LEAD, ball: { state: 5, u: 196, h: 340 }, fielders: ALLC('SS', '2B') })
    w.contact(); repick(w, 'SS')
    expect(w.ctrl()).toBe(10)
    w.mem[0x0454] = h & 255; w.mem[0x0455] = h >> 8
    w.mem[0x013e] = 0xff; w.mem[0x013f] = 0xff // dH -1/256: a direction change that hardly moves the ball
    w.nextFrame(); w.padFor('SS')
    expect(w.mem[0x06f7]).not.toBe(0)
    repick(w, 'SS')
    return [w.ctrl(), w.mem[0x06eb + 5], w.mem[0x06eb + 3]]
  }
  expect(run(420)[0]).toBe(8) // SS cannot reach it any more
  expect(run(394)).toEqual([10, 100, 70]) // SS 100, 2B 70: 30 better, not over the human margin 40
  expect(run(394, false)).toEqual([8, 100, 70]) // ... but over the computer's 24
})

test('step 2: a change re-picks over the next frames while CTRL keeps running, then switches at once', () => {
  const w = world({ on: LEAD, ball: { state: 5, u: 196, h: 340, dh: -0.5 }, fielders: ALLC('SS', '2B') })
  w.contact(); repick(w, 'SS')
  expect(w.ctrl()).toBe(10)
  w.mem[0x0454] = 420 & 255; w.mem[0x0455] = 420 >> 8
  w.mem[0x013e] = 0x80; w.mem[0x013f] = 0x00 // dH now +0.5, toward 2B: velocity sign change, no HOLD wait
  w.nextFrame(); w.padFor('SS')
  expect(w.mem[0x06f7]).not.toBe(0) // re-pick under way
  expect(w.ctrl()).toBe(10)
  const frames = repick(w, 'SS')
  expect(frames).toBeLessThanOrEqual(2)
  expect(w.ctrl()).toBe(8)
})

test('step 2: a fly is picked by intercept time from its landing point', () => {
  // Lands at (315, 316) after 116 frames (see the step 1 bias test): LF and CF both get there in time (score 0 + 8 -
  // bias), so CF (bias 8) takes it; TGT stays the landing point while the ball is up.
  const w = world({ on: LEAD, ball: { state: 3, u: 99, h: 384, du: 1.862, dh: -0.582, z: 0, dz: 1.0 }, fielders: ALLC('LF', 'CF', 'RF', 'SS') })
  w.contact(); w.nextFrame(); w.padFor('CF') // the landing simulation runs in this frame
  repick(w, 'CF')
  const tgt = [w.mem[0x06e4] | (w.mem[0x06e5] << 8), w.mem[0x06e6] | (w.mem[0x06e7] << 8)]
  expect(tgt).toEqual([315, 316])
  // The model from the landing point, T0 frames out (LANDF - frame counter): CF is not there at T0 (79 px away, reach
  // 73) but reaches the ball's line one step later; LF (slot 6, scored a frame earlier) does no better.
  const t0 = (w.mem[0x06f6] - w.mem[0x01]) & 255
  const cf = walkModel(7, { u: 330, h: 384, speed: 0x90 }, { u: tgt[0], h: tgt[1], uf: 0x80, hf: 0x80 }, 477, -149, 0, t0)
  expect(cf.score).toBe(8)
  // (a fly into the outfield taken one step after it lands: ofpen adds $60 for an outfielder on the roll)
  expect(w.mem[0x06eb + 7]).toBe(effOf(7, cf.score) + 0x60)
  expect(w.mem[0x06eb + 6]).toBeGreaterThan(w.mem[0x06eb + 7])
  expect(w.ctrl()).toBe(12)
})

test('step 2: a fielder is controlled from the first frame after contact while the re-pick runs (step 1 pick meanwhile)', () => {
  // Grounder through the SS-3B hole: the provisional pick is step 1's (nearest to the ball by score1), the re-pick then
  // moves control to the intercept pick (SS) at once.
  const w = world({ human: true, on: LEAD, ball: { state: 3, u: 99, h: 384, du: 1.2, dh: -1.0 }, fielders: ALLC(...INF) })
  w.contact(); w.nextFrame(); w.padFor('SS')
  expect(w.mem[0x06f7]).not.toBe(0) // re-pick under way
  expect(w.ctrl()).not.toBe(0)
  const tgt = [w.mem[0x06e4] | (w.mem[0x06e5] << 8), w.mem[0x06e6] | (w.mem[0x06e7] << 8)]
  expect(tgt).toEqual([99, 384]) // steering to the ball meanwhile
  repick(w, 'SS')
  expect(w.ctrl()).toBe(10)
  // A fly: the contact frame runs the landing simulation, the next frame already has a CTRL.
  const f = world({ human: true, on: LEAD, ball: { state: 3, u: 99, h: 384, du: 1.862, dh: -0.582, z: 0, dz: 1.0 }, fielders: ALLC('LF', 'CF', 'RF', 'SS') })
  f.contact(); f.nextFrame(); f.padFor('CF')
  expect(f.ctrl()).toBe(0)
  f.nextFrame(); f.padFor('CF')
  expect(f.ctrl()).not.toBe(0)
})

// ---- step 1: the first pick after contact ----
// At contact P (and C) are nearest the ball, so a pick by distance to the ball itself starts on them and the
// hysteresis kept them 20-73 frames in the emulator. A grounder heading out is picked against where it crosses the
// infielders' depth (U 180), and for the first frames after contact the pick switches with no hysteresis.
const S1 = ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF']
function firstPick(ball, human = true) {
  const w = world({ human, ball: { state: 3, ...ball }, fielders: ALLC(...S1) })
  w.contact()
  const seq = []
  for (let i = 1; i <= 8; i++) { w.nextFrame(); w.padFor('SS', 0x08); seq.push(w.ctrl()) }
  return { w, seq }
}

test('step 1: grounder through the SS-3B hole is SS from the first frame (not P, though P is nearest)', () => {
  expect(firstPick({ u: 99, h: 384, du: 1.2, dh: -1.0 }).seq).toEqual(Array(8).fill(10))
})

test('step 1: grounder toward 2B is 2B, one up the middle-left is SS, a slow roller is still P or C', () => {
  expect(firstPick({ u: 99, h: 384, du: 1.5, dh: 1.0 }).seq.at(-1)).toBe(8) // passes P 17 H off, out of his reach
  expect(firstPick({ u: 99, h: 384, du: 1.0, dh: -0.8 }).seq.at(-1)).toBe(10) // passes P 20 H off at 25 frames: SS
  expect(firstPick({ u: 99, h: 384, du: 1.0, dh: -0.3 }).seq.at(-1)).toBe(5) // 8 H off: P fields it
  expect([5, 6]).toContain(firstPick({ u: 99, h: 384, du: 0.3, dh: 0.1 }).seq.at(-1))
})

test('step 1: the computer steers CTRL at the crossing point when it is nearer to him than the ball', () => {
  const { w } = firstPick({ u: 99, h: 384, du: 1.2, dh: -1.0 }, false)
  expect([w.mem[0x06e4] | (w.mem[0x06e5] << 8), w.mem[0x06e6] | (w.mem[0x06e7] << 8)]).toEqual([180, 312])
  expect(w.padFor('SS', 0)).toBe(0x06) // SS (196, 338): down and left, toward (174, 312), not at the ball near home
})

test('step 1: a comebacker that will reach the pitcher is his, not the fielder behind him (aim stops at P)', () => {
  // P at (124, 384); the ball meets his U 16 frames on, 5 H off: in his reach. Unpatched, P fields these.
  const r = firstPick({ u: 99, h: 384, du: 1.6, dh: 0.3 })
  expect(r.seq.at(-1)).toBe(5)
  // A ball that goes by him wider (about 21 H) is left to the infielder behind.
  expect(firstPick({ u: 99, h: 384, du: 1.6, dh: 1.3 }).seq.at(-1)).toBe(8)
})

test('step 1: a grounder to 1B\'s right: 1B is steered to where the ball crosses his depth, not down at the ball', () => {
  const w = world({ human: false, ball: { state: 3, u: 104, h: 394, du: 1.1, dh: 1.8, z: 2 }, fielders: { '1B': { state: 3, at: [159, 478] }, '2B': { state: 3 }, RF: { state: 3 }, P: { state: 3, at: [137, 384] } } })
  w.contact(); w.nextFrame(); w.padFor('1B')
  expect(w.ctrl()).toBe(7)
  const t = [w.mem[0x06e4] | (w.mem[0x06e5] << 8), w.mem[0x06e6] | (w.mem[0x06e7] << 8)]
  expect(t[0]).toBe(159)
  expect(t[1]).toBeGreaterThanOrEqual(484) // the line at U 159 is at H 484; the 8-frame step can carry it up to 14 H on
  expect(t[1]).toBeLessThanOrEqual(498)
  w.nextFrame()
  expect(w.padFor('1B', 0) & 0x04).toBe(0x04) // down a little (to 6 U below the point), never up
  expect(w.padFor('1B', 0) & 0x02).toBe(0) // and not left toward the ball
})

test('step 1: no hysteresis in the first 12 frames after contact, then the usual 20 frames', () => {
  // A ball standing between P and SS, moved by hand: early moves switch at once, later ones wait for HOLD 20.
  const w = world({ ball: { state: 5, u: 130, h: 384 }, fielders: ALLC('P', 'SS', '3B') })
  w.contact(); w.nextFrame(); w.padFor('SS')
  expect(w.ctrl()).toBe(5)
  w.mem[0x0452] = 190; w.mem[0x0454] = 340 & 255; w.mem[0x0455] = 1
  w.nextFrame(); w.padFor('SS')
  expect(w.ctrl()).toBe(10)
  w.mem[0x0452] = 130; w.mem[0x0454] = 384 & 255
  w.nextFrame(); w.padFor('SS')
  expect(w.ctrl()).toBe(5)
  for (let i = 0; i < 12; i++) { w.nextFrame(); w.padFor('SS') }
  w.mem[0x0452] = 190; w.mem[0x0454] = 340 & 255
  w.nextFrame(); w.padFor('SS')
  expect(w.ctrl()).toBe(5) // past the window: waits for HOLD 20
})

test('step 1: a grounder that leaves the bat with a small hop is still picked where it reaches the infielders', () => {
  // In the air the pick starts from the landing point (short of the infield here) and goes on along the ball's line.
  expect(firstPick({ u: 99, h: 384, du: 1.2, dh: -1.0, z: 2, dz: 0.25 }).seq).toEqual(Array(8).fill(10))
})

test('step 1: the no-hysteresis window is one-shot: 256 frames later the counter wraps but switching still waits', () => {
  // As holdCase(true, 402): SS 28, 2B 12, a gap of 16, under the human margin of 20, so SS must keep it.
  const w = world({ ball: { state: 5, u: 196, h: 340 }, fielders: { SS: { state: 3 }, '2B': { state: 3 } } })
  w.contact()
  for (let i = 1; i <= 257; i++) { w.nextFrame(); w.padFor('SS') }
  expect(w.ctrl()).toBe(10)
  w.mem[0x0454] = 402 & 255; w.mem[0x0455] = 402 >> 8
  const after = []
  for (let i = 0; i < 6; i++) { w.nextFrame(); w.padFor('SS'); after.push(w.ctrl()) } // frame counter - contact = 2..7 again
  expect(after).toEqual(Array(6).fill(10))
})

test('step 1: an infield pop-up goes to the fielder nearest where it comes down, not where its line meets the infield', () => {
  // dZ 1.0 px/frame: up about 32 px, down at about (156, 403) some 128 frames on. 1B is nearest there (score 35, 2B
  // 43, P 43); carried on to U 180 it would be 2B's.
  expect(firstPick({ u: 99, h: 384, du: 0.45, dh: 0.15, z: 0, dz: 1.0 }).seq).toEqual(Array(8).fill(7))
  // Coming down: once it has been above the catch window (12 px) it stays a pop-up when it drops below it.
  const w = world({ ball: { state: 3, u: 150, h: 405, du: 0.45, dh: 0.15, z: 30, dz: -0.5 }, fielders: ALLC(...S1) })
  w.contact(); w.nextFrame(); w.padFor('1B')
  expect(w.ctrl()).toBe(7)
  w.mem[0x0459] = 4
  for (let i = 0; i < 4; i++) { w.nextFrame(); w.padFor('1B') }
  expect(w.ctrl()).toBe(7)
})

test('step 2, computer side: a second fielder chases a grounder (the candidate nearest the ball); a human side keeps one', () => {
  // Through the SS-3B hole (as above): SS is picked. On the computer side the other candidate nearest the ball by step
  // 1's score (SEC2, $06BE) is steered at the ball itself, re-chosen every second frame; the rest do what AUTO says.
  const run = (human) => {
    const { w } = leadPick({ u: 99, h: 384, du: 1.2, dh: -1.0 }, INF, {}, human)
    for (let i = 0; i < 2; i++) { w.nextFrame(); w.padFor('SS') }
    return w
  }
  const w = run(false)
  expect(w.ctrl()).toBe(10)
  const code = w.mem[0x06be]
  // by hand: step 1's score to the ball (octile(2|dU|, |dH|) / 2 + bias) for every other candidate
  const bu = w.mem[0x0452] | w.mem[0x0453] << 8, bh = w.mem[0x0454] | w.mem[0x0455] << 8
  const at = (pos) => { const r = 0x0470 + Object.keys(CODES).indexOf(pos) * 16; return [w.mem[r + 2] | w.mem[r + 3] << 8, w.mem[r + 4] | w.mem[r + 5] << 8] }
  const s1 = (pos) => { const [u, h] = at(pos); const a = Math.abs(2 * (bu - u)), b = Math.abs(bh - h); return Math.floor((Math.max(a, b) + Math.floor(3 * Math.min(a, b) / 8)) / 2) + BIAS1[CODES[pos] - 5] }
  const others = INF.filter((p) => p !== 'SS').sort((a, b) => s1(a) - s1(b) || CODES[a] - CODES[b])
  expect(code).toBe(CODES[others[0]])
  const second = others[0]
  const [u, h] = at(second)
  const pad = w.padFor(second)
  expect(pad).not.toBe(0)
  if (pad & 0x08) expect(bu).toBeGreaterThan(u); if (pad & 0x04) expect(bu).toBeLessThan(u) // toward the ball
  if (pad & 0x01) expect(bh).toBeGreaterThan(h); if (pad & 0x02) expect(bh).toBeLessThan(h)
  // the same play on a human side: no second chaser, he goes back to his spot (AUTO)
  const hm = run(true)
  expect(hm.mem[0x06be]).toBe(0)
  const [hu] = [hm.mem[0x0470 + Object.keys(CODES).indexOf(second) * 16 + 2] | hm.mem[0x0470 + Object.keys(CODES).indexOf(second) * 16 + 3] << 8]
  const spotU = START[second][0]
  expect(hm.padFor(second) & 0x0c).toBe(spotU > hu + 2 ? 0x08 : spotU < hu - 2 ? 0x04 : 0)
})

test('IDLE guard: with any fielder pointer outside page 4 (stale after a game end or mode change) it reads nothing and ends the play', () => {
  const w = world({ ball: { state: 9, u: 190, h: 330 }, fielders: { SS: { state: 3 } } })
  w.contact(); w.nextFrame(); w.padFor('SS')
  expect(w.mem[0x06e3]).toBe(1) // PLAY
  const lastf = w.mem[0x06e2]
  w.mem[0x7f] = 0x05 // RF's pointer high byte no longer in page 4
  const reads = []
  const rd = w.cpu.read.bind(w.cpu)
  w.cpu.read = (a) => { if (a >= 0x0500 && a < 0x0600) reads.push(a); return rd(a) }
  w.mem[0x02] = 0
  w.cpu.call(ASSIST.idleStub)
  w.cpu.read = rd
  expect(reads).toEqual([])
  expect(w.mem[0x06e3]).toBe(0) // PLAY cleared
  expect(w.mem[0x06e2]).toBe(lastf) // no fast path for the next frame
  w.mem[0x02] = 0
  expect(w.cpu.call(ASSIST.idleStub).cycles).toBeLessThan(40) // and from then on the stub does nothing more
})

test('a CTRL switch re-steers the outfielders at once; a standing chaser is looked at again within 16 frames', () => {
  // Grounder at SS. In the window the ball moves out to CF: CTRL becomes CF, and LF / RF must get their backup pads
  // in that same frame.
  const w = world({ ball: { state: 5, u: 196, h: 340 }, fielders: { SS: { state: 3 }, LF: { state: 3 }, CF: { state: 3 }, RF: { state: 3 } } })
  w.contact(); w.nextFrame(); w.padFor('SS')
  expect(w.ctrl()).toBe(10)
  w.mem[0x0452] = 330 & 255; w.mem[0x0453] = 330 >> 8; w.mem[0x0454] = 380 & 255; w.mem[0x0455] = 380 >> 8
  w.nextFrame(); w.padFor('SS')
  expect(w.ctrl()).toBe(12)
  expect(w.padFor('RF')).toBe(0x0a) // behind CF (as in the backup test)
  // A standing chaser whose spot is now elsewhere (moved by hand): picked up within 16 frames.
  const h = world({ ball: { state: 5, u: 196, h: 340 }, fielders: { SS: { state: 3 }, '3B': { state: 3 } } })
  h.contact(); h.nextFrame(); h.padFor('SS')
  expect(h.padFor('3B')).toBe(0)
  const rec3 = 0x0470 + 4 * 16
  h.mem[rec3 + 2] = 120 // 3B now well below his spot (U 152)
  h.mem[0x01] = 5 // frames 6..21: slot 4 comes up at 20 with & 15 (it would not with & 31)
  let seen = 0
  for (let i = 0; i < 16 && !seen; i++) { h.nextFrame(); h.padFor('SS'); seen = h.padFor('3B') }
  expect(seen & 0x08).toBe(0x08)
})

test('IDLE: a play that never ends (the game-over screen keeps the last ball state) times out after about 4000 frames', () => {
  const w = world({ ball: { state: 9, u: 190, h: 330 }, fielders: { SS: { state: 3 } } })
  w.contact(); w.nextFrame(); w.padFor('SS')
  let n = 0
  for (; n < 5000 && w.mem[0x06e3] !== 0; n++) { w.mem[0x01] = (w.mem[0x01] + 1) & 255; w.mem[0x02] = 1; w.cpu.call(ASSIST.idleStub) }
  expect(n).toBeGreaterThan(3900) // plays seen in WATCH games last up to about 1,200 frames
  expect(n).toBeLessThan(4200)
  expect(w.padFor('SS')).toBe(w.mem[0x0128]) // the game's own pad from then on
})

// Loose balls. The game picks the ball up only when it is 1-12 U above the fielder (ball U - fielder U in 1..12),
// within -5..+6 H of him and below 12 high; and a fielder at the fence cannot move further out (U up, or H away from
// the centre line). Seen in WATCH games: the computer's CTRL stopping 1-2 U above a ball at rest, and RF stuck at
// the right-field fence steering straight across at a ball a few U below him. Bits: 8 up, 4 down, 1 right, 2 left.
const DOWN = 4, RIGHT = 1
test('loose ball at rest: the computer CTRL stops below it, where the game lets him pick it up', () => {
  const w = world({ human: false, ball: { state: 5, u: 245, h: 516 }, fielders: { RF: { state: 3, at: [247, 516] } } })
  w.contact(); w.nextFrame(); w.padFor('RF')
  expect(w.ctrl()).toBe(13)
  expect(w.padFor('RF')).toBe(DOWN) // was 0: standing 2 U above the ball, which the game never picks up
  const ok = world({ human: false, ball: { state: 5, u: 245, h: 516 }, fielders: { RF: { state: 3, at: [239, 516] } } })
  ok.contact(); ok.nextFrame(); ok.padFor('RF')
  expect(ok.padFor('RF')).toBe(0) // 6 below it: there
})

test('loose ball at the fence: the computer CTRL comes down and across, not straight across into the fence', () => {
  const w = world({ human: false, ball: { state: 5, u: 220, h: 657 }, fielders: { RF: { state: 3, at: [222, 645] } } })
  w.contact(); w.nextFrame(); w.padFor('RF')
  expect(w.ctrl()).toBe(13)
  expect(w.padFor('RF')).toBe(DOWN | RIGHT)
})

// A dropped batted ball: the fielder stumbles (state 0x10/0x11 for 48 frames, then back to chasing); the ball
// state is 14 for one frame, then 5 (seen in WATCH games with drops forced).
function dropCase(human) {
  const w = world({ human, ball: { state: 3, u: 200, h: 340, z: 4 }, fielders: { SS: { state: 3, at: [204, 340] }, '3B': { state: 3 } } })
  w.contact(); w.nextFrame(); w.padFor('SS')
  expect(w.ctrl()).toBe(10)
  w.mem[0x0451] = 14; w.mem[0x0459] = 0
  const ss = 0x0470 + 5 * 16
  w.mem[ss + 1] = 0x10
  const ctrls = []
  for (let i = 0; i < 48; i++) { if (i === 1) w.mem[0x0451] = 5; w.nextFrame(); w.padFor('3B'); ctrls.push(w.ctrl()) }
  w.mem[ss + 1] = 3 // back to chasing
  w.nextFrame()
  return { w, ctrls, ss: w.padFor('SS', 0x08), b3: w.padFor('3B', 0x08) }
}

test('an error (ball state 14): the computer keeps the stumbling fielder as CTRL and he then goes to the ball', () => {
  const { w, ctrls, ss } = dropCase(false)
  expect(ctrls.every((c) => c === 10)).toBe(true)
  expect(w.ctrl()).toBe(10)
  expect(ss & DOWN).toBe(DOWN) // the ball is at U 200, he is at 204: he steps down to pick it up
})

test('an error on a human side: the pad moves someone who can reach the ball', () => {
  const { ctrls, ss, b3 } = dropCase(true)
  expect(ctrls.every((c) => c === 9)).toBe(true) // 3B while SS stumbles
  expect(b3 === 0x08 || ss === 0x08).toBe(true)
})

test('a ball state the patch does not know: chasers get the game\'s own pad', () => {
  const w = world({ human: false, ball: { state: 3, u: 200, h: 340, z: 4 }, fielders: { SS: { state: 3 }, LF: { state: 3 } } })
  w.contact(); w.nextFrame(); w.padFor('SS')
  w.mem[0x0451] = 6
  w.nextFrame()
  expect(w.padFor('LF', 0x05)).toBe(0x05)
  expect(w.padFor('SS', 0x06)).toBe(0x06)
  w.mem[0x0451] = 9 // held: chasers back to AUTO (not the pad)
  w.nextFrame()
  expect(w.padFor('LF', 0x05)).not.toBe(0x05)
})

// assist-autorun (FEATURES bit 3) and assist-lock (bit 4), human side only. $0128 = the pad, $012A = its new presses.
const AUTORUN = (id) => id === 'assist-autorun'
const LOCK = (id) => id === 'assist-lock'
const press = (w, pad, fresh) => { w.mem[0x0128] = pad; w.mem[0x012a] = fresh }

test('autorun: the human CTRL runs to the ball on his own until the player presses a direction', () => {
  const w = world({ on: AUTORUN, ball: { state: 5, u: 230, h: 380 }, fielders: { SS: { state: 3, at: [196, 338] } } })
  w.contact(); w.nextFrame()
  expect(w.padFor('SS', 0)).toBe(0x09) // up and right, toward 6 U below the ball: no pad needed
  expect(w.ctrl()).toBe(10)
  w.nextFrame(); w.nextFrame()
  expect(w.padFor('SS', 0)).toBe(0x09)
  // A new press of left: from the next update on he follows the pad
  w.nextFrame(); w.mem[0x012a] = 0x02
  w.padFor('SS', 0x02)
  w.mem[0x012a] = 0; w.nextFrame()
  expect(w.padFor('SS', 0x02)).toBe(0x02)
  w.nextFrame()
  expect(w.padFor('SS', 0)).toBe(0) // and lets go: stands (the pad), no autorun again for him
})

test('autorun: a stick held through contact is not a touch until it is moved or let go and pressed again', () => {
  const w = world({ on: AUTORUN, ball: { state: 5, u: 230, h: 380 }, fielders: { SS: { state: 3, at: [196, 338] } } })
  press(w, 0x04, 0) // down held from before contact (no new press)
  w.contact(); w.nextFrame()
  expect(w.padFor('SS', 0x04)).toBe(0x09)
  for (let i = 0; i < 6; i++) { w.nextFrame(); expect(w.padFor('SS', 0x04)).toBe(0x09) }
  w.nextFrame(); w.mem[0x012a] = 0x01 // adds right: a new press
  w.padFor('SS', 0x05)
  w.mem[0x012a] = 0; w.nextFrame()
  expect(w.padFor('SS', 0x05)).toBe(0x05)
})

test('autorun: after a switch the new CTRL runs on his own again, unless the player is steering at that moment', () => {
  const run = (padAtSwitch) => {
    const w = world({ on: AUTORUN, ball: { state: 5, u: 196, h: 340 }, fielders: { SS: { state: 3 }, LF: { state: 3 }, CF: { state: 3 }, RF: { state: 3 } } })
    w.contact(); w.nextFrame(); w.mem[0x012a] = 0x08; w.padFor('SS', 0x08) // touched SS at once
    w.mem[0x012a] = 0; w.nextFrame(); w.padFor('SS', 0x08)
    // in the window the ball moves out to CF: CTRL becomes CF
    w.mem[0x0452] = 330 & 255; w.mem[0x0453] = 330 >> 8; w.mem[0x0454] = 380 & 255; w.mem[0x0455] = 380 >> 8
    w.nextFrame(); w.padFor('SS', padAtSwitch)
    expect(w.ctrl()).toBe(12)
    w.nextFrame(); w.nextFrame()
    return w.padFor('CF', padAtSwitch)
  }
  expect(run(0)).toBe(0x04) // let go: CF at (330, 384) runs on his own to 6 U below the ball (330, 380): down
  expect(run(0x02)).toBe(0x02) // still steering: the new CTRL follows the pad
})

test('autorun off (FEATURES bit 3 clear): the human CTRL follows the pad from contact, as before', () => {
  const w = world({ ball: { state: 5, u: 230, h: 380 }, fielders: { SS: { state: 3, at: [196, 338] } } })
  w.contact(); w.nextFrame()
  expect(w.padFor('SS', 0)).toBe(0)
  expect(assist.build(AUTORUN)[3].bytes).toEqual([8])
  expect(assist.build(LOCK)[3].bytes).toEqual([16])
})

// lock: as holdCase (SS picked, then the ball moves toward 2B), with the player steering SS the whole time.
function lockCase(h, steerFrames, on = LOCK) {
  const w = world({ on, ball: { state: 5, u: 196, h: 340 }, fielders: { SS: { state: 3 }, '2B': { state: 3 } } })
  w.contact(); w.nextFrame(); w.padFor('SS')
  pastWindow(w, 'SS')
  expect(w.ctrl()).toBe(10)
  w.mem[0x0454] = h & 255; w.mem[0x0455] = h >> 8
  const ctrlAfter = []
  for (let i = 1; i <= 40; i++) {
    const pad = i <= steerFrames ? 0x01 : 0
    w.mem[0x012a] = i === 1 ? pad : 0
    w.nextFrame(); w.padFor('SS', pad); ctrlAfter.push(w.ctrl())
  }
  return ctrlAfter
}

test('lock: while the player steers, a candidate better by the normal margin does not take control', () => {
  const free = lockCase(428, 40, () => false) // gap 41 > 20: switches at HOLD 20 without the lock
  expect(free[19]).toBe(8)
  const locked = lockCase(428, 40) // with the lock the margin is 60
  expect(locked.every((c) => c === 10)).toBe(true)
})

test('lock: it lets go about 8 frames after the stick is released, then the normal rules switch', () => {
  const c = lockCase(428, 25)
  expect(c.slice(0, 31).every((x) => x === 10)).toBe(true) // steering to 25, then 7 frames of lock
  expect(c.slice(33)).toContain(8)
})

test('lock: a much bigger gap (over 3 x the human margin) still switches while steering', () => {
  const w = world({ on: LOCK, ball: { state: 5, u: 196, h: 340 }, fielders: { SS: { state: 3 }, '2B': { state: 3, at: [196, 470] } } })
  w.contact(); w.nextFrame(); w.padFor('SS')
  pastWindow(w, 'SS')
  w.mem[0x0454] = 470 & 255; w.mem[0x0455] = 470 >> 8 // the ball on 2B: SS 62, 2B 0
  const seen = []
  for (let i = 1; i <= 25; i++) { w.mem[0x012a] = i === 1 ? 1 : 0; w.nextFrame(); w.padFor('SS', 0x01); seen.push(w.ctrl()) }
  expect(seen).toContain(8)
})

test('lock does not touch the window after contact: steering there still lets the pick switch', () => {
  const w = world({ on: LOCK, ball: { state: 5, u: 196, h: 340 }, fielders: { SS: { state: 3 }, LF: { state: 3 }, CF: { state: 3 } } })
  w.contact(); w.nextFrame(); w.mem[0x012a] = 1; w.padFor('SS', 1)
  expect(w.ctrl()).toBe(10)
  w.mem[0x0452] = 330 & 255; w.mem[0x0453] = 330 >> 8; w.mem[0x0454] = 380 & 255; w.mem[0x0455] = 380 >> 8
  w.mem[0x012a] = 0; w.nextFrame(); w.padFor('SS', 1)
  expect(w.ctrl()).toBe(12)
})

// Step 2 with autorun: the human CTRL running on his own gets step 2's intercept point, as a computer CTRL does.
const SHIP = (id) => ['assist-lead', 'assist-autorun', 'assist-lock'].includes(id) // the shipping config: FEATURES 25
const LEADRUN = (id) => ['assist-lead', 'assist-autorun'].includes(id)

test('step 2 + autorun: the autorunning human CTRL is steered at his intercept point, not at the ball', () => {
  const w = world({ on: LEADRUN, ball: { state: 5, u: 99, h: 384, du: 1.2, dh: -1.0 }, fielders: ALLC(...INF) })
  w.contact(); repick(w, 'SS')
  expect(w.ctrl()).toBe(10)
  expect(tgtOf(w)).toEqual([185, 312]) // just picked: his first in-time point
  const m2 = toSearch(w, 'SS')
  expect(tgtOf(w)).toEqual(m2.raw[5].aim) // (the search's point, at his round-robin turn)
  w.nextFrame(); w.nextFrame()
  expect(w.padFor('SS', 0)).toBe(0x06) // down and left toward his point with no pad; at the ball would be down only
})

test('step 1 + autorun: the autorunning human CTRL is steered at the crossing point too', () => {
  const w = world({ on: AUTORUN, ball: { state: 3, u: 99, h: 384, du: 1.2, dh: -1.0 }, fielders: ALLC(...S1) })
  w.contact(); w.nextFrame(); w.padFor('SS', 0); w.nextFrame()
  expect(w.ctrl()).toBe(10)
  expect(w.padFor('SS', 0)).toBe(0x06)
})

test('shipping config (FEATURES 25): a stick held through contact autoruns to the intercept point; a touch takes over', () => {
  expect(assist.build(SHIP)[3].bytes).toEqual([25])
  const w = world({ on: SHIP, ball: { state: 5, u: 99, h: 384, du: 1.2, dh: -1.0 }, fielders: ALLC(...INF) })
  w.mem[0x012a] = 0
  w.contact()
  let n = 0 // down held from before contact, never newly pressed; until the contact re-pick is done
  do { w.nextFrame(); w.padFor('SS', 0x04); n++ } while (w.mem[0x06f7] !== 0 && n < 12)
  w.nextFrame(); w.padFor('SS', 0x04)
  expect(w.ctrl()).toBe(10)
  w.nextFrame()
  expect(w.padFor('SS', 0x04)).toBe(0x06) // autorun: down-left to the intercept point, not the held down
  expect(w.mem[0x06ea] & 0x38).toBe(0) // a held stick autorun ignores does not lock
  w.nextFrame(); w.mem[0x012a] = 0x01; w.padFor('SS', 0x05) // presses right: a touch
  w.mem[0x012a] = 0; w.nextFrame()
  expect(w.padFor('SS', 0x05)).toBe(0x05) // he follows the pad now
  expect(w.mem[0x06ea] & 0x38).not.toBe(0) // and steering locks
})

// Lock with step 2: SS picked on a ball at rest, then the ball moved toward 2B (a change: re-pick with the margin).
function lockCase2(h, steerFrames, on) {
  const w = world({ on, ball: { state: 5, u: 196, h: 340 }, fielders: { SS: { state: 3 }, '2B': { state: 3 } } })
  w.contact(); repick(w, 'SS'); pastWindow(w, 'SS')
  expect(w.ctrl()).toBe(10)
  w.mem[0x0454] = h & 255; w.mem[0x0455] = h >> 8
  const c = []
  for (let i = 1; i <= 40; i++) {
    const pad = i <= steerFrames ? 0x01 : 0
    w.mem[0x012a] = i === 1 ? pad : 0
    w.nextFrame(); w.padFor('SS', pad); c.push(w.ctrl())
  }
  return c
}

test('shipping config: lock keeps control on a gap that switches without it, and lets go after release', () => {
  let h = 360
  while (h < 470 && !lockCase2(h, 40, LEADRUN).includes(8)) h += 2 // the smallest move that switches unlocked
  expect(h).toBeLessThan(470)
  expect(lockCase2(h, 40, SHIP).every((x) => x === 10)).toBe(true) // steering the whole time: kept
  const rel = lockCase2(h, 20, SHIP) // released after 20 frames: the normal rules switch soon after
  expect(rel.slice(0, 20).every((x) => x === 10)).toBe(true)
  expect(rel.slice(20)).toContain(8)
})

test('shipping config: no lock margin while CTRL cannot reach the ball; the normal margin hands it on', () => {
  // The ball out of SS's reach (score $B0 and up) but in 2B's, with 2B's score + 40 below SS's and + 120 not.
  // Steering SS the whole time: control still goes to 2B (owner report: P or 1B held while the 2B could make the play).
  const h = 480 // SS about 192 ($C0: no reach), 2B 94
  const unlocked = lockCase2(h, 40, LEADRUN)
  expect(unlocked).toContain(8)
  const w = world({ on: SHIP, ball: { state: 5, u: 196, h: 340 }, fielders: { SS: { state: 3 }, '2B': { state: 3 } } })
  w.contact(); repick(w, 'SS'); pastWindow(w, 'SS')
  w.mem[0x0454] = h & 255; w.mem[0x0455] = h >> 8
  const c = []
  let ssScore = 0, bScore = 255
  for (let i = 1; i <= 40; i++) {
    w.mem[0x012a] = i === 1 ? 0x01 : 0
    w.nextFrame(); w.padFor('SS', 0x01); c.push(w.ctrl())
    if (w.ctrl() === 10) { ssScore = w.mem[0x06eb + 5]; bScore = w.mem[0x06eb + 3] }
  }
  expect(ssScore).toBeGreaterThanOrEqual(0xb0) // SS cannot reach it
  expect(bScore + 120).toBeGreaterThanOrEqual(ssScore) // the lock's margin alone would have kept SS
  expect(w.mem[0x06ea] & 0x38).not.toBe(0) // still steering: the lock count is up
  expect(c).toContain(8)
})

test('step 2: a very high fly (over 240 frames up) keeps its pick and scores steady (T0 is not taken as "late")', () => {
  // About 450 frames in the air, landing in front of CF. Every candidate's score must stay a reach score (below $B0),
  // not jump to "cannot reach" and back as the frames left pass 240.
  const w = world({ on: LEAD, ball: { state: 3, u: 99, h: 384, du: 0.45, dh: 0.05, z: 0, dz: 3.5 }, fielders: ALLC('P', '2B', 'SS', 'LF', 'CF', 'RF') })
  w.contact(); repick(w, 'CF')
  const ctrls = new Set(), high = []
  for (let i = 0; i < 120; i++) {
    w.nextFrame(); w.padFor('CF'); ctrls.add(w.ctrl())
    for (const k of [8, 10, 12]) if (w.mem[0x06eb + k - 5] >= 0xb0 && w.mem[0x06eb + k - 5] < 0xfd) high.push([i, k, w.mem[0x06eb + k - 5]])
  }
  expect([...ctrls].length).toBe(1)
  expect(high).toEqual([])
})

test('step 2: a fly 240-255 frames long is not taken as "came down late": a fielder 60 px off reaches it at once', () => {
  // Flight of about 254 frames (dZ 1.99, gravity 1/64), landing near (197, 384). SS 30 U (60 px) short of it.
  const w = world({ on: LEAD, ball: { state: 3, u: 99, h: 384, du: 0.4, dh: 0, z: 0, dz: 1.99 }, fielders: { SS: { state: 3, at: [167, 384] }, LF: { state: 3 }, CF: { state: 3 }, RF: { state: 3 } } })
  w.contact(); repick(w, 'SS')
  const left = (w.mem[0x06f6] - w.mem[0x01]) & 255
  expect(left).toBeLessThan(240)
  expect(left).toBeGreaterThan(220)
  expect(w.ctrl()).toBe(10)
  expect(w.mem[0x06eb + 10 - 5]).toBeLessThan(16) // reach at step 0 (before: T0 0, a reach of 8 px, several steps)
})

// Step 3 (FEATURES bit 1): a new B press ($012A bit 6) moves control to the next fielder; then no automatic switch.
const SW = (id) => id === 'assist-switch'
const SWLEAD = (id) => ['assist-switch', 'assist-lead'].includes(id)
const ALL5 = (id) => ['assist-switch', 'assist-lead', 'assist-autorun', 'assist-lock'].includes(id) // FEATURES 27
function bCase(on, human = true) {
  const w = world({ human, on, ball: { state: 5, u: 170, h: 318 }, fielders: { SS: { state: 3 }, '3B': { state: 3 } } })
  w.contact()
  for (let i = 0; i < 14; i++) { w.nextFrame(); w.padFor('SS') } // past the window and the contact re-pick
  w.pressB = () => { w.nextFrame(); w.mem[0x012a] = 0x40; w.padFor('SS'); w.mem[0x012a] = 0; return w.ctrl() }
  return w
}

for (const [name, on] of [['step 1', SW], ['step 2', SWLEAD], ['shipping (27)', ALL5]]) {
  test(`step 3, ${name}: B cycles SS -> 3B -> SS between two candidates; a held B (no new press) does nothing`, () => {
    const w = bCase(on)
    const first = w.ctrl()
    expect([9, 10]).toContain(first)
    const other = first === 10 ? 9 : 10
    expect(w.pressB()).toBe(other)
    expect(w.mem[0x06ea] & 1).toBe(1)
    for (let i = 0; i < 30; i++) { w.nextFrame(); w.padFor('SS') } // B still held: $012A is 0 after the press frame
    expect(w.ctrl()).toBe(other)
    expect(w.pressB()).toBe(first)
  })
}

test('step 3: no switch on a computer side, nor with the switch off', () => {
  const c = bCase(SW, false)
  const a = c.ctrl()
  expect(c.pressB()).toBe(a)
  const off = bCase(() => false)
  const b = off.ctrl()
  expect(off.pressB()).toBe(b)
})

test('step 3: the B choice blocks automatic switching (also step 2\'s re-pick on a change) while he is a candidate', () => {
  for (const on of [SW, SWLEAD]) {
    const w = bCase(on)
    const chosen = w.pressB()
    // Move the ball right next to the other one, and make a change (a new ball state): no automatic switch.
    const other = chosen === 10 ? '3B' : 'SS'
    const [u, h] = other === '3B' ? [152, 298] : [196, 338]
    w.mem[0x0452] = u + 4; w.mem[0x0454] = h & 255; w.mem[0x0455] = h >> 8; w.mem[0x0451] = 14
    w.nextFrame(); w.padFor('SS'); w.mem[0x0451] = 5
    for (let i = 0; i < 40; i++) { w.nextFrame(); w.padFor('SS') }
    expect(w.ctrl()).toBe(chosen)
  }
})

test('step 3: the choice ends when CTRL takes the ball, and he keeps control on that frame (no pickup blip)', () => {
  const w = bCase(SW)
  const chosen = w.pressB()
  const rec = 0x0470 + Object.keys(CODES).indexOf(chosen === 10 ? 'SS' : '3B') * 0x10
  w.mem[rec + 1] = 4 // has the ball
  w.nextFrame(); w.padFor(chosen === 10 ? '3B' : 'SS')
  expect(w.ctrl()).toBe(chosen)
  expect(w.mem[0x06ea] & 1).toBe(0)
})

test('pickup blip: without B, a CTRL taking the ball (state 4) keeps control instead of switching for a frame', () => {
  for (const on of [() => false, LEAD]) {
    const w = world({ on, ball: { state: 5, u: 170, h: 318 }, fielders: { SS: { state: 3 }, '3B': { state: 3 } } })
    w.contact()
    for (let i = 0; i < 14; i++) { w.nextFrame(); w.padFor('SS') }
    const c = w.ctrl()
    const rec = 0x0470 + Object.keys(CODES).indexOf(c === 10 ? 'SS' : '3B') * 0x10
    w.mem[rec + 1] = 5
    for (let i = 0; i < 3; i++) { w.nextFrame(); w.padFor(c === 10 ? '3B' : 'SS') }
    expect(w.ctrl()).toBe(c)
  }
})

test('step 3 + autorun: the fielder chosen with B follows the pad at once (no autorun), with or without a direction', () => {
  const w = bCase(ALL5)
  const chosen = w.pressB()
  const pos = chosen === 10 ? 'SS' : '3B'
  w.nextFrame()
  expect(w.padFor(pos, 0)).toBe(0) // stands: the pad, not steered at the ball
  w.nextFrame()
  expect(w.padFor(pos, 0x01)).toBe(0x01)
})

test('step 3: cost of the B frame (UPDATE with the re-order and, with step 2, his intercept walk)', () => {
  const costs = []
  for (const on of [SW, SWLEAD]) {
    const w = world({ on, ball: { state: 5, u: 99, h: 384, du: 1.2, dh: -1.0 }, fielders: ALLC(...INF) })
    w.contact()
    for (let i = 0; i < 14; i++) { w.nextFrame(); w.padFor('SS') }
    w.nextFrame(); w.mem[0x012a] = 0x40; w.padFor('LF'); costs.push(w.cycles); w.mem[0x012a] = 0
  }
  console.log('step 3 B frame cycles (step 1, step 2):', costs.join(', '))
  expect(Math.max(...costs)).toBeLessThan(15000) // B is ignored on the contact frame (about 15,400 with drag), so a B frame never adds to it
})

test('step 3, step 2: B on a fly (the landing point) moves control and the play goes on normally', () => {
  const w = world({ on: SWLEAD, ball: { state: 3, u: 99, h: 384, du: 1.862, dh: -0.582, z: 0, dz: 1.0 }, fielders: { LF: { state: 3 }, CF: { state: 3 }, RF: { state: 3 }, SS: { state: 3 } } })
  w.contact(); repick(w, 'CF')
  const first = w.ctrl()
  w.nextFrame(); w.mem[0x012a] = 0x40; w.padFor('CF'); w.mem[0x012a] = 0
  const second = w.ctrl()
  expect(second).not.toBe(first)
  for (let i = 0; i < 30; i++) { w.nextFrame(); w.padFor('CF') }
  expect(w.ctrl()).toBe(second)
  expect([w.mem[0x06e4] | (w.mem[0x06e5] << 8), w.mem[0x06e6] | (w.mem[0x06e7] << 8)]).toEqual([315, 316]) // still the landing point
})

// Early B (review): ordered against the pick's own point, ignored before the first pick, locks like any B.
for (const [name, on] of [['step 1', SW], ['step 2', SWLEAD]]) {
  test(`step 3, ${name}: B on the contact frame (nobody picked yet) is ignored`, () => {
    const w = world({ on, ball: { state: 3, u: 99, h: 384, du: 1.2, dh: -1.0 }, fielders: ALLC(...S1) })
    w.contact(); w.nextFrame(); w.mem[0x012a] = 0x40; w.padFor('SS'); w.mem[0x012a] = 0
    expect(w.mem[0x06ea] & 1).toBe(0)
    for (let i = 0; i < 14; i++) { w.nextFrame(); w.padFor('SS') }
    expect(w.ctrl()).toBe(10) // the hole grounder is still SS's, as without B
  })

  test(`step 3, ${name}: B early on the hole grounder goes SS -> 3B (not LF) and locks`, () => {
    const w = world({ on, ball: { state: 3, u: 99, h: 384, du: 1.2, dh: -1.0 }, fielders: ALLC(...S1) })
    w.contact()
    for (let i = 0; i < 4; i++) { w.nextFrame(); w.padFor('SS') }
    expect(w.ctrl()).toBe(10)
    w.nextFrame(); w.mem[0x012a] = 0x40; w.padFor('SS'); w.mem[0x012a] = 0
    expect(w.ctrl()).toBe(9)
    expect(w.mem[0x06ea] & 1).toBe(1)
  })
}

for (const [name, on] of [['step 1', SW], ['step 2', SWLEAD], ['shipping (27)', ALL5]]) {
  test(`step 3, ${name}: an early B on the hole grounder holds the B choice for 40+ frames`, () => {
    const w = world({ on, ball: { state: 3, u: 99, h: 384, du: 1.2, dh: -1.0 }, fielders: ALLC(...S1) })
    w.contact()
    for (let i = 0; i < 4; i++) { w.nextFrame(); w.padFor('SS') }
    w.nextFrame(); w.mem[0x012a] = 0x40; w.padFor('SS'); w.mem[0x012a] = 0
    const chosen = w.ctrl()
    expect(chosen).toBe(9)
    for (let i = 0; i < 45; i++) { w.nextFrame(); w.padFor('3B', 0); expect(w.ctrl(), `frame ${i}`).toBe(chosen) }
  })

  test(`step 3, ${name}: repeated B reaches every one of 4 candidates (no 2-fielder toggle)`, () => {
    const w = world({ on, ball: { state: 5, u: 140, h: 330 }, fielders: ALLC('2B', '3B', 'SS', 'LF') })
    w.contact()
    for (let i = 0; i < 14; i++) { w.nextFrame(); w.padFor('SS') }
    w.pressB = () => { w.nextFrame(); w.mem[0x012a] = 0x40; w.padFor('SS'); w.mem[0x012a] = 0; return w.ctrl() }
    const seen = new Set([w.ctrl()])
    const seq = [w.ctrl()]
    for (let i = 0; i < 8; i++) { const c = w.pressB(); seq.push(c); seen.add(c) }
    expect([...seen].sort((a, b) => a - b), seq.join(' ')).toEqual([8, 9, 10, 11])
  })
}

test('step 3 + autorun: a fielder chosen with an early B also follows the pad at once', () => {
  const w = world({ on: ALL5, ball: { state: 3, u: 99, h: 384, du: 1.2, dh: -1.0 }, fielders: ALLC(...S1) })
  w.contact()
  for (let i = 0; i < 4; i++) { w.nextFrame(); w.padFor('SS') }
  w.nextFrame(); w.mem[0x012a] = 0x40; w.padFor('SS', 0x40); w.mem[0x012a] = 0 // B pressed ($0128 shows it held)
  w.nextFrame(); w.padFor('SS', 0x40) // still held a frame later
  expect(w.ctrl()).toBe(9)
  expect(w.mem[0x06ea] & 3).toBe(3) // locked and touched
  w.nextFrame()
  expect(w.padFor('3B', 0)).toBe(0)
})

test('step 3, step 2: B does not reset HOLD while the re-pick is pending', () => {
  const w = world({ on: SWLEAD, ball: { state: 3, u: 99, h: 384, du: 1.2, dh: -1.0 }, fielders: ALLC(...S1) })
  w.contact()
  let i = 0
  for (; i < 30 && !(w.mem[0x06f7] & 0x0f); i++) { w.nextFrame(); w.padFor('SS') }
  expect(w.mem[0x06f7] & 0x0f).not.toBe(0)
  w.mem[0x06e1] = 7
  w.nextFrame(); w.mem[0x012a] = 0x40; w.padFor('SS'); w.mem[0x012a] = 0
  expect(w.mem[0x06f7] & 0x0f ? w.mem[0x06e1] : 7).not.toBe(0)
})

// ---- Step 4 (FEATURES bit 2): infielders the game sent to cover a base can field balls in the hole ----
const HOLE = (id) => id === 'assist-hole'
const LEADHOLE = (id) => ['assist-lead', 'assist-hole'].includes(id)
const ALL6 = (id) => ['assist-lead', 'assist-autorun', 'assist-lock', 'assist-hole'].includes(id) // the shipping set (25) + hole: 29
const recAt = (pos) => 0x0470 + Object.keys(CODES).indexOf(pos) * 0x10
const stateOf = (w, pos) => w.mem[recAt(pos) + 1]
// The game's jobs for a ball toward third (zone 4): P and 3B chase, 1B covers first, 2B second, SS third, C home.
const JOBS_L = { P: { state: 3 }, C: { state: 0x0f }, '1B': { state: 9 }, '2B': { state: 0x0b }, '3B': { state: 3 }, SS: { state: 0x0d }, LF: { state: 3 }, CF: { state: 3 }, RF: { state: 3 } }
// ... toward first (zones 0-1): P and 1B chase, 2B covers first, SS second, 3B third, C home.
const JOBS_R = { P: { state: 3 }, C: { state: 0x0f }, '1B': { state: 3 }, '2B': { state: 9 }, '3B': { state: 0x0d }, SS: { state: 0x0b }, LF: { state: 3 }, CF: { state: 3 }, RF: { state: 3 } }
function holeCase({ on = LEADHOLE, human = true, ball, jobs = JOBS_L, fielders = {} } = {}) {
  const w = world({ human, on, ball, fielders: { ...jobs, ...fielders } })
  w.contact()
  w.run = (n, who) => { for (let i = 0; i < n; i++) { w.nextFrame(); w.padFor(who ?? Object.keys(CODES).find((p) => CODES[p] === w.ctrl()) ?? 'P') } }
  return w
}
const HOLE_L = { state: 5, u: 99, h: 384, du: 1.2, dh: -1.0 } // through the SS-3B hole: SS's ball

for (const [name, on, human] of [['step 2, human', LEADHOLE, true], ['step 2, computer', LEADHOLE, false], ['step 1, human', HOLE, true], ['29 (shipping + hole)', ALL6, true]]) {
  test(`step 4, ${name}: the SS covering third takes the hole grounder; 3B goes to cover third (+C cleared)`, () => {
    const w = holeCase({ on, human, ball: HOLE_L })
    w.mem[recAt('3B') + 0x0c] = 0x55
    w.run(20)
    expect(w.ctrl()).toBe(10)
    expect([2, 3]).toContain(stateOf(w, 'SS'))
    expect(stateOf(w, '3B')).toBe(0x0c)
    expect(w.mem[recAt('3B') + 0x0c]).toBe(0)
    expect(stateOf(w, '2B')).toBe(0x0b)
    expect(stateOf(w, '1B')).toBe(9)
  })
}

test('step 4: the 2B covering first takes the ball in the 1B-2B hole; 1B covers first', () => {
  const w = holeCase({ jobs: JOBS_R, ball: { state: 5, u: 99, h: 384, du: 1.2, dh: 1.05 } })
  w.run(20)
  expect(w.ctrl()).toBe(8)
  expect([2, 3]).toContain(stateOf(w, '2B'))
  expect(stateOf(w, '1B')).toBe(8)
})

test('step 4: no swap with the switch off, on special plays, or on a fly to left that LF catches', () => {
  const off = holeCase({ on: LEAD, ball: HOLE_L })
  off.run(20)
  expect(off.ctrl()).not.toBe(10) // (3B can't reach it: LF has it)
  expect(stateOf(off, 'SS')).toBe(0x0d)
  for (const a of [0xba, 0xbb, 0x011a]) {
    const s = holeCase({ ball: HOLE_L })
    s.mem[a] = 1
    s.run(20)
    expect(stateOf(s, 'SS'), `special ${a.toString(16)}`).toBe(0x0d)
  }
  const fly = holeCase({ ball: { state: 3, u: 99, h: 384, du: 1.2, dh: -1.0, z: 0, dz: 2.0 } })
  fly.run(30)
  expect(stateOf(fly, 'SS')).toBe(0x0d)
})

test('step 4: no swap without a partner (CTRL is not an infielder who chases), and +E set blocks it', () => {
  const w = holeCase({ ball: HOLE_L, fielders: { '3B': { state: 0x0d, at: [152, 298] }, SS: { state: 0x0d } } }) // 3B also covering
  w.run(20)
  expect(w.ctrl()).not.toBe(10)
  expect(stateOf(w, 'SS')).toBe(0x0d)
  const e = holeCase({ ball: HOLE_L })
  e.mem[recAt('SS') + 0x0e] = 1
  e.run(20)
  expect(stateOf(e, 'SS')).toBe(0x0d)
  expect(stateOf(e, '3B')).toBe(3)
})

test('step 4: no swap when the covering infielder is only a little better after the pick has settled', () => {
  // 3B has the ball; after the window and the contact re-pick the SS (covering third) is placed a few frames better
  const w = holeCase({ ball: { state: 5, u: 170, h: 300 }, fielders: { '3B': { state: 3, at: [160, 300] }, SS: { state: 0x0d, at: [200, 320] } } })
  w.run(20)
  expect(w.ctrl()).toBe(9)
  const ss = recAt('SS'); w.mem[ss + 2] = 166; w.mem[ss + 4] = 304; w.mem[ss + 5] = 1 // about as near as 3B
  w.run(30)
  expect(w.ctrl()).toBe(9)
  expect(stateOf(w, 'SS')).toBe(0x0d)
})

const covers = (w) => ['1B', '2B', '3B', 'SS'].map((p) => stateOf(w, p) & 0xfe).filter((st) => st >= 8).sort().join(',')
function swapB(others) {
  const on = (id) => ['assist-switch', 'assist-lead', 'assist-hole'].includes(id)
  const w = holeCase({ on, ball: { state: 5, u: 165, h: 296 }, fielders: { '3B': { state: 3, at: [160, 300] }, SS: { state: 0x0d, at: [200, 330] }, P: { state: 0x0f }, LF: { state: 0x0f }, CF: { state: 0x0f }, RF: { state: 0x0f }, ...others } })
  w.run(20)
  w.press = () => { w.nextFrame(); w.mem[0x012a] = 0x40; w.padFor(Object.keys(CODES).find((p) => CODES[p] === w.ctrl())); w.mem[0x012a] = 0; w.run(3); return w.ctrl() }
  return w
}

test('step 4 + B: B goes from 3B to the SS covering third (swap: 3B covers third) and back again', () => {
  const w = swapB({ '1B': { state: 0x0f }, '2B': { state: 0x0f } }) // nobody else to switch to
  expect(w.ctrl()).toBe(9)
  expect(w.press()).toBe(10)
  expect([2, 3]).toContain(stateOf(w, 'SS'))
  expect(stateOf(w, '3B')).toBe(0x0c)
  expect(w.press()).toBe(9)
  expect([2, 3]).toContain(stateOf(w, '3B'))
  expect(stateOf(w, 'SS')).toBe(0x0c)
})

test('step 4 + B: the swap latch is lifted only for a B that swaps in a covering infielder', () => {
  // (the reviewer) B to a chaser leaves the latch as it was, so the automatic pick still cannot swap afterwards
  const w = swapB({ '1B': { state: 0x0f }, '2B': { state: 0x0f }, SS: { state: 0x0f }, LF: { state: 3 } })
  expect(w.ctrl()).toBe(9)
  w.mem[ASSIST.LASTV] |= 1
  expect(w.press()).toBe(11)
  expect(w.mem[ASSIST.LASTV] & 1).toBe(1)
  const v = swapB({ '1B': { state: 0x0f }, '2B': { state: 0x0f } }) // the B swaps in the SS covering third
  v.mem[ASSIST.LASTV] |= 1
  expect(v.press()).toBe(10)
  expect(v.mem[ASSIST.LASTV] & 1).toBe(1)
})

test('step 4 + B: with every base covered by the game, each B keeps first, second and third covered', () => {
  const w = swapB({}) // JOBS_L: 1B covers first, 2B second, SS third
  expect(covers(w)).toBe('10,12,8')
  const seen = [w.ctrl()]
  for (let i = 0; i < 6; i++) {
    seen.push(w.press())
    expect(covers(w), seen.join(' ')).toBe('10,12,8')
    expect(['1B', '2B', '3B', 'SS'].filter((p) => [2, 3].includes(stateOf(w, p))).length).toBe(1)
  }
  expect(seen).toContain(10)
})

test('step 4: cost of a frame with covering infielders as candidates (29 against 27, same play)', () => {
  const costs = {}
  for (const [name, on] of [['27', ALL5], ['29', ALL6]]) {
    const w = holeCase({ on, ball: HOLE_L })
    let max = 0
    for (let i = 0; i < 45; i++) { w.nextFrame(); w.padFor(Object.keys(CODES).find((p) => CODES[p] === w.ctrl()) ?? 'P'); max = Math.max(max, w.cycles) }
    costs[name] = max
  }
  console.log('step 4 frame cycles, max over 45 frames (27, 29):', costs['27'], costs['29'])
  expect(costs['29'] - costs['27']).toBeLessThan(3000)
})

// ---- Fly balls that come down in the outfield belong to the outfielders (owner) ----
const SHALLOW_R = { state: 3, u: 99, h: 384, du: 1.34, dh: 1.0, z: 0, dz: 1.0 } // lands near (255, 500)
for (const [name, on, human] of [['step 2, human', LEAD, true], ['step 2, computer', LEAD, false], ['step 1, human', () => false, true], ['shipping 25', (id) => ['assist-lead', 'assist-autorun', 'assist-lock'].includes(id), true], ['25 + hole', ALL6, true]]) {
  test(`outfield fly, ${name}: RF (not the nearer 2B) from the first frames, and he stays`, () => {
    const w = world({ on, human, ball: SHALLOW_R, fielders: { '2B': { state: 3, at: [225, 450] }, RF: { state: 3, at: [300, 560] }, CF: { state: 3 }, LF: { state: 3 }, P: { state: 3 } } })
    w.contact()
    const seq = []
    for (let i = 0; i < 60; i++) { w.nextFrame(); w.padFor(Object.keys(CODES).find((p) => CODES[p] === w.ctrl()) ?? 'P'); seq.push(w.ctrl()) }
    const tu = w.mem[0x06e4] | (w.mem[0x06e5] << 8)
    expect(tu).toBeGreaterThanOrEqual(240)
    expect(seq.slice(2).every((c) => c === 13), seq.join(' ')).toBe(true)
  })
}

test('outfield fly: an infielder still gets it when no outfielder can get there', () => {
  const w = world({ on: LEAD, ball: SHALLOW_R, fielders: { '2B': { state: 3, at: [225, 450] }, RF: { state: 3, at: [470, 760] }, CF: { state: 3, at: [470, 384] } } })
  w.contact()
  for (let i = 0; i < 40; i++) { w.nextFrame(); w.padFor(Object.keys(CODES).find((p) => CODES[p] === w.ctrl()) ?? 'P') }
  expect(w.ctrl()).toBe(8)
})

test('infield fly (lands inside the infield): no outfield rule, the nearer infielder', () => {
  const w = world({ on: LEAD, ball: { state: 3, u: 99, h: 384, du: 0.75, dh: 0.4, z: 0, dz: 1.2 }, fielders: { '2B': { state: 3, at: [200, 430] }, CF: { state: 3, at: [300, 384] }, RF: { state: 3 } } })
  w.contact()
  for (let i = 0; i < 40; i++) { w.nextFrame(); w.padFor(Object.keys(CODES).find((p) => CODES[p] === w.ctrl()) ?? 'P') }
  expect(w.mem[0x06e4] | (w.mem[0x06e5] << 8)).toBeLessThan(224)
  expect(w.ctrl()).toBe(8)
})

test('outfield fly that nobody can reach (step 1 pick / contact frames): an outfielder, not P', () => {
  const w = world({ on: () => false, ball: { state: 3, u: 99, h: 384, du: 1.8, dh: 1.5, z: 0, dz: 1.6 }, fielders: { P: { state: 3 }, '1B': { state: 3 }, RF: { state: 3 }, CF: { state: 3 } } })
  w.contact()
  for (let i = 0; i < 5; i++) { w.nextFrame(); w.padFor(Object.keys(CODES).find((p) => CODES[p] === w.ctrl()) ?? 'P') }
  expect(w.mem[0x06e4] | (w.mem[0x06e5] << 8)).toBeGreaterThan(300)
  expect([12, 13]).toContain(w.ctrl())
})

test('outfield fly down the right-field line, shallow (U under 224): RF, not 1B', () => {
  // lands near (195, 625): beyond first base, in shallow right field along the line
  const w = world({ on: LEAD, ball: { state: 3, u: 99, h: 384, du: 1.0, dh: 2.2, z: 0, dz: 0.86 }, fielders: { '1B': { state: 3, at: [165, 540] }, RF: { state: 3, at: [250, 600] }, CF: { state: 3 } } })
  w.contact()
  const seq = []
  for (let i = 0; i < 40; i++) { w.nextFrame(); w.padFor(Object.keys(CODES).find((p) => CODES[p] === w.ctrl()) ?? 'P'); seq.push(w.ctrl()) }
  const tu = w.mem[0x06e4] | (w.mem[0x06e5] << 8), th = w.mem[0x06e6] | (w.mem[0x06e7] << 8)
  expect(tu).toBeLessThan(224)
  expect(th).toBeGreaterThan(560)
  expect(seq.slice(2).every((c) => c === 13), `${tu},${th}: ` + seq.join(' ')).toBe(true)
})

test('step 4: a grounder that starts with a small hop (in the air for a few frames) still lets the SS take it', () => {
  // LF can get to the ball's line before 3B can (it is through 3B), the SS covering third first of all: the contact
  // re-pick (a free switch, while the hop is still up) must already see the SS, or LF takes control and the SS,
  // whose partner is CTRL, never becomes a candidate.
  const w = holeCase({ ball: { ...HOLE_L, z: 6, dz: 0.25 }, fielders: { '3B': { state: 3, at: [150, 220] }, LF: { state: 3, at: [222, 292] } } })
  const seq = []
  let z = 6 * 256, vz = 64 // the hop: up 16 frames, gravity 4/256 a frame (the harness does not move the ball itself)
  for (let i = 0; i < 25; i++) {
    z = Math.max(0, z + vz); vz = z > 0 ? vz - 4 : 0
    w.mem[0x0458] = z & 255; w.mem[0x0459] = z >> 8; w.mem[0x0140] = vz & 255; w.mem[0x0141] = (vz >> 8) & 255
    w.run(1); seq.push(w.ctrl())
  }
  expect(w.ctrl(), seq.join(' ')).toBe(10)
  expect([2, 3]).toContain(stateOf(w, 'SS'))
  expect(stateOf(w, '3B')).toBe(0x0c)
})

// ---- A small play simulation: the ball rolls, every chaser moves by the pad the patch gives him, coverers run to
// their bases, and the game's pickup box decides who fields it (see the notes, "The pickup box"). Movement: the 8-way
// pad, speed/256 px a frame in the walk's metric (a U pixel counts twice; diagonals x 0.707). Ball: velocity, the
// drag on dU every 4th frame, gravity 4/256 and a bounce at half speed for hops. Not the game's code: a model of it.
const BASES = [[151, 491], [200, 384], [151, 275], [99, 384]]
function simPlay(w, { frames = 200, pad = 0 } = {}) {
  const m = w.mem
  const pos = Object.keys(CODES)
  // (fractions of the fielders' and the ball's positions are kept between calls in w.sim)
  const rd16 = (a) => { const v = m[a] | (m[a + 1] << 8); return v >= 0x8000 ? v - 0x10000 : v }
  w.sim ??= {
    f: Object.fromEntries(pos.map((p) => { const r = recAt(p); return [p, { u: m[r + 2] | (m[r + 3] << 8), h: m[r + 4] | (m[r + 5] << 8) }] })),
    bu: (m[0x0452] | (m[0x0453] << 8)) * 256 + m[0x0456], bh: (m[0x0454] | (m[0x0455] << 8)) * 256 + m[0x0457],
    bz: m[0x0459] * 256 + m[0x0458], vu: rd16(0x013c), vh: rd16(0x013e), vz: rd16(0x0140), drag: m[0x017e],
  }
  const f = w.sim.f
  let { bu, bh, bz, vu, vh, vz, drag } = w.sim
  const save = () => Object.assign(w.sim, { bu, bh, bz, vu, vh, vz, drag })
  const ctrlSeq = []
  for (let t = 1; t <= frames; t++) {
    w.nextFrame()
    for (const p of pos) {
      const r = recAt(p), st = m[r + 1]
      let du = 0, dh = 0
      if (st === 2 || st === 3) {
        if (st === 2) m[r + 1] = 3
        m[0x0128] = pad; m[0x36] = r & 255; m[0x37] = r >> 8
        const pd = w.cpu.call(ASSIST.padselStub).a & 15
        du = (pd & 8 ? 1 : 0) - (pd & 4 ? 1 : 0); dh = (pd & 1 ? 1 : 0) - (pd & 2 ? 1 : 0)
      } else if (st >= 8 && st < 0x10) {
        const [tu, th] = BASES[(st >> 1) & 3]
        const eu = 2 * (tu - f[p].u), eh = th - f[p].h, d = Math.hypot(eu, eh)
        if (d > 1) { du = eu / d; dh = eh / d } else m[r + 1] = st | 1
      }
      const k = du && dh && (st === 2 || st === 3) ? Math.SQRT1_2 : 1
      const sp = m[r + 9] / 256
      f[p].u += du * k * sp / 2; f[p].h += dh * k * sp
      const U = Math.round(f[p].u), H = Math.round(f[p].h)
      m[r + 2] = U & 255; m[r + 3] = U >> 8; m[r + 4] = H & 255; m[r + 5] = H >> 8
    }
    ctrlSeq.push(w.ctrl())
    bu += vu; bh += vh; bz += vz
    if (drag && ((m[0x01] & 3) === 0)) { if (vu >= 0) vu -= drag; else drag = 0 }
    if (bz > 0 || vz > 0) vz -= 4
    if (bz < 0) { bz = 0; vz = vz < -64 ? Math.round(-vz / 2) : 0 }
    const BU = Math.floor(bu / 256), BH = Math.floor(bh / 256)
    m[0x0452] = BU & 255; m[0x0453] = BU >> 8; m[0x0456] = bu & 255; m[0x0454] = BH & 255; m[0x0455] = BH >> 8; m[0x0457] = bh & 255
    m[0x0458] = bz & 255; m[0x0459] = bz >> 8
    m[0x013c] = vu & 255; m[0x013d] = (vu >> 8) & 255; m[0x0140] = vz & 255; m[0x0141] = (vz >> 8) & 255
    if (bz < 12 * 256) {
      for (const p of pos) {
        const st = m[recAt(p) + 1]
        if (!(st === 3 || (st >= 8 && st < 0x10))) continue
        const a = BU - Math.round(f[p].u), b = BH - Math.round(f[p].h)
        if (a >= 1 && a <= 12 && b >= -5 && b <= 6) { save(); return { by: p, t, ctrlSeq, f, ball: [BU, BH] } }
      }
    }
  }
  save()
  return { by: null, t: frames, ctrlSeq, f, ball: [Math.floor(bu / 256), Math.floor(bh / 256)] }
}
const ctrlName = (c) => Object.keys(CODES).find((p) => CODES[p] === c) ?? '-'

const ZJOBS = { 4: '041203', 3: '041230', 2: '041032', 1: '040132' }
const GC = { holeL: [230, 300, 2.8, 4], holeR: [230, 465, 2.8, 1], midSS: [240, 378, 2.8, 3], mid2B: [240, 392, 2.8, 2], slowP: [150, 384, 1.0, 3], slowC: [118, 384, 0.6, 3], slow1B: [150, 470, 1.2, 1], slow3B: [150, 298, 1.2, 4], hole3B: [200, 290, 2.0, 4], hole1B: [200, 480, 2.0, 1], hopL: [230, 300, 2.8, 4, 0.2] }
function gcase(name, on, human) {
  const [U, H, sp, zone, vz = 0] = GC[name]
  const u0 = 106, h0 = 384, len = Math.hypot(2 * (U - u0), H - h0)
  const jobs = {}
  ;['P', 'C', '1B', '2B', '3B', 'SS'].forEach((p, k) => { const j = +ZJOBS[zone][k]; jobs[p] = { state: j === 0 ? 3 : 6 + 2 * j } })
  ;['LF', 'CF', 'RF'].forEach((p) => { jobs[p] = { state: 3 } })
  const w = world({ human, on, ball: { state: vz ? 3 : 5, u: u0, h: h0, du: sp * (U - u0) / len, dh: sp * (H - h0) / len, z: 0, dz: vz }, fielders: jobs })
  w.contact()
  return simPlay(w, { frames: 300 })
}
// Grounders through the holes (zone jobs as the game hands them out): with the switch on, the SS / 2B is swapped in
// and steered at his point with slack (before that, on these lines, he was steered at a point he only just reached
// and the ball went by him: LF / RF or nobody fielded it in this model). Both sides.
for (const human of [true, false]) {
  test(`sim, ${human ? 'human' : 'computer'}: the swapped-in SS / 2B fields balls in the holes`, () => {
    for (const name of ['holeL', 'hole3B', 'hopL']) { // (hopL: off the bat rising at 0.2, bouncing at half speed)
      const r = gcase(name, ALL6, human)
      expect(r.by, name).toBe('SS')
      expect(r.ctrlSeq.at(-1), name).toBe(10) // (on hole3B 3B is CTRL for the first frames)
    }
    for (const name of ['holeR', 'hole1B']) expect(gcase(name, ALL6, human).by, name).toBe('2B')
    const w = holeCase({ on: ALL6, human, ball: { state: 5, u: 110, h: 377, du: 1.3, dh: -0.84 } })
    expect(simPlay(w).by).toBe('SS')
  })
}

test('sim: slow rollers are still charged (P, 1B, 3B field them well before they stop)', () => {
  for (const on of [SHIP, ALL6]) {
    for (const [name, who] of [['slowP', 'P'], ['slowC', 'P'], ['slow1B', '1B'], ['slow3B', '3B']]) {
      const r = gcase(name, on, false)
      expect(r.by, name).toBe(who)
      expect(r.t, name).toBeLessThan(80)
    }
  }
})

test('step 2: a grounder\'s low hops (rising under 0.25 px a frame, never above 12 px) count as on the ground', () => {
  const w = world({ on: SHIP, ball: { state: 3, u: 106, h: 384, du: 1.2, dh: -0.8, z: 7, dz: 0.2 }, fielders: ALLC(...INF) })
  w.contact()
  for (let i = 0; i < 6; i++) { w.nextFrame(); w.padFor('SS'); expect(w.mem[0x06f4], `frame ${i}`).toBe(0) } // AIRF
  expect(w.mem[0x06ea] & 0x40).toBe(0)
  // a ball above the catch window once makes it a fly play: its later low hops are flights again
  w.mem[0x0459] = 14; w.nextFrame(); w.padFor('SS')
  expect(w.mem[0x06ea] & 0x40).toBe(0x40)
  expect(w.mem[0x06f4]).toBe(1)
  w.mem[0x0459] = 2; w.nextFrame(); w.padFor('SS')
  expect(w.mem[0x06f4]).toBe(1)
  // a low liner (off the bat at 7 px rising at 0.47: 14 px high, under 12 again after about 46 frames, in the outfield)
  // is a flight from the first frame,
  // so the outfielder is picked at once, not an infielder first
  const f = world({ on: SHIP, ball: { state: 3, u: 106, h: 384, du: 2.6, dh: -1.5, z: 7, dz: 0.47 }, fielders: ALLC(...INF) })
  f.contact()
  const seq = []
  for (let i = 0; i < 12; i++) { f.nextFrame(); f.padFor('LF'); seq.push(f.ctrl()); if (i === 0) expect(f.mem[0x06f4]).toBe(1) }
  expect(seq.filter((c) => c !== 0).every((c) => c === 11), seq.join(' ')).toBe(true)
})

test('step 4: a fielder in the error stumble (state $10/$11) is not taken for a covering one', () => {
  // 1B stumbling with the ball at his feet while 2B chases: by state number alone ($10 >> 1 & 3 = "first") he would
  // look like the 1B-2B pair's coverer at first.
  for (const st of [0x10, 0x11]) {
    const w = holeCase({ ball: { state: 5, u: 150, h: 470 }, jobs: JOBS_R, fielders: { '1B': { state: st, at: [146, 470] }, '2B': { state: 3 } } })
    w.run(15)
    expect(w.mem[0x06eb + 2], `state ${st.toString(16)}`).toBe(0xff) // SCORE of 1B: not a candidate
    expect(stateOf(w, '1B')).toBe(st)
    expect(stateOf(w, '2B')).toBe(3)
  }
})

test('step 2: when nobody can reach the ball, the pick still goes to the best, and his point is the walk\'s last', () => {
  // A hard ball down the left-field line: every candidate scores $B0 or more (step 1's score to the walk's last point).
  const { w, model } = leadPick({ u: 220, h: 200, du: 3.0, dh: -1.5 }, ['P', '3B', 'SS', 'LF', 'CF'])
  for (const slot of [0, 4, 5, 6, 7]) expect(model.raw[slot].score, `slot ${slot}`).toBeGreaterThanOrEqual(0xb0)
  expect(w.ctrl()).toBe(model.code)
  expect(w.ctrl()).toBe(11)
  expect([w.mem[0x06e4] | (w.mem[0x06e5] << 8), w.mem[0x06e6] | (w.mem[0x06e7] << 8)]).toEqual(model.raw[6].point)
})

test('step 4: no swap at the provisional pick of the contact frame, only at the contact re-pick', () => {
  // The provisional pick (step 1's distance) can name a covering fielder that the re-pick then drops a few frames
  // later; each swap sends his partner to cover, so the emulator saw 1B > 2B swaps back and forth and the out lost.
  const w = holeCase({ on: ALL6, ball: HOLE_L })
  w.run(1)
  expect(w.ctrl()).not.toBe(0)
  expect(stateOf(w, 'SS')).toBe(0x0d)
  w.run(12)
  expect(w.ctrl()).toBe(10)
  expect(stateOf(w, '3B')).toBe(0x0c)
})

test('step 4: a change during the contact re-pick (another re-pick chained, PEND 1) still lets the covering SS win', () => {
  // At the end of a re-pick with another one due, PEND is set to 1 before scan picks the best: the covering SS must
  // not be taken for step 2's provisional pick at contact (which is the only PEND-1 time with no CTRL yet).
  const w = holeCase({ ball: HOLE_L })
  w.run(3)
  expect(w.mem[0x06f7] & 0x2f).toBeGreaterThan(0x21) // the contact re-pick is scoring
  w.mem[0x06f7] |= 0x80 // a change: another re-pick after this one
  let n = 0
  while (w.mem[0x06f7] !== 1 && n++ < 12) w.run(1)
  expect(w.mem[0x06f7]).toBe(1) // the chained re-pick has started
  expect(w.ctrl()).toBe(10)
  expect([2, 3]).toContain(stateOf(w, 'SS'))
  expect(stateOf(w, '3B')).toBe(0x0c)
  w.run(12)
  expect(w.ctrl()).toBe(10)
})

// Shallow flies behind the infield (owner report): no outfielder can catch it, but the SS can; an outfielder only
// gets to it on the roll. Positions and flight as seen in the emulator (saved state c1, landing near (232, 333)).
const BEHIND_SS = { state: 3, u: 106, h: 384, du: 1.40, dh: -0.567, z: 7, dz: 0.78 }
const DEEP_SS = { '3B': { state: 0x0d, at: [160, 288] }, SS: { state: 3, at: [216, 336] }, LF: { state: 3, at: [280, 208] }, CF: { state: 3, at: [336, 384] }, RF: { state: 3, at: [280, 560] } }
for (const [name, on, human] of [['step 2 + autorun, human', LEADRUN, true], ['step 2, computer', LEAD, false], ['shipping 25', (id) => ['assist-lead', 'assist-autorun', 'assist-lock'].includes(id), true]]) {
  test(`shallow fly behind SS that no outfielder can catch, ${name}: the SS takes it after the contact re-pick`, () => {
    const w = world({ on, human, ball: BEHIND_SS, fielders: DEEP_SS })
    w.contact()
    const r = simPlay(w, { frames: 12 })
    const tu = w.mem[0x06e4] | (w.mem[0x06e5] << 8)
    expect(tu, 'lands in the outfield (the outfield-fly rule applies)').toBeGreaterThanOrEqual(224)
    const r2 = simPlay(w, { frames: 200 })
    const seq = r.ctrlSeq.concat(r2.ctrlSeq)
    expect(seq.slice(10).every((c) => c === 10), seq.map(ctrlName).join(' ')).toBe(true)
    expect(r2.by).toBe('SS') // he catches it
  })
}

// Step 4 on shallow flies: the game's jobs on a real fly behind 2B (saved states, e.g. ha14 at (265, 514)) send the
// 2B to cover first and the SS to second; mirrored here: a fly behind 2B with 2B covering first (1B chases), and one
// behind short with the SS covering second (2B chases). With assist-hole the covering one takes it, his partner
// covers his base; without it nobody catches it.
const BEHIND_2B = { state: 3, u: 106, h: 384, du: 1.40, dh: 0.567, z: 7, dz: 0.78 }
const DEEP_2B = { '1B': { state: 3, at: [150, 500] }, '2B': { state: 9, at: [216, 432] }, SS: { state: 0x0b, at: [216, 336] }, '3B': { state: 0x0d, at: [160, 288] }, LF: { state: 3, at: [280, 208] }, CF: { state: 3, at: [336, 384] }, RF: { state: 3, at: [280, 560] } }
const DEEP_SS_COV = { ...DEEP_SS, '2B': { state: 3, at: [216, 432] }, SS: { state: 0x0b, at: [216, 336] }, '1B': { state: 9, at: [150, 500] } }
for (const [name, on, human] of [['29, human', ALL6, true], ['lead + hole, computer', LEADHOLE, false]]) {
  test(`step 4, ${name}: shallow fly behind 2B: the 2B covering first catches it, 1B covers first`, () => {
    const w = world({ on, human, ball: BEHIND_2B, fielders: DEEP_2B })
    w.contact()
    const r = simPlay(w, { frames: 200 })
    expect(r.by, r.ctrlSeq.map(ctrlName).join(' ')).toBe('2B')
    expect(stateOf(w, '1B') & 0xfe).toBe(8)
  })
  test(`step 4, ${name}: shallow fly behind SS: the SS covering second catches it, 2B covers second`, () => {
    const w = world({ on, human, ball: BEHIND_SS, fielders: DEEP_SS_COV })
    w.contact()
    const r = simPlay(w, { frames: 200 })
    expect(r.by, r.ctrlSeq.map(ctrlName).join(' ')).toBe('SS')
    expect(stateOf(w, '2B') & 0xfe).toBe(0x0a)
  })
}
test('step 4 off: the covering 2B is left alone on the shallow fly behind him', () => {
  const w = world({ on: LEAD, human: false, ball: BEHIND_2B, fielders: DEEP_2B })
  w.contact()
  const r = simPlay(w, { frames: 200 })
  expect(r.by).not.toBe('2B')
  expect(stateOf(w, '2B') & 0xfe).toBe(8)
})

test('step 2: a just-picked P (slot 0) is scored by the round robin next frame (RR wraps to RF, slot 8)', () => {
  // A slow roller in front of the mound: P is picked by the contact re-pick.
  const w = world({ on: LEAD, human: false, ball: { state: 5, u: 106, h: 384, du: 0.6, dh: 0 }, fielders: ALLC('P', '1B', '3B') })
  w.contact()
  let n = 0
  do { w.nextFrame(); w.padFor('P'); n++ } while ((w.mem[ASSIST.PEND] || w.mem[ASSIST.HOLD] !== 0) && n < 12)
  expect(w.ctrl()).toBe(5)
  toSearch(w, 'P')
})

test('ofpen: the four tiers on a fly into the outfield, the $AF cap, and nothing on an infield fly', () => {
  const w = world({ on: LEAD, ball: { state: 3, u: 99, h: 384 }, fielders: {} })
  const ofpen = ASSIST.labels.ofpen
  const run = (slot, k, a, tu = 300) => {
    w.mem[ASSIST.AIRF] = 1
    w.mem[ASSIST.TGTU] = tu & 255; w.mem[ASSIST.TGTU + 1] = tu >> 8; w.mem[ASSIST.TGTH] = 384 & 255; w.mem[ASSIST.TGTH + 1] = 384 >> 8
    w.mem[0x06da] = k // K: the step he first reaches it at (0: at the landing point, a catch)
    return w.cpu.call(ofpen, { a, x: slot }).a
  }
  expect(run(7, 0, 0x05)).toBe(0x05) // CF catches it: as is
  expect(run(5, 0, 0x05)).toBe(0x45) // SS catches it: + $40
  expect(run(7, 2, 0x20)).toBe(0x80) // CF on the roll: + $60
  expect(run(5, 2, 0x20)).toBe(0xa0) // SS on the roll: + $80
  expect(run(7, 9, 0x60)).toBe(0xaf) // capped
  expect(run(0, 9, 0x40)).toBe(0xaf)
  expect(run(2, 3, 0x7f)).toBe(0xaf) // (+ $80 would carry)
  expect(run(5, 2, 0x20, 200)).toBe(0x20) // lands in the infield: no change
  w.mem[ASSIST.AIRF] = 0
  expect(w.cpu.call(ofpen, { a: 0x20, x: 5 }).a).toBe(0x20) // on the ground: no change
})

test('effx: P and C with + 8 stay a reach ($AF at most), never in the "cannot reach" range', () => {
  const w = world({ on: LEAD, ball: { state: 5, u: 99, h: 384 }, fielders: {} })
  const FLAGS = 0x06df
  w.mem[FLAGS] = 1
  for (const [sc, want] of [[0x20, 0x28], [0xa7, 0xaf], [0xa8, 0xaf], [0xaf, 0xaf], [0xb0, 0xb0]]) {
    w.mem[ASSIST.SCORE] = sc
    expect(w.cpu.call(ASSIST.labels.effx, { x: 0 }).a, sc.toString(16)).toBe(want)
  }
})
// Review cases (synthetic sweep, computer side, LEAD against LEADHOLE): a covering infielder must not hold a fly he
// can only field on the roll (the game's cover run, or the outfielder picked at once, catches it), and covering
// infielders are swapped in at most once a play (no A -> B -> A, each swap sending the other to cover).
function flyPlay(on, fielders, du, dh, dz) {
  const w = world({ on, human: false, ball: { state: 3, u: 106, h: 384, du, dh, z: 7, dz }, fielders })
  w.contact()
  let landed = false, r
  const seq = []
  for (let t = 0; t < 260; t++) {
    r = simPlay(w, { frames: 1 }); seq.push(...r.ctrlSeq)
    if (r.by) break
    if (w.sim.bz === 0) landed = true
  }
  const runs = []
  for (const c of seq) if (c && (!runs.length || runs[runs.length - 1] !== c)) runs.push(c)
  return { caught: !!r.by && !landed, by: r.by, runs, seq: runs.map(ctrlName).join(' ') }
}
const infRet = (runs) => runs.some((c, i) => i >= 2 && c === runs[i - 2] && c >= 7 && c <= 10 && runs[i - 1] >= 7 && runs[i - 1] <= 10)
for (const [name, fs, du, dh, dz] of [['DEEP_2B', DEEP_2B, 0.6, 0.45, 1.0], ['DEEP_2B', DEEP_2B, 0.8, 0.15, 0.78], ['DEEP_2B', DEEP_2B, 0.6, 0.6, 1.0],
  ['DEEP_2B', DEEP_2B, 1.2, 0.9, 0.6], ['DEEP_SS_COV', DEEP_SS_COV, 0.6, 0.45, 1.0], ['DEEP_SS_COV', DEEP_SS_COV, 1.2, -0.15, 0.6], ['DEEP_SS_COV', DEEP_SS_COV, 1.4, -0.15, 0.6]]) {
  test(`step 4, fly ${name} du ${du} dh ${dh} dz ${dz}: caught with the switch on whenever it is caught with it off`, () => {
    const off = flyPlay(LEAD, fs, du, dh, dz), on = flyPlay(LEADHOLE, fs, du, dh, dz)
    if (off.caught) expect(on.caught, `off ${off.seq} (${off.by}), on ${on.seq} (${on.by})`).toBe(true)
  })
}
for (const [name, fs, du, dh, dz] of [['DEEP_SS', DEEP_SS, 0.6, 0.45, 0.6], ['DEEP_SS', DEEP_SS, 0.6, -0.45, 0.6], ['DEEP_SS_COV', DEEP_SS_COV, 0.8, 0, 0.6], ['DEEP_SS', DEEP_SS, 0.6, 0, 0.78], ['DEEP_SS_COV', DEEP_SS_COV, 0.6, 0, 1.0]]) {
  test(`step 4, fly ${name} du ${du} dh ${dh} dz ${dz}: no infielder gets the play back after a swap`, () => {
    const on = flyPlay(LEADHOLE, fs, du, dh, dz)
    expect(infRet(on.runs), on.seq).toBe(false)
  })
}

// Owner report: on ground balls control went to an outfielder while the infielder was still about to field it
// (saved states wg11, wg15, wg17, c16: the switch came 6-19 U before the ball reached his depth, 15-19 H to his side,
// and he fielded it anyway). ifhold: carry set = keep an infielder CTRL rather than switch to an outfielder, while
// the ball is on the ground, has not reached his depth, and is near him (max + min / 2 of 2 x dU and dH under 64).
function ifholdCase({ ctrl = '3B', best = 11, ball = [148, 337], at = [163, 306], airf = 0, cand = 1, v = [268 / 256, -250 / 256], tgt }) {
  const w = world({ on: LEAD, human: false, ball: { state: 3, u: ball[0], h: ball[1], du: v[0], dh: v[1] }, fielders: { [ctrl]: { state: 3, at } } })
  const m = w.mem
  m[ASSIST.CTRL] = CODES[ctrl] ?? ctrl; m[0x06c9] = best; m[ASSIST.AIRF] = airf; m[0x06df] = cand
  const held = (w.cpu.call(ASSIST.labels.ifhold).p & 1) === 1
  if (tgt) tgt.push(m[ASSIST.TGTU] | (m[ASSIST.TGTU + 1] << 8), m[ASSIST.TGTH] | (m[ASSIST.TGTH + 1] << 8))
  return held
}
test('ifhold: an infielder keeps a grounder that is about to reach him; not past him, far away, in the air, or for an outfielder', () => {
  expect(ifholdCase({})).toBe(true) // wg11 at the old switch: 15 U short of his depth, 31 H to his side
  expect(ifholdCase({ ball: [158, 330] })).toBe(true)
  expect(ifholdCase({ ball: [164, 320] })).toBe(false) // at his depth: he has it or he has missed it
  expect(ifholdCase({ ball: [120, 360] })).toBe(false) // far (2 x 43, 54)
  expect(ifholdCase({ ball: [150, 360] })).toBe(false) // 54 H to his side
  expect(ifholdCase({ airf: 1 })).toBe(false)
  expect(ifholdCase({ best: 9, ctrl: 'SS', at: [163, 306] })).toBe(false) // the new pick is not an outfielder
  expect(ifholdCase({ ctrl: 'LF', at: [163, 306] })).toBe(false)
  expect(ifholdCase({ cand: 0 })).toBe(false) // CTRL no longer a candidate
  // the reviewer: near by distance, but a straight grounder whose line passes 39 H wide of him is not held (before
  // the line check it was, until it reached his depth); 31 H wide neither; wg11's line, 11 H off, is
  expect(ifholdCase({ ball: [150, 345], v: [1.2, 0] })).toBe(false)
  expect(ifholdCase({ ball: [148, 337], v: [1.2, 0] })).toBe(false)
  expect(ifholdCase({ ball: [150, 318], v: [1.2, 0] })).toBe(true) // 12 H off
  // held: TGT = where the ball's line reaches his U + 6 (2-frame steps from the ball at 148,337, not past 169; steerc
  // takes the 6 off), wg11's grounder, (1.05, -0.98): 10 steps, 168.9 and 317.5. (The first version, 4-frame steps
  // in whole px and U = his own, gave 163,321: 4 H off the line.)
  const tgt = []
  expect(ifholdCase({ v: [268 / 256, -250 / 256], tgt })).toBe(true)
  expect(tgt).toEqual([168, 317])
})

// Owner report: a 2B camped under a shallow fly with his arms out and it came down just behind him. In the emulator
// every in-time fielder stood at the predicted point (where the ball comes down through 12 px: right on it from the
// third frame) but up to 4 H to one side (STEER's dead zone, |dH| <= 4), against the game's box of -5..+6 H, and the
// ball still drifts sideways while it drops: sR1 and blooperR b = +4, blooperL, sL1 and ha14 b = -4. On a fly (the
// ball has been above 12 px this play, MANUAL bit 6) and still in the air, CTRL's dead zone is 2 H; grounders and
// their hops, the roll after a drop, and other fielders (SEC2, backing up) keep 4.
function steerAt(fly, [fu, fh], [su, sh], { ctrl = 8, airf = 1 } = {}) {
  const w = world({ on: LEAD, human: false, ball: { state: 3, u: 200, h: 400 }, fielders: { '2B': { state: 3, at: [fu, fh] } } })
  const m = w.mem, r = recAt('2B')
  m[0x36] = r & 255; m[0x37] = r >> 8; m[ASSIST.AIRF] = airf; m[0x06ea] = fly ? 0x40 : 0; m[ASSIST.CTRL] = ctrl
  m[0x06c3] = su & 255; m[0x06c4] = su >> 8; m[0x06c5] = sh & 255; m[0x06c6] = sh >> 8
  return w.cpu.call(ASSIST.labels.steer).a & 15
}
test('steer: CTRL on a fly in the air closes to 2 H of the point (4 H otherwise: hops, rolls, other fielders)', () => {
  expect(steerAt(0, [214, 451], [214, 455])).toBe(0)
  expect(steerAt(1, [214, 451], [214, 455])).not.toBe(0)
  expect(steerAt(1, [214, 451], [214, 453])).toBe(0)
  expect(steerAt(1, [214, 455], [214, 451])).not.toBe(0)
  expect(steerAt(2, [214, 451], [214, 454])).not.toBe(0)
  expect(steerAt(1, [216, 451], [214, 451])).toBe(0) // U as before: |2 dU| <= 4
  expect(steerAt(1, [214, 451], [214, 455], { airf: 0 })).toBe(0) // the ball down (a roll after a drop): 4
  expect(steerAt(1, [214, 451], [214, 455], { ctrl: 10 })).toBe(0) // not CTRL (SEC2, backing up): 4
})

// A ball that never gets up to 12 px (a hop, a low liner) keeps its point at its peak (where it starts down inside
// the catch height), and LASTV bit 1 marks it so flyline leaves it alone; a fly clears the bit. (The point where such
// a ball comes to the ground was tried: in the emulator it moved grounders' hops, saved states 60 -> 54 outs.)
test('land: a ball that never reaches 12 px keeps its peak as the point and sets LASTV bit 1; a fly clears it', () => {
  for (const [du, dh, dz, z0, low] of [[3.7, -0.6, 0.31, 6, true], [2.5, 0, 0.4, 5, true], [2.0, 1.0, 3.0, 0, false], [3.0, 0.5, 0.55, 7, false]]) {
    const w = world({ ball: { state: 3, u: 106, h: 384, du, dh, z: z0, dz }, fielders: { LF: { state: 3 }, CF: { state: 3 }, RF: { state: 3 } } })
    w.mem[0x06e9] = low ? 0 : 2
    w.contact(); w.mem[0x06e9] = low ? 0 : 2; w.nextFrame(); w.padFor('CF')
    let u = 106 * 256, h = 384 * 256, z = z0 * 256, vz = Math.round(dz * 256)
    const vu = Math.round(du * 256), vh = Math.round(dh * 256)
    for (let t = 0; t < 255; t++) { u += vu; h += vh; z += vz; vz -= 4; if (vz < 0 && z < 12 * 256) break }
    const tu = w.mem[0x06e4] | (w.mem[0x06e5] << 8), th = w.mem[0x06e6] | (w.mem[0x06e7] << 8)
    expect(Math.abs(tu - (u >> 8)), `du ${du}`).toBeLessThanOrEqual(2)
    expect(Math.abs(th - (h >> 8))).toBeLessThanOrEqual(2)
    expect(w.mem[0x06e9] & 2, `du ${du}`).toBe(low ? 2 : 0)
  }
})

// Owner report: line drives: the outfielder charged in and the ball ended up behind him (item 8). Liners to the
// outfield that peak between about 12 and 18 px (from 7 px, dZ 0.43-0.57), aimed from 1.3 x dU left to 1.3 x dU right
// (outfielders at the emulator's places: LF 280,208, CF 336,384, RF 280,560), computer side. Caught = taken before it
// lands. Before flyline (and the ground point for liners under 12 px, and the 2 H dead zone on flies): 113 of 243
// caught, 47 by outfielders; after: 138, 70, none lost. Spot checks below are cases that were not caught before.
const LINERS = []
for (const du of [2.4, 2.8, 3.2]) for (let k = -13; k <= 13; k++) for (const dz of [0.43, 0.5, 0.57]) LINERS.push([du, Math.round(du * k * 10) / 100, dz])
const OFS = { LF: { state: 3, at: [280, 208] }, CF: { state: 3, at: [336, 384] }, RF: { state: 3, at: [280, 560] }, SS: { state: 3, at: [216, 336] }, '2B': { state: 3, at: [216, 432] } }
test('liners: the picked outfielder goes to the ball\'s line at his depth, not in toward where it comes down through 12 px', () => {
  const res = LINERS.map(([du, dh, dz]) => flyPlay(LEAD, OFS, du, dh, dz))
  expect(res.filter((r) => r.caught).length).toBeGreaterThanOrEqual(138)
  expect(res.filter((r) => r.caught && ['LF', 'CF', 'RF'].includes(r.by)).length).toBeGreaterThanOrEqual(70)
  for (const [du, dh, dz, by] of [[2.8, -2.24, 0.5, 'LF'], [2.8, 2.24, 0.5, 'RF'], [2.4, -2.64, 0.43, 'LF'], [3.2, 2.56, 0.43, 'RF']]) {
    const r = flyPlay(LEAD, OFS, du, dh, dz)
    expect([r.caught, r.by], `${du},${dh},${dz}`).toEqual([true, by])
  }
}, 60000)

// flyline on its own: a liner at its 12 px point next frame (U 240), still rising slowly there (dZ 0.14), LF at U 500:
// the walk runs all its 24 steps (48 frames) along the line, the worst case for its cost (about 180 cycles a step).
// Step 2 only: without assist-lead LANDF is step 1's contact frame.
function flylineCase(on) {
  const w = world({ on, human: false, ball: { state: 3, u: 200, h: 384, du: 3.4, dh: -2.2, z: 12, dz: 40 / 256 }, fielders: { LF: { state: 3, at: [500, 208] } } })
  const m = w.mem, r = recAt('LF')
  m[0x36] = r & 255; m[0x37] = r >> 8; m[ASSIST.AIRF] = 1; m[ASSIST.LASTV] = 0; m[ASSIST.LANDF] = (m[0x01] + 1) & 255
  m[0x06c3] = 240; m[0x06c4] = 0; m[0x06c5] = 330 & 255; m[0x06c6] = 330 >> 8
  const c = w.cpu.call(ASSIST.labels.flyline)
  return { cycles: c.cycles, su: m[0x06c3] | (m[0x06c4] << 8), sh: m[0x06c5] | (m[0x06c6] << 8) }
}
test('flyline: walks a liner\'s line, 24 steps at most (under 4,700 cycles); not without step 2', () => {
  const r = flylineCase(LEAD)
  expect(r.su).toBeGreaterThan(355)
  expect(r.sh).toBeLessThan(260)
  expect(r.cycles).toBeLessThan(4700) // 4,475 measured (24 steps, to 396,229)
  const off = flylineCase(() => false)
  expect([off.su, off.sh]).toEqual([240, 330])
  expect(off.cycles).toBeLessThan(30)
})
