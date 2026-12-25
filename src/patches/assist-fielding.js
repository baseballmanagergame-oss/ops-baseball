// Assisted fielding (owner request, Dec 2026): the game picks the one fielder with the best chance at the ball;
// only he follows the pad (or, on a computer side, steers to the ball), the others back up or go back to their
// spots instead of all copying the same pad. Code lives in bank 3 (see bank3.js); see docs/rbi-fielding-notes.md,
// "Assisted fielder control design (Task 8)" and "Assisted fielding: implementation facts".
//
// Hooks (both through the bank-7 far call, both reached only from the main loop):
//   H1  6:DACC (file 0xDADC), the chase state's 3-byte read of the defence pad -> JSR <PADSEL stub>.
//       The game masks the low 4 bits of A right after, and reloads X and Y before using them.
//   H2  6:C997 (file 0xC9A7), the 3-byte call to the "who chases / who covers" routine at the batted-ball launch
//       -> JSR <CONTACT stub>, whose stub first makes the original call (JSR $EA33).
import { assemble } from './asm6502.js'
import { stub, bank3Patch } from './bank3.js'

export const ASSIST = {
  CTRL: 0x06e0, HOLD: 0x06e1, LASTF: 0x06e2, PLAY: 0x06e3, TGTU: 0x06e4, TGTH: 0x06e6, LASTBS: 0x06e8, LASTV: 0x06e9,
  MANUAL: 0x06ea, SCORE: 0x06eb, AIRF: 0x06f4, FEATURES: 0xa000, CODE: 0xa010,
}

const SRC = `
; ---- the game's RAM and ROM (addresses only) ----
FRAME  = $01          ; frame counter
PTR    = $36          ; pointer to the record being processed (the chase code reads it through ($36),Y)
FPTRS  = $6E          ; 9 pointers to the fielder records: P, C, 1B, 2B, 3B, SS, LF, CF, RF (code 5..13)
TYPE0  = $C6          ; controller type of the side fielding when $0115 = 0 (0 = human)
TYPE1  = $C5          ; ... when $0115 <> 0
SIDE   = $0115
PAD    = $0128        ; the fielding side's pad (human, or the computer player's virtual pad)
VU     = $013C        ; ball dU, signed 8.8
VH     = $013E        ; ball dH
VZ     = $0140        ; ball dZ
DRAG   = $017E        ; set at the launch (0, or random 0-7 for balls hit toward the middle of the field): taken off
                      ; ball dU every 4th frame (frame counter & 3 = 0) while dU >= 0; zeroed once dU is negative
BST    = $0451        ; ball state: 0/1 between plays, 3 batted (air or rolling), 4 landing, 5 on the ground, ...
BU     = $0452        ; ball U (16-bit)
BH     = $0454        ; ball H (16-bit)
BUF    = $0456        ; ball U fraction
BHF    = $0457        ; ball H fraction
BZF    = $0458        ; ball height fraction
BZ     = $0459        ; ball height, px (low byte)
BZH    = $045A        ; ball height, high byte (the game keeps 24 bits and clamps at 0)
POSTAB = $D9FB        ; start spots: 6-byte rows by code - 5: U lo, U hi, H lo, H hi, speed, arm

; ---- our state, $06E0-$06F7 (initialised by CONTACT) ----
CTRL   = ${ASSIST.CTRL}       ; code of the controlled fielder, 0 = none
HOLD   = ${ASSIST.HOLD}       ; frames since the last switch (caps at 255)
LASTF  = ${ASSIST.LASTF}      ; frame counter at the last UPDATE
PLAY   = ${ASSIST.PLAY}       ; 1 = a batted-ball play is on
TGTU   = ${ASSIST.TGTU}       ; target point (landing point of a fly, else the ball)
TGTH   = ${ASSIST.TGTH}
LASTBS = ${ASSIST.LASTBS}     ; ball state at the last UPDATE
LASTV  = ${ASSIST.LASTV}      ; sign bits of ball dU (bit 7) and dH (bit 6) at the last UPDATE
MANUAL = ${ASSIST.MANUAL}     ; (later steps)
SCORE  = ${ASSIST.SCORE}      ; 9 scores by code - 5 (255 = not a candidate)
AIRF   = ${ASSIST.AIRF}       ; 1 = TGT holds the landing point of the current flight; 2 = its 255-frame cap was hit

; ---- scratch, spare RAM $06C0-$06DF (only meaningful inside one call) ----
SAVPTR = $06C0        ; 2: the game's $36/$37 while UPDATE walks the fielders
CUR    = $06C2        ; code of the record being judged
SU     = $06C3        ; 2: STEER / score target U
SH     = $06C5        ; 2: target H
DU     = $06C7        ; 2: 2 x (SU - U), then its absolute value
DH     = $06C9        ; 2: SH - H, then its absolute value (DH must follow DU: indexed by X = 0 / 2)
BITU   = $06CB        ; pad bit toward the target on the U axis (8, 4 or 0)
BITH   = $06CC        ; ... on the H axis (1, 2 or 0)
T      = $06CD        ; 3: temporary
W      = $06D0        ; 2: simulated dZ
D      = $06D2        ; 3: 8-frame height step (8 x dZ - 112)
Z      = $06D5        ; 3: simulated height, 1/256 px, signed
MA     = $06D8        ; 3: multiplicand (absolute)
P      = $06DB        ; 3: product
CHG    = $06DE        ; 1 = ball state or velocity signs changed this frame
FLAGS  = $06DF        ; bit 0: CTRL was seen as a candidate (pick); bit 7: sign (mul)
; Shared bytes (each pair is never live at the same time):
BEST   = $06DB        ; (P) best candidate code: pick and the hysteresis, after land/mul are done
BESTS  = $06DC        ; (P+1) its score
NN     = $06D0        ; (W) frames to landing: written after the height loop, read by mul
D4     = $06D1        ; (W+1) 4 x DRAG, in land's drag path (after the height loop)
PKX    = $06D1        ; (W+1) pick's index into the fielder pointers (pick runs after land)
UA     = $06D5        ; 3 (Z): U accumulator in land's drag path (after the height loop, before bkpoint)
V4     = $06D2        ; 3 (D): 4 x dU in land's drag path
BKU    = $06D5        ; 2 (Z, Z+1): backup point for outfielders, made at the end of UPDATE (after land) and
BKH    = $06D7        ; 2 (Z+2, MA): read by AUTO for the rest of the frame

; =====================================================================================================
; PADSEL: called instead of the chase code's read of the pad, once per chasing fielder per frame.
; In: ($36) = the fielder's record. Out: A = the pad byte this fielder obeys. X/Y are restored by FAR.
; PLAY is cleared only here, when a chaser runs while the ball state is below 2 (pitch / dead ball). If no chaser
; runs then, PLAY stays 1 until the next CONTACT resets everything, so nothing goes stale between plays.
padsel:  LDA BST
         CMP #2
         BCS ps_play
         LDA #0                ; between plays / pitch: forget the play, game unchanged
         STA PLAY
         STA CTRL
ps_pad:  LDA PAD
         RTS
ps_play: LDA PLAY
         BEQ ps_pad            ; no batted ball since the last dead ball: game unchanged
         LDA FRAME
         CMP LASTF
         BEQ ps_dec
         STA LASTF
         JSR update            ; first chaser this frame: refresh target and pick
ps_dec:  LDY #0
         LDA (PTR),Y
         STA CUR
         CMP #14
         BCS ps_pad            ; not a fielder code (5..13): leave him to the game
         CMP #5
         BCC ps_pad
         CMP CTRL
         BNE auto
         JSR human
         BEQ ps_pad            ; the controlled fielder on a human side: the player's pad
         LDA TGTU              ; computer side: steer him at the target ourselves
         STA SU
         LDA TGTU+1
         STA SU+1
         LDA TGTH
         STA SH
         LDA TGTH+1
         STA SH+1
         JMP steer

; human: A = the fielding side's controller type, Z set when it is a human pad. Changes X.
human:   LDX SIDE
         BNE hu_1
         LDA TYPE0
         RTS
hu_1:    LDA TYPE1
         RTS

; AUTO: the pad for a chaser who is not controlled. In: ($36) = record, CUR = his code. Out: A = pad.
;   outfielders: back up an outfielder who has the play; head toward the play (not more than 48 U in from their
;   spot) when an infielder has it; go back to their spot when nobody has it (ball held or thrown).
;   P, C and infielders: back to their spot.
auto:    CMP #11
         BCS au_of
au_spot: JSR startspot
         JMP steer
au_of:   LDA CTRL
         BEQ au_spot
         CMP #11
         BCS backup
         JSR startspot         ; an infielder has it: TGT, but U not below start U - 48
         SEC
         LDA SU
         SBC #48
         STA SU
         LDA SU+1
         SBC #0
         STA SU+1
         LDA SU
         CMP TGTU
         LDA SU+1
         SBC TGTU+1
         BCS au_keep           ; start U - 48 >= TGT U: keep it
         LDA TGTU
         STA SU
         LDA TGTU+1
         STA SU+1
au_keep: LDA TGTH
         STA SH
         LDA TGTH+1
         STA SH+1
         JMP steer
backup:  LDA BKU               ; behind the controlled outfielder (point made by UPDATE)
         STA SU
         LDA BKU+1
         STA SU+1
         LDA BKH
         STA SH
         LDA BKH+1
         STA SH+1
         JMP steer

; startspot: SU/SH = the start spot of code CUR (position table row CUR - 5). Changes A, X.
startspot: LDA CUR
         SEC
         SBC #5
         STA T
         ASL A
         ADC T                 ; carry is clear after ASL of a small value
         ASL A
         TAX
         LDA POSTAB,X
         STA SU
         LDA POSTAB+1,X
         STA SU+1
         LDA POSTAB+2,X
         STA SH
         LDA POSTAB+3,X
         STA SH+1
         RTS

; =====================================================================================================
; delta: DU = |2 x (SU - U)|, DH = |SH - H| for the record at ($36); BITU / BITH = the pad bit toward the target
; on each axis (8 or 4, 1 or 2; a level axis gets the "+" bit, which STEER never uses: the other axis is then the
; major one and gets its bit alone). Changes A, X, Y.
delta:   LDY #2
         SEC
         LDA SU
         SBC (PTR),Y
         STA DU
         INY
         LDA SU+1
         SBC (PTR),Y
         ASL DU                ; x2: one U unit is two H units of real distance
         ROL A
         LDX #8
         CMP #$80
         BCC de_u
         TAY                   ; negate the 16-bit value (hi in A)
         SEC
         LDA #0
         SBC DU
         STA DU
         TYA
         EOR #$FF
         ADC #0
         LDX #4
de_u:    STA DU+1
         STX BITU
         LDY #4
         SEC
         LDA SH
         SBC (PTR),Y
         STA DH
         INY
         LDA SH+1
         SBC (PTR),Y
         LDX #1
         BCS de_h              ; no borrow: SH >= H
         TAY
         SEC
         LDA #0
         SBC DH
         STA DH
         TYA
         EOR #$FF
         ADC #0
         LDX #2
de_h:    STA DH+1
         STX BITH
         RTS

; STEER: the pad that takes the record at ($36) toward (SU, SH). Out: A = pad bits.
;   Both |2 dU| and |dH| <= 4: 0 (there). Else if the larger is more than 2.5 x the smaller: that axis's bit only;
;   else both bits (diagonal).
steer:   JSR delta
st_fit:  LDA DU+1              ; scale both down together until they fit in a byte (keeps the ratio)
         ORA DH+1
         BEQ st_8
         LSR DU+1
         ROR DU
         LSR DH+1
         ROR DH
         JMP st_fit
st_8:    LDA DU
         CMP #5
         BCS st_go
         LDA DH
         CMP #5
         BCS st_go
         LDA #0
         RTS
st_go:   LDA DU
         CMP DH
         BCC st_hmaj
         LDX DH                ; U is the major axis
         JSR lim
         CMP DU
         BCS st_both
         LDA BITU
         RTS
st_hmaj: LDX DU
         JSR lim
         CMP DH
         BCS st_both
         LDA BITH
         RTS
st_both: LDA BITU
         ORA BITH
         RTS
; lim: A = min(255, 2 x X + X / 2). Uses T.
lim:     STX T
         TXA
         LSR A
         CLC
         ADC T
         BCS lim_ff
         ADC T
         BCC lim_r
lim_ff:  LDA #$FF
lim_r:   RTS

; =====================================================================================================
; UPDATE: once per frame while a play is on. Refreshes the target, scores every chaser and picks CTRL.
update:  LDA PTR               ; the walk below borrows the game's record pointer; put it back at the end
         STA SAVPTR
         LDA PTR+1
         STA SAVPTR+1
         LDA VU+1              ; velocity sign bits: dU -> bit 7, dH -> bit 6
         AND #$80
         STA T
         LDA VH+1
         AND #$80
         LSR A
         ORA T
         STA T
         LDX #0
         CMP LASTV
         BNE up_chg
         LDA BST
         CMP LASTBS
         BEQ up_same
up_chg:  INX
up_same: STX CHG
         LDA T
         STA LASTV
         LDA BST
         STA LASTBS
         CMP #3                ; loose only in states 3, 4, 5
         BCC up_off
         CMP #6
         BCS up_off
         JSR target
         JSR pick
         INC HOLD              ; hysteresis
         BNE up_h1
         DEC HOLD
up_h1:   LDA CHG
         BNE up_sw             ; ball state or direction changed: re-pick at once
         LDA FLAGS
         AND #1
         BEQ up_sw             ; CTRL is 0 or no longer a candidate
         LDA HOLD
         CMP #20
         BCC up_done
         JSR human
         BEQ up_mh
         LDA #12               ; computer side margin
         BNE up_mm
up_mh:   LDA #20               ; human side margin
up_mm:   CLC
         ADC BESTS
         BCS up_done
         LDX CTRL
         CMP SCORE-5,X
         BCS up_done           ; best + margin >= score(CTRL): keep him
up_sw:   LDA BEST
         STA CTRL
         LDA #0
         STA HOLD
up_done: LDA CTRL
         CMP #11
         BCC up_ret
         JSR bkpoint
         JMP up_ret
up_off:  LDA #0                ; ball held, thrown, ...: nobody is controlled
         STA CTRL
up_ret:  LDA SAVPTR
         STA PTR
         LDA SAVPTR+1
         STA PTR+1
         RTS

; target: TGT = the landing point while the ball is in the air (state 3 and Z >= 12 or dZ > 0), recomputed only
; when it takes off again or the ball state / direction changed (and every 8 frames while a high fly is more than
; 255 frames from coming down); else TGT = where the ball is.
target:  LDA BST
         CMP #3
         BNE tg_gnd
         LDA BZH
         BNE tg_air
         LDA BZ
         CMP #12
         BCS tg_air
         LDA VZ+1
         BMI tg_gnd
         ORA VZ
         BEQ tg_gnd
tg_air:  LDA CHG
         BNE tg_sim
         LDA AIRF
         BEQ tg_sim            ; just took off
         CMP #2
         BNE tg_ret            ; cached landing point still good
         LDA FRAME             ; the last run hit the 255-frame cap: run again every 8 frames until it lands inside
         AND #7
         BNE tg_ret
tg_sim:  LDA #1
         STA AIRF
         JMP land
tg_gnd:  LDA #0
         STA AIRF
         LDA BU
         STA TGTU
         LDA BU+1
         STA TGTU+1
         LDA BH
         STA TGTH
         LDA BH+1
         STA TGTH+1
tg_ret:  RTS

; land: TGT = the ball's (U, H) on the first frame its height is under 12 px on the way down (dZ < 0 after the
; frame's gravity), at most 255 frames ahead. Height is stepped 8 frames at a time (exact: 8 x dZ - 112, then dZ - 32)
; and the last block is redone frame by frame; then U and H = start + velocity x frames.
land:    LDA BZF
         STA Z
         LDA BZ
         STA Z+1
         LDA BZH
         STA Z+2
         LDA VZ
         STA W
         STA D
         LDA VZ+1
         STA W+1
         STA D+1
         LDY #0                ; D = 8 x dZ - 112, 24-bit signed
         AND #$80
         BEQ ld_d1
         DEY
ld_d1:   STY D+2
         LDX #3
ld_d2:   ASL D
         ROL D+1
         ROL D+2
         DEX
         BNE ld_d2
         SEC
         LDA D
         SBC #112
         STA D
         LDA D+1
         SBC #0
         STA D+1
         LDA D+2
         SBC #0
         STA D+2
         LDX #0                ; X = frames simulated
ld_blk:  CPX #248
         BCS ld_one            ; fewer than 8 frames left before the cap
         CLC                   ; Z += D, W -= 32
         LDA Z
         ADC D
         STA Z
         LDA Z+1
         ADC D+1
         STA Z+1
         LDA Z+2
         ADC D+2
         STA Z+2
         SEC
         LDA W
         SBC #32
         STA W
         BCS ld_b1
         DEC W+1
ld_b1:   LDA W+1               ; inline ld_down
         BPL ld_b2
         LDA Z+2
         BMI ld_undo           ; landed inside this block: redo it frame by frame
         BNE ld_b2
         LDA Z+1
         CMP #12
         BCC ld_undo
ld_b2:   LDA D+1               ; D -= 256
         BNE ld_b3
         DEC D+2
ld_b3:   DEC D+1
         TXA
         CLC
         ADC #8
         TAX
         JMP ld_blk
ld_undo: SEC                   ; Z -= D, W += 32
         LDA Z
         SBC D
         STA Z
         LDA Z+1
         SBC D+1
         STA Z+1
         LDA Z+2
         SBC D+2
         STA Z+2
         CLC
         LDA W
         ADC #32
         STA W
         BCC ld_one
         INC W+1
ld_one:  CPX #255
         BEQ ld_n
         INX
         LDY #0                ; Z += sign-extended W
         LDA W+1
         BPL ld_o1
         DEY
ld_o1:   CLC
         LDA Z
         ADC W
         STA Z
         LDA Z+1
         ADC W+1
         STA Z+1
         TYA
         ADC Z+2
         STA Z+2
         SEC                   ; W -= 4 (gravity)
         LDA W
         SBC #4
         STA W
         LDA W+1
         SBC #0
         STA W+1
         JSR ld_down
         BCC ld_one
ld_n:    STX NN
         CPX #255
         BNE ld_n1
         LDA #2                ; capped: TGT is only where the ball will be in 255 frames (see target)
         STA AIRF
ld_n1:   LDA DRAG
         BEQ ld_nod
         JMP ld_drag           ; dU shrinks during the flight: walk U in 4-frame steps
ld_nod:  LDA VU                ; TGTU = (U.frac + dU x N) / 256
         STA MA
         LDA VU+1
         STA MA+1
         JSR mul
         CLC
         LDA BUF
         ADC P
         LDA BU
         ADC P+1
         STA TGTU
         LDA BU+1
         ADC P+2
         STA TGTU+1
ld_h:    LDA VH                ; TGTH = (H.frac + dH x N) / 256 (no drag on H)
         STA MA
         LDA VH+1
         STA MA+1
         JSR mul
         CLC
         LDA BHF
         ADC P
         LDA BH
         ADC P+1
         STA TGTH
         LDA BH+1
         ADC P+2
         STA TGTH+1
         LDA TGTU+1            ; a landing point off the low edge counts as 0 (keeps STEER's unsigned compare right)
         BPL ld_c1
         LDA #0
         STA TGTU
         STA TGTU+1
ld_c1:   LDA TGTH+1
         BPL ld_c2
         LDA #0
         STA TGTH
         STA TGTH+1
ld_c2:   RTS

; ld_drag: TGTU with the game's drag. Assumes the ball's next update is on frame counter + 1, so drag lands after
; simulated frame k when (frame counter + k) & 3 = 0. UA = U (24-bit), V4 = 4 x dU (24-bit), D4 = 4 x DRAG.
; Frames are added in chunks up to each drag step (a whole chunk adds V4), then the rest; H follows at ld_h.
ld_drag: LDA BUF
         STA UA
         LDA BU
         STA UA+1
         LDA BU+1
         STA UA+2
         LDA VU
         STA V4
         LDA VU+1
         STA V4+1
         LDY #0
         AND #$80
         BEQ ld_r1
         DEY
ld_r1:   STY V4+2
         ASL V4
         ROL V4+1
         ROL V4+2
         ASL V4
         ROL V4+1
         ROL V4+2
         LDA DRAG
         ASL A
         ASL A
         STA D4
         LDA FRAME             ; first chunk: 4 - (frame counter & 3) frames, then the first drag step
         AND #3
         EOR #3
         CLC
         ADC #1
         STA T
         LDX NN                ; X = frames still to add
         CPX T
         BCC ld_rest           ; lands before the first drag step
         TXA
         SEC
         SBC T
         TAX
         LDY T
         JSR uadd
         JMP ld_drg
ld_rnx:  CPX #4                ; whole 4-frame chunks, each followed by a drag step
         BCC ld_rest
         DEX
         DEX
         DEX
         DEX
         CLC
         LDA UA
         ADC V4
         STA UA
         LDA UA+1
         ADC V4+1
         STA UA+1
         LDA UA+2
         ADC V4+2
         STA UA+2
ld_drg:  LDA V4+2              ; drag step: only while dU >= 0, and never again once it is negative
         BPL ld_dsub
         LDA #0
         STA D4
ld_dsub: SEC
         LDA V4
         SBC D4
         STA V4
         BCS ld_rnx
         LDA V4+1
         SBC #0
         STA V4+1
         LDA V4+2
         SBC #0
         STA V4+2
         JMP ld_rnx
ld_rest: TXA                   ; the last 0-3 frames
         TAY
         JSR uadd
         LDA UA+1
         STA TGTU
         LDA UA+2
         STA TGTU+1
         JMP ld_h
; uadd: UA += Y frames of dU (Y = 0..4; V4 is 4 x dU, always a multiple of 4). Changes A, Y, MA.
uadd:    CPY #0
         BEQ ua_ret
         LDA V4                ; MA = V4 / 4
         STA MA
         LDA V4+1
         STA MA+1
         LDA V4+2
         STA MA+2
         CMP #$80
         ROR MA+2
         ROR MA+1
         ROR MA
         LDA MA+2
         CMP #$80
         ROR MA+2
         ROR MA+1
         ROR MA
ua_lp:   CLC
         LDA UA
         ADC MA
         STA UA
         LDA UA+1
         ADC MA+1
         STA UA+1
         LDA UA+2
         ADC MA+2
         STA UA+2
         DEY
         BNE ua_lp
ua_ret:  RTS
; ld_down: carry set when W < 0 and Z < 12 px (the ball is coming down inside the catch height).
ld_down: LDA W+1
         BPL ld_no
         LDA Z+2
         BMI ld_yes
         BNE ld_no
         LDA Z+1
         CMP #12
         BCC ld_yes
ld_no:   CLC
         RTS
ld_yes:  SEC
         RTS

; mul: P (24-bit signed) = MA (16-bit signed) x NN (0-255). Changes A, Y, MA, FLAGS, T.
mul:     LDA MA+1
         STA FLAGS             ; sign in bit 7
         BPL mu_pos
         SEC
         LDA #0
         SBC MA
         STA MA
         LDA #0
         SBC MA+1
         STA MA+1
mu_pos:  LDA #0
         STA MA+2
         STA P
         STA P+1
         STA P+2
         LDA NN
         STA T
         LDY #8
mu_lp:   LSR T
         BCC mu_sh
         CLC
         LDA P
         ADC MA
         STA P
         LDA P+1
         ADC MA+1
         STA P+1
         LDA P+2
         ADC MA+2
         STA P+2
mu_sh:   ASL MA
         ROL MA+1
         ROL MA+2
         DEY
         BNE mu_lp
         LDA FLAGS
         BPL mu_ret
         SEC
         LDA #0
         SBC P
         STA P
         LDA #0
         SBC P+1
         STA P+1
         LDA #0
         SBC P+2
         STA P+2
mu_ret:  RTS

; =====================================================================================================
; pick: score every chaser (state 2 or 3, code 5..13) against TGT. Out: BEST / BESTS (BEST = 0 if none),
; SCORE[code - 5] (255 for non-candidates), FLAGS bit 0 = CTRL is a candidate. Leaves ($36) on the last fielder.
pick:    LDA TGTU
         STA SU
         LDA TGTU+1
         STA SU+1
         LDA TGTH
         STA SH
         LDA TGTH+1
         STA SH+1
         LDA #0
         STA BEST
         STA FLAGS
         LDA #$FF
         STA BESTS
         LDX #0
pk_lp:   LDA FPTRS,X
         STA PTR
         LDA FPTRS+1,X
         STA PTR+1
         STX PKX
         LDY #0
         LDA (PTR),Y
         STA CUR
         SEC
         SBC #5
         CMP #9
         BCS pk_next           ; not a fielder code
         TAX
         LDA #$FF
         STA SCORE,X
         LDY #1
         LDA (PTR),Y
         CMP #2
         BEQ pk_cand
         CMP #3
         BNE pk_next
pk_cand: JSR score1
         LDX CUR
         STA SCORE-5,X
         CPX CTRL
         BNE pk_c1
         LDY #1
         STY FLAGS
pk_c1:   LDY BEST
         BEQ pk_take
         CMP BESTS
         BCS pk_next           ; not better (ties keep the earlier one)
pk_take: STA BESTS
         STX BEST
pk_next: LDX PKX
         INX
         INX
         CPX #18
         BNE pk_lp
         RTS

; score1: A = min(255, octile(2|dU|, |dH|) / 2) from the record at ($36) to (SU, SH), octile(a, b) = max + 3/8 min,
; then the position bias (CF -8, LF/RF -6, SS -4, 2B/3B -2, C/P +8), kept within 0..255. In: CUR = code.
score1:  JSR delta
         LDA DU                ; X = offset of the larger (0 = DU, 2 = DH), Y = of the smaller
         CMP DH
         LDA DU+1
         SBC DH+1
         BCS sc_u
         LDX #2
         LDY #0
         BEQ sc_mm
sc_u:    LDX #0
         LDY #2
sc_mm:   LDA DU,Y              ; T = 3 x min / 8
         ASL A
         STA T
         LDA DU+1,Y
         ROL A
         STA T+1
         CLC
         LDA T
         ADC DU,Y
         STA T
         LDA T+1
         ADC DU+1,Y
         LSR A
         ROR T
         LSR A
         ROR T
         LSR A
         ROR T
         STA T+1
         CLC                   ; + max, / 2
         LDA T
         ADC DU,X
         STA T
         LDA T+1
         ADC DU+1,X
         ROR A
         ROR T
         CMP #0
         BEQ sc_8
         LDA #$FF
         BNE sc_b
sc_8:    LDA T
sc_b:    LDX CUR
         CLC
         ADC bias-5,X
         LDY bias-5,X
         BMI sc_neg
         BCC sc_ret
         LDA #$FF
         RTS
sc_neg:  BCS sc_ret
         LDA #0
sc_ret:  RTS
bias:    .byte 8, 8, 0, -2, -2, -4, -6, -8, -6

; bkpoint: BKU/BKH = the controlled outfielder's spot plus a quarter of his offset from home plate (99, 384),
; clamped to 12 U / 24 H: a point behind him on the line from home. Changes PTR (UPDATE restores it).
bkpoint: LDA CTRL
         SEC
         SBC #5
         ASL A
         TAX
         LDA FPTRS,X
         STA PTR
         LDA FPTRS+1,X
         STA PTR+1
         LDY #2
         SEC
         LDA (PTR),Y
         SBC #99
         STA T
         INY
         LDA (PTR),Y
         SBC #0
         STA T+1
         LDX #12
         JSR qclamp
         LDY #2
         CLC
         LDA (PTR),Y
         ADC T
         STA BKU
         INY
         LDA (PTR),Y
         ADC T+1
         STA BKU+1
         INY
         SEC
         LDA (PTR),Y
         SBC #<384
         STA T
         INY
         LDA (PTR),Y
         SBC #>384
         STA T+1
         LDX #24
         JSR qclamp
         LDY #4
         CLC
         LDA (PTR),Y
         ADC T
         STA BKH
         INY
         LDA (PTR),Y
         ADC T+1
         STA BKH+1
         RTS
; qclamp: T (16-bit signed) = T / 4 clamped to -X..X. Uses T+2.
qclamp:  STX T+2
         LDY #2
qc_sh:   LDA T+1
         CMP #$80
         ROR T+1
         ROR T
         DEY
         BNE qc_sh
         LDA T+1
         BMI qc_neg
         BNE qc_pos
         LDA T
         CMP T+2
         BCC qc_ok
         BEQ qc_ok
qc_pos:  LDA T+2
         STA T
         LDA #0
         STA T+1
qc_ok:   RTS
qc_neg:  CMP #$FF
         BNE qc_lo
         SEC
         LDA #0
         SBC T+2
         CMP T                 ; -X <= T (low bytes, both in $80..$FF range of -128..-1)?
         BCC qc_ok
         BEQ qc_ok
qc_lo:   SEC
         LDA #0
         SBC T+2
         STA T
         LDA #$FF
         STA T+1
         RTS

; =====================================================================================================
; CONTACT: after the game has handed out chase / cover jobs for a new batted ball. Clears our state; the first
; chaser's PADSEL then runs a full UPDATE (LASTF is set one behind, LASTBS to an impossible state).
contact: LDA #1
         STA PLAY
         LDA #0
         STA CTRL
         STA HOLD
         STA MANUAL
         STA AIRF
         LDA #$FF
         STA LASTBS
         LDA FRAME
         SEC
         SBC #1
         STA LASTF
         RTS
`
const { bytes, labels } = assemble(SRC, ASSIST.CODE)
const padsel = stub('assist-padsel', labels.padsel)
const contact = stub('assist-contact', labels.contact, { before: 'JSR $EA33' })
ASSIST.padselStub = padsel.addr
ASSIST.contactStub = contact.addr
ASSIST.SIZE = bytes.length

export const assist = {
  id: 'assist',
  label: 'Assisted fielding (game picks the fielder)',
  bank3: true,
  build(on) {
    const features = (on('assist-lead') ? 1 : 0) | (on('assist-switch') ? 2 : 0) | (on('assist-cover') ? 4 : 0)
    return [
      { offset: 0xdadc, bytes: [0x20, padsel.addr & 255, padsel.addr >> 8] },
      { offset: 0xc9a7, bytes: [0x20, contact.addr & 255, contact.addr >> 8] },
      bank3Patch(ASSIST.FEATURES, [features]),
      bank3Patch(ASSIST.CODE, bytes),
    ]
  },
}
