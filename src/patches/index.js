// Defense fixes for R.B.I. Baseball, applied in memory at launch. Only our own values; the owner's ROM file is
// never changed, and any ROM other than the known licensed release is left alone.
import { throwArc } from './throw-arc.js'
import { fasterRunners } from './faster-runners.js'

export const PATCHABLE_CRC = '3C5C81D4'
export const FIXES = [throwArc, fasterRunners]

// enabled: { [fixId]: boolean }; a fix that isn't listed counts as on.
export function buildPatches(crc, enabled = {}) {
  if (crc !== PATCHABLE_CRC) return []
  return FIXES.filter((f) => enabled[f.id] !== false).flatMap((f) => f.patches)
}
