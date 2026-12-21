// On-screen NES controller. sink = { down(button, player), up(button, player), menu() }.

export function dpadDirections(x, y, rect) {
  const cx = rect.left + rect.width / 2
  const cy = rect.top + rect.height / 2
  const dx = x - cx
  const dy = y - cy
  if (Math.hypot(dx, dy) < Math.min(rect.width, rect.height) * 0.18) return []
  const deg = (Math.atan2(-dy, dx) * 180) / Math.PI // 0 = right, 90 = up
  const a = (deg + 360) % 360
  const sector = Math.round(a / 45) % 8 // 0 right, 1 up-right, 2 up, ... 7 down-right
  return [['right'], ['right', 'up'], ['up'], ['up', 'left'], ['left'], ['left', 'down'], ['down'], ['down', 'right']][sector]
}

const html = `
  <div class="tc-dpad" data-role="dpad" aria-label="D-pad"><span></span></div>
  <div class="tc-mid">
    <button class="tc-small" data-button="select">SELECT</button>
    <button class="tc-small" data-button="start">START</button>
    <button class="tc-small tc-menu" data-role="menu" aria-label="Menu">☰</button>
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

  // D-pad: one pointer, held directions tracked as a Set.
  const pad = root.querySelector('[data-role=dpad]')
  let held = new Set()
  let padPointer = null
  const setDirs = (dirs) => {
    const next = new Set(dirs)
    for (const d of held) if (!next.has(d)) sink.up(d, 1)
    for (const d of next) if (!held.has(d)) { sink.down(d, 1); buzz() }
    held = next
  }
  on(pad, 'pointerdown', (e) => {
    padPointer = e.pointerId
    pad.setPointerCapture?.(e.pointerId)
    setDirs(dpadDirections(e.clientX, e.clientY, pad.getBoundingClientRect()))
  })
  on(pad, 'pointermove', (e) => {
    if (e.pointerId !== padPointer) return
    setDirs(dpadDirections(e.clientX, e.clientY, pad.getBoundingClientRect()))
  })
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    on(pad, t, (e) => { if (e.pointerId === padPointer) { padPointer = null; setDirs([]) } })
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
      padPointer = null
      setDirs([])
      releasers.forEach((f) => f())
      cleanups.forEach((f) => f())
      root.innerHTML = ''
    },
  }
}
