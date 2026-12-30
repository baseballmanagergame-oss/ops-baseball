import { describe, it, expect } from 'vitest'
import { gradeByRank, gradeAgainst, computeGrades } from '../../src/ratings/grades.js'

describe('gradeByRank', () => {
  it('grades by rank with ties and nulls', () => {
    const v = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, null]
    expect(gradeByRank(v).map((g) => g?.grade ?? null)).toEqual(['F', 'D', 'D', 'D', 'C', 'C', 'B', 'B', 'B', 'A', null])
    expect(gradeByRank([5, 5, 5]).map((g) => g.grade)).toEqual(['C', 'C', 'C'])
    expect(gradeByRank([3, 7]).map((g) => [g.grade, g.raw])).toEqual([['F', 3], ['A', 7]])
  })
  it('a single value is C', () => {
    expect(gradeByRank([4])[0].grade).toBe('C')
  })
  it('lower is better when asked, raw keeps the real value', () => {
    expect(gradeByRank([3, 7], { lowerIsBetter: true }).map((g) => [g.grade, g.raw])).toEqual([['A', 3], ['F', 7]])
  })
})

describe('gradeAgainst', () => {
  it('grades a value against a population it is not part of', () => {
    const pop = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
    expect(gradeAgainst(0, pop)).toEqual({ grade: 'F', raw: 0 })
    expect(gradeAgainst(11, pop).grade).toBe('A')
    expect(gradeAgainst(5.5, pop).grade).toBe('C')
    expect(gradeAgainst(11, pop, { lowerIsBetter: true }).grade).toBe('F')
    expect(gradeAgainst(null, pop)).toBeNull()
    expect(gradeAgainst(3, [])).toBeNull()
  })
})

// Synthetic players: team t, slot s. Hitters get rising values with s; pitchers too.
function synth() {
  const players = []
  for (let t = 0; t < 10; t++) for (let s = 0; s < 16; s++) {
    const pitcher = s >= 12
    players.push({
      team: t, slot: s, role: s < 8 ? 'hitter' : pitcher ? 'pitcher' : 'bench',
      contact: pitcher ? null : s + t, power: pitcher ? null : 700 + s * 10 + t, speed: pitcher ? null : 120 + s,
      speeds: pitcher ? [130, 160, 170 + s + t] : null, curve: pitcher ? { right: s - 10, left: t % 4 } : null,
      sinker: pitcher ? t : null, stamina: pitcher ? (s < 14 ? 40 + t : 12 + t) : null,
    })
  }
  return players
}
const ratings = { speed: Array.from({ length: 160 }, (_, i) => (i & 15) - 6), arm: Array.from({ length: 160 }, (_, i) => i % 7 - 3), err: Array.from({ length: 160 }, (_, i) => ((i & 15) >= 12 ? 0 : 3 + (i % 9))) }

describe('computeGrades', () => {
  const g = computeGrades(synth(), ratings)
  it('gives hitters batting and fielding grades, pitchers dashes for those', () => {
    expect(g[0].contact.grade).toBe('A') // team 0 slot 0: lowest contact penalty
    expect(g[9 * 16 + 11].contact.grade).toBe('F')
    expect(g[0].power.raw).toBe(700)
    expect(g[12].contact).toBeNull()
    expect(g[12].range).toBeNull()
    expect(g[0].velocity).toBeNull()
  })
  it('pitchers get batting grades from the fixed pitcher values, ranked against the hitters only', () => {
    const fixed = { avg: 0.15, hr: 0, contact: 100, power: 100, speed: 200 }
    const gp = computeGrades(synth(), ratings, { pitcherBatting: fixed })
    expect(gp[12].contact).toEqual({ grade: 'F', raw: 100 }) // worse penalty than any hitter
    expect(gp[12].power).toEqual({ grade: 'F', raw: 100 })
    expect(gp[12].speed).toEqual({ grade: 'A', raw: 200 })
    expect(gp[5 * 16 + 15].speed.grade).toBe('A') // same for every pitcher
    expect([gp[12].range, gp[12].arm, gp[12].error]).toEqual([null, null, null])
    // the hitters' own grades do not change (pitchers are not added to the population)
    expect(gp.slice(0, 12)).toEqual(g.slice(0, 12))
    expect(gp[9 * 16 + 11].speed).toEqual(g[9 * 16 + 11].speed)
  })
  it('curve grade is on the sum, raw shows right/left', () => {
    expect(g[9 * 16 + 15].curve.raw).toBe('5/1')
    expect(g[9 * 16 + 15].velocity.raw).toBe(194)
    expect(g[12].stamina.raw).toBe(40)
    expect(g[12].sinker.raw).toBe(0)
  })
  it('stamina ranks starters among starters and relievers among relievers', () => {
    expect(g[9 * 16 + 12].stamina.grade).toBe('A') // best starter
    expect(g[9 * 16 + 14].stamina.grade).toBe('A') // best reliever, though far below any starter
    expect(g[0 * 16 + 14].stamina.grade).toBe('F')
  })
  it('stamina can be ranked over all pitchers', () => {
    const all = computeGrades(synth(), ratings, { staminaGroups: 'all' })
    expect(all[9 * 16 + 14].stamina.grade).not.toBe('A')
  })
  it('a hitter with error byte 0 has no fielding grades', () => {
    const r = { ...ratings, err: ratings.err.map((e, i) => (i === 5 ? 0 : e)) }
    const x = computeGrades(synth(), r)[5]
    expect([x.range, x.arm, x.error]).toEqual([null, null, null])
    expect(x.contact).not.toBeNull()
  })
  it('error: lower drop chance is better', () => {
    const errs = g.filter((x, i) => (i & 15) < 12).map((x) => x.error)
    const best = errs.reduce((a, b) => (b.raw < a.raw ? b : a))
    expect(best.grade).toBe('A')
    expect(best.raw).toBe(3)
  })
})
