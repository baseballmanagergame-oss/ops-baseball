import { test, expect } from 'vitest'
import { Cpu } from './tools/cpu6502.js'
import { FIXES, MENU_FIXES, isOn, buildPatches, PATCHABLE_CRC } from '../src/patches/index.js'
import { ratings, RATINGS, tableBytes } from '../src/patches/defense-ratings.js'
import { ASSIST } from '../src/patches/assist-fielding.js'
import { glue } from '../src/patches/bank3.js'
import data from '../data/rbi-ratings.json'

const CODES = { P: 5, C: 6, '1B': 7, '2B': 8, '3B': 9, SS: 10, LF: 11, CF: 12, RF: 13 }
const REC = 0x0470 // synthetic fielder record; $36/$37 point at it
const cpuOf = (offset) => offset >= 0xe010 ? 0xe000 + (offset - 0xe010) : offset >= 0xc010 ? 0xc000 + (offset - 0xc010) : 0xa000 + (offset - 0x6010)

// A 64 KB memory image: the ratings patch (bank 3 at $A000, hooks in bank 6), the bank-7 glue, synthetic default
// tables (run speed at $D9FF + 6 x row, arm at $DA00 + 6 x row, team error bytes at $DA82) and empty rating tables,
// which each test fills with its own values.
function world({ fielding, lineup = {}, speed = {}, arm = {}, err = {}, posmap = {}, teamErr = 8 }) {
  const mem = new Uint8Array(0x10000)
  for (const p of ratings.build(() => true).concat([glue()])) mem.set(p.bytes, cpuOf(p.offset))
  mem.fill(0, RATINGS.POSMAP, RATINGS.CODE) // all four tables
  for (let row = 0; row < 12; row++) { mem[0xd9ff + 6 * row] = row >= 6 && row <= 8 ? 0x90 : 0x80; mem[0xda00 + 6 * row] = row >= 6 && row <= 8 ? 0x24 : 0x28 }
  for (let t = 0; t < 10; t++) mem[0xda82 + t] = teamErr
  // Fielding team `fielding` (0-9). Batting side $0115 = $10 makes $0116 the fielding team, lineup at $0640.
  mem[0x0115] = 0x10; mem[0x0116] = fielding; mem[0x0117] = (fielding + 1) % 10
  for (const [slot, spot] of Object.entries(lineup)) mem[0x0640 + +slot] = spot
  // The other side's lineup ($0650) holds every spot too, so a scan of the wrong half would find something.
  for (let s = 0; s < 9; s++) mem[0x0650 + s] = s + 1
  const put = (base, tbl) => { for (const [k, v] of Object.entries(tbl)) mem[base + +k] = v & 255 }
  put(RATINGS.POSMAP, posmap); put(RATINGS.SPEED, speed); put(RATINGS.ARM, arm); put(RATINGS.ERR, err)
  mem[0x36] = REC & 255; mem[0x37] = REC >> 8
  const cpu = new Cpu(mem)
  return {
    mem,
    rate(pos, { speed9, armA } = {}) {
      mem[REC] = CODES[pos]
      const row = CODES[pos] - 5
      if (speed9 !== undefined) mem[0xd9ff + 6 * row] = speed9
      if (armA !== undefined) mem[0xda00 + 6 * row] = armA
      const r = cpu.call(RATINGS.rateStub, { x: 6 * row, y: 0x33 })
      return { speed: mem[REC + 9], arm: mem[REC + 10], x: r.x, y: r.y }
    },
    // The catch code: A = random byte, X = fielding team; carry set = clean catch.
    errchk(pos, rnd) {
      mem[REC] = CODES[pos]
      const r = cpu.call(RATINGS.errchkStub, { a: rnd, x: fielding, y: 0x44 })
      return { carry: r.p & 1, x: r.x, y: r.y }
    },
  }
}

// Team 1 fielding; SS (p = 5) is batting 6th, and roster slot 4 holds spot 6.
const ss = (extra = {}) => world({ fielding: 1, lineup: { 0: 1, 1: 2, 2: 3, 3: 4, 4: 6, 5: 5, 6: 7, 7: 8, 12: 9 }, posmap: { [1 * 8 + 5 - 1]: 6 }, ...extra })

test('RATE: table value + the player\'s deltas (team 1 SS in roster slot 4, spot 6)', () => {
  const w = ss({ speed: { 20: 10 }, arm: { 20: -3 } })
  expect(w.rate('SS')).toMatchObject({ speed: 0x8a, arm: 0x25 })
})

test('RATE clamps speed to 0x40-0xF0 and arm to 0x1C-0x40, overflow included', () => {
  expect(ss({ speed: { 20: 16 }, arm: { 20: 8 } }).rate('SS', { speed9: 0xe8, armA: 0x3c })).toMatchObject({ speed: 0xf0, arm: 0x40 })
  expect(ss({ speed: { 20: -16 }, arm: { 20: -8 } }).rate('SS', { speed9: 0x48, armA: 0x20 })).toMatchObject({ speed: 0x40, arm: 0x1c })
  expect(ss({ speed: { 20: 100 }, arm: { 20: 100 } }).rate('SS', { speed9: 0xc0, armA: 0xd0 })).toMatchObject({ speed: 0xf0, arm: 0x40 })
  expect(ss({ speed: { 20: -100 }, arm: { 20: -100 } }).rate('SS', { speed9: 0x30, armA: 0x30 })).toMatchObject({ speed: 0x40, arm: 0x1c })
  // Sums landing exactly on the bounds are kept.
  expect(ss({ speed: { 20: 0x70 }, arm: { 20: 0x18 } }).rate('SS', { speed9: 0x80, armA: 0x28 })).toMatchObject({ speed: 0xf0, arm: 0x40 })
  expect(ss({ speed: { 20: -0x40 }, arm: { 20: -0x0c } }).rate('SS', { speed9: 0x80, armA: 0x28 })).toMatchObject({ speed: 0x40, arm: 0x1c })
  // A table value already outside the range is pulled in even with a zero delta.
  expect(ss().rate('SS', { speed9: 0x20, armA: 0x50 })).toMatchObject({ speed: 0x40, arm: 0x40 })
})

test('RATE reads the default arm table at run time (throw-arc defaults 0x28 / 0x24, +-8 stays inside the clamp)', () => {
  expect(ss({ arm: { 20: 8 } }).rate('SS')).toMatchObject({ arm: 0x30 })
  expect(ss({ arm: { 20: -8 } }).rate('SS')).toMatchObject({ arm: 0x20 })
  const of = world({ fielding: 1, lineup: { 6: 7 }, posmap: { [8 + 7 - 1]: 7 }, arm: { 22: -8 }, speed: { 22: 3 } })
  expect(of.rate('CF')).toMatchObject({ speed: 0x93, arm: 0x1c })
})

test('a pinch hitter who took spot 3 gets his own deltas', () => {
  // Team 0 fielding: $0115 = 0, team $0117, lineup $0650.
  const w = world({ fielding: 0, posmap: { 2: 3 }, speed: { 2: -6, 10: 5 }, arm: { 2: -4, 10: 2 } })
  w.mem[0x0115] = 0; w.mem[0x0117] = 0; w.mem[0x0116] = 4
  w.mem.fill(0, 0x0640, 0x0660)
  for (const [slot, spot] of [[0, 1], [1, 2], [10, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [12, 9]]) w.mem[0x0650 + slot] = spot
  w.mem[0x0640 + 10] = 3 // the batting side's slot 10 also holds spot 3: must not be used
  expect(w.rate('2B')).toMatchObject({ speed: 0x85, arm: 0x2a })
})

test('the pitcher keeps the defaults', () => {
  const w = world({ fielding: 2, lineup: { 12: 9 }, speed: { 44: 10 }, arm: { 44: 5 } })
  expect(w.rate('P')).toMatchObject({ speed: 0x80, arm: 0x28 })
})

test('spot not found in the lineup: defaults', () => {
  const w = ss({ lineup: { 0: 1 }, speed: { 20: 10 } })
  expect(w.rate('SS')).toMatchObject({ speed: 0x80, arm: 0x28 })
})

test('X and Y are preserved through both stubs', () => {
  const w = ss({ speed: { 20: 10 }, err: { 20: 12 } })
  expect(w.rate('SS')).toMatchObject({ x: 30, y: 0x33 })
  expect(w.errchk('SS', 3)).toMatchObject({ x: 1, y: 0x44 })
})

test('ERRCHK: carry exactly as CMP against the player\'s error byte', () => {
  const w = ss({ err: { 20: 20 }, teamErr: 8 })
  for (let a = 0; a < 256; a++) expect(w.errchk('SS', a).carry, `rnd ${a}`).toBe(a >= 20 ? 1 : 0)
})

test('ERRCHK: the team byte when the player\'s byte is 0, when he is not found, and for the pitcher', () => {
  const zero = ss({ err: { 20: 0 }, teamErr: 11 })
  for (let a = 0; a < 256; a++) expect(zero.errchk('SS', a).carry, `rnd ${a}`).toBe(a >= 11 ? 1 : 0)
  const missing = ss({ lineup: { 0: 1 }, err: { 20: 40 }, teamErr: 5 })
  expect([4, 5, 39].map((a) => missing.errchk('SS', a).carry)).toEqual([0, 1, 1])
  const p = world({ fielding: 3, lineup: { 13: 9 }, err: { 61: 0 }, teamErr: 9 })
  expect([8, 9].map((a) => p.errchk('P', a).carry)).toEqual([0, 1])
  const pErr = world({ fielding: 3, lineup: { 13: 9 }, err: { 61: 30 }, teamErr: 9 })
  expect([29, 30].map((a) => pErr.errchk('P', a).carry)).toEqual([0, 1])
})

test('with the real tables every starter gets his own JSON deltas', () => {
  for (let team = 0; team < 10; team++) {
    const w = world({ fielding: team })
    w.mem.set(tableBytes(data).posmap, RATINGS.POSMAP); w.mem.set(tableBytes(data).speed, RATINGS.SPEED)
    w.mem.set(tableBytes(data).arm, RATINGS.ARM); w.mem.set(tableBytes(data).err, RATINGS.ERR)
    w.mem.fill(0, 0x0640, 0x0650)
    for (let s = 0; s < 8; s++) w.mem[0x0640 + s] = s + 1 // roster slot s bats s + 1
    Object.entries(CODES).filter(([pos]) => pos !== 'P').forEach(([pos, code]) => {
      const spot = data.posmap[team * 8 + code - 6]
      const i = team * 16 + spot - 1
      const out = (code >= 11 ? 0x90 : 0x80) + data.speed[i]
      const arm = (code >= 11 ? 0x24 : 0x28) + data.arm[i]
      expect(w.rate(pos), `team ${team} ${pos}`).toMatchObject({ speed: out, arm: Math.min(0x40, Math.max(0x1c, arm)) })
    })
  }
})

test('tables come from data/rbi-ratings.json as two\'s-complement bytes at their addresses', () => {
  const ps = ratings.build(() => true)
  const at = (cpu) => ps.find((p) => p.offset === 0x6010 + (cpu - 0xa000))
  expect(at(0xb800).bytes).toEqual(data.posmap)
  expect(at(0xb850).bytes).toEqual(data.speed.map((v) => v & 255))
  expect(at(0xb8f0).bytes).toEqual(data.arm.map((v) => v & 255))
  expect(at(0xb990).bytes).toEqual(data.err.map((v) => v & 255))
  expect([at(0xb800), at(0xb850), at(0xb8f0), at(0xb990)].map((p) => p.bytes.length)).toEqual([80, 160, 160, 160])
})

test('hooks: RATE replaces 6:D9D8-D9E5 with JSR + 11 NOP, ERRCHK the CMP at 6:DDEF', () => {
  const ps = ratings.build(() => true)
  const lo = (a) => a & 255, hi = (a) => a >> 8
  expect(ps).toContainEqual({ offset: 0xd9e8, bytes: [0x20, lo(RATINGS.rateStub), hi(RATINGS.rateStub), ...Array(11).fill(0xea)] })
  expect(ps).toContainEqual({ offset: 0xddff, bytes: [0x20, lo(RATINGS.errchkStub), hi(RATINGS.errchkStub)] })
})

test('every ratings patch lies in its reserved range', () => {
  const ranges = [[0xd9e8, 0xd9f5], [0xddff, 0xde01], [0x6010 + 0x1800, 0x6010 + 0x1a2f], [0x6010 + 0x1a30, 0x6010 + 0x1bff]]
  for (const p of ratings.build(() => true)) {
    const end = p.offset + p.bytes.length - 1
    expect(ranges.some(([a, b]) => p.offset >= a && end <= b), `0x${p.offset.toString(16)}`).toBe(true)
  }
  expect(RATINGS.CODE).toBe(0xba30)
  expect(RATINGS.CODE + RATINGS.SIZE - 1).toBeLessThanOrEqual(0xbbff)
  expect(ASSIST.CODE + ASSIST.SIZE - 1).toBeLessThan(RATINGS.POSMAP)
  expect(ASSIST.CODE2).toBeGreaterThan(RATINGS.CODE_END) // assist's second code segment follows the ratings code
})

test('registry: ratings is on by default, in the menu, after the assist sub-fixes; its stubs come after assist\'s', () => {
  const ids = FIXES.map((f) => f.id)
  expect(ids.at(-1)).toBe('ratings')
  expect(ids.indexOf('ratings')).toBeGreaterThan(ids.indexOf('assist-lock'))
  expect(ratings).toMatchObject({ id: 'ratings', label: 'Defensive ratings (real players)', bank3: true })
  expect(isOn({}, 'ratings')).toBe(true)
  expect(MENU_FIXES.map((f) => f.id)).toContain('ratings')
  expect(RATINGS.rateStub).toBeGreaterThan(ASSIST.idleStub)
  expect(RATINGS.errchkStub).toBeGreaterThan(RATINGS.rateStub)
  expect(buildPatches(PATCHABLE_CRC, {})).toEqual(expect.arrayContaining(ratings.build(() => true)))
  expect(buildPatches(PATCHABLE_CRC, { ratings: false }).some((p) => p.offset === 0xddff)).toBe(false)
})
