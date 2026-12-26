# R.B.I. Team Patch — Design

Date: 2026-12-22. Status: approved by the owner in conversation.

Replaces the "Play Ball" original game (docs/superpowers/specs/2026-12-22-ops-play-ball-design.md), which the
owner found far less attractive and enjoyable than R.B.I. Baseball itself.

## Goal

Play real R.B.I. Baseball in the O.P.S. Baseball app with any two of BaseballSim's 3,076 real team-seasons
(1902-2025), chosen before each game. The owner's own ROM loads as it does now; the app writes our team data
into a copy of it in memory each time a game starts.

## Rules that do not change

- The ROM is never published, committed, uploaded or bundled. `scripts/check-no-rom.mjs` stays in the build.
- Nothing from R.B.I. is copied into our files: no code, graphics, sound or data. Our files hold only our own
  numbers (from BaseballSim/Lahman/Retrosheet) and the locations where R.B.I. keeps each value.
- Format research runs only on the owner's PC, against the owner's copy, in the local-only tool
  (`tools/feel-measure.html`, never deployed).
- Lahman (SABR) and Retrosheet stay credited in the app.

## What R.B.I.'s data allows (known so far)

- 10 team slots: 8 teams plus the American and National all-stars.
- 16 players per team, 16-byte records: 0x00-0x07 starters, 0x08-0x0B pinch hitters, 0x0C-0x0F pitchers
  (0x0C-0x0D starters with high stamina, 0x0E-0x0F relievers with low stamina).
- Names are short (about 6 letters plus an initial byte), in the game's own letter codes.
- Hitter values (Dee-Nee RAM map): batting hand, average, home runs, contact, power (2 bytes), speed.
- Pitcher values: handedness, ERA, slow / normal / fast pitch speed, curve left/right, stamina, and two
  bytes the community calls unknown; one is probably the drop/sinker setting.
- Team names, abbreviations and uniform colours are stored somewhere (the community editor changes them);
  their locations are not yet known.
- At least two clean versions exist (licensed and unlicensed, both 98,448 bytes); "overstuffed" versions keep
  player data at +0x10000.

## Design

### 1. Format research (first)

Confirm each value by patching the owner's copy in memory and watching the result in the emulator: player
names, average, home runs, contact, power, speed, hand, ERA, the three pitch speeds, curve, stamina, the drop
byte, team names, abbreviations and colours. Write the findings to `docs/rbi-data-format.md` (locations, sizes,
encodings, value ranges seen). Values that cannot be confirmed are left at the team's original setting.

### 2. Team conversion (offline script, run on the PC)

`scripts/build-rbi-teams.mjs` turns every BaseballSim team-season into R.B.I.-format values and writes
`public/rbi-teams/<id>.json` (one small file per team, loaded only when picked) plus an index.

- Roster (automatic): the real batting order's 8 starters; the 4 best remaining hitters as pinch hitters;
  the 2 starters with the most innings and the 2 relievers with the most saves and appearances.
- Names shortened to fit, keeping the last name recognisable.
- Values use R.B.I.'s own scales and ranges, not 1-99 ratings, so a .350 hitter behaves like R.B.I.'s .350
  hitters. Speeds come from strikeout rate, curve from strikeouts and home runs allowed, stamina from innings
  per game, the drop setting from the real ground-ball rate (`data/groundball.json`).
- Team name, abbreviation and colours from BaseballSim.

### 3. In the app

- A "Pick teams" screen before the game: year then team, for away and home, plus "Random matchup".
- On start, the app fills R.B.I.'s team slots: the two picks, and other teams from the same seasons in the
  other 8 slots so R.B.I.'s own team-select screen still works. It applies the patches through the existing
  `applyPatches` hook in `src/rom-patcher.js` and launches the game. The owner's stored ROM is never changed.
- Only ROM versions recognised by fingerprint (`src/rom-id.js`) are patched. Any other version plays unpatched
  with a short note.
- The "Play Ball (preview)" button is removed from the live app. The Play Ball code stays on its branch
  (`play-ball-m1`); the team data and ground-ball work carry over.

### 4. Testing

- Unit tests: stats in, correct bytes out; names fit; rosters always have 16 players with 4 pitchers; the
  patcher writes only inside the player/team areas and refuses unknown ROM versions.
- PC check in the emulator: names and stats show correctly for a sample of teams from different eras.
- Owner sign-off: a playtest on the phone.

## Later (not in this step)

Roster editing, saved stats and seasons, online play.

- **View player ratings** (owner request, 2026-12-26): a screen in our app (outside the game) listing each
  team's 16 players with their ratings: batting (average, home runs, contact, power, speed), pitching
  (speeds, curve, stamina, drop) and our defensive ratings (fielding speed, arm, error chance, out-of-position
  flag), shown on a simple scale. Reachable from the team picker and the menu. Built from our own data files,
  not read from the ROM.
- **Switch hitters** (owner request, 2026-12-26): R.B.I. stores one fixed batting hand per player. Real
  switch hitters (BaseballSim's bats = B) should bat from the side opposite the pitcher's throwing hand,
  re-chosen whenever the pitcher changes. Needs research into where the game reads the batting hand at the
  start of an at-bat (and whether it knows the pitcher's hand), then a small patch that picks the side at
  that moment. Until then the team conversion gives switch hitters the side they used most against the
  majority (right-handed) pitchers, i.e. left.
