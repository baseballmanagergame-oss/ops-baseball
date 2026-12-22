// Loads converted team files from public/teams (cached by the service worker after first use).
const base = () => import.meta.env?.BASE_URL ?? './'

export async function loadTeam(id, fetchImpl = fetch) {
  const res = await fetchImpl(`${base()}teams/${id}.json`)
  if (!res.ok) throw new Error(`team ${id}: ${res.status}`)
  return res.json()
}
export async function loadIndex(fetchImpl = fetch) {
  const res = await fetchImpl(`${base()}teams/index.json`)
  if (!res.ok) throw new Error(`team index: ${res.status}`)
  return res.json()
}
// Prototype: the batting order without the pitcher's slot.
export const lineupPlayers = (team) => team.lineup.filter((s) => !s.pitcher).map((s) => team.hitters[s.hitter])
export const startingPitcher = (team) => team.pitchers.find((p) => p.role === 'SP') ?? team.pitchers[0]
