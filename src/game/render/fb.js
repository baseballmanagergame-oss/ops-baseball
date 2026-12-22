// 256x224 framebuffer of packed pixels (little-endian ABGR, ready for ImageData).
export const W = 256, H = 224
export function rgb(hex) {
  const n = parseInt(hex.slice(1), 16)
  return (0xff000000 | ((n & 0xff) << 16) | (n & 0xff00) | ((n >> 16) & 0xff)) >>> 0
}
export const createFb = (w = W, h = H) => ({ w, h, data: new Uint32Array(w * h) })
export function px(fb, x, y, c) { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < fb.w && y < fb.h) fb.data[y * fb.w + x] = c }
export function rect(fb, x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) px(fb, x + i, y + j, c) }
// Darken a pixel by factor f (0..1): used for shadows.
export function darken(fb, x, y, f) {
  x = Math.round(x); y = Math.round(y)
  if (x < 0 || y < 0 || x >= fb.w || y >= fb.h) return
  const i = y * fb.w + x, c = fb.data[i]
  const r = (c & 0xff) * f, g = ((c >> 8) & 0xff) * f, b = ((c >> 16) & 0xff) * f
  fb.data[i] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0
}
