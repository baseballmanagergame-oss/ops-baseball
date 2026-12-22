import { test, expect } from 'vitest'
import { loadTeam, lineupPlayers, startingPitcher } from '../../src/game/teams.js'

const team = { lineup: [{ hitter: 1 }, { hitter: 0 }, { pitcher: true }], hitters: [{ name: 'A' }, { name: 'B' }], pitchers: [{ name: 'R', role: 'RP' }, { name: 'S', role: 'SP' }] }
test('lineup skips the pitcher slot and keeps batting order', () => { expect(lineupPlayers(team).map((h) => h.name)).toEqual(['B', 'A']) })
test('starting pitcher is the first SP', () => { expect(startingPitcher(team).name).toBe('S') })
test('loadTeam fetches the team file and reports failures', async () => {
  const ok = await loadTeam('1927_NYA', async (url) => ({ ok: true, json: async () => ({ url }) }))
  expect(ok.url).toMatch(/teams\/1927_NYA\.json$/)
  await expect(loadTeam('X', async () => ({ ok: false, status: 404 }))).rejects.toThrow('404')
})
