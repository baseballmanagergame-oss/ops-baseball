// Ratings during play: reads the players once from the unpatched ROM, polls the game's RAM every 100 ms and shows
// the batter / pitcher cards; the Full roster button (time-out screen) pauses the game and opens the roster.
// Only for the recognised R.B.I. ROM (PATCHABLE_CRC). Design: docs/superpowers/specs/2026-12-29-rbi-ratings-display-design.md
import { PATCHABLE_CRC } from '../patches/index.js'
import { PLAYERS_PER_TEAM } from './rbi-layout.js'
import { readPlayers, readPitcherBatting } from './rom-players.js'
import { readGameState } from './game-state.js'
import { computeGrades } from './grades.js'
import { catcherSlot, runnerStrip, batterCard, pitcherCard } from './view-model.js'
import { createCardController } from './card-controller.js'
import { mountCards } from './cards.js'
import { openRoster } from './roster.js'
import { loadGameFont } from '../game-font.js'
import { createPinchDecider, mountPinchPrompt } from './pinch-prompt.js'
import { createFielderMarker } from './fielder-marker.js'
import statsData from '../../data/rbi-stats.json'
import ratingsData from '../../data/rbi-ratings.json'

export const POLL_MS = 100
// How long the app holds Start to call time for the player (several frames, so the game sees it).
export const PRESS_MS = 100
const POSITIONS = 8
const PICTURE_ASPECT = 64 / 49 // RetroArch draws NES pixels 8:7 wide: picture width = height x 64/49
const CARD_BAR_PX = 150 // side bar needed for a card
const BUTTON_BAR_PX = 76 // side bar needed for the roster button
const BUTTON_ROW_PX = 44 // free strip above the picture needed for the button (portrait without touch controls)

// Where the cards and the roster button fit without covering the game picture or the touch controls.
// gameH: height of the game area (#play .stage); touch: touch controls shown.
export function roomFor({ width, height, gameH, touch }) {
  if (width > height) {
    const bar = (width - Math.min(width, gameH * PICTURE_ASPECT)) / 2
    return { cards: bar >= CARD_BAR_PX, rosterButton: bar >= BUTTON_BAR_PX }
  }
  if (touch) return { cards: true, rosterButton: true } // below the game, beside Select/Start
  const picH = Math.min(gameH, width / PICTURE_ASPECT)
  return { cards: false, rosterButton: (gameH - picH) / 2 >= BUTTON_ROW_PX }
}

function measureDom() {
  const stage = document.querySelector('#play .stage')
  return { width: innerWidth, height: innerHeight, gameH: stage?.clientHeight || innerHeight, touch: document.body.classList.contains('has-touch') }
}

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

// onRoster(open): told when the roster screen opens (true) and closes (false), so the app can hold game input.
export function startRatings({
  emu, romBytes, crc, settings = {}, onRoster = () => {}, now = () => Date.now(), measure = measureDom,
  el = document.querySelector('#ratings-cards'), rosterEl = document.querySelector('#roster'),
  rosterBtn = document.querySelector('#ratings-roster'), promptEl = document.querySelector('#pinch-prompt'),
  canAsk = () => true, // false while something else is over the game (pause menu, controls guide, start overlay)
  markerEl = document.querySelector('#fielder-marker'), canvas = document.querySelector('#play .stage canvas'), // Nostalgist renames the canvas's id
  assist = false, // assisted fielding is on in this game (the marker needs its CTRL byte)
}) {
  const none = { stop() {}, setSettings() {}, canOpenRoster: () => false, openRoster() {}, rosterOpen: () => false, promptOpen: () => false, promptInput: () => false, takesUp: () => false }
  if (crc !== PATCHABLE_CRC || !el) return none

  let opts = { cards: true, raw: false, pinch: true, marker: true, runners: true, ...settings }
  const players = readPlayers(romBytes)
  const all = { players, grades: computeGrades(players, ratingsData, { pitcherBatting: readPitcherBatting(romBytes) }) }
  const font = loadGameFont(romBytes)
  const hitterSpeeds = players.filter((p) => p.role !== 'pitcher').map((p) => p.speed) // the Speed grade's population
  const teams = new Map()
  const team = (t) => { if (!teams.has(t)) teams.set(t, teamData(t, all)); return teams.get(t) }

  const controller = createCardController()
  let last = null // latest game state, for the roster
  let busy = false
  let stopped = false
  let roster = null // the open roster screen

  const cards = mountCards(el, { font })

  // Fielder marker: every animation frame, from the RAM found by the last poll (reads go to the live heap).
  let liveRam = null
  const marker = markerEl && canvas
    ? createFielderMarker({ el: markerEl, canvas, assist, enabled: () => opts.marker && !roster, getRead: () => liveRam?.read ?? null })
    : null
  const nextFrame = globalThis.requestAnimationFrame?.bind(globalThis) ?? ((f) => setTimeout(f, 16))
  const cancelFrame = globalThis.cancelAnimationFrame?.bind(globalThis) ?? clearTimeout
  let frameId = null
  const onFrame = () => { if (stopped) return; frameId = nextFrame(onFrame); try { marker.update() } catch { marker.hide() } }
  if (marker) frameId = nextFrame(onFrame)

  // Pinch-hit prompt (onRoster(true / false) also brackets it, so held buttons are let go while it is up).
  const pinch = createPinchDecider()
  let pressTimer = null
  const prompt = promptEl ? mountPinchPrompt(promptEl, { font, onAnswer }) : null
  function onAnswer(yes) {
    onRoster(false)
    if (stopped) return
    emu.resume()
    if (!yes) return
    // Call time for the player: R.B.I. takes a timeout only from pad 1's Start, in every mode.
    emu.down('start', 1)
    pressTimer = setTimeout(() => { pressTimer = null; emu.up('start', 1) }, PRESS_MS)
  }
  function askPinch(s) {
    if (!prompt || stopped || roster || prompt.isOpen()) return
    // Not consumed while it cannot ask: the next poll asks if the first pitch still has not come.
    if (!pinch.update(s) || !opts.pinch || !canAsk()) return
    pinch.answered()
    emu.pause()
    onRoster(true)
    prompt.show()
  }
  const onBtn = () => showRoster()
  rosterBtn?.addEventListener('click', onBtn)
  // The roster opens on the TIME screen and on a substitution screen the game requires (no timeout).
  const ROSTER_PHASES = new Set(['timeout', 'substitution'])
  const canOpenRoster = () => !stopped && !roster && ROSTER_PHASES.has(last?.phase) && !last.teams.includes(null)

  function showRoster() {
    if (!canOpenRoster()) return
    emu.pause()
    onRoster(true)
    const s = last
    const fielding = s.batting == null ? null : 1 - s.batting
    const current = [0, 1].map((side) => ({
      batter: side === s.batting ? s.batter?.slot ?? null : null,
      pitcher: side === fielding ? s.pitcher?.slot ?? null : null,
    }))
    const sides = [0, 1].map((side) => ({
      ...team(s.teams[side]),
      lineupPitcher: s.pitchers?.[side]?.slot ?? 12,
      stamina: side === fielding ? s.stamina : null,
      staminaStart: side === fielding ? s.staminaStart : null,
    }))
    roster = openRoster({
      el: rosterEl, teams: sides, humanTeam: s.humanTeam, battingTeam: s.batting, current, used: s.used, raw: opts.raw, font,
      onClose: () => { roster = null; onRoster(false); if (!stopped) emu.resume() },
    })
    if (rosterBtn) rosterBtn.hidden = true
  }

  function draw(s) {
    const out = controller.update(s, now())
    const room = measure()
    const fit = roomFor(room)
    if (rosterBtn) rosterBtn.hidden = !(fit.rosterButton && canOpenRoster())
    el.classList.toggle('no-room', !fit.cards)
    if (!(opts.cards || opts.runners) || !out.show || !fit.cards) return cards.hide()
    const b = s.batter, p = s.pitcher
    const bc = opts.cards && b?.team != null && b.slot != null ? batterCard({ ...team(b.team), slot: b.slot, spot: s.battingSpot }) : null
    const pc = opts.cards && p?.team != null && p.slot != null ? pitcherCard({ ...team(p.team), slot: p.slot, stamina: s.stamina, staminaStart: s.staminaStart }) : null
    const strip = opts.runners ? stripFor(s) : null
    if (!bc && !pc && !strip) return cards.hide()
    cards.render(bc, pc, { mode: out.mode, raw: opts.raw, strip })
  }

  // Runner vs catcher: runners' speed values from RAM (no names: the game keeps none), the fielding team's catcher
  // from its live lineup, the pitcher's throwing hand.
  function stripFor(s) {
    const fielding = s.batting == null ? null : 1 - s.batting
    const ft = fielding == null ? null : s.teams[fielding]
    const t = ft == null ? null : team(ft)
    const slot = t ? catcherSlot(s.lineups?.[fielding], t.posmap) : null
    const p = s.pitcher
    const hand = p?.team != null && p.slot != null ? team(p.team).players[p.slot]?.throws ?? null : null
    return runnerStrip({ runners: s.runners, hitterSpeeds, catcher: slot == null ? null : { players: t.players, grades: t.grades, slot }, pitcherHand: hand })
  }

  async function tick() {
    if (busy || stopped) return
    busy = true
    try {
      const ram = await emu.ram()
      if (stopped) return
      liveRam = ram
      if (!ram) { last = null; cards.hide(); if (rosterBtn) rosterBtn.hidden = true; return }
      last = readGameState(ram.dump(), { players })
      draw(last)
      askPinch(last)
    } catch {
      cards.hide() // never let a bad read reach the game
      if (rosterBtn) rosterBtn.hidden = true
    } finally {
      busy = false
    }
  }

  const timer = setInterval(tick, POLL_MS)
  return {
    setSettings(s) { opts = { ...opts, ...s }; if (last) draw(last) },
    canOpenRoster,
    openRoster: showRoster,
    rosterOpen: () => !!roster,
    promptOpen: () => !!prompt?.isOpen(),
    promptInput: (button) => !!prompt?.input(button),
    // While the app holds pad 1's Start for YES, the player's own Start release (e.g. Start answered YES) is
    // dropped, so it cannot cut that press short.
    takesUp: (button, player) => pressTimer != null && button === 'start' && player === 1,
    stop() {
      stopped = true
      clearInterval(timer)
      prompt?.destroy()
      if (frameId != null) cancelFrame(frameId)
      marker?.hide()
      if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; emu.up('start', 1) }
      roster?.close()
      cards.destroy()
      el.classList.remove('no-room')
      rosterBtn?.removeEventListener('click', onBtn)
      if (rosterBtn) rosterBtn.hidden = true
    },
  }
}
