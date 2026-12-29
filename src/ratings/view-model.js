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
const record = (s) => (s == null ? DASH : s.role === 'RP' ? `SV ${fmt.num(s.sv)}` : `${fmt.num(s.w)}-${fmt.num(s.l)}`)

// players / stats / grades are one team's 16 entries (index = roster slot); posmap is that team's 8 entries.
export function batterCard({ players, stats, grades, posmap, slot, spot }) {
  const p = players[slot], s = stats[slot]
  const position = positionOf(posmap, spot) ?? (slot < 8 ? positionOf(posmap, slot + 1) : s?.pos ?? null)
  return {
    name: p.name,
    position,
    side: p.bats ?? null,
    line: [['AVG', fmt.avg(s?.avg)], ['HR', fmt.num(s?.hr)], ['RBI', fmt.num(s?.rbi)], ['OPS', fmt.avg(s?.ops)], ['SB-CS', fmt.sbcs(s?.sb, s?.cs)]],
    grades: gradeCells(grades[slot], BAT),
  }
}

export function pitcherCard({ players, stats, grades, slot, stamina, staminaStart }) {
  const p = players[slot], s = stats[slot]
  return {
    name: p.name,
    side: p.throws ?? null,
    line: [[s?.role === 'RP' ? 'SV' : 'W-L', s == null ? DASH : s.role === 'RP' ? fmt.num(s.sv) : `${fmt.num(s.w)}-${fmt.num(s.l)}`], ['ERA', fmt.era(s?.era)], ['K', fmt.num(s?.k)], ['WHIP', fmt.era(s?.whip)]],
    grades: gradeCells(grades[slot], PITCH),
    stamina: staminaBar(stamina, staminaStart),
  }
}

// tab: 'batting' | 'fielding' | 'pitching'. used: Set of slots taken out; current: { batter, pitcher } slots.
export function rosterRows({ players, stats, grades, posmap, tab, used = null, current = {}, stamina = null, staminaStart = null }) {
  const base = (slot) => ({ slot, name: players[slot].name, used: used?.has(slot) ?? false })
  const fieldPos = (slot) => (slot < 8 ? positionOf(posmap, slot + 1) : stats[slot]?.pos ?? null)
  if (tab === 'batting') {
    return [...Array(12).keys()].map((slot) => {
      const s = stats[slot]
      return { ...base(slot), current: current.batter === slot, position: fieldPos(slot), side: players[slot].bats ?? null, avg: fmt.avg(s?.avg), hr: fmt.num(s?.hr), rbi: fmt.num(s?.rbi), ops: fmt.avg(s?.ops), sbcs: fmt.sbcs(s?.sb, s?.cs), grades: gradeCells(grades[slot], BAT) }
    })
  }
  if (tab === 'fielding') {
    return [...Array(12).keys()].map((slot) => {
      const position = fieldPos(slot)
      const rated = stats[slot]?.pos ?? null
      return { ...base(slot), current: false, position, outOfPosition: slot < 8 && rated != null && position != null && rated !== position, grades: gradeCells(grades[slot], FIELD) }
    })
  }
  return [12, 13, 14, 15].map((slot) => {
    const s = stats[slot]
    const live = current.pitcher === slot
    return { ...base(slot), current: live, role: slot < 14 ? 'SP' : 'RP', side: players[slot].throws ?? null, record: record(s), era: fmt.era(s?.era), k: fmt.num(s?.k), whip: fmt.era(s?.whip), grades: gradeCells(grades[slot], [...PITCH, ['Stamina', 'stamina']]), stamina: live ? staminaBar(stamina, staminaStart) : null }
  })
}
