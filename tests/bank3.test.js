import { test, expect } from 'vitest'
import { Cpu } from './tools/cpu6502.js'
import { assemble } from '../src/patches/asm6502.js'
import { fasterRunners, SPEED_HELPER_OFFSET } from '../src/patches/faster-runners.js'
import { FAR_ADDR, GLUE_END, glue, stub, bank3Patch, resetStubs, RAM, R7_SHADOW } from '../src/patches/bank3.js'

// A tiny MMC3 model: a write to $8000 picks the register (low 3 bits; bits 6/7 are mode bits and must stay 0, as
// the game always writes plain 6 or 7), a write to $8001 loads it. Only R7 (the 8 KB bank at $A000) is tracked.
// The game keeps a RAM shadow of R7 at $20 and the NMI restores R7 from that shadow (see
// docs/rbi-fielding-notes.md, "Far call to bank 3"), so the model starts with shadow and register agreeing.
function machine() {
  const mem = new Uint8Array(0x10000)
  const banks = { r7: 5, select: 7 }
  mem[R7_SHADOW] = 5
  const cpu = new Cpu(mem)
  const writes = []
  cpu.onWrite = (a, v) => {
    if (a === 0x8000) { banks.select = v; writes.push(['select', v]) }
    if (a === 0x8001) { if ((banks.select & 7) === 7) banks.r7 = v & 7; writes.push(['data', v]) }
    if (a === R7_SHADOW) writes.push(['shadow', v])
  }
  return { mem, cpu, banks, writes }
}

// What the game's NMI does to the mapper: save the R7 shadow, map its own bank (shadow first), run, then put the saved
// value back (shadow first) and leave $8000 selecting R7.
function nmi(mem, banks) {
  const saved = mem[R7_SHADOW]
  mem[R7_SHADOW] = 2; banks.select = 7; banks.r7 = 2
  mem[R7_SHADOW] = saved; banks.select = 7; banks.r7 = saved & 7
}

function setup(target = 'SEC\nLDA #$42\nLDX #0\nLDY #0\nRTS') {
  resetStubs()
  const s = stub('test', 0xa010)
  const m = machine()
  m.mem.set(glue().bytes, FAR_ADDR)
  m.mem.set(assemble(target, 0xa010).bytes, 0xa010)
  return { s, ...m }
}

test('far call maps bank 3, runs the target, restores the bank, keeps X/Y, returns A and carry', () => {
  const { s, cpu, banks } = setup()
  let seenBank
  const step = cpu.step.bind(cpu)
  cpu.step = () => { if (cpu.pc === 0xa010) seenBank = banks.r7; return step() }
  const r = cpu.call(s.addr, { a: 1, x: 0x11, y: 0x22 })
  expect(seenBank).toBe(3)
  expect(banks.r7).toBe(5)
  expect(r.a).toBe(0x42); expect(r.x).toBe(0x11); expect(r.y).toBe(0x22); expect(r.p & 1).toBe(1)
})

test('carry clear from the routine reaches the caller too, and the target sees the caller X/Y', () => {
  const { s, cpu } = setup('CLC\nTXA\nSTA $0300\nTYA\nSTA $0301\nLDA #7\nRTS')
  const r = cpu.call(s.addr, { a: 1, x: 0x33, y: 0x44, p: 0x25 })
  expect(r.p & 1).toBe(0)
  expect(r.a).toBe(7)
  expect(cpu.mem[0x300]).toBe(0x33); expect(cpu.mem[0x301]).toBe(0x44)
})

test('bank switch follows the game protocol: shadow first, then $8000 = 7 (no mode bits), then $8001', () => {
  const { s, cpu, writes } = setup()
  cpu.call(s.addr)
  expect(writes).toEqual([
    ['shadow', 3], ['select', 7], ['data', 3], // map bank 3
    ['shadow', 5], ['select', 7], ['data', 5], // put the game's bank back
  ])
})

test('an NMI at any instruction boundary of the far call never breaks the mapping', () => {
  const { s, cpu, banks, mem } = setup()
  const total = cpu.call(s.addr).steps
  for (let k = 0; k <= total; k++) {
    banks.r7 = 5; banks.select = 7; mem[R7_SHADOW] = 5
    let n = 0, wrongBank = false
    const step = cpu.step.bind(cpu)
    cpu.step = () => {
      if (n++ === k) nmi(mem, banks)
      if (cpu.pc >= 0xa000 && cpu.pc < 0xc000 && banks.r7 !== 3) wrongBank = true
      return step()
    }
    const r = cpu.call(s.addr, { x: 0x11, y: 0x22 })
    cpu.step = step
    expect(wrongBank, `NMI before step ${k}`).toBe(false)
    expect(banks.r7, `NMI before step ${k}`).toBe(5)
    expect(mem[R7_SHADOW]).toBe(5)
    expect([r.a, r.x, r.y]).toEqual([0x42, 0x11, 0x22])
  }
})

test('stub with a preceding instruction keeps the caller A for the target', () => {
  resetStubs()
  const s = stub('pre', 0xa010, { before: 'JSR $E100' })
  const { mem, cpu } = machine()
  mem.set(glue().bytes, FAR_ADDR)
  mem[0xe100] = 0x60
  mem.set(assemble('LDA $06F8\nRTS', 0xa010).bytes, 0xa010) // SAVEA holds the A the stub saw
  expect(cpu.call(s.addr, { a: 0x5c }).a).toBe(0x5c)
})

test('glue stays inside $EEE1-$EF9F and bank3Patch maps addresses', () => {
  resetStubs()
  for (let i = 0; i < 6; i++) stub('s' + i, 0xa010 + i)
  const g = glue()
  expect(g.offset).toBe(0xeef1)
  expect(0xeee1 + g.bytes.length - 1).toBeLessThanOrEqual(GLUE_END)
  expect(bank3Patch(0xa000, [1])).toEqual({ offset: 0x6010, bytes: [1] })
  expect(bank3Patch(0xbfff, [1]).offset).toBe(0x800f)
  expect(() => bank3Patch(0x9fff, [1])).toThrow()
  expect(() => bank3Patch(0xbfff, [1, 2])).toThrow()
  expect(RAM.SAVEA).toBe(0x06f8)
})

test('the glue never overlaps the faster-runners helper (bank 7 $EFA0 to $EFDB at most, after GLUE_END)', () => {
  resetStubs()
  for (let i = 0; i < 6; i++) stub('s' + i, 0xa010 + i)
  const g = glue()
  const runner = fasterRunners.patches.find((p) => p.offset === SPEED_HELPER_OFFSET)
  expect(runner.offset).toBe(0xefb0)
  expect(runner.offset + runner.bytes.length - 1).toBeLessThanOrEqual(0xefeb) // $EFDB: the free space ends there
  expect(g.offset + g.bytes.length - 1).toBeLessThan(runner.offset)
  expect(0xe010 + (GLUE_END - 0xe000)).toBeLessThan(runner.offset)
  resetStubs()
})

test('stubs are packed after FAR in registration order, and the glue throws when it would pass $EF9F', () => {
  resetStubs()
  const a = stub('a', 0xa010)
  const b = stub('b', 0xa020, { before: 'NOP' })
  expect(a.addr).toBeGreaterThan(FAR_ADDR)
  expect(b.addr).toBe(a.addr + 16) // STA abs, LDA #, STA abs, LDA #, STA abs, JMP abs
  expect(() => { for (let i = 0; i < 40; i++) stub('x' + i, 0xa000) }).toThrow(/EF9F/)
  resetStubs()
})
