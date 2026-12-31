// Decodes a snapshot of NES RAM ($0000-$07FF) into what the cards need. Pure; addresses from rbi-layout.js.
// Side 0 = team A (`$0116`, bats first), side 1 = team B (`$0117`). Teams are R.B.I. team slots 0-9.
import { RAM, PLAYING_MODE, TAKEN_OUT, PHASES, TEAMS, PLAYERS_PER_TEAM } from './rbi-layout.js'

const AT_BAT = new Set(PHASES.atbat)
const IN_PLAY = new Set(PHASES.play)
const SUBSTITUTION = new Set(PHASES.substitution)
const slotOk = (v) => (v != null && v >= 0 && v < PLAYERS_PER_TEAM ? v : null)
const teamOk = (v) => (v != null && v >= 0 && v < TEAMS ? v : null)
const ONE_PLAYER = 0

// Full stamina of a pitcher as the game sets it when he comes in: his ROM value, plus cpuLevel x 8 for team B
// in a 1P game (8-bit add, like the game).
export function staminaStart({ romStamina, side, gameMode, cpuLevel }) {
  if (romStamina == null) return null
  const bonus = side === 1 && gameMode === ONE_PLAYER && cpuLevel != null ? (cpuLevel * 8) & 0xff : 0
  return (romStamina + bonus) & 0xff
}

export function readGameState(ram, { players = null, layout = RAM } = {}) {
  const at = (addr, off = 0) => (addr == null ? null : ram[addr + off])
  const pair = (name, off = 0) => (layout[name] == null ? [null, null] : layout[name].map((a) => at(a, off)))

  const side = at(layout.battingSide)
  const batting = side == null ? null : side ? 1 : 0
  const fielding = batting == null ? null : 1 - batting
  const teams = pair('teams').map(teamOk)
  const mode = at(layout.mode)
  const raw = at(layout.phase)

  let phase = 'other'
  if (mode === PLAYING_MODE || mode == null) {
    if (at(layout.timeout) === 1) phase = 'timeout'
    else if (SUBSTITUTION.has(raw)) phase = 'substitution' // required substitute, not a timeout
    else if (AT_BAT.has(raw)) phase = 'atbat'
    else if (IN_PLAY.has(raw)) phase = 'play'
  }

  const batterSlots = pair('batterRecord').map(slotOk)
  const pitcherSlots = pair('pitcherRecord').map(slotOk)
  const staminas = pair('stamina')
  const spots = pair('battingSpot')
  const pitcher = fielding == null ? null : { team: teams[fielding], slot: pitcherSlots[fielding] }

  let start = null
  if (players && pitcher && pitcher.team != null && pitcher.slot != null) {
    const p = players[pitcher.team * PLAYERS_PER_TEAM + pitcher.slot]
    start = staminaStart({ romStamina: p?.stamina ?? null, side: fielding, gameMode: at(layout.gameMode), cpuLevel: at(layout.cpuLevel) })
  }

  const used = layout.used == null ? null : layout.used.map((base) => {
    const s = new Set()
    for (let slot = 0; slot < PLAYERS_PER_TEAM; slot++) if (ram[base + slot] === TAKEN_OUT) s.add(slot)
    return s
  })

  const runners = layout.bases == null ? [null, null, null]
    : layout.bases.map((a, i) => (at(a) ? at(layout.runnerSpeed[i]) : null))
  const lineups = layout.lineup == null ? [null, null] : layout.lineup.map((base) => Array.from(ram.slice(base, base + PLAYERS_PER_TEAM)))

  const types = pair('controller')
  const humans = types.map((t) => t === 0)
  const humanTeam = types.includes(null) || humans[0] === humans[1] ? null : humans[0] ? 0 : 1

  return {
    phase,
    inning: at(layout.inning) ?? null,
    humanSides: types.map((t) => t === 0),
    rawPhase: raw,
    pitchInFlight: raw === PHASES.pitchInFlight,
    batting,
    teams,
    battingSpot: batting == null ? null : spots[batting],
    batter: batting == null ? null : { team: teams[batting], slot: batterSlots[batting] },
    pitcher,
    pitchers: [0, 1].map((s) => ({ team: teams[s], slot: pitcherSlots[s] })),
    stamina: fielding == null ? null : staminas[fielding],
    staminaStart: start,
    used,
    runners,
    lineups,
    humanTeam,
  }
}
