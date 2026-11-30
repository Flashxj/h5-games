// 坦克大战 · WebAudio 合成音频（无外部资源）
// SFX + BGM 芯片音序器 · 双总线（音效/音乐）· 压缩器防削波 · 音量控制
"use strict";

const AudioSys = (() => {
  let ctx = null;
  let comp = null;      // 动态压缩：多个爆炸叠加时防削波
  let sfxBus = null;    // 音效总线
  let musBus = null;    // 音乐总线
  let muted = false;
  let volume = 0.8;     // 总音量 0-1（持久化由 game 层负责）

  const SFX_LEVEL = 0.55;  // 音效总线基础增益
  const MUS_LEVEL = 0.42;  // 音乐总线基础增益

  function applyVolume() {
    if (sfxBus) sfxBus.gain.value = SFX_LEVEL * volume;
    if (musBus) musBus.gain.value = MUS_LEVEL * volume;
  }

  function ac() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.knee.value = 22;
      comp.ratio.value = 6;
      comp.attack.value = 0.003;
      comp.release.value = 0.2;
      comp.connect(ctx.destination);
      sfxBus = ctx.createGain();
      musBus = ctx.createGain();
      sfxBus.connect(comp);
      musBus.connect(comp);
      applyVolume();
    }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }

  // 简单音效: 波形, 起始频率, 结束频率, 时长, 音量, 延迟, 总线
  function tone(type, f0, f1, dur, vol, when, bus) {
    if (muted) return;
    const c = ac();
    if (!c) return;
    const t0 = c.currentTime + (when || 0);
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t0 + dur);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g).connect(bus || sfxBus);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }

  // 噪声爆发（爆炸/砖块）
  function noise(dur, vol, cutoff, bus) {
    if (muted) return;
    const c = ac();
    if (!c) return;
    const len = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource();
    src.buffer = buf;
    const g = c.createGain();
    g.gain.value = vol;
    const f = c.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = cutoff || 900;
    src.connect(f).connect(g).connect(bus || sfxBus);
    src.start();
  }

  // 音阶序列（过场 / 通关旋律）
  function jingle(notes) {
    if (muted) return;
    const c = ac();
    if (!c) return;
    let t = 0;
    for (const [freq, dur] of notes) {
      if (freq > 0) tone("square", freq, freq, dur * 0.92, 0.1, t);
      t += dur;
    }
  }

  // ============ BGM 芯片音序器 ============
  // 曲目定义：bpm + 若干通道（wave / vol / 每步音符，0=休止，-1=延长）
  // 步长 = 八分音符。鼓通道用 noise 标记（0/1）。
  const TRACKS = {
    // 菜单：C 大调分解和弦，缓慢安神
    menu: {
      bpm: 92,
      channels: [
        { wave: "triangle", vol: 0.12, notes: [
          523.25, 392, 329.63, 392, 523.25, 392, 329.63, 392,
          440, 329.63, 261.63, 329.63, 440, 329.63, 261.63, 329.63,
          349.23, 261.63, 220, 261.63, 349.23, 261.63, 220, 261.63,
          392, 293.66, 246.94, 293.66, 392, 293.66, 246.94, 293.66,
        ] },
        { wave: "triangle", vol: 0.16, notes: [
          130.81, 0, 0, 0, 0, 0, 0, 0,
          110, 0, 0, 0, 0, 0, 0, 0,
          87.31, 0, 0, 0, 0, 0, 0, 0,
          98, 0, 0, 0, 0, 0, 0, 0,
        ] },
      ],
    },
    // 战斗：Am-F-G-E 进行，驱动感八分音符
    battle: {
      bpm: 150,
      channels: [
        { wave: "square", vol: 0.07, notes: [
          440, 523.25, 659.25, 523.25, 440, 523.25, 659.25, 783.99,
          349.23, 440, 523.25, 440, 349.23, 440, 523.25, 659.25,
          392, 493.88, 587.33, 493.88, 392, 493.88, 587.33, 698.46,
          329.63, 392, 493.88, 392, 659.25, 587.33, 493.88, 392,
        ] },
        { wave: "triangle", vol: 0.18, notes: [
          110, 220, 110, 220, 110, 220, 110, 220,
          87.31, 174.61, 87.31, 174.61, 87.31, 174.61, 87.31, 174.61,
          98, 196, 98, 196, 98, 196, 98, 196,
          82.41, 164.81, 82.41, 164.81, 82.41, 164.81, 82.41, 164.81,
        ] },
        { wave: "noise", vol: 0.045, notes: [
          1, 0, 1, 0, 1, 0, 1, 1,
          1, 0, 1, 0, 1, 0, 1, 1,
          1, 0, 1, 0, 1, 0, 1, 1,
          1, 0, 1, 0, 1, 0, 1, 1,
        ] },
      ],
    },
    // Boss：Phrygian 锯齿波固定音型，紧张压迫
    boss: {
      bpm: 172,
      channels: [
        { wave: "square", vol: 0.07, notes: [
          659.25, 698.46, 659.25, 0, 493.88, 0, 0, 0,
          659.25, 698.46, 783.99, 0, 698.46, 0, 659.25, 0,
          659.25, 698.46, 659.25, 0, 493.88, 0, 0, 0,
          830.61, 783.99, 698.46, 0, 659.25, 0, 587.33, 0,
        ] },
        { wave: "sawtooth", vol: 0.15, notes: [
          82.41, 82.41, 164.81, 82.41, 87.31, 87.31, 174.61, 87.31,
          82.41, 82.41, 164.81, 82.41, 87.31, 87.31, 174.61, 87.31,
          82.41, 82.41, 164.81, 82.41, 87.31, 87.31, 174.61, 87.31,
          92.5, 92.5, 185, 92.5, 98, 98, 196, 98,
        ] },
        { wave: "noise", vol: 0.06, notes: [
          1, 0, 0, 1, 0, 0, 1, 0,
          1, 0, 0, 1, 0, 0, 1, 0,
          1, 0, 0, 1, 0, 0, 1, 0,
          1, 0, 0, 1, 0, 0, 1, 1,
        ] },
      ],
    },
  };

  const bgm = { name: null, timer: 0, step: 0, nextT: 0 };

  function scheduleStep(tr, step, when, stepDur) {
    for (const ch of tr.channels) {
      const notes = ch.notes;
      const f = notes[step % notes.length];
      if (!f) continue;
      if (muted) continue;
      if (ch.wave === "noise") {
        // 鼓点：短促低通噪声
        const c = ctx;
        const len = Math.floor(c.sampleRate * 0.05);
        const buf = c.createBuffer(1, len, c.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
        const src = c.createBufferSource();
        src.buffer = buf;
        const g = c.createGain();
        g.gain.setValueAtTime(ch.vol, when);
        g.gain.exponentialRampToValueAtTime(0.001, when + 0.05);
        const fl = c.createBiquadFilter();
        fl.type = "lowpass";
        fl.frequency.value = 420;
        src.connect(fl).connect(g).connect(musBus);
        src.start(when);
      } else {
        const c = ctx;
        const o = c.createOscillator();
        const g = c.createGain();
        o.type = ch.wave;
        o.frequency.value = f;
        const dur = stepDur * 0.88;
        g.gain.setValueAtTime(0.0001, when);
        g.gain.linearRampToValueAtTime(ch.vol, when + 0.012);
        g.gain.exponentialRampToValueAtTime(0.001, when + dur);
        o.connect(g).connect(musBus);
        o.start(when);
        o.stop(when + dur + 0.02);
      }
    }
  }

  function startBgm(name) {
    if (bgm.name === name) return;
    stopBgm();
    const c = ac();
    if (!c || !TRACKS[name]) return;
    bgm.name = name;
    bgm.step = 0;
    bgm.nextT = c.currentTime + 0.08;
    bgm.timer = setInterval(() => {
      if (!ctx || !bgm.name) return;
      const tr = TRACKS[bgm.name];
      const stepDur = 60 / tr.bpm / 2;
      while (bgm.nextT < ctx.currentTime + 0.16) {
        scheduleStep(tr, bgm.step, bgm.nextT, stepDur);
        bgm.step = (bgm.step + 1) % tr.channels[0].notes.length;
        bgm.nextT += stepDur;
      }
    }, 40);
  }

  function stopBgm() {
    if (bgm.timer) { clearInterval(bgm.timer); bgm.timer = 0; }
    bgm.name = null;
  }

  return {
    unlock: () => ac(),
    toggle() {
      muted = !muted;
      return muted;
    },
    setMuted(m) { muted = !!m; },
    get muted() { return muted; },
    setVolume(v) { volume = Math.max(0, Math.min(1, +v || 0)); applyVolume(); },
    get volume() { return volume; },
    startBgm, stopBgm,

    // ---- 基础音效 ----
    fire:    () => tone("square", 880, 220, 0.08, 0.1),
    hit:     () => tone("square", 200, 60, 0.1, 0.14),
    brick:   () => noise(0.06, 0.12, 700),
    steel:   () => tone("square", 1200, 800, 0.04, 0.07),
    boom:    () => { noise(0.25, 0.22); tone("sine", 120, 30, 0.3, 0.18); },
    bigBoom: () => { noise(0.5, 0.3); tone("sine", 90, 25, 0.6, 0.22); },
    powerup: () => { tone("square", 440, 1320, 0.15, 0.1); },
    life:    () => { tone("square", 660, 990, 0.1, 0.1); tone("square", 990, 1320, 0.1, 0.1, 0.1); },
    spawn:   () => tone("sine", 200, 600, 0.12, 0.05),
    pause:   () => tone("sine", 660, 440, 0.1, 0.08),

    menuMove:   () => tone("square", 500, 560, 0.04, 0.06),
    menuSelect: () => jingle([[660, 0.07], [880, 0.1]]),
    combo: (n) => tone("square", 500 + Math.min(n, 8) * 90, 700 + Math.min(n, 8) * 90, 0.06, 0.08),
    alarm: () => { tone("sawtooth", 180, 420, 0.28, 0.14); tone("sawtooth", 180, 420, 0.28, 0.14, 0.36); },
    bossHit: () => tone("square", 300, 180, 0.06, 0.1),
    enrage:  () => jingle([[220, 0.09], [330, 0.09], [440, 0.12]]),
    stageClear: () => jingle([[523, 0.1], [659, 0.1], [784, 0.1], [1047, 0.22]]),
    gameOver:  () => jingle([[392, 0.16], [330, 0.16], [262, 0.16], [196, 0.35]]),

    // ---- Boss 专属音效 ----
    chargeWarn: () => { tone("sawtooth", 200, 720, 0.32, 0.12); tone("sawtooth", 200, 720, 0.32, 0.12, 0.38); },
    chargeRush: () => { noise(0.45, 0.2, 320); tone("sawtooth", 55, 130, 0.45, 0.16); },
    summon:     () => { tone("sine", 980, 320, 0.16, 0.1); tone("sine", 720, 240, 0.16, 0.08, 0.07); },
    ringShot:   () => { noise(0.12, 0.1, 500); tone("square", 340, 150, 0.12, 0.1); },
    hiScore:    () => jingle([[660, 0.08], [880, 0.08], [1100, 0.1], [1320, 0.24]]),
  };
})();
