import { test, expect } from 'vitest'
import { rgb, createFb, px } from '../../src/game/render/fb.js'
import { scale2x } from '../../src/game/render/scale2x.js'
import { text } from '../../src/game/render/font.js'
import { shapeSprite, mirror, blitSprite, batterSprite, BATTER_POSES, uniform } from '../../src/game/render/sprites.js'
import { project, createAtBatView } from '../../src/game/render/atbat-view.js'
import { createAtBat, stepAtBat } from '../../src/game/atbat.js'
import { createRng } from '../../src/game/rng.js'
import { DEFAULT_TUNING } from '../../src/game/tuning.js'
import { BTN } from '../../src/game/controller.js'

test('rgb packs little-endian ABGR; px ignores out of bounds', () => {
  expect(rgb('#ff0000')).toBe(0xff0000ff); expect(rgb('#0000ff')).toBe(0xffff0000)
  const fb = createFb(4, 4); px(fb, -1, 0, 5); px(fb, 9, 9, 5); px(fb, 1, 1, 7)
  expect(fb.data.filter(Boolean)).toEqual(new Uint32Array([7]))
})
test('scale2x: flat stays flat; diagonal step is rounded', () => {
  const flat = new Uint32Array(9).fill(3); const out = new Uint32Array(36)
  scale2x(flat, 3, 3, out); expect([...out].every((v) => v === 3)).toBe(true)
  const X = 9, src = new Uint32Array([0, X, 0, X, 0, 0, 0, 0, 0]); const o = new Uint32Array(36)
  scale2x(src, 3, 3, o)
  expect(o[2 * 6 + 2]).toBe(X)        // top-left quarter of the centre pixel takes the shared up/left colour
  expect(o[2 * 6 + 3]).toBe(0); expect(o[3 * 6 + 2]).toBe(0); expect(o[3 * 6 + 3]).toBe(0)
})
test('font draws in 6px cells', () => {
  const fb = createFb(20, 8); text(fb, 'I1', 0, 0, 1)
  const cols = new Set(); for (let i = 0; i < fb.data.length; i++) if (fb.data[i]) cols.add(i % 20)
  expect([...cols].some((c) => c < 5)).toBe(true); expect([...cols].some((c) => c >= 6 && c < 11)).toBe(true)
})
test('sprites: outlined, mirrored, transparent blit', () => {
  const red = rgb('#ff0000'), black = rgb('#000000')
  const s = shapeSprite(9, 9, (d) => d.ell(4.5, 4.5, 2.5, 2.5, red))
  expect(s.data[4 * 9 + 4]).toBe(red); expect(s.data[4 * 9 + 1]).toBe(black); expect(s.data[0]).toBe(0)
  const half = shapeSprite(4, 1, (d) => d.px(0, 0, red)); expect(mirror(half).data[3]).toBe(red)
  expect(shapeSprite(9, 9, (d) => d.ell(4.5, 4.5, 2.5, 2.5, red), 1, false).data[4 * 9 + 1]).toBe(0)   // players are drawn without an outline
  const fb = createFb(9, 9); fb.data.fill(5); blitSprite(fb, s, 0, 0); expect(fb.data[0]).toBe(5); expect(fb.data[4 * 9 + 4]).toBe(red)
  const u = uniform({ colors: { primary: '#0c2340', secondary: '#ffffff' } })
  for (const pose of BATTER_POSES) expect(batterSprite(u, pose).data.some(Boolean)).toBe(true)
})
test('projection landmarks (framing measured from R.B.I.)', () => {
  expect(project(0, 0).sy).toBeCloseTo(202, 0)
  expect(Math.abs(project(0, 60.5).sy - 68)).toBeLessThan(2)
  expect(Math.abs(project(0, 127.28).sy - 32)).toBeLessThan(2)
  expect(project(-3, 0).sx).toBeCloseTo(92, 0)
})
test('at-bat view draws every phase; ball appears in flight', () => {
  const t = { ...DEFAULT_TUNING }
  const team = { abbr: 'NYA', colors: { primary: '#0c2340', secondary: '#ffffff' } }
  const opp = { abbr: 'CIN', colors: { primary: '#c6011f', secondary: '#ffffff' } }
  const view = createAtBatView({ battingTeam: team, fieldingTeam: opp })
  const r = { contact: 50, power: 50, speed: 50, steal: 50, bunt: 50, arm: 50, range: 50, fielding: 50 }
  const s = createAtBat({ lineup: [{ name: 'Babe Ruth', bats: 'L', avg: 0.356, hr: 60, r }], pitcher: { name: 'Don Gullett', throws: 'L', era: 2.42, r: { velocity: 60, curve: 60, control: 99, stamina: 60 } } })
  const rng = createRng(1); const seen = new Set()
  view.draw(s, t); seen.add(s.phase)
  stepAtBat(s, 0, BTN.a, rng, t)
  for (let i = 0; i < 400 && seen.size < 4; i++) {
    stepAtBat(s, 0, 0, rng, t); view.draw(s, t); seen.add(s.phase)
    if (s.phase === 'flight' && s.pitch.frame === 10) {
      // the pitch is drawn travelling straight down the screen between mound and plate
      let found = false
      for (let y = 72; y < 200; y++) for (let x = 112; x < 150; x++) if (view.fb.data[y * 256 + x] === rgb('#ffffff')) found = true
      expect(found).toBe(true)
    }
  }
  expect([...seen]).toEqual(expect.arrayContaining(['set', 'windup', 'flight', 'result']))
  expect(view.fb.data.every(Boolean)).toBe(true)   // every pixel painted
})
