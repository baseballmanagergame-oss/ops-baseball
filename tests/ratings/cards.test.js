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
  it('timeout mode adds the Full roster button, which calls onRoster', () => {
    const onRoster = vi.fn()
    const { el, cards } = mount({ onRoster })
    cards.render(batter, pitcher, { mode: 'atbat' })
    expect(el.querySelector('[data-action=roster]')).toBeNull()
    cards.render(batter, pitcher, { mode: 'timeout' })
    const btn = el.querySelector('[data-action=roster]')
    expect(btn.textContent).toBe('Full roster')
    btn.click()
    expect(onRoster).toHaveBeenCalled()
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
  it('cards are hidden in landscape when the bars are too narrow (below 7:4)', () => {
    expect(css).toMatch(/@media \(orientation: landscape\) and \(max-aspect-ratio: 7\/4\) \{ \.ratings-cards \{ display: none; \} \}/)
  })
})
