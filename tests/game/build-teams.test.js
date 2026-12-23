import { test, expect, beforeAll } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseCsv, buildTeams } from '../../scripts/build-teams.mjs'

const BAT_HEAD = 'Name,Number,BrID,Pos,Bats,Age,order_slot,PA,AB,H,2B,3B,HR,R,RBI,BB,SO,SB,CS,SH,BA,Speed,Steal,Arm,Range,Bunt,Fielding'
const PIT_HEAD = 'Name,Number,BrID,Pos,Throws,Age,W,L,SV,G,IP,ERA,WHIP,K/9,BB/9,HR/9'
const POS = ['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF']
function team(dir, id, { year = 1927, league = 'AL', playable, slots = 9 } = {}) {
  const d = join(dir, id); mkdirSync(d)
  writeFileSync(join(d, 'meta.json'), JSON.stringify({ name: `${year} Test ${id}`, abbreviation: id.slice(5), year, league, w: 90, l: 64, color_primary: [12, 35, 64], color_secondary: [255, 255, 255], ...(playable === false ? { playable: false } : {}) }))
  const rows = POS.slice(0, slots === 9 ? 8 : 5).map((p, i) => `Hitter ${id} ${i},${i + 1},x${i},${p},${i % 2 ? 'L' : 'R'},28,${i + 1},500,450,${120 + i * 5},20,3,${5 + i},60,60,40,50,5,2,1,0.28,60,50,"{""${p}"": 70}","{""${p}"": 65}",50,"{""${p}"": 60}"`)
  if (slots === 9) rows.push(`Ace ${id},20,p1,SP,R,30,9,90,80,15,2,0,0,5,5,2,30,0,0,5,0.18,30,20,,,40,`)
  rows.push(`Bench ${id},30,b1,1B,S,25,0,100,90,22,4,0,2,10,10,8,20,1,0,0,0.24,40,30,,,40,`)
  writeFileSync(join(d, 'batting.csv'), [BAT_HEAD, ...rows].join('\n') + '\n')
  writeFileSync(join(d, 'pitching.csv'), [PIT_HEAD, `Ace ${id},20,p1,SP,R,30,20,10,0,35,250.0,3.10,1.20,4.5,2.5,0.5`, `Pen ${id},40,p2,RP,L,29,4,3,10,50,70.0,3.50,1.30,6.0,3.5,0.7`].join('\n') + '\n')
}
let src, out
beforeAll(() => {
  src = mkdtempSync(join(tmpdir(), 'teams-src-')); out = mkdtempSync(join(tmpdir(), 'teams-out-'))
  team(src, '1927_TSA'); team(src, '1927_TSB'); team(src, '1927_OFF', { playable: false }); team(src, '1927_BAD', { slots: 8 })
  writeFileSync(join(src, '_team_index.json'), '{}')
})

test('parseCsv handles quoted fields with commas and doubled quotes, and CRLF', () => {
  const rows = parseCsv('\uFEFFa,b,c\r\n1,"{""x"": 1, ""y"": 2}",3\r\n')
  expect(rows).toEqual([{ a: '1', b: '{"x": 1, "y": 2}', c: '3' }])
})
test('builds index and team files; skips unplayable and incomplete teams', () => {
  const index = buildTeams(src, out, { log: () => {}, gbFile: null })
  expect(index.map((t) => t.id)).toEqual(['1927_TSA', '1927_TSB'])
  expect(existsSync(join(out, '1927_OFF.json'))).toBe(false)
  expect(existsSync(join(out, '1927_BAD.json'))).toBe(false)
  const t = JSON.parse(readFileSync(join(out, '1927_TSA.json'), 'utf8'))
  expect(t.name).toBe('Test 1927_TSA')
  expect(t.dh).toBe(false)
  expect(t.colors).toEqual({ primary: '#0c2340', secondary: '#ffffff' })
  expect(t.lineup).toHaveLength(9)
  expect(t.lineup[8]).toEqual({ pitcher: true })
  expect(t.hitters).toHaveLength(9)                // 8 starters + bench, no pitchers
  expect(t.hitters[t.lineup[0].hitter].pos).toBe('C')
  expect(t.hitters[0].r.arm).toBe(70)
  expect(t.pitchers.map((p) => p.role)).toEqual(['SP', 'RP'])
  expect(t.pitchers[0].so).toBe(125)
  const idx = JSON.parse(readFileSync(join(out, 'index.json'), 'utf8'))
  expect(idx[0]).toMatchObject({ id: '1927_TSA', year: 1927, league: 'AL', dh: false })
})
