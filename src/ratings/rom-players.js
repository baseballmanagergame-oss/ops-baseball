// Reads R.B.I.'s 160 player records from the owner's ROM bytes at run time (offsets in rbi-layout.js).
// Nothing read here is stored in our files.
import { PITCHER_BATTING, LDA_IMMEDIATE, PLAYER_TABLE, RECORD_SIZE, TEAMS, PLAYERS_PER_TEAM, FIRST_PITCHER_SLOT, FIELDS, decodeLetter } from './rbi-layout.js'

export function readField(rec, f) {
  let v = rec[f.at]
  if (f.size === 2) v |= rec[f.at + 1] << 8
  if (f.mask != null) v = (v & f.mask) >> (f.shift ?? 0)
  return v
}

const roleOf = (slot) => (slot < 8 ? 'hitter' : slot < FIRST_PITCHER_SLOT ? 'bench' : 'pitcher')
const hand = (bit) => (bit ? 'L' : 'R')

export function readPlayers(bytes) {
  const out = []
  for (let team = 0; team < TEAMS; team++) {
    for (let slot = 0; slot < PLAYERS_PER_TEAM; slot++) {
      const at = PLAYER_TABLE + (team * PLAYERS_PER_TEAM + slot) * RECORD_SIZE
      const rec = bytes.subarray(at, at + RECORD_SIZE)
      const role = roleOf(slot)
      const pitcher = role === 'pitcher'
      const f = (name) => readField(rec, FIELDS[name])
      const nameBytes = rec.subarray(FIELDS.name.at, FIELDS.name.at + FIELDS.name.size)
      out.push({
        team,
        slot,
        role,
        name: [...nameBytes].map(decodeLetter).join('').trim(),
        // Hitters. Pitchers have no batting values of their own (the game substitutes fixed ones).
        bats: pitcher ? null : hand(f('bats')),
        avg: pitcher ? null : (150 + f('avg')) / 1000,
        hr: pitcher ? null : f('hr'),
        contact: pitcher ? null : f('contact'), // lower is better
        power: pitcher ? null : f('power'),
        speed: pitcher ? null : f('speed'),
        // Pitchers
        throws: pitcher ? hand(f('throws')) : null,
        era: pitcher ? (100 + f('era')) / 100 : null,
        speeds: pitcher ? [f('slowSpeed'), f('normalSpeed'), f('fastSpeed')] : null,
        curve: pitcher ? { right: f('curveRight'), left: f('curveLeft') } : null,
        sinker: pitcher ? f('sinker') : null,
        stamina: pitcher ? f('stamina') : null,
      })
    }
  }
  return out
}

// The fixed batting values every pitcher bats with (see PITCHER_BATTING), in the same units as readPlayers' hitter
// fields: { avg, hr, contact, power, speed }. null if the code there is not as expected (a different ROM).
export function readPitcherBatting(bytes) {
  const at = PITCHER_BATTING
  const offsets = [at.avg, at.hr, at.contact, ...at.power, at.speed]
  if (offsets.some((o) => o >= bytes.length || bytes[o - 1] !== LDA_IMMEDIATE)) return null
  return {
    avg: (150 + bytes[at.avg]) / 1000,
    hr: bytes[at.hr],
    contact: bytes[at.contact],
    power: bytes[at.power[0]] | (bytes[at.power[1]] << 8),
    speed: bytes[at.speed],
  }
}
