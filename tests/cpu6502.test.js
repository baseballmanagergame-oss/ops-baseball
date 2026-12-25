import { test, expect } from 'vitest'
import { Cpu } from './tools/cpu6502.js'
import { assemble } from '../src/patches/asm6502.js'

function load(src, org = 0xa000, symbols) {
  const mem = new Uint8Array(0x10000)
  const { bytes, labels } = assemble(src, org, symbols)
  mem.set(bytes, org)
  return { mem, cpu: new Cpu(mem), labels }
}

test('ADC/SBC with carry and overflow', () => {
  const { cpu } = load('CLC\nADC #$50\nRTS')
  let r = cpu.call(0xa000, { a: 0x50 })
  expect(r.a).toBe(0xa0); expect(r.p & 0x40).toBe(0x40); expect(r.p & 0x01).toBe(0) // V set, C clear
  const s = load('SEC\nSBC #$01\nRTS')
  r = s.cpu.call(0xa000, { a: 0x00 })
  expect(r.a).toBe(0xff); expect(r.p & 0x01).toBe(0); expect(r.p & 0x80).toBe(0x80)
})

test('CMP sets carry when A >= operand; branches; loops', () => {
  const { cpu } = load(`
      LDX #0
      LDY #10
  l:  INX
      DEY
      BNE l
      CPX #10
      BCC bad
      TXA
      RTS
  bad: LDA #$EE
      RTS`)
  expect(cpu.call(0xa000).a).toBe(10)
})

test('JSR/RTS nesting, stack, indirect pointer', () => {
  const { cpu, mem } = load(`
      LDA #$34
      STA $36
      LDA #$12
      STA $37
      LDY #2
      JSR sub
      RTS
  sub: LDA ($36),Y
      PHA
      PLA
      RTS`)
  mem[0x1236] = 0x77
  expect(cpu.call(0xa000).a).toBe(0x77)
})

test('JMP (ind) page-wrap bug and write hook ignores ROM writes', () => {
  const writes = []
  const { cpu, mem } = load('LDA #7\nSTA $8000\nJMP ($02FF)')
  mem[0x02ff] = 0x00; mem[0x0200] = 0xa1; mem[0x0300] = 0xff // wraps to $0200 for the high byte
  mem[0xa100] = 0x60 // RTS at $A100 (sentinel return lands back in call())
  cpu.onWrite = (a, v) => writes.push([a, v])
  cpu.call(0xa000)
  expect(writes).toEqual([[0x8000, 7]])
  expect(mem[0x8000]).toBe(0)
})

test('BRK and runaway code throw', () => {
  expect(() => load('BRK').cpu.call(0xa000)).toThrow(/BRK/)
  expect(() => load('l: JMP l').cpu.call(0xa000, { maxSteps: 1000 })).toThrow(/steps/)
})

test('step(), cycles, BIT, shifts, compare, transfers, PHP/PLP', () => {
  const { cpu, mem } = load(`
      LDA #$0F
      BIT $40
      PHP
      PLA
      RTS`)
  mem[0x40] = 0xc0
  const r = cpu.call(0xa000)
  expect(r.steps).toBe(5)
  expect(r.cycles).toBe(2 + 3 + 3 + 4 + 6)
  expect(r.a & 0xc2).toBe(0xc2) // N, V from memory, Z since A&M = 0
  expect(r.a & 0x30).toBe(0x30) // PHP pushes B and bit 5

  const s = load('SEC\nROL\nASL\nLSR\nROR\nTAX\nRTS')
  const q = s.cpu.call(0xa000, { a: 0x81 })
  // ROL: 0x03 C=1; ASL: 0x06 C=0; LSR: 0x03 C=0; ROR: 0x01 C=1
  expect(q.a).toBe(1); expect(q.x).toBe(1); expect(q.p & 1).toBe(1)

  const t = load('LDX #$FB\nLDA #1\nTXS\nTSX\nRTS')
  const u = t.cpu.call(0xa000)
  expect(u.x).toBe(0xfb); expect(u.p & 0x82).toBe(0x80) // TXS leaves flags alone; TSX sets N
})

test('INC/DEC memory, CPX/CPY, RTI, write hook sees RAM writes', () => {
  const { cpu, mem } = load('INC $40\nDEC $41\nLDX #5\nCPX #5\nLDY #1\nCPY #2\nRTS')
  mem[0x40] = 0xff; mem[0x41] = 0
  const w = []
  cpu.onWrite = (a, v) => w.push([a, v])
  const r = cpu.call(0xa000)
  expect(mem[0x40]).toBe(0); expect(mem[0x41]).toBe(0xff)
  expect(w).toContainEqual([0x40, 0]); expect(w).toContainEqual([0x41, 0xff])
  expect(r.p & 0x81).toBe(0x80) // CPY 1 vs 2: N set, C clear
  // RTI pulls P then PC (no +1): returns to the RTS at $A00A with C and N restored
  const i = load('LDA #$A0\nPHA\nLDA #$0A\nPHA\nLDA #$81\nPHA\nRTI\nRTS')
  expect(i.cpu.call(0xa000).p & 0x81).toBe(0x81)
})

test('call() resets P each call (option p, default $24); constructor checks memory size', () => {
  const mem = new Uint8Array(0x10000)
  mem.set(assemble('SEC\nRTS', 0xa000).bytes, 0xa000)
  mem.set(assemble('LDA #0\nADC #0\nRTS', 0xa100).bytes, 0xa100)
  const cpu = new Cpu(mem)
  cpu.call(0xa000)
  expect(cpu.call(0xa100).a).toBe(0)
  expect(cpu.call(0xa100, { p: 0x25 }).a).toBe(1)
  expect(() => new Cpu(new Uint8Array(100))).toThrow(/64 KiB/)
})
