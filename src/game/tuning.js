// Every number that affects how the game feels. Units: feet, frames (60 per second), mph, degrees.
// [key, slider label, min, max, step, default]. Defaults matched to timings measured from R.B.I. (docs/rbi-mechanics-analysis.md).
export const TUNING_SCHEMA = [
  ['pitchFramesFastMax', 'Fastball frames to plate (best arm)', 15, 90, 1, 23],
  ['pitchFramesFastMin', 'Fastball frames to plate (weakest arm)', 15, 120, 1, 30],
  ['pitchNormalFactor', 'Normal pitch: x fastball time', 1, 1.6, 0.01, 1.3],
  ['pitchChangeFactor', 'Change-up: x fastball time', 1, 2.5, 0.01, 2],
  ['windupFrames', 'Windup length (frames)', 6, 120, 1, 70],
  ['curveAccel', 'Curve push per frame (best curve)', 0, 0.03, 0.0005, 0.01],
  ['dropAccel', 'Drop pitch (hold up in flight): downward push per frame, best sinker', 0, 0.05, 0.001, 0.012],
  ['dropMinSink', 'Drop pitch: pitchers below this sink rating barely drop it', 1, 99, 1, 70],
  ['curveMaxSpeed', 'Max sideways drift (ft/frame)', 0, 0.2, 0.005, 0.05],
  ['wanderFeet', 'Pitch wander at worst control (ft)', 0, 2, 0.05, 0.7],
  ['pitcherMoveFeet', 'Pitcher side-step range (ft)', 0, 3, 0.1, 1.5],
  ['pitcherMoveSpeed', 'Pitcher side-step speed (ft/frame)', 0, 0.2, 0.01, 0.05],
  ['batterMoveSpeed', 'Batter move speed in box (ft/frame)', 0, 0.2, 0.005, 0.06],
  ['batterBoxHalfWidth', 'Batter move range sideways (ft)', 0, 2, 0.05, 1.2],
  ['batterBoxHalfDepth', 'Batter move range up/back (ft)', 0, 2.5, 0.05, 1.5],
  ['swingFrames', 'Swing length incl. follow-through (frames)', 4, 40, 1, 20],
  ['swingQueueEarly', 'Early press: swing starts this many frames before perfect', 0, 6, 1, 1],
  ['swingQueueWindow', 'Early press is held only if this close (frames); earlier = early swing', 0, 40, 1, 5],
  ['swingCommitFrame', 'Swing commits after frame (let go before = check swing)', 1, 10, 1, 3],
  ['swingContactFrame', 'Swing frame that can hit', 1, 20, 1, 7],
  ['timingWindowMin', 'Hit window, worst contact (frames each side)', 0, 10, 0.5, 4],
  ['timingWindowMax', 'Hit window, best contact (frames each side)', 0, 12, 0.5, 8],
  ['reachHalfWidth', 'Bat reach half-width (ft)', 0.2, 2, 0.05, 0.9],
  ['sweetSpotX', 'Sweet spot distance from batter (ft)', 1, 5, 0.05, 3],
  ['swingPlaneZ', 'Bat swing height (ft)', 1, 4, 0.05, 2.6],
  ['exitVeloMin', 'Exit speed, weakest power (mph)', 40, 120, 1, 86],
  ['exitVeloMax', 'Exit speed, best power (mph)', 60, 130, 1, 106],
  ['sprayPerFrame', 'Spray angle per frame early/late (deg)', 0, 15, 0.5, 7],
  ['exitVeloNoise', 'Exit speed variation on good contact (share)', 0, 0.2, 0.005, 0.08],
  ['launchPerFoot', 'Launch angle per ft above/below bat (deg)', 0, 60, 1, 28],
  ['launchBase', 'Base launch angle (deg)', -10, 30, 1, 16],
  ['launchNoise', 'Launch angle randomness (deg)', 0, 20, 0.5, 6],
  ['buntVeloMin', 'Bunt speed, best bunter (mph)', 5, 50, 1, 18],
  ['buntVeloMax', 'Bunt speed, worst bunter (mph)', 5, 60, 1, 30],
  ['gravity', 'Gravity (ft/s^2)', 10, 60, 0.5, 32.2],
  ['drag', 'Air drag per frame', 0, 0.02, 0.0001, 0.002],
  ['resultFrames', 'Pause after a play (frames)', 10, 240, 5, 50],
  ['fenceLine', 'Fence distance down the lines (ft)', 250, 400, 5, 330],
  ['fenceCenter', 'Fence distance to center (ft)', 300, 460, 5, 400],
]
export const DEFAULT_TUNING = Object.freeze(Object.fromEntries(TUNING_SCHEMA.map((r) => [r[0], r[5]])))
const KEY = 'ops-tuning-v9'

export function loadTuning(storage = globalThis.localStorage) {
  let saved = {}
  try { saved = JSON.parse(storage?.getItem(KEY) || '{}') || {} } catch { saved = {} }
  const t = { ...DEFAULT_TUNING }
  for (const k of Object.keys(DEFAULT_TUNING)) if (typeof saved[k] === 'number' && Number.isFinite(saved[k])) t[k] = saved[k]
  return t
}
export function saveTuning(t, storage = globalThis.localStorage) { storage?.setItem(KEY, JSON.stringify(t)) }
export function resetTuning(storage = globalThis.localStorage) { storage?.removeItem(KEY); return { ...DEFAULT_TUNING } }
