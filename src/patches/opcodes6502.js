// Official 6502 opcodes: OPCODES[mnemonic][mode] = byte. Modes: imp, acc, imm, zp, zpx, zpy, abs, absx, absy,
// ind, indx, indy, rel. Our own table, from the public 6502 instruction set.
const g8 = (b) => ({ imm: b + 0x08, zp: b + 0x04, zpx: b + 0x14, abs: b + 0x0c, absx: b + 0x1c, absy: b + 0x18, indx: b, indy: b + 0x10 })
const sh = (b) => ({ acc: b + 0x08, zp: b + 0x04, zpx: b + 0x14, abs: b + 0x0c, absx: b + 0x1c })
export const OPCODES = {
  ORA: g8(0x01), AND: g8(0x21), EOR: g8(0x41), ADC: g8(0x61), CMP: g8(0xc1), SBC: g8(0xe1), LDA: g8(0xa1),
  STA: { zp: 0x85, zpx: 0x95, abs: 0x8d, absx: 0x9d, absy: 0x99, indx: 0x81, indy: 0x91 },
  ASL: sh(0x02), ROL: sh(0x22), LSR: sh(0x42), ROR: sh(0x62),
  LDX: { imm: 0xa2, zp: 0xa6, zpy: 0xb6, abs: 0xae, absy: 0xbe },
  LDY: { imm: 0xa0, zp: 0xa4, zpx: 0xb4, abs: 0xac, absx: 0xbc },
  STX: { zp: 0x86, zpy: 0x96, abs: 0x8e }, STY: { zp: 0x84, zpx: 0x94, abs: 0x8c },
  CPX: { imm: 0xe0, zp: 0xe4, abs: 0xec }, CPY: { imm: 0xc0, zp: 0xc4, abs: 0xcc },
  INC: { zp: 0xe6, zpx: 0xf6, abs: 0xee, absx: 0xfe }, DEC: { zp: 0xc6, zpx: 0xd6, abs: 0xce, absx: 0xde },
  BIT: { zp: 0x24, abs: 0x2c }, JMP: { abs: 0x4c, ind: 0x6c }, JSR: { abs: 0x20 },
  BPL: { rel: 0x10 }, BMI: { rel: 0x30 }, BVC: { rel: 0x50 }, BVS: { rel: 0x70 },
  BCC: { rel: 0x90 }, BCS: { rel: 0xb0 }, BNE: { rel: 0xd0 }, BEQ: { rel: 0xf0 },
  BRK: { imp: 0x00 }, RTI: { imp: 0x40 }, RTS: { imp: 0x60 }, PHP: { imp: 0x08 }, PLP: { imp: 0x28 },
  PHA: { imp: 0x48 }, PLA: { imp: 0x68 }, DEY: { imp: 0x88 }, TAY: { imp: 0xa8 }, INY: { imp: 0xc8 },
  INX: { imp: 0xe8 }, CLC: { imp: 0x18 }, SEC: { imp: 0x38 }, CLI: { imp: 0x58 }, SEI: { imp: 0x78 },
  TYA: { imp: 0x98 }, CLV: { imp: 0xb8 }, CLD: { imp: 0xd8 }, SED: { imp: 0xf8 }, TXA: { imp: 0x8a },
  TXS: { imp: 0x9a }, TAX: { imp: 0xaa }, TSX: { imp: 0xba }, DEX: { imp: 0xca }, NOP: { imp: 0xea },
}
export const MODE_SIZE = { imp: 1, acc: 1, imm: 2, zp: 2, zpx: 2, zpy: 2, abs: 3, absx: 3, absy: 3, ind: 3, indx: 2, indy: 2, rel: 2 }
// byte -> [mnemonic, mode], for the test CPU and for checks
export const DECODE = new Map(Object.entries(OPCODES).flatMap(([m, modes]) => Object.entries(modes).map(([mode, b]) => [b, [m, mode]])))
