// Batter and pitcher cards drawn by the app beside the game picture (never inside it), and the runner vs catcher
// strip. Content comes from view-model.js (batterCard / pitcherCard / runnerStrip). Styles: .ratings-cards in
// src/styles.css. The strip's words are drawn in the game's own font (src/game-font.js; plain text without it).
import { gameText } from '../game-font.js'

function h(tag, cls, text) {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text != null) e.textContent = text
  return e
}

const gradeRow = ([label, grade, raw], showRaw) => {
  const row = h('div', 'rc-row')
  row.append(h('span', 'rc-label', label))
  if (showRaw) row.append(h('span', 'rc-raw', raw == null ? '' : String(raw)))
  const chip = h('span', 'rc-chip', grade)
  chip.dataset.grade = /^[A-F]$/.test(grade) ? grade : 'none'
  row.append(chip)
  return row
}

const lineText = (line) => line.map(([k, v]) => `${k} ${v}`).join(' · ')

function card(kind, title, sub, c, showRaw) {
  const el = h('section', `rc-card rc-${kind}`)
  el.append(h('div', 'rc-title', title), h('div', 'rc-name', c.name), h('div', 'rc-sub', sub), h('div', 'rc-line', lineText(c.line)))
  for (const g of c.grades) el.append(gradeRow(g, showRaw))
  return el
}

const level = (f) => (f > 0.5 ? 'high' : f > 0.25 ? 'mid' : 'low')

const STRIP_COLOR = [255, 255, 255]
const TITLE_COLOR = [169, 180, 200]

export function mountCards(el, { font = null, drawText = gameText } = {}) {
  el.classList.add('ratings-cards')
  let lastKey = null
  const text = (t, color = STRIP_COLOR) => { const x = drawText(font, t, { color, scale: 2 }); x.classList.add('rc-gf'); return x }

  function stripBox(s, showRaw) {
    const box = h('section', 'rc-card rc-runners')
    box.append(text('ON BASE', TITLE_COLOR))
    const row = h('div', 'rc-bases')
    for (const r of s.runners) {
      const item = h('span', 'rc-base')
      item.append(text(r.base))
      const g = gradeRow(r.grade, showRaw)
      g.querySelector('.rc-label').remove()
      item.append(...g.childNodes)
      row.append(item)
    }
    box.append(row)
    if (s.catcher) {
      const c = h('div', 'rc-row')
      const name = h('span', 'rc-label')
      name.append(text(`C ${s.catcher.name}`))
      const g = gradeRow(s.catcher.grade, showRaw)
      g.querySelector('.rc-label').replaceWith(name)
      g.insertBefore(text('ARM', TITLE_COLOR), g.querySelector('.rc-raw') ?? g.querySelector('.rc-chip'))
      box.append(g)
    }
    if (s.pitcherHand) box.append(text(`P THROWS ${s.pitcherHand}`))
    return box
  }

  // mode ('atbat' | 'timeout') is accepted for callers; both look the same (the roster button is separate).
  function render(batter, pitcher, { raw = false, strip = null } = {}) {
    const key = JSON.stringify([batter, pitcher, raw, strip])
    if (key !== lastKey) {
      lastKey = key
      const parts = []
      if (batter) {
        const sub = [batter.position, batter.side && `bats ${batter.side}`].filter(Boolean).join(' · ')
        parts.push(card('batter', 'AT BAT', sub, batter, raw))
      }
      if (pitcher) {
        const p = card('pitcher', 'PITCHING', pitcher.side ? `throws ${pitcher.side}` : '', pitcher, raw)
        if (pitcher.stamina) {
          const bar = h('div', 'rc-bar')
          const fill = h('div', 'rc-bar-fill')
          fill.style.width = `${Math.round(pitcher.stamina.fraction * 100)}%`
          fill.dataset.level = level(pitcher.stamina.fraction)
          bar.append(fill)
          p.append(h('div', 'rc-label rc-stamina', 'STAMINA'), bar)
        }
        parts.push(p)
      }
      if (strip) parts.push(stripBox(strip, raw))
      el.classList.toggle('has-runners', !!strip)
      el.replaceChildren(...parts)
    }
    el.classList.add('show')
  }

  return {
    render,
    hide: () => el.classList.remove('show'),
    destroy: () => { el.replaceChildren(); el.classList.remove('show', 'ratings-cards', 'has-runners'); lastKey = null },
  }
}
