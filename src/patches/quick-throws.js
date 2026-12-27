import { assemble } from './asm6502.js'

// Quicker throws for double plays (owner, 2026-12-27; docs/rbi-fielding-notes.md, "Investigation: double plays").
// With faster-runners the computer's double-play relays were 7-46 frames late. Two causes we can fix:
//
// 1. cpu-quick-release. The game adds up to 0.5 px a frame to a throw (and, without throw-arc, flattens it) when the
//    thrower's d-pad direction was pressed less than 4 frames before A (counter $C8, read at bank 6 $CEEC; $BA
//    cancels the bonus before that). A human who aims and throws together gets it; the computer's virtual pad
//    never does. Our helper hands the throw-speed code 0 instead of $C8 when the fielding side is the computer
//    (controller type $C6 when $0115 = 0, else $C5; 0 = human pad), so every computer throw gets the full bonus.
// 2. quick-pivot. The game winds up every throw for 7 frames (count 8 stored in the ball record's +$0C at bank 6
//    $CFA2, counted down the same frame and every frame after). At a catch the game copies the ball's state into
//    the catcher's +$0D ($0B for a ball that was thrown to him), and the thrower is ($62). Our helper loads count 4
//    (3 frames) when that byte says he caught a throw: the pivot on a double play, a cut-off man's relay.
//
// Both helpers live in bank 7 (fixed at $E000, so a JSR from bank 6 always reaches it) in $FFD0-$FFF9, 42 bytes of
// unused filler just before the vectors: no real code refers to it (a reference scan found only data and inline
// arguments; see the notes, section 5 "Space"). Each hook replaces 4 bytes of the game's code with JSR + NOP.
// Offsets are file offsets in the licensed R.B.I. ROM (CRC 3C5C81D4).

export const QT = { QR: 0xffd0 }
const FILE7 = (cpu) => 0xe010 + (cpu - 0xe000)
const FILE6 = (cpu) => 0xc010 + (cpu - 0xc000)

// Out: A = the count to compare (0 for a computer side), carry as after CMP #4. X and Y kept.
const QR_SRC = `
         LDA $0115
         BEQ s0
         LDA $C5          ; type of the side fielding when $0115 <> 0
         BNE cpu
         BEQ own
s0:      LDA $C6          ; ... when $0115 = 0
         BNE cpu
own:     LDA $C8          ; a human pad: frames since the direction was pressed
         CMP #$04
         RTS
cpu:     LDA #$00         ; the computer: as if direction and A came together
         CMP #$04
         RTS`
const QR_BYTES = assemble(QR_SRC, QT.QR).bytes
QT.PIV = QT.QR + QR_BYTES.length

// Out: A = the wind-up count, Y = $0C (the ball record's count slot) for the game's STA ($36),Y that follows.
const PIV_SRC = `
         LDY #$0D
         LDA ($62),Y      ; the thrower's +$0D: the ball's state when he caught it
         LDY #$0C
         CMP #$0B         ; a thrown ball?
         BEQ quick
         LDA #$08         ; the game's 7 frames
         RTS
quick:   LDA #$04         ; 3 frames
         RTS`
const PIV_BYTES = assemble(PIV_SRC, QT.PIV).bytes
QT.END = QT.PIV + PIV_BYTES.length - 1
if (QT.END > 0xfff9) throw new Error('quick-throws helpers overrun $FFF9 (the vectors follow)')

const jsrNop = (addr) => [0x20, addr & 0xff, addr >> 8, 0xea]

export const cpuQuickRelease = {
  id: 'cpu-quick-release',
  label: 'Computer fielders throw quickly',
  patches: [
    { offset: FILE6(0xceec), bytes: jsrNop(QT.QR) },
    { offset: FILE7(QT.QR), bytes: QR_BYTES },
  ],
}

export const quickPivot = {
  id: 'quick-pivot',
  label: 'Quick relay throws',
  patches: [
    { offset: FILE6(0xcfa2), bytes: jsrNop(QT.PIV) },
    { offset: FILE7(QT.PIV), bytes: PIV_BYTES },
  ],
}
