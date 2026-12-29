// Decides when the batter and pitcher cards show, from game-state snapshots (game-state.js) and the time.
// - New batter (side, batting spot or batter slot changed) while at bat: show; hide on the first pitch
//   (pitchInFlight) or after fadeMs, whichever comes first.
// - Timeout: show until play resumes. The same batter does not get a new at-bat card afterwards.
// - Ball in play, between innings, menus: hidden.
export function createCardController({ fadeMs = 5000 } = {}) {
  let lastKey
  let shownAt = 0
  let dismissed = true

  const keyOf = (s) => [s.batting, s.battingSpot, s.batter?.team, s.batter?.slot].join(':')

  return {
    update(state, nowMs) {
      const out = (show, mode) => ({ show, mode: show ? mode : null, batter: state.batter ?? null, pitcher: state.pitcher ?? null })
      if (state.phase === 'timeout') return out(true, 'timeout')
      if (state.phase !== 'atbat') return out(false, null)
      const key = keyOf(state)
      if (key !== lastKey) { lastKey = key; shownAt = nowMs; dismissed = false }
      if (state.pitchInFlight === true || nowMs - shownAt >= fadeMs) dismissed = true
      return out(!dismissed, 'atbat')
    },
  }
}
