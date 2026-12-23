# What makes R.B.I.'s pitching and hitting feel the way it does

Observed on 2026-12-22 from the owner's own copy running locally (frame recordings, not shipped). This describes
behaviour only, to guide O.P.S. Baseball's original design. Nothing here is copied.

## Observed

| What | R.B.I. | O.P.S. preview (before rework) |
|---|---|---|
| Fastball flight, release to plate | ~0.36 s (~22 frames), e.g. a top power arm | 40–46 frames |
| Slow pitch flight | ~0.75 s (~45 frames): about 2x the fastball | change-up only 1.4x the fastball |
| Pitch speed feedback | mph shown after every pitch, with the call ("73 mph BALL") | none |
| Windup | ~0.8 s of visible delivery before release: a steady "metronome" | 36 frames, 3 stiff poses |
| Ball | bright, several pixels, grows as it comes, with a separate dark ground shadow | 1–2 pixels, no shadow |
| Swing | one tap = full swing; the bat stays out across the plate for ~0.15 s+ | contact only on one frame, ±2–5 frame window |
| Camera | close: plate area fills the bottom quarter, batter ~60 px tall, mound in the top third | wide infield shot, batter ~45 px, crowd and bases |
| Info | side panels: bases, count, names, stats; the field view is never covered | boxes over the field |
| Pace | result shown, quick cut to the field view (one black frame), back to the next pitch in ~1–2 s | result banner, ~1.25 s pause |

Known from the game's controls (not measured): the pitcher slides along the rubber before the pitch; up/down at release
picks speed; left/right while the ball is in the air steers it; the batter moves anywhere in the box; B bunts.

## Drivers of the feel

1. **A steering duel.** The pitcher steers the ball while it flies, and the batter has already chosen where to stand.
   Each pitch is a short cat-and-mouse between the two.
2. **Big speed contrast behind the same windup.** Fast and slow differ by about 2x, so the batter has to guess the
   speed, just as in real baseball. The mph readout teaches the pitcher's speeds as you play.
3. **A forgiving, held swing.** The bat stays in the hitting zone long enough that contact depends mostly on *where*
   the bat is (box position against the ball's line and height) and only roughly on *when*. That is why a 0.36 s
   fastball is still hittable.
4. **A readable ball.** A bright ball plus its ground shadow shows height and line at a glance, and it gets bigger as
   it comes in.
5. **Close camera, big players, a field kept clear.** The duel is large on screen, and nothing covers it.
6. **No dead time.** Pitch, result and cut to the field all happen fast, so there's always something to react to.

## What this means for O.P.S. Baseball (proposed)

- Ball: bigger, growing, with a ground shadow; a dark halo only where it crosses white uniforms.
- Swing: one tap swings; the bat is "live" over the plate for several frames (a sweep). Timing picks the direction
  (early pulls, late goes the other way); box position and pitch height pick the quality.
- Pitch speeds: fastball ~24–34 frames by arm, slow pitch ~2x the fastball, with mph shown after each pitch.
- Windup: a steady, readable delivery (set, kick, stride, release) of ~45–50 frames.
- Camera: close, with the batter ~60 px and the mound in the top third; info moved to the edges so the field stays clear.
- Pace: shorter pauses, and a quick cut once the field view exists (plan 2).

## Pitching session 2 (Clemens, 1986 BOS, user pitching on controller 1)

- Normal pitch: the ball leaves the hand about 85 frames after A is pressed (CPU batter waiting), then takes
  about 23 frames to reach the plate, moving about 4 screen px per frame. Ball sprite about 5 px tall.
- Down held from before the press: about 18 frames to the plate (a bit faster).
- Up held from before the press: one pitch took about 40 frames, a repeat took 27. Not settled.
- Up held only after release: no visible drop for Clemens; the path matched a normal pitch frame for frame.
  The owner remembers certain pitchers dropping the ball into the dirt with up; not yet seen with a sinkerballer.
- Not yet measured: moving on the rubber before the pitch; a sinkerballer's drop.
