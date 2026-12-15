// 程序化坦克 / 子弹 / 老鹰 / 道具（经典脚本，依赖全局 THREE）
"use strict";

const Tanks3D = (() => {
  const COLORS = {
    // 玩家：高饱和亮金 / 亮青，自带一点“发光底色”，与敌军暖红灰拉开
    p1: 0xffd84a, p2: 0x4ad8ff,
    // e1 灰玫 / e2 浅粉快车 / e3 紫火力 / e4 绯红重甲
    e1: 0xa87878, e2: 0xd4a090, e3: 0x7a5a9e, e4: 0xc04048,
    boss: 0xc04a55,
  };

  function mat(color, opts) {
    opts = opts || {};
    const rough = opts.roughness != null ? opts.roughness : 0.38;
    const metal = opts.metalness != null ? opts.metalness : 0.55;
    const shininess = Math.max(6, (1 - rough) * 80 * (0.35 + metal));
    const spec = (30 + metal * 190) / 255;
    return new THREE.MeshPhongMaterial({
      color,
      map: opts.map || null,
      normalMap: opts.normalMap || null,
      normalScale: opts.normalScale || new THREE.Vector2(0.8, 0.8),
      shininess,
      specular: new THREE.Color(spec, spec, spec),
      emissive: opts.emissive != null ? opts.emissive : 0x000000,
      emissiveIntensity: opts.emissiveIntensity != null ? opts.emissiveIntensity : 1,
      transparent: !!opts.transparent,
      opacity: opts.opacity != null ? opts.opacity : 1,
      flatShading: !!opts.flat,
    });
  }

  function cloneMats(root) {
    root.traverse((o) => {
      if (o.isMesh && o.material) {
        o.material = o.material.clone();
        if (o.material.emissive) {
          o.userData.baseEmissive = o.material.emissive.getHex();
          o.userData.baseEmissiveIntensity = o.material.emissiveIntensity;
        }
      }
    });
  }

  function yawFromDir(dir) {
    return [0, -Math.PI / 2, Math.PI, Math.PI / 2][dir & 3];
  }

  /** 炮口在局部 −Z 方向的伸出距离（未乘 boss scale）；子弹起点应对齐此值 */
  const MUZZLE_Z = 0.88;

  function addBox(parent, geo, material, x, y, z, rx, ry, rz) {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    if (rx) m.rotation.x = rx;
    if (ry) m.rotation.y = ry;
    if (rz) m.rotation.z = rz;
    parent.add(m);
    return m;
  }

  /**
   * 敌军四型外形差异（对齐经典坦克大战识别习惯）：
   * e1 普通 — 标准车体短炮
   * e2 快速 — 扁矮轻巧、短细炮
   * e3 火力 — 长粗炮 + 炮口制退器
   * e4 重甲 — 加厚装甲板 / 短粗炮 / 铆钉
   */
  function enemyVariant(kind) {
    if (kind === "e2") {
      return {
        trackW: 0.18, trackH: 0.28, trackL: 1.0, trackX: 0.38,
        hullW: 0.62, hullH: 0.16, hullL: 0.72, hullY: 0.26,
        upperW: 0.52, upperH: 0.1, upperL: 0.48,
        turretY: 0.5, turretR0: 0.18, turretR1: 0.22, turretH: 0.16,
        barrelLen: 0.48, barrelR0: 0.028, barrelR1: 0.04, muzzleZ: 0.72,
        muzzleR: 0.045, scale: 0.92, style: "fast",
      };
    }
    if (kind === "e3") {
      return {
        trackW: 0.22, trackH: 0.34, trackL: 1.08, trackX: 0.42,
        hullW: 0.74, hullH: 0.2, hullL: 0.8, hullY: 0.3,
        upperW: 0.64, upperH: 0.14, upperL: 0.55,
        turretY: 0.64, turretR0: 0.26, turretR1: 0.3, turretH: 0.24,
        barrelLen: 0.95, barrelR0: 0.055, barrelR1: 0.075, muzzleZ: 1.05,
        muzzleR: 0.095, scale: 1, style: "power",
      };
    }
    if (kind === "e4") {
      return {
        trackW: 0.26, trackH: 0.38, trackL: 1.12, trackX: 0.46,
        hullW: 0.82, hullH: 0.26, hullL: 0.86, hullY: 0.34,
        upperW: 0.72, upperH: 0.18, upperL: 0.6,
        turretY: 0.7, turretR0: 0.3, turretR1: 0.34, turretH: 0.28,
        barrelLen: 0.55, barrelR0: 0.06, barrelR1: 0.08, muzzleZ: 0.82,
        muzzleR: 0.09, scale: 1.08, style: "armor",
      };
    }
    // 玩家：略放大 + 更鼓的炮塔，轮廓上区别于 e1
    if (kind === "p1" || kind === "p2") {
      return {
        trackW: 0.24, trackH: 0.36, trackL: 1.1, trackX: 0.44,
        hullW: 0.78, hullH: 0.22, hullL: 0.84, hullY: 0.32,
        upperW: 0.68, upperH: 0.16, upperL: 0.58,
        turretY: 0.68, turretR0: 0.27, turretR1: 0.31, turretH: 0.26,
        barrelLen: 0.78, barrelR0: 0.05, barrelR1: 0.066, muzzleZ: 0.94,
        muzzleR: 0.078, scale: 1.06, style: "hero",
      };
    }
    // e1 / boss 默认轮廓
    return {
      trackW: 0.22, trackH: 0.34, trackL: 1.08, trackX: 0.42,
      hullW: 0.72, hullH: 0.2, hullL: 0.78, hullY: 0.3,
      upperW: 0.62, upperH: 0.14, upperL: 0.55,
      turretY: 0.62, turretR0: 0.24, turretR1: 0.28, turretH: 0.22,
      barrelLen: 0.7, barrelR0: 0.045, barrelR1: 0.06, muzzleZ: MUZZLE_Z,
      muzzleR: 0.07, scale: 1, style: kind[0] === "e" ? "basic" : "std",
    };
  }

  let armorTex = null;
  let armorNormal = null;
  let trackTex = null;
  let trackNormal = null;

  function tankHash(n) {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }

  function tankDataTex(size, fill, srgb) {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const ctx = c.getContext("2d");
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const v = fill(x, y, size);
        const i = (y * size + x) * 4;
        img.data[i] = v[0];
        img.data[i + 1] = v[1];
        img.data[i + 2] = v[2];
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  }

  function tankNormal(size, heightFn, strength) {
    const h = new Float32Array(size * size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) h[y * size + x] = heightFn(x, y, size);
    }
    const at = (x, y) => h[(((y % size) + size) % size) * size + (((x % size) + size) % size)];
    return tankDataTex(size, (x, y) => {
      const l = at(x - 1, y), r = at(x + 1, y);
      const u = at(x, y - 1), d = at(x, y + 1);
      let nx = (l - r) * strength;
      let ny = (u - d) * strength;
      const nz = 1;
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      return [(nx * inv * 0.5 + 0.5) * 255, (ny * inv * 0.5 + 0.5) * 255, (nz * inv * 0.5 + 0.5) * 255];
    }, false);
  }

  function ensureTankTextures() {
    if (armorTex) return;
    const S = 256;
    function panel(px, py) {
      const gx = (px * 4) % 1;
      const gy = (py * 4) % 1;
      return Math.min(gx, 1 - gx, gy, 1 - gy);
    }
    armorTex = tankDataTex(S, (x, y, s) => {
      const px = x / s, py = y / s;
      const edge = panel(px, py);
      const n = tankHash(x * 0.17 + y * 0.23);
      let v = 214 + n * 18;
      if (edge < 0.04) v = 92;
      else if (edge < 0.07) v = 168;
      else if (edge > 0.42) v -= 10;
      const rivet = Math.hypot((px * 4) % 1 - 0.5, (py * 4) % 1 - 0.5);
      if (rivet < 0.08) v = 246;
      else if (rivet < 0.12) v = 120;
      if (Math.abs(py - px * 0.35 - 0.2) < 0.004 && px > 0.15 && px < 0.8) v += 24;
      if (v < 0) v = 0;
      else if (v > 255) v = 255;
      return [v, v, v];
    }, true);
    armorNormal = tankNormal(S, (x, y, s) => {
      const edge = panel(x / s, y / s);
      let h = 0.72;
      if (edge < 0.04) h = 0.2;
      else if (edge < 0.1) h = 0.2 + (edge - 0.04) / 0.06 * 0.5;
      const rivet = Math.hypot(((x / s) * 4) % 1 - 0.5, ((y / s) * 4) % 1 - 0.5);
      if (rivet < 0.09) h = 0.95;
      return h;
    }, 3.1);
    function tread(py) {
      const f = (py * 8) % 1;
      return f < 0.62 ? 0.78 : 0.22;
    }
    trackTex = tankDataTex(S, (x, y, s) => {
      const h = tread(y / s);
      const n = tankHash(x * 0.4 + y * 0.1);
      const wear = 40 + h * 70 + n * 12;
      const bolt = Math.hypot(((x / s) * 6) % 1 - 0.5, ((y / s) * 8) % 1 - 0.3);
      const v = bolt < 0.08 ? wear + 50 : wear;
      return [v * 0.85, v * 0.88, v * 0.82];
    }, true);
    trackNormal = tankNormal(S, (x, y, s) => tread(y / s), 3.4);
    trackTex.wrapS = trackTex.wrapT = THREE.RepeatWrapping;
    trackNormal.wrapS = trackNormal.wrapT = THREE.RepeatWrapping;
    trackTex.repeat.set(1, 3);
    trackNormal.repeat.copy(trackTex.repeat);
    const armorScale = new THREE.Vector2(0.9, 0.9);
    ensureTankTextures.armor = { map: armorTex, normalMap: armorNormal, normalScale: armorScale };
    ensureTankTextures.track = { map: trackTex, normalMap: trackNormal, normalScale: new THREE.Vector2(1.1, 1.1) };
  }

  function mergeParts(meshes) {
    let vertCount = 0;
    let indexCount = 0;
    const items = [];
    for (let m = 0; m < meshes.length; m++) {
      const mesh = meshes[m];
      mesh.updateMatrix();
      const g = mesh.geometry;
      const pos = g.getAttribute("position");
      const index = g.getIndex();
      vertCount += pos.count;
      indexCount += index ? index.count : pos.count;
      items.push({ mesh, pos, norm: g.getAttribute("normal"), uv: g.getAttribute("uv"), index });
    }
    const positions = new Float32Array(vertCount * 3);
    const normals = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const indices = indexCount > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);
    const normalMatrix = new THREE.Matrix3();
    const v = new THREE.Vector3();
    const nrm = new THREE.Vector3();
    let vOff = 0;
    let iOff = 0;
    for (let k = 0; k < items.length; k++) {
      const it = items[k];
      normalMatrix.getNormalMatrix(it.mesh.matrix);
      const pc = it.pos.count;
      for (let i = 0; i < pc; i++) {
        v.fromBufferAttribute(it.pos, i).applyMatrix4(it.mesh.matrix);
        const o = (vOff + i) * 3;
        positions[o] = v.x;
        positions[o + 1] = v.y;
        positions[o + 2] = v.z;
        if (it.norm) {
          nrm.fromBufferAttribute(it.norm, i).applyMatrix3(normalMatrix).normalize();
          normals[o] = nrm.x;
          normals[o + 1] = nrm.y;
          normals[o + 2] = nrm.z;
        }
        const uv = it.uv;
        uvs[(vOff + i) * 2] = uv ? uv.getX(i) : 0;
        uvs[(vOff + i) * 2 + 1] = uv ? uv.getY(i) : 0;
      }
      if (it.index) {
        for (let i = 0; i < it.index.count; i++) indices[iOff++] = it.index.getX(i) + vOff;
      } else {
        for (let i = 0; i < pc; i++) indices[iOff++] = vOff + i;
      }
      vOff += pc;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    return geo;
  }

  function bakeStaticMeshes(group) {
    const buckets = new Map();
    const children = group.children.slice();
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      if (!child.isMesh || child.name === "shield" || child.name === "chargeWarn") continue;
      group.remove(child);
      let list = buckets.get(child.material);
      if (!list) {
        list = [];
        buckets.set(child.material, list);
      }
      list.push(child);
    }
    buckets.forEach((meshes, material) => {
      let paint = false;
      for (let i = 0; i < meshes.length; i++) {
        if (meshes[i].userData.paint === "body") paint = true;
      }
      const geo = mergeParts(meshes);
      if (material.normalMap) geo.computeTangents();
      const merged = new THREE.Mesh(geo, material);
      if (paint) merged.userData.paint = "body";
      merged.castShadow = false;
      merged.receiveShadow = true;
      merged.matrixAutoUpdate = false;
      merged.updateMatrix();
      group.add(merged);
    });
  }

  const tankTemplates = new Map();

  function buildTankTemplate(kind, bossKind) {
    bossKind = bossKind || 0;
    ensureTankTextures();
    const armor = ensureTankTextures.armor;
    const track = ensureTankTextures.track;
    const group = new THREE.Group();
    group.userData.kind = kind;
    group.userData.muzzleZ = MUZZLE_Z;
    const v = enemyVariant(kind);
    const isPlayer = kind === "p1" || kind === "p2";
    const base = COLORS[kind] || 0x9c9c9c;
    const accent = kind === "p1" ? 0xfff6c0 : kind === "p2" ? 0xd8f8ff : 0xff8a80;
    const mark = kind === "p1" ? 0xffffff : kind === "p2" ? 0xe8fbff : 0xff8a80;
    const bodyMat = mat(base, {
      metalness: isPlayer ? 0.42 : 0.58,
      roughness: isPlayer ? 0.28 : 0.34,
      map: armor.map, normalMap: armor.normalMap, normalScale: armor.normalScale,
      // 玩家车身自发光：战场暖雾里也能一眼认出
      emissive: isPlayer ? base : 0x000000,
      emissiveIntensity: isPlayer ? 0.32 : 0,
    });
    const bodyDark = mat(
      new THREE.Color(base).multiplyScalar(isPlayer ? 0.78 : 0.72).getHex(),
      {
        metalness: isPlayer ? 0.4 : 0.5,
        roughness: isPlayer ? 0.34 : 0.42,
        map: armor.map, normalMap: armor.normalMap, normalScale: armor.normalScale,
        emissive: isPlayer ? base : 0x000000,
        emissiveIntensity: isPlayer ? 0.18 : 0,
      }
    );
    const darkMat = mat(0x1a1f28, { metalness: 0.72, roughness: 0.28 });
    const gunMat = mat(isPlayer ? 0xe8eef8 : 0xd0d6e0, { metalness: 0.85, roughness: 0.2 });
    const trackMat = mat(0xffffff, {
      metalness: 0.3, roughness: 0.72,
      map: track.map, normalMap: track.normalMap, normalScale: track.normalScale,
    });
    const rubberMat = mat(0x0a0c10, { metalness: 0.15, roughness: 0.9 });
    const trimMat = mat(accent, {
      metalness: 0.35, roughness: 0.35,
      emissive: accent, emissiveIntensity: isPlayer ? 0.55 : 0.14,
    });
    const markMat = mat(mark, {
      metalness: 0.2, roughness: 0.4,
      emissive: mark, emissiveIntensity: isPlayer ? 0.65 : 0,
    });
    const plateMat = mat(
      new THREE.Color(base).multiplyScalar(0.55).getHex(),
      {
        metalness: 0.45, roughness: 0.55,
        map: armor.map, normalMap: armor.normalMap, normalScale: armor.normalScale,
      }
    );
    const scale = kind === "boss" ? 1.85 : v.scale;
    const tx = v.trackX;

    // —— 履带箱 + 负重轮 ——
    addBox(group, new THREE.BoxGeometry(v.trackW, v.trackH, v.trackL), trackMat, -tx, 0.18, 0);
    addBox(group, new THREE.BoxGeometry(v.trackW, v.trackH, v.trackL), trackMat, tx, 0.18, 0);
    addBox(group, new THREE.BoxGeometry(v.trackW + 0.04, 0.06, v.trackL + 0.02), darkMat, -tx, 0.18 + v.trackH / 2, 0);
    addBox(group, new THREE.BoxGeometry(v.trackW + 0.04, 0.06, v.trackL + 0.02), darkMat, tx, 0.18 + v.trackH / 2, 0);
    const wheelR = v.style === "fast" ? 0.09 : v.style === "armor" ? 0.13 : 0.11;
    const wheelCount = v.style === "armor" ? 6 : 5;
    for (const side of [-tx, tx]) {
      for (let i = -3; i <= 3; i++) {
        addBox(
          group, new THREE.BoxGeometry(0.07, 0.07, 0.1), rubberMat,
          side + (side < 0 ? -0.13 : 0.13), 0.05, i * 0.15
        );
      }
      for (let i = 0; i < wheelCount; i++) {
        const z = (i - (wheelCount - 1) / 2) * (v.style === "armor" ? 0.17 : 0.2);
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(wheelR, wheelR, 0.12, 12), darkMat);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(side, 0.12, z);
        group.add(wheel);
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.13, 8), gunMat);
        hub.rotation.z = Math.PI / 2;
        hub.position.copy(wheel.position);
        group.add(hub);
      }
      for (const z of [-v.trackL * 0.44, v.trackL * 0.44]) {
        const sprocket = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.1, 10), rubberMat);
        sprocket.rotation.z = Math.PI / 2;
        sprocket.position.set(side, 0.2, z);
        group.add(sprocket);
      }
    }

    // —— 车体 ——
    addBox(group, new THREE.BoxGeometry(v.hullW, v.hullH, v.hullL), bodyMat, 0, v.hullY, 0.02);
    const glacis = addBox(
      group, new THREE.BoxGeometry(v.hullW - 0.02, 0.08, v.hullL * 0.45),
      bodyDark, 0, v.hullY + 0.08, -v.hullL * 0.35
    );
    glacis.rotation.x = v.style === "armor" ? -0.28 : -0.42;
    addBox(group, new THREE.BoxGeometry(v.upperW, v.upperH, v.upperL), bodyMat, 0, v.hullY + 0.14, 0.06);
    addBox(group, new THREE.BoxGeometry(v.upperW - 0.04, v.upperH + 0.02, 0.22), bodyDark, 0, v.hullY + 0.12, v.hullL * 0.48);
    // 侧裙（玩家用高亮识别条，敌军保持深色）
    const skirtH = v.style === "armor" ? 0.28 : v.style === "fast" ? 0.14 : 0.2;
    const skirtMat = isPlayer ? trimMat : darkMat;
    addBox(group, new THREE.BoxGeometry(0.05, skirtH, v.hullL + 0.05), skirtMat, -tx + 0.04, v.hullY + 0.02, 0);
    addBox(group, new THREE.BoxGeometry(0.05, skirtH, v.hullL + 0.05), skirtMat, tx - 0.04, v.hullY + 0.02, 0);

    if (v.style !== "fast") {
      addBox(group, new THREE.BoxGeometry(0.14, 0.1, 0.28), darkMat, -v.upperW * 0.35, v.hullY + 0.22, 0.22);
      addBox(group, new THREE.BoxGeometry(0.14, 0.1, 0.22), darkMat, v.upperW * 0.35, v.hullY + 0.22, 0.26);
    }

    // e4 附加装甲板 + 铆钉
    if (v.style === "armor") {
      addBox(group, new THREE.BoxGeometry(0.78, 0.12, 0.08), plateMat, 0, v.hullY + 0.06, -0.48);
      addBox(group, new THREE.BoxGeometry(0.08, 0.22, 0.7), plateMat, -0.4, v.hullY + 0.08, 0);
      addBox(group, new THREE.BoxGeometry(0.08, 0.22, 0.7), plateMat, 0.4, v.hullY + 0.08, 0);
      for (const sx of [-0.28, 0, 0.28]) {
        for (const sz of [-0.2, 0.15]) {
          const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 6), darkMat);
          rivet.position.set(sx, v.hullY + 0.2, sz);
          group.add(rivet);
        }
      }
    }

    // e2 轻量化：斜切尾舱更短、无杂物箱
    if (v.style === "fast") {
      addBox(group, new THREE.BoxGeometry(0.4, 0.08, 0.16), bodyDark, 0, v.hullY + 0.1, 0.38);
    }

    // —— 炮塔 ——
    const turretY = v.turretY;
    const turret = new THREE.Mesh(
      new THREE.CylinderGeometry(v.turretR0, v.turretR1, v.turretH, v.style === "armor" ? 8 : 12),
      bodyMat
    );
    turret.position.y = turretY;
    group.add(turret);
    addBox(group, new THREE.BoxGeometry(v.turretR1 * 1.3, v.turretH * 0.65, 0.18), bodyDark, 0, turretY + 0.02, -v.turretR1 * 0.65);
    addBox(group, new THREE.CylinderGeometry(0.1, 0.12, 0.06, 10), darkMat, -0.06, turretY + v.turretH * 0.55, 0.04);
    addBox(group, new THREE.BoxGeometry(0.12, 0.04, 0.06), trimMat, 0.1, turretY + v.turretH * 0.45, -0.08);
    if (v.style !== "fast") {
      addBox(group, new THREE.BoxGeometry(0.22, 0.08, 0.12), darkMat, 0, turretY - 0.02, v.turretR1 * 0.75);
    }

    // e3 高炮盾；e4 方形重炮塔顶
    if (v.style === "power") {
      addBox(group, new THREE.BoxGeometry(0.32, 0.22, 0.2), darkMat, 0, turretY + 0.04, -0.32);
    } else if (v.style === "armor") {
      addBox(group, new THREE.BoxGeometry(0.42, 0.1, 0.42), plateMat, 0, turretY + v.turretH * 0.45, 0);
    } else {
      addBox(group, new THREE.BoxGeometry(0.22, 0.16, 0.14), darkMat, 0, turretY, -0.3);
    }

    // —— 炮管 ——
    const barrelZ = -(v.muzzleZ * 0.55 + 0.15);
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(v.barrelR0, v.barrelR1, v.barrelLen, 10),
      gunMat
    );
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, turretY, barrelZ);
    group.add(barrel);

    if (v.style === "power") {
      // 抽气 + 制退器（火力型标志）
      addBox(group, new THREE.CylinderGeometry(0.08, 0.08, 0.16, 8), darkMat, 0, turretY, barrelZ + 0.12)
        .rotation.x = Math.PI / 2;
      addBox(group, new THREE.BoxGeometry(0.16, 0.12, 0.14), darkMat, 0, turretY, -v.muzzleZ + 0.06);
    } else if (v.style === "armor") {
      addBox(group, new THREE.CylinderGeometry(0.09, 0.09, 0.14, 8), plateMat, 0, turretY, barrelZ + 0.08)
        .rotation.x = Math.PI / 2;
    } else if (v.style !== "fast") {
      addBox(group, new THREE.CylinderGeometry(0.065, 0.065, 0.12, 8), darkMat, 0, turretY, -0.55)
        .rotation.x = Math.PI / 2;
    }

    const muzzle = new THREE.Mesh(
      new THREE.CylinderGeometry(v.muzzleR * 0.92, v.muzzleR, 0.1, 10),
      darkMat
    );
    muzzle.rotation.x = Math.PI / 2;
    muzzle.position.set(0, turretY, -v.muzzleZ);
    muzzle.name = "muzzle";
    group.add(muzzle);

    if (v.style === "power" || v.style === "std" || v.style === "basic" || v.style === "hero") {
      const coax = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.28, 6), gunMat);
      coax.rotation.x = Math.PI / 2;
      coax.position.set(0.1, turretY - 0.02, -0.42);
      group.add(coax);
    }

    // —— 前灯 / 识别条 / 排气管 ——
    const lampMat = mat(
      isPlayer ? accent : 0xffe8a0,
      {
        emissive: isPlayer ? accent : 0xffcc66,
        emissiveIntensity: isPlayer ? 1.1 : 0.75,
        metalness: 0.1,
      }
    );
    const lampW = isPlayer ? 0.12 : 0.08;
    const lampH = isPlayer ? 0.08 : 0.06;
    addBox(group, new THREE.BoxGeometry(lampW, lampH, 0.06), lampMat, -0.22, v.hullY + 0.06, -v.hullL * 0.5);
    addBox(group, new THREE.BoxGeometry(lampW, lampH, 0.06), lampMat, 0.22, v.hullY + 0.06, -v.hullL * 0.5);
    addBox(group, new THREE.BoxGeometry(v.upperW * 0.75, isPlayer ? 0.05 : 0.035, 0.05), trimMat, 0, v.hullY + 0.22, 0.3);

    if (v.style === "fast") {
      // 单排气 + 低矮尾翼，强调轻快
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.28, 8), darkMat);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(0.14, v.hullY + 0.12, 0.48);
      group.add(pipe);
      addBox(group, new THREE.BoxGeometry(0.35, 0.04, 0.12), trimMat, 0, v.hullY + 0.18, 0.42);
    } else {
      for (const sx of [-0.16, 0.16]) {
        const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.2, 8), darkMat);
        pipe.rotation.x = Math.PI / 2;
        pipe.position.set(sx, v.hullY + 0.18, v.hullL * 0.62);
        group.add(pipe);
      }
    }

    // e2 侦察天线；e3 弹药箱；e4 指挥塔舱
    if (v.style === "fast") {
      const whip = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.012, 0.7, 5), gunMat);
      whip.position.set(-0.12, turretY + 0.4, 0.05);
      whip.rotation.z = -0.2;
      group.add(whip);
    } else if (v.style === "power") {
      addBox(group, new THREE.BoxGeometry(0.18, 0.14, 0.2), darkMat, -0.32, turretY - 0.02, 0.05);
      addBox(group, new THREE.BoxGeometry(0.18, 0.14, 0.2), darkMat, 0.32, turretY - 0.02, 0.05);
    } else if (v.style === "armor") {
      const cupola = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.12, 8), bodyDark);
      cupola.position.set(0.12, turretY + v.turretH * 0.7, 0.05);
      group.add(cupola);
    }

    // 玩家专属识别件：亮裙条、V 型车头标、炮塔光环、顶灯、编号牌、双天线
    if (isPlayer) {
      // 车头白色 V 形箭头（俯视一眼可辨“友军”）
      addBox(group, new THREE.BoxGeometry(0.1, 0.05, 0.34), markMat, -0.14, v.hullY + 0.12, -v.hullL * 0.28)
        .rotation.y = 0.45;
      addBox(group, new THREE.BoxGeometry(0.1, 0.05, 0.34), markMat, 0.14, v.hullY + 0.12, -v.hullL * 0.28)
        .rotation.y = -0.45;
      addBox(group, new THREE.BoxGeometry(0.18, 0.05, 0.1), markMat, 0, v.hullY + 0.12, -v.hullL * 0.42);

      // 两侧赛车条（白底 + 色条叠层）
      for (const sx of [-1, 1]) {
        addBox(
          group, new THREE.BoxGeometry(0.04, 0.1, v.hullL * 0.7),
          markMat, sx * (v.hullW * 0.5 + 0.01), v.hullY + 0.04, 0.04
        );
        addBox(
          group, new THREE.BoxGeometry(0.035, 0.06, v.hullL * 0.55),
          trimMat, sx * (v.hullW * 0.5 + 0.03), v.hullY + 0.05, 0.06
        );
      }

      // 炮塔顶识别环（敌军是红球，我方是亮色环）
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(v.turretR1 * 0.72, 0.028, 8, 20),
        mat(accent, { emissive: accent, emissiveIntensity: 0.85, metalness: 0.2, roughness: 0.35 })
      );
      halo.rotation.x = Math.PI / 2;
      halo.position.y = turretY + v.turretH * 0.52;
      group.add(halo);

      // 顶部大号信标灯
      const beacon = new THREE.Mesh(
        new THREE.SphereGeometry(0.07, 10, 10),
        mat(accent, { emissive: accent, emissiveIntensity: 1.25, metalness: 0.05, roughness: 0.25 })
      );
      beacon.position.set(0, turretY + v.turretH * 0.85, 0);
      group.add(beacon);
      const beaconStem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.03, 0.08, 6),
        darkMat
      );
      beaconStem.position.set(0, turretY + v.turretH * 0.62, 0);
      group.add(beaconStem);

      // 炮塔后编号牌（P1=竖条，P2=双竖条，俯视/斜视都可读）
      addBox(group, new THREE.BoxGeometry(0.28, 0.16, 0.05), darkMat, 0, turretY + 0.02, v.turretR1 * 0.78);
      if (kind === "p1") {
        addBox(group, new THREE.BoxGeometry(0.07, 0.14, 0.04), markMat, 0, turretY + 0.02, v.turretR1 * 0.82);
      } else {
        addBox(group, new THREE.BoxGeometry(0.055, 0.14, 0.04), markMat, -0.055, turretY + 0.02, v.turretR1 * 0.82);
        addBox(group, new THREE.BoxGeometry(0.055, 0.14, 0.04), markMat, 0.055, turretY + 0.02, v.turretR1 * 0.82);
      }

      // 双天线 + 发光球尖
      for (const [ax, az, tilt] of [[0.18, 0.1, 0.14], [-0.16, 0.06, -0.1]]) {
        const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.62, 5), gunMat);
        ant.position.set(ax, turretY + 0.38, az);
        ant.rotation.z = tilt;
        group.add(ant);
        const tip = new THREE.Mesh(
          new THREE.SphereGeometry(0.04, 8, 8),
          mat(accent, { emissive: accent, emissiveIntensity: 1.0, metalness: 0.1 })
        );
        tip.position.set(ax + tilt * 0.28, turretY + 0.68, az);
        group.add(tip);
      }

      // 履带上沿高亮护板，强化“亮色装甲车”轮廓
      addBox(group, new THREE.BoxGeometry(v.trackW + 0.02, 0.04, v.trackL * 0.92), trimMat, -tx, 0.18 + v.trackH / 2 + 0.02, 0);
      addBox(group, new THREE.BoxGeometry(v.trackW + 0.02, 0.04, v.trackL * 0.92), trimMat, tx, 0.18 + v.trackH / 2 + 0.02, 0);
    }

    if (kind === "boss") {
      if (bossKind === 0) {
        addBox(group, new THREE.BoxGeometry(1.05, 0.38, 0.2), darkMat, 0, 0.3, -0.58);
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.22, 5), gunMat);
        spike.rotation.x = Math.PI / 2;
        spike.position.set(0, 0.32, -0.76);
        group.add(spike);
      } else if (bossKind === 1) {
        const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.85, 6), gunMat);
        antenna.position.set(0.22, 1.05, 0.08);
        const dish = new THREE.Mesh(
          new THREE.SphereGeometry(0.14, 10, 10),
          mat(0x68d0e8, { emissive: 0x226688, emissiveIntensity: 0.65 })
        );
        dish.position.set(0.22, 1.4, 0.08);
        group.add(antenna, dish);
      } else {
        const b2 = barrel.clone();
        barrel.position.x = -0.12;
        b2.position.x = 0.12;
        const m2 = muzzle.clone();
        muzzle.position.x = -0.12;
        m2.position.x = 0.12;
        group.add(b2, m2);
      }
      const crown = new THREE.Mesh(
        new THREE.TorusGeometry(0.3, 0.04, 6, 16),
        mat(0xff6050, { emissive: 0xff2020, emissiveIntensity: 0.45 })
      );
      crown.rotation.x = Math.PI / 2;
      crown.position.y = turretY + 0.2;
      group.add(crown);
    }

    if (kind[0] === "e" || kind === "boss") {
      const lamp = new THREE.Mesh(
        new THREE.SphereGeometry(0.06, 8, 8),
        mat(0xff6050, { emissive: 0xff2020, emissiveIntensity: 0.9, metalness: 0.1 })
      );
      lamp.position.set(0, turretY + v.turretH * 0.55, -0.02);
      group.add(lamp);
    }

    group.traverse((o) => {
      if (o.isMesh && (o.material === bodyMat || o.material === bodyDark)) o.userData.paint = "body";
    });

    if (kind === "boss") {
      const warn = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.05, 3.4),
        mat(0xff4040, {
          emissive: 0xff2020, emissiveIntensity: 0.9,
          transparent: true, opacity: 0.75, metalness: 0.1, roughness: 0.4,
        })
      );
      // 局部 −Z 为车头，预警条贴在冲刺方向上
      warn.position.set(0, 0.2, -2.4);
      warn.name = "chargeWarn";
      warn.visible = false;
      group.add(warn);
    }

    group.scale.setScalar(scale);
    group.userData.muzzleZ = v.muzzleZ * scale;
    group.userData.muzzleY = turretY * scale;
    group.userData.variant = v.style;

    const shield = new THREE.Mesh(
      new THREE.TorusGeometry(0.68, 0.045, 10, 28),
      mat(0x68d0e8, {
        emissive: 0x44aacc, emissiveIntensity: 0.75,
        transparent: true, opacity: 0.55, metalness: 0.15,
      })
    );
    shield.rotation.x = Math.PI / 2;
    shield.position.y = 0.42;
    shield.visible = false;
    shield.name = "shield";
    group.add(shield);
    shield.castShadow = false;
    shield.receiveShadow = false;
    bakeStaticMeshes(group);
    return group;
  }

  function makeTankMesh(kind, bossKind) {
    bossKind = bossKind || 0;
    const key = kind + ":" + bossKind;
    let tpl = tankTemplates.get(key);
    if (!tpl) {
      tpl = buildTankTemplate(kind, bossKind);
      tankTemplates.set(key, tpl);
    }
    const group = tpl.clone(true);
    cloneMats(group);
    const flashMats = [];
    const bodyMats = [];
    group.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = false;
      if (o.name === "shield" || o.name === "chargeWarn") o.receiveShadow = false;
      if (o.material && o.material.emissive && o.name !== "shield" && o.name !== "chargeWarn") {
        flashMats.push(o);
      }
      if (o.userData.paint === "body" && o.material && o.material.color) {
        bodyMats.push({ mat: o.material, color: o.material.color.getHex() });
      }
    });
    group.userData.flashMats = flashMats;
    group.userData.bodyMats = bodyMats;
    group.userData.shieldMesh = group.getObjectByName("shield");
    group.userData.chargeWarn = group.getObjectByName("chargeWarn");
    group.userData._flashing = false;
    group.userData._carrierPhase = -1;
    return group;
  }

  function makeBulletMesh(power) {
    const g = new THREE.Group();
    g.userData.power = power;
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(power >= 2 ? 0.12 : 0.08, 10, 10),
      mat(power >= 2 ? 0xffd23f : 0xffffff, {
        emissive: power >= 2 ? 0xffaa00 : 0x88ccff,
        emissiveIntensity: 1.4,
        metalness: 0.05,
        roughness: 0.25,
      })
    );
    const trail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.07, 0.32, 6),
      mat(power >= 2 ? 0xffaa33 : 0xaadfff, {
        emissive: power >= 2 ? 0xff8800 : 0x66aaff,
        emissiveIntensity: 0.8,
        transparent: true,
        opacity: 0.7,
      })
    );
    // 局部 −Z 为前进方向，拖尾在 +Z
    trail.rotation.x = Math.PI / 2;
    trail.position.z = 0.18;
    g.add(core, trail);
    // 子弹不投阴影（始终收窄）
    g.traverse((o) => {
      if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; }
    });
    return g;
  }

  /** Canvas 贴图：经典坦克大战风格老鹰徽章 */
  function makeEagleCanvas(size, dead) {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const ctx = c.getContext("2d");
    const S = size / 64; // 以 64 格为设计坐标
    const px = (x, y, w, h, color) => {
      ctx.fillStyle = color;
      ctx.fillRect(x * S, y * S, w * S, h * S);
    };

    // 透明底
    ctx.clearRect(0, 0, size, size);

    // 颜色：存活金白 / 阵亡烟灰
    const C = dead
      ? {
          outline: "#1a1a1a",
          gold: "#6a6a6a",
          goldHi: "#8e8e8e",
          goldLo: "#4a4a4a",
          white: "#b0b0b0",
          beak: "#7a7a7a",
          eye: "#111111",
          shield: "#4e5258",
          shieldHi: "#6a7078",
          shieldLo: "#2e3238",
          plaque: "#5a3030",
          glow: "rgba(80,80,80,0.25)",
        }
      : {
          outline: "#1c1408",
          gold: "#d8a92e",
          goldHi: "#ffe08a",
          goldLo: "#a06e14",
          white: "#f4f1e8",
          beak: "#e07a2a",
          eye: "#171310",
          shield: "#8a8f98",
          shieldHi: "#c0c6d0",
          shieldLo: "#5b6068",
          plaque: "#c23a2e",
          glow: "rgba(255,200,80,0.35)",
        };

    // 外柔光
    const g0 = ctx.createRadialGradient(size * 0.5, size * 0.52, size * 0.1, size * 0.5, size * 0.52, size * 0.48);
    g0.addColorStop(0, C.glow);
    g0.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g0;
    ctx.fillRect(0, 0, size, size);

    // 盾牌轮廓（经典竖盾）
    ctx.beginPath();
    ctx.moveTo(12 * S, 6 * S);
    ctx.lineTo(52 * S, 6 * S);
    ctx.quadraticCurveTo(56 * S, 6 * S, 56 * S, 12 * S);
    ctx.lineTo(56 * S, 38 * S);
    ctx.quadraticCurveTo(56 * S, 50 * S, 32 * S, 58 * S);
    ctx.quadraticCurveTo(8 * S, 50 * S, 8 * S, 38 * S);
    ctx.lineTo(8 * S, 12 * S);
    ctx.quadraticCurveTo(8 * S, 6 * S, 12 * S, 6 * S);
    ctx.closePath();
    const sg = ctx.createLinearGradient(0, 6 * S, 0, 58 * S);
    sg.addColorStop(0, C.shieldHi);
    sg.addColorStop(0.45, C.shield);
    sg.addColorStop(1, C.shieldLo);
    ctx.fillStyle = sg;
    ctx.fill();
    ctx.lineWidth = 2.2 * S;
    ctx.strokeStyle = C.outline;
    ctx.stroke();

    // 内框
    ctx.beginPath();
    ctx.moveTo(16 * S, 10 * S);
    ctx.lineTo(48 * S, 10 * S);
    ctx.quadraticCurveTo(50 * S, 10 * S, 50 * S, 14 * S);
    ctx.lineTo(50 * S, 36 * S);
    ctx.quadraticCurveTo(50 * S, 46 * S, 32 * S, 52 * S);
    ctx.quadraticCurveTo(14 * S, 46 * S, 14 * S, 36 * S);
    ctx.lineTo(14 * S, 14 * S);
    ctx.quadraticCurveTo(14 * S, 10 * S, 16 * S, 10 * S);
    ctx.closePath();
    ctx.strokeStyle = C.outline;
    ctx.lineWidth = 1.2 * S;
    ctx.stroke();

    // —— 像素鹰（展翅，对齐 FC 基地鹰轮廓）——
    // 左翅
    px(8, 22, 4, 3, C.goldLo);
    px(10, 20, 5, 3, C.gold);
    px(13, 18, 5, 4, C.goldHi);
    px(16, 17, 4, 4, C.gold);
    // 右翅
    px(52, 22, 4, 3, C.goldLo);
    px(49, 20, 5, 3, C.gold);
    px(46, 18, 5, 4, C.goldHi);
    px(44, 17, 4, 4, C.gold);
    // 翅尖羽
    px(6, 24, 3, 2, C.goldLo);
    px(55, 24, 3, 2, C.goldLo);
    px(11, 23, 3, 2, C.outline);
    px(50, 23, 3, 2, C.outline);

    // 身躯
    px(24, 20, 16, 14, C.gold);
    px(26, 22, 12, 10, C.goldHi);
    px(28, 24, 8, 8, C.goldLo);
    // 胸羽分缝
    px(31, 26, 2, 8, C.outline);
    px(27, 28, 10, 1, C.outline);

    // 尾羽
    px(28, 34, 3, 6, C.goldLo);
    px(33, 35, 3, 7, C.gold);
    px(37, 34, 3, 6, C.goldLo);
    px(30, 40, 8, 2, C.outline);

    // 白头
    px(27, 12, 10, 9, C.white);
    px(28, 11, 8, 2, C.white);
    px(29, 10, 6, 2, C.white);
    // 眼
    px(30, 14, 2, 2, C.eye);
    px(36, 14, 2, 2, C.eye);
    px(30, 14, 1, 1, C.white);
    px(36, 14, 1, 1, C.white);
    // 喙
    px(32, 16, 4, 3, C.beak);
    px(33, 18, 2, 2, C.beak);
    px(34, 19, 1, 2, C.outline);

    // 头顶冠羽
    px(30, 8, 2, 3, C.goldHi);
    px(32, 7, 2, 3, C.gold);
    px(34, 8, 2, 3, C.goldHi);

    // 爪栖木
    px(24, 42, 16, 3, "#5b4425");
    px(25, 42, 14, 1, "#7a5a30");
    px(28, 41, 3, 2, C.goldLo);
    px(35, 41, 3, 2, C.goldLo);

    // 底部红饰带
    px(22, 46, 20, 4, C.plaque);
    px(24, 47, 16, 2, dead ? "#7a5050" : "#e85848");
    px(30, 46, 4, 4, C.outline);

    // 外描边加强可读性
    ctx.strokeStyle = C.outline;
    ctx.lineWidth = 1.4 * S;
    ctx.strokeRect(23.5 * S, 19.5 * S, 17 * S, 15 * S);

    const tex = new THREE.CanvasTexture(c);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  let eagleTexAlive = null;
  let eagleTexDead = null;
  let eaglePedestalTex = null;

  function ensureEagleTextures() {
    if (!eagleTexAlive) eagleTexAlive = makeEagleCanvas(256, false);
    if (!eagleTexDead) eagleTexDead = makeEagleCanvas(256, true);
    if (!eaglePedestalTex) {
      const c = document.createElement("canvas");
      c.width = c.height = 128;
      const ctx = c.getContext("2d");
      const g = ctx.createLinearGradient(0, 0, 128, 128);
      g.addColorStop(0, "#a8aeb8");
      g.addColorStop(0.5, "#6e747e");
      g.addColorStop(1, "#3e444c");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
      // 铆钉环
      ctx.strokeStyle = "#2a2e34";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(64, 64, 52, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = "#c8ced6";
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const x = 64 + Math.cos(a) * 46;
        const y = 64 + Math.sin(a) * 46;
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#1c2026";
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      eaglePedestalTex = new THREE.CanvasTexture(c);
      eaglePedestalTex.colorSpace = THREE.SRGBColorSpace;
      eaglePedestalTex.needsUpdate = true;
    }
  }

  /**
   * 基地老鹰：贴图徽章 + 少量网格（俯视/斜视都可读）
   * 约 3 个 Mesh，死亡时只换贴图，复活重建即可还原
   */
  function makeEagleMesh() {
    ensureEagleTextures();
    const g = new THREE.Group();

    const pedMat = new THREE.MeshPhongMaterial({
      map: eaglePedestalTex,
      shininess: 46,
      specular: new THREE.Color(0x9aa0a8),
    });
    const emblemMat = new THREE.MeshPhongMaterial({
      map: eagleTexAlive,
      shininess: 20,
      specular: new THREE.Color(0x665533),
      transparent: true,
      emissive: 0x6a4a10,
      emissiveIntensity: 0.12,
    });
    const topMat = emblemMat.clone();
    topMat.emissiveIntensity = 0.18;

    // 1) 底座圆台
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.82, 0.16, 12), pedMat);
    ped.position.y = 0.08;
    g.add(ped);

    // 2) 竖立徽章（斜视主视觉）
    const board = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 1.35), emblemMat);
    board.position.set(0, 0.95, 0.02);
    board.userData.eagleFace = true;
    g.add(board);

    // 3) 顶面徽章（俯视可读，略小）
    const top = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), topMat);
    top.rotation.x = -Math.PI / 2;
    top.position.set(0, 1.55, 0);
    top.userData.eagleTop = true;
    g.add(top);

    g.userData.eagleMats = { emblemMat, topMat, pedMat };
    g.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = false;
        o.receiveShadow = true;
      }
    });
    return g;
  }

  /** 老鹰阵亡：切换灰败贴图（可逆：重建 mesh 即可） */
  function markEagleDead(root) {
    ensureEagleTextures();
    const mats = root && root.userData && root.userData.eagleMats;
    if (mats) {
      mats.emblemMat.map = eagleTexDead;
      mats.emblemMat.emissive.setHex(0x222222);
      mats.emblemMat.emissiveIntensity = 0.05;
      mats.emblemMat.needsUpdate = true;
      mats.topMat.map = eagleTexDead;
      mats.topMat.emissive.setHex(0x222222);
      mats.topMat.emissiveIntensity = 0.05;
      mats.topMat.needsUpdate = true;
      mats.pedMat.color.setHex(0x555555);
      mats.pedMat.shininess = 8;
      mats.pedMat.specular.setHex(0x333333);
      return;
    }
    root.traverse((o) => {
      if (o.isMesh) o.material = new THREE.MeshStandardMaterial({ color: 0x333333, roughness: 1 });
    });
  }

  const POWERUP_THEME = {
    star:   { accent: "#ffd23f", soft: "#ffe9a0", deep: "#8a6a12", label: "★" },
    helmet: { accent: "#68d0e8", soft: "#b8eef8", deep: "#1a5a6a", label: "盔" },
    bomb:   { accent: "#ff7043", soft: "#ffb199", deep: "#7a2a14", label: "爆" },
    timer:  { accent: "#a78bfa", soft: "#d4c4ff", deep: "#3b2a6e", label: "冻" },
    wall:   { accent: "#94a3b8", soft: "#dbe4ee", deep: "#334155", label: "墙" },
    life:   { accent: "#ff5c7a", soft: "#ffb3c1", deep: "#7a1830", label: "命" },
    boot:   { accent: "#7dffb3", soft: "#c8ffe0", deep: "#1a5a38", label: "靴" },
    heal:   { accent: "#5eead4", soft: "#b2f5ea", deep: "#0f5a52", label: "修" },
    emp:    { accent: "#60a5fa", soft: "#bfdbfe", deep: "#1e3a6e", label: "电" },
    drill:  { accent: "#fbbf24", soft: "#fde68a", deep: "#7a4a10", label: "破" },
    rapid:  { accent: "#fb7185", soft: "#fecdd3", deep: "#7a1830", label: "连" },
  };

  const powerupTexCache = {};

  function drawPowerupIcon(ctx, kind, size) {
    const theme = POWERUP_THEME[kind] || POWERUP_THEME.star;
    const cx = size / 2, cy = size / 2;
    ctx.clearRect(0, 0, size, size);

    // 外圈柔光
    const glow = ctx.createRadialGradient(cx, cy, size * 0.12, cx, cy, size * 0.48);
    glow.addColorStop(0, theme.soft + "cc");
    glow.addColorStop(0.55, theme.accent + "55");
    glow.addColorStop(1, theme.accent + "00");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);

    // 圆角徽章
    const pad = size * 0.14;
    const bw = size - pad * 2;
    const r = size * 0.16;
    ctx.beginPath();
    ctx.moveTo(pad + r, pad);
    ctx.arcTo(pad + bw, pad, pad + bw, pad + bw, r);
    ctx.arcTo(pad + bw, pad + bw, pad, pad + bw, r);
    ctx.arcTo(pad, pad + bw, pad, pad, r);
    ctx.arcTo(pad, pad, pad + bw, pad, r);
    ctx.closePath();
    const body = ctx.createLinearGradient(pad, pad, pad, pad + bw);
    body.addColorStop(0, "#2a3344");
    body.addColorStop(0.5, "#151a22");
    body.addColorStop(1, "#0a0c10");
    ctx.fillStyle = body;
    ctx.fill();
    ctx.lineWidth = Math.max(2, size * 0.045);
    ctx.strokeStyle = theme.accent;
    ctx.stroke();

    // 图形图标（俯视角清晰可读）
    ctx.save();
    ctx.translate(cx, cy * 0.96);
    ctx.fillStyle = theme.accent;
    ctx.strokeStyle = theme.soft;
    ctx.lineWidth = Math.max(2, size * 0.04);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    if (kind === "star") {
      ctx.beginPath();
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
        const a2 = a + Math.PI / 5;
        const r1 = size * 0.22, r2 = size * 0.09;
        const x1 = Math.cos(a) * r1, y1 = Math.sin(a) * r1;
        const x2 = Math.cos(a2) * r2, y2 = Math.sin(a2) * r2;
        if (i === 0) ctx.moveTo(x1, y1); else ctx.lineTo(x1, y1);
        ctx.lineTo(x2, y2);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (kind === "helmet") {
      ctx.beginPath();
      ctx.arc(0, size * 0.02, size * 0.16, Math.PI, 0);
      ctx.lineTo(size * 0.2, size * 0.06);
      ctx.lineTo(-size * 0.2, size * 0.06);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = theme.soft;
      ctx.fillRect(-size * 0.1, size * 0.0, size * 0.2, size * 0.05);
    } else if (kind === "bomb") {
      ctx.beginPath();
      ctx.arc(-size * 0.02, size * 0.04, size * 0.14, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = theme.soft;
      ctx.beginPath();
      ctx.moveTo(size * 0.06, -size * 0.08);
      ctx.quadraticCurveTo(size * 0.14, -size * 0.18, size * 0.1, -size * 0.22);
      ctx.stroke();
      ctx.fillStyle = "#ffd23f";
      ctx.beginPath();
      ctx.arc(size * 0.1, -size * 0.24, size * 0.035, 0, Math.PI * 2);
      ctx.fill();
    } else if (kind === "timer") {
      ctx.beginPath();
      ctx.arc(0, size * 0.02, size * 0.16, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#151a22";
      ctx.beginPath();
      ctx.arc(0, size * 0.02, size * 0.11, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = theme.soft;
      ctx.beginPath();
      ctx.moveTo(0, size * 0.02);
      ctx.lineTo(0, -size * 0.05);
      ctx.moveTo(0, size * 0.02);
      ctx.lineTo(size * 0.07, size * 0.06);
      ctx.stroke();
      ctx.fillStyle = theme.accent;
      ctx.fillRect(-size * 0.04, -size * 0.2, size * 0.08, size * 0.05);
    } else if (kind === "wall") {
      const bw2 = size * 0.12, bh = size * 0.07;
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 2; col++) {
          const ox = (row % 2) * (bw2 * 0.35);
          const x = -bw2 + col * bw2 * 1.15 + ox;
          const y = -size * 0.12 + row * bh * 1.15;
          ctx.fillStyle = row % 2 ? theme.soft : theme.accent;
          ctx.fillRect(x, y, bw2 * 0.95, bh);
        }
      }
    } else if (kind === "life") {
      ctx.beginPath();
      const s = size * 0.011;
      ctx.moveTo(0, 6 * s);
      ctx.bezierCurveTo(0, 2 * s, -8 * s, -2 * s, -8 * s, -8 * s);
      ctx.bezierCurveTo(-8 * s, -14 * s, 0, -14 * s, 0, -8 * s);
      ctx.bezierCurveTo(0, -14 * s, 8 * s, -14 * s, 8 * s, -8 * s);
      ctx.bezierCurveTo(8 * s, -2 * s, 0, 2 * s, 0, 6 * s);
      ctx.fill();
      ctx.stroke();
    } else if (kind === "boot") {
      ctx.beginPath();
      ctx.moveTo(-size * 0.12, -size * 0.12);
      ctx.lineTo(size * 0.06, -size * 0.14);
      ctx.lineTo(size * 0.14, size * 0.02);
      ctx.lineTo(size * 0.02, size * 0.16);
      ctx.lineTo(-size * 0.14, size * 0.12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = theme.soft;
      ctx.fillRect(-size * 0.14, size * 0.08, size * 0.2, size * 0.05);
    } else if (kind === "heal") {
      const arm = size * 0.06, len = size * 0.22;
      ctx.fillRect(-arm, -len, arm * 2, len * 2);
      ctx.fillRect(-len, -arm, len * 2, arm * 2);
      ctx.strokeRect(-arm, -len, arm * 2, len * 2);
      ctx.strokeRect(-len, -arm, len * 2, arm * 2);
    } else if (kind === "emp") {
      ctx.beginPath();
      ctx.arc(0, 0, size * 0.14, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = theme.soft;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * size * 0.1, Math.sin(a) * size * 0.1);
        ctx.lineTo(Math.cos(a) * size * 0.22, Math.sin(a) * size * 0.22);
        ctx.stroke();
      }
    } else if (kind === "drill") {
      ctx.beginPath();
      ctx.moveTo(0, -size * 0.2);
      ctx.lineTo(size * 0.12, size * 0.02);
      ctx.lineTo(size * 0.04, size * 0.02);
      ctx.lineTo(size * 0.04, size * 0.16);
      ctx.lineTo(-size * 0.04, size * 0.16);
      ctx.lineTo(-size * 0.04, size * 0.02);
      ctx.lineTo(-size * 0.12, size * 0.02);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (kind === "rapid") {
      for (let i = 0; i < 3; i++) {
        const x = -size * 0.14 + i * size * 0.12;
        ctx.beginPath();
        ctx.moveTo(x, size * 0.14);
        ctx.lineTo(x + size * 0.04, -size * 0.16);
        ctx.lineTo(x + size * 0.08, size * 0.14);
        ctx.closePath();
        ctx.fillStyle = i === 1 ? theme.soft : theme.accent;
        ctx.fill();
      }
    } else {
      ctx.font = `bold ${Math.floor(size * 0.28)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(theme.label, 0, 0);
    }
    ctx.restore();
  }

  function powerupTexture(kind) {
    if (powerupTexCache[kind]) return powerupTexCache[kind];
    const size = 256;
    const c = document.createElement("canvas");
    c.width = c.height = size;
    drawPowerupIcon(c.getContext("2d"), kind, size);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    powerupTexCache[kind] = tex;
    return tex;
  }

  // DOM HUD / 商店：与战场同一套画法
  const powerupUrlCache = {};
  function powerupIconURL(kind, size) {
    size = size || 64;
    const key = kind + "@" + size;
    if (powerupUrlCache[key]) return powerupUrlCache[key];
    const c = document.createElement("canvas");
    c.width = c.height = size;
    drawPowerupIcon(c.getContext("2d"), kind, size);
    const url = c.toDataURL();
    powerupUrlCache[key] = url;
    return url;
  }

  function makePowerupMesh(kind) {
    // Sprite 始终朝向镜头，俯视角下图标清晰可辨
    const theme = POWERUP_THEME[kind] || POWERUP_THEME.star;
    const c = parseInt(theme.accent.slice(1), 16);
    const g = new THREE.Group();
    g.userData.kind = kind;

    const spr = new THREE.Sprite(new THREE.SpriteMaterial({
      map: powerupTexture(kind),
      transparent: true,
      depthWrite: false,
    }));
    spr.scale.set(1.15, 1.15, 1);
    spr.position.y = 0.55;
    g.add(spr);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.34, 0.03, 8, 20),
      mat(c, { emissive: c, emissiveIntensity: 0.7, transparent: true, opacity: 0.8 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.08;
    g.add(ring);
    return g;
  }

  return {
    COLORS, yawFromDir, MUZZLE_Z,
    makeTankMesh, makeBulletMesh, makeEagleMesh, markEagleDead, makePowerupMesh,
    powerupIconURL, drawPowerupIcon,
  };
})();
