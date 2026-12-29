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
