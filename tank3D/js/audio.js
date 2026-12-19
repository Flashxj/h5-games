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
  let lastEnemyFire = 0; // 敌军开火节流（音频时钟）
  let lastIce = 0;       // 冰面摩擦节流（音频时钟）

  const SFX_LEVEL = 0.55;  // 音效总线基础增益
  const MUS_LEVEL = 0.42;  // 音乐总线基础增益

  // 经典 FC 音高（近似）
  const N = {
    C2: 65.41, D2: 73.42, Ds2: 77.78, F2: 87.31, G2: 98.00, Gs2: 103.83, As2: 116.54, B2: 123.47,
    C3: 130.81, Ds3: 155.56, F3: 174.61, G3: 196.00, Gs3: 207.65, As3: 233.08,
    C4: 261.63, D4: 293.66, Ds4: 311.13, E4: 329.63, F4: 349.23, G4: 392.00, Gs4: 415.30, As4: 466.16, B4: 493.88,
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

  // 噪声爆发（爆炸/砖块）；可选扫频低通更接近 FC 爆炸；when 供 Boss 鼓组按节拍预排
  function noise(dur, vol, cutoff, bus, sweepTo, when) {
    if (muted) return;
    const c = ac();
    if (!c) return;
    const t0 = when != null ? when : c.currentTime;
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
    if (bossTimer) { clearTimeout(bossTimer); bossTimer = 0; }
    bossTier = 0;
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

  // ============ Boss 战循环 BGM（血量分层驱动强度）============
  // 三档强度对应 Boss 血量：满血~2/3 档1（阴沉低音 + 疏旋律）、2/3~1/3 档2（加鼓组提速）、
  // <1/3 档3（再提速、旋律高八度、鼓点加密）。换档即换曲速，从循环头重进（FC 式「加速」变奏）。
  // 调度：每次预排一整个 4 小节循环（32 个八分音符步），循环结束前 350ms 用 setTimeout 续排下一轮；
  // bgmGen 代际号在 stopBgm 递增，续排回调据此作废。
  let bossTimer = 0;       // 续排 setTimeout 句柄
  let bossNextTime = 0;    // 已排到的音频时钟位置
  let bossTier = 0;        // 当前播放档位（0 = 未播）

  // C 小调 4 小节循环（每小节 8 个八分音符步；0 = 休止）
  const BOSS_BASS = [
    N.C2, N.C2, N.G2, N.C2, N.C2, N.G2, N.C2, N.G2,          // Cm
    N.Gs2, N.Gs2, N.Ds3, N.Gs2, N.Gs2, N.Ds3, N.Gs2, N.Ds3,  // Ab
    N.F2, N.F2, N.C3, N.F2, N.F2, N.C3, N.F2, N.C3,          // Fm
    N.G2, N.G2, N.D2, N.G2, N.G2, N.D2, N.G2, N.B2,          // G（导音回 C）
  ];
  const BOSS_LEAD = [
    N.C5, 0, 0, N.Ds5, 0, N.D5, N.C5, 0,
    N.C5, 0, N.Gs4, 0, 0, N.G4, 0, 0,
    N.F5, 0, N.C5, 0, N.Ds5, 0, N.D5, 0,
    N.D5, N.Ds5, N.D5, 0, N.G4, 0, N.Gs4, N.B4,
  ];
  // 各档参数：八分音符时值 / 低音波形 / 鼓组等级（0 无 / 1 基础 / 2 加密）/ 旋律八度
  const BOSS_TIERS = [
    { u: 0.210, bassWave: "triangle", drum: 0, leadOct: 1 },
    { u: 0.185, bassWave: "square",   drum: 1, leadOct: 1 },
    { u: 0.158, bassWave: "square",   drum: 2, leadOct: 2 },
  ];

  function scheduleBossCycle(gate, gen) {
    if (!ctx) return;
    const T = BOSS_TIERS[bossTier - 1] || BOSS_TIERS[0];
    const t0 = bossNextTime;
    // 静音中不排新音符，但节拍时钟与续排链保持运转（解除静音自动回到拍点）
    if (!muted) {
      for (let step = 0; step < 32; step++) {
        const when = t0 + step * T.u;
        const b = BOSS_BASS[step];
        if (b) noteOn(gate, T.bassWave, b, when, T.u * 0.92, 0.15);
        const l = BOSS_LEAD[step];
        if (l) noteOn(gate, "square", l * T.leadOct, when, T.u * 0.86, 0.1);
        // 鼓组（噪声合成，走音乐总线）：kick 小节 0/4 步；档2 奇数步踩镲；档3 加军鼓
        if (T.drum >= 1) {
          const s = step % 8;
          if (s === 0 || s === 4) noise(0.07, 0.2, 150, gate, 50, when);
          if (T.drum === 1 && (s & 1) === 1) noise(0.03, 0.05, 7000, gate, 0, when);
          if (T.drum >= 2) {
            if (s === 2 || s === 6) noise(0.08, 0.13, 1400, gate, 300, when);
            if ((s & 1) === 1) noise(0.025, 0.06, 8000, gate, 0, when);
          }
        }
      }
    }
    bossNextTime = t0 + 32 * T.u;
    const wait = Math.max(0, (bossNextTime - ctx.currentTime - 0.35) * 1000);
    bossTimer = setTimeout(() => {
      bossTimer = 0;
      if (gen !== bgmGen || !ctx) return; // stopBgm 已掐断
      scheduleBossCycle(gate, gen);
    }, wait);
  }

  function startBossBgm(tier) {
    stopBgm();
    const c = ac();
    if (!c || muted) return;
    const gate = c.createGain();
    gate.gain.value = 1;
    gate.connect(musBus);
    musGate = gate;
    bossTier = Math.max(1, Math.min(3, tier | 0 || 1));
    bossNextTime = c.currentTime + 0.06;
    scheduleBossCycle(gate, bgmGen);
  }

  // 血量换档：掐断当前循环，短促镲击过渡后按新档从循环头重进
  function setBossBgmTier(tier) {
    tier = Math.max(1, Math.min(3, tier | 0 || 1));
    if (tier === bossTier) return;
    if (bossTier === 0) { startBossBgm(tier); return; } // 未在播（暂停恢复等）→ 直接起
    stopBgm();
    bossTier = tier;
    const c = ctx;
    if (!c) return; // 无上下文：只记档位
    const t0 = c.currentTime + 0.02;
    if (!muted) {
      noise(0.28, 0.2, 3200, musBus, 300, t0);          // 镲击
      tone("sawtooth", 180, 620, 0.22, 0.1, 0, musBus); // 上行扫频
    }
    const gate = c.createGain();
    gate.gain.value = 1;
    gate.connect(musBus);
    musGate = gate;
    bossNextTime = t0 + 0.24;
    scheduleBossCycle(gate, bgmGen);
  }

  // battle = 开局军号一次；boss = Boss 战循环 BGM（tier 可选 1-3）；其余 = 停
  function startBgm(name, tier) {
    if (name === "battle") playStageFanfare();
    else if (name === "boss") startBossBgm(tier);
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
    setBossBgmTier,
    get bossBgmTier() { return bossTier; },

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
    turretDeploy: () => {
      tone("square", 180, 420, 0.12, 0.08);
      blip(N.G4, 0.05, 0.07, 0.04);
    },
    turretDown: () => {
      noise(0.14, 0.12, 900, null, 200);
      tone("square", 240, 70, 0.12, 0.08);
    },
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

    // 双人合体攻击：双音上扬汇聚 → 光束轰鸣（P1 金 / P2 青双色音色错开 40ms）
    fusion: () => {
      tone("sawtooth", 240, 960, 0.26, 0.11);
      tone("sawtooth", 285, 1140, 0.26, 0.09, 0.04);
      noise(0.5, 0.3, 2800, null, 90);
      tone("square", 150, 38, 0.5, 0.18, 0.14);
      blip(N.C6, 0.07, 0.1, 0.34);
      blip(N.G6, 0.09, 0.1, 0.42);
    },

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

    // ---- 战斗补齐音 ----
    // 敌军开火：比玩家更闷更低；约 40ms 内连发只播一次，避免齐射叠成噪声
    enemyFire: () => {
      if (muted) return;
      const c = ac();
      if (!c) return;
      const now = c.currentTime;
      if (now - lastEnemyFire < 0.04) return;
      lastEnemyFire = now;
      tone("square", 520, 160, 0.05, 0.07);
      blip(280, 0.028, 0.035, 0.008);
    },
    // 两弹对撞：短金属叮（比钢墙反弹更高更短）
    clash: () => {
      blip(1960, 0.028, 0.07);
      blip(980, 0.04, 0.045, 0.015);
      noise(0.04, 0.08, 3200, null, 800);
    },
    // 冰面摩擦：滑动中由 game 按帧调用，这里再卡约 80ms
    ice: () => {
      if (muted) return;
      const c = ac();
      if (!c) return;
      const now = c.currentTime;
      if (now - lastIce < 0.08) return;
      lastIce = now;
      noise(0.05, 0.045, 5200, null, 1800);
    },
    // 刚踏入水面：短水花（停在水里不循环）
    splash: () => {
      noise(0.12, 0.12, 900, null, 220);
      tone("triangle", 180, 70, 0.1, 0.06);
    },
    shopBuy: () => {
      blip(N.E6, 0.04, 0.08);
      blip(N.G6, 0.07, 0.09, 0.045);
    },
    // 冻结到期：下行短音
    thaw: () => jingle([[N.G5, 0.06], [N.E5, 0.06], [N.C5, 0.1]], "triangle", 0.08),
    // 基地钢墙到期：金属散落
    wallFade: () => {
      blip(1400, 0.04, 0.07);
      noise(0.12, 0.1, 1800, null, 400);
      tone("square", 220, 90, 0.1, 0.06);
    },
    helmet: () => {
      tone("sine", 440, 880, 0.18, 0.08);
      tone("sine", 660, 1320, 0.16, 0.05, 0.04);
    },
    heal: () => jingle([[N.E4, 0.06], [N.G4, 0.06], [N.C5, 0.12]], "triangle", 0.1),
    boot: () => {
      noise(0.16, 0.1, 800, null, 2400);
      tone("sawtooth", 200, 520, 0.14, 0.06);
    },
    rapid: () => {
      blip(700, 0.03, 0.07);
      blip(780, 0.03, 0.07, 0.05);
      blip(860, 0.04, 0.08, 0.1);
    },
    // 轮船道具：与 splash 同族、略长
    ship: () => {
      noise(0.18, 0.14, 1000, null, 180);
      tone("triangle", 200, 80, 0.16, 0.07);
    },
    timer: () => {
      jingle([[N.C6, 0.05], [N.G5, 0.05], [N.C6, 0.08]], "triangle", 0.09);
      tone("sine", 1200, 400, 0.16, 0.05);
    },
    wall: () => {
      noise(0.1, 0.14, 700, null, 150);
      blip(180, 0.06, 0.1);
      blip(1400, 0.04, 0.06, 0.04);
    },
    emp: () => {
      tone("sawtooth", 180, 1400, 0.22, 0.1);
      tone("square", 90, 40, 0.2, 0.08, 0.04);
      noise(0.18, 0.12, 4000, null, 600);
    },
  };
})();
