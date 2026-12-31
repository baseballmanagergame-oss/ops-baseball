import { describe, it, expect } from 'vitest'
import { RAM, PLAYING_MODE } from '../../src/ratings/rbi-layout.js'
import { readGameState, staminaStart } from '../../src/ratings/game-state.js'

// A synthetic mid-game RAM image: team slot 3 (team A) bats against team slot 7 (team B).
function ram({ phase = 7, side = 0, timeout = 0, mode = PLAYING_MODE } = {}) {
  const m = new Uint8Array(0x800)
  m[RAM.mode] = mode
  m[RAM.phase] = phase
  m[RAM.battingSide] = side
  m[RAM.teams[0]] = 3; m[RAM.teams[1]] = 7
  m[RAM.battingSpot[0]] = 4; m[RAM.battingSpot[1]] = 2
  m[RAM.batterRecord[0]] = 3; m[RAM.batterRecord[1]] = 1
  m[RAM.pitcherRecord[0]] = 12; m[RAM.pitcherRecord[1]] = 14
  m[RAM.stamina[0]] = 30; m[RAM.stamina[1]] = 9
  m[RAM.timeout] = timeout
  m[RAM.gameMode] = 0
  m[RAM.controller[0]] = 0; m[RAM.controller[1]] = 0x80
  m[RAM.cpuLevel] = 1
  m[RAM.lineup[1] + 13] = 0xff
  return m
}
const players = Array.from({ length: 160 }, (_, i) => ({ team: i >> 4, slot: i & 15, stamina: (i & 15) >= 12 ? 40 + (i & 15) : null }))

describe('readGameState', () => {
  it('runners: speed value on each occupied base (null when empty), and both lineups', () => {
    const m = ram()
    m[RAM.bases[0]] = 1; m[RAM.runnerSpeed[0]] = 0x88
    m[RAM.bases[2]] = 1; m[RAM.runnerSpeed[2]] = 0x7a
    m[RAM.runnerSpeed[1]] = 0x90 // stale speed on an empty base: ignored
    const s = readGameState(m, { players })
    expect(s.runners).toEqual([0x88, null, 0x7a])
    expect(s.lineups[1][13]).toBe(0xff)
    expect(s.lineups[0]).toHaveLength(16)
  })
  it('inning and which sides are human', () => {
    const m = ram(); m[RAM.inning] = 7
    expect(readGameState(m, { players })).toMatchObject({ inning: 7, humanSides: [true, false] })
    m[RAM.controller[1]] = 0
    expect(readGameState(m, { players }).humanSides).toEqual([true, true]) // 2P
    m[RAM.controller[0]] = 1; m[RAM.controller[1]] = 1
    expect(readGameState(m, { players }).humanSides).toEqual([false, false]) // WATCH
    expect(readGameState(m, { players, layout: { ...RAM, inning: null } }).inning).toBeNull()
  })
  it('decodes batter, pitcher and teams while team A bats', () => {
    const s = readGameState(ram(), { players })
    expect(s).toMatchObject({ phase: 'atbat', batting: 0, battingSpot: 4, teams: [3, 7], humanTeam: 0, pitchInFlight: false })
    expect(s.batter).toEqual({ team: 3, slot: 3 })
    expect(s.pitcher).toEqual({ team: 7, slot: 14 })
    expect(s.stamina).toBe(9)
    expect(s.staminaStart).toBe(40 + 14 + 8) // team B in 1P: ROM value + cpuLevel x 8
    expect([...s.used[1]]).toEqual([13])
    expect(s.used[0].size).toBe(0)
  })

  it('uses the other side when team B bats', () => {
    const s = readGameState(ram({ side: 0x10 }), { players })
    expect(s.batting).toBe(1)
    expect(s.batter).toEqual({ team: 7, slot: 1 })
    expect(s.battingSpot).toBe(2)
    expect(s.pitcher).toEqual({ team: 3, slot: 12 })
    expect(s.stamina).toBe(30)
    expect(s.staminaStart).toBe(52) // team A: ROM value only
  })

  it('maps phases', () => {
    const ph = (o) => readGameState(ram(o), { players }).phase
    expect(ph({ phase: 7 })).toBe('atbat')
    expect(ph({ phase: 8 })).toBe('atbat')
    expect(ph({ phase: 12 })).toBe('atbat')
    expect(ph({ phase: 9 })).toBe('atbat')
    expect(ph({ phase: 10 })).toBe('play')
    expect(ph({ phase: 15 })).toBe('play')
    expect(ph({ phase: 5 })).toBe('other') // spot advances before the batter copy is refreshed
    expect(ph({ phase: 6 })).toBe('other')
    expect(ph({ phase: 3 })).toBe('other')
    expect(ph({ phase: 7, mode: 14 })).toBe('other')
    expect(ph({ phase: 7, timeout: 1 })).toBe('timeout')
    // substitution menu (phases 16 / 17): inside a timeout it is the timeout; without one, the game requires a
    // substitute (a new pitcher after the pitcher was pinch-hit for)
    expect(ph({ phase: 16, timeout: 1 })).toBe('timeout')
    expect(ph({ phase: 17, timeout: 1 })).toBe('timeout')
    expect(ph({ phase: 16 })).toBe('substitution')
    expect(ph({ phase: 17 })).toBe('substitution')
    expect(ph({ phase: 17, mode: 14 })).toBe('other')
    expect(readGameState(ram({ phase: 8 }), { players }).pitchInFlight).toBe(true)
  })

  it('humanTeam is null when both or neither side is human', () => {
    const both = ram(); both[RAM.controller[1]] = 0
    expect(readGameState(both, { players }).humanTeam).toBeNull()
    const none = ram(); none[RAM.controller[0]] = 1; none[RAM.controller[1]] = 1
    expect(readGameState(none, { players }).humanTeam).toBeNull()
    const b = ram(); b[RAM.controller[0]] = 1; b[RAM.controller[1]] = 0
    expect(readGameState(b, { players }).humanTeam).toBe(1)
  })

  it('gives null for fields whose address is unknown, and staminaStart null without players', () => {
    const s = readGameState(ram(), { players, layout: { ...RAM, stamina: null, timeout: null } })
    expect(s.stamina).toBeNull()
    expect(s.phase).toBe('atbat')
    expect(readGameState(ram()).staminaStart).toBeNull()
  })
})

describe('slot bounds', () => {
  it('gives null for a slot outside 0-15', () => {
    const m = ram(); m[RAM.batterRecord[0]] = 0x24; m[RAM.pitcherRecord[1]] = 200
    const s = readGameState(m, { players })
    expect(s.batter).toEqual({ team: 3, slot: null })
    expect(s.pitcher).toEqual({ team: 7, slot: null })
    expect(s.staminaStart).toBeNull()
  })
  it('gives null for a team outside 0-9', () => {
    const m = ram(); m[RAM.teams[1]] = 0x7f
    expect(readGameState(m, { players }).pitcher).toEqual({ team: null, slot: 14 })
  })
})

describe('staminaStart', () => {
  it('adds cpuLevel x 8 only for team B in a 1P game', () => {
    expect(staminaStart({ romStamina: 44, side: 1, gameMode: 0, cpuLevel: 1 })).toBe(52)
    expect(staminaStart({ romStamina: 44, side: 1, gameMode: 0, cpuLevel: 3 })).toBe(68)
    expect(staminaStart({ romStamina: 44, side: 0, gameMode: 0, cpuLevel: 1 })).toBe(44)
    expect(staminaStart({ romStamina: 44, side: 1, gameMode: 2, cpuLevel: 1 })).toBe(44)
    expect(staminaStart({ romStamina: null, side: 1, gameMode: 0, cpuLevel: 1 })).toBeNull()
  })
  it('wraps at 8 bits like the game', () => {
    expect(staminaStart({ romStamina: 250, side: 1, gameMode: 0, cpuLevel: 2 })).toBe(10)
  })
})
