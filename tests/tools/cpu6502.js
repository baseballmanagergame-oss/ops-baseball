// Minimal NMOS 6502 interpreter for unit tests (official opcodes only, binary arithmetic only: the D flag is ignored).
// Cycles: documented base cycles per opcode; a taken branch adds 1. Page-cross extras are NOT counted.
// Writes at or above $8000 never change mem (ROM / mapper registers) but still call onWrite(addr, value).
import { DECODE } from '../../src/patches/opcodes6502.js'

const C = 0x01, Z = 0x02, I = 0x04, D = 0x08, B = 0x10, U = 0x20, V = 0x40, N = 0x80

const READ_CYC = { imm: 2, zp: 3, zpx: 4, zpy: 4, abs: 4, absx: 4, absy: 4, indx: 6, indy: 5 }
const STORE_CYC = { zp: 3, zpx: 4, zpy: 4, abs: 4, absx: 5, absy: 5, indx: 6, indy: 6 }
const RMW_CYC = { acc: 2, zp: 5, zpx: 6, abs: 6, absx: 7 }
const READERS = new Set(['ORA', 'AND', 'EOR', 'ADC', 'SBC', 'CMP', 'CPX', 'CPY', 'LDA', 'LDX', 'LDY', 'BIT'])
const STORES = new Set(['STA', 'STX', 'STY'])
const RMWS = new Set(['ASL', 'LSR', 'ROL', 'ROR', 'INC', 'DEC'])
const BRANCHES = {
  BPL: (p) => !(p & N), BMI: (p) => !!(p & N), BVC: (p) => !(p & V), BVS: (p) => !!(p & V),
  BCC: (p) => !(p & C), BCS: (p) => !!(p & C), BNE: (p) => !(p & Z), BEQ: (p) => !!(p & Z),
}
const IMPLIED_CYC = { PHA: 3, PHP: 3, PLA: 4, PLP: 4, RTS: 6, RTI: 6, JSR: 6, BRK: 7 }

function baseCycles(m, mode) {
  if (m === 'JMP') return mode === 'abs' ? 3 : 5
  if (m in IMPLIED_CYC) return IMPLIED_CYC[m]
  if (m in BRANCHES) return 2
  if (READERS.has(m)) return READ_CYC[mode]
  if (STORES.has(m)) return STORE_CYC[mode]
  if (RMWS.has(m)) return RMW_CYC[mode]
  return 2
}

export class Cpu {
  constructor(mem) {
    if (mem.length !== 0x10000) throw new Error(`Cpu needs a 64 KiB memory array, got ${mem.length}`)
    this.mem = mem
    this.a = 0; this.x = 0; this.y = 0; this.sp = 0xfd; this.p = U | I; this.pc = 0
    this.cycles = 0
    this.onWrite = null
  }

  read(addr) { return this.mem[addr & 0xffff] }
  write(addr, v) {
    addr &= 0xffff; v &= 0xff
    if (addr < 0x8000) this.mem[addr] = v
    if (this.onWrite) this.onWrite(addr, v)
  }
  push(v) { this.write(0x100 + this.sp, v); this.sp = (this.sp - 1) & 0xff }
  pull() { this.sp = (this.sp + 1) & 0xff; return this.read(0x100 + this.sp) }
  fetch() { const v = this.read(this.pc); this.pc = (this.pc + 1) & 0xffff; return v }
  fetch16() { const lo = this.fetch(); return lo | (this.fetch() << 8) }

  setNZ(v) { this.p = (this.p & ~(N | Z)) | (v & 0x80) | (v === 0 ? Z : 0); return v }
  setFlag(f, on) { this.p = on ? this.p | f : this.p & ~f }

  // effective address for a memory addressing mode
  ea(mode) {
    switch (mode) {
      case 'imm': { const a = this.pc; this.pc = (this.pc + 1) & 0xffff; return a }
      case 'zp': return this.fetch()
      case 'zpx': return (this.fetch() + this.x) & 0xff
      case 'zpy': return (this.fetch() + this.y) & 0xff
      case 'abs': return this.fetch16()
      case 'absx': return (this.fetch16() + this.x) & 0xffff
      case 'absy': return (this.fetch16() + this.y) & 0xffff
      case 'indx': { const z = (this.fetch() + this.x) & 0xff; return this.read(z) | (this.read((z + 1) & 0xff) << 8) }
      case 'indy': { const z = this.fetch(); return ((this.read(z) | (this.read((z + 1) & 0xff) << 8)) + this.y) & 0xffff }
      default: throw new Error('bad mode ' + mode)
    }
  }

  adc(v) {
    const r = this.a + v + (this.p & C)
    this.setFlag(C, r > 0xff)
    this.setFlag(V, !!(~(this.a ^ v) & (this.a ^ r) & 0x80))
    this.a = this.setNZ(r & 0xff)
  }
  cmp(reg, v) {
    this.setFlag(C, reg >= v)
    this.setNZ((reg - v) & 0xff)
  }
  shift(m, v) {
    const c = this.p & C
    let r
    if (m === 'ASL') { this.setFlag(C, v & 0x80); r = (v << 1) & 0xff }
    else if (m === 'LSR') { this.setFlag(C, v & 1); r = v >> 1 }
    else if (m === 'ROL') { this.setFlag(C, v & 0x80); r = ((v << 1) | c) & 0xff }
    else if (m === 'ROR') { this.setFlag(C, v & 1); r = (v >> 1) | (c ? 0x80 : 0) }
    else if (m === 'INC') r = (v + 1) & 0xff
    else r = (v - 1) & 0xff
    return this.setNZ(r)
  }

  step() {
    const at = this.pc
    const op = this.fetch()
    const dec = DECODE.get(op)
    if (!dec) throw new Error(`unknown opcode $${op.toString(16)} at $${at.toString(16)}`)
    const [m, mode] = dec
    let cyc = baseCycles(m, mode)
    if (m in BRANCHES) {
      const off = this.fetch()
      if (BRANCHES[m](this.p)) { this.pc = (this.pc + (off < 0x80 ? off : off - 256)) & 0xffff; cyc++ }
    } else if (READERS.has(m)) {
      const addr = this.ea(mode)
      const v = this.read(addr)
      switch (m) {
        case 'LDA': this.a = this.setNZ(v); break
        case 'LDX': this.x = this.setNZ(v); break
        case 'LDY': this.y = this.setNZ(v); break
        case 'AND': this.a = this.setNZ(this.a & v); break
        case 'ORA': this.a = this.setNZ(this.a | v); break
        case 'EOR': this.a = this.setNZ(this.a ^ v); break
        case 'ADC': this.adc(v); break
        case 'SBC': this.adc(v ^ 0xff); break
        case 'CMP': this.cmp(this.a, v); break
        case 'CPX': this.cmp(this.x, v); break
        case 'CPY': this.cmp(this.y, v); break
        case 'BIT': this.setFlag(Z, (this.a & v) === 0); this.setFlag(N, v & 0x80); this.setFlag(V, v & 0x40); break
      }
    } else if (STORES.has(m)) {
      this.write(this.ea(mode), m === 'STA' ? this.a : m === 'STX' ? this.x : this.y)
    } else if (RMWS.has(m)) {
      if (mode === 'acc') this.a = this.shift(m, this.a)
      else { const addr = this.ea(mode); this.write(addr, this.shift(m, this.read(addr))) }
    } else {
      switch (m) {
        case 'JMP': {
          const t = this.fetch16()
          if (mode === 'abs') this.pc = t
          else this.pc = this.read(t) | (this.read((t & 0xff00) | ((t + 1) & 0xff)) << 8) // page-wrap bug
          break
        }
        case 'JSR': { const t = this.fetch16(); const r = (this.pc - 1) & 0xffff; this.push(r >> 8); this.push(r & 0xff); this.pc = t; break }
        case 'RTS': { const lo = this.pull(); const hi = this.pull(); this.pc = (((hi << 8) | lo) + 1) & 0xffff; break }
        case 'RTI': { this.p = (this.pull() & ~B) | U; const lo = this.pull(); this.pc = lo | (this.pull() << 8); break }
        case 'BRK': throw new Error(`BRK at $${at.toString(16)}`)
        case 'PHA': this.push(this.a); break
        case 'PHP': this.push(this.p | B | U); break
        case 'PLA': this.a = this.setNZ(this.pull()); break
        case 'PLP': this.p = (this.pull() & ~B) | U; break
        case 'TAX': this.x = this.setNZ(this.a); break
        case 'TAY': this.y = this.setNZ(this.a); break
        case 'TXA': this.a = this.setNZ(this.x); break
        case 'TYA': this.a = this.setNZ(this.y); break
        case 'TSX': this.x = this.setNZ(this.sp); break
        case 'TXS': this.sp = this.x; break
        case 'INX': this.x = this.setNZ((this.x + 1) & 0xff); break
        case 'INY': this.y = this.setNZ((this.y + 1) & 0xff); break
        case 'DEX': this.x = this.setNZ((this.x - 1) & 0xff); break
        case 'DEY': this.y = this.setNZ((this.y - 1) & 0xff); break
        case 'CLC': this.setFlag(C, false); break
        case 'SEC': this.setFlag(C, true); break
        case 'CLI': this.setFlag(I, false); break
        case 'SEI': this.setFlag(I, true); break
        case 'CLV': this.setFlag(V, false); break
        case 'CLD': this.setFlag(D, false); break
        case 'SED': this.setFlag(D, true); break
        case 'NOP': break
        default: throw new Error(`unimplemented ${m}`)
      }
    }
    this.cycles += cyc
    return cyc
  }

  // Run the routine at addr until it RTSes to a sentinel. Throws on BRK, unknown opcode or too many steps.
  call(addr, { a = 0, x = 0, y = 0, p = 0x24, maxSteps = 200000 } = {}) {
    this.p = (p & 0xff) | U
    this.sp = 0xfd
    // return address $FFFF - 1 (RTS lands on $FFFF); written straight to mem so onWrite only sees the routine's own writes
    this.mem[0x100 + this.sp] = 0xff; this.mem[0x100 + this.sp - 1] = 0xfe; this.sp -= 2
    this.a = a & 0xff; this.x = x & 0xff; this.y = y & 0xff
    this.pc = addr
    const startCycles = this.cycles
    let steps = 0
    while (this.pc !== 0xffff) {
      if (steps >= maxSteps) throw new Error(`exceeded ${maxSteps} steps`)
      this.step()
      steps++
    }
    return { a: this.a, x: this.x, y: this.y, p: this.p, steps, cycles: this.cycles - startCycles }
  }
}
