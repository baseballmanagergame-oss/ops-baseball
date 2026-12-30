// Full roster screen: a dialog with tabs Batting · Fielding · Pitching and a switch between the two teams.
// Rows come from view-model.js rosterRows; grade chips reuse the card styles (.rc-chip, .rc-raw, .rc-bar).
import { rosterRows } from './view-model.js'
import { gameText } from '../game-font.js'

const TAG_COLOR = [255, 214, 102]

const TABS = [['batting', 'Batting'], ['fielding', 'Fielding'], ['pitching', 'Pitching']]
const COLUMNS = {
  batting: ['Pos', 'Name', 'B', 'AVG', 'HR', 'RBI', 'OPS', 'SB-CS', 'CON', 'POW', 'SPD'],
  fielding: ['Pos', 'Name', 'RNG', 'ARM', 'ERR'],
  pitching: ['Name', 'T', 'W-L/SV', 'ERA', 'K', 'WHIP', 'VEL', 'CRV', 'SNK', 'STA'],
}

function h(tag, cls, text) {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text != null) e.textContent = text
  return e
}

function gradeCell([, grade, raw], showRaw) {
  const td = h('td', 'ro-grade')
  if (showRaw) td.append(h('span', 'rc-raw', raw == null ? '' : String(raw)))
  const chip = h('span', 'rc-chip', grade)
  chip.dataset.grade = /^[A-F]$/.test(grade) ? grade : 'none'
  td.append(chip)
  return td
}

function staminaBar(st) {
  const bar = h('div', 'rc-bar')
  const fill = h('div', 'rc-bar-fill')
  fill.style.width = `${Math.round(st.fraction * 100)}%`
  fill.dataset.level = st.fraction > 0.5 ? 'high' : st.fraction > 0.25 ? 'mid' : 'low'
  bar.append(fill)
  return bar
}

function rowEl(tab, r, showRaw, drawTag) {
  const tr = h('tr')
  tr.classList.toggle('current', !!r.current)
  tr.classList.toggle('used', !!r.used)
  const text = (v, cls) => tr.append(h('td', cls, v ?? '—'))
  if (tab !== 'pitching') {
    const pos = h('td', 'ro-pos', r.position ?? '—')
    if (r.outOfPosition) { const m = h('span', 'ro-oop', '*'); m.title = 'Fielding values are the out-of-position ones'; pos.append(m) }
    tr.append(pos)
  }
  const nameCell = h('td', 'ro-namecell')
  nameCell.append(h('span', 'ro-name', r.name ?? '—'))
  if (r.tag) nameCell.append(drawTag(r.tag))
  tr.append(nameCell)
  if (tab === 'batting') { text(r.side); text(r.avg); text(r.hr); text(r.rbi); text(r.ops); text(r.sbcs) }
  if (tab === 'pitching') { text(r.side); text(r.record); text(r.era); text(r.k); text(r.whip) }
  r.grades.forEach((gc, i) => {
    const td = gradeCell(gc, showRaw)
    if (tab === 'pitching' && i === 3 && r.stamina) td.append(staminaBar(r.stamina))
    tr.append(td)
  })
  return tr
}

// teams: [side 0, side 1], each { label, players, stats, grades, posmap, oop, stamina, staminaStart } (16 entries
// per list, index = roster slot). humanTeam / battingTeam: 0 | 1 | null. current: per side { batter, pitcher }
// slots. used: per side a Set of slots taken out, or null when unknown (no greying). font: the game font
// (game-font.js loadGameFont) for the AT BAT / PITCHING tags, or null for plain text.
export function openRoster({ el = document.querySelector('#roster'), teams, humanTeam = null, battingTeam = null, current = [{}, {}], used = null, raw = false, font = null, drawText = gameText, onClose = () => {} }) {
  const drawTag = (text) => {
    const t = drawText(font, text, { color: TAG_COLOR, scale: 2 })
    t.classList.add('ro-tag')
    return t
  }
  let side = humanTeam ?? 0
  let tab = humanTeam != null && battingTeam != null && humanTeam !== battingTeam ? 'pitching' : 'batting'
  let closed = false

  function render() {
    const t = teams[side]
    const head = h('div', 'ro-head')
    const title = h('h2', null, t.label ?? `Team ${side + 1}`)
    const sw = h('button', 'ro-switch', `Show ${teams[1 - side].label ?? `Team ${2 - side}`}`)
    sw.type = 'button'; sw.dataset.action = 'team'
    const shut = h('button', 'ro-close', 'Close')
    shut.type = 'button'; shut.dataset.action = 'close'
    head.append(title, sw, shut)

    const bar = h('div', 'ro-tabs')
    bar.setAttribute('role', 'tablist')
    for (const [id, label] of TABS) {
      const b = h('button', null, label)
      b.type = 'button'; b.dataset.tab = id
      b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(id === tab))
      bar.append(b)
    }

    const rows = rosterRows({ ...t, tab, used: used?.[side] ?? null, current: current?.[side] ?? {} })
    const table = h('table', `ro-table ro-${tab}`)
    const hr = h('tr')
    for (const c of COLUMNS[tab]) hr.append(h('th', null, c))
    const thead = h('thead'); thead.append(hr)
    const tbody = h('tbody')
    for (const r of rows) tbody.append(rowEl(tab, r, raw, drawTag))
    table.append(thead, tbody)
    const wrap = h('div', 'ro-scroll'); wrap.append(table)
    el.replaceChildren(head, bar, wrap)
  }

  function close() {
    if (closed) return
    closed = true
    el.removeEventListener('click', onClick)
    el.removeEventListener('cancel', onCancel)
    if (el._rosterClose === forget) delete el._rosterClose
    if (el.open) { if (el.close) el.close(); else el.removeAttribute('open') }
    onClose()
  }
  function onClick(e) {
    const t = e.target.closest('[data-tab],[data-action]')
    if (!t) return
    if (t.dataset.tab) tab = t.dataset.tab
    else if (t.dataset.action === 'team') side = 1 - side
    else if (t.dataset.action === 'close') return close()
    render()
  }
  function onCancel(e) { e.preventDefault(); close() }

  // A second open while one is showing replaces it (the old one's listeners go).
  el._rosterClose?.()
  const forget = () => { closed = true; el.removeEventListener('click', onClick); el.removeEventListener('cancel', onCancel) }
  el._rosterClose = forget
  el.classList.add('roster')
  el.addEventListener('click', onClick)
  el.addEventListener('cancel', onCancel)
  render()
  if (!el.open) { if (el.showModal) el.showModal(); else el.setAttribute('open', '') }
  return { close }
}
