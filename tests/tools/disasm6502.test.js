import { test, expect } from 'vitest'
import { decodeOne, disassemble, xrefs, bankOffset, windowFor, OPCODES } from '../../tools/disasm6502.mjs'

const d = (arr, pc = 0x8000) => decodeOne(Uint8Array.from(arr), 0, pc)

test('151 official opcodes are defined', () => {
  expect(OPCODES.filter(Boolean).length).toBe(151)
})

test('decodes each addressing mode', () => {
  expect(d([0xa9, 0x10]).text).toBe('LDA #$10')
  expect(d([0x8d, 0x00, 0x06]).text).toBe('STA $0600')
  expect(d([0xbd, 0x34, 0x12]).text).toBe('LDA $1234,X')
  expect(d([0xb9, 0x34, 0x12]).text).toBe('LDA $1234,Y')
  expect(d([0x85, 0x20]).text).toBe('STA $20')
  expect(d([0xb5, 0x20]).text).toBe('LDA $20,X')
  expect(d([0xb6, 0x20]).text).toBe('LDX $20,Y')
  expect(d([0xa1, 0x20]).text).toBe('LDA ($20,X)')
  expect(d([0xb1, 0x20]).text).toBe('LDA ($20),Y')
  expect(d([0x6c, 0xfc, 0xff]).text).toBe('JMP ($FFFC)')
  expect(d([0x0a]).text).toBe('ASL A')
  expect(d([0x60]).text).toBe('RTS')
})

test('lengths and operands', () => {
  expect(d([0x8d, 0x00, 0x06])).toMatchObject({ len: 3, mnem: 'STA', mode: 'abs', operand: 0x0600 })
  expect(d([0xea])).toMatchObject({ len: 1, operand: null })
})

test('relative branches resolve to absolute targets', () => {
  expect(d([0xd0, 0xfe], 0xc000).text).toBe('BNE $C000')
  expect(d([0x10, 0x05], 0xc000).text).toBe('BPL $C007')
})

test('unknown or truncated bytes become .db', () => {
  expect(d([0x02])).toMatchObject({ len: 1, text: '.db $02' })
  expect(d([0x8d, 0x00])).toMatchObject({ len: 1, text: '.db $8D' })
})

test('disassemble walks instructions with addresses', () => {
  const out = disassemble(Uint8Array.from([0xa9, 0x01, 0x8d, 0x00, 0x06, 0x60]), 0, 0xc000, 10)
  expect(out.map((l) => `${l.pc.toString(16)} ${l.text}`)).toEqual(['c000 LDA #$01', 'c002 STA $0600', 'c005 RTS'])
})

test('bank mapping for MMC3 with 8 banks', () => {
  expect(bankOffset(7, 0xe010)).toBe(16 + 7 * 0x2000 + 0x10)
  expect(windowFor(7, 8)).toBe(0xe000)
  expect(windowFor(6, 8)).toBe(0xc000)
  expect(windowFor(2, 8)).toBe(0x8000)
})

test('xrefs finds absolute and zero-page references in any bank', () => {
  const prg = new Uint8Array(0x2000 * 2).fill(0xea)
  prg.set([0x8d, 0x00, 0x06], 0x10) // bank 0: STA $0600
  prg.set([0xa5, 0x16], 0x2000 + 0x20) // bank 1: LDA $16
  prg.set([0xa9, 0x16], 0x2000 + 0x30) // immediate #$16 is not a reference
  expect(xrefs(prg, 0x0600).map((r) => [r.bank, r.addr, r.text])).toEqual([[0, 0xc010, 'STA $0600']])
  expect(xrefs(prg, 0x16).map((r) => [r.bank, r.addr, r.text])).toEqual([[1, 0xe020, 'LDA $16']])
})
