# Ratings in the game (current R.B.I. rosters): design

Status: approved by the owner in conversation, 2026-12-29. Built on the current R.B.I. rosters now; the team
patch (docs/superpowers/specs/2026-12-22-rbi-team-patch-design.md) later feeds new values into the same screens.

## Goal

Show each player's real stats and graded ratings while playing, so the owner can see what R.B.I.'s hidden
values are and use them for decisions (pinch hitters, relievers). Also help us understand how R.B.I.'s ratings
work before the team patch converts real stats into them.

## Rules (unchanged project rules)

- Everything is drawn by our app over or beside the game picture. Nothing is drawn inside the game.
- The ROM is never committed, published or bundled. Nothing from R.B.I. is copied into our files: our files
  hold our own numbers (BaseballSim / Lahman / Retrosheet) and the locations where R.B.I. keeps values.
- Research runs only on the owner's PC with the local-only tool; notes describe behaviour in our own words,
  with addresses only.
- The game's own values (contact, power, etc.) are read from the owner's ROM in memory at run time, graded in
  the app and never saved to our files.

## 1. Research (first, on the PC)

Confirm in the emulator by changing values in memory and watching the result:

- Hitter values: contact, power, speed (speed already confirmed by the runner work).
- Pitcher values: slow / normal / fast pitch speeds, curve, stamina, and the two unknown bytes (one is probably
  the drop/sinker).
- Whether pitchers have batting values.

Find in RAM:

- The current batter and pitcher (team and player slot), and the moment a new batter steps in.
- The first pitch of an at-bat (or a pitch count).
- The timeout ("TIME") screen and when play resumes.
- The current pitcher's remaining stamina, and its full value.
- Which players have been used (if R.B.I. tracks it).
- Which side the human controls (`$0115` side, `$C5/$C6` controller types are known) and whether that side is
  batting or in the field.

Write the findings to `docs/rbi-ratings-notes.md`. Anything not found is left out of the display (for example
no greying of used players) rather than guessed.

## 2. Data

`scripts/build-rbi-stats.mjs` (run on the PC) writes `data/rbi-stats.json`: each R.B.I. player's real season
stats from BaseballSim, matched through the existing `data/rbi-roster-map.json` (BrIDs and season keys only).

- Batters: AVG, HR, RBI, OPS, SB, CS (CS omitted where the season did not record it).
- Pitchers: W, L, SV, ERA, K, WHIP, and whether he is a starter or reliever (R.B.I. slots 0x0C-0x0D starters,
  0x0E-0x0F relievers).
- No names in the file: players are keyed by team slot and player slot, as in `data/rbi-ratings.json`.

The cards and roster screen show the stats from this file. R.B.I.'s own average, home runs and ERA (shown by
the game) may differ from ours for some players until the team patch; that is expected.

## 3. Grades

Computed in the app from the values read from the owner's ROM (and from `data/rbi-ratings.json` for fielding):

- Scale A-F by rank: top 10% A, next 25% B, middle 30% C, next 25% D, bottom 10% F.
- Hitting grades (Contact, Power, Speed) rank against all R.B.I. hitters (slots 0x00-0x0B, all teams).
- Pitching grades (Velocity, Curve, Sinker, Stamina) rank against all R.B.I. pitchers. Velocity uses the fast
  pitch speed unless research shows another value fits better.
- Fielding grades (Range, Arm, Error) rank against all rated fielders. Error: A = fewest errors.
- Pitchers bat with fixed values the game uses for every pitcher; their Contact, Power and Speed grades are
  those values (read from the owner's ROM at run time) ranked against the hitters, without adding them to the
  hitters' population. No note on screen. Pitchers show a dash for all fielding grades (they keep the game's
  default fielding). Owner decision, 2026-12-30.
- A "Show raw values" switch in the menu shows R.B.I.'s actual number beside each grade.

## 4. In the app

### Batter and pitcher cards

- Shown when a new batter steps in; fade after the first pitch, or after about 5 seconds if no pitch comes.
- Shown again during a timeout and stay until play resumes; the timeout view adds a **Full roster** button.
- Hidden while the ball is in play, between innings and on R.B.I.'s menu screens.
- Batter card: name, position, batting side; AVG · HR · RBI · OPS · SB-CS; Contact, Power, Speed grades.
- Pitcher card: name, throwing hand; W-L (starters) or SV (relievers) · ERA · K · WHIP; Velocity, Curve, Sinker
  grades; stamina bar (live, from RAM). The stamina bar shows and fades with the card.
- Landscape: batter card in the bar left of the game, pitcher card on the right, between the top buttons and
  the stick / A-B buttons. Portrait: side by side between the game and the controls.
- Names come from the owner's ROM at run time (never stored in our files).
- A menu switch turns the cards off.

### Roster screen

- Opened from **Full roster** during a timeout; the game stays paused; closing returns to R.B.I.'s timeout menu.
- Tabs, always in this order: **Batting · Fielding · Pitching**. Opens on Batting when the owner's team is
  batting and on Pitching when it is in the field.
- Opens on the owner's team, with a switch to the opponent.
- Batting: 8 starters in batting order then the 4 bench players: position, side, AVG, HR, RBI, OPS, SB-CS,
  Contact, Power, Speed. Pitchers are listed too: the team's pitcher in the game after the 8 starters (he bats
  9th), then the bench, then the other pitchers; their stats are their real batting line when our data has one,
  else dashes.
- Fielding: position (with an out-of-position mark), Range, Arm, Error.
- Pitching: 2 starters and 2 relievers: throws, W-L or SV, ERA, K, WHIP, Velocity, Curve, Sinker, Stamina, with
  the live stamina bar for the pitcher in the game.
- Current batter and pitcher highlighted; players already used greyed out if research finds where that is kept.

### Robustness

- Works with the ROM fixes on or off.
- Unmatched player: stats show as dashes, grades still show.
- Unrecognised ROM version (fingerprint, `src/rom-id.js`): cards and roster screen stay off.

## 5. Testing

- Unit tests: grading (cut points, ties, dashes), stats matching, card/roster view models, and the RAM readers
  against saved game states.
- PC check in the emulator: cards appear on each new batter, fade after the first pitch, return on timeout;
  roster screen opens on the right tab and team.
- Owner phone sign-off: look and readability in landscape and portrait.

## Later

- Today's game line for each player ("1 for 3, 2B"), with saved stats and seasons.
- Team patch: same screens, values from our converted real team-seasons; grades then rank against the whole
  pool of available players.
