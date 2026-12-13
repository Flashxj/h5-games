'use strict';

/* ================= 音效 + BGM（WebAudio 合成，无外部资源，与 2D 版同构） ================= */
const Sfx = (() => {
  let ctx = null;
  let muted = false;
  let volume = 0.8; // 总音量 0~1

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) ctx = new AC();
    }
    if (ctx && ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function tone(freq, dur, type, vol, slideTo, delay) {
    if (muted) return;
    const c = ensure();
    if (!c) return;
    type = type || 'sine';
    vol = (vol || 0.2) * volume;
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
    if (muted) return;
    const c = ensure();
    if (!c) return;
    vol = (vol || 0.3) * volume;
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
    getMuted() { return muted; },
    setMuted(m) { muted = !!m; },
    setVolume(v) { volume = Math.max(0, Math.min(1, v == null ? 0.8 : v)); },
    getVolume() { return volume; },
    bomb()   { tone(120, 0.25, 'triangle', 0.25, 55); },
    boom()   { noise(0.45, 0.5); tone(70, 0.4, 'sine', 0.5, 28); tone(46, 0.5, 'sine', 0.35, 22); },
    pickup() { tone(660, 0.08, 'square', 0.14); tone(880, 0.09, 'square', 0.14, null, 0.08); tone(1320, 0.14, 'square', 0.14, null, 0.16); },
    die()    { tone(420, 0.55, 'sawtooth', 0.2, 55); },
    kill()   { tone(280, 0.16, 'square', 0.18, 950); },
    clear()  { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.18, 'square', 0.14, null, i * 0.12)); },
    start()  { [392, 523, 659].forEach((f, i) => tone(f, 0.12, 'square', 0.12, null, i * 0.08)); },
    alert()  { tone(880, 0.1, 'square', 0.16); tone(440, 0.18, 'square', 0.18, null, 0.1); tone(880, 0.1, 'square', 0.16, null, 0.28); },
    step()   { tone(320, 0.03, 'sine', 0.045); },
    place()  { tone(150, 0.12, 'triangle', 0.14, 90); },
    kick()   { noise(0.09, 0.22); },
    reveal() { tone(523, 0.09, 'square', 0.12, 784); tone(784, 0.12, 'square', 0.12, 1046, null, 0.09); },
    menuSelect() { tone(660, 0.06, 'square', 0.12); },
    /* 同类音效去抖动：短时间重复触发时跳过 */
    _lastAt: {},
    throttled(name, gap) {
      const c = ensure();
      const now = c ? c.currentTime : 0;
      if (now - (this._lastAt[name] || 0) < (gap || 0.07)) return;
      this._lastAt[name] = now;
      this[name]();
    },
    /** 供 Bgm 复用同一 AudioContext */
    _ctx: ensure,
    _tone: tone,
  };
})();

/* 简易循环 BGM：方波主旋律 + 三角低音（与 2D 版同曲） */
const Bgm = (() => {
  let theme = null;   // 'title' | 'play' | 'urgent' | null
  let step = 0;
  let acc = 0;
  let muted = false;
  let gainNode = null;

  // 音名 → Hz（C4=261.63 起算简化）
  const N = {
    rest: 0,
    C3: 130.81, D3: 146.83, E3: 164.81, F3: 174.61, G3: 196.00, A3: 220.00, B3: 246.94,
    C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.00, A4: 440.00, B4: 493.88,
    C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99,
  };

  // 每格 = 1/8 拍；旋律 + 低音
  const THEMES = {
    title: {
      tempo: 9.5, // steps / 秒
      lead: [
        N.E4, N.G4, N.A4, N.G4, N.E4, N.rest, N.D4, N.E4,
        N.G4, N.A4, N.C5, N.A4, N.G4, N.rest, N.E4, N.D4,
        N.C4, N.E4, N.G4, N.E4, N.C4, N.rest, N.A3, N.C4,
        N.D4, N.E4, N.G4, N.E4, N.D4, N.C4, N.rest, N.rest,
      ],
      bass: [
        N.C3, N.rest, N.G3, N.rest, N.A3, N.rest, N.E3, N.rest,
        N.F3, N.rest, N.C3, N.rest, N.G3, N.rest, N.E3, N.rest,
        N.C3, N.rest, N.G3, N.rest, N.A3, N.rest, N.E3, N.rest,
        N.F3, N.rest, N.G3, N.rest, N.C3, N.rest, N.rest, N.rest,
      ],
    },
    play: {
      tempo: 11,
      lead: [
        N.G4, N.G4, N.A4, N.rest, N.G4, N.E4, N.C4, N.rest,
        N.D4, N.E4, N.F4, N.D4, N.E4, N.rest, N.G4, N.rest,
        N.A4, N.A4, N.G4, N.rest, N.E4, N.G4, N.C5, N.rest,
        N.B4, N.A4, N.G4, N.E4, N.D4, N.C4, N.rest, N.rest,
      ],
      bass: [
        N.C3, N.C3, N.G3, N.rest, N.A3, N.A3, N.E3, N.rest,
        N.F3, N.F3, N.C3, N.rest, N.G3, N.G3, N.D3, N.rest,
        N.C3, N.C3, N.G3, N.rest, N.A3, N.A3, N.E3, N.rest,
        N.F3, N.G3, N.C3, N.rest, N.G3, N.rest, N.C3, N.rest,
      ],
    },
    urgent: {
      tempo: 14,
      lead: [
        N.E5, N.rest, N.E5, N.rest, N.D5, N.rest, N.C5, N.rest,
        N.B4, N.C5, N.D5, N.E5, N.rest, N.G4, N.rest, N.rest,
        N.A4, N.rest, N.A4, N.rest, N.G4, N.rest, N.F4, N.rest,
        N.E4, N.F4, N.G4, N.A4, N.rest, N.E4, N.rest, N.rest,
      ],
      bass: [
        N.A3, N.rest, N.E3, N.rest, N.A3, N.rest, N.E3, N.rest,
        N.G3, N.rest, N.D3, N.rest, N.G3, N.rest, N.D3, N.rest,
        N.F3, N.rest, N.C3, N.rest, N.F3, N.rest, N.C3, N.rest,
        N.E3, N.rest, N.B3, N.rest, N.A3, N.rest, N.E3, N.rest,
      ],
    },
  };

  function ensureGain() {
    const c = Sfx._ctx();
    if (!c) return null;
    if (!gainNode) {
      gainNode = c.createGain();
      gainNode.gain.value = 0.07 * Sfx.getVolume();
      gainNode.connect(c.destination);
    }
    return c;
  }

  function blip(freq, dur, type, vol) {
    if (muted || !freq) return;
    const c = ensureGain();
    if (!c || !gainNode) return;
    const t0 = c.currentTime;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type || 'square';
    o.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g).connect(gainNode);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }

  function tick(dt) {
    if (!theme || muted) return;
    const th = THEMES[theme];
    if (!th) return;
    acc += dt * th.tempo;
    while (acc >= 1) {
      acc -= 1;
      const i = step % th.lead.length;
      blip(th.lead[i], 0.12, 'square', 0.55);
      blip(th.bass[i], 0.14, 'triangle', 0.85);
      step++;
    }
  }

  function play(name) {
    if (theme === name) return;
    theme = THEMES[name] ? name : null;
    step = 0;
    acc = 0;
    if (theme) Sfx.unlock();
  }

  function stop() {
    theme = null;
    step = 0;
    acc = 0;
  }

  function setMuted(m) {
    muted = !!m;
    if (gainNode) gainNode.gain.value = muted ? 0 : 0.07 * Sfx.getVolume();
  }

  function toggleMute() {
    setMuted(!muted);
    Sfx.setMuted(muted);
    return muted;
  }

  return {
    play, stop, tick, toggleMute, setMuted,
    getMuted() { return muted; },
    get theme() { return theme; },
  };
})();
