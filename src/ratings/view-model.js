import { gradeAgainst } from './grades.js'
// Turns players (from the ROM), our stats and grades into the exact rows the cards and roster screen show.
const DASH = '—'
const POSITIONS = ['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF']

const three = (v) => { const s = v.toFixed(3); return s.startsWith('0.') ? s.slice(1) : s }
export const fmt = {
  avg: (v) => (v == null ? DASH : three(v)),
  era: (v) => (v == null ? DASH : v.toFixed(2)),
  num: (v) => (v == null ? DASH : String(v)),
  sbcs: (sb, cs) => (sb == null ? DASH : cs == null ? String(sb) : `${sb}-${cs}`),
}

// posmap: one team's 8 entries (lineup spot of C, 1B, ... RF). Spot 9 is the pitcher.
export function positionOf(posmap, spot) {
  if (spot === 9) return 'P'
  const i = posmap ? posmap.indexOf(spot) : -1
  return i >= 0 ? POSITIONS[i] : null
}

const gradeCells = (g, list) => list.map(([label, key]) => (g?.[key] ? [label, g[key].grade, g[key].raw] : [label, DASH, null]))
const BAT = [['Contact', 'contact'], ['Power', 'power'], ['Speed', 'speed']]
const FIELD = [['Range', 'range'], ['Arm', 'arm'], ['Error', 'error']]
const PITCH = [['Velocity', 'velocity'], ['Curve', 'curve'], ['Sinker', 'sinker']]

const staminaBar = (now, full) => (now == null || !full ? null : { now, full, fraction: Math.max(0, Math.min(1, now / full)) })
const isReliever = (slot) => slot >= 14
// [label, value] of a pitcher's record: W-L for starters, SV for relievers (role from the R.B.I. slot).
const record = (slot, s) => (isReliever(slot) ? ['SV', fmt.num(s?.sv)] : ['W-L', s == null ? DASH : `${fmt.num(s.w)}-${fmt.num(s.l)}`])

// players / stats / grades are one team's 16 entries (index = roster slot); posmap is that team's 8 entries.
// A pitcher's batting stats are in stats[slot].bat (only when the season data has them).
const battingStats = (slot, stats) => (slot >= 12 ? stats[slot]?.bat ?? null : stats[slot])

export function batterCard({ players, stats, grades, posmap, slot, spot }) {
  const p = players[slot], s = battingStats(slot, stats)
  // Spot 9 is the pitcher's, unless a hitter batted for him: then show the hitter's own position (or PH).
  const own = slot >= 12 ? 'P' : s?.pos ?? 'PH'
  const position = spot === 9 && slot < 12 ? own : positionOf(posmap, spot) ?? (slot < 8 ? positionOf(posmap, slot + 1) : own)
  return {
    name: p.name,
    position,
    side: p.bats ?? null,
    line: [['AVG', fmt.avg(s?.avg)], ['HR', fmt.num(s?.hr)], ['RBI', fmt.num(s?.rbi)], ['OPS', fmt.avg(s?.ops)], ['SB-CS', fmt.sbcs(s?.sb, s?.cs)]],
    grades: gradeCells(grades[slot], BAT),
  }
}

// The catcher: the player holding the catcher's batting spot in this team's live lineup (16 bytes by roster slot,
// spot 1-9 / 0 bench / 0xFF out), so a substitute who took that spot counts. posmap[0] = the catcher's spot.
export function catcherSlot(lineup, posmap) {
  if (!lineup || !posmap) return null
  const i = lineup.indexOf(posmap[0])
  return i >= 0 ? i : null
}

const BASES = ['1B', '2B', '3B']
// Runner vs catcher strip. runners: speed value on first / second / third, or null (the game keeps no runner names).
// hitterSpeeds: every hitter's speed value (the Speed grade's population). catcher: { players, grades, slot } of
// the fielding team, or null. Returns null when nobody is on base.
export function runnerStrip({ runners, hitterSpeeds, catcher, pitcherHand = null }) {
  const on = (runners ?? []).map((v, i) => [v, i]).filter(([v]) => v != null)
  if (!on.length) return null
  const speedCell = (v) => { const g = gradeAgainst(v, hitterSpeeds); return ['Speed', g ? g.grade : DASH, v] }
  const c = catcher && catcher.slot != null ? catcher : null
  return {
    runners: on.map(([v, i]) => ({ base: BASES[i], grade: speedCell(v) })),
    catcher: c && { name: c.players[c.slot].name, grade: gradeCells(c.grades[c.slot], [['Arm', 'arm']])[0] },
    pitcherHand,
  }
}

export function pitcherCard({ players, stats, grades, slot, stamina, staminaStart }) {
  const p = players[slot], s = stats[slot]
  return {
    name: p.name,
    side: p.throws ?? null,
    line: [record(slot, s), ['ERA', fmt.era(s?.era)], ['K', fmt.num(s?.k)], ['WHIP', fmt.era(s?.whip)]],
    grades: gradeCells(grades[slot], PITCH),
    stamina: staminaBar(stamina, staminaStart),
  }
}

const recordText = (slot, s) => { const [label, v] = record(slot, s); return label === 'SV' ? `SV ${v}` : v }

// tab: 'batting' | 'fielding' | 'pitching'. used: Set of slots taken out; current: { batter, pitcher } slots.
// oop: that team's 16 flags from data/rbi-ratings.json (fielding values are the out-of-position penalty).
// lineupPitcher: this team's pitcher in the game (bats in spot 9); the batting tab lists him after the 8 starters.
export function rosterRows({ players, stats, grades, posmap, oop = null, tab, used = null, current = {}, stamina = null, staminaStart = null, lineupPitcher = 12 }) {
  // tag: 'AT BAT' on the batter's row, 'PITCHING' on the pitcher in the game, wherever his row is listed. None on
  // a player already taken out (the relief screen still names the pitcher who was pinch-hit for).
  const tagOf = (slot) => (used?.has(slot) ? null : current.batter === slot ? 'AT BAT' : current.pitcher === slot ? 'PITCHING' : null)
  const base = (slot) => {
    const tag = tagOf(slot)
    return { slot, name: players[slot].name, used: used?.has(slot) ?? false, tag, current: tag != null }
  }
  const fieldPos = (slot) => (slot < 8 ? positionOf(posmap, slot + 1) : stats[slot]?.pos ?? null)
  if (tab === 'batting') {
    const lp = lineupPitcher >= 12 && lineupPitcher < 16 ? lineupPitcher : 12
    const order = [0, 1, 2, 3, 4, 5, 6, 7, lp, 8, 9, 10, 11, ...[12, 13, 14, 15].filter((x) => x !== lp)]
    return order.map((slot) => {
      const s = battingStats(slot, stats)
      return { ...base(slot), position: slot >= 12 ? 'P' : fieldPos(slot), side: players[slot].bats ?? null, avg: fmt.avg(s?.avg), hr: fmt.num(s?.hr), rbi: fmt.num(s?.rbi), ops: fmt.avg(s?.ops), sbcs: fmt.sbcs(s?.sb, s?.cs), grades: gradeCells(grades[slot], BAT) }
    })
  }
  if (tab === 'fielding') {
    return [...Array(12).keys()].map((slot) => {
      return { ...base(slot), position: fieldPos(slot), outOfPosition: !!oop?.[slot], grades: gradeCells(grades[slot], FIELD) }
    })
  }
  return [12, 13, 14, 15].map((slot) => {
    const s = stats[slot]
    const live = current.pitcher === slot
    return { ...base(slot), role: slot < 14 ? 'SP' : 'RP', side: players[slot].throws ?? null, record: recordText(slot, s), era: fmt.era(s?.era), k: fmt.num(s?.k), whip: fmt.era(s?.whip), grades: gradeCells(grades[slot], [...PITCH, ['Stamina', 'stamina']]), stamina: live ? staminaBar(stamina, staminaStart) : null }
  })
}
