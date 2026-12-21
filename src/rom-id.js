// Validates iNES ROM images and identifies known games by CRC32 of the data after the 16-byte header.

export const KNOWN_ROMS = {
  '3C5C81D4': { game: 'rbi', label: 'RBI Baseball (licensed release)' },
}

export function parseHeader(bytes) {
  if (bytes.length < 16 || bytes[0] !== 0x4e || bytes[1] !== 0x45 || bytes[2] !== 0x53 || bytes[3] !== 0x1a) {
    return { valid: false }
  }
  const prgSize = bytes[4] * 16384
  const chrSize = bytes[5] * 8192
  const trainer = bytes[6] & 0x04 ? 512 : 0
  if (prgSize === 0 || bytes.length < 16 + trainer + prgSize + chrSize) return { valid: false }
  const mapper = (bytes[6] >> 4) | (bytes[7] & 0xf0)
  return { valid: true, mapper, prgSize, chrSize }
}

let table
export function crc32(bytes) {
  if (!table) {
    table = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      table[n] = c >>> 0
    }
  }
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) crc = table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

export function identifyRom(bytes, known = KNOWN_ROMS) {
  const crc = crc32(bytes.subarray(16)).toString(16).toUpperCase().padStart(8, '0')
  const entry = known[crc]
  return entry ? { known: true, crc, ...entry } : { known: false, crc }
}
