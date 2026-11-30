// 坦克大战 · 视觉特效（粒子 / 屏幕震动 / 得分浮字 / 履带痕迹）
"use strict";

const FX = (() => {
  const MAX_PARTS = 900;

  let parts = [];       // 粒子（含履带痕迹）
  let texts = [];       // 浮动文字
  let shakeT = 0, shakeDur = 0, shakeMag = 0;
  let ox = 0, oy = 0;   // 当前震动偏移

  function reset() {
    parts = [];
    texts = [];
    shakeT = 0; shakeDur = 0; shakeMag = 0;
    ox = oy = 0;
  }

  function add(p) {
    if (parts.length < MAX_PARTS) parts.push(p);
  }

  const rnd = (a, b) => a + Math.random() * (b - a);

  // ---- 生成器 ----

  // 火花（命中 / 爆炸核心）
  function sparks(x, y, n, color, spd) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = rnd(0.02, spd);
      add({
        type: "spark", x, y,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        life: rnd(8, 22), max: 22,
        size: rnd(1.5, 3.5), color,
      });
    }
  }

  // 烟雾
  function smoke(x, y, n, big) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = rnd(0.004, big ? 0.03 : 0.015);
      add({
        type: "smoke",
        x: x + rnd(-0.3, 0.3), y: y + rnd(-0.3, 0.3),
        vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.006,
        life: rnd(25, 55), max: 55,
        size: rnd(0.15, big ? 0.55 : 0.3),
        color: big ? 90 : 150,
      });
    }
  }

  // 冲击波圆环
  function ring(x, y, r) {
    add({ type: "ring", x, y, life: 16, max: 16, r0: 0.1, r1: r, color: "#fff" });
  }

  // 碎屑（坦克残骸）
  function debris(x, y, n, color) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = rnd(0.03, 0.09);
      add({
        type: "debris", x, y,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        life: rnd(15, 35), max: 35,
        size: rnd(0.06, 0.14), rot: Math.random() * Math.PI,
        vr: rnd(-0.3, 0.3), color,
      });
    }
  }

  // 爆炸总装
  function explosion(x, y, big, color) {
    ring(x, y, big ? 1.4 : 0.7);
    sparks(x, y, big ? 22 : 10, color || "#ffd23f", big ? 0.14 : 0.08);
    sparks(x, y, big ? 10 : 5, "#ff7043", big ? 0.1 : 0.06);
    smoke(x, y, big ? 10 : 4, big);
    if (big) debris(x, y, 8, color || "#8d8d8d");
    shake(big ? 5 : 2, big ? 14 : 8);
  }

  // 炮口火光
  function muzzle(x, y, dir) {
    const d = DIRS[dir];
    add({
      type: "flash",
      x: x + d.x * 0.18, y: y + d.y * 0.18,
      life: 4, max: 4, size: 0.4, dir,
    });
    for (let i = 0; i < 3; i++) {
      const a = Math.random() * Math.PI * 2;
      add({
        type: "spark", x, y,
        vx: d.x * 0.06 + Math.cos(a) * 0.02,
        vy: d.y * 0.06 + Math.sin(a) * 0.02,
        life: rnd(3, 7), max: 7, size: 2, color: "#fff3c4",
      });
    }
  }

  // 履带痕迹
  function track(x, y, dir) {
    const d = DIRS[dir];
    add({
      type: "track",
      x: x - d.x * 0.4, y: y - d.y * 0.4,
      life: 170, max: 170, dir,
    });
  }

  // 命中火花（钢板/护盾）
  function hit(x, y) {
    sparks(x, y, 4, "#cfe8ff", 0.05);
  }

  // 浮动文字
  function text(x, y, str, color, size) {
    if (texts.length < 40) {
      texts.push({ x, y, str, color: color || "#fff", life: 55, max: 55, size: size || 10 });
    }
  }

  // 得分浮字
  function score(x, y, pts) {
    text(x, y, "+" + pts, "#ffd23f", 11);
  }

  // 屏幕震动
  function shake(mag, dur) {
    if (mag >= shakeMag) { shakeMag = mag; shakeT = dur; shakeDur = dur; }
  }

  // 冰冻气息
  function freezeAura(x, y) {
    add({
      type: "spark", x: x + rnd(-0.4, 0.4), y: y + rnd(-0.4, 0.4),
      vx: 0, vy: -0.008,
      life: rnd(10, 20), max: 20, size: 2, color: "#9fd4e8",
    });
  }

  // ---- 更新 ----
  function update() {
    for (const p of parts) {
      p.life--;
      if (p.type === "ring") continue;
      p.x += p.vx || 0;
      p.y += p.vy || 0;
      if (p.type === "debris") { p.rot += p.vr; p.vx *= 0.96; p.vy *= 0.96; }
      if (p.type === "smoke") p.size *= 1.012;
    }
    parts = parts.filter(p => p.life > 0);

    for (const t of texts) { t.life--; t.y -= 0.012; }
    texts = texts.filter(t => t.life > 0);

    if (shakeT > 0) {
      shakeT--;
      const k = shakeMag * (shakeT / shakeDur);
      ox = rnd(-k, k);
      oy = rnd(-k, k);
    } else { ox = 0; oy = 0; }
  }

  // ---- 绘制（T = 单元格像素）----
  function drawUnder(ctx, T) { // 履带痕迹（画在坦克下方）
    for (const p of parts) {
      if (p.type !== "track") continue;
      const a = Math.min(0.16, 0.16 * p.life / p.max);
      ctx.globalAlpha = a;
      ctx.fillStyle = "#1a1a1a";
      const cx = p.x * T, cy = p.y * T;
      if (p.dir === 0 || p.dir === 2) {
        ctx.fillRect(cx - T * 0.42, cy - T * 0.06, T * 0.16, T * 0.4);
        ctx.fillRect(cx + T * 0.26, cy - T * 0.06, T * 0.16, T * 0.4);
      } else {
        ctx.fillRect(cx - T * 0.06, cy - T * 0.42, T * 0.4, T * 0.16);
        ctx.fillRect(cx - T * 0.06, cy + T * 0.26, T * 0.4, T * 0.16);
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawOver(ctx, T) { // 火花 / 烟 / 圆环 / 碎屑 / 闪光
    for (const p of parts) {
      const a = Math.max(0, p.life / p.max);
      switch (p.type) {
        case "spark": {
          ctx.globalAlpha = a;
          ctx.fillStyle = p.color;
          ctx.fillRect(p.x * T - p.size / 2, p.y * T - p.size / 2, p.size, p.size);
          break;
        }
        case "smoke": {
          ctx.globalAlpha = a * 0.35;
          ctx.fillStyle = `rgb(${p.color},${p.color},${p.color})`;
          ctx.beginPath();
          ctx.arc(p.x * T, p.y * T, p.size * T, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        case "ring": {
          const r = p.r0 + (p.r1 - p.r0) * (1 - a);
          ctx.globalAlpha = a * 0.8;
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 2 + 3 * a;
          ctx.beginPath();
          ctx.arc(p.x * T, p.y * T, r * T, 0, Math.PI * 2);
          ctx.stroke();
          break;
        }
        case "debris": {
          ctx.globalAlpha = a;
          ctx.fillStyle = p.color;
          ctx.save();
          ctx.translate(p.x * T, p.y * T);
          ctx.rotate(p.rot);
          ctx.fillRect(-p.size * T / 2, -p.size * T / 2, p.size * T, p.size * T);
          ctx.restore();
          break;
        }
        case "flash": {
          const d = DIRS[p.dir];
          ctx.globalAlpha = a * 0.9;
          const g = ctx.createRadialGradient(p.x * T, p.y * T, 0, p.x * T, p.y * T, p.size * T);
          g.addColorStop(0, "rgba(255,243,196,0.95)");
          g.addColorStop(1, "rgba(255,180,60,0)");
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(p.x * T + d.x * 2, p.y * T + d.y * 2, p.size * T, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
      }
    }

    // 浮动文字
    for (const t of texts) {
      const a = Math.min(1, t.life / (t.max * 0.4));
      ctx.globalAlpha = a;
      ctx.font = "bold " + t.size + "px 'Courier New', monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(0,0,0,0.85)";
      ctx.strokeText(t.str, t.x * T, t.y * T);
      ctx.fillStyle = t.color;
      ctx.fillText(t.str, t.x * T, t.y * T);
    }
    ctx.globalAlpha = 1;
  }

  return {
    reset, update, drawUnder, drawOver,
    sparks, smoke, ring, debris, explosion, muzzle, track, hit, text, score, shake, freezeAura,
    shakeOffset: () => ({ x: ox, y: oy }),
    get count() { return parts.length + texts.length; },
  };
})();
