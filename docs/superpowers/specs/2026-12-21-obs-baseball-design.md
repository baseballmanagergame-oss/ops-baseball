# O.P.S. Baseball: Design

Date: 2026-12-21
Status: Draft, awaiting user review

## Goal

A web app for playing RBI Baseball (NES) on an Android phone or a PC, which friends can use too.
Each user loads their own ROM. The app never contains, downloads, or uploads a ROM.

Later phases will add a roster/stats editor and saved stats or season play. Version 1 must not rule them out.

## Product rules

- **Name:** O.P.S. Baseball. It has its own logo, colors, and art and does not imitate the original game's title
  screen or trademarks.
- **ROMs come only from the user.** They are kept in that browser's storage. They are never sent anywhere, never
  committed to git, and never deployed.
- **Any NES ROM plays.** Baseball-specific features turn on only for recognized RBI Baseball versions.

## Architecture

- A static web app (a PWA) that can be installed on Android, runs full screen, and works offline after the first
  visit.
- Hosted free on GitHub Pages. No server code, no accounts.
- **Build:** Vite with plain JavaScript (ES modules).
- **Emulator:** Nostalgist.js running the RetroArch FCEUmm NES core (WebAssembly).
  - The core and Nostalgist are served from the app's own files, not a CDN, so it works offline.
  - Both are GPL. The project is distributed free with its source.

### Modules (src/)

| Module | Job | Depends on |
|---|---|---|
| `rom-store` | Stores ROMs, save states, and settings in IndexedDB. Exports and imports saves. | IndexedDB |
| `rom-id` | Computes a ROM's checksum (CRC32 of the data after the header) and looks it up in a table of known versions. Validates the iNES header. | none |
| `rom-patcher` | Takes ROM bytes, returns ROM bytes. Version 1 returns them unchanged. This is where the future roster editor plugs in. | `rom-id` |
| `emulator` | Thin wrapper around Nostalgist: start, pause, resume, reset, save and load state, press and release buttons, screenshot. It is the only module that imports Nostalgist. Future reading of game memory for stats goes here. | Nostalgist |
| `input` | Maps keyboard and Gamepad API input to NES buttons for players 1 and 2. Mappings can be changed and are saved. | `emulator` |
| `touch-controls` | Draws the on-screen D-pad, A, B, Start, Select, and Menu. Turns touches into button presses. Optional vibration. | `emulator` |
| `app` | Switches between the Home, Play, and Menu screens and wires the other modules together. | all |

### Data flow

```
file picker or saved ROM -> rom-store -> rom-id (validate + identify) -> rom-patcher -> emulator.start(bytes)
touch / keyboard / gamepad -> input or touch-controls -> emulator.press/release
menu save / leaving the app -> emulator.saveState -> rom-store
```

## Screens

1. **Home / Load**
   - A "Load ROM" button and a list of ROMs this browser has loaded before (tap to play).
   - On first visit, a short note that the user needs their own ROM file.
   - If an auto-save exists, a "Resume where you left off?" prompt.
2. **Play**
   - The game scaled as large as possible with sharp pixels, plus touch controls on phones.
   - A "Tap to start" step at launch, because phones block sound until the user taps.
3. **Menu (pause overlay)**
   - Save and load state, reset, sound on/off, vibration on/off, control remapping, export or import saves, and
     back to Home.

## Controls

**Phone, landscape (main layout)**
- The game is in the center.
- A D-pad on the left is a single touch area that tracks the thumb's position, so sliding between directions,
  including diagonals, works.
- Large A and B buttons on the right, offset like a real controller.
- Small Select, Start, and Menu buttons at the top center.

**Phone, portrait**
- The game is at the top and the controls fill the bottom half.

**PC keyboard (defaults, all can be remapped)**

| Key | NES button |
|---|---|
| Arrow keys | D-pad |
| X | A |
| Z | B |
| Enter | Start |
| Shift | Select |
| Esc | Menu |

**Controllers**
- Standard gamepads are detected automatically.
- Two-player is supported on PC with two gamepads, or one gamepad plus the keyboard.

**Not in version 1:** two players on one phone, and online play.

## Saving

- 4 save-state slots per ROM, each with a screenshot and a timestamp.
- Auto-save when the page is hidden (`visibilitychange`/`pagehide`), offered back as "Resume" on the next launch.
- Everything is stored in IndexedDB, keyed by the ROM's checksum.
- Saves can be exported and imported as a file. There is no cloud sync.

## Error handling

- **Not an NES file, or a bad header:** a plain message, and the app returns to Home.
- **Storage unavailable or full:** the game still plays, with a banner saying saves won't be kept.
- **Emulator fails to load:** a message and a retry button.

## Testing

- **Unit tests (Vitest)** for:
  - `rom-id`: header checks and checksum lookup
  - `rom-patcher`
  - `input` mapping
  - `rom-store`, using fake-indexeddb
- **Test ROMs:** unit tests build a tiny valid iNES file in code (`tests/fixtures/make-test-rom.js`), so no
  third-party ROM is ever in the repo. The emulator module is tested with Nostalgist mocked, and the real core is
  checked by hand.
- **Manual testing:**
  - In Chrome on PC, including device emulation, using the owner's local RBI Baseball ROM.
  - By the owner on an Android phone.
- **ROM safety:** `.gitignore` excludes `*.nes` and `*.zip`. The production build is checked to make sure it
  contains no ROM.

## Future phases (not in version 1)

1. **Roster/stats editor**
   - Edit team names, player names, and ratings in the user's own ROM through `rom-patcher`.
   - The changes are stored as a patch and applied when the game loads.
   - The locations of the team data in each ROM version are keyed by checksum in `rom-id`.
2. **Saved stats and seasons**
   - Read game memory through `emulator` to capture box scores, then build season standings and stats in IndexedDB.
   - First confirm that Nostalgist/RetroArch lets the app read the game's memory.
3. **Online two-player:** possibly, using WebRTC.
