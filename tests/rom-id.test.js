import { describe, test, expect } from 'vitest'
import { parseHeader, crc32, identifyRom, KNOWN_ROMS } from '../src/rom-id.js'
import { makeTestRom } from './fixtures/make-test-rom.js'

describe('parseHeader', () => {
  test('reads a valid iNES header', () => {
    const h = parseHeader(makeTestRom({ prgBanks: 4, chrBanks: 4, mapper: 4 }))
    expect(h).toEqual({ valid: true, mapper: 4, prgSize: 65536, chrSize: 32768 })
  })
  test('rejects non-NES data', () => {
    expect(parseHeader(new Uint8Array([1, 2, 3, 4, 5])).valid).toBe(false)
  })
  test('rejects a truncated file', () => {
    const rom = makeTestRom().subarray(0, 100)
    expect(parseHeader(rom).valid).toBe(false)
  })
})

describe('crc32', () => {
  test('matches the standard check value', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
  })
})

describe('identifyRom', () => {
  test('unknown ROM', () => {
    const id = identifyRom(makeTestRom())
    expect(id.known).toBe(false)
    expect(id.crc).toMatch(/^[0-9A-F]{8}$/)
  })
  test('known ROM by CRC of data after header', () => {
    const id = identifyRom(makeTestRom(), { [crcHex(makeTestRom())]: { game: 'rbi', label: 'Test' } })
    expect(id).toMatchObject({ known: true, game: 'rbi', label: 'Test' })
  })
  test('KNOWN_ROMS includes rbi', () => {
    expect(KNOWN_ROMS['3C5C81D4']).toMatchObject({ game: 'rbi' })
  })
})

function crcHex(rom) {
  return crc32(rom.subarray(16)).toString(16).toUpperCase().padStart(8, '0')
}
