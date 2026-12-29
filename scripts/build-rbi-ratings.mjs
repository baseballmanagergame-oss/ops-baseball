// Builds data/rbi-ratings.json (per-player defensive rating values for the 160 R.B.I. roster slots) from
// data/rbi-roster-map.json and BaseballSim. Runs locally only (CI can't see BaseballSim):
//   npm run ratings            (node scripts/build-rbi-ratings.mjs [teamsDir])
//
// Output: { speed: [160], arm: [160], err: [160], posmap: [80], oop: [160] }, index team slot x 16 + roster slot.
//   speed: signed run-speed delta in 1/256 px per frame, added to the position's default.
//   arm:   signed throw-speed delta in 1/16 px per frame, added to the default (2.5 infield/catcher, 2.25 outfield).
//   err:   drop chance out of 256 for a ball caught before it bounces; 0 = keep the team's value (pitchers).
//   posmap: per team, the lineup spot (1-8) of C, 1B, 2B, 3B, SS, LF, CF, RF.
//   oop:   true when the player's values are the out-of-position penalty (for the roster screen's mark).
//
// z-scores (docs/rbi-fielding-notes.md, "Ratings fix design", section 3) use one population: every non-pitcher row
// in every 1986 and 1987 BaseballSim team, weighted by plate appearances. For Range, Arm and Fielding the mean and
// sd are taken per position over the players rated there (BaseballSim's placeholder 35 = "didn't really play
// there" left out); for Speed over all those hitters. The arm sd has a floor (ARM_SD_MIN, for the capped 1B/3B
// scale). A delta of 0 is then an average 1986-87 fielder at that position; a final re-centring step (recentre)
// moves the 80 R.B.I. starters' average back to 0.
//   speed = round(8 x clamp(0.7 zRange + 0.3 zSpeed, -2, 2))
//   arm   = round(4 x clamp(zArm, -2, 2))
//   err   = clamp(round(8 x 1.6^-zFielding), 3, 20)
// Out of position (no Range or Fielding rating at the position, or only the 35 placeholder): speed
// round(4 x zSpeed) - 3, arm -2, err 12 (owner: a small penalty). Pitchers (roster slots 12-15, or anyone in a
// pitching.csv): 0 / 0 / 0, so the game's own values apply. Bench hitters are rated at their BaseballSim Pos; the
// patch applies that wherever they end up playing.
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseCsv } from './build-teams.mjs'

export const PLACEHOLDER = 35
export const POSITIONS = ['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF']
const PITCH_POS = new Set(['SP', 'RP', 'CL', 'P'])
const OOP = { arm: -2, err: 12, speedOffset: -3 }
export const ARM_SD_MIN = 8

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const real = (v) => v != null && Number.isFinite(+v) && +v !== PLACEHOLDER
const z = (v, n) => (v - n.mean) / n.sd
// Math.round rounds -2.5 up to -2; round halves away from zero so + and - deltas are treated alike.
const round = (v) => Math.sign(v) * Math.round(Math.abs(v))

export function speedDelta({ range, speed }, n) {
  const zs = clamp(z(+speed, n.speed), -2, 2)
  if (!real(range)) return round(4 * zs) + OOP.speedOffset
  return round(8 * clamp(0.7 * z(+range, n.range) + 0.3 * z(+speed, n.speed), -2, 2))
}
export function armDelta(arm, n) {
  if (!real(arm)) return OOP.arm
  return round(4 * clamp(z(+arm, n), -2, 2))
}
export function errByte(fielding, n) {
  if (!real(fielding)) return OOP.err
  return clamp(Math.round(8 * 1.6 ** -z(+fielding, n)), 3, 20)
}

const dict = (row, k) => { try { return JSON.parse(row[k] || '{}') } catch { return {} } }

// One roster slot: { row: BaseballSim batting row, pos: position he is rated at, pitcher } -> values.
export function rateSlot({ row, pos, pitcher }, norms) {
  if (pitcher) return { speed: 0, arm: 0, err: 0, oop: false }
  const range = dict(row, 'Range')[pos], arm = dict(row, 'Arm')[pos], fielding = dict(row, 'Fielding')[pos]
  if (!POSITIONS.includes(pos) || !real(range) || !real(fielding)) {
    return { speed: speedDelta({ range: undefined, speed: row.Speed }, norms), arm: OOP.arm, err: OOP.err, oop: true }
  }
  return {
    speed: speedDelta({ range, speed: row.Speed }, { range: norms.range[pos], speed: norms.speed }),
    arm: armDelta(arm, norms.arm[pos]),
    err: errByte(fielding, norms.fielding[pos]),
    oop: false,
  }
}

// Mean and sd weighted by plate appearances, so the population is "the fielders who were on the field" (a
// full-time regular counts 600 times, a September call-up 20 times), the same population the game's defaults stand for.
function meanSd(pairs) {
  const w = pairs.reduce((s, [, n]) => s + n, 0)
  const mean = pairs.reduce((s, [v, n]) => s + v * n, 0) / w
  return { mean, sd: Math.sqrt(pairs.reduce((s, [v, n]) => s + n * (v - mean) ** 2, 0) / w) }
}
export function computeNorms(rows) {
  const pa = (r) => Math.max(1, +r.PA || 0)
  const norms = { range: {}, arm: {}, fielding: {}, speed: meanSd(rows.map((r) => [+r.Speed, pa(r)])) }
  for (const [k, key] of [['range', 'Range'], ['arm', 'Arm'], ['fielding', 'Fielding']]) {
    for (const p of POSITIONS) norms[k][p] = meanSd(rows.filter((r) => real(dict(r, key)[p])).map((r) => [+dict(r, key)[p], pa(r)]))
  }
  // BaseballSim caps 1B and 3B arms at 70, so nearly every regular sits at the cap and the sd is about 2.5: a
  // couple of points below the cap would already be the weakest arm. Floor the arm sd at ARM_SD_MIN.
  for (const p of POSITIONS) norms.arm[p].sd = Math.max(norms.arm[p].sd, ARM_SD_MIN)
  return norms
}

// Re-centring: R.B.I.'s 80 starters are mostly contenders' regulars and all-stars, so they rate above the
// 1986-87 average. Subtract the starters' rounded average delta from every hitter (pitchers stay 0) so the
// average fielder on the field keeps the game's default speed and arm; clamp to the table range. Returns the shift.
export function recentre(values, starterIdx, hitterIdx, limit) {
  const shift = Math.round(starterIdx.reduce((a, i) => a + values[i], 0) / starterIdx.length)
  if (shift) for (const i of hitterIdx) values[i] = clamp(values[i] - shift, -limit, limit)
  return shift
}

function loadSeasons(teamsDir) {
  const seasons = new Map()
  for (const id of readdirSync(teamsDir)) {
    if (!/^198[67]_[A-Z0-9]{3}$/.test(id) || !existsSync(join(teamsDir, id, 'batting.csv'))) continue
    const bat = parseCsv(readFileSync(join(teamsDir, id, 'batting.csv'), 'utf8'))
    const pit = parseCsv(readFileSync(join(teamsDir, id, 'pitching.csv'), 'utf8'))
    seasons.set(id, { bat, pitIds: new Set(pit.map((r) => r.BrID)) })
  }
  return seasons
}

export function buildRatings(map, seasons, log = console.log) {
  const pop = [...seasons.values()].flatMap((s) => s.bat.filter((r) => !PITCH_POS.has(r.Pos)))
  const norms = computeNorms(pop)
  const out = { speed: [], arm: [], err: [], posmap: [], oop: [] }
  const oopList = [], hitters = [], starters = []
  for (const t of map.teams) {
    t.players.forEach((p, s) => {
      const season = seasons.get(p.season)
      if (!season) throw new Error(`season ${p.season} not found`)
      const pitcher = s >= 12 || season.pitIds.has(p.id)
      const row = season.bat.find((r) => r.BrID === p.id)
      if (!row && !pitcher) throw new Error(`team ${t.slot} slot ${s}: ${p.id} not in ${p.season} batting`)
      const pos = s < 8 ? POSITIONS[t.posmap.indexOf(s + 1)] : row?.Pos
      const r = rateSlot({ row, pos, pitcher }, norms)
      if (r.oop && s < 8) oopList.push(`team ${t.slot} ${pos}`)
      out.speed.push(r.speed); out.arm.push(r.arm); out.err.push(r.err); out.oop.push(r.oop)
      if (!pitcher) { hitters.push(t.slot * 16 + s); if (s < 8) starters.push(t.slot * 16 + s) }
    })
    out.posmap.push(...t.posmap)
  }
  const shift = { speed: recentre(out.speed, starters, hitters, 16), arm: recentre(out.arm, starters, hitters, 8) }
  return { out, norms, oopList, shift }
}

function main() {
  const teamsDir = process.argv[2] || 'C:/Users/matty/BaseballSim/data/teams'
  if (!existsSync(teamsDir)) { console.error(`BaseballSim teams not found at ${teamsDir}.`); process.exit(1) }
  const map = JSON.parse(readFileSync('data/rbi-roster-map.json', 'utf8'))
  const { out, norms, oopList, shift } = buildRatings(map, loadSeasons(teamsDir))
  console.log(`re-centring shift subtracted from hitters: speed ${shift.speed}, arm ${shift.arm}`)
  const f = (n) => `${n.mean.toFixed(1)}/${n.sd.toFixed(1)}`
  console.log(`norms (mean/sd): speed ${f(norms.speed)}`)
  for (const p of POSITIONS) console.log(`  ${p.padEnd(2)} range ${f(norms.range[p])} arm ${f(norms.arm[p])} fielding ${f(norms.fielding[p])}`)
  console.log(`starters out of position: ${oopList.join(', ') || 'none'}`)
  const st = [], idx = []
  for (let t = 0; t < 10; t++) for (let s = 0; s < 8; s++) idx.push(t * 16 + s)
  for (const k of ['speed', 'arm', 'err']) st.push(`${k} avg ${(idx.reduce((a, i) => a + out[k][i], 0) / 80).toFixed(2)}`)
  console.log(`80 starters: ${st.join(', ')}`)
  const line = (a) => '[' + a.join(',') + ']'
  writeFileSync('data/rbi-ratings.json', `{\n "speed": ${line(out.speed)},\n "arm": ${line(out.arm)},\n "err": ${line(out.err)},\n "posmap": ${line(out.posmap)},\n "oop": ${line(out.oop)}\n}\n`)
  console.log('wrote data/rbi-ratings.json')
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main()
