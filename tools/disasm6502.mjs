// Local research tool: a small 6502 disassembler for reading an NES ROM on the owner's PC.
// Output is printed only; it is never committed. Usage:
//   node tools/disasm6502.mjs <rom.nes> dis <bank> <hexAddr> [count]
//   node tools/disasm6502.mjs <rom.nes> xref <hexAddr>
//   node tools/disasm6502.mjs <rom.nes> find <hexbytes>
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const OPS = `
00BRK imp 01ORA izx 05ORA zp 06ASL zp 08PHP imp 09ORA imm 0AASL acc 0DORA abs 0EASL abs
10BPL rel 11ORA izy 15ORA zpx 16ASL zpx 18CLC imp 19ORA aby 1DORA abx 1EASL abx
20JSR abs 21AND izx 24BIT zp 25AND zp 26ROL zp 28PLP imp 29AND imm 2AROL acc 2CBIT abs 2DAND abs 2EROL abs
30BMI rel 31AND izy 35AND zpx 36ROL zpx 38SEC imp 39AND aby 3DAND abx 3EROL abx
40RTI imp 41EOR izx 45EOR zp 46LSR zp 48PHA imp 49EOR imm 4ALSR acc 4CJMP abs 4DEOR abs 4ELSR abs
50BVC rel 51EOR izy 55EOR zpx 56LSR zpx 58CLI imp 59EOR aby 5DEOR abx 5ELSR abx
60RTS imp 61ADC izx 65ADC zp 66ROR zp 68PLA imp 69ADC imm 6AROR acc 6CJMP ind 6DADC abs 6EROR abs
70BVS rel 71ADC izy 75ADC zpx 76ROR zpx 78SEI imp 79ADC aby 7DADC abx 7EROR abx
81STA izx 84STY zp 85STA zp 86STX zp 88DEY imp 8ATXA imp 8CSTY abs 8DSTA abs 8ESTX abs
90BCC rel 91STA izy 94STY zpx 95STA zpx 96STX zpy 98TYA imp 99STA aby 9ATXS imp 9DSTA abx
A0LDY imm A1LDA izx A2LDX imm A4LDY zp A5LDA zp A6LDX zp A8TAY imp A9LDA imm AATAX imp ACLDY abs ADLDA abs AELDX abs
B0BCS rel B1LDA izy B4LDY zpx B5LDA zpx B6LDX zpy B8CLV imp B9LDA aby BATSX imp BCLDY abx BDLDA abx BELDX aby
C0CPY imm C1CMP izx C4CPY zp C5CMP zp C6DEC zp C8INY imp C9CMP imm CADEX imp CCCPY abs CDCMP abs CEDEC abs
D0BNE rel D1CMP izy D5CMP zpx D6DEC zpx D8CLD imp D9CMP aby DDCMP abx DEDEC abx
E0CPX imm E1SBC izx E4CPX zp E5SBC zp E6INC zp E8INX imp E9SBC imm EANOP imp ECCPX abs EDSBC abs EEINC abs
F0BEQ rel F1SBC izy F5SBC zpx F6INC zpx F8SED imp F9SBC aby FDSBC abx FEINC abx`

export const OPCODES = new Array(256).fill(null)
const toks = OPS.trim().split(/\s+/)
for (let i = 0; i < toks.length; i += 2) {
  OPCODES[parseInt(toks[i].slice(0, 2), 16)] = { m: toks[i].slice(2), mode: toks[i + 1] }
}
const LEN = { imp: 1, acc: 1, imm: 2, zp: 2, zpx: 2, zpy: 2, izx: 2, izy: 2, rel: 2, abs: 3, abx: 3, aby: 3, ind: 3 }
const NOT_REFS = new Set(['imp', 'acc', 'imm', 'rel'])
const h2 = (n) => n.toString(16).toUpperCase().padStart(2, '0')
const h4 = (n) => n.toString(16).toUpperCase().padStart(4, '0')

export function decodeOne(bytes, i, pc) {
  const op = OPCODES[bytes[i]]
  if (!op || i + LEN[op.mode] > bytes.length) {
    return { len: 1, text: `.db $${h2(bytes[i])}`, mnem: null, mode: null, operand: null }
  }
  const lo = bytes[i + 1]
  const w = lo | ((bytes[i + 2] ?? 0) << 8)
  let operand = null
  let arg = ''
  switch (op.mode) {
    case 'acc': arg = 'A'; break
    case 'imm': operand = lo; arg = `#$${h2(lo)}`; break
    case 'zp': operand = lo; arg = `$${h2(lo)}`; break
    case 'zpx': operand = lo; arg = `$${h2(lo)},X`; break
    case 'zpy': operand = lo; arg = `$${h2(lo)},Y`; break
    case 'izx': operand = lo; arg = `($${h2(lo)},X)`; break
    case 'izy': operand = lo; arg = `($${h2(lo)}),Y`; break
    case 'rel': operand = (pc + 2 + ((lo << 24) >> 24)) & 0xffff; arg = `$${h4(operand)}`; break
    case 'abs': operand = w; arg = `$${h4(w)}`; break
    case 'abx': operand = w; arg = `$${h4(w)},X`; break
    case 'aby': operand = w; arg = `$${h4(w)},Y`; break
    case 'ind': operand = w; arg = `($${h4(w)})`; break
  }
  return { len: LEN[op.mode], text: arg ? `${op.m} ${arg}` : op.m, mnem: op.m, mode: op.mode, operand }
}

export function disassemble(bytes, start, pc, count) {
  const out = []
  let i = start
  while (out.length < count && i < bytes.length) {
    const ins = decodeOne(bytes, i, pc)
    out.push({ pc, bytes: [...bytes.subarray(i, i + ins.len)], ...ins })
    i += ins.len
    pc = (pc + ins.len) & 0xffff
  }
  return out
}

export const bankOffset = (bank, addr) => 16 + bank * 0x2000 + (addr & 0x1fff)
export const windowFor = (bank, nBanks) => (bank === nBanks - 1 ? 0xe000 : bank === nBanks - 2 ? 0xc000 : 0x8000)

// Every instruction (linear sweep of each 8 KB bank) whose memory operand equals target.
export function xrefs(prg, target) {
  const nBanks = prg.length / 0x2000
  const hits = []
  for (let bank = 0; bank < nBanks; bank++) {
    const base = windowFor(bank, nBanks)
    const bytes = prg.subarray(bank * 0x2000, (bank + 1) * 0x2000)
    for (const ins of disassemble(bytes, 0, base, Infinity)) {
      if (ins.mnem && !NOT_REFS.has(ins.mode) && ins.operand === target) hits.push({ bank, addr: ins.pc, text: ins.text })
    }
  }
  return hits
}

function main([romPath, cmd, ...args]) {
  const file = readFileSync(romPath)
  const prg = new Uint8Array(file.buffer, file.byteOffset + 16, file[4] * 16384)
  const nBanks = prg.length / 0x2000
  const show = (bank, l) => `${bank}:${h4(l.pc)}  ${l.bytes.map(h2).join(' ').padEnd(9)} ${l.text}`
  if (cmd === 'dis') {
    const bank = Number(args[0])
    const addr = parseInt(args[1], 16)
    const bytes = prg.subarray(bank * 0x2000, (bank + 1) * 0x2000)
    for (const l of disassemble(bytes, addr & 0x1fff, addr, Number(args[2] ?? 40))) console.log(show(bank, l))
  } else if (cmd === 'xref') {
    for (const r of xrefs(prg, parseInt(args[0], 16))) console.log(`${r.bank}:${h4(r.addr)}  ${r.text}`)
  } else if (cmd === 'find') {
    const pat = args[0].match(/../g).map((b) => parseInt(b, 16))
    for (let i = 0; i + pat.length <= prg.length; i++) {
      if (pat.every((b, j) => prg[i + j] === b)) {
        const bank = Math.floor(i / 0x2000)
        console.log(`${bank}:${h4(windowFor(bank, nBanks) + (i & 0x1fff))}  file offset ${(i + 16).toString(16)}`)
      }
    }
  } else {
    console.log('usage: disasm6502.mjs <rom> dis <bank> <hexAddr> [count] | xref <hexAddr> | find <hexbytes>')
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2))
