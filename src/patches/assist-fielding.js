// Assisted fielding (owner request, Dec 2026): the game picks the one fielder with the best chance at the ball;
// only he follows the pad (or, on a computer side, steers to the ball), the others back up or go back to their
// spots instead of all copying the same pad. Code lives in bank 3 (see bank3.js); see docs/rbi-fielding-notes.md,
// "Assisted fielder control design (Task 8)" and "Assisted fielding: implementation facts".
//
// Hooks (all through the bank-7 far call, all reached only from the main loop):
//   H1  6:DACC (file 0xDADC), the chase state's 3-byte read of the defence pad -> JSR <PADSEL stub>.
//       The game masks the low 4 bits of A right after, and reloads X and Y before using them. Once UPDATE has run
//       for the frame, the stub answers from the pad cache (PCACHE) without a far call.
//   H2  6:C997 (file 0xC9A7), the 3-byte call to the "who chases / who covers" routine at the batted-ball launch
//       -> JSR <CONTACT stub>, whose stub first makes the original call (JSR $EA33).
//   H3  7:F037 (file 0xF047), the main loop's "set the wait flag ($02 = 1)" just before it waits for the NMI ->
//       JSR <IDLE stub> + NOP: the stub sets the flag, then (during a play) runs UPDATE for the coming frame in the
//       time the game would spend waiting. So UPDATE's cost no longer lands inside a frame's work (see the notes,
//       "Assisted fielding: lag fix").
import { assemble } from './asm6502.js'
import { stub, bank3Patch } from './bank3.js'

export const ASSIST = {
  CTRL: 0x06e0, HOLD: 0x06e1, LASTF: 0x06e2, PLAY: 0x06e3, TGTU: 0x06e4, TGTH: 0x06e6, LASTBS: 0x06e8, LASTV: 0x06e9,
  MANUAL: 0x06ea, SCORE: 0x06eb, AIRF: 0x06f4, RR: 0x06f5, LANDF: 0x06f6, PEND: 0x06f7, FEATURES: 0xa000, CODE: 0xa010,
  SEC2: 0x06be, PCTRL: 0x06bf, PCACHE: 0x06fb,
  CODE2: 0xbc00, // the second code segment: after the ratings code ($BA30-$BBFF), to the end of bank 3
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
FEATURES = ${ASSIST.FEATURES} ; bit 0: step 2 (intercept pick); bit 1: B switches (step 3); bit 2: covering infielders can
                      ; make the play: hole grounders, shallow flies behind them (step 4); bit 3: human CTRL runs on his own (autorun); bit 4: lock
WINDOW = 12           ; step 1: the pick switches with no hysteresis while frame counter - contact frame < 12
                      ; (the contact frame and the 11 after it), once per play

; ---- our state, $06E0-$06F7 (initialised by CONTACT) ----
CTRL   = ${ASSIST.CTRL}       ; code of the controlled fielder, 0 = none
HOLD   = ${ASSIST.HOLD}       ; frames since the last switch (caps at 255)
LASTF  = ${ASSIST.LASTF}      ; frame counter at the last UPDATE
PLAY   = ${ASSIST.PLAY}       ; non-zero = a batted-ball play is on (CONTACT sets 1; IDLE counts it up, see the time-out)
TGTU   = ${ASSIST.TGTU}       ; target point (landing point of a fly, else the ball)
TGTH   = ${ASSIST.TGTH}
LASTBS = ${ASSIST.LASTBS}     ; ball state at the last UPDATE
LASTV  = ${ASSIST.LASTV}      ; sign bits of ball dU (bit 7) and dH (bit 6) at the last UPDATE; bit 0: step 4's swap
                      ; latch (a covering infielder has been swapped in this play: no more swaps; CONTACT clears it);
                      ; bit 1: land's last ball never got up to 12 px (its point is its peak; flyline leaves it alone)
MANUAL = ${ASSIST.MANUAL}     ; bit 7: step 1's no-hysteresis window is over; bit 6: the ball went above the catch
                      ; window this play (a fly or pop-up: aim leaves it alone); bits 1-5: padwatch (human side);
                      ; bit 0: step 3, the player chose CTRL with B: no automatic switch while he is a candidate
SCORE  = ${ASSIST.SCORE}      ; 9 scores by code - 5 (255 = not a candidate)
AIRF   = ${ASSIST.AIRF}       ; 1 = TGT holds the landing point of the current flight; 2 = its 255-frame cap was hit
RR     = ${ASSIST.RR}       ; step 2: slot (code - 5) evaluated last by the round robin
PEND   = ${ASSIST.PEND}       ; step 2: 1 = a change came in a frame that ran the landing simulation: re-pick next frame
LANDF  = ${ASSIST.LANDF}       ; step 2: frame counter value when the current flight comes down (valid while AIRF <> 0)
CFRAME = ${ASSIST.LANDF}       ; step 1 (same byte, step 2 does not use it this way): frame counter at contact
; ---- pad cache (spare RAM around the far call's bytes; initialised by CONTACT) ----
PCACHE = ${ASSIST.PCACHE}       ; 5: the pad of each fielder, a nibble per code - 5 (even: low nibble, odd: high),
                      ; stored EOR $F, where pad $F means obey the pad itself (a human side's CTRL), so RAM that
                      ; was never written (0) also means the game's pad. The bank-7 PADSEL stub answers from it
                      ; without a far call once UPDATE has run this frame (LASTF = frame counter)
SEC2   = ${ASSIST.SEC2}       ; step 2, computer side, grounder: the second fielder who chases the ball (0 = none)
PCTRL  = ${ASSIST.PCTRL}       ; bits 0-6: CTRL at the last pads phase; bit 7: a pads phase has run since contact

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
AEU    = $06C7        ; aim's stop list: 2 entries of 3 bytes (U, H lo, H hi), during aim only (DU..BITH)
AEH    = $06C8
AOLD   = $06DB        ; aim: SU before the step (BEST, written by pickat after aim)
ATMP   = $06DD        ; aim: temporary (PK, pads phase only)
ATHR   = $06D0        ; aim: reach for the stop list (W: land is done by then)
AS1    = $06D0        ; s1tgt: CTRL's score to aim's point; $06D1-$06D4: the point (after land and pickat)
CHG    = $06DE        ; 1 = ball state or velocity signs changed this frame
FLAGS  = $06DF        ; bit 0: CTRL was seen as a candidate (pick); bit 7: sign (mul); in the pads phase
                      ; bit 7: the backup point is made this frame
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
NV     = $06D9        ; (MA+1) nibble being stored (pads phase, after all the scoring)
PSLOT  = $06DA        ; (MA+2) pads phase: slot being looked at
PK     = $06DD        ; (P+2) pads phase: PCACHE byte being looked at
S2S    = $06DB        ; (P) pads phase: SEC2 search, best score so far
S2C    = $06DC        ; (P+1) pads phase: its code
PMASK  = $06D4        ; (D+2) pads phase: $0F (even slots: low nibbles) or $F0 (odd slots: high nibbles)
; Step 2 (update2 and what it calls; laid over step 1's bytes where their uses never meet; land runs first):
SVU    = $06C3        ; 3 (SU, SH lo): the walk's U step, 2 x 8 x dU, 1/256 px, signed (dead once the walk ends)
SVH    = $06C6        ; 3 (SH hi, DU): H step, 8 x dH
RS     = $06C9        ; 2 (DH): reach growth per step, 8 x speed, 8.8 px
LU     = $06CB        ; 2 (BITU, BITH): fence limit for RU (whole px)
LH     = $06CD        ; 2 (T): fence limit for RH
FL     = $06CF        ; (T+2) bit 7: check U; bit 6: H rising (check the high side); bit 5: the intercept search is
                      ; on (CTRL on the ground, past his first reach); bit 4: no search (evaly, UPDATE's "just picked"
                      ; call); bit 1: scored under a bound; bit 0: walk stopped at the fence
T0     = $06D0        ; (W) frames before the ball can be caught (0 on the ground)
EVS    = $06D1        ; (W+1) slot scored last in this UPDATE ($FF = none)
RU     = $06D2        ; 3 (D): 2 x (ball U - his U) at the walk's point, 1/256 px, signed
RH     = $06D5        ; 3 (Z): ball H - his H
RAD    = $06D8        ; 2 (MA): his reach + 8 px, 8.8 px
K      = $06DA        ; (MA+2) step number
DS     = $06DB        ; (P) drop of the U step per step from the drag, 32 x DRAG (0 = none)
TA     = $06DC        ; (P+1) temporary (pass: the round robin's next slot)
TB     = $06DD        ; (P+2) temporary
BEST2  = $06C9        ; (RS) pass's results, after the walks: best code,
BESTS2 = $06CA        ; its effective score,
CTRLS  = $06CB        ; CTRL's effective score,
OTH    = $06CC        ; non-zero when someone other than P and C can reach the ball

; =====================================================================================================
; PADSEL: called instead of the chase code's read of the pad, once per chasing fielder per frame.
; In: ($36) = the fielder's record. Out: A = the pad byte this fielder obeys. X/Y are restored by FAR.
; PLAY is cleared here, when a chaser runs while the ball state is below 2 (pitch / dead ball), and by IDLE (ball
; state below 2, fielder pointers not in page 4, or the time-out). CONTACT resets everything for the next play.
padsel:  LDA BST
         CMP #2
         BCS ps_play
         LDA #0                ; between plays / pitch: forget the play, game unchanged
         STA PLAY
         STA CTRL
ps_idle: LDA FRAME             ; no play: every chaser obeys the pad, and the stub answers that for the rest of
         STA LASTF             ; this frame
         LDA #0                ; (pad $F, stored EOR $F)
         LDX #4
ps_fl:   STA PCACHE,X
         DEX
         BPL ps_fl
ps_pad:  LDA PAD
         RTS
ps_play: LDA PLAY
         BEQ ps_idle           ; no batted ball since the last dead ball: game unchanged
         LDA FRAME
         CMP LASTF
         BEQ getpad
         STA LASTF
         JSR update            ; first chaser this frame: target, pick, and every pad (pads phase)
; getpad: A = the pad for the record at ($36) from PCACHE (the bank-7 stub does the same without a far call).
getpad:  LDY #0
         LDA (PTR),Y
         SEC
         SBC #5
         CMP #9
         BCS ps_pad            ; not a fielder code (5..13): leave him to the game
         JSR nibget
         CMP #$0F
         BEQ ps_pad
         RTS
; nibget: A = the pad in PCACHE for slot A (code - 5, 0..8), Z set when 0. Changes Y.
nibget:  LSR A
         TAY
         LDA PCACHE,Y
         BCC ng_lo
         LSR A
         LSR A
         LSR A
         LSR A
ng_lo:   AND #$0F
         EOR #$0F
         RTS

; =====================================================================================================
; IDLE: the main loop, after a frame's work, just before it waits for the NMI (its stub skips this while PLAY = 0).
; Runs UPDATE for the coming frame in the time the game would spend waiting, so that frame's chasers all get their
; pads from the bank-7 fast path. If the NMI comes while the scoring runs (the game is short of time), the pads phase
; is left for later: the cache keeps last frame's pads for one more frame. Either way LASTF = the coming frame's
; counter (the main loop adds 1 after the wait). CONTACT sets LASTF back, so a contact frame still runs UPDATE from
; the first chaser, as before.
NMIWAIT = $02          ; the main loop sets it to 1 and waits for the NMI to clear it
idle:    LDX #17               ; guard: all 9 fielder pointers must point into page 4 (the records); after a game
id_pg:   LDA FPTRS,X           ; end or a mode change they may be stale, and nothing is read through them then
         CMP #$04
         BNE id_off
         DEX
         DEX
         BPL id_pg
         LDA BST
         CMP #2
         BCC id_off
         LDA FRAME             ; time-out: PLAY counts up once every 16 frames and ends the play when it wraps to 0
         AND #15               ; (about 4,080 frames; plays in WATCH games last up to about 1,200). The game-over
         BNE id_on             ; screen keeps the last ball state, so without this IDLE would run there for ever.
         INC PLAY
         BNE id_on
id_off:  LDA #0                ; between plays (as PADSEL), no fielders, or timed out: forget the play
         STA PLAY
         STA CTRL
         RTS
id_on:   JSR upcore
         LDA NMIWAIT
         BEQ id_st             ; the NMI came meanwhile
         JSR pads
id_st:   JSR uprest
         LDX FRAME
         INX
         STX LASTF
         RTS

; bclass: A = 0 (Z set) when the ball is loose: state 3, 4, 5, or 14 (dropped: the error); 1 when it is held or
; thrown (8, 9, 11, 13); 2 for any other state, where the chasers are left to the game's own pad.
bclass:  LDA BST
         CMP #14
         BEQ bc_0
         CMP #3
         BCC bc_2
         CMP #6
         BCC bc_0
         CMP #8
         BEQ bc_1
         CMP #9
         BEQ bc_1
         CMP #11
         BEQ bc_1
         CMP #13
         BEQ bc_1
bc_2:    LDA #2
         RTS
bc_1:    LDA #1
         RTS
bc_0:    LDA #0
         RTS

; grace: carry set when CTRL is a computer side's fielder in a passing state that ends in a chase: the error
; stumble (0x10/0x11, then state 2), or the short animation (6/7) that goes back to state 2/3 kept in +D. He stays
; CTRL and no pick runs meanwhile (a human side switches at once, as before). Uses PTR, X, Y.
grace:   LDA CTRL
         BEQ gr_n
         JSR human
         BEQ gr_n
         LDA CTRL
         SEC
         SBC #5
         ASL A
         TAX
         LDA FPTRS,X
         STA PTR
         LDA FPTRS+1,X
         STA PTR+1
         LDY #1
         LDA (PTR),Y
         AND #$FE
         CMP #$10
         BEQ gr_y
         CMP #6
         BNE gr_n
         LDY #$0D
         LDA (PTR),Y
         AND #$FE
         CMP #2
         BEQ gr_y
gr_n:    CLC
         RTS
gr_y:    SEC
         RTS

; padwatch (human side, when assist-autorun or assist-lock is on), once per UPDATE. MANUAL bit 2: the player has
; pressed a direction since contact (a new press in $012A, so a stick held through contact counts only once it is
; moved or let go and pressed again); bit 1: he has steered the current CTRL (set by a new press, cleared at each
; switch, see swtouch), which ends autorun for that fielder; bits 3-5: lock count, 7 on a frame the pad drives CTRL
; with a direction (touched, or autorun off), then down by 1 a frame. PAD and NEWP hold the frame just run.
NEWP   = $012A        ; the fielding side's new presses this frame
padwatch: LDA FEATURES
         AND #$18
         BEQ pw_r
         JSR human
         BNE pw_r
         LDA NEWP
         AND #$0F
         BEQ pw_1
         LDA MANUAL            ; a new press: steered since contact, and touched the current CTRL
         ORA #6
         STA MANUAL
pw_1:    LDA PAD
         AND #$0F
         BEQ pw_dn
         LDA MANUAL
         AND #2
         BNE pw_lk             ; touched: the pad drives him
         LDA FEATURES
         AND #8
         BNE pw_dn             ; autorun drives him (a stick held through contact)
pw_lk:   LDA MANUAL
         ORA #$38
         STA MANUAL
         RTS
pw_dn:   LDA MANUAL
         AND #$38
         BEQ pw_r
         LDA MANUAL
         SEC
         SBC #8
         STA MANUAL
pw_r:    RTS

; swtouch: at a switch of a human side's CTRL, MANUAL bit 1 = he is being steered already: a direction is held now
; by a player who has pressed one since contact (bit 2). A stick let go at the switch leaves the new CTRL to autorun.
swtouch: LDA MANUAL
         AND #$FD
         STA MANUAL
         LSR A                 ; chosen with B (MANUAL bit 0; any other switch clears it first): he is the player's,
         BCS st_t              ; he follows the pad at once
         AND #2                ; (bit 2, shifted)
         BEQ st_b
         LDA PAD
         AND #$0F
         BNE st_t
st_b:    LDA FEATURES          ; a switch while B is held (an early B, which does not set bit 0; the pads phase can
         AND #2                ; come a frame after the press): touched too
         BEQ st_r
         LDA PAD
         AND #$40
         BNE st_t
         RTS
st_t:    LDA MANUAL
         ORA #2
         STA MANUAL
st_r:    RTS

; arun: A <> 0 (Z clear) when a human side's CTRL runs on his own: assist-autorun on and not touched (bit 1).
arun:    LDA MANUAL
         AND #2
         BNE ar_no
         LDA FEATURES
         AND #8
         RTS
ar_no:   LDA #0
         RTS

; locked: A <> 0 (Z clear) while assist-lock holds a human side's control: lock count (MANUAL bits 3-5) not 0.
locked:  LDA FEATURES
         AND #$10
         BEQ lk_r
         LDA MANUAL
         AND #$38
lk_r:    RTS

; s1tgt (step 1, end of UPDATE): on the ground, steer CTRL at aim's point (where the ball's line reaches the
; infielders' depth, or the fielder it meets first) when that is nearer to him than the ball, else at the ball: TGT.
s1tgt:   LDA AIRF
         BNE s1t_r
         LDA CTRL
         BEQ s1t_r
         LDX #3                ; aim's point is TGT (not carried): nothing to do
s1t_eq:   LDA SU,X
         CMP TGTU,X
         BNE s1t_go
         DEX
         BPL s1t_eq
s1t_r:    RTS
s1t_go:   LDA CTRL
         STA CUR
         SEC
         SBC #5
         ASL A
         TAX
         LDA FPTRS,X
         STA PTR
         LDA FPTRS+1,X
         STA PTR+1
         JSR score1
         STA AS1
         LDX #3
s1t_sv:   LDA SU,X              ; aim's point aside; SU/SH = the ball (TGT)
         STA AS1+1,X
         LDA TGTU,X
         STA SU,X
         DEX
         BPL s1t_sv
         JSR score1
         CMP AS1
         BCC s1t_r
         BEQ s1t_r              ; the ball is as near: keep it
         LDX #3
s1t_cp:   LDA AS1+1,X
         STA TGTU,X
         DEX
         BPL s1t_cp
         RTS

; ctrlhas: clears MANUAL bit 0 (the B choice); carry set when CTRL is taking the ball (his state 4/5): he keeps
; control (else he stops being a candidate on the pickup frame and control went to someone else for a frame or two).
ctrlhas: LDA MANUAL
         AND #$FE
         STA MANUAL
         LDA CTRL
         BEQ ch_no
         SEC
         SBC #5
         ASL A
         TAY
         LDA FPTRS,Y
         STA PTR
         LDA FPTRS+1,Y
         STA PTR+1
         LDY #1
         LDA (PTR),Y
         AND #$FE
         CMP #4
         BEQ ch_yes
ch_no:   CLC
         RTS
ch_yes:  SEC
         RTS

; bpress (step 3, FEATURES bit 1, human side): a new B press ($012A bit 6, once per UPDATE) moves CTRL to the
; candidate with the next score after his (wrapping to the best; the best first when he is not the best), MANUAL
; bit 0 set. The order is step 1's score
; (score1, with the position bias) to the ball, or to the landing point in the air, for both steps: step 2's SCORE
; holds bounded walks ($FD) and is left alone. With step 2 the new CTRL's intercept point is worked out at once.
; Runs after target/target2 (T0 and DS kept); uses SU/SH and $06D2-$06D8.
BS0    = $06D2        ; CTRL's score (255: none)
BN     = $06D3        ; next after him: code, score
BNS    = $06D4
BM     = $06D5        ; best other: code, score
BMS    = $06D6
BT     = $06D7        ; score being looked at
BK     = $06D8        ; slot being looked at
bpress:  LDA FEATURES
         AND #2
         BEQ bp_r
         LDA NEWP
         AND #$40
         BEQ bp_r
         JSR human
         BNE bp_r
         LDA CTRL              ; nobody picked yet (the contact frame): ignored
         BNE bp_go
bp_r:    RTS
bp_go:   LDA LASTV             ; a B press is the player's choice: step 4's swap latch does not hold it back while
         PHA                   ; it looks (a swap it makes sets the latch again; else it is put back as it was)
         AND #$FE
         STA LASTV
         LDX #3                ; the point: the landing point in the air, else aim's point from the ball (where
         LDA AIRF              ; the line reaches the infielders' depth or the fielder it meets first), as step 1 picks
         BEQ bp_b
bp_t:    LDA TGTU,X
         STA SU,X
         DEX
         BPL bp_t
         BMI bp_s
bp_b:    LDA BU,X
         STA SU,X
         DEX
         BPL bp_b
         LDA T0                ; (aim's scratch shares T0 and DS, which step 2 still needs this frame)
         PHA
         LDA DS
         PHA
         JSR aim_su
         PLA
         STA DS
         PLA
         STA T0
bp_s:    LDA #$FF
         STA BS0
         LDA #0
         STA BN
         STA BM
         LDA CTRL
         BEQ bp_l0
         SEC
         SBC #5
         TAX
         JSR iscand
         BNE bp_l0
         LDA CTRL
         STA CUR
         JSR score1
         STA BS0
bp_l0:   LDX #0
bp_lp:   STX BK
         TXA
         CLC
         ADC #5
         CMP CTRL
         BEQ bp_nx
         JSR iscand
         BNE bp_nx
         TXA
         CLC
         ADC #5
         STA CUR
         JSR score1
         STA BT
         LDX BM                ; best other (ties: the earlier slot)
         BEQ bp_m
         CMP BMS
         BCS bp_m1
bp_m:    STA BMS
         LDA CUR
         STA BM
bp_m1:   LDA BT                ; after CTRL in the order (score, then code)?
         CMP BS0
         BCC bp_nx
         BNE bp_g
         LDA CUR
         CMP CTRL
         BCC bp_nx
bp_g:    LDX BN
         BEQ bp_n
         LDA BT
         CMP BNS
         BCS bp_nx
bp_n:    LDA BT
         STA BNS
         LDA CUR
         STA BN
bp_nx:   LDX BK
         INX
         CPX #9
         BNE bp_lp
         LDA BM                ; the first B of the early phase (step 1's window open, or step 2's contact re-pick
         BEQ bp_n0             ; pending) from a CTRL that is not the best (the provisional pick at contact): the
         JSR bp_ear            ; best first. Later presses go next after CTRL, so repeated B reaches everyone.
         BCC bp_n0
         LDA BS0
         CMP BMS
         BEQ bp_n0
         BCC bp_n0
         LDA BM
         BNE bp_set
bp_n0:   LDA BN                ; else the next after him, wrapping round to the best
         BNE bp_set
         LDA BM
         BNE bp_set
         PLA                   ; nobody else: the latch as it was
         AND #1
         ORA LASTV
         STA LASTV
         RTS
bp_set:  JSR setctrl
         PLA                   ; the latch as it was, or set by a swap
         AND #1
         ORA LASTV
         STA LASTV
         LDA FEATURES          ; HOLD restarts, except while step 2's re-pick is pending (it is counting there)
         LSR A
         BCC bp_h0
         LDA PEND
         AND #$0F
         BNE bp_h1
bp_h0:   LDA #0
         STA HOLD
bp_h1:   LDA MANUAL            ; every B locks (the owner prefers player control), and ends the early phase:
         ORA #$81              ; step 1's window closes, step 2's contact re-pick loses its free switch
         STA MANUAL
         LDA FEATURES
         LSR A
         BCC bp_2
         LDA PEND
         AND #$DF
         STA PEND
bp_2:    LDA FEATURES          ; step 2 on the ground: his intercept point now (a real step-2 score for him too)
         LSR A
         BCC bp_x
         LDA AIRF
         BNE bp_x
         LDA CTRL
         SEC
         SBC #5
         TAX
         LDA #$FF
         JSR eval
         JMP settgt
bp_x:    RTS
bp_ear:  LDA FEATURES          ; carry set: the early phase (see bp_set)
         LSR A
         BCS bp_e2
         BIT MANUAL
         BMI bp_e0
         SEC
         LDA FRAME
         SBC CFRAME
         CMP #WINDOW           ; carry clear inside the window
         ROL A                 ; (carry out of here: flip it)
         EOR #1
         LSR A
         RTS
bp_e2:   LDA PEND
         AND #$20
         CMP #$20              ; carry set when bit 5 is set
         RTS
bp_e0:   CLC
         RTS

; =====================================================================================================
; STEP 4 (FEATURES bit 2): infielders the game sent to cover a base can make the play: grounders in the hole (owner
; report: the SS covering third on a ball in the SS-3B hole, the 2B covering first on one in the 1B-2B hole) and
; shallow flies behind them. iscand also takes a covering 1B, 2B, 3B or SS (state 8-F, +E clear) while the ball is
; on the ground or in the air with a landing point (AIRF 0/1), not on special plays, when his partner chases (state
; 2/3, +E clear): the other infielder of the pair for his base (pa/pb: 1B-2B at first, 2B-SS at second, 3B-SS at
; third). On a fly he counts only if he catches it (aircov; the outfield-fly rule, ofpen, still puts an outfielder
; who catches it first). Scores, margins and B are as for any candidate. When he becomes CTRL (setctrl), the swap:
; he starts chasing (state 2) and his partner takes his base's "start covering" state (8/A/C/E), as the job
; hand-out at contact does (+C = 0), so the base is never left open. One swap a play (LASTV bit 0), so the two never
; trade back and forth.
SPBA   = $BA
SPBB   = $BB
SP11A  = $011A
; pa/pb: the two infielders who may trade a base (first, second, third, home): 1B-2B at first, 2B-SS at second,
; 3B-SS at third; none at home.
pa:      .byte 7, 8, 9, 0
pb:      .byte 8, 10, 10, 0
; ofpen: a fly that comes down in the outfield (opchk) belongs to the outfielders (owner), but a catch comes before
; a ball taken on the roll (owner report: shallow flies behind short went to an outfielder who could only field the
; bounce, while the SS could have caught it). Step 2 score A of slot X (K = the step he first reaches it at; step 0
; is the landing point, so K = 0 is a catch):
;   outfielder, K = 0: A          infielder (P..SS), K = 0: A + $40
;   outfielder, K > 0: A + $60    infielder, K > 0: A + $80      (the last two capped at $AF)
; Step-0 scores are under $10, step-1 and later ones at least $10 - bias, so an outfielder who catches it comes first,
; then an infielder who catches it, then an outfielder on the roll, then an infielder on the roll (who needs a 4
; steps (32 frames) earlier reach to beat the outfielder there). Anyone who reaches it still beats anyone who cannot
; ($B0 and up). ofpenc: pickat's distance scores (X = code), + $80 for P..SS, capped at $FE (step 1's pick at
; contact: an outfielder who is merely far still beats him). Changes Y.
OFR    = 62
ofpen:   JSR opchk
         BCC op_r
         LDY K
         BEQ op_k0
         CPX #6                ; on the roll
         BCS op_of
         ADC #$80              ; (carry clear: infielder) + $80
         BCS op_c
         BCC op_cap
op_of:   ADC #$5F              ; (carry set: outfielder) + $60
         BCS op_c
op_cap:  CMP #$B0
         BCC op_r
op_c:    LDA #$AF
op_r:    RTS
op_k0:   CPX #6                ; a catch: an outfielder keeps his score
         BCS op_r
         ADC #$40              ; (carry clear) an infielder + $40
         RTS
ofpenc:  CPX #11
         BCS op_r
         JSR opchk
         BCC op_r
         ADC #$7F
         BCC op_r
         LDA #$FE
         RTS
; opchk: carry set when the ball is in the air (AIRF 1) and its landing point is in the outfield. In half pixels,
; a = |U - 99| / 2 and b = |H - 384| / 4 (home plate at (99, 384); a U pixel is about two H pixels):
; max + min / 4 >= OFR. Straight out that is U >= 224 (second base is at U 200); down the lines the outfield starts
; a little nearer. Assumes U < 512 and H < 1024 (the field). Keeps A and X; uses T, T+1.
opchk:   LDY AIRF              ; (1 only: a capped flight's point, AIRF 2, is not where it comes down)
         CPY #1
         BNE oc_n
         PHA
         LDA TGTH+1            ; b
         LSR A
         STA T+1
         LDA TGTH
         ROR A
         LSR T+1
         ROR A
         SBC #96               ; (the carry, the abs below and min / 4 are each a pixel or so out: no matter)
         BCS oc_1
         EOR #$FF
oc_1:    STA T
         LDA TGTU+1            ; a
         LSR A
         LDA TGTU
         ROR A
         SBC #49
         BCS oc_2
         EOR #$FF
oc_2:    CMP T
         BCS oc_3
         LDY T                 ; b is the larger: swap
         STA T
         TYA
oc_3:    LSR T                 ; max + min / 4
         LSR T
         ADC T
         BCS oc_y
         CMP #OFR
oc_y:    PLA
         RTS
oc_n:    CLC
         RTS
; aircov: carry set when slot X's step-K score must not count: the ball is in the air (on a fly or pop-up play,
; MANUAL bit 6; else with more than 15 frames to go), he does not catch it (K > 0: only on the roll) and he is still covering a base (step 4's candidate, not swapped
; in yet). The game's cover run often takes such a fly on the way to the base (the reviewer's sweep: 2B covering
; first, SS covering second, 3B covering third); steered to the roll instead he came late. Grounders' first hops
; (under 16 frames to go) are left alone. Keeps X; uses PTR (his record).
aircov:  LDA AIRF
         BEQ acv_n
         LDA K
         BEQ acv_n
         BIT MANUAL            ; a fly or pop-up this play (bit 6): always
         BVS acv_c
         LDA LANDF
         SEC
         SBC FRAME
         CMP #16
         BCC acv_r
acv_c:   LDY #1
         LDA (PTR),Y
         CMP #8                ; carry set: covering (8-F; the stumble, $10/11, is not a candidate)
acv_r:   RTS
acv_n:   CLC
         RTS
; ifhold: carry set when an infielder CTRL (P..SS) keeps the play rather than handing it to an outfielder: the ball is
; on the ground, CTRL is still a candidate (FLAGS bit 0), the new pick is an outfielder, the ball has not reached his
; depth (his U), it is near him (max + min / 2 of 2 x dU and |dH| under 64 H) and its line passes within 22 H of him
; at his depth; then TGT is set (below). Owner report: control went to the outfielder early on ground balls; in the
; saved states (wg11, wg15, wg17, c16) the switch came 6-19 U short of his depth with the ball's line 15-19 H to his
; side, and he fielded it anyway (step 2's reach is a few px pessimistic there: the pickup box). Once the ball is
; level with him or past, the switch goes ahead. Changes A, X, Y, PTR, T and flyline's bytes (SU, SH, DU..BITH, W,
; D, D+1; BEST2, BESTS2, CTRLS, OTH, T0 and EVS among them: the caller is done with those when it calls).
ih_n:    CLC
         RTS
ifhold:  LDA AIRF
         BNE ih_n
         LDA FLAGS
         LSR A
         BCC ih_n
         LDA BEST2
         CMP #11
         BCC ih_n
         LDA CTRL
         CMP #5
         BCC ih_n
         CMP #11
         BCS ih_n
         JSR apptr
         LDY #2                ; his U - ball U: above 0 while the ball is short of his depth
         SEC
         LDA (PTR),Y
         SBC BU
         STA T
         INY
         LDA (PTR),Y
         SBC BU+1
         BNE ih_n              ; level or past (negative), or far
         LDA T
         BEQ ih_n
         ASL A
         BCS ih_n
         STA T                 ; T = 2 x dU
         INY
         SEC
         LDA BH
         SBC (PTR),Y
         STA T+1
         INY
         LDA BH+1
         SBC (PTR),Y
         BEQ ih_p
         CMP #$FF
         BNE ih_n
         LDA #0                ; |dH|
         SEC
         SBC T+1
         BEQ ih_n
         STA T+1
ih_p:    LDA T
         CMP T+1
         BCS ih_m
         LDY T+1               ; max in T, min in T+1
         STA T+1
         STY T
ih_m:    LDA T+1
         LSR A
         CLC
         ADC T
         BCS ih_n
         CMP #64
         BCC ih_h
         CLC
         RTS
ih_x:    SEC
         RTS
; Held: TGT = where the ball's line reaches his depth + 6 (steerc takes the 6 off: he runs straight across to the
; line, not forward along with it), walked from the ball by flyline's walk (2-frame steps, 8.8; the height is set
; out of its way: 100 px, dZ 0), so at most 48 frames ahead; past that, the last point. (His own walk found no reach,
; so its point is no help; the game's own chase, which he would get after a switch, runs there too.) The first try
; stepped 4 frames at a time in whole px and set U = his own: he stopped 4-6 H off the line, going forward as well,
; and wg1 went past the 2B to RF. Uses flyline's bytes (DU..BITH, T, W, D: BEST2 and the rest are done with here).
ih_h:    LDA VU+1
         BMI ih_x              ; (coming in: TGT as it is)
         LDY #2                ; FLIM = his U + 6
         CLC
         LDA (PTR),Y
         ADC #6
         STA FLIM
         INY
         LDA (PTR),Y
         ADC #0
         STA FLIM+1
         LDA BU
         STA SU
         LDA BU+1
         STA SU+1
         LDA BH
         STA SH
         LDA BH+1
         STA SH+1
         LDA BUF
         STA FUF
         LDA BHF
         STA FHF
         LDA VU
         ASL A
         STA F2U
         LDA VU+1
         ROL A
         STA F2U+1
         LDA VH
         ASL A
         STA F2H
         LDA VH+1
         ROL A
         STA F2H+1
         LDA #0
         STA FW
         STA FW+1
         STA FZ
         LDA #100
         STA FZ+1
         LDA #24
         STA FK
         JSR fl_lp
         LDY #4                ; |line's H at his depth - his H| over 22: the ball passes wide of him, no hold
         SEC                   ; (the reviewer: holding by distance alone kept a straight grounder 40-55 H wide)
         LDA SH
         SBC (PTR),Y
         TAX
         INY
         LDA SH+1
         SBC (PTR),Y
         BEQ ih_w
         CMP #$FF
         BNE ih_no
         TXA
         EOR #$FF
         TAX
         INX
         BEQ ih_no
ih_w:    CPX #23
         BCS ih_no
         LDA SU
         STA TGTU
         LDA SU+1
         STA TGTU+1
         LDA SH
         STA TGTH
         LDA SH+1
         STA TGTH+1
ih_s:    SEC
         RTS
ih_no:   CLC
         RTS
; setctrl: CTRL = A, with the swap above when he is covering. Changes A, X, Y, PTR. Not gated on FEATURES bit 2:
; every caller hands it a candidate (iscand, or pickat / scan / bpress, which use it), and iscand takes a covering
; fielder only with bit 2 on, so with it off the new CTRL is always a chaser (state 2/3) and nothing is swapped.
setctrl: STA CTRL
         CMP #5
         BCC sc_r
         JSR apptr
         LDY #1
         LDA (PTR),Y
         CMP #8
         BCC sc_r              ; a chaser: nothing to swap
         TAY
         LDA LASTV             ; the swap latch: one swap a play
         ORA #1
         STA LASTV
         TYA
         AND #$FE
         PHA
         LSR A                 ; his partner (as iscand found him): the other one of the pair for that base
         AND #3
         TAY
         LDX pa,Y
         CPX CTRL
         BNE sw_1
         LDX pb,Y
sw_1:    LDA #2
         JSR cvset
         TXA
         JSR apptr
         PLA
; cvset: +1 = A, +C = 0 for the record at PTR.
cvset:   LDY #1
         STA (PTR),Y
         LDY #$0C
         LDA #0
         STA (PTR),Y
sc_r:    RTS
; apptr: PTR = the record of code A. Changes A, Y.
apptr:   SEC
         SBC #5
         ASL A
         TAY
         LDA FPTRS,Y
         STA PTR
         LDA FPTRS+1,Y
         STA PTR+1
         RTS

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
backup:  LDA FLAGS             ; behind the controlled outfielder: the point is made once a frame, when the
         BMI bk_have           ; first outfielder needs it (FLAGS bit 7, cleared by the pads phase)
         LDA PTR
         PHA
         LDA PTR+1
         PHA
         JSR bkpoint
         PLA
         STA PTR+1
         PLA
         STA PTR
         LDA #$80
         STA FLAGS
bk_have: LDA BKU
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

; flyline: CTRL's point on a fly. A fly's point (AIRF 1, LASTV bit 1 clear) is where it comes down through 12 px,
; and the ball can be caught all the way from there down to the ground; on a liner that is a long way (owner report:
; the outfielder charged in and the ball ended up behind him: a liner that peaked at 14 px came down through 12 px
; at U 260, 80 U in front of where it came to the ground, and the LF ran in toward it, across the ball's line, while
; it passed him at catch height). So a CTRL deeper than the point (his U + 6 above it) goes to the ball's line at his
; own depth + 6 (steerc takes the 6 off: the ball then meets him in the middle of the game's catch box), or to where
; it comes to the ground if he is deeper still; he no longer runs in toward the shallow end of the line. In: SU/SH
; = TGT, ($36) = CTRL's record. Walks from the point in 2-frame steps: height from 11.5 px with dZ there = dZ now -
; 4 x frames left (LANDF - frame counter); U and H by 2 x dU and 2 x dH (no drag: on a liner's way down it takes off
; at most about 0.2 px a frame of dU). At most 24 steps (48 frames). Uses DU, DH, BITU, BITH, T, W, D, D+1.
FLIM   = $06C7        ; (DU) 2: his U + 6
FZ     = $06C9        ; (DH) 2: height, 8.8 px
FUF    = $06CB        ; (BITU) U fraction
FHF    = $06CC        ; (BITH) H fraction
FW     = $06D0        ; (W) 2: dZ
F2U    = $06CD        ; (T) 2: 2 x dU, 8.8
FK     = $06CF        ; (T+2) steps left
F2H    = $06D2        ; (D) 2: 2 x dH, 8.8 signed
fl_x:    RTS
flyline: LDA FEATURES          ; step 2 only (LANDF is step 1's CFRAME otherwise)
         LSR A
         BCC fl_x
         LDA AIRF
         CMP #1
         BNE fl_x
         LDA LASTV
         AND #2
         BNE fl_x
         LDA VU+1
         BMI fl_x              ; coming back in
         LDA LANDF
         SEC
         SBC FRAME
         BEQ fl_x
         BMI fl_x              ; already through 12 px: TGT is not this point any more
         STA FW                ; FW = dZ - 4 x frames left
         LDA #0
         STA FW+1
         ASL FW
         ROL FW+1
         ASL FW
         ROL FW+1
         SEC
         LDA VZ
         SBC FW
         STA FW
         LDA VZ+1
         SBC FW+1
         STA FW+1
         LDY #2                ; FLIM = his U + 6
         CLC
         LDA (PTR),Y
         ADC #6
         STA FLIM
         INY
         LDA (PTR),Y
         ADC #0
         STA FLIM+1
         LDA SU                ; not deeper than the point: TGT as before
         CMP FLIM
         LDA SU+1
         SBC FLIM+1
         BCS fl_x
         LDA VU
         ASL A
         STA F2U
         LDA VU+1
         ROL A
         STA F2U+1
         LDA VH
         ASL A
         STA F2H
         LDA VH+1
         ROL A
         STA F2H+1
         LDA #$80
         STA FUF
         STA FHF
         STA FZ
         LDA #11
         STA FZ+1
         LDA #24
         STA FK
         JMP fl_lp             ; (the walk is in the second code segment)

; (ld_hi and ld_down are the landing simulation's, in the first segment for room.)
; ld_down: carry set when W < 0 and Z < 12 px (the ball is coming down inside the catch height).
; ld_hi: LTH = 12 once Z is 12 px or more. Changes A.
ld_hi:   LDA Z+2
         BMI ld_hr
         BNE ld_h12
         LDA Z+1
         CMP #12
         BCC ld_hr
ld_h12:  LDA #12
         STA LTH
ld_hr:   RTS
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

; steerc: STEER toward a point 6 U below (SU, SH), for a fielder sent to the ball itself. The game picks a ball up
; only when it is 1-12 U above the fielder (ball U - fielder U), within -5..+6 H and under 12 high, so a fielder
; steered onto the ball's own point can stop 1-2 U above a ball at rest and never take it; 6 below is the middle of
; that box (the dead zone keeps him 4-8 below). It also turns a fielder at the fence below the ball diagonally
; (down and across) instead of straight across into the fence, which the game does not let him move through.
steerc:  SEC
         LDA SU
         SBC #6
         STA SU
         BCS sc_1
         DEC SU+1
sc_1:    JMP steer

; STEER: the pad that takes the record at ($36) toward (SU, SH). Out: A = pad bits.
;   Both |2 dU| and |dH| <= 4 (|dH| <= 2 for CTRL while a fly is in the air): 0 (there). Else if the larger is
;   more than 2.5 x the smaller: that axis's bit only; else both bits (diagonal).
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
         LDA AIRF              ; CTRL, on a fly (MANUAL bit 6) still in the air: |dH| <= 2 (owner report: a 2B
         BEQ st_g5             ; camped under a fly 4 H to one side, the ball drifting on as it dropped, and it
         BIT MANUAL            ; came down beside / behind him; the game's box is -5..+6 H). Grounders and their
         BVC st_g5             ; hops, the roll after a drop, and everyone else (SEC2, backing up) keep 4.
         LDY #0
         LDA (PTR),Y
         CMP CTRL
         BNE st_g5
         LDA DH
         CMP #3
         BCS st_go
         BCC st_0
st_g5:   LDA DH
         CMP #5
         BCS st_go
st_0:    LDA #0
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
update:  JSR upcore
         JSR pads
uprest:  LDA SAVPTR
         STA PTR
         LDA SAVPTR+1
         STA PTR+1
         RTS
; upcore: UPDATE without the pads phase: target, scores, CTRL.
upcore:  LDA PTR               ; the walk below borrows the game's record pointer; UPDATE / IDLE put it back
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
         EOR LASTV             ; (bits 7 and 6 only: bit 0 is the swap latch)
         AND #$C0
         BNE up_chg
         LDA BST
         CMP LASTBS
         BEQ up_same
up_chg:  INX
up_same: STX CHG
         LDA LASTV
         AND #$3F              ; (bit 0: the swap latch; bit 1: land's point is on the ground, see flyline)
         ORA T
         STA LASTV
         LDA BST
         STA LASTBS
         JSR bclass            ; a loose ball only
         BEQ up_gr
up_o:    JMP up_off
up_gr:   JSR grace
         BCC up_on
         JMP up_done           ; CTRL stumbling or in a short animation: he stays CTRL, no pick this frame
up_on:   JSR padwatch
         LDA FEATURES
         LSR A
         BCC up_s1
         JMP update2           ; step 2: intercept pick
up_s1:   JSR target
         JSR bpress
         JSR aim
         JSR pickat
         INC HOLD              ; hysteresis
         BNE up_h1
         DEC HOLD
up_h1:   BIT MANUAL
         BMI up_hy             ; window over for this play
         SEC
         LDA FRAME
         SBC CFRAME
         CMP #WINDOW
         BCC up_sw             ; the first frames after contact: no hysteresis
         LDA MANUAL            ; closed for good (the 8-bit difference would come round again 256 frames on)
         ORA #$80
         STA MANUAL
up_hy:   LDA FLAGS
         AND #1
         BEQ up_sw             ; CTRL is 0 or no longer a candidate
         LDA CHG
         BNE up_mg             ; ball state or direction changed: no HOLD wait, but the margin still applies
         LDA HOLD
         CMP #20
         BCC s1_end
up_mg:   JSR human
         BEQ up_mh
         LDA #12               ; computer side margin
         BNE up_mm
up_mh:   JSR locked
         BEQ up_m20
         LDA #60               ; human side margin while the player steers (assist-lock): 3 x 20
         BNE up_mm
up_m20:  LDA #20               ; human side margin
up_mm:   CLC
         ADC BESTS
         BCS s1_end
         LDX CTRL
         CMP SCORE-5,X
         BCS s1_end           ; best + margin >= score(CTRL): keep him
up_sw:   LDA MANUAL            ; chosen with B: kept while he is a candidate
         LSR A
         BCC up_s0
         LDA FLAGS
         LSR A
         BCS s1_end
up_s0:   JSR ctrlhas           ; any switch ends the B choice; CTRL taking the ball keeps control (no 1-2 frame blip)
         BCS s1_end
         LDA BEST
         JSR setctrl
         LDA #0
         STA HOLD
s1_end:  JMP s1tgt
up_off:  LDA #0                ; ball held, thrown, ...: nobody is controlled
         STA CTRL
up_done: RTS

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
tgball:  LDA BU                ; TGT = the ball
         STA TGTU
         LDA BU+1
         STA TGTU+1
         LDA BH
         STA TGTH
         LDA BH+1
         STA TGTH+1
tg_ret:  RTS

; =====================================================================================================
; aim: SU/SH = the point the pick is made against: TGT (the ball, or its landing point in the air), carried on along
; the ball's line while that is short of the infielders' depth (U 180) and dU > 0, for a grounder or a hop that stays
; low: not once the ball has been above the catch window (12 px) this play, nor while it rises at dZ >= 0.61 px a
; frame (it would go above it: peak = 32 dZ^2 with the game's gravity of 1/64 px a frame per frame). So a pop-up
; goes to the fielder nearest where it comes down. 8-frame steps of the ball's velocity, at most 16 (fractions of
; 8 x dU / dH dropped, so below 1/8 px a frame dU adds nothing; H still moves by its own steps). This only picks;
; the computer's CTRL still steers to TGT. Uses T, T+1, T+2.
aim:     LDA TGTU
         STA SU
         LDA TGTU+1
         STA SU+1
         LDA TGTH
         STA SH
         LDA TGTH+1
         STA SH+1
aim_su:  LDA BZH               ; (bpress enters here with SU/SH set) above the catch window now: mark the play as a fly
         BNE am_hi
         LDA BZ
         CMP #12
         BCC am_lo
am_hi:   LDA MANUAL
         ORA #$40
         STA MANUAL
am_lo:   BIT MANUAL
         BVS am_q               ; a fly or pop-up this play
         LDA VZ+1
         BMI am_dn
         BNE am_q              ; rising at 1 px a frame or more
         LDA VZ
         CMP #$9D
         BCS am_q              ; rising at 0.61 or more: it will go above the catch window
am_dn:   LDA VU+1
         BMI am_q
         STA T                 ; T = 8 x dU, T+1 = 8 x dH, whole px: the high bytes after 3 left shifts (signed for
         LDA VH+1              ; dH; real speeds are far below the 32 px a frame that would overflow)
         STA T+1
         LDA VH
         STA T+2
         LDA VU
         LDX #3
am_x8:   ASL A
         ROL T
         ASL T+2
         ROL T+1
         DEX
         BNE am_x8
         LDA #5                ; the fielders the ball may meet first: P, and 1B or 3B on its side (dH sign)
         LDX #0
         JSR aent
         LDA #7
         LDY T+1
         BPL am_e2
         LDA #9
am_e2:   LDX #3
         JSR aent
         LDA #16
         STA T+2
         BNE am_lp
am_q:    RTS
am_lp:   LDA SU+1
         BNE am_q
         LDA SU
         CMP #180
         BCS am_q
         STA AOLD
         ADC T                 ; (carry clear)
         STA SU
         BCC am_h
         INC SU+1
am_h:    LDA T+1
         BMI am_hn
         CLC
         ADC SH
         STA SH
         BCC am_nx
         INC SH+1
         BCS am_nx
am_hn:   CLC
         ADC SH
         STA SH
         BCS am_nx
         LDA SH+1
         BEQ am_h0             ; below 0: stop at 0
         DEC SH+1
         BCC am_nx
am_h0:   STA SH
         BEQ am_r
am_nx:   LDX #0                ; a candidate the line has just reached: stop at his U (aim returns from across)
         JSR across
         LDX #3
         JSR across
         DEC T+2
         BNE am_lp
am_r:    RTS
; aent: entry X (0 or 3) of aim's stop list = fielder code A: his U (0 = none) and H, if he is a candidate (state 2/3)
; with U < 256 and U above the ball's. Uses PTR (pickat sets it again).
aent:    STX AOLD
         SEC
         SBC #5
         ASL A
         TAY
         LDA FPTRS,Y
         STA PTR
         LDA FPTRS+1,Y
         STA PTR+1
         LDX AOLD
         LDA #0
         STA AEU,X
         LDY #1
         LDA (PTR),Y
         AND #$FE
         CMP #2
         BNE ae_r
         LDY #3
         LDA (PTR),Y
         BNE ae_r
         DEY
         LDA (PTR),Y
         CMP SU
         BCC ae_r
         BEQ ae_r
         STA AEU,X
         LDY #4
         LDA (PTR),Y
         STA AEH,X
         INY
         LDA (PTR),Y
         STA AEH+1,X
ae_r:    RTS
; across: entry X of the stop list. If this step took the line from below his U (AOLD) to it or past it, with the line
; within his reach (6 H + 4 H per step before this one: 0.5 H a frame), SU/SH = his U and the line's H here, and aim returns (two return addresses dropped).
across:  LDA AEU,X
         BEQ ac_r
         CMP AOLD
         BCC ac_r
         BEQ ac_r
         LDY SU+1
         BNE ac_h
         CMP SU
         BEQ ac_h
         BCS ac_r              ; not reached yet
ac_h:    LDA T+2               ; reach: the pickup box (6 H) + 4 H per whole 8-frame step before this one (k = 17 - T+2)
         ASL A
         ASL A
         STA ATMP
         LDA #70
         SEC
         SBC ATMP
         STA ATHR
         SEC
         LDA SH
         SBC AEH,X
         STA ATMP
         LDA SH+1
         SBC AEH+1,X
         BEQ ac_p
         CMP #$FF
         BNE ac_r
         LDA #0                ; the line is left of him: the distance is -diff
         SEC
         SBC ATMP
         STA ATMP
ac_p:    LDA ATMP
         CMP ATHR
         BEQ ac_hit
         BCS ac_r
ac_hit:  LDA AEU,X
         STA SU
         LDA #0
         STA SU+1
         PLA
         PLA
ac_r:    RTS

; pickat: score every candidate (chasers, state 2 or 3, code 5..13; with step 4 also covering infielders, see iscand)
; against SU/SH (from aim). Out: BEST / BESTS (BEST = 0 if
; none), SCORE[code - 5] (255 for non-candidates), FLAGS bit 0 = CTRL is a candidate. Leaves ($36) on the last fielder.
pickat:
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
         AND #$FE
         CMP #2
         BEQ pk_cand
         CMP #8
         BCC pk_next
         JSR iscand            ; step 4: a covering infielder may be a candidate
         BNE pk_next
pk_cand: JSR score1
         LDX CUR
         JSR ofpenc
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

; =====================================================================================================
; pads phase, at the end of every UPDATE: brings PCACHE up to date for this frame.
;   CTRL: a human side's gets $F (the pad) when he becomes CTRL; a computer side's is steered at TGT then and every
;   second frame. One who stops being CTRL gets his own pad at once. The other chasers (AUTO; state 3, or 2 =
;   starting): all of them on the first phase after contact; then a moving one (pad <> 0) every 4 frames (slot & 3 =
;   frame counter & 3), and a standing one every 16 frames (slot = frame counter & 15); the three outfielders also
;   on every switch of CTRL. Fielders run at about half a
;   px a frame, so a pad up to 3 frames old overshoots by under 2 px, inside STEER's dead zone (2 px in U, 4 in H):
;   nobody dances around his spot. Changes PTR (UPDATE restores it).
pads:    JSR bclass
         CMP #2
         BNE pd_go
         LDA #0                ; a ball state we do not know: every chaser gets the game's own pad (stored EOR $F)
         LDX #4
pd_gp:   STA PCACHE,X
         DEX
         BPL pd_gp
         RTS
pd_go:   LDA #0
         STA FLAGS             ; no backup point yet this frame
         LDA PCTRL
         AND #$7F
         CMP CTRL
         BEQ pd_c
         TAX                   ; a switch:
         LDA PCTRL
         AND #$80
         ORA CTRL
         STA PCTRL
         TXA
         BEQ pd_new
         SEC
         SBC #5
         JSR slotpad           ; the one who was controlled: his own pad from now on
pd_new:  BIT PCTRL             ; a switch also moves the outfielders' points (backup / toward the play): all three
         BPL pd_nc             ; now (on the first phase everyone is done below anyway)
         LDA #6
pd_of:   STA PSLOT
         JSR pdone
         LDX PSLOT
         INX
         TXA
         CMP #9
         BCC pd_of
pd_nc:   LDX CTRL
         BEQ pd_2
         JSR human
         BNE pd_cs             ; a computer side's new CTRL: steered at once
         JSR swtouch           ; a human side's: is the player steering right now?
         JSR arun
         BNE pd_cs             ; no, and autorun is on: he runs on his own, like a computer side's CTRL
pd_hp:   LDA #$0F              ; else the pad itself
         LDX CTRL
         JSR nibsetc
         JMP pd_2
pd_c:    LDA CTRL              ; no switch: CTRL steered every second frame (a computer side's, or a human side's
         BEQ pd_2              ; running on his own); a human side's touched CTRL gets the pad at once, any frame
         JSR human
         BEQ pd_ch
pd_ce:   LDA FRAME
         LSR A
         BCS pd_2
         BCC pd_cs
pd_ch:   JSR arun
         BEQ pd_hp
         BNE pd_ce
pd_cs:   LDA CTRL
         SEC
         SBC #5
         ASL A
         TAX
         LDA FPTRS,X
         STA PTR
         LDA FPTRS+1,X
         STA PTR+1
         LDA TGTU
         STA SU
         LDA TGTU+1
         STA SU+1
         LDA TGTH
         STA SH
         LDA TGTH+1
         STA SH+1
         JSR flyline
         JSR steerc
         LDX CTRL
         JSR nibsetc
; Step 2, computer side, ball on the ground: a second chaser. On odd frames the candidate (other than CTRL) nearest
; the ball by step 1's score becomes SEC2 and is steered at the ball itself; AUTO leaves him alone. Else nobody.
pd_2:    LDA FEATURES
         LSR A
         BCS p2_a
p2_nj:   JMP pd_2n
p2_a:    LDA CTRL
         BEQ p2_nj
         LDA AIRF
         BNE p2_nj
         JSR human
         BEQ p2_nj
         LDA FRAME
         LSR A
         BCS p2_b
         JMP pd_u              ; even frames: SEC2 as he is
p2_b:    LDA BU
         STA SU
         LDA BU+1
         STA SU+1
         LDA BH
         STA SH
         LDA BH+1
         STA SH+1
         LDA #$FF
         STA S2S
         LDA #0
         STA S2C
         STA PSLOT
p2_lp:   CLC
         ADC #5
         CMP CTRL
         BEQ p2_nx
         STA CUR
         LDX PSLOT
         LDA SCORE,X
         CMP #$FF
         BEQ p2_nx             ; not a candidate
         TXA
         ASL A
         TAX
         LDA FPTRS,X
         STA PTR
         LDA FPTRS+1,X
         STA PTR+1
         LDY #1                ; (not a covering infielder: step 4)
         LDA (PTR),Y
         CMP #8
         BCS p2_nx
         JSR score1
         CMP S2S
         BCS p2_nx
         STA S2S
         LDA CUR
         STA S2C
p2_nx:   INC PSLOT
         LDA PSLOT
         CMP #9
         BCC p2_lp
         JSR p2_old            ; the old one, if another: his own pad
         LDA S2C
         STA SEC2
         BEQ pd_u
         SEC
         SBC #5
         ASL A
         TAX
         LDA FPTRS,X
         STA PTR
         LDA FPTRS+1,X
         STA PTR+1
         JSR steerc            ; (SU/SH still the ball)
         LDX SEC2
         JSR nibsetc
         JMP pd_u
pd_2n:   LDA #0
         STA S2C
         JSR p2_old
         LDA #0
         STA SEC2
pd_u:    BIT PCTRL
         BMI pd_mv
         LDA #0                ; first phase after contact: every slot
pd_all:  STA PSLOT
         JSR pdone
         LDX PSLOT
         INX
         TXA
         CMP #9
         BCC pd_all
         BCS pd_end
pd_mv:   LDA FRAME             ; moving ones (pad <> 0) whose slot & 3 = frame counter & 3 (each every 4 frames):
         AND #3                ; PCACHE bytes q / 2, + 2, + 4; low nibbles when q is even, high ones when odd
         LSR A
         TAX
         LDA #$0F
         BCC pd_m0
         LDA #$F0
pd_m0:   STA PMASK
pd_mb:   LDA PCACHE,X
         AND PMASK
         CMP PMASK
         BEQ pd_ms             ; standing (stored EOR $F)
         STX PK
         TXA
         ASL A
         BIT PMASK
         BPL pd_m1
         ORA #1
pd_m1:   CMP #9
         BCS pd_m2             ; (byte 4's high nibble is no slot)
         STA PSLOT
         JSR pdone
pd_m2:   LDX PK
pd_ms:   INX
         INX
         CPX #5
         BCC pd_mb
         LDA FRAME             ; and a standing one by frame counter & 15 (each every 16 frames): his spot or point
         AND #15               ; may have moved, or he may have just started chasing
         CMP #9
         BCS pd_end
         STA PSLOT
         JSR nibget
         BNE pd_end            ; moving: done above on his frames
         JSR pdone
pd_end:  LDA PCTRL
         ORA #$80
         STA PCTRL
pd_r:    RTS
; p2_old: SEC2, if set and not S2C or CTRL, gets his own (AUTO) pad now.
p2_old:  LDA SEC2
         BEQ p2o_r
         CMP S2C
         BEQ p2o_r
         CMP CTRL
         BEQ p2o_r
         SEC
         SBC #5
         JMP slotpad
p2o_r:   RTS
; pdone: slot PSLOT, unless he is CTRL or not chasing: his pad into PCACHE.
pdone:   LDA PSLOT
         CLC
         ADC #5
         CMP CTRL
         BEQ pdo_r
         CMP SEC2
         BEQ pdo_r
         LDA PSLOT
         ASL A
         TAX
         LDA FPTRS,X
         STA PTR
         LDA FPTRS+1,X
         STA PTR+1
         LDY #1
         LDA (PTR),Y
         CMP #3
         BEQ pdo_go
         CMP #2                ; 2: just starting to chase; others: PADSEL does not ask for him
         BNE pdo_r
pdo_go:  LDA PSLOT
         JMP curpad
pdo_r:   RTS
; slotpad: the AUTO pad of the uncontrolled fielder in slot A (code A + 5), stored in his PCACHE nibble.
slotpad: ASL A
         TAX
         LDA FPTRS,X
         STA PTR
         LDA FPTRS+1,X
         STA PTR+1
         TXA
         LSR A
; curpad: the same with ($36) already on his record.
curpad:  CLC
         ADC #5
         STA CUR
         JSR auto
         LDX CUR
; nibsetc: store A (0..15) as the PCACHE nibble of code X. Changes A, Y.
nibsetc: EOR #$0F              ; (stored EOR $F)
         STA NV
         TXA
         SEC
         SBC #5
         LSR A
         TAY
         LDA NV
         BCS ns_hi
         EOR PCACHE,Y          ; low nibble: ((new ^ old) & $0F) ^ old
         AND #$0F
         BCC ns_st
ns_hi:   ASL A
         ASL A
         ASL A
         ASL A
         EOR PCACHE,Y
         AND #$F0
ns_st:   EOR PCACHE,Y
         STA PCACHE,Y
         RTS

; bkpoint: BKU/BKH = the controlled outfielder's spot plus a quarter of his offset from home plate (99, 384),
; clamped to 12 U / 24 H: a point behind him on the line from home. Changes PTR (the caller restores it), T, X, Y.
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
         LDA (PTR),Y
         SEC
         SBC #99
         STA T
         INY
         LDA (PTR),Y
         SBC #0
         LDX #12
         JSR qc8
         LDY #2
         JSR addoff
         STA BKU
         STX BKU+1
         LDY #4
         LDA (PTR),Y
         SEC
         SBC #<384
         STA T
         INY
         LDA (PTR),Y
         SBC #>384
         LDX #24
         JSR qc8
         LDY #4
         JSR addoff
         STA BKH
         STX BKH+1
         RTS
; qc8: A = the 16-bit signed value (A high, T low) / 4 (rounded down) clamped to -X..X, as a signed byte. Uses T+1,
; T+2, Y.
qc8:     STX T+2
         TAY
         BMI qc_n
         BNE qc_x              ; 256 or more: over any limit
         LDA T
         LSR A
         LSR A
         CMP T+2
         BCC qc_r
qc_x:    LDA T+2
qc_r:    RTS
qc_n:    LDA #0                ; T+1 = -X
         SEC
         SBC T+2
         STA T+1
         INY
         BNE qc_m              ; below -256: the limit
         LDA T                 ; -256..-1: / 4 is $C0..$FF
         SEC
         ROR A
         SEC
         ROR A
         CMP T+1
         BCS qc_r              ; not below -X
qc_m:    LDA T+1
         RTS
; addoff: A/X (low/high) = the 16-bit value at ($36),Y plus the signed byte A. Uses T, T+1.
addoff:  STA T
         EOR #$80              ; T+1 = the sign extension ($00 or $FF)
         CMP #$80
         LDA #0
         SBC #0
         STA T+1
         CLC
         LDA (PTR),Y
         ADC T
         PHA
         INY
         LDA (PTR),Y
         ADC T+1
         TAX
         PLA
         RTS

; =====================================================================================================
; STEP 2 (FEATURES bit 0): pick and steer by intercept time. Same entry conditions as step 1's part of UPDATE.
; Every candidate (state 2/3; step 4: also a covering infielder, see iscand) has a score in SCORE: 8 x the first 8-frame step at which he can reach the ball's
; ground line (0..120) + 8 - his position bias, or, if he can't within 16 steps, $B0 + step 1's score to the walk's
; last point / 4 ($FD: stopped early, cannot beat the bound it was scored under; 255: not a candidate). One
; candidate is re-scored per frame (round robin); all of them on a change (contact, ball state or direction, take-off
; or landing). TGT is CTRL's point while the ball is on the ground (eval's search: his first reach, or a little on
; for slack); in the air it stays the landing point. A grounder's low hops count as on the ground (target2).
update2: JSR target2
         PHP                   ; (target2's carry is read below)
         LDA CTRL
         PHA
         JSR bpress
         PLA
         CMP CTRL
         BEQ u2_nb
         LDA CHG               ; a B switch (his walk is done): nothing more this frame unless a change came too
         BNE u2_nb
         PLP
         JMP u2_done
u2_nb:   PLP
         LDA #$FF
         STA EVS
         LDA CHG
         BEQ u2_nc
         LDA PEND
         BEQ u2_st
         ORA #$80              ; a change during a re-pick: another one when it is done
         STA PEND
         BNE u2_nc
u2_st:   LDA #1                ; a change: re-pick
         STA PEND
u2_nc:   BCC u2_nl             ; (carry from target2)
         JMP u2_done           ; the landing simulation ran: nothing more in this (heavy) frame
u2_nl:   LDA PEND
         BEQ u2_np
         JMP repick
u2_np:   INC HOLD
         BNE u2_h
         DEC HOLD
u2_h:    JMP u2_rr
; Re-pick (after a change): score every candidate, one a frame, in the order 1B..RF, P, C, then switch to the best at
; once (after contact) or by the margin (after a change). Meanwhile CTRL stays; so does TGT, except that scoring CTRL
; himself on the ground runs his intercept search, which sets TGT (see wk_hit). Branch and
; bound: HOLD holds the best effective score so far, and a candidate other than CTRL stops walking once he cannot
; beat it (score $FD). PEND: 1 + the next position in the order; $20 = the
; re-pick that follows contact; $40 once anyone other than P and C can reach the ball; $80 = another re-pick after
; this one; 0 = none going on.
repick:  AND #$0F
         CMP #1
         BNE rp_lp
         LDA CTRL              ; start. Nobody controlled yet (just after contact): step 1's pick meanwhile, so the
         BNE rp_s0             ; pad works from the first frame; the scoring starts next frame (PEND stays 1)
         JSR prov
         LDA PEND              ; mark it the contact re-pick ($20): it ends in a free switch
         ORA #$20
         STA PEND
         JMP u2_done
rp_s0:   LDA #$FF
         STA HOLD
rp_lp:   LDA PEND
         AND #$0F
         CMP #8
         BNE rp_1
         LDA HOLD              ; after 1B..RF: does anyone other than P and C reach it?
         CMP #$B0
         BCS rp_1
         LDA PEND
         ORA #$40
         STA PEND
rp_1:    LDA PEND
         AND #$0F
         CMP #10
         BCS rp_done
         TAY
         LDX order-1,Y
         INC PEND
         JSR iscand
         BEQ rp_c
         LDA #$FF              ; not a candidate
         STA SCORE,X
         BNE rp_lp
rp_c:    LDA PEND              ; FLAGS: anyone other than P and C reaches it (for P's and C's penalty)
         AND #$40
         STA FLAGS
         TXA                   ; CTRL himself: no bound (the margin test needs his real score)
         CLC
         ADC #5
         CMP CTRL
         BNE rp_bd
         LDA #$FF
         BNE rp_b
rp_bd:   LDA HOLD              ; bound: the best so far (minus P's and C's penalty)
         CPX #2
         BCS rp_b
         LDY FLAGS
         BEQ rp_b
         SEC
         SBC #8
         BCS rp_b
         LDA #0
rp_b:    JSR eval
         LDX EVS
         JSR effx
         CMP HOLD
         BCS rp_nx
         STA HOLD              ; new best so far
rp_nx:   LDA PEND
         AND #$0F
         CMP #10
         BCS rp_done
         JMP u2_done
rp_done: LDA PEND              ; all scored. The contact re-pick switches to the best freely (as step 1's window);
         AND #$20              ; after a change CTRL is kept unless the best beats him by the margin (no HOLD wait).
         PHA
         LDA PEND              ; start the next re-pick if one is due
         AND #$80
         BEQ rp_d1
         LDA #1
rp_d1:   STA PEND
         LDA #20               ; HOLD held the bound: from now on it counts frames again, with no wait left
         STA HOLD
         JSR scan
         PLA
         BEQ rp_mg
         JMP u2_sw
rp_mg:   JMP u2_sel2
; Round robin: score the next candidate after RR (slots met on the way that are no longer candidates get 255). If he
; is not CTRL, he matters only if he could beat CTRL by the margin, so his walk is bounded by CTRL's effective score
; minus the margin (P's and C's penalty counted for CTRL).
u2_rr:   LDA #9
         STA K
         LDX RR
rr_lp:   INX
         CPX #9
         BCC rr_1
         LDX #0
rr_1:    JSR iscand
         BEQ rr_ok
         LDA #$FF
         STA SCORE,X
         DEC K
         BNE rr_lp
         BEQ u2_sel            ; no candidate at all
rr_ok:   STX RR
         LDA #$FF
         LDY CTRL
         BEQ u2_ev
         TXA
         CLC
         ADC #5
         CMP CTRL
         BEQ u2_bf             ; CTRL himself: no bound
         LDX CTRL
         LDA SCORE-5,X
         CPX #7
         BCS u2_b2
         CMP #$B0
         BCS u2_b2
         ADC #8                ; P or C as CTRL: count the penalty
u2_b2:   STA TB
         JSR human
         BEQ u2_bh
         LDA #24
         BNE u2_bm
u2_bh:   LDA #40
u2_bm:   STA TA
         SEC
         LDA TB
         SBC TA
         BCS u2_bx
         LDA #0
u2_bx:   LDX RR
         JMP u2_ev
u2_bf:   LDA #$FF
u2_ev:   JSR eval
u2_sel:  JSR scan
u2_sel2: LDA FLAGS
         AND #1
         BEQ u2_sw             ; CTRL is 0 or no longer a candidate
         LDA HOLD
         CMP #20
         BCC u2_keep
         JSR human
         BEQ u2_mh
         LDA #24               ; computer side margin, frames
         BNE u2_mm
u2_mh:   JSR lockrc            ; (the lock, but not while CTRL cannot reach the ball)
         BEQ u2_m40
         LDA #120              ; human side margin while the player steers (assist-lock): 3 x 40
         BNE u2_mm
u2_m40:  LDA #40               ; human side margin
u2_mm:   CLC
         ADC BESTS2
         BCS u2_keep
         CMP CTRLS
         BCS u2_keep           ; best + margin >= CTRL's: keep him
u2_sw:   LDA MANUAL            ; chosen with B: kept while he is a candidate
         LSR A
         BCC u2_s0
         LDA FLAGS
         LSR A
         BCS u2_keep
u2_s0:   JSR ctrlhas           ; any switch ends the B choice; CTRL taking the ball keeps control
         BCS u2_keep
         JSR ifhold            ; an infielder keeps a grounder that is about to reach him (TGT set)
         BCS u2_done
         LDA BEST2
         JSR setctrl
         LDA #0
         STA HOLD
u2_keep: LDA AIRF              ; ball in the air: TGT keeps the landing point
         BNE u2_done
         LDA CTRL
         BEQ u2_done
         SEC
         SBC #5
         CMP EVS
         BEQ u2_tgt            ; scored this frame: his point is in SU/SH
         TAX
         LDA HOLD
         BNE u2_done           ; same CTRL as before: TGT is still his point
         LDA #$FF              ; just picked: work out his point now, without the intercept search (it would add
         LDY #$10              ; to the heavy last frame of a re-pick); TGT is his first in-time point until the
         JSR evaly             ; round robin scores him, which is made the next frame (RR = his slot - 1)
         LDX EVS
         DEX
         BPL u2_rs
         LDX #8
u2_rs:   STX RR
u2_tgt:  JSR settgt            ; (needed: eval sets TGT itself only after a search, not when nobody reaches it)
u2_done: JMP up_done
; prov: provisional CTRL while the first re-pick after contact runs: step 1's pick (score1, against aim's point). On the ground TGT = the ball.
prov:    LDA AIRF
         BNE pv_go
         JSR tgball
pv_go:   LDA DS                ; (pick's BEST shares DS's byte)
         PHA
         JSR aim
         JSR pickat
         LDA BEST
         JSR setctrl           ; (step 4: a covering infielder swaps here too)
         PLA
         STA DS
         RTS
settgt:  LDA SU
         STA TGTU
         LDA SU+1
         STA TGTU+1
         LDA SH
         STA TGTH
         LDA SH+1
         STA TGTH+1
         RTS
; effx: A = the effective score of slot X: SCORE, plus 8 for P and C with a reach when FLAGS <> 0. Keeps X.
effx:    LDA SCORE,X
         CPX #2
         BCS ef_r
         CMP #$B0
         BCS ef_r
         LDY FLAGS
         BEQ ef_r
         ADC #8                ; (carry clear)
         CMP #$B0              ; a reach stays a reach: not past $AF into the "cannot reach" range
         BCC ef_r
         LDA #$AF
ef_r:    RTS

; target2: as target, but on the ground TGT is left alone (it is CTRL's intercept point) and the walk starts at the
; ball; a take-off or a landing counts as a change. Out: T0, DS, carry set when the landing simulation ran; in the
; air TGT = landing point, LANDF. On the ground: ball states other than 3, under 12 px and falling, and (unlike
; target) a low hop, under 12 px and rising at under 0.25 px a frame (from the ground: 2 px high, 32 frames), on a
; play whose ball has never been above 12 px (MANUAL bit 6, set here as in aim): a grounder's hops (seen in the
; emulator: off the bat at 7 px rising 0.09, then bounces of a pixel or so) no longer make it a flight, so its fielder
; is steered at his point on the ground line instead of at each little hop's landing point (and no re-pick at each
; hop). A low liner (0.47 rising: 7 px high, 60 frames) is still a flight, so the outfielder gets it at once.
target2: LDA #0                ; DS = 32 x DRAG while dU >= 0 (the game's drag: DRAG/256 off dU every 4th frame)
         LDX DRAG
         BEQ t2_d1
         LDX VU+1
         BMI t2_d1
         LDA DRAG
         ASL A
         ASL A
         ASL A
         ASL A
         ASL A
t2_d1:   STA DS
         LDA BST
         CMP #3
         BNE t2_gnd
         LDA BZH
         BNE t2_hi
         LDA BZ
         CMP #12
         BCS t2_hi
         LDA VZ+1
         BMI t2_gnd
         BNE t2_air            ; rising at 1 px a frame or more
         LDA VZ
         BEQ t2_gnd
         CMP #64
         BCS t2_air            ; rising at 0.25 or more: a flight (a low liner too: its landing point goes to the
         BIT MANUAL            ; outfielders at once)
         BVC t2_gnd            ; a low hop on a play that has stayed low (a grounder): on the ground
         BVS t2_air
t2_hi:   LDA MANUAL            ; above the catch window: a fly or pop-up this play (MANUAL bit 6, as aim)
         ORA #$40
         STA MANUAL
t2_air:  LDA AIRF
         BNE t2_a1
         INC CHG               ; took off
         BNE t2_sim
t2_a1:   LDX CHG
         BNE t2_sim
         CMP #2
         BNE t2_t0
         LDA FRAME             ; capped flight: again every 8 frames, as in target
         AND #7
         BNE t2_t0
t2_sim:  LDA #1
         STA AIRF
         JSR land
         LDA NN                ; at most 239 frames ahead: T0 of 240 and up reads as "came down late" (0) below,
         CMP #240              ; which on a very high fly made every reach collapse for a few frames and flipped
         BCC t2_nn             ; the pick back and forth (a capped flight, AIRF 2, is exempt there anyway)
         LDA #239
t2_nn:   CLC
         ADC FRAME
         STA LANDF
         JSR t2_t0
         SEC
         RTS
t2_t0:   SEC                   ; T0 = frames until it comes down
         LDA LANDF
         SBC FRAME
         LDX AIRF
         CPX #2
         BEQ t2_t1
         CMP #$F0
         BCC t2_t1
         LDA #0                ; past the predicted frame (it comes down a frame or two late): now
t2_t1:   STA T0
         CLC
         RTS
t2_gnd:  LDA AIRF
         BEQ t2_g1
         INC CHG               ; came down: re-pick
t2_g1:   LDA #0
         STA AIRF
         STA T0
         CLC
         RTS

; iscand: Z set when slot X is a candidate: its record has code X + 5 and state 2 or 3, or (step 4, FEATURES bit 2) he
; is a covering 1B, 2B, 3B or SS (state 8-F) as described at STEP 4 above. Sets PTR. Keeps X.
iscand:  TXA
         ASL A
         TAY
         LDA FPTRS,Y
         STA PTR
         LDA FPTRS+1,Y
         STA PTR+1
         TXA
         CLC
         ADC #5
         LDY #0
         CMP (PTR),Y
         BNE ic_r
         INY
         LDA (PTR),Y
         AND #$FE
         CMP #2
         BEQ ic_r              ; chasing
         AND #$F8              ; step 4: covering, 8-F (Z clear otherwise; the stumble, $10/$11, is not covering)
         CMP #8
         BNE ic_r
         LDA FEATURES          ; (1B..SS only: pa/pb below hold no other code)
         AND #4
         BEQ ic_no
         LDA LASTV             ; one swap a play (the latch): no swapping back and forth
         LSR A
         BCS ic_no
         LDA CTRL              ; not for step 2's provisional pick at contact (no CTRL yet, PEND 1): it is made by
         BNE ic_pv             ; distance and the re-pick often drops him a few frames later, each swap sending
         LDA PEND              ; his partner off to cover (seen: 1B > 2B > back, the out lost). (PEND is 1 at
         AND #$0F              ; other times too, with a CTRL: the first slot of a re-pick, and the scan at the
         CMP #1                ; end of one that has another chained after it.)
         BEQ ic_no
ic_pv:
         LDA AIRF              ; on the ground or in the air with a landing point (AIRF 0/1: grounders, and
         CMP #2                ; shallow flies behind a covering SS or 2B, owner report); not a capped flight
         BCS ic_no

         LDA SPBA
         ORA SPBB
         ORA SP11A
         BNE ic_r
         LDY #$0E
         LDA (PTR),Y
         BNE ic_r
         LDY #1                ; the partner: the other one of the pair for the base he covers, chasing
         LDA (PTR),Y
         LSR A
         AND #3
         TAY                   ; base 0-3 (first .. home)
         TXA
         CLC
         ADC #5
         CMP pa,Y
         BNE ic_pb
         LDA pb,Y
         BNE ic_pt
ic_pb:   CMP pb,Y
         BNE ic_no
         LDA pa,Y
ic_pt:   JSR apptr
         LDY #1
         LDA (PTR),Y
         AND #$FE
         CMP #2
         BNE ic_rp
         LDY #$0E
         LDA (PTR),Y
ic_rp:   PHP
         TXA
         CLC
         ADC #5
         JSR apptr
         PLP
ic_r:    RTS
ic_no:   LDA #1
         RTS

; eval: score candidate slot X (SCORE) and leave his point in SU/SH. A = bound: his effective score matters only if
; it is below A ($B0 and up: no bound); a walk stopped by the bound scores $FD. Walks the ball's ground line from the base point
; (ball, or landing point in the air) in 8-frame steps: 16 points, the ball's step shrinking with the drag and the
; walk stopping before the fence box. His reach starts at speed x T0 / 256 + 8 px and grows 8 x speed / 256 a step;
; he reaches step k when octile(|RU|, |RH|) <= reach. Uses PTR (UPDATE restores it). For CTRL on the ground it
; also runs the intercept search past his first reach and writes TGT itself (wk_hit; not when called through evaly
; with FL bit 4, nor when nobody reaches the ball: then the caller copies SU/SH with settgt).
eval:    LDY #0
evaly:   STX EVS               ; (evaly: Y = FL's starting bits; bit 4 = no intercept search, see wk_hit)
         CMP #$B0              ; CUR = KM, the last step worth walking: 15, or fewer under a bound A
         BCS ev_k15
         INY                   ; FL bit 1: scored under a bound
         INY
         ADC bias2,X           ; (carry clear) A + bias - 9 >= 0 ?
         SEC
         SBC #9
         BCS ev_k1
         LDA #$FD              ; cannot beat the bound even at step 0
         STA SCORE,X
         RTS
ev_k1:   LSR A
         LSR A
         LSR A
         CMP #15
         BCC ev_k2
ev_k15:  LDA #15
ev_k2:   STA CUR               ; (CUR is set again before score1)
         STY FL
         TXA
         ASL A
         TAY
         LDA FPTRS,Y
         STA PTR
         LDA FPTRS+1,Y
         STA PTR+1
         LDY #2                ; RU = 2 x (base U - his U), RH = base H - his H; base: the ball, or in the air
         LDA AIRF              ; the landing point (and half a pixel)
         BEQ ev_gnd
         LDA #$80
         STA RU
         STA RH
         SEC
         LDA TGTU
         SBC (PTR),Y
         STA RU+1
         INY
         LDA TGTU+1
         SBC (PTR),Y
         STA RU+2
         INY
         SEC
         LDA TGTH
         SBC (PTR),Y
         STA RH+1
         INY
         LDA TGTH+1
         JMP ev_rel
ev_gnd:  LDA BUF
         STA RU
         LDA BHF
         STA RH
         SEC
         LDA BU
         SBC (PTR),Y
         STA RU+1
         INY
         LDA BU+1
         SBC (PTR),Y
         STA RU+2
         INY
         SEC
         LDA BH
         SBC (PTR),Y
         STA RH+1
         INY
         LDA BH+1
ev_rel:  SBC (PTR),Y
         STA RH+2
         ASL RU
         ROL RU+1
         ROL RU+2
         LDY #9                ; speed
         LDA (PTR),Y
         STA TA
         STA RS                ; RS = 8 x speed
         LDA #0
         STA RS+1
         STA K
         ASL RS
         ROL RS+1
         ASL RS
         ROL RS+1
         ASL RS
         ROL RS+1
         STA RAD               ; RAD = speed x T0 + 8 px (saturating)
         LDA #8
         STA RAD+1
         LDA T0
         STA TB
ev_m:    LDA TB
         BEQ ev_v
         LSR TB
         BCC ev_ms
         CLC
         LDA RAD
         ADC TA
         STA RAD
         LDA RAD+1
         ADC K
         STA RAD+1
         BCC ev_ms
         LDA #$FF
         STA RAD
         STA RAD+1
         BNE ev_v
ev_ms:   ASL TA
         ROL K
         JMP ev_m
ev_v:    LDA #0
         STA K
         LDA VU                ; SVU = 16 x dU at T0 (the drag of the flight so far taken off)
         STA SVU
         LDA VU+1
         STA SVU+1
         LDA DS
         BEQ ev_v1
         LDA T0
         LSR A
         LSR A
         STA TB                ; drag steps so far: T0 / 4, each DRAG
         LDX DRAG
ev_dr:   SEC
         LDA SVU
         SBC TB
         STA SVU
         LDA SVU+1
         SBC #0
         STA SVU+1
         BCS ev_d1
         LDA #0                ; would turn negative: 0
         STA SVU
         STA SVU+1
         BEQ ev_v1
ev_d1:   DEX
         BNE ev_dr
ev_v1:   LDA SVU+1             ; x 16 by nibbles: top = hi >> 4 (signed), mid = hi << 4 | lo >> 4, low = lo << 4
         LDX #4
ev_s4:   CMP #$80
         ROR A
         DEX
         BNE ev_s4
         STA SVU+2
         LDA SVU+1
         ASL A
         ASL A
         ASL A
         ASL A
         STA TB
         LDA SVU
         LSR A
         LSR A
         LSR A
         LSR A
         ORA TB
         STA SVU+1
         LDA SVU
         ASL A
         ASL A
         ASL A
         ASL A
         STA SVU
         LDA VH+1              ; SVH = 8 x dH: top = hi >> 5 (signed), mid = hi << 3 | lo >> 5, low = lo << 3
         LDX #5
ev_s5:   CMP #$80
         ROR A
         DEX
         BNE ev_s5
         STA SVH+2
         LDA VH+1
         ASL A
         ASL A
         ASL A
         STA TB
         LDA VH
         LSR A
         LSR A
         LSR A
         LSR A
         LSR A
         ORA TB
         STA SVH+1
         LDA VH
         ASL A
         ASL A
         ASL A
         STA SVH
         LDA SVU+2             ; fence box, relative to him: LU = 2 x (361 - U); LH = 621 - H rising, 150 - H falling
         BMI ev_f1             ; not moving up the field: no U check
         ORA SVU+1
         ORA SVU
         BEQ ev_f1
         LDA FL
         ORA #$80
         STA FL
         LDY #2
         SEC
         LDA #<361
         SBC (PTR),Y
         STA LU
         INY
         LDA #>361
         SBC (PTR),Y
         STA LU+1
         ASL LU
         ROL LU+1
ev_f1:   LDY #4
         LDA SVH+2
         BMI ev_f2
         LDA FL
         ORA #$40
         STA FL
         SEC
         LDA #<621
         SBC (PTR),Y
         STA LH
         INY
         LDA #>621
         SBC (PTR),Y
         STA LH+1
         JMP wk_lp
ev_f2:   SEC
         LDA #<150
         SBC (PTR),Y
         STA LH
         INY
         LDA #>150
         SBC (PTR),Y
         STA LH+1
wk_lp:   LDX RU+1              ; |RU| whole px, if under 256
         LDA RU+2
         BEQ wk_u
         CMP #$FF
         BNE wk_fu
         TXA
         BEQ wk_fa
         EOR #$FF
         ADC #0                ; carry is set (CMP #$FF matched): negate
         TAX
wk_u:    STX TA
         LDX RH+1              ; |RH|
         LDA RH+2
         BEQ wk_h
         CMP #$FF
         BNE wk_fh2
         TXA
         BEQ wk_fa
         EOR #$FF
         ADC #0
         TAX
wk_h:    TXA                   ; octile: max + min/4 + min/8
         CMP TA
         BCS wk_o1
         LDX TA
         STA TA
         TXA
wk_o1:   STA TB                ; max
         LDA TA                ; min
         LSR A
         LSR A
         STA TA
         LSR A
         CLC
         ADC TA
         ADC TB
         BCS wk_far
         STA TB                ; TB = his distance to the point
         LDA FL
         AND #$20
         BNE wk_sj             ; past CTRL's first reach: the search below
         LDA TB
         CMP RAD+1
         BEQ wk_hj
         BCS wk_far
wk_hj:   JMP wk_hit            ; within his reach
wk_sj:   JMP wk_sr
wk_fa:   JMP wk_far
wk_l2:   JMP wk_lp
; 256 px or more away on one axis (his reach never gets that far). Under a bound only a reach matters, so stop if
; that axis can no longer close: the walk is stopped at the fence, or the ball moves away on it (U only without drag).
wk_fu:   LDX DS                ; (U: with drag the gap may still close)
         EOR SVU+2
         JMP wk_fx
wk_fh2:  LDX #0
         EOR SVH+2
wk_fx:   TAY
         LDA FL
         AND #2
         BEQ wk_far
         LDA FL
         LSR A
         BCS wk_nv
         TYA
         BMI wk_far            ; the ball comes back toward him
         TXA
         BEQ wk_nv
         BNE wk_far
wk_nv:   JMP wk_nev
wk_bj:   JMP wk_bk
wk_far:  LDA FL
         AND #$20
         BNE wk_bj             ; searching: this point is out of his reach, so the last one
         LDA K
         CMP CUR
         BNE wk_k
         JMP wk_none           ; no reach up to step KM
wk_k:    INC K
         CLC                   ; his reach grows
         LDA RAD
         ADC RS
         STA RAD
         LDA RAD+1
         ADC RS+1
         STA RAD+1
         BCC wk_r
         LDA #$FF
         STA RAD
         STA RAD+1
wk_r:    LDA FL
         LSR A
         BCS wk_l2             ; stopped at the fence: only the reach grows
         CLC                   ; the ball's next point
         LDA RU
         ADC SVU
         STA RU
         LDA RU+1
         ADC SVU+1
         STA RU+1
         LDA RU+2
         ADC SVU+2
         STA RU+2
         CLC
         LDA RH
         ADC SVH
         STA RH
         LDA RH+1
         ADC SVH+1
         STA RH+1
         LDA RH+2
         ADC SVH+2
         STA RH+2
         BIT FL
         BPL wk_fh
         LDA RU+1
         CMP LU
         LDA RU+2
         SBC LU+1
         BPL wk_out            ; RU >= LU: past U 360
wk_fh:   BIT FL
         BVC wk_flo
         LDA RH+1
         CMP LH
         LDA RH+2
         SBC LH+1
         BPL wk_out            ; RH >= LH: past H 620
         BMI wk_in
wk_flo:  LDA RH+1
         CMP LH
         LDA RH+2
         SBC LH+1
         BMI wk_out            ; RH < LH: below H 150
wk_in:   LDA DS                ; drag on the next step, while the U step is not negative
         BEQ wk_j
         LDA SVU+2
         BMI wk_j
         SEC
         LDA SVU
         SBC DS
         STA SVU
         LDA SVU+1
         SBC #0
         STA SVU+1
         LDA SVU+2
         SBC #0
         STA SVU+2
wk_j:    JMP wk_lp
wk_out:  JSR wk_sub              ; outside the box: back to the last point inside and stop there
         LDA FL
         ORA #1
         STA FL
         JMP wk_lp
; wk_sub: RU/RH back by one step (with the step as it is now: after a drag step that is a fraction of a pixel off).
wk_sub:  SEC
         LDA RU
         SBC SVU
         STA RU
         LDA RU+1
         SBC SVU+1
         STA RU+1
         LDA RU+2
         SBC SVU+2
         STA RU+2
         SEC
         LDA RH
         SBC SVH
         STA RH
         LDA RH+1
         SBC SVH+1
         STA RH+1
         LDA RH+2
         SBC SVH+2
         STA RH+2
         RTS
wk_hit:  LDA K                 ; reached at step K: score 8 x K + 8 - bias
         ASL A
         ASL A
         ASL A
         LDX EVS
         CLC
         ADC #8
         SEC
         SBC bias2,X
         JSR ofpen
         STA SCORE,X
         JSR aircov            ; step 4: a covering infielder must catch a fly
         BCC wk_ac
         LDA #$FD
         STA SCORE,X
         BNE wk_pt
wk_ac:
         LDA AIRF              ; in the air the point is where he catches it; CTRL on the ground: the search
         BNE wk_pt
         TXA
         CLC
         ADC #5
         CMP CTRL
         BNE wk_pt
         LDA FL
         AND #$10
         BNE wk_pt             ; (UPDATE's "just picked" call: the search is left to his next round-robin turn)
         LDA FL
         ORA #$20
         STA FL
         LDA #0
         STA CUR
; The search (CTRL, ball on the ground): the first point he reaches can be one he gets to only just in time, and the
; 8-way pad and the pickup box (11 H wide) then let the ball by (owner report, balls in the hole: about 8 px wide).
; So walk on while his slack (reach - distance, whole px) grows, and stop at the first point with SLACK or more, the
; point before the slack fell (or he no longer reaches it), or step 15. A ball coming at him gives slack fast (he still
; charges it); one passing beside him gives it near the point across from him, which also turns his run across the
; ball's line instead of along it. CUR (the step limit, always 15 for CTRL) holds the slack so far. TGT = the point.
SLACK  = 12                    ; (CUR is reused here: it held the step limit KM, which for CTRL is always 15)
wk_sr:   SEC
         LDA RAD+1
         SBC TB
         BCC wk_bk
         CMP CUR
         BCC wk_bk
         CMP #SLACK
         BCS wk_end
         STA CUR
         LDA K
         CMP #15
         BEQ wk_end
         JMP wk_k
wk_bk:   JSR wk_sub
wk_end:  JSR ev_pt
         JMP settgt
wk_pt:   JMP ev_pt
wk_none: LDA FL
         AND #2
         BEQ wk_n15
wk_nev:  LDA #$FD              ; under a bound and no reach: cannot beat it
         LDX EVS
         STA SCORE,X
         RTS
wk_n15:  JSR ev_pt             ; out of reach: step 1's score to the last point
         LDA EVS
         CLC
         ADC #5
         STA CUR
         JSR score1
         LSR A
         LSR A
         CLC
         ADC #$B0
         LDX EVS
         STA SCORE,X
         RTS
; ev_pt: SU/SH = his position + (RU / 2, RH): the walk's point; below 0 counts as 0.
ev_pt:   LDA RU+2
         CMP #$80
         ROR A
         STA TA
         LDA RU+1
         ROR A
         LDY #2
         CLC
         ADC (PTR),Y
         STA SU
         INY
         LDA TA
         ADC (PTR),Y
         STA SU+1
         BPL ev_p1
         LDA #0
         STA SU
         STA SU+1
ev_p1:   INY
         CLC
         LDA RH+1
         ADC (PTR),Y
         STA SH
         INY
         LDA RH+2
         ADC (PTR),Y
         STA SH+1
         BPL ev_p2
         LDA #0
         STA SH
         STA SH+1
ev_p2:   RTS

; scan: FLAGS bit 0 = CTRL is still a candidate (if not, his SCORE becomes 255). Then the lowest effective score in
; the order 1B..RF, P, C (ties to the earlier; P and C + 8 when anyone else can reach the ball): BEST2 (code, 0 =
; none), BESTS2; CTRLS = CTRL's. A best who is no longer a candidate gets 255 and the scan is redone.
scan:    LDA #0
         STA FLAGS
         LDA CTRL
         BEQ sn_0
         SEC
         SBC #5
         TAX
         JSR iscand
         BNE sn_nc
         INC FLAGS
         BNE sn_0
sn_nc:   LDA #$FF
         STA SCORE,X
sn_0:    LDA #0
         STA OTH
         STA BEST2
         LDA #$FF
         STA BESTS2
         LDY #0
sn_lp:   LDX order,Y
         LDA SCORE,X
         CMP #$B0
         BCS sn_c
         CPX #2
         BCC sn_cp
         INC OTH               ; someone other than P and C can reach it
         BCS sn_c
sn_cp:   LDX OTH
         BEQ sn_c
         ADC #8                ; (carry clear)
         CMP #$B0              ; (capped at $AF, as effx)
         BCC sn_c
         LDA #$AF
sn_c:    CMP BESTS2
         BCS sn_nx
         STA BESTS2
         LDA order,Y
         STA BEST2
sn_nx:   INY
         CPY #9
         BNE sn_lp
         LDA BESTS2
         CMP #$FF
         BEQ sn_none
         LDX BEST2             ; slot: still a candidate?
         TXA
         CLC
         ADC #5
         STA BEST2
         CMP CTRL
         BEQ sn_ok
         JSR iscand
         BEQ sn_ok
         LDA #$FF
         STA SCORE,X
         JMP sn_0
sn_none: LDA #0
         STA BEST2
sn_ok:   LDA #$FF
         STA CTRLS
         LDA FLAGS
         BEQ sn_r
         LDX CTRL
         LDA SCORE-5,X
         CPX #7
         BCS sn_cs
         CMP #$B0
         BCS sn_cs
         LDY OTH
         BEQ sn_cs
         ADC #8
         CMP #$B0
         BCC sn_cs
         LDA #$AF
sn_cs:   STA CTRLS
sn_r:    RTS
order:   .byte 2, 3, 4, 5, 6, 7, 8, 0, 1
bias2:   .byte 0, 0, 0, 2, 2, 4, 6, 8, 6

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
         STA RR
         STA PEND
         STA SEC2
         STA PCTRL
         STA LASTV             ; (and the swap latch)
         LDA #$FF
         STA LASTBS            ; and everyone stands (pad 0, stored EOR $F) until the first pads phase
         LDX #4
ct_cl:   STA PCACHE,X
         DEX
         BPL ct_cl
         LDA FRAME
         STA CFRAME
         SEC
         SBC #1
         STA LASTF             ; (also makes the bank-7 stub go through the far call)
         RTS

; =====================================================================================================
; Second code segment ($BC00-$BFFF, after the ratings code): flyline's walk and the landing simulation (land,
; uadd, mul; ld_hi and ld_down are in the first segment).
; Only JSR / JMP cross between the segments.
         .org ${ASSIST.CODE2}
; fl_lp: flyline's walk (its setup is in the first segment, before steerc).
fl_lp:   LDA FW                ; height += 2 x dZ - 4 (two frames), dZ -= 8
         ASL A
         TAX
         LDA FW+1
         ROL A
         TAY
         TXA
         SEC
         SBC #4
         TAX
         TYA
         SBC #0
         TAY
         CLC
         TXA
         ADC FZ
         STA FZ
         TYA
         ADC FZ+1
         STA FZ+1
         BEQ fl_r              ; under 1 px: on the ground before this step, stop at the last point
         BMI fl_r
         SEC
         LDA FW
         SBC #8
         STA FW
         BCS fl_u
         DEC FW+1
fl_u:    CLC                   ; U + 2 x dU, unless that is past his U + 6
         LDA FUF
         ADC F2U
         TAX
         LDA SU
         ADC F2U+1
         TAY
         LDA SU+1
         ADC #0
         CMP FLIM+1
         BCC fl_ok
         BNE fl_r
         CPY FLIM
         BEQ fl_ok
         BCS fl_r
fl_ok:   STA SU+1
         STY SU
         STX FUF
         CLC                   ; H + 2 x dH
         LDA FHF
         ADC F2H
         STA FHF
         LDA SH
         ADC F2H+1
         STA SH
         LDA F2H+1
         BMI fl_hn
         LDA SH+1
         ADC #0
         JMP fl_hs
fl_hn:   LDA SH+1
         ADC #$FF
fl_hs:   STA SH+1
         BMI fl_h0
         DEC FK
         BEQ fl_r
         JMP fl_lp
fl_r:    RTS
fl_h0:   LDA #0                ; off the low edge: 0
         STA SH
         STA SH+1
         RTS

; land: TGT = the ball's (U, H) on the first frame its height is under 12 px on the way down (dZ < 0 after the
; frame's gravity), at most 255 frames ahead. (For a ball that never gets up to 12 px, a hop or a low liner, that is
; its peak.) LASTV bit 1 is set for such a ball (flyline leaves it alone): LTH is 1 until the simulated ball is at
; 12 px or more (from the start, or at the end of an 8-frame block on the way up), then 12. (Tried: the point where
; such a ball comes to the ground instead. In the emulator it moved grounders' hops: saved states 60 -> 54 outs.)
; Height is stepped 8 frames at a time (exact: 8 x dZ - 112, then dZ - 32) and the last block is redone frame by
; frame; then U and H = start + velocity x frames.
LTH    = $06CC        ; (BITH / OTH: free while land runs)
land:    LDY #12
         LDA BZH
         BNE ld_t
         LDA BZ
         CMP #12
         BCS ld_t
         LDY #1
ld_t:    STY LTH
         LDA BZF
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
         BCC ld_bk             ; fewer than 8 frames left before the cap: frame by frame
         JMP ld_one
ld_bk:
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
ld_b1:   LDA LTH               ; (still 1: has it got up to 12 px?)
         CMP #12
         BEQ ld_b1a
         JSR ld_hi
ld_b1a:  LDA W+1               ; inline ld_down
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
         LDA LASTV             ; bit 1: this point is where the ball comes to the ground (it never got up to 12 px),
         AND #$FD              ; not where it comes down through 12 px (flyline)
         LDY LTH
         CPY #12
         BEQ ld_nl
         ORA #2
ld_nl:   STA LASTV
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
; lockrc (step 2's selection, human side): as locked, but Z set (no lock) while CTRL cannot reach the ball (CTRLS,
; his effective score, $B0 or more): the steering lock must not hold control on a fielder who cannot make the play
; when another can (owner report: P or 1B kept while the ball went by them and the 2B could field it); the normal
; human margin decides then. Uses CTRLS as scan left it.
lockrc:  LDA CTRLS
         CMP #$B0
         BCS lr_no
         JMP locked
lr_no:   LDA #0
         RTS

`
const { segments, labels } = assemble(SRC, ASSIST.CODE)
const [bytes, bytes2] = segments.map((g) => g.bytes)
if (segments.length !== 2 || segments[1].origin !== ASSIST.CODE2) throw new Error('assist-fielding: expected two code segments')
if (ASSIST.CODE + bytes.length - 1 > 0xb7ff) throw new Error('assist-fielding: code passes $B7FF (ratings tables start at $B800)')
if (ASSIST.CODE2 + bytes2.length - 1 > 0xbfff) throw new Error('assist-fielding: second code segment passes $BFFF (end of bank 3)')
// PADSEL's bank-7 fast path: once UPDATE has run this frame (LASTF = frame counter), every later chaser's pad comes
// straight from PCACHE, with no far call. It changes Y (the game reloads X and Y after the hook and masks A to its
// low 4 bits). Otherwise it falls through to the normal far call.
const hex = (v) => '$' + v.toString(16)
const FAST = `
         LDA ${hex(ASSIST.LASTF)}
         CMP $01
         BNE pf_far
         LDY #0
         LDA ($36),Y
         SEC
         SBC #5
         CMP #9
         BCS pf_pad
         LSR A
         TAY
         LDA ${hex(ASSIST.PCACHE)},Y
         BCC pf_lo
         LSR A
         LSR A
         LSR A
         LSR A
pf_lo:   AND #$0F
         EOR #$0F
         CMP #$0F
         BNE pf_r
pf_pad:  LDA $0128
pf_r:    RTS
pf_far:`
const padsel = stub('assist-padsel', labels.padsel, { before: FAST })
const contact = stub('assist-contact', labels.contact, { before: 'JSR $EA33' })
// IDLE's stub replaces the main loop's 4-byte "set the wait flag" (LDA #1, STA $02 at 7:F037) with JSR + NOP: it sets
// the flag itself, then far-calls IDLE only while a play is on.
const idle = stub('assist-idle', labels.idle, {
  before: `
         LDA #1
         STA $02
         LDA ${hex(ASSIST.PLAY)}
         BNE id7_go
         RTS
id7_go:`,
})
ASSIST.padselStub = padsel.addr
ASSIST.contactStub = contact.addr
ASSIST.idleStub = idle.addr
ASSIST.SIZE = bytes.length
ASSIST.SIZE2 = bytes2.length
ASSIST.labels = labels // for tests and profiling tools

export const assist = {
  id: 'assist',
  label: 'Assisted fielding (game picks the fielder)',
  bank3: true,
  build(on) {
    const features = (on('assist-lead') ? 1 : 0) | (on('assist-switch') ? 2 : 0) | (on('assist-hole') ? 4 : 0) |
      (on('assist-autorun') ? 8 : 0) | (on('assist-lock') ? 16 : 0)
    return [
      { offset: 0xdadc, bytes: [0x20, padsel.addr & 255, padsel.addr >> 8] },
      { offset: 0xc9a7, bytes: [0x20, contact.addr & 255, contact.addr >> 8] },
      { offset: 0xf047, bytes: [0x20, idle.addr & 255, idle.addr >> 8, 0xea] },
      bank3Patch(ASSIST.FEATURES, [features]),
      bank3Patch(ASSIST.CODE, bytes),
      bank3Patch(ASSIST.CODE2, bytes2),
    ]
  },
}
