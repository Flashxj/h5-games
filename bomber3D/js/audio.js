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

/* ================= BGM（程序化编曲引擎：旋律 / 低音 / 琶音 / 鼓组 + 回声总线） =================
   七个主题：title（标题）/ shop（商店）/ playA·playB（关卡双旋律，按关卡奇偶轮换）/
   urgent（最后 30 秒）/ boss（Boss 战专属）/ bossRage（Boss 狂暴变奏）。
   乐谱用音名字符串编写（支持升降号，如 'C#4'、'Bb3'，'.' 为休止），加载时一次性编译为
   频率数字，演奏热路径零解析；鼓组独立两条轨（drums 底鼓/军鼓、hats 踩镲）。
   swing 使偶数步延后一小段，产生摇摆律动感。 */
const Bgm = (() => {
  let theme = null;   // THEMES 键名或 null
  let step = 0;
  let acc = 0;
  let muted = false;
  let bus = null;       // BGM 干声总线
  let noiseBuf = null;  // 鼓组共用噪声缓冲（避免每击重建）

  const BUS_VOL = 0.08;

  /* ---- 乐谱编译 ---- */
  const SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  /** 音名 → Hz（A4 = 440 十二平均律）；'.' / 'r' / 空串 = 休止 → 0 */
  function noteHz(name) {
    if (!name || name === '.' || name === 'r') return 0;
    const m = /^([A-G])([#b]?)(\d)$/.exec(name);
    if (!m) return 0;
    const midi = SEMI[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (parseInt(m[3], 10) + 1) * 12;
    return 440 * Math.pow(2, (midi - 69) / 12);
  }
  /** 音符串 → 频率数组（空白分隔） */
  function melody(str) { return str.trim().split(/\s+/).map(noteHz); }
  /** 鼓点轨 → 每步命中记号数组：'K'底鼓 'S'军鼓 'T'嗵鼓（可组合如 'KS'），'.' 休止 */
  function drumLane(pat) {
    const src = Array.isArray(pat) ? pat : String(pat).split('');
    return src.map(t => (!t || t === '.') ? '' : t);
  }

  function compileTheme(r) {
    return {
      tempo: r.tempo,               // 步 / 秒（每步 = 1/8 拍）
      swing: r.swing || 0,          // 摇摆量 0~0.5（奇数步延后比例）
      lead: melody(r.lead),
      leadType: r.leadType || 'square',
      leadVol: r.leadVol || 0.5,
      detune: r.detune || 0,        // 旋律双振荡器失谐（音分），更厚实
      bass: melody(r.bass),
      bassType: r.bassType || 'triangle',
      bassVol: r.bassVol || 0.62,
      arp: r.arp ? melody(r.arp) : null,
      arpType: r.arpType || 'square',
      drums: r.drums ? drumLane(r.drums) : null,
      hats: r.hats ? drumLane(r.hats) : null,
    };
  }

  // 每格 = 1/8 拍；各轨长度可不同，按各自长度循环（错位产生复调节奏感）
  const THEMES = {
    /* 标题曲：明亮冒险感（原主旋律 + 琶音分解和弦 + 轻鼓组） */
    title: compileTheme({
      tempo: 9.5,
      lead:
        'E4 G4 A4 G4 E4 . D4 E4  G4 A4 C5 A4 G4 . E4 D4 ' +
        'C4 E4 G4 E4 C4 . A3 C4  D4 E4 G4 E4 D4 C4 . .',
      bass:
        'C3 . G3 . C3 . G3 .  F3 . C3 . F3 . C3 . ' +
        'A2 . E3 . A2 . E3 .  G2 . D3 . C3 . . .',
      arp:
        'E4 G4 C5 G4 E4 G4 C5 G4  F4 A4 C5 A4 F4 A4 C5 A4 ' +
        'A3 C4 E4 C4 A3 C4 E4 C4  G3 B3 D4 B3 G3 B3 D4 B3',
      drums: 'K.......K.......',
      hats: '..H...H.',
    }),
    /* 商店曲：慢速摇摆，轻松购物感 */
    shop: compileTheme({
      tempo: 8, swing: 0.3,
      leadType: 'triangle',
      lead: 'E4 . G4 A4 . G4 E4 .  D4 . E4 C4 . . . .',
      bass: 'C3 . E3 . G3 . E3 .  F3 . A3 . G3 . B2 .',
      arpType: 'sine',
      arp: '. . C5 . . . B4 .  . . A4 . . . G4 .',
      drums: 'K.......S.......',
      hats: 'H.H.H.h',
    }),
    /* 关卡旋律 A：原经典曲充实版（方波主旋律 + 锯齿拨弦低音 + 分解和弦 + 摇滚鼓组） */
    playA: compileTheme({
      tempo: 11,
      bassType: 'sawtooth',
      lead:
        'G4 G4 A4 . G4 E4 C4 .  D4 E4 F4 D4 E4 . G4 . ' +
        'A4 A4 G4 . E4 G4 C5 .  B4 A4 G4 E4 D4 C4 . .',
      bass:
        'C3 C3 G3 . A3 A3 E3 .  F3 F3 C3 . G3 G3 D3 . ' +
        'C3 C3 G3 . A3 A3 E3 .  F3 G3 C3 . G3 . C3 .',
      arp:
        'E4 G4 C5 G4 E4 G4 C5 G4  F4 A4 C5 A4 G4 B4 D5 B4 ' +
        'E4 G4 C5 G4 A3 C4 E4 C4  F4 A4 C5 A4 G4 B4 D5 B4',
      drums: ['K', '.', 'S', '.', 'K', '.', 'S', '.', 'K', '.', 'S', '.', 'K', '.', 'S', 'S'],
      hats: 'H.H.H.h',
    }),
    /* 关卡旋律 B：E 小调，八度泵低音 + 切分军鼓，换关不腻 */
    playB: compileTheme({
      tempo: 11.5,
      bassType: 'sawtooth',
      lead:
        'E4 . G4 . A4 . B4 .  A4 . G4 . E4 . D4 . ' +
        'E4 . G4 . A4 . C5 .  B4 A4 G4 A4 E4 . . .',
      bass:
        'E2 E2 E3 E2 E2 E3 E2 E3  A2 A2 A3 A2 A2 A3 A2 A3 ' +
        'C3 C3 C4 C3 C3 C4 C3 C4  G2 G2 G3 G2 E2 E3 E2 E3',
      arp:
        '. G4 . B4 . G4 . B4  . E4 . A4 . E4 . A4 ' +
        '. G4 . C5 . G4 . C5  . G4 . B4 . G4 . B4',
      drums: ['K', '.', 'S', '.', 'K', 'K', 'S', '.'],
      hats: 'HHHHHHHh',
    }),
    /* 紧急曲：最后 30 秒（原旋律 + 十六分律动琶音 + 密集鼓点） */
    urgent: compileTheme({
      tempo: 14,
      lead:
        'E5 . E5 . D5 . C5 .  B4 C5 D5 E5 . G4 . . ' +
        'A4 . A4 . G4 . F4 .  E4 F4 G4 A4 . E4 . .',
      bass:
        'A3 . E3 . A3 . E3 .  G3 . D3 . G3 . D3 . ' +
        'F3 . C3 . F3 . C3 .  E3 . B3 . A3 . E3 .',
      arp:
        'A4 E4 A4 E4 A4 E4 A4 E4  G4 D4 G4 D4 G4 D4 G4 D4 ' +
        'F4 C4 F4 C4 F4 C4 F4 C4  E4 B4 E4 B4 E4 B4 A4 B4',
      drums: ['K', '.', '.', 'K', 'S', '.', '.', '.', 'K', '.', '.', 'K', 'S', '.', 'K', 'S'],
      hats: 'HHHHHHHh',
    }),
    /* Boss 战曲：D 小调压迫感——锯齿主旋律 + 八度泵低音 + 大三度紧张琶音 + 四踩底鼓 */
    boss: compileTheme({
      tempo: 13,
      leadType: 'sawtooth', detune: 8,
      bassType: 'sawtooth', bassVol: 0.72,
      lead:
        'D4 . D4 F4 . E4 F4 G4  A4 . A4 . G4 F4 E4 . ' +
        'D4 . D4 F4 . G4 A4 Bb4  A4 . F4 . E4 . D4 .',
      bass:
        'D2 D2 D3 D2 D2 D3 D2 D3  A2 A2 A3 A2 A2 A3 G2 G2 ' +
        'Bb2 Bb2 Bb3 Bb2 Bb2 Bb3 A2 A2  A2 A2 A3 A2 A2 A3 D2 D2',
      arp:
        'D4 A4 D4 A4 D4 A4 D4 A4  A3 C#4 E4 C#4 A3 C#4 E4 C#4 ' +
        'Bb3 F4 Bb3 F4 Bb3 F4 Bb3 F4  A3 C#4 E4 C#4 A3 C#4 E4 C#4',
      drums: ['K', '.', 'S', '.', 'K', '.', 'S', '.', 'K', '.', 'S', '.', 'K', 'K', 'S', 'S'],
      hats: '.h..H.h',
    }),
    /* Boss 狂暴变奏：整体上移大二度（E 小调）、加速 + 双倍底鼓，压迫感拉满 */
    bossRage: compileTheme({
      tempo: 15.5,
      leadType: 'sawtooth', detune: 10,
      bassType: 'sawtooth', bassVol: 0.75,
      lead:
        'E4 . E4 G4 . F#4 G4 A4  B4 . B4 . A4 G4 F#4 . ' +
        'E4 . E4 G4 . A4 B4 C5  B4 . G4 . F#4 . E4 .',
      bass:
        'E2 E2 E3 E2 E2 E3 E2 E3  B2 B2 B3 B2 A2 A3 A2 A3 ' +
        'C3 C3 C4 C3 C3 C4 B2 B2  B2 B2 B3 B2 A2 A3 E2 E2',
      arp:
        'E4 B4 E4 B4 E4 B4 E4 B4  B3 F#4 B3 F#4 A3 E4 A3 E4 ' +
        'C4 G4 C4 G4 C4 G4 C4 G4  B3 F#4 B3 F#4 A3 C#4 E4 C#4',
      drums: ['K', '.', 'K', '.', 'KS', '.', 'K', '.', 'K', '.', 'K', '.', 'KS', '.', 'KS', '.'],
      hats: 'HHhHHHhH',
    }),
  };

  /* ---- 总线：干声 + 反馈延迟回声（湿声低通软化），增加空间感 ---- */
  function ensureBus() {
    const c = Sfx._ctx();
    if (!c) return null;
    if (!bus) {
      bus = c.createGain();
      bus.gain.value = muted ? 0 : BUS_VOL * Sfx.getVolume();
      const out = (Sfx._out && Sfx._out()) || c.destination;
      bus.connect(out);
      if (c.createDelay) {
        const send = c.createGain(); send.gain.value = 0.15;
        const dl = c.createDelay(1); dl.delayTime.value = 0.23;
        const fb = c.createGain(); fb.gain.value = 0.3;
        const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
        const wet = c.createGain(); wet.gain.value = 0.45;
        bus.connect(send); send.connect(dl);
        dl.connect(lp); lp.connect(fb); fb.connect(dl);
        lp.connect(wet); wet.connect(out);
      }
    }
    return c;
  }

  /** 立体声声像（不支持时直通），v ∈ [-1, 1] */
  function panner(c, v) {
    if (v && c.createStereoPanner) {
      const p = c.createStereoPanner();
      p.pan.value = v;
      return p;
    }
    return c.createGain();
  }

  /* ---- 声部 ---- */
  /** 拨弦声部：可选双振荡器微失谐（厚实），attack→指数衰减包络 */
  function pluck(freq, t0, dur, type, vol, pan, detune) {
    const c = ensureBus();
    if (!c || !bus || !freq) return;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    const p = panner(c, pan);
    g.connect(p); p.connect(bus);
    const n = detune ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(freq, t0);
      if (detune) o.detune.setValueAtTime(k ? detune : -detune, t0);
      o.connect(g);
      o.start(t0);
      o.stop(t0 + dur + 0.03);
    }
  }

  /** 低音声部：锯齿/三角波经低通扫频，短促有弹性，声像略偏左 */
  function bassNote(freq, t0, dur, type, vol) {
    const c = ensureBus();
    if (!c || !bus || !freq) return;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.max(freq * 7, 1100), t0);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    const p = panner(c, -0.25);
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    o.connect(lp); lp.connect(g); g.connect(p); p.connect(bus);
    o.start(t0);
    o.stop(t0 + dur + 0.03);
  }

  function ensureNoise(c) {
    if (!noiseBuf) {
      const n = Math.floor(c.sampleRate * 0.3);
      noiseBuf = c.createBuffer(1, n, c.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    }
    return noiseBuf;
  }
  /** 底鼓：正弦下扫（150→42Hz） */
  function drumKick(t0) {
    const c = ensureBus();
    if (!c || !bus) return;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(150, t0);
    o.frequency.exponentialRampToValueAtTime(42, t0 + 0.11);
    g.gain.setValueAtTime(0.9, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.14);
    o.connect(g); g.connect(bus);
    o.start(t0);
    o.stop(t0 + 0.16);
  }
  /** 噪声打击（军鼓 bandpass / 踩镲 highpass），共用一份噪声缓冲 */
  function drumNoise(t0, dur, vol, type, freq) {
    const c = ensureBus();
    if (!c || !bus) return;
    const s = c.createBufferSource();
    s.buffer = ensureNoise(c);
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    s.connect(f); f.connect(g); g.connect(bus);
    s.start(t0);
    s.stop(t0 + dur + 0.02);
  }
  function drumHit(ch, t0) {
    if (ch === 'K') drumKick(t0);
    else if (ch === 'S') drumNoise(t0, 0.09, 0.5, 'bandpass', 1800);
    else if (ch === 'T') drumNoise(t0, 0.14, 0.4, 'bandpass', 320);
    else if (ch === 'H') drumNoise(t0, 0.03, 0.16, 'highpass', 6800);
    else if (ch === 'h') drumNoise(t0, 0.1, 0.14, 'highpass', 6000);
  }

  /* ---- 步进音序器 ---- */
  function tick(dt) {
    if (!theme || muted) return;
    const th = THEMES[theme];
    if (!th) return;
    const c = ensureBus();
    if (!c) return;
    const stepDur = 1 / th.tempo;
    acc += dt * th.tempo;
    while (acc >= 1) {
      acc -= 1;
      const t0 = c.currentTime + ((step & 1) ? th.swing * stepDur : 0);   // swing：奇数步延后
      const li = step % th.lead.length;
      if (th.lead[li]) {
        pluck(th.lead[li], t0, Math.min(0.34, stepDur * 1.5), th.leadType, th.leadVol, 0, th.detune);
      }
      const bi = step % th.bass.length;
      if (th.bass[bi]) bassNote(th.bass[bi], t0, stepDur * 1.1, th.bassType, th.bassVol);
      if (th.arp) {
        const ai = step % th.arp.length;
        if (th.arp[ai]) pluck(th.arp[ai], t0, stepDur * 0.75, th.arpType, 0.24, 0.35);
      }
      if (th.drums) {
        const toks = th.drums[step % th.drums.length];
        if (toks) for (let k = 0; k < toks.length; k++) drumHit(toks[k], t0);
      }
      if (th.hats) {
        const h = th.hats[step % th.hats.length];
        if (h) drumHit(h, t0);
      }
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
    if (bus) bus.gain.value = muted ? 0 : BUS_VOL * Sfx.getVolume();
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
