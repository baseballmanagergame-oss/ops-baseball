import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPinchDecider, mountPinchPrompt, PINCH_FROM_INNING } from '../../src/ratings/pinch-prompt.js'

// A game-state snapshot (game-state.js shape): team A (side 0) bats, human on side 0.
const st = (o = {}) => ({
  phase: 'atbat', rawPhase: 7, pitchInFlight: false, batting: 0, battingSpot: 9, inning: 7,
  batter: { team: 3, slot: 12 }, humanSides: [true, false], ...o,
})

describe('createPinchDecider', () => {
  it('asks from the 7th inning when a human team\'s pitcher steps in, before the first pitch', () => {
    expect(PINCH_FROM_INNING).toBe(7)
    expect(createPinchDecider().update(st())).toBe(true)
    expect(createPinchDecider().update(st({ inning: 9 }))).toBe(true)
    expect(createPinchDecider().update(st({ inning: 12 }))).toBe(true) // extra innings
  })
  it('does not ask before the 7th, for a position player, for the computer\'s batter, or mid-pitch', () => {
    expect(createPinchDecider().update(st({ inning: 6 }))).toBe(false)
    expect(createPinchDecider().update(st({ batter: { team: 3, slot: 11 } }))).toBe(false)
    expect(createPinchDecider().update(st({ batting: 1 }))).toBe(false)
    expect(createPinchDecider().update(st({ rawPhase: 8, pitchInFlight: true }))).toBe(false)
    expect(createPinchDecider().update(st({ phase: 'timeout' }))).toBe(false)
    expect(createPinchDecider().update(st({ inning: null }))).toBe(false)
    expect(createPinchDecider().update(st({ humanSides: [false, false] }))).toBe(false) // WATCH
  })
  it('2P: either batting team (both pads human)', () => {
    expect(createPinchDecider().update(st({ batting: 1, humanSides: [true, true] }))).toBe(true)
  })
  it('once per at-bat: not again after an answer, a timeout, or once a pitch was thrown', () => {
    const d = createPinchDecider()
    expect(d.update(st())).toBe(true)
    d.answered()
    expect(d.update(st())).toBe(false)
    expect(d.update(st({ phase: 'timeout' }))).toBe(false)
    expect(d.update(st())).toBe(false)
    // the same pitcher comes up again three innings later: a new at-bat
    d.update(st({ battingSpot: 1, batter: { team: 3, slot: 0 } }))
    expect(d.update(st({ inning: 9 }))).toBe(true)
    const e = createPinchDecider()
    expect(e.update(st({ rawPhase: 8, pitchInFlight: true }))).toBe(false)
    expect(e.update(st())).toBe(false) // back to 7 after the first pitch: too late
  })
  it('not when the at-bat was first seen after its first pitch', () => {
    const d = createPinchDecider()
    expect(d.update(st({ rawPhase: 12, pitchInFlight: false }))).toBe(false) // a called pitch shown: pitched
    expect(d.update(st())).toBe(false)
  })
})

describe('mountPinchPrompt', () => {
  let el, answers
  beforeEach(() => { document.body.innerHTML = '<div id="pinch" hidden></div>'; el = document.querySelector('#pinch'); answers = [] })
  const mount = () => mountPinchPrompt(el, { font: null, onAnswer: (yes) => answers.push(yes) })

  it('shows PINCH HIT? with YES and NO and the keys for each', () => {
    const p = mount()
    p.show()
    expect(el.hidden).toBe(false)
    expect(p.isOpen()).toBe(true)
    expect(el.querySelector('.pp-title').getAttribute('aria-label')).toBe('PINCH HIT?')
    expect(el.querySelector('[data-answer=yes]').textContent).toMatch(/YES/)
    expect(el.querySelector('[data-answer=no]').textContent).toMatch(/NO/)
    expect(el.textContent).toMatch(/A.*Enter/)
    expect(el.textContent).toMatch(/B.*Esc/)
  })
  it('YES / NO buttons answer once and close', () => {
    const p = mount()
    p.show(); el.querySelector('[data-answer=yes]').click()
    expect(answers).toEqual([true]); expect(el.hidden).toBe(true); expect(p.isOpen()).toBe(false)
    el.querySelector('[data-answer=no]').click()
    expect(answers).toEqual([true])
    p.show(); el.querySelector('[data-answer=no]').click()
    expect(answers).toEqual([true, false])
  })
  it('game buttons answer: A or Start = yes, B or Select = no; others are ignored', () => {
    const p = mount()
    p.show(); expect(p.input('up')).toBe(true); expect(answers).toEqual([])
    p.input('a'); p.show(); p.input('start'); p.show(); p.input('b'); p.show(); p.input('select')
    expect(answers).toEqual([true, true, false, false])
    expect(p.input('a')).toBe(false) // closed: not taken
  })
  it('keys: Enter or Y = yes, Escape or N = no, and they go no further', () => {
    const p = mount()
    const later = vi.fn()
    window.addEventListener('keydown', later)
    const key = (code) => window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code, cancelable: true }))
    p.show(); key('Enter'); p.show(); key('KeyN'); p.show(); key('Escape'); p.show(); key('KeyY')
    expect(answers).toEqual([true, false, false, true])
    expect(later).not.toHaveBeenCalled()
    key('Escape') // closed: passes on
    expect(later).toHaveBeenCalledTimes(1)
    window.removeEventListener('keydown', later)
    p.destroy()
  })
  it('destroy hides it and drops the key listener', () => {
    const p = mount()
    p.show(); p.destroy()
    expect(el.hidden).toBe(true)
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter' }))
    expect(answers).toEqual([])
  })
})
