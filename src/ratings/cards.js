// Batter and pitcher cards drawn by the app beside the game picture (never inside it).
// Content comes from view-model.js (batterCard / pitcherCard). Styles: .ratings-cards in src/styles.css.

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

export function mountCards(el, { onRoster = () => {} } = {}) {
  el.classList.add('ratings-cards')
  let lastKey = null

  function render(batter, pitcher, { mode = 'atbat', raw = false } = {}) {
    const key = JSON.stringify([batter, pitcher, mode, raw])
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
      if (mode === 'timeout') {
        const btn = h('button', 'rc-roster', 'Full roster')
        btn.type = 'button'
        btn.dataset.action = 'roster'
        btn.addEventListener('click', () => onRoster())
        if (parts[0]) parts[0].append(btn)
        else parts.push(btn)
      }
      el.replaceChildren(...parts)
    }
    el.classList.add('show')
  }

  return {
    render,
    hide: () => el.classList.remove('show'),
    destroy: () => { el.replaceChildren(); el.classList.remove('show', 'ratings-cards'); lastKey = null },
  }
}
