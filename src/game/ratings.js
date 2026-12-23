// Converts real season stats (BaseballSim CSV rows) into 1-99 game ratings.
// 50 = that season's league average. Used by scripts/build-teams.mjs, never by the simulation.
const clamp99 = (v) => Math.max(1, Math.min(99, Math.round(v)))
const num = (v, d = 0) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d }
const ratio = (a, b) => (b > 0 ? a / b : 0)
const logScore = (r, k) => 50 + k * Math.log2(Math.max(r, 0.05))

export function leagueAverages(hitters, pitchers) {
  let ab = 0, h = 0, pa = 0, so = 0, hr = 0, xbh = 0
  for (const r of hitters) {
    ab += num(r.AB); h += num(r.H); pa += num(r.PA); so += num(r.SO); hr += num(r.HR)
    xbh += num(r['2B']) + num(r['3B']) + num(r.HR)
  }
  let ip = 0, k = 0, bb = 0, hra = 0, gb = 0
  for (const r of pitchers) {
    const i = num(r.IP); ip += i; gb += num(r['GB%'], 0.44) * i
    k += (num(r['K/9']) * i) / 9; bb += (num(r['BB/9']) * i) / 9; hra += (num(r['HR/9']) * i) / 9
  }
  return { ba: ratio(h, ab), soRate: ratio(so, pa), hrRate: ratio(hr, ab), xbhRate: ratio(xbh, ab), k9: ratio(k * 9, ip), bb9: ratio(bb * 9, ip), hr9: ratio(hra * 9, ip), gb: ip > 0 ? gb / ip : 0.44 }
}

// Pull small samples toward `toward` in proportion to how far short of `full` they are.
export function regress(rating, sample, full, toward = 40) {
  if (sample >= full) return clamp99(rating)
  return clamp99(toward + (rating - toward) * (sample / full))
}

function posValue(jsonText, pos) {
  if (!jsonText) return null
  try {
    const m = JSON.parse(jsonText)
    if (m[pos] != null) return m[pos]
    const v = Object.values(m).filter((x) => typeof x === 'number')
    return v.length ? Math.max(...v) : null
  } catch { return null }
}

export function hitterRatings(r, lg) {
  const ab = num(r.AB), pa = num(r.PA)
  const ba = ratio(num(r.H), ab), soRate = ratio(num(r.SO), pa)
  const contactZ = (0.7 * (ba - lg.ba)) / 0.02 - (0.3 * (soRate - lg.soRate)) / 0.05
  const hrRatio = lg.hrRate > 0 ? ratio(num(r.HR), ab) / lg.hrRate : 1
  const xbhRatio = lg.xbhRate > 0 ? ratio(num(r['2B']) + num(r['3B']) + num(r.HR), ab) / lg.xbhRate : 1
  const power = 0.7 * logScore(hrRatio, 16) + 0.3 * logScore(xbhRatio, 25)
  return {
    contact: regress(50 + contactZ * 15, pa, 150),
    power: regress(power, pa, 150),
    speed: clamp99(num(r.Speed, 50)),
    steal: clamp99(num(r.Steal, 50)),
    bunt: clamp99(num(r.Bunt, 50)),
    arm: clamp99(posValue(r.Arm, r.Pos) ?? 50),
    range: clamp99(posValue(r.Range, r.Pos) ?? 50),
    fielding: clamp99(posValue(r.Fielding, r.Pos) ?? 50),
  }
}

export function pitcherRatings(r, lg) {
  const ip = num(r.IP), g = Math.max(num(r.G), 1)
  const velocity = logScore(lg.k9 > 0 ? num(r['K/9']) / lg.k9 : 1, 30)
  const control = 50 - 30 * Math.log2(Math.max(lg.bb9 > 0 ? num(r['BB/9']) / lg.bb9 : 1, 0.05))
  const keepsInPark = 50 - 25 * Math.log2(Math.max(lg.hr9 > 0 ? num(r['HR/9']) / lg.hr9 : 1, 0.25))
  const curve = 0.5 * velocity + 0.5 * keepsInPark
  const stamina = 15 + (ip / g - 1) * 10.5
  // Sink: ground-ball pitchers (high GB%) and those who keep the ball in the park can make the pitch drop.
  const gbScore = 50 + (num(r['GB%'], lg.gb ?? 0.44) - (lg.gb ?? 0.44)) * 300
  const sink = 0.6 * gbScore + 0.4 * keepsInPark
  return { velocity: regress(velocity, ip, 40), control: regress(control, ip, 40), curve: regress(curve, ip, 40), sink: regress(sink, ip, 40), stamina: clamp99(stamina) }
}

export function toHitter(r, lg) {
  return {
    name: r.Name, num: num(r.Number), pos: r.Pos,
    bats: r.Bats === 'S' ? 'S' : r.Bats === 'L' ? 'L' : 'R',
    avg: num(r.BA), hr: num(r.HR), rbi: num(r.RBI),
    r: hitterRatings(r, lg),
  }
}

export function toPitcher(r, lg) {
  const ip = num(r.IP)
  return {
    name: r.Name, num: num(r.Number), role: r.Pos, throws: r.Throws === 'L' ? 'L' : 'R',
    w: num(r.W), l: num(r.L), sv: num(r.SV), era: num(r.ERA), ip, so: Math.round((num(r['K/9']) * ip) / 9),
    r: pitcherRatings(r, lg),
  }
}

export const usesDH = (year, league) => year >= 2022 || year === 2020 || (league === 'AL' && year >= 1973)
export const hex = (rgb) => '#' + rgb.map((v) => Math.max(0, Math.min(255, v | 0)).toString(16).padStart(2, '0')).join('')
