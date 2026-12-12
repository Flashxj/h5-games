// 3D 粒子特效 + 相机震动（经典脚本，依赖全局 THREE）
"use strict";

const Effects3D = (() => {
  function create(scene, opts) {
    opts = opts || {};
    let maxParts = opts.maxParticles != null ? opts.maxParticles : 700;
    let parts = [];
    let texts = [];
    let shakeT = 0, shakeDur = 0, shakeMag = 0;
    let ox = 0, oy = 0;

    const geo = new THREE.SphereGeometry(1, 5, 5);
    const pool = [];

    function allocMesh(color, size) {
      let m = pool.pop();
      if (!m) {
        m = new THREE.Mesh(
          geo,
          new THREE.MeshBasicMaterial({
            color, transparent: true, depthWrite: false, fog: false,
          })
        );
        m.castShadow = false;
        m.receiveShadow = false;
        m.frustumCulled = true;
      } else {
        m.material.color.set(color);
        m.material.opacity = 1;
        m.visible = true;
      }
      m.scale.setScalar(size);
      scene.add(m);
      return m;
    }

    function freeMesh(m) {
      if (!m) return;
      scene.remove(m);
      m.visible = false;
      if (pool.length < 280) pool.push(m);
    }

    const rnd = (a, b) => a + Math.random() * (b - a);

    function budget() {
      return Math.max(0.35, Math.min(1, maxParts / 400));
    }

    function setMaxParticles(n) {
      maxParts = Math.max(50, n | 0);
      while (parts.length > maxParts) {
        const p = parts.pop();
        freeMesh(p.mesh);
      }
    }

    function reset() {
      for (const p of parts) freeMesh(p.mesh);
      parts = [];
      texts = [];
      shakeT = 0; shakeDur = 0; shakeMag = 0;
      ox = oy = 0;
    }

    function add(p) {
      if (parts.length >= maxParts) return;
      const size = (p.size || 0.1) * (p.type === "smoke" ? 1 : 0.15);
      const col = typeof p.color === "number" ? p.color
        : typeof p.color === "string" && p.color[0] === "#" ? parseInt(p.color.slice(1), 16)
        : 0xffaa66;
      p.mesh = allocMesh(col, Math.max(0.04, size));
      p.mesh.position.set(p.x, p.y3 != null ? p.y3 : 0.3, p.y);
      parts.push(p);
    }

    function sparks(x, y, n, color, spd) {
      n = Math.max(1, Math.ceil(n * budget()));
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = rnd(0.02, spd);
        add({
          type: "spark", x, y, y3: 0.4,
          vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rnd(0.01, 0.05),
          life: rnd(8, 22), max: 22,
          size: rnd(1.5, 3.5), color,
        });
      }
    }

    function smoke(x, y, n, big) {
      n = Math.max(1, Math.ceil(n * budget()));
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = rnd(0.004, big ? 0.03 : 0.015);
        add({
          type: "smoke",
          x: x + rnd(-0.3, 0.3), y: y + rnd(-0.3, 0.3), y3: 0.2,
          vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rnd(0.008, 0.02),
          life: rnd(25, 55), max: 55,
          size: rnd(0.15, big ? 0.55 : 0.3) * 8,
          color: big ? 0x555555 : 0x888888,
        });
      }
    }

    function ring(x, y, r) {
      add({
        type: "ring", x, y, y3: 0.15,
        vx: 0, vy: 0, vz: 0,
        life: 16, max: 16, r0: 0.1, r1: r,
        size: 2, color: 0xffffff,
      });
    }

    function debris(x, y, n, color) {
      n = Math.max(1, Math.ceil(n * budget()));
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = rnd(0.03, 0.09);
        add({
          type: "debris", x, y, y3: 0.3,
          vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rnd(0.02, 0.06),
          life: rnd(15, 35), max: 35,
          size: rnd(0.06, 0.14) * 10, color,
        });
      }
    }

    function explosion(x, y, big, color) {
      ring(x, y, big ? 1.4 : 0.7);
      sparks(x, y, big ? 22 : 10, color || "#ffd23f", big ? 0.14 : 0.08);
      smoke(x, y, big ? 10 : 4, big);
      debris(x, y, big ? 8 : 3, color || "#c06a48");
      if (big) shake(4, 18);
    }

    function muzzle(x, y) { sparks(x, y, 5, "#ffe8a0", 0.06); }
    function hit(x, y) { sparks(x, y, 6, "#ffd23f", 0.05); }

    function track(x, y) {
      add({
        type: "track", x, y, y3: 0.02,
        vx: 0, vy: 0, vz: 0,
        life: 40, max: 40, size: 3, color: 0x222222,
      });
    }

    function freezeAura(x, y) {
      add({
        type: "freeze", x, y, y3: 0.4,
        vx: 0, vy: 0, vz: 0.01,
        life: 20, max: 20, size: 6, color: 0x88ddff,
      });
    }

    function text(x, y, str, color, size) {
      texts.push({
        x, y, text: str, color: color || "#ffd23f",
        size: size || 12, life: 50, max: 50,
      });
    }

    function score(x, y, n) { text(x, y, "+" + n, "#ffd23f", 11); }

    function shake(mag, dur) {
      shakeMag = Math.max(shakeMag, mag);
      shakeDur = Math.max(shakeDur, dur);
      shakeT = shakeDur;
    }

    function shakeOffset() { return { x: ox, y: oy }; }

    function update() {
      if (shakeT > 0) {
        shakeT--;
        const k = shakeT / shakeDur;
        ox = (Math.random() - 0.5) * shakeMag * k * 0.04;
        oy = (Math.random() - 0.5) * shakeMag * k * 0.04;
      } else { ox = oy = 0; }

      if (!parts.length && !texts.length) return;

      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.life--;
        p.x += p.vx || 0;
        p.y += p.vy || 0;
        p.y3 = (p.y3 || 0.3) + (p.vz || 0);
        if (p.type === "smoke") p.y3 += 0.008;
        if (p.type === "ring") {
          const t = 1 - p.life / p.max;
          const s = (p.r0 + (p.r1 - p.r0) * t) * 2;
          if (p.mesh) p.mesh.scale.set(s, 0.05, s);
        }
        if (p.mesh) {
          p.mesh.position.set(p.x, Math.max(0.02, p.y3), p.y);
          const a = Math.max(0, p.life / p.max);
          p.mesh.material.opacity = a;
          if (p.type === "smoke") p.mesh.scale.setScalar((p.size || 4) * (1.2 - a * 0.4) * 0.08);
        }
        if (p.life <= 0) {
          freeMesh(p.mesh);
          parts.splice(i, 1);
        }
      }
      for (let i = texts.length - 1; i >= 0; i--) {
        texts[i].life--;
        texts[i].y -= 0.01;
        if (texts[i].life <= 0) texts.splice(i, 1);
      }
    }

    function drawUnder() {}
    function drawOver() {}
    function getTexts() { return texts; }

    return {
      reset, update, shakeOffset, drawUnder, drawOver,
      sparks, smoke, ring, debris, explosion, muzzle, hit, track, freezeAura,
      text, score, shake, getTexts, setMaxParticles,
    };
  }

  return { create };
})();
