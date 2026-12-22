// Play Ball (preview): wires the simulation, the computer opponent, rendering, input, sound and the menu into #ball.
import { createRng } from './rng.js'
import { createLoop } from './loop.js'
import { createLiveController } from './controller.js'
import { loadTuning } from './tuning.js'
import { createAtBat, stepAtBat } from './atbat.js'
import { createCpuPitcher, cpuPitcher, createCpuBatter, cpuBatter } from './ai.js'
import { loadTeam, lineupPlayers, startingPitcher } from './teams.js'
import { createScreen } from './render/screen.js'
import { createAtBatView } from './render/atbat-view.js'
import { createAudio } from './audio.js'
import { mountTunePanel } from './tune-panel.js'
import { attachKeyboard, DEFAULT_KEYMAP } from '../input.js'
import { mountTouchControls } from '../touch-controls.js'

export async function startBall({ getKeymap = () => DEFAULT_KEYMAP, vibrate = true, forceTouch = false, onExit = () => {} } = {}) {
  const root = document.querySelector('#ball')
  const startBox = root.querySelector('#ball-start')
  const errBox = root.querySelector('#ball-error')
  const menu = root.querySelector('#ball-menu')
  const tuning = loadTuning()
  mountTunePanel(menu.querySelector('#tune'), tuning)
  const screen = createScreen(root.querySelector('#ball-screen'), 2)
  const audio = createAudio()
  const human = createLiveController()
  startBox.hidden = false
  errBox.hidden = true

  let teams
  try { teams = await Promise.all([loadTeam('1927_NYA'), loadTeam('1975_CIN')]) } catch (err) {
    console.error(err)
    errBox.textContent = "Couldn't load the teams. Connect to the internet once to download them, then try again."
    errBox.hidden = false
  }
  const [nya, cin] = teams ?? []

  let role = 'bat', sim = null, view = null, rng = null, cpuP = null, cpuB = null, hiddenPause = false
  function newGame() {
    const battingTeam = role === 'bat' ? nya : cin, fieldingTeam = role === 'bat' ? cin : nya
    rng = createRng((Date.now() ^ 0x5bd1e995) >>> 0)
    sim = createAtBat({ lineup: lineupPlayers(battingTeam), pitcher: startingPitcher(fieldingTeam) })
    view = createAtBatView({ battingTeam, fieldingTeam })
    cpuP = createCpuPitcher(); cpuB = createCpuBatter()
  }
  const loop = createLoop({
    step() {
      const me = human.read()
      const bat = role === 'bat' ? me : cpuBatter(sim, rng, tuning, cpuB)
      const pit = role === 'pitch' ? me : cpuPitcher(sim, rng, tuning, cpuP)
      stepAtBat(sim, bat, pit, rng, tuning)
      for (const e of sim.events) audio.play(e)
    },
    render() { view.draw(sim, tuning); screen.present(view.fb) },
  })

  function openMenu() { if (!sim || startBox.hidden === false) return; loop.stop(); human.clear(); if (!menu.open) menu.showModal() }
  function resume() { menu.close(); loop.start() }
  const sink = { down: (b, p = 1) => { if (p === 1) human.down(b) }, up: (b, p = 1) => { if (p === 1) human.up(b) }, menu: openMenu }
  const onEsc = () => { if (menu.open) resume(); else openMenu() }
  const detachKeys = attachKeyboard(window, sink, getKeymap, onEsc)
  const touchWanted = matchMedia('(pointer: coarse)').matches || forceTouch
  const touch = touchWanted ? mountTouchControls(root.querySelector('#ball-touch'), sink, { vibrate }) : null
  document.body.classList.toggle('has-touch', touchWanted)

  function start(r) {
    if (!nya || !cin) return
    role = r; audio.unlock(); newGame(); startBox.hidden = true
    if (touchWanted && !document.fullscreenElement) document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {})
    loop.start()
  }
  function exit() {
    loop.stop(); detachKeys?.(); touch?.destroy(); menu.close()
    document.removeEventListener('visibilitychange', onVis)
    startBox.onclick = null; menu.onclick = null
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {})
    onExit()
  }
  function onVis() {
    if (document.hidden && loop.running) { loop.stop(); human.clear(); hiddenPause = true }
    else if (!document.hidden && hiddenPause && !menu.open) { hiddenPause = false; loop.start() }
  }
  document.addEventListener('visibilitychange', onVis)

  startBox.onclick = (e) => {
    const r = e.target.closest('[data-role]')?.dataset.role
    if (r === 'back') exit()
    else if (r === 'bat' || r === 'pitch') start(r)
  }
  menu.onclick = (e) => {
    const a = e.target.closest('[data-ball]')?.dataset.ball
    if (a === 'resume') resume()
    if (a === 'swap') { role = role === 'bat' ? 'pitch' : 'bat'; newGame(); resume() }
    if (a === 'exit') exit()
  }
  menu.addEventListener('cancel', (e) => { e.preventDefault(); resume() })
  return { exit }
}
