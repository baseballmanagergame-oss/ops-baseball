import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { makeTestRom } from '../fixtures/make-test-rom.js'
import { PLAYER_TABLE, RECORD_SIZE, RAM, PLAYING_MODE, PITCHER_BATTING, LDA_IMMEDIATE, FIELD } from '../../src/ratings/rbi-layout.js'
import { ASSIST } from '../../src/patches/assist-fielding.js'
import ratingsJson from '../../data/rbi-ratings.json'
import { PATCHABLE_CRC } from '../../src/patches/index.js'
import { startRatings as start, roomFor, PRESS_MS } from '../../src/ratings/index.js'

// Wide landscape with room for cards and the roster button unless a test says otherwise.
const WIDE = () => ({ width: 915, height: 412, gameH: 412, touch: true })
const startRatings = (o) => start({ measure: WIDE, ...o })

// Synthetic ROM: team 3 slot 2 is a hitter whose name starts "AB"; team 7 slot 12 a pitcher "CD".
function rom() {
  const r = makeTestRom({ prgBanks: 4, chrBanks: 4, mapper: 4, fill: 0 })
  const at = (t, s) => PLAYER_TABLE + (t * 16 + s) * RECORD_SIZE
  r.set([0x0a, 0x0b, 0x24, 0x24, 0x24, 0x24], at(3, 2) + 1)
  r.set([0x0c, 0x0d, 0x24, 0x24, 0x24, 0x24], at(7, 12) + 1)
  r[at(7, 12) + 13] = 40
  return r
}
// Team 3 (side 0) bats, batter slot 2 in spot 3; team 7 (side 1) pitches with slot 12.
function mem({ phase = 7, spot = 3, timeout = 0, batter = 2, inning = 1 } = {}) {
  const m = new Uint8Array(0x800)
  m[RAM.mode] = PLAYING_MODE; m[RAM.phase] = phase; m[RAM.battingSide] = 0
  m[RAM.teams[0]] = 3; m[RAM.teams[1]] = 7
  m[RAM.battingSpot[0]] = spot
  m[RAM.batterRecord[0]] = batter; m[RAM.pitcherRecord[1]] = 12
  m[RAM.inning] = inning
  m[RAM.stamina[1]] = 20
  m[RAM.timeout] = timeout
  m[RAM.controller[0]] = 0; m[RAM.controller[1]] = 0x80
  return m
}
function fakeEmu(script) {
  let i = 0
  return {
    ram: vi.fn(async () => { const m = script[Math.min(i++, script.length - 1)]; return m && { dump: () => m, read: (a) => m[a] } }),
    pause: vi.fn(), resume: vi.fn(), down: vi.fn(), up: vi.fn(),
  }
}
const cards = () => document.querySelector('#ratings-cards')
const tick = async (ms = 100) => { await vi.advanceTimersByTimeAsync(ms) }

beforeEach(() => {
  vi.useFakeTimers()
  document.body.innerHTML = '<button id="ratings-roster" hidden></button><div id="ratings-cards"></div><dialog id="roster"></dialog><div id="pinch-prompt" hidden></div><div id="play"><div class="stage"><canvas id="screen"></canvas></div></div><div id="fielder-marker" hidden></div>'
})
afterEach(() => vi.useRealTimers())

describe('runner vs catcher strip', () => {
  // Team 3 bats (side 0), team 7 fields (side 1) with its catcher in his posmap spot.
  const withRunner = () => {
    const m = mem()
    m[RAM.bases[0]] = 1; m[RAM.runnerSpeed[0]] = 0x88
    const cSpot = ratingsJson.posmap[7 * 8] // team 7's catcher spot
    for (let slot = 0; slot < 16; slot++) m[RAM.lineup[1] + slot] = 0
    m[RAM.lineup[1] + 5] = cSpot // slot 5 holds that spot (as after a substitution)
    return m
  }
  const strip = () => document.querySelector('.rc-runners')
  it('shows with the cards when a runner is on: base, catcher (from the live lineup), pitcher\'s hand', async () => {
    const emu = fakeEmu([withRunner()])
    const r = startRatings({ emu, romBytes: rom(), crc: PATCHABLE_CRC, settings: { cards: true, raw: false } })
    await tick()
    expect(cards().classList.contains('show')).toBe(true)
    const labels = [...strip().querySelectorAll('[aria-label]')].map((x) => x.getAttribute('aria-label'))
    expect(labels[0]).toBe('ON BASE')
    expect(labels[1]).toBe('1B')
    expect(labels.some((t) => /^C /.test(t))).toBe(true) // the slot-5 player's name (synthetic ROM: blank)
    r.setSettings({ runners: false }); await tick()
    expect(strip()).toBeNull()
    r.stop()
  })
  it('no strip with the bases empty; the strip alone when the cards are off', async () => {
    const emu = fakeEmu([mem(), mem(), withRunner()])
    const r = startRatings({ emu, romBytes: rom(), crc: PATCHABLE_CRC, settings: { cards: false, raw: false } })
    await tick()
    expect(cards().classList.contains('show')).toBe(false)
    await tick(); await tick()
    expect(cards().classList.contains('show')).toBe(true)
    expect(strip()).not.toBeNull()
    expect(cards().querySelector('.rc-batter')).toBeNull()
    r.stop()
  })
})

describe('fielder marker', () => {
  // A play on: team A bats, team B (human, pad 2 type 0) fields; CTRL = 2B.
  const playing = () => {
    const m = mem({ phase: 10 })
    m[RAM.controller[0]] = 0x80; m[RAM.controller[1]] = 0
    m[ASSIST.CTRL] = 9; m[ASSIST.PLAY] = 1
    m[FIELD.pointers + 18] = 0x90; m[FIELD.pointers + 19] = 0x04
    m[0x490 + FIELD.u] = 150; m[0x490 + FIELD.h] = 120
    return m
  }
  const ring = () => document.querySelector('#fielder-marker')
  beforeEach(() => { document.querySelector('#screen').getBoundingClientRect = () => ({ left: 0, top: 0, width: 640, height: 490 }) })
  it('follows the controlled fielder each frame while a play is on', async () => {
    const emu = fakeEmu([playing()])
    const r = startRatings({ emu, romBytes: rom(), crc: PATCHABLE_CRC, settings: { cards: true, raw: false }, assist: true })
    await tick(150)
    expect(ring().hidden).toBe(false)
    expect(ring().style.transform).toMatch(/^translate\(/)
    r.setSettings({ marker: false }); await tick(50)
    expect(ring().hidden).toBe(true)
    r.stop()
  })
  it('nothing with assisted fielding off, and hidden after stop', async () => {
    const emu = fakeEmu([playing()])
    const r = startRatings({ emu, romBytes: rom(), crc: PATCHABLE_CRC, settings: { cards: true, raw: false }, assist: false })
    await tick(150)
    expect(ring().hidden).toBe(true)
    r.stop()
    const emu2 = fakeEmu([playing()])
    const r2 = startRatings({ emu: emu2, romBytes: rom(), crc: PATCHABLE_CRC, settings: { cards: true, raw: false }, assist: true })
    await tick(150)
    r2.stop()
    expect(ring().hidden).toBe(true)
  })
})

describe('pinch-hit prompt', () => {
  const late = (o = {}) => mem({ spot: 9, batter: 12, inning: 7, ...o })
  const box = () => document.querySelector('#pinch-prompt')
  it('pauses and asks when the human team\'s pitcher steps in from the 7th; YES resumes and calls time', async () => {
    const emu = fakeEmu([late()])
    const onRoster = vi.fn()
    const r = startRatings({ emu, romBytes: rom(), crc: PATCHABLE_CRC, settings: { cards: true, raw: false }, onRoster })
    await tick()
    expect(emu.pause).toHaveBeenCalledTimes(1)
    expect(box().hidden).toBe(false)
    expect(r.promptOpen()).toBe(true)
    expect(onRoster).toHaveBeenCalledWith(true) // buttons let go
    await tick(500)
    expect(emu.pause).toHaveBeenCalledTimes(1) // asked once
    box().querySelector('[data-answer=yes]').click()
    expect(r.promptOpen()).toBe(false)
    expect(emu.resume).toHaveBeenCalledTimes(1)
    expect(emu.down).toHaveBeenCalledWith('start', 1) // only pad 1's Start calls time in R.B.I.
    expect(emu.up).not.toHaveBeenCalled()
    await tick(PRESS_MS)
    expect(emu.up).toHaveBeenCalledWith('start', 1)
    r.stop()
  })
  it('NO resumes and lets him bat; no second prompt in that at-bat', async () => {
    const emu = fakeEmu([late()])
    const r = startRatings({ emu, romBytes: rom(), crc: PATCHABLE_CRC, settings: { cards: true, raw: false } })
    await tick()
    expect(r.promptInput('b')).toBe(true)
    expect(emu.resume).toHaveBeenCalledTimes(1)
    await tick(1000)
    expect(emu.down).not.toHaveBeenCalled()
    expect(emu.pause).toHaveBeenCalledTimes(1)
    expect(r.promptInput('a')).toBe(false)
    r.stop()
  })
  it('not before the 7th, not for the computer\'s batter, not with the setting off', async () => {
    for (const [m, settings] of [[late({ inning: 6 }), {}], [late(), { pinch: false }]]) {
      const emu = fakeEmu([m])
      const r = startRatings({ emu, romBytes: rom(), crc: PATCHABLE_CRC, settings: { cards: true, raw: false, ...settings } })
      await tick(300)
      expect(emu.pause).not.toHaveBeenCalled()
      r.stop()
    }
    const cpu = late(); cpu[RAM.controller[0]] = 0x80; cpu[RAM.controller[1]] = 0
    const emu = fakeEmu([cpu])
    const r = startRatings({ emu, romBytes: rom(), crc: PATCHABLE_CRC, settings: { cards: true, raw: false } })
    await tick(300)
    expect(emu.pause).not.toHaveBeenCalled()
    r.stop()
  })
  it('YES answered with Start: the player\'s own Start release does not cut the 100 ms press short', async () => {
    const emu = fakeEmu([late()])
    const r = startRatings({ emu, romBytes: rom(), crc: PATCHABLE_CRC, settings: { cards: true, raw: false } })
    await tick()
    expect(r.promptInput('start')).toBe(true)
    expect(emu.down).toHaveBeenCalledWith('start', 1)
    expect(r.takesUp('start', 1)).toBe(true) // the app drops this release
    expect(r.takesUp('a', 1)).toBe(false)
    expect(r.takesUp('start', 2)).toBe(false)
    await tick(PRESS_MS)
    expect(emu.up).toHaveBeenCalledWith('start', 1)
    expect(r.takesUp('start', 1)).toBe(false)
    r.stop()
  })
  it('waits while canAsk() is false (menu, guide, overlay) and asks on the next poll after', async () => {
    const emu = fakeEmu([late()])
    let can = false
    const r = startRatings({ emu, romBytes: rom(), crc: PATCHABLE_CRC, settings: { cards: true, raw: false }, canAsk: () => can })
    await tick(500)
    expect(emu.pause).not.toHaveBeenCalled()
    expect(r.promptOpen()).toBe(false)
    can = true
    await tick()
    expect(emu.pause).toHaveBeenCalledTimes(1)
    expect(r.promptOpen()).toBe(true)
    r.stop()
  })
  it('stopping with the prompt open hides it without resuming', async () => {
    const emu = fakeEmu([late()])
    const r = startRatings({ emu, romBytes: rom(), crc: PATCHABLE_CRC, settings: { cards: true, raw: false } })
    await tick()
    r.stop()
    expect(box().hidden).toBe(true)
    expect(emu.resume).not.toHaveBeenCalled()
  })
})

describe('startRatings', () => {
  it('does nothing for an unknown ROM', async () => {
    const emu = fakeEmu([mem()])
    const r = startRatings({ emu, romBytes: rom(), crc: 'DEADBEEF', settings: { cards: true, raw: false } })
    await tick(500)
    expect(emu.ram).not.toHaveBeenCalled()
    expect(cards().classList.contains('show')).toBe(false)
    r.stop()
  })
  it('a new batter in RAM shows the cards', async () => {
    const emu = fakeEmu([mem({ phase: 3 }), mem({ phase: 7 })])
    const r = startRatings({ emu, romBytes: rom(), crc: PATCHABLE_CRC, settings: { cards: true, raw: false } })
    await tick()
    expect(cards().classList.contains('show')).toBe(false)
    await tick()
    expect(cards().classList.contains('show')).toBe(true)
    expect(cards().querySelector('.rc-batter .rc-name').textContent).toBe('AB')
    expect(cards().querySelector('.rc-pitcher .rc-name').textContent).toBe('CD')
    expect(cards().querySelector('.rc-bar-fill').style.width).toBe('50%')
    r.stop()
  })
  it('polls every 100 ms and stops cleanly', async () => {
    const emu = fakeEmu([mem()])
    const r = startRatings({ emu, romBytes: rom(), crc: PATCHABLE_CRC, settings: { cards: true, raw: false } })
    await tick(1000)
    expect(emu.ram.mock.calls.length).toBeGreaterThanOrEqual(9)
    expect(emu.ram.mock.calls.length).toBeLessThanOrEqual(11)
    r.stop()
    const n = emu.ram.mock.calls.length
    await tick(1000)
    expect(emu.ram).toHaveBeenCalledTimes(n)
    expect(cards().children).toHaveLength(0)
  })
  it('ratings-cards off keeps the cards hidden; turning it on applies at once', async () => {
    const emu = fakeEmu([mem()])
    const r = startRatings({ emu, romBytes: rom(), crc: PATCHABLE_CRC, settings: { cards: false, raw: false } })
    await tick(300)
    expect(cards().classList.contains('show')).toBe(false)
    r.setSettings({ cards: true, raw: true })
    await tick()
    expect(cards().classList.contains('show')).toBe(true)
    expect(cards().querySelector('.rc-raw')).not.toBeNull()
    r.stop()
  })
  it('no RAM: no cards, no errors', async () => {
    const emu = fakeEmu([null])
    const r = startRatings({ emu, romBytes: rom(), crc: PATCHABLE_CRC, settings: { cards: true, raw: false } })
    await tick(300)
    expect(cards().classList.contains('show')).toBe(false)
    r.stop()
  })
  it('a failing RAM read hides the cards without throwing', async () => {
    const emu = { ram: vi.fn(async () => { throw new Error('x') }), pause: vi.fn(), resume: vi.fn() }
    const r = startRatings({ emu, romBytes: rom(), crc: PATCHABLE_CRC, settings: { cards: true, raw: false } })
    await tick(300)
    expect(cards().classList.contains('show')).toBe(false)
    r.stop()
  })
  it('a pitcher at bat gets batting grades from the ROM\'s fixed pitcher values', async () => {
    const r0 = rom()
    const put = (off, v) => { r0[off - 1] = LDA_IMMEDIATE; r0[off] = v }
    put(PITCHER_BATTING.avg, 0); put(PITCHER_BATTING.hr, 0); put(PITCHER_BATTING.contact, 0x77)
    put(PITCHER_BATTING.power[0], 0x10); put(PITCHER_BATTING.power[1], 0); put(PITCHER_BATTING.speed, 0x05)
    const m = mem(); m[RAM.battingSide] = 0x10; m[RAM.batterRecord[1]] = 12; m[RAM.battingSpot[1]] = 9; m[RAM.pitcherRecord[0]] = 12
    const emu = fakeEmu([m])
    const r = startRatings({ emu, romBytes: r0, crc: PATCHABLE_CRC, settings: { cards: true, raw: true } })
    await tick()
    const b = cards().querySelector('.rc-batter')
    expect(b.querySelector('.rc-name').textContent).toBe('CD')
    expect([...b.querySelectorAll('.rc-raw')].map((x) => x.textContent)).toEqual(['119', '16', '5'])
    expect([...b.querySelectorAll('.rc-chip')].every((c) => /^[A-F]$/.test(c.textContent))).toBe(true)
    r.stop()
  })
  it('Full roster pauses, opens the roster; closing resumes', async () => {
    const emu = fakeEmu([mem({ timeout: 1 })])
    const r = startRatings({ emu, romBytes: rom(), crc: PATCHABLE_CRC, settings: { cards: true, raw: false } })
    await tick()
    document.querySelector('#ratings-roster').click()
    expect(emu.pause).toHaveBeenCalled()
    const dlg = document.querySelector('#roster')
    expect(dlg.open).toBe(true)
    // human team 0 is batting: opens on Batting, the current batter highlighted
    expect(dlg.querySelector('[data-tab][aria-selected=true]').dataset.tab).toBe('batting')
    expect(dlg.querySelectorAll('tbody tr')[2].classList.contains('current')).toBe(true)
    dlg.querySelector('[data-action=close]').click()
    expect(emu.resume).toHaveBeenCalledTimes(1)
    r.stop()
  })
  it('stopping with the roster open closes it without resuming', async () => {
    const emu = fakeEmu([mem({ timeout: 1 })])
    const r = startRatings({ emu, romBytes: rom(), crc: PATCHABLE_CRC, settings: { cards: true, raw: false } })
    await tick()
    document.querySelector('#ratings-roster').click()
    r.stop()
    expect(document.querySelector('#roster').open).toBe(false)
    expect(emu.resume).not.toHaveBeenCalled()
  })
  it('the roster button shows in a timeout even with cards off, and hides outside it', async () => {
    const emu = fakeEmu([mem({ timeout: 1 }), mem({ timeout: 1 }), mem({ phase: 7 })])
    const r = startRatings({ emu, romBytes: rom(), crc: PATCHABLE_CRC, settings: { cards: false, raw: false } })
    const btn = document.querySelector('#ratings-roster')
    await tick()
    expect(btn.hidden).toBe(false)
    expect(cards().classList.contains('show')).toBe(false)
    expect(r.canOpenRoster()).toBe(true)
    await tick(); await tick()
    expect(btn.hidden).toBe(true)
    r.stop()
    expect(btn.hidden).toBe(true)
  })
  it('the roster button also shows on a required substitution screen (no timeout); closing resumes there', async () => {
    const emu = fakeEmu([mem({ phase: 17 })])
    const r = startRatings({ emu, romBytes: rom(), crc: PATCHABLE_CRC, settings: { cards: true, raw: false } })
    const btn = document.querySelector('#ratings-roster')
    await tick()
    expect(btn.hidden).toBe(false)
    expect(cards().classList.contains('show')).toBe(false)
    btn.click()
    expect(emu.pause).toHaveBeenCalled()
    const dlg = document.querySelector('#roster')
    expect(dlg.open).toBe(true)
    dlg.querySelector('[data-action=close]').click()
    expect(emu.resume).toHaveBeenCalledTimes(1)
    r.stop()
  })
  it('the roster button shows even where the cards have no room', async () => {
    const emu = fakeEmu([mem({ timeout: 1 })])
    const r = startRatings({ emu, romBytes: rom(), crc: PATCHABLE_CRC, settings: { cards: true, raw: false }, measure: () => ({ width: 667, height: 375, gameH: 375, touch: true }) })
    await tick()
    expect(cards().classList.contains('no-room')).toBe(true)
    expect(document.querySelector('#ratings-roster').hidden).toBe(false)
    r.stop()
  })
  it('tells the app when the roster opens and closes; rosterOpen() follows', async () => {
    const onRoster = vi.fn()
    const emu = fakeEmu([mem({ timeout: 1 })])
    const r = startRatings({ emu, romBytes: rom(), crc: PATCHABLE_CRC, settings: { cards: true, raw: false }, onRoster })
    await tick()
    r.openRoster()
    expect(onRoster).toHaveBeenLastCalledWith(true)
    expect(r.rosterOpen()).toBe(true)
    expect(document.querySelector('#ratings-roster').hidden).toBe(true)
    document.querySelector('#roster [data-action=close]').click()
    expect(onRoster).toHaveBeenLastCalledWith(false)
    expect(r.rosterOpen()).toBe(false)
    r.stop()
  })
})

describe('roomFor', () => {
  it('landscape: cards need side bars of 150 px, the roster button 76 px (picture = height x 64/49)', () => {
    expect(roomFor({ width: 915, height: 412, gameH: 412, touch: true })).toEqual({ cards: true, rosterButton: true })
    expect(roomFor({ width: 844, height: 390, gameH: 390, touch: true })).toEqual({ cards: true, rosterButton: true })
    expect(roomFor({ width: 667, height: 375, gameH: 375, touch: true })).toEqual({ cards: false, rosterButton: true })
    expect(roomFor({ width: 1440, height: 900, gameH: 900, touch: false })).toEqual({ cards: false, rosterButton: true }) // 16:10
    expect(roomFor({ width: 1024, height: 768, gameH: 768, touch: false })).toEqual({ cards: false, rosterButton: false }) // 4:3
  })
  it('portrait: cards below the game with touch controls; the button always (below the game, or in the top bar)', () => {
    expect(roomFor({ width: 412, height: 915, gameH: 360, touch: true })).toEqual({ cards: true, rosterButton: true })
    expect(roomFor({ width: 375, height: 667, gameH: 328, touch: true })).toEqual({ cards: true, rosterButton: true })
    expect(roomFor({ width: 600, height: 900, gameH: 900, touch: false })).toEqual({ cards: false, rosterButton: true })
  })
})
