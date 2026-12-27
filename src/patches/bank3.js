// Shared far call: lets a hook in the game's fixed banks run our code in the ROM's empty bank 3.
// Bank 3 is mapped at $A000 (MMC3 R7) for the call and the game's bank is put back afterwards, the same way the
// game itself maps its computer-player module (see docs/rbi-fielding-notes.md, "Far call to bank 3").
//
// Bank-7 glue, at $EEE1-$EF9F (free space; $EEC4-$EEE0 held the first faster-runners helper and is unused now, and the
// speed helper sits at $EFA0-$EFDB):
//   FAR    the far-call routine;
//   stubs  one per hook, packed after FAR in registration order. A hook in the game's code is a 3-byte JSR to its
//          stub; the stub runs its optional `before` instruction(s), saves A, puts the bank-3 target in TGT and
//          jumps to FAR.
// Stub addresses are baked into the hook bytes, so every bank-3 fix module registers its stubs at module load and
// index.js imports those modules in a fixed order; the glue is then the same whichever fixes are switched on.
//
// Usage rules:
// - A hook in the main loop itself is fine (assist's IDLE hook at 7:F037 runs just before the wait for the NMI; the
//   NMI may come during the far call, which is safe as described for setr7 below).
// - A hook that uses FAR must never be reachable from the NMI. SAVEA and TGT are shared RAM, so an NMI-time far
//   call would clobber a main-loop one in progress; nesting is only safe from the main loop.
// - Bank-3 code must not call game routines that switch R7 through 7:F28A/F2AE (or F29C/F2B4). A hook can run
//   inside the game's computer-player call, and such a routine would overwrite the game's own save cell ($0174 or
//   $0175) and break the outer restore.
import { assemble } from './asm6502.js'

// RAM $06F8-$06FF is free (never touched by the game); the far call uses the first three bytes ($06FB-$06FF hold
// the assist pad cache).
export const RAM = { SAVEA: 0x06f8, TGT: 0x06f9 }
export const FAR_ADDR = 0xeee1
export const GLUE_END = 0xef9f // (the faster-runners speed helper starts at $EFA0)
export const R7_SHADOW = 0x20 // the game's RAM copy of MMC3 R7 (the 8 KB bank at $A000)
const BANK7_FILE = (cpu) => 0xe010 + (cpu - 0xe000)
const OUR_BANK = 3

// The game's protocol (7:F28A/F2AE): write the shadow first, then $8000 = 7 (R7, mode bits 0), then $8001 = bank.
// The NMI saves the shadow, maps its own bank, puts the saved value back (shadow first) and always leaves $8000
// selecting R7. So an NMI anywhere in setr7 still ends with the bank we asked for: before the shadow write it
// restores the old bank (we then write ours), after it it restores ours; and the select is still 7 for our $8001.
// setr7 reloads A from the shadow, so it does not depend on A surviving across an NMI (it does, but this mirrors
// the shadow being the truth). It uses only LDA/STA, so it changes neither X, Y nor carry.
//
// FAR: the caller's X and Y and the game's bank go on the stack (so a nested far call cannot clobber them); the
// target gets the caller's A (from SAVEA), X and Y; FAR returns the target's A and carry, and the caller's X and Y.
// Only LDA/STA/PHA/PLA/TAX/TAY run after the target, so carry survives; N/Z follow A.
const FAR_SRC = `
  SAVEA = ${RAM.SAVEA}
  TGT = ${RAM.TGT}
  SHADOW = ${R7_SHADOW}
  far:   TXA
         PHA
         TYA
         PHA
         LDA SHADOW
         PHA
         LDA #${OUR_BANK}
         JSR setr7
         LDA SAVEA
         JSR callt
         STA SAVEA
         PLA
         JSR setr7
         PLA
         TAY
         PLA
         TAX
         LDA SAVEA
         RTS
  callt: JMP (TGT)
  setr7: STA SHADOW
         LDA #7
         STA $8000
         LDA SHADOW
         STA $8001
         RTS
`

let stubs = []
export function resetStubs() { stubs = [] }
export function stub(name, target, { before = '' } = {}) {
  const s = { name, target, before, addr: null }
  stubs.push(s)
  try { layout() } catch (e) { stubs.pop(); throw e }
  return s
}
function stubSrc(s) {
  return `${s.before}\n STA ${RAM.SAVEA}\n LDA #<${s.target}\n STA ${RAM.TGT}\n LDA #>${s.target}\n STA ${RAM.TGT + 1}\n JMP ${FAR_ADDR}`
}
const farBytes = () => assemble(FAR_SRC, FAR_ADDR).bytes
function layout() {
  let pc = FAR_ADDR + farBytes().length
  for (const s of stubs) { s.addr = pc; pc += assemble(stubSrc(s), pc).bytes.length }
  if (pc - 1 > GLUE_END) throw new Error('bank 7 glue overflows $EF9F (the speed helper follows)')
}
// One patch for the whole bank-7 glue: FAR plus every registered stub.
export function glue() {
  layout()
  const bytes = [...farBytes()]
  for (const s of stubs) bytes.push(...assemble(stubSrc(s), s.addr).bytes)
  return { offset: BANK7_FILE(FAR_ADDR), bytes }
}
export function bank3Patch(cpu, bytes) {
  if (cpu < 0xa000 || cpu + bytes.length - 1 > 0xbfff) throw new Error('outside bank 3 ($A000-$BFFF)')
  return { offset: 0x6010 + (cpu - 0xa000), bytes }
}
