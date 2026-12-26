// Defensive ratings (owner request, Dec 2026): every fielder plays with his own run speed, arm and error chance
// instead of one value per position. The game itself has no positions for its players; our position map (per team,
// the batting spot that plays C ... RF) supplies them, and the game's lineup bytes ($0640/$0650: batting spot per
// roster slot, handed on to a pinch hitter or new pitcher) find the roster slot. Ratings are signed deltas on the
// game's position defaults plus an error byte per player. Data: data/rbi-ratings.json (Task 12). Design and facts:
// docs/rbi-fielding-notes.md, "Ratings fix design (Task 7)" and "Defensive ratings: implementation facts".
//
// Hooks (both through the bank-7 far call; both run in the fielder state machine, main loop only):
//   RATE    6:D9D8-D9E5 (file 0xD9E8-0xD9F5), the 14 bytes of the fielder reset that copy run speed (+9) and arm
//           (+A) from the position table (X = row x 6) -> JSR <RATE stub> + 11 NOP. RATE does the same copy,
//           then adds the player's deltas. Nothing after 6:D9E6 uses X (Y and A are reloaded there).
//   ERRCHK  6:DDEF (file 0xDDFF), the drop check's CMP of the random byte with the team's error byte at $DA82,X
//           -> JSR <ERRCHK stub>. ERRCHK makes the same comparison against the player's own byte when he has one;
//           the far call returns the carry, so the game's BCS after it works as before.
import data from '../../data/rbi-ratings.json'
import './assist-fielding.js' // its stubs first: stub addresses depend on registration order
import { assemble } from './asm6502.js'
import { stub, bank3Patch } from './bank3.js'

export const RATINGS = { POSMAP: 0xb800, SPEED: 0xb850, ARM: 0xb8f0, ERR: 0xb990, CODE: 0xba30, CODE_END: 0xbbff }
export const CLAMP = { SPEED: [0x40, 0xf0], ARM: [0x1c, 0x40] }

// The four tables as bytes (signed values as two's complement).
export function tableBytes(d) {
  const b = (a, n) => { if (a.length !== n) throw new Error('ratings table size'); return a.map((v) => v & 255) }
  return { posmap: b(d.posmap, 80), speed: b(d.speed, 160), arm: b(d.arm, 160), err: b(d.err, 160) }
}

// Signed add of a table delta (X = player index) to the record byte at ($36),Y, clamped to lo..hi.
const addClamp = (k, table, [lo, hi]) => `
         LDA ${table},X
         BMI ${k}_neg
         CLC
         ADC ($36),Y
         BCS ${k}_hi            ; past 255
         BCC ${k}_chk
${k}_neg: CLC
         ADC ($36),Y
         BCC ${k}_lo            ; below 0
${k}_chk: CMP #${lo}
         BCC ${k}_lo
         CMP #${hi + 1}
         BCC ${k}_st
${k}_hi:  LDA #${hi}
         BNE ${k}_st
${k}_lo:  LDA #${lo}
${k}_st:  STA ($36),Y`

const SRC = `
POSMAP = ${RATINGS.POSMAP}
SPEED  = ${RATINGS.SPEED}
ARM    = ${RATINGS.ARM}
ERR    = ${RATINGS.ERR}
SIDE   = $0115          ; batting side: 0 or $10
LINEUP = $0640          ; batting spot per roster slot, two halves of 16
TMP    = $23            ; scratch in both hooked routines
THR    = $24            ; scratch in the catch routine

; RATE: in X = position-table row x 6, ($36) = the fielder record being reset. X and Y come back from FAR.
rate:    LDY #9
         LDA $D9FF,X           ; what the replaced bytes did
         STA ($36),Y
         LDY #10
         LDA $DA00,X
         STA ($36),Y
         LDY #0
         LDA ($36),Y
         CMP #5
         BEQ r_done            ; pitcher: defaults
         JSR find
         BCC r_done
         LDY #9
${addClamp('rs', 'SPEED', CLAMP.SPEED)}
         LDY #10
${addClamp('ra', 'ARM', CLAMP.ARM)}
r_done:  RTS

; ERRCHK: in A = random byte, X = fielding team. Out: carry = A >= threshold (set = clean catch).
errchk:  PHA
         LDA $DA82,X
         STA THR
         JSR find
         BCC e_cmp
         LDA ERR,X
         BEQ e_cmp
         STA THR
e_cmp:   PLA
         CMP THR
         RTS

; FIND: the roster slot of the fielder at ($36). Carry set and X = team x 16 + slot when found, else carry clear.
find:    LDY #0
         LDA ($36),Y
         SEC
         SBC #5                ; p: 0 = P ... 8 = RF
         CMP #9
         BCS f_no
         TAY
         BEQ f_pit
         STY TMP
         JSR team
         BCS f_no
         ASL A
         ASL A
         ASL A
         ADC TMP               ; carry clear: team x 8 + p
         TAX
         LDA POSMAP-1,X
         JMP f_spot
f_pit:   LDA #9
f_spot:  STA TMP
         LDA SIDE
         EOR #$10
         TAX
         LDY #0
f_scan:  LDA LINEUP,X
         CMP TMP
         BEQ f_hit
         INX
         INY
         CPY #16
         BNE f_scan
f_no:    CLC
         RTS
f_hit:   STY TMP
         JSR team
         BCS f_no
         ASL A
         ASL A
         ASL A
         ASL A
         ORA TMP
         TAX
         SEC
         RTS

; TEAM: the fielding team in A ($0117 when side = 0, else $0116); carry set when it is not 0-9.
team:    LDA SIDE
         BNE t_vis
         LDA $0117
         JMP t_chk
t_vis:   LDA $0116
t_chk:   CMP #10
         RTS
`
const { bytes, labels } = assemble(SRC, RATINGS.CODE)
if (RATINGS.CODE + bytes.length - 1 > RATINGS.CODE_END) throw new Error('ratings code passes $BBFF')
const rateStub = stub('ratings-rate', labels.rate)
const errchkStub = stub('ratings-errchk', labels.errchk)
RATINGS.rateStub = rateStub.addr
RATINGS.errchkStub = errchkStub.addr
RATINGS.SIZE = bytes.length
RATINGS.labels = labels

// The ratings patches for a data set (`d` defaults to data/rbi-ratings.json; the feel-measure tool may pass an
// edited copy).
export function ratingsPatches(d = data) {
  const t = tableBytes(d)
  return [
    { offset: 0xd9e8, bytes: [0x20, rateStub.addr & 255, rateStub.addr >> 8, ...Array(11).fill(0xea)] },
    { offset: 0xddff, bytes: [0x20, errchkStub.addr & 255, errchkStub.addr >> 8] },
    bank3Patch(RATINGS.POSMAP, t.posmap),
    bank3Patch(RATINGS.SPEED, t.speed),
    bank3Patch(RATINGS.ARM, t.arm),
    bank3Patch(RATINGS.ERR, t.err),
    bank3Patch(RATINGS.CODE, bytes),
  ]
}

export const ratings = {
  id: 'ratings',
  label: 'Defensive ratings (real players)',
  bank3: true,
  build: () => ratingsPatches(),
}
