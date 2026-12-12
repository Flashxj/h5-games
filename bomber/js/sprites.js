'use strict';

/* ================= SVG 精灵（玩家 / 敌人 / 道具 / 炸弹 矢量重绘） =================
   精灵在运行时以内联 SVG 字符串生成，经 data URI 装入 Image 后 drawImage。
   零外部资源；环境不支持 Image（如无头测试）时 get() 一律返回 null，
   game.js 会自动回退到原有 Canvas 绘制路径。 */

const Sprites = (() => {
  const T = 40;
  const supported = typeof Image === 'function';
  const images = new Map();

  /* ---------- SVG 基础件 ---------- */
  const doc = body =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${T}" height="${T}" viewBox="0 0 ${T} ${T}">${body}</svg>`;

  const shadow = (rx, ry, cy, o) =>
    `<ellipse cx="20" cy="${cy}" rx="${rx}" ry="${ry}" fill="rgba(0,0,0,${o})"/>`;

  const grad = (id, stops) =>
    `<radialGradient id="${id}" cx="0.38" cy="0.3" r="0.9">` +
    stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('') +
    `</radialGradient>`;

  const foot = (x, y, rx, ry, fill) =>
    `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}"/>`;

  /* 双脚交替迈步（frame 0/1） */
  const feetPair = (frame, fill, lift) => (frame
    ? foot(14.3, 30.6, 4.2, 3.1, fill) + foot(26.1, 30.6 - lift, 4.2, 3.1, fill)
    : foot(13.9, 30.6 - lift, 4.2, 3.1, fill) + foot(25.7, 30.6, 4.2, 3.1, fill));

  const eyeWhite = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/>`;

  /* 四角星光点缀 */
  const star = (x, y, r, fill) =>
    `<path d="M${x} ${y - r} Q${x + r * 0.25} ${y - r * 0.25} ${x + r} ${y}` +
    ` Q${x + r * 0.25} ${y + r * 0.25} ${x} ${y + r}` +
    ` Q${x - r * 0.25} ${y + r * 0.25} ${x - r} ${y}` +
    ` Q${x - r * 0.25} ${y - r * 0.25} ${x} ${y - r} Z" fill="${fill}"/>`;

  /* 绕一圈的尖刺王冠路径（Pontan 用） */
  function spikeCrown(cx, cy, r, tipR, angles) {
    let d = '';
    for (let i = 0; i < angles.length; i++) {
      const a = angles[i] * Math.PI / 180;
      const p = (ang, rad) => [
        (cx + rad * Math.cos(ang)).toFixed(1),
        (cy + rad * Math.sin(ang)).toFixed(1),
      ];
      const [x1, y1] = p(a - 0.17, r);
      const [xt, yt] = p(a, tipR);
      const [x2, y2] = p(a + 0.17, r);
      d += `${i ? 'L' : 'M'}${x1} ${y1} L${xt} ${yt} L${x2} ${y2} `;
    }
    return d + 'Z';
  }

  /* ---------- 玩家：4 方向 × 2 步态帧，帽色随 P1/P2 与遥控形态变化 ---------- */
  function playerMarkup(hat, dark, dir, frame) {
    const glove = '#f3f6fc';
    const edge = '#c2cde3';
    const parts = [];
    parts.push(shadow(10, 3.3, 34, 0.28));
    parts.push(feetPair(frame, '#39405a', 2));
    // 身体
    parts.push(`<path d="M12.8 21.5 Q12.8 29.2 20 29.2 Q27.2 29.2 27.2 21.5 Z" fill="${glove}" stroke="${edge}" stroke-width="0.7"/>`);
    // 手套（与脚步反向摆动）
    const gl = frame ? 25.8 : 23.2;
    const gr = frame ? 23.2 : 25.8;
    parts.push(`<circle cx="10.7" cy="${gl}" r="3.1" fill="${glove}" stroke="${edge}" stroke-width="0.7"/>`);
    parts.push(`<circle cx="29.3" cy="${gr}" r="3.1" fill="${glove}" stroke="${edge}" stroke-width="0.7"/>`);
    // 头 + 头盔
    parts.push(`<circle cx="20" cy="15" r="11" fill="#f8faff"/>`);
    parts.push(`<path d="M9 15 A11 11 0 0 1 31 15 Z" fill="${hat}"/>`);
    parts.push(`<ellipse cx="15.6" cy="9.6" rx="4.6" ry="2" fill="rgba(255,255,255,0.35)"/>`);
    parts.push(`<rect x="7.2" y="13.1" width="25.6" height="3.7" rx="1.85" fill="${hat}"/>`);
    parts.push(`<rect x="7.2" y="15.9" width="25.6" height="1.1" rx="0.55" fill="${dark}"/>`);
    // 天线
    parts.push(`<rect x="19.35" y="3.3" width="1.3" height="2.4" rx="0.65" fill="${dark}"/>`);
    parts.push(`<circle cx="20" cy="2.6" r="1.7" fill="#ff5a7a"/>`);
    parts.push(`<circle cx="19.45" cy="2.1" r="0.55" fill="rgba(255,255,255,0.75)"/>`);
    // 脸
    const eye = (x, y) =>
      `<circle cx="${x}" cy="${y}" r="2.2" fill="#23283c"/>` +
      `<circle cx="${x - 0.6}" cy="${y - 0.6}" r="0.7" fill="#fff"/>`;
    if (dir === 1) {          // 正面
      parts.push(eye(15.3, 18.8) + eye(24.7, 18.8));
      parts.push(`<path d="M17.6 22.6 Q20 24.3 22.4 22.6" fill="none" stroke="#23283c" stroke-width="1.1" stroke-linecap="round"/>`);
      parts.push(`<circle cx="12.7" cy="21.2" r="1.7" fill="rgba(255,105,115,0.4)"/>`);
      parts.push(`<circle cx="27.3" cy="21.2" r="1.7" fill="rgba(255,105,115,0.4)"/>`);
    } else if (dir === 3) {   // 背面
      parts.push(`<rect x="19.2" y="5.2" width="1.6" height="7.4" rx="0.8" fill="${dark}" opacity="0.45"/>`);
    } else {                  // 左右侧面
      const s = dir === 0 ? 1 : -1;
      parts.push(eye(20 + s * 2.2 - 4, 18.8) + eye(20 + s * 2.2 + 4, 18.8));
      const mx = 20 + s * 2.5;
      parts.push(`<path d="M${mx - 2.4} 22.6 Q${mx} 24.3 ${mx + 2.4} 22.6" fill="none" stroke="#23283c" stroke-width="1.1" stroke-linecap="round"/>`);
      parts.push(`<circle cx="${s > 0 ? 12.9 : 27.1}" cy="21.2" r="1.7" fill="rgba(255,105,115,0.4)"/>`);
    }
    return parts.join('');
  }

  /* ---------- 敌人（每种 2 帧；ballom/onil/minvo 的瞳孔由 Canvas 动态追踪绘制） ---------- */
  function ballomMarkup(frame) {
    const sway = frame ? 1.2 : -1.2;   // 圆滚滚地左右晃
    const parts = [];
    parts.push(shadow(10, 3, 33.5, 0.25));
    parts.push(feetPair(frame, '#8f2222', 2));
    parts.push(`<g transform="translate(${sway},0)">`);
    parts.push(`<defs>${grad('bg', [[0, '#ff8577'], [0.55, '#e84545'], [1, '#c72f2f']])}</defs>`);
    parts.push(`<line x1="20" y1="5.4" x2="20" y2="2.9" stroke="#8f2222" stroke-width="1.8" stroke-linecap="round"/>`);
    parts.push(`<circle cx="20" cy="2.2" r="2.2" fill="#ffd23f"/>`);
    parts.push(`<circle cx="19.4" cy="1.7" r="0.6" fill="rgba(255,255,255,0.8)"/>`);
    parts.push(`<circle cx="20" cy="16.5" r="11.5" fill="url(#bg)"/>`);
    parts.push(eyeWhite(15.2, 15.8, 3.3) + eyeWhite(24.8, 15.8, 3.3));
    parts.push(`<path d="M11.9 15.8 A3.3 3.3 0 0 1 18.5 15.8 Z" fill="#d63a3a"/>`);
    parts.push(`<path d="M21.5 15.8 A3.3 3.3 0 0 1 28.1 15.8 Z" fill="#d63a3a"/>`);
    parts.push(`<path d="M17.6 22.2 Q20 24 22.4 22.2" fill="none" stroke="#7c1f1f" stroke-width="1.3" stroke-linecap="round"/>`);
    parts.push('</g>');
    return parts.join('');
  }

  function onilMarkup(frame) {
    const parts = [];
    parts.push(shadow(10, 3, 33.5, 0.25));
    parts.push(feetPair(frame, '#1d5a9a', 2));
    parts.push(`<defs>${grad('bg', [[0, '#6fb5ff'], [0.55, '#3a9bff'], [1, '#1d6dc0']])}</defs>`);
    // 冠鳍
    parts.push(`<path d="M20 3.4 L24.2 8.6 L15.8 8.6 Z" fill="#1d5a9a"/>`);
    parts.push(`<circle cx="20" cy="16.5" r="11.5" fill="url(#bg)"/>`);
    parts.push(`<ellipse cx="20" cy="20.8" rx="6.2" ry="4.4" fill="#d9ecff" opacity="0.85"/>`);
    // 怒眉
    parts.push(`<line x1="12.6" y1="11.8" x2="17.4" y2="13.9" stroke="#0f2f57" stroke-width="2.2" stroke-linecap="round"/>`);
    parts.push(`<line x1="27.4" y1="11.8" x2="22.6" y2="13.9" stroke="#0f2f57" stroke-width="2.2" stroke-linecap="round"/>`);
    parts.push(eyeWhite(15.2, 16.2, 3.4) + eyeWhite(24.8, 16.2, 3.4));
    parts.push(`<path d="M16.8 22.9 Q20 21.6 23.2 22.9" fill="none" stroke="#0f2f57" stroke-width="1.4" stroke-linecap="round"/>`);
    return parts.join('');
  }

  function minvoMarkup(frame) {
    const wy = frame ? 3.2 : -0.8;   // 翅膀上下扑动
    const parts = [];
    parts.push(shadow(10.5, 3, 33.5, 0.25));
    parts.push(`<path d="M11 14.5 Q4.6 ${11 + wy} 6.2 ${16.5 + wy} Q9 15.6 12 15.4 Z" fill="#ffc98a" stroke="#c97f1e" stroke-width="0.7"/>`);
    parts.push(`<path d="M29 14.5 Q35.4 ${11 + wy} 33.8 ${16.5 + wy} Q31 15.6 28 15.4 Z" fill="#ffc98a" stroke="#c97f1e" stroke-width="0.7"/>`);
    parts.push(feetPair(frame, '#a85f12', 2.4));
    parts.push(`<defs>${grad('bg', [[0, '#ffbb6b'], [0.55, '#ff9a2e'], [1, '#e07c14']])}</defs>`);
    parts.push(`<ellipse cx="20" cy="16.5" rx="12" ry="10.8" fill="url(#bg)"/>`);
    parts.push(`<line x1="12.9" y1="12.4" x2="17.7" y2="14.5" stroke="#7c4a0e" stroke-width="2.4" stroke-linecap="round"/>`);
    parts.push(`<line x1="27.1" y1="12.4" x2="22.3" y2="14.5" stroke="#7c4a0e" stroke-width="2.4" stroke-linecap="round"/>`);
    parts.push(eyeWhite(15, 16.4, 3.5) + eyeWhite(25, 16.4, 3.5));
    parts.push(`<ellipse cx="20" cy="22.7" rx="3.4" ry="2.3" fill="#6b3010"/>`);
    parts.push(`<rect x="18.2" y="21.5" width="3.6" height="1.5" rx="0.7" fill="#fff"/>`);
    return parts.join('');
  }

  function ovapiMarkup(frame) {
    const yo = frame ? -1.6 : 0;      // 悬浮起伏
    const amp = frame ? 27.4 : 28.8;  // 裙摆波幅
    const parts = [];
    parts.push(shadow(8, 2.6, 33, 0.2));
    parts.push(`<g transform="translate(0,${yo})">`);
    parts.push(`<defs>${grad('bg', [[0, '#d38bf7'], [0.55, '#b44cf0'], [1, '#8a2fc4']])}</defs>`);
    parts.push(`<path d="M9 16 A11 11 0 0 1 31 16 L31 23` +
      ` Q28.6 ${amp} 26.2 23 Q23.8 ${amp} 21.4 23 Q19 ${amp} 16.6 23 Q14.2 ${amp} 11.8 23 Q9.4 ${amp} 9 23 Z" fill="url(#bg)" opacity="0.93"/>`);
    parts.push(eyeWhite(15.2, 16.2, 3.2) + eyeWhite(24.8, 16.2, 3.2));
    parts.push(`<circle cx="15.2" cy="16.2" r="1.6" fill="#2a0d42"/>`);
    parts.push(`<circle cx="24.8" cy="16.2" r="1.6" fill="#2a0d42"/>`);
    parts.push(`<path d="M16.6 22.2 Q18.3 23.7 20 22.2 Q21.7 20.7 23.4 22.2" fill="none" stroke="#5a1b85" stroke-width="1.3" stroke-linecap="round"/>`);
    parts.push('</g>');
    return parts.join('');
  }

  function pontanMarkup(frame) {
    const parts = [];
    parts.push(shadow(10, 3, 33.5, 0.25));
    parts.push(`<path d="${spikeCrown(20, 15, 11, 14.6, [195, 225, 255, 285, 315, 345])}" fill="#d9b62a"/>`);
    parts.push(feetPair(frame, '#c9a012', 2.6));
    parts.push(`<defs>${grad('bg', [[0, '#fff3a8'], [0.55, '#ffe873'], [1, '#e8c822']])}</defs>`);
    parts.push(`<circle cx="20" cy="15" r="11" fill="url(#bg)"/>`);
    parts.push(`<line x1="12.2" y1="10.8" x2="17.8" y2="13.2" stroke="#6b4a08" stroke-width="2.5" stroke-linecap="round"/>`);
    parts.push(`<line x1="27.8" y1="10.8" x2="22.2" y2="13.2" stroke="#6b4a08" stroke-width="2.5" stroke-linecap="round"/>`);
    parts.push(eyeWhite(15.2, 15.4, 3.3) + eyeWhite(24.8, 15.4, 3.3));
    parts.push(`<circle cx="15.5" cy="15.8" r="1.8" fill="#c72f2f"/>`);
    parts.push(`<circle cx="24.5" cy="15.8" r="1.8" fill="#c72f2f"/>`);
    parts.push(`<path d="M14.2 20.6 Q20 26.4 25.8 20.6 Z" fill="#7a4a0a"/>`);
    parts.push(`<path d="M16.2 21.6 L17.8 23.8 L19.4 21.6 Z" fill="#fff"/>`);
    parts.push(`<path d="M20.6 21.6 L22.2 23.8 L23.8 21.6 Z" fill="#fff"/>`);
    return parts.join('');
  }

  const ENEMY_MARKUP = {
    ballom: ballomMarkup,
    onil: onilMarkup,
    minvo: minvoMarkup,
    ovapi: ovapiMarkup,
    pontan: pontanMarkup,
  };

  /* 敌人瞳孔元数据（相对精灵中心的偏移；sway 为身体摆幅补偿） */
  const EYES = {
    ballom: { dx: 4.8, dy: -4.2, r: 1.6, sway: 1.2 },
    onil:   { dx: 4.8, dy: -3.8, r: 1.7, sway: 0 },
    minvo:  { dx: 5.0, dy: -3.6, r: 1.7, sway: 0 },
  };
  function eyes(kind, frame) {
    const c = EYES[kind];
    if (!c) return null;
    const sw = frame ? c.sway : -c.sway;
    return { lx: -c.dx + sw, rx: c.dx + sw, dy: c.dy, r: c.r };
  }

  /* ---------- 奖励道具（通用底板 + 各自图标） ---------- */
  function tile() {
    return `<defs><linearGradient id="tg" x1="0" y1="0" x2="0" y2="1">` +
      `<stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#d9e0ec"/></linearGradient></defs>` +
      `<rect x="5.5" y="7.8" width="29.5" height="29" rx="7" fill="rgba(0,0,0,0.18)"/>` +
      `<rect x="5" y="5" width="29.5" height="29" rx="7" fill="url(#tg)" stroke="#9aa7c7" stroke-width="1.2"/>` +
      `<rect x="7.8" y="7.2" width="24" height="8.5" rx="4.2" fill="rgba(255,255,255,0.55)"/>`;
  }

  const PW_ICONS = {
    B: `<defs>${grad('bo', [[0, '#4a4a58'], [0.6, '#2b2b33'], [1, '#15151b']])}</defs>` +
       `<circle cx="20" cy="21.5" r="8.2" fill="url(#bo)"/>` +
       `<circle cx="17.2" cy="18.8" r="2.5" fill="rgba(255,255,255,0.45)"/>` +
       `<path d="M20 13.6 Q20.5 10.5 23.5 9.8" fill="none" stroke="#7a5230" stroke-width="2" stroke-linecap="round"/>` +
       star(23.8, 9.3, 3, '#ffb02e'),
    F: `<path d="M20 8.5 Q27.5 14 27 20 Q26.5 26.5 20 29.5 Q13.5 26.5 13 20 Q12.5 14 20 8.5 Z" fill="#ff7b1c"/>` +
       `<path d="M20 14 Q24 17 23.6 21.3 Q23.2 25.4 20 27.2 Q16.8 25.4 16.4 21.3 Q16 17 20 14 Z" fill="#ffd23f"/>` +
       `<circle cx="20" cy="21.8" r="2.4" fill="#fff7d6"/>`,
    S: `<path d="M22.5 8 L12.5 21.5 L18.5 21.5 L16.5 32 L27.5 17.5 L21.5 17.5 L24.5 8 Z" fill="#ffd23f" stroke="#a8812a" stroke-width="1" stroke-linejoin="round"/>`,
    R: `<rect x="13.5" y="14.5" width="13" height="12" rx="2.5" fill="#2f6bff" stroke="#1a3a8f" stroke-width="1"/>` +
       `<circle cx="20" cy="20.5" r="3.2" fill="#ff5a5a" stroke="#b73a3a" stroke-width="0.8"/>` +
       `<circle cx="19" cy="19.5" r="0.9" fill="rgba(255,255,255,0.7)"/>` +
       `<line x1="24.5" y1="14.5" x2="27" y2="9.5" stroke="#1a3a8f" stroke-width="1.6" stroke-linecap="round"/>` +
       `<circle cx="27.3" cy="9" r="2" fill="#ff5a5a"/>` +
       `<line x1="15.5" y1="23.8" x2="24.5" y2="23.8" stroke="#9fc0ff" stroke-width="1" opacity="0.8"/>`,
    W: `<path d="M14.5 10.5 L14.5 19.5 L21.5 19.5 Q25.2 20.4 25.6 23 Q26 25 24 25 L16.5 25 Q14.5 25 14.5 23 Z" fill="#5a7a9a" stroke="#34495e" stroke-width="1"/>` +
       `<rect x="13.6" y="9" width="9.3" height="3" rx="1.2" fill="#c5d4e8"/>` +
       `<rect x="14" y="23.4" width="12" height="2.4" rx="1.2" fill="#2f3a52"/>` +
       `<path d="M22 13 Q26 10 28.6 11.8 Q25.6 13 23.2 14 Z" fill="#ffffff" opacity="0.85"/>`,
    P: `<defs>${grad('pb', [[0, '#4a4a58'], [0.6, '#2b2b33'], [1, '#15151b']])}</defs>` +
       `<circle cx="20" cy="21" r="7" fill="url(#pb)"/>` +
       `<circle cx="17.6" cy="18.6" r="2" fill="rgba(255,255,255,0.45)"/>` +
       `<circle cx="20" cy="21" r="10.2" fill="none" stroke="#7ee0ff" stroke-width="2.2" stroke-dasharray="5 4"/>`,
    V: `<path d="M20 8.5 L29 11.8 L29 19.5 Q29 26.5 20 30.5 Q11 26.5 11 19.5 L11 11.8 Z" fill="#eef2fb" stroke="#9aa7c7" stroke-width="1.2"/>` +
       `<path d="M20 13 Q24 16 23.6 19.5 Q23.2 22.8 20 24.5 Q16.8 22.8 16.4 19.5 Q16 16 20 13 Z" fill="#ff6b3d"/>` +
       `<circle cx="20" cy="20" r="1.7" fill="#ffd9a8"/>`,
    C: `<circle cx="13.5" cy="11.8" r="2.4" fill="#a8812a"/>` +
       `<circle cx="26.5" cy="11.8" r="2.4" fill="#a8812a"/>` +
       `<circle cx="20" cy="20.5" r="9.3" fill="#ffe873" stroke="#a8812a" stroke-width="2"/>` +
       `<line x1="20" y1="12.4" x2="20" y2="14.2" stroke="#5a4610" stroke-width="1.6"/>` +
       `<line x1="20" y1="26.8" x2="20" y2="28.6" stroke="#5a4610" stroke-width="1.6"/>` +
       `<line x1="12.4" y1="20.5" x2="14.2" y2="20.5" stroke="#5a4610" stroke-width="1.6"/>` +
       `<line x1="25.8" y1="20.5" x2="27.6" y2="20.5" stroke="#5a4610" stroke-width="1.6"/>` +
       `<line x1="20" y1="20.5" x2="20" y2="14.8" stroke="#5a4610" stroke-width="2" stroke-linecap="round"/>` +
       `<line x1="20" y1="20.5" x2="24.8" y2="22.6" stroke="#5a4610" stroke-width="2" stroke-linecap="round"/>` +
       `<circle cx="20" cy="20.5" r="1.4" fill="#5a4610"/>`,
    L: `<path d="M20 29.5 Q9.5 22 9.5 15.8 Q9.5 10.8 14.2 10.8 Q17.6 10.8 20 14.4 Q22.4 10.8 25.8 10.8 Q30.5 10.8 30.5 15.8 Q30.5 22 20 29.5 Z" fill="#ff5a7a" stroke="#c73a56" stroke-width="1"/>` +
       `<ellipse cx="15" cy="14.6" rx="2.2" ry="1.4" fill="rgba(255,255,255,0.65)" transform="rotate(-25 15 14.6)"/>`,
  };

  /* ---------- 炸弹 ---------- */
  function bombMarkup(remote) {
    const parts = [];
    parts.push(shadow(10, 3.2, 34, 0.3));
    parts.push(`<defs>${grad('bg', remote
      ? [[0, '#3f6fe0'], [0.55, '#1a3a8f'], [1, '#12295f']]
      : [[0, '#4a4a58'], [0.55, '#2b2b33'], [1, '#15151b']])}</defs>`);
    // 引信座
    parts.push(`<rect x="17.4" y="7.8" width="5.2" height="3.6" rx="1.4" fill="${remote ? '#31549c' : '#3f3f4d'}"/>`);
    if (remote) {
      parts.push(`<line x1="20" y1="8" x2="20" y2="4.4" stroke="#cfd8ff" stroke-width="1.5" stroke-linecap="round"/>`);
      parts.push(`<circle cx="20" cy="3.4" r="2.4" fill="#ff5a5a"/>`);
      parts.push(`<circle cx="19.3" cy="2.7" r="0.7" fill="rgba(255,255,255,0.7)"/>`);
    } else {
      parts.push(`<path d="M20 7.8 Q20.6 4.8 24 4" fill="none" stroke="#7a5230" stroke-width="2.3" stroke-linecap="round"/>`);
    }
    parts.push(`<circle cx="20" cy="21" r="12.6" fill="url(#bg)"/>`);
    parts.push(`<ellipse cx="15.4" cy="16" rx="4.4" ry="3.1" fill="rgba(255,255,255,0.35)" transform="rotate(-28 15.4 16)"/>`);
    if (remote) {
      parts.push(`<rect x="14" y="24" width="12" height="5" rx="2.2" fill="#12295f"/>`);
      parts.push(`<rect x="15.6" y="25.4" width="8.8" height="2.2" rx="1.1" fill="#7ee0ff"/>`);
    }
    return parts.join('');
  }

  /* ---------- 装载 ---------- */
  function put(name, body) {
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(doc(body));
    images.set(name, img);
  }

  function preload() {
    if (!supported) return;
    // 玩家：id × 普通/遥控 × 4 方向 × 2 帧
    for (let id = 0; id < 2; id++) {
      const styles = [
        [PLAYER_HAT[id], PLAYER_HAT_DARK[id]],
        [PLAYER_HAT_REMOTE[id], PLAYER_HAT_REMOTE_DARK[id]],
      ];
      styles.forEach((s, r) => {
        for (let dir = 0; dir < 4; dir++)
          for (let fr = 0; fr < 2; fr++)
            put(`player-${id}${r ? '-r' : ''}-${dir}-${fr}`, playerMarkup(s[0], s[1], dir, fr));
      });
    }
    // 敌人：每种 2 帧
    for (const kind of Object.keys(ENEMY_MARKUP))
      for (let fr = 0; fr < 2; fr++)
        put(`enemy-${kind}-${fr}`, ENEMY_MARKUP[kind](fr));
    // 道具
    for (const t of Object.keys(PW_ICONS))
      put(`pw-${t}`, tile() + PW_ICONS[t]);
    // 炸弹
    put('bomb', bombMarkup(false));
    put('bomb-r', bombMarkup(true));
  }
  preload();

  return {
    get supported() { return supported; },
    get(name) {
      const i = images.get(name);
      return i && i.complete && i.naturalWidth > 0 ? i : null;
    },
    eyes,
  };
})();
