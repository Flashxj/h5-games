// 坦克大战 · WebAudio 合成音频（无外部资源）
// 模仿经典 FC《坦克大战》：开局军号只播一次（不循环）+ 打击/爆炸音效
// SFX + 单次 BGM · 双总线（音效/音乐）· 压缩器防削波 · 音量控制
"use strict";

const AudioSys = (() => {
  let ctx = null;
  let comp = null;      // 动态压缩：多个爆炸叠加时防削波
  let sfxBus = null;    // 音效总线
  let musBus = null;    // 音乐总线
  let musGate = null;   // 当前一曲的音乐闸门（stopBgm 可立刻掐断）
  let bgmGen = 0;       // 代际号：防止旧音符在 stop 后继续调度
  let muted = false;
  let volume = 0.8;     // 总音量 0-1（持久化由 game 层负责）

  const SFX_LEVEL = 0.55;  // 音效总线基础增益
  const MUS_LEVEL = 0.42;  // 音乐总线基础增益

  // 经典 FC 音高（近似）
  const N = {
    C3: 130.81, Ds3: 155.56, F3: 174.61, G3: 196.00, Gs3: 207.65, As3: 233.08,
    C4: 261.63, E4: 329.63, G4: 392.00, Gs4: 415.30, As4: 466.16,
    C5: 523.25, D5: 587.33, Ds5: 622.25, E5: 659.25, F5: 698.46, G5: 783.99,
    Gs5: 830.61, A5: 880.00, As5: 932.33, B5: 987.77, C6: 1046.50,
    D6: 1174.66, Ds6: 1244.51, E6: 1318.51, G6: 1567.98,
  };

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

  // 固定音高短促方波（FC 打击感：掠拨式包络）
  function blip(freq, dur, vol, when, type) {
    if (muted || !(freq > 0)) return;
    const c = ac();
    if (!c) return;
    const t0 = c.currentTime + (when || 0);
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type || "square";
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g).connect(sfxBus);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }

  // 噪声缓冲按时长缓存：原先每次爆炸 / 碎砖都新建一个几万样本的随机 AudioBuffer（0.5s 爆炸 ≈ 100KB），
  // 同一时长的白噪声听感一致，直接复用；缓存键带采样率以防上下文重建
  const noiseBufs = new Map();
  function noiseBuffer(c, dur) {
    const rate = c.sampleRate;
    const key = dur + "@" + rate;
    let buf = noiseBufs.get(key);
    if (!buf) {
      const len = Math.floor(rate * dur);
      buf = c.createBuffer(1, len, rate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      noiseBufs.set(key, buf);
    }
    return buf;
  }

  // 噪声爆发（爆炸/砖块）；可选扫频低通更接近 FC 爆炸
  function noise(dur, vol, cutoff, bus, sweepTo) {
    if (muted) return;
    const c = ac();
    if (!c) return;
    const t0 = c.currentTime;
    const buf = noiseBuffer(c, dur);
    const src = c.createBufferSource();
    src.buffer = buf;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    const f = c.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(cutoff || 900, t0);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(Math.max(sweepTo, 40), t0 + dur);
    src.connect(f).connect(g).connect(bus || sfxBus);
    src.start(t0);
  }

  // 音阶序列（过场 / 通关旋律）
  function jingle(notes, wave, vol) {
    if (muted) return;
    const c = ac();
    if (!c) return;
    let t = 0;
    const w = wave || "square";
    const v = vol == null ? 0.11 : vol;
    for (const [freq, dur] of notes) {
      if (freq > 0) {
        const t0 = c.currentTime + t;
        const o = c.createOscillator();
        const g = c.createGain();
        o.type = w;
        o.frequency.value = freq;
        // FC 式掠拨：响 80% 时值后立刻收
        const on = Math.min(dur * 0.82, dur - 0.01);
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(v, t0 + 0.006);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + Math.max(on, 0.02));
        o.connect(g).connect(sfxBus);
        o.start(t0);
        o.stop(t0 + dur + 0.02);
      }
      t += dur;
    }
  }

  // ============ 开局军号（只播一次，不循环；经典 FC 行为）============
  function stopBgm() {
    bgmGen++;
    if (musGate && ctx) {
      try {
        const t = ctx.currentTime;
        musGate.gain.cancelScheduledValues(t);
        musGate.gain.setValueAtTime(0, t);
        musGate.disconnect();
      } catch (_) { /* ignore */ }
      musGate = null;
    }
  }

  function noteOn(bus, wave, freq, when, dur, vol) {
    if (!freq || !bus) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = wave;
    o.frequency.value = freq;
    const on = Math.min(dur * 0.82, Math.max(dur - 0.01, 0.02));
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(vol, when + 0.006);
    g.gain.exponentialRampToValueAtTime(0.001, when + on);
    o.connect(g).connect(bus);
    o.start(when);
    o.stop(when + dur + 0.02);
  }

  // 经典关卡开始军号：只播一遍（旋律 + 强拍低音），播完即止
  function playStageFanfare() {
    stopBgm();
    const c = ac();
    if (!c || muted) return;
    const gate = c.createGain();
    gate.gain.value = 1;
    gate.connect(musBus);
    musGate = gate;
    const gen = bgmGen;
    const u = 0.133; // 八分 ~133ms
    const bar = u * 6;

    const lead = [
      N.C5, N.D5, N.Ds5, N.C5, N.D5, N.Ds5,
      N.Ds5, N.F5, N.G5, N.Ds5, N.F5, N.G5,
      N.F5, N.G5, N.A5, N.F5, N.G5, N.A5,
      N.Gs5, N.As5, N.C6, N.Gs5, N.As5, N.C6,
    ];
    const bassOn = [
      N.C3, 0, 0, N.C3, 0, 0,
      N.Ds3, 0, 0, N.Ds3, 0, 0,
      N.F3, 0, 0, N.F3, 0, 0,
      N.Gs3, 0, 0, N.As3, 0, 0,
    ];

    const t0 = c.currentTime + 0.05;
    if (gen !== bgmGen) return;

    for (let i = 0; i < lead.length; i++) {
      const when = t0 + i * u;
      const b = bassOn[i];
      if (b) {
        noteOn(gate, "triangle", b, when, 0.035, 0.16);
        noteOn(gate, "square", lead[i], when + 0.035, u - 0.035, 0.1);
      } else {
        noteOn(gate, "square", lead[i], when, u, 0.11);
      }
    }
    const end = t0 + lead.length * u;
    noteOn(gate, "triangle", N.G3, end, 0.035, 0.16);
    noteOn(gate, "triangle", N.E4, end + 0.035, 0.04, 0.1);
    noteOn(gate, "square", N.C6, end + 0.08, 0.30, 0.12);
    noteOn(gate, "triangle", N.G3, end + 0.399, 0.035, 0.14);
    noteOn(gate, "square", N.C6, end + 0.434, u, 0.1);
    noteOn(gate, "square", N.C6, end + 0.434 + u, u, 0.1);
    noteOn(gate, "square", N.C6, end + 0.434 + u * 2, u, 0.1);
    noteOn(gate, "triangle", N.G3, end + bar, 0.035, 0.16);
    noteOn(gate, "triangle", N.E4, end + bar + 0.035, 0.04, 0.1);
    noteOn(gate, "square", N.C6, end + bar + 0.08, 0.36, 0.12);
  }

  // 兼容旧 API：battle = 开局军号一次；menu/boss = 静音（不循环）
  function startBgm(name) {
    if (name === "battle") playStageFanfare();
    else stopBgm();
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

    // ---- 基础音效（FC《坦克大战》打击感）----
    // 开火：短促高方波下滑（经典「啵」一声）
    fire: () => {
      tone("square", 920, 280, 0.055, 0.11);
      blip(460, 0.03, 0.05, 0.01);
    },
    // 命中未毁：闷响方波下砸
    hit: () => {
      blip(180, 0.07, 0.16);
      tone("square", 140, 70, 0.09, 0.1);
    },
    // 砖墙碎裂：短噪声 + 高频砂砾
    brick: () => {
      noise(0.07, 0.16, 1400, null, 280);
      blip(320, 0.04, 0.06);
    },
    // 钢墙反弹：尖锐金属叮
    steel: () => {
      blip(1680, 0.035, 0.09);
      blip(1120, 0.05, 0.05, 0.02);
    },
    // 坦克爆炸：噪声扫频 + 低频下沉
    boom: () => {
      noise(0.28, 0.28, 2200, null, 120);
      tone("square", 160, 40, 0.28, 0.16);
      tone("triangle", 90, 28, 0.35, 0.14, 0.02);
    },
    // 大爆炸（基地/Boss）
    bigBoom: () => {
      noise(0.55, 0.34, 2600, null, 80);
      tone("square", 120, 30, 0.5, 0.2);
      tone("triangle", 70, 22, 0.6, 0.18, 0.03);
      blip(220, 0.08, 0.08, 0.12);
    },
    // 道具：经典上行琶音颤音
    powerup: () => {
      jingle([
        [N.G5, 0.05], [N.C6, 0.05], [N.E6, 0.05], [N.G6, 0.05],
        [N.E6, 0.05], [N.G6, 0.05], [N.C6, 0.08], [N.E6, 0.12],
      ], "square", 0.1);
    },
    life: () => {
      jingle([
        [N.C6, 0.07], [N.E6, 0.07], [N.G6, 0.07], [N.C6 * 2, 0.16],
      ], "square", 0.1);
    },
    // 武装直升机：变身时旋翼气流上升 + 上行锯齿提示音
    heli: () => {
      noise(0.4, 0.2, 300, null, 1800);
      jingle([[N.C4, 0.08], [N.G4, 0.08], [N.C5, 0.08], [N.G5, 0.14]], "sawtooth", 0.1);
    },
    // 变身结束落地：气流下沉 + 低音确认
    heliLand: () => {
      noise(0.25, 0.15, 1200, null, 200);
      blip(N.G4, 0.08, 0.1);
    },
    // 飞行中的旋翼低频噗噗（game 每 15 帧触发一次）
    rotor: () => noise(0.06, 0.06, 300, null, 120),
    // 出生闪烁提示
    spawn: () => {
      blip(N.C5, 0.05, 0.06);
      blip(N.G5, 0.06, 0.06, 0.06);
      blip(N.C6, 0.08, 0.07, 0.12);
    },
    pause: () => tone("square", 660, 330, 0.1, 0.08),

    menuMove:   () => blip(520, 0.035, 0.06),
    menuSelect: () => jingle([[N.G5, 0.06], [N.C6, 0.1]], "square", 0.09),
    combo: (n) => blip(520 + Math.min(n, 8) * 85, 0.055, 0.085),
    alarm: () => {
      tone("square", 220, 440, 0.22, 0.12);
      tone("square", 220, 440, 0.22, 0.12, 0.28);
    },
    bossHit: () => {
      blip(260, 0.05, 0.12);
      tone("square", 200, 90, 0.08, 0.1);
    },
    enrage: () => jingle([[N.Gs4, 0.08], [N.C5, 0.08], [N.Ds5, 0.1], [N.Gs5, 0.14]], "square", 0.1),
    // FC 结算：每数到一辆响一声短方波
    tallyTick: () => blip(N.A5, 0.03, 0.07),
    // 一行数完的确认音，比计数嘀声略低
    tallyLine: () => blip(N.E5, 0.05, 0.08),
    // 过关短音（与开局军号区分；原版无循环战斗曲）
    stageClear: () => jingle([
      [N.C5, 0.08], [N.Ds5, 0.08], [N.G5, 0.08], [N.C6, 0.2],
    ], "square", 0.11),
    // 结局字幕：过关短音的加长版，只播一次
    ending: () => jingle([
      [N.C5, 0.1], [N.E5, 0.1], [N.G5, 0.12], [N.C6, 0.12],
      [N.E6, 0.12], [N.G5, 0.12], [N.C6, 0.32],
    ], "square", 0.11),
    gameOver: () => jingle([
      [N.C5, 0.18], [N.G4, 0.18], [N.Ds5, 0.18], [N.C4, 0.42],
    ], "square", 0.11),

    // ---- Boss 专属音效 ----
    // 登场：低频砸地后接短警报动机（横幅预警仍用 alarm）
    bossAppear: () => {
      noise(0.42, 0.26, 1400, null, 80);
      tone("triangle", 90, 32, 0.5, 0.2);
      tone("square", 180, 55, 0.28, 0.1);
      jingle([
        [0, 0.12],
        [N.C4, 0.1], [N.Gs4, 0.1], [N.C4, 0.1], [N.Ds4, 0.16], [N.Gs3, 0.22],
      ], "square", 0.12);
    },
    chargeWarn: () => {
      tone("sawtooth", 180, 640, 0.3, 0.12);
      tone("sawtooth", 180, 640, 0.3, 0.12, 0.36);
    },
    chargeRush: () => {
      noise(0.42, 0.22, 400, null, 100);
      tone("sawtooth", 55, 140, 0.42, 0.16);
    },
    summon: () => {
      blip(N.As5, 0.06, 0.09);
      blip(N.F5, 0.07, 0.08, 0.05);
      blip(N.C5, 0.1, 0.08, 0.1);
    },
    ringShot: () => {
      noise(0.1, 0.1, 600, null, 200);
      tone("square", 360, 140, 0.1, 0.1);
    },
    hiScore: () => jingle([
      [N.C5, 0.07], [N.D5, 0.07], [N.Ds5, 0.07],
      [N.G5, 0.07], [N.C6, 0.07], [N.Ds6, 0.2],
    ], "square", 0.11),
  };
})();
