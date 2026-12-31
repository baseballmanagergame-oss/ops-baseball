import { openStore } from './rom-store.js'
import { parseHeader, identifyRom, KNOWN_ROMS } from './rom-id.js'
import { applyPatches } from './rom-patcher.js'
import { MENU_FIXES, buildPatches, PATCHABLE_CRC } from './patches/index.js'
import { createEmulator } from './emulator.js'
import { DEFAULT_KEYMAP, BUTTONS, remap, attachKeyboard } from './input.js'
import { createRatingsRunner } from './ratings/runner.js'
import { mountTouchControls } from './touch-controls.js'

const $ = (sel) => document.querySelector(sel)
const SLOTS = [0, 1, 2, 3]
// Settings that are off until switched on; every other on/off setting defaults to on.
const SETTING_DEFAULTS = { forceTouch: false, 'ratings-raw': false }
const settingDefault = (key) => SETTING_DEFAULTS[key] ?? true

// In-memory fallback so the app still plays when IndexedDB is unavailable.
function memoryStore() {
  const roms = new Map(); const slots = new Map(); const settings = new Map()
  return {
    async saveRom(r) { roms.set(r.crc, { ...r, lastPlayed: Date.now() }) },
    async touchRom() {},
    async listRoms() { return [...roms.values()].map(({ crc, name, lastPlayed }) => ({ crc, name, lastPlayed })) },
    async getRom(crc) { return roms.get(crc) },
    async deleteRom(crc) { roms.delete(crc) },
    async putSlot(crc, slot, v) { slots.set(`${crc}/${slot}`, { crc, slot: String(slot), ...v, time: Date.now() }) },
    async listSlots(crc) { return Object.fromEntries([...slots.values()].filter((s) => s.crc === crc).map((s) => [s.slot, s])) },
    async deleteSlot(crc, slot) { slots.delete(`${crc}/${slot}`) },
    async getSetting(k, d) { return settings.has(k) ? settings.get(k) : d },
    async setSetting(k, v) { settings.set(k, v) },
    async exportSaves() { return { format: 'ops-baseball-saves', version: 1, settings: [], slots: [] } },
    async importSaves() {},
  }
}

export async function startApp() {
  // Grab the canvas once: the emulator renames its id to 'canvas' after launch.
  const gameCanvas = $('#screen')
  let store
  try { store = await openStore() } catch {
    store = memoryStore()
    showBanner("Saves won't be kept in this browser.")
  }

  const state = {
    emu: null, crc: null, romName: null, muted: false,
    keymap: await store.getSetting('keymap', DEFAULT_KEYMAP),
    detachKeys: null, touch: null,
  }
  const ratings = createRatingsRunner()
  // While the roster screen is open the game gets no input (it is paused; the dialog has the keys).
  const inputBlocked = () => ratings.rosterOpen()

  // ---------- Home ----------
  async function renderHome() {
    show('home')
    const list = $('#rom-list')
    const roms = await store.listRoms()
    $('#first-visit').hidden = roms.length > 0
    list.innerHTML = ''
    for (const r of roms) {
      const label = KNOWN_ROMS[r.crc]?.label ?? r.name
      const slots = await store.listSlots(r.crc)
      const li = document.createElement('li')
      li.innerHTML = `<button class="rom-play"></button>${slots.auto ? '<button class="rom-resume">Resume where you left off</button>' : ''}<button class="rom-del" aria-label="Remove">✕</button>`
      li.querySelector('.rom-play').textContent = label
      li.querySelector('.rom-play').onclick = () => play(r.crc)
      li.querySelector('.rom-resume')?.addEventListener('click', () => play(r.crc, slots.auto.state))
      li.querySelector('.rom-del').onclick = async () => { await store.deleteRom(r.crc); renderHome() }
      list.append(li)
    }
  }

  $('#rom-file').addEventListener('change', async (e) => {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (!parseHeader(bytes).valid) return homeError("That file isn't an NES ROM.")
    const { crc } = identifyRom(bytes)
    await store.saveRom({ crc, name: file.name, bytes })
    play(crc)
  })

  $('#play-ball').addEventListener('click', async () => {
    show('ball')
    const { startBall } = await import('./game/main.js')
    startBall({
      getKeymap: () => state.keymap,
      vibrate: await store.getSetting('vibrate', true),
      forceTouch: await store.getSetting('forceTouch', false),
      onExit: () => renderHome(),
    })
  })

  function homeError(msg) { const p = $('#home-error'); p.textContent = msg; p.hidden = false }

  // ---------- Play ----------
  async function play(crc, initialState) {
    $('#home-error').hidden = true
    const rom = await store.getRom(crc)
    if (!rom) return homeError('That ROM is no longer saved. Load it again.')
    state.crc = crc
    state.romName = rom.name
    show('play')
    const tap = $('#tap-to-start')
    tap.hidden = false
    // A user tap is required before audio can start on phones.
    tap.querySelector('button').onclick = () => { tap.hidden = true; goFullscreen(); launch(rom, initialState) }
  }

  // Hide the browser's address bar on phones. Needs a tap; ignored where the browser doesn't allow it.
  function goFullscreen() {
    if (!matchMedia('(pointer: coarse)').matches || document.fullscreenElement) return
    document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {})
  }

  async function launch(rom, initialState) {
    const errBox = $('#launch-error')
    errBox.hidden = true
    try {
      const enabled = {}
      for (const f of MENU_FIXES) enabled[f.id] = await store.getSetting(`fix-${f.id}`, true)
      const romBytes = applyPatches(rom.bytes, buildPatches(rom.crc, enabled))
      state.assistOn = !!enabled.assist // the fielder marker reads assisted fielding's RAM
      state.emu = await createEmulator({ canvas: gameCanvas, romBytes, romName: rom.name, state: initialState })
      state.muted = false // a fresh emulator starts unmuted
      await store.touchRom(rom.crc)
      if (!(await store.getSetting('sound', true))) { state.emu.toggleMute(); state.muted = true }
      await attachInputs()
      await startRatingsFor(rom)
      if (!(await store.getSetting('seenGuide', false))) showGuide()
    } catch (err) {
      console.error(err)
      errBox.querySelector('.error').textContent = 'The emulator failed to start. Check your connection the first time you play, then retry.'
      errBox.hidden = false
      errBox.querySelector('button').onclick = () => launch(rom, initialState)
    }
  }

  // While the pinch-hit prompt is up, game buttons answer it (A / Start = yes, B / Select = no) and the menu
  // stays shut (the game is paused for the prompt).
  const sink = {
    down: (b, p) => { if (ratings.promptInput(b)) return; if (!inputBlocked()) state.emu?.down(b, p) },
    up: (b, p) => { if (ratings.takesUp(b, p)) return; if (!inputBlocked()) state.emu?.up(b, p) },
    menu: () => { if (!ratings.promptOpen()) openMenu() },
  }
  // Let go of every button (when the roster opens, so nothing stays held in the game).
  function releaseAll() {
    for (const p of [1, 2]) for (const b of BUTTONS) state.emu?.up(b, p)
  }

  async function attachInputs() {
    detachInputs()
    state.detachKeys = attachKeyboard(window, sink, () => state.keymap, sink.menu, { blocked: inputBlocked })
    const touchWanted = matchMedia('(pointer: coarse)').matches || (await store.getSetting('forceTouch', false))
    if (touchWanted) state.touch = mountTouchControls($('#touch'), sink, { vibrate: await store.getSetting('vibrate', true) })
    document.body.classList.toggle('has-touch', touchWanted)
  }

  function detachInputs() {
    state.detachKeys?.(); state.detachKeys = null
    state.touch?.destroy(); state.touch = null
  }

  // Player cards and roster (recognised R.B.I. ROM only). Reads players from the unpatched ROM bytes. Never
  // breaks the launch: failures are logged by the runner, and only one instance runs.
  async function startRatingsFor(rom) {
    if (rom.crc !== PATCHABLE_CRC) { ratings.stop(); return }
    const emu = state.emu
    await ratings.start(async () => ({
      emu, romBytes: rom.bytes, crc: rom.crc, settings: await ratingsSettings(),
      onRoster: (open) => { if (open) releaseAll() },
      // The pinch-hit prompt waits while the pause menu, controls guide or start overlay is up.
      canAsk: () => !$('#menu').open && $('#key-guide').hidden && $('#tap-to-start').hidden,
      assist: !!state.assistOn,
    }))
  }
  async function ratingsSettings() {
    return {
      cards: await store.getSetting('ratings-cards', settingDefault('ratings-cards')),
      raw: await store.getSetting('ratings-raw', settingDefault('ratings-raw')),
      pinch: await store.getSetting('ratings-pinch', settingDefault('ratings-pinch')),
      marker: await store.getSetting('ratings-marker', settingDefault('ratings-marker')),
      runners: await store.getSetting('ratings-runners', settingDefault('ratings-runners')),
    }
  }

  async function stopGame() {
    ratings.stop()
    detachInputs()
    state.emu?.exit()
    state.emu = null
  }

  // ---------- Auto-save ----------
  async function autoSave() {
    if (!state.emu || !state.crc) return
    try { await store.putSlot(state.crc, 'auto', await state.emu.saveState()) } catch (err) { console.warn('auto-save failed', err) }
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') autoSave() })
  window.addEventListener('pagehide', autoSave)

  // ---------- Controls guide (shown on first play, and from the menu) ----------
  const guide = $('#key-guide')
  function showGuide() {
    state.emu?.pause()
    guide.hidden = false
  }
  guide.querySelector('[data-guide-close]').addEventListener('click', async () => {
    guide.hidden = true
    await store.setSetting('seenGuide', true)
    state.emu?.resume()
  })

  // ---------- Menu ----------
  const menu = $('#menu')
  async function openMenu() {
    if (!state.emu || menu.open || inputBlocked()) return
    state.emu.pause()
    await renderMenu()
    menu.showModal()
  }
  function closeMenu() { menu.close(); state.emu?.resume() }
  menu.addEventListener('cancel', (e) => { e.preventDefault(); closeMenu() })

  async function renderMenu() {
    const slots = await store.listSlots(state.crc)
    const box = $('#slots')
    box.innerHTML = ''
    for (const n of SLOTS) {
      const s = slots[n]
      const div = document.createElement('div')
      div.className = 'slot'
      div.innerHTML = `<div class="thumb"></div><div class="slot-label">Slot ${n + 1}<br><small>${s ? new Date(s.time).toLocaleString() : 'Empty'}</small></div><button data-save>Save</button><button data-load ${s ? '' : 'disabled'}>Load</button>`
      if (s?.thumbnail) {
        const img = new Image(); img.src = URL.createObjectURL(s.thumbnail); div.querySelector('.thumb').append(img)
      }
      div.querySelector('[data-save]').onclick = async () => {
        // A save right after a load can be refused (the core has not run the load yet): try again in a moment.
        try { await store.putSlot(state.crc, n, await state.emu.saveState()); renderMenu() } catch (err) { console.warn('save failed', err); alertInMenu('Could not save just now. Resume for a moment, then try again.') }
      }
      div.querySelector('[data-load]').onclick = async () => { await state.emu.loadState(s.state); closeMenu() }
      box.append(div)
    }
    const fixBox = $('#fixes')
    if (!fixBox.querySelector('input')) {
      for (const f of MENU_FIXES) {
        const label = document.createElement('label')
        if (f.requires) label.className = 'fix-sub' // sub-switch, listed right after its parent
        label.innerHTML = `<input type="checkbox" data-setting="fix-${f.id}" /> `
        label.append(f.label)
        fixBox.append(label)
      }
    }
    $('#ratings-row').hidden = state.crc !== PATCHABLE_CRC
    $('#menu-roster').hidden = !ratings.canOpenRoster()
    for (const input of menu.querySelectorAll('[data-setting]')) {
      const key = input.dataset.setting
      input.checked = await store.getSetting(key, settingDefault(key))
    }
    renderKeymap()
  }

  menu.addEventListener('click', async (e) => {
    const action = e.target.closest('[data-action]')?.dataset.action
    if (action === 'resume') { goFullscreen(); closeMenu() }
    if (action === 'reset') { state.emu.reset(); closeMenu() }
    if (action === 'home') { menu.close(); await autoSave(); await stopGame(); document.fullscreenElement && document.exitFullscreen?.().catch(() => {}); renderHome() }
    if (action === 'guide') { menu.close(); showGuide() }
    if (action === 'roster') {
      if (ratings.canOpenRoster()) { menu.close(); ratings.openRoster() } // stays paused; closing the roster resumes
      else closeMenu()
    }
    if (action === 'export') downloadJson(await store.exportSaves(), 'ops-baseball-saves.json')
  })

  menu.addEventListener('change', async (e) => {
    const key = e.target.dataset?.setting
    if (key) {
      await store.setSetting(key, e.target.checked)
      if (key === 'sound' && state.muted === e.target.checked) { state.emu.toggleMute(); state.muted = !e.target.checked }
      if (key === 'vibrate' || key === 'forceTouch') await attachInputs()
      if (key.startsWith('ratings-')) ratings.setSettings(await ratingsSettings())
    }
    if (e.target.id === 'import-file' && e.target.files[0]) {
      try { await store.importSaves(JSON.parse(await e.target.files[0].text())); renderMenu() }
      catch { alertInMenu('That file is not an O.P.S. Baseball save file.') }
      e.target.value = ''
    }
  })

  function renderKeymap() {
    const box = $('#keymap')
    box.innerHTML = ''
    for (const player of [1, 2]) {
      for (const button of BUTTONS) {
        const codes = Object.entries(state.keymap).filter(([, v]) => v.player === player && v.button === button).map(([k]) => k)
        const row = document.createElement('div')
        row.className = 'key-row'
        row.innerHTML = `<span>P${player} ${button.toUpperCase()}</span><button>${codes.join(', ') || '—'}</button>`
        row.querySelector('button').onclick = (ev) => {
          ev.target.textContent = 'Press a key…'
          const once = async (k) => {
            k.preventDefault(); k.stopPropagation()
            window.removeEventListener('keydown', once, true)
            if (k.code !== 'Escape') {
              state.keymap = remap(state.keymap, player, button, k.code)
              await store.setSetting('keymap', state.keymap)
            }
            renderKeymap()
          }
          window.addEventListener('keydown', once, true)
        }
        box.append(row)
      }
    }
  }

  function alertInMenu(msg) { const p = document.createElement('p'); p.className = 'error'; p.textContent = msg; $('#slots').before(p) }

  renderHome()
}

function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id
}

function showBanner(msg) { const b = $('#banner'); b.textContent = msg; b.hidden = false }

function downloadJson(obj, name) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(obj)], { type: 'application/json' }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
