import 'fake-indexeddb/auto'
import { describe, test, expect, beforeEach } from 'vitest'
import { openStore } from '../src/rom-store.js'

let store
beforeEach(async () => {
  store?.close()
  await new Promise((resolve, reject) => {
    const r = indexedDB.deleteDatabase('ops-baseball')
    r.onsuccess = () => resolve()
    r.onerror = () => reject(r.error)
  })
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
    store.close()
    await new Promise((resolve, reject) => {
      const r = indexedDB.deleteDatabase('ops-baseball')
      r.onsuccess = () => resolve()
      r.onerror = () => reject(r.error)
    })
    const fresh = await openStore()
    store = fresh
    await fresh.importSaves(dump)
    expect(await (await fresh.listSlots('AAAA0001'))[0].state.text()).toBe('s0')
    expect(await fresh.getSetting('vibrate', true)).toBe(false)
  })

  test('importSaves rejects a non-save object', async () => {
    await expect(store.importSaves({})).rejects.toThrow()
  })
})

describe('unavailable', () => {
  test('openStore rejects when indexedDB is undefined', async () => {
    const saved = globalThis.indexedDB
    delete globalThis.indexedDB
    try {
      await expect(openStore()).rejects.toThrow()
    } finally {
      globalThis.indexedDB = saved
    }
  })
})
