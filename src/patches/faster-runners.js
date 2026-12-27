import { assemble } from './asm6502.js'

// Faster runners: about 19% quicker on the bases, to balance the faster throws (owner feedback, Dec 2026), with the
// spread between slow and fast runners halved (see "Speed spread" below).
//
// A runner's speed comes from the player's own rating (copied into his record +9 as he comes up and as he
// reaches base), and every frame the game moves him along the base path by that rating / 256 px. The computer's
// baserunning choices never compare speed with throw time; the only use of the rating in a decision is the
// computer's steal check. So we leave the rating alone and scale only where the runner actually moves:
// both movement routines (forward, bank 6 $D146, and back to a base, bank 6 $D15A) now fetch the speed through
// our helper, which returns s + s/8 + s/16 (x 1.1875) of the narrowed rating s below (the game's own 0xFF
// "leave the field" speed stays 0xFF). Ratings, lead-offs, the steal check and all decision code
// are unchanged. Measured: with the stronger throws, infield grounders want about x1.1, long throws and steals
// x1.2-1.4; x1.1875 is the compromise (see docs/rbi-fielding-notes.md, E6).
// Offsets are file offsets in the licensed R.B.I. ROM (CRC 3C5C81D4).

// Speed spread (owner, 2026-12-27): R.B.I.'s run-speed ratings are spread about twice as wide as real run times
// (the fastest, $94, takes 0.84 of an average runner's time to first, against about 0.92 in real baseball), so the
// fastest runners beat out routine grounders to short. The helper first pulls the rating halfway to $80:
// $80 + (rating - $80) / 2, rounding toward $80 ($94 -> $8A, $7C -> $7E), then applies the boost. Every rating stays
// at or below $BF, so the boosted speed never reaches $100 (the step is never more than 1 px). The steal check and
// the lead-off still read the player's own rating.
//
// Our helper, assembled for bank 7 $EFA0 (the end of the filler $EEC4-$EFDB; $EEC4-$EEDE now holds the quick-pivot helpers; the bank-3 glue stops before it,
// bank3.js GLUE_END). In: ($36) = runner record. Out: A (and Y) = the speed to move by. Keeps X.
export const SPEED_HELPER_ADDR = 0xefa0
export const SPEED_HELPER_OFFSET = 0xe010 + (SPEED_HELPER_ADDR - 0xe000) // file 0xEFB0
const HELPER_SRC = `
        TXA
        PHA
        LDY #$09
        LDA ($36),Y      ; the runner's rating (record +9)
        CMP #$FF         ; the game's own $FF ("leave the field", home-run trot) stays $FF
        BEQ out
        EOR #$80         ; rating - $80, signed
        CMP #$80         ; carry set when negative:
        ADC #0           ; + 1, so the halving below rounds toward 0
        CMP #$80
        ROR A            ; signed halve
        EOR #$80         ; s = $80 + (rating - $80) / 2
        PHA
        LSR A
        LSR A
        LSR A
        PHA              ; s / 8
        LSR A            ; s / 16
        TSX
        CLC
        ADC $0101,X      ; + s / 8
        CLC
        ADC $0102,X      ; + s (at most $BF + $17 + $0B = $E1: no carry)
        TAY
        PLA
        PLA
        TYA
out:    TAY
        PLA
        TAX
        TYA
        RTS`
const SPEED_HELPER = assemble(HELPER_SRC, SPEED_HELPER_ADDR).bytes
const JSR_HELPER = [0x20, SPEED_HELPER_ADDR & 0xff, SPEED_HELPER_ADDR >> 8]

export const fasterRunners = {
  id: 'faster-runners',
  label: 'Faster runners',
  patches: [
    // Forward (bank 6 $D146): "load speed" becomes JSR helper; NOP. The game's add into the H fraction follows.
    { offset: 0xd156, bytes: [...JSR_HELPER, 0xea] },
    // Back (bank 6 $D15A-$D164): fraction - scaled speed, as fraction + ~speed + 1, leaving Y = 7 and the
    // borrow in carry for the game's own store and high-byte subtract that follow.
    { offset: 0xd16a, bytes: [...JSR_HELPER, 0x49, 0xff, 0xa0, 0x07, 0x38, 0x71, 0x36, 0xea] },
    { offset: SPEED_HELPER_OFFSET, bytes: SPEED_HELPER },
  ],
}
