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

  /* ---------- 玩家（经典炸弹人造型：蛋形头身 + 粉脸 + 头盔 + 腰带 + 手套圆靴） ----------
     帧动画由姿态数据驱动：footL/footR 前后交替、handL/handR 反向摆动 */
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
    const hatDarkMat = mat(hatDark);   // 帽檐滚边（hatDark 是色值数字，必须包成材质）
    const footMat = mat(hatDark);
    const faceMat = mat(0xf6c4b0);                                       // 粉肤面部
    const eyeMat = mat(0x1b2030);
    const gloveMat = mat(COLORS.body);
    const goldMat = mat(0xffd23f, { emissive: 0x8a6210, emissiveIntensity: 0.35 });

    // 头身一体（蛋形白球，纵向略拉长）
    const body = addMesh(g, new THREE.SphereGeometry(0.30, 24, 18), bodyMat, 0, 0.34, 0);
    body.scale.set(0.98, 1.06, 0.94);

    // 面部（粉肤色椭圆盘，凸出蛋形头身前侧）+ 双眼（竖椭圆，浮出面部表面）
    const face = addMesh(g, new THREE.SphereGeometry(0.185, 20, 14), faceMat, 0, 0.30, 0.19);
    face.scale.set(1.05, 0.95, 0.62);
    const eyeL = addMesh(g, new THREE.SphereGeometry(0.038, 10, 8), eyeMat, -0.066, 0.335, 0.30);
    const eyeR = addMesh(g, new THREE.SphereGeometry(0.038, 10, 8), eyeMat, 0.066, 0.335, 0.30);
    eyeL.scale.set(1, 1.5, 0.6);
    eyeR.scale.set(1, 1.5, 0.6);

    // 头盔：半球盔体 + 帽檐 + 沿上暗色滚边 + 金色顶扣
    const dome = addMesh(g, new THREE.SphereGeometry(0.30, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), hatMat, 0, 0.42, 0);
    dome.scale.set(0.99, 1.0, 0.95);
    addMesh(g, new THREE.BoxGeometry(0.60, 0.085, 0.56), hatMat, 0, 0.425, 0);
    addMesh(g, new THREE.BoxGeometry(0.615, 0.032, 0.575), hatDarkMat, 0, 0.395, 0);
    addMesh(g, new THREE.SphereGeometry(0.055, 10, 8), goldMat, 0, 0.725, 0);

    // 腰带（暗色环带 + 金色扣）
    addMesh(g, new THREE.CylinderGeometry(0.252, 0.262, 0.065, 20), darkMat, 0, 0.155, 0);
    addMesh(g, new THREE.BoxGeometry(0.10, 0.055, 0.045), goldMat, 0, 0.155, 0.245);

    // 手臂（暗色短柱）+ 白手套（行走时前后摆动）
    const armL = addMesh(g, new THREE.CylinderGeometry(0.042, 0.05, 0.16, 8), darkMat, -0.295, 0.27, 0.02);
    armL.rotation.z = -0.55;
    const armR = addMesh(g, new THREE.CylinderGeometry(0.042, 0.05, 0.16, 8), darkMat, 0.295, 0.27, 0.02);
    armR.rotation.z = 0.55;
    const handL = addMesh(g, new THREE.SphereGeometry(0.085, 12, 10), gloveMat, -0.365, 0.20, 0.04);
    const handR = addMesh(g, new THREE.SphereGeometry(0.085, 12, 10), gloveMat, 0.365, 0.20, 0.04);

    // 圆靴（压扁椭圆球，行走时前后交替）
    const footL = addMesh(g, new THREE.SphereGeometry(0.10, 12, 10), footMat, -0.13, 0.07, -0.02);
    footL.scale.set(1.0, 0.62, 1.35);
    const footR = addMesh(g, new THREE.SphereGeometry(0.10, 12, 10), footMat, 0.13, 0.07, -0.02);
    footR.scale.set(1.0, 0.62, 1.35);

    // 背后炸弹瓶（横置小罐，扣在背上）
    const pack = addMesh(g, new THREE.CylinderGeometry(0.085, 0.085, 0.17, 12), footMat, 0, 0.36, -0.26);
    pack.rotation.x = Math.PI / 2;

    // 遥控形态：头盔天线 + 红色信号灯
    if (remote) {
      addMesh(g, new THREE.CylinderGeometry(0.015, 0.015, 0.20, 6), darkMat, 0.10, 0.81, 0);
      addMesh(g, new THREE.SphereGeometry(0.045, 8, 6), mat(0xff5a5a, { emissive: 0xff5a5a, emissiveIntensity: 0.9 }), 0.10, 0.93, 0);
    }

    g.userData.footL = footL;
    g.userData.footR = footR;
    g.userData.handL = handL;
    g.userData.handR = handR;
    g.userData.handLz = handL.position.z;
    g.userData.handRz = handR.position.z;
    g.userData.bodyMats = [bodyMat, hatMat];
    g.userData.flashMats = [bodyMat, hatMat, footMat, faceMat];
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
    K: (c, s) => { // 拳套（红色拳锋 + 冲击线）
      c.strokeStyle = '#2b2b33';
      c.lineWidth = s * 0.05;
      for (let i = 0; i < 3; i++) {
        const y = s * (0.34 + i * 0.16);
        c.beginPath(); c.moveTo(s * 0.14, y); c.lineTo(s * 0.32, y); c.stroke();
      }
      c.fillStyle = '#e84545';
      c.beginPath(); c.arc(s * 0.58, s * 0.5, s * 0.20, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#f6c4b0';
      c.beginPath(); c.arc(s * 0.66, s * 0.40, s * 0.075, 0, Math.PI * 2); c.fill();
    },
    X: (c, s) => { // 穿刺弹（炸弹 + 贯穿箭头）
      c.fillStyle = '#2b2b33';
      c.beginPath(); c.arc(s * 0.44, s * 0.60, s * 0.19, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#7ee0ff'; c.lineWidth = s * 0.055;
      c.beginPath(); c.moveTo(s * 0.18, s * 0.30); c.lineTo(s * 0.76, s * 0.30); c.stroke();
      c.fillStyle = '#7ee0ff';
      c.beginPath();
      c.moveTo(s * 0.84, s * 0.30); c.lineTo(s * 0.68, s * 0.21); c.lineTo(s * 0.68, s * 0.39);
      c.closePath(); c.fill();
    },
    I: (c, s) => { // 无敌星星（五角星 + 表情）
      const pts = 5, R = s * 0.30, r = s * 0.13;
      c.fillStyle = '#ffd23f';
      c.beginPath();
      for (let i = 0; i < pts * 2; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / pts;
        const rad = i % 2 ? r : R;
        const px = s / 2 + Math.cos(a) * rad, py = s * 0.52 + Math.sin(a) * rad;
        if (i) c.lineTo(px, py); else c.moveTo(px, py);
      }
      c.closePath(); c.fill();
      c.fillStyle = '#2b2b33';
      c.beginPath(); c.arc(s * 0.44, s * 0.50, s * 0.026, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.arc(s * 0.56, s * 0.50, s * 0.026, 0, Math.PI * 2); c.fill();
    },
    G: (c, s) => { // 金币
      const grad = c.createLinearGradient(s * 0.28, 0, s * 0.72, 0);
      grad.addColorStop(0, '#ffdf6e'); grad.addColorStop(0.5, '#ffc93c'); grad.addColorStop(1, '#e8a51c');
      c.fillStyle = grad;
      c.beginPath(); c.arc(s / 2, s / 2, s * 0.26, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#a8781c'; c.lineWidth = s * 0.04;
      c.beginPath(); c.arc(s / 2, s / 2, s * 0.26, 0, Math.PI * 2); c.stroke();
      c.fillStyle = '#a8781c';
      c.font = 'bold ' + (s * 0.3) + 'px sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText('G', s / 2, s * 0.53);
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
