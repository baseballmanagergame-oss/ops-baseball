import { assemble } from './asm6502.js'

// Quicker throws for double plays (owner, 2026-12-27; docs/rbi-fielding-notes.md, "Investigation: double plays").
// With faster-runners the computer's double-play relays were 7-46 frames late. Two causes we can fix:
//
// 1. cpu-quick-release. The game adds up to 0.5 px a frame to a throw (and, without throw-arc, flattens it) when the
//    thrower's d-pad direction was pressed less than 4 frames before A (counter $C8, read at bank 6 $CEEC; $BA
//    cancels the bonus before that). A human who aims and throws together gets it; the computer's virtual pad
//    never does. Our helper hands the throw-speed code 0 instead of $C8 when the fielding side's controller type is
//    non-zero ($C6 when $0115 = 0, else $C5). Non-zero means the computer, which also covers a real pad pressed on a
//    computer side (the game lets it override the AI's pad; that player then gets the bonus too).
// 2. quick-pivot. The game winds up every throw for 7 frames (count 8 stored in the ball record's +$0C at bank 6
//    $CFA2, counted down the same frame and every frame after). A fielder who has just caught a throw (the pivot man
//    on a double play, a cut-off man, a baseman taking a throw at any base) now winds up in 3 (count 4).
//    Marker: in the game's catch code (bank 6 $DDD0, every catch, ($64) = the ball, ($36) = the catcher) our hook
//    copies the ball's state at the catch into the ball record's +$0D, a byte the game never uses (watched: always
//    0, and a value we poke there stays across plays). $0B there = he caught a thrown ball; a batted ball (3), a
//    ground ball (5), a throw that bounced first (5) or a pitch leave something else. The marker always belongs to
//    the thrower: the throw code takes its thrower from the holder pointer $62/$63, and the only store to it in any
//    bank is in this same catch code (6:DE09-DE0F), after our hook. A dropped ball (the catch code's error exit) writes
//    the marker but not the holder; whoever picks the ball up goes through the catch code again. The game's own
//    per-fielder +$0D (his state at the catch, also written by the computer player's code in bank 1) is not used.
//    A pivot man who runs with the ball before throwing keeps the quick wind-up (not worth bytes to tell apart).
//
// Space: bank 7 is fixed at $E000, so a JSR from bank 6 always reaches it.
// - $FFD0-$FFF9: 42 bytes of unused filler just before the vectors (no real code refers to it; a reference scan
//   found only an inline-argument byte run after a JSR in bank 1). cpu-quick-release's helper.
// - $EEC4-$EEE0: 29 bytes of unused filler (the first faster-runners helper sat here; the bank-3 glue starts at
//   $EEE1). quick-pivot's two helpers.
// Each hook replaces 4 bytes of the game's code with JSR + NOP.
// Offsets are file offsets in the licensed R.B.I. ROM (CRC 3C5C81D4).

export const QT = { QR: 0xffd0, QR_END: 0xfff9, CATCH: 0xeec4, PIV_END: 0xeee0 }
const FILE7 = (cpu) => 0xe010 + (cpu - 0xe000)
const FILE6 = (cpu) => 0xc010 + (cpu - 0xc000)

// In place of the game's "load $C8; compare with 4". Out: A = the count to compare (0 for a computer side), carry as
// after CMP #4 (clear = bonus). X and Y kept.
const QR_SRC = `
         LDA $0115
         BNE s1
         LDA $C6          ; type of the side fielding when $0115 = 0
         .byte $2C        ; (BIT abs: skips the next load; changes no carry)
s1:      LDA $C5          ; ... when $0115 <> 0
         CMP #$01         ; carry set: a computer side (non-zero type)
         LDA $C8          ; frames since the direction was pressed
         BCC own
         LDA #$00         ; the computer: as if direction and A came together
own:     CMP #$04
         RTS`
const QR_BYTES = assemble(QR_SRC, QT.QR).bytes
if (QT.QR + QR_BYTES.length - 1 > QT.QR_END) throw new Error('cpu-quick-release helper overruns $FFF9 (the vectors follow)')

// CATCH, in place of the game's "Y = 1; A = ball state" at the catch: the same, plus the ball state into the ball
// record's +$0D. Out: A = ball state, Y = 1. X kept.
// PIV, in place of the game's "A = 8 (wind-up count); Y = $0C" with ($36) = the ball: count 4 after a caught throw.
const PIV_SRC = `
catch:   LDY #$01
         LDA ($64),Y      ; the ball's state as it is caught
         LDY #$0D
         STA ($64),Y      ; marker in the ball record
         LDY #$01
         RTS
piv:     LDY #$0D
         LDA ($36),Y      ; the ball's state at the holder's catch
         LDY #$0C
         CMP #$0B         ; a thrown ball?
         BNE slow
         LDA #$04         ; 3 frames
         RTS
slow:    LDA #$08         ; the game's 7 frames
         RTS`
const PIV_ASM = assemble(PIV_SRC, QT.CATCH)
const PIV_BYTES = PIV_ASM.bytes
QT.PIV = PIV_ASM.labels.piv
if (QT.CATCH + PIV_BYTES.length - 1 > QT.PIV_END) throw new Error('quick-pivot helpers overrun $EEE0 (the bank-3 glue follows)')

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
  label: 'Quick release after catching a throw',
  patches: [
    { offset: FILE6(0xddd0), bytes: jsrNop(QT.CATCH) },
    { offset: FILE6(0xcfa2), bytes: jsrNop(QT.PIV) },
    { offset: FILE7(QT.CATCH), bytes: PIV_BYTES },
  ],
}
