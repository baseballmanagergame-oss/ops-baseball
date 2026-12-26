// Works out which BaseballSim player-season fills each of the 160 R.B.I. roster slots (10 teams x 16 players) and
// which lineup spot plays each fielding position. Runs locally only: it needs the owner's ROM and BaseballSim.
//   node scripts/match-rbi-rosters.mjs [romPath] [teamsDir]
// Writes data/rbi-roster-map.json with BaseballSim IDs and season keys only: no names, no ROM bytes.
//
// Method (docs/rbi-fielding-notes.md, "Ratings fix design", section 4): each roster name in the ROM is a short
// abbreviation, sometimes with a first-name part in front ("J." or a capitalised prefix). A BaseballSim player
// matches when the surname part starts with the same letter as his surname and its letters appear in order in it
// (and the first-name part, if any, likewise in his first name). Candidates come from the team's franchise in
// 1986 and 1987 (or the whole league in 1987 for the two all-star teams); the season that explains most of the
// roster is chosen, and a player missing from that season is taken from the other one.
import { readFileSync, readdirSync, writeFileSync, existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseCsv } from './build-teams.mjs'

const ROM = process.argv[2] || 'roms/MattsHomegrownRom.nes'
const TEAMS = process.argv[3] || 'C:/Users/matty/BaseballSim/data/teams'
const OUT = 'data/rbi-roster-map.json'

// Team slot -> franchise code, or league for the all-star teams (1987 only).
const SLOTS = [
  { fr: 'CAL' }, { fr: 'BOS' }, { fr: 'DET' }, { fr: 'MIN' }, { fr: 'HOU' },
  { fr: 'NYN' }, { fr: 'SLN' }, { fr: 'SFN' }, { lg: 'AL' }, { lg: 'NL' },
]
// Season the notes found for each team slot (section 4); a mismatch is reported, not fatal.
const EXPECTED = ['1986_CAL', '1986_BOS', '1987_DET', '1987_MIN', '1986_HOU', '1986_NYN', '1987_SLN', '1987_SFN', '1987_AL', '1987_NL']
// Manual picks: "teamSlot:rosterSlot" -> BrID. Used only where the name rule can't separate candidates.
const OVERRIDES = {
  '9:6': 'galaran01', // the ROM's abbreviation has a letter his surname doesn't, so the subsequence rule misses him
}

export const POSITIONS = ['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF']
const PITCH_POS = new Set(['SP', 'RP', 'CL', 'P'])

// ROM text: digits 0x00-0x09, capitals 0x0A-0x23, space 0x24, '.' 0x25, small letters 0x28-0x41.
function romChar(b) {
  if (b < 0x0a) return String(b)
  if (b < 0x24) return String.fromCharCode(65 + b - 0x0a)
  if (b === 0x24) return ' '
  if (b === 0x25) return '.'
  if (b >= 0x28 && b < 0x42) return String.fromCharCode(97 + b - 0x28)
  return '?'
}
function romNames(rom) {
  const out = []
  for (let t = 0; t < 10; t++) {
    const team = []
    for (let s = 0; s < 16; s++) {
      const o = 16 + (t * 16 + s) * 16 + 1
      team.push([...rom.subarray(o, o + 6)].map(romChar).join('').trim())
    }
    out.push(team)
  }
  return out
}

const letters = (s) => s.normalize('NFD').replace(/[^A-Za-z]/g, '').toLowerCase()
function isSubseq(a, b) { let i = 0; for (const c of b) if (c === a[i]) i++; return i === a.length }
export function splitName(full) {
  const parts = full.normalize('NFD').trim().split(/\s+/).filter((p) => !/^(jr|sr|ii|iii|iv)\.?$/i.test(p))
  return { first: letters(parts[0] || ''), last: letters(parts.slice(1).join('')) }
}
// Does the short ROM name fit this player? Try every split into first-name part + surname part. Returns false, or
// the number of surname letters the abbreviation leaves out (lower = closer; used to rank several candidates).
export function nameFits(abbr, full) {
  const { first, last } = splitName(full)
  if (!last) return false
  let best = false
  const clean = abbr.replace(/[^A-Za-z.]/g, '')
  for (let k = 0; k < clean.length; k++) {
    if (!/[A-Z]/.test(clean[k])) continue
    const pre = letters(clean.slice(0, k)), rest = letters(clean.slice(k))
    if (!rest || rest[0] !== last[0] || !isSubseq(rest, last)) continue
    if (pre && (pre[0] !== first[0] || !isSubseq(pre, first))) continue
    const skip = last.length - rest.length
    if (best === false || skip < best) best = skip
  }
  return best
}

function loadPools() {
  const dirs = []
  for (const id of readdirSync(TEAMS)) {
    if (!/^198[67]_[A-Z0-9]{3}$/.test(id)) continue
    const d = join(TEAMS, id)
    if (!statSync(d).isDirectory() || !existsSync(join(d, 'batting.csv'))) continue
    const meta = JSON.parse(readFileSync(join(d, 'meta.json'), 'utf8'))
    const bat = parseCsv(readFileSync(join(d, 'batting.csv'), 'utf8')).filter((r) => !PITCH_POS.has(r.Pos))
    const pit = parseCsv(readFileSync(join(d, 'pitching.csv'), 'utf8'))
    dirs.push({ id, year: meta.year, league: meta.league, fr: id.slice(5), bat, pit })
  }
  return dirs
}
const weight = (r, pitcher) => pitcher ? (+r.PA_vs_R || 0) + (+r.PA_vs_L || 0) || +r.IP * 4.3 || 0 : +r.PA || 0

export function matchRosters(names, dirs, log = console.log) {
  const teams = [], unmatched = [], ambiguous = []
  for (let t = 0; t < 10; t++) {
    const S = SLOTS[t]
    const pool = dirs.filter((d) => S.fr ? d.fr === S.fr : d.year === 1987 && d.league === S.lg)
    const seasons = S.fr ? [1986, 1987].map((y) => `${y}_${S.fr}`) : [`1987_${S.lg}`]
    const inSeason = (d, key) => S.fr ? d.id === key : true
    // candidates[slot][seasonKey] = [{ id, dir, w }]
    const cands = names[t].map((abbr, s) => {
      const pitcher = s >= 12, by = {}
      for (const key of seasons) {
        const list = []
        for (const d of pool.filter((d) => inSeason(d, key))) {
          for (const r of pitcher ? d.pit : d.bat) {
            const skip = nameFits(abbr, r.Name)
            if (skip !== false) list.push({ id: r.BrID, dir: d.id, w: weight(r, pitcher), skip })
          }
        }
        by[key] = list
      }
      return by
    })
    // Season that explains the whole team: most slots matched. On a tie the season the notes found by reading the
    // rosters wins (Bo: 15 of 16 either year, the R.B.I. roster is the 1986 club), then most playing time.
    const score = (key) => [cands.filter((c) => c[key].length).length, key === EXPECTED[t] ? 1 : 0, cands.reduce((a, c) => a + Math.max(0, ...c[key].map((x) => x.w)), 0)]
    const season = seasons.slice().sort((a, b) => { const x = score(a), y = score(b); return y[0] - x[0] || y[1] - x[1] || y[2] - x[2] })[0]
    if (season !== EXPECTED[t]) log(`note: team ${t} season ${season}, notes say ${EXPECTED[t]}`)
    const players = cands.map((c, s) => {
      const ov = OVERRIDES[`${t}:${s}`]
      let list = c[season].length ? c[season] : seasons.flatMap((k) => c[k])
      if (ov) {
        list = []
        for (const d of pool) for (const r of s >= 12 ? d.pit : d.bat) if (r.BrID === ov) list.push({ id: ov, dir: d.id, w: weight(r, s >= 12) })
        const inSeasonList = list.filter((x) => S.lg || x.dir === season)
        if (inSeasonList.length) list = inSeasonList
      }
      if (!list.length) { unmatched.push(`${t}:${s}`); return null }
      const ids = [...new Set(list.map((x) => x.id))]
      if (ids.length > 1) ambiguous.push(`${t}:${s}`)
      // Several players: the closest name wins (fewest surname letters left out), then most playing time; the same
      // player in two dirs (traded during the season): the dir where he played most.
      const best = list.slice().sort((a, b) => (a.skip ?? 0) - (b.skip ?? 0) || b.w - a.w)[0]
      if (ids.length > 1) log(`  team ${t} slot ${s}: ${ids.length} candidates, took the closest name, then most playing time`)
      return { id: best.id, season: best.dir }
    })
    teams.push({ slot: t, season, players })
  }
  return { teams, unmatched, ambiguous }
}

// Rated at a position: Range and Fielding both present there and not BaseballSim's 35 placeholder.
export function ratedAt(row, pos) {
  const get = (k) => { try { return JSON.parse(row[k] || '{}')[pos] } catch { return undefined } }
  const r = get('Range'), f = get('Fielding')
  return r != null && f != null && r !== 35 && f !== 35
}

// Assign the 8 starters (lineup spots 1-8 = roster slots 0-7) to C..RF, one each, maximising: primary Pos (100),
// else a real rating there (10 + Fielding/100 as tie-break), else nothing (out of position).
export function assignPositions(rows) {
  const fit = rows.map((r) => POSITIONS.map((p) => {
    if (!r) return 0
    if (r.Pos === p && ratedAt(r, p)) return 100
    if (ratedAt(r, p)) return 10 + (JSON.parse(r.Fielding)[p] || 0) / 100
    return 0
  }))
  let best = -1, bestPerm = null
  const perm = [], used = new Array(8).fill(false)
  ;(function go(i, sum) {
    if (i === 8) { if (sum > best) { best = sum; bestPerm = perm.slice() } return }
    for (let p = 0; p < 8; p++) if (!used[p]) { used[p] = true; perm[i] = p; go(i + 1, sum + fit[i][p]); used[p] = false }
  })(0, 0)
  // bestPerm[slot] = position index; posmap[position index] = lineup spot (slot + 1).
  const posmap = new Array(8)
  bestPerm.forEach((p, s) => { posmap[p] = s + 1 })
  return posmap
}

function main() {
  if (!existsSync(ROM)) {
    console.error(`ROM not found at ${ROM}. This script runs only on the owner's machine with the ROM in roms/.`)
    process.exit(1)
  }
  if (!existsSync(TEAMS)) { console.error(`BaseballSim teams not found at ${TEAMS}.`); process.exit(1) }
  const names = romNames(readFileSync(ROM))
  const dirs = loadPools()
  const { teams, unmatched } = matchRosters(names, dirs)
  if (unmatched.length) { console.error(`Unmatched roster slots (team:slot): ${unmatched.join(' ')}`); process.exit(1) }
  const rowOf = (p) => dirs.find((d) => d.id === p.season).bat.find((r) => r.BrID === p.id)
  for (const t of teams) t.posmap = assignPositions(t.players.slice(0, 8).map(rowOf))
  // RBI_DEBUG=1 prints the matches with names to the terminal only (never to a file), for checking by eye.
  if (process.env.RBI_DEBUG) for (const t of teams) {
    console.log(`team ${t.slot} ${t.season}`)
    t.players.forEach((p, s) => {
      const d = dirs.find((x) => x.id === p.season), r = d.bat.find((x) => x.BrID === p.id) || d.pit.find((x) => x.BrID === p.id)
      const pos = s < 8 ? POSITIONS[t.posmap.indexOf(s + 1)] : ''
      console.log(`  ${s} ${names[t.slot][s].padEnd(6)} -> ${r.Name} (${p.season} ${r.Pos}) ${pos}${pos && !ratedAt(r, pos) ? ' OUT OF POSITION' : ''}`)
    })
  }
  const team = (t) => `  { "slot": ${t.slot}, "season": ${JSON.stringify(t.season)}, "posmap": ${JSON.stringify(t.posmap)}, "players": [\n` +
    t.players.map((p) => `    ${JSON.stringify(p)}`).join(',\n') + '\n  ] }'
  writeFileSync(OUT, '{ "teams": [\n' + teams.map(team).join(',\n') + '\n] }\n')
  console.log(`wrote ${OUT}: ${teams.length} teams, overrides used: ${Object.keys(OVERRIDES).length ? Object.keys(OVERRIDES).join(' ') : 'none'}`)
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main()
