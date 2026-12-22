// Fixed-step loop: the simulation always advances in 1/hz steps, whatever the display's frame rate.
export function createLoop({ step, render, hz = 60, maxStepsPerFrame = 5, now = () => performance.now(),
  raf = (f) => requestAnimationFrame(f), caf = (id) => cancelAnimationFrame(id) }) {
  const dt = 1000 / hz
  let acc = 0, last = 0, id = 0, running = false
  function frame() {
    const t = now()
    acc += Math.min(t - last, dt * maxStepsPerFrame)
    last = t
    let n = 0
    while (acc >= dt && n < maxStepsPerFrame) { step(); acc -= dt; n++ }
    render(acc / dt)
    if (running) id = raf(frame)
  }
  return {
    start() { if (running) return; running = true; last = now(); acc = 0; id = raf(frame) },
    stop() { running = false; caf(id) },
    get running() { return running },
  }
}
