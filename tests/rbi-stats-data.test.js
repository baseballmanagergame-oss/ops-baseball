import { describe, test, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { hitterStats, pitcherStats, ipToInnings, buildStats } from '../scripts/build-rbi-stats.mjs'

describe('row converters', () => {
  test('hitterStats', () => {
    expect(hitterStats({ BA: '0.29', OBP: '0.348', SLG: '0.457', HR: '22', RBI: '100', SB: '5', CS: '2', Pos: '1B' }))
      .toEqual({ avg: 0.29, hr: 22, rbi: 100, ops: 0.805, sb: 5, cs: 2, pos: '1B' })
  })
  test('hitterStats: CS missing in the season gives null', () => {
    expect(hitterStats({ BA: '0.25', OBP: '0.3', SLG: '0.4', HR: '1', RBI: '2', SB: '3', CS: '', Pos: 'C' }).cs).toBeNull()
  })
  test('IP thirds', () => {
    expect(ipToInnings('200.2')).toBeCloseTo(200 + 2 / 3)
    expect(ipToInnings('7.1')).toBeCloseTo(7 + 1 / 3)
    expect(ipToInnings('9')).toBe(9)
  })
  test('pitcherStats: K from K/9 and IP', () => {
    expect(pitcherStats({ W: '17', L: '9', SV: '0', ERA: '3.04', WHIP: '1.18', 'K/9': '7.1', IP: '200.2' }, 'SP'))
      .toEqual({ w: 17, l: 9, sv: 0, era: 3.04, k: 158, whip: 1.18, role: 'SP' })
  })
})

describe('buildStats', () => {
  test('pitchers get a bat object when the season batting file has them, without pos', () => {
    const map = { teams: [{ slot: 0, season: 'S', players: Array.from({ length: 16 }, (_, s) => ({ id: `p${s}`, season: 'S' })) }] }
    const bat = (id) => ({ BrID: id, BA: '0.1', OBP: '0.12', SLG: '0.15', HR: '0', RBI: '3', SB: '0', CS: '0', Pos: 'SP' })
    const pit = (id) => ({ BrID: id, W: '10', L: '5', SV: '0', ERA: '3.00', SO9: '6', IP: '180', WHIP: '1.2' })
    const files = { 'batting.csv': [...Array(12).keys()].map((s) => bat(`p${s}`)).concat([bat('p12')]), 'pitching.csv': [12, 13, 14, 15].map((s) => pit(`p${s}`)) }
    const { players } = buildStats(map, (_, f) => files[f])
    expect(players[12].bat).toEqual({ avg: 0.1, hr: 0, rbi: 3, ops: 0.27, sb: 0, cs: 0 })
    expect(players[13].bat).toBeUndefined()
    expect(players[0].bat).toBeUndefined()
  })
})

describe('data/rbi-stats.json', () => {
  const data = JSON.parse(readFileSync('data/rbi-stats.json', 'utf8'))
  test('160 entries, no names; team season keys in R.B.I. slot order', () => {
    expect(data.players).toHaveLength(160)
    const map = JSON.parse(readFileSync('data/rbi-roster-map.json', 'utf8'))
    expect(data.teams).toEqual([...map.teams].sort((a, b) => a.slot - b.slot).map((t) => t.season))
    expect(JSON.stringify(data)).not.toMatch(/"name"/i)
  })
  test('hitters and pitchers in sane ranges', () => {
    data.players.forEach((p, i) => {
      if (p == null) return
      if ((i & 15) < 12) {
        expect(p.avg).toBeGreaterThanOrEqual(0); expect(p.avg).toBeLessThanOrEqual(0.5)
        expect(p.ops).toBeGreaterThan(0); expect(p.ops).toBeLessThan(1.5)
        expect(p.hr).toBeGreaterThanOrEqual(0)
      } else {
        expect(p.era).toBeGreaterThanOrEqual(0); expect(p.era).toBeLessThanOrEqual(15)
        expect(p.role).toBe((i & 15) < 14 ? 'SP' : 'RP')
        expect(p.k).toBeGreaterThanOrEqual(0)
      }
    })
  })
})
