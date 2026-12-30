import { describe, it, expect } from 'vitest'
import { makeTestRom } from './fixtures/make-test-rom.js'
import { FONT, encodeLetter, decodeLetter } from '../src/ratings/rbi-layout.js'
import { loadGameFont, rasterize, gameText } from '../src/game-font.js'

// Synthetic font (our own made-up patterns): glyph for code c has row r lit at column (c + r) % 8, in colour
// FONT.ink; the space tile is blank.
function fontRom({ ink = FONT.ink } = {}) {
  const r = makeTestRom({ prgBanks: 4, chrBanks: 4, mapper: 4, fill: 0 })
  const chr = 16 + 4 * 16384
  for (let c = 0; c < FONT.codes; c++) {
    if (c === 0x24) continue
    const at = chr + (FONT.firstTile + c) * FONT.tileBytes
    for (let row = 0; row < 8; row++) {
      const bit = 0x80 >> ((c + row) % 8)
      if (ink & 1) r[at + row] = bit
      if (ink & 2) r[at + row + 8] = bit
    }
  }
  return r
}

describe('letter codes', () => {
  it('encode is the inverse of decode for the font characters', () => {
    for (const ch of '0123456789ABCXYZabcxyz .') expect(decodeLetter(encodeLetter(ch))).toBe(ch)
    expect(encodeLetter('-')).toBe(0x26)
    expect(encodeLetter('!')).toBeNull()
  })
})

describe('game font', () => {
  it('loads glyphs from the ROM', () => {
    const f = loadGameFont(fontRom())
    expect(f).not.toBeNull()
    expect(f.has('A')).toBe(true)
    expect(f.has('!')).toBe(false)
  })
  it('is null when the ROM does not look like it holds the font there', () => {
    expect(loadGameFont(fontRom({ ink: 1 }))).toBeNull() // wrong colour
    expect(loadGameFont(makeTestRom({ prgBanks: 1, chrBanks: 0 }))).toBeNull() // no CHR
    expect(loadGameFont(makeTestRom({ prgBanks: 4, chrBanks: 4, mapper: 4, fill: 0 }))).toBeNull() // all blank
  })
  it('rasterizes text as an 8 px high mask, 8 px per character', () => {
    const f = loadGameFont(fontRom())
    const img = rasterize(f, 'A1')
    expect([img.width, img.height]).toEqual([16, 8])
    const code = encodeLetter('A')
    for (let row = 0; row < 8; row++) {
      expect(img.mask[row * 16 + ((code + row) % 8)]).toBe(1)
      expect(img.mask[row * 16 + 8 + ((1 + row) % 8)]).toBe(1)
    }
    expect(img.mask.reduce((a, b) => a + b, 0)).toBe(16)
  })
  it('adds a question mark of our own (the game font has none)', () => {
    const f = loadGameFont(fontRom())
    expect(f.has('?')).toBe(true)
    const q = rasterize(f, '?').mask
    expect(q.reduce((a, b) => a + b, 0)).toBeGreaterThan(8)
    expect(q.slice(56, 64).every((x) => x === 0)).toBe(true) // bottom row blank, like the letters
  })
  it('characters the font lacks are drawn as spaces', () => {
    const f = loadGameFont(fontRom())
    expect(rasterize(f, 'A!').mask.slice(8, 16).every((x) => x === 0)).toBe(true)
  })
  it('gameText: falls back to plain text without a font or a canvas, with the text as its label', () => {
    const el = gameText(null, 'AT BAT', { className: 'tag' })
    expect(el.textContent).toBe('AT BAT')
    expect(el.classList.contains('tag')).toBe(true)
    // jsdom has no 2D canvas: same fallback even with a font
    const el2 = gameText(loadGameFont(fontRom()), 'PITCHING')
    expect(el2.textContent).toBe('PITCHING')
    expect(el2.getAttribute('aria-label')).toBe('PITCHING')
  })
  it('gameText: draws on a canvas in the chosen colour when one is available', () => {
    const f = loadGameFont(fontRom())
    const puts = []
    const fakeCanvas = () => {
      const c = document.createElement('canvas')
      c.getContext = () => ({ createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }), putImageData: (d) => puts.push(d) })
      return c
    }
    const el = gameText(f, 'AB', { color: [255, 0, 0], scale: 3, makeCanvas: fakeCanvas })
    expect(el.tagName).toBe('CANVAS')
    expect([el.width, el.height]).toEqual([16, 8])
    expect(el.style.height).toBe('24px')
    expect(el.getAttribute('aria-label')).toBe('AB')
    const d = puts[0].data
    const lit = encodeLetter('A') % 8 // row 0 of 'A'
    expect([...d.slice(lit * 4, lit * 4 + 4)]).toEqual([255, 0, 0, 255])
    expect(d[((lit + 1) % 8) * 4 + 3]).toBe(0) // unlit: transparent
  })
})
