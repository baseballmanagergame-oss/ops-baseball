import { describe, test, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { speedDelta, armDelta, errByte, rateSlot, recentre } from '../scripts/build-rbi-ratings.mjs'

const map = JSON.parse(readFileSync('data/rbi-roster-map.json', 'utf8'))
const rat = JSON.parse(readFileSync('data/rbi-ratings.json', 'utf8'))
// Plain 70 / 15 scale (BaseballSim's nominal one) so the examples are easy to check by hand.
const N = { mean: 70, sd: 15 }
const NS = { range: N, speed: N }
// BaseballSim player IDs (Baseball-Reference style) and season keys ("1986_BOS"; "1987_AL" for an all-star team;
// "1986_ML4" has a digit).
const BRID = /^[a-z]{2,7}\d{2}$/
const SEASON = /^\d{4}_[A-Z0-9]{2,3}$/
const PITCHER_SLOTS = [12, 13, 14, 15]

describe('speedDelta', () => {
  test('0.7 x zRange + 0.3 x zSpeed, x 8, rounded', () => {
    expect(speedDelta({ range: 85, speed: 70 }, NS)).toBe(6) // 8 x 0.7 = 5.6
    expect(speedDelta({ range: 70, speed: 85 }, NS)).toBe(2) // 8 x 0.3 = 2.4
    expect(speedDelta({ range: 77.5, speed: 70 }, NS)).toBe(3) // 2.8
    expect(speedDelta({ range: 70, speed: 70 }, NS)).toBe(0)
    expect(speedDelta({ range: 55, speed: 55 }, NS)).toBe(-8)
  })
  test('clamps z to -2..2', () => {
    expect(speedDelta({ range: 100, speed: 100 }, NS)).toBe(16)
    expect(speedDelta({ range: 130, speed: 130 }, NS)).toBe(16)
    expect(speedDelta({ range: 20, speed: 20 }, NS)).toBe(-16)
  })
  test('35 placeholder or no range: round(4 x zSpeed) - 3', () => {
    expect(speedDelta({ range: 35, speed: 85 }, NS)).toBe(1)
    expect(speedDelta({ range: undefined, speed: 70 }, NS)).toBe(-3)
    expect(speedDelta({ range: 35, speed: 130 }, NS)).toBe(5) // zSpeed clamped to 2
    expect(speedDelta({ range: 35, speed: 10 }, NS)).toBe(-11)
  })
  test('uses the norms it is given', () => {
    expect(speedDelta({ range: 80, speed: 60 }, { range: { mean: 70, sd: 10 }, speed: { mean: 60, sd: 15 } })).toBe(6)
  })
})

describe('armDelta', () => {
  test('4 x z against the position mean/sd, rounded and clamped', () => {
    expect(armDelta(74, { mean: 70, sd: 8 })).toBe(2)
    expect(armDelta(70, { mean: 70, sd: 8 })).toBe(0)
    expect(armDelta(61, { mean: 70, sd: 12 })).toBe(-3)
    expect(armDelta(100, { mean: 70, sd: 8 })).toBe(8)
    expect(armDelta(20, { mean: 70, sd: 8 })).toBe(-8)
  })
  test('35 placeholder or missing: -2', () => {
    expect(armDelta(35, { mean: 50, sd: 15 })).toBe(-2)
    expect(armDelta(undefined, { mean: 50, sd: 15 })).toBe(-2)
  })
})

describe('errByte', () => {
  test('8 x 1.6^-z, rounded, clamped 3..20', () => {
    expect(errByte(70, N)).toBe(8)
    expect(errByte(85, N)).toBe(5)
    expect(errByte(55, N)).toBe(13)
    expect(errByte(100, N)).toBe(3)
    expect(errByte(130, N)).toBe(3)
    expect(errByte(40, N)).toBe(20)
    expect(errByte(20, N)).toBe(20)
  })
  test('35 placeholder or missing: 12', () => {
    expect(errByte(35, N)).toBe(12)
    expect(errByte(undefined, N)).toBe(12)
  })
})

describe('rateSlot', () => {
  const norms = { range: { SS: N }, arm: { SS: { mean: 70, sd: 10 } }, fielding: { SS: N }, speed: N }
  const row = { Pos: 'SS', Speed: '85', Range: '{"SS": 85}', Arm: '{"SS": 80}', Fielding: '{"SS": 70}' }
  test('rated at the position: all three formulas', () => {
    expect(rateSlot({ row, pos: 'SS' }, norms)).toEqual({ speed: 8, arm: 4, err: 8, oop: false })
  })
  test('pitchers keep the game defaults', () => {
    expect(rateSlot({ row, pos: 'SS', pitcher: true }, norms)).toEqual({ speed: 0, arm: 0, err: 0, oop: false })
  })
  test('out of position (35 or no rating there): small penalty', () => {
    const at35 = { ...row, Range: '{"SS": 85, "2B": 35}', Fielding: '{"SS": 70, "2B": 35}' }
    expect(rateSlot({ row: at35, pos: '2B' }, norms)).toEqual({ speed: 1, arm: -2, err: 12, oop: true })
    expect(rateSlot({ row, pos: 'CF' }, norms)).toEqual({ speed: 1, arm: -2, err: 12, oop: true })
  })
  test('no position (bench DH): out-of-position values', () => {
    expect(rateSlot({ row: { ...row, Pos: 'DH' }, pos: 'DH' }, norms).oop).toBe(true)
  })
})

describe('recentre', () => {
  test('subtracts the starters\' rounded average from hitters only, clamped', () => {
    const v = [4, 2, 3, 15, 0, 9]
    expect(recentre(v, [0, 1, 2], [0, 1, 2, 3, 5], 16)).toBe(3)
    expect(v).toEqual([1, -1, 0, 12, 0, 6])
    const w = [8, 6, -6]
    expect(recentre(w, [0, 1], [0, 1, 2], 8)).toBe(7)
    expect(w).toEqual([1, -1, -8]) // -13 clamped to -8
  })
  test('no shift when already centred', () => {
    const v = [1, -1, 5]
    expect(recentre(v, [0, 1], [0, 1, 2], 16)).toBe(0)
    expect(v).toEqual([1, -1, 5])
  })
})

describe('roster map', () => {
  test('10 teams of 16 player-seasons, IDs only', () => {
    expect(map.teams).toHaveLength(10)
    map.teams.forEach((t, i) => {
      expect(t.slot).toBe(i)
      expect(t.season).toMatch(SEASON)
      expect(t.players).toHaveLength(16)
      for (const p of t.players) {
        expect(Object.keys(p).sort()).toEqual(['id', 'season'])
        expect(p.id).toMatch(BRID)
        expect(p.season).toMatch(SEASON)
      }
    })
  })
  test('each posmap is the lineup spots 1-8, once each', () => {
    for (const t of map.teams) expect([...t.posmap].sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })
})

describe('ratings', () => {
  test('160 entries per table, posmap 80 and equal to the map', () => {
    for (const k of ['speed', 'arm', 'err']) expect(rat[k]).toHaveLength(160)
    expect(rat.posmap).toHaveLength(80)
    expect(rat.posmap).toEqual(map.teams.flatMap((t) => t.posmap))
  })
  test('values in range', () => {
    for (const v of rat.speed) { expect(Number.isInteger(v)).toBe(true); expect(Math.abs(v)).toBeLessThanOrEqual(16) }
    for (const v of rat.arm) { expect(Number.isInteger(v)).toBe(true); expect(Math.abs(v)).toBeLessThanOrEqual(8) }
    for (const v of rat.err) expect(v === 0 || (Number.isInteger(v) && v >= 3 && v <= 20)).toBe(true)
  })
  test('all pitchers 0 / 0 / 0', () => {
    for (let t = 0; t < 10; t++) for (const s of PITCHER_SLOTS) {
      const i = t * 16 + s
      expect([rat.speed[i], rat.arm[i], rat.err[i]]).toEqual([0, 0, 0])
    }
  })
  test('hitters always get an error byte', () => {
    for (let t = 0; t < 10; t++) for (let s = 0; s < 12; s++) expect(rat.err[t * 16 + s]).toBeGreaterThanOrEqual(3)
  })
  test('the 80 starters are centred: average speed and arm delta within 1 of 0', () => {
    const idx = []
    for (let t = 0; t < 10; t++) for (let s = 0; s < 8; s++) idx.push(t * 16 + s)
    const avg = (a) => idx.reduce((n, i) => n + a[i], 0) / idx.length
    expect(Math.abs(avg(rat.speed))).toBeLessThanOrEqual(1)
    expect(Math.abs(avg(rat.arm))).toBeLessThanOrEqual(1)
  })
})

describe('no names or other text in the data', () => {
  function strings(v, out = []) {
    if (typeof v === 'string') out.push(v)
    else if (Array.isArray(v)) v.forEach((x) => strings(x, out))
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.push(`key:${k}`); strings(x, out) }
    return out
  }
  const KEYS = new Set(['key:teams', 'key:slot', 'key:season', 'key:players', 'key:id', 'key:posmap', 'key:speed', 'key:arm', 'key:err', 'key:oop'])
  test.each([['roster map', map], ['ratings', rat]])('%s holds only IDs, season keys and known keys', (_, json) => {
    for (const s of strings(json)) expect(KEYS.has(s) || BRID.test(s) || SEASON.test(s)).toBe(true)
  })
})
