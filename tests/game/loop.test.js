import { test, expect } from 'vitest'
import { createLoop } from '../../src/game/loop.js'

test('runs fixed steps regardless of frame timing, capped catch-up', () => {
  let t = 0, cb = null, steps = 0, renders = 0
  const loop = createLoop({ step: () => steps++, render: () => renders++, now: () => t, raf: (f) => { cb = f; return 1 }, caf: () => {} })
  loop.start()
  t += 51; cb(); expect(steps).toBe(3)
  t += 1000; cb(); expect(steps).toBe(8)   // capped at 5 steps
  expect(renders).toBe(2)
  loop.stop(); expect(loop.running).toBe(false)
})
