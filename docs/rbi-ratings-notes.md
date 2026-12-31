# R.B.I. Baseball (NES) - ratings and game-state notes

Local research on the owner's own copy of the game, run in the local feel-measure tool
(`tools/feel-measure.html`, served by `npx vite --port 5191`). No game code, graphics, names or data tables are
copied here: only ROM offsets, RAM addresses, our description of what they hold, and numbers we measured
ourselves. Earlier findings this builds on are in `docs/rbi-fielding-notes.md`.

ROM layout reminder: 64 KB PRG, MMC3. File offset = 16 + bank x 0x2000 + (CPU address & 0x1FFF); bank 7 is fixed
at `$E000`.

## Live RAM access in the app (Task 1)

- The fceumm core build we ship (Nostalgist 0.23, `public/cores/fceumm_libretro.*`) does **not** export
  `_retro_get_memory_data` / `_retro_get_memory_size`. Its Emscripten module exposes only `_malloc`, `_free`,
  `_main` and RetroArch's `_cmd_*` commands. So the app uses the fallback.
- Fallback (`src/ram-locate.js`, same method as the research tool): pause, take a save state, find its RAM section
  (`RAM\0` + size 0x800), search the wasm heap for that 2 KB, resume, wait 300 ms and keep the one copy that changed
  (the others are save-state buffers). The pause matters: without it the live RAM moves on while the state is
  taken and searched, so only stale copies match and the search finds nothing.
- Checked in the browser: the app's `locateRam` found the same heap base as the tool's `ram.locate()` three times
  in a row.
- `emu.ram()` locates once and again after `loadState` / `reset`. It never resumes a game the player paused, and a
  failed try while the player has the game paused is not remembered (RAM cannot be told apart from the copies
  while nothing runs).

## Player records (Task 2)

**Table.** 10 teams x 16 players x 16 bytes = 2,560 bytes from file offset `0x10` (bank 0, CPU `$8000`), teams in
team-select order (the order of `$0116`/`$0117` and of `data/rbi-roster-map.json`). Record of team t, slot s:
`0x10 + (t x 16 + s) x 16`. Slots: 0-7 starters in starting batting order, 8-11 bench, 12-13 starting pitchers,
14-15 relievers.

**How it was checked.** Every byte's range over the 160 records (terminal only); correlation of each byte with the
players' real 1986-87 stats (BaseballSim, matched through `data/rbi-roster-map.json`); the game's own display
(batter and pitcher boxes); the code that reads each value (disassembler, terminal only); and in-memory patches
(`?patch=`) or RAM pokes with the effect measured in the emulator. Positions are byte offsets in the record.

| Byte | Hitters (slots 0-11) | Pitchers (slots 12-15) |
|---|---|---|
| 0 | Roster slot number (equals the slot for all 160). The game treats a record as a pitcher when this is 12 or more | same |
| 1-6 | Name, 6 letter codes, padded with spaces | same |
| 7 | Bats: 0 = right, 1 = left. Only 0/1 seen; switch hitters are stored as 1 | Bit 0: throws (1 = left). Bit 1: second delivery style. High nibble: **sinker** chance (2-14) |
| 8 | Average: shown as (150 + value) / 1000, so .150-.405 can be stored. Seen .193-.370 | ERA: shown as (100 + value) / 100, so 1.00-3.55 can be stored. Seen 1.10-3.51 |
| 9 | Home runs (shown as is). Seen 0-49 | **Slow pitch** speed (Up held). Seen 133-176 |
| 10 | **Contact** penalty (lower is better). Seen 4-38 | **Normal pitch** speed. Seen 157-186 |
| 11-12 | **Power**, 16-bit little-endian. Seen 708-954 | 11: **Fast pitch** speed (Down held), seen 173-216. 12: **curve**, two nibbles (right: 3-12, left: 2-11) |
| 13 | **Speed** (run speed, 1/256 px per frame). Seen 118-148 | **Stamina**. Starters 40-54, relievers 12-16 |
| 14-15 | Always 0 | Two aim points used only when the computer pitches. Seen 105-147. Not ratings |

Letter codes (a rule, not a table): 0x00-0x09 digits, 0x0A-0x23 capital letters A-Z, 0x24 space, 0x25 full stop,
0x28-0x41 small letters a-z. Checked against the names shown for six players (batter and pitcher boxes, pitcher
select screen). Patching a pitcher's bytes 7-15 left his shown name unchanged.

### What each value does

- **Average, home runs, ERA (display only as far as we saw).** The batter box showed .258 / 5 HR for a record with
  108 / 5; the pitcher box showed 2.90 and 3.34 for 190 and 234. A patched ERA byte of 18 showed **1.18**: the
  byte cannot hold ERAs over 3.55, and 13 of the 40 pitchers have a byte that reads as a 1.xx ERA where the real
  season ERA was 3.66-4.89 (it wrapped past 255). The game shows the wrapped number. Our cards show our own ERA.
- **Bats (hitters).** The batted-ball code (6:`C82E`, 6:`C877`) uses bit 0 to mirror the spray direction and to take
  0x80 off the launch speed of balls hit to the opposite field. Batters with 1 stand on the left side of the plate.
- **Power** (confirmed). It is the launch speed of the batted ball (6:`C86B`). Patched every hitter to power 0x400
  and contact 0 (WATCH mode, 16 batted balls): 14 left at exactly 0x400 or 0x380 (opposite field), whatever the
  mis-hit step. The other two were balls toward the foul lines (another code path, lower fixed speeds).
- **Contact** (confirmed). The launch speed loses contact x k, where k comes from a small table indexed by the
  mis-hit step `$0143` (6:`C8A1`-`C8DC`). Patched contact to 0x20 (17 batted balls): speeds 0x400 (squarely hit),
  0x3E0, 0x3C0, 0x380, 0x360, 0x340, i.e. 0x20 per step lost. With contact 0 the step made no difference. So it
  is a "mis-hit penalty": lower = better contact. Among direct references to the batter copy we found no other
  reader of this byte, so "contact" in R.B.I. appears to mean how much a mistimed swing is punished (not
  checked: reads through pointers elsewhere).
- **Speed** (confirmed earlier, `docs/rbi-fielding-notes.md` "E6 faster runners"): run speed of batter and
  runners; computer runners steal only at 0x90 or more.
- **Pitch speeds** (confirmed). Pad at release (6:`C1F1`): Up = slow (byte 9), neither = normal (byte 10),
  Down = fast (byte 11); the pad bits are Up 0x08, Down 0x04 (checked by pressing and reading RAM). Pitch speed
  = value x 8 - 0x40 + random 0-0x7F (5:`9908`). Measured 7 computer pitches of one pitcher: every speed fell
  inside the window predicted from his three bytes for its type (within 0-0x7F above value x 8 - 0x40). Velocity grade: the fast speed (byte 11) is the natural choice; normal and slow move with it.
- **Curve** (confirmed). While the pitch is in the air, holding Right adds the high nibble to the ball's
  sideways speed every frame and Left subtracts the low nibble (5:`9A67`-`9A88`). With every pitcher's curve
  patched to 0xFF the pitched ball (record `$0420`) changed sideways speed by exactly 15 per frame on 13 of 20
  computer pitches; with 0x00 it never did. The two directions can differ (most pitchers have different
  values); a single grade could use the sum or the larger of the two.
- **Sinker** (confirmed; this is the "drop" the owner remembers; it lives in byte 7, not in the two bytes
  usually called unknown). Only slow pitches can do it: once the ball passes a set point, if a random 0-15 is below the
  high nibble of byte 7, the ball's speed is halved and `$0134` is set to 1 (5:`9A1F`-`9A5E`). Patched to 0xF:
  4 of 5 computer slow pitches dropped; patched to 0: 0 of 5; normal and fast pitches never did.
- **Delivery style (byte 7 bit 1)**: changes how much the pitch's sideways speed is scaled at release
  (5:`995B`). Four pitchers have it. Effect on screen not checked: **unconfirmed** what it looks like.
- **Stamina** (confirmed). Each pitch costs 1 (normal) or 2 (slow or fast) from the live copy
  (6:`C1F1`-`C22C`; measured on one computer pitcher: -2, -2, -2, -1, -1 over fast/slow/fast/normal/normal).
  At 0 every further step tires him (6:`C22D`-`C283`): slow, normal and fast speeds each lose 2 (slow not below
  0x40), and every second step both curve nibbles and the sinker nibble lose 1. Poked to 0 and watched: exactly
  that (after one fast pitch, two steps: each speed 4 lower, slow first rounded down to even, each curve nibble
  and the sinker nibble 1 lower; after the next normal pitch, one step: each speed 2 lower).
- **Bytes 14-15** (the other "unknown" byte): read only by the computer-pitcher logic (bank 1 `$A3E6` area,
  printed as 1:`83E6`), as two horizontal aim points it picks between at random (with fixed spots and a centre
  aim when the bases are loaded). Not a rating; not shown.

### Pitchers batting

Pitchers have **no batting values of their own** (confirmed in a game). When a batter's record is copied for his
at-bat (bank 5, `$B37A`), a record whose slot byte is 12 or more gets the same fixed values for every pitcher:
average .150, 0 home runs, a contact penalty worse than any hitter's, power below any hitter's, and a run speed
near the hitters' low end. Each fixed value is the operand of a load-immediate at bank 5 `$B3B1-$B3D3`; the app
reads them from the owner's ROM at run time (file offsets in `src/ratings/rbi-layout.js`, `PITCHER_BATTING`,
after checking the opcode before each) and grades them against the hitters (all F/F/F on this ROM; the pitchers
are not added to the hitters' population).

Confirmed in a CPU-vs-CPU game: when each team's pitcher came up in spot 9 (team 1 slot 12, and team 0 slot 14, a
reliever after a computer pitching change), bytes 8-13 of his live batter copy (`$0620`/`$0630`) were exactly the
ROM's fixed values, and the card showed "P" with the three batting grades.

Also: a pinch hitter gets +0x40 power for that at-bat when he comes in (bank 5 `$AEBC`). Seen in the code and
once in the 1P game: after a pinch hit, his live batter copy's power was 0x40 above his ROM value.

## Live game state in RAM (Task 3)

**Method.** Full 2 KB RAM snapshots every 2-3 frames in WATCH games (about 13,000 frames over 3 recordings:
23 at-bats, 2 half-inning changes, 28 pitches) and a 1P game (Ca vs Bo: 2 timeouts with menus, 1 pinch
hitter, 2 pitching changes by the human side, about 40 pitches). Candidates were narrowed with
`changedAddrs` style comparisons around known moments (pitch, new batter, side change, Start pressed), then
the code that reads or writes them was looked up. "Team A" = team `$0116` (bats first), "team B" = `$0117`.

| Address | What it holds | Evidence |
|---|---|---|
| `$0021` | Main mode: 16 during a game; other values (12, 14 seen) on the title, team and pitcher select screens | Constant 16 from the first pitch on, in all recordings |
| `$0022` | **Play phase** during a game. 3 = between half-innings / before the game (scoreboard screens), 4 = half-inning starts, 5/6 = next batter or next pitch being set up, **7 = batter in the box, waiting for the pitch**, **8 = pitch on its way**, 9 = pitch arrives (1 frame), **10 = after the pitch: ball in play and its result**, 11-14 = called ball/strike/foul shown, 15 = play over (1 frame), 1 = side retired (1 frame) | Sequences repeat on every pitch (7 -> 8 -> 9/11 -> 10 or 12-14 -> 15 or back to 6/7); 3 for about 3.4 s at each half-inning change |
| `$0115` | Batting side: 0 = team A bats, `$10` = team B bats (known) | Flips at each half-inning change |
| `$0120` / `$0121` | **Current batting spot (1-9)** of team A / team B | Advances when the next batter comes up (phase 5/6); the team that just finished advances at the side change, so its leadoff is ready |
| `$0640-$064F` / `$0650-$065F` | Lineup by roster slot (known): spot 1-9, 0 = bench, **`$FF` = taken out**. Current pitcher = the slot holding 9 | Pinch hit: old batter -> `$FF`, bench slot 8 -> his spot. Two pitching changes: old pitcher -> `$FF`, reliever -> 9 |
| `$0600-$060F` / `$0610-$061F` | **Current pitcher's record** of team A / team B (live copy; byte 0 = his roster slot) | Reloaded at each pitching change (bank 5 `$B319` copies the slot holding spot 9) |
| `$060D` / `$061D` | **Live stamina** of team A's / team B's pitcher | -1 per normal pitch, -2 per slow or fast; the fatigue code works on these |
| `$0620-$062F` / `$0630-$063F` | **Current batter's record** of team A / team B (byte 0 = his roster slot; pitchers get the fixed batting values; pinch hitters +0x40 power) | Changes at each new batter and on a pinch hit |
| `$011C` / `$011D` / `$011E` | Strikes / balls / outs | Count matches the pitch results; reset at each new batter |
| `$0135` / `$0136` | Speed of the last pitch (16-bit) | Changes exactly once per pitch (28 of 28), about 1 s after the wind-up starts |
| `$0112` | Type of the last pitch: 0 slow, 1 normal, 2 fast | Set at the wind-up |
| `$0198` | **Timeout ("TIME") is up**: 1 from Start until play resumes, including while the pinch-hitter or relief menu is open | 0 -> 1 -> 0 twice with Start; stayed 1 with the menu open; cleared when a substitute was chosen; never 1 in 8,000 frames of normal play |
| `$0451` | Ball state (known): 3-13 = batted ball in play / being fielded | |
| `$0090` | Game mode chosen on the title screen: 0 = 1P, 1 = 2P, 2 = WATCH | Read while moving the title cursor; bank 5 `$A000` sets `$C5`/`$C6` from it |
| `$00C5` / `$00C6` | Controller type of team A / team B: 0 = human pad, non-zero = computer | 1P: 0 / `$80`; WATCH: 1 / 1; 2P: 0 / 0 (set from a small table per mode) |
| `$00E2` | Computer strength level, 1 in the first 1P game (raised later in a 1P run) | When a pitcher of team B is loaded in a 1P game, he gets `$E2` x 8 extra stamina; team B's batters also get a smaller mis-hit step |

**Derived values (what the app needs).**

- **Batting team** = team A if `$0115` = 0, else team B. Fielding team = the other.
- **Batter**: slot = byte 0 of `$0620 + $0115`; also the lineup spot in `$0120 + ($0115 >> 4)`.
- **Pitcher of each team**: slot = byte 0 of `$0600` (team A) / `$0610` (team B), or the slot holding 9 in its lineup.
- **New batter**: the triple (side, batting spot, batter slot) changes. The spot alone is not enough: a pinch hitter
  keeps the spot, and the first batter of a half-inning has the spot set at the previous side change.
  Show the card when that triple changes and phase `$0022` = 7.
- **First pitch thrown**: phase 8 seen since the new batter (or `$0135/$0136` changed, or balls + strikes > 0).
- **Ball in play**: phase 10 with ball state `$0451` in 3-13. **Between innings**: phase 1-4. **Menus**: `$0021` is
  not 16. **Timeout**: `$0198` = 1.
- **Stamina**: live = `$060D` / `$061D`; full = the ROM's stamina byte for that pitcher, **plus `$E2` x 8 for team B
  in a 1P game** (`$0090` = 0). Measured at the first pitch: team A's starter 50 (ROM 50), team B's 52 (ROM 44 + 8).
  When it reaches 0 the pitcher keeps losing speed and curve with every pitch (see Task 2), so the bar can show
  "empty" from then on.
- **Used players**: lineup byte `$FF` = taken out (pinch-hit for, or relieved). Bench players never used = 0.
- **Human side**: team A is human when `$C5` = 0, team B when `$C6` = 0. The human is batting when the batting
  team's type byte is 0 (`$C5` if `$0115` = 0, else `$C6`), in the field otherwise. In 1P the human is always
  team A (the first team picked); in 2P both; in WATCH neither.
- The game's own boxes: team A's player (batter or pitcher) is shown on the left, team B's on the right.

**Not found / not checked.**

- No pitch counter: nothing counts pitches per at-bat or per pitcher (stamina is the only per-pitcher tally).
  Not needed: phase 8 gives the first pitch.
- A computer pitching change was seen once (CPU-vs-CPU game, see "Pitchers batting"): the reliever then batted in
  spot 9, so the lineup update is the same as for the human's changes. Its `$0600`/`$0610` reload was not watched
  separately (same code path, bank 5 `$B319`).
- `$0022` values 0 and 2 appear only before the first pitch of the game; not decoded further.
- An earlier messy 1P test (wrong inputs during the first at-bat) showed a team-A pitcher at stamina 0x48 before
  his first pitch; it was not repeated in the clean game and is not explained.

## PC check (Task 11)

Run on the PC in the app itself (`npx vite`, Chrome, the owner's ROM loaded into the app's local storage), 1P game,
team slot 0 (human) against team slot 1 (computer). Screenshots stay in `.superpowers/` (not committed). Players
are named below only by team and roster slot.

**Timing over 9 new batters** (6 for the computer pitching, 3 for the human pitching; polled every 40 ms):

- The card appears within one poll (about 50 ms) of phase 7 for every new batter, with the right batter. The
  batting spot and the batter record change in the same frame, so there was no flash of the previous batter.
- It fades at the first pitch (phase 8) within one poll, or after 5 s if no pitch comes. When the computer
  pitches, that leaves the card up for about 1.5 s; when the human pitches quickly, for as little as 0.2 s. This
  is by design (spec: hide at the first pitch).
- A mid-at-bat phase 6 (seen after some called pitches) does not bring the card back: same batter.
- Hidden during play and between half-innings (phase 3, side change).
- Time-out (`$0198` = 1): both cards come back, with the **Roster** button. When the time-out ends, the cards
  go away again (same batter, so they stay dismissed).
- Loading a save that has the same batter up as the moment before does not show the card again (the controller
  only reacts to a change of batter). Small; left as is.

**Roster screen.** It opened on **Pitching** with the human fielding and on **Batting** with the human batting,
both times on the human's team, with the current pitcher or batter highlighted and the live stamina bar on the
pitcher in the game. The team switch shows the other team. Fielding marks the out-of-position slot (team 0 slot 3)
with `*`. While open the game is paused (RAM frozen); Escape closes it and the game runs again, and the pause menu
does not open. The pause menu's **Full roster** entry (shown during a time-out) opens it too.

**Data for sample players.** Team 0 slot 0 (hitter), team 0 slot 4 (hitter), team 1 slot 0 (hitter) and team 0
slot 12 / team 1 slot 12 (starters): the AVG, HR and ERA on our cards matched the game's own on-screen boxes, and
the grades looked sensible (a singles hitter with F power, a base-stealer with A speed, a power pitcher with A
velocity). Strikeouts can be 1 off the published season total, because K is rebuilt from K/9 x IP.

**Layout** (the app in a sized frame, cards and button shown in a time-out; checked that no card or button
overlaps the game picture, ☰, Select/Start, A/B or the resting stick):

| Screen | Cards | Roster button |
|---|---|---|
| 915x412, 844x390 landscape | in the side bars, no scrolling | left bar, under ☰ |
| 667x375 landscape | no room (bars 88 px): hidden | left bar, under ☰ |
| 412x915, 375x667 portrait | side by side under Select/Start, no scrolling | right end of the Select/Start row |
| 1368x743 desktop | in the side bars | top left |
| 1024x768 (4:3) desktop | no room: hidden | no room: hidden; pause menu **Full roster** instead |

**Frame pacing** (same saved state, 600 frames each, rAF intervals): median 16.7 ms and p99 16.9-17.2 ms with cards
on, cards off, and the ratings stopped. The few long frames (one 50 ms, and two 1 s stalls) also happened with the
ratings stopped, so they come from the browser, not the ratings.

**Bugs found and fixed during the check** (each with tests):

- The game picture is drawn with 8:7 pixels (height x 64/49 wide), not 256:224: the cards overlapped its edges.
  The side bars, the room check and the portrait game area now use 64/49.
- **Loading a save froze the game** while the ratings were polling: a RAM search (pause + save state) that starts
  before a load has taken effect hangs the core for good (measured: a paused save right after a load never
  returns; 500 ms later it is fine). Searches, saves, loads and resets now take turns, and no search runs until
  the game has run 500 ms after a load or reset. Five loads in a row, a load while paused, and the menu's
  Save / Load all work with polling on.
- A RAM search fails on a still screen (nothing in RAM changes in its 300 ms look), for example the title screen
  after loading a save made there. With the growing retry wait, the cards could then take up to a minute to
  start; a button press now brings the wait back to 3 s.

## Substitution screens that are not timeouts

**Confirmed** in the code and on the PC (a 1P game, human team A: the human pitcher's lineup entry set to taken
out and a bench player put in spot 9, which is what a pinch hit for the pitcher leaves behind).

- The pinch-hitter and relief menus run in play phase `$0022` = **16** for one frame as the menu opens, then
  **17** until a player is chosen; then the phase goes back to 6/7. Only the menu code sets 16 or 17.
- In a timeout the menu opens with `$0198` = 1 (the TIME screen). The other way in: at each half-inning change
  the game looks at the new fielding team's four pitcher lineup entries (`$064C-$064F` / `$065C-$065F`); if none
  of them holds batting spot 9 (the pitcher was pinch-hit for), it opens the relief menu itself, with `$0198`
  still 0. That menu has no cancel entry: a new pitcher must be chosen. `$0197` holds the side whose menu it is.
- So: phase 16/17 with `$0198` = 1 is the timeout; phase 16/17 with `$0198` = 0 is a **required substitution**.
  In the app that is game-state phase `'substitution'`, and the Roster button shows there as in a timeout.
- On that screen the fielding team's pitcher record (`$0600`/`$0610`) still holds the pitcher who was taken out,
  so the roster gives no PITCHING tag to a player already taken out. After the choice it holds the new pitcher.
- In the code, a check at the end of a timeout (about the batting spot being 9 and the team's pitcher entries)
  can send the game back to the TIME screen instead of resuming. Not exercised on the PC; either way it is still
  a timeout (`$0198` = 1), so it needs nothing new.
- Not seen: any other substitution screen. No other code writes phase 16 or 17.

PC check in the app: the Roster button appeared on the relief screen, the roster opened on Pitching, closing it
returned to the same relief screen (phase 17), choosing a reliever went on to the at-bat and hid the button. In a
following timeout, AT BAT was on the batter's row (batting and fielding tabs of the batting team) and PITCHING on
the new pitcher's row (pitching tab, and spot 9 on his team's batting tab), drawn in the game font.

## Pinch-hit prompt: inning and calling time

**Confirmed** in the code and on the PC (1P game, human team A).

| Address | Meaning | Evidence |
| --- | --- | --- |
| `$0114` | **Inning**, 1 at the first pitch of the game; +1 when team B's half ends (no upper limit in that code, so extra innings keep counting). Top or bottom comes from `$0115` (0 = top, `$10` = bottom) | Game start sets it to 1; the half-inning change code adds 1 only on the switch from team B batting to team A. Seen live: top 1 -> bottom 1 -> top 2 with 1 -> 1 -> 2 |
| `$017D` | Batting side as 0 / 1 (the same flip as `$0115`) | Set next to `$0115` at each half-inning change |
| `$000B` / `$000C` | Buttons newly pressed this frame on pad 1 / pad 2 | Written by the pad reading code in the fixed bank |

- **Calling time:** the at-bat code checks pad 1's newly pressed Start (`$0B` bit `$10`) and toggles `$0198`. Pad 2's
  Start is not checked there, so in every mode only pad 1 calls a timeout. (The computer calls its own timeouts
  through two request flags, `$E0` / `$E1`.) Once TIME is up, the A button of a human pad opens that side's menu.
- **When Start works:** in phase 7 (batter in the box, no pitch yet). On the PC, Start pressed right as phase 7
  began, and 0.7 s into it, brought up TIME (3 of 3). At 1.3 s the computer had already pitched (phase 8), and Start
  did nothing. So the app pauses within one poll (100 ms) of the pitcher's phase 7, and on YES it resumes and holds
  pad 1's Start for 100 ms at once.

PC check in the app: with the inning set to 1 and the pitcher sent up next, no prompt. With the inning set to 7:
the prompt appeared at the pitcher's phase 7, with the game paused (no RAM change in 3 s). YES (button, and the A key)
resumed and opened TIME with the Roster button. NO (a real Escape key press) let him bat (pitches followed), with
no second prompt in that at-bat and no game menu.

## Fielder marker (play notes, group 4)

**Which fielder.** Assisted fielding's CTRL byte (`$06E0`, our own RAM, see `docs/rbi-fielding-notes.md`): the
position code (5 = P, 6 = C, 7 = 1B ... 13 = RF) of the one fielder the pad steers, 0 = none (ball held or thrown,
between plays). PLAY (`$06E3`) is non-zero while a batted-ball play is on. With assisted fielding off the game never
writes these (0), so nothing is marked. Only one team fields at a time, so in 2P the marker is simply the fielding
side's, when that side's pad is human (`$C5`/`$C6` = 0); the computer's side and WATCH show nothing.

**Where he is on screen.** From the fielding notes: the record pointer for code `c` is the 16-bit word at
`$0064 + 2c`; the record holds U at `+2/+3` and H at `+4/+5`; the camera is `$012C/$012D` (U) and `$012E/$012F` (H).
NES screen x = H - camH, y = 235 - U + camU. On the PC that point is at the fielder's waist; his feet end about 6 px
lower, so the ring is centred 5 px below it. RetroArch shows lines 8-231 of the 240, in an 8:7 picture centred in
the canvas, which gives the page position.

**PC check** (1P, human team A fielding in the bottom half; assisted fielding on):
- Landscape 1368 x 743: ring at the feet of 1B (camera H 256), 3B (camera H 0, field scrolled sideways) and P.
- A fly to right: the camera scrolled up (U 104) and RF was above the picture; the ring now hides when it would
  not fit whole on the picture (6 NES px margin), instead of showing cut at the edge.
- Portrait 412 wide without touch controls (picture centred) and with them (picture at the top): ring at the feet
  of P and of 2B.
- Frame pacing over ball-in-play frames, marker on (7 plays, 1,551 frames) vs off (6 plays, 891 frames): median
  16.7 ms both, 95th percentile 17 ms both, longest 18.9 vs 19 ms, none over 25 ms.
- Timing: the ring is moved in the page's animation frame from the live RAM, so it can trail the picture by one
  frame at most (under 1 NES px for a running fielder, a few px while the camera scrolls fast).
- Once, pausing the game on the very first frame the ring appeared showed a black picture. Pausing on the first
  frame CTRL was set, and later frames, always showed the field view, so this looks like a capture of the paused
  canvas rather than a wrong screen. Not seen otherwise.

## Runners on base: what the game keeps

Researched for the runner vs catcher strip (code read in the disassembler, terminal only, and RAM on the PC):

- `$B3` / `$B4` / `$B5`: a runner is on first / second / third (non-zero). Moved base to base by the game's advance
  code (for example on a walk), cleared at the side change.
- `$B6` / `$B7` / `$B8`: that runner's speed value, copied from the batter's live record (`+$0D`) as he reaches
  base and moved along with him (it is what the runner speed is reloaded from before each pitch).
- **No player identity is kept for runners.** The base-advance code moves only these two sets of bytes. On the PC,
  three snapshots with different runners on first (and one with runners on first and second) had no RAM byte in
  `$0000-$07FF` that followed the runner's roster slot or batting spot (the only matches were box-score counters
  that happened to equal the at-bat count). So the strip cannot name the runner from RAM alone; see the options
  in the report (the owner chose a Speed grade per base, no names).
- Who is catching: the fielding team's lineup (`$0640`/`$0650`, by roster slot) gives the player in the catcher's
  batting spot (the team's catcher spot from `data/rbi-ratings.json` posmap; a substitute takes over that spot).

## Runner vs catcher strip (group 4)

What it shows: each occupied base with a Speed grade of the speed value in `$B6-$B8` (graded against all 120
hitters' speed values, the same population and cut points as the hitters' Speed grade, via `gradeAgainst`); the
fielding team's catcher with his Arm grade (a dash if he has no fielding rating); and the pitcher's throwing hand.
Words are drawn in the game font; "Show raw values" adds the raw speed and arm numbers. Switch: ☰ → Ratings →
"Runner vs catcher" (on by default).

When it shows: with the cards (new batter, fades with them, back on a timeout), and only while someone is on
base. It is drawn inside the cards' layer, so it also shows when the cards switch is off (the strip alone), and it
is hidden where the cards have no room (portrait without touch controls). It is not updated mid-at-bat.

Placement: landscape, in the right bar under the pitcher card, above the area kept for the touch controls; the
pitcher card gives up height while it shows. Portrait with touch, full width under the two cards.

PC check (Dec 31): Ca vs Bo, human team A. In the top half the catcher came up and was pinch-hit for; the lineup
then showed the catcher's spot on the bench player's slot and his old slot marked out. In the bottom half, with
runners on, the strip named that substitute as catcher with his Arm grade (the low arm value in our ratings data
gave the expected low grade), and runner grades matched `$B6-$B8`. Landscape 1368x743: strip in the right bar
below the pitcher card, clear of the game picture. Portrait 412x740 (sized frame) with touch: strip spans the
width under both cards and ends above the space kept for the controls; without touch it is hidden with the cards.

Overlay fix: `.overlay` (tap to start, launch error) now has z-index 10 and the controls guide 11, above the
cards (2), fielder marker (2), roster button (3) and pinch prompt (5). Checked on the PC: with the guide open the
cards sit dimmed under its backdrop.
