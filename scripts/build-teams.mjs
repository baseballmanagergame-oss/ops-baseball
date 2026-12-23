// Converts BaseballSim team folders into compact game files. Runs locally only (CI can't see the source):
//   node scripts/build-teams.mjs [sourceDir] [outDir]
// Default source: C:/Users/matty/BaseballSim/data/teams   Default out: public/teams
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { leagueAverages, toHitter, toPitcher, usesDH, hex } from '../src/game/ratings.js'

export function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '')
  const rows = []; let row = [], field = '', q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++ } else q = false } else field += c
    } else if (c === '"') q = true
    else if (c === ',') { row.push(field); field = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field); rows.push(row); row = []; field = ''
    } else field += c
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row) }
  const [head, ...body] = rows.filter((r) => !(r.length === 1 && r[0] === ''))
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])))
}

const isPitcherRow = (r) => r.Pos === 'SP' || r.Pos === 'RP' || r.Pos === 'CL'

export function buildTeams(src, out, { log = console.log, gbFile = 'data/groundball.json' } = {}) {
  const gb = gbFile && existsSync(gbFile) ? JSON.parse(readFileSync(gbFile, 'utf8')) : null
  const teams = []
  for (const id of readdirSync(src)) {
    const dir = join(src, id)
    if (!/^\d{4}_[A-Z0-9]+$/.test(id) || !statSync(dir).isDirectory()) continue
    if (!['meta.json', 'batting.csv', 'pitching.csv'].every((f) => existsSync(join(dir, f)))) { log(`skip ${id}: missing files`); continue }
    const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'))
    if (meta.playable === false) continue
    teams.push({ id, meta, bat: parseCsv(readFileSync(join(dir, 'batting.csv'), 'utf8')), pit: parseCsv(readFileSync(join(dir, 'pitching.csv'), 'utf8')) })
  }
  const groups = new Map()
  for (const t of teams) {
    const k = `${t.meta.year}|${t.meta.league}`
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(t)
  }
  const lgAvg = new Map()
  for (const [k, list] of groups) lgAvg.set(k, leagueAverages(list.flatMap((t) => t.bat.filter((r) => !isPitcherRow(r))), list.flatMap((t) => t.pit)))

  mkdirSync(out, { recursive: true })
  const index = []
  let skipped = 0
  for (const t of teams) {
    const m = t.meta, lg = lgAvg.get(`${m.year}|${m.league}`)
    const hitterRows = t.bat.filter((r) => !isPitcherRow(r))
    const hitters = hitterRows.map((r) => toHitter(r, lg))
    // Real ground-ball share from Retrosheet play-by-play (scripts/build-groundball.py) replaces the CSV's GB%,
    // which BaseballSim estimates from K/9. Too few balls in play, or no play-by-play: neutral (league share).
    const gbYear = gb?.[m.year]
    const plg = gbYear ? { ...lg, gb: gbYear.lg } : lg
    const pitchers = t.pit.map((r) => {
      const c = gbYear?.p[r.BrID], n = c ? c[0] + c[1] : 0
      return toPitcher({ ...r, 'GB%': n >= 40 ? c[0] / n : gbYear ? gbYear.lg : r['GB%'] }, plg)
    })
    // Real files can list several players per order_slot (platoons); the first row seen for a slot is the regular.
    const bySlot = new Map()
    for (const r of t.bat) {
      const s = +r.order_slot
      if (s >= 1 && s <= 9 && !bySlot.has(s)) bySlot.set(s, r)
    }
    const dh = usesDH(m.year, m.league)
    // Fill any slot the file leaves empty (no slot data, or no pitcher rows): the pitcher bats 9th without a DH,
    // otherwise the most-used unused hitters (preferring positions not yet covered) take the open slots.
    const used = new Set([...bySlot.values()].filter((r) => !isPitcherRow(r)))
    const covered = new Set([...used].map((r) => r.Pos))
    const spare = hitterRows.filter((r) => !used.has(r) && r.Pos !== 'DH').sort((x, y) => +y.PA - +x.PA)
    const dhSpare = hitterRows.filter((r) => !used.has(r) && r.Pos === 'DH').sort((x, y) => +y.PA - +x.PA)
    const lineup = []
    for (let slot = 1; slot <= 9; slot++) {
      let r = bySlot.get(slot)
      if (!r) {
        if (slot === 9 && !dh) { lineup.push({ pitcher: true }); continue }
        const i = spare.findIndex((x) => !covered.has(x.Pos))
        r = i >= 0 ? spare.splice(i, 1)[0] : spare.length ? spare.shift() : dhSpare.shift()
        if (!r) break
        used.add(r); covered.add(r.Pos)
      }
      lineup.push(isPitcherRow(r) ? { pitcher: true } : { hitter: hitterRows.indexOf(r) })
    }
    if (lineup.length !== 9 || hitters.length < 8 || pitchers.length < 1) { skipped++; log(`skip ${t.id}: incomplete roster`); continue }
    const name = String(m.name).replace(/^\d{4}\s+/, '')
    const colors = { primary: hex(m.color_primary ?? [40, 40, 40]), secondary: hex(m.color_secondary ?? [255, 255, 255]) }
    writeFileSync(join(out, `${t.id}.json`), JSON.stringify({ id: t.id, year: m.year, name, abbr: m.abbreviation, league: m.league, w: m.w, l: m.l, colors, dh, lineup, hitters, pitchers }))
    index.push({ id: t.id, year: m.year, name, abbr: m.abbreviation, league: m.league, w: m.w, l: m.l, colors, dh })
  }
  index.sort((a, b) => a.year - b.year || a.name.localeCompare(b.name))
  writeFileSync(join(out, 'index.json'), JSON.stringify(index))
  log(`wrote ${index.length} teams (${skipped} skipped)`)
  return index
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  buildTeams(process.argv[2] ?? 'C:/Users/matty/BaseballSim/data/teams', process.argv[3] ?? 'public/teams')
}
