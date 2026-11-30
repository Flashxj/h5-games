// 坦克大战 · 像素渲染（离屏预渲染贴图 + 动态特效）
"use strict";

const Render = (() => {
  const SCALE = 2;              // 416 -> 832
  const T = CFG.TILE * SCALE;   // 32px 单元格

  const cache = new Map();

  function makeCanvas(w, h) {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    return c;
  }

  function shade(hex, k) { // 变暗/变亮颜色
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r = Math.min(255, Math.max(0, Math.round(r * k)));
    g = Math.min(255, Math.max(0, Math.round(g * k)));
    b = Math.min(255, Math.max(0, Math.round(b * k)));
    return `rgb(${r},${g},${b})`;
  }

  function withAlpha(hex, a) { // hex → rgba
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }

  // ---- 坦克贴图（16x16 手绘像素画，朝上；按方向旋转生成）----
  // 字符含义（T 车体底色 tint，K 深轮廓，W 白高光，Gg 炮管深浅，d 暗履带，H 履带齿，E 引擎格栅，l 液舱轮廓）
  const TANK_ART = {
    p1: [
      "......GgGg......",
      ".......Gg.......",
      ".......Gg.......",
      ".......Gg.......",
      "TTTdlllGgllldTTT",
      "TTTddllllllddTTT",
      "TTTddHdlldHddTTT",
      "TTTddHdWldHddTTT",
      "TTTddHdlldHddTTT",
      "TTTddHHHHHHddTTT",
      "TTTddddddddddTTT",
      "TTTdHlHHHHlHdTTT",
      "TTTdHEEEEEEHdTTT",
      "TTTddddddddddTTT",
      "TTT..........TTT",
      "TTT..........TTT",
    ],
    p2: [
      "......GgGg......",
      ".......Gg.......",
      ".......Gg.......",
      ".......Gg.......",
      "TTTdlllGgllldTTT",
      "TTTddllllllddTTT",
      "TTTddHdlldHddTTT",
      "TTTddHdWldHddTTT",
      "TTTddHdlldHddTTT",
      "TTTddHHHHHHddTTT",
      "TTTddddddddddTTT",
      "TTTdWlHHHHlWdTTT",
      "TTTdWEEEEEEWdTTT",
      "TTTddddddddddTTT",
      "TTT..........TTT",
      "TTT..........TTT",
    ],
    e1: [
      ".......Gg.......",
      ".......Gg.......",
      ".......Gg.......",
      ".......Gg.......",
      "TTTdlllGgllldTTT",
      "TTTdHdllllHddTTT",
      "TTTdHdHHlldHdTTT",
      "TTTdHdHHlldHdTTT",
      "TTTdHdHHHHdHdTTT",
      "TTTdHddddddHdTTT",
      "TTTdHlHHHHlHdTTT",
      "TTTdHEEEEEEHdTTT",
      "TTTddddddddddTTT",
      "TTTddddddddddTTT",
      "TTT..........TTT",
      "TTT..........TTT",
    ],
    e2: [
      ".......Gg.......",
      ".......Gg.......",
      ".......Gg.......",
      ".......Gg.......",
      "TTTdlllGgllldTTT",
      "TTTdHdllllHddTTT",
      "TTTdHdHHlldHdTTT",
      "TTTdHddddddHdTTT",
      "TTTdHlHHHHlHdTTT",
      "TTTdHlHHHHlHdTTT",
      "TTTdHEEHHlEHdTTT",
      "TTTdHEEEEEEHdTTT",
      "TTTddddddddddTTT",
      "TTTddddddddddTTT",
      "TTT..........TTT",
      "TTT..........TTT",
    ],
    e3: [
      "......GGgg......",
      "......Gggg......",
      "......Gggg......",
      ".......Gg.......",
      ".......Gg.......",
      "TTTdlllGgllldTTT",
      "TTTddllllllddTTT",
      "TTTddHHllHHddTTT",
      "TTTddHdWWdHddTTT",
      "TTTddHHllHHddTTT",
      "TTTddHHHHHHddTTT",
      "TTTddddddddddTTT",
      "TTTdHlHHHHlHdTTT",
      "TTTdHEEEEEEHdTTT",
      "TTTddddddddddTTT",
      "TTT..........TTT",
    ],
    e4: [
      "......GGgg......",
      "......Gggg......",
      "......Gggg......",
      ".......Gg.......",
      "TTTdlllGgllldTTT",
      "TTTddllllllddTTT",
      "TTTddHdllHddTTT.",
      "TTTddHdWldHddTTT",
      "TTTddHdllHddTTT.",
      "TTTddHHHHHHddTTT",
      "TTTddddddddddTTT",
      "TTTdWlHHHHlWdTTT",
      "TTTdHEEEEEEHdTTT",
      "TTTddddddddddTTT",
      "TTT..........TTT",
      "TTT..........TTT",
    ],
  };

  // 像素画字符 → 颜色（基于车体 tint）
  function tankPalette(color) {
    return {
      T: color,
      l: shade(color, 1.25),
      W: shade(color, 1.7),
      E: shade(color, 0.55),
      K: "#14161a",
      d: "#32363e",
      H: "#4b515c",
      G: "#cfd4db",
      g: "#8f959e",
    };
  }

  // 在 g 上按像素画绘制（朝上 16x16，履带列 = 第 0-2 / 13-15 列）
  function drawTankArt(g, art, palette, px, frame) {
    const N = 16;
    // 1) 车体像素画（跳过程序化履带列）
    const trackCols = new Set([0, 1, 2, 13, 14, 15]);
    for (let y = 0; y < N; y++) {
      const row = art[y] || "";
      for (let x = 0; x < N; x++) {
        if (trackCols.has(x)) continue;
        const ch = row[x];
        if (ch === ".") continue;
        const fill = palette[ch];
        if (!fill) continue;
        g.fillStyle = fill;
        g.fillRect(x * px, y * px, px, px);
      }
    }
    // 2) 履带：车体行范围内程序化绘制滚动齿
    let y0 = N, y1 = -1;
    for (let y = 0; y < N; y++) {
      const row = art[y] || "";
      for (let x = 3; x <= 12; x++) {
        if ((row[x] || ".") !== ".") { if (y < y0) y0 = y; if (y > y1) y1 = y; break; }
      }
    }
    const trackLen = y1 - y0 + 1;
    if (trackLen > 0) {
      for (const tx of [0, 13]) {
        // 履带底色
        g.fillStyle = "#2c3038";
        g.fillRect(tx * px, y0 * px, 3 * px, trackLen * px);
        // 滚动齿：交替亮齿，相位随 frame 滚动
        for (let i = 0; i < trackLen; i++) {
          const yy = y0 + i;
          const phase = (yy + frame) % 4;
          if (phase < 2) {
            g.fillStyle = "#494f5a";
            g.fillRect(tx * px, yy * px, 3 * px, px);
          }
        }
        // 履带外缘暗边
        g.fillStyle = "rgba(0,0,0,0.5)";
        g.fillRect(tx * px, y0 * px, Math.max(1, px * 0.4), trackLen * px);
        g.fillRect((tx + 2.6) * px, y0 * px, Math.max(1, px * 0.4), trackLen * px);
      }
    }
  }

  function tankSprite(kind, dir, frame) {
    const key = `tank2_${kind}_${dir}_${frame % 2}`;
    if (cache.has(key)) return cache.get(key);

    const color = TANK_COLORS[kind] || "#9c9c9c";
    const art = TANK_ART[kind] || TANK_ART.e1;
    const palette = tankPalette(color);
    const px = T / 16;

    const cv = makeCanvas(T, T);
    const g = cv.getContext("2d");

    // 落影（车体底部）
    g.fillStyle = "rgba(0,0,0,0.3)";
    g.fillRect(3 * px, 15 * px, 10 * px, px);

    if (dir === 0) {
      // 朝上：直接绘制
      drawTankArt(g, art, palette, px, frame);
    } else {
      // 旋转绘制：先画到临时画布再旋转（保持像素锐利）
      const tmp = makeCanvas(T, T);
      const tg = tmp.getContext("2d");
      drawTankArt(tg, art, palette, px, frame);
      g.save();
      g.translate(T / 2, T / 2);
      g.rotate(dir === 1 ? Math.PI / 2 : dir === 2 ? Math.PI : -Math.PI / 2);
      g.translate(-T / 2, -T / 2);
      g.drawImage(tmp, 0, 0);
      g.restore();
    }

    cache.set(key, cv);
    return cv;
  }

  // ---- 地形贴图 ----
  function tileSprite(type, variant) {
    const key = `tile_${type}_${variant || 0}`;
    if (cache.has(key)) return cache.get(key);
    const cv = makeCanvas(T, T);
    const g = cv.getContext("2d");
    const px = T / 8;

    if (type === 1) { // 砖
      g.fillStyle = "#8f4a2e";
      g.fillRect(0, 0, T, T);
      g.fillStyle = "#c06a48";
      for (let r = 0; r < 4; r++)
        for (let c = 0; c < 2; c++)
          g.fillRect(c * T / 2 + ((r % 2) * T / 4), r * T / 4, T / 4 - 1, T / 4 - 1);
      g.fillStyle = "rgba(0,0,0,0.3)";
      for (let r = 0; r <= 4; r++) g.fillRect(0, r * T / 4 - 1, T, 2);
      g.fillStyle = "rgba(255,255,255,0.08)";
      g.fillRect(0, 0, T, 2);
    } else if (type === 6) { // 半毁砖（受击一次）
      g.fillStyle = "#8f4a2e";
      g.fillRect(0, 0, T, T);
      // 左半：残留砖纹
      g.fillStyle = "#c06a48";
      for (let r = 0; r < 4; r++)
        g.fillRect((r % 2) * T / 8, r * T / 4, T / 4 - 1, T / 4 - 1);
      // 右半：塌陷碎石
      g.fillStyle = "#3a2015";
      g.fillRect(T / 2, 0, T / 2, T);
      g.fillStyle = "#6b3a26";
      g.fillRect(T / 2 + 2, T / 4, T / 4, T / 4 - 1);
      g.fillRect(T / 2 + T / 5, T * 5 / 8, T / 5, T / 5);
      g.fillRect(T / 2 + T / 8, T / 16, T / 6, T / 6);
      // 裂缝阴影
      g.fillStyle = "rgba(0,0,0,0.45)";
      g.fillRect(T / 2 - 2, 0, 2, T);
      g.fillStyle = "rgba(0,0,0,0.3)";
      for (let r = 0; r <= 4; r++) g.fillRect(0, r * T / 4 - 1, T / 2, 2);
    } else if (type === 2) { // 钢
      g.fillStyle = "#5f5f5f";
      g.fillRect(0, 0, T, T);
      g.fillStyle = "#c8c8c8";
      g.fillRect(px, px, T - px * 2, T - px * 2);
      g.fillStyle = "#8d8d8d";
      g.fillRect(px * 2, px * 2, T - px * 4, T - px * 4);
      g.fillStyle = "#ececec";
      g.fillRect(px, px, px, px);
      g.fillStyle = "rgba(0,0,0,0.35)";
      g.fillRect(px, T - px, T - px * 2, px / 2);
    } else if (type === 3) { // 水（4 帧动画）
      g.fillStyle = "#1a3a7a";
      g.fillRect(0, 0, T, T);
      g.fillStyle = "#2e5cb8";
      g.fillRect(px, px, T - px * 2, T - px * 2);
      g.fillStyle = "#5a8ce0";
      const wave = [
        [[1, 2], [5, 5]], [[2, 3], [6, 4]], [[1, 4], [4, 2]], [[3, 2], [5, 6]],
      ][variant || 0];
      for (const [wx, wy] of wave) g.fillRect(wx * px, wy * px, px * 1.6, px * 0.6);
      g.fillStyle = "#8ab4f0";
      g.fillRect(px * 0.5, T / 2, px, px / 3);
    } else if (type === 4) { // 草（覆盖层）
      g.fillStyle = "rgba(40, 110, 30, 0.82)";
      g.fillRect(0, 0, T, T);
      g.fillStyle = "rgba(20, 80, 16, 0.85)";
      for (let i = 0; i < 8; i += 2) g.fillRect((i % 4) * T / 4, Math.floor(i / 4) * T / 2, T / 4, T / 2);
      g.fillStyle = "rgba(96, 170, 62, 0.9)";
      g.fillRect(px, px, px, px);
      g.fillRect(px * 5, px * 5, px, px);
      g.fillRect(px * 3, px * 6, px * 0.7, px * 0.7);
    } else if (type === 5) { // 冰
      g.fillStyle = "#8ec6dc";
      g.fillRect(0, 0, T, T);
      g.fillStyle = "#c8ecf8";
      g.fillRect(px, px, T - px * 2, T - px * 2);
      g.fillStyle = "rgba(255,255,255,0.75)";
      g.fillRect(px * 2, px * 2, px, px / 2);
      g.fillRect(px * 5, px * 4, px * 1.4, px / 2);
      g.fillRect(px * 3, px * 6, px * 0.8, px / 2);
    }
    cache.set(key, cv);
    return cv;
  }

  // ---- 基地老鹰（2x2 格，32x32 手绘像素画，左半镜像）----
  // 字符: K轮廓 G金羽毛 W白头 E眼 O喙 s枝干 S盾牌 Y铭牌 g暗金 D阴影
  const EAGLE_ALIVE_HALF = [
    "................",
    "............KKKK",
    "..KK........KWWW",
    ".KGGK.......KWEW",
    ".KGGGK......KWWO",
    "KKGGGGK.....KWWO",
    "KGGGGGGK....KGGK",
    "KGGGGGGGKKKKGGGG",
    "KGGGGGGGGGKKGGGG",
    ".KGGGGGGGGKKGGGY",
    "..KGGGGGGGKKGGGY",
    "...KGGGGGGKKGGGY",
    "....KGGGGGKKGGGg",
    ".....KKGGGGKGGGg",
    "........KGGKGGGg",
    ".........KKGGGGg",
    "..........KGGGGg",
    "..........KGGGGg",
    "..........KGGGg.",
    "..........KGGg..",
    "..........KGg...",
    ".........Kssssss",
    "........KsSSSSSS",
    "........KsSSSSSS",
    ".......KsSSSSSSS",
    ".......KsYYYYYYY",
    ".......KsSSSSSSS",
    "........KSSSSSSS",
    "........KSSSSSSS",
    ".........KSSSSSS",
    ".........KSSSSSS",
    "..........KDDDDD",
  ];

  const EAGLE_DEAD_HALF = [
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "......KK........",
    ".....KggK.......",
    "....KggggK......",
    "...KggggggK.....",
    "...KgggKKggK....",
    "..KggK...KggK...",
    "..KggK....KKK...",
    ".KggggK.........",
    ".KggggggK.......",
    "..KKggggKK......",
    "...KKKK.........",
    "....KssK...Ks...",
    "...KsSSsK.KsSK..",
    "..KsSSSSsKSSSK..",
    "..KSSSSSSSSSSK..",
    ".KsSSSSSSSSSSsK.",
    ".KSSSSSSSSSSSSK.",
    ".KSSSSSSSSSSSSK.",
    "..KSSSSSSSSSSK..",
    "..KSSSSSSSSSSK..",
    "...KSSSSSSSSK...",
    "...KSSSSSSSSK...",
    "....KSSSSSSK....",
    "....KDDDDDDK....",
    ".....KKKKKK.....",
  ];

  const EAGLE_COLORS = {
    K: "#171310",
    G: "#d8a92e",
    g: "#a06e14",
    W: "#f4f1e8",
    E: "#1a1416",
    O: "#e07a2a",
    s: "#5b4425",
    S: "#8a8f98",
    Y: "#c23a2e",
    D: "#20242c",
  };

  function eagleSprite(dead) {
    const key = `eagle2_${dead}`;
    if (cache.has(key)) return cache.get(key);

    const half = dead ? EAGLE_DEAD_HALF : EAGLE_ALIVE_HALF;
    const px = (T * 2) / 32;
    const cv = makeCanvas(T * 2, T * 2);
    const g = cv.getContext("2d");

    // 底座阴影
    g.fillStyle = "rgba(0,0,0,0.35)";
    g.fillRect(px, T * 2 - px * 1.5, T * 2 - px * 2, px);

    for (let y = 0; y < 32; y++) {
      const row = half[y] || "";
      for (let x = 0; x < 16; x++) {
        const ch = row[x];
        if (ch === ".") continue;
        const fill = EAGLE_COLORS[ch];
        if (!fill) continue;
        g.fillStyle = fill;
        g.fillRect(x * px, y * px, px, px);
        // 镜像右半
        g.fillRect((31 - x) * px, y * px, px, px);
      }
    }

    cache.set(key, cv);
    return cv;
  }

  // ---- 道具贴图（16x16 图标 + 分色圆角徽章）----
  // 主题色：边框 / 光晕 / 底座渐变
  const POWERUP_THEME = {
    star:   { accent: "#ffd23f", soft: "#ffe9a0", deep: "#8a6a12" },
    helmet: { accent: "#68d0e8", soft: "#b8eef8", deep: "#1a5a6a" },
    bomb:   { accent: "#ff7043", soft: "#ffb199", deep: "#7a2a14" },
    timer:  { accent: "#a78bfa", soft: "#d4c4ff", deep: "#3b2a6e" },
    wall:   { accent: "#94a3b8", soft: "#dbe4ee", deep: "#334155" },
    life:   { accent: "#ff5c7a", soft: "#ffb3c1", deep: "#7a1830" },
  };

  // 16x16：K 轮廓 · W 高光 · 其余为各图标主色阶（内容垂直居中）
  const POWERUP_ICONS = {
    star: [
      "................",
      ".......KK.......",
      "......KYWK......",
      "......KYYK......",
      "......KYyK......",
      "..KKKKKYGKKKKK..",
      ".KYYYYYGGGgYYYK.",
      "KYWGGGGGGGGGgYYK",
      "KYGGGgGGGgYYYYYK",
      ".KYGgKKKGgYYYK..",
      "..KGgK.KGgYYK...",
      "...KK...KKKK....",
      "................",
      "................",
      "................",
      "................",
    ],
    helmet: [
      "................",
      "......KKKK......",
      "....KKCCCCKK....",
      "...KCCWCCCCCK...",
      "..KCCWCCCCCCCCK.",
      "..KCWCCCCCCCCCK.",
      ".KCCCCCCCCCCCCK.",
      "KCCCCCCCCCCCCCCK",
      "KKKKKKKKKKKKKKKK",
      "KCCssCCCCCCssCCK",
      ".KCCCCCCCCCCCCK.",
      "..KKKKKKKKKKKK..",
      "................",
      "................",
      "................",
      "................",
    ],
    bomb: [
      "................",
      ".............YK.",
      "............KYO.",
      "...........KYOYK",
      "......KKK..KyK..",
      ".....KBBBKKKK...",
      "....KBWBBBBBK...",
      "...KBWBBBBBBBK..",
      "...KBWBBBBBBBK..",
      "...KBBBBBBBBBK..",
      "...KBBBBBBBBBK..",
      "....KBBBBBBBK...",
      ".....KKKKKKK....",
      "................",
      "................",
      "................",
    ],
    timer: [
      "................",
      "......KKKK......",
      "....KKVVVVKK....",
      "...KVWWWWWWVK...",
      "..KVWWKKWWWWVK..",
      ".KVWWVKWWWWWWVK.",
      "KVWWWWVKWWWWWWVK",
      "KVWWWWWWKWWWWWVK",
      ".KVWWWWWWWWWWVK.",
      "..KVWWKKKWWWVK..",
      "...KVWWWWWWVK...",
      "....KKVVVVKK....",
      "......KKKK......",
      "................",
      "................",
      "................",
    ],
    wall: [
      "................",
      ".KKKKKKKKKKKKKK.",
      ".KSSSKmSSSKmSSK.",
      ".KSSSKmSSSKmSSK.",
      ".KmmmmmmmmmmmmK.",
      ".KmSSSKmSSSKmSK.",
      ".KmSSSKmSSSKmSK.",
      ".KmmmmmmmmmmmmK.",
      ".KSSSKmSSSKmSSK.",
      ".KSSSKmSSSKmSSK.",
      ".KmmmmmmmmmmmmK.",
      ".KmSSSKmSSSKmSK.",
      ".KKKKKKKKKKKKKK.",
      "................",
      "................",
      "................",
    ],
    life: [
      "................",
      "...KKK....KKK...",
      "..KRRRKKKKRRRK..",
      ".KRWWRRRRRRRRRK.",
      ".KRWWRRRRRRRRRK.",
      ".KRWRRRRRRRRRRK.",
      ".KRRRRRRRRRRRRK.",
      "..KRRRRRRRRRRK..",
      "...KRRRRRRRRK...",
      "....KRRRRRRK....",
      ".....KRRRRK.....",
      "......KRRK......",
      ".......KK.......",
      "................",
      "................",
      "................",
    ],
  };

  const POWERUP_COLORS = {
    K: "#0e1014",
    W: "#ffffff",
    Y: "#ffd23f",
    y: "#c9a028",
    G: "#ffe9a8",
    g: "#d4a82a",
    R: "#ff5c7a",
    r: "#c23048",
    B: "#2a3344",
    O: "#ff9a4a",
    C: "#7ad8ea",
    c: "#3aa0b8",
    s: "#4a90a0",
    V: "#b8a0ff",
    v: "#7a62d4",
    S: "#c5d0dc",
    m: "#6b7788",
  };

  function roundRectPath(g, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    g.beginPath();
    g.moveTo(x + rr, y);
    g.arcTo(x + w, y, x + w, y + h, rr);
    g.arcTo(x + w, y + h, x, y + h, rr);
    g.arcTo(x, y + h, x, y, rr);
    g.arcTo(x, y, x + w, y, rr);
    g.closePath();
  }

  function powerupSprite(kind) {
    const key = `pu3_${kind}`;
    if (cache.has(key)) return cache.get(key);

    const theme = POWERUP_THEME[kind] || POWERUP_THEME.star;
    const size = Math.round(T * 1.65);
    const cv = makeCanvas(size, size);
    const g = cv.getContext("2d");
    const cx = size / 2, cy = size / 2;

    // 外圈柔光
    const glow = g.createRadialGradient(cx, cy, size * 0.12, cx, cy, size * 0.52);
    glow.addColorStop(0, withAlpha(theme.soft, 0.55));
    glow.addColorStop(0.55, withAlpha(theme.accent, 0.22));
    glow.addColorStop(1, withAlpha(theme.accent, 0));
    g.fillStyle = glow;
    g.fillRect(0, 0, size, size);

    // 圆角徽章底座
    const pad = size * 0.11;
    const bw = size - pad * 2;
    const br = size * 0.18;
    const body = g.createLinearGradient(pad, pad, pad, pad + bw);
    body.addColorStop(0, "#1c222c");
    body.addColorStop(0.45, "#12161c");
    body.addColorStop(1, "#0a0c10");
    roundRectPath(g, pad, pad, bw, bw, br);
    g.fillStyle = body;
    g.fill();

    // 顶部微高光
    g.save();
    roundRectPath(g, pad + 1, pad + 1, bw - 2, bw * 0.42, br - 1);
    g.clip();
    const sheen = g.createLinearGradient(pad, pad, pad, pad + bw * 0.42);
    sheen.addColorStop(0, "rgba(255,255,255,0.16)");
    sheen.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = sheen;
    g.fillRect(pad, pad, bw, bw * 0.42);
    g.restore();

    // 彩色描边 + 内环
    roundRectPath(g, pad + 0.5, pad + 0.5, bw - 1, bw - 1, br);
    g.strokeStyle = theme.accent;
    g.lineWidth = 2.4;
    g.stroke();
    roundRectPath(g, pad + 4, pad + 4, bw - 8, bw - 8, br - 3);
    g.strokeStyle = withAlpha(theme.soft, 0.35);
    g.lineWidth = 1;
    g.stroke();

    // 角点装饰（四角小点）
    g.fillStyle = withAlpha(theme.accent, 0.85);
    const dots = [
      [pad + 6, pad + 6], [pad + bw - 6, pad + 6],
      [pad + 6, pad + bw - 6], [pad + bw - 6, pad + bw - 6],
    ];
    for (const [dx, dy] of dots) {
      g.beginPath();
      g.arc(dx, dy, 1.4, 0, Math.PI * 2);
      g.fill();
    }

    // 16x16 图标
    const art = POWERUP_ICONS[kind];
    if (art) {
      const inset = 7;
      const ipx = (bw - inset * 2) / 16;
      const ox = pad + inset, oy = pad + inset;
      for (let y = 0; y < 16; y++) {
        const row = art[y] || "";
        for (let x = 0; x < 16; x++) {
          const ch = row[x];
          if (!ch || ch === ".") continue;
          const fill = POWERUP_COLORS[ch];
          if (!fill) continue;
          g.fillStyle = fill;
          g.fillRect(ox + x * ipx, oy + y * ipx, ipx + 0.3, ipx + 0.3);
        }
      }
    }

    cache.set(key, cv);
    return cv;
  }

  // ---- 子弹贴图（发光；敌弹暖红 / 我弹冷白，火力 2 级金色）----
  function bulletSprite(power, owner) {
    const key = `bullet_${owner || "p"}_${power}`;
    if (cache.has(key)) return cache.get(key);
    const s = 14;
    const cv = makeCanvas(s, s);
    const g = cv.getContext("2d");
    const enemy = owner === "enemy";
    const col = enemy ? "#ff8a5e" : power >= 2 ? "#ffd77a" : "#fff";
    const mid = enemy ? "rgba(255,110,60,0.6)" : power >= 2 ? "rgba(255,180,60,0.6)" : "rgba(200,220,255,0.5)";
    const glow = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    glow.addColorStop(0, col);
    glow.addColorStop(0.4, mid);
    glow.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = glow;
    g.fillRect(0, 0, s, s);
    g.fillStyle = col;
    g.fillRect(s / 2 - 2, s / 2 - 2, 4, 4);
    cache.set(key, cv);
    return cv;
  }

  // ---- 菜单背景：战场剪影 + 星空 ----
  let menuStars = null;
  let menuBackdrop = null;
  function drawMenuBg(t) {
    if (!ctx) return;
    const W = CFG.COLS * T, H = CFG.ROWS * T;
    // 深色渐变
    ctx.fillStyle = "#0a0c10";
    ctx.fillRect(0, 0, W, H);

    // 战场剪影
    if (!menuBackdrop) {
      menuBackdrop = makeCanvas(W, H);
      const mg = menuBackdrop.getContext("2d");
      const grid = STAGES[0];
      for (let y = 0; y < 24; y++)
        for (let x = 0; x < 24; x++) {
          const c = +grid[y][x];
          if (c === 0) continue;
          const px = (x + 1) * T, py = (y + 1) * T;
          mg.fillStyle = c === 1 ? "#16181d" : c === 2 ? "#20242b" : c === 3 ? "#101a2c" : "#121a12";
          mg.fillRect(px, py, T, T);
        }
    }
    ctx.globalAlpha = 0.5;
    ctx.drawImage(menuBackdrop, 0, 0);
    ctx.globalAlpha = 1;

    // 星空
    if (!menuStars) {
      menuStars = [];
      for (let i = 0; i < 70; i++) {
        menuStars.push({
          x: Math.random() * W, y: Math.random() * H,
          s: 1 + Math.random() * 2.2,
          v: 0.06 + Math.random() * 0.22,
          ph: Math.random() * Math.PI * 2,
        });
      }
    }
    for (const st of menuStars) {
      st.x -= st.v;
      if (st.x < -4) { st.x = W + 4; st.y = Math.random() * H; }
      const tw = 0.4 + 0.6 * Math.abs(Math.sin(t / 700 + st.ph));
      ctx.globalAlpha = tw * 0.8;
      ctx.fillStyle = st.s > 2 ? "#ffe9a8" : "#cdd6e4";
      ctx.fillRect(st.x, st.y, st.s, st.s);
    }
    ctx.globalAlpha = 1;
  }

  // ---- 主画布 API ----
  let ctx = null;

  // ---- 静态地形预渲染层 ----
  // 地形（除水面动画外）全部预渲染到一张离屏画布，
  // 每帧只 drawImage 一次；砖被打掉时局部重绘（脏格更新）
  let terrainCv = null, tctx = null, waterTiles = [];

  function paintCell(g, x, y, type) {
    g.fillStyle = "#050607";
    g.fillRect(x * T, y * T, T, T);
    if (x > 0 && y > 0 && x < CFG.COLS - 1 && y < CFG.ROWS - 1 && (x + y) % 2 === 0) {
      g.fillStyle = "#0a0c0e";
      g.fillRect(x * T, y * T, T, T);
    }
    if (type !== 0 && type !== 3 && type !== 4) g.drawImage(tileSprite(type), x * T, y * T, T, T);
  }

  function buildTerrain(map) {
    terrainCv = makeCanvas(CFG.COLS * T, CFG.ROWS * T);
    tctx = terrainCv.getContext("2d");
    tctx.imageSmoothingEnabled = false;
    waterTiles = [];
    for (let y = 0; y < CFG.ROWS; y++)
      for (let x = 0; x < CFG.COLS; x++) {
        const t = map[y] && map[y][x];
        if (t === 3) { waterTiles.push({ x, y }); paintCell(tctx, x, y, 0); continue; }
        paintCell(tctx, x, y, t);
      }
  }

  // 地图格子变化时重绘该格（砖摧毁 / 钢墙加固等）
  function updateTile(x, y, type) {
    if (!tctx) return;
    paintCell(tctx, x, y, type);
  }

  function drawTerrain(t) {
    if (!ctx || !terrainCv) return;
    ctx.drawImage(terrainCv, 0, 0);
    for (const w of waterTiles) drawTile(3, w.x, w.y, t);
  }

  function init(canvas) {
    canvas.width = CFG.COLS * T;
    canvas.height = CFG.ROWS * T;
    ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = false;
  }

  function clear() {
    if (!ctx) return;
    ctx.fillStyle = "#050607";
    ctx.fillRect(0, 0, CFG.COLS * T, CFG.ROWS * T);
  }

  function beginFrame(off) {
    if (!ctx) return;
    ctx.save();
    if (off && (off.x || off.y)) ctx.translate(off.x, off.y);
  }
  function endFrame() { if (ctx) ctx.restore(); }

  function drawTile(type, cx, cy, t) {
    if (!ctx) return;
    let variant = 0;
    if (type === 3) variant = Math.floor((t / 260 + cx * 0.7 + cy * 1.3)) % 4;
    ctx.drawImage(tileSprite(type, variant), cx * T, cy * T, T, T);
  }

  function drawTank(kind, dir, frame, cx, cy, opt) {
    if (!ctx) return;
    opt = opt || {};
    const x = cx * T, y = cy * T;

    if (kind === "boss") { drawBoss(dir, frame, cx, cy, opt); return; }

    // 玩家阵营标记（画在贴图之下）：底部阵营色光晕，一眼识别敌我
    const isPlayer = kind === "p1" || kind === "p2";
    if (isPlayer) {
      const pc = TANK_COLORS[kind];
      const gx = x + T / 2, gy = y + T - T * 0.16;
      const grad = ctx.createRadialGradient(gx, gy, 0, gx, gy, T * 0.6);
      grad.addColorStop(0, withAlpha(pc, 0.4));
      grad.addColorStop(1, withAlpha(pc, 0));
      ctx.fillStyle = grad;
      ctx.fillRect(x - T * 0.25, y + T * 0.25, T * 1.5, T * 0.85);
    }

    ctx.drawImage(tankSprite(kind, dir, frame), x, y, T, T);

    // 玩家阵营标记（画在贴图之上）：四角括号取景框，脉动呼吸
    if (isPlayer) {
      const pc = TANK_COLORS[kind];
      const pulse = 0.5 + 0.3 * Math.sin(Date.now() / 260);
      ctx.save();
      ctx.strokeStyle = withAlpha(pc, pulse);
      ctx.lineWidth = 2;
      const m = 2, L = T * 0.24;
      ctx.beginPath();
      // 左上 / 右上
      ctx.moveTo(x - m + L, y - m); ctx.lineTo(x - m, y - m); ctx.lineTo(x - m, y - m + L);
      ctx.moveTo(x + T + m - L, y - m); ctx.lineTo(x + T + m, y - m); ctx.lineTo(x + T + m, y - m + L);
      // 左下 / 右下
      ctx.moveTo(x - m + L, y + T + m); ctx.lineTo(x - m, y + T + m); ctx.lineTo(x - m, y + T + m - L);
      ctx.moveTo(x + T + m - L, y + T + m); ctx.lineTo(x + T + m, y + T + m); ctx.lineTo(x + T + m, y + T + m - L);
      ctx.stroke();
      ctx.restore();
    }

    // 火力等级 pips
    if (opt.level > 0) {
      for (let i = 0; i < opt.level; i++) {
        ctx.fillStyle = "#ffd23f";
        ctx.fillRect(x + T - 9 + (i % 2) * 5, y + 3 + Math.floor(i / 2) * 5, 3, 3);
      }
    }

    // 受击白闪
    if (opt.flash) {
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = "#fff";
      ctx.fillRect(x, y, T, T);
      ctx.globalAlpha = 1;
    }

    // 冻结蓝调
    if (opt.freeze) {
      ctx.globalAlpha = 0.4;
      ctx.fillStyle = "#7ab8e8";
      ctx.fillRect(x, y, T, T);
      ctx.globalAlpha = 1;
    }

    // 携带道具的敌人：脉动描边
    if (opt.carrier) {
      const pulse = 0.5 + 0.5 * Math.sin(Date.now() / 110);
      ctx.globalAlpha = 0.35 + 0.45 * pulse;
      ctx.strokeStyle = "#ffd23f";
      ctx.lineWidth = 2;
      ctx.strokeRect(x - 1, y - 1, T + 2, T + 2);
      ctx.globalAlpha = 1;
    }

    // 护盾
    if (opt.shield) {
      const pulse = 0.55 + 0.35 * Math.sin(Date.now() / 60);
      ctx.save();
      ctx.globalAlpha = pulse;
      ctx.strokeStyle = "#9fdcff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x + T / 2, y + T / 2, T * 0.64, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = pulse * 0.5;
      ctx.setLineDash([5, 7]);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x + T / 2, y + T / 2, T * 0.74, Date.now() / 300, Date.now() / 300 + Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 出生星光
    if (opt.spawn) {
      ctx.save();
      ctx.translate(x + T / 2, y + T / 2);
      ctx.rotate(Date.now() / 130);
      const s = T * 0.6 * (0.65 + 0.35 * Math.sin(Date.now() / 70));
      ctx.fillStyle = "#fff";
      ctx.fillRect(-s / 2, -1.5, s, 3);
      ctx.fillRect(-1.5, -s / 2, 3, s);
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = "#9fdcff";
      ctx.fillRect(-s / 3, -s / 3, s / 1.5, s / 1.5);
      ctx.restore();
    }
  }

  // ---- Boss（2x2，程序化绘制，三种类型各有配色与炮组）----
  // kind 0 冲撞型（暗红重甲双粗炮）· 1 召唤型（军绿要塞单炮+信标）· 2 弹幕型（暗紫四细炮）
  const BOSS_SKINS = [
    { hull: "#6b2a32", hull2: "#a04048", rivet: "#d8a8a8", core: "#ffd23f", rage: "#ff6050" },
    { hull: "#27422c", hull2: "#48704e", rivet: "#a8d8b0", core: "#8aff9a", rage: "#ff7d4a" },
    { hull: "#3a2a5b", hull2: "#5f4a90", rivet: "#d0b8f0", core: "#c09fff", rage: "#ff50d0" },
  ];

  function drawBoss(dir, frame, cx, cy, opt) {
    const S = T * 2;
    const x = cx * T, y = cy * T;
    const hpFrac = opt.hpFrac === undefined ? 1 : opt.hpFrac;
    const enraged = hpFrac <= 0.5;
    const skin = BOSS_SKINS[opt.kind || 0] || BOSS_SKINS[0];

    ctx.save();

    // 冲撞预警：沿冲锋路线闪烁的红色光带（冲撞型 Boss 蓄力时）
    if (opt.tele) {
      const d = DIRS[opt.teleDir] || DIRS8[opt.teleDir];
      const blink = 0.1 + 0.13 * (0.5 + 0.5 * Math.sin(Date.now() / 55));
      ctx.fillStyle = `rgba(255,60,50,${blink})`;
      if (d.y < 0) ctx.fillRect(x, 0, S, y);
      else if (d.y > 0) ctx.fillRect(x, y + S, S, CFG.ROWS * T - y - S);
      else if (d.x > 0) ctx.fillRect(x + S, y, CFG.COLS * T - x - S, S);
      else if (d.x < 0) ctx.fillRect(0, y, x, S);
    }

    // 阴影
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fillRect(x + 4, y + 6, S - 8, S - 10);

    // 履带（两侧）
    const tp = T * 0.36;
    ctx.fillStyle = "#3a3038";
    if (dir === 0 || dir === 2) {
      ctx.fillRect(x, y, tp, S);
      ctx.fillRect(x + S - tp, y, tp, S);
    } else {
      ctx.fillRect(x, y, S, tp);
      ctx.fillRect(x, y + S - tp, S, tp);
    }
    // 履带条纹
    ctx.fillStyle = "rgba(0,0,0,0.5)";
    const stripes = frame % 2 === 0 ? 0 : T / 3;
    if (dir === 0 || dir === 2) {
      for (let i = 0; i < 6; i++) {
        const off = (i * (T / 3) + stripes) % S;
        ctx.fillRect(x + 2, y + off, tp - 4, T / 7);
        ctx.fillRect(x + S - tp + 2, y + off, tp - 4, T / 7);
      }
    } else {
      for (let i = 0; i < 6; i++) {
        const off = (i * (T / 3) + stripes) % S;
        ctx.fillRect(x + off, y + 2, T / 7, tp - 4);
        ctx.fillRect(x + off, y + S - tp + 2, T / 7, tp - 4);
      }
    }

    // 主装甲体
    const bx = x + tp + 2, bw = S - tp * 2 - 4;
    const by = y + tp + 2, bh = S - tp * 2 - 4;
    ctx.fillStyle = skin.hull;
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = skin.hull2;
    ctx.fillRect(bx + 4, by + 4, bw - 8, bh - 8);
    ctx.fillStyle = "rgba(255,255,255,0.14)";
    ctx.fillRect(bx + 4, by + 4, bw - 8, 6);
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.fillRect(bx + 4, by + bh - 10, bw - 8, 6);

    // 装甲板铆钉
    ctx.fillStyle = skin.rivet;
    for (let i = 0; i < 3; i++) {
      ctx.fillRect(bx + 8 + i * (bw - 20) / 2, by + 8, 4, 4);
      ctx.fillRect(bx + 8 + i * (bw - 20) / 2, by + bh - 12, 4, 4);
    }

    // 核心（血量脉动灯）
    const coreX = x + S / 2, coreY = y + S / 2;
    const pulse = 0.5 + 0.5 * Math.sin(Date.now() / (enraged ? 90 : 220));
    const coreR = T * (0.24 + 0.06 * pulse);
    const coreGrad = ctx.createRadialGradient(coreX, coreY, 0, coreX, coreY, coreR * 2.2);
    const c1 = enraged ? skin.rage : skin.core;
    coreGrad.addColorStop(0, c1);
    coreGrad.addColorStop(0.35, c1);
    coreGrad.addColorStop(1, "rgba(255,80,50,0)");
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(coreX, coreY, coreR * 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // 召唤型：核心外的信标环（脉动扩散）
    if ((opt.kind || 0) === 1) {
      const rp = (Date.now() % 900) / 900;
      ctx.globalAlpha = 0.55 * (1 - rp);
      ctx.strokeStyle = skin.core;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(coreX, coreY, T * (0.4 + rp * 0.5), 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // 炮组：冲撞型双粗炮 · 召唤型单中央炮 · 弹幕型四细炮
    ctx.fillStyle = "#e8e8e8";
    const cl = T * 1.15;
    let cw, centers;
    if ((opt.kind || 0) === 1) { cw = T * 0.26; centers = [0]; }
    else if ((opt.kind || 0) === 2) { cw = T * 0.14; centers = [-T * 0.45, -T * 0.16, T * 0.16, T * 0.45]; }
    else { cw = T * 0.3; centers = [-T * 0.34, T * 0.34]; }
    for (const cc of centers) {
      if (dir === 0) ctx.fillRect(x + S / 2 + cc - cw / 2, y - cl + tp, cw, cl);
      else if (dir === 2) ctx.fillRect(x + S / 2 + cc - cw / 2, y + S - tp - cl + 2, cw, cl);
      else if (dir === 1) ctx.fillRect(x + S - tp - cl + 2, y + S / 2 + cc - cw / 2, cl, cw);
      else ctx.fillRect(x + tp - 2, y + S / 2 + cc - cw / 2, cl, cw);
    }

    // 受击白闪
    if (opt.flash) {
      ctx.globalAlpha = 0.6;
      ctx.fillStyle = "#fff";
      ctx.fillRect(x, y, S, S);
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    // 头顶血条
    if (opt.hpFrac !== undefined) {
      const bw2 = T * 1.7, bx2 = x + S / 2 - bw2 / 2, by2 = y - T * 0.38;
      ctx.fillStyle = "rgba(0,0,0,0.7)";
      ctx.fillRect(bx2 - 2, by2 - 2, bw2 + 4, 10);
      ctx.fillStyle = "#33161a";
      ctx.fillRect(bx2, by2, bw2, 6);
      const grad = ctx.createLinearGradient(bx2, 0, bx2 + bw2, 0);
      grad.addColorStop(0, "#ff5252");
      grad.addColorStop(1, "#ffb040");
      ctx.fillStyle = grad;
      ctx.fillRect(bx2, by2, bw2 * Math.max(0, hpFrac), 6);
    }
  }

  function drawBullet(b) {
    if (!ctx) return;
    const sp = bulletSprite(b.power, b.owner);
    // 拖尾
    if (b.trail && b.trail.length > 1) {
      const d = DIRS8[b.dir] || DIRS[b.dir];
      ctx.globalAlpha = 0.35;
      ctx.strokeStyle = b.owner === "enemy" ? "#ff9a70" : b.power >= 2 ? "#ffd77a" : "#cfe0ff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(b.trail[Math.min(3, b.trail.length - 1)].x * T, b.trail[Math.min(3, b.trail.length - 1)].y * T);
      ctx.lineTo(b.x * T, b.y * T);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.drawImage(sp, b.x * T - 7, b.y * T - 7, 14, 14);
  }

  function drawGrass(tiles) {
    if (!ctx) return;
    for (const t of tiles) ctx.drawImage(tileSprite(4), t.x * T, t.y * T, T, T);
  }

  function drawEagle(cx, cy, dead) {
    if (!ctx) return;
    const sp = eagleSprite(dead);
    if (!dead) {
      ctx.save();
      ctx.globalAlpha = 0.25 + 0.12 * Math.sin(Date.now() / 500);
      ctx.drawImage(sp, cx * T - 4, cy * T - 4, T * 2 + 8, T * 2 + 8);
      ctx.restore();
    }
    ctx.drawImage(sp, cx * T, cy * T, T * 2, T * 2);
  }

  function drawPowerup(kind, cx, cy) {
    if (!ctx) return;
    const theme = POWERUP_THEME[kind] || POWERUP_THEME.star;
    const size = T * 1.65;
    const t = Date.now();
    // 柔脉冲（不再整格闪灭，避免难认）
    const pulse = 0.92 + Math.sin(t / 280) * 0.08;
    const bob = Math.sin(t / 340) * 2.4;
    const px = cx * T + T * 0.5;
    const py = cy * T + T * 0.5 + bob;

    ctx.save();
    // 脚下椭圆阴影
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.beginPath();
    ctx.ellipse(px, py + size * 0.38, size * 0.28, size * 0.08, 0, 0, Math.PI * 2);
    ctx.fill();

    // 旋转扫光
    const ang = t / 520;
    const r = size * 0.38;
    const hx = px + Math.cos(ang) * r;
    const hy = py + Math.sin(ang) * r;
    const grad = ctx.createRadialGradient(hx, hy, 0, hx, hy, size * 0.32);
    grad.addColorStop(0, withAlpha(theme.soft, 0.75));
    grad.addColorStop(1, withAlpha(theme.accent, 0));
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(hx, hy, size * 0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // 徽章本体（轻微呼吸缩放）
    const drawSize = size * pulse;
    ctx.drawImage(
      powerupSprite(kind),
      px - drawSize / 2,
      py - drawSize / 2,
      drawSize,
      drawSize
    );
    ctx.restore();
  }

  return {
    init, clear, beginFrame, endFrame,
    buildTerrain, updateTile, drawTerrain,
    drawTile, drawTank, drawBullet, drawGrass, drawEagle, drawPowerup, drawMenuBg,
    T,
    get ctx() { return ctx; },
  };
})();
