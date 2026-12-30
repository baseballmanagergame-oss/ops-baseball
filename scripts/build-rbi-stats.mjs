// Builds data/rbi-stats.json: each R.B.I. roster slot's real season stats from BaseballSim, matched through
// data/rbi-roster-map.json. Runs locally only (CI can't see BaseballSim):
//   npm run stats            (node scripts/build-rbi-stats.mjs [teamsDir])
//
// Output: { teams: [10], players: [160] }. teams: each R.B.I. team slot's season key ("1986_CAL"), for the roster
// screen's title. players: index team slot x 16 + roster slot. Each entry is null (no match) or
//   hitters (slots 0-11):  { avg, hr, rbi, ops, sb, cs, pos }   cs null when the season did not record it;
//                          pos = BaseballSim's position for him (for the out-of-position mark)
//   pitchers (slots 12-15): { w, l, sv, era, k, whip, role }    role SP (slots 12-13) or RP (14-15);
//                          k = round(K/9 x IP / 9), IP's .1/.2 meaning thirds;
//                          bat = { avg, hr, rbi, ops, sb, cs } his own batting line, only when the season has it
// No names: only our own numbers.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseCsv } from './build-teams.mjs'

const num = (v) => (v === '' || v == null || !Number.isFinite(+v) ? null : +v)
const r3 = (v) => Math.round(v * 1000) / 1000

export function hitterStats(row) {
  const obp = num(row.OBP), slg = num(row.SLG)
  return {
    avg: num(row.BA),
    hr: num(row.HR),
    rbi: num(row.RBI),
    ops: obp == null || slg == null ? null : r3(obp + slg),
    sb: num(row.SB),
    cs: num(row.CS),
    pos: row.Pos || null,
  }
}

export function ipToInnings(ip) {
  const [whole, frac = '0'] = String(ip).split('.')
  return +whole + +frac / 3
}

export function pitcherStats(row, role) {
  const k9 = num(row['K/9']), ip = num(row.IP)
  return {
    w: num(row.W),
    l: num(row.L),
    sv: num(row.SV),
    era: num(row.ERA),
    k: k9 == null || ip == null ? null : Math.round((k9 * ipToInnings(row.IP)) / 9),
    whip: num(row.WHIP),
    role,
  }
}

export function buildStats(map, load) {
  const players = []
  for (const t of map.teams) {
    t.players.forEach((p, s) => {
      if (!p?.id) { players.push(null); return }
      if (s < 12) {
        const row = load(p.season, 'batting.csv').find((r) => r.BrID === p.id)
        players.push(row ? hitterStats(row) : null)
      } else {
        const row = load(p.season, 'pitching.csv').find((r) => r.BrID === p.id)
        const stats = row ? pitcherStats(row, s < 14 ? 'SP' : 'RP') : null
        // His own batting line, when the season's batting file has him (mostly NL starters).
        const batRow = load(p.season, 'batting.csv').find((r) => r.BrID === p.id)
        if (stats && batRow) { const { pos, ...bat } = hitterStats(batRow); stats.bat = bat }
        players.push(stats)
      }
    })
  }
  return { teams: map.teams.map((t) => t.season), players }
}

function main() {
  const teamsDir = process.argv[2] || 'C:/Users/matty/BaseballSim/data/teams'
  if (!existsSync(teamsDir)) { console.error(`BaseballSim teams not found at ${teamsDir}.`); process.exit(1) }
  const map = JSON.parse(readFileSync('data/rbi-roster-map.json', 'utf8'))
  const cache = new Map()
  const load = (season, file) => {
    const key = `${season}/${file}`
    if (!cache.has(key)) cache.set(key, parseCsv(readFileSync(join(teamsDir, season, file), 'utf8')))
    return cache.get(key)
  }
  const { teams, players } = buildStats(map, load)
  const missing = players.map((p, i) => (p ? null : `${i >> 4}:${i & 15}`)).filter(Boolean)
  console.log(`matched ${160 - missing.length} of 160${missing.length ? `; unmatched ${missing.join(', ')}` : ''}`)
  writeFileSync('data/rbi-stats.json', `{ "teams": ${JSON.stringify(teams)},\n "players": [\n${players.map((p) => '  ' + JSON.stringify(p)).join(',\n')}\n] }\n`)
  console.log('wrote data/rbi-stats.json')
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main()
