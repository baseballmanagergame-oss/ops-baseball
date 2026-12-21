import { Resvg } from '@resvg/resvg-js'
import { readFileSync, writeFileSync } from 'node:fs'

const svg = readFileSync(new URL('../public/icon.svg', import.meta.url), 'utf8')
for (const size of [192, 512]) {
  const png = new Resvg(svg, {
    fitTo: { mode: 'width', value: size },
    font: { loadSystemFonts: true },
  }).render().asPng()
  writeFileSync(new URL(`../public/icon-${size}.png`, import.meta.url), png)
  console.log(`wrote public/icon-${size}.png`)
}
