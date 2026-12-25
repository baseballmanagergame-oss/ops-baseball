import { test, expect } from 'vitest'
import { Cpu } from './tools/cpu6502.js'
import { assist, ASSIST } from '../src/patches/assist-fielding.js'
import { glue } from '../src/patches/bank3.js'

// Build a 64 KB memory image: our bank-3 code at $A000, the bank-7 glue at $EEE1, and a synthetic world.
const CODES = { P: 5, C: 6, '1B': 7, '2B': 8, '3B': 9, SS: 10, LF: 11, CF: 12, RF: 13 }
// Start spots (U, H) for the synthetic world; the test writes them into a fake position table at $D9FB.
const START = { P: [124, 384], C: [92, 384], '1B': [152, 470], '2B': [196, 430], '3B': [152, 298], SS: [196, 338], LF: [300, 250], CF: [330, 384], RF: [300, 518] }

function world({ human = true, ball, fielders }) {
  const mem = new Uint8Array(0x10000)
  for (const p of assist.build(() => true).concat([glue()])) {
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
    mem[rec + 9] = 0x80
  })
  const b = 0x0450
  mem[b + 1] = ball.state; mem[b + 2] = ball.u & 255; mem[b + 3] = ball.u >> 8; mem[b + 4] = ball.h & 255; mem[b + 5] = ball.h >> 8
  mem[b + 8] = 0; mem[b + 9] = ball.z ?? 0
  const w16 = (a, v) => { v = Math.round(v * 256) & 0xffff; mem[a] = v & 255; mem[a + 1] = v >> 8 }
  w16(0x013c, ball.du ?? 0); w16(0x013e, ball.dh ?? 0); w16(0x0140, ball.dz ?? 0)
  const cpu = new Cpu(mem)
  const recOf = (pos) => 0x0470 + Object.keys(CODES).indexOf(pos) * 0x10
  return {
    mem, cpu,
    contact: () => cpu.call(ASSIST.contactStub),
    padFor(pos, pad = 0) { mem[0x0128] = pad; mem[0x36] = recOf(pos) & 255; mem[0x37] = recOf(pos) >> 8; return cpu.call(ASSIST.padselStub).a },
    nextFrame() { mem[0x01] = (mem[0x01] + 1) & 255 },
    ctrl: () => mem[0x06e0],
  }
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
  // lands near (315, 318) after 116 frames: LF octile 79, CF 77 before bias
  const w = world({ ball: { state: 3, u: 99, h: 384, du: 1.862, dh: -0.569, z: 0, dz: 1.0 }, fielders: { LF: { state: 3 }, CF: { state: 3 }, RF: { state: 3 }, SS: { state: 3 } } })
  w.contact(); w.nextFrame(); w.padFor('CF')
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

test('hysteresis: a slightly better candidate does not take over within 20 frames; a direction change switches at once', () => {
  const w = world({ ball: { state: 5, u: 200, h: 360, du: 0, dh: 0 }, fielders: { SS: { state: 3, at: [196, 338] }, '2B': { state: 3, at: [196, 400] } } })
  w.contact(); w.nextFrame(); w.padFor('SS')
  const first = w.ctrl()
  w.mem[0x0454] = 380 & 255 // ball drifts slightly toward 2B
  for (let i = 0; i < 10; i++) { w.nextFrame(); w.padFor('SS') }
  expect(w.ctrl()).toBe(first)
  w.mem[0x013f] = 0xff; w.mem[0x013e] = 0x00 // dH now negative: velocity sign flip
  w.nextFrame(); w.padFor('SS')
  expect([8, 10]).toContain(w.ctrl()) // re-picked immediately by score (may stay the same fielder, but HOLD reset)
  expect(w.mem[0x06e1]).toBeLessThanOrEqual(1)
})

test('when the ball is held nobody is controlled and outfielders head back to their spots', () => {
  const w = world({ ball: { state: 9, u: 300, h: 384 }, fielders: { LF: { state: 3, at: [280, 300] }, CF: { state: 3 } } })
  w.contact(); w.mem[0x0451] = 9; w.nextFrame()
  expect(w.padFor('LF', 0x01)).toBe(0x0a) // up (+U toward 300) and left (-H toward 250)
  expect(w.ctrl()).toBe(0)
})

test('STEER: dead zone and 8 directions', () => {
  // place SS as CTRL on a human side? No: use a computer side so CTRL gets STEER(TGT); move the ball around him.
  const dirs = [[40, 0, 0x08], [-40, 0, 0x04], [0, 40, 0x01], [0, -40, 0x02], [30, 30, 0x09], [30, -30, 0x0a], [-30, 30, 0x05], [-30, -30, 0x06], [1, 2, 0x00]]
  for (const [du, dh, want] of dirs) {
    const w = world({ human: false, ball: { state: 5, u: 196 + du, h: 338 + dh }, fielders: { SS: { state: 3 } } })
    w.contact(); w.nextFrame()
    expect(w.padFor('SS', 0)).toBe(want)
  }
})

// Extra coverage beyond the plan's list.

test('STEER: 16 directions around a fielder (cardinal only when one axis is over 2.5x the other)', () => {
  // [dU, dH] offsets of the ball from SS; dU counts double. Cardinal when major > 2*minor + minor/2.
  const dirs = [
    [40, 0, 0x08], [40, 20, 0x08], [30, 30, 0x09], [10, 40, 0x09], [0, 40, 0x01], [-10, 40, 0x05], [-30, 30, 0x05], [-40, 20, 0x04],
    [-40, 0, 0x04], [-40, -20, 0x04], [-30, -30, 0x06], [-10, -40, 0x06], [0, -40, 0x02], [5, -40, 0x02], [30, -30, 0x0a], [40, -20, 0x08],
    [2, 0, 0x00], [-2, -4, 0x00], [3, 0, 0x08], [0, 5, 0x01],
  ]
  for (const [du, dh, want] of dirs) {
    const w = world({ human: false, ball: { state: 5, u: 196 + du, h: 338 + dh }, fielders: { SS: { state: 3 } } })
    w.contact(); w.nextFrame()
    expect(w.padFor('SS', 0), `dU ${du} dH ${dh}`).toBe(want)
  }
})

test('non-picked chasers never get the human pad; the pitcher holds', () => {
  const w = world({ ball: { state: 5, u: 190, h: 330 }, fielders: { P: { state: 3, at: [140, 384] }, SS: { state: 3 }, '3B': { state: 3, at: [160, 300] }, LF: { state: 3 }, CF: { state: 3 }, RF: { state: 3 } } })
  w.contact(); w.nextFrame()
  for (const pad of [0x01, 0x02, 0x04, 0x08, 0x05, 0x0a]) {
    expect(w.padFor('SS', pad)).toBe(pad)
    expect(w.padFor('P', pad)).toBe(0)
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

test('patch layout: hooks, FEATURES byte and code inside $A010-$A7FF', () => {
  const ps = assist.build(() => false)
  expect(ps[0]).toEqual({ offset: 0xdadc, bytes: [0x20, ASSIST.padselStub & 255, ASSIST.padselStub >> 8] })
  expect(ps[1]).toEqual({ offset: 0xc9a7, bytes: [0x20, ASSIST.contactStub & 255, ASSIST.contactStub >> 8] })
  expect(ps[2]).toEqual({ offset: 0x6010, bytes: [0] })
  expect(ps[3].offset).toBe(0x6020)
  expect(ps[3].bytes.length).toBeLessThanOrEqual(0xa800 - 0xa010)
  expect(assist.build((id) => id === 'assist-switch')[2].bytes).toEqual([2])
})

test('per-frame cost stays small', () => {
  // A fly in the air with five chasers: the first PADSEL of a frame runs UPDATE, the rest only decide.
  const w = world({ ball: { state: 3, u: 99, h: 384, du: 1.5, dh: 0.5, z: 0, dz: 2.5 }, fielders: { P: { state: 3 }, SS: { state: 3 }, LF: { state: 3 }, CF: { state: 3 }, RF: { state: 3 } } })
  const contactCycles = w.contact().cycles
  w.nextFrame()
  const first = w.cpu.call(ASSIST.padselStub).cycles // UPDATE with the landing simulation
  w.nextFrame()
  let frame = 0
  for (const pos of ['P', 'SS', 'LF', 'CF', 'RF']) { w.mem[0x36] = 0x0470 + Object.keys(CODES).indexOf(pos) * 16 & 255; w.mem[0x37] = 4; frame += w.cpu.call(ASSIST.padselStub).cycles }
  console.log(`assist cycles: contact ${contactCycles}, first update ${first}, steady frame (5 chasers) ${frame}`)
  // A frame is about 29,800 CPU cycles. The landing simulation runs once per flight (cached after that).
  expect(first).toBeLessThan(10000)
  expect(frame).toBeLessThan(5000)
})
