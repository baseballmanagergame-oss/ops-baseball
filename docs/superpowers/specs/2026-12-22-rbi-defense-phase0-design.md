# Phase 0: R.B.I. Defense Fixes — Design

Date: 2026-12-22. Status: approved by the owner in conversation. Comes before the team patch
(docs/superpowers/specs/2026-12-22-rbi-team-patch-design.md).

## Why

R.B.I.'s pitcher-batter duel is its strength. Its defense is the weak point. The owner's three problems:

1. Throws rarely reach their target in the air, from any position.
2. No defensive ratings: every fielder runs, catches and throws the same.
3. Odd computer fielding: fielders seem to move together, and some routine ground balls get no real attempt.

## Rules (same as the team patch)

- The ROM is never published, committed, uploaded or bundled; `scripts/check-no-rom.mjs` stays.
- Our patches hold only our own code and numbers. Nothing from R.B.I. (code, graphics, sound, data) is copied
  into our files. Notes describe locations and behaviour in our own words.
- Research runs only on the owner's PC, against the owner's copy, in local-only tools that are never deployed.

## How changes are made

Final fixes are small patches to R.B.I.'s game code and data, written by us and applied in memory when the
game loads through `src/rom-patcher.js` (the owner's stored ROM is never changed). Changing the game's memory
while it plays is used only as a research tool, to try an idea before writing the real patch.

## 0a. Investigation (time-boxed, ends in a checkpoint)

- Tools (local only):
  - `tools/disasm6502.mjs`: a 6502 disassembler for reading R.B.I.'s code by address.
  - A memory watcher in `tools/feel-measure.html`: records chosen memory addresses every frame during a play.
- Find and document:
  - where R.B.I. keeps fielder positions, the selected fielder, the ball's position, height and speed, and
    throw state;
  - the code that moves the computer's fielders and decides who chases the ball;
  - the code and numbers that set throw speed and arc;
  - what fielding data exists per team or per player (so far it looks like a team error rate only).
- Output: `docs/rbi-fielding-notes.md`.
- Checkpoint with the owner: what is fixable, roughly how hard each fix is, and which fixes to build.

## 0b. Fixes (expected order, easiest first; final list set at the checkpoint)

1. Throws carry: faster or flatter throws so a good throw reaches the base in the air; stronger arms carry
   farther.
2. Defensive ratings: each fielder gets speed, range, arm and error chance from BaseballSim's real fielding
   ratings (arm, range, fielding exist for every player). Tested first on R.B.I.'s own rosters, then carried
   into the team patch.
3. Smarter computer fielding: the fielder with the best chance goes hard at the ball; the others cover bases
   instead of drifting together.

Each fix is its own patch, can be switched off, and gets its own owner sign-off.

## Testing

- Unit tests for the patch-building code (bytes written only where intended; refuses unknown ROM versions).
- Before/after recordings of the same plays in the emulator on the PC (local only).
- Owner phone playtest and sign-off for each fix.
