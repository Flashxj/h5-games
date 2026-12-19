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

  /** 圆柱 / 球等零件的快捷放置（旋翼机模型用；朝向随后按需设置 rotation） */
  function addMesh(parent, geo, material, x, y, z) {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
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
      halo.userData.paint = "levelHalo"; // 火力等级识别环：随 star 等级变色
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
    group.userData.baseScale = scale; // 原始比例（火力等级缩放在此基础上乘系数）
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
      if (o.userData.paint === "levelHalo" && o.material) {
        group.userData.levelHalo = o.material;
      }
    });
    group.userData.flashMats = flashMats;
    group.userData.bodyMats = bodyMats;
    group.userData.shieldMesh = group.getObjectByName("shield");
    group.userData.chargeWarn = group.getObjectByName("chargeWarn");
    group.userData._flashing = false;
    group.userData._carrierPhase = -1;
    group.userData._lv = -1;
    group.userData._lvHalo = -1;
    return group;
  }

  // ====================== 武装直升机（玩家变身形态） ======================
  // 局部前向 −Z（与坦克一致）。根 Group 由 scene 定位到悬停高度（CFG.HELI_HOVER）；
  // tilt 子组承载机身并做前倾；rotor / tailRotor 每帧由 scene 转动；
  // marker 是贴地暗色圆盘，标示直升机实际所压的格子（俯视角下高空机身有视差）。
  // 静态件按材质合批（bakeStaticMeshes），旋翼 / 尾桨是 Group 不会被合并。
  const heliTemplates = new Map();

  function buildHeliTemplate(kind) {
    const base = COLORS[kind] || 0x9c9c9c;
    const accent = kind === "p1" ? 0xfff6c0 : kind === "p2" ? 0xd8f8ff : 0xff8a80;
    const hover = (typeof CFG !== "undefined" && CFG.HELI_HOVER) || 1.05;
    const group = new THREE.Group();
    group.userData.kind = kind;

    // 贴地标记：不随机身倾斜，固定在地面高度
    const marker = new THREE.Mesh(
      new THREE.CircleGeometry(0.42, 24),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false })
    );
    marker.rotation.x = -Math.PI / 2;
    marker.position.y = -hover + 0.03;
    marker.name = "marker";
    marker.renderOrder = 1;
    group.add(marker);

    const tilt = new THREE.Group();
    tilt.name = "tilt";
    group.add(tilt);

    const bodyMat = mat(base, { metalness: 0.45, roughness: 0.42 });
    const accentMat = mat(accent, { metalness: 0.3, roughness: 0.5 });
    const darkMat = mat(0x3a4556, { metalness: 0.6, roughness: 0.4 });
    const glassMat = mat(0x9ad8ff, {
      emissive: 0x2a6a8a, emissiveIntensity: 0.35, transparent: true, opacity: 0.85, metalness: 0.1, roughness: 0.2,
    });
    const bladeMat = mat(0x22262e, { metalness: 0.5, roughness: 0.45 });
    const hubMat = mat(0x8a9098, { metalness: 0.7, roughness: 0.3 });
    const redMat = mat(0xff4a3a, { emissive: 0xff2a1a, emissiveIntensity: 0.6, metalness: 0.2, roughness: 0.4 });
    const blurMat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide,
    });

    // 机身压扁拉长（攻击机轮廓）+ 前部座舱 + 暗色船腹 + 两侧装甲颊
    const fuselage = addMesh(tilt, new THREE.SphereGeometry(0.34, 20, 14), bodyMat, 0, 0.02, 0.04);
    fuselage.scale.set(0.84, 0.50, 1.28);
    const glass = addMesh(tilt, new THREE.SphereGeometry(0.22, 16, 12), glassMat, 0, 0.09, -0.28);
    glass.scale.set(0.70, 0.48, 0.78);
    const belly = addMesh(tilt, new THREE.SphereGeometry(0.30, 16, 10), darkMat, 0, -0.10, 0.06);
    belly.scale.set(0.80, 0.36, 1.20);
    for (const sx of [-1, 1]) {
      addMesh(tilt, new THREE.BoxGeometry(0.055, 0.11, 0.46), darkMat, sx * 0.26, 0.03, 0.02);
    }
    const eng = addMesh(tilt, new THREE.SphereGeometry(0.13, 12, 8), darkMat, 0, 0.15, 0.18);
    eng.scale.set(0.9, 0.5, 1.4);

    // 尾梁（向 +Z 收细）+ 垂尾 + 平尾
    const boom = addMesh(tilt, new THREE.CylinderGeometry(0.048, 0.078, 0.74, 8), darkMat, 0, 0.05, 0.66);
    boom.rotation.x = Math.PI / 2;
    addMesh(tilt, new THREE.BoxGeometry(0.04, 0.28, 0.18), accentMat, 0, 0.20, 0.98);
    addMesh(tilt, new THREE.BoxGeometry(0.46, 0.022, 0.12), accentMat, 0, 0.10, 0.88);

    // 尾桨：绕 X 轴旋转（叶片在 YZ 平面）
    const tailRotor = new THREE.Group();
    tailRotor.name = "tailRotor";
    tailRotor.position.set(0.08, 0.20, 1.02);
    const trHub = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), hubMat);
    const trBlade = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.32, 0.04), bladeMat);
    tailRotor.add(trHub, trBlade);
    tilt.add(tailRotor);

    // 旋翼轴 + 四叶主旋翼（绕 Y）+ 半透明扫掠盘 + 桨毂顶灯
    addMesh(tilt, new THREE.CylinderGeometry(0.04, 0.05, 0.16, 8), darkMat, 0, 0.28, -0.02);
    const rotor = new THREE.Group();
    rotor.name = "rotor";
    rotor.position.set(0, 0.40, -0.02);
    const hub = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), hubMat);
    const bladeGeo = new THREE.BoxGeometry(1.36, 0.022, 0.09);
    const blade = new THREE.Mesh(bladeGeo, bladeMat);
    const blade2 = new THREE.Mesh(bladeGeo, bladeMat);
    blade2.rotation.y = Math.PI / 2;
    rotor.add(hub, blade, blade2);
    tilt.add(rotor);
    addMesh(tilt, new THREE.SphereGeometry(0.03, 8, 6), redMat, 0, 0.50, -0.02);
    const blur = addMesh(tilt, new THREE.CircleGeometry(0.70, 28), blurMat, 0, 0.385, -0.02); // 略低于桨叶，避免深度打架
    blur.rotation.x = -Math.PI / 2;

    // 下反短翼 + 翼尖火箭巢（头朝前 −Z）+ 滑橇；机头回转机炮
    for (const sx of [-1, 1]) {
      const wing = addMesh(tilt, new THREE.BoxGeometry(0.42, 0.05, 0.22), darkMat, sx * 0.36, -0.01, -0.04);
      wing.rotation.z = sx * -0.16;
      const pod = addMesh(tilt, new THREE.CylinderGeometry(0.07, 0.07, 0.46, 8), darkMat, sx * 0.50, -0.09, -0.02);
      pod.rotation.x = Math.PI / 2;
      const tip = addMesh(tilt, new THREE.ConeGeometry(0.055, 0.13, 6), redMat, sx * 0.50, -0.09, -0.30);
      tip.rotation.x = -Math.PI / 2;
      const skid = addMesh(tilt, new THREE.CylinderGeometry(0.018, 0.018, 0.62, 6), darkMat, sx * 0.22, -0.30, 0.02);
      skid.rotation.x = Math.PI / 2;
      addMesh(tilt, new THREE.BoxGeometry(0.03, 0.14, 0.03), darkMat, sx * 0.18, -0.23, 0.16);
      addMesh(tilt, new THREE.BoxGeometry(0.03, 0.14, 0.03), darkMat, sx * 0.18, -0.23, -0.12);
    }
    addMesh(tilt, new THREE.SphereGeometry(0.065, 10, 8), darkMat, 0, -0.13, -0.36);
    const gun = addMesh(tilt, new THREE.CylinderGeometry(0.022, 0.03, 0.34, 6), darkMat, 0, -0.15, -0.54);
    gun.rotation.x = Math.PI / 2;

    // 整机放大 15%（滑橇因此更低，悬停高度见 CFG.HELI_HOVER）
    tilt.scale.setScalar(1.15);
    bakeStaticMeshes(tilt);
    // 模板 userData 只放原始值（Three 的 clone 用 JSON 深拷贝 userData，放 Object3D 会循环引用）；
    // tilt / rotor / tailRotor / marker 由 makeHeliMesh 克隆后按 name 回查
    return group;
  }

  function makeHeliMesh(kind) {
    let tpl = heliTemplates.get(kind);
    if (!tpl) {
      tpl = buildHeliTemplate(kind);
      heliTemplates.set(kind, tpl);
    }
    const group = tpl.clone(true);
    cloneMats(group);
    const flashMats = [];
    group.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = false;
      o.receiveShadow = false;
      if (o.material && o.material.emissive && o.name !== "marker") flashMats.push(o);
    });
    group.userData.flashMats = flashMats;
    group.userData.tilt = group.getObjectByName("tilt");
    group.userData.rotor = group.getObjectByName("rotor");
    group.userData.tailRotor = group.getObjectByName("tailRotor");
    group.userData.marker = group.getObjectByName("marker");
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

  // ====================== 基地老鹰：展翅金鹰纪念碑 ======================
  // 全 3D 程序化建模：石座 → 金箍 → 铆钉顶板 → 铜球 → 展翅金鹰。
  // 固定俯视机位下主要看到翅膀顶面与头颈，所以翅膀用多层羽片叠出扇形轮廓，
  // 头、颈、尾留白（白头海雕式配色），在暖色战场上一眼可辨。
  // 零件按材质合批（mergeParts），整座纪念碑约 10 个 Mesh。

  const EAGLE_GEO = {};
  const eagleTexCache = { stone: null, plate: null };

  /** 共享单位几何体（羽片 = 拉长的椭球；台阶 = 略收分的圆柱） */
  function eagleGeometry() {
    if (!EAGLE_GEO.sphere) {
      EAGLE_GEO.sphere = new THREE.SphereGeometry(1, 20, 14);
      EAGLE_GEO.feather = new THREE.SphereGeometry(1, 10, 7);
      EAGLE_GEO.cone = new THREE.ConeGeometry(1, 1, 12);
      EAGLE_GEO.cyl = new THREE.CylinderGeometry(1, 1, 1, 24);
      EAGLE_GEO.tier = new THREE.CylinderGeometry(0.93, 1, 1, 24);
      EAGLE_GEO.disc = new THREE.CircleGeometry(1, 32);
      EAGLE_GEO.ring = new THREE.TorusGeometry(1, 0.045, 8, 40);
    }
    return EAGLE_GEO;
  }

  /** 底座石面：横向錾刻纹 + 细碎斑点，贴在圆柱侧面成环线 */
  function eagleStoneTexture() {
    if (eagleTexCache.stone) return eagleTexCache.stone;
    const S = 128;
    const c = document.createElement("canvas");
    c.width = c.height = S;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#6c7078";
    ctx.fillRect(0, 0, S, S);
    let seed = 11;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let b = 0; b < 8; b++) { // 横向石纹带
      const v = 96 + Math.floor(rnd() * 30);
      ctx.fillStyle = `rgba(${v},${v + 4},${v + 12},0.35)`;
      ctx.fillRect(0, (b * S) / 8, S, S / 16);
    }
    for (let i = 0; i < 160; i++) { // 斑点
      const v = 60 + Math.floor(rnd() * 90);
      ctx.fillStyle = `rgba(${v},${v + 4},${v + 10},${0.2 + rnd() * 0.3})`;
      ctx.beginPath();
      ctx.arc(rnd() * S, rnd() * S, 0.6 + rnd() * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "rgba(20,22,28,0.55)"; // 上下沿錾缝
    ctx.fillRect(0, 1, S, 2);
    ctx.fillRect(0, S - 3, S, 2);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(6, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    eagleTexCache.stone = tex;
    return tex;
  }

  /** 顶板：铆钉钢盘 */
  function eaglePlateTexture() {
    if (eagleTexCache.plate) return eagleTexCache.plate;
    const S = 128;
    const c = document.createElement("canvas");
    c.width = c.height = S;
    const ctx = c.getContext("2d");
    const g = ctx.createLinearGradient(0, 0, S, S);
    g.addColorStop(0, "#a8aeb8");
    g.addColorStop(0.5, "#6e747e");
    g.addColorStop(1, "#3e444c");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    ctx.strokeStyle = "#2a2e34";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S * 0.4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#c8ced6";
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const x = S / 2 + Math.cos(a) * S * 0.36;
      const y = S / 2 + Math.sin(a) * S * 0.36;
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#1c2026";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    eagleTexCache.plate = tex;
    return tex;
  }

  /** 零件描述（几何 + 材质 + 变换），便于左右镜像与按材质合批 */
  function eaglePart(list, geo, material, x, y, z, rx, ry, rz, sx, sy, sz) {
    list.push({ geo, material, x, y, z, rx, ry, rz, sx, sy, sz });
  }

  /** 关于 x=0 平面镜像：位置 x 取反，欧拉角 ry / rz 取反（rx 不变） */
  function mirrorEagleParts(parts) {
    return parts.map((p) => ({
      geo: p.geo, material: p.material, x: -p.x, y: p.y, z: p.z,
      rx: p.rx, ry: -p.ry, rz: -p.rz, sx: p.sx, sy: p.sy, sz: p.sz,
    }));
  }

  /** 按材质合批成少量 Mesh（变换烘焙进几何）；deadMatOf 给鹰身零件挂焦黑材质 */
  function mergeEagleParts(parts, deadMatOf, deadTint) {
    const buckets = new Map();
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      const m = new THREE.Mesh(p.geo, p.material);
      m.position.set(p.x, p.y, p.z);
      m.rotation.set(p.rx, p.ry, p.rz);
      m.scale.set(p.sx, p.sy, p.sz);
      m.updateMatrix();
      let list = buckets.get(p.material);
      if (!list) {
        list = [];
        buckets.set(p.material, list);
      }
      list.push(m);
    }
    const out = [];
    buckets.forEach((list, material) => {
      const merged = new THREE.Mesh(mergeParts(list), material);
      merged.castShadow = false;
      merged.receiveShadow = true;
      merged.matrixAutoUpdate = false;
      merged.updateMatrix();
      if (deadMatOf) merged.userData.deadMat = deadMatOf(material);
      if (deadTint) merged.userData.deadTint = deadTint;
      out.push(merged);
    });
    return out;
  }

  /**
   * 右翼零件（翼局部坐标：+X 向外、+Z 向前、原点在肩关节）
   * 臂段 / 手段撑起前缘厚度；初级飞羽 7 片从翼尖前缘逐片向后展开；
   * 次级飞羽 5 片填满翼根后缘；两层浅金覆羽压在飞羽根部，俯视呈鳞状层次。
   */
  function eagleWingParts(G, gold, goldDeep, goldHi) {
    const W = [];
    const put = (geo, material, x, y, z, rx, ry, rz, sx, sy, sz) =>
      eaglePart(W, geo, material, x, y, z, rx, ry, rz, sx, sy, sz);
    put(G.sphere, gold, 0.17, 0.015, 0.035, 0, 0, 0, 0.23, 0.065, 0.105);
    put(G.sphere, gold, 0.40, 0.01, -0.005, 0, -0.06, 0, 0.15, 0.045, 0.075);
    for (let i = 0; i < 7; i++) {
      const a = 0.04 + i * 0.125;
      const len = 0.56 - i * 0.022;
      const bx = 0.33, bz = -0.03 - i * 0.022;
      put(G.feather, i & 1 ? goldDeep : gold, bx + Math.cos(a) * len / 2, 0.012 - i * 0.0035,
        bz - Math.sin(a) * len / 2, 0, a, 0, len / 2, 0.016, 0.036);
    }
    for (let i = 0; i < 5; i++) {
      const a = 0.92 + i * 0.075;
      const len = 0.34 - i * 0.012;
      const bx = 0.04 + i * 0.064, bz = -0.07 - i * 0.012;
      put(G.feather, i & 1 ? goldDeep : gold, bx + Math.cos(a) * len / 2, -0.008,
        bz - Math.sin(a) * len / 2, 0, a, 0, len / 2, 0.014, 0.04);
    }
    for (let i = 0; i < 7; i++) {
      const a = 0.1 + i * 0.13;
      const len = 0.26 - i * 0.012;
      const bx = 0.07 + i * 0.05, bz = -i * 0.03;
      put(G.feather, goldHi, bx + Math.cos(a) * len / 2, 0.03,
        bz - Math.sin(a) * len / 2, 0, a, 0, len / 2, 0.018, 0.05);
    }
    for (let i = 0; i < 6; i++) {
      const a = i * 0.1;
      const len = 0.17;
      const bx = 0.05 + i * 0.075, bz = 0.075 - i * 0.028;
      put(G.feather, gold, bx + Math.cos(a) * len / 2, 0.052,
        bz - Math.sin(a) * len / 2, 0, a, 0, len / 2, 0.016, 0.042);
    }
    return W;
  }

  /**
   * 基地老鹰：全 3D 展翅金鹰纪念碑（占 2×2 格，原点在地面中心，面朝 +Z）
   * 结构：root
   *   ├─ 底座合批 Mesh（石台 / 金箍 / 铆钉顶板 / 铜球）
   *   └─ eagleBody（鹰身合批 + 左右翼 Group，阵亡时倾倒垂翅）
   */
  function makeEagleMesh() {
    const G = eagleGeometry();
    // —— 材质：每次新建（阵亡会被换成焦黑材质，复活时整体重建）——
    const gold = mat(0xd9a63a, { metalness: 0.78, roughness: 0.3, emissive: 0x6a4408, emissiveIntensity: 0.2 });
    const goldDeep = mat(0xbf8e2c, { metalness: 0.78, roughness: 0.34, emissive: 0x5a3806, emissiveIntensity: 0.18 });
    const goldHi = mat(0xf3cc5c, { metalness: 0.82, roughness: 0.22, emissive: 0x7a5510, emissiveIntensity: 0.24 });
    const white = mat(0xf3efe4, { metalness: 0.2, roughness: 0.5, emissive: 0x4a4640, emissiveIntensity: 0.22 });
    const beak = mat(0xe8982e, { metalness: 0.55, roughness: 0.32, emissive: 0x5a3208, emissiveIntensity: 0.2 });
    const eye = mat(0x15120f, { metalness: 0.8, roughness: 0.15 });
    const eyeHi = mat(0xffffff, { metalness: 0.1, roughness: 0.3, emissive: 0xffffff, emissiveIntensity: 0.6 });
    const bronze = mat(0x9a7440, { metalness: 0.7, roughness: 0.42, emissive: 0x2a1a06, emissiveIntensity: 0.15 });
    const stone = new THREE.MeshPhongMaterial({ map: eagleStoneTexture(), shininess: 12, specular: new THREE.Color(0x2a2c30) });
    const plate = new THREE.MeshPhongMaterial({ map: eaglePlateTexture(), shininess: 40, specular: new THREE.Color(0x8a9098) });
    // 阵亡焦黑材质（按原材质映射，保留明暗层次）
    const deadGold = new THREE.MeshLambertMaterial({ color: 0x3b3835 });
    const deadDeep = new THREE.MeshLambertMaterial({ color: 0x2f2c2a });
    const deadWhite = new THREE.MeshLambertMaterial({ color: 0x706b64 });
    const deadBeak = new THREE.MeshLambertMaterial({ color: 0x2a2724 });
    const deadEye = new THREE.MeshLambertMaterial({ color: 0x0a0a0a });
    const deadOf = (m) => (m === gold || m === goldHi ? deadGold
      : m === goldDeep ? deadDeep : m === white ? deadWhite
      : m === eye || m === eyeHi ? deadEye : deadBeak);

    const root = new THREE.Group();

    // —— 底座：两层石台 + 金箍 + 铆钉顶板 + 球托 + 铜球（赤道金环）——
    const base = [];
    const put = (geo, material, x, y, z, rx, ry, rz, sx, sy, sz) =>
      eaglePart(base, geo, material, x, y, z, rx, ry, rz, sx, sy, sz);
    put(G.tier, stone, 0, 0.07, 0, 0, 0, 0, 0.92, 0.14, 0.92);
    put(G.tier, stone, 0, 0.19, 0, 0, 0, 0, 0.78, 0.10, 0.78);
    put(G.cyl, goldDeep, 0, 0.255, 0, 0, 0, 0, 0.72, 0.03, 0.72);
    put(G.tier, stone, 0, 0.30, 0, 0, 0, 0, 0.66, 0.06, 0.66);
    put(G.disc, plate, 0, 0.334, 0, -Math.PI / 2, 0, 0, 0.64, 0.64, 1);
    put(G.cyl, bronze, 0, 0.36, 0, 0, 0, 0, 0.14, 0.06, 0.14);
    put(G.sphere, bronze, 0, 0.60, 0, 0, 0, 0, 0.27, 0.27, 0.27);
    put(G.ring, gold, 0, 0.60, 0, Math.PI / 2, 0, 0, 0.27, 0.27, 0.27);
    for (const m of mergeEagleParts(base, null, 0.5)) root.add(m);

    // —— 鹰身（局部原点在铜球顶，面朝 +Z）——
    const bird = new THREE.Group();
    bird.position.y = 0.87;
    const body = [];
    const bput = (geo, material, x, y, z, rx, ry, rz, sx, sy, sz) =>
      eaglePart(body, geo, material, x, y, z, rx, ry, rz, sx, sy, sz);
    // 躯干：前倾挺胸 + 背部肩胛
    bput(G.sphere, gold, 0, 0.42, 0, 0.12, 0, 0, 0.24, 0.34, 0.21);
    bput(G.sphere, gold, 0, 0.33, 0.09, 0.1, 0, 0, 0.17, 0.2, 0.12);
    bput(G.sphere, goldDeep, 0, 0.60, -0.04, 0.2, 0, 0, 0.2, 0.12, 0.16);
    // 颈 + 头（白）
    bput(G.sphere, white, 0, 0.74, 0.05, 0, 0, 0, 0.1, 0.14, 0.1);
    bput(G.sphere, white, 0, 0.86, 0.08, 0, 0, 0, 0.14, 0.135, 0.15);
    // 颈部羽领：一圈下垂小羽
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      bput(G.feather, white, Math.cos(a) * 0.115, 0.68, 0.04 + Math.sin(a) * 0.115,
        0, Math.PI - a, 0.75, 0.03, 0.06, 0.022);
    }
    // 喙：上喙前伸略下勾 + 下喙 + 喙尖钩
    bput(G.cone, beak, 0, 0.855, 0.30, Math.PI / 2 + 0.1, 0, 0, 0.052, 0.17, 0.05);
    bput(G.cone, beak, 0, 0.815, 0.265, Math.PI / 2 + 0.05, 0, 0, 0.038, 0.1, 0.034);
    bput(G.sphere, beak, 0, 0.825, 0.385, 0, 0, 0, 0.026, 0.035, 0.026);
    // 眼 + 高光 + 眉脊（压出凶相）
    for (const s of [1, -1]) {
      bput(G.sphere, eye, s * 0.082, 0.885, 0.19, 0, 0, 0, 0.024, 0.024, 0.024);
      bput(G.sphere, eyeHi, s * 0.09, 0.893, 0.205, 0, 0, 0, 0.008, 0.008, 0.008);
      bput(G.feather, white, s * 0.085, 0.918, 0.175, 0, s * 0.45, s * 0.3, 0.052, 0.016, 0.04);
    }
    // 尾羽：白，5 片扇形向后下方展开
    for (let i = -2; i <= 2; i++) {
      const b = i * 0.16, tilt = -0.5, len = 0.44 - Math.abs(i) * 0.035;
      const dx = Math.sin(b), dy = Math.cos(b) * Math.sin(tilt), dz = -Math.cos(b) * Math.cos(tilt);
      bput(G.feather, white, dx * len / 2, 0.22 + dy * len / 2, -0.18 + dz * len / 2,
        tilt, Math.PI / 2 - b, 0, len / 2, 0.014, 0.055);
    }
    // 腿 + 爪（抓在铜球顶）
    for (const s of [1, -1]) {
      bput(G.cyl, beak, s * 0.095, 0.10, 0.10, 0, 0, 0, 0.026, 0.14, 0.026);
      bput(G.sphere, beak, s * 0.095, 0.025, 0.12, 0, 0, 0, 0.04, 0.03, 0.05);
      bput(G.feather, beak, s * 0.095, -0.012, 0.165, 0.5, 0, 0, 0.018, 0.015, 0.06);
      bput(G.feather, beak, s * 0.125, -0.012, 0.15, 0.5, s * 0.5, 0, 0.017, 0.014, 0.058);
      bput(G.feather, beak, s * 0.065, -0.012, 0.15, 0.5, -s * 0.5, 0, 0.017, 0.014, 0.058);
      bput(G.feather, beak, s * 0.095, -0.01, 0.075, -0.45, 0, 0, 0.016, 0.014, 0.05);
    }
    for (const m of mergeEagleParts(body, deadOf)) bird.add(m);

    // —— 双翼：右翼建模，左翼镜像；上反 26°、略后掠 ——
    const wingRParts = eagleWingParts(G, gold, goldDeep, goldHi);
    const wingR = new THREE.Group();
    const wingL = new THREE.Group();
    for (const m of mergeEagleParts(wingRParts, deadOf)) wingR.add(m);
    for (const m of mergeEagleParts(mirrorEagleParts(wingRParts), deadOf)) wingL.add(m);
    wingR.position.set(0.19, 0.50, 0.03);
    wingR.rotation.set(0, 0.12, 0.45);
    wingL.position.set(-0.19, 0.50, 0.03);
    wingL.rotation.set(0, -0.12, -0.45);
    bird.add(wingR, wingL);
    root.add(bird);

    root.userData.eagleBody = bird;
    root.userData.eagleWings = [wingR, wingL];
    return root;
  }

  /** 老鹰阵亡：鹰身换焦黑材质、底座压暗，整体倾倒垂翅（复活时 scene 会重建模型） */
  function markEagleDead(root) {
    const u = root.userData || (root.userData = {});
    root.traverse((o) => {
      if (!o.isMesh) return;
      if (o.userData.deadMat) {
        const old = o.material;
        o.material = o.userData.deadMat;
        if (old && old.dispose) old.dispose();
      } else if (o.userData.deadTint) {
        o.material = o.material.clone();
        o.material.color.multiplyScalar(o.userData.deadTint);
        if (o.material.emissive) o.material.emissive.setHex(0x000000);
      }
    });
    if (u.eagleBody) {
      u.eagleBody.rotation.z = 0.22;
      u.eagleBody.rotation.x = -0.08;
      u.eagleBody.position.y -= 0.04;
    }
    if (u.eagleWings) {
      u.eagleWings[0].rotation.z = -0.5;
      u.eagleWings[1].rotation.z = 0.5;
    }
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
    heli:   { accent: "#c0ca33", soft: "#e6ee9c", deep: "#4a4e0e", label: "升" },
    rapid:  { accent: "#fb7185", soft: "#fecdd3", deep: "#7a1830", label: "连" },
    ship:   { accent: "#53d7e8", soft: "#b8f1f8", deep: "#0e5468", label: "船" },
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
      // 俯视坦克（加命 = 坦克增援）：双履带 + 车体 + 炮塔炮管
      ctx.fillRect(-size * 0.19, -size * 0.14, size * 0.07, size * 0.36);   // 左履带
      ctx.strokeRect(-size * 0.19, -size * 0.14, size * 0.07, size * 0.36);
      ctx.fillRect(size * 0.12, -size * 0.14, size * 0.07, size * 0.36);    // 右履带
      ctx.strokeRect(size * 0.12, -size * 0.14, size * 0.07, size * 0.36);
      ctx.fillRect(-size * 0.12, -size * 0.09, size * 0.24, size * 0.28);   // 车体
      ctx.strokeRect(-size * 0.12, -size * 0.09, size * 0.24, size * 0.28);
      ctx.fillRect(-size * 0.025, -size * 0.22, size * 0.05, size * 0.22);  // 炮管
      ctx.strokeRect(-size * 0.025, -size * 0.22, size * 0.05, size * 0.22);
      ctx.beginPath();                                                      // 炮塔
      ctx.arc(0, size * 0.07, size * 0.07, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (kind === "boot") {
      // 侧视靴子剪影：左侧靴筒 + 右伸脚掌，鞋底/靴口高光 + 速度线
      ctx.beginPath();
      ctx.moveTo(-size * 0.11, -size * 0.22);                                  // 靴筒后上
      ctx.lineTo(size * 0.02, -size * 0.22);                                   // 靴筒前上
      ctx.lineTo(size * 0.02, -size * 0.02);                                   // 靴筒前缘
      ctx.quadraticCurveTo(size * 0.02, size * 0.06, size * 0.10, size * 0.07); // 脚背弧
      ctx.quadraticCurveTo(size * 0.18, size * 0.08, size * 0.20, size * 0.15); // 脚尖弧
      ctx.lineTo(size * 0.20, size * 0.19);                                    // 鞋头落地
      ctx.lineTo(-size * 0.11, size * 0.19);                                   // 鞋底
      ctx.closePath();                                                         // 后跟回包
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = theme.soft;
      ctx.fillRect(-size * 0.11, size * 0.14, size * 0.31, size * 0.05);       // 鞋底条
      ctx.fillRect(-size * 0.135, -size * 0.24, size * 0.155, size * 0.05);    // 靴口沿
      ctx.strokeStyle = theme.soft;
      ctx.lineWidth = Math.max(1.5, size * 0.03);
      ctx.beginPath();                                                         // 速度线
      ctx.moveTo(-size * 0.24, -size * 0.04);
      ctx.lineTo(-size * 0.15, -size * 0.04);
      ctx.moveTo(-size * 0.22, size * 0.06);
      ctx.lineTo(-size * 0.14, size * 0.06);
      ctx.stroke();
    } else if (kind === "heal") {
      // 扳手：斜置开口扳手 = V 形开口头部 + 手柄 + 中空尾环（维修）
      ctx.rotate(Math.PI / 4);                                 // 斜 45° 站姿
      const hy = -size * 0.14, R = size * 0.11;                // 头部圆心 / 半径
      const a0 = -Math.PI / 2 - 0.7, a1 = -Math.PI / 2 + 0.7;  // 开口方位角
      ctx.beginPath();                                         // 头部（大弧绕过底部）
      ctx.moveTo(R * Math.cos(a0), hy + R * Math.sin(a0));
      ctx.arc(0, hy, R, a0, a1, true);
      ctx.lineTo(0, hy + size * 0.05);                         // 缺口谷点 → V 形钳口
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillRect(-size * 0.035, hy, size * 0.07, size * 0.32);  // 手柄
      ctx.strokeRect(-size * 0.035, hy, size * 0.07, size * 0.32);
      ctx.beginPath();                                         // 尾环（双弧反向挖孔）
      ctx.arc(0, hy + size * 0.30, size * 0.085, 0, Math.PI * 2);
      ctx.moveTo(size * 0.045, hy + size * 0.30);
      ctx.arc(0, hy + size * 0.30, size * 0.045, 0, Math.PI * 2, true);
      ctx.fill();
      ctx.stroke();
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
    } else if (kind === "heli") {
      // 俯视武装直升机（机头朝上）：主旋翼横线 + 尾梁 + 尾桨 + 两侧武器吊舱 + 机身椭圆 + 座舱玻璃 + 桨毂
      ctx.strokeStyle = theme.soft;
      ctx.lineWidth = Math.max(2, size * 0.035);
      ctx.beginPath();                                                         // 主旋翼（左右两叶）
      ctx.moveTo(-size * 0.36, -size * 0.03);
      ctx.lineTo(size * 0.36, -size * 0.03);
      ctx.stroke();
      ctx.beginPath();                                                         // 尾桨
      ctx.moveTo(-size * 0.08, size * 0.30);
      ctx.lineTo(size * 0.08, size * 0.30);
      ctx.stroke();
      ctx.fillStyle = theme.accent;
      ctx.fillRect(-size * 0.025, size * 0.10, size * 0.05, size * 0.20);      // 尾梁
      ctx.fillRect(-size * 0.20, size * 0.02, size * 0.06, size * 0.10);      // 武器吊舱 ×2
      ctx.fillRect(size * 0.14, size * 0.02, size * 0.06, size * 0.10);
      ctx.beginPath();                                                         // 机身
      ctx.ellipse(0, size * 0.02, size * 0.11, size * 0.17, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = theme.soft;
      ctx.beginPath();                                                         // 座舱玻璃
      ctx.ellipse(0, -size * 0.06, size * 0.065, size * 0.06, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();                                                         // 桨毂
      ctx.arc(0, -size * 0.03, size * 0.035, 0, Math.PI * 2);
      ctx.fill();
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
    } else if (kind === "ship") {
      // 帆船：梯形船体 + 桅杆三角帆 + 船下水波
      ctx.beginPath();                                  // 船体
      ctx.moveTo(-size * 0.18, size * 0.04);
      ctx.lineTo(size * 0.18, size * 0.04);
      ctx.lineTo(size * 0.10, size * 0.16);
      ctx.lineTo(-size * 0.10, size * 0.16);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();                                  // 三角帆
      ctx.moveTo(0, -size * 0.22);
      ctx.lineTo(size * 0.13, size * 0.0);
      ctx.lineTo(-size * 0.02, size * 0.0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = theme.soft;                     // 水波
      ctx.lineWidth = Math.max(1.5, size * 0.028);
      ctx.beginPath();
      ctx.moveTo(-size * 0.16, size * 0.22);
      ctx.lineTo(-size * 0.08, size * 0.20);
      ctx.moveTo(-size * 0.02, size * 0.23);
      ctx.lineTo(size * 0.06, size * 0.21);
      ctx.stroke();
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

  let turretTpl = null;
  function buildTurretTemplate() {
    const group = new THREE.Group();
    const iron = mat(0x6a3034, { metalness: 0.62, roughness: 0.32 });
    const dark = mat(0x2a1818, { metalness: 0.5, roughness: 0.4 });
    const glow = mat(0xff6050, { emissive: 0xff3020, emissiveIntensity: 0.7, metalness: 0.2 });
    addMesh(group, new THREE.CylinderGeometry(0.38, 0.44, 0.16, 10), dark, 0, 0.08, 0);
    addMesh(group, new THREE.CylinderGeometry(0.30, 0.34, 0.22, 10), iron, 0, 0.26, 0);
    const head = new THREE.Group();
    head.name = "head";
    head.position.y = 0.42;
    addMesh(head, new THREE.SphereGeometry(0.16, 10, 8), iron, 0, 0, 0);
    const barrel = addMesh(head, new THREE.CylinderGeometry(0.045, 0.055, 0.42, 8), dark, 0, 0.02, -0.28);
    barrel.rotation.x = Math.PI / 2;
    addMesh(head, new THREE.SphereGeometry(0.05, 8, 6), glow, 0, 0.12, 0);
    group.add(head);
    return group;
  }

  function makeTurretMesh() {
    if (!turretTpl) turretTpl = buildTurretTemplate();
    const group = turretTpl.clone(true);
    cloneMats(group);
    const flashMats = [];
    group.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = false;
      o.receiveShadow = false;
      if (o.material && o.material.emissive) flashMats.push(o);
    });
    group.userData.flashMats = flashMats;
    group.userData.head = group.getObjectByName("head");
    return group;
  }

  let mineTpl = null;
  function makeMineMesh() {
    if (!mineTpl) {
      const g = new THREE.Group();
      const body = mat(0x3a2a18, { metalness: 0.4, roughness: 0.45 });
      const lamp = mat(0xffb347, { emissive: 0xff8020, emissiveIntensity: 0.9, metalness: 0.15 });
      addMesh(g, new THREE.CylinderGeometry(0.22, 0.26, 0.08, 8), body, 0, 0.04, 0);
      const tip = addMesh(g, new THREE.SphereGeometry(0.07, 8, 6), lamp, 0, 0.12, 0);
      tip.name = "lamp";
      mineTpl = g;
    }
    const group = mineTpl.clone(true);
    cloneMats(group);
    group.userData.lamp = group.getObjectByName("lamp");
    group.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
    return group;
  }

  return {
    COLORS, yawFromDir, MUZZLE_Z,
    makeTankMesh, makeHeliMesh, makeBulletMesh, makeEagleMesh, markEagleDead, makePowerupMesh,
    makeTurretMesh, makeMineMesh,
    powerupIconURL, drawPowerupIcon,
  };
})();
