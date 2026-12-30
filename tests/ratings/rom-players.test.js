import { describe, it, expect } from 'vitest'
import { makeTestRom } from '../fixtures/make-test-rom.js'
import { PLAYER_TABLE, RECORD_SIZE, FIELDS, PITCHER_BATTING, LDA_IMMEDIATE } from '../../src/ratings/rbi-layout.js'
import { readPlayers, readField, readPitcherBatting } from '../../src/ratings/rom-players.js'

const rom = () => makeTestRom({ prgBanks: 4, chrBanks: 4, mapper: 4, fill: 0 })
const recAt = (team, slot) => PLAYER_TABLE + (team * 16 + slot) * RECORD_SIZE

describe('readPlayers', () => {
  it('returns 160 records with roles by slot', () => {
    const ps = readPlayers(rom())
    expect(ps).toHaveLength(160)
    expect(ps[2 * 16 + 3]).toMatchObject({ team: 2, slot: 3, role: 'hitter' })
    expect(ps[9].role).toBe('bench')
    expect(ps[12].role).toBe('pitcher')
    expect(ps[159]).toMatchObject({ team: 9, slot: 15, role: 'pitcher' })
  })

  it('reads hitter values (contact, 16-bit little-endian power, avg, hr, speed, bats)', () => {
    const r = rom()
    const at = recAt(2, 3)
    r[at + FIELDS.contact.at] = 9
    r[at + FIELDS.power.at] = 0x34; r[at + FIELDS.power.at + 1] = 0x12
    r[at + FIELDS.avg.at] = 140
    r[at + FIELDS.hr.at] = 22
    r[at + FIELDS.speed.at] = 0x80
    r[at + FIELDS.bats.at] = 1
    const p = readPlayers(r).find((q) => q.team === 2 && q.slot === 3)
    expect(p).toMatchObject({ contact: 9, power: 0x1234, avg: 0.29, hr: 22, speed: 0x80, bats: 'L' })
    expect(p.era).toBeNull()
    expect(p.speeds).toBeNull()
    expect(p.throws).toBeNull()
  })

  it('reads pitcher values (hand bit, sinker nibble, ERA, speeds, curve nibbles, stamina)', () => {
    const r = rom()
    const at = recAt(5, 14)
    r[at + 7] = 0x71 // sinker 7, left-handed
    r[at + FIELDS.era.at] = 190
    r[at + FIELDS.slowSpeed.at] = 130
    r[at + FIELDS.normalSpeed.at] = 160
    r[at + FIELDS.fastSpeed.at] = 200
    r[at + 12] = 0x93 // right 9, left 3
    r[at + FIELDS.stamina.at] = 15
    const p = readPlayers(r)[5 * 16 + 14]
    expect(p).toMatchObject({ role: 'pitcher', throws: 'L', sinker: 7, era: 2.9, speeds: [130, 160, 200], curve: { right: 9, left: 3 }, stamina: 15 })
    expect(p.contact).toBeNull()
    expect(p.power).toBeNull()
    expect(p.bats).toBeNull()
  })

  it('decodes names with the letter rule and trims padding', () => {
    const r = rom()
    const at = recAt(0, 0) + FIELDS.name.at
    // "Ab. 9" then a space: capital A, small b, full stop, space, digit 9, space
    r.set([0x0a, 0x29, 0x25, 0x24, 0x09, 0x24], at)
    expect(readPlayers(r)[0].name).toBe('Ab. 9')
  })

  it('readField applies size, mask and shift', () => {
    const rec = new Uint8Array(16); rec[7] = 0xa3; rec[11] = 0x01; rec[12] = 0x02
    expect(readField(rec, FIELDS.sinker)).toBe(0xa)
    expect(readField(rec, FIELDS.throws)).toBe(1)
    expect(readField(rec, FIELDS.power)).toBe(0x0201)
  })
})

describe('readPitcherBatting', () => {
  // Synthetic: each fixed value is the operand of an LDA-immediate in the code; our own test numbers.
  function withFixed(r, { avg = 3, hr = 1, contact = 0x33, power = 0x0123, speed = 0x44 } = {}) {
    const put = (off, v) => { r[off - 1] = LDA_IMMEDIATE; r[off] = v }
    put(PITCHER_BATTING.avg, avg); put(PITCHER_BATTING.hr, hr); put(PITCHER_BATTING.contact, contact)
    put(PITCHER_BATTING.power[0], power & 0xff); put(PITCHER_BATTING.power[1], power >> 8); put(PITCHER_BATTING.speed, speed)
    return r
  }
  it('reads the fixed values every pitcher bats with', () => {
    expect(readPitcherBatting(withFixed(rom()))).toEqual({ avg: 0.153, hr: 1, contact: 0x33, power: 0x0123, speed: 0x44 })
  })
  it('gives null when the code there is not what we expect (another ROM)', () => {
    const r = withFixed(rom())
    r[PITCHER_BATTING.speed - 1] = 0xea
    expect(readPitcherBatting(r)).toBeNull()
    expect(readPitcherBatting(new Uint8Array(100))).toBeNull()
  })
})
