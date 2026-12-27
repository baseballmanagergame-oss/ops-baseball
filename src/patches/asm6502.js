// Small 6502 assembler (our own). See tests/asm6502.test.js for the supported syntax.
// Notes: a constant (NAME = expr) may only use symbols defined above it; a symbol named A can't be a plain
// operand (A means the accumulator).
import { OPCODES, MODE_SIZE } from './opcodes6502.js'

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/
const BRANCHES = new Set(['BPL', 'BMI', 'BVC', 'BVS', 'BCC', 'BCS', 'BNE', 'BEQ'])

function parseNumber(tok) {
  if (/^\$[0-9a-fA-F]+$/.test(tok)) return parseInt(tok.slice(1), 16)
  if (/^%[01]+$/.test(tok)) return parseInt(tok.slice(1), 2)
  if (/^[0-9]+$/.test(tok)) return parseInt(tok, 10)
  return null
}

export function assemble(source, origin, symbols = {}) {
  const table = Object.assign(Object.create(null), symbols)
  const labels = Object.create(null)
  const items = []
  let pc = origin

  // Evaluate an expression. Returns { value, known }; unknown symbols give known=false (value 0).
  function evalExpr(text, here, lineNo, final) {
    let s = text.trim()
    if (!s) throw new Error(`line ${lineNo}: empty expression`)
    let part = null
    if (s[0] === '<' || s[0] === '>') { part = s[0]; s = s.slice(1).trim() }
    const tokens = s.match(/\$[0-9a-fA-F]+|%[01]+|[0-9]+|[A-Za-z_][A-Za-z0-9_]*|\*|\+|-/g)
    if (!tokens || tokens.join('') !== s.replace(/\s+/g, '')) throw new Error(`line ${lineNo}: bad expression "${text}"`)
    let known = true
    const rawTerm = (t) => {
      if (t === '*') return here
      const n = parseNumber(t)
      if (n !== null) return n
      if (IDENT.test(t)) {
        if (t in table) return table[t]
        if (final) throw new Error(`line ${lineNo}: unknown symbol ${t}`)
        known = false
        return 0
      }
      throw new Error(`line ${lineNo}: bad term "${t}"`)
    }
    const term = (t) => {
      if (t === '-') {
        if (i >= tokens.length) throw new Error(`line ${lineNo}: bad expression "${text}"`)
        return -term(tokens[i++])
      }
      return rawTerm(t)
    }
    let i = 0
    let value = term(tokens[i++])
    while (i < tokens.length) {
      const op = tokens[i++]
      if (op !== '+' && op !== '-' && op !== '*') throw new Error(`line ${lineNo}: bad expression "${text}"`)
      if (i >= tokens.length) throw new Error(`line ${lineNo}: bad expression "${text}"`)
      const rhs = term(tokens[i++])
      value = op === '+' ? value + rhs : op === '-' ? value - rhs : value * rhs
    }
    if (part === '<') value &= 0xff
    else if (part === '>') value = (value >> 8) & 0xff
    return { value, known }
  }

  // Split an operand into a form and its expression text.
  function parseOperand(op) {
    let m
    if (op === '' || /^A$/i.test(op)) return { form: 'none', expr: '' }
    if (op[0] === '#') return { form: 'imm', expr: op.slice(1) }
    if ((m = /^\(\s*(.+?)\s*,\s*X\s*\)$/i.exec(op))) return { form: 'indx', expr: m[1] }
    if ((m = /^\(\s*(.+?)\s*\)\s*,\s*Y$/i.exec(op))) return { form: 'indy', expr: m[1] }
    if ((m = /^\(\s*(.+?)\s*\)$/.exec(op))) return { form: 'ind', expr: m[1] }
    if ((m = /^(.+),\s*X$/i.exec(op))) return { form: 'x', expr: m[1] }
    if ((m = /^(.+),\s*Y$/i.exec(op))) return { form: 'y', expr: m[1] }
    return { form: 'plain', expr: op }
  }

  // Pass 1: addresses and sizes.
  source.split(/\r?\n/).forEach((raw, idx) => {
    const lineNo = idx + 1
    let line = raw.replace(/;.*$/, '').trim()
    let m = /^([A-Za-z_][A-Za-z0-9_]*):\s*(.*)$/.exec(line)
    const labelled = !!m
    if (m) {
      if (m[1] in table) throw new Error(`line ${lineNo}: duplicate symbol ${m[1]}`)
      table[m[1]] = pc
      labels[m[1]] = pc
      line = m[2]
    }
    if (!line) return
    if ((m = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/.exec(line))) {
      if (m[1] in table) throw new Error(`line ${lineNo}: duplicate symbol ${m[1]}`)
      const r = evalExpr(m[2], pc, lineNo, false)
      if (!r.known) throw new Error(`line ${lineNo}: constant ${m[1]} must be defined from known values`)
      table[m[1]] = r.value
      return
    }
    m = /^(\.?[A-Za-z]\w*)\s*(.*)$/.exec(line)
    if (!m) throw new Error(`line ${lineNo}: cannot parse "${line}"`)
    const name = m[1].toUpperCase()
    const operand = m[2].trim()
    if (name === '.ORG') { // a new segment from here (its origin must be known in pass 1)
      const r = evalExpr(operand || 'x', pc, lineNo, false)
      if (!r.known) throw new Error(`line ${lineNo}: .org needs a known address`)
      // A label on the .org line would get the old address: put it on the next line instead.
      if (labelled) throw new Error(`line ${lineNo}: no label on a .org line (put it on the line after)`)
      // Segments go up in address order, so none can overlap one placed before it.
      if (r.value < pc) throw new Error(`line ${lineNo}: .org goes backward (overlaps code before it)`)
      pc = r.value
      items.push({ kind: '.ORG', pc, lineNo })
      return
    }
    if (name === '.BYTE' || name === '.WORD') {
      const exprs = operand.split(',')
      items.push({ kind: name, exprs, pc, lineNo })
      pc += exprs.length * (name === '.BYTE' ? 1 : 2)
      return
    }
    const modes = OPCODES[name]
    if (!modes) throw new Error(`line ${lineNo}: unknown mnemonic ${m[1]}`)
    const { form, expr } = parseOperand(operand)
    let mode
    if (BRANCHES.has(name)) {
      if (form !== 'plain') throw new Error(`line ${lineNo}: ${name} has no such mode`)
      mode = 'rel'
    } else if (form === 'none') {
      mode = operand !== '' || !('imp' in modes) ? 'acc' : 'imp'
    } else if (form === 'imm') mode = 'imm'
    else if (form === 'indx' || form === 'indy' || form === 'ind') mode = form
    else {
      const sfx = form === 'x' ? 'x' : form === 'y' ? 'y' : ''
      const r = evalExpr(expr, pc, lineNo, false)
      mode = r.known && r.value >= 0 && r.value < 0x100 && ('zp' + sfx) in modes ? 'zp' + sfx : 'abs' + sfx
    }
    if (!(mode in modes)) throw new Error(`line ${lineNo}: ${name} does not support that addressing mode (${mode})`)
    items.push({ kind: 'op', name, mode, expr, pc, lineNo })
    pc += MODE_SIZE[mode]
  })

  // Pass 2: emit bytes, a segment per .org (the first at origin).
  const segments = [{ origin, bytes: [] }]
  let bytes = segments[0].bytes
  for (const it of items) {
    if (it.kind === '.ORG') { segments.push({ origin: it.pc, bytes: (bytes = []) }); continue }
    if (it.kind === '.BYTE' || it.kind === '.WORD') {
      for (const e of it.exprs) {
        const v = evalExpr(e, it.pc, it.lineNo, true).value
        if (it.kind === '.BYTE') {
          if (v < -128 || v > 0xff) throw new Error(`line ${it.lineNo}: .byte value ${v} out of range`)
          bytes.push(v & 0xff)
        } else {
          if (v < 0 || v > 0xffff) throw new Error(`line ${it.lineNo}: .word value ${v} out of range`)
          bytes.push(v & 0xff, (v >> 8) & 0xff)
        }
      }
      continue
    }
    const opcode = OPCODES[it.name][it.mode]
    const size = MODE_SIZE[it.mode]
    bytes.push(opcode)
    if (size === 1) continue
    const v = evalExpr(it.expr, it.pc, it.lineNo, true).value
    if (it.mode === 'rel') {
      const off = v - (it.pc + 2)
      if (off < -128 || off > 127) throw new Error(`line ${it.lineNo}: branch out of range (${off})`)
      bytes.push(off & 0xff)
    } else if (size === 2) {
      if (v < -128 || v > 0xff) throw new Error(`line ${it.lineNo}: value ${v} out of range for a byte`)
      bytes.push(v & 0xff)
    } else {
      if (v < 0 || v > 0xffff) throw new Error(`line ${it.lineNo}: address ${v} out of range`)
      bytes.push(v & 0xff, (v >> 8) & 0xff)
    }
  }
  return { bytes: segments[0].bytes, segments, labels }
}
