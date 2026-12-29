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
    return { grade: pct >= 0.9 ? 'A' : pct >= 0.65 ? 'B' : pct >= 0.35 ? 'C' : pct >= 0.1 ? 'D' : 'F', raw: v }
  })
}

const isPitcher = (p) => p.role === 'pitcher'

// players: readPlayers() output (160, index team x 16 + slot); ratings: data/rbi-ratings.json.
// Returns 160 objects { contact, power, speed, range, arm, error, velocity, curve, sinker, stamina }, each
// { grade, raw } or null ("—"). Hitting and fielding rank over the 120 hitters; pitching over the 40 pitchers.
export function computeGrades(players, ratings) {
  const hit = (f) => players.map((p) => (isPitcher(p) ? null : f(p)))
  const pit = (f) => players.map((p) => (isPitcher(p) ? f(p) : null))
  const field = (arr) => players.map((p, i) => (isPitcher(p) || !ratings ? null : arr[i]))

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
    stamina: gradeByRank(pit((p) => p.stamina)),
  }
  return players.map((p, i) => {
    const g = {}
    for (const [k, col] of Object.entries(cols)) g[k] = col[i]
    if (g.curve) g.curve = { grade: g.curve.grade, raw: `${p.curve.right}/${p.curve.left}` }
    return g
  })
}
