'use strict';

/* ================= 程序化模型（经典脚本，依赖全局 THREE） =================
   Bombers3D：玩家 / 敌人 / 炸弹 / 道具徽章 / 出口门的程序化网格。 */

const Bombers3D = (() => {
  const COLORS = {
    // 玩家（普通 / 遥控形态）：与 2D 版配色一致
    p0: 0x2f6bff, p0d: 0x1a3a8f, p0r: 0x1ec98a, p0rd: 0x0e7a55,
    p1: 0xff8a3d, p1d: 0xa85315, p1r: 0xffd23f, p1rd: 0xa8812a,
    body: 0xf7f8fc, bodyDark: 0x3a3f52,
    // 敌人（8 种）
    ballom:   { body: 0xe84545, foot: 0x8f2222 },
    onil:     { body: 0x3a9bff, foot: 0x1d5a9a },
    dahl:     { body: 0x3dcc6a, foot: 0x1f7a3e },
    minvo:    { body: 0xff9a2e, foot: 0xa85f12 },
    ovapi:    { body: 0xb44cf0, foot: 0x6d2a8f },
    kondoria: { body: 0x3ad0c8, foot: 0x1a7a74 },
    pass:     { body: 0xff7ab8, foot: 0xb03d78 },
    pontan:   { body: 0xffe873, foot: 0xc9a012 },
    bomb: 0x2b2b33, bombRemote: 0x1a3a8f,
    // Boss 轮次配色（按 tier 循环取用）：躯体 / 深色（角·脚·背刺）/ 腹甲
    bossPalette: [
      { body: 0xc0392b, dark: 0x7a1f14, belly: 0xe8b04a },   // 轮 1 · 赤红
      { body: 0x8e44ad, dark: 0x5b2c6f, belly: 0xd4acff },   // 轮 2 · 暗紫
      { body: 0x2471a3, dark: 0x154360, belly: 0xaed6f1 },   // 轮 3 · 深蓝
      { body: 0x1e8449, dark: 0x145a32, belly: 0xa9dfbf },   // 轮 4 · 墨绿
      { body: 0xb9770e, dark: 0x7e5109, belly: 0xfad7a0 },   // 轮 5 · 鎏金
    ],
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

  /** 大白眼 + 黑瞳 + 高光；返回 pupils 与静止坐标 */
  function addTrackEyes(g, y, z, spread, whiteR, pupilR) {
    const eyeW = mat(0xffffff);
    const eyeB = mat(0x20242e);
    const gloss = mat(0xffffff, { emissive: 0xffffff, emissiveIntensity: 0.35 });
    const eyeL = addMesh(g, new THREE.SphereGeometry(whiteR, 12, 10), eyeW, -spread, y, z);
    const eyeR = addMesh(g, new THREE.SphereGeometry(whiteR, 12, 10), eyeW, spread, y, z);
    eyeL.scale.z = 0.58;
    eyeR.scale.z = 0.58;
    const pz = z + whiteR * 0.62;
    const pupL = addMesh(g, new THREE.SphereGeometry(pupilR, 8, 8), eyeB, -spread, y, pz);
    const pupR = addMesh(g, new THREE.SphereGeometry(pupilR, 8, 8), eyeB, spread, y, pz);
    addMesh(g, new THREE.SphereGeometry(pupilR * 0.38, 6, 6), gloss, -spread - pupilR * 0.28, y + pupilR * 0.32, pz + pupilR * 0.35);
    addMesh(g, new THREE.SphereGeometry(pupilR * 0.38, 6, 6), gloss, spread - pupilR * 0.28, y + pupilR * 0.32, pz + pupilR * 0.35);
    g.userData.pupils = [pupL, pupR];
    g.userData.pupilRest = [[-spread, y, pz], [spread, y, pz]];
  }

  function addWalkFeet(g, footMat, y, spread, sx, sy, sz) {
    const footL = addMesh(g, new THREE.SphereGeometry(0.10, 12, 10), footMat, -spread, y, -0.02);
    footL.scale.set(sx, sy, sz);
    const footR = addMesh(g, new THREE.SphereGeometry(0.10, 12, 10), footMat, spread, y, -0.02);
    footR.scale.set(sx, sy, sz);
    g.userData.footL = footL;
    g.userData.footR = footR;
  }

  function addGhostSkirt(g, bodyMat, footMat, n, radius) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const tooth = addMesh(
        g, new THREE.ConeGeometry(0.065, 0.15, 5), footMat,
        Math.cos(a) * radius, 0.09, Math.sin(a) * radius
      );
      tooth.rotation.x = Math.PI;
    }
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
    const hatDarkMat = mat(hatDark);
    const footMat = mat(hatDark);
    const faceMat = mat(0xf6c4b0);
    const eyeMat = mat(0x1b2030);
    const eyeW = mat(0xffffff);
    const gloss = mat(0xffffff, { emissive: 0xffffff, emissiveIntensity: 0.4 });
    const blushMat = mat(0xff8a96, { transparent: true, opacity: 0.55 });
    const mouthMat = mat(0x3a2430);
    const gloveMat = mat(COLORS.body);
    const goldMat = mat(0xffd23f, { emissive: 0x8a6210, emissiveIntensity: 0.35 });
    const soleMat = mat(0x2a2e3c);

    const body = addMesh(g, new THREE.SphereGeometry(0.30, 24, 18), bodyMat, 0, 0.34, 0);
    body.scale.set(0.98, 1.06, 0.94);

    // 脸和眼睛前伸、上抬，俯视时也能看出正面
    const face = addMesh(g, new THREE.SphereGeometry(0.20, 20, 14), faceMat, 0, 0.345, 0.22);
    face.scale.set(1.12, 1.02, 0.70);
    const eyeWL = addMesh(g, new THREE.SphereGeometry(0.052, 10, 8), eyeW, -0.070, 0.378, 0.318);
    const eyeWR = addMesh(g, new THREE.SphereGeometry(0.052, 10, 8), eyeW, 0.070, 0.378, 0.318);
    eyeWL.scale.set(1, 1.35, 0.55);
    eyeWR.scale.set(1, 1.35, 0.55);
    const eyeL = addMesh(g, new THREE.SphereGeometry(0.034, 10, 8), eyeMat, -0.070, 0.378, 0.346);
    const eyeR = addMesh(g, new THREE.SphereGeometry(0.034, 10, 8), eyeMat, 0.070, 0.378, 0.346);
    eyeL.scale.set(1, 1.45, 0.55);
    eyeR.scale.set(1, 1.45, 0.55);
    addMesh(g, new THREE.SphereGeometry(0.013, 6, 6), gloss, -0.084, 0.394, 0.360);
    addMesh(g, new THREE.SphereGeometry(0.013, 6, 6), gloss, 0.056, 0.394, 0.360);
    const blushL = addMesh(g, new THREE.SphereGeometry(0.032, 8, 6), blushMat, -0.132, 0.318, 0.328);
    const blushR = addMesh(g, new THREE.SphereGeometry(0.032, 8, 6), blushMat, 0.132, 0.318, 0.328);
    blushL.scale.set(1.15, 0.55, 0.4);
    blushR.scale.set(1.15, 0.55, 0.4);
    const smile = addMesh(g, new THREE.TorusGeometry(0.040, 0.008, 6, 12, Math.PI), mouthMat, 0, 0.292, 0.348);
    smile.rotation.x = Math.PI;

    // 圆盔后移，前面留出脸窗；天线前倾，背面靠大背包区分
    const dome = addMesh(
      g, new THREE.SphereGeometry(0.314, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.56),
      hatMat, 0, 0.430, -0.045
    );
    dome.scale.set(1.0, 1.04, 0.96);
    const brim = addMesh(g, new THREE.CylinderGeometry(0.30, 0.318, 0.05, 28), hatMat, 0, 0.438, -0.02);
    brim.scale.set(1.02, 1, 0.88);
    const brimLip = addMesh(g, new THREE.TorusGeometry(0.20, 0.018, 8, 18, Math.PI), hatDarkMat, 0, 0.40, 0.10);
    brimLip.rotation.x = Math.PI / 2;
    brimLip.rotation.z = Math.PI;
    const shine = addMesh(
      g, new THREE.SphereGeometry(0.068, 10, 8),
      mat(0xffffff, { transparent: true, opacity: 0.30, emissive: 0xffffff, emissiveIntensity: 0.18 }),
      -0.085, 0.640, 0.02
    );
    shine.scale.set(1.55, 0.40, 0.82);
    const antenna = addMesh(g, new THREE.CylinderGeometry(0.011, 0.013, 0.11, 8), darkMat, 0, 0.78, 0.07);
    antenna.rotation.x = 0.55;
    addMesh(g, new THREE.SphereGeometry(0.030, 10, 8), mat(0xff5a7a), 0, 0.845, 0.125);

    addMesh(g, new THREE.CylinderGeometry(0.252, 0.262, 0.065, 20), darkMat, 0, 0.155, 0);
    addMesh(g, new THREE.BoxGeometry(0.10, 0.055, 0.045), goldMat, 0, 0.155, 0.245);
    addMesh(g, new THREE.SphereGeometry(0.018, 8, 6), goldMat, 0, 0.155, 0.272);

    const armL = addMesh(g, new THREE.CylinderGeometry(0.042, 0.05, 0.16, 8), darkMat, -0.295, 0.27, 0.02);
    armL.rotation.z = -0.55;
    const armR = addMesh(g, new THREE.CylinderGeometry(0.042, 0.05, 0.16, 8), darkMat, 0.295, 0.27, 0.02);
    armR.rotation.z = 0.55;
    const handL = addMesh(g, new THREE.SphereGeometry(0.085, 12, 10), gloveMat, -0.365, 0.20, 0.04);
    const handR = addMesh(g, new THREE.SphereGeometry(0.085, 12, 10), gloveMat, 0.365, 0.20, 0.04);
    addMesh(g, new THREE.TorusGeometry(0.055, 0.012, 6, 12), gloveMat, -0.365, 0.20, 0.04).rotation.y = 0.4;
    addMesh(g, new THREE.TorusGeometry(0.055, 0.012, 6, 12), gloveMat, 0.365, 0.20, 0.04).rotation.y = -0.4;

    const footL = addMesh(g, new THREE.SphereGeometry(0.10, 12, 10), footMat, -0.13, 0.08, -0.02);
    footL.scale.set(1.0, 0.62, 1.35);
    const footR = addMesh(g, new THREE.SphereGeometry(0.10, 12, 10), footMat, 0.13, 0.08, -0.02);
    footR.scale.set(1.0, 0.62, 1.35);
    const soleL = addMesh(g, new THREE.BoxGeometry(0.16, 0.028, 0.22), soleMat, -0.13, 0.018, -0.01);
    const soleR = addMesh(g, new THREE.BoxGeometry(0.16, 0.028, 0.22), soleMat, 0.13, 0.018, -0.01);
    soleL.userData.followFoot = true;

    const pack = addMesh(g, new THREE.CylinderGeometry(0.11, 0.115, 0.22, 12), footMat, 0, 0.40, -0.30);
    pack.rotation.x = Math.PI / 2;
    addMesh(g, new THREE.TorusGeometry(0.112, 0.014, 6, 14), goldMat, 0, 0.40, -0.30);
    addMesh(g, new THREE.CylinderGeometry(0.034, 0.034, 0.06, 8), darkMat, 0, 0.40, -0.42).rotation.x = Math.PI / 2;
    addMesh(g, new THREE.SphereGeometry(0.038, 8, 6), goldMat, 0, 0.50, -0.30);

    if (remote) {
      addMesh(g, new THREE.CylinderGeometry(0.015, 0.015, 0.20, 6), darkMat, 0.12, 0.80, 0.02);
      addMesh(g, new THREE.SphereGeometry(0.045, 8, 6), mat(0xff5a5a, { emissive: 0xff5a5a, emissiveIntensity: 0.9 }), 0.12, 0.92, 0.04);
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

  function finishEnemy(g, bodyMat, footMat, ghost) {
    g.userData.transparent = ghost;
    g.userData.flashMats = [bodyMat, footMat];
    g.userData.bodyMat = bodyMat;
    return g;
  }

  /* ---------- 敌人（8 种外形差异） ---------- */
  function makeEnemyMesh(kind) {
    const def = COLORS[kind] || COLORS.ballom;
    const g = new THREE.Group();
    const bodyMat = mat(def.body);
    const footMat = mat(def.foot);
    const dark = mat(0x1a1420);
    const mouth = mat(0x5a2030);

    if (kind === 'ovapi') {
      bodyMat.transparent = footMat.transparent = true;
      bodyMat.opacity = footMat.opacity = 0.82;
      const dome = addMesh(g, new THREE.SphereGeometry(0.30, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), bodyMat, 0, 0.34, 0);
      dome.scale.y = 1.12;
      addMesh(g, new THREE.CylinderGeometry(0.30, 0.33, 0.24, 20), bodyMat, 0, 0.23, 0);
      addGhostSkirt(g, bodyMat, footMat, 8, 0.26);
      addTrackEyes(g, 0.38, 0.24, 0.11, 0.085, 0.038);
      const wave = addMesh(g, new THREE.TorusGeometry(0.055, 0.01, 6, 10, Math.PI), mouth, 0, 0.24, 0.28);
      wave.rotation.z = 0.35;
      return finishEnemy(g, bodyMat, footMat, true);
    }

    if (kind === 'kondoria') {
      bodyMat.transparent = footMat.transparent = true;
      bodyMat.opacity = footMat.opacity = 0.84;
      const head = addMesh(g, new THREE.ConeGeometry(0.22, 0.42, 10), bodyMat, 0, 0.52, 0.04);
      head.rotation.x = 0.35;
      const body = addMesh(g, new THREE.SphereGeometry(0.24, 16, 12), bodyMat, 0, 0.28, -0.02);
      body.scale.set(0.85, 1.15, 1.35);
      addMesh(g, new THREE.ConeGeometry(0.08, 0.28, 8), footMat, 0, 0.22, -0.32).rotation.x = 1.2;
      addGhostSkirt(g, bodyMat, footMat, 6, 0.20);
      addMesh(g, new THREE.ConeGeometry(0.04, 0.12, 6), footMat, -0.10, 0.70, 0.02);
      addMesh(g, new THREE.ConeGeometry(0.04, 0.12, 6), footMat, 0.10, 0.70, 0.02);
      addTrackEyes(g, 0.40, 0.26, 0.09, 0.07, 0.032);
      addMesh(g, new THREE.BoxGeometry(0.10, 0.018, 0.02), dark, 0, 0.27, 0.30);
      return finishEnemy(g, bodyMat, footMat, true);
    }

    if (kind === 'pass') {
      bodyMat.transparent = footMat.transparent = true;
      bodyMat.opacity = footMat.opacity = 0.8;
      const drop = addMesh(g, new THREE.SphereGeometry(0.26, 18, 14), bodyMat, 0, 0.34, 0);
      drop.scale.set(0.92, 1.28, 0.92);
      addMesh(g, new THREE.ConeGeometry(0.16, 0.22, 10), bodyMat, 0, 0.58, 0);
      addGhostSkirt(g, bodyMat, footMat, 7, 0.20);
      const swirl = addMesh(g, new THREE.TorusGeometry(0.07, 0.018, 8, 16), footMat, 0, 0.72, 0);
      swirl.rotation.x = Math.PI / 2;
      addMesh(g, new THREE.SphereGeometry(0.035, 8, 6), footMat, 0.06, 0.74, 0.02);
      addTrackEyes(g, 0.38, 0.22, 0.10, 0.078, 0.034);
      const grin = addMesh(g, new THREE.TorusGeometry(0.05, 0.01, 6, 12, Math.PI), mouth, 0, 0.24, 0.26);
      grin.rotation.x = Math.PI;
      return finishEnemy(g, bodyMat, footMat, true);
    }

    if (kind === 'pontan') {
      const body = addMesh(g, new THREE.SphereGeometry(0.28, 20, 16), bodyMat, 0, 0.34, 0);
      body.scale.set(1.02, 0.98, 1.02);
      const n = 8;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 - Math.PI / 2;
        if (a > 0.4 && a < 2.7) continue;
        const sx = Math.cos(a) * 0.26;
        const sy = 0.34 + Math.sin(a) * 0.26;
        const spike = addMesh(g, new THREE.ConeGeometry(0.045, 0.14, 6), footMat, sx, sy, 0);
        spike.rotation.z = -a + Math.PI / 2;
      }
      addMesh(g, new THREE.ConeGeometry(0.05, 0.16, 6), footMat, -0.10, 0.62, 0);
      addMesh(g, new THREE.ConeGeometry(0.05, 0.16, 6), footMat, 0.10, 0.62, 0);
      addWalkFeet(g, footMat, 0.07, 0.13, 1.05, 0.55, 1.25);
      addTrackEyes(g, 0.38, 0.24, 0.11, 0.082, 0.036);
      const browL = addMesh(g, new THREE.BoxGeometry(0.12, 0.022, 0.03), dark, -0.12, 0.47, 0.24);
      browL.rotation.z = 0.45;
      const browR = addMesh(g, new THREE.BoxGeometry(0.12, 0.022, 0.03), dark, 0.12, 0.47, 0.24);
      browR.rotation.z = -0.45;
      addMesh(g, new THREE.BoxGeometry(0.14, 0.04, 0.04), mouth, 0, 0.24, 0.27);
      addMesh(g, new THREE.ConeGeometry(0.018, 0.05, 5), mat(0xffffff), -0.035, 0.22, 0.29).rotation.x = Math.PI;
      addMesh(g, new THREE.ConeGeometry(0.018, 0.05, 5), mat(0xffffff), 0.035, 0.22, 0.29).rotation.x = Math.PI;
      return finishEnemy(g, bodyMat, footMat, false);
    }

    if (kind === 'onil') {
      const body = addMesh(g, new THREE.SphereGeometry(0.275, 20, 16), bodyMat, 0, 0.33, 0);
      body.scale.y = 1.04;
      const belly = addMesh(g, new THREE.SphereGeometry(0.14, 12, 10), mat(0xd9ecff), 0, 0.24, 0.18);
      belly.scale.set(1.15, 0.85, 0.45);
      addMesh(g, new THREE.ConeGeometry(0.09, 0.18, 4), footMat, 0, 0.60, 0);
      addWalkFeet(g, footMat, 0.06, 0.13, 1.0, 0.52, 1.2);
      addTrackEyes(g, 0.38, 0.24, 0.11, 0.088, 0.04);
      const browL = addMesh(g, new THREE.BoxGeometry(0.13, 0.024, 0.03), dark, -0.12, 0.47, 0.24);
      browL.rotation.z = 0.5;
      const browR = addMesh(g, new THREE.BoxGeometry(0.13, 0.024, 0.03), dark, 0.12, 0.47, 0.24);
      browR.rotation.z = -0.5;
      const frown = addMesh(g, new THREE.TorusGeometry(0.045, 0.009, 6, 10, Math.PI), mouth, 0, 0.23, 0.27);
      return finishEnemy(g, bodyMat, footMat, false);
    }

    if (kind === 'minvo') {
      const body = addMesh(g, new THREE.SphereGeometry(0.26, 20, 16), bodyMat, 0, 0.33, 0);
      body.scale.set(1.08, 0.96, 1.0);
      const wingMat = mat(0xffc98a);
      const wingL = addMesh(g, new THREE.SphereGeometry(0.12, 10, 8), wingMat, -0.30, 0.36, -0.02);
      wingL.scale.set(1.4, 0.35, 0.7);
      wingL.rotation.z = 0.45;
      const wingR = addMesh(g, new THREE.SphereGeometry(0.12, 10, 8), wingMat, 0.30, 0.36, -0.02);
      wingR.scale.set(1.4, 0.35, 0.7);
      wingR.rotation.z = -0.45;
      g.userData.wingL = wingL;
      g.userData.wingR = wingR;
      addWalkFeet(g, footMat, 0.06, 0.13, 1.0, 0.5, 1.22);
      addTrackEyes(g, 0.38, 0.23, 0.11, 0.088, 0.04);
      const browL = addMesh(g, new THREE.BoxGeometry(0.12, 0.026, 0.03), dark, -0.12, 0.47, 0.23);
      browL.rotation.z = 0.48;
      const browR = addMesh(g, new THREE.BoxGeometry(0.12, 0.026, 0.03), dark, 0.12, 0.47, 0.23);
      browR.rotation.z = -0.48;
      addMesh(g, new THREE.SphereGeometry(0.05, 10, 8), mouth, 0, 0.23, 0.25).scale.set(1.3, 0.7, 0.45);
      addMesh(g, new THREE.BoxGeometry(0.05, 0.018, 0.02), mat(0xffffff), 0, 0.245, 0.28);
      return finishEnemy(g, bodyMat, footMat, false);
    }

    if (kind === 'dahl') {
      const body = addMesh(g, new THREE.SphereGeometry(0.28, 20, 16), bodyMat, 0, 0.30, 0);
      body.scale.set(1.12, 0.86, 1.08);
      addMesh(g, new THREE.ConeGeometry(0.035, 0.10, 6), footMat, -0.10, 0.54, 0);
      addMesh(g, new THREE.ConeGeometry(0.035, 0.10, 6), footMat, 0.10, 0.54, 0);
      addWalkFeet(g, footMat, 0.055, 0.14, 1.05, 0.5, 1.15);
      addTrackEyes(g, 0.34, 0.24, 0.12, 0.095, 0.028);
      addMesh(g, new THREE.SphereGeometry(0.018, 8, 6), dark, 0, 0.22, 0.28);
      return finishEnemy(g, bodyMat, footMat, false);
    }

    // ballom（默认）：圆滚 + 天线 + 半睁眼 + 笑嘴
    const body = addMesh(g, new THREE.SphereGeometry(0.28, 20, 16), bodyMat, 0, 0.33, 0);
    body.scale.set(1.02, 1.0, 1.0);
    addMesh(g, new THREE.CylinderGeometry(0.012, 0.014, 0.18, 6), footMat, 0, 0.62, 0);
    addMesh(g, new THREE.SphereGeometry(0.048, 8, 6), mat(0xffd23f, { emissive: 0xffd23f, emissiveIntensity: 0.6 }), 0, 0.73, 0);
    addWalkFeet(g, footMat, 0.06, 0.13, 1.0, 0.52, 1.2);
    addTrackEyes(g, 0.38, 0.24, 0.11, 0.088, 0.038);
    const lidL = addMesh(g, new THREE.SphereGeometry(0.09, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), bodyMat, -0.11, 0.40, 0.24);
    lidL.scale.set(1.05, 0.45, 0.7);
    const lidR = addMesh(g, new THREE.SphereGeometry(0.09, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), bodyMat, 0.11, 0.40, 0.24);
    lidR.scale.set(1.05, 0.45, 0.7);
    const smile = addMesh(g, new THREE.TorusGeometry(0.05, 0.01, 6, 12, Math.PI), mouth, 0, 0.23, 0.27);
    smile.rotation.x = Math.PI;
    return finishEnemy(g, bodyMat, footMat, false);
  }

  /* ---------- 炸弹（黑球 + 金属顶盖 + 缠绕引信；遥控弹蓝色 + 红灯闪烁） ---------- */
  function makeBombMesh(remote) {
    const g = new THREE.Group();
    const bombMat = mat(remote ? COLORS.bombRemote : COLORS.bomb);
    const metal = mat(0x8a909c, { emissive: 0x2a2e36, emissiveIntensity: 0.2 });
    const body = addMesh(g, new THREE.SphereGeometry(0.30, 22, 16), bombMat, 0, 0.30, 0);
    body.scale.y = 0.96;
    addMesh(g, new THREE.CylinderGeometry(0.09, 0.11, 0.07, 12), metal, 0, 0.58, 0);
    addMesh(g, new THREE.TorusGeometry(0.10, 0.016, 8, 16), metal, 0, 0.545, 0).rotation.x = Math.PI / 2;
    const hl = addMesh(g, new THREE.SphereGeometry(0.08, 8, 6), mat(0xffffff, { transparent: true, opacity: 0.5 }), -0.11, 0.42, 0.14);
    hl.scale.z = 0.3;
    addMesh(g, new THREE.SphereGeometry(0.035, 8, 6), mat(0xffffff, { transparent: true, opacity: 0.28 }), 0.10, 0.36, 0.18).scale.z = 0.35;
    const fuseMat = mat(0x7a5230);
    for (let i = 0; i < 5; i++) {
      const a = i * 0.55;
      addMesh(g, new THREE.SphereGeometry(0.018, 6, 6), fuseMat, 0.04 + Math.sin(a) * 0.03, 0.62 + i * 0.028, Math.cos(a) * 0.03);
    }
    let spark;
    if (remote) {
      spark = addMesh(g, new THREE.SphereGeometry(0.055, 8, 6), mat(0xff5a5a, { emissive: 0xff5a5a, emissiveIntensity: 1 }), 0.06, 0.78, 0);
    } else {
      spark = addMesh(g, new THREE.SphereGeometry(0.065, 8, 6), mat(0xffb02e, { emissive: 0xffb02e, emissiveIntensity: 1 }), 0.06, 0.78, 0);
      addMesh(g, new THREE.SphereGeometry(0.03, 6, 6), mat(0xfff2b0, { emissive: 0xffe873, emissiveIntensity: 0.8 }), 0.09, 0.80, 0.02);
    }
    g.userData.spark = spark;
    g.userData.flashMats = [bombMat];
    return g;
  }

  /* ---------- 道具徽章（朝向镜头的程序化 Canvas 图标贴图） ----------
     底板形状 / 底色 / 描边按类型区分（不再一律白圆包裹：俯视远看一眼可辨）。
     分类编码：强化橙黄 · 特技蓝紫 · 生存红粉 · 奖励金边；S/I 用深底托亮图标 */
  const PU_BADGE = {
    B: { shape: 'circle',  bg: '#faf3df', edge: '#c0392b' },  // 炸弹+1
    F: { shape: 'hex',     bg: '#fff3dd', edge: '#e06a10' },  // 火力+1
    S: { shape: 'tri',     bg: '#2b2b33', edge: '#ffd23f' },  // 速度+1（黄闪电压深底）
    R: { shape: 'rsquare', bg: '#e2fbf1', edge: '#0e8a62' },  // 遥控
    W: { shape: 'square',  bg: '#dde6ef', edge: '#41617e' },  // 软砖穿行
    P: { shape: 'diamond', bg: '#e3f4f9', edge: '#187486' },  // 弹上通行
    V: { shape: 'shield',  bg: '#2f6bff', edge: '#eef2ff' },  // 免火（白盾压蓝底）
    C: { shape: 'pent',    bg: '#fdfdfd', edge: '#a85f12' },  // 时钟冻结
    L: { shape: 'rsquare', bg: '#ffeff3', edge: '#e8386a' },  // 生命+1
    K: { shape: 'diamond', bg: '#ffe9e9', edge: '#d03040' },  // 拳套踢弹
    X: { shape: 'hex',     bg: '#eaf4ff', edge: '#2270b8' },  // 穿刺弹
    I: { shape: 'circle',  bg: '#2b2b33', edge: '#ffd23f' },  // 无敌星星（金星压深底）
    G: { shape: 'oct',     bg: '#fffbef', edge: '#d99a12' },  // 金币
    H: { shape: 'square',  bg: '#e84555', edge: '#ffffff' },  // 血包（白十字盒压红底）
  };

  const PU_ICON_DRAW = {
    B: (c, s) => {
      c.fillStyle = '#2b2b33';
      c.beginPath(); c.arc(s / 2, s * 0.58, s * 0.26, 0, Math.PI * 2); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.55)';
      c.beginPath(); c.arc(s * 0.42, s * 0.5, s * 0.07, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#7a5230'; c.lineWidth = s * 0.05;
      c.beginPath(); c.moveTo(s / 2, s * 0.34); c.quadraticCurveTo(s * 0.6, s * 0.22, s * 0.68, s * 0.26); c.stroke();
    },
    F: (c, s) => {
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
    S: (c, s) => {
      c.fillStyle = '#ffd23f';
      c.beginPath();
      c.moveTo(s * 0.56, s * 0.18); c.lineTo(s * 0.3, s * 0.55);
      c.lineTo(s * 0.46, s * 0.55); c.lineTo(s * 0.4, s * 0.84);
      c.lineTo(s * 0.72, s * 0.44); c.lineTo(s * 0.54, s * 0.44);
      c.closePath(); c.fill();
    },
    R: (c, s) => {
      c.strokeStyle = '#1ec98a'; c.lineWidth = s * 0.08;
      c.beginPath(); c.arc(s / 2, s / 2, s * 0.24, 0, Math.PI * 2); c.stroke();
      c.fillStyle = '#1ec98a';
      c.beginPath(); c.arc(s / 2, s / 2, s * 0.1, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#ff5a5a';
      c.fillRect(s * 0.62, s * 0.24, s * 0.12, s * 0.24);
    },
    W: (c, s) => {
      c.fillStyle = '#5a7a9a';
      roundRectOn(c, s * 0.22, s * 0.4, s * 0.56, s * 0.3, s * 0.06); c.fill();
      c.fillStyle = '#c5d4e8';
      roundRectOn(c, s * 0.28, s * 0.46, s * 0.18, s * 0.2, s * 0.04); c.fill();
      roundRectOn(c, s * 0.52, s * 0.46, s * 0.18, s * 0.2, s * 0.04); c.fill();
    },
    P: (c, s) => {
      c.fillStyle = '#2b2b33';
      c.beginPath(); c.arc(s / 2, s * 0.55, s * 0.2, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#7ee0ff'; c.lineWidth = s * 0.05;
      c.beginPath(); c.arc(s / 2, s * 0.55, s * 0.28, 0, Math.PI * 2); c.stroke();
    },
    V: (c, s) => {
      c.fillStyle = '#e8e8f0';
      roundRectOn(c, s * 0.26, s * 0.32, s * 0.48, s * 0.4, s * 0.08); c.fill();
      c.fillStyle = '#ff6b6b';
      c.fillRect(s * 0.32, s * 0.48, s * 0.36, s * 0.07);
      c.fillStyle = '#2f6bff';
      c.beginPath(); c.arc(s / 2, s * 0.63, s * 0.07, 0, Math.PI * 2); c.fill();
    },
    C: (c, s) => {
      c.fillStyle = '#ffe873';
      c.beginPath(); c.arc(s / 2, s / 2, s * 0.28, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#a85f12'; c.lineWidth = s * 0.05;
      c.beginPath(); c.arc(s / 2, s / 2, s * 0.28, 0, Math.PI * 2); c.stroke();
      c.beginPath(); c.moveTo(s / 2, s / 2); c.lineTo(s / 2, s * 0.32); c.stroke();
      c.beginPath(); c.moveTo(s / 2, s / 2); c.lineTo(s * 0.64, s * 0.56); c.stroke();
    },
    L: (c, s) => {
      c.fillStyle = '#ff5a7a';
      c.beginPath();
      c.moveTo(s / 2, s * 0.78);
      c.bezierCurveTo(s * 0.84, s * 0.52, s * 0.68, s * 0.24, s / 2, s * 0.42);
      c.bezierCurveTo(s * 0.32, s * 0.24, s * 0.16, s * 0.52, s / 2, s * 0.78);
      c.fill();
    },
    K: (c, s) => {
      c.strokeStyle = '#2b2b33';
      c.lineWidth = s * 0.05;
      for (let i = 0; i < 3; i++) {
        const y = s * (0.34 + i * 0.16);
        c.beginPath(); c.moveTo(s * 0.24, y); c.lineTo(s * 0.34, y); c.stroke();
      }
      c.fillStyle = '#e84545';
      c.beginPath(); c.arc(s * 0.58, s * 0.5, s * 0.20, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#f6c4b0';
      c.beginPath(); c.arc(s * 0.66, s * 0.40, s * 0.075, 0, Math.PI * 2); c.fill();
    },
    X: (c, s) => {
      c.fillStyle = '#2b2b33';
      c.beginPath(); c.arc(s * 0.44, s * 0.60, s * 0.19, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#7ee0ff'; c.lineWidth = s * 0.055;
      c.beginPath(); c.moveTo(s * 0.18, s * 0.30); c.lineTo(s * 0.76, s * 0.30); c.stroke();
      c.fillStyle = '#7ee0ff';
      c.beginPath();
      c.moveTo(s * 0.84, s * 0.30); c.lineTo(s * 0.68, s * 0.21); c.lineTo(s * 0.68, s * 0.39);
      c.closePath(); c.fill();
    },
    I: (c, s) => {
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
    G: (c, s) => {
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
    H: (c, s) => {
      c.fillStyle = '#f4f7fb';
      roundRectOn(c, s * 0.24, s * 0.28, s * 0.52, s * 0.46, s * 0.08); c.fill();
      c.strokeStyle = '#c23a4a'; c.lineWidth = s * 0.045;
      roundRectOn(c, s * 0.24, s * 0.28, s * 0.52, s * 0.46, s * 0.08); c.stroke();
      c.fillStyle = '#e84555';
      c.fillRect(s * 0.44, s * 0.36, s * 0.12, s * 0.30);
      c.fillRect(s * 0.35, s * 0.45, s * 0.30, s * 0.12);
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

  /** 底板路径：n 边正多边形（rot 为起点角，顶点朝上取 -π/2） */
  function polyPlate(c, s, n, rot) {
    const R = s * 0.46;
    c.beginPath();
    for (let i = 0; i < n; i++) {
      const a = rot + (i / n) * Math.PI * 2;
      const px = s / 2 + Math.cos(a) * R, py = s / 2 + Math.sin(a) * R;
      if (i) c.lineTo(px, py); else c.moveTo(px, py);
    }
    c.closePath();
  }

  /** 底板路径：按类型形状（居中，约占 0.92s） */
  function platePath(c, s, shape) {
    if (shape === 'circle') {
      c.beginPath(); c.arc(s / 2, s / 2, s * 0.46, 0, Math.PI * 2);
    } else if (shape === 'rsquare' || shape === 'square') {
      roundRectOn(c, s * 0.05, s * 0.05, s * 0.9, s * 0.9, shape === 'square' ? s * 0.06 : s * 0.16);
    } else if (shape === 'diamond') {
      polyPlate(c, s, 4, -Math.PI / 2);
    } else if (shape === 'hex') {
      polyPlate(c, s, 6, -Math.PI / 2);
    } else if (shape === 'pent') {
      polyPlate(c, s, 5, -Math.PI / 2);
    } else if (shape === 'oct') {
      polyPlate(c, s, 8, Math.PI / 8);
    } else if (shape === 'tri') {
      c.beginPath();
      c.moveTo(s * 0.5, s * 0.1);
      c.lineTo(s * 0.88, s * 0.84);
      c.lineTo(s * 0.12, s * 0.84);
      c.closePath();
    } else if (shape === 'shield') {
      c.beginPath();
      c.moveTo(s * 0.06, s * 0.12);
      c.lineTo(s * 0.94, s * 0.12);
      c.quadraticCurveTo(s * 0.94, s * 0.66, s * 0.5, s * 0.86);
      c.quadraticCurveTo(s * 0.06, s * 0.66, s * 0.06, s * 0.12);
      c.closePath();
    }
  }

  const puTexCache = {};
  function puTexture(type) {
    if (puTexCache[type]) return puTexCache[type];
    const size = 96;
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const c = cv.getContext('2d');
    const st = PU_BADGE[type] || { shape: 'circle', bg: '#ffffff', edge: '#14182a' };
    platePath(c, size, st.shape);
    c.fillStyle = st.bg; c.fill();
    platePath(c, size, st.shape);
    c.strokeStyle = st.edge; c.lineWidth = size * 0.05; c.stroke();
    const draw = PU_ICON_DRAW[type];
    if (draw) draw(c, size);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    puTexCache[type] = tex;
    return tex;
  }

  function powerupIconURL(type) {
    const tex = puTexture(type);
    const cv = tex && tex.image;
    return cv && typeof cv.toDataURL === 'function' ? cv.toDataURL() : '';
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
    // 地面光环跟随类型描边色：远看地上光圈也能分辨道具类别
    const edge = (PU_BADGE[type] || {}).edge || '#ffe873';
    const halo = new THREE.Mesh(
      new THREE.RingGeometry(0.24, 0.34, 24),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(edge), transparent: true, opacity: 0.55, side: THREE.DoubleSide })
    );
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.02;
    g.add(halo);
    g.userData.badge = badge;
    g.userData.halo = halo;
    return g;
  }

  /* ---------- Boss（每轮一种造型：5 种巨型怪按轮次循环，配色取 bossPalette 同序绑定） ----------
     剪影差异化：熔岩魔像（独眼方岩·赤红）/ 暗夜蝠魔（展翼悬浮·暗紫）/ 深渊海妖（穹顶触手·深蓝）/
     荆棘魔王（环身尖刺·墨绿）/ 鎏金巨像（装甲核心·鎏金）。
     渲染层契约由 bossContract 统一填充：footL/footR 行走摆动、handL/handR(+handLz/handRz)
     臂摆、bodyMat/baseColor 冻结还原、flashMats 狂暴发光、barY 血条挂点（各造型身高不同，
     scene.js 优先取该值，缺省回退 BOSS_BAR_Y）；瞳孔（pupils/pupilRest）数量不限，
     aimEnemyPupils 按数组长度遍历 */

  /** 统一填充 scene.js 依赖的 Boss userData 契约 */
  function bossContract(g, pal, bodyMat, darkMat, barY, footL, footR, handL, handR) {
    g.userData.footL = footL || null;
    g.userData.footR = footR || null;
    g.userData.handL = handL || null;
    g.userData.handR = handR || null;
    if (handL) g.userData.handLz = handL.position.z;
    if (handR) g.userData.handRz = handR.position.z;
    g.userData.transparent = false;
    g.userData.flashMats = [bodyMat, darkMat];
    g.userData.bodyMat = bodyMat;
    g.userData.baseColor = pal.body;
    g.userData.barY = barY;
    return g;
  }

  /* 轮 1 · 熔岩魔像（赤红）：方岩巨躯 + 独眼竖瞳 + 岩肩甲 + 熔岩炉口 + 跺步平脚 */
  function makeBossGolem(pal) {
    const g = new THREE.Group();
    const bodyMat = mat(pal.body);
    const darkMat = mat(pal.dark);
    const lavaMat = mat(pal.belly, { emissive: 0xff5a10, emissiveIntensity: 0.5 });

    // 方桶巨躯（缩放球体近似方岩）+ 发光熔岩腹甲 + 深色裂纹
    const body = addMesh(g, new THREE.SphereGeometry(0.82, 20, 16), bodyMat, 0, 1.02, 0);
    body.scale.set(1.22, 1.02, 1.0);
    const belly = addMesh(g, new THREE.SphereGeometry(0.5, 16, 12), lavaMat, 0, 0.72, 0.58);
    belly.scale.set(1.15, 0.62, 0.4);
    addMesh(g, new THREE.BoxGeometry(0.09, 0.3, 0.07), darkMat, -0.18, 0.72, 0.75);
    addMesh(g, new THREE.BoxGeometry(0.08, 0.22, 0.07), darkMat, 0.16, 0.66, 0.75);

    // 独眼（白色大眼 + 竖长瞳，仅 1 颗瞳孔）+ 石眉横梁
    const eye = addMesh(g, new THREE.SphereGeometry(0.3, 18, 14), mat(0xf5f2e8), 0, 1.4, 0.6);
    eye.scale.set(1, 1, 0.6);
    const pupil = addMesh(g, new THREE.SphereGeometry(0.115, 10, 8), mat(0x1a1420), 0, 1.4, 0.78);
    pupil.scale.set(0.62, 1.4, 0.5);
    g.userData.pupils = [pupil];
    g.userData.pupilRest = [[0, 1.4, 0.78]];
    addMesh(g, new THREE.BoxGeometry(0.78, 0.12, 0.14), darkMat, 0, 1.68, 0.58);

    // 熔岩炉口（吐弹口，位于独眼与腹甲之间）
    addMesh(g, new THREE.BoxGeometry(0.58, 0.16, 0.14),
      mat(0x2a0d06, { emissive: 0xff4a08, emissiveIntensity: 0.7 }), 0, 1.06, 0.78);

    // 头顶短钝岩角 ×2
    const hornL = addMesh(g, new THREE.ConeGeometry(0.14, 0.38, 6), darkMat, -0.36, 1.9, -0.02);
    hornL.rotation.z = 0.6;
    const hornR = addMesh(g, new THREE.ConeGeometry(0.14, 0.38, 6), darkMat, 0.36, 1.9, -0.02);
    hornR.rotation.z = -0.6;

    // 岩石肩甲 + 粗短垂臂
    const shoL = addMesh(g, new THREE.SphereGeometry(0.27, 12, 10), darkMat, -0.98, 1.28, 0);
    shoL.scale.set(1.05, 0.75, 0.95);
    const shoR = addMesh(g, new THREE.SphereGeometry(0.27, 12, 10), darkMat, 0.98, 1.28, 0);
    shoR.scale.set(1.05, 0.75, 0.95);
    const armL = addMesh(g, new THREE.SphereGeometry(0.2, 12, 10), bodyMat, -1.02, 0.8, 0.08);
    armL.scale.set(0.85, 1.3, 0.85);
    const armR = addMesh(g, new THREE.SphereGeometry(0.2, 12, 10), bodyMat, 1.02, 0.8, 0.08);
    armR.scale.set(0.85, 1.3, 0.85);

    // 跺步大平脚（行走摆动挂点；z 基线 0.08 与渲染层摆动基准一致）
    const footL = addMesh(g, new THREE.SphereGeometry(0.3, 14, 12), darkMat, -0.45, 0.15, 0.08);
    footL.scale.set(1.15, 0.5, 1.5);
    const footR = addMesh(g, new THREE.SphereGeometry(0.3, 14, 12), darkMat, 0.45, 0.15, 0.08);
    footR.scale.set(1.15, 0.5, 1.5);

    return bossContract(g, pal, bodyMat, darkMat, 2.3, footL, footR, armL, armR);
  }

  /* 轮 2 · 暗夜蝠魔（暗紫）：瘦长悬浮躯 + 展开三角蝠翼 + 后掠弯角 + 獠牙 + 悬垂小脚 */
  function makeBossBat(pal) {
    const g = new THREE.Group();
    const bodyMat = mat(pal.body);
    const darkMat = mat(pal.dark);
    const bellyMat = mat(pal.belly);

    // 瘦长倒梨形躯干（重心高、下身收窄 → 悬浮感）+ 浅色胸腹
    const body = addMesh(g, new THREE.SphereGeometry(0.55, 20, 16), bodyMat, 0, 1.3, 0);
    body.scale.set(1.0, 1.45, 0.92);
    const belly = addMesh(g, new THREE.SphereGeometry(0.32, 16, 12), bellyMat, 0, 1.1, 0.34);
    belly.scale.set(1.0, 1.2, 0.6);

    // 大蝠翼（两侧三角膜翼，尖端外撇朝下；handL/R 摆动模拟扇翼）
    const wingL = addMesh(g, new THREE.ConeGeometry(0.62, 1.35, 3), darkMat, -0.85, 1.62, -0.02);
    wingL.rotation.z = Math.PI / 2 + 0.35;
    wingL.scale.z = 0.1;
    const wingR = addMesh(g, new THREE.ConeGeometry(0.62, 1.35, 3), darkMat, 0.85, 1.62, -0.02);
    wingR.rotation.z = -Math.PI / 2 - 0.35;
    wingR.scale.z = 0.1;

    // 圆头 + 后掠弯角 ×2
    const head = addMesh(g, new THREE.SphereGeometry(0.33, 18, 14), bodyMat, 0, 1.92, 0.1);
    head.scale.set(1.0, 0.95, 0.95);
    const hornL = addMesh(g, new THREE.ConeGeometry(0.09, 0.48, 6), darkMat, -0.2, 2.3, -0.12);
    hornL.rotation.set(-0.5, 0, 0.45);
    const hornR = addMesh(g, new THREE.ConeGeometry(0.09, 0.48, 6), darkMat, 0.2, 2.3, -0.12);
    hornR.rotation.set(-0.5, 0, -0.45);

    // 大眼 + 怒眉
    addTrackEyes(g, 1.94, 0.36, 0.13, 0.1, 0.048);
    const browL = addMesh(g, new THREE.BoxGeometry(0.2, 0.05, 0.07), mat(0x1a1420), -0.13, 2.1, 0.42);
    browL.rotation.z = 0.45;
    const browR = addMesh(g, new THREE.BoxGeometry(0.2, 0.05, 0.07), mat(0x1a1420), 0.13, 2.1, 0.42);
    browR.rotation.z = -0.45;

    // 小嘴 + 獠牙 ×2（吐弹的嘴）
    addMesh(g, new THREE.SphereGeometry(0.1, 10, 8), mat(0x2a1030), 0, 1.74, 0.4);
    addMesh(g, new THREE.ConeGeometry(0.032, 0.1, 5), mat(0xffffff), -0.09, 1.68, 0.42).rotation.x = Math.PI;
    addMesh(g, new THREE.ConeGeometry(0.032, 0.1, 5), mat(0xffffff), 0.09, 1.68, 0.42).rotation.x = Math.PI;

    // 细尾尖刺（身后）
    const tail = addMesh(g, new THREE.ConeGeometry(0.07, 0.5, 5), darkMat, 0, 1.2, -0.6);
    tail.rotation.x = Math.PI / 2 + 0.35;

    // 悬垂小脚（行走摆动挂点）
    const footL = addMesh(g, new THREE.SphereGeometry(0.12, 10, 8), darkMat, -0.22, 0.5, 0.08);
    footL.scale.set(0.9, 1.3, 0.9);
    const footR = addMesh(g, new THREE.SphereGeometry(0.12, 10, 8), darkMat, 0.22, 0.5, 0.08);
    footR.scale.set(0.9, 1.3, 0.9);

    return bossContract(g, pal, bodyMat, darkMat, 2.55, footL, footR, wingL, wingR);
  }

  /* 轮 3 · 深渊海妖（深蓝）：穹顶头罩 + 大双眼 + 喙口 + 六触手（前两根随行走摆动） */
  function makeBossKraken(pal) {
    const g = new THREE.Group();
    const bodyMat = mat(pal.body);
    const darkMat = mat(pal.dark);
    const bellyMat = mat(pal.belly);

    // 圆顶头罩（章鱼 mantle）+ 头顶浅色斑纹
    const dome = addMesh(g, new THREE.SphereGeometry(0.75, 22, 16), bodyMat, 0, 1.32, 0);
    dome.scale.set(1.18, 1.0, 1.08);
    const spot = addMesh(g, new THREE.SphereGeometry(0.3, 12, 10), bellyMat, 0, 1.88, -0.3);
    spot.scale.set(1.5, 0.45, 1.0);

    // 大双眼 + 怒眉
    addTrackEyes(g, 1.22, 0.72, 0.28, 0.16, 0.07);
    const browL = addMesh(g, new THREE.BoxGeometry(0.26, 0.06, 0.08), mat(0x1a1420), -0.28, 1.44, 0.74);
    browL.rotation.z = 0.4;
    const browR = addMesh(g, new THREE.BoxGeometry(0.26, 0.06, 0.08), mat(0x1a1420), 0.28, 1.44, 0.74);
    browR.rotation.z = -0.4;

    // 喙状嘴（尖端朝前，吐弹的嘴）
    const beak = addMesh(g, new THREE.ConeGeometry(0.17, 0.3, 8), darkMat, 0, 0.88, 0.6);
    beak.rotation.x = Math.PI / 2;

    // 六触手：锥体下垂外撇（左侧 tilt 取正使尖端朝外）+ 末端卷球（前两根为行走摆动挂点）
    function tentacle(x, z, tilt) {
      const t = addMesh(g, new THREE.ConeGeometry(0.15, 0.85, 8), bodyMat, x, 0.6, z);
      t.rotation.set(Math.PI, 0, tilt);
      addMesh(g, new THREE.SphereGeometry(0.1, 8, 6), darkMat, x - Math.sin(tilt) * 0.4, 0.17, z + 0.1);
      return t;
    }
    const footL = tentacle(-0.42, 0.08, 0.25);    // 前左（摆动）
    const footR = tentacle(0.42, 0.08, -0.25);    // 前右（摆动）
    tentacle(-0.72, -0.25, 0.45);
    tentacle(0.72, -0.25, -0.45);
    tentacle(-0.3, -0.62, 0.15);
    tentacle(0.3, -0.62, -0.15);

    return bossContract(g, pal, bodyMat, darkMat, 2.35, footL, footR);
  }

  /* 轮 4 · 荆棘魔王（墨绿）：环身尖刺的棘球 + 顶冠刺圈 + 獠牙大口 + V 形根须脚 */
  function makeBossThorn(pal) {
    const g = new THREE.Group();
    const bodyMat = mat(pal.body);
    const darkMat = mat(pal.dark);
    const bellyMat = mat(pal.belly);

    // 棘球身 + 浅色腹甲
    const body = addMesh(g, new THREE.SphereGeometry(0.75, 20, 16), bodyMat, 0, 1.15, 0);
    body.scale.set(1.12, 1.15, 1.06);
    const belly = addMesh(g, new THREE.SphereGeometry(0.42, 16, 12), bellyMat, 0, 0.82, 0.56);
    belly.scale.set(1.0, 0.85, 0.5);

    // 环身尖刺两圈：中圈 10 根水平外指，上圈 8 根统一斜上外指
    // （rotation.set(0, a, -(π/2-φ)) 经 Ry(a)·Rz(θ) 复合后锥尖统一朝外且上翘 φ）
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const s = addMesh(g, new THREE.ConeGeometry(0.09, 0.34, 5), darkMat,
        Math.cos(a) * 0.82, 1.12, Math.sin(a) * 0.78);
      s.rotation.set(0, a, -Math.PI / 2);
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const s = addMesh(g, new THREE.ConeGeometry(0.08, 0.3, 5), darkMat,
        Math.cos(a) * 0.66, 1.62, Math.sin(a) * 0.62);
      s.rotation.set(0, a, -Math.PI / 2 + 0.35);
    }

    // 顶冠刺圈（5 根朝上）+ 中央主刺
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      addMesh(g, new THREE.ConeGeometry(0.07, 0.32, 5), darkMat,
        Math.cos(a) * 0.3, 2.05, Math.sin(a) * 0.28);
    }
    addMesh(g, new THREE.ConeGeometry(0.1, 0.45, 6), darkMat, 0, 2.18, 0);

    // 怒眼 + 獠牙大口
    addTrackEyes(g, 1.38, 0.7, 0.22, 0.14, 0.062);
    const browL = addMesh(g, new THREE.BoxGeometry(0.22, 0.055, 0.08), mat(0x1a1420), -0.22, 1.58, 0.68);
    browL.rotation.z = 0.4;
    const browR = addMesh(g, new THREE.BoxGeometry(0.22, 0.055, 0.08), mat(0x1a1420), 0.22, 1.58, 0.68);
    browR.rotation.z = -0.4;
    const maw = addMesh(g, new THREE.SphereGeometry(0.22, 14, 10), mat(0x14300f), 0, 1.0, 0.68);
    maw.scale.set(1.4, 0.62, 0.5);
    addMesh(g, new THREE.ConeGeometry(0.04, 0.11, 5), mat(0xffffff), -0.13, 1.09, 0.8).rotation.x = Math.PI;
    addMesh(g, new THREE.ConeGeometry(0.04, 0.11, 5), mat(0xffffff), 0.13, 1.09, 0.8).rotation.x = Math.PI;

    // V 形根须脚（外撇圆柱，行走摆动挂点）
    const footL = addMesh(g, new THREE.CylinderGeometry(0.12, 0.08, 0.6, 8), darkMat, -0.5, 0.3, 0.08);
    footL.rotation.z = 0.55;
    const footR = addMesh(g, new THREE.CylinderGeometry(0.12, 0.08, 0.6, 8), darkMat, 0.5, 0.3, 0.08);
    footR.rotation.z = -0.55;

    return bossContract(g, pal, bodyMat, darkMat, 2.55, footL, footR);
  }

  /* 轮 5 · 鎏金巨像（鎏金）：圆柱装甲躯干 + 发光核心 + 金冠头 + 监视器横缝眼 + 金属方脚 */
  function makeBossColossus(pal) {
    const g = new THREE.Group();
    const bodyMat = mat(pal.body);
    const darkMat = mat(pal.dark);
    const coreMat = mat(pal.belly, { emissive: pal.belly, emissiveIntensity: 0.55 });

    // 圆柱装甲躯干 + 上下装甲环
    addMesh(g, new THREE.CylinderGeometry(0.55, 0.74, 1.2, 16), bodyMat, 0, 1.12, 0);
    addMesh(g, new THREE.CylinderGeometry(0.76, 0.8, 0.14, 16), darkMat, 0, 0.56, 0);
    addMesh(g, new THREE.CylinderGeometry(0.6, 0.58, 0.12, 16), darkMat, 0, 1.72, 0);

    // 胸口发光核心 + 护罩圈（吐弹口）
    addMesh(g, new THREE.SphereGeometry(0.2, 14, 12), coreMat, 0, 1.26, 0.58);
    addMesh(g, new THREE.TorusGeometry(0.24, 0.035, 8, 16), darkMat, 0, 1.26, 0.58);

    // 小圆头 + 金冠三尖（无瞳孔：横缝监视器眼代替）
    const head = addMesh(g, new THREE.SphereGeometry(0.3, 16, 12), bodyMat, 0, 2.0, 0.05);
    head.scale.set(1.05, 0.9, 0.95);
    addMesh(g, new THREE.BoxGeometry(0.44, 0.07, 0.07),
      mat(0x301a04, { emissive: pal.belly, emissiveIntensity: 0.8 }), 0, 2.02, 0.32);
    addMesh(g, new THREE.ConeGeometry(0.07, 0.3, 5), darkMat, -0.2, 2.4, 0);
    addMesh(g, new THREE.ConeGeometry(0.09, 0.42, 5), darkMat, 0, 2.46, 0);
    addMesh(g, new THREE.ConeGeometry(0.07, 0.3, 5), darkMat, 0.2, 2.4, 0);

    // 肩甲方块 + 活塞臂（上臂圆柱 + 腕球）
    addMesh(g, new THREE.BoxGeometry(0.34, 0.24, 0.36), darkMat, -0.82, 1.58, 0);
    addMesh(g, new THREE.BoxGeometry(0.34, 0.24, 0.36), darkMat, 0.82, 1.58, 0);
    const armL = addMesh(g, new THREE.CylinderGeometry(0.13, 0.16, 0.72, 10), bodyMat, -0.86, 1.0, 0.08);
    const armR = addMesh(g, new THREE.CylinderGeometry(0.13, 0.16, 0.72, 10), bodyMat, 0.86, 1.0, 0.08);
    addMesh(g, new THREE.SphereGeometry(0.17, 12, 10), darkMat, -0.86, 0.6, 0.08);
    addMesh(g, new THREE.SphereGeometry(0.17, 12, 10), darkMat, 0.86, 0.6, 0.08);

    // 金属方脚（扁盒，行走摆动挂点）
    const footL = addMesh(g, new THREE.BoxGeometry(0.5, 0.24, 0.68), darkMat, -0.42, 0.14, 0.08);
    const footR = addMesh(g, new THREE.BoxGeometry(0.5, 0.24, 0.68), darkMat, 0.42, 0.14, 0.08);

    return bossContract(g, pal, bodyMat, darkMat, 2.7, footL, footR, armL, armR);
  }

  /** 按轮次取造型（tier-1 对 5 取模；造型与 bossPalette 配色同序绑定，前 5 轮互不相同） */
  const BOSS_FORMS = [
    makeBossGolem,    // 轮 1 · 赤红 · 熔岩魔像
    makeBossBat,      // 轮 2 · 暗紫 · 暗夜蝠魔
    makeBossKraken,   // 轮 3 · 深蓝 · 深渊海妖
    makeBossThorn,    // 轮 4 · 墨绿 · 荆棘魔王
    makeBossColossus, // 轮 5 · 鎏金 · 鎏金巨像
  ];
  function makeBossMesh(tier) {
    const i = (Math.max(1, tier | 0) - 1) % BOSS_FORMS.length;
    const g = BOSS_FORMS[i](COLORS.bossPalette[i % COLORS.bossPalette.length]);
    g.userData.formId = i;   // 造型编号：冒烟测试据此验证「轮次 → 造型」差异化与循环
    return g;
  }

  /* ---------- 出口门 ---------- */
  function makeExitMesh() {
    const g = new THREE.Group();
    const frameMat = mat(0x2a3144);
    const stepMat = mat(0x3d465c);
    const trimMat = mat(0xc9b06a, { emissive: 0x5a4810, emissiveIntensity: 0.25 });
    addMesh(g, new THREE.BoxGeometry(0.78, 0.06, 0.42), stepMat, 0, 0.03, 0.06);
    addMesh(g, new THREE.BoxGeometry(0.62, 0.05, 0.28), stepMat, 0, 0.08, 0.02);
    addMesh(g, new THREE.BoxGeometry(0.14, 0.9, 0.14), frameMat, -0.36, 0.50, 0);
    addMesh(g, new THREE.BoxGeometry(0.14, 0.9, 0.14), frameMat, 0.36, 0.50, 0);
    addMesh(g, new THREE.TorusGeometry(0.36, 0.07, 10, 20, Math.PI), frameMat, 0, 0.95, 0);
    addMesh(g, new THREE.TorusGeometry(0.36, 0.018, 8, 20, Math.PI), trimMat, 0, 0.95, 0.04);
    addMesh(g, new THREE.BoxGeometry(0.18, 0.06, 0.10), trimMat, 0, 1.30, 0);
    const doorMat = new THREE.MeshBasicMaterial({ color: 0x7c89ab, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
    const door = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.86), doorMat);
    door.position.y = 0.50;
    g.add(door);
    addMesh(g, new THREE.SphereGeometry(0.035, 8, 6), trimMat, 0.22, 0.48, 0.04);
    addMesh(g, new THREE.TorusGeometry(0.04, 0.01, 6, 12), trimMat, 0.22, 0.48, 0.05);
    const starMat = new THREE.MeshBasicMaterial({ color: 0x9aa7c7, side: THREE.DoubleSide });
    const star = new THREE.Mesh(new THREE.CircleGeometry(0.09, 5), starMat);
    star.position.y = 1.06;
    star.position.z = 0.03;
    g.add(star);
    g.userData.doorMat = doorMat;
    g.userData.starMat = starMat;
    return g;
  }

  /* ---------- 方向 → 朝向角（3D 版：世界 XZ 平面，dir 0=+X 右，1=+Z 下，2=-X 左，3=-Z 上） ---------- */
  function yawFromDir(dir) {
    return [Math.PI / 2, 0, -Math.PI / 2, Math.PI][dir & 3];
  }

  return {
    COLORS, mat, yawFromDir,
    makePlayerMesh, makeEnemyMesh, makeBossMesh, makeBombMesh,
    makePowerupMesh, makeExitMesh, powerupIconURL,
  };
})();
