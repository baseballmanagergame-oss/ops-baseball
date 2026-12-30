import { describe, it, expect, vi, beforeEach } from 'vitest'
import { openRoster } from '../../src/ratings/roster.js'

const g = (grade, raw) => ({ grade, raw })
const team = (n) => {
  const players = Array.from({ length: 16 }, (_, s) => (s < 12
    ? { team: n, slot: s, role: s < 8 ? 'hitter' : 'bench', name: `T${n}H${s}`, bats: 'R' }
    : { team: n, slot: s, role: 'pitcher', name: `T${n}P${s}`, throws: 'L' }))
  const stats = Array.from({ length: 16 }, (_, s) => (s < 12 ? { avg: 0.3, hr: 10, rbi: 50, ops: 0.8, sb: 3, cs: 1, pos: 'LF' } : { w: 10, l: 5, sv: 2, era: 3.5, k: 100, whip: 1.2 }))
  const grades = Array.from({ length: 16 }, (_, s) => (s < 12
    ? { contact: g('A', 3), power: g('B', 800), speed: g('C', 120), range: g('B', 4), arm: g('C', 0), error: g('D', 9) }
    : { velocity: g('A', 200), curve: g('B', '9/3'), sinker: g('C', 5), stamina: g('A', 50) }))
  return { label: `Team ${n}`, players, stats, grades, posmap: [8, 3, 6, 2, 7, 5, 1, 4], oop: players.map((_, s) => s === 2), stamina: 20, staminaStart: 40 }
}
const teams = [team(0), team(1)]
let dialog
beforeEach(() => { document.body.innerHTML = '<dialog id="roster"></dialog>'; dialog = document.querySelector('#roster') })
const open = (o = {}) => openRoster({ el: dialog, teams, humanTeam: 0, battingTeam: 0, current: [{ batter: 3 }, { pitcher: 12 }], used: null, raw: false, onClose: () => {}, ...o })
const tabs = () => [...dialog.querySelectorAll('[data-tab]')]
const activeTab = () => dialog.querySelector('[data-tab][aria-selected=true]').dataset.tab
const heads = () => [...dialog.querySelectorAll('thead th')].map((t) => t.textContent)
const names = () => [...dialog.querySelectorAll('tbody tr')].map((r) => r.querySelector('.ro-name').textContent)
const tags = () => [...dialog.querySelectorAll('tbody tr')].map((r) => r.querySelector('.ro-tag')?.getAttribute('aria-label') ?? null)

describe('roster screen', () => {
  it('tabs are always Batting, Fielding, Pitching', () => {
    open({ battingTeam: 1 })
    expect(tabs().map((t) => t.textContent)).toEqual(['Batting', 'Fielding', 'Pitching'])
  })
  it('opens on Batting when the human team bats, Pitching when it fields, Batting when no human', () => {
    open(); expect(activeTab()).toBe('batting')
    open({ battingTeam: 1 }); expect(activeTab()).toBe('pitching')
    open({ humanTeam: null, battingTeam: 1 }); expect(activeTab()).toBe('batting')
  })
  it('batting columns and rows', () => {
    open()
    expect(heads()).toEqual(['Pos', 'Name', 'B', 'AVG', 'HR', 'RBI', 'OPS', 'SB-CS', 'CON', 'POW', 'SPD'])
    expect(names()).toHaveLength(16) // 12 hitters and the 4 pitchers
    expect(dialog.querySelector('tbody tr').textContent).toContain('.300')
    expect(names()[8]).toBe('T0P12') // the team's pitcher in the game bats 9th
  })
  it('batting lists the team\'s pitcher in the game ninth', () => {
    openRoster({ el: dialog, teams: [{ ...teams[0], lineupPitcher: 13 }, teams[1]], humanTeam: 0, battingTeam: 0 })
    expect(names().slice(8, 9)).toEqual(['T0P13'])
    expect(names().slice(13)).toEqual(['T0P12', 'T0P14', 'T0P15'])
  })
  it('fielding columns with the out-of-position mark', () => {
    open(); dialog.querySelector('[data-tab=fielding]').click()
    expect(heads()).toEqual(['Pos', 'Name', 'RNG', 'ARM', 'ERR'])
    const rows = dialog.querySelectorAll('tbody tr')
    expect(rows[2].querySelector('.ro-oop')).not.toBeNull()
    expect(rows[1].querySelector('.ro-oop')).toBeNull()
  })
  it('pitching columns, live stamina bar on the pitcher in the game', () => {
    open({ humanTeam: 1, battingTeam: 0 })
    expect(heads()).toEqual(['Name', 'T', 'W-L/SV', 'ERA', 'K', 'WHIP', 'VEL', 'CRV', 'SNK', 'STA'])
    expect(names()).toEqual(['T1P12', 'T1P13', 'T1P14', 'T1P15'])
    const rows = dialog.querySelectorAll('tbody tr')
    expect(rows[0].querySelector('.rc-bar-fill').style.width).toBe('50%')
    expect(rows[1].querySelector('.rc-bar')).toBeNull()
    expect(rows[2].textContent).toContain('SV 2')
  })
  it('opens on the human team (team 0 if none) and switches team', () => {
    open({ humanTeam: 1, battingTeam: 1 }); expect(names()[0]).toBe('T1H0')
    open({ humanTeam: null }); expect(names()[0]).toBe('T0H0')
    dialog.querySelector('[data-action=team]').click()
    expect(names()[0]).toBe('T1H0')
    expect(dialog.textContent).toContain('Team 1')
  })
  it('highlights the current batter and pitcher', () => {
    open()
    const rows = dialog.querySelectorAll('tbody tr')
    expect([...rows].map((r) => r.classList.contains('current'))).toEqual(rows.length ? [...rows].map((_, i) => i === 3) : [])
    dialog.querySelector('[data-action=team]').click(); dialog.querySelector('[data-tab=pitching]').click()
    expect(dialog.querySelector('tbody tr').classList.contains('current')).toBe(true)
  })
  it('tags the batter AT BAT and the pitcher in the game PITCHING, on both teams\' tabs', () => {
    open({ current: [{ batter: 3 }, { pitcher: 12 }] })
    expect(tags().filter(Boolean)).toEqual(['AT BAT'])
    expect(tags()[3]).toBe('AT BAT')
    dialog.querySelector('[data-action=team]').click() // the fielding team, batting tab: his pitcher bats 9th
    expect(tags()[8]).toBe('PITCHING')
    dialog.querySelector('[data-tab=pitching]').click()
    expect(tags()).toEqual(['PITCHING', null, null, null])
  })
  it('draws the tags with the game font when given one, plain text otherwise', () => {
    const font = { glyph: () => new Uint8Array(64), has: () => true }
    const drawn = []
    open({ font, drawText: (f, text) => { drawn.push([f, text]); const s = document.createElement('span'); s.setAttribute('aria-label', text); return s } })
    expect(drawn).toEqual([[font, 'AT BAT']])
    open()
    expect(dialog.querySelector('.ro-tag').textContent).toBe('AT BAT')
  })
  it('greys used players when used is given, not when null', () => {
    open({ used: [new Set([5]), new Set()] })
    expect(dialog.querySelectorAll('tbody tr')[5].classList.contains('used')).toBe(true)
    open({ used: null })
    expect(dialog.querySelectorAll('tbody tr.used')).toHaveLength(0)
  })
  it('raw values beside the grades when asked', () => {
    open({ raw: true })
    expect(dialog.querySelector('tbody tr .rc-raw').textContent).toBe('3')
    open({ raw: false })
    expect(dialog.querySelector('tbody tr .rc-raw')).toBeNull()
  })
  it('close button closes and calls onClose once', () => {
    const onClose = vi.fn()
    const r = open({ onClose })
    expect(dialog.open).toBe(true)
    dialog.querySelector('[data-action=close]').click()
    expect(dialog.open).toBe(false)
    r.close()
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(dialog._rosterClose).toBeUndefined()
  })
})
