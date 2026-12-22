// Presents the 256x224 framebuffer on a canvas, smoothed with Scale2x `passes` times (default 2 -> 1024x896).
import { W, H } from './fb.js'
import { scale2x } from './scale2x.js'

export function createScreen(canvas, passes = 2) {
  const f = 1 << passes
  canvas.width = W * f; canvas.height = H * f
  const ctx = canvas.getContext('2d')
  const img = ctx.createImageData(W * f, H * f)
  const out = new Uint32Array(img.data.buffer)
  const mid = passes === 2 ? new Uint32Array(W * 2 * H * 2) : null
  return {
    present(fb) {
      if (passes === 0) out.set(fb.data)
      else if (passes === 1) scale2x(fb.data, W, H, out)
      else { scale2x(fb.data, W, H, mid); scale2x(mid, W * 2, H * 2, out) }
      ctx.putImageData(img, 0, 0)
    },
  }
}
