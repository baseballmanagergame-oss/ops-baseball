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
| `$0470` P, `$0480` 1B, `$0490` 2B, `$04A0` SS, `$04B0` 3B, `$04C0` LF, `$04D0` CF, `$04E0` RF | **Fielder records** | Sprite match on every frame; 1B poke moved his sprite; each one's movement matches its slot in the velocity table |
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
| `$0199-$01BC` | **Fielder velocity table**: 9 entries of 4 bytes, in scoring order (P, C, 1B, 2B, SS, 3B, LF, CF, RF). Each entry: dU (16-bit signed, 1/256 px/frame), then dH | 1B and 2B entries equal the per-frame displacement on 100% of moving frames; others 87-95%. Order matches position numbers 1-9 |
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
