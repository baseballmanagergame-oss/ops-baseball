import { test, expect } from 'vitest'
import { assemble } from '../src/patches/asm6502.js'
import { OPCODES, DECODE } from '../src/patches/opcodes6502.js'
import { fasterRunners, SPEED_HELPER_OFFSET } from '../src/patches/faster-runners.js'

const asm = (src, org = 0xa000, symbols) => assemble(src, org, symbols).bytes

test('the table has 151 official opcodes, all distinct', () => {
  expect(DECODE.size).toBe(151)
})

test('addressing modes', () => {
  expect(asm('LDA #$12')).toEqual([0xa9, 0x12])
  expect(asm('LDA $12')).toEqual([0xa5, 0x12])
  expect(asm('LDA $12,X')).toEqual([0xb5, 0x12])
  expect(asm('LDX $12,Y')).toEqual([0xb6, 0x12])
  expect(asm('LDA $1234')).toEqual([0xad, 0x34, 0x12])
  expect(asm('LDA $1234,X')).toEqual([0xbd, 0x34, 0x12])
  expect(asm('LDA $1234,Y')).toEqual([0xb9, 0x34, 0x12])
  expect(asm('LDA ($12,X)')).toEqual([0xa1, 0x12])
  expect(asm('LDA ($12),Y')).toEqual([0xb1, 0x12])
  expect(asm('JMP ($06FB)')).toEqual([0x6c, 0xfb, 0x06])
  expect(asm('ASL A')).toEqual([0x0a])
  expect(asm('LSR')).toEqual([0x4a])
  expect(asm('STA $0128')).toEqual([0x8d, 0x28, 0x01])
  expect(asm('LDA 18')).toEqual([0xa5, 0x12])
  expect(asm('LDA #%00001111')).toEqual([0xa9, 0x0f])
})

test('labels, constants, branches, lo/hi, .byte/.word, *', () => {
  const src = `
    CTRL = $06E0
    start: LDA #<target
           LDX #>target
           BNE start      ; backward
           BEQ target     ; forward
           STA CTRL
    target: .byte 1, $02, <CTRL
            .word target, $1234
            JMP *`
  const { bytes, labels } = assemble(src, 0xa000)
  expect(labels.target).toBe(0xa00b)
  expect(bytes).toEqual([0xa9, 0x0b, 0xa2, 0xa0, 0xd0, 0xfa, 0xf0, 0x03, 0x8d, 0xe0, 0x06,
    0x01, 0x02, 0xe0, 0x0b, 0xa0, 0x34, 0x12, 0x4c, 0x12, 0xa0])
})

test('forward references use the absolute form even if the value turns out small', () => {
  expect(asm('LDA later\nlater = $10')).toEqual([0xad, 0x10, 0x00])
})

test('external symbols and expressions', () => {
  expect(asm('JSR far+3', 0xa000, { far: 0xeee1 })).toEqual([0x20, 0xe4, 0xee])
  expect(asm('LDA rec+9,X', 0xa000, { rec: 0x0400 })).toEqual([0xbd, 0x09, 0x04])
  expect(asm('LDA #2*6+1')).toEqual([0xa9, 13])
})

test('errors', () => {
  expect(() => asm('FOO #1')).toThrow(/FOO/)
  expect(() => asm('STA #1')).toThrow(/mode/)
  expect(() => asm('LDA nowhere')).toThrow(/nowhere/)
  expect(() => asm('here: ' + 'NOP\n'.repeat(130) + 'BNE here')).toThrow(/range/)
})

test('re-assembles the faster-runners helper exactly', () => {
  const src = `
    TXA
    PHA
    LDY #$09
    LDA ($36),Y
    LSR
    LSR
    LSR
    PHA
    LSR
    TSX
    CLC
    ADC $0101,X
    CLC
    ADC ($36),Y
    BCC ok
    LDA #$FF
  ok: TAY
    PLA
    PLA
    TAX
    TYA
    RTS`
  const helper = fasterRunners.patches.find((p) => p.offset === SPEED_HELPER_OFFSET).bytes
  expect(asm(src, 0xeec4)).toEqual(helper)
})

test('range checks', () => {
  expect(() => asm('.byte 300')).toThrow(/range/)
  expect(() => asm('.word $12345')).toThrow(/range/)
  expect(() => asm('LDA $12345')).toThrow(/range/)
  expect(() => asm('LDA 5-10')).toThrow(/range/)
  expect(asm('.byte -1')).toEqual([0xff])
})

test('duplicate constants', () => {
  expect(() => asm('X = 1\nX = 2')).toThrow(/duplicate symbol/)
  expect(() => asm('X: NOP\nX = 2')).toThrow(/duplicate symbol/)
})

test('prototype names are not symbols', () => {
  expect(() => asm('LDA toString')).toThrow(/unknown symbol/)
  expect(asm('constructor: NOP\nJMP constructor')).toEqual([0xea, 0x4c, 0x00, 0xa0])
})

test('unary minus', () => {
  expect(asm('LDA #-1')).toEqual([0xa9, 0xff])
  expect(asm('.byte -2')).toEqual([0xfe])
})

test('A only where the mnemonic has an accumulator mode', () => {
  expect(() => asm('NOP A')).toThrow(/mode/)
  expect(() => asm('RTS A')).toThrow(/mode/)
})

test('whitespace inside parentheses', () => {
  expect(asm('LDA ( $12 , X )')).toEqual([0xa1, 0x12])
  expect(asm('LDA ( $12 ) , Y')).toEqual([0xb1, 0x12])
})

test('.org starts a new segment: labels resolve across segments, bytes is the first segment', () => {
  const { bytes, segments, labels } = assemble('s1: JSR s2\nRTS\n.org $BC00\ns2: JMP s1', 0xa010)
  expect(segments).toEqual([{ origin: 0xa010, bytes: [0x20, 0x00, 0xbc, 0x60] }, { origin: 0xbc00, bytes: [0x4c, 0x10, 0xa0] }])
  expect(bytes).toEqual([0x20, 0x00, 0xbc, 0x60])
  expect(labels.s2).toBe(0xbc00)
  expect(assemble('NOP', 0xa000).segments).toEqual([{ origin: 0xa000, bytes: [0xea] }])
  expect(() => assemble('.org xx', 0xa000)).toThrow(/org/)
})

test('.org: no label on its own line, and no going back over code already placed', () => {
  expect(() => assemble('NOP\nhere: .org $BC00\nRTS', 0xa000)).toThrow(/label/)
  expect(() => assemble('NOP\nNOP\n.org $A001\nRTS', 0xa000)).toThrow(/backward|overlap/)
  expect(() => assemble('NOP\n.org $A000\nRTS', 0xa000)).toThrow(/backward|overlap/)
  expect(assemble('NOP\n.org $A001\nRTS', 0xa000).segments).toEqual([{ origin: 0xa000, bytes: [0xea] }, { origin: 0xa001, bytes: [0x60] }])
})
