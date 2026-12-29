// Decides when the batter and pitcher cards show, from game-state snapshots (game-state.js) and the time.
// - New batter (side, batting spot or batter slot changed) while at bat: show. Hide at the first pitch, but not
//   before MIN_SHOW_MS after the card appeared; hide after fadeMs if no pitch comes.
// - Leaving the at-bat (ball in play, between innings, menus) hides at once, and for the rest of that at-bat.
// - Timeout: show until play resumes. The same batter does not get a new at-bat card afterwards.
export const MIN_SHOW_MS = 3000 // a card stays at least this long, even if the first pitch comes sooner
export const FADE_MS = 5000 // with no pitch, the card goes after this long

export function createCardController({ fadeMs = FADE_MS, minShowMs = MIN_SHOW_MS } = {}) {
  let lastKey
  let shownAt = 0
  let dismissed = true
  let pitched = false

  const keyOf = (s) => [s.batting, s.battingSpot, s.batter?.team, s.batter?.slot].join(':')

  return {
    update(state, nowMs) {
      const out = (show, mode) => ({ show, mode: show ? mode : null, batter: state.batter ?? null, pitcher: state.pitcher ?? null })
      if (state.phase === 'timeout') return out(true, 'timeout')
      if (state.phase !== 'atbat') { dismissed = true; return out(false, null) }
      const key = keyOf(state)
      if (key !== lastKey) { lastKey = key; shownAt = nowMs; dismissed = false; pitched = false }
      if (state.pitchInFlight === true) pitched = true
      const age = nowMs - shownAt
      if ((pitched && age >= minShowMs) || age >= fadeMs) dismissed = true
      return out(!dismissed, 'atbat')
    },
  }
}
