# O.B.S. Baseball Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A free, installable web app (PWA) that plays a user-supplied NES ROM, tuned for playing RBI Baseball on an Android phone or a PC.

**Architecture:**
- A static Vite site using plain ES modules, hosted on GitHub Pages.
- Nostalgist.js runs the RetroArch FCEUmm core (WASM). The core files are served by the app itself from `public/cores/`.
- The user's ROM is stored only in IndexedDB on their device.
- Small, single-purpose modules in `src/`. Only `src/emulator.js` imports Nostalgist.

**Tech Stack:** Node 24, Vite 7, Vitest 3 + jsdom + fake-indexeddb, nostalgist 0.23.0, fflate (core unzip script), vite-plugin-pwa.

**User Verification:** YES. The spec says the owner tests on their own Android phone with their own ROM (Task 10). Also, partway through, the owner confirms that RBI Baseball runs and the controls work in Chrome on PC (Task 7).

**Spec:** `docs/superpowers/specs/2026-12-21-obs-baseball-design.md`

**ROM rule for every task:**
- Never copy, commit, or put `RBI-Licensed.zip` or any `.nes` file under `public/`, `src/`, or `tests/`.
- `.gitignore` already excludes `*.nes` and `*.zip`.
- Manual testing loads the ROM through the app's file picker.

---

## File map

| Path | Responsibility |
|---|---|
| `package.json`, `vite.config.js`, `vitest.config.js` | Tooling. `base` = `./` so it works on a GitHub Pages subpath. |
| `scripts/fetch-core.mjs` | Downloads the FCEUmm core zip once and extracts the `.js` and `.wasm` files into `public/cores/`. |
| `scripts/check-no-rom.mjs` | Fails the build if `dist/` contains any `.nes`/`.zip` file or any file starting with the iNES magic bytes. |
| `index.html` | Page shell: the home, play, and menu sections. |
| `src/main.js` | Entry point. Calls `startApp()`. |
| `src/rom-id.js` | `parseHeader`, `crc32`, `identifyRom`, `KNOWN_ROMS`. |
| `src/rom-patcher.js` | `applyPatches(bytes, patches)`. |
| `src/rom-store.js` | IndexedDB: ROMs, save slots, auto-save, settings, export and import. |
| `src/input.js` | Keyboard → NES button mapping (2 players), remapping, and the keyboard listener. |
| `src/touch-controls.js` | `dpadDirections(x, y, rect)` (pure) and `mountTouchControls(root, sink, opts)`. |
| `src/emulator.js` | `createEmulator({ canvas, romBytes, romName, state })`. Wraps Nostalgist. |
| `src/app.js` | Screens, the menu, wiring, auto-save, and errors. |
| `src/styles.css` | Layout: landscape and portrait, touch-control styling. |
| `public/manifest` + icons | Made by vite-plugin-pwa from `public/icon.svg`. |
| `.github/workflows/deploy.yml` | Build, check for ROMs, and deploy to Pages. |
| `tests/*.test.js` | Unit tests. |
| `tests/fixtures/make-test-rom.js` | Builds a tiny legal iNES file in memory for tests (no third-party ROM). |

NES button names used everywhere (the Nostalgist/RetroArch names): `up down left right a b start select`.

---

### Task 0: Project scaffold and core files

**Goal:** A Vite + Vitest project in which `npm test` and `npm run build` both pass and the FCEUmm core is in `public/cores/`.

**Files:**
- Create: `package.json`, `vite.config.js`, `vitest.config.js`, `index.html`, `src/main.js`, `src/styles.css`, `scripts/fetch-core.mjs`, `scripts/check-no-rom.mjs`, `tests/smoke.test.js`
- Modify: `.gitignore` (add `public/cores/`)

**Acceptance Criteria:**
- [ ] `npm test` passes the smoke test.
- [ ] `npm run fetch-core` creates `public/cores/fceumm_libretro.js` and `public/cores/fceumm_libretro.wasm`.
- [ ] `npm run build` produces `dist/` and the ROM check passes.

**Verify:** `npm run fetch-core && npm test && npm run build` → all exit 0

**Steps:**

- [ ] **Step 1: Create `package.json`**

```json
{
  "name": "obs-baseball",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "fetch-core": "node scripts/fetch-core.mjs",
    "prebuild": "node scripts/fetch-core.mjs",
    "build": "vite build && node scripts/check-no-rom.mjs",
    "preview": "vite preview",
    "test": "vitest run"
  }
}
```

Then run:
```bash
npm install nostalgist@0.23.0
npm install -D vite@7 vitest@3 jsdom fake-indexeddb fflate vite-plugin-pwa
```

- [ ] **Step 2: Create `vite.config.js`** (the PWA plugin is added in Task 8)

```js
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  build: { target: 'es2022' },
})
```

- [ ] **Step 3: Create `vitest.config.js`**

```js
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { environment: 'jsdom', setupFiles: [] },
})
```

- [ ] **Step 4: Create `scripts/fetch-core.mjs`**

```js
// Downloads the FCEUmm NES core once and serves it from public/cores/ so the app works offline.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { unzipSync } from 'fflate'

const URL = 'https://cdn.jsdelivr.net/gh/arianrhodsandlot/retroarch-emscripten-build@v1.22.2/retroarch/fceumm_libretro.zip'
const OUT = new globalThis.URL('../public/cores/', import.meta.url)
const js = new globalThis.URL('fceumm_libretro.js', OUT)
const wasm = new globalThis.URL('fceumm_libretro.wasm', OUT)

if (existsSync(js) && existsSync(wasm)) {
  console.log('core already present')
  process.exit(0)
}
mkdirSync(OUT, { recursive: true })
const res = await fetch(URL)
if (!res.ok) throw new Error(`core download failed: ${res.status}`)
const files = unzipSync(new Uint8Array(await res.arrayBuffer()))
let found = 0
for (const [name, data] of Object.entries(files)) {
  if (name.endsWith('.js')) { writeFileSync(js, data); found++ }
  if (name.endsWith('.wasm')) { writeFileSync(wasm, data); found++ }
}
if (found !== 2) throw new Error(`expected js+wasm in core zip, got: ${Object.keys(files).join(', ')}`)
console.log('core saved to public/cores/')
```

- [ ] **Step 5: Create `scripts/check-no-rom.mjs`**

```js
// Fails if the production build contains any ROM. ROMs must never be deployed.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const bad = []
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) { walk(p); continue }
    if (/\.(nes|zip|fds|unf)$/i.test(name)) { bad.push(p); continue }
    const head = readFileSync(p).subarray(0, 4)
    if (head[0] === 0x4e && head[1] === 0x45 && head[2] === 0x53 && head[3] === 0x1a) bad.push(p)
  }
}
walk('dist')
if (bad.length) {
  console.error('ROM files found in build output:\n' + bad.join('\n'))
  process.exit(1)
}
console.log('check-no-rom: ok')
```

- [ ] **Step 6: Create `index.html`, `src/main.js`, `src/styles.css`** (minimal shell; fleshed out in Task 7)

`index.html`:
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no" />
  <meta name="theme-color" content="#0f3d2e" />
  <title>O.B.S. Baseball</title>
  <link rel="icon" href="./icon.svg" />
  <link rel="stylesheet" href="./src/styles.css" />
</head>
<body>
  <div id="app"></div>
  <script type="module" src="./src/main.js"></script>
</body>
</html>
```

`src/main.js`:
```js
document.getElementById('app').textContent = 'O.B.S. Baseball'
```

`src/styles.css`:
```css
html, body { margin: 0; height: 100%; background: #0f3d2e; color: #f4efe1; font-family: system-ui, sans-serif; }
```

- [ ] **Step 7: Create `tests/smoke.test.js`**

```js
import { test, expect } from 'vitest'
test('test runner works', () => { expect(1 + 1).toBe(2) })
```

- [ ] **Step 8: Add `public/cores/` to `.gitignore`.** It's downloaded at build time and keeps the repo small. Then run the verify command.

Run: `npm run fetch-core && npm test && npm run build`
Expected: "core saved to public/cores/", 1 test passed, "check-no-rom: ok"

- [ ] **Step 9: Commit**

```bash
git add package.json package-lock.json vite.config.js vitest.config.js index.html src scripts tests .gitignore
git commit -m "chore: scaffold Vite app, core fetch script, ROM build guard"
```

---

### Task 1: rom-id (header validation, CRC32, identification)

**Goal:** Validate iNES files and identify known RBI Baseball versions by the CRC32 of the data after the header.

**Files:**
- Create: `src/rom-id.js`, `tests/fixtures/make-test-rom.js`, `tests/rom-id.test.js`

**Acceptance Criteria:**
- [ ] `parseHeader` rejects files that are not iNES and returns mapper, PRG and CHR sizes for valid ones.
- [ ] `crc32` matches the standard CRC-32 value (`"123456789"` → `0xCBF43926`).
- [ ] `identifyRom` returns `{ known: true, game: 'rbi', ... }` for CRC `3C5C81D4` and `{ known: false }` otherwise.

**Verify:** `npx vitest run tests/rom-id.test.js` → all pass

**Steps:**

- [ ] **Step 1: Create the test fixture builder** `tests/fixtures/make-test-rom.js`

```js
// Builds a minimal, legal iNES image in memory (no third-party code or data).
export function makeTestRom({ prgBanks = 1, chrBanks = 1, mapper = 0, fill = 0xea } = {}) {
  const size = 16 + prgBanks * 16384 + chrBanks * 8192
  const rom = new Uint8Array(size).fill(fill, 16)
  rom.set([0x4e, 0x45, 0x53, 0x1a, prgBanks, chrBanks, (mapper & 0x0f) << 4, mapper & 0xf0])
  return rom
}
```

- [ ] **Step 2: Write failing tests** `tests/rom-id.test.js`

```js
import { describe, test, expect } from 'vitest'
import { parseHeader, crc32, identifyRom } from '../src/rom-id.js'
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
})

function crcHex(rom) {
  return crc32(rom.subarray(16)).toString(16).toUpperCase().padStart(8, '0')
}
```

- [ ] **Step 3: Run the tests and confirm they fail**

Run: `npx vitest run tests/rom-id.test.js`
Expected: FAIL, "Failed to resolve import ../src/rom-id.js"

- [ ] **Step 4: Implement `src/rom-id.js`**

```js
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
```

- [ ] **Step 5: Run the tests and confirm they pass**

Run: `npx vitest run tests/rom-id.test.js`
Expected: 6 passed

- [ ] **Step 6: Commit**

```bash
git add src/rom-id.js tests/rom-id.test.js tests/fixtures/make-test-rom.js
git commit -m "feat: iNES header validation and ROM identification"
```

---

### Task 2: rom-patcher

**Goal:** A single place where ROM changes are applied before launch. Version 1 supports simple byte patches, which the future roster editor will produce.

**Files:**
- Create: `src/rom-patcher.js`, `tests/rom-patcher.test.js`

**Acceptance Criteria:**
- [ ] With no patches, it returns an equal but separate copy, so the stored original is never changed.
- [ ] `{ offset, bytes }` patches are written at file offsets.
- [ ] A patch past the end of the file throws a `RangeError`.

**Verify:** `npx vitest run tests/rom-patcher.test.js` → all pass

**Steps:**

- [ ] **Step 1: Write failing tests** `tests/rom-patcher.test.js`

```js
import { test, expect } from 'vitest'
import { applyPatches } from '../src/rom-patcher.js'

test('no patches returns an equal copy, not the same array', () => {
  const rom = new Uint8Array([1, 2, 3])
  const out = applyPatches(rom)
  expect(out).toEqual(rom)
  expect(out).not.toBe(rom)
})

test('applies byte patches at file offsets without touching the input', () => {
  const rom = new Uint8Array(8)
  const out = applyPatches(rom, [{ offset: 2, bytes: [9, 9] }, { offset: 7, bytes: [5] }])
  expect([...out]).toEqual([0, 0, 9, 9, 0, 0, 0, 5])
  expect([...rom]).toEqual([0, 0, 0, 0, 0, 0, 0, 0])
})

test('rejects out-of-range patches', () => {
  expect(() => applyPatches(new Uint8Array(4), [{ offset: 3, bytes: [1, 2] }])).toThrow(RangeError)
})
```

- [ ] **Step 2: Run the tests and confirm they fail** (`npx vitest run tests/rom-patcher.test.js` → FAIL, the import fails to resolve)

- [ ] **Step 3: Implement `src/rom-patcher.js`**

```js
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
```

- [ ] **Step 4: Run the tests and confirm they pass** (3 passed)

- [ ] **Step 5: Commit**

```bash
git add src/rom-patcher.js tests/rom-patcher.test.js
git commit -m "feat: ROM patch step before launch"
```

---

### Task 3: rom-store (IndexedDB)

**Goal:** Persist ROMs, 4 save slots per ROM, an auto-save, and settings. Export and import saves as JSON.

**Files:**
- Create: `src/rom-store.js`, `tests/rom-store.test.js`

**Acceptance Criteria:**
- [ ] `saveRom` / `listRoms` / `getRom` / `deleteRom` work, keyed by CRC. `listRoms` returns the most recently played first, without the ROM bytes.
- [ ] `putSlot(crc, slot, { state, thumbnail })` and `listSlots(crc)` work for slots 0–3, plus the `'auto'` slot.
- [ ] `getSetting` / `setSetting` work.
- [ ] `exportSaves()` returns a JSON-serializable object. `importSaves(obj)` restores it.
- [ ] `openStore()` rejects if IndexedDB is unavailable, so the app can show the "saves won't be kept" banner.

**Verify:** `npx vitest run tests/rom-store.test.js` → all pass

**Steps:**

- [ ] **Step 1: Write failing tests** `tests/rom-store.test.js`

```js
import 'fake-indexeddb/auto'
import { describe, test, expect, beforeEach } from 'vitest'
import { openStore } from '../src/rom-store.js'

let store
beforeEach(async () => {
  indexedDB.deleteDatabase('obs-baseball')
  store = await openStore()
})

const blob = (s) => new Blob([s], { type: 'application/octet-stream' })

describe('roms', () => {
  test('save, list (no bytes, newest first), get, delete', async () => {
    await store.saveRom({ crc: 'AAAA0001', name: 'one.nes', bytes: new Uint8Array([1]) })
    await new Promise((r) => setTimeout(r, 5))
    await store.saveRom({ crc: 'AAAA0002', name: 'two.nes', bytes: new Uint8Array([2]) })
    const list = await store.listRoms()
    expect(list.map((r) => r.crc)).toEqual(['AAAA0002', 'AAAA0001'])
    expect(list[0].bytes).toBeUndefined()
    expect([...(await store.getRom('AAAA0001')).bytes]).toEqual([1])
    await store.deleteRom('AAAA0001')
    expect(await store.getRom('AAAA0001')).toBeUndefined()
  })
})

describe('slots', () => {
  test('put and list slots including auto', async () => {
    await store.putSlot('AAAA0001', 2, { state: blob('s2'), thumbnail: blob('t2') })
    await store.putSlot('AAAA0001', 'auto', { state: blob('sa') })
    const slots = await store.listSlots('AAAA0001')
    expect(Object.keys(slots).sort()).toEqual(['2', 'auto'])
    expect(await slots[2].state.text()).toBe('s2')
    expect(typeof slots[2].time).toBe('number')
    await store.deleteSlot('AAAA0001', 'auto')
    expect(Object.keys(await store.listSlots('AAAA0001'))).toEqual(['2'])
  })
})

describe('settings', () => {
  test('get default, set, get', async () => {
    expect(await store.getSetting('sound', true)).toBe(true)
    await store.setSetting('sound', false)
    expect(await store.getSetting('sound', true)).toBe(false)
  })
})

describe('export/import', () => {
  test('round-trips slots and settings', async () => {
    await store.putSlot('AAAA0001', 0, { state: blob('s0') })
    await store.setSetting('vibrate', false)
    const dump = JSON.parse(JSON.stringify(await store.exportSaves()))
    indexedDB.deleteDatabase('obs-baseball')
    const fresh = await openStore()
    await fresh.importSaves(dump)
    expect(await (await fresh.listSlots('AAAA0001'))[0].state.text()).toBe('s0')
    expect(await fresh.getSetting('vibrate', true)).toBe(false)
  })
})
```

- [ ] **Step 2: Run the tests and confirm they fail** (the import fails to resolve)

- [ ] **Step 3: Implement `src/rom-store.js`**

```js
// IndexedDB persistence for ROMs, save states and settings. Nothing leaves the device.
const DB = 'obs-baseball'
const VERSION = 1

function req(r) {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}

export async function openStore() {
  if (typeof indexedDB === 'undefined') throw new Error('IndexedDB unavailable')
  const open = indexedDB.open(DB, VERSION)
  open.onupgradeneeded = () => {
    const db = open.result
    db.createObjectStore('roms', { keyPath: 'crc' })
    db.createObjectStore('slots', { keyPath: ['crc', 'slot'] }).createIndex('byCrc', 'crc')
    db.createObjectStore('settings', { keyPath: 'key' })
  }
  const db = await req(open)
  const tx = (name, mode = 'readonly') => db.transaction(name, mode).objectStore(name)

  return {
    async saveRom({ crc, name, bytes }) {
      await req(tx('roms', 'readwrite').put({ crc, name, bytes, lastPlayed: Date.now() }))
    },
    async touchRom(crc) {
      const rom = await req(tx('roms').get(crc))
      if (rom) await req(tx('roms', 'readwrite').put({ ...rom, lastPlayed: Date.now() }))
    },
    async listRoms() {
      const all = await req(tx('roms').getAll())
      return all
        .map(({ crc, name, lastPlayed }) => ({ crc, name, lastPlayed }))
        .sort((a, b) => b.lastPlayed - a.lastPlayed)
    },
    getRom: (crc) => req(tx('roms').get(crc)),
    deleteRom: (crc) => req(tx('roms', 'readwrite').delete(crc)),

    async putSlot(crc, slot, { state, thumbnail }) {
      await req(tx('slots', 'readwrite').put({ crc, slot: String(slot), state, thumbnail, time: Date.now() }))
    },
    async listSlots(crc) {
      const rows = await req(tx('slots').index('byCrc').getAll(crc))
      return Object.fromEntries(rows.map((r) => [r.slot, r]))
    },
    deleteSlot: (crc, slot) => req(tx('slots', 'readwrite').delete([crc, String(slot)])),

    async getSetting(key, fallback) {
      const row = await req(tx('settings').get(key))
      return row ? row.value : fallback
    },
    setSetting: (key, value) => req(tx('settings', 'readwrite').put({ key, value })),

    async exportSaves() {
      const slots = await req(tx('slots').getAll())
      const settings = await req(tx('settings').getAll())
      return {
        format: 'obs-baseball-saves',
        version: 1,
        settings,
        slots: await Promise.all(slots.map(async (s) => ({
          crc: s.crc, slot: s.slot, time: s.time,
          state: await blobToBase64(s.state),
          thumbnail: s.thumbnail ? await blobToBase64(s.thumbnail) : null,
        }))),
      }
    },
    async importSaves(dump) {
      if (dump?.format !== 'obs-baseball-saves') throw new Error('Not an O.B.S. Baseball save file')
      for (const s of dump.settings) await req(tx('settings', 'readwrite').put(s))
      for (const s of dump.slots) {
        await req(tx('slots', 'readwrite').put({
          crc: s.crc, slot: s.slot, time: s.time,
          state: base64ToBlob(s.state),
          thumbnail: s.thumbnail ? base64ToBlob(s.thumbnail) : undefined,
        }))
      }
    },
  }
}

async function blobToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

function base64ToBlob(b64) {
  const s = atob(b64)
  const bytes = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i)
  return new Blob([bytes], { type: 'application/octet-stream' })
}
```

- [ ] **Step 4: Run the tests and confirm they pass** (5 passed). If jsdom's `Blob` lacks `.text()`/`.arrayBuffer()` under fake-indexeddb structured clone, add `tests/setup.js` with `import { Blob } from 'node:buffer'; globalThis.Blob = Blob` and set `setupFiles: ['tests/setup.js']` in `vitest.config.js`, then re-run.

- [ ] **Step 5: Commit**

```bash
git add src/rom-store.js tests/rom-store.test.js vitest.config.js tests/setup.js
git commit -m "feat: IndexedDB store for ROMs, save slots and settings"
```

---

### Task 4: input (keyboard mapping, two players, remapping)

**Goal:** Turn keyboard events into NES button presses for players 1 and 2, with mappings that can be changed and saved. RetroArch reads gamepads by itself, so this module handles only the keyboard.

**Files:**
- Create: `src/input.js`, `tests/input.test.js`

**Acceptance Criteria:**
- [ ] Default P1: arrows, X=a, Z=b, Enter=start, ShiftLeft/ShiftRight=select. Default P2: I/J/K/L = up/left/down/right, N=a, M=b, Digit7=start, Digit8=select.
- [ ] `lookup(map, code)` returns `{ player, button }` or `null`.
- [ ] `remap(map, player, button, code)` returns a new map, and moves the key if it was already used.
- [ ] `attachKeyboard(target, sink, getMap, onMenu)` calls `sink.down/up` once per press (ignoring key repeat), calls `onMenu` on Escape, calls `preventDefault` on mapped keys, and returns a detach function.

**Verify:** `npx vitest run tests/input.test.js` → all pass

**Steps:**

- [ ] **Step 1: Write failing tests** `tests/input.test.js`

```js
import { test, expect, vi } from 'vitest'
import { DEFAULT_KEYMAP, lookup, remap, attachKeyboard } from '../src/input.js'

test('default lookups', () => {
  expect(lookup(DEFAULT_KEYMAP, 'ArrowUp')).toEqual({ player: 1, button: 'up' })
  expect(lookup(DEFAULT_KEYMAP, 'KeyX')).toEqual({ player: 1, button: 'a' })
  expect(lookup(DEFAULT_KEYMAP, 'ShiftRight')).toEqual({ player: 1, button: 'select' })
  expect(lookup(DEFAULT_KEYMAP, 'KeyN')).toEqual({ player: 2, button: 'a' })
  expect(lookup(DEFAULT_KEYMAP, 'KeyQ')).toBeNull()
})

test('remap moves a key and does not mutate the original', () => {
  const m = remap(DEFAULT_KEYMAP, 1, 'a', 'KeyZ') // Z was P1 b
  expect(lookup(m, 'KeyZ')).toEqual({ player: 1, button: 'a' })
  expect(lookup(m, 'KeyX')).toBeNull()
  expect(lookup(DEFAULT_KEYMAP, 'KeyZ')).toEqual({ player: 1, button: 'b' })
})

test('attachKeyboard sends down/up once, ignores repeat, handles menu', () => {
  const target = new EventTarget()
  const sink = { down: vi.fn(), up: vi.fn() }
  const onMenu = vi.fn()
  const detach = attachKeyboard(target, sink, () => DEFAULT_KEYMAP, onMenu)
  const fire = (type, code, repeat = false) => {
    const e = new KeyboardEvent(type, { code, repeat, cancelable: true })
    target.dispatchEvent(e)
    return e
  }
  expect(fire('keydown', 'KeyX').defaultPrevented).toBe(true)
  fire('keydown', 'KeyX', true)
  fire('keyup', 'KeyX')
  expect(sink.down).toHaveBeenCalledTimes(1)
  expect(sink.down).toHaveBeenCalledWith('a', 1)
  expect(sink.up).toHaveBeenCalledWith('a', 1)
  fire('keydown', 'Escape')
  expect(onMenu).toHaveBeenCalledTimes(1)
  detach()
  fire('keydown', 'KeyX')
  expect(sink.down).toHaveBeenCalledTimes(1)
})
```

- [ ] **Step 2: Run the tests and confirm they fail** (the import fails to resolve)

- [ ] **Step 3: Implement `src/input.js`**

```js
// Keyboard -> NES buttons. A keymap is { [code]: { player, button } }.
export const BUTTONS = ['up', 'down', 'left', 'right', 'a', 'b', 'start', 'select']

export const DEFAULT_KEYMAP = Object.freeze({
  ArrowUp: { player: 1, button: 'up' },
  ArrowDown: { player: 1, button: 'down' },
  ArrowLeft: { player: 1, button: 'left' },
  ArrowRight: { player: 1, button: 'right' },
  KeyX: { player: 1, button: 'a' },
  KeyZ: { player: 1, button: 'b' },
  Enter: { player: 1, button: 'start' },
  ShiftLeft: { player: 1, button: 'select' },
  ShiftRight: { player: 1, button: 'select' },
  KeyI: { player: 2, button: 'up' },
  KeyK: { player: 2, button: 'down' },
  KeyJ: { player: 2, button: 'left' },
  KeyL: { player: 2, button: 'right' },
  KeyN: { player: 2, button: 'a' },
  KeyM: { player: 2, button: 'b' },
  Digit7: { player: 2, button: 'start' },
  Digit8: { player: 2, button: 'select' },
})

export function lookup(map, code) {
  return map[code] ?? null
}

// Assign `code` to player/button: drops any other key bound to that player/button and any old use of `code`.
export function remap(map, player, button, code) {
  const out = {}
  for (const [k, v] of Object.entries(map)) {
    if (k === code) continue
    if (v.player === player && v.button === button) continue
    out[k] = v
  }
  out[code] = { player, button }
  return out
}

export function attachKeyboard(target, sink, getMap, onMenu) {
  const onDown = (e) => {
    if (e.code === 'Escape') { e.preventDefault(); onMenu?.(); return }
    const hit = lookup(getMap(), e.code)
    if (!hit) return
    e.preventDefault()
    if (!e.repeat) sink.down(hit.button, hit.player)
  }
  const onUp = (e) => {
    const hit = lookup(getMap(), e.code)
    if (!hit) return
    e.preventDefault()
    sink.up(hit.button, hit.player)
  }
  target.addEventListener('keydown', onDown)
  target.addEventListener('keyup', onUp)
  return () => {
    target.removeEventListener('keydown', onDown)
    target.removeEventListener('keyup', onUp)
  }
}
```

- [ ] **Step 4: Run the tests and confirm they pass** (3 passed)

- [ ] **Step 5: Commit**

```bash
git add src/input.js tests/input.test.js
git commit -m "feat: keyboard input mapping with remap and two players"
```

---

### Task 5: touch-controls

**Goal:** On-screen controls. The D-pad is one touch area that resolves the thumb position to 0–2 directions (diagonals included) and supports sliding between them. A and B are separate buttons, with multi-touch.

**Files:**
- Create: `src/touch-controls.js`, `tests/touch-controls.test.js`

**Acceptance Criteria:**
- [ ] `dpadDirections(x, y, rect)`: the center dead zone (radius < 18% of the size) → `[]`. Within 22.5° of an axis → one direction. Otherwise → two (a diagonal).
- [ ] `mountTouchControls(root, sink, { vibrate })` builds the D-pad, A, B, Select, Start, and Menu. Pointer events produce `sink.down/up` for player 1. Sliding on the D-pad releases the old directions and presses the new ones. `pointercancel` and `pointerup` release everything held by that pointer. Menu calls `sink.menu()`.
- [ ] It returns `{ destroy }`.

**Verify:** `npx vitest run tests/touch-controls.test.js` → all pass

**Steps:**

- [ ] **Step 1: Write failing tests** `tests/touch-controls.test.js`

```js
import { test, expect, vi } from 'vitest'
import { dpadDirections, mountTouchControls } from '../src/touch-controls.js'

const rect = { left: 0, top: 0, width: 100, height: 100 }

test('dead zone', () => { expect(dpadDirections(52, 49, rect)).toEqual([]) })
test('cardinals', () => {
  expect(dpadDirections(50, 5, rect)).toEqual(['up'])
  expect(dpadDirections(95, 50, rect)).toEqual(['right'])
  expect(dpadDirections(50, 95, rect)).toEqual(['down'])
  expect(dpadDirections(5, 50, rect)).toEqual(['left'])
})
test('diagonals', () => {
  expect(dpadDirections(90, 10, rect).sort()).toEqual(['right', 'up'])
  expect(dpadDirections(10, 90, rect).sort()).toEqual(['down', 'left'])
})

function pointer(el, type, x, y, id = 1) {
  const e = new Event(type, { bubbles: true })
  Object.assign(e, { clientX: x, clientY: y, pointerId: id })
  el.dispatchEvent(e)
}

test('dpad slide releases old direction and presses new one', () => {
  const root = document.createElement('div')
  const sink = { down: vi.fn(), up: vi.fn(), menu: vi.fn() }
  mountTouchControls(root, sink, { vibrate: false })
  const pad = root.querySelector('[data-role=dpad]')
  pad.getBoundingClientRect = () => ({ ...rect, right: 100, bottom: 100 })
  pad.setPointerCapture = () => {}
  pointer(pad, 'pointerdown', 50, 5)
  expect(sink.down).toHaveBeenLastCalledWith('up', 1)
  pointer(pad, 'pointermove', 95, 50)
  expect(sink.up).toHaveBeenLastCalledWith('up', 1)
  expect(sink.down).toHaveBeenLastCalledWith('right', 1)
  pointer(pad, 'pointerup', 95, 50)
  expect(sink.up).toHaveBeenLastCalledWith('right', 1)
})

test('buttons press and release; menu calls sink.menu', () => {
  const root = document.createElement('div')
  const sink = { down: vi.fn(), up: vi.fn(), menu: vi.fn() }
  mountTouchControls(root, sink, { vibrate: false })
  const a = root.querySelector('[data-button=a]')
  a.setPointerCapture = () => {}
  pointer(a, 'pointerdown', 0, 0, 2)
  pointer(a, 'pointercancel', 0, 0, 2)
  expect(sink.down).toHaveBeenCalledWith('a', 1)
  expect(sink.up).toHaveBeenCalledWith('a', 1)
  pointer(root.querySelector('[data-role=menu]'), 'pointerdown', 0, 0, 3)
  expect(sink.menu).toHaveBeenCalled()
})
```

- [ ] **Step 2: Run the tests and confirm they fail** (the import fails to resolve)

- [ ] **Step 3: Implement `src/touch-controls.js`**

```js
// On-screen NES controller. sink = { down(button, player), up(button, player), menu() }.

export function dpadDirections(x, y, rect) {
  const cx = rect.left + rect.width / 2
  const cy = rect.top + rect.height / 2
  const dx = x - cx
  const dy = y - cy
  if (Math.hypot(dx, dy) < Math.min(rect.width, rect.height) * 0.18) return []
  const deg = (Math.atan2(-dy, dx) * 180) / Math.PI // 0 = right, 90 = up
  const a = (deg + 360) % 360
  const sector = Math.round(a / 45) % 8 // 0 right, 1 up-right, 2 up, ... 7 down-right
  return [['right'], ['right', 'up'], ['up'], ['up', 'left'], ['left'], ['left', 'down'], ['down'], ['down', 'right']][sector]
}

const html = `
  <div class="tc-dpad" data-role="dpad" aria-label="D-pad"><span></span></div>
  <div class="tc-mid">
    <button class="tc-small" data-button="select">SELECT</button>
    <button class="tc-small" data-button="start">START</button>
    <button class="tc-small tc-menu" data-role="menu" aria-label="Menu">☰</button>
  </div>
  <div class="tc-ab">
    <button class="tc-round" data-button="b">B</button>
    <button class="tc-round" data-button="a">A</button>
  </div>`

export function mountTouchControls(root, sink, { vibrate = true } = {}) {
  root.classList.add('touch-controls')
  root.innerHTML = html
  const buzz = () => { if (vibrate && navigator.vibrate) navigator.vibrate(12) }
  const cleanups = []
  const on = (el, type, fn) => { el.addEventListener(type, fn); cleanups.push(() => el.removeEventListener(type, fn)) }

  // D-pad: one pointer, held directions tracked as a Set.
  const pad = root.querySelector('[data-role=dpad]')
  let held = new Set()
  let padPointer = null
  const setDirs = (dirs) => {
    const next = new Set(dirs)
    for (const d of held) if (!next.has(d)) sink.up(d, 1)
    for (const d of next) if (!held.has(d)) { sink.down(d, 1); buzz() }
    held = next
  }
  on(pad, 'pointerdown', (e) => {
    padPointer = e.pointerId
    pad.setPointerCapture?.(e.pointerId)
    setDirs(dpadDirections(e.clientX, e.clientY, pad.getBoundingClientRect()))
  })
  on(pad, 'pointermove', (e) => {
    if (e.pointerId !== padPointer) return
    setDirs(dpadDirections(e.clientX, e.clientY, pad.getBoundingClientRect()))
  })
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    on(pad, t, (e) => { if (e.pointerId === padPointer) { padPointer = null; setDirs([]) } })
  }

  // Buttons: each tracks which pointers hold it.
  for (const btn of root.querySelectorAll('[data-button]')) {
    const button = btn.dataset.button
    const pointers = new Set()
    on(btn, 'pointerdown', (e) => {
      btn.setPointerCapture?.(e.pointerId)
      if (pointers.size === 0) { sink.down(button, 1); buzz(); btn.classList.add('pressed') }
      pointers.add(e.pointerId)
    })
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      on(btn, t, (e) => {
        if (!pointers.delete(e.pointerId)) return
        if (pointers.size === 0) { sink.up(button, 1); btn.classList.remove('pressed') }
      })
    }
  }

  on(root.querySelector('[data-role=menu]'), 'pointerdown', () => sink.menu())
  on(root, 'contextmenu', (e) => e.preventDefault())

  return { destroy() { setDirs([]); cleanups.forEach((f) => f()); root.innerHTML = '' } }
}
```

- [ ] **Step 4: Run the tests and confirm they pass** (5 passed)

- [ ] **Step 5: Commit**

```bash
git add src/touch-controls.js tests/touch-controls.test.js
git commit -m "feat: touch controls with sliding D-pad and multitouch buttons"
```

---

### Task 6: emulator wrapper

**Goal:** The only module that talks to Nostalgist. It launches FCEUmm from the app's own core files with a given ROM (and an optional state), and exposes a small API.

**Files:**
- Create: `src/emulator.js`, `tests/emulator.test.js`

**Acceptance Criteria:**
- [ ] `createEmulator({ canvas, romBytes, romName, state })` calls `Nostalgist.launch` with these options:
  - `core: 'fceumm'`
  - `resolveCoreJs` / `resolveCoreWasm` pointing to `./cores/fceumm_libretro.{js,wasm}` (resolved against `import.meta.env.BASE_URL`)
  - `respondToGlobalEvents: false`
  - `rom` as a `File`
  - `state` when it's given
- [ ] The returned object has `down, up, pause, resume, reset, saveState, loadState, screenshot, setMuted, exit`.
- [ ] `saveState()` resolves to `{ state, thumbnail }`.

**Verify:** `npx vitest run tests/emulator.test.js` → all pass

**Steps:**

- [ ] **Step 1: Write failing tests** `tests/emulator.test.js` (Nostalgist is mocked)

```js
import { test, expect, vi } from 'vitest'

const fake = {
  pressDown: vi.fn(), pressUp: vi.fn(), pause: vi.fn(), resume: vi.fn(), restart: vi.fn(),
  saveState: vi.fn(async () => ({ state: new Blob(['s']), thumbnail: new Blob(['t']) })),
  loadState: vi.fn(async () => {}), screenshot: vi.fn(async () => new Blob(['p'])),
  sendCommand: vi.fn(), exit: vi.fn(),
}
const launch = vi.fn(async () => fake)
vi.mock('nostalgist', () => ({ Nostalgist: { launch } }))

const { createEmulator } = await import('../src/emulator.js')

test('launches fceumm from self-hosted core with a File rom', async () => {
  const canvas = document.createElement('canvas')
  const emu = await createEmulator({ canvas, romBytes: new Uint8Array([1, 2]), romName: 'x.nes' })
  const opts = launch.mock.calls[0][0]
  expect(opts.core).toBe('fceumm')
  expect(opts.element).toBe(canvas)
  expect(opts.respondToGlobalEvents).toBe(false)
  expect(opts.rom).toBeInstanceOf(File)
  expect(opts.rom.name).toBe('x.nes')
  expect(String(opts.resolveCoreJs())).toMatch(/cores\/fceumm_libretro\.js$/)
  expect(String(opts.resolveCoreWasm())).toMatch(/cores\/fceumm_libretro\.wasm$/)
  expect(opts.state).toBeUndefined()

  emu.down('a', 2)
  expect(fake.pressDown).toHaveBeenCalledWith({ button: 'a', player: 2 })
  emu.up('a', 2)
  expect(fake.pressUp).toHaveBeenCalledWith({ button: 'a', player: 2 })
  emu.reset()
  expect(fake.restart).toHaveBeenCalled()
  const saved = await emu.saveState()
  expect(await saved.state.text()).toBe('s')
})

test('passes initial state when given', async () => {
  launch.mockClear()
  const state = new Blob(['st'])
  await createEmulator({ canvas: document.createElement('canvas'), romBytes: new Uint8Array([1]), romName: 'y.nes', state })
  expect(launch.mock.calls[0][0].state).toBe(state)
})
```

- [ ] **Step 2: Run the tests and confirm they fail** (the import fails to resolve)

- [ ] **Step 3: Implement `src/emulator.js`**

```js
// The only module that knows about Nostalgist. Future: memory reads for stats go here.
import { Nostalgist } from 'nostalgist'

const coreUrl = (file) => new URL(`${import.meta.env?.BASE_URL ?? './'}cores/${file}`, document.baseURI).href

export async function createEmulator({ canvas, romBytes, romName, state }) {
  const n = await Nostalgist.launch({
    core: 'fceumm',
    element: canvas,
    rom: new File([romBytes], romName, { type: 'application/octet-stream' }),
    ...(state ? { state } : {}),
    resolveCoreJs: () => coreUrl('fceumm_libretro.js'),
    resolveCoreWasm: () => coreUrl('fceumm_libretro.wasm'),
    respondToGlobalEvents: false,
    size: 'auto',
    retroarchConfig: {
      video_smooth: false,
      savestate_thumbnail_enable: true,
      menu_driver: 'null',
      notification_show_autoconfig: false,
      input_auto_game_focus: 1,
    },
    retroarchCoreConfig: {
      fceumm_overscan_h: 'disabled',
      fceumm_overscan_v: 'enabled',
    },
  })

  return {
    down: (button, player = 1) => n.pressDown({ button, player }),
    up: (button, player = 1) => n.pressUp({ button, player }),
    pause: () => n.pause(),
    resume: () => n.resume(),
    reset: () => n.restart(),
    async saveState() {
      const { state, thumbnail } = await n.saveState()
      return { state, thumbnail }
    },
    loadState: (blob) => n.loadState(blob),
    screenshot: () => n.screenshot(),
    setMuted: () => n.sendCommand('MUTE'),
    exit: () => n.exit({ removeCanvas: false }),
  }
}
```

`setMuted` uses the RetroArch `MUTE` toggle command, so `app.js` tracks the current mute state and calls it only when that state changes.

- [ ] **Step 4: Run the tests and confirm they pass** (2 passed)

- [ ] **Step 5: Commit**

```bash
git add src/emulator.js tests/emulator.test.js
git commit -m "feat: Nostalgist wrapper using self-hosted FCEUmm core"
```

---

### Task 7: App screens, menu, auto-save, styling, and the first real run

**Goal:** A working app with these pieces:
- The Home screen: load a ROM, recent ROMs, and resume.
- The Play screen: the game, touch controls on touch devices, and the keyboard.
- The Menu overlay: 4 save slots, reset, sound, vibration, keyboard remapping, export and import, and Home.
- Auto-save when the page is hidden.
- Error messages.
- An original O.B.S. Baseball logo.

**Files:**
- Create: `src/app.js`, `public/icon.svg`
- Modify: `src/main.js`, `src/styles.css`, `index.html`

**Acceptance Criteria:**
- [ ] Loading a non-NES file shows "That file isn't an NES ROM." and stays on Home.
- [ ] Loading a valid ROM stores it, shows "Tap to start", and then the game runs. Known RBI ROMs show the label "RBI Baseball (licensed release)" on the Home list.
- [ ] Touch controls show only when `matchMedia('(pointer: coarse)')` matches, or always if the "Show touch controls" setting is on.
- [ ] Escape or the Menu button pauses the game and opens the menu. Closing the menu resumes.
- [ ] Save to slot N stores the state and thumbnail. Load from slot N restores it. The slot list shows a thumbnail and the time.
- [ ] `visibilitychange` → hidden writes the `'auto'` slot. Home then shows "Resume where you left off" for that ROM.
- [ ] If IndexedDB fails, a banner says "Saves won't be kept in this browser." and play still works.
- [ ] If the emulator fails to launch, an error with a Retry button is shown.
- [ ] Owner check: RBI Baseball runs in Chrome on PC with the keyboard, and the touch controls work in Chrome's phone mode (device toolbar).

**Verify:** `npm test` passes, `npm run build` passes, then a manual run with `npm run dev`.

**Steps:**

- [ ] **Step 1: Create the original logo `public/icon.svg`.** A baseball on a green diamond with "OBS" lettering. It's our own design, with nothing taken from the original game's art.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="96" fill="#0f3d2e"/>
  <path d="M256 70 L442 256 L256 442 L70 256 Z" fill="#1f6b4f" stroke="#e9c46a" stroke-width="14"/>
  <circle cx="256" cy="230" r="92" fill="#f4efe1"/>
  <path d="M190 166 C215 205 215 255 190 294" fill="none" stroke="#d1495b" stroke-width="9" stroke-dasharray="14 9"/>
  <path d="M322 166 C297 205 297 255 322 294" fill="none" stroke="#d1495b" stroke-width="9" stroke-dasharray="14 9"/>
  <text x="256" y="398" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="76" fill="#e9c46a" letter-spacing="6">OBS</text>
</svg>
```

- [ ] **Step 2: Replace `index.html` `<body>`** with the screen markup

```html
<body>
  <div id="banner" class="banner" hidden></div>

  <section id="home" class="screen">
    <header class="brand">
      <img src="./icon.svg" alt="" width="72" height="72" />
      <h1>O.B.S. Baseball</h1>
    </header>
    <p class="hint" id="first-visit">Bring your own NES ROM file. It stays on this device and is never uploaded.</p>
    <label class="big-btn">Load ROM<input id="rom-file" type="file" accept=".nes" hidden /></label>
    <p id="home-error" class="error" hidden></p>
    <ul id="rom-list" class="rom-list"></ul>
  </section>

  <section id="play" class="screen" hidden>
    <div class="stage"><canvas id="screen"></canvas></div>
    <div id="touch"></div>
    <div id="tap-to-start" class="overlay"><button class="big-btn">Tap to start</button></div>
    <div id="launch-error" class="overlay" hidden><p class="error"></p><button class="big-btn">Retry</button></div>
  </section>

  <dialog id="menu" class="menu">
    <h2>Paused</h2>
    <div id="slots" class="slots"></div>
    <div class="menu-row">
      <button data-action="resume" class="big-btn">Resume</button>
      <button data-action="reset">Reset</button>
      <button data-action="home">Home</button>
    </div>
    <div class="menu-row toggles">
      <label><input type="checkbox" data-setting="sound" /> Sound</label>
      <label><input type="checkbox" data-setting="vibrate" /> Vibration</label>
      <label><input type="checkbox" data-setting="forceTouch" /> Show touch controls</label>
    </div>
    <details>
      <summary>Keyboard controls</summary>
      <div id="keymap"></div>
    </details>
    <div class="menu-row">
      <button data-action="export">Export saves</button>
      <label class="btn">Import saves<input id="import-file" type="file" accept=".json" hidden /></label>
    </div>
  </dialog>

  <script type="module" src="./src/main.js"></script>
</body>
```

- [ ] **Step 3: Implement `src/app.js`**

```js
import { openStore } from './rom-store.js'
import { parseHeader, identifyRom, KNOWN_ROMS } from './rom-id.js'
import { applyPatches } from './rom-patcher.js'
import { createEmulator } from './emulator.js'
import { DEFAULT_KEYMAP, BUTTONS, remap, attachKeyboard } from './input.js'
import { mountTouchControls } from './touch-controls.js'

const $ = (sel) => document.querySelector(sel)
const SLOTS = [0, 1, 2, 3]

// In-memory fallback so the app still plays when IndexedDB is unavailable.
function memoryStore() {
  const roms = new Map(); const slots = new Map(); const settings = new Map()
  return {
    async saveRom(r) { roms.set(r.crc, { ...r, lastPlayed: Date.now() }) },
    async touchRom() {},
    async listRoms() { return [...roms.values()].map(({ crc, name, lastPlayed }) => ({ crc, name, lastPlayed })) },
    async getRom(crc) { return roms.get(crc) },
    async deleteRom(crc) { roms.delete(crc) },
    async putSlot(crc, slot, v) { slots.set(`${crc}/${slot}`, { crc, slot: String(slot), ...v, time: Date.now() }) },
    async listSlots(crc) { return Object.fromEntries([...slots.values()].filter((s) => s.crc === crc).map((s) => [s.slot, s])) },
    async deleteSlot(crc, slot) { slots.delete(`${crc}/${slot}`) },
    async getSetting(k, d) { return settings.has(k) ? settings.get(k) : d },
    async setSetting(k, v) { settings.set(k, v) },
    async exportSaves() { return { format: 'obs-baseball-saves', version: 1, settings: [], slots: [] } },
    async importSaves() {},
  }
}

export async function startApp() {
  let store
  try { store = await openStore() } catch {
    store = memoryStore()
    showBanner("Saves won't be kept in this browser.")
  }

  const state = {
    emu: null, crc: null, romName: null, muted: false,
    keymap: await store.getSetting('keymap', DEFAULT_KEYMAP),
    detachKeys: null, touch: null,
  }

  // ---------- Home ----------
  async function renderHome() {
    show('home')
    const list = $('#rom-list')
    const roms = await store.listRoms()
    $('#first-visit').hidden = roms.length > 0
    list.innerHTML = ''
    for (const r of roms) {
      const label = KNOWN_ROMS[r.crc]?.label ?? r.name
      const slots = await store.listSlots(r.crc)
      const li = document.createElement('li')
      li.innerHTML = `<button class="rom-play"></button>${slots.auto ? '<button class="rom-resume">Resume where you left off</button>' : ''}<button class="rom-del" aria-label="Remove">✕</button>`
      li.querySelector('.rom-play').textContent = label
      li.querySelector('.rom-play').onclick = () => play(r.crc)
      li.querySelector('.rom-resume')?.addEventListener('click', () => play(r.crc, slots.auto.state))
      li.querySelector('.rom-del').onclick = async () => { await store.deleteRom(r.crc); renderHome() }
      list.append(li)
    }
  }

  $('#rom-file').addEventListener('change', async (e) => {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (!parseHeader(bytes).valid) return homeError("That file isn't an NES ROM.")
    const { crc } = identifyRom(bytes)
    await store.saveRom({ crc, name: file.name, bytes })
    play(crc)
  })

  function homeError(msg) { const p = $('#home-error'); p.textContent = msg; p.hidden = false }

  // ---------- Play ----------
  async function play(crc, initialState) {
    $('#home-error').hidden = true
    const rom = await store.getRom(crc)
    if (!rom) return homeError('That ROM is no longer saved. Load it again.')
    state.crc = crc
    state.romName = rom.name
    show('play')
    const tap = $('#tap-to-start')
    tap.hidden = false
    // A user tap is required before audio can start on phones.
    tap.querySelector('button').onclick = () => { tap.hidden = true; launch(rom, initialState) }
  }

  async function launch(rom, initialState) {
    const errBox = $('#launch-error')
    errBox.hidden = true
    try {
      const romBytes = applyPatches(rom.bytes, [])
      state.emu = await createEmulator({ canvas: $('#screen'), romBytes, romName: rom.name, state: initialState })
      await store.touchRom(rom.crc)
      if (!(await store.getSetting('sound', true))) { state.emu.setMuted(); state.muted = true }
      await attachInputs()
    } catch (err) {
      console.error(err)
      errBox.querySelector('.error').textContent = 'The emulator failed to start. Check your connection the first time you play, then retry.'
      errBox.hidden = false
      errBox.querySelector('button').onclick = () => launch(rom, initialState)
    }
  }

  const sink = {
    down: (b, p) => state.emu?.down(b, p),
    up: (b, p) => state.emu?.up(b, p),
    menu: () => openMenu(),
  }

  async function attachInputs() {
    detachInputs()
    state.detachKeys = attachKeyboard(window, sink, () => state.keymap, openMenu)
    const touchWanted = matchMedia('(pointer: coarse)').matches || (await store.getSetting('forceTouch', false))
    if (touchWanted) state.touch = mountTouchControls($('#touch'), sink, { vibrate: await store.getSetting('vibrate', true) })
    document.body.classList.toggle('has-touch', touchWanted)
  }

  function detachInputs() {
    state.detachKeys?.(); state.detachKeys = null
    state.touch?.destroy(); state.touch = null
  }

  async function stopGame() {
    detachInputs()
    state.emu?.exit()
    state.emu = null
  }

  // ---------- Auto-save ----------
  async function autoSave() {
    if (!state.emu || !state.crc) return
    try { await store.putSlot(state.crc, 'auto', await state.emu.saveState()) } catch (err) { console.warn('auto-save failed', err) }
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') autoSave() })
  window.addEventListener('pagehide', autoSave)

  // ---------- Menu ----------
  const menu = $('#menu')
  async function openMenu() {
    if (!state.emu || menu.open) return
    state.emu.pause()
    await renderMenu()
    menu.showModal()
  }
  function closeMenu() { menu.close(); state.emu?.resume() }
  menu.addEventListener('cancel', (e) => { e.preventDefault(); closeMenu() })

  async function renderMenu() {
    const slots = await store.listSlots(state.crc)
    const box = $('#slots')
    box.innerHTML = ''
    for (const n of SLOTS) {
      const s = slots[n]
      const div = document.createElement('div')
      div.className = 'slot'
      div.innerHTML = `<div class="thumb"></div><div class="slot-label">Slot ${n + 1}<br><small>${s ? new Date(s.time).toLocaleString() : 'Empty'}</small></div><button data-save>Save</button><button data-load ${s ? '' : 'disabled'}>Load</button>`
      if (s?.thumbnail) {
        const img = new Image(); img.src = URL.createObjectURL(s.thumbnail); div.querySelector('.thumb').append(img)
      }
      div.querySelector('[data-save]').onclick = async () => { await store.putSlot(state.crc, n, await state.emu.saveState()); renderMenu() }
      div.querySelector('[data-load]').onclick = async () => { await state.emu.loadState(s.state); closeMenu() }
      box.append(div)
    }
    for (const input of menu.querySelectorAll('[data-setting]')) {
      const key = input.dataset.setting
      input.checked = await store.getSetting(key, key === 'forceTouch' ? false : true)
    }
    renderKeymap()
  }

  menu.addEventListener('click', async (e) => {
    const action = e.target.closest('[data-action]')?.dataset.action
    if (action === 'resume') closeMenu()
    if (action === 'reset') { state.emu.reset(); closeMenu() }
    if (action === 'home') { menu.close(); await autoSave(); await stopGame(); renderHome() }
    if (action === 'export') downloadJson(await store.exportSaves(), 'obs-baseball-saves.json')
  })

  menu.addEventListener('change', async (e) => {
    const key = e.target.dataset?.setting
    if (key) {
      await store.setSetting(key, e.target.checked)
      if (key === 'sound' && state.muted === e.target.checked) { state.emu.setMuted(); state.muted = !e.target.checked }
      if (key === 'vibrate' || key === 'forceTouch') await attachInputs()
    }
    if (e.target.id === 'import-file' && e.target.files[0]) {
      try { await store.importSaves(JSON.parse(await e.target.files[0].text())); renderMenu() }
      catch { alertInMenu('That file is not an O.B.S. Baseball save file.') }
      e.target.value = ''
    }
  })

  function renderKeymap() {
    const box = $('#keymap')
    box.innerHTML = ''
    for (const player of [1, 2]) {
      for (const button of BUTTONS) {
        const codes = Object.entries(state.keymap).filter(([, v]) => v.player === player && v.button === button).map(([k]) => k)
        const row = document.createElement('div')
        row.className = 'key-row'
        row.innerHTML = `<span>P${player} ${button.toUpperCase()}</span><button>${codes.join(', ') || '—'}</button>`
        row.querySelector('button').onclick = (ev) => {
          ev.target.textContent = 'Press a key…'
          const once = async (k) => {
            k.preventDefault(); k.stopPropagation()
            window.removeEventListener('keydown', once, true)
            if (k.code !== 'Escape') {
              state.keymap = remap(state.keymap, player, button, k.code)
              await store.setSetting('keymap', state.keymap)
            }
            renderKeymap()
          }
          window.addEventListener('keydown', once, true)
        }
        box.append(row)
      }
    }
  }

  function alertInMenu(msg) { const p = document.createElement('p'); p.className = 'error'; p.textContent = msg; $('#slots').before(p) }

  renderHome()
}

function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id
}

function showBanner(msg) { const b = $('#banner'); b.textContent = msg; b.hidden = false }

function downloadJson(obj, name) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(obj)], { type: 'application/json' }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
```

- [ ] **Step 4: Replace `src/main.js`**

```js
import { startApp } from './app.js'
startApp()
```

- [ ] **Step 5: Replace `src/styles.css`** (landscape: D-pad left, game center, A/B right; portrait: game top, controls bottom)

```css
:root { --bg: #0f3d2e; --field: #1f6b4f; --chalk: #f4efe1; --gold: #e9c46a; --red: #d1495b; }
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; background: var(--bg); color: var(--chalk); font-family: system-ui, sans-serif; overscroll-behavior: none; }
button, .btn { font: inherit; color: var(--chalk); background: var(--field); border: 2px solid var(--gold); border-radius: 10px; padding: .5em 1em; cursor: pointer; }
button:disabled { opacity: .4; }
.big-btn { display: inline-block; font-size: 1.25rem; font-weight: 700; padding: .8em 1.6em; background: var(--red); border: 0; border-radius: 14px; color: #fff; cursor: pointer; }
.banner { background: var(--gold); color: #222; padding: .5em 1em; text-align: center; }
.error { color: #ffb4b4; }
.hint { opacity: .85; max-width: 32em; }

#home { padding: 1.5rem; display: flex; flex-direction: column; align-items: center; gap: 1rem; text-align: center; }
.brand { display: flex; align-items: center; gap: .75rem; }
.brand h1 { font-size: 2rem; letter-spacing: .08em; color: var(--gold); margin: 0; }
.rom-list { list-style: none; padding: 0; width: min(100%, 28rem); display: grid; gap: .5rem; }
.rom-list li { display: flex; gap: .5rem; flex-wrap: wrap; }
.rom-play { flex: 1; text-align: left; }
.rom-resume { background: var(--red); border: 0; }

#play { position: fixed; inset: 0; display: grid; touch-action: none; user-select: none; -webkit-user-select: none; }
.stage { display: grid; place-items: center; min-height: 0; background: #000; }
#screen { image-rendering: pixelated; aspect-ratio: 256 / 224; width: 100%; height: 100%; object-fit: contain; max-width: 100%; max-height: 100%; }
.overlay { position: absolute; inset: 0; display: grid; place-content: center; gap: 1rem; text-align: center; background: rgb(0 0 0 / .6); }
.overlay[hidden] { display: none; }

/* Touch controls */
.touch-controls { display: grid; align-items: center; padding: max(env(safe-area-inset-left), 12px); }
.tc-dpad { position: relative; width: 150px; height: 150px; border-radius: 50%; background: radial-gradient(circle, #2a2a2a 0 30%, #1b1b1b 31%); touch-action: none; }
.tc-dpad::before, .tc-dpad::after { content: ''; position: absolute; background: #3a3a3a; border-radius: 8px; }
.tc-dpad::before { left: 37%; right: 37%; top: 8%; bottom: 8%; }
.tc-dpad::after { top: 37%; bottom: 37%; left: 8%; right: 8%; }
.tc-ab { display: flex; gap: 18px; align-items: center; }
.tc-round { width: 76px; height: 76px; border-radius: 50%; background: var(--red); border: 0; color: #fff; font-size: 1.4rem; font-weight: 800; touch-action: none; }
.tc-ab .tc-round:first-child { transform: translateY(22px); }
.tc-round.pressed, .tc-small.pressed { filter: brightness(1.4); }
.tc-mid { display: flex; gap: 10px; justify-content: center; }
.tc-small { font-size: .75rem; padding: .4em .9em; border-radius: 999px; background: #333; border: 0; touch-action: none; }

/* Landscape: [dpad][game][ab] */
@media (orientation: landscape) {
  body.has-touch #play { grid-template-columns: 1fr auto 1fr; }
  body.has-touch .stage { grid-column: 2; grid-row: 1; height: 100vh; aspect-ratio: 256 / 224; }
  body.has-touch #touch { display: contents; }
  body.has-touch .tc-dpad { grid-column: 1; grid-row: 1; justify-self: center; align-self: end; margin-bottom: 18vh; }
  body.has-touch .tc-ab { grid-column: 3; grid-row: 1; justify-self: center; align-self: end; margin-bottom: 18vh; }
  body.has-touch .tc-mid { grid-column: 3; grid-row: 1; align-self: start; margin-top: 4vh; }
}
/* Portrait: game on top, controls below */
@media (orientation: portrait) {
  body.has-touch #play { grid-template-rows: auto 1fr; }
  body.has-touch .stage { width: 100vw; aspect-ratio: 256 / 224; }
  body.has-touch .touch-controls { grid-template-columns: 1fr 1fr; grid-template-rows: auto 1fr; }
  body.has-touch .tc-mid { grid-column: 1 / 3; padding: 12px; }
  body.has-touch .tc-dpad { justify-self: center; }
  body.has-touch .tc-ab { justify-self: center; }
}

/* Menu */
.menu { background: var(--bg); color: var(--chalk); border: 2px solid var(--gold); border-radius: 16px; width: min(94vw, 34rem); max-height: 92vh; overflow: auto; }
.menu::backdrop { background: rgb(0 0 0 / .7); }
.slots { display: grid; gap: .5rem; }
.slot { display: grid; grid-template-columns: 64px 1fr auto auto; gap: .5rem; align-items: center; }
.thumb { width: 64px; height: 56px; background: #000; }
.thumb img { width: 100%; height: 100%; image-rendering: pixelated; object-fit: cover; }
.menu-row { display: flex; gap: .5rem; flex-wrap: wrap; margin: .75rem 0; }
.toggles label { display: flex; gap: .35rem; align-items: center; }
.key-row { display: flex; justify-content: space-between; padding: .2rem 0; }
.btn input { display: none; }
```

- [ ] **Step 6: Run the unit tests and the build**

Run: `npm test && npm run build`
Expected: all tests pass, then "check-no-rom: ok"

- [ ] **Step 7: Manual run in Chrome on PC**

Run: `npm run dev`, open the printed URL, click **Load ROM**, and pick the owner's `RBIBase.nes`. Unzip it first to a folder outside `public/`, e.g. `roms/`, which is ignored by git. Check each item:
- The game boots and the keyboard works: arrows, X, Z, Enter, Shift.
- Esc opens the menu. Save slot 1, play on, load slot 1, and confirm the game returns to the saved moment.
- Switch to another tab and back, then Home → "Resume where you left off" appears and works.
- In Chrome DevTools device toolbar (a Pixel preset, both orientations), turn on "Show touch controls". Then drag on the D-pad and confirm the direction changes as you slide.
- No double input from a connected gamepad, if one is available.
- If a gamepad presses twice per tap, or any check fails, use superpowers-extended-cc:systematic-debugging before changing code.

**User Verification Required:**
Before marking this task complete, you MUST call AskUserQuestion:
```yaml
AskUserQuestion:
  question: "O.B.S. Baseball is running at the local URL. Does RBI Baseball play correctly on your PC (keyboard controls, save/load, and resume)?"
  header: "Verification"
  options:
    - label: "Works"
      description: "Game runs, controls and saves work. Move on to install/offline and deployment."
    - label: "Problems"
      description: "Something is wrong. Describe it and I'll fix it before moving on."
```

- [ ] **Step 8: Commit**

```bash
git add index.html src public/icon.svg
git commit -m "feat: home, play and menu screens with saves, auto-save and touch layout"
```

---

### Task 8: Installable PWA and offline use

**Goal:** The app can be installed on Android (manifest + icons) and works offline after the first visit, including the core files.

**Files:**
- Modify: `vite.config.js`
- Create: `public/icon-maskable.svg`

**Acceptance Criteria:**
- [ ] `npm run build` writes `dist/manifest.webmanifest` and `dist/sw.js`.
- [ ] The precache includes `cores/fceumm_libretro.js` and `cores/fceumm_libretro.wasm`.
- [ ] Chrome DevTools → Application shows the manifest with no installability errors. With Network set to "Offline", a reload still opens the app, and a stored ROM still launches.

**Verify:** `npm run build && npx vite preview` → check in DevTools as described above

**Steps:**

- [ ] **Step 1: Create `public/icon-maskable.svg`.** It's the same art with padding for Android's circular masks.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#0f3d2e"/>
  <g transform="translate(76 76) scale(0.703)">
    <path d="M256 70 L442 256 L256 442 L70 256 Z" fill="#1f6b4f" stroke="#e9c46a" stroke-width="14"/>
    <circle cx="256" cy="230" r="92" fill="#f4efe1"/>
    <path d="M190 166 C215 205 215 255 190 294" fill="none" stroke="#d1495b" stroke-width="9" stroke-dasharray="14 9"/>
    <path d="M322 166 C297 205 297 255 322 294" fill="none" stroke="#d1495b" stroke-width="9" stroke-dasharray="14 9"/>
    <text x="256" y="398" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="76" fill="#e9c46a" letter-spacing="6">OBS</text>
  </g>
</svg>
```

- [ ] **Step 2: Replace `vite.config.js`**

```js
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: './',
  build: { target: 'es2022' },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'icon-maskable.svg'],
      manifest: {
        name: 'O.B.S. Baseball',
        short_name: 'OBS Baseball',
        description: 'Play your own NES baseball ROM on phone or PC.',
        start_url: './',
        scope: './',
        display: 'fullscreen',
        orientation: 'any',
        background_color: '#0f3d2e',
        theme_color: '#0f3d2e',
        icons: [
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: 'icon-maskable.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,wasm}'],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        globIgnores: ['**/*.nes', '**/*.zip'],
      },
    }),
  ],
})
```

- [ ] **Step 3: Build and check**

Run: `npm run build`
Expected: the vite-plugin-pwa output lists the precache entries, including `cores/fceumm_libretro.wasm`, and then "check-no-rom: ok".

Run: `npx vite preview`, then go through the DevTools checklist in the Acceptance Criteria. If Chrome says it needs PNG icons, add 192/512 PNG renders of `icon.svg` (export them with Chrome, or `npx @vite-pwa/assets-generator --preset minimal public/icon.svg`), and add them to `icons`.

- [ ] **Step 4: Commit**

```bash
git add vite.config.js public/icon-maskable.svg package.json package-lock.json
git commit -m "feat: installable PWA with offline core caching"
```

---

### Task 9: Deploy to GitHub Pages

**Goal:** A push to `main` builds the site, confirms there's no ROM in it, and publishes it to GitHub Pages.

**Files:**
- Create: `.github/workflows/deploy.yml`, `README.md`

**Acceptance Criteria:**
- [ ] The workflow runs `npm ci`, `npm test`, and `npm run build` (which runs the ROM check), then deploys `dist/` with the official Pages actions.
- [ ] The README explains what the app is, that users must supply their own ROM, how to run it locally, and the GPL notice for the FCEUmm/RetroArch core.
- [ ] Before any push, confirm with the owner: the GitHub repo name, public or private, and their go-ahead to push. Publishing is outward-facing.

**Verify:** The GitHub Actions run is green and the Pages URL loads the Home screen.

**Steps:**

- [ ] **Step 1: Create `.github/workflows/deploy.yml`**

```yaml
name: Deploy to GitHub Pages
on:
  push:
    branches: [main]
  workflow_dispatch:
permissions:
  contents: read
  pages: write
  id-token: write
concurrency:
  group: pages
  cancel-in-progress: true
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
          cache: npm
      - run: npm ci
      - run: npm test
      - run: npm run build
      - uses: actions/upload-pages-artifact@v3
        with:
          path: dist
  deploy:
    needs: build
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - id: deployment
        uses: actions/deploy-pages@v4
```

- [ ] **Step 2: Create `README.md`**

```markdown
# O.B.S. Baseball

A free web app for playing NES baseball on your phone or PC. Install it from your browser for full-screen,
offline play.

**Bring your own ROM.** This app does not include, download, or upload any game. Load a ROM you made from
your own cartridge; it is stored only in your browser on your device.

## Controls
- **Phone:** on-screen D-pad (slide between directions), A, B, Start, Select, ☰ menu.
- **Keyboard:** arrows, X = A, Z = B, Enter = Start, Shift = Select, Esc = menu. Remap them in the menu.
  Player 2: I/J/K/L, N = A, M = B, 7 = Start, 8 = Select.
- **Controllers:** standard USB/Bluetooth gamepads are detected automatically.

## Run locally
    npm install
    npm run dev

## Credits and licenses
Emulation is done by the FCEUmm libretro core (GPL-2.0) via RetroArch (GPL-3.0) and Nostalgist.js (MIT).
```

- [ ] **Step 3: Commit**

```bash
git add .github/workflows/deploy.yml README.md
git commit -m "ci: build, ROM-check and deploy to GitHub Pages"
```

- [ ] **Step 4: Ask the owner before publishing.** Confirm the repo name and visibility. Then:

```bash
gh repo create <name> --public --source . --push
gh api -X POST repos/{owner}/<name>/pages -f build_type=workflow
gh run watch
```
Expected: the run succeeds. Open `https://<owner>.github.io/<name>/` and the Home screen loads.

---

### Task 10: Owner test on Android

**Goal:** The owner confirms the hosted app installs and plays RBI Baseball well on their Android phone.

**Files:** none (any fixes found go in follow-up commits, using superpowers-extended-cc:systematic-debugging)

**Acceptance Criteria:**
- [ ] It installs from Chrome ("Add to Home screen" / "Install app") and opens full screen.
- [ ] Their ROM loads from the phone's storage. Sound plays after "Tap to start".
- [ ] Touch controls feel right in landscape and portrait (D-pad slide, A/B, Start/Select, Menu).
- [ ] Saves, auto-resume, and offline launch work.

**Verify:** The owner's answer below.

**Steps:**

- [ ] **Step 1: Send the owner the Pages URL and these steps:**
  1. Copy `RBIBase.nes` to the phone (unzipped).
  2. Open the link in Chrome, then menu ⋮ → Install app.
  3. Open O.B.S. Baseball, tap Load ROM, and pick the file.
  4. Play an inning in landscape and portrait. Save to a slot, switch apps, come back, and resume.
  5. Turn on airplane mode, open the app again, and play.

**User Verification Required:**
Before marking this task complete, you MUST call AskUserQuestion:
```yaml
AskUserQuestion:
  question: "On your Android phone: does O.B.S. Baseball install, play RBI Baseball with good touch controls, save/resume, and work offline?"
  header: "Verification"
  options:
    - label: "All good"
      description: "Phone experience works. Version 1 is done."
    - label: "Issues"
      description: "Tell me what felt wrong (controls, sound, layout, saves, speed) and I'll fix it."
```
