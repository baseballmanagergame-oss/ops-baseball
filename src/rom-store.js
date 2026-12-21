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
    close: () => db.close(),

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
