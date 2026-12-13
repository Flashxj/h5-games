'use strict';

/* ================= 程序化模型（经典脚本，依赖全局 THREE） =================
   Bombers3D：玩家 / 敌人 / 炸弹 / 道具徽章 / 出口门的程序化网格。 */

const Bombers3D = (() => {
  const COLORS = {
    // 玩家（普通 / 遥控形态）：与 2D 版配色一致
    p0: 0x2f6bff, p0d: 0x1a3a8f, p0r: 0x1ec98a, p0rd: 0x0e7a55,
    p1: 0xff8a3d, p1d: 0xa85315, p1r: 0xffd23f, p1rd: 0xa8812a,
    body: 0xf7f8fc, bodyDark: 0x3a3f52,
    // 敌人（5 种）
    ballom: { body: 0xe84545, foot: 0x8f2222 },
    onil:   { body: 0x3a9bff, foot: 0x1d5a9a },
    minvo:  { body: 0xff9a2e, foot: 0xa85f12 },
    ovapi:  { body: 0xb44cf0, foot: 0x6d2a8f },
    pontan: { body: 0xffe873, foot: 0xc9a012 },
    bomb: 0x2b2b33, bombRemote: 0x1a3a8f,
  };

  function mat(color, opts) {
    opts = opts || {};
    return new THREE.MeshLambertMaterial({
      color,
      emissive: opts.emissive != null ? opts.emissive : 0x000000,
      emissiveIntensity: opts.emissiveIntensity != null ? opts.emissiveIntensity : 1,
      transparent: !!opts.transparent,
      opacity: opts.opacity != null ? opts.opacity : 1,
    });
  }

  function addMesh(parent, geo, material, x, y, z) {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }

  /* ---------- 玩家（白身体 + 蓝帽檐 + 手脚，帧动画由姿态数据驱动） ---------- */
  function makePlayerMesh(id, remote) {
    const g = new THREE.Group();
    const hatColor = remote
      ? (id === 0 ? COLORS.p0r : COLORS.p1r)
      : (id === 0 ? COLORS.p0 : COLORS.p1);
    const hatDark = remote
      ? (id === 0 ? COLORS.p0rd : COLORS.p1rd)
      : (id === 0 ? COLORS.p0d : COLORS.p1d);

    const bodyMat = mat(COLORS.body);
    const hatMat = mat(hatColor);
    const darkMat = mat(COLORS.bodyDark);
    const footMat = mat(hatDark);

    // 身体（球）
    const body = addMesh(g, new THREE.SphereGeometry(0.28, 20, 16), bodyMat, 0, 0.32, 0);
    body.scale.y = 1.05;
    // 帽顶（半球）+ 帽檐（薄盒）
    addMesh(g, new THREE.SphereGeometry(0.285, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), hatMat, 0, 0.38, 0);
    addMesh(g, new THREE.BoxGeometry(0.58, 0.09, 0.58), hatMat, 0, 0.38, 0);
    // 遥控形态天线
    if (remote) {
      addMesh(g, new THREE.CylinderGeometry(0.015, 0.015, 0.22, 6), darkMat, 0.1, 0.62, 0);
      addMesh(g, new THREE.SphereGeometry(0.045, 8, 6), mat(0xff5a5a, { emissive: 0xff5a5a, emissiveIntensity: 0.9 }), 0.1, 0.74, 0);
    }
    // 手（两侧小球）
    addMesh(g, new THREE.SphereGeometry(0.08, 10, 8), mat(COLORS.body), -0.34, 0.3, 0.05);
    addMesh(g, new THREE.SphereGeometry(0.08, 10, 8), mat(COLORS.body), 0.34, 0.3, 0.05);
    // 脚（两块椭圆盒，动画中上下交替）
    const footL = addMesh(g, new THREE.BoxGeometry(0.16, 0.1, 0.22), footMat, -0.13, 0.05, 0);
    const footR = addMesh(g, new THREE.BoxGeometry(0.16, 0.1, 0.22), footMat, 0.13, 0.05, 0);

    g.userData.footL = footL;
    g.userData.footR = footR;
    g.userData.bodyMats = [bodyMat, hatMat];
    g.userData.flashMats = [bodyMat, hatMat, footMat];
    return g;
  }

  /* ---------- 敌人（5 种外形差异） ---------- */
  function makeEnemyMesh(kind) {
    const def = COLORS[kind] || COLORS.ballom;
    const g = new THREE.Group();
    const bodyMat = mat(def.body);
    const footMat = mat(def.foot);
    const eyeW = mat(0xffffff);
    const eyeB = mat(0x20242e);
    const ghost = kind === 'ovapi' || kind === 'pontan';
    g.userData.transparent = ghost;

    if (ghost) {
      // 幽灵：半透明半球 + 波浪裙边（锥齿环）
      bodyMat.transparent = footMat.transparent = true;
      bodyMat.opacity = footMat.opacity = 0.8;
      const dome = addMesh(g, new THREE.SphereGeometry(0.3, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), bodyMat, 0, 0.32, 0);
      dome.scale.y = 1.1;
      addMesh(g, new THREE.CylinderGeometry(0.3, 0.32, 0.24, 20), bodyMat, 0, 0.22, 0);
      // 裙边锯齿
      const n = 8;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        addMesh(g, new THREE.ConeGeometry(0.07, 0.14, 4), footMat, Math.cos(a) * 0.26, 0.1, Math.sin(a) * 0.26);
      }
      if (kind === 'pontan') {
        // 狂暴怪：头顶尖角
        addMesh(g, new THREE.ConeGeometry(0.07, 0.24, 8), footMat, -0.12, 0.6, 0);
        addMesh(g, new THREE.ConeGeometry(0.07, 0.24, 8), footMat, 0.12, 0.6, 0);
      }
    } else {
      // 普通怪：球身 + 天线 + 脚
      const body = addMesh(g, new THREE.SphereGeometry(0.27, 20, 16), bodyMat, 0, 0.32, 0);
      body.scale.y = 1.02;
      addMesh(g, new THREE.CylinderGeometry(0.012, 0.012, 0.2, 6), footMat, 0, 0.62, 0);
      addMesh(g, new THREE.SphereGeometry(0.05, 8, 6), mat(0xffd23f, { emissive: 0xffd23f, emissiveIntensity: 0.6 }), 0, 0.73, 0);
      const footL = addMesh(g, new THREE.BoxGeometry(0.15, 0.09, 0.2), footMat, -0.13, 0.05, 0);
      const footR = addMesh(g, new THREE.BoxGeometry(0.15, 0.09, 0.2), footMat, 0.13, 0.05, 0);
      g.userData.footL = footL;
      g.userData.footR = footR;
    }

    // 眼睛（大白眼 + 黑瞳，黑瞳在渲染时朝玩家偏移）
    const eyeL = addMesh(g, new THREE.SphereGeometry(0.09, 12, 10), eyeW, -0.11, 0.36, 0.23);
    const eyeR = addMesh(g, new THREE.SphereGeometry(0.09, 12, 10), eyeW, 0.11, 0.36, 0.23);
    eyeL.scale.z = 0.6; eyeR.scale.z = 0.6;
    const pupL = addMesh(g, new THREE.SphereGeometry(0.042, 8, 8), eyeB, -0.11, 0.36, 0.29);
    const pupR = addMesh(g, new THREE.SphereGeometry(0.042, 8, 8), eyeB, 0.11, 0.36, 0.29);
    g.userData.pupils = [pupL, pupR];
    g.userData.flashMats = [bodyMat, footMat];
    g.userData.bodyMat = bodyMat;
    return g;
  }

  /* ---------- 炸弹（黑球 + 引信 + 火花；遥控弹蓝色 + 红灯闪烁） ---------- */
  function makeBombMesh(remote) {
    const g = new THREE.Group();
    const bombMat = mat(remote ? COLORS.bombRemote : COLORS.bomb);
    const body = addMesh(g, new THREE.SphereGeometry(0.3, 20, 16), bombMat, 0, 0.3, 0);
    body.scale.y = 0.96;
    // 高光贴片（小白色）
    const hl = addMesh(g, new THREE.SphereGeometry(0.08, 8, 6), mat(0xffffff, { transparent: true, opacity: 0.5 }), -0.11, 0.42, 0.14);
    hl.scale.z = 0.3;
    // 引信
    addMesh(g, new THREE.CylinderGeometry(0.02, 0.03, 0.16, 6), mat(0x7a5230), 0.08, 0.62, 0);
    // 引信火花（普通弹） / 红灯（遥控弹）
    let spark;
    if (remote) {
      spark = addMesh(g, new THREE.SphereGeometry(0.06, 8, 6), mat(0xff5a5a, { emissive: 0xff5a5a, emissiveIntensity: 1 }), 0.08, 0.72, 0);
    } else {
      spark = addMesh(g, new THREE.SphereGeometry(0.07, 8, 6), mat(0xffb02e, { emissive: 0xffb02e, emissiveIntensity: 1 }), 0.08, 0.72, 0);
    }
    g.userData.spark = spark;
    g.userData.flashMats = [bombMat];
    return g;
  }

  /* ---------- 道具徽章（朝向镜头的圆形图标，程序化绘制 Canvas 贴图） ---------- */
  const PU_ICON_DRAW = {
    B: (c, s) => { // 炸弹
      c.fillStyle = '#2b2b33';
      c.beginPath(); c.arc(s / 2, s * 0.58, s * 0.26, 0, Math.PI * 2); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.55)';
      c.beginPath(); c.arc(s * 0.42, s * 0.5, s * 0.07, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#7a5230'; c.lineWidth = s * 0.05;
      c.beginPath(); c.moveTo(s / 2, s * 0.34); c.quadraticCurveTo(s * 0.6, s * 0.22, s * 0.68, s * 0.26); c.stroke();
    },
    F: (c, s) => { // 火焰
      const grad = c.createLinearGradient(0, s * 0.2, 0, s * 0.8);
      grad.addColorStop(0, '#ff7b1c'); grad.addColorStop(1, '#ffe873');
      c.fillStyle = grad;
      c.beginPath();
      c.moveTo(s / 2, s * 0.2);
      c.quadraticCurveTo(s * 0.78, s / 2, s / 2, s * 0.82);
      c.quadraticCurveTo(s * 0.22, s / 2, s / 2, s * 0.2);
      c.fill();
      c.fillStyle = '#fff2b0';
      c.beginPath(); c.arc(s / 2, s * 0.6, s * 0.1, 0, Math.PI * 2); c.fill();
    },
    S: (c, s) => { // 移速（闪电）
      c.fillStyle = '#ffd23f';
      c.beginPath();
      c.moveTo(s * 0.56, s * 0.18); c.lineTo(s * 0.3, s * 0.55);
      c.lineTo(s * 0.46, s * 0.55); c.lineTo(s * 0.4, s * 0.84);
      c.lineTo(s * 0.72, s * 0.44); c.lineTo(s * 0.54, s * 0.44);
      c.closePath(); c.fill();
    },
    R: (c, s) => { // 遥控
      c.strokeStyle = '#1ec98a'; c.lineWidth = s * 0.08;
      c.beginPath(); c.arc(s / 2, s / 2, s * 0.24, 0, Math.PI * 2); c.stroke();
      c.fillStyle = '#1ec98a';
      c.beginPath(); c.arc(s / 2, s / 2, s * 0.1, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#ff5a5a';
      c.fillRect(s * 0.62, s * 0.24, s * 0.12, s * 0.24);
    },
    W: (c, s) => { // 穿墙靴
      c.fillStyle = '#5a7a9a';
      roundRectOn(c, s * 0.22, s * 0.4, s * 0.56, s * 0.3, s * 0.06); c.fill();
      c.fillStyle = '#c5d4e8';
      roundRectOn(c, s * 0.28, s * 0.46, s * 0.18, s * 0.2, s * 0.04); c.fill();
      roundRectOn(c, s * 0.52, s * 0.46, s * 0.18, s * 0.2, s * 0.04); c.fill();
    },
    P: (c, s) => { // 穿弹
      c.fillStyle = '#2b2b33';
      c.beginPath(); c.arc(s / 2, s * 0.55, s * 0.2, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#7ee0ff'; c.lineWidth = s * 0.05;
      c.beginPath(); c.arc(s / 2, s * 0.55, s * 0.28, 0, Math.PI * 2); c.stroke();
    },
    V: (c, s) => { // 防火衣
      c.fillStyle = '#e8e8f0';
      roundRectOn(c, s * 0.24, s * 0.3, s * 0.52, s * 0.44, s * 0.08); c.fill();
      c.fillStyle = '#ff6b6b';
      c.fillRect(s * 0.32, s * 0.5, s * 0.36, s * 0.07);
      c.fillStyle = '#2f6bff';
      c.beginPath(); c.arc(s / 2, s * 0.66, s * 0.07, 0, Math.PI * 2); c.fill();
    },
    C: (c, s) => { // 时钟
      c.fillStyle = '#ffe873';
      c.beginPath(); c.arc(s / 2, s / 2, s * 0.28, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#a85f12'; c.lineWidth = s * 0.05;
      c.beginPath(); c.arc(s / 2, s / 2, s * 0.28, 0, Math.PI * 2); c.stroke();
      c.beginPath(); c.moveTo(s / 2, s / 2); c.lineTo(s / 2, s * 0.32); c.stroke();
      c.beginPath(); c.moveTo(s / 2, s / 2); c.lineTo(s * 0.64, s * 0.56); c.stroke();
    },
    L: (c, s) => { // 生命
      c.fillStyle = '#ff5a7a';
      c.beginPath();
      c.moveTo(s / 2, s * 0.78);
      c.bezierCurveTo(s * 0.84, s * 0.52, s * 0.68, s * 0.24, s / 2, s * 0.42);
      c.bezierCurveTo(s * 0.32, s * 0.24, s * 0.16, s * 0.52, s / 2, s * 0.78);
      c.fill();
    },
  };

  function roundRectOn(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  const puTexCache = {};
  function puTexture(type) {
    if (puTexCache[type]) return puTexCache[type];
    const size = 96;
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const c = cv.getContext('2d');
    // 徽章底：白圆 + 描边
    c.fillStyle = 'rgba(255,255,255,0.94)';
    c.beginPath(); c.arc(size / 2, size / 2, size * 0.46, 0, Math.PI * 2); c.fill();
    c.strokeStyle = 'rgba(20,24,40,0.85)'; c.lineWidth = size * 0.05;
    c.beginPath(); c.arc(size / 2, size / 2, size * 0.44, 0, Math.PI * 2); c.stroke();
    const draw = PU_ICON_DRAW[type];
    if (draw) draw(c, size);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    puTexCache[type] = tex;
    return tex;
  }

  function makePowerupMesh(type) {
    const g = new THREE.Group();
    const tex = puTexture(type);
    const badge = new THREE.Mesh(
      new THREE.PlaneGeometry(0.7, 0.7),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide })
    );
    badge.position.y = 0.45;
    g.add(badge);
    // 底座光环
    const halo = new THREE.Mesh(
      new THREE.RingGeometry(0.24, 0.34, 24),
      new THREE.MeshBasicMaterial({ color: 0xffe873, transparent: true, opacity: 0.55, side: THREE.DoubleSide })
    );
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.02;
    g.add(halo);
    g.userData.badge = badge;
    g.userData.halo = halo;
    return g;
  }

  /* ---------- 出口门 ---------- */
  function makeExitMesh() {
    const g = new THREE.Group();
    // 门框（深色拱门）
    const frameMat = mat(0x2a3144);
    addMesh(g, new THREE.BoxGeometry(0.14, 0.9, 0.14), frameMat, -0.36, 0.45, 0);
    addMesh(g, new THREE.BoxGeometry(0.14, 0.9, 0.14), frameMat, 0.36, 0.45, 0);
    const arch = addMesh(g, new THREE.TorusGeometry(0.36, 0.07, 10, 20, Math.PI), frameMat, 0, 0.9, 0);
    // 门板（发光平面，激活时变金色）
    const doorMat = new THREE.MeshBasicMaterial({ color: 0x7c89ab, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
    const door = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.86), doorMat);
    door.position.y = 0.45;
    g.add(door);
    // 门顶星标
    const starMat = new THREE.MeshBasicMaterial({ color: 0x9aa7c7, side: THREE.DoubleSide });
    const star = new THREE.Mesh(new THREE.CircleGeometry(0.09, 5), starMat);
    star.position.y = 0.98;
    star.position.z = 0.03;
    g.add(star);
    g.userData.doorMat = doorMat;
    g.userData.starMat = starMat;
    return g;
  }

  /* ---------- 方向 → 朝向角（3D 版：世界 XZ 平面，dir 0=+X 右，1=+Z 下，2=-X 左，3=-Z 上） ---------- */
  function yawFromDir(dir) {
    // 模型面朝 +Z（眼睛在 +Z 侧）：dir=1（下，+Z）时 yaw=0
    return [Math.PI / 2, 0, -Math.PI / 2, Math.PI][dir & 3];
  }

  return {
    COLORS, mat, yawFromDir,
    makePlayerMesh, makeEnemyMesh, makeBombMesh,
    makePowerupMesh, makeExitMesh,
  };
})();
