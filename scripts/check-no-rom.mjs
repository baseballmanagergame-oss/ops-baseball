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
