import { readFileSync } from 'node:fs'
import { describe, it, expect, vi } from 'vitest'
import { mountCards } from '../../src/ratings/cards.js'

const batter = {
  name: 'H0', position: '3B', side: 'L',
  line: [['AVG', '.290'], ['HR', '22'], ['RBI', '100'], ['OPS', '.805'], ['SB-CS', '5-2']],
  grades: [['Contact', 'B', 9], ['Power', 'A', 900], ['Speed', '—', null]],
}
const pitcher = {
  name: 'P12', side: 'R',
  line: [['W-L', '17-9'], ['ERA', '3.04'], ['K', '158'], ['WHIP', '1.18']],
  grades: [['Velocity', 'A', 200], ['Curve', 'B', '9/3'], ['Sinker', 'C', 5]],
  stamina: { now: 10, full: 40, fraction: 0.25 },
}
const mount = (opts) => { const el = document.createElement('div'); document.body.append(el); return { el, cards: mountCards(el, opts) } }

describe('cards', () => {
  it('renders the batter card: label, name, position and side, stats, three chips', () => {
    const { el, cards } = mount()
    cards.render(batter, pitcher, { mode: 'atbat', raw: false })
    const b = el.querySelector('.rc-batter')
    expect(b.textContent).toContain('AT BAT')
    expect(b.querySelector('.rc-name').textContent).toBe('H0')
    expect(b.querySelector('.rc-sub').textContent).toBe('3B · bats L')
    expect(b.querySelector('.rc-line').textContent).toBe('AVG .290 · HR 22 · RBI 100 · OPS .805 · SB-CS 5-2')
    const chips = [...b.querySelectorAll('.rc-chip')]
    expect(chips.map((c) => c.textContent)).toEqual(['B', 'A', '—'])
    expect(chips[0].dataset.grade).toBe('B')
    expect(chips[2].dataset.grade).toBe('none')
    expect(b.querySelector('.rc-raw')).toBeNull()
    expect(el.classList.contains('show')).toBe(true)
  })
  it('renders the pitcher card with a stamina bar coloured by level', () => {
    const { el, cards } = mount()
    cards.render(batter, pitcher, { mode: 'atbat', raw: false })
    const p = el.querySelector('.rc-pitcher')
    expect(p.textContent).toContain('PITCHING')
    expect(p.querySelector('.rc-sub').textContent).toBe('throws R')
    expect(p.querySelector('.rc-line').textContent).toBe('W-L 17-9 · ERA 3.04 · K 158 · WHIP 1.18')
    const fill = p.querySelector('.rc-bar-fill')
    expect(fill.style.width).toBe('25%')
    expect(fill.dataset.level).toBe('low') // 25% is not above 25%
  })
  it('stamina bar hidden when stamina is null; levels above 50% and 25%', () => {
    const { el, cards } = mount()
    cards.render(batter, { ...pitcher, stamina: null }, { mode: 'atbat' })
    expect(el.querySelector('.rc-bar')).toBeNull()
    cards.render(batter, { ...pitcher, stamina: { now: 30, full: 40, fraction: 0.75 } }, { mode: 'atbat' })
    expect(el.querySelector('.rc-bar-fill').dataset.level).toBe('high')
    cards.render(batter, { ...pitcher, stamina: { now: 15, full: 40, fraction: 0.375 } }, { mode: 'atbat' })
    expect(el.querySelector('.rc-bar-fill').dataset.level).toBe('mid')
  })
  it('raw values beside the chips when asked', () => {
    const { el, cards } = mount()
    cards.render(batter, pitcher, { mode: 'atbat', raw: true })
    expect([...el.querySelectorAll('.rc-batter .rc-raw')].map((r) => r.textContent)).toEqual(['9', '900', ''])
    expect(el.querySelectorAll('.rc-pitcher .rc-raw')[1].textContent).toBe('9/3')
  })
  it('cards never carry the roster button (it is separate)', () => {
    const { el, cards } = mount()
    cards.render(batter, pitcher, { mode: 'timeout' })
    expect(el.querySelector('[data-action=roster]')).toBeNull()
  })
  it('names are text, not HTML', () => {
    const { el, cards } = mount()
    cards.render({ ...batter, name: '<b>x</b>' }, pitcher, { mode: 'atbat' })
    expect(el.querySelector('.rc-batter .rc-name').textContent).toBe('<b>x</b>')
    expect(el.querySelector('.rc-batter b')).toBeNull()
  })
  it('hide fades out, a missing card is left out, destroy empties', () => {
    const { el, cards } = mount()
    cards.render(batter, null, { mode: 'atbat' })
    expect(el.querySelector('.rc-pitcher')).toBeNull()
    cards.hide()
    expect(el.classList.contains('show')).toBe(false)
    cards.destroy()
    expect(el.children).toHaveLength(0)
  })
})

describe('card layout CSS', () => {
  const css = readFileSync('src/styles.css', 'utf8')
  it('side bars are measured against the picture as RetroArch draws it (8:7 pixels: height x 64/49)', () => {
    expect(css).toMatch(/--pic-w:\s*min\(100vw,\s*calc\(var\(--game-h\)\s*\*\s*64\s*\/\s*49\)\)/)
  })
  it('portrait: the game area is exactly the 8:7 picture (no dead band above and below it)', () => {
    expect(css).toMatch(/body\.has-touch #play \{ --game-h: min\(100dvh, calc\(100vw \* 49 \/ 64\)\); \}/)
  })
  it('cards are hidden when there is no room (class set by the ratings module) and scroll if too tall', () => {
    expect(css).toMatch(/\.ratings-cards\.no-room \{ display: none; \}/)
    expect(css).toMatch(/\.rc-card \{[^}]*overflow-y: auto/)
  })
})

describe('runner vs catcher strip', () => {
  const strip = {
    runners: [{ base: '1B', grade: ['Speed', 'A', 185] }, { base: '3B', grade: ['Speed', 'F', 95] }],
    catcher: { name: 'H7', grade: ['Arm', 'C', 4] },
    pitcherHand: 'L',
  }
  const labels = (el) => [...el.querySelectorAll('[aria-label]')].map((x) => x.getAttribute('aria-label'))
  it('shows each runner\'s base and Speed grade, the catcher\'s name and Arm grade, and the pitcher\'s hand', () => {
    const { el, cards } = mount()
    cards.render(batter, pitcher, { raw: false, strip })
    const s = el.querySelector('.rc-runners')
    expect(labels(s)).toEqual(['ON BASE', '1B', '3B', 'C H7', 'ARM', 'P THROWS L'])
    expect([...s.querySelectorAll('.rc-chip')].map((c) => c.textContent)).toEqual(['A', 'F', 'C'])
    expect(s.querySelectorAll('.rc-raw')).toHaveLength(0)
    expect(el.classList.contains('has-runners')).toBe(true)
  })
  it('follows Show raw values; a missing catcher or hand is left out', () => {
    const { el, cards } = mount()
    cards.render(null, null, { raw: true, strip: { ...strip, catcher: null, pitcherHand: null } })
    const s = el.querySelector('.rc-runners')
    expect([...s.querySelectorAll('.rc-raw')].map((x) => x.textContent)).toEqual(['185', '95'])
    expect(labels(s)).toEqual(['ON BASE', '1B', '3B'])
    expect(el.classList.contains('show')).toBe(true)
  })
  it('no strip: no box and no has-runners class', () => {
    const { el, cards } = mount()
    cards.render(batter, pitcher, { raw: false, strip })
    cards.render(batter, pitcher, { raw: false, strip: null })
    expect(el.querySelector('.rc-runners')).toBeNull()
    expect(el.classList.contains('has-runners')).toBe(false)
  })
  it('uses the game font when given one', () => {
    const font = { glyph: () => new Uint8Array(64), has: () => true }
    const drawn = []
    const { el, cards } = mount({ font, drawText: (f, t) => { drawn.push(f === font ? t : null); const x = document.createElement('span'); x.setAttribute('aria-label', t); return x } })
    cards.render(null, null, { strip })
    expect(drawn).toEqual(['ON BASE', '1B', '3B', 'C H7', 'ARM', 'P THROWS L'])
    expect(el.querySelector('.rc-runners')).not.toBeNull()
  })
})

describe('overlays sit above the ratings layer', () => {
  it('.overlay (controls guide, tap to start) has a z-index above the cards, marker, prompt and roster button', () => {
    const css = readFileSync('src/styles.css', 'utf8')
    const z = (sel) => Number(new RegExp(`${sel.replace('.', '\\.')} \\{[^}]*z-index: (\\d+)`).exec(css)?.[1])
    for (const top of ['.overlay', '.guide']) {
      for (const sel of ['.ratings-cards', '.ratings-roster', '.pinch-prompt', '.fielder-marker']) expect(z(top)).toBeGreaterThan(z(sel))
    }
  })
})
