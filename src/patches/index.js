// Defense fixes for R.B.I. Baseball, applied in memory at launch. Only our own values; the owner's ROM file is
// never changed, and any ROM other than the known licensed release is left alone.
//
// A fix is { id, label, patches } or { id, label, build(on) } where build returns its patches and `on(id)` says
// which switches are on (so a fix can shape its bytes, e.g. a feature byte, by its sub-switches). Optional:
// `requires` (parent fix id: a sub-switch, listed right after its parent and on only when the parent is on) and
// `bank3` (its code lives in bank 3 and needs the shared bank-7 far-call glue), `experimental` (not signed off by
// the owner yet: off unless explicitly switched on, e.g. by the feel-measure tool's ?fixes=, and not in the app menu).
// Bank-3 fix modules register their bank-7 stubs at module load, so keep their imports in a fixed order
// (assisted fielding first, then defensive ratings): stub addresses depend on it.
import { throwArc } from './throw-arc.js'
import { fasterRunners } from './faster-runners.js'
import { cpuQuickRelease, quickPivot } from './quick-throws.js'
import { assist } from './assist-fielding.js'
import { ratings } from './defense-ratings.js'
import { glue } from './bank3.js'

export const PATCHABLE_CRC = '3C5C81D4'
// Sub-switches of assisted fielding: they only shape its FEATURES byte (see assist-fielding.js), no patches of their own.
const assistLead = { id: 'assist-lead', label: 'Aim ahead of the ball', requires: 'assist', patches: [] }
// Human side only: the picked fielder runs to the ball until the player touches the stick (FEATURES bit 3), and no
// automatic switch takes him away while the player is steering, short of a much bigger gap (bit 4).
const assistAutorun = { id: 'assist-autorun', label: 'Fielder starts running on his own', requires: 'assist', patches: [] }
const assistLock = { id: 'assist-lock', label: 'Keep control while steering', requires: 'assist', patches: [] }
// Human side: a new B press in the chase gives control to the next fielder; no automatic switch then (FEATURES bit 1).
const assistSwitch = { id: 'assist-switch', label: 'B switches fielder', requires: 'assist', experimental: true, patches: [] } // owner: confusing; the pick decides
// An infielder the game sent to cover a base can be picked for a grounder in the hole or a shallow fly behind him;
// his partner takes the base (FEATURES bit 2). On by default since 2026-12-27 (notes: "Covering infielders").
const assistHole = { id: 'assist-hole', label: 'Covering infielders can make the play', requires: 'assist', patches: [] }
export const FIXES = [throwArc, fasterRunners, cpuQuickRelease, quickPivot, assist, assistLead, assistSwitch, assistHole, assistAutorun, assistLock, ratings]
// The fixes the app shows and stores settings for.
export const MENU_FIXES = FIXES.filter((f) => !f.experimental)
const byId = (id) => FIXES.find((f) => f.id === id)

// enabled: { [fixId]: boolean }; a fix that isn't listed counts as on, except an experimental one, which needs
// `true`. A fix with `requires` is on only when its parent is on too. An id that is not a fix at all is off (a fix
// may ask about sub-switches that don't exist yet).
export function isOn(enabled, id) {
  const f = byId(id)
  const own = f?.experimental ? enabled[id] === true : enabled[id] !== false
  return !!f && own && (!f.requires || isOn(enabled, f.requires))
}

// The patches one fix contributes when it is on (all switches judged by `on`).
export function fixPatches(f, on) {
  return f.build ? f.build(on) : f.patches ?? []
}

export function buildPatches(crc, enabled = {}) {
  if (crc !== PATCHABLE_CRC) return []
  const on = (id) => isOn(enabled, id)
  const active = FIXES.filter((f) => on(f.id))
  const patches = active.flatMap((f) => fixPatches(f, on))
  if (active.some((f) => f.bank3)) patches.push(glue())
  return patches
}
