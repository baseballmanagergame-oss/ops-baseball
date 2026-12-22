# Feel targets (Play Ball, milestone 1)

Timings observed from the owner's own copy of R.B.I. Baseball, running locally in the emulator on the owner's PC
(`tools/feel-measure.html`, dev server only, never deployed). Nothing from that game is copied into O.P.S. Baseball:
no code, art, sound or layout. Only how long things take was observed. No ROM bytes or screenshots are committed.

## Method

Two-player mode, so each pitch could be started on demand. The emulator canvas was sampled every animation frame
(about 30–35 samples per second while sampling) and the ball was found as the bright pixels moving down a narrow
strip between the mound and the plate. Times are wall-clock milliseconds converted to 60 Hz frames.

Limits: the sampling rate was low and the pitch type of each sample was not controlled, so these are **±15%** numbers.
They set sensible starting defaults; the owner's feel test (Checkpoint 1) is the real target.

## Measured

| Measure | R.B.I. value | Method | Accuracy | Tuning key | New default |
|---|---|---|---|---|---|
| Pitch travel, release to plate (one clean sample, ~96 px of travel in 657 ms, extrapolated to the full 110 px) | ~750 ms = ~45 frames | canvas sampling | ±15% | `pitchNormalFactor` × fastball time at a 50 arm | fastball 34–46 frames by arm; normal ×1.15 (≈46 at a 50 arm) |
| Change-up vs fastball | not isolated | – | – | `pitchChangeFactor` | 1.40 (≈56 frames at a 50 arm) |
| Ball speeds up on screen as it nears the plate (perspective) | yes | canvas sampling | qualitative | projection in `atbat-view.js` | unchanged |

Before this, the guessed defaults made an average normal pitch take 53 frames, about 18% slower than R.B.I.

## Not measured (left for the owner's slider tuning at Checkpoint 1)

Windup length, curve movement, swing length and hitting window, ball speed off the bat, runner speed and the delay
before the field view. Sampling the emulator in real time was too coarse for frame-exact numbers, and frame-stepping
was not reliable through the emulator wrapper. The tuning sliders (☰ → Tuning) cover all of these.
