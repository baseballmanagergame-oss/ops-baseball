// Applies ROM changes (e.g. future roster edits) to a copy of the ROM just before launch.
// A patch is { offset: fileOffset, bytes: number[] | Uint8Array }.
export function applyPatches(rom, patches = []) {
  const out = new Uint8Array(rom)
  for (const { offset, bytes } of patches) {
    if (offset < 0 || offset + bytes.length > out.length) {
      throw new RangeError(`patch at ${offset} (+${bytes.length}) is outside the ROM (${out.length} bytes)`)
    }
    out.set(bytes, offset)
  }
  return out
}
