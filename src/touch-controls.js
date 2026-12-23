// On-screen NES controller, drawn over the game. sink = { down(button, player), up(button, player), menu() }.

const DIRS = [['right'], ['right', 'up'], ['up'], ['up', 'left'], ['left'], ['left', 'down'], ['down'], ['down', 'right']]

// Diagonals get wider slices than straight directions (60 vs 30 degrees), so they're easy to find with a thumb.
const DIAGONAL_HALF_WIDTH = 30

// Directions for a thumb offset (dx, dy) from where the thumb first landed. 8 directions, with a dead zone.
export function stickDirections(dx, dy, deadZone = 7) {
  if (Math.hypot(dx, dy) < deadZone) return []
  const deg = (((Math.atan2(-dy, dx) * 180) / Math.PI) + 360) % 360 // 0 = right, 90 = up
  const nearestDiagonal = Math.floor(deg / 90) * 90 + 45
  if (Math.abs(deg - nearestDiagonal) <= DIAGONAL_HALF_WIDTH) return DIRS[(nearestDiagonal / 45) % 8]
  return DIRS[(Math.round(deg / 90) * 2) % 8]
}

// Directions for a point inside a fixed pad rectangle (dead zone = 18% of its size).
export function dpadDirections(x, y, rect) {
  const dx = x - (rect.left + rect.width / 2)
  const dy = y - (rect.top + rect.height / 2)
  return stickDirections(dx, dy, Math.min(rect.width, rect.height) * 0.18)
}

const STICK_RADIUS = 26 // how far the knob travels from the stick's centre, px (small = quick, sensitive steering)

const html = `
  <div class="tc-zone" data-role="stick">
    <div class="tc-stick"><div class="tc-knob"></div></div>
  </div>
  <button class="tc-small tc-menu" data-role="menu" aria-label="Menu">☰</button>
  <div class="tc-mid">
    <button class="tc-small" data-button="select">SELECT</button>
    <button class="tc-small" data-button="start">START</button>
  </div>
  <div class="tc-ab">
    <button class="tc-round" data-button="b">B</button>
    <button class="tc-round" data-button="a">A</button>
  </div>`

export function mountTouchControls(root, sink, { vibrate = true } = {}) {
  root.classList.add('touch-controls')
  root.innerHTML = html
  const buzz = () => { if (vibrate && navigator.vibrate) navigator.vibrate(12) }
  const cleanups = []
  const releasers = []
  const on = (el, type, fn) => { el.addEventListener(type, fn); cleanups.push(() => el.removeEventListener(type, fn)) }

  // Floating thumbstick: the stick jumps to wherever the thumb lands in the zone, and the knob follows the thumb.
  const zone = root.querySelector('[data-role=stick]')
  const stick = zone.querySelector('.tc-stick')
  const knob = zone.querySelector('.tc-knob')
  let held = new Set()
  let stickPointer = null
  let origin = null
  const setDirs = (dirs) => {
    const next = new Set(dirs)
    for (const d of held) if (!next.has(d)) sink.up(d, 1)
    for (const d of next) if (!held.has(d)) { sink.down(d, 1); buzz() }
    held = next
  }
  const moveKnob = (dx, dy) => {
    const dist = Math.hypot(dx, dy)
    const k = dist > STICK_RADIUS ? STICK_RADIUS / dist : 1
    knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`
  }
  const releaseStick = () => {
    stickPointer = null
    origin = null
    setDirs([])
    knob.style.transform = ''
    stick.style.left = stick.style.top = ''
    stick.classList.remove('active')
  }
  on(zone, 'pointerdown', (e) => {
    if (stickPointer !== null) return
    stickPointer = e.pointerId
    zone.setPointerCapture?.(e.pointerId)
    const r = zone.getBoundingClientRect()
    origin = { x: e.clientX, y: e.clientY }
    stick.style.left = `${e.clientX - r.left}px`
    stick.style.top = `${e.clientY - r.top}px`
    stick.classList.add('active')
    moveKnob(0, 0)
  })
  on(zone, 'pointermove', (e) => {
    if (e.pointerId !== stickPointer) return
    const dx = e.clientX - origin.x
    const dy = e.clientY - origin.y
    moveKnob(dx, dy)
    setDirs(stickDirections(dx, dy))
  })
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    on(zone, t, (e) => { if (e.pointerId === stickPointer) releaseStick() })
  }

  // Buttons: each tracks which pointers hold it.
  for (const btn of root.querySelectorAll('[data-button]')) {
    const button = btn.dataset.button
    const pointers = new Set()
    const release = () => {
      if (pointers.size === 0) return
      pointers.clear()
      sink.up(button, 1)
      btn.classList.remove('pressed')
    }
    releasers.push(release)
    on(btn, 'pointerdown', (e) => {
      btn.setPointerCapture?.(e.pointerId)
      if (pointers.size === 0) { sink.down(button, 1); buzz(); btn.classList.add('pressed') }
      pointers.add(e.pointerId)
    })
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      on(btn, t, (e) => {
        if (!pointers.delete(e.pointerId)) return
        if (pointers.size === 0) { sink.up(button, 1); btn.classList.remove('pressed') }
      })
    }
  }

  on(root.querySelector('[data-role=menu]'), 'pointerdown', () => sink.menu())
  on(root, 'contextmenu', (e) => e.preventDefault())

  return {
    destroy() {
      releaseStick()
      releasers.forEach((f) => f())
      cleanups.forEach((f) => f())
      root.innerHTML = ''
    },
  }
}
