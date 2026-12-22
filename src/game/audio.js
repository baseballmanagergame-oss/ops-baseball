// Original 8-bit style sound effects, synthesized with Web Audio (no sound files).
export function createAudio() {
  let ctx = null, muted = false
  const ac = () => { if (!ctx) { const AC = window.AudioContext || window.webkitAudioContext; ctx = AC ? new AC() : null } return ctx }
  function tone(freq, dur, { type = 'square', vol = 0.1, slide = 0, delay = 0 } = {}) {
    const c = ac(); if (!c) return
    const t0 = c.currentTime + delay, o = c.createOscillator(), g = c.createGain()
    o.type = type; o.frequency.setValueAtTime(freq, t0)
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur)
    g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur)
    o.connect(g).connect(c.destination); o.start(t0); o.stop(t0 + dur + 0.02)
  }
  function noise(dur, { vol = 0.2, delay = 0, lowpass = 4000 } = {}) {
    const c = ac(); if (!c) return
    const n = Math.max(1, Math.floor(c.sampleRate * dur)), buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0)
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n)
    const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain()
    f.type = 'lowpass'; f.frequency.value = lowpass; g.gain.value = vol
    src.buffer = buf; src.connect(f).connect(g).connect(c.destination); src.start(c.currentTime + delay)
  }
  return {
    unlock() { ac()?.resume?.() },
    get muted() { return muted },
    set muted(v) { muted = !!v },
    play(e) {
      if (muted || !e) return
      switch (e.type) {
        case 'release': tone(900, 0.08, { type: 'triangle', vol: 0.05, slide: -500 }); break
        case 'contact': noise(0.12, { vol: 0.35, lowpass: 2500 + 3000 * (e.quality ?? 0.5) }); tone(220, 0.06, { vol: 0.08 }); break
        case 'bunt': noise(0.05, { vol: 0.15, lowpass: 1200 }); break
        case 'catch': noise(0.06, { vol: 0.25, lowpass: 900 }); break
        case 'call': tone(e.text === 'BALL' ? 330 : 523, 0.15, { vol: 0.07 }); break
        case 'foul': tone(196, 0.12, { type: 'triangle', vol: 0.08 }); break
        case 'out': tone(262, 0.2, { type: 'triangle', vol: 0.07 }); break
        case 'homer': noise(1.2, { vol: 0.12, lowpass: 1800 }); [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.18, { vol: 0.06, delay: 0.15 * i })); break
      }
    },
  }
}
