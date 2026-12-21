// Builds a minimal, legal iNES image in memory (no third-party code or data).
export function makeTestRom({ prgBanks = 1, chrBanks = 1, mapper = 0, fill = 0xea } = {}) {
  const size = 16 + prgBanks * 16384 + chrBanks * 8192
  const rom = new Uint8Array(size).fill(fill, 16)
  rom.set([0x4e, 0x45, 0x53, 0x1a, prgBanks, chrBanks, (mapper & 0x0f) << 4, mapper & 0xf0])
  return rom
}
