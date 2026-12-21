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
