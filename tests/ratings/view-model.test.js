import { describe, it, expect } from 'vitest'
import { fmt, batterCard, pitcherCard, rosterRows, positionOf, catcherSlot, runnerStrip } from '../../src/ratings/view-model.js'

describe('fmt', () => {
  it('formats stats', () => {
    expect(fmt.avg(0.29)).toBe('.290')
    expect(fmt.avg(1)).toBe('1.000')
    expect(fmt.avg(null)).toBe('—')
    expect(fmt.era(2.97)).toBe('2.97')
    expect(fmt.era(3)).toBe('3.00')
    expect(fmt.sbcs(5, 2)).toBe('5-2')
    expect(fmt.sbcs(5, null)).toBe('5')
    expect(fmt.num(null)).toBe('—')
  })
})

// Team 0 posmap: spot of C, 1B, 2B, 3B, SS, LF, CF, RF
const posmap = [8, 3, 6, 2, 7, 5, 1, 4]
const g = (grade, raw) => ({ grade, raw })
const hitter = (slot) => ({ team: 0, slot, role: slot < 8 ? 'hitter' : 'bench', name: `H${slot}`, bats: 'L' })
const pitcher = (slot) => ({ team: 0, slot, role: 'pitcher', name: `P${slot}`, throws: 'R' })
const players = Array.from({ length: 16 }, (_, s) => (s < 12 ? hitter(s) : pitcher(s)))
const hs = { avg: 0.29, hr: 22, rbi: 100, ops: 0.805, sb: 5, cs: 2, pos: 'CF' }
const stats = Array.from({ length: 16 }, (_, s) => (s < 12 ? { ...hs, pos: s === 1 ? '1B' : 'CF' } : { w: 17, l: 9, sv: s < 14 ? 0 : 12, era: 3.04, k: 158, whip: 1.18, role: s < 14 ? 'SP' : 'RP' }))
const grades = Array.from({ length: 16 }, (_, s) => (s < 12
  ? { contact: g('B', 9), power: g('A', 900), speed: g('C', 130), range: g('B', 4), arm: g('C', 0), error: g('D', 9), velocity: null, curve: null, sinker: null, stamina: null }
  : { contact: g('F', 64), power: g('F', 640), speed: g('D', 120), range: null, arm: null, error: null, velocity: g('A', 200), curve: g('B', '9/3'), sinker: g('C', 5), stamina: g('A', 50) }))
const oop = Array.from({ length: 16 }, (_, s) => s === 1)
const ctx = { players, stats, grades, posmap, oop }

describe('positionOf', () => {
  it('maps lineup spots through posmap, 9 = P', () => {
    expect(positionOf(posmap, 1)).toBe('CF')
    expect(positionOf(posmap, 8)).toBe('C')
    expect(positionOf(posmap, 9)).toBe('P')
  })
})

describe('batterCard', () => {
  it('shows name, position, side, stat line and grades', () => {
    const c = batterCard({ ...ctx, slot: 0, spot: 1 })
    expect(c).toMatchObject({ name: 'H0', position: 'CF', side: 'L' })
    expect(c.line).toEqual([['AVG', '.290'], ['HR', '22'], ['RBI', '100'], ['OPS', '.805'], ['SB-CS', '5-2']])
    expect(c.grades).toEqual([['Contact', 'B', 9], ['Power', 'A', 900], ['Speed', 'C', 130]])
  })
  it('a bench hitter batting in spot 9 shows his own position, or PH', () => {
    expect(batterCard({ ...ctx, slot: 9, spot: 9 }).position).toBe('CF')
    const noPos = stats.map((x, s) => (s === 9 ? { ...x, pos: null } : x))
    expect(batterCard({ ...ctx, stats: noPos, slot: 9, spot: 9 }).position).toBe('PH')
  })
  it('a pitcher batting shows his batting grades (fixed values) and his own batting stats, else dashes', () => {
    const c = batterCard({ ...ctx, slot: 12, spot: 9 })
    expect(c.position).toBe('P')
    expect(c.grades).toEqual([['Contact', 'F', 64], ['Power', 'F', 640], ['Speed', 'D', 120]])
    expect(c.line.map((x) => x[1])).toEqual(['—', '—', '—', '—', '—'])
    const withBat = stats.map((x, s) => (s === 12 ? { ...x, bat: { avg: 0.141, hr: 1, rbi: 5, ops: 0.326, sb: 0, cs: 0 } } : x))
    expect(batterCard({ ...ctx, stats: withBat, slot: 12, spot: 9 }).line).toEqual([['AVG', '.141'], ['HR', '1'], ['RBI', '5'], ['OPS', '.326'], ['SB-CS', '0-0']])
  })
  it('unmatched player: stats are dashes, grades still show', () => {
    const c = batterCard({ ...ctx, stats: stats.map(() => null), slot: 0, spot: 1 })
    expect(c.line.map((x) => x[1])).toEqual(['—', '—', '—', '—', '—'])
    expect(c.grades[0][1]).toBe('B')
  })
})

describe('pitcherCard', () => {
  it('starter shows W-L, reliever SV, plus stamina fraction', () => {
    const sp = pitcherCard({ ...ctx, slot: 12, stamina: 25, staminaStart: 50 })
    expect(sp).toMatchObject({ name: 'P12', side: 'R' })
    expect(sp.line).toEqual([['W-L', '17-9'], ['ERA', '3.04'], ['K', '158'], ['WHIP', '1.18']])
    expect(sp.grades).toEqual([['Velocity', 'A', 200], ['Curve', 'B', '9/3'], ['Sinker', 'C', 5]])
    expect(sp.stamina).toEqual({ now: 25, full: 50, fraction: 0.5 })
    const rp = pitcherCard({ ...ctx, slot: 14, stamina: null, staminaStart: null })
    expect(rp.line[0]).toEqual(['SV', '12'])
    // role comes from the slot, even if the stats say otherwise
    const odd = stats.map((x, s) => (s === 14 ? { ...x, role: 'SP' } : x))
    expect(pitcherCard({ ...ctx, stats: odd, slot: 14 }).line[0]).toEqual(['SV', '12'])
    expect(rp.stamina).toBeNull()
  })
})

describe('rosterRows', () => {
  it('batting: 8 starters, the pitcher, 4 bench, the other pitchers; used and current marked', () => {
    const rows = rosterRows({ ...ctx, tab: 'batting', used: new Set([2]), current: { batter: 3 } })
    expect(rows.map((r) => r.slot)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 12, 8, 9, 10, 11, 13, 14, 15])
    expect(rows[0]).toMatchObject({ position: 'CF', side: 'L', avg: '.290', hr: '22', rbi: '100', ops: '.805', sbcs: '5-2' })
    expect(rows[0].grades.map((x) => x[0])).toEqual(['Contact', 'Power', 'Speed'])
    expect(rows[2].used).toBe(true)
    expect(rows[3].current).toBe(true)
    expect(rows[9].position).toBe('CF') // bench: his own position
  })
  it('batting includes the pitchers: 8 starters, the team\'s current pitcher (spot 9), the bench, then the other pitchers', () => {
    const rows = rosterRows({ ...ctx, tab: 'batting', lineupPitcher: 14 })
    expect(rows.map((r) => r.slot)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 14, 8, 9, 10, 11, 12, 13, 15])
    const p = rows[8]
    expect(p).toMatchObject({ position: 'P', avg: '—', sbcs: '—' })
    expect(p.grades).toEqual([['CON', 'F', 64], ['POW', 'F', 640], ['SPD', 'D', 120]].map(([, gr, raw], i) => [['Contact', 'Power', 'Speed'][i], gr, raw]))
    expect(rows[13].position).toBe('P')
    // default: slot 12 is the lineup pitcher
    expect(rosterRows({ ...ctx, tab: 'batting' }).map((r) => r.slot).slice(8, 9)).toEqual([12])
  })
  it('tags: AT BAT on the batter\'s row, PITCHING on the pitcher in the game, on every tab that lists him', () => {
    const cur = { batter: 3, pitcher: 12 }
    const tagged = (tab) => rosterRows({ ...ctx, tab, current: cur }).filter((r) => r.tag).map((r) => [r.slot, r.tag, r.current])
    expect(tagged('batting')).toEqual([[3, 'AT BAT', true], [12, 'PITCHING', true]])
    expect(tagged('fielding')).toEqual([[3, 'AT BAT', true]])
    expect(tagged('pitching')).toEqual([[12, 'PITCHING', true]])
    expect(rosterRows({ ...ctx, tab: 'batting' }).every((r) => r.tag == null && !r.current)).toBe(true)
    // the relief screen after the pitcher was pinch-hit for: the game still lists the old, taken-out pitcher
    const relief = rosterRows({ ...ctx, tab: 'pitching', current: cur, used: new Set([12]) })
    expect(relief[0]).toMatchObject({ slot: 12, used: true, tag: null, current: false })
  })
  it('fielding: position from posmap; the mark comes from the ratings data oop flag', () => {
    const rows = rosterRows({ ...ctx, tab: 'fielding' })
    expect(rows[0]).toMatchObject({ position: 'CF', outOfPosition: false })
    expect(rows[1]).toMatchObject({ position: '3B', outOfPosition: true })
    const none = rosterRows({ ...ctx, oop: oop.map(() => false), tab: 'fielding' })
    expect(none[1].outOfPosition).toBe(false)
    expect(rows[0].grades).toEqual([['Range', 'B', 4], ['Arm', 'C', 0], ['Error', 'D', 9]])
  })
  it('pitching: 2 SP then 2 RP, live stamina on the pitcher in the game', () => {
    const rows = rosterRows({ ...ctx, tab: 'pitching', current: { pitcher: 13 }, stamina: 10, staminaStart: 40 })
    expect(rows.map((r) => [r.slot, r.role])).toEqual([[12, 'SP'], [13, 'SP'], [14, 'RP'], [15, 'RP']])
    expect(rows[0]).toMatchObject({ side: 'R', record: '17-9', era: '3.04', k: '158', whip: '1.18' })
    expect(rows[2].record).toBe('SV 12')
    expect(rows[0].grades.map((x) => x[0])).toEqual(['Velocity', 'Curve', 'Sinker', 'Stamina'])
    expect(rows[1].stamina).toEqual({ now: 10, full: 40, fraction: 0.25 })
    expect(rows[0].stamina).toBeNull()
  })
})

describe('catcherSlot', () => {
  it('the player in the catcher\'s batting spot (posmap), so a substitute who took over that spot counts', () => {
    const lineup = [1, 2, 3, 4, 5, 6, 7, 8, 0, 0, 0, 0, 9, 0, 0, 0] // posmap: C bats 8th -> slot 7
    expect(catcherSlot(lineup, posmap)).toBe(7)
    const sub = lineup.slice(); sub[7] = 0xff; sub[10] = 8 // bench slot 10 replaced him
    expect(catcherSlot(sub, posmap)).toBe(10)
    expect(catcherSlot(null, posmap)).toBeNull()
    expect(catcherSlot(lineup, null)).toBeNull()
    expect(catcherSlot(new Array(16).fill(0), posmap)).toBeNull()
  })
})

describe('runnerStrip', () => {
  const hitterSpeeds = [100, 110, 120, 130, 140, 150, 160, 170, 180, 190]
  const base = { hitterSpeeds, catcher: { players, grades, slot: 7 }, pitcherHand: 'L' }
  it('each occupied base with a Speed grade of the runner\'s own speed value (against all hitters)', () => {
    const s = runnerStrip({ ...base, runners: [185, null, 95] })
    expect(s.runners).toEqual([{ base: '1B', grade: ['Speed', 'A', 185] }, { base: '3B', grade: ['Speed', 'F', 95] }])
    expect(s.catcher).toEqual({ name: 'H7', grade: ['Arm', 'C', 0] })
    expect(s.pitcherHand).toBe('L')
  })
  it('null with nobody on base; a dash for a catcher with no arm rating or none found', () => {
    expect(runnerStrip({ ...base, runners: [null, null, null] })).toBeNull()
    const noArm = grades.map((x, i) => (i === 7 ? { ...x, arm: null } : x))
    expect(runnerStrip({ ...base, catcher: { players, grades: noArm, slot: 7 }, runners: [150, null, null] }).catcher).toEqual({ name: 'H7', grade: ['Arm', '—', null] })
    expect(runnerStrip({ ...base, catcher: null, runners: [150, null, null] }).catcher).toBeNull()
  })
})
