'use strict';

/* ================= 音效 + BGM（WebAudio 合成，无外部资源，与 2D 版同构） ================= */
const Sfx = (() => {
  let ctx = null;
  let master = null;    // 压缩器前的主输出，连爆时防削波
  let muted = false;
  let volume = 0.8; // 总音量 0~1

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        ctx = new AC();
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -18;
        comp.knee.value = 22;
        comp.ratio.value = 6;
        comp.attack.value = 0.003;
        comp.release.value = 0.18;
        comp.connect(ctx.destination);
        master = ctx.createGain();
        master.gain.value = 1;
        master.connect(comp);
      }
    }
    if (ctx && ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function dest() {
    ensure();
    return master || (ctx && ctx.destination) || null;
  }

  function tone(freq, dur, type, vol, slideTo, delay) {
    if (muted) return;
    const c = ensure();
    const out = dest();
    if (!c || !out) return;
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
    o.connect(g).connect(out);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }

  function noise(dur, vol, cutoff) {
    if (muted) return;
    const c = ensure();
    const out = dest();
    if (!c || !out) return;
    vol = (vol || 0.3) * volume;
    const n = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, n, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const s = c.createBufferSource();
    s.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff || 900;
    const g = c.createGain();
    g.gain.value = vol;
    s.connect(f).connect(g).connect(out);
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
    pickupGold() { tone(988, 0.07, 'square', 0.13); tone(1318, 0.1, 'triangle', 0.16, null, 0.07); tone(1568, 0.14, 'square', 0.12, null, 0.16); },
    pickupStar() { tone(784, 0.08, 'square', 0.13); tone(1175, 0.1, 'square', 0.13, null, 0.08); tone(1568, 0.16, 'triangle', 0.14, null, 0.16); },
    pickupLife() { tone(523, 0.1, 'triangle', 0.14); tone(784, 0.12, 'triangle', 0.14, null, 0.09); tone(1046, 0.18, 'sine', 0.12, null, 0.18); },
    pickupHeal() { tone(659, 0.08, 'sine', 0.13); tone(880, 0.1, 'triangle', 0.12, null, 0.08); tone(1175, 0.14, 'sine', 0.11, null, 0.16); },
    hurt()   { tone(220, 0.1, 'square', 0.14, 90); },
    die()    { tone(420, 0.55, 'sawtooth', 0.2, 55); },
    kill()   { tone(280, 0.16, 'square', 0.18, 950); },
    clear()  { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.18, 'square', 0.14, null, i * 0.12)); },
    start()  { [392, 523, 659].forEach((f, i) => tone(f, 0.12, 'square', 0.12, null, i * 0.08)); },
    alert()  { tone(880, 0.1, 'square', 0.16); tone(440, 0.18, 'square', 0.18, null, 0.1); tone(880, 0.1, 'square', 0.16, null, 0.28); },
    frenzy() { tone(220, 0.12, 'sawtooth', 0.16, 110); tone(330, 0.14, 'square', 0.16, null, 0.1); tone(165, 0.22, 'sawtooth', 0.18, 80, 0.22); noise(0.18, 0.2, 700); },
    step()   { tone(320, 0.03, 'sine', 0.045); },
    place()  { tone(150, 0.12, 'triangle', 0.14, 90); },
    detonate() { tone(880, 0.06, 'square', 0.14); tone(220, 0.12, 'triangle', 0.16, 90, 0.05); },
    kick()   { noise(0.09, 0.22); },
    brick()  { noise(0.12, 0.28, 1400); tone(180, 0.1, 'triangle', 0.1, 70); },
    bump()   { tone(140, 0.05, 'square', 0.07, 80); },
    fuse()   { tone(980, 0.05, 'square', 0.07); tone(1240, 0.05, 'square', 0.06, null, 0.06); },
    freeze() { tone(1200, 0.08, 'sine', 0.12, 600); tone(900, 0.12, 'triangle', 0.1, 400, 0.08); },
    pause()  { tone(520, 0.07, 'square', 0.1); tone(390, 0.09, 'square', 0.1, null, 0.07); },
    over()   { tone(392, 0.16, 'sawtooth', 0.14, 196); tone(262, 0.22, 'sawtooth', 0.14, 98, 0.14); tone(131, 0.32, 'triangle', 0.16, 65, 0.3); },
    respawn() { tone(330, 0.08, 'square', 0.1); tone(494, 0.1, 'square', 0.11, null, 0.08); tone(659, 0.12, 'triangle', 0.1, null, 0.16); },
    reveal() { tone(523, 0.09, 'square', 0.12, 784); tone(784, 0.12, 'square', 0.12, 1046, null, 0.09); },
    menuSelect() { tone(660, 0.06, 'square', 0.12); },
    shopBuy() { tone(740, 0.06, 'square', 0.12); tone(988, 0.1, 'triangle', 0.12, null, 0.06); },
    /* Boss 战音效：吐弹 / 炸弹命中 Boss / Boss 被击败 */
    spit() { tone(520, 0.08, 'square', 0.11, 240); noise(0.05, 0.08, 2200); },
    bossHit() { tone(130, 0.13, 'square', 0.17, 65); noise(0.1, 0.2, 800); },
    bossDie() { noise(0.5, 0.42, 1200); tone(90, 0.6, 'sawtooth', 0.3, 30); tone(180, 0.42, 'square', 0.2, 55, 0.12); tone(60, 0.7, 'sine', 0.4, 24, 0.2); },
    /* 同类音效去抖动：短时间重复触发时跳过 */
    _lastAt: {},
    throttled(name, gap) {
      const c = ensure();
      const now = c ? c.currentTime : 0;
      if (now - (this._lastAt[name] || 0) < (gap || 0.07)) return;
      this._lastAt[name] = now;
      this[name]();
    },
    /** 供 Bgm 复用同一 AudioContext / 压缩输出 */
    _ctx: ensure,
    _out: dest,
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
      const out = Sfx._out ? Sfx._out() : c.destination;
      gainNode.connect(out || c.destination);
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
