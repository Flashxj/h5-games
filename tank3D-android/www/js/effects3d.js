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

    const PART_CAP = Math.max(32, maxParts | 0);
    const geo = new THREE.SphereGeometry(1, 5, 4);
    const opacityAttr = new THREE.InstancedBufferAttribute(new Float32Array(PART_CAP), 1);
    opacityAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("instanceOpacity", opacityAttr);
    // Three r170 已把 tonemapping_pars / colorspace_pars 注入片元前缀。
    // 这里再 include 会重复定义，着色器编译失败，粒子整层不画，击毁看起来像直接消失。
    const partMat = new THREE.ShaderMaterial({
      name: "fxParticles",
      transparent: true,
      depthWrite: false,
      fog: false,
      toneMapped: true,
      vertexShader: `
        attribute float instanceOpacity;
        varying float vOp;
        varying vec3 vColor;
        void main() {
          vOp = instanceOpacity;
          #ifdef USE_INSTANCING_COLOR
            vColor = instanceColor;
          #else
            vColor = vec3(1.0);
          #endif
          vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        varying float vOp;
        varying vec3 vColor;
        void main() {
          if (vOp < 0.03) discard;
          gl_FragColor = vec4(vColor, vOp);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    const partMesh = new THREE.InstancedMesh(geo, partMat, PART_CAP);
    partMesh.count = 0;
    partMesh.frustumCulled = false;
    partMesh.castShadow = false;
    partMesh.receiveShadow = false;
    partMesh.renderOrder = 4;
    partMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    partMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(PART_CAP * 3), 3);
    partMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    scene.add(partMesh);

    const dummy = new THREE.Object3D();
    const tmpColor = new THREE.Color();
    // 粒子颜色在生命周期内不变，实例颜色缓冲只在粒子增删（下标变动）时才需重写；
    // 位置 / 透明度每帧都变，矩阵与 opacity 仍每帧写
    let colorDirty = true;

    function writeParticle(index, p, withColor) {
      const a = Math.max(0, p.life / p.max);
      let sx, sy, sz;
      if (p.type === "ring") {
        const t = 1 - a;
        const s = (p.r0 + (p.r1 - p.r0) * t) * 2;
        sx = s; sy = 0.05; sz = s;
      } else if (p.type === "smoke") {
        const sc = (p.size || 4) * (1.2 - a * 0.4) * 0.08;
        sx = sy = sz = sc;
      } else if (p.type === "beam") {
        // 双人合体光束：沿列（世界 Z 轴）拉伸的胶囊光柱，随寿命收细
        const w = (p.w || 0.4) * (1 - (1 - a) * 0.55);
        sx = w; sy = w * 1.5; sz = p.len || 1;
      } else {
        sx = sy = sz = p.s;
      }
      dummy.position.set(p.x, Math.max(0.02, p.y3 || 0), p.y);
      dummy.scale.set(sx, sy, sz);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      partMesh.setMatrixAt(index, dummy.matrix);
      opacityAttr.setX(index, a);
      if (withColor) {
        tmpColor.set(p.colorHex);
        partMesh.setColorAt(index, tmpColor);
      }
    }

    function syncParticles() {
      partMesh.count = parts.length;
      const withColor = colorDirty;
      colorDirty = false;
      for (let i = 0; i < parts.length; i++) writeParticle(i, parts[i], withColor);
      partMesh.instanceMatrix.needsUpdate = true;
      opacityAttr.needsUpdate = true;
      if (withColor && partMesh.instanceColor) partMesh.instanceColor.needsUpdate = true;
    }

    const rnd = (a, b) => a + Math.random() * (b - a);

    function budget() {
      return Math.max(0.35, Math.min(1, maxParts / 400));
    }

    function setMaxParticles(n) {
      maxParts = Math.max(32, Math.min(PART_CAP, n | 0));
      while (parts.length > maxParts) parts.pop();
      colorDirty = true;
      syncParticles();
    }

    function reset() {
      parts = [];
      texts = [];
      shakeT = 0; shakeDur = 0; shakeMag = 0;
      ox = oy = 0;
      colorDirty = true;
      partMesh.count = 0;
    }

    function add(p) {
      if (parts.length >= maxParts) return;
      const size = (p.size || 0.1) * (p.type === "smoke" ? 1 : 0.15);
      const col = typeof p.color === "number" ? p.color
        : typeof p.color === "string" && p.color[0] === "#" ? parseInt(p.color.slice(1), 16)
        : 0xffaa66;
      p.colorHex = col;
      p.s = Math.max(0.04, size);
      p.y3 = p.y3 != null ? p.y3 : 0.3;
      parts.push(p);
      colorDirty = true;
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

    // 双人合体光束：亮核 + 光晕双层光柱沿列贯穿（y0..y1 格行），沿线能量环 + 两端迸射
    function beam(x, y0, y1) {
      const len = y1 - y0 + 1;
      const mid = (y0 + y1 + 1) / 2;
      add({
        type: "beam", x, y: mid, y3: 0.34, vx: 0, vy: 0, vz: 0,
        life: 16, max: 16, w: 0.34, len, color: 0xeafff2,
      });
      add({
        type: "beam", x, y: mid, y3: 0.34, vx: 0, vy: 0, vz: 0,
        life: 26, max: 26, w: 0.78, len: len * 1.04, color: 0x53ffc8,
      });
      for (let yy = y0; yy <= y1; yy += 2) ring(x, yy + 0.5, 0.55);
      sparks(x, y0 + 0.5, 10, "#a5ffe0", 0.1);
      sparks(x, y1 + 0.5, 10, "#a5ffe0", 0.1);
    }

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

    const shakeVec = { x: 0, y: 0 }; // 每帧复用，Render.beginFrame 只读取不保存
    function shakeOffset() {
      shakeVec.x = ox;
      shakeVec.y = oy;
      return shakeVec;
    }

    function update() {
      if (shakeT > 0) {
        shakeT--;
        const k = shakeT / shakeDur;
        ox = (Math.random() - 0.5) * shakeMag * k * 0.04;
        oy = (Math.random() - 0.5) * shakeMag * k * 0.04;
      } else { ox = oy = 0; }

      if (!parts.length && !texts.length) return;

      let alive = 0;
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        p.life--;
        if (p.life <= 0) continue;
        p.x += p.vx || 0;
        p.y += p.vy || 0;
        p.y3 = (p.y3 || 0.3) + (p.vz || 0);
        if (p.type === "smoke") p.y3 += 0.008;
        parts[alive++] = p;
      }
      if (alive !== parts.length) colorDirty = true; // 有粒子消亡，后面的下标整体前移
      parts.length = alive;
      syncParticles();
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
      beam, text, score, shake, getTexts, setMaxParticles,
    };
  }

  return { create };
})();
