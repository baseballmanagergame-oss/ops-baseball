import { test, expect } from 'vitest'
import { leagueAverages, hitterRatings, pitcherRatings, regress, usesDH, hex } from '../../src/game/ratings.js'

const hit = (o) => ({ PA: '600', AB: '540', H: '150', SO: '80', HR: '15', '2B': '25', '3B': '4', Pos: 'LF', Speed: '60', Steal: '55', Bunt: '50', Arm: '{"LF": 70}', Range: '{"LF": 65}', Fielding: '{"LF": 60}', ...o })
const pit = (o) => ({ IP: '200', G: '32', 'K/9': '6', 'BB/9': '3', 'HR/9': '0.8', ...o })
const lg = leagueAverages([hit(), hit({ H: '130', HR: '8' })], [pit(), pit({ 'K/9': '5' })])

test('league averages', () => {
  expect(lg.ba).toBeCloseTo(280 / 1080, 5)
  expect(lg.k9).toBeCloseTo(5.5, 5)
})
test('better hitter rates higher; all ratings 1..99 integers', () => {
  const star = hitterRatings(hit({ H: '190', HR: '45', '2B': '40' }), lg)
  const scrub = hitterRatings(hit({ H: '110', HR: '2', '2B': '10', SO: '130' }), lg)
  expect(star.contact).toBeGreaterThan(scrub.contact)
  expect(star.power).toBeGreaterThan(80)
  for (const v of Object.values(star)) { expect(Number.isInteger(v)).toBe(true); expect(v).toBeGreaterThanOrEqual(1); expect(v).toBeLessThanOrEqual(99) }
  expect(star.arm).toBe(70); expect(star.range).toBe(65); expect(star.fielding).toBe(60)
})
test('position value falls back to best listed, then 50', () => {
  expect(hitterRatings(hit({ Pos: 'C', Arm: '{"1B": 40, "3B": 72}' }), lg).arm).toBe(72)
  expect(hitterRatings(hit({ Arm: '' }), lg).arm).toBe(50)
})
test('small samples regress toward 40', () => {
  expect(regress(90, 15, 150)).toBe(45)
  expect(regress(90, 300, 150)).toBe(90)
})
test('pitchers: strikeouts drive velocity, walks drive control', () => {
  const ace = pitcherRatings(pit({ 'K/9': '10', 'BB/9': '1.5' }), lg)
  const wild = pitcherRatings(pit({ 'K/9': '3', 'BB/9': '6' }), lg)
  expect(ace.velocity).toBeGreaterThan(wild.velocity)
  expect(ace.control).toBeGreaterThan(wild.control)
  expect(pitcherRatings(pit({ IP: '240', G: '30' }), lg).stamina).toBeGreaterThan(pitcherRatings(pit({ IP: '60', G: '60' }), lg).stamina)
})
test('DH rule and colors', () => {
  expect(usesDH(1972, 'AL')).toBe(false); expect(usesDH(1973, 'AL')).toBe(true)
  expect(usesDH(2019, 'NL')).toBe(false); expect(usesDH(2020, 'NL')).toBe(true)
  expect(usesDH(2021, 'NL')).toBe(false); expect(usesDH(2022, 'NL')).toBe(true)
  expect(hex([12, 35, 64])).toBe('#0c2340')
})
