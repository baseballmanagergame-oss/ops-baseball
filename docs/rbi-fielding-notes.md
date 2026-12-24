# R.B.I. Baseball (NES) - fielding RAM notes

Local research on the owner's own copy of the game, run in the local feel-measure tool
(`tools/feel-measure.html`, WATCH mode, computer vs computer). No game code, graphics or data
tables are copied here: only RAM addresses, our description of what they hold, and numbers we
measured ourselves.

## Method

- Recorded full 2 KB RAM snapshots once per browser frame (`ram.dump()` in a requestAnimationFrame
  loop) during about 6 minutes of WATCH-mode play (three recordings, about 14,000 frames, 12 batted
  balls, 7 throws). A few snapshots are duplicates (the browser drew twice with no emulator frame
  between); frame counts below are corrected for them.
- Matched object records to sprites: `$0200-$02FF` is the sprite buffer, so each snapshot also holds
  what was drawn. Once the camera registers were known, every object record in `$0400-$04FF` predicts
  a screen position. The nearest sprite sat at the same consistent offset (0, -3 px) in more than
  97% of about 3,000 record/frame samples.
- Searched RAM for values equal to measured per-frame displacements (velocity), and for bytes that
  stay constant through a phase of a play and differ between plays (throw target).
- Poke test: paused in field view, moved the first baseman's position bytes, ran 2 frames. His sprite
  moved to exactly the predicted new screen position (and off screen when pushed past the edge).

## Coordinate system

The field view is a fixed oblique projection. The game stores positions in that view's own units:

- **H** (horizontal): increases to the right (towards first base). One unit = one screen pixel.
- **U** (up the field): increases towards the outfield, i.e. up the screen. One unit = one screen
  pixel, but the view is squashed vertically: one U unit covers about **2x** the real distance of one
  H unit. Measured: fielders run at a constant speed only if U is doubled (0.50 every direction
  with U x2; 0.25 to 0.50 on screen depending on direction). The diamond agrees: home to first is
  52 U and 107 H.
- Screen position of an object: `screenX = H - camH`, `screenY = 235 - U + camU`. Sprites are
  within about 3 px of that.
- Landmarks seen (U, H): home plate / batted-ball start about (99, 384); runner standing on first
  (151, 491); on third (151, 275); second base about (200, 384) (estimated, not measured directly).

Speeds below give both: **screen px/frame** and **true px/frame** (U doubled, i.e. real distance in
H-pixel units).

## RAM map

| Address | What it holds | Evidence |
|---|---|---|
| `$0400-$04FF` | 16 object records of 16 bytes each (layout below) | Positions match sprites in OAM over every field frame |
| `$0400`, `$0410`, `$0420`, `$0430` | Batter/runner records. `+1` = `$13` when the slot is unused (parked off screen) | Positions match runner sprites; stand on base coordinates between pitches |
| `$0440` | Catcher record | Sprite match; velocity slot 2 in `$0199` table |
| `$0450` | **Ball** record | Ball and shadow sprites (tiles `$88`/`$89`) follow it; shadow-to-ball sprite gap equals Z exactly |
| `$0460`, `$04F0` | Two other drawn objects, `+1` = 1 or 3. `$0460` jumps to the ball's spot when a fielder catches it | Sprite match; purpose unclear (see open questions) |
| `$0470` P, `$0480` 1B, `$0490` 2B, `$04A0` 3B, `$04B0` SS, `$04C0` LF, `$04D0` CF, `$04E0` RF (in our samples; the code works from the position code in `+0`, not the address) | **Fielder records** | Sprite match on every frame; 1B poke moved his sprite; each one's movement matches its slot in the velocity table |
| record `+2/+3` | U position, 16-bit (lo, hi) | as above |
| record `+4/+5` | H position, 16-bit (lo, hi) | as above |
| record `+6` / `+7` | U fraction / H fraction (1/256 px) | Ball: X/Y advance by exactly the velocity in `$013C`/`$013E` each frame when these are included |
| ball `+8/+9` | Ball height Z: fraction, integer px | Equals the screen gap between ball sprite and shadow sprite; follows a parabola with gravity |
| ball `+1` | **Ball state.** 1 = dead / between plays; 0 = pitch / at-bat phase; 3 = batted ball, not yet landed; 4 = first landing (1-2 frames); 5 = on the ground (bouncing/rolling); 8 = being fielded (1 frame); 9 = held by a fielder; 13 = throw wind-up (7 frames); 11 = **throw in flight** | Consistent sequence over 12 plays: 3 [-> 4 -> 5] -> 8 -> 9 -> 13 -> 11 -> 8 -> 9 ... |
| fielder `+9` | 0x80 for infielders and catcher, 0x90 for outfielders. Same as measured run speed x256 (0.50, 0.5625 true px/frame). Runners hold 0x7A-0x82, also matching their measured speeds | But poking all fielders' `+9` to 0x20 mid-play did not slow them down (the game reset it to 0x80/0x90 after the play). The speed may be copied from here only when a run starts, or this is just a copy |
| fielder `+A` | 0x20 infield / 0x1E outfield | constant per position |
| record `+B` | Counter that rises by 1 per frame while the object animates | |
| record `+C` | Animation pose / facing (values 0, 2, 4, 0xA, 0xC, 0xE, 0x10, 0x30, 0x36) | Changes with sprite tiles |
| record `+D` | Per-fielder role or state (0, 3, 9, 0xB, 0xF seen) | Unknown |
| record `+0` | A unique 0-15 number per record that gets reshuffled between plays: probably draw order | |
| `$0199-$01BC` | **Fielder velocity table**: 9 entries of 4 bytes, in the order P, C, 1B, 2B, **3B, SS**, LF, CF, RF (corrected in Task 7: slot 4 starts at the third-base spot). Each entry: dU (16-bit signed, 1/256 px/frame), then dH | 1B and 2B entries equal the per-frame displacement on 100% of moving frames; others 87-95%. Slot = position code - 5 |
| `$009B/$009C`, `$009D/$009E` | dU, dH of the object just processed (scratch). Outfielders' movement always matches it | 100% match for LF/CF/RF |
| `$013C/$013D` | **Ball dU** per frame, signed 8.8 | Equals ball displacement on every frame (785 of 785) |
| `$013E/$013F` | **Ball dH** per frame, signed 8.8 | same (784 of 784) |
| `$0140/$0141` | **Ball dZ** per frame, signed 8.8. Drops by 4 (= 4/256 px/frame) each frame: gravity | Matches height changes; flips sign on a bounce |
| `$00DC` | **Throw target base**: 1 = first, 2 = second, 3 = third, 4 = home. Set at the start of the wind-up, kept after the throw | 7 throws: value matched the base the ball went to every time |
| `$012C/$012D` | Camera U (vertical) | Screen formula above holds on all field frames |
| `$012E/$012F` | Camera H (horizontal) | same |
| `$0130-$0133` | Second copy of the camera, lags or leads by a few px: probably target or previous camera | Tracks `$012C-$012F` |
| `$0005` | Low byte of camera H (horizontal scroll) | Equals `$012E` |
| `$0007` | 240 - camera U (vertical scroll) | Holds on all frames checked |
| `$0184` | Set to 5 or 6 when a throw is released, cleared on the catch | Seen on 3 throws; meaning unknown |
| `$0116` / `$0117` | Team numbers 0-9 of the two teams, in team-select order (Ca, Bo, Dt, Mn, Ho, NY, SL, SF, Am, Na). `$0116` bats in the top half | Ca vs Dt game: 0 and 2 (Task 7) |
| `$0115` | Batting side: 0 = team `$0116` bats, `$10` = team `$0117` bats. Also the offset into `$0640` of the batting team; the fielding team's offset is `$0115` XOR `$10` | Flipped 0 -> `$10` at the half-inning; substitution code in bank 5 uses it this way |
| `$0640-$064F` (team `$0116`), `$0650-$065F` (team `$0117`) | **Lineup by roster slot**: one byte per slot 0-15 = batting-order spot 1-9 if in the game, 0 = on the bench, `$FF` = taken out. Starts as slots 0-7 = spots 1-8 and the starting pitcher = 9 | Read at game start (1, 2, ... 8, then 9 on slot 15 / slot 12); bank 5 pinch-hit and pitcher-change code moves the spot number to the new player and writes `$FF` to the old one |
| `$0064 + 2 x code` | Pointer to the record that holds object code `code` (16-bit) | Written by 7:`F8F8` / 7:`FA7C` when records are handed out |

Not found: a "this fielder is chasing / is controlled" variable (see open questions).

## Measurements

All at 60 game frames per second. "Frames" = game frames from release (state 11) to the catch.
Ball leaves the hand at height 6.3-6.8 px. Speed is fixed at release and **does not change** for the
whole flight, including through bounces.

| Throw | Target (`$00DC`) | Frames | Distance (screen px) | Speed screen px/f | Speed true px/f | Launch dZ | Peak height | Bounced before arrival? |
|---|---|---|---|---|---|---|---|---|
| P -> 1B | 1 | 50 | 108 | 2.18 | 2.35 | 0.23 | 8.4 | Yes, once, 4 frames before the catch |
| LF -> 2B | 2 | 81 | 140 | 1.75 | 1.91 | 0.58 | 17.8 | Not before the play ended (ball state went to 0 with ball still 3.7 px up) |
| LF -> 2B | 2 | 94 | 149 | 1.61 | 1.76 | 0.63 | 19.3 | Yes, once, just before the catch |
| LF -> home | 4 | 237 | 274 | 1.16 | 1.73 | 0.71 | 23.2 | Yes: lands at about frame 100, 2 bounces, then rolls the rest of the way |
| LF -> home | 4 | 238 | 268 | 1.13 | 1.96 | 0.81 | 28.0 | Yes: 2 bounces, then rolls |
| RF -> SS at 2B | 2 | 139 | 190 | 1.37 | 1.85 | 0.77 | 25.4 | Yes: 2 bounces |
| RF -> 3B | 3 | 240 | 307 | 1.28 | 1.73 | 0.71 | 23.2 | Yes: 2 bounces, then rolls |

- Throw speed: 1.7-2.35 true px/frame, but only 1.1-2.2 on screen, because throws along U (toward
  home from the outfield) cover fewer screen pixels per true pixel. Throws to home from the outfield take
  about 4 seconds.
- The launch dZ grows with throw length (0.23 for 108 px, 0.7-0.8 for long throws) and the peak is
  high (23-28 px), so long throws always land about 100 frames in and then bounce and roll.
- Bounce: dZ flips sign and loses about half its size (0.69 down -> 0.40 up; 0.38 -> 0.18). After the
  second bounce dZ settles to a tiny constant and the ball rolls along about 1 px up. Ground speed is
  not reduced.
- Gravity on the ball: dZ drops by 4/256 px/frame every frame (batted balls and throws alike).
- Batted fly ball example: dU +1.45, dH -1.33 px/frame, launch dZ about 0.75, peak about 26 px.
- Fielder run speed (true px/frame, constant in every direction): infielders and catcher **0.50**,
  outfielders **0.5625**. On screen that is 0.25 (straight up/down) to 0.50 (sideways) for infielders
  and 0.28 to 0.56 for outfielders. One exception: the catcher sometimes moves at about 2.2-2.9 while
  resetting between plays.
- Runner speed (true px/frame): 0.48-0.51, different per runner (record `+9` = 0x7A, 0x7E, 0x82
  in one sample). Runners leaving the field move faster (about 2.1).
- Wind-up (state 13) lasts 7 frames between the fielder getting the ball (state 9) and release.
  A fielder holds the ball (state 9) for 8 frames after a catch before winding up, when the CPU
  throws at once.

## Open questions

- **Chasing / controlled fielder**: no single byte held the chasing fielder's number, record address
  or a per-record "chasing" flag across 8 plays (P, LF and CF chases). In WATCH mode both sides are
  computer-controlled, so a "controlled" byte may only be written in human play. Candidates worth
  checking with a human fielding: `$0057-$005A` (one value per play, 0xFF when empty) and the
  `$0348-$034A` group. Record `+D` may be a role (cover a base, back up), not yet decoded.
- Record `+9` run speed: matches the measured speeds exactly, but poking it mid-play had no effect.
  Next test: poke it before the pitch, or poke a runner's `+9`.
- What `$0460` and `$04F0` are (drawn objects that jump to the catch spot; possibly an umpire or
  a marker).
- Whether the throw speed comes from the fielder's arm rating, the distance, or both. Speed fell as
  throws got longer in our sample but true-unit speeds only ranged 1.73-2.35; more samples per
  fielder are needed.
- Exact base coordinates (second base and home plate measured only approximately).
- `$0184` (set to 5/6 during a throw).

## Code

Found with `tools/disasm6502.mjs` (output printed to the terminal only). Bank:address as the CPU sees
it; bank 1 runs at `$A000` (its xref/dis output prints it as `$8xxx`). PRG file offset =
16 + bank x 0x2000 + (addr & 0x1FFF). Routine descriptions are ours.

### Throws (bank 6, fixed at `$C000`)

| Where | What it does |
|---|---|
| 6:`CE63`-`CEA8` | Picks the target base from the (real or virtual) d-pad, stores it in `$00DC`, and copies that base's (U, H) into `$0144-$0147`. |
| 6:`CEBB`-`CF0E` | **Throw speed.** Ball state -> 13 (wind-up). Speed = the throwing fielder's record `+A` x 16 (so 0x20 -> 2.0 true px/frame, 0x1E -> 1.875). The fielder is the one holding the ball (pointer `$62/$63`, set at the catch in 6:`DE09`). A "quick release" bonus of up to +0.5 px/frame (and the same number of angle steps taken off) is added when counter `$C8` is below 4 (exact meaning of `$C8` not decoded); `$BA` (some special play) cancels the bonus. |
| 6:`CF17`-`CF8F` | **Throw arc.** Distance estimate D = 2 x abs(dU) + abs(dH) to the target base. Launch angle = 0x20 + D/32, minus the quick-release bonus (0-4), clamped to 0x21..0x28. The angle unit is 1/32 of a right angle (2.8 degrees), so throws leave at 2.8 to 22.5 degrees. Constants: base 0x20 at file offset `0xCF87`; minimum 0x21 at `0xCF92`/`0xCF9E`; maximum 0x28 at `0xCF96`/`0xCF9A`. |
| 7:`E6CE` | Turns speed `$0138/9` and angles `$013A` (direction on the ground) / `$013B` (elevation) into ball dU/dH/dZ (`$013C-$0141`) using a sine table. dU is halved because one U unit is two H units. Shared with batted balls. |
| 6:`C9A8`-`CA7E` | Ball flight each frame: adds velocity to position, gravity 4/256 on dZ. |
| 6:`CB96`-`CC28` | Bounce: dZ is negated and halved, then clamped; ground speed is not reduced. |
| 6:`C86E`-`C946` | Batted-ball launch (for comparison): speed reduced by the batter's value from `$062A,X` (per-player copy), plus random jitter on dU/dH. |

So **throw speed depends only on the fielder's position slot** (record `+A`, which is loaded from a
fixed table, see Data) and the quick-release bonus, and **throw arc only on distance**. Nothing in the
throw path reads player or team data.

### Catching (bank 6)

6:`DD78`-`DE0F` runs for every fielder each frame. A fielder gets the ball when the ball is 1 to 12 U
in front of him, within 6 H either side, **and less than 12 px above the ground**. A throw that is
higher than 12 px when it reaches the receiver flies over him (that is what happened to the fast
throws in experiment E1). For a **batted ball still in the air** (ball state 3, not a bunt) a random
byte is compared with a per-team value (see Data): if lower, the fielder drops it (fielder state 0x10,
stumble for 48 frames, ball state 14). Otherwise fielder state 4 (has the ball), `$0149` = 1 and
`$62/$63` -> that fielder.

### Fielder movement (bank 6)

- Fielder record `+0` is a **position code**, not draw order: 5 = P, 6 = C, 7 = 1B, 8 = 2B, 9 = 3B,
  10 = SS, 11 = LF, 12 = CF, 13 = RF (9/10 corrected in Task 7, see below) (it indexes the velocity table: slot = code - 5).
- Fielder record `+1` is the **fielder state**, dispatched through a 16-entry jump table at 6:`DA9F`
  (6:`DA8C`). States seen in code: 0 reset to the start position (6:`D973`, which also reloads `+9`
  and `+A` from the position table), 2/3 **move with the d-pad**, 4 has the ball, 8/0xA/0xC/0xE cover
  first/second/third/home (each runs to the base and waits), 9/0xB/0xD/0xF at that base, 0x10/0x11 error
  stumble.
- 6:`DAC3`/`DACC` (states 2/3): direction comes from the **defending side's d-pad byte `$0128`**
  (one of 8 directions from a small table at 6:`DADE`), and 6:`DB8D` turns speed `+9` and that direction
  into the entry in the velocity table `$0199-$01BC` (via 7:`E619`). Velocity is only recomputed when the
  direction changes, which is why poking `+9` mid-run did nothing.
- 7:`EA33` (called at contact from 6:`C997`): **who chases and who covers.** The batted ball's
  ground direction `$013A` is sorted into 6 zones (boundaries 0x30, 0x39, 0x40, 0x48, 0x51), plus a 7th
  row for bunts / special plays. Each row of a 7 x 6 table (in the bank mapped at `$8000` at that time,
  address `$9EE6`) gives the six infield-ish fielders (P, C, 1B, 2B, SS, 3B) a job in `$0092-$0097`:
  0 = chase (state 2), 1-4 = cover that base, negative = stay. 6:`DA45` applies it. **All three
  outfielders always get state 2 (chase).**
- 7:`F99B`: `$0127/$0128` = offence / defence pad. For a computer side the pad is read from a
  virtual controller: `$068E/$068F` or `$069E/$069F`, i.e. byte `+E/+F` of a 16-byte AI record at
  `$0680` / `$0690`.

### Computer fielding AI (bank 1 at `$A000`)

- Bank 1 is the computer-player module (jump table of entry points at `$A000`). The fielding brain
  starts at 1:`A6A9` and keeps its state in the AI record (`$0680`/`$0690`).
- 1:`A726`: every **8 frames** (frame counter `+1` & 7) it re-plans: 1:`A751` predicts where the ball
  will be: ball position + ball velocity x lead frames (1:`ACCE` multiplies). The lead is the time
  left until the ball comes down while it is in the air, and **0 once the ball has landed**
  (`$017C` set): for a grounder the AI aims at where the ball *is*, not where it will be.
- 1:`A80F`-`A879` + 1:`A966`: among the fielders currently in "move with the pad" state, picks the
  one **closest to that point** (distance with U doubled). Exceptions: the pitcher only counts when the
  ball goes up the middle (`$013A` 0x3E-0x42); an infielder is dropped as soon as the ball is further
  from home than he is (it has got past him).
- 1:`A87C`-`A95E`: if that fielder is within 4 px of the point in both axes, the virtual pad is
  released; otherwise the direction from him to the point is rounded to one of 8 and written to the
  virtual pad (`+E`).

**Why the computer's fielders "move together":** the game has one d-pad per side, and every fielder
in the chase state follows it. The AI steers only the one fielder nearest the predicted spot, but the
same pad presses move all the other chasers (always all three outfielders, plus any infielder the zone
table told to chase) in the same direction at the same speed. A human player gets exactly the same
behaviour; it is the game's control scheme, not a bug in the AI.

**Why some routine grounders get no real attempt:** (1) after the ball lands the AI aims at the
ball's current position with no lead, so a 1-2 px/frame grounder runs away from 0.5 px/frame fielders
who head to where it was; (2) the plan is redone only every 8 frames; (3) once the ball is past an
infielder he is no longer a candidate, and only infielders whose zone row says "chase" ever move
toward the ball, so a ball hit to a zone boundary can have the nearer infielder covering a base
instead; (4) the 8-way pad means a chaser on a diagonal path zig-zags.

## Data

| Data | Where | Used by | Per player / team? |
|---|---|---|---|
| Start positions, run speed (`+9`) and throw strength (`+A`) for each fielding position (12 rows of 6 bytes: U, H, speed, arm; 9 positions + 3 alternate spots used on special plays) | bank 6 `$D9FB-$DA42`, file offset `0xDA0B-0xDA52`. Speed bytes at `0xDA0F + 6k`, arm bytes at `0xDA10 + 6k` (k = 0-11) | 6:`D973` reset; 6:`DB8D` run velocity; 6:`CEC4` throw speed | **Per position only.** All infielders and the catcher: same run speed and same arm; all outfielders: one slightly faster speed and slightly weaker arm. Same for every team and player. |
| Fly-ball error chance, 10 values (one per team) | bank 6 `$DA82-$DA8B`, file offset `0xDA92-0xDA9B` | 6:`DDEC` (catch of a batted ball still in the air) | **Per team.** Values are small: an error on 4 to 12 in 256 catchable fly balls (about 1.5% to 4.7%). Indexed by `$0116`/`$0117` (the two teams), choosing the fielding side by `$0115`. |
| Infield job table (chase / cover / stay) by hit direction | `$9EE6` in a swappable bank (7 x 6) | 7:`EA33` | Same for all teams. |
| Player records (16 bytes x 16 players x 10 teams, from file offset 16) and their RAM copies `$0600-$063D` | | The batted-ball launch reads `$062A,X` (batting). Nothing in the throw, catch, run-speed or AI routines above reads them. | No fielding values found. |

Record `+9` (0x80 / 0x90) is the run speed: it becomes the velocity when a fielder starts moving in a
new direction (6:`DB8D`), and it is reloaded from the position table each time fielders reset
(6:`D9DA`), so pokes are lost at the next reset. Changing it means patching the table (or adding
code that writes a per-player value after the reset). Not tested by experiment in this pass.

## Fix experiments

All in memory only (`?patch=`), WATCH mode, distances in true px (U doubled), "in the air" = caught
(ball state 8) with no bounce. Baseline (Task 4, unpatched): 7 throws, 1 short throw bounced just
before the catch, 5 of 6 long throws bounced twice and rolled.

**E1. Stronger arms**: all 12 arm bytes (file `0xDA10 + 6k`) 0x20/0x1E -> 0x28 (2.5 px/frame).
Speeds measured 2.31-2.70 (as predicted). 4 throws: P -> 3B caught in the air (128 frames, angle
0x28); 3B -> 1B (angle 0x26) **sailed over the first baseman** and landed 90 px past the bag; CF -> 2B
(angle 0x27) sailed over second and rolled to behind home plate (257 frames); LF -> 2B play ended
with the ball 9 px up. Verdict: faster throws with the unchanged arc fly over the 12 px catch window.
Speed and arc must change together.

**E2. Higher arc, same speed**: base angle 0x20 -> 0x21 (file `0xCF87`), maximum 0x28 -> 0x2A
(`0xCF96`, `0xCF9A`). 9 throws:

| Throw | Angle | Frames | Result |
|---|---|---|---|
| 3B -> 2B | 0x23 | 30 | in the air, 8 px up |
| 2B -> 1B | 0x23 | 38 | in the air, 7 px up |
| 3B -> 1B | 0x28 | 95 | in the air, 9 px up |
| 1B -> home | 0x27 | 78 | in the air, 11 px up |
| RF -> 2B | 0x28 | 101 | one bounce on the last frame (one-hop) |
| RF -> 2B | 0x2A | 135 | one bounce on the last frame (one-hop) |
| CF -> 3B | 0x2A | 270 | 2 bounces |
| CF -> 2B | 0x2A | 80+ | play ended with the ball 42 px up |
| LF -> 2B | 0x28 | 80+ | play ended with the ball 14 px up |

All 4 infield throws arrived in the air (baseline: the one infield throw bounced). Outfield throws
became one-hops instead of two bounces and a roll; the longest still bounce twice. The two
"play ended" throws may have been going high; a 0x2A maximum may be one step too much.

**E3. Lead the grounder**: AI lead after landing 0 -> 32 frames (file `0x2767`, 0x00 -> 0x20).
Game ran normally for about 2 minutes (5 batted balls), but none was an infield grounder, so no
result. Open.

**E4 grounder tweaks (with throw-arc)**: every run has the throw-arc bytes (`CF87:21,CF96:29,CF9A:29`)
plus the setting below. Lead = file `0x2767`, re-plan mask = file `0x273B`. A watcher read RAM every
browser frame (about 1 game frame). "Infield grounder" = fair ball on the ground (height 0-1 px on two
samples 4 frames apart, within the first 80 frames) at U 108-215. Most grounders **roll in ball state 3**
with height 0 (states 4/5 are only seen after a real bounce); `$017C` (the AI's "has landed" flag) is set
after the first touch, so the post-landing lead does apply to them. "Attempt" = an infielder came within
12 true px of the ball while it was low, or fielded it. "Outs" = fielded by an infielder (then thrown to
first, or 1B stepped on the bag); everything else went through to an outfielder (a hit).

| Setting | Infield grounders | Real attempts | Outs | Notes |
|---|---|---|---|---|
| Baseline (lead 0, every 8 frames), 2 runs | 11 | 9 | 7 | Misses: one through the SS-3B hole (nearest 30 px), one past 1B (18 px). Two balls went through even though 3B got within 6 and 10 px |
| Lead 32, every 4 (`2767:20,273B:03`) | 7 | 2 | 2 | Five through the left side, nearest infielder 14-28 px |
| Lead 32, every 2 (`2767:20,273B:01`) | 3 | 0 | 0 | Nearest 18-27 px |
| Lead 16, every 4 (`2767:10,273B:03`) | 5 | 0 | 0 | Nearest 18-36 px |
| Lead 0, every 4 (`273B:03`) | 7 | 3 | 3 | Nearest on the misses 13-26 px |

Traced one lead-32 miss frame by frame: the infielder nearest the ball's path moved diagonally toward
home plate at full speed instead of across. Straight across would have put him on the ball. Likely cause
(not confirmed): with a lead, the predicted point is well past the infield, so the AI's "nearest fielder"
becomes an outfielder. The shared pad then steers every chaser, infielders included, along that
outfielder's line. Side note: the `$04A0` record stood near third base and `$04B0` at the shortstop spot
on these plays, so the SS/3B labels in the RAM map may be swapped. (Settled in Task 7: they were swapped; fixed above.)

No computer-too-good cases seen: no setting fielded a ball that baseline would have let through.

Conclusion: no tested lead or re-plan setting helped. Every patched setting made fewer attempts than
baseline (5 of 22 grounders vs. 9 of 11), so the grounder bytes are **not shipped**. Small samples, and
grounder placement varied a lot between runs. A real fix needs the AI to pick the infielder by intercept
(who can reach the ball's path first) rather than by distance to a single point.

**E5 throws retune (owner feedback)**: "Third base can't throw in the air to first, catcher can't throw in the
air from home to second, first can't throw in the air to third."

*Model.* A throw-only simulator (throwaway script, not in the repo):
- Speed = arm (record `+A`) x 16 + quick-release bonus b x 32, where b = 0-4.
- Old angle = base + (2|dU| + |dH|)/32 - b, clamped. The routine 7:`E6CE` turns it into dZ = speed x sin and
  ground speed = speed x cos, using the game's 33-entry sine table (bank 4 `$9F10`, about 256 x sin(k x 2.8 deg)).
- Each frame Z += dZ, then dZ -= 4/256. Release at 6.5 px. A bounce flips dZ and halves it.
- The catch needs Z < 12, with the ball within 12 px of the receiver.
- Coordinates used: the base table at 6:`CEAB` (U, H): 1B (158,496), 2B (214,384), 3B (158,272), home (102,384).
  Fielder start spots come from the position table.

*Validation against measured throws (E2, all speed 2.0).*

| Throw | Predicted height | Measured height |
|---|---|---|
| 3B -> 2B | 8.4 | 8 |
| 2B -> 1B | 6.5 | 7 |
| 3B -> 1B | 9.5 | 9 |
| 1B -> home | 12.0 | 11 |
| RF -> 2B | one-hop on the last frame | one-hop on the last frame |
| Task 4 LF -> home | peak 23 px, lands about frame 100 | the same |

*Why throws still bounced.*
1. **Quick release.** `$C8` counts frames since a new d-pad press (reset at 6:`CE57` from `$012A`, the newly
   pressed buttons). Pressing A within 4 frames of the direction you aim with gives up to +0.5 px/frame of speed
   and takes up to 4 angle steps off, so human throws come out flat.
2. **Coarse angle steps.** One angle step moves the arrival height by about distance x 0.049: about 10 px on a
   3B -> 1B throw, 13 px on C -> 2B. The catchable band is only about 11 px.
3. **Distance estimate.** 2|dU| + |dH| overestimates diagonal throws by up to 41%.

With the previous throw-arc bytes (base 0x21, maximum 0x29), the model predicts:
- No bonus: 3B -> 1B and C -> 2B bounce once. 70% of a 135-case grid of infield throws (each fielder's spot
  +-16 U / +-24 H, to each plausible base) arrive in the air.
- Full bonus: 3B -> 1B, 1B -> 3B and C -> 2B all bounce. 47% arrive in the air.

These are exactly the owner's three throws. The best combination of bytes alone (base, minimum, maximum, the
distance shift, arm speed, quick release) reached 83%, so the angle code was replaced (owner approved).

*New arc routine* (our own 6502 code, 126 bytes over the old angle code at 6:`CF17`-`CF94`, file
`0xCF27`-`0xCFA4`; nothing outside it branches in; see `src/patches/throw-arc.js`):
1. Elevation is set flat and 7:`E6CE` sets the ground velocity.
2. Distance d = max(|dU|, |dH|/2) + min/4, in 2 px units.
3. The routine counts how many times the actual speed (`$0138/9`) fits in d. Each count is 2 frames of flight.
4. dZ = (count - 2) x 4/256, capped at 0x3F counts.

Gravity x frames / 2 brings the ball back to about release height at the base, whatever the speed. The
"- 2" aims slightly short, because a receiver facing a throw coming down the field takes it up to 12 U early.
The quick-release bonus stays: it now only makes the throw faster, and the arc follows. Arms changed in
the position table: infield and catcher 0x20 -> 0x30 (3.0 px/frame), outfield 0x1E -> 0x2C (2.75).

Predicted with the new routine (no bonus / full bonus):
- All 175 infield grid cases arrive in the air, at 1.9-7.9 px. The model ignores the early catch, so real
  heights come out about 1 px higher.
- Average peak is 13 px, against 18-22 before.
- 3B -> 1B 8.1 / 7.9 px, C -> 2B 8.6 / 8.3 px, 1B -> 3B 8.1 / 7.9 px (version without the -2).
- Outfield: no throw over the receiver. Most arrive in the air or on one hop. Only very deep CF (U about 380 or
  more) to home bounces twice.
- The peak is at most about 38 px.

*Emulator verification* (WATCH mode, `?patch=` with the module's bytes, about 15 minutes of play over two
runs). The first run used the routine without the "- 2".
- **First run:** 6 throws. CF -> 2B was caught at 11.7 px (early catch), which prompted the "- 2". The other
  5 were caught at 6.4-8.5 px, or one-hopped from deep CF (U 362) to third.
- **Final version:** 42 throws (17 infield, 23 outfield, 2 test set-ups). The table shows the infield throws (some rows cover two):

| Throw (from U/H) | Speed | dZ predicted = measured | Arrival predicted | Arrival measured |
|---|---|---|---|---|
| 3B -> 1B (151/301), bonus 3 | 3.375 | 0.438 | 6.5 | 7.3, in the air |
| 3B -> 1B (150/302) | 3.0 | 0.500 | 7.0 | 7.4, in the air |
| 3B -> 1B (149/309) | 3.0 | 0.469 | 6.5 | 6.6, in the air |
| SS -> 1B (199/341) | 3.125 | 0.406 | 5.6 | 5.7, in the air |
| SS -> 1B (194/342) | 3.0 | 0.422 | 6.5 | 6.9, in the air |
| SS -> 1B (207/327) | 3.0 | 0.484 | 6.0 | 6.6, in the air |
| SS -> 1B (210/382) | 3.0 | 0.344 | 4.5 | 7.9, in the air |
| 1B -> 3B (154/493), twice | 3.0 | 0.563 | 7.1 | 6.9, in the air |
| 1B -> 2B (142/479) | 3.0 | 0.406 | 5.2 | 5.1, in the air |
| P -> 1B (131/384), (132/386) | 3.0, 3.25 | 0.297, 0.266 | 6.2 | 6.6, 6.8 |
| 2B -> 1B (197/432) | 3.125 | 0.203 | 5.5 | 7.2 |
| SS -> 3B (198/333) | 3.125 | 0.203 | 5.5 | 6.3 |
| 2B -> home (227/416) | 3.25 | 0.594 | 6.5 | 7.5 |
| SS -> home (210/382) | 3.0 | 0.531 | 5.4 | 6.4 |
| Catcher spot -> 2B (84/384), slower outfield arm | 2.75 | 0.719 | 6.5 | 5.5, in the air (peak 23) |

The last row is a test set-up: an outfielder holding the ball was moved to the catcher's spot, and the
catcher was moved out of the way.

- **Infield:** all 17 infield throws were caught in the air, at 5.1-7.9 px, peaks 8-18 px.
  The launch dZ matched the model exactly every time.
- **Outfield:**
  - 16 caught in the air (1.7-11.5 px; the high ones were cutoff men taking a descending ball early).
  - 3 one-hops from deep (RF 308/561 -> 3B, RF 303/616 -> 2B, CF 359/300 -> 3B).
  - 1 throw from CF 384/356 -> home, the deepest case, bounced twice, as predicted.
  - 2 plays ended with the ball still in the air (state 0, as in the baseline and E2).
  - 1 LF -> 3B throw (240/255, low, peak 13) rolled past third. Nobody took it at the bag; not explained.
- **Quick-release bonus:** zeroing `$C8` from the page did not force the bonus reliably (the game counts it up
  between our pokes), but the computer got bonus throws on its own. All 7 infield bonus throws (3.125-3.375 px/frame)
  were caught in the air.
- No throw flew over its receiver, and the game played on normally into the 9th inning.

**E6 faster runners (owner feedback)**: "We might need to increase runner speed to account for stronger throws,
without changing baserunning decision logic significantly."

*Where runner speed comes from.*
- **Per player.** Byte 13 of each hitter's player record is a run-speed rating (0x76-0x94 for hitters). The batter's
  record is copied to `$0620+` / `$0630+` (batting side by `$0115`); `$062D` held the leadoff hitter's byte 13 live.
- **Batter:** 6:`D0FF` copies `$062D,X` into the batter record `+9`.
- **Runners:** 5:`8BDF` copies `$062D` into `$B6` as the batter reaches base, and the next bytes `$B7`/`$B8` follow
  the runners along. 6:`D8CB` reloads each runner's `+9` from `$B6,X` before every pitch.
- **Movement:** 6:`D146` (forward) and 6:`D15A` (back to a base) add or subtract `+9` / 256 to H every frame. The
  base paths are in H (U is worked out from H). Home -> first is 112 H.
- **Lead-off:** 6:`D8D7` sets it from the rating (3/16 of it). The "stop at the lead spot" checks compare H with fixed
  values, so a runner must never step more than 1 px a frame (speed below 0x100).
- **Special case:** some runners (home-run trot / leaving the field) get `+9` = 0xFF (written from bank 1, 1:`8A10`).

*Decision logic.*
- Computer runners (bank 1 `$85F9`-`$8678`) go or hold from runner state, ball state, who has the ball, the throw
  target `$0184`, outs `$011E` and fixed H positions. Nothing compares runner speed with throw time.
- The computer's choice of base to throw to (1:`8A58`-`8C9A`) uses only which bases are occupied.
- The only decision that reads a speed: the computer steals (50%) with a runner on first only when his rating `$B6`
  is 0x90 or more (1:`8113`).
- So scaling the rating where it is loaded would turn every hitter into a base stealer and lengthen lead-offs.
  Scaling only inside the two movement routines leaves every decision input unchanged.

*Measurements (throw-arc on, WATCH mode, about 12 minutes).*
- **Margin** = frames the runner still needed when the ball was caught at the base (positive = out).
- **Old throws** = flight x 1.5 (2.0 -> 3.0 px/frame).
- **k needed** = the runner speed-up that gives back the margin of the old throws with the old speed. Runner speed is
  constant, so time scales as 1/k.

| Play | Rating | Flight | Old throws | New throws | x1.1875 | x1.25 | k needed |
|---|---|---|---|---|---|---|---|
| Outfield -> home, runner from 3B | 0x78 | 135 | -62 (safe) | +5 (out) | -31 | -41 | 1.41 |
| Throw to 2B, runner from 1B | 0x7A | 62 | -30 (safe) | +1 (out) | -29 | -37 | 1.20 |
| Throw home, runner from 3B | 0x78 | 106 | 59 | 112 | 76 | 66 | 1.30 |
| Short infield throws -> 1B (4 plays) | 0x78-0x8C | 29-40 | 80-104 | 94-123 | 62-88 | 53-79 | 1.08-1.12 |
| SS/3B -> 1B (2 plays, run with x1.25 poked into RAM) | 0x7A-0x7C | 61-63 | 76-82 | about 107 | | 61-66 | 1.15-1.16 |

- Grounders at first are not close plays even with the old throws: outs by 1.5 s or more.
- The plays the faster throws really changed are long throws (outfield, steals). The model puts a catcher -> 2B steal
  at k about 1.31: the throw saves about 43 frames on a run of about 180 from the lead.
- No single factor fits every play. x1.1875 (+3/16) was chosen (owner approved): infield outs stay comfortable, long
  throws and steals get back about half to two-thirds of what they lost.

*Fix* (`src/patches/faster-runners.js`, our own code):
- A 29-byte helper at bank 7 `$EEC4` (file `0xEED4`) returns the runner's speed (`+9`) x 19/16
  (speed + speed/8 + speed/16), or 0xFF if that would reach 0x100. So 0xFF stays 0xFF, and the step is never more
  than 1 px. It keeps X.
- 6:`D146` now begins with `JSR $EEC4; NOP` (file `0xD156`).
- 6:`D15A`-`D164` became `JSR $EEC4; EOR #$FF; LDY #7; SEC; ADC ($36),Y; NOP` (file `0xD16A`): fraction minus
  scaled speed, with the borrow in carry for the game's own high-byte subtract after it.
- Ratings, lead-offs, the steal check and all decision code are untouched.
- **Free space check:**
  - Bank 7 is the last 8 KB PRG bank, which MMC3 always maps at `$E000`, so the JSR is safe from bank 6.
  - `$EEC4`-`$EFDB` is 280 bytes of 0xFF between a routine's RTS and the reset code.
  - A scan of every bank found no branch, jump or absolute reference into it that is real code (the hits were data
    or misaligned bytes).
  - In-memory test: the rest of the region (`$EEE1`-`$EFDB`) was filled with 00 (BRK) during the verification run
    below; nothing broke.

*Emulator verification* (throw-arc + faster-runners + BRK fill, WATCH mode, about 5 minutes, into the 2nd inning,
both teams scoring):
- **Measured runner speed = the formula on every run:** 0x76 -> 140, 0x78 -> 142, 0x7A -> 144, 0x7C -> 146,
  0x7E -> 148, 0x80 -> 152, 0x82 -> 154, 0x8A -> 163, 0x8C -> 165 (1/256 H per frame). Thousands of 10-frame
  windows, on all four base paths.
- **Runners going back** (2B -> 1B, 3B -> 2B, home -> 3B) moved at the same scaled speeds.
- **0xFF runners** (home-run trot) still move at exactly 1 px/frame.
- **No stuck runners.** The only pauses in a running state were runners holding at the lead spot during fly balls,
  and runners frozen when the third out ended the inning, as the game does anyway.
- **Margins** at the base with the fix, against old throws with old speed:

| Play | Now | Old throws, old speed |
|---|---|---|
| SS/3B -> 1B | 51, 69 | 49, 71 |
| Infield -> 1B | 2 | 18 |
| Throws home | 69, 31 | 80, 34 |
| Long outfield throw home (flight 137) | 9 (out) | -28 (safe) |

## Fixability

| Problem | Cause | What a fix would change | Effort | Risk |
|---|---|---|---|---|
| Throws rarely arrive in the air (fixed in E5) | Arc = distance/32 steps, capped at 22.5 degrees, minus a quick-release penalty; catch window only 12 px high; speed 2.0 px/frame | 3 bytes (E2: base angle +1, cap 0x2A) makes infield throws arrive in the air. Better: also scale the angle with distance more steeply, or compute it from speed and distance; optionally raise speed and lower angle together | Small (E2 bytes) to medium (new arc formula in free space) | Low for E2 (throw timing unchanged: bounces never slowed the ball). Raising speed alone (E1) causes throws over the receiver's head |
| No defensive ratings | Run speed and arm come from a per-position table; only fly-ball error rate is per team; player records hold nothing for fielding | Add per-player values: after the reset (6:`D973`) overwrite `+9` / `+A` from a new per-player table or from unused bits in the player records; per-team error values already exist and can simply be edited | Medium (new code in free ROM space + data for 160 players); small for team error rates | Medium: changes balance; must find free space in the fixed bank or bank-switch |
| Odd computer fielding: move together | One d-pad per side moves every chasing fielder; all 3 outfielders always chase | Give the AI a per-fielder path: e.g. put non-selected chasers into a "go to own spot" state, or set only the chosen fielder to state 2 | Large (new AI and fielder-state code) | High: shared with human play; touches the core fielding loop |
| Odd computer fielding: no attempt on routine grounders | No lead after the ball lands, re-plan every 8 frames, infielders dropped once passed, zone table decides who chases | Lead after landing (1 byte, E3, untested); re-plan more often (`AND #$07` at file `0x273B`, 1 byte); intercept-point maths instead of fixed lead | Small (bytes) to medium (intercept code) | Low-medium: may make the computer much better at defence than a human with the same pad |

## Open questions (Task 5)

- E3 (grounder lead) needs a sample with infield grounders; also try the 8 -> 2 frame re-plan.
- Which `$DA82` entry is which team (order of `$0116/$0117` values).
- What `$BA`, `$BB`, `$B3`, `$011A` are (they select bunt / special rows and the alternate positions).
- Exact catch window for a fielder waiting at a base vs. one running.
- Whether the throws that "end the play" in mid-air (state 0) are outs decided before the catch.

## Owner decisions (checkpoint, 2026-12-23)

- Build: (1) throws carry (arc fix), (2) computer grounder tweaks, (3) defensive ratings (per-player run speed and arm,
  team error rates).
- Instead of fully independent fielders: an assisted control like modern games. The game picks the fielder who should
  play the ball, the human controls only that fielder, and the others move on their own to their positions or bases.
  Planned last, after its own short investigation.

## Ratings fix design (Task 7)

Goal (owner): every fielder plays with his own run speed, arm and error tendency instead of one value per
position. First data: R.B.I.'s own rosters, rated from BaseballSim's real fielding numbers for those player-seasons.
Later the same ROM tables are filled from the team patch (any team-season). Design only; no fix code yet.

Evidence below comes from the disassembler (terminal only) and one WATCH-mode session with the current throw-arc and
faster-runners bytes plus a BRK fill of the proposed free space (about 9 minutes of play, see 5). Port 5191 was
already taken by another server, so this session ran its own Vite on 5194.

### 1. Where +9 / +A are set, and the hook point

- **Only writer for fielders:** 6:`D973` (fielder state 0, "reset to start spot"). It picks the position-table row
  (row = code - 5; P with `$BA`, 1B with `$B3`, 2B with `$BA` use the alternate rows 9-11), writes U/H, clears the
  fractions, then `+9` from `$D9FF,X` (6:`D9D8`-`D9DD`) and `+A` from `$DA00,X` (6:`D9DF`-`D9E4`), with X = row x 6. It
  ends with `JMP $DA43`, which hands out the job for this play (chase / cover / stay) in the same frame. A byte-pattern
  scan of every bank found no other store to a fielder's `+9`; the other `+A` stores (6:`D069`-`D96E`) are all in the
  runner routines (records `$0400`-`$0430`), where `+A` means something else.
- **When it runs (live):** fielder records are made once and then sent back to state 0 for every play: at contact
  for the seven fielders (the first frame of a batted ball already shows them in states 2/8/0xA/...) and before every
  pitch for the catcher. Watched over 20+ plays: each new play started with the table values again even after we had
  poked other values into the previous play. `$0115` (batting side) does not change during a play, so the reset always
  sees the right fielding team.
- **Readers:** `+9` is read when a chaser starts or changes direction (6:`DAC9` -> 6:`DB8D`, 6:`DBBD` -> 6:`DB8F`) and by
  the cover-a-base states (6:`DC10`, `DC5E`, `DC7E`, `DCBE`). `+A` is read only by the throw (6:`CEC4`, from the fielder
  holding the ball, `$62/$63`). So values written at reset reach every later use.
- **Override test (live, RAM pokes):** on the first frame of each batted ball we set every fielder's `+9` = 0xA0 and
  `+A` = 0x38. The velocity table then held magnitude 160 (= 0xA0) on all 600 samples taken after the first play (128 /
  144 before), and every throw left at 0x380 (3.5 px/frame) and was caught in the air at 5-9 px. So writing per-player
  values right after the reset works for both speed and arm.
- **Hook:** replace the 14 bytes at 6:`D9D8`-`D9E5` (file `0xD9E8`-`0xD9F5`) with `JSR RATE` + 11 NOPs (or
  `JSR RATE; JMP $D9E6` + filler). RATE first does exactly what the replaced bytes did (table values into `+9`/`+A`,
  X still = row x 6), then looks up the player and adds his deltas. Nothing after 6:`D9E6` uses X; `$23` is already
  scratch here (6:`D9AD`).

**Which roster slot plays each position.** The game has no position data at all: the 16-byte player records hold
name, hand, batting values and run speed only, no ROM table maps batting order to positions (a scan for
permutation tables found none), and the fielders on screen are anonymous. What the game does have is `$0640`/`$0650`
(batting-order spot 1-9 per roster slot, moved to the new player on a pinch hitter or pitching change). So the design
supplies the missing piece as our own data: per team, **which batting spot plays C, 1B, 2B, 3B, SS, LF, CF, RF**
(8 bytes). The pitcher is always spot 9 (R.B.I. has no DH; a pinch hitter for the pitcher is followed by a new pitcher
who takes spot 9). A pinch hitter inherits the spot, and so the position, of the man he replaced, which matches how
the game already treats him. Lookup for a fielder record:

1. p = code - 5 (0 = P ... 8 = RF; codes 5-13 only).
2. Fielding team = `$0117` if `$0115` = 0, else `$0116` (as the error code at 6:`DDDE` does). Lineup base =
   `$0640 + ($0115 XOR $10)`.
3. Spot = 9 for p = 0, else POSMAP[team x 8 + p - 1].
4. Scan the 16 lineup bytes for that spot -> roster slot s. Not found (should not happen) -> keep the table values.
5. Index i = team x 16 + s (0-159) into the rating tables.

Live check: the Ca vs Dt game showed `$0640` = spots 1-8 on slots 0-7 and 9 on slot 15, `$0650` = 1-8 on slots 0-7 and 9
on slot 12, `$0116`/`$0117` = 0/2.

### 2. Errors

- The only error the game has is the drop at 6:`DDEC`: when a fielder takes a **batted ball still in ball state 3**
  (not yet bounced) and `$BA`/`$BB` are clear, a random byte (7:`EE67`) is compared with the fielding team's byte at
  `$DA82,X` (file `0xDA92`, X = team 0-9); lower = drop (fielder state 0x10, 48-frame stumble, ball state 14). Ball state 3
  includes grounders that have not taken a real bounce (most rollers, see E4), so it covers flies, liners and many
  grounders, but never a thrown ball.
- **Team order** (settles the Task 5 open question): the index is the team number, so `0xDA92 + n` belongs to team n
  in team-select order: Ca 10, Bo 7, Dt 12, Mn 10, Ho 8, NY 11, SL 11, SF 9, Am 6, Na 4 (out of 256: 1.6%-4.7%).
- No throwing errors and no fumbled grounders after a bounce exist: the other random calls (6:`C7F1`, `C90D`-`C95E`,
  5:`9924`, 7:`F04C`, 7:`F594`) are batted-ball direction, launch jitter, pitching and RNG churn. Adding throwing errors
  would be new game behaviour, not a rating; left out.
- Two drops were seen early in the session (Dt fielding, team value 12).
- **Hook:** replace `CMP $DA82,X` at 6:`DDEF` (3 bytes, file `0xDDFF`) with `JSR ERRCHK`. ERRCHK: push the random
  byte and X; threshold = `$DA82,X` (team default) into `$24`; run the lookup; if the player's error byte is non-zero
  it replaces the threshold; pull X and the random byte; `CMP $24`; RTS (carry is the answer, exactly as before; `$23`/
  `$24` are already scratch in this routine at 6:`DD84`/`DDA3`).

### 3. Values

BaseballSim per-player ratings (`batting.csv`, 1986-87 regulars): `Speed` (20-99, 70 = average), and per position
dictionaries `Range`, `Arm`, `Fielding` (20-99, 70 = average for range and fielding, about 15 per standard
deviation by construction). Arm scales differ by position: outfield median 50 (assists-based), catchers about 72
(CS%), 1B and 3B are capped at 70. A value of exactly 35 is BaseballSim's placeholder for a position the player did not
really play. Pitchers have no fielding ratings (`pitching.csv`).

Store **signed deltas** from the position default, not absolute bytes, so that the same player value works at any
position (pinch hitters, alternate rows) and 0 means "unchanged":

- **Run speed:** z = 0.7 x zRange + 0.3 x zSpeed, where zRange = (Range[pos] - 70) / 15 and zSpeed = (Speed - 70) / 15,
  clamped to -2..+2. Delta = round(8 x z), so -16..+16 / 256 px per frame: infield 0x70-0x90 (0.44-0.56, -12.5% to
  +12.5%), outfield 0x80-0xA0 (-11% to +11%). The game's move code takes any 8-bit speed (16-bit maths in 7:`E619`).
- **Arm:** z = (Arm[pos] - mean[pos]) / sd[pos], with mean and sd per position over the same league-season pool
  (because the scales differ), clamped to -2..+2. Delta = round(4 x z), so -8..+8 / 16 px per frame: infield and
  catcher 0x28-0x38 (2.5-3.5 px/frame), outfield 0x24-0x34 (2.25-3.25). With the quick-release bonus the fastest throw
  is 4.0.
- **Error:** z = (Fielding[pos] - 70) / 15; byte = clamp(round(8 x 1.6^(-z)), 3, 20) out of 256 (8 = 3.1% is about the
  current team average; best fielders 1.2%, worst 7.8%). 0 = use the team byte.
- **No real data** (pitchers; a player whose only rating at his R.B.I. position is the 35 placeholder, e.g. a DH
  forced to play the field): speed delta from Speed alone (zSpeed x 8 x 0.5), arm 0, error 0 (team value). Open
  question for the owner whether such out-of-position players should get a penalty instead.

**Arc routine across the range (E5).** The launch dZ comes from how many times the actual speed (`$0138/9`) fits in the
distance, so the arrival height does not depend on the speed. The only speed effect is the 0x3F-count cap: at 2.25
px/frame the longest infield throw (1B <-> 3B, about 120 distance units) needs about 53 counts, under the cap, so all
infield throws still arrive in the air; long outfield throws from weak arms reach the cap sooner and arrive on one hop
(as deep CF does today, and as in real baseball). The catch window was fine at 3.5 px/frame (test above: caught at 5-9
px); 4.0 (best arm plus bonus) should be checked in the implementation test.

**E6 runner helper.** It is called only from the runner movement routines 6:`D146`/`D15A` and reads runner records;
fielder `+9` never passes through it, and the ratings change nothing in the runner bytes (`$B6`-`$B8`, `$062D`).

### 4. Matching R.B.I.'s rosters to BaseballSim

Read locally from the ROM (terminal only; nothing copied): the 16 names per team are 6-letter abbreviations, often
without vowels, plus initials for some. Matched by first letter + letter subsequence of the surname, limited to the
right franchise (or league for the all-stars), then the season chosen by which year's roster explains the whole team:

| Slot | Team | Season | Notes |
|---|---|---|---|
| 0 | Ca | 1986 CAL | 5 players only on the 1986 roster |
| 1 | Bo | 1986 BOS | one bench player exists only in 1987 (use his 1987 season) |
| 2 | Dt | 1987 DET | |
| 3 | Mn | 1987 MIN | |
| 4 | Ho | 1986 HOU | both years fit; 1986 has the fuller seasons of the bench |
| 5 | NY | 1986 NYN (Mets) | |
| 6 | SL | 1987 SLN | |
| 7 | SF | 1987 SFN | |
| 8 | Am | 1987 AL all-stars (various teams) | |
| 9 | Na | 1987 NL all-stars (various teams) | |

Every one of the 160 slots matched one player (a few names needed the franchise or league to separate two
candidates; one all-star needed a manual pick). Starter positions come from an assignment over the 8 starters that
prefers each player's BaseballSim primary position, then any position he has a rating for; every team gets a full C-RF
set. Forced choices: Bo's and Am's DH-type hitters go to the open outfield spot (Bo CF, Am RF), Am's 3B is a 1987 1B who
had played 3B, and two left fielders move to RF/CF where the team had two.

The committed data (in the fix, not here) will be our own: a JSON mapping `team slot -> roster slot -> BaseballSim
playerID + season`, the 8-byte position map per team, and the computed bytes. A test fixture may list players by ID;
no names or bytes from the ROM.

### 5. Space

- Bank 6 has no free space. Bank 7 (always mapped at `$E000`, so reachable from bank 6 whatever is in `$8000`/`$A000`)
  has two runs of 0xFF: `$EEE1`-`$EFDB` (251 bytes, after the E6 helper) and **`$FDF0`-`$FFF9` (522 bytes)**, just
  before the vectors (`$FFFA`: NMI `$F05B`, reset/IRQ `$F000`).
- Reference scan (every bank, every instruction whose operand falls in either range): 20 hits, all in data, none real
  code: jump-table bytes at 7:`F4BE`, an inline text string after `JSR $F40F` at 5:`962F`, misaligned bytes in data in
  banks 0 and 4 (including one on the `$FFFE` vector), data at 7:`FBEB`, and the 8 bank-0 hits on `$EEEC` already noted in E6.
- In-memory test: both ranges filled with 00 (BRK) together with the throw-arc and faster-runners bytes, about 9
  minutes of WATCH play (about 33,000 frames, Ca vs Dt into the bottom of the 3rd: about 40 balls in play, about 20
  throws, two drops, four half-inning changes): no crash, no hang. (E6 had already run `$EEE1`-`$EFDB` filled.)

Layout (520 bytes of tables + about 130 bytes of code):

| Bank 7 | File | Size | Content |
|---|---|---|---|
| `$FDF0`-`$FE8F` | `0xFE00` | 160 | SPEED delta, signed, index team x 16 + slot |
| `$FE90`-`$FF2F` | `0xFEA0` | 160 | ARM delta, signed |
| `$FF30`-`$FFCF` | `0xFF40` | 160 | ERROR byte, 0 = team value |
| `$FFD0`-`$FFF9` | | 42 | spare |
| `$EEE1`-`$EF30` | `0xEEF1` | 80 | POSMAP: per team, batting spot (1-8) of C, 1B, 2B, 3B, SS, LF, CF, RF |
| `$EF31`-`$EFDB` | `0xEF41` | up to 171 | code: FIND (about 55 bytes), RATE (about 35), ERRCHK (about 25) |

Speed and arm deltas are added to the table value with a clamp (speed 0x40-0xF0, arm 0x20-0x40) so a bad byte can never
make a fielder stop or a throw too fast to catch.

### 6. Scope

The hook writes only `+9`/`+A` of fielder records and changes one comparison threshold. Computer and human fielders go
through the same reset and the same catch code, so both get their ratings. The computer's fielding AI picks fielders
by distance only (1:`A80F`), and nothing in the baserunning or throw-choice logic reads fielder speed or arm (E6), so
no decision logic changes. The R.B.I. batting values and runner speeds are untouched.

### How the app fills it

- New fix `src/patches/defense-ratings.js` (switchable, CRC-gated like the others): the code patches (hook at
  `0xD9E8`, `0xDDFF`, routines at `0xEF41`) plus table patches built from data.
- R.B.I. rosters: `data/rbi-ratings.json` (built offline from BaseballSim by a script, as `scripts/build-teams.mjs`
  does): per team slot, the season, the 16 playerIDs, the position map and the three byte arrays.
- Team patch (later): the same builder runs on whatever team-season the app writes into a slot: position map from the
  lineup it builds (it already knows each starter's `Pos`), deltas from the same formulas. Only the table bytes change.

### Test plan

- Unit (vitest): formulas (z clamps, rounding, byte ranges, 35 placeholder rule, pitchers -> 0); every team has a full
  position map with distinct spots 1-8; tables are 160 bytes each; patches stay inside the reserved ranges and the
  hook bytes; the code assembles to the documented size and leaves `$FFFA`+ alone.
- Emulator, WATCH mode, with all three fixes: after each batted ball, `+9`/`+A` of every fielder = table value + his
  delta (computed in the page from `$0640`/`$0650`, `$0115`-`$0117` and the JSON); after a pinch hitter or pitching change
  the new player's values appear on the next play; both half-innings; throw speed `$0138` = arm x 16 (+ bonus); all
  infield throws still caught in the air (including the 0x38 + bonus = 4.0 case); with one player's error byte poked to
  0xFF, every state-3 catch by him is a drop and nobody else's.
- Owner phone sign-off: feel of fast vs slow outfielders and strong catcher arms on steals.

### Risks

- Balance: faster fielders and stronger arms make the defence better on average only if the deltas are skewed;
  centring on each position's league mean keeps the average where it is now.
- Position map is our invention; a wrong map only changes which ratings a fielder gets, never breaks play.
- Bank 7 space near the vectors: a later fix that needs space must use the spare 42 bytes or a swappable bank.
- Per-player errors use the fielding-percentage rating, which mixes range and hands; a quick-to-the-ball fielder with
  many chances can look worse than he was.

## Owner decision: lower default arms (2026-12-24)

The owner found the E5 arms (3.0 infield/catcher, 2.75 outfield) on the strong side and set the average arm to
2.5 px/frame, keeping the E6 runner speed (+19%) unchanged. Defaults are now 2.5 px/frame infield/catcher (0x28)
and 2.25 outfield (0x24). The E5 routine keeps arrival height independent of speed, so throws still arrive in the
air, with higher arcs (the model put 95% of infield throws in the air at 2.0 and 100% at 2.5). Close plays now
favour runners more than the E6 balance. The ratings fix (Task 7 design) centres on these defaults; its weakest
arms need a floor (about 2.0 infield) so throws don't become rainbows.
