// Ratings during play: reads the players once from the unpatched ROM, polls the game's RAM every 100 ms and shows
// the batter / pitcher cards; the Full roster button (time-out screen) pauses the game and opens the roster.
// Only for the recognised R.B.I. ROM (PATCHABLE_CRC). Design: docs/superpowers/specs/2026-12-29-rbi-ratings-display-design.md
import { PATCHABLE_CRC } from '../patches/index.js'
import { PLAYERS_PER_TEAM } from './rbi-layout.js'
import { readPlayers } from './rom-players.js'
import { readGameState } from './game-state.js'
import { computeGrades } from './grades.js'
import { batterCard, pitcherCard } from './view-model.js'
import { createCardController } from './card-controller.js'
import { mountCards } from './cards.js'
import { openRoster } from './roster.js'
import statsData from '../../data/rbi-stats.json'
import ratingsData from '../../data/rbi-ratings.json'

export const POLL_MS = 100
const POSITIONS = 8

// One team's data (index = R.B.I. team slot 0-9): every list holds that team's 16 roster slots.
function teamData(t, all) {
  const cut = (list) => list.slice(t * PLAYERS_PER_TEAM, (t + 1) * PLAYERS_PER_TEAM)
  const season = statsData.teams?.[t]
  return {
    label: season ? season.replace('_', ' ') : `Team ${t + 1}`,
    players: cut(all.players),
    stats: cut(statsData.players),
    grades: cut(all.grades),
    posmap: ratingsData.posmap.slice(t * POSITIONS, (t + 1) * POSITIONS),
    oop: cut(ratingsData.oop),
  }
}

export function startRatings({ emu, romBytes, crc, settings = {}, el = document.querySelector('#ratings-cards'), rosterEl = document.querySelector('#roster'), now = () => Date.now() }) {
  if (crc !== PATCHABLE_CRC || !el) return { stop() {}, setSettings() {} }

  let opts = { cards: true, raw: false, ...settings }
  const players = readPlayers(romBytes)
  const all = { players, grades: computeGrades(players, ratingsData) }
  const teams = new Map()
  const team = (t) => { if (!teams.has(t)) teams.set(t, teamData(t, all)); return teams.get(t) }

  const controller = createCardController()
  let last = null // latest game state, for the roster
  let busy = false
  let stopped = false
  let roster = null // the open roster screen

  const cards = mountCards(el, { onRoster: showRoster })

  function showRoster() {
    if (!last || roster || last.teams.includes(null)) return
    emu.pause()
    const s = last
    const fielding = s.batting == null ? null : 1 - s.batting
    const current = [0, 1].map((side) => ({
      batter: side === s.batting ? s.batter?.slot ?? null : null,
      pitcher: side === fielding ? s.pitcher?.slot ?? null : null,
    }))
    const sides = [0, 1].map((side) => ({
      ...team(s.teams[side]),
      stamina: side === fielding ? s.stamina : null,
      staminaStart: side === fielding ? s.staminaStart : null,
    }))
    roster = openRoster({
      el: rosterEl, teams: sides, humanTeam: s.humanTeam, battingTeam: s.batting, current, used: s.used, raw: opts.raw,
      onClose: () => { roster = null; if (!stopped) emu.resume() },
    })
  }

  function draw(s) {
    const out = controller.update(s, now())
    if (!opts.cards || !out.show) return cards.hide()
    const b = s.batter, p = s.pitcher
    const bc = b?.team != null && b.slot != null ? batterCard({ ...team(b.team), slot: b.slot, spot: s.battingSpot }) : null
    const pc = p?.team != null && p.slot != null ? pitcherCard({ ...team(p.team), slot: p.slot, stamina: s.stamina, staminaStart: s.staminaStart }) : null
    if (!bc && !pc && out.mode !== 'timeout') return cards.hide()
    cards.render(bc, pc, { mode: out.mode, raw: opts.raw })
  }

  async function tick() {
    if (busy || stopped) return
    busy = true
    try {
      const ram = await emu.ram()
      if (stopped) return
      if (!ram) { last = null; cards.hide(); return }
      last = readGameState(ram.dump(), { players })
      draw(last)
    } catch {
      cards.hide() // never let a bad read reach the game
    } finally {
      busy = false
    }
  }

  const timer = setInterval(tick, POLL_MS)
  return {
    setSettings(s) { opts = { ...opts, ...s }; if (last) draw(last) },
    stop() { stopped = true; clearInterval(timer); roster?.close(); cards.destroy() },
  }
}
