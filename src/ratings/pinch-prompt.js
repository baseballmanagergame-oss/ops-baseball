// Pinch-hit prompt: late in the game, when a human team's pitcher steps in to bat, the app pauses and asks
// "PINCH HIT?" before the first pitch. YES calls time for the player (index.js presses Start), NO lets him bat.
import { gameText } from '../game-font.js'

export const PINCH_FROM_INNING = 7
const FIRST_PITCHER_SLOT = 12
const WAITING_FOR_PITCH = 7 // raw phase: batter in the box, no pitch yet

// Decides when to ask, from game-state snapshots: once per at-bat (same key as the cards: side, spot, batter),
// only while the first pitch has not come. update() returns true when the prompt should open now.
export function createPinchDecider({ fromInning = PINCH_FROM_INNING } = {}) {
  let lastKey
  let done = true
  const keyOf = (s) => [s.batting, s.battingSpot, s.batter?.team, s.batter?.slot].join(':')
  return {
    update(s) {
      if (s.phase !== 'atbat') return false
      const key = keyOf(s)
      if (key !== lastKey) { lastKey = key; done = false }
      if (s.rawPhase !== WAITING_FOR_PITCH || s.pitchInFlight) done = true // a pitch has come: too late
      if (done) return false
      const ask = s.batter?.slot != null && s.batter.slot >= FIRST_PITCHER_SLOT && s.inning != null && s.inning >= fromInning &&
        s.batting != null && s.humanSides?.[s.batting] === true
      if (!ask) done = true
      return ask
    },
    answered() { done = true },
  }
}

const TITLE_COLOR = [255, 214, 102]
const YES_KEYS = new Set(['Enter', 'NumpadEnter', 'KeyY'])
const NO_KEYS = new Set(['Escape', 'KeyN'])

// The prompt box in `el`. onAnswer(true | false) is called once per show(). input(button) takes a game
// button while open (A / Start = yes, B / Select = no) and returns whether it was taken.
export function mountPinchPrompt(el, { font = null, onAnswer = () => {}, drawText = gameText } = {}) {
  let open = false
  el.classList.add('pinch-prompt')
  el.setAttribute('role', 'dialog')
  el.setAttribute('aria-label', 'Pinch hit?')
  el.hidden = true

  const title = drawText(font, 'PINCH HIT?', { color: TITLE_COLOR, scale: 3 })
  title.classList.add('pp-title')
  const button = (answer, word, keys) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.dataset.answer = answer
    const w = drawText(font, word, { color: [255, 255, 255], scale: 2 })
    w.classList.add('pp-word')
    const k = document.createElement('small')
    k.textContent = keys
    b.append(w, k)
    return b
  }
  const row = document.createElement('div')
  row.className = 'pp-buttons'
  row.append(button('yes', 'YES', 'A · Enter'), button('no', 'NO', 'B · Esc'))
  el.replaceChildren(title, row)

  function answer(yes) {
    if (!open) return
    open = false
    el.hidden = true
    onAnswer(yes)
  }
  const onClick = (e) => {
    const b = e.target.closest('[data-answer]')
    if (b) answer(b.dataset.answer === 'yes')
  }
  // Capture phase on window: runs before the game keyboard, and stops these keys reaching it (or the menu).
  const onKey = (e) => {
    if (!open) return
    const yes = YES_KEYS.has(e.code), no = NO_KEYS.has(e.code)
    if (!yes && !no) return
    e.preventDefault()
    e.stopImmediatePropagation()
    if (!e.repeat) answer(yes)
  }
  el.addEventListener('click', onClick)
  window.addEventListener('keydown', onKey, true)

  return {
    show() { open = true; el.hidden = false; el.querySelector('[data-answer=yes]')?.focus?.() },
    isOpen: () => open,
    input(b) {
      if (!open) return false
      if (b === 'a' || b === 'start') answer(true)
      else if (b === 'b' || b === 'select') answer(false)
      return true
    },
    destroy() {
      open = false
      el.hidden = true
      el.removeEventListener('click', onClick)
      window.removeEventListener('keydown', onKey, true)
    },
  }
}
