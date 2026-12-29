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
  = value x 8 - 0x40 + random 0-0x7F (5:`9908`). Measured 7 computer pitches: every speed fell inside the
  predicted window for its type (slow 0x8D -> 0x461 / 0x494, normal 0xA6 -> 0x54B / 0x554, fast 0xB2 ->
  0x564 / 0x5C1). Velocity grade: the fast speed (byte 11) is the natural choice; normal and slow move with it.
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
  (6:`C1F1`-`C22C`; measured: 0x2C -> 0x2A -> 0x28 -> 0x26 -> 0x25 -> 0x24 over fast/slow/fast/normal/normal).
  At 0 every further step tires him (6:`C22D`-`C283`): slow, normal and fast speeds each lose 2 (slow not below
  0x40), and every second step both curve nibbles and the sinker nibble lose 1. Poked to 0 and watched: exactly
  that (0x8D/0xA6/0xB2 curve 0x85 sinker 5 -> 0x88/0xA2/0xAE curve 0x74 sinker 4 after one fast pitch).
- **Bytes 14-15** (the other "unknown" byte): read only by the computer-pitcher logic (bank 1 `$A3E6` area,
  printed as 1:`83E6`), as two horizontal aim points it picks between at random (with fixed spots and a centre
  aim when the bases are loaded). Not a rating; not shown.

### Pitchers batting

Pitchers have **no batting values of their own**. When a batter's record is copied for his at-bat (bank 5,
`$B37A`), a record whose slot byte is 12 or more gets the same fixed values for every pitcher: average .150,
0 home runs, a contact penalty worse than any hitter's, power below any hitter's, and a run speed near the
hitters' low end. So the cards should show dashes for a pitcher's batting grades.

Also seen: a pinch hitter gets +0x40 power for that at-bat when he comes in (bank 5 `$AEBC`).
