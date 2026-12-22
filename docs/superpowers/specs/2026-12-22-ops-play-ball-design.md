# O.P.S. Baseball "Play Ball": Design (Step 1)

An original arcade baseball game built into O.P.S. Baseball. It plays like the NES-era arcade baseball games the owner loves, with R.B.I. Baseball as the feel target. Nothing needs to be loaded: teams come built in.

## Roadmap (each step is its own spec, plan and build)

1. **Playable game (this spec).** Single player against the computer, plus computer-vs-computer watch mode. All 3,081 historical team-seasons. The engine is online-ready.
2. **Online play.** First a device-to-device invite link, then a lobby with quick match on a small free server.
3. **Teams and rosters.** Editing teams and rosters, and adding custom teams.
4. **Saved stats and seasons.** Stats that carry over, schedules, standings.

## Guardrails (originality and data)

- **Nothing from R.B.I. Baseball is copied.** No code, graphics, sound, screens, names or layouts. The only things shared are the genre conventions: the camera angles, the style of controls, and the pacing.
- **Reference material stays local.** Screenshots and timing measurements of R.B.I. come from the owner's own copy, which runs only on their PC. They stay in the gitignored `.superpowers/` folder and are never committed or published. The ROM rules from v1 still apply.
- **Team names are text only, with no logos.** Teams use real colors from BaseballSim data, and uniforms are generic.
- **Real player names are used.** The owner accepts this, matching BaseballSim.
- **Data credits shown in the app:**
  - The Lahman Baseball Database from SABR, which is free for non-commercial use with attribution.
  - The Retrosheet notice: "The information used here was obtained free of charge from and is copyrighted by Retrosheet. Interested parties may contact Retrosheet at www.retrosheet.org."
- **The game stays free and non-commercial.**

## Where it lives

- It lives in the existing O.P.S. Baseball app, on the same site and in the same PWA.
- **Home screen:** the main button is **Play Ball**, the new game. **Play your own ROM** stays available as a secondary option.
- **Code layout:** game code goes in `src/game/`, and the existing emulator code is unchanged.
- **Offline use:** the engine, art and team index are precached. Team files are cached the first time each team is used.

## Team data

- **Source:** BaseballSim's built team folders at `C:\Users\matty\BaseballSim\data\teams\<YEAR>_<TEAM>\`. Each folder has `meta.json`, `batting.csv` and `pitching.csv`, for 3,081 team-seasons.
- **Converter:** `scripts/build-teams.mjs` runs locally (CI can't see that folder) and writes these files, which are committed:
  - `public/teams/index.json`: year, id, name, league, W-L, colors and DH flag for every team.
  - `public/teams/<YEAR>_<TEAM>.json`: about 2 KB each. It holds the lineup, bench, pitchers and ratings.
- **Each player carries:**
  - name, number, position, bats/throws
  - display stats: AVG, HR and RBI for hitters; W-L, ERA and K for pitchers
  - game ratings on a 1–99 scale
- **Initial conversion from stats to ratings.** These are tuned later with computer-vs-computer runs.

  | Rating | Comes from |
  |---|---|
  | Contact | batting average and strikeout rate, adjusted for the era's league average |
  | Power | home runs and extra-base hits per at-bat, adjusted for the era |
  | Speed | BaseballSim `Speed` |
  | Steal | BaseballSim `Steal` |
  | Arm / Range / Fielding | BaseballSim's per-position values, at the player's main position |
  | Bunt | BaseballSim `Bunt` |
  | Pitcher velocity | strikeouts per 9 innings, adjusted for the era |
  | Pitcher curve (movement) | ground-ball rate and home runs allowed |
  | Pitcher control | walks per 9 innings |
  | Pitcher stamina | innings per game appeared |
  | Platoon effect | the split stats against left- and right-handers, used only for the computer's matchup choices |

- **DH rule:** from the league and era. The `is_al` flag and year follow BaseballSim's rules.
- **Converter tests:** the converter has unit tests, using a few fixture teams.

## Engine (online-ready)

- **Fixed step:** the simulation runs at 60 steps per second, separate from rendering. Rendering may skip or blend frames, but the simulation never does.
- **One seeded random-number generator:** no `Math.random()` or clock time inside the simulation.
- **Input only:** the only things that change the game are the two controllers' button states each step. The computer opponent is a controller that produces button states.
- **Replay:** a seed plus the recorded inputs reproduces a game exactly. That's used for bug reports, for tests, and later for syncing online play.
- **Sim and rendering kept apart:** the game state is plain data. Rendering reads it and never changes it.
- **Module layout in `src/game/`, one job per module:**
  - `rng.js`
  - `state.js`: game state and rules for count, outs, bases, innings, scoring and force plays
  - `pitch.js`, `bat.js`, `ball.js`: ball flight, contact and bounce
  - `fielders.js`: assisted fielding movement, catching, throwing
  - `runners.js`
  - `ai.js`: the computer opponent and difficulty
  - `manager.js`: substitutions
  - `render/`: the at-bat view, the field view, the HUD and pixel font, and the Scale2x smoothing
  - `audio.js`
  - `input.js`: reuses the keyboard and touch controls, mapped to controller states
  - `tuning.js`: every number that affects feel, in one place

## Gameplay (same style as R.B.I.)

- **Pitching:**
  - Hold up for a fastball, nothing for a normal pitch, or down for a change-up at release.
  - Push left or right during flight to curve. The amount depends on the curve rating.
  - Top speed comes from velocity, and the pitcher's control sets how much the release point wanders.
  - Fatigue lowers velocity and control as the pitch count rises, based on stamina.
- **Hitting:**
  - Move within the batter's box. Tap A to swing; contact depends on timing and on where the bat meets the ball.
  - Contact sets the size of the sweet spot, and power sets exit speed.
  - Hold B to square around and bunt.
- **Fielding (assisted):**
  - The fielder best placed to reach the ball runs to it automatically.
  - Once he has the ball, the player chooses the base with a direction plus A (up = 2nd, right = 1st, left = 3rd, down = home).
  - Throw speed and accuracy depend on arm; reaction and coverage depend on range.
- **Running:** B plus a direction sends runners forward, and A plus a direction sends them back. Stealing happens during the pitch. Speed rating applies.
- **Rules:**
  - 9 innings, extra innings, walk-offs, balls/strikes/outs, force and tag plays.
  - Tagging up on fly balls, and foul balls (a strike unless there are already two).
  - Hit by pitch is left out of step 1.
- **Time-out menu (Start):** change pitcher (bullpen with fatigue shown), pinch hitter, pinch runner.
- **Game flow:**
  - Choose Play vs CPU or Watch, then the difficulty.
  - Pick a year, then your team, then the opponent (any year).
  - Choose home or away. The batting order and starting pitcher come from the data, and the starter can be changed.
  - Then the game, then a final box score.

## Computer opponent and difficulty

Player ratings never change between levels. Only the computer's skill and smarts differ.

| | Easy | Normal | Hard |
|---|---|---|---|
| **Pitching** | Mostly strikes down the middle, few speed changes, late or no curve | Mixes speeds, sometimes tries to get you to chase, uses best pitch when ahead in the count | Notices your timing and your chasing habits and pitches against them, changes his pattern, curves late, saves best stuff for big moments |
| **Hitting** | Wide timing errors, chases bad pitches, almost never bunts | Decent timing, takes some balls, bunts in obvious spots | Sharp timing, rarely chases, moves toward where you pitch |
| **Fielding and running** | Slow reactions, occasional wrong base, cautious running | Correct throws, takes the obvious extra base | Fast reactions, always the right base, smart tag-ups and steals, runs on weak arms |
| **Manager** | Rarely changes pitchers | Pulls a tired starter | Matchup relievers using the lefty-righty splits, late pinch hitters |

- **Settings:** each level is a set of settings in `tuning.js`: reaction delay, how far timing is off, how often it chases, whether it learns your habits, base-running aggressiveness and the manager's rules.
- **Randomness:** the computer's mistakes come from the shared seeded random-number generator.

## Look and sound

- **Resolution:** the native picture is 256×224, smoothed with Scale2x twice (4×) and then scaled to fit the screen.
- **Approved art direction:** the mockup files `pixel-atbat-v8.html` (at-bat) and `compare-rbi.html` (field), in `.superpowers/brainstorm/989-1797962269/content/`. Key points:
  - **At-bat camera:** a raised view from behind home plate, looking out at the whole infield, full width, with rounded HUD boxes for inning/score, count/runners and the pitcher and batter cards.
  - **Batter:** stocky and outlined. For a right-handed batter seen from behind, the shoulder line points at the pitcher, the front leg is hidden behind the back leg with only the toe showing, the hands are clearly visible by the back shoulder, and little of the face shows. A left-handed batter is the mirror image, in the other box.
  - **Field view:** angled from above, with round-edged sprites. Team colors are used for uniforms.
- **Sprite frames for step 1:**
  - Batter: stance, stride, swing (3 frames), bunt, run cycle.
  - Pitcher: set, windup, release.
  - Fielder: idle, run (2 frames), catch, throw.
  - Runner: run (2 frames), slide.
  - Catcher and umpire.
- **Sound:** original 8-bit effects made with the browser's Web Audio synthesizer (bat crack, the ball hitting the glove, the umpire's call, the crowd, a short organ riff). There are no sound files.

## Getting the feel right (build order)

1. **Measure the original.** Frame-step the owner's copy in the local emulator and record target numbers in `docs/feel-targets.md`:
   - pitch travel time for each speed, and how far a curve moves
   - the swing timing window and swing length
   - exit speeds for grounders, liners and fly balls
   - runner speeds from home to first and between bases
   - fielder speed and throw speed
   - the delay before the view switches to the field
2. **Feel prototype.** Only the at-bat loop (pitch, swing, contact, ball off the bat), with placeholder results and a hidden tuning panel (sliders for every value in `tuning.js`, saved locally on the device).
   - **Checkpoint 1 (owner):** "Does the at-bat feel like R.B.I. on your phone?"
3. **Fielding and running.** The field view, assisted fielding, throws, runners, outs.
   - **Checkpoint 2 (owner):** "Do plays on the field feel right?"
4. **Full game.**
   - Innings and rules, team picker, time-out menu, computer opponent at all three levels, watch mode, box score.
   - A balance check: thousands of headless computer-vs-computer games per era. League batting average, home runs and strikeouts should land near real era norms.
5. **Playability test (owner sign-off, required before release).** The owner plays full games on the phone and on the PC, and signs off on two things:
   - **Game physics:** pitch speed and curve, ball flight off the bat, bounces, fielder and runner speed, throws.
   - **Fun factor:** pace, difficulty curve, close games, whether they want to play again.
   - Anything flagged is adjusted in `tuning.js`, or in code if needed, and played again until the owner signs off. Release does not happen without this sign-off.
6. **Release.** Deploy, then the owner checks the live version on the phone.

## Error handling

- **A team file fails to load** (offline and never cached): show the message "This team isn't saved on this device yet. Connect once to download it", and keep the picker open.
- **Bad or missing team data:** the converter fails loudly while building, and never ships a broken team.
- **Pause and resume:** the game pauses when the app is hidden, and an in-progress game is auto-saved (seed, inputs and step) so it can be resumed later.

## Testing

- **Unit tests:**
  - rules (count, outs, force plays, scoring, extra innings, the walk-off ending)
  - the rating conversion, using fixture teams
  - the random-number generator
  - AI decisions in fixed situations
- **Determinism test:** the same seed and inputs produce an identical final state and box score.
- **Headless simulation:** computer-vs-computer games run without rendering, for the balance check.
- **Owner checkpoints:** checkpoints 1 and 2, then the playability sign-off on physics and fun. These are the real acceptance tests.

## Not in step 1

Online play, roster editing, custom teams, seasons and saved stats, hit by pitch, weather and ballpark differences, injuries.
