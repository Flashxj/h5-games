'use strict';

/* ================= 简易音效（WebAudio 合成，无外部资源） ================= */
const Sfx = (() => {
  let ctx = null;

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) ctx = new AC();
    }
    if (ctx && ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function tone(freq, dur, type, vol, slideTo, delay) {
    const c = ensure();
    if (!c) return;
    type = type || 'sine';
    vol = vol || 0.2;
    delay = delay || 0;
    const t0 = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(1, slideTo), t0 + dur);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g).connect(c.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }

  function noise(dur, vol) {
    const c = ensure();
    if (!c) return;
    vol = vol || 0.3;
    const n = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, n, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const s = c.createBufferSource();
    s.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 900;
    const g = c.createGain();
    g.gain.value = vol;
    s.connect(f).connect(g).connect(c.destination);
    s.start();
  }

  return {
    unlock: ensure,
    bomb()   { tone(120, 0.25, 'triangle', 0.25, 55); },
    boom()   { noise(0.45, 0.5); tone(70, 0.4, 'sine', 0.5, 28); },
    pickup() { tone(660, 0.08, 'square', 0.14); tone(880, 0.09, 'square', 0.14, null, 0.08); tone(1320, 0.14, 'square', 0.14, null, 0.16); },
    die()    { tone(420, 0.55, 'sawtooth', 0.2, 55); },
    kill()   { tone(280, 0.16, 'square', 0.18, 950); },
    clear()  { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.18, 'square', 0.14, null, i * 0.12)); },
    start()  { [392, 523, 659].forEach((f, i) => tone(f, 0.12, 'square', 0.12, null, i * 0.08)); },
    alert()  { tone(880, 0.1, 'square', 0.16); tone(440, 0.18, 'square', 0.18, null, 0.1); tone(880, 0.1, 'square', 0.16, null, 0.28); },
  };
})();
