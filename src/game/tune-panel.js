// Slider panel for every tuning value. Changes apply immediately and are saved on this device.
import { TUNING_SCHEMA, saveTuning, resetTuning } from './tuning.js'

export function mountTunePanel(root, tuning, { storage = globalThis.localStorage } = {}) {
  root.innerHTML = ''
  const rows = TUNING_SCHEMA.map(([key, label, min, max, step]) => {
    const row = document.createElement('label')
    row.className = 'tune-row'
    row.innerHTML = '<span></span><input type="range"><output></output>'
    row.querySelector('span').textContent = label
    const input = row.querySelector('input')
    Object.assign(input, { min, max, step }); input.value = tuning[key]; input.dataset.key = key
    const out = row.querySelector('output'); out.textContent = tuning[key]
    input.addEventListener('input', () => { tuning[key] = Number(input.value); out.textContent = input.value; saveTuning(tuning, storage) })
    root.append(row)
    return { key, input, out }
  })
  const reset = document.createElement('button')
  reset.textContent = 'Reset to defaults'; reset.dataset.reset = ''
  reset.addEventListener('click', () => {
    const d = resetTuning(storage)
    for (const r of rows) { tuning[r.key] = d[r.key]; r.input.value = d[r.key]; r.out.textContent = d[r.key] }
  })
  root.append(reset)
}
