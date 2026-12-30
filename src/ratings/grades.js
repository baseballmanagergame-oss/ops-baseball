// A-F grades by rank within a population (spec section 3). Values come from the owner's ROM at run time and from
// our own data/rbi-ratings.json; nothing here is stored.

// Percentile = (others strictly worse + half the others equal) / (count - 1), over non-null values.
// >= .90 A, >= .65 B, >= .35 C, >= .10 D, else F. Ties share a grade; a single value or an all-equal group is C.
export function gradeByRank(values, { lowerIsBetter = false } = {}) {
  const key = (v) => (lowerIsBetter ? -v : v)
  const present = values.filter((v) => v != null).map(key)
  const n = present.length
  return values.map((v) => {
    if (v == null) return null
    const k = key(v)
    let below = 0, equal = 0
    for (const o of present) { if (o < k) below++; else if (o === k) equal++ }
    const pct = n <= 1 ? 0.5 : (below + (equal - 1) / 2) / (n - 1)
    return { grade: letter(pct), raw: v }
  })
}

// Grades one value against a population it is not part of (same cut points): percentile = (members strictly
// worse + half the members equal) / count. Used for the pitchers' fixed batting values against the hitters.
export function gradeAgainst(value, values, { lowerIsBetter = false } = {}) {
  if (value == null) return null
  const key = (v) => (lowerIsBetter ? -v : v)
  const present = values.filter((v) => v != null).map(key)
  if (!present.length) return null
  const k = key(value)
  let below = 0, equal = 0
  for (const o of present) { if (o < k) below++; else if (o === k) equal++ }
  const pct = (below + equal / 2) / present.length
  return { grade: letter(pct), raw: value }
}

const letter = (pct) => (pct >= 0.9 ? 'A' : pct >= 0.65 ? 'B' : pct >= 0.35 ? 'C' : pct >= 0.1 ? 'D' : 'F')

const isPitcher = (p) => p.role === 'pitcher'

// How stamina is ranked: 'role' = starters (slots 12-13) among starters and relievers (14-15) among relievers;
// 'all' = all 40 pitchers together (starters then all grade A/B, relievers D/F).
export const STAMINA_GROUPS = 'role'
const isStarter = (p) => p.slot < 14

// players: readPlayers() output (160, index team x 16 + slot); ratings: data/rbi-ratings.json.
// Returns 160 objects { contact, power, speed, range, arm, error, velocity, curve, sinker, stamina }, each
// { grade, raw } or null ("—"). Hitting and fielding rank over the 120 hitters; pitching over the 40 pitchers.
const merge = (a, b) => a.map((x, i) => x ?? b[i])

// pitcherBatting: readPitcherBatting() output; pitchers' Contact / Power / Speed are those fixed values graded
// against the hitters (pitchers are not added to the hitters' population). null: pitchers get no batting grades.
export function computeGrades(players, ratings, { staminaGroups = STAMINA_GROUPS, pitcherBatting = null } = {}) {
  const hit = (f) => players.map((p) => (isPitcher(p) ? null : f(p)))
  const pit = (f) => players.map((p) => (isPitcher(p) ? f(p) : null))
  // A hitter with error byte 0 has no fielding rating (the team's value applies): no grades.
  const rated = (p, i) => !isPitcher(p) && ratings && ratings.err?.[i] !== 0
  const field = (arr) => players.map((p, i) => (rated(p, i) ? arr[i] : null))

  const cols = {
    contact: gradeByRank(hit((p) => p.contact), { lowerIsBetter: true }), // contact is a mis-hit penalty
    power: gradeByRank(hit((p) => p.power)),
    speed: gradeByRank(hit((p) => p.speed)),
    range: gradeByRank(field(ratings?.speed ?? [])),
    arm: gradeByRank(field(ratings?.arm ?? [])),
    error: gradeByRank(field(ratings?.err ?? []), { lowerIsBetter: true }), // drop chance: fewer is better
    velocity: gradeByRank(pit((p) => p.speeds[2])), // fast pitch speed
    curve: gradeByRank(pit((p) => p.curve.right + p.curve.left)),
    sinker: gradeByRank(pit((p) => p.sinker)),
    stamina: staminaGroups === 'all'
      ? gradeByRank(pit((p) => p.stamina))
      : merge(gradeByRank(pit((p) => (isStarter(p) ? p.stamina : null))), gradeByRank(pit((p) => (isStarter(p) ? null : p.stamina)))),
  }
  const hitterValues = (f) => players.filter((p) => !isPitcher(p)).map(f)
  const pb = pitcherBatting
  const pitcherBat = pb && {
    contact: gradeAgainst(pb.contact, hitterValues((p) => p.contact), { lowerIsBetter: true }),
    power: gradeAgainst(pb.power, hitterValues((p) => p.power)),
    speed: gradeAgainst(pb.speed, hitterValues((p) => p.speed)),
  }
  return players.map((p, i) => {
    const g = {}
    for (const [k, col] of Object.entries(cols)) g[k] = col[i]
    if (pitcherBat && isPitcher(p)) Object.assign(g, pitcherBat)
    if (g.curve) g.curve = { grade: g.curve.grade, raw: `${p.curve.right}/${p.curve.left}` }
    return g
  })
}
