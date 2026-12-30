// The game's own text font, read from the owner's ROM at run time (tile location: FONT in
// src/ratings/rbi-layout.js), for new UI text that should look like the game. No tile data is stored in our
// files. Without a recognised font everything falls back to plain text.
import { FONT, encodeLetter } from './ratings/rbi-layout.js'

const SPACE = 0x24
const GLYPHS = [...Array(FONT.codes).keys()].filter((c) => c !== SPACE && c !== 0x27) // 0x27 is a symbol, not needed

// Characters the game's font lacks, drawn by us in the same 8x8 blocky style (one byte per row, top bit left).
const bitsToGlyph = (rows) => Uint8Array.from({ length: 64 }, (_, i) => (rows[i >> 3] >> (7 - (i & 7))) & 1)
const EXTRA = { '?': bitsToGlyph([0x3c, 0x66, 0x06, 0x0c, 0x18, 0x00, 0x18, 0x00]) }

// Reads the 8x8 glyphs. Returns { glyph(ch) -> Uint8Array(64) of 0/1 | null, has(ch) } or null if the ROM has no
// CHR data or the tiles there are not a font (space not blank, a glyph blank, or colours other than ink).
export function loadGameFont(bytes) {
  if (!bytes || bytes.length < 16) return null
  const prg = bytes[4], chr = bytes[5]
  if (!chr) return null
  const base = 16 + prg * 16384 + FONT.firstTile * FONT.tileBytes
  if (base + FONT.codes * FONT.tileBytes > bytes.length) return null

  const tile = (code) => {
    const at = base + code * FONT.tileBytes
    const px = new Uint8Array(64)
    let bad = false, lit = 0
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const lo = (bytes[at + y] >> (7 - x)) & 1, hi = (bytes[at + y + 8] >> (7 - x)) & 1
      const c = lo | (hi << 1)
      if (c === FONT.ink) { px[y * 8 + x] = 1; lit++ } else if (c !== 0) bad = true
    }
    return { px, bad, lit }
  }
  if (tile(SPACE).lit || tile(SPACE).bad) return null
  const glyphs = new Map()
  for (const c of GLYPHS) {
    const t = tile(c)
    if (t.bad || !t.lit) return null
    glyphs.set(c, t.px)
  }
  glyphs.set(SPACE, new Uint8Array(64))
  const glyph = (ch) => { if (EXTRA[ch]) return EXTRA[ch]; const c = encodeLetter(ch); return c == null ? null : glyphs.get(c) ?? null }
  return { glyph, has: (ch) => glyph(ch) != null }
}

// Text as a 1-bit mask, 8 px high and 8 px per character; characters the font lacks are spaces.
export function rasterize(font, text) {
  const chars = [...text]
  const width = chars.length * 8, mask = new Uint8Array(width * 8)
  chars.forEach((ch, i) => {
    const g = font.glyph(ch)
    if (!g) return
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) mask[y * width + i * 8 + x] = g[y * 8 + x]
  })
  return { width, height: 8, mask }
}

// An element showing `text` in the game font: a canvas (scaled crisp by CSS, class game-font) in `color`
// ([r, g, b]), or a plain span with the text when there is no font or no 2D canvas. Labelled with the text.
export function gameText(font, text, { color = [255, 255, 255], scale = 2, className = '', makeCanvas = () => document.createElement('canvas') } = {}) {
  const plain = () => {
    const s = document.createElement('span')
    s.textContent = text
    s.setAttribute('aria-label', text)
    if (className) s.className = className
    return s
  }
  if (!font) return plain()
  const canvas = makeCanvas()
  const ctx = canvas.getContext?.('2d')
  if (!ctx) return plain()
  const img = rasterize(font, text)
  canvas.width = img.width
  canvas.height = img.height
  const data = ctx.createImageData(img.width, img.height)
  img.mask.forEach((on, i) => {
    if (!on) return
    data.data.set([color[0], color[1], color[2], 255], i * 4)
  })
  ctx.putImageData(data, 0, 0)
  canvas.className = ['game-font', className].filter(Boolean).join(' ')
  canvas.style.height = `${8 * scale}px`
  canvas.style.width = `${img.width * scale}px`
  canvas.setAttribute('role', 'img')
  canvas.setAttribute('aria-label', text)
  return canvas
}
