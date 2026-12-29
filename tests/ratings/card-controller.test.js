import { describe, it, expect } from 'vitest'
import { createCardController } from '../../src/ratings/card-controller.js'

const st = (o = {}) => ({ phase: 'atbat', pitchInFlight: false, batting: 0, battingSpot: 1, batter: { team: 0, slot: 0 }, pitcher: { team: 1, slot: 12 }, ...o })
const nextBatter = (o = {}) => st({ battingSpot: 2, batter: { team: 0, slot: 1 }, ...o })

describe('card controller', () => {
  it('shows on a new batter, with batter and pitcher', () => {
    const c = createCardController()
    const r = c.update(st(), 0)
    expect(r).toEqual({ show: true, mode: 'atbat', batter: { team: 0, slot: 0 }, pitcher: { team: 1, slot: 12 } })
  })
  it('a first pitch within 3 s keeps the card until 3 s, then it stays hidden for the at-bat', () => {
    const c = createCardController()
    c.update(st(), 0)
    expect(c.update(st({ pitchInFlight: true }), 1000).show).toBe(true)
    expect(c.update(st(), 2999).show).toBe(true)
    expect(c.update(st(), 3000).show).toBe(false)
    expect(c.update(st(), 4000).show).toBe(false)
  })
  it('a first pitch after 3 s hides at once', () => {
    const c = createCardController()
    c.update(st(), 0)
    expect(c.update(st(), 3500).show).toBe(true)
    expect(c.update(st({ pitchInFlight: true }), 3600).show).toBe(false)
  })
  it('the minimum time can be changed', () => {
    const c = createCardController({ minShowMs: 0 })
    c.update(st(), 0)
    expect(c.update(st({ pitchInFlight: true }), 100).show).toBe(false)
  })
  it('leaving the at-bat (ball in play, other screens) hides at once and for good, even before 3 s', () => {
    const c = createCardController()
    c.update(st(), 0)
    c.update(st({ pitchInFlight: true }), 500)
    expect(c.update(st({ phase: 'play' }), 800).show).toBe(false)
    expect(c.update(st(), 1200).show).toBe(false)
  })
  it('hides after 5 s with no pitch', () => {
    const c = createCardController()
    c.update(st(), 0)
    expect(c.update(st(), 4999).show).toBe(true)
    expect(c.update(st(), 5000).show).toBe(false)
  })
  it('shows again for the next batter', () => {
    const c = createCardController()
    c.update(st(), 0)
    c.update(st({ pitchInFlight: true }), 1000)
    c.update(st(), 3000)
    expect(c.update(nextBatter(), 2000).show).toBe(true)
  })
  it('timeout shows and stays, resume hides, same batter does not re-show', () => {
    const c = createCardController()
    c.update(st(), 0)
    c.update(st({ pitchInFlight: true }), 1000)
    c.update(st(), 3000)
    expect(c.update(st({ phase: 'timeout' }), 2000)).toMatchObject({ show: true, mode: 'timeout' })
    expect(c.update(st({ phase: 'timeout' }), 62000).show).toBe(true)
    expect(c.update(st(), 63000)).toMatchObject({ show: false, mode: null })
  })
  it('a pinch hitter chosen during the timeout is a new batter', () => {
    const c = createCardController()
    c.update(st(), 0)
    c.update(st({ pitchInFlight: true }), 1000)
    c.update(st({ phase: 'timeout' }), 2000)
    expect(c.update(st({ batter: { team: 0, slot: 8 } }), 3000).show).toBe(true)
  })
  it('hidden while the ball is in play and on other screens', () => {
    const c = createCardController()
    c.update(st(), 0)
    expect(c.update(st({ phase: 'play' }), 100).show).toBe(false)
    expect(c.update(st({ phase: 'other' }), 200).show).toBe(false)
  })
  it('a side change with the same spot and slot still counts as a new batter', () => {
    const c = createCardController()
    c.update(st(), 0)
    c.update(st({ phase: 'other' }), 1000)
    expect(c.update(st({ batting: 1, batter: { team: 1, slot: 0 } }), 2000).show).toBe(true)
  })
  it('fades by time only when the pitch signal is unknown', () => {
    const c = createCardController({ fadeMs: 3000 })
    c.update(st({ pitchInFlight: null }), 0)
    expect(c.update(st({ pitchInFlight: null }), 2999).show).toBe(true)
    expect(c.update(st({ pitchInFlight: null }), 3000).show).toBe(false)
  })
  it('without spot or side, shows on a batter change', () => {
    const c = createCardController()
    c.update(st({ batting: null, battingSpot: null }), 0)
    c.update(st({ batting: null, battingSpot: null, pitchInFlight: true }), 100)
    expect(c.update(st({ batting: null, battingSpot: null, batter: { team: 0, slot: 5 } }), 200).show).toBe(true)
  })
})
