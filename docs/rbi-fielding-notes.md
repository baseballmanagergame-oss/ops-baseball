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

## Assisted fielder control design (Task 8)

Owner request: "a system similar to more modern games where it assists by identifying which fielder should be in
control then you control that fielder might be ideal." Design only; no fix code yet. Evidence comes from the
disassembler (terminal only) and one WATCH-mode session (own Vite on port 5196, shipped throw-arc + faster-runners
bytes plus the experiment bytes below, about 17,000 frames over two page loads, both half-innings, about 30 batted balls).

### 1. How control works today (verified in code)

- **Fielder states** (record `+1`, jump table 6:`DA9F`, 18 entries): 0 reset (6:`D973`), 1 hand out this play's job
  (6:`DA43`), 2 start chasing (6:`DAC3`: sets state 3, computes the diagonal velocity entry with 6:`DB8D`), 3 chase
  (6:`DACC`), 4/5 has the ball (6:`DE7F`/`DE8B`), 6/7 a short animation state (6:`DEBD`/`DEF1`, counts `+B` down and
  then goes back to the state kept in `+D`), 8/A/C/E start covering 1st/2nd/3rd/home (aim at the base with 7:`E5AB`..
  `E5B7` + 7:`E809`, exact angle, then the velocity entry), 9/B/D/F run to that base and wait there (receive throws,
  hand over to state 4 when the fielder there gets the ball), 0x10/0x11 error stumble (ends in state 2: back to chasing).
- **Job at contact** (6:`DA43`): codes 11-13 (outfielders) always get state 2; codes 5-10 (P, C, 1B, 2B, 3B, SS) take
  their job from `$0092 + code - 5` (filled by 7:`EA33` from the zone table): 0 = chase, 1-4 = cover that base,
  negative = stay put. Observed: every normal play had the pitcher, one infielder and the three outfielders chasing,
  the other three infielders covering 1st/2nd/3rd (bunts and special plays use the 7th row).
- **The one place a chaser reads the pad**: 6:`DACC` loads `$0128` (3-byte `LDA $0128`), masks the low 4 bits; zero ->
  stand (6:`DAF1`, pose only); else 6:`DADE` turns the 4 bits into one of 8 directions (stored in `+8`), then 6:`DB25`
  moves him one step. Pad bits as the game uses them: 8 = up the field (+U), 4 = down (-U), 2 = left (-H), 1 = right
  (+H); diagonals are the sums. In both branches the catch test 6:`DD78` runs afterwards (while nobody holds the ball,
  `$0149` = 0), so a fielder who stands still can still catch a ball that comes to him.
- Other `$0128` readers: 6:`CE65` (throw target, from the ball's "held" state), 6:`DE53` (pose), 6:`DE92` (B + direction
  while holding the ball = run to that base: state 8/A/C/E with the ball), 6:`C1C8`/`C1F1` and bank 5 (pitching). None
  of them is in the chase path.
- **No fielder switching exists.** In the chase the defence's A and B buttons are not read at all: `$012A` (new
  presses) is read only while pitching (6:`C1AE`/`C1C3`), by the ball's "held" handler (6:`CE50`/`CE5B`, A = throw) and
  by the holder (6:`DE8B`, B = run). The human simply moves every chaser at once. So A or B is free during the chase
  for an optional "switch fielder" button.
- **Who throws after a catch** is decided by the ball, not by the pad: the catcher of the ball becomes `$62/$63`
  (6:`DE09`), goes to state 4/5, and the throw (6:`CE63`-) uses `$62/$63` and the pad direction. Nothing in that path
  looks at which fielder was "controlled", so a new control scheme cannot break throwing as long as it only touches
  states 2/3.
- **Controller type per side**: 7:`F99B` fills `$0127/$0128`. The fielding side's type byte is `$C6` when `$0115` = 0,
  else `$C5` (set from a per-mode table by bank 5 at the menu). 0 = human pad; non-zero = computer (the AI's virtual
  pad, `+E` of the AI record), but a real pad press on that side's controller overrides it. WATCH mode had `$C5` =
  `$C6` = 1. The AI itself runs each frame only for a side whose byte is non-zero (7:`F938`-`F95F`, bank 1 mapped at
  `$A000` with 7:`F28A`, restored with 7:`F2AE`), before the pads are read and before the object updates.
- **Computer AI pick** (bank 1, prints as `$8xxx`, runs at `$A000`): AI record = `$0690` (`$017D` = 0) or `$0680`
  (`$017D` = 1). Every 8 frames 1:`A751` predicts a point (`+5..+8`), then 1:`A80F`-`A879` walks the fielder pointers
  `$6E`-`$7F` (P, C, 1B, 2B, 3B, SS, LF, CF, RF; P only if `$B9`) and keeps the one **in state 3** closest to the point
  (2|dU| + |dH|), with the P and "ball already past this infielder" exclusions in 1:`A966`. **Its pick is stored in the
  AI record `+9/+A`** (pointer to the fielder record). 1:`A87C`-`A95E` then aims the virtual pad (8 ways, `+E`) from
  that fielder to the point, or sets `$EA` = his code when he is within 4 px of a fly ball's spot (7:`E04D` uses `$EA`
  to draw that fielder in the "waiting under it" pose).
- **Batted balls mostly keep their ground speed** until fielded or until they hit the fence (29 plays: rollers stay in
  ball state 3 with the same speed for up to 300 frames, e.g. 1.2-2.0 and 4.4-5.0 true px/frame). **Correction (plan 2,
  Task 4 review):** there is a drag on dU only. At launch 6:`C946`-`C963` sets `$017E` to 0, or to a random 0-7 when
  the ground direction `$013A` is in 0x34-0x4C (balls hit toward the middle of the field). The flight code
  (6:`CA48`-`CA6A`) then takes `$017E`/256 off dU every 4th frame (frame counter & 3 = 0) while dU >= 0, and zeroes
  `$017E` once dU is negative. dH is never slowed. So a straight line in H is exact, but U needs the drag; ignoring it
  overshoots a long fly by tens of U (over 30 U in our unit test; the review estimated up to about 46).

### 2. Feasibility experiment (emulator, verified)

Our own 21-byte gate at bank 7 `$EEE1` (file `0xEEF1`, inside the free run; experiment only) and the hook
`JSR $EEE1` over the `LDA $0128` at 6:`DACC` (file `0xDADC`). The gate: if RAM `$06F0` is 0, return `$0128` (game
unchanged); else return `$0128` only when the record's code (`+0`) equals `$06F0`, otherwise 0 (stand). The page wrote
`$06F0` every frame: 0 for the baseline, or the code of the fielder the computer AI had picked (AI record `+9/+A`).

| Run | Batted balls | Chasers that moved (true px before the catch) |
|---|---|---|
| Baseline (gate off) | 8 | Always all of them by the same amount: e.g. P 223, 3B 223, LF 252, CF 253, RF 253; P 84, 2B 84, OF 94 each |
| Gate on (only the AI's pick follows the pad) | 9 logged in detail, about 15 more watched for stability | Only the picked one moved, e.g. RF 232 while P, 1B-side chaser, LF, CF stayed at 0; when the pick switched mid-play (1B -> RF) the first stopped and the second started |

- The hook does exactly what is wanted: one fielder follows the (virtual) pad, the rest stand in state 3 and still
  catch balls that reach them (pitcher catches in 22-23 frames). Plays went on normally (catches, throws, two
  half-inning changes, about 6 minutes), no hang.
- The computer's own pick is stale for the first up to 10 frames of a play (pointer left over from the last play, often
  not a chaser), so nobody moved until its first re-plan: our pick must be made **at contact**.
- The pick sometimes named a fielder who was not chasing (1B in a cover state): the pick must only consider states 2/3.

**Indicator experiment (verified):** the common tail of every fielder state, 7:`E049`, ends with `JMP $C5D1` (draws
the metasprite, OAM index in `$35`, attribute byte at OAM `+2`). Replaced that jump (file `0xE074`) with a jump to our
36-byte wrapper (bank 7 `$EF10`, experiment only): remember `$35`, call 6:`C5D1`, then if this record is the controlled
fielder and frame counter `$01` bit 3 is set, flip the palette bit of every sprite just written. Result: the controlled
fielder blinks between his own colours and the other team's sprite palette every 8 frames; nobody else changes. It works
and costs ~40 bytes, but the borrowed palette is the batting team's colours, which may read as "wrong team". Better
options for the real fix: use a palette not used by players (needs a check of the 4 sprite palettes), or a small
marker sprite (needs a free OAM slot and tile), or blink only for the first second after a switch.

### 3. Hook points

| Hook | Where (file offset) | Replaced | Purpose |
|---|---|---|---|
| H1 chase pad | 6:`DACC` (`0xDADC`), 3 bytes | `LDA $0128` | `JSR PADSEL`: return `$0128` for the controlled fielder, an auto pad (or 0) for the others. Rest of the routine unchanged. Proven by the experiment |
| H2 contact | 6:`C997` (`0xC9A7`), 3 bytes | `JSR $EA33` | `JSR CONTACT`: call 7:`EA33` as before, then clear our state and make the first full pick |
| H3 per frame (optional) | 7:`F962` (`0xF972`), 3 bytes | `JSR $F99B` | `JSR FRAME`: read pads as before, then run one step of the round-robin pick while a batted ball is loose. Runs after the AI and before the fielders move. Alternative with no H3: do the step lazily in PADSEL the first time it runs in a frame (compare `$01` with a stored copy) |
| H4 indicator (step C) | 7:`E064` (`0xE074`), 3 bytes | `JMP $C5D1` | `JMP MARK` (as in the experiment) |
| H5 computer pick sync (optional) | 1:`A80F` (`0x281F`), 6 bytes | the start of the candidate loop (reset of the best distance) | `JSR AISYNC; JMP $A87C`: write our pick into AI record `+9/+A` and our intercept point into `+5..+8`, then let the AI's own steering run. AISYNC must sit in bank 7 (bank 1 occupies `$A000` while the AI runs, so the bank-3 trampoline cannot be used there) |

All hooks are in the fixed banks 6/7 (or bank 1, mapped whenever the AI runs), and none moves code.

### 4. Algorithm

**Variables** (RAM, see 6): CTRL (code of the controlled fielder, 0 = none), HOLD (frames since the last switch),
RR (round-robin index), SCORE[9] (latest intercept time per fielder, 0xFF = cannot reach), TGT (intercept point U/H of
the controlled fielder, 4 bytes), LASTV (signs of ball dU/dH, to spot a fence bounce), COMMIT flag.

**Pick (intercept, step B).** Candidates: fielder records (pointers `$6E`-`$7F`, codes 5-13, catcher included) in
state 2 or 3. For one candidate:
1. Earliest catchable time t0: 0 for a ball on the ground; for a ball in the air, the frames until it comes down below
   12 px (catch window), simulated in 4-frame steps from Z (`+8/+9` of the ball record) and dZ (`$0140`) with gravity
   4/256 per frame. Computed once per evaluation round, not per fielder.
2. Walk the ball's ground line in 8-frame steps from t0: P(t) = ball (U, H) + (`$013C`, `$013E`) x t (incremental
   adds; stop at the fence box: U above the warning track or H outside the foul poles, and keep the last point there).
3. Fielder reach radius at t: speed (`+9`) x t / 256, also incremental. Distance with U doubled, octile style
   (max + 3/8 min, which matches 8-way running). The first t where distance <= radius + 8 px is his intercept time;
   none within 16 steps (128 frames) -> 0xFF (in that case the ball is in a gap and we take the one who ends nearest
   to the last point).
4. Bias for ties / pop-ups between two fielders (frames subtracted from t): CF 8, LF/RF 6, SS 4, 2B/3B 2, others 0
   (outfielders call off infielders, the centre fielder calls off the corners, as in real baseball). Catcher and
   pitcher get a +8 penalty unless they are the only ones who can reach the ball (bunts, dribblers).

Cost: about 16 steps x ~100 cycles per fielder. Evaluate **one candidate per frame** (round robin, H3 or lazy) so a
full refresh takes 6-9 frames at ~1,600 cycles a frame (about 5% of a frame). At contact (H2) evaluate all at once
(~12,000 cycles, may cost one lag frame at the moment of contact; acceptable, or split over the first 2 frames).

**Hysteresis.** Switch from CTRL to the best candidate only if (a) CTRL is no longer a candidate (caught, stumbling,
switched to a cover state), or (b) HOLD >= 20 frames and best's time is at least 24 frames earlier than CTRL's (40 for a
human-controlled side, so the pick does not jump while the player is steering), or (c) the ball changed direction
(LASTV signs differ: fence or deflection) or landed (ball state 3 -> 4/5 for a fly), where (b)'s HOLD wait is skipped.
Optional manual switch: a new A or B press during the chase (both unused there, see 1) sets CTRL to the next-best
candidate and HOLD to 0, and auto switching is then off until the next contact.

**What each chaser does in PADSEL** (called for every state 2/3 fielder every frame):
- CTRL, human side (type byte 0): return `$0128` (the player steers, as today but alone).
- CTRL, computer side: return STEER(TGT) (our own 8-way aim at the intercept point, recomputed every frame, so the
  "aims where the ball is, no lead, every 8 frames" problem of 1:`A751` disappears). If the side's real pad is pressed
  (WATCH override), return `$0128` instead. With H5 the AI's `+E` points the same way anyway, so either source works.
- Everyone else: an **auto pad**, never `$0128`:
  - before COMMIT: hold (0). They stay candidates, so the pick can still switch to them.
  - after COMMIT (the pick has been stable for 20 frames, or the ball has passed the infield line): infielders whose
    own base (1B -> 1st, 2B/SS -> 2nd, 3B -> 3rd, C -> home) has no fielder in a cover state are switched into the
    game's own cover state (write `+1` = 8/A/C/E, exactly what 6:`DA43` would have done) so force-outs, tags and
    double-play relays use the game's base logic; other infielders steer back to their start spot (position table
    6:`D9FB`, row = code - 5) and the pitcher holds; outfielders back up: steer to a point 24 true px behind CTRL on
    the line from home through him (or, if CTRL is an infielder, to their own intercept point on the ball's line, so the
    ball is cut off if it gets through).
- After a catch (`$0149` = 1) nobody is controlled in the chase sense (the holder is in state 4/5 and throws with the
  pad as today); remaining chasers keep their auto movement instead of copying the throw-aim presses, which today make
  them wander. If the ball is loose again (bad throw, drop: ball state 5/14) the pick runs again.

STEER(point): dU2 = 2 x (pointU - U), dH = pointH - H; both within 4 -> 0; major > 2.4 x minor -> the cardinal
bit, else the diagonal (two bits). About 45 bytes, no division.

**Computer side, why this is enough.** E4 showed that byte tweaks to the AI lead and re-plan rate made grounders worse,
because the AI picks by distance to one predicted point and then the shared pad drags every chaser along that fielder's
line. Here the controlled fielder is chosen by intercept time, aimed at the intercept point every frame, and nobody
else follows his pad, so the infielder who can cut the ball off is the one sent across. Whether it actually raises the
grounder out rate has to be measured (test plan). With H5 the AI's `$EA` "waiting under it" pose also lands on the
right fielder; without H5 that pose can show on the AI's own (possibly different) pick: cosmetic only.

### 5. Risks

| Risk | Why | Mitigation |
|---|---|---|
| Double plays / force outs | The game's base logic lives in the cover states (9/B/D/F, `$0184` check at 6:`DFC1`) | Never take a fielder out of a cover state; only convert chasers into cover states, and only for uncovered bases |
| Pop-up between two fielders | Two similar intercept times | Position bias + 24-frame margin; the other one holds, so no two-man drift; anyone in the catch window still catches |
| Ball off the fence | Linear prediction ends at the fence; after the bounce the velocity changes | Clamp at the fence box; re-pick immediately on a velocity sign change |
| Bunts / special plays (`$BA`, `$BB`, `$011A`, 7th zone row, alternate position rows) | Catcher, pitcher, 1B and 3B chase together; special start spots | Pick works the same; skip COMMIT cover conversion on special rows at first (others just hold) |
| Fielder with the ball | States 4/5 never reach PADSEL | None needed (verified in code) |
| Stumble after an error (0x10/0x11 -> 2) | Fielder re-enters the chase | He becomes a candidate again automatically |
| Runner / throw-choice code reading fielder states | Bank 1 runner logic reads `$62`, `$0149`, `$0184`, `$017C`; not fully audited for fielder `+1` reads | Step A changes no state at all (only the pad a chaser sees). Step C writes only states the game itself writes at contact. Audit bank 1 for `($xx),Y` reads with Y = 1 before step C |
| CPU time | Pick math on a busy frame | Round robin, one fielder a frame; measure lag via `$01` against emulator frames |
| Human feel | Control jumping between players | Large human margin, optional manual switch button, indicator |
| Computer becomes too good | Intercept steering is much better than today's AI | Measure; a deliberate reaction delay (start steering N frames after contact) or a smaller lead can tune it |

### 6. RAM and ROM space

**RAM.** `$06BE`-`$06FF` (66 bytes): no instruction in any bank addresses them directly; the nearest indexed bases are
`$06AD,X` (bank 1, a small table read) and `$06B1`/`$06BA` (bank 5 stores). Watched every frame for about 11,000 frames
(menus, two half-innings, both sides fielding) in the first session and again in the second: never changed, all 0. (Note
`$06BB`-`$06BD` hold 0x1E, so the free run starts at `$06BE`.) Plan: 24 bytes at `$06E0`-`$06F7`, leaving the rest
spare. The game clears or never touches them, so our code must initialise them at contact (H2).

**ROM.**
- Bank 7 after E6 and the Task 7 ratings plan has only the 42 spare bytes at `$FFD0`-`$FFF9`; `$EEE1`-`$EFDB` is fully
  booked by the ratings layout (POSMAP + code).
- **Bank 3 is entirely unused: 8 KB of 0xFF** (scan of all banks for runs of 0x00/0xFF). During play the bank registers
  (shadows `$19`-`$20`, R6 = `$1F`, R7 = `$20`) held only bank 4 at `$8000` and bank 5 at `$A000` (bank 1 while the AI
  runs; the NMI maps bank 2 at `$A000` for its own work and restores R7 from its save, 7:`F0AC`-`F0B2`). Bank 3 was
  never mapped. Other runs: bank 0 `$8A00`-`$8FFF` and `$97C0`-`$9FFF`, bank 2 `$8A4D`-`$9FFF` (bank 2 is the NMI's
  bank), bank 1 `$BD4A`-`$BFFF` (only mapped while the AI runs), bank 4 `$8240`-`$8317` and `$9F93`-`$9FFF` (bank 4 is
  always at `$8000` in play, so these could be called with no switching, but they sit between data tables and could be
  padding that is read).
- **Plan:** put all new code and tables in bank 3, called through a trampoline in bank 7 that does what 7:`F28A`/`F2AE`
  do for the AI: save shadow `$20`, write R7 = bank 3 (shadow first, then `$8000` = 7 / `$8001`), JSR into `$A000`+,
  restore. The NMI saves and restores R7 itself, so an NMI inside our code is safe. Our bank-3 code may call bank 6/7
  routines (7:`E809` angle, 7:`E5AB` base aim) but nothing that needs bank 5 at `$A000`.
- Bank 7 needs: trampoline ~26 bytes + 3-byte entry stubs for PADSEL / CONTACT / FRAME / MARK (~5 bytes each) + AISYNC
  ~20 = **about 66 bytes**. That does not fit in the 42 spare bytes, so the ratings layout should move its POSMAP (80
  bytes) and ideally its code to bank 3 through the same trampoline (its hook also runs during play), freeing
  `$EEE1`-`$EFDB` for both fixes' bank-7 glue. Decide this before the ratings fix is built.
- Bank 3 code estimate: PADSEL ~60, pick (t0, line walk, distance, bias, hysteresis) ~260, STEER ~45, auto targets and
  COMMIT ~150, MARK ~40, manual switch ~25: **about 600 bytes** of 8 KB.

### 7. Verified vs inferred

- Verified (emulator): one 3-byte hook at 6:`DACC` gives per-fielder control of who follows the pad; non-following
  chasers stand and still catch; the game plays on (two half-innings, about 30 batted balls); AI pick is in AI record
  `+9/+A` and is stale at contact; `$06BE`-`$06FF` unused during play; banks 4/5 (1 for the AI) mapped during play,
  bank 3 never; per-fielder palette blink from the 7:`E049` tail works; batted balls keep their ground speed in H
  (dU has a drag for balls hit toward the middle, see 1.).
- Verified (code only): pad bit meanings; no fielder switching and no A/B use during the chase; throws use `$62/$63`
  and `$0128` independent of any control choice; NMI restores R7; controller type bytes `$C5`/`$C6`.
- Inferred, not tested: the intercept pick, hysteresis numbers, auto cover/backup behaviour, cost in cycles, effect on
  the computer's grounder out rate, human feel, the bank-3 trampoline (pattern copied from the game's own AI call).

### 8. Test plan

- **Unit (vitest)**: patch bytes and offsets for each hook; no overlap with other fixes; everything in bank 3 stays
  inside it and bank 7 glue inside its reserved range. A small 6502 interpreter in the tests (our own code; the
  runner-helper test's mini version extended to the needed opcodes) runs PICK, STEER and PADSEL on synthetic RAM:
  - fielders at their start spots, grounder through the SS-3B hole at 1.5 px/frame -> SS (not LF, not 3B);
  - same ball at 3 px/frame -> LF (nobody in the infield can reach it);
  - shallow fly between SS and LF -> LF (bias), deep gap ball -> the outfielder who ends nearest;
  - bunt (slow ball, P, C, 1B, 3B chasing) -> the nearest of them in time;
  - hysteresis: two candidates whose times alternate by 10 frames -> no switch within 20 frames; ball velocity flip
    -> immediate re-pick;
  - STEER: 16 directions around a fielder give the expected pad bits, and 0 inside 4 px;
  - PADSEL: `$0128` only for CTRL on a human side; auto pad otherwise; never `$0128` for others.
- **Emulator, WATCH**: per play, exactly one chaser moves along the pad; grounder metric of E4 (attempts and outs on
  infield grounders; baseline 9 of 11 attempts, 7 outs) must improve; outfield flies still caught; double plays still
  happen; no throw to an empty base (cover conversion); lag check: game frame counter `$01` against emulator frames
  during plays; a 20-minute soak with bank 3's unused part filled with BRK.
- **1P game (human fielding)**: the indicator shows who is controlled; control does not jump while steering; manual
  switch works; throwing after a catch unchanged.

### 9. Suggested steps (each a separate switch in the fixes list)

| Step | What | Difficulty | Risk |
|---|---|---|---|
| A. One fielder follows the pad | H1 + H2 + trampoline + simple pick (fastest time to the ball's current point, with hysteresis); others hold; computer steers its CTRL to the ball's current point every frame | Medium (first bank-3 code, trampoline) | Low-medium: no state changes; worst case a fielder who should move stands still |
| B. Intercept pick with lead | Line walk, air time, bias, re-pick on fence bounce; computer CTRL aims at the intercept point; optional H5 | Medium-hard (most of the maths, needs the 6502 test harness) | Medium: balance (computer may get much better at grounders) |
| C. Others go to their spots | COMMIT, cover-state conversion for uncovered bases, backups, return to spot | Medium | Medium-high: touches force outs, double plays, runner reactions |
| D. Indicator | H4 blink (or marker sprite) | Small | Low (cosmetic); palette choice needs owner sign-off |
| E. Manual switch button | A/B during the chase cycles CTRL | Small | Low |

Order: A, then D (so the owner can feel A on the phone), then B, E, C. Before starting: settle the bank-7 layout with the
ratings fix (section 6).

## Owner decisions: assisted control (2026-12-24)

- Non-controlled fielders never stand frozen. Step 1 includes: outfielders back up the play, then drift
  back; other chasing infielders return to their start spots. Infielders taking over uncovered bases
  stays a later, separate step (force-out / double-play risk).
- Build order: (1) pick + only the picked fielder follows the pad, others back up / return;
  (2) intercept pick with lead; (3) B switches to the next-best fielder; (4) infielders cover
  uncovered bases. Each its own switch and phone sign-off.
- No controlled-fielder marker (step D dropped).
- B is the switch button; A stays reserved.
- Placement: assisted-control code and the ratings code/tables both go in empty bank 3, reached
  through a small bank-7 trampoline, so bank 7 $EEE1-$EFDB is not over-booked.

## Far call to bank 3

Checked in the disassembler (terminal only) for plan 2, Task 3. Implemented in `src/patches/bank3.js`.

- **Board.** 64 KB PRG (eight 8 KB banks); MMC3 masks the bank number to 3 bits, so the game's bank values with bit 3
  set (it writes 9 for bank 1 and 0x0A for bank 2) are the same banks as 1 and 2.
- **Shadows.** The game keeps a RAM copy of each MMC3 bank register at `$19`+register (R6 = `$1F`, R7 = `$20`).
- **Switching R7 (7:`F28A`, also 7:`F29C` for the NMI's bank).** It saves the old shadow value in its own RAM cell
  (`$0174` for the computer-player call, `$0175` for the NMI), writes the new value to the shadow first, then writes
  7 to `$8000` (register 7; the mode bits are both 0, so PRG mode 0 and no CHR inversion) and the bank to `$8001`.
  There is no "busy" flag around the `$8000`/`$8001` pair.
- **Restoring (7:`F2AE`, 7:`F2B4`).** Loads the saved value and runs the same shadow-then-`$8000`-then-`$8001` tail.
- **NMI (7:`F05B`).** Pushes A, X and Y; does its video work; then switches R7 to its own bank (shadow saved in
  `$0175`), calls into it, and switches back with the saved value; pulls Y, X, A and returns. It ends with `$8000` =
  7, so the select register always reads "R7" after an NMI. That, together with the shadow-first order, is the game's
  whole NMI guard: an NMI that lands before the shadow write puts back the old bank (and the interrupted code then
  writes the new one); one that lands after it puts back the new one; and one that lands between the `$8000` and
  `$8001` writes leaves the select at 7, so the interrupted `$8001` write still goes to R7.
- **Our far call** (bank 7 `$EEE1`, then one stub per hook). It follows the same protocol (shadow first, `$8000` = 7,
  then `$8001`, reading the value back from the shadow) and keeps the game's bank and the caller's X and Y on the
  stack, not in its own RAM, so a nested far call can't clobber them. It does not use `$0174`/`$0175`. The target gets
  the caller's A, X and Y (A from `$06F8`, which the stub fills); the caller gets the target's A and carry back with
  its own X and Y (everything after the target is LDA/STA/PHA/PLA/TAX/TAY, which leave carry alone). Unit tests
  replay an NMI (as above) before every instruction of the far call and check the target always runs in bank 3 and
  the game's bank is back afterwards.
- **Our code in bank 3** may call bank 6/7 routines, but nothing that needs the game's own bank (5, or 1 for the
  computer player) at `$A000`.
- **Never from the NMI.** A hook that uses the far call must not be reachable from the NMI: `$06F8` (A) and
  `$06FB/$06FC` (target) are shared RAM, so an NMI-time far call would clobber a main-loop one in progress. Nesting
  far calls is only safe from the main loop.
- **No game bank switches from bank 3.** Bank-3 code must not call game routines that switch R7 through 7:`F28A`/
  `F2AE` (or 7:`F29C`/`F2B4`). A hook can run inside the game's computer-player call, and such a routine would
  overwrite the game's save cell (`$0174`/`$0175`) and break the outer restore.

## Assisted fielding: implementation facts

Checked in the disassembler (terminal only) for plan 2, Task 4 (step 1). Implemented in `src/patches/assist-fielding.js`.

- **H1, 6:`DACC` (file `0xDADC`).** It is the 3-byte absolute read of `$0128` in the chase state, right after the
  state-2 entry (6:`DAC3`) has stored state 3 and set up the velocity. The record pointer there is the zero-page pair
  `$36/$37` (the code reads and writes the record with `($36),Y`). After the read the game only masks the low 4 bits
  of A, branches on zero, and otherwise loads X from A and Y with a constant; no X/Y value from before the read is used
  afterwards, and FAR keeps the caller's X/Y anyway.
- **H2, 6:`C997` (file `0xC9A7`).** It is `JSR $EA33` (the "who chases / who covers" routine) in the batted-ball
  launch. Right after it the game loads `$017C`, so nothing depends on A/flags coming back from the call. At this point
  the fielders have not yet been put into their chase states (that happens in their state-1 handler on the next
  updates), so CONTACT only resets our state and the first chaser's PADSEL makes the first pick.
- **Position table, bank 6 `$D9FB`.** The reset (6:`D973`) takes row = code - 5 (with three alternate rows for the
  pitcher, 1B and 2B on special plays, chosen by `$BA` / `$B3`) times 6, and copies bytes 0/1 to record `+2/+3`
  (U lo, hi) and bytes 2/3 to `+4/+5` (H lo, hi). Our "start spot" always uses the normal row (code - 5), so a 1B
  who started on the alternate (holding) spot walks to his normal spot when he is sent back.
- **Fielder pointers `$6E-$7F`.** Seen in the emulator during play: P `$0470`, C `$0440`, 1B `$0480`, 2B `$0490`,
  3B `$04A0`, SS `$04B0`, LF `$04C0`, CF `$04D0`, RF `$04E0`, matching codes 5..13 in order. Around the end of a
  play some records briefly hold code `$FF` while still in state 3; PADSEL returns the game's pad for any record whose
  code is not 5..13.
- **Scratch.** UPDATE walks the fielders by borrowing `$36/$37` (saved first, put back before returning). Everything
  else is in spare RAM `$06C0-$06DF` (bytes shared where their uses never overlap). Our state is `$06E0-$06F3` as in
  the plan plus AIRF at `$06F4`; step 2 uses `$06F5-$06F7` (round-robin slot, landing frame, re-pick state).
- **Ball height is 24 bits.** The flight code (6:`CA1A`-`CA43`) adds dZ to `+8/+9` and carries into `+A`, clamping
  the whole height at 0 when it goes negative. High flies go well above 255 px (`+A` = 1), so our in-air test and the
  landing simulation read all three bytes.
- **Landing point.** Height is stepped 8 frames at a time (exact for constant gravity: Z += 8 dZ - 112, dZ -= 32),
  then the last block frame by frame; U/H = start + velocity x frames (one multiply each). Cached until the ball state
  or the dU/dH signs change, or the ball takes off again in state 3. When `$017E` is non-zero, U is instead walked in
  4-frame chunks with the game's drag (drag after simulated frame k when (frame counter + k) & 3 = 0, which assumes the
  ball's next update is on the next frame counter value; a one-frame phase error moves the point by under 2 px).
  A landing point below 0 in U or H is clamped to 0 (STEER compares unsigned). A fly that peaks above about 127 px is in the air
  longer than the plan's 255-frame cap, so the first result is only where the ball will be in 255 frames; while that
  is so, the simulation is rerun every 8 frames (frame counter & 7 = 0) until it lands inside the cap. Before this
  (and before reading the height high byte) WATCH mode caught 4 of 7 high flies with assist on; after it, 12 of 15.
- **Cost (test CPU, including the far call).** First UPDATE of a fly ball about 8,200 cycles, or about 13,000 with
  drag (landing simulation, once per flight, worst case at the 255-frame cap); a steady frame with 5 chasers (one UPDATE + 5 decisions) about 4,550 cycles, out of about 29,800 per
  frame. No lag frames were seen in WATCH mode (game frame counter advanced exactly once per displayed frame during
  plays).
- **Emulator check (WATCH, step 1).** With assist on, frames where two or more chasers moved in the pad's direction
  fell from about half of all moving frames (baseline 4,045 of 7,454) to about 3% (635 of 18,716, coincidences such as
  an outfielder heading in while the pad also points in); the only chasers that stood still for a whole play were the
  pitcher (held in that build; since 82db86e he walks back to his start spot) and infielders already on their start spot. Flies (peak 44 px and up, not home runs) caught:
  12 of 15 with assist, 6 of 11 without (same tool, same logger). In a 1P game only the picked fielder moved with the
  pad, and all 7 throws made with right + A after a catch went to first (`$00DC` = 1).
- **Pitcher.** After the review the pitcher, when not picked, walks back to his start spot like the other infielders
  instead of holding where he is (owner: nobody stands frozen).

## Assisted fielding, step 2: intercept pick (implementation facts)

Switch `assist-lead` ("Aim ahead of the ball", needs `assist`), FEATURES bit 0. Marked `experimental` until the
owner signs it off: off unless explicitly switched on (feel-measure `?fixes=assist,assist-lead`), not in the app menu,
so with default settings FEATURES is 0. Code in `src/patches/assist-fielding.js`
(`update2` and below); with the bit clear step 1 runs unchanged.

- **Scoring.** For each candidate the ball's ground line is walked in 8-frame steps (up to 16) from T0 (0 on the
  ground, else the frames until the landing point, from step 1's landing simulation, cached as a frame-counter value
  in LANDF). Reach grows by 8 x speed / 256 per step from speed x T0 / 256 + 8; a fielder intercepts when
  octile(2|dU|, |dH|) <= reach. Score = 8 x steps + 8 - bias (CF 8, LF/RF 6, SS 4, 2B/3B 2); P and C get +8 when anyone
  else can reach it. Nobody reaches it: `$B0` + step 1's score to the last point / 4, so the nearest one at the end
  wins. `$FD` = stopped early (cannot beat the bound), `$FF` = not a candidate.
- **Fence.** The walk stops at a box, not the game's real fence: U > 360, H < 150, H > 620 (the real fence is about
  U 240 at the foul lines, about 392 in centre, about 304 at H 152 and about 360 at H 240; read in the disassembler,
  terminal only). On reaching it the ball's position freezes there for the remaining steps.
- **Drag (`$017E`).** dU at T0 is dU - (T0 / 4) x DRAG / 256 (not below 0), and each 8-frame step takes 2 x DRAG / 256
  more off dU while it is not negative, the same rate as the game (DRAG/256 every 4th frame). dH has no drag.
- **Picking.** A change (contact, ball state, velocity sign, take-off, landing) starts a re-pick: one candidate a
  frame in the order 1B..RF, P, C with branch and bound (a walk stops once it cannot beat the best so far; CTRL's
  own walk is never cut short), then the pick is made: after contact control goes to the best freely; after any
  other change CTRL is kept unless the best beats him by the margin (no HOLD wait). Otherwise a round robin
  re-scores one candidate a frame and switches with hysteresis (HOLD >= 20 and better by 40 on a human side, 24 on
  a computer side; at once when CTRL stops being a candidate). A frame that runs the landing simulation does
  nothing else. Step 1 does the same: on a ball-state or direction change only the HOLD wait is skipped. (Until
  Dec 2026 both switched to the best with no margin on every change, which made CTRL bounce between CF and RF on
  gap flies: each take-off, landing and bounce was a change.)
- **Provisional pick.** Right after contact nobody is controlled until the re-pick ends, which left the pad dead for
  4-7 frames in the emulator. So the first re-pick frame, when CTRL is 0, makes step 1's pick (to the ball, or the
  landing point in the air) and starts scoring the next frame; the re-pick's winner then takes over (about 7 frames
  after contact).
- **TGT.** On the ground: CTRL's intercept point (the computer steers there). In the air it stays the landing point
  (deviation from the plan, which asks for the intercept point in the air too).
- **RAM.** `$06F5` round-robin slot, `$06F6` LANDF, `$06F7` re-pick state (position, "someone other than P/C reaches
  it" bit, "another re-pick due" bit). Scratch in `$06C0-$06DF`, shared with step 1's bytes where uses do not overlap
  (step 1's pick, used by the provisional pick, keeps BEST in DS's byte, so DS is saved around it).
- **Cost (test CPU, far call included).** Round-robin frames: max 5,590, mean 3,438 cycles. Re-pick frames 2,700-7,000
  (the provisional-pick frame 2,700-3,400). Landing-simulation frame about 6,000. The plan's target was under 2,500 per
  UPDATE; not met. Code was 3,922 bytes then (`$A010-$AF61`); see below for the current size.

## Assisted fielding: measurements

WATCH mode, CM vs CM, `tools/feel-measure.html` with `throw-arc,faster-runners` plus the setting below, E4's grounder
definitions (infield grounder: height 0-1 px on two samples 4 frames apart in the first 80 frames at U 108-215, fair;
attempt: an infielder within 12 px while the ball was low, or fielded it; out: fielded by an infielder). The emulator
was driven by a message-channel loop instead of requestAnimationFrame (the browser throttles that when the window is
not in front), with RAM sampled after every emulated frame.

| Setting | Infield grounders | Attempts | Fielded by an infielder |
|---|---|---|---|
| E4 baseline (no assist) | 11 | 9 | 7 |
| `assist` (step 1) | 21 | 13 | 10 |
| `assist` + `assist-lead` (step 2, before the provisional pick) | 20 | 14 | 10 |

Step 2 is at most slightly better than step 1 here and both are below E4's small baseline. Most misses on both were
hard grounders through the left side (nearest infielder 19-28 px, then LF fielded it) and balls up the right side
past 1B/2B. Not tuned further; waiting for a decision.

**Lag frames.** Paused, single-frame-advanced 240-300 frames from a contact, counting frames where the game frame
counter `$01` did not advance: no assist 17-18 of 300 (the game itself skips frames during plays); `assist` 17 and 40
of 300; `assist` + `assist-lead` 42 of 240 and 57 of 300. So step 2 roughly doubles to triples the game's own lag
during plays. (Step 1's earlier "no lag frames" check sampled once per browser frame and could not see them.)

**Delay before the pad moves the fielder (1P game, human fielding, pad held up).** Frames from the contact frame to
the first frame the controlled fielder moved: no assist 2 (all chasers follow the pad); `assist` 3, but the first
pick is the fielder nearest the ball at contact, i.e. P, C or 1B in 7 of 8 plays, and control moved to the fielder
who makes the play only 20-73 frames later (hysteresis: 20 frames and 20 better). That is most likely the "slight
delay" the owner noticed. `assist` + `assist-lead` before the provisional pick: CTRL 0 for 4-7 frames, first move at
7-11; with it: CTRL from frame 1 (frame 0 is the landing-simulation frame when the ball leaves the bat with some
height), first move at frame 4, switch to the intercept pick at frame 7.

## Assisted fielding, step 1: first pick after contact (fix)

Cause of the owner's "slight delay before I can control the fielder": step 1 picked by distance to the ball itself,
and at contact the ball is at home plate, so the first pick was P, C or 1B; on a grounder the nearest fielder stays
P or C for 20-30 frames of the roll, and the hysteresis (HOLD 20, margin 20) then kept him longer still. In a 1P game
(human fielding, pad held) control reached the fielder who goes for the ball only 20-73 frames after contact in 6 of
8 plays. The pad itself responds 3 frames after contact with assist, 2 without.

A no-hysteresis window alone would not help: by step 1's own score P or C stays nearest for those 20-30 frames
(worked out for grounders at 1.0-1.8 px/frame). So the fix has two parts:

- **Pick point (`aim`).** The pick is made against the point where the ball's line reaches the infielders' depth,
  U 180, for a ball moving out (dU > 0): from the ball on the ground, or from the landing point of a hop that comes
  down short of it; 8-frame steps of the ball's velocity, at most 16 (fractions of 8 x dU / dH dropped, so a dU below
  1/8 px a frame adds nothing to U and bunts still go to P or C; H still moves by its own steps). Only the pick uses
  it: the computer's CTRL still steers to the ball (TGT). Step 2's provisional pick uses the same point.
- **Not for pop-ups.** `aim` leaves the point alone once the ball has been above the catch window (12 px, the
  height under which a fielder can catch it) this play, and while it rises at dZ >= 0.61 px a frame (with the
  game's gravity of 1/64 px a frame per frame the peak is 32 x dZ^2, so that is the speed that clears 12 px). A
  pop-up therefore goes to the fielder nearest where it comes down, and keeps going there when it drops below 12 px.
  The "been high" flag is bit 6 of `$06EA` (MANUAL, otherwise unused so far), cleared by CONTACT.
- **Window.** While frame counter - contact frame < 12 (`WINDOW`: the contact frame and the 11 after it; contact
  frame kept in `$06F6`, which step 2 uses only as its landing frame) the pick switches with no hysteresis. It is
  one-shot: the first UPDATE past it sets bit 7 of `$06EA`, so it does not open again when the 8-bit difference comes
  round 256 frames later (it could only if no fielder chased for the whole of frames 12-255 of a play).

After (1P, 14 plays): the first pick was the fielder going for the ball (1B, 2B, SS, 3B or an outfielder) at the
contact frame in every play, never P except on a foul behind the plate (C); no flicker in the window. Cost: a steady
frame with 5 chasers is about 4,820 cycles (was 4,790). Code is 4,065 bytes, 15 bytes short of `$B000` (some step-2
code was tightened to make room: shared loops for shifts, one ball-to-TGT copy, the walk's two early-exit tests
merged).

**Lag frames, re-measured** (WATCH mode from a fresh load, paused and single-stepped for 250 frames from each of the
first contacts; frames where `$01` did not advance while the ball was in play). The game replays the same plays from a
fresh load, so the first plays are the same in each build:

| Build | Play 1 | Play 2 | Play 3 | Play 4 |
|---|---|---|---|---|
| No assist | 12 of 250 | 18 of 250 | 10 of 250 | 8 of 250 |
| `assist` before this fix | 13 of 168 | 17 of 239 | 66 of 250 | 24 of 239 |
| `assist` with this fix | 12 of 166 | 18 of 239 | 67 of 250 | |

Step 1 does not add lag on some plays and adds a lot on others (play 3: about 26% of frames against 4%); this fix
does not change it. A second run of the fixed build that did not start from a fresh load gave 59 of 164, 63, 34 and
46 of 250.

## Assisted fielding: lag fix (pad cache, idle hook)

**Measuring lag.** WATCH mode, a saved state just before each of several pitches that were hit (the same savestates
for every build), the emulator paused and single-stepped for 250 frames from contact; a lag frame is one where the
frame counter `$01` did not advance while the ball was in play. Each step must wait long enough for the emulator to
run the frame (70 ms here): at 30 ms some steps were read before their frame ran and showed up as false lag frames,
which inflated the earlier tables above (for example play 0 read 26 lag frames without assist at 30 ms, 10 at 70 ms;
repeated runs at 70 ms give the same count). Chrome's tab must stay in the foreground.

**Where the time went.** The game's main loop (7:`F037`) sets `$02` = 1, waits for the NMI to clear it, adds 1 to the
frame counter and does the frame's work. A frame whose work runs past the next NMI loses a frame. In busy moments of a
play the game is close to that limit already: adding a dummy delay of about 700 cycles a frame (one far call per
chaser, returning the pad) cost about 2-4 lag frames per 250, about 2,000 cycles about 10-16. Step 1 cost about
5,200 cycles a frame in play (5 chasers): far call per chaser (about 690 in all), scoring all chasers (about 1,700),
and every chaser's AUTO steer (about 1,500).

**Fix (three parts).**
- **Pad cache.** UPDATE now works out every chaser's pad once a frame (the "pads phase") into a 9-nibble cache,
  `$06FB`-`$06FF` (the far call's target moved to `$06F9`/`$06FA`). PADSEL's bank-7 stub answers from it with no far
  call once UPDATE has run for the frame (`LASTF` = frame counter): about 50 cycles a chaser instead of about 150.
  Nibbles are stored EOR `$F`, so RAM never written (0) means "the game's pad". A human side's CTRL is `$F` (the pad
  itself). Non-chasers (not in fielder state 2 or 3) are left alone.
- **Fewer AUTO steers.** A computer side's CTRL is steered at TGT every second frame (and at once when picked); the
  others: every chaser on the first pads phase after contact, then a moving one (pad not 0) every 4 frames and a
  standing one every 16 frames (and the three outfielders at once whenever CTRL changes). Fielders run at about half a pixel a frame, so a pad up to 3 frames old overshoots by
  under 2 px, inside STEER's dead zone (2 px in U, 4 in H): nobody dances round his spot. A standing chaser whose point moved
  for another reason starts up to 16 frames late. The one who stops being CTRL gets his own pad
  at once. The backup point (`bkpoint`) is made only when an outfielder backing up is worked out, at most once a
  frame, and is about half as costly as before.
- **Idle hook.** The main loop's 4-byte "set the wait flag" at 7:`F037` (file `0xF047`) is now `JSR` to a bank-7 stub
  plus `NOP`. The stub sets `$02` = 1 itself and, while a play is on, far-calls IDLE, which runs UPDATE for the coming
  frame in the time the game would otherwise spend waiting for the NMI, and sets `LASTF` to the coming frame's
  counter. If the NMI comes while UPDATE scores (the game is short of time), the pads phase is skipped and the cache
  keeps last frame's pads for one more frame (in a 167-frame play this happened twice). `$06BE` holds step 2's
  second chaser (below); bit 7 of `$06BF` (last pads phase's CTRL) marks that a pads phase has run since contact. The contact frame still runs
  UPDATE from its first chaser (CONTACT sets `LASTF` back), so the first pick is made in the contact frame as before.
  The pick itself (scoring every candidate every frame, hysteresis, window) is unchanged.
  IDLE first checks that all nine fielder pointers (`$6E`-`$7F`) point into page 4, where the records are; if not
  (after a game end or a mode change they can be stale) it clears PLAY and CTRL and reads nothing. The game-over
  screen keeps the last ball state (9) and valid page-4 pointers, so IDLE also has a time-out: PLAY counts up once
  every 16 frames and the play ends when it wraps to 0 (about 4,080 frames, 68 s). Plays in a WATCH game, including
  the pause after a third out, lasted at most about 1,220 frames.

**Result** (lag frames in 250 frames from contact; play numbers are savestates of one WATCH game):

| Build | Play 0 | Play 3 | Play 4 | Play 12 | Play 5 | Play 7 | Total |
|---|---|---|---|---|---|---|---|
| No assist | 10 | 6 | 1 | 18 | 2 | 2 | 39 |
| `assist` before (efea83c) | 53 | 38 | 58 | 59 | 34 | 13 | 255 |
| `assist` now | 9 | 5 | 1 | 10 | 1 | 1 | 27 |

(With all chasers' pads worked out every frame in IDLE, the total was 44: IDLE then sometimes runs past the NMI.)
Cycles (test CPU): a frame's 5 chasers about 270 in all; IDLE about 3,000-3,800 (outside the frame's work); the contact
frame's first PADSEL about 10,400 with the landing simulation (15,100 with drag; it also works out every chaser's
pad); a capped flight's landing re-run in IDLE about 9,000 (13,100 with drag).

## Assisted fielding, step 2: lag and a second chaser

- **Lag.** Step 2's UPDATE also runs in IDLE (same hook), so it no longer needs to score less often: lag frames in the
  six test plays (as in the table above, `assist` + `assist-lead`) 9, 8, 4, 8, 2, 5 = 36, against 39 without assist.
  Its re-pick frames still cost up to about 7,500 cycles in the test CPU, now outside the frame's work.
- **Second chaser (computer side only).** While the ball is on the ground and a computer side has a CTRL, on every
  odd frame the candidate other than CTRL nearest the ball by step 1's score (octile distance / 2 + position bias)
  becomes SEC2 (`$06BE`) and is steered at the ball itself; AUTO leaves him alone. When another takes his place, or
  the ball goes up, or the play ends, he gets his own AUTO pad at once. Step 2's own scores could not be used for
  this: its branch-and-bound walk stops everyone who cannot beat the best (score `$FD`), so the second-best intercept
  is not known. A human side keeps one controlled fielder.

**WATCH grounders** (fresh load, infield grounders as defined for E4; attempt = an infielder within 12 px of the low
ball or fielding it; out = fielded by an infielder; the no-assist game ended after 16 grounders, so its last 9 come
from the next game):

| Build | Grounders | Attempts | Fielded by an infielder |
|---|---|---|---|
| No assist | 25 | 14 (56%) | 8 (32%) |
| `assist` | 28 | 20 (71%) | 13 (46%) |
| `assist` + `assist-lead` (second chaser) | 23 | 16 (70%) | 16 (70%) |


## Assisted fielding: loose balls nobody picked up (fix)

Owner's phone test (assist on, lead off): twice the computer side left a stopped ball lying, once after an error and
once on a hit to the wall. Two causes, both reproduced in WATCH games (frames at full speed, a "stall" = a loose ball
not moving for 150 frames):

- **The error.** A dropped batted ball sets the fielder stumbling (state 0x11 seen, `+D` = 3) for 48 frames, then he
  chases again; the ball state is 14 for one frame, then 5. UPDATE treated only 3-5 as a loose ball, so on the 14
  frame CTRL went to 0, and the next frame's pick could not take the stumbler (not a candidate): another fielder
  became CTRL and was steered at the ball's own point (see the pickup box below), while the stumbler, chasing again,
  got an AUTO pad back to his spot. With the drop chance raised to about 60% (the error byte for every team set to
  0xA0 in memory, `?patch=DA92:A0...`): before the fix 13 of 15 drops were never picked up (the plays ran 600-970
  frames and ended without a pickup); after it 18 of 18 were picked up in 2-119 frames.
- **The pickup box.** The game takes a ball only when it is 1-12 U above the fielder, within -5..+6 H of him and
  under 12 px high (6:`DD78`, read in the disassembler). The computer's CTRL was steered at the ball's own point
  and the steering's dead zone (2 U, 4 H) let him stop 1-2 U above a ball at rest, where he never takes it (seen
  with P behind the mound, RF at the right-field fence, LF at the left-field fence). At the fence there is a second
  trap: the game stops a fielder from moving further out (U up past the fence, or toward the side line when he is
  below the foul-side limit), so steering straight across at a ball a little below him can leave him pressing into
  the fence.

Fix:

- Ball state classes: loose = 3, 4, 5 and 14; held or thrown = 8, 9, 11, 13 (CTRL 0, AUTO pads as before); any other
  state: every chaser gets the game's own pad (the patch steps aside).
- A computer side's CTRL and its second chaser are steered at a point 6 U below the ball (the middle of the pickup
  box), which also makes the approach at the fence diagonal (down and across).
- Grace: a computer side's CTRL in the error stumble (0x10/0x11), or in the short animation 6/7 that returns to a
  chase state (record `+D` = 2/3), stays CTRL and no pick runs meanwhile; with state 14 now loose, the fielder who
  dropped it stayed CTRL through the drop in all 5 drops logged frame by frame. A human side switches at once, as
  before.

Results (WATCH, assist only): one game with no forced errors had no stalls on balls in states 5/14 (two long waits
for a slow fielder walking to a ball behind the mound and along the left-field fence were picked up after 35 and 250
frames). The stalls left are foul balls behind home (ball state 3, nobody chasing) that the unpatched game shows the
same way. Human side (1P, scripted pad toward the ball, drops forced): 4 of 4 drops picked up. Cost: about 100
cycles more per update (the class check twice and the grace check); round robin mean about 4,075, full re-pick up to
about 7,600.

## Assisted fielding: autorun and lock (human side)

Two sub-switches of 'assist', in the menu and on by default; both act only for a human fielding side.

- **'assist-autorun'** ("Fielder starts running on his own", FEATURES bit 3). After contact the human side's CTRL is
  steered like a computer side's CTRL (to 6 U below the ball, or to the landing point of a fly) until the player
  touches the stick; from then on he follows the pad for the rest of the play, standing when the stick is let go.
  - *Touch* = a new direction press: a direction bit in `$012A` (the fielding side's new presses, which the game
    fills from the same controller as `$0128`). A stick held from before contact is not a touch until it is moved to
    a new direction or let go and pressed again; until then autorun keeps steering (a held stick never fights the
    autorun, and the fielder does not wander off with a stick left over from the pitch).
  - At a switch the new CTRL runs on his own again, unless a direction is held at that moment by a player who has
    pressed one since contact: he is steering, so the new CTRL follows the pad at once.
- **'assist-lock'** ("Keep control while steering", FEATURES bit 4). While the player steers the CTRL (a direction
  on the pad driving him: touched, or autorun off), and for 7 frames after he lets go, the human margin of the
  margin switch is tripled (step 1: 60 instead of 20; step 2: 120 instead of 40). Switches that need no margin are
  untouched: the 12-frame window after contact, CTRL no longer a candidate, a ball-state class change, a re-pick
  at contact. A held stick that autorun is ignoring does not lock.
- State in MANUAL bits 1-5 (bit 1: the current CTRL is touched, cleared at every switch; bit 2: a direction was
  pressed since contact; bits 3-5: lock count), all cleared at contact with the rest of MANUAL. Read once per UPDATE
  (`padwatch`, first thing after the ball-state class and grace checks); `$012A` and `$0128` then hold the frame just
  run. Autorun's pads go through the pad cache like any other (the human CTRL's nibble is steered every second frame
  while he runs on his own, then set to "the pad" when touched), so the bank-7 fast path is unchanged.
- Cost: about 60 cycles per update; round robin max 6,537 (was 6,421).

Emulator check (1P, human side fielding). The 26 pitch savestates hp* gave different contacts on every replay
(the pitch timing is not deterministic), so snapshots were taken a few frames before contact (after the pitch input) and
replayed in every build: identical contacts. Scripted player: A for the pitch; nothing for R frames after contact
(R = 15 or 45, the reaction time; with autorun his first direction press is the "touch"); then he steers CTRL (the
chaser with the earliest intercept when unpatched, where the pad moves every chaser) to 6 U below the first point on
the ball's straight line he can reach at about 1 px a frame; after a pickup, right + A (throw to first).

| Build (with throw-arc and faster-runners) | R | Picked up / 26 | Median frames to pickup | Caught before a bounce | Switches on 15-16 outfield balls |
|---|---|---|---|---|---|
| Unpatched game AI | 15 / 45 | 23 / 23 | 139 / 135 | 6 / 6 | none (no CTRL) |
| assist (e7b7dfe) | 15 / 45 | 22 / 22 | 168 / 132 | 5 / 7 | 26 / 23 |
| assist + autorun + lock | 15 / 45 | 22 / 23 | 134 / 126 | 6 / 8 | 21 / 17 |

70 ms lag check (assist + autorun + lock, plays 0, 3, 4, 12, 5, 7): 9, 5, 0, 8, 1, 1 = 24 frames (was 27).

**Infield grounders (owner: "routine ground balls right at fielders where runner beat them out").** 40 grounder
snapshots (12 human side, 28 computer side from WATCH), each replayed in four builds; logged contact, pickup, release,
throw caught at first, batter-runner reaching first (112 H from home). Margin = frames the runner still needed when
first base caught the ball.
- Release: 13 frames after pickup (scripted human), 16 (computer) in every build: no change.
- Throws and runners (+19% runners, 2.5 arm): every infield out kept, margins 20-25 frames smaller than unpatched;
  smallest 20 frames (unpatched 45). No infield hit came from the balance.
- Human side: with the intercept script the same infielder fielded the same balls at the same frame (within 2) in
  every build. (A first script that chased the ball's current point lost three 2B grounders in the assisted build:
  the player, not the patch.)
- Computer side, step 1 (assist): two balls the unpatched game fields became hits and one was fielded late: a ball
  hit back at the pitcher went to CF (step 1 picks against the ball's line carried out to the infielders' depth, so the
  SS, not the pitcher in the way, was CTRL); a grounder to 1B's right went through (CTRL is steered at the ball's
  current point, so he walked down toward it while it rolled past across him); a comebacker the pitcher took at
  frame 31 unpatched was taken at 126 (margin 11 frames, unpatched 128). Two balls went the other way (fielded by 3B
  and 1B, hits unpatched). With step 2 ('assist-lead', intercept pick and steering) all three were fielded on time
  (pitcher at 37 and 34, 1B at 62).

## Assisted fielding: assist-lead promoted, step-1 crossing point, very high flies

Owner decisions: 'assist-lead' (step 2, "Aim ahead of the ball") is signed off: in the menu and on by default, so
the shipping FEATURES byte is 25 (lead + autorun + lock).

- **Autorun with step 2.** A human CTRL running on his own is steered through the same path as a computer CTRL, so
  with step 2 he gets step 2's TGT, his intercept point. During the contact re-pick (about 10 frames), TGT is the
  ball, as it is for the computer.
- **Step 1, comebackers.** aim keeps a stop list: P, and 1B or 3B on the ball's side (sign of dH). Each must be a
  candidate standing above the ball's U.
  - aim stops at the first of them whose U the ball's line reaches within his reach: 6 H plus 4 H for each whole
    8-frame step before that one (0.5 H a frame). The pick point is then his U and the line's H.
  - So a ball hit back at the pitcher is his. Before this, the pick point was carried on to U 180, and SS or 2B got it.
- **Step 1, steering on the ground.** At the end of UPDATE, CTRL is steered at aim's point instead of the ball when
  that point scores nearer to him. This applies to a computer CTRL and to a human one running on his own.
  - A grounder to 1B's right: he now goes to where it crosses his depth. Before, he walked down at the ball while it
    rolled past him.
  - The point is the 8-frame step's, so it can run up to one step (about 14 H) along the line past his crossing.
- **Very high flies (step 2).** A fresh landing 240-255 frames ahead gave T0 >= 240. The "came down a frame or two
  late" rule turned that into 0, so for those frames every reach collapsed to 8 px.
  - Seen as 3B > P > 3B > LF on a pop-up about 400 frames long, at the point where its capped landing point became
    exact.
  - LANDF is now at most 239 frames ahead. The flip is gone in the replay.
- **Cost.** Full re-pick max about 7,950 cycles (test limit raised from 7,700 to 8,100); first update 10,682.

Results (shipping config, throws and runners on, the snapshot replays described above):

| | R 15 | R 45 |
|---|---|---|
| Picked up / 26, median frames | 23, 126 | 23, 125 |
| Caught before a bounce | 8 | 10 |
| Control switches on outfield balls (all / without the pickup-frame blip) | 23 / 16 | 20 / 15 |

- Earlier builds at R 15: assist 168 frames, 5 catches; assist + autorun + lock 134, 6; unpatched 139, 6.
- Real flips left on the human side, from the R 15 replays:
  - one in the contact window (8 > 5 > 8 within 18 frames);
  - one after an error by LF, where a human side switches away from the stumbler at once by design.
  - The "pickup-frame blip": on the frame the picker takes the ball he stops being a candidate, so CTRL moves to
    someone else for 1-2 frames.
- Computer-side grounders (28 WATCH snapshots), infield-fielded:
  - unpatched 8; step 1 before the fix 8 (three regressions); step 1 now 11; shipping config 9;
  - the three problem cases all fielded on time (pitcher at 37 and 34, 1B at 62).
  - Step 1 still lets one comebacker pass P: SS fields it at 102 (out by 20 frames; unpatched, P takes it at 41).
- 70 ms lag check (6 plays): shipping config 8, 9, 2, 8, 2, 1 = 30; unpatched game 9, 5, 0, 16, 2, 2 = 34.
- WATCH game with forced drops (about 60%), shipping config, run to the end screen:
  - 76 batted balls, 37 fielded (median 178 frames); every loose ball picked up.
  - "Stalls" (ball still for 150 frames) were foul balls behind home, plus two wild throws home that rolled behind
    the plate. C was covering home (not a chaser), so P walked down from the mound and took the ball after about 500
    frames. That is the game's own state machine.

## Assisted fielding, step 3: B switches fielder

**2026-12-26:** owner: "Using B to switch fielders is confusing." `assist-switch` is now experimental (off by default, not
in the menu); its code stays. The automatic pick is the only way control changes. See "Outfield flies" below.

'assist-switch' ("B switches fielder", FEATURES bit 1) was a menu sub-switch, on by default, from this step until
2026-12-26 (default FEATURES 27: lead + switch + autorun + lock). Since 2026-12-26 it is experimental and the default
is 25.

- **The button.** `$012A` holds the new presses of the fielding side, filled by 7:`F99B` from the controller that
  `$0128` comes from (picked by `$0115` and the controller types). Bit 6 (0x40) is B and bit 7 (0x80) is A. The
  holder's "run with the ball" (6:`DE8B`) tests bit 6, and the throw (6:`CE5B`) tests bit 7. Checked in the
  disassembler.
- **The switch.** On a human side, a new B press seen in UPDATE (once per frame) moves CTRL to the candidate with the
  next score after his, wrapping round to the best. Then HOLD = 0 and MANUAL bit 0 = 1.
- **Order (revised after review).** The order is step 1's score (distance with the position bias), for both steps.
  It is measured to the point step 1's pick uses: aim's point from the ball on the ground (where the line reaches the
  infielders' depth, or the fielder it meets first), or the landing point in the air. Measuring to the ball itself
  put the fielders nearest home first: on the contact frame B gave P, and on an SS-3B hole grounder it went SS > LF.
  Scoring every candidate with step 2's walks, unbounded, on a B frame would cost about 9 walks; not done.
- **Early B (revised after the second review).**
  - B is ignored until the contact frame's first pick (CTRL 0).
  - Every B after that locks (MANUAL bit 0); the owner prefers player control throughout. It also ends the early
    phase: step 1's window closes (MANUAL bit 7) and step 2's contact re-pick loses its free switch (PEND bit 5).
  - Only the first B of the early phase goes to the best first, when CTRL is not the best by B's order. In the
    emulator the provisional pick at contact is P (CTRL 5, frame 1, before the landing point is known); next after
    P went to RF, and the best is 2B. Applying best-first to every press made B a two-fielder toggle (9 10 9 10),
    so later presses go next after CTRL, wrapping to the best, and repeated B reaches every candidate.
  - HOLD is not reset by B while step 2's re-pick is pending (PEND low nibble), because it is counting there.
  - A switch made while B is held counts as touched for autorun. It tests $0128, not $012A, because the pads
    phase can come a frame after the press. Step 2's SCORE holds walks cut short by a bound ($FD), which are not real times. So the B order
  is worked out apart and SCORE is left alone. With step 2 on the ground, the new CTRL's intercept walk runs at once
  (TGT = his point), and the rest of that frame's UPDATE is skipped unless a change came the same frame.
- **While MANUAL bit 0 is set**, no automatic switch happens:
  - not step 1's window, margin or HOLD;
  - not step 2's round robin, nor the re-pick after a ball-state change or take-off.
  The exception is when CTRL stops being a candidate: then the usual pick runs and the bit is cleared. Every switch
  clears it. The next contact clears all of MANUAL.
- **With autorun.** A fielder chosen with B counts as touched: he follows the pad at once, standing if there is no
  direction. Lock needs no change (MANUAL already blocks the switches it would hold off).
- **Pickup frame.** A CTRL whose state is 4/5 (he is taking the ball) keeps control. Before, he stopped being a
  candidate on that frame and control went to someone else for 1-2 frames. This applies with or without B.
- **B while holding the ball** is untouched: PADSEL and the pick only concern chasers, and the holder's B-run reads
  `$012A` itself.
- **Not done: moving the contact frame's landing simulation to IDLE.** The pads phase needs the contact frame's pick,
  and moving the simulation would leave the first frame without a TGT. The contact frame costs about 10,700 cycles
  (15,400 with drag), inside the frame, and the 70 ms check shows no lag from it.
- **Cost.** A B frame costs about 13,400 cycles (step 1) or 13,500 (step 2), with aim's walk; the contact frame with
  drag costs about 15,400.

Emulator check (1P, FEATURES 27, snapshots before contact, B held for 4 frames 20 frames after contact):

- **B moves control** in all 4 plays tried: P > 2B, 2B > P, 2B > RF, P > SS. MANUAL then reads $3F: bit 0 (the B
  choice), the "touched" bit and lock.
- **Hold B for a few frames.** A 1-frame tap from the script was not seen: the input reaches `$012A` two frames after
  the key goes down. The game's `$0128` also shows B (0x40) while it is held; our pad code masks it to the
  direction nibble.
- **Throwing still works:** after the pickup, right + A released the throw 13 frames later in every play.
- **B-run with the ball still works:** with B + up held, the holder ran toward second with the ball (2B from (214,
  432) to (211, 385); P from (139, 383) to (171, 383)).
- **70 ms lag check** (assist, lead, switch, autorun, lock): 8, 8, 1, 8, 2, 1 = 28 (shipping config 30, unpatched
  game 34).

## Assisted fielding, step 4: covering open bases

### Audit: who reads a fielder's state (`+1`)

Method: a linear sweep of every bank, looking for indirect reads with Y = 1 and indexed or absolute reads of the
record `+1` bytes. It also listed every read of the fielder pointers `$6E-$7F` and of the job bytes `$0092-$0097`.
Each hit was then read in context. Findings:

- **Bank 6 and bank 7 never read the fielder pointers.** Their `($36)`, `+1` reads are each object's own handler
  reading its own state: the fielder state machine (6:`DA8C` dispatch), the direction set-up (6:`DBD0`, own state at
  least 8 = covering), and the catch (6:`DDCA`, saves own state into `+D` for after the animation). The other pointer
  reads (`$62` holder, `$64` ball, `$66-$6C` batter and runners, `$23`/`$38`/`$2B` sprite tables) are not fielders.
  The runner code works from `$0184` (the base being thrown to), the holder and the ball, not from fielder states.
- **Bank 1 (computer player):**
  - The fielding AI's candidate loop (1:`A80F`-`A871` into 1:`A966`) keeps only fielders in state 3. A chaser turned
    into a cover state simply drops out, exactly like the fielders the game itself sends to cover at contact.
  - 1:`A150`, `A1E9`, `A205`, `A487` and `A496` read only the pitcher's state (`($6E)`). They sit in the batting and
    pitching AI (entries 1:`A003` / `A009`, called from the pre-pitch handler 7:`F926`). The in-play handler
    7:`FAA5` calls the runner AI (1:`A00F`) and the fielding AI (1:`A015`) instead.
  - The runner AI (1:`A4CA` on) reads runner records, the ball, the holder and `$0184`, never fielders.
- **Bank 5 (pitching)** reads the pitcher's state only (`($6E)`, 5:`99BE`/`99C8`).
- **Job bytes `$0092-$0097`** are written by 7:`EA33` and read only by the job hand-out 6:`DA4F`.
- **Cover states.**
  - State 8/A/C/E aims at the base, then becomes 9/B/D/F (run there and wait).
  - When he gets there with `+E` set, he becomes "has the ball" (state 4, `+C` = $14). This is the B-and-direction
    run of the holder.
  - Otherwise he waits, using a special catch test (6:`DD33`/`DD05`) when his base is the throw's target
    (6:`DFC1`, X = base 5-8 against `$0184`), or the normal one (6:`DD78`).
  - `+E` is set when a fielder takes the ball (6:`DE85`) and cleared at reset (6:`D979`) and after the throw
    (6:`DEC5`). A chaser who never had the ball has `+E` = 0.
- **Verdict: no reader breaks.** Converting a chaser mid-play writes the same two bytes the game writes at contact
  (6:`DA43`: `+1` = 8/A/C/E, `+C` = 0). The only new hazard found is `+E`: a fielder with `+E` set would "arrive with
  the ball". So a fielder is converted only with `+E` = 0.
- Special plays: 7:`EA33` uses its 7th row when `$BA`, `$BB` or `$011A` is non-zero. No conversion then.

### First version (superseded): covering open bases

The first build gave any non-CTRL infield chaser whose base had no coverer the game's "start covering" state. In
about 100 measured plays it converted nobody: the game's job table always covers every base (table below). It also
showed that a fielder holding the ball at a base, or throwing on from it, must still count as covering it. That
check (`+D` holds the cover state) is kept as `covered`. Owner decision: replace it with "the pitcher covers first".

### "Pitcher covers first" (removed 2026-12-26; FEATURES bit 2 now means "Infielders field balls in the hole", see the step 4 section below)

The trigger: a loose ball, CTRL is 1B (code 7) and has been for HOLD >= 4 frames, and no special play. This is the
same on both sides. Then:
- **P** (chasing, `+E` clear) gets "start covering first" (`+1` = 8, `+C` = 0).
- **2B**, once P covers first, if he is covering first himself (`+E` clear), leaves it:
  - **to second** when nobody covers second;
  - **otherwise back to the chase state** (2), where AUTO takes him toward his own spot, as for any non-CTRL
    infielder.
  - On a ball to the right side (zones 0-1) the game already has SS on second, so in practice 2B goes back toward
    his spot. That is the safe choice: it is a state R.B.I. gives 2B itself on zone-2 balls, and second stays
    covered by SS.
- **Side effect:** 2B is a pick candidate again. With a better intercept he can become CTRL: a ball between 1B and
  2B. If CTRL moves off 1B, P keeps covering first.
- Anyone else fielding the ball (P, 2B, ...): unchanged.
- Runs every frame. It returns at once unless CTRL is 1B, and does the work once per play.
- Code ends at $B784.

### Emulator check, "Pitcher covers first" (own Vite on 5237)

The sample is every saved play where the game gave 1B a chase job (zones 0-1, jobs P C 1B 2B 3B SS = 0 4 0 1 3 2):
- WATCH: wg9, 13, 17, 20, 23, 28 and c2;
- 1P: hg1, 5, 6, 8 and ha14. The script lets autorun field, then throws to first 8 frames after the pickup.

Frames are counted from contact.

| | 27 (shipping) | 31 (step 4 on) |
|---|---|---|
| P switched to cover first | - | frame 3-4 (CTRL is 1B from frame 1-2) |
| P on the bag | - | frames 203-229 |
| 2B on the bag (cover first) | never seen within a play; his start (216, 432) is about 285 frames from first at the game's speed | back toward his spot from frame 4-5; SS stayed on second in every play |
| 1B fields the ball | frames 48-72 | the same |
| WATCH outs (7 plays) | 3 | 2 (wg17 went to RF instead; single plays diverge between configs through the random numbers) |
| WATCH, 1B fields | he runs to first himself (out at about frame 78) | the same |
| 1P throws to first (scripted, about frame 67-91) | ball lands at an empty base (state 4), no out | the same: P gets there about 120 frames later |
| Lag (70 ms check, 6 plays) | 36 (9, 9, 4, 11, 2, 1) | 36 (9, 9, 4, 11, 2, 1) |
| Loose-ball run, forced fly errors, 40,000 frames | 31 plays, longest loose stretch 514 frames | 37 plays; one 617-frame "loose" stretch was the half-inning screen (stale ball state 3, fielder pointers off page 4), not a ball in play |

**Conclusions:**
- **Second stays covered.** P covers first, and 2B leaves first only after P covers it. SS keeps covering second.
- **No new throws to an empty base**, but P is too slow. He reaches first about 3.5 s after contact. A routine
  grounder to 1B is fielded at about 1 s and can be thrown at about 1.2 s. So on a quick throw first is still empty,
  as it is today with 2B, who is slower still.
- **Not tuned** (owner rule: no speed changes without asking). Options:
  - a faster run for a covering pitcher;
  - P starting for first at contact on any zone 0-1 ball, which gains about 3 frames only;
  - 1B taking it to the bag himself. The computer already does this, and a human can press B and right.
- **No runner-on-first sample.** No saved state has a runner on first with a ball to 1B. The logic never leaves
  second open: 2B goes there when nobody covers it. (Correction, 2026-12-26: 32 saved states do have a runner on
  first, `$B6` non-zero. The earlier check looked for a runner standing on the bag, and runners take leads.)

### Emulator check of the first version (WATCH and 1P, own Vite on 5237)

**The game already covers every base.** The job table (`$0092-$0097` after contact, read in the emulator) for the
six normal hit directions gives these jobs (P, C, 1B, 2B, 3B, SS; 0 chase, 1-4 cover 1st / 2nd / 3rd / home):

| Hit direction | P | C | 1B | 2B | 3B | SS |
|---|---|---|---|---|---|---|
| zones 0-1 | 0 | 4 | 0 | 1 | 3 | 2 |
| zone 2 | 0 | 4 | 1 | 0 | 3 | 2 |
| zone 3 | 0 | 4 | 1 | 2 | 3 | 0 |
| zone 4 | 0 | 4 | 1 | 2 | 0 | 3 |
| zone 5 | 4 | 0 | 1 | 2 | 0 | 3 |

On every row, all four bases get a coverer, and the chasing infielder's own base is covered by someone else. On a
ball where 1B chases, 2B covers first. So step 4 has nothing to do on a normal play. It acts only in odd cases: a
coverer who fields a ball and bobbles it (he becomes a chaser), or a chaser whose base nobody took.

Our AUTO pads never touch a fielder in a cover state, because cover states don't call PADSEL. So there is no
interference with the game's own covering.

**Counts.** Plays were run from saved states, with the throws and outs logged. "Uncovered" means a throw to a base
with nobody in its cover states at release or in flight.

| Set | Config | Plays | Outs | Double plays | Throws | Uncovered | Conversions |
|---|---|---|---|---|---|---|---|
| WATCH grounders wg1-28 | unpatched | 28 | 8 | 0 | 18 | 0 | - |
| WATCH grounders wg1-28 | 27 (shipping) | 28 | 11 | 0 | 19 | 0 | - |
| WATCH grounders wg1-28 | 31 | 28 | 10 | 0 | 20 | 0 | 0 |
| WATCH c0-c17 | 31 | 18 | 7 | 1 | 11 | 0 | 1 (before the `+D` fix: P to first during the DP) |
| WATCH c0-c17 + wg (not 14) | 31, final | 45 | 18 | 1 | 29 | 0 | 0 |
| WATCH c0-c17, forced fly errors | 31 | 18 | 2 | 1 | 11 | 0 | 0 |
| 1P ha1-26 + hg1-12, scripted throw to first | 31, final | 38 | 21 | 2 | 41 | 0 | 0 |

- Outs vary by about 1 between runs of the same states. The cycle count shifts the lag frames and so the random
  numbers.
- wg14 ends with a throw stuck in flight (ball state 11) for 2,500 frames in every config, unpatched included:
  game behaviour, not ours.
- The 1P "long" plays are the script holding the ball at first after the out. The other one is a ball out of the
  park (state 7).

**Lag (70 ms check, c0/3/4/12/5/7, same session):**
- 27: 36 (9, 9, 4, 11, 2, 1).
- 31 with the pass every frame: 50 (12, 13, 6, 15, 3, 1).
- 31 with the pass one frame in 8: 39 (11, 9, 4, 12, 2, 1).
- The earlier session measured 27 at 28, so these session-to-session numbers move by several frames.

## Assisted fielding, step 4: infielders in the hole (experimental) and outfield flies (2026-12-26)

(Superseded 2026-12-27: `assist-hole` is on by default and in the menu; see "Covering infielders: the losses checked, shallow flies, default on".)

Owner report: on balls in the SS-3B hole, 3B is the controlled fielder and the SS runs to cover third. On balls in the
1B-2B hole, the 2B covers first. Then two more owner requests: B switching is confusing (the best fielder should be
picked automatically), and outfielders must be assigned at once on flies that reach the outfield.

**Diagnosis (confirmed).** At contact the job hand-out gives exactly one infielder a chase job and the rest cover jobs
(job table in the step 4 section above). The pick only takes chasers (`iscand`: state 2/3), so a covering SS or 2B can
never be picked, and B can't reach him either.

### What was built

- **FEATURES bit 2, `assist-hole`, "Infielders field balls in the hole": experimental, off by default, not in the
  menu** (superseded: on by default since 2026-12-27) (see the emulator check below). The pitcher-covers-first code is gone; it was off by owner decision. That
  freed the space.
  - `iscand` also takes a covering 1B, 2B, 3B or SS (state 8-F, `+E` clear) when all of these hold:
    - the ball is on the ground, or in a grounder's first hop (AIRF 0, or LANDF less than 16 frames ahead; not a
      pop-up or a liner);
    - it isn't a special play;
    - his **partner** chases (state 2/3, `+E` clear). The partner is the other infielder of the pair for his base
      (`pa`/`pb`): 1B-2B at first, 2B-SS at second, 3B-SS at third, nobody at home.
  - The partner doesn't have to be CTRL. A first version required that, and it failed: the contact pick often goes
    to an outfielder on a hole ball, and from then on the SS could never become a candidate.
  - The covering fielder is scored like any candidate (step 2 intercept, same margins and hysteresis).
  - **Swap** (`setctrl`, used at every CTRL change, including `prov` at contact and B):
    - the new CTRL gets state 2 (chase);
    - his partner gets the new CTRL's "start covering" state (8/A/C/E), with `+C` = 0, as the hand-out does;
    - so the base is never left open, and throws and forces use the game's own cover states.
- **Outfield flies belong to the outfielders (always on, part of the pick).**
  - When the ball is in the air (AIRF 1, a real landing point) and lands in the outfield, P, C and the infielders get
    +$80 on their score: `ofpen` in step 2's walk (capped at $AF, still below "can't reach"), `ofpenc` in step 1's
    pick (capped at $FE).
  - Outfield test (`opchk`), in half pixels: a = |U - 99| / 2 and b = |H - 384| / 4. The landing point is in the
    outfield when max + min / 4 >= 62: straight out that is U >= 224, a little nearer down the lines.
  - So any outfielder who gets there in time comes first. An infielder still gets a ball no outfielder can reach.
  - Not applied in a capped flight (AIRF 2): that point is the 239-frame point, not where the ball comes down.
- **B switch (`assist-switch`, bit 1) is experimental now (off, not in the menu).** Its code is unchanged and nothing
  else changed with it.
- Default FEATURES = 25 (lead + autorun + lock). Code ended at **$B7FC**, 3 bytes short of the $B7FF limit (since
  2026-12-26 the landing simulation lives in a second segment at $BC00; see the next section).
  - To fit, `iscand` lost its 1B..SS range check (the `pa`/`pb` tables hold only codes 7-10, so it was redundant).
  - `opchk` rounds by a pixel here and there.
  - `pickat` no longer skips covering fielders when bit 2 is off. That costs about 40 cycles per covering fielder in
    a full pick; the cycle limits in the tests were raised with comments.

### Emulator check (own Vite on 5237, own tab)

Configs:

| Config | Fixes |
|---|---|
| live 27 | the previous default: lead + B + autorun + lock |
| ship 25 | this build's default |
| hole 29 | ship 25 + `assist-hole` |

Method:
- Batted balls were injected into saved pre-pitch states (`c1`, `c12` computer side; `ha2`, `ha14` human side, with
  autorun and a scripted throw to first).
- At contact the ball's velocity is replaced. For grounders, the infielders are also given the game's jobs for that
  zone (state and `+C`), because the real hand-out already ran for the real ball.
- The page has to swallow `blur`/`visibilitychange` (RetroArch pauses when the tab loses focus). A worker timer
  keeps the frame scheduler installed (timers are throttled in a hidden tab). Without these, plays stalled.

**Grounders: who fields (\* = an out), keys c1 c12 ha2 ha14:**

| Ball | live 27 | ship 25 | hole 29 |
|---|---|---|---|
| SS-3B hole (zone 4: 3B chases, SS covers third) | SS\* SS\* SS\* SS\* | SS\* SS\* SS\* SS\* | CF CF LF LF |
| 1B-2B hole (zone 1: 1B chases, 2B covers first) | 2B\* 2B\* 2B 2B | 2B\* 2B\* 2B 2B | CF CF CF RF |
| up the middle (just either side of the mound) | P, 3 outs | P, 3 outs | P, 2 outs + 1 lost run |
| slow roller to P / in front of C | P, 3 + 3 outs | P, 3 + 4 outs | P |
| slow roller up the 1B / 3B line | 1B / 3B | same | same |
| total outs (32 balls) | 22 | 23 | 15 |

- **This is why `assist-hole` is off.** With the swap, the SS (or 2B) is CTRL and is steered to our intercept point,
  and every hole ball got through to the outfield.
- Without it, the game's own cover run happens to cross the ball's line: SS on his way to third, 2B on his way to
  first. He fields it automatically, while the player (or the computer) steers 3B or 1B, then the outfielder our pick
  moves to at about frame 9.
- Fielders move about 0.5 px a frame (U counted twice); a hard grounder is about 2.8.
- In the traces the swapped SS's target jumps ahead toward home after the first hop's re-pick (`af1`, landing-point
  base), to a point he can't reach. He is then still drifting there when the ball passes 8 px wide of him.
- Options for the owner:
  1. Leave it off: the game already fields these balls; only the control feel is off.
  2. Fix the intercept for hopping grounders (aim at the nearest point of the ball's line he can reach, not the
     hop's landing point) and re-test.
  3. Hand the pad to the covering fielder without changing his job (needs research: PADSEL only feeds chasers).
- Throws: no throw went to an uncovered base in any config. (This said no saved state has a runner on first; that
  was wrong, see the correction above. The next section checks force plays from those states.)

**Saved-state suite (151 real plays), live 27 vs ship 25:**
- outs 50 vs 52 (ha11 and hp13 became outs; LF fields in both);
- same fielder in every play, no swaps;
- no throw to an uncovered base.

**Lag, ship 25:** 37 slow frames in 1478 (0: 9, 3: 9, 4: 5, 12: 9, 5: 3, 7: 2), the same as the default's
reference of about 37. The live-27 rerun was lost when Chrome discarded the tab.

**Long WATCH run (c0, 40000 frames), ship 25:** 28 plays, 16 outs, 14 throws, none to an uncovered base, no loose-ball
stretch (worst 515 frames). (It said no runner on first came up; the old check was wrong. Counted by `$B6`, 5 plays
had a runner on first, 2 outs, no double play.)

**Flies: frame of the first pick of the outfielder who takes the ball, live 27 vs ship 25.**
- 56 injected flies (LF, CF, RF, both gaps, shallow LF/CF/RF, liners at 60 frames, three bloopers just over the
  infield) and the 21 real flies in the saved states.
- The contact frame itself has no CTRL (the landing simulation runs), and `prov` picks at frame 3.
- Results:
  - Deep, gap, shallow and liner flies: the right outfielder at frame 3 in both configs (identical).
  - A shallow fly to centre between LF and CF goes LF at 3, then CF at 9: the contact re-pick's reach test. That is
    an outfielder-to-outfielder change, the same in both configs.
  - Bloopers just behind the infield (landing U 220-224): live picks SS (or 1B) at frame 3, then RF/CF at 9. Ship
    picks LF/RF/CF at 3 with no infielder first.
  - On the blooper behind SS, ship hands the ball back to SS at frame 41, once LF can't get there. SS catches it in
    both configs. That is the "infielder still gets a ball nobody else reaches" rule.
  - Outs: the same (24 vs 23, the one difference being a stalled play).
- Unit tests cover the cases the saved states don't have:
  - a shallow fly where 2B is nearer but RF gets there (RF from the first frames, both sides, step 1 and step 2);
  - a shallow fly down the right-field line (U under 224);
  - nobody able to reach (an outfielder, not P);
  - an infield fly (no change).

## Assisted fielding: intercept search on grounders, hole swap retried (2026-12-26)

Owner's request: steer a grounder's CTRL to the nearest point of the ball's ground track that he reaches before the
ball, not to the next hop's landing point; then retry `assist-hole`.

### What was built

- **Intercept search (part of `assist-lead`, bit 0; no new switch).** `eval`'s walk steps along the ball's track 8
  frames at a time and stops at the first step where the fielder's reach covers the ball. For the fielder who is CTRL
  on a ground ball it now walks on and keeps the step with the most spare reach (reach minus distance, in pixels),
  stopping when that spare reaches 12 px, starts to fall, is lost, or at the last step (15). The point is stored as
  TGT. The pick itself (who is CTRL) still uses the first in-time step, as before.
  - Why: the first in-time step is often only just in time. With an 8-way pad and the 11 px wide pickup box, a
    fielder aimed there arrives as the ball passes and it goes by him. A point a little further along leaves him time
    to square up.
  - SLACK 6, 8, 12 and 16 made little difference in the unit model; 12 was kept.
- **Low hops count as ground.** In the emulator a grounder leaves the bat at about 7 px rising about 0.09 px a frame,
  then bounces by about a pixel. These used to set AIRF (airborne), so the target was the hop's landing point. Now a
  ball under 12 px that rises at less than 0.25 px a frame (`VZ` under 64) counts as on the ground, unless it has
  been above 12 px this play (MANUAL bit 6). A low liner rises at about 0.47 and still counts as a flight.
- **Second code segment.** The landing simulation (`land`, `uadd`, `ld_down`, `mul`, 824 bytes) moved to
  $BC00-$BF37, assembled with a new `.org` directive in our assembler. Bank 3 is all $FF in the ROM from $BC00 to the
  end and nothing else uses it. The first segment now ends at $B548 (limit $B7FF). Both limits are checked at build.
- **Reviewer fixes.**
  - `iscand` takes covering states 8-F only (`AND #$F8 / CMP #8`), so the error stumble ($10/$11) is not taken for a
    covering fielder (new test).
  - `iscand` does not admit a covering infielder at the provisional pick of the contact frame (PEND 1). That pick is
    by distance, and the re-pick often dropped him a few frames later. Each swap sent his partner off to cover, and in
    the emulator one play went 1B, then 2B, then back, and the out was lost.
  - `setctrl`'s swap is not gated on bit 2: every caller passes a candidate, and `iscand` admits covering fielders
    only with bit 2 (comment added).
  - A test for step 2's "nobody can reach it" case (CTRL is the fielder with the best end-of-track score, TGT his
    last walk point).
  - Cycle-test limits sit about 5% above the measured cost, with comments. The budget is the emulator lag check.
- **Cycle costs (unit model):** first update 11274 (15991 with drag), idle 4813, round robin max 6979 / mean 4498,
  full re-pick max 9407. A frame is about 29,800.

### Emulator check (Vite on 5237, own tab)

Configs: **live 25** = the current default (lead + autorun + lock + ratings, old steering); **new 25** = the same
with the intercept search; **new 29** = new 25 + `assist-hole`. Runner on first is `$B6` non-zero.

| Check | live 25 | new 25 | new 29 |
|---|---|---|---|
| Injected grounders (32: holes, middle, slow rollers), outs | 23 | 26 | 24 |
| Same, runner on first (4 states x 6 grounders), outs / double plays | 11 / 0 | 13 / 0 | 21 / 0 |
| Saved-state suite (151 plays), outs | 52 | 61 | 60 |
| ... same fielder as live | - | 141 | 139 |
| ... plays with a runner on first (31), outs | 15 | 19 | 18 |
| ... plays with 2 outs | 1 | 1 | 0 |
| Throws to an uncovered base | 0 | 0 | 0 |
| Lag set, slow frames | 37 | 42 | 41 |
| Long WATCH (c0, 40000 frames): plays, outs | 28, 16 | 36, 16 | 31, 11 |
| ... runner on first: plays, outs; double plays | 5, 2; 0 | 14, 8; 0 | 8, 2; 0 |
| ... worst loose-ball stretch (frames) | 515 | 511 | 650 (2 over 600) |

- The lag set is deterministic (the live rerun gave 37 again), so the search costs about 5 slow frames in 1478.
- The new 25's extra outs on the saved states (52 to 61) are all plays where the same infielder now gets the ball
  in time, or a ball that used to get through is now fielded by an infielder who makes the out.
- Flies (56 injected and the real ones) are unchanged: the right outfielder at frame 3, same outs.
- Who fields the holes, runner-on-first set (keys c4 c5 ha3 hp3): new 25 has SS fielding the SS-3B hole twice and
  LF/3B the other two; 2B or RF in the 1B-2B hole. New 29 has SS (4 of 4) and 2B (4 of 4), all outs.
- The long WATCH runs diverge after the first different play, so they are not play-for-play comparable. In new 29's
  two long stretches (frames 7100-7700 and 13840-14440) no assisted play was active (PLAY 0, CTRL 0): the ball sat
  by home and the first fielder slot kept cycling through cover states (4, A/C/E, F/10/12). It looks like the game's
  own between-pitch behaviour, but that was not confirmed.
- Brief swaps: with bit 2, a covering infielder can be CTRL for a few frames (the re-pick then moves on). The base
  stays covered because his partner takes it over.

### Decision

- The intercept search is on (it is part of `assist-lead`): it raised outs in every check.
- `assist-hole` stays experimental (off, not in the menu; superseded 2026-12-27, now on by default). Against live 25 it gives more outs everywhere, but against
  new 25 (what ships now) it is mixed: more outs with a runner on first in the injected set (21 against 13), but fewer
  on grounders (24 against 26), the saved states (60 against 61) and the long WATCH run, the one 2-out play is lost,
  and the WATCH run had two long stretches.

### Follow-up: lag split, the "just picked" search, and a bit-2 fix (2026-12-26, later)

**Lag split** (the lag set: slow frames over 250 frames after contact in six saved states; the set is deterministic
per build, but a change in who fields a ball changes the play and with it the count, so a frame or two either way
is not a cost signal):

| Build | 0 | 3 | 4 | 5 | 7 | 12 | Total |
|---|---|---|---|---|---|---|---|
| live 25 (before the intercept search) | 9 | 9 | 5 | 3 | 2 | 9 | 37 |
| 2f78545 (search, SLACK 12) | 11 | 5 | 5 | 6 | 6 | 9 | 42 |
| search off (SLACK 0), low hops on, (a) | 11 | 11 | 6 | 4 | 6 | 9 | 47 |
| (a) no search in the "just picked" eval, SLACK 12 | 11 | 5 | 5 | 4 | 6 | 9 | 40 |
| (a), SLACK 8 | 11 | 5 | 5 | 4 | 6 | 9 | 40 |
| (a), SLACK 12, low hops off | 11 | 10 | 5 | 4 | 2 | 9 | 41 |
| **(a') as (a), and the round robin scores the new CTRL next frame (kept)** | 11 | 5 | 5 | 3 | 5 | 9 | **38** |

- The search itself is not what costs: with it off the count went up. The extra slow frames follow the plays.
- (a) alone lost 2 outs on the grounder set (24 of 32: P up the middle on `ha2` was steered at his first in-time
  point for up to 9 frames). (a') gets them back: 26 of 32, saved states 61 of 151 (same fielder in 150).
- SLACK 8 measured the same as 12, so 12 stays. The optional cap on the walk (6 steps past first reach) was not
  needed and was not built.
- Code: `evaly` is `eval` with FL's starting bits in Y; bit 4 skips the search. UPDATE's "just picked" call uses it,
  then sets RR to the slot before CTRL's.

**Bit-2 fix.** `iscand`'s "no covering fielder at the provisional pick" rule tested PEND = 1 only. PEND is also 1 at
the first slot of every re-pick and in the scan at the end of a re-pick with another chained after it, so a covering
infielder could never be scored or kept there. It now needs PEND = 1 and no CTRL (the provisional pick is the only
such time). Test: a change during the contact re-pick still lets the covering SS win.

**Assembler.** `.org` refuses a label on its own line (the label would get the old address) and an address below
the current one (segments go up, so they cannot overlap).

**`assist-hole` against the new default** (new 25 = this build; new 29 = new 25 + bit 2):

| Check | new 25 | new 29 |
|---|---|---|
| Injected grounders (32), outs | 26 | 24 |
| Runner on first (24), outs / DPs | 15 / 0 | 21 / 0 |
| Saved states (151), outs; same fielder as new 25 | 61 | 61; 148 |
| Saved states, runner-on-first outs; 2-out plays | 19; 1 | 19; 1 |
| Throws to an uncovered base | 0 | 0 |
| Lag set | 38 | 38 |

- The long WATCH run gave only 11 plays in 40000 frames in both builds this time (4-5 outs, no stretch over 600
  frames, no uncovered throw), against about 30 earlier, so it says little.
- New 29 is level on saved states and lag and better with a runner on first. On the plain grounder set it gains 2
  outs in the 1B-2B hole (2B fields them on the human side) but loses 4 on the human side (`ha2` up the middle both
  ways, `ha2` slow roller to 3B, `ha14` slow roller to 1B). It still does not beat new 25 everywhere, so
  `assist-hole` stays experimental (superseded 2026-12-27, now on by default).

### Shallow flies behind the infield: a catch before a ball on the roll (2026-12-26, later)

Owner report: on shallow flies behind short the SS should have ranged back, but an outfielder was picked and could
not get there.

- **Cause (emulator trace, state `c1`, fly to about (240, 330) in 90 frames).** The SS starts at about (216, 336),
  16 U short of the landing point, and can catch it. No outfielder can. But the walk goes on along the ball's line
  after it lands, so CF "reaches" it on the roll a few steps later. His score was raw (about $40), the SS's was his
  catch plus the outfield-fly penalty ($80): CF won the contact re-pick. The SS got it only at frame 33 or so, when
  CF's roll score had grown past his.
- **Fix (`ofpen`).** For a fly into the outfield, step 0 of the walk is a catch. Outfielder catch: raw; infielder
  catch: + $40; outfielder on the roll: + $60; infielder on the roll: + $80 (capped at $AF as before). So an
  outfielder who catches it still comes first, then an infielder who catches it, then the outfielders on the roll.
  Anyone who reaches it still beats anyone who cannot. The at-contact pick (`ofpenc`, step 1's distance pick) is
  unchanged, so a real outfield fly still has its outfielder from frame 3.
- Tests: the SS takes the fly behind him after the contact re-pick and catches it (unit model with movement;
  computer, human with autorun, shipping 25). The intercept-pick fly test now expects CF's roll score + $60.

**Emulator, shallow flies behind SS (sL1-3) and 2B (sR1-3), keys c1 c12 ha2 ha14 (who fields, \* = caught):**

| Fly | before | after |
|---|---|---|
| sL1 (232, 318), 80 frames | SS\* SS\* SS\* LF (SS picked at 9) | same |
| sL2 (240, 330), 90 frames | SS\* SS\* SS\* CF (SS picked at 33, after LF, CF) | SS\* SS\* SS\* CF (SS picked at 9) |
| sL3 (250, 305), 100 frames | LF LF LF LF | same |
| sR1-3 behind 2B | RF or CF, none caught | same |

- The 56-fly set: outs 24 and 24, the same fielder in every play. The bloopers behind short (`blooperL`) now go to
  the SS at frame 9 instead of 41 (caught in both). On `shLF` the SS is picked at 9, then LF at 31 when he no longer
  gets there; nobody catches it in either build (CF fields the roll).
- Saved states: 61 outs, the same fielder in all 151. Grounders 26 of 32. Lag set 38.
- **Not fixed: a covering infielder.** On `ha14` (sL) and all the sR cases the SS or 2B nearest the ball is covering a
  base (state A/B: the game's job hand-out at contact, from the real ball's direction before the injection), so he
  is not a candidate; outfielders are the only choice and none gets there. Whether the game sends the 2B to cover on
  a real shallow fly behind him was not checked. `assist-hole` admits covering infielders for grounders only.

## Covering infielders: the losses checked, shallow flies, default on (2026-12-27)

Owner: SS and 2B keep covering a base when they should be making the play. `assist-hole` (FEATURES bit 2) was off
because it lost grounder outs (24 against 26).

**The grounder-set losses were the game's random drop, not the swap.** Traced frame by frame (CTRL, PEND, scores,
fielder states): on `ha2` midSS and mid2B, and `wg5` in the saved states, P has the ball up the middle and in both
builds nobody is swapped before he reaches it; with bit 2 he gets there one frame earlier or later (the round robin
also scores the covering infielders, so his own intercept search runs on other frames and his target moves by a
pixel or two), and on that frame the game's drop check (6:`DDEC`, error on a batted ball still in state 3) fires:
48-frame stumble, ball state 14. Only after the drop does the pick move to a covering 1B/2B (P is no longer a
candidate), which is right: P cannot move. The drop is as likely either way: across all saved runs the 25 builds
had 6 drops (one grounder set, four in the runner-on-first set, one saved state) and the 29 build 4. The `slow1B`
and `slow3B` differences were one-frame borderline throws that flip between reruns. The earlier `holeL` loss on `c1`
was already gone after the steering fixes (63ab68f). Nothing to fix in the swap.

**Shallow flies.** On real saved-state flies the game does give cover jobs to the nearest middle infielder (e.g.
`ha14`, a fly to (265, 514): 1B chases, 2B covers first, SS second; `wg10`, (266, 355): SS chases, 2B covers second).
`iscand` now admits a covering infielder whenever the ball is on the ground or in the air with a real landing point
(AIRF 0 or 1; it was ground and a grounder's first hop only). The outfield-fly rule (`ofpen`) still puts an
outfielder who catches it ahead of him, so he only gets the balls no outfielder can catch. Not covered: a fly behind
second when both middle infielders cover (no partner chasing, as `ha14` sL1/sL2).

**25 against 29 (this build: runners narrowed, the fly change; keys c1 c12 ha2 ha14):**

| Check | 25 | 29 |
|---|---|---|
| Grounders, outs (32) | 25 | 25 (midSS/mid2B on ha2: P's drop; holeR ha2/ha14 gained) |
| Runner-on-first set, outs / DPs / uncovered throws | 15 / 0 / 0 | 21 / 0 / 0 |
| Holes both sides (in the two sets above) | holeL 4+2, holeR 2+0 | holeL 4+4, holeR 4+4 |
| 56 flies, outs | 25 | 30 (blooperR: 2B catches it, all four keys; RCgap c12) |
| Shallow flies behind SS (sL1-3) and 2B (sR1-3), caught | 6 | 15 (sR1, sR2 all 2B; sL3 on c1) |
| Saved states (151), outs / same fielder | 60 | 59 / 148 (`wg5`: P's drop) |
| Lag set (frames over budget, sum) | 41 | 38 |
| WATCH game (40000 frames) | 36 plays, 16 outs, 2 loose-ball flags | 26 plays, 16 outs, 1 |

The WATCH games diverge after the first different play, so their play counts are not comparable.

Decision: 29 matches or beats 25 everywhere except one saved-state out lost to the random drop, so bit 2 is on by
default and back in the menu as "Covering infielders can make the play" (FEATURES 29).

### Review follow-up: late handoffs and swaps back on flies (2026-12-27, later)

A synthetic sweep (unit model, computer side, LEAD against LEAD + hole; DEEP_2B, DEEP_SS_COV and DEEP_SS setups;
du 0.6-2.0, |dh| 0-1.2, dz 0.4-1.3; 360 flies a setup) found two faults:

- **Late handoff.** A covering infielder who could only field the fly on the roll (step K > 0) was swapped in and
  held it, while the game's cover run (switch off) took the fly on his way to the base, or the outfielder picked at
  once caught it. Fix (`aircov`): on a fly or pop-up play (MANUAL bit 6; otherwise more than 15 frames before the
  ball comes down, so a grounder's first hop is left alone) a covering infielder's score counts only if he catches
  it (K = 0); else it is $FD. A chaser is unaffected.
- **Swaps back (A -> B -> A).** Each swap sends the other one to cover, so the pick could trade them back. Fix: a
  once-a-play latch, LASTV bit 0 (UPDATE compares only bits 7 and 6 for the direction check and keeps bit 0 when it
  stores them; later, bits 0-5: see bit 1 under "Owner phone notes" below; CONTACT clears it): `setctrl` sets it at a
  swap and `iscand` takes no covering infielder once it is set. A B press (step 3, experimental) lifts it while it
  looks: the player's choice is not held back. (Review, later: it is put back as it was unless the B swaps a
  covering infielder in.)

Sweep (caught with the switch off -> on; lost = caught off, not on; swaps back):

| Setup | before the fix | after |
|---|---|---|
| DEEP_2B (2B covers first) | 91 -> 144, lost 5, swaps back 8 | 91 -> 140, lost 2, 0 |
| DEEP_SS_COV (SS covers second) | 74 -> 129, lost 3, swaps back 15 | 74 -> 120, lost 0, 0 |
| DEEP_SS (3B covers third) | 133 -> 148, lost 5, swaps back 25 | 133 -> 146, lost 5, 0 |

The 7 still lost are not a covering infielder holding the fly: on DEEP_SS the SS (a chaser in both builds) is judged
unable to reach the landing point in both and handed to an outfielder, and with the switch off he happens to be a
frame or two nearer when it comes down and catches it anyway (the extra candidates move the round robin by a frame
or two); the two DEEP_2B ones are liners under 12 px (scored as grounders) where the swapped 2B is steered to the
intercept point and misses, while the cover run crosses the ball. Both come from step 2's reach model (the landing
point, not the earlier catch window and the pickup box ahead of him) and are left for a separate change. Regression
tests: the reviewer's examples, as unit tests (caught on if caught off; no infielder gets the play back).

Emulator, this build against the published one (f0ed590), keys c1 c12 ha2 ha14: grounders 25 and 25 (the same fielder
and result in all 32), runner on first 21 and 21 (no double plays, no uncovered throws in either), the 56 flies 30
and 30, the shallow flies behind SS and 2B 15 and 15 caught (identical), saved states 59 -> 60 (wg5: P's random drop
did not happen this time; the same fielder in all 151), lag set 38 -> 39. WATCH from c0: 20 plays, 5 outs, no
loose-ball flag (the published build: 26 plays, 16 outs, 1 flag); from c12: 19 plays, 10 outs, one ball in state 3
for 845 frames (the 25 builds show such flags too, up to 698 frames). The WATCH games are computer against computer
and split apart at the first different pitch or swing, so their counts say little; nothing in the injected and saved
sets changed.

### Owner phone notes: grounder handoff, flies camped beside, liners behind (2026-12-27, later)

Three owner reports, measured in the emulator (own Vite on 5237, own tab; build 29 against the published 20eb075,
"Y29") and in the unit model.

**Grounders: control went to an outfielder too early.** The handoff (CTRL from an infielder to an outfielder) on
grounders through the left side happened while the ball was still in front of the infielder and close to his line:

| Key | before: frame, IF -> OF, ball U - his U, ball's line at his U - his H; fielder, result | after |
|---|---|---|
| wg11 | t56, 3B -> LF, -14, 16 (3B fielded it anyway, out) | t75, +1, 9; 3B, out |
| wg15 | t45, -7, 16; 3B, out | t54, +1, 11; 3B, out |
| wg17 | t33, 1B -> CF, -19, -19; 1B, out | t50, +2, -14; 1B, out |
| c16 | t46, -6, 15; 3B, out | t54, +1, 12; 3B, out |
| wg20, ha9, ha17 | the ball well wide of him (lateral 38, -21, 34) | unchanged |

Fix (`ifhold`, in step 2's selection, before a re-pick can hand the play on): an infielder (P to SS, codes 5-10) who is
CTRL and was seen as a candidate this frame, when the pick's best is an outfielder (code 11 or more), keeps a ball
on the ground (AIRF 0) while it is short of him (U below his) and near him: octile(2 x dU, dH) under 64. He then steers to where the ball's line
reaches his depth + 6 (steerc takes the 6 off, so he runs straight across): TGT walked from the ball with flyline's
walk (below; 2-frame steps in 8.8, at most 24). Without a new TGT he ran at the ball's current point and wg17 went
to RF, no out; a first version (4-frame steps in whole px, U = his own) left him 4-6 H off the line and moving forward
with it, and in wg1 and c3 the ball went past the 2B to RF (no out). Injected hole grounders: no infielder-to-outfielder handoff before
or after.

**Flies: camped beside the ball.** Every fielder in time stood on the predicted point (where the ball comes down
through 12 px) from the third frame, but STEER's dead zone left him up to 4 H to one side and the ball still drifts
sideways as it drops: at the catch the ball was 4 H off (sR1 and blooperR +4; blooperL, sL1 and ha14 -4) against
the game's box of -5..+6 H, so a little more drift and it comes down beside or just behind him. Fix: on a fly
(MANUAL bit 6) the dead zone across is 2 H (4 on grounders and their hops); after: +2 / -2 in all six.

**Liners: the outfielder charged in.** For a ball that gets just above 12 px the predicted point (down through 12 px)
is far in front of where it comes to the ground, and the ball can be caught all along that stretch. Injected liner
(dU 3.35, dH -2.21, dZ 0.47 from 6 px): point 260,277 from the first frame, the ball on the ground at 340,224 (t84);
the LF ran in from 280,208 toward the point and it went past and behind him. Fixes:
- `land` marks a ball that never gets up to 12 px (at the start, or at the end of an 8-frame block on the way up)
  with LASTV bit 1 (UPDATE now keeps bits 0-5 of LASTV); its point stays its peak. Tried first: giving such a ball
  the point where it comes to the ground (an injected liner under 12 px had its point about 100 U short). In the
  emulator that moved grounders' hops (wg1 and c3 went from 2B, out, to RF; P and 3B lost outs): saved states 60 ->
  54 outs, so it was dropped. No saved-state ball to the outfield stays under 12 px.
- `flyline` (CTRL, computer side or autorun): on a fly with a 12 px point (AIRF 1, LASTV bit 1 clear) before the
  ball gets there, a CTRL deeper than the point (his U + 6 above it) goes to the ball's line at his own depth + 6
  (steerc takes 6 off, so the ball meets him in the middle of the catch box), or to where it comes to the ground if
  he is deeper still. The walk: from the point, height from 11.5 px with dZ there = dZ now - 4 x (LANDF - frame
  counter), 2-frame steps of U, H and height, at most 24; no drag (on a liner's way down it takes off at most
  about 0.2 px a frame of dU). The pick still scores against the 12 px point.
- Room: flyline's walk is in the second code segment; ld_hi and ld_down moved to the first.

Unit model (computer side, flyPlay): liners from 7 px, dZ 0.43-0.57 (peaks 12-18 px), dU 2.4-3.2, dH from -1.3 to
+1.3 x dU, 243 balls: caught 113 -> 138, by outfielders 47 -> 70, none lost. General flies (dU 0.6-2.2, |dH| <= 1.2,
dZ 0.5-1.4, 140 a setup; LEAD / LEAD + hole): outfield setup 56 -> 65 both; DEEP_2B 39 -> 42, 48 -> 52; DEEP_SS_COV
45 -> 50, 58 -> 63; DEEP_SS 45 -> 51, 58 -> 63; none lost in any. Cost: the walk is about 190 cycles a step, 3,550
at most (a 24-step liner), for CTRL in the pads phase (every second frame); ifhold's held frame about 2,300 (wg11;
4,500 at most); first UPDATE 11,718 (was 11,274). Code: first segment to $B7B4 (75 bytes left), second to $BFEC
(19 left); +668 bytes in all.

Emulator, this build against the published one (Y29, 20eb075), keys c1 c12 ha2 ha14: grounders 25 and 25 (the same
fielder and result in all 32), runner on first 21 and 21, the 56 flies 30 -> 32 (c1 and ha2 RCgap: CF now catches
it), the shallow flies 15 and 15, saved states 60 -> 61 (wg21: SS catches what CF fielded on the ground; ha8, hp10
CF -> LF, both no out; ha22, hp27, high pops to shallow right: RF catches instead of 2B, out both ways), lag set
39 -> 41 (10, 5, 8, 5, 2, 11 frames over 250-frame windows on keys 0, 3, 4, 5, 7, 12). Not run: WATCH (the machine
was short of memory; the computer-against-computer games split apart at the first different pitch anyway).

#### Review follow-up (2026-12-27, later still)

- **ifhold held by distance, not by the line.** Near by distance (2 x dU and |dH|) let a straight grounder whose
  line passed 40-55 H wide keep the infielder in control until it reached his depth. Now the hold also needs the
  line at his depth within 22 H of him (the walk's point, already worked out for TGT); else the switch goes ahead.
  Unit test: a straight grounder 39 H wide (and 31) is not held, 12 H is.
- **flyline only with step 2** (FEATURES bit 0): LANDF is step 1's CFRAME otherwise.
- **The 2 H dead zone** applies only to CTRL while a fly is in the air (AIRF, MANUAL bit 6, his code = CTRL): the
  roll after a drop, SEC2 and fielders backing up keep 4. (With it on every fielder, ha22 and hp27 went to RF instead
  of the 2B; now 2B again.)
- **B and the swap latch:** B lifts the latch while it looks and puts it back as it was unless it swaps a covering
  infielder in (a swap sets it). Unit test: B to a chaser leaves a set latch set.
- A cost bound for flyline's worst case: a liner whose walk runs all 24 steps, 4,475 cycles (bound 4,700).

Emulator against the live build (5c3db7f; the same assist code as 20eb075): grounders 25 and 25, runner on first
21 and 21 (identical), flies 30 -> 33 (c1 and ha2 RCgap, c12 linRF now caught), shallow flies 15 and 15, saved states
60 -> 61 (wg21: SS catches it; ha8 and hp10 CF -> LF, no out either way), lag set 39 -> 41 (10, 5, 8, 5, 2, 11 frames on keys 0, 3, 4, 5, 7, 12; the extra 2 on keys 4 and 12). WATCH, 40,000 frames
each, computer against computer: from c0 27 plays, 12 outs, no uncovered throw, longest loose ball 597 frames (the
flag is at 600); from c12 20 plays, 10 outs, none uncovered, longest 398 (the live build: c0 20 plays, 5 outs, 589).

## Investigation: 2B covers a base when he has the play (2026-12-30)

Owner note: the second baseman still sometimes goes to cover a base when he has the best play on the ball, and
someone else (often 1B, or RF/CF) is the controlled fielder. Measured in the emulator on the live build (main
3b80b40: throw-arc, faster-runners, cpu-quick-release, quick-pivot, assist, lead, hole, autorun, lock, ratings).
No gameplay code was changed.

**Method.** (a) 18 saved states played on, computer against computer, 20,000-40,000 frames each: 138 different balls
in play, each logged per frame (CTRL, the 2B's state and position, every SCORE byte, AIRF, MANUAL, LASTV, PEND, the
ball). (b) Injected balls from the human-side states `ha2` (bases empty) and `ha3` (runner on first) and the
computer-side states `c1` and `c4`: grounders 2-37 degrees right of the middle and 1-12 degrees left of it, at
1.0-3.0 px a frame; liners and bloopers into short right-center and just left of second. The game's jobs for the
injected direction are set the way its hand-out does it. The human side ran three ways: autorun only, a player who
steers straight at the ball, and a player who steers to the assist's own target (`TGT`). (c) A "best placed" check:
the first frame each fielder could be at the ball from where he stood at contact, at his speed plus 6 px, while
the ball is under 12 px (it ignores the cover run, so it is a little hard on the 2B).

**Jobs (as before).** Zone 1 (the hand-out's direction byte $30-$38: the right side): 1B chases, 2B covers first.
Zone 2 ($39-$3F): 2B chases. Zone 3 ($40-$47, just left of straight away): SS chases, 2B covers second (his
partner SS chases, so `iscand` admits him). Zone 4 ($48-$50): 2B covers second, SS covers third: the 2B is never
a candidate there, but those balls are on the SS's side. The runner on first does not change the jobs.

**What was found.**

1. *No ball where the 2B was clearly best and the pick skipped him because he was covering.* Real games: of 138
   balls, the only plays with a covering 2B who could reach the ball were 3 of one kind (`c0`, `c2`, `c13`; two with a
   runner on first): a skimming liner (top 9-16 px) into short right-center at direction $38, one step inside
   zone 1. RF took it at frame 135-143, a single. Step 2's walk scores the 2B 1-5 px short of the ball's line at every
   look, and RF reaches it at about the same step, so RF is picked (frame 10-13). When the 2B is
   given the chase job instead (the zone-2 jobs at contact), control still goes to RF at frame 11-13, and with the
   assist off the game's own 2B chaser does not reach it either (RF at 134-167). Not a 2B ball.
2. *Grounders to the right of the middle that P or 1B "has" (zone 1, and the same in zone 2).* At 20-24 degrees and
   1.3-1.7 px a frame, P (or 1B) is picked at contact. Step 2 says he reaches the ball (P's score falls to 8, his target
   is 4-7 H to the side of where the ball passes) but the ball goes by him; only then is the 2B swapped in, at frame
   49-103, after jogging 50-100 frames toward first. Computer side (`c1`): the 2B still fields it, 8 of 8 outs.
   Human side with autorun only: the 2B fields it, 4 of 8 outs. This is what the owner sees: P or 1B waves at it,
   2B is on his way to the bag, and control comes to him late. The pick was right by its model (P 44-50 frames,
   2B 116-145); the miss is P's last few pixels.
3. *The lock holds control on a fielder who can no longer reach it (human side).* With the player steering P,
   P's score is "cannot reach" ($C5-$C9) from frame 42 on while the 2B reaches it (110, falling to 86), yet P stays
   CTRL until frame 74-103: step 2's margin while steering is 120 (`assist-lock`), and the switch needs the 2B's
   score + 120 below P's. Without the lock the margin is 40 and the 2B is in at once. Steering to the target, five
   such balls gave the 2B control at 54-67 (live) against 31-42 with the lock cleared whenever CTRL cannot reach
   (one more out, 21 degrees 1.7 on `ha2`); a player steering at the ball itself got no out from the 2B either way
   (he chases the ball instead of cutting it off).
4. Checked and not involved in any case seen: the once-a-play latch (never set when it mattered), the provisional
   pick, AIRF 2, special plays ($BA/$BB/$011A all 0), `ifhold`. `aircov` kept the 2B out on the `c0` liner (a
   "fly" once it passed 12 px), but he could not reach it anyway (item 1).

**Possible fixes (not made; for the owner).**

- **A. No lock margin when CTRL cannot reach the ball (human side).** In step 2's selection, use the 40-frame margin,
  not 120, while CTRL's score is $B0 or more. The selection's `JSR locked` becomes a call to a small routine in the
  second code segment: CTRL's score (`CTRLS`) $B0 or more: answer "not locked"; else the `locked` result.
  13 bytes, all in segment 2 ($BFED-$BFF9 of the 19 free there); segment 1 unchanged (2 bytes free, $B7FE-$B7FF).
  A few cycles per frame. Effect measured above: the 2B gets control about 30 frames sooner on balls past P or 1B.
  Step 1's lock (`up_mh`, 60 frames) would stay as it is (step 2 is the shipping pick).
- **B. Let the covering 2B back up the play while P or 1B is CTRL** (computer-run, like `SEC2`): if P or 1B
  narrowly reaches the ball and the 2B can reach its line later, send the 2B after it instead of to first (the
  P or 1B covers first). Gives the late swap a fielder who is already running at the ball. Needs a slack test on
  CTRL's point and a second job change; roughly 30-40 bytes, which does not fit the assist segments now (segment 2
  would need A's 13 bytes and more); it would go in bank 7 ($FFE5-$FFF9, 21 bytes, plus $EFCD-$EFDB, 15) with a
  far call, or need space freed elsewhere. Needs its own sweep: it takes the cover man off first.
- **C. A pickup allowance for P** (his reach measured a few px shorter, so balls beside him go to the next man
  sooner): 0-4 bytes in segment 1, but it moves every P play and needs the full grounder and saved-state sets.

Not recommended: treating direction $37-$38 as zone 2 (the 2B chases): on grounders there 1B is the better man
(1B 81-96 frames, 2B 116-145), and the liners of item 1 are not 2B balls either.

### Done: option A, no lock margin while CTRL cannot reach (2026-12-30)

Owner approved option A. Step 2's selection now asks `lockrc` instead of `locked` for its human-side margin:
while CTRL's effective score (`CTRLS`, as `scan` left it) is $B0 or more (he cannot reach the ball), the answer is
"not locked" and the normal human margin (40) decides; otherwise it is `locked`'s answer, as before. Part of the
"Keep control while steering" switch (`assist-lock`, FEATURES bit 4), not a menu row of its own: it only narrows when
the lock applies, and with the lock off nothing changes. Step 1's lock (60 frames) is unchanged. 13 bytes in the
second code segment ($BFED-$BFF9, 6 left there); segment 1 unchanged. About 11 cycles more per human-side selection
past the wait. Unit test: SS steered, the ball moved to a spot SS cannot reach (score about $C0) and the 2B can (94):
the live code kept SS for all 40 frames, now the 2B gets it.

Emulator, live build (main 3b80b40) against this one, the same 295 runs and two WATCH games in each:

| Set | runs | identical | outs live / new | lag frames live / new |
|---|---|---|---|---|
| Owner case, human steering to `TGT` (`ha2`, `ha3`; 18-24 degrees, 1.3/1.7) | 20 | 12 | 11 / 12 | 80 / 72 |
| Owner case, autorun only | 20 | 20 | 13 / 13 | 67 / 67 |
| Grounders, both sides of the middle and the holes (+-4 to +-28 degrees; `c1` `c12` `ha2` `ha14`) | 64 | 64 | 50 / 50 | 494 / 494 |
| Flies, no steering (`c1` `ha2` `ha14`) | 24 | 24 | 17 / 17 | 255 / 255 |
| Flies, human steering (`ha2` `ha14`) | 16 | 15 | 9 / 9 | 124 / 120 |
| Saved states, real balls (151) | 151 | 151 | 62 / 62 | 957 / 957 |

In the owner case the 2B gets control at frame 42, 31, 32, 32, 33 instead of 54, 62, 63, 64, 67 (the ball past P,
the player still steering P), one more out (`ha2` 21 degrees 1.7); the other 3 changed runs: 2B at 67 against 73,
and twice control went P -> 1B -> 2B (1B at 54-59, the 2B at 74-81 against 73: 1B could reach it for a few frames
once P could not; same fielder and result). The changed fly: a deep fly nobody caught, control back to CF at 153
against 179. Lag frames: the first 250 frames of each play, the game's frame counter not advancing. Throws to a base
nobody covers: 7 and 7, all the scripted human throw to first after the 1B fielded it himself (the same in both).
WATCH, 40,000 frames, identical in both builds: from `c0` 37 plays, 16 outs, no uncovered throw, longest loose ball
401 frames; from `c12` 22 plays, 10 outs, none uncovered, longest 898 (flags at 2611 and 6558, the same in the live
build: computer-side plays, which this change does not touch).

## Investigation: double plays (2026-12-27)

Question (owner): we have seen 0 double plays in the emulator sets. Are they broken? Investigated only; nothing
changed.

**Method.** `tools/feel-measure.html`, saved states with a runner on first and fewer than 2 outs. Computer fielding:
`c4`, `c5`, `wg2`, `wg26`; human fielding: `ha3`, `hp3` (same play, two pads), each with 9 injected ground balls
(the SS-3B hole, the 1B-2B hole, the 3B and 1B holes, at SS, at 2B, at 3B, at 1B, slow to P), plus all 27 saved
states that have a runner on first and fewer than 2 outs, with their own ball. The human side is scripted the R.B.I.
way: 6 frames after a fielder has the ball, up + A (second), and 6 frames after the next catch, right + A (first).
Per throw: thrower, catcher, who stands within 24 px of the base at the catch, and the margin of the forced runner
(frames from the catch to his arrival; + = out). Margins of runners still on the way are estimated from their last 8
frames of speed (about +-6 frames); the out counts are exact. Three builds: the original game (`fixes=none`), live
(8a9391b, all fixes), and live without `faster-runners`.

**Results** (a relay = a force at second followed by a throw to first; DP = two outs on the play):

| Build | Side | Plays | Force at 2nd made | Relays | DPs | Force margin, mean | Relay margin, mean (best) |
|---|---|---|---|---|---|---|---|
| Original | computer | 42 | 9 | 9 | 2 | +78 | -32 (-3) |
| Original | human | 39 | 13 | 13 | 4 | +50 | -4 (+33) |
| Live | computer | 42 | 21 | 21 | **0** | +47 | -28 (-7) |
| Live | human | 39 | 13 | 13 | 6 | +47 | -5 (+15) |
| Live without faster-runners | computer | 39 | 24 | 21 | 14 | +80 | +5 (+32) |
| Live without faster-runners | human | 12 | 7 | 7 | 6 | | |

On the 12 human plays run in all three builds: original 2 DPs, live 3, without faster-runners 6.

**Why we saw 0 DPs.**
1. **Our scripts.** The human sets threw only to first (the harness's single scripted throw is right + A), so they
   could not turn two. With up + A then right + A, the human side turns DPs on the live build: the SS-3B and 1B-2B
   holes at +10 and +15 frames, the slow ball to P at -5 to +5 (the out count says DP); 3-6-? and balls in the 3B
   hole come up 14 frames short.
2. **Faster runners (the main cause on the computer side).** Every live computer relay is late, by 7 to 46 frames.
   The same plays with `faster-runners` off: 14 DPs in 21, mean +5. The x19/16 run speed takes about 33 frames off
   each relay (the batter's 106 H) and about 33 off the force at second, which stays safe for the fielders (+47).
3. **The computer throws without the quick-release bonus.** The game adds up to 0.5 px a frame to a throw when the
   d-pad direction was pressed less than 4 frames before (counter `$C8`). Our scripted human gets it (SS to 2nd at
   3.4 px a frame, the relay at 3.0); the computer's throws came out at 2.56 (`$C8` 5 and 8 at the wind-up). Same
   play, live: human SS to 2nd 20 frames and relay 48; computer 27 and 57. About 16 frames per DP.
4. **Pivot.** The receiver at second throws 16 frames after the catch on the computer side (catch, about 8 frames
   held, the game's 7-frame wind-up), 15 for our quick scripted human. The same in all builds; not the cause.
5. **Covering.** Second is covered on every force throw (2B on balls left of second, SS on balls right of it). First
   is covered by the 1B on every relay except when the 1B fielded the ball himself (`c4` at the 1B and in the 1B
   hole: the SS's relay reaches the 1B more than 24 px from the bag; nobody else covers first). In the original
   game those balls went through to RF, and on 2 balls in the 1B-2B hole nobody caught the relay at all (it rolled
   away); the assist covering fixed that. No stalls (the two "long" human plays are our script stopping after two
   throws).

So double plays are not broken: the human can turn them on the live build (more often than in the original game),
and the original computer turned them rarely (2 in 9 relays, mean -32). With `faster-runners` the computer's relays
miss by 7-46 frames and it turns none.

**Fix options** (speeds and arms are the owner's call; none applied):
1. **Quick release for the computer's throws.** Make the throw-speed code see `$C8` as 0 when the fielding side is
   the computer (side type `$C5`/`$C6` per `$0115`, as 7:`F99B` uses). About +16 frames per DP (both throws), mean
   relay margin about -12: a few DPs on the best plays. Room: the 4 bytes at 6:`CEEC` become a JSR plus a NOP, and a
   helper of about 14 bytes in bank 7 (`$FFD0`-`$FFF9`, 42 spare). It also speeds every computer throw (routine
   outs at first, steals) by up to 0.5 px a frame, so it is an arm change.
2. **A shorter wind-up on a throw by a fielder who caught a throw** (the pivot): 7 -> 3 frames, +4 on the relay only
   (+8 if every throw). Small alone. Room: a check in the wind-up countdown, about 10-15 bytes (bank 7 spare or bank
   3 with FAR, 3 bytes of call there plus the stub).
3. **Less boost on the batter's run to first after a force throw**, or the boost cut to x9/8 (drop the s/16 term,
   which saves 4 bytes in the speed helper): x9/8 gives back about 11 frames on every grounder and relay; it also
   gives back part of what the faster throws needed on long throws and steals (see E6 and the speed-spread section).
   0 extra bytes for x9/8; a force-play-only rule needs the runner's identity in the helper (about 10 bytes more,
   the helper sits at $EFA0-$EFDB with no room after it, so it would move to `$FFD0`).

1 + 2 together give about +24 on the computer's relays (mean about -4): roughly as many computer DPs as the human
gets. 3 alone does not reach that; 1 + 3 is the other pairing (about +27).

### Done: options 1 and 2 (2026-12-27, later)

The owner approved options 1 and 2. Two new switches in the Defense fixes menu, both on by default
(`src/patches/quick-throws.js`, tests in `tests/quick-throws.test.js`):

- **Computer fielders throw quickly** (`cpu-quick-release`). The 4 bytes at 6:`CEEC` (load `$C8`, compare with 4)
  become a JSR to our helper at bank 7 `$FFD0` and a NOP. The helper gives back `$C8` for a human side and 0 for a
  computer side (type `$C6` when `$0115` = 0, else `$C5`, non-zero = computer, which includes a real pad pressed on
  a computer side), with the carry as after the compare. 21 bytes (25 in 0ef6d55). `$BA` still cancels the bonus
  (that check comes first).
- **Quick release after catching a throw** (`quick-pivot`; "Quick relay throws" in 0ef6d55). Two hooks:
  - In the catch code, 6:`DDD0` (every catch; `($64)` = the ball, `($36)` = the catcher), the game's "Y = 1, load
    the ball's state" becomes a JSR to our helper at `$EEC4` and a NOP. The helper does the same load and also
    keeps the ball's state at the catch in the ball record's `+$0D`, a byte the game never uses (watched: always 0;
    a value poked there stays across plays). `$0B` there = the holder caught a thrown ball, at any base.
  - At the wind-up, 6:`CFA2` (the count load), our helper at `$EECF` loads count 4 (3 frames) when that byte is
    `$0B`, else the game's 8 (7 frames), with Y = `$0C` for the game's store that follows.
  - The marker always belongs to the thrower: the throw code takes him from the holder pointer `$62/$63`, and the
    only store to that pointer in any bank is in the same catch code (6:`DE09`-`DE0F`), after our hook. A drop (the catch
    code's error exit) writes the marker but not the holder; the pickup goes through the catch code again. A pivot
    man who runs with the ball before throwing keeps the quick wind-up (noted, not fixed).
  - **Review fix (2026-12-27):** 0ef6d55 read the thrower's own record `+$0D` instead. That byte is the catcher's
    own state at the catch (the game copies it at 6:`DDC8` and puts it back, AND `$FE`, after the catch animation;
    bank 1's computer-player code also writes it), so `$0B` there meant "covering second": it gave the quick
    wind-up to anyone who caught any ball while covering second (a grounder fielded by the man on second
    included) and missed throws caught at first, third and home. The marker above fixes both; we no longer read
    the fielder's `+$0D`.
- Space: bank 7 `$FFD0`-`$FFE4` (cpu-quick-release, 21 of the 42 spare bytes before the vectors) and `$EEC4`-`$EEDE`
  (quick-pivot, 27 bytes of the 29-byte filler gap the first faster-runners helper left before the bank-3 glue at
  `$EEE1`). The ROM holds 0xFF in both; a scan of all PRG for absolute operands in `$FFD0`-`$FFF9` found one hit, an
  inline-argument byte run after a JSR in bank 1 (data, not code), and no branch in banks 6/7 lands inside the
  three replaced 4-byte runs. Build-time checks refuse helpers that run past `$FFF9` or into the glue; the tests
  check the hooks, the helpers' ranges, that each fix changes only its own bytes, and the helpers on the test CPU
  (a batted ball caught while covering second keeps 7 frames; a throw caught at any base gives 3).

**Emulator, against live (8a9391b), same harness and states as the investigation above** (0ef6d55, before the
review fix; the rerun with the fix follows the table):

| Set | Live | With both fixes |
|---|---|---|
| DP set, computer: plays with 2 outs | 0 of 42 | 7 (4 force-and-relay, 3 on the slow ball to P: P to first, then 1B to second) |
| DP set, computer: relay to first, mean margin (best) | -28 (-7) | -11 (+9) |
| DP set, computer: force at second, mean margin | +47 | +58 |
| DP set, computer: all outs | 33 | 40 |
| DP set, human: DPs / relay margin mean (best) | 6 / -5 (+15) | 6 / -1 (+21) |
| Pivot (catch at second to release), computer / scripted human | 16 / 15 | 12 / 11 |
| Relay caught off the bag (1B fielded it, nobody covers first) | 2 (`c4` at 1B, 1B hole) | the same 2, no new ones |
| Routine grounders (32 plays) | 25 outs | 25, every play the same |
| Saved states (151 plays) | 61 outs | 62 (`c5` is now a 6-4-3 DP); no other play changed, no uncovered throws |
| Lag set (lag frames) | 41 | 49: all from `c7`, see below |

- `c7` lag: not lag. The relay now reaches first 11 frames sooner, so the game's between-plays pause (its frame
  counter stops, the ball still held) starts at frame 242 of the 250-frame window instead of 253. Run for 275
  frames, live shows the same 12-frame pause at 253. With quick release alone it is also 10.
- WATCH `c0` (40,000 frames): 35 plays, 16 outs, no uncovered throws, no loose-ball stall (worst 401 frames with
  the ball loose). Live had 27 plays, 12 outs, worst 597 (the games drift apart, so only the checks compare).
  WATCH `c12`: 22 plays, 10 outs, 2 double plays, no uncovered throws (live: 20 plays, 10 outs, 0 DPs, worst 398).
  It raised two loose-ball flags (state 3 for over 600 frames). I replayed the first: the ball sits still at
  (41, 369), behind home plate, with state 3 left over from a foul back. That is not a ball in play: it is the same
  leftover state 3 as the 845-frame flag from `c12` on an earlier build (see above). I did not replay the second.
- Steals: none came up in the WATCH games, and the saved states all start at the pitch, so none were scripted.
  From the throw speeds: a computer catcher's throw to second now leaves at up to 0.5 px a frame more (2.5 -> 3.0
  for an average arm), about 14 frames less on the 202 px from home to second: borderline steals against the computer
  become outs. Human catchers already got the bonus by pressing the direction with A.

**Rerun with the review fix** (the catch marker; same sets): the DP set gives the same totals as 0ef6d55 (computer
40 outs, 7 two-out plays, relay mean -11, pivot 12 frames; human unchanged; the same 2 relays caught off the bag).
Four plays changed, all the slow ball to P: the 1B who takes the pitcher's throw at first now winds up in 3 frames
before his throw to second (4 frames sooner than in 0ef6d55, which missed throws caught at first). No play in the
set had a batted ball caught by a man covering second, so 0ef6d55's wrong quick wind-ups did not show here.
Routine grounders 25 outs (every play the same), saved states 62 (identical to 0ef6d55, so one more than live: c5's
DP), WATCH `c0` 37 plays, 16 outs, no uncovered throws, no loose-ball flag (worst 401), WATCH `c12` the same as
before (22 plays, 10 outs, 2 DPs, the two leftover-state-3 flags). Lag was not rerun (the fix adds a 6-instruction
call per catch).

## Investigation: fast runners beat out grounders to short (St. Louis, 2026-12-26)

Owner report: against St. Louis, their fastest runners beat out any ground ball to the owner's SS. Investigated
only; nothing changed.

**Ratings.** Run speed is byte 13 of a hitter's record (see E6). St. Louis: Coleman $94 (the fastest in the game),
O. Smith $90, Herr $88, McGee $8C, the rest $7A-$86. Most hitters on the other teams sit at $78-$82; the range is
$76-$94. With `faster-runners` the runner moves rating x 19/16 / 256 H a frame.

**Method.** Live config (throw arm 2.5 infield, runners +19%, ratings on), human fielding side (`ha2`, `ha14`), the
throw to first pressed 8 frames after the SS has the ball (a quick player). A ground ball (rolling, no hop) is
injected at contact toward the SS (about (222, 330)) at 2.4 and 2.8 px a frame, and into the SS-3B hole at 2.8; the
batter's speed is poked to each rating at contact. The bag is reached at H 496 (106 H from the batter's start,
2-3 frames of start-up).

**Times (frames, 60 a second), grounder at the SS at 2.8:**

| Step | Frames | Seconds |
|---|---|---|
| Contact to pickup | 81 | 1.35 |
| Pickup to throw press (scripted) + 2 | 10 | 0.17 |
| Wind-up (ball state 13, the game's) | 7 | 0.12 |
| Throw flight to 1B (2.5 px/frame) | 53 | 0.88 |
| **Contact to ball at 1B** | **151** | **2.52** |

At 2.4 the pickup is 11 frames later (ball at 1B at 161); in the hole at 2.8 the ball is at 1B at 153-155.

Runner, contact to the bag: $7C 187 frames (3.1 s), $8C 167, $90 162, $94 157 (2.6 s).

**Margin at the bag (runner arrival minus ball arrival; positive = out):**

| Rating | At SS, 2.8 | At SS, 2.4 | Hole, 2.8 |
|---|---|---|---|
| $7C (average) | +36 | +26 | +33 to +35 |
| $8C (McGee) | +14 to +15 | +5 | +12 to +14 |
| $90 (O. Smith) | +9 | safe (+1) | +7 |
| $94 (Coleman) | +6 | safe (-4) | +2 to +4 |

A player who presses later than our script (most do) loses a frame of margin per frame: with a 15-frame reaction
Coleman is safe on all of these, O. Smith on most.

**Against real baseball.** The game runs at about 0.72 of real time: an average runner's 3.1 s is about 4.3 s real,
and the grounder-and-throw total of 2.5 s about 3.5 s. The fastest real runners take 3.9-4.0 s (0.92 of the average
runner); here Coleman takes 0.84 of the average runner's time. So the **spread** of run speed is about twice the
real one; the field, the throw and the average runner are in proportion. A routine grounder to short beats a real
fast runner by 0.2-0.3 s, about 10-13 frames at the game's scale; here it is 2-6 frames with a quick throw.

**Where the time goes.** Fielder reach and pickup are the same for every runner (81 frames at 2.8); release is 10
frames of the player's reaction plus the game's 7-frame wind-up; flight is 53 frames. The difference is all runner
speed: $94 against $7C is 30 frames.

**Options (effect on Coleman's margin, grounder at SS at 2.8, now +6):**
1. **Narrow the speed spread** (in the movement helper, like `faster-runners`): rating' = $80 + (rating - $80) / 2,
   then x 19/16. Coleman $8A (+17, out by about 0.28 s), O. Smith $88 (+20), the average runner almost unchanged
   ($7C -> $7E). Matches the real ratio (0.92). The steal check still reads the raw rating.
2. **Boost scaled by player**: the +19% for slow and average runners, about +9% for $8C and up. Coleman +20, average
   unchanged. Long throws and steals by fast runners lose some of what `faster-runners` gave back.
3. **Shorter release**: wind-up 7 -> 3 frames, +4 for every throw by every fielder (double plays and throws home
   too).
4. **A little more infield arm**: 2.5 -> 2.75 px/frame, flight 53 -> 48 frames, +5 (the owner found 3.0 strong).

1 fixes the cause (the spread) and leaves the average play alone; 3 or 4 help a little everywhere. Runner speed and
arm values are the owner's call.

### Done: option 1, the spread halved (2026-12-27)

The owner chose option 1. `faster-runners` (same switch, same label) now moves a runner by s x 19/16 / 256 H a frame,
s = $80 + (rating - $80) / 2 rounded toward $80; $FF (the trot) stays $FF. The helper moved to bank 7 $EFA0-$EFDB
(it grew from 29 to 39 bytes) and the bank-3 glue now ends at $EF9F (room for FAR and 6 stubs; 3 used). The steal
check and the lead-off still read the raw rating.

| Rating | s | Speed (/256 H a frame) | Before | Time vs before |
|---|---|---|---|---|
| $70 | $78 | 142 | 133 | 0.94 |
| $7C | $7E | 148 | 147 | 0.99 |
| $80 | $80 | 152 | 152 | 1.00 |
| $8C | $86 | 159 | 166 | 1.04 |
| $90 | $88 | 161 | 171 | 1.06 |
| $94 | $8A | 163 | 175 | 1.07 |

**Margins at the bag (same method, frames, positive = out):**

| Rating | At SS, 2.8 | At SS, 2.4 | Hole, 2.8 |
|---|---|---|---|
| $7C | +35 (was +36) | +24 (+26) | +31 to +33 (+33 to +35) |
| $8C | +22 (+14 to +15) | +13 (+5) | +19 to +21 (+12 to +14) |
| $90 | +19 (+9) | +9 (safe) | +17 (+7) |
| $94 | +17 (+6) | +7 (safe, -4) | +14 to +16 (+2 to +4) |

All twelve are now outs with the 8-frame scripted press; Coleman stays out on the routine grounder at 2.8 with up to
about 25 frames of reaction (was 14).

**What fast runners lose.** Steals and long throws are run at their speed as well: a $94 runner needs 7% more time
(a $90 6%, a $8C 4%): about 11 frames more over a full 106-H base length (155 -> 166), against the same catcher's
throw, so the borderline steals of the fastest runners turn into outs, and the computer still tries them (its steal
check reads the raw rating, $90 and up). Slow runners ($70-$78) gain 3-6%. The fly-ball set (56 flies, no runners on)
went from 24 to 25 outs (a line drive to LF); the saved-state suite went from 61 to 60 outs (`c5`: the second out of
a double play is now beaten by the batter, a slow-rated runner who gained speed). Lag and loose-ball checks: no
change (lag counts within one of before; the WATCH game ran 36 plays, 16 outs, no stuck ball). Steal success was not
measured in the emulator (the harness has no steal set): the numbers above are from the speed table.

## Ratings data (Task 12)

Two local-only scripts build the committed data; neither file holds names or ROM bytes.

- `scripts/match-rbi-rosters.mjs` reads the roster abbreviations from the owner's ROM and matches them to BaseballSim
  as in section 4 of the ratings design: the abbreviation's letters must appear in order in the surname, starting with
  its first letter (a first-name part in front, such as an initial, must fit the first name). Pool: the franchise's
  1986 and 1987 teams (the whole league's 1987 teams for the all-stars). Season: the one with most slots matched; on a
  tie the season from the section 4 table (Bo matches 15 of 16 in both years). Several candidates: the closest name
  (fewest surname letters left out), then most playing time. One manual pick (Na slot 6: the abbreviation has a letter
  his surname lacks). Seasons found agree with the section 4 table. Output `data/rbi-roster-map.json`: per team the
  season key, 16 `{ id, season }` and the position map.
- Positions: an exhaustive search over the 8 starters picks the assignment with most primary-position fits, then
  fits where the player has a real (not 35) Range and Fielding rating, Fielding as tie-break. Four starters end up
  out of position, all DH-type hitters or a doubled position: Ca RF, Bo CF, Am CF and Am RF.
- `scripts/build-rbi-ratings.mjs` (`npm run ratings`) writes `data/rbi-ratings.json` with the formulas of section 3.
  Population for every z-score: all non-pitcher rows of the 52 BaseballSim teams of 1986-87, weighted by plate
  appearances, per position for Range/Arm/Fielding (35 placeholders left out). Two adjustments: the arm sd has a
  floor of 8 (BaseballSim caps 1B/3B arms at 70, sd about 2.5, which would turn a few points into the full range),
  and a re-centring step: the R.B.I. starters (contenders and all-stars) rate above that population (average speed
  delta +1.9, arm +0.9 before the step), so the rounded average (speed 2, arm 1) is subtracted from every hitter.
  After it the 80 starters average -0.07 speed and -0.15 arm; error bytes average 7.7 (team bytes in the game: 4-12).
- Ranges over the 120 hitters: speed -16..+14, arm -8..+7, error 3..20. Pitchers are 0/0/0 (game values).

## Defensive ratings: implementation facts (Task 13)

Fix `ratings` ("Defensive ratings (real players)", on by default, in the menu), `src/patches/defense-ratings.js`.
The Task 7 design moved to bank 3 (bank-7 space went to the far-call glue):

| Bank 3 | Size | Content |
|---|---|---|
| `$B800`-`$B84F` | 80 | POSMAP: per team, batting spot of C, 1B, 2B, 3B, SS, LF, CF, RF |
| `$B850`-`$B8EF` | 160 | SPEED delta (signed), index team x 16 + roster slot |
| `$B8F0`-`$B98F` | 160 | ARM delta (signed) |
| `$B990`-`$BA2F` | 160 | ERROR byte, 0 = team value |
| `$BA30`-`$BB04` | 213 (limit `$BBFF`) | code: RATE, ERRCHK, FIND, TEAM |

Two more bank-7 stubs (RATE `$EF78`, ERRCHK `$EF88`, after assist's three); the glue now ends at `$EF97` (68 bytes
left before `$EFDB`). `defense-ratings.js` imports `assist-fielding.js` first so the stub order cannot change.

**Hook facts (disassembler, terminal only).**
- RATE: 6:`D9D8`-`D9E5` is 14 bytes: Y = 9, load `$D9FF,X`, store at `($36),Y`; Y = 10, load `$DA00,X`, store. X =
  row x 6 (computed at 6:`D9AD`-`D9B3` from the code, or the alternate rows 9-11). 6:`D9E6` reloads Y and A, and
  nothing from there to the `JMP $DA43` reads X; `$DA43` sets X itself before using it. The record pointer is `$36/$37`
  (the same one the whole reset routine writes through). `$23` is scratch here (6:`D9AD`).
- ERRCHK: 6:`DDDE`-`DDEC` puts the fielding team in X (`$0117` when `$0115` = 0, else `$0116`), calls the random
  routine (7:`EE67`, A = random byte), then 6:`DDEF` compares with `$DA82,X` and 6:`DDF2` branches on carry (set =
  clean catch). The catching fielder's record is at `($36)` (6:`DDFB` writes his state through it).
- Bank 6 sits at `$C000` for the far call (only R7 is switched), so RATE reads the position tables at run time,
  including the arm bytes the throw-arc fix changed (0x28 infield/catcher, 0x24 outfield). Speed table: 0x80
  infield/catcher, 0x90 outfield, alternate rows the same.

**What it does.** RATE does the replaced copy, skips the pitcher (code 5), then FIND: p = code - 5, team as above,
spot = POSMAP[team x 8 + p - 1] (9 for P), scan the fielding half of `$0640` (offset `$0115` XOR `$10`) for the spot.
Found: `+9` = clamp(`+9` + SPEED, 0x40, 0xF0), `+A` = clamp(`+A` + ARM, 0x1C, 0x40) (signed add with overflow handled).
Not found, or a team byte over 9: the table values stay. ERRCHK keeps the random byte, takes the team byte, swaps in
the player's ERR byte when FIND finds him and it is not 0, and ends with `CMP`; the far call returns the carry. With
the data's arm range (-8..+7) every arm stays inside the clamp: infield 0x20-0x2F, outfield 0x1C-0x2B.

**Feel-measure option** (local tool only): `?ratingsOverride=<teamSlot>:<rosterSlot>:err=255[,arm=8,speed=..][;...]`
edits the built tables before patching.

### Emulator check (own Vite on 5237, all default fixes on)

A page logger read every fielder's `+9`/`+A` 3 and 60 frames after each contact and compared them with table value +
his delta worked out in the page from `$0640`/`$0650`, `$0115`-`$0117` and the JSON (clamps included).

- **Values.** WATCH games, Ca vs Dt: a fresh game (34 plays, 522 fielder checks), the c0 savestate run to the end
  (15 plays, 252 checks; by then both lineups showed substitutions: players taken out (`$FF`) and a new man in spot
  9), 40
  other savestates (53 plays, 936 checks), and a fresh game with overrides (56 plays, 864 checks). Both half-innings in
  every run. **0 mismatches.**
- **Not a fielder play.** A foul ball that is not played (ball state 3 then straight back to 0) leaves the record
  pointers `$6E`-`$7F` on other objects (runner records, codes that are draw-order numbers); the logger skips those
  plays (5-6 a game). Nothing of ours runs then.
- **Arms.** With the real data the strongest throw seen was 0x2F (Dt) at speed 0x2F0 (bonus included): caught in the
  air (ball still 6 px up at the catch). With an override of arm +8 for all 16 starters (0x30 infield, 0x2C
  outfield): throws at 0x300 and 0x320 (3.125 px/frame with the bonus), all 8 throws of that run caught in the air (4-7
  px up). In the 56-play run 37 of 39 throws were caught, the other 2 still in flight when the play ended; none bounced.
- **Errors.** `?ratingsOverride=2:0:err=255;2:1:err=255;2:2:err=255;2:3:err=255` (four Dt starters): all 5 of their
  pre-bounce catches were drops; the other 30 pre-bounce catches gave 1 drop (Ca's pitcher, who uses the team byte).
  An earlier run with two of them overridden: 1 catch by them, a drop; 2 by others, clean. (The dropper is the
  fielder nearest the ball on the frame before ball state 14.)
- **Lag** (70 ms check, c0/3/4/12/5/7, same session): default fixes without ratings 36 (9, 9, 4, 11, 2, 1); with
  ratings 37 (9, 9, 5, 9, 3, 2). RATE runs once per fielder per play and ERRCHK once per catch, so no change was
  expected.
- **Loose balls** (56-play run): 10 loose stretches over 300 frames, longest 510 (the earlier check: 514).
- Not seen: a pinch hitter in a field position (the unit test covers it). In WATCH runs at full speed the page's
  frame counts are not reliable while the tab is not being scripted; the numbers above are plays and catches.

### Ratings: review notes (2026-12-26)

- The arm clamp floor (0x1C) assumes "Throws carry to the base" is on (defaults 0x28/0x24). With it off, the game's own arms (0x20/0x1E) leave the weakest arms only about -4/-2 below default.
- Re-centring subtracts the shift from every hitter, including out-of-position ones, so their penalty ends up about speed -5 and arm -3 relative to the raw scale (still a small penalty relative to the average starter).
- Population weighting counts a player's total PA at each position he is rated at; the effect is small after re-centring.
- A ratingsOverride err of 255 still lets about 1 catch in 256 through (the random byte can equal 255).
