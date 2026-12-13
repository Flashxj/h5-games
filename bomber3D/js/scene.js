'use strict';

/* ================= Three.js 场景：地形 + 实体同步 + Render API =================
   Scene3D.create(canvas, wrap) → { Render, FX, resize, scene, camera, renderer }
   并挂 window.Render / window.FX。逻辑层（game.js）只通过 Render 与 FX 接口通信。 */

const Scene3D = (() => {
  const TILE = { FLOOR: 0, HARD: 1, BRICK: 2 };

  /**
   * 固定画质：细节放在烘焙贴图上，运行时压像素比、阴影分辨率和光源数量。
   * 高分屏封顶 1.5，已有足够像素时关掉 MSAA。
   */
  function qualitySettings() {
    const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    const pixelRatio = Math.min(dpr, 1.5);
    return {
      pixelRatio, shadows: true, shadowMapSize: 1024,
      particleMax: 500, antialias: pixelRatio < 1.5,
      hemi: 1.35, sun: 2.05, exposure: 1.42,
    };
  }

  function create(canvas, wrap) {
    const W = COLS;
    const H = ROWS;
    const CENTER = new THREE.Vector3(W / 2, 0, H / 2);

    const qs = qualitySettings();

    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !!qs.antialias,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = qs.exposure;
    renderer.setPixelRatio(qs.pixelRatio);
    renderer.shadowMap.enabled = qs.shadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // 草绿战场
    renderer.setClearColor(0x6e8a4e, 1);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x8aa070, 0.010);

    // ---- 相机（俯视斜角 + 整图精确取景：场地恰好铺满画布，窗口缩放自动重取景） ----
    const camera = new THREE.PerspectiveCamera(CAM_FOV, 1, 0.1, 160);
    const camSpan = Math.max(W, H);   // 整图跨度：仅供菜单巡航与阴影范围
    camera.up.set(0, 1, 0);

    // 相机方向（从注视点指向相机）：沿用原俯角；距离 camDist 按画面精确反解
    const camDir = new THREE.Vector3(0, CAM_PITCH_H_K, CAM_PITCH_BK_K).normalize();
    let camDist = camSpan * 1.3;            // 初始猜测，fitCamera() 校正
    const _projV = new THREE.Vector3();

    /** 反解取景距离：投影地图四角到 NDC，等比缩放距离使外接矩形 ≤ CAM_FILL，迭代收敛 */
    function fitCamera() {
      const corners = [[0, 0], [W, 0], [0, H], [W, H]];
      for (let i = 0; i < 3; i++) {
        camera.position.copy(CENTER).addScaledVector(camDir, camDist);
        camera.lookAt(CENTER);
        camera.updateMatrixWorld();
        let ext = 0;
        for (const [x, z] of corners) {
          _projV.set(x, 0, z).project(camera);
          ext = Math.max(ext, Math.abs(_projV.x), Math.abs(_projV.y));
        }
        if (ext < 1e-4) break;
        camDist = Math.max(CAM_DIST_MIN, Math.min(CAM_DIST_MAX, camDist * ext / CAM_FILL));
      }
      camera.position.copy(CENTER).addScaledVector(camDir, camDist);
      camera.lookAt(CENTER);
    }

    // ---- 天空穹顶 ----
    const skyGeo = new THREE.SphereGeometry(90, 24, 12);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0xb8d0e6) },
        midColor: { value: new THREE.Color(0x9ab88e) },
        bottomColor: { value: new THREE.Color(0x7a9a5e) },
      },
      vertexShader: `
        varying vec3 vWorld;
        void main() {
          vec4 p = modelMatrix * vec4(position, 1.0);
          vWorld = normalize(p.xyz);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 midColor;
        uniform vec3 bottomColor;
        varying vec3 vWorld;
        void main() {
          float h = clamp(vWorld.y * 0.5 + 0.5, 0.0, 1.0);
          vec3 col = mix(bottomColor, midColor, smoothstep(0.0, 0.45, h));
          col = mix(col, topColor, smoothstep(0.45, 1.0, h));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    scene.add(new THREE.Mesh(skyGeo, skyMat));

    // ---- 灯光 ----
    const hemi = new THREE.HemisphereLight(0xe8f0d8, 0x4a5a38, qs.hemi);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff4dc, qs.sun);
    sun.position.set(W * 0.55, camSpan * 1.3, H * 0.45);
    sun.castShadow = qs.shadows;
    sun.shadow.bias = -0.00045;
    sun.shadow.normalBias = 0.035;
    sun.shadow.radius = 1.25;
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 160;
    // 阴影相机覆盖整张地图（以地图中心为基准，按对角线留余量）
    const shadowSpan = camSpan * 0.85;
    sun.shadow.camera.left = -shadowSpan;
    sun.shadow.camera.right = shadowSpan;
    sun.shadow.camera.top = shadowSpan;
    sun.shadow.camera.bottom = -shadowSpan;
    sun.shadow.mapSize.set(qs.shadowMapSize, qs.shadowMapSize);
    scene.add(sun);
    // 阴影相机跟随太阳位置对准地图中心
    sun.target.position.copy(CENTER);
    scene.add(sun.target);
    const rim = new THREE.DirectionalLight(0xc8dcc8, 0.5);
    rim.position.set(-8, 8, -12);
    scene.add(rim);

    const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);
    const TEX = 256;

    function hash01(n) {
      const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
      return x - Math.floor(x);
    }
    function hash2(ix, iy) {
      const s = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453;
      return s - Math.floor(s);
    }

    /** 周期噪声，保证贴图无缝 */
    function vnoise(x, y, period) {
      const x0 = Math.floor(x), y0 = Math.floor(y);
      const fx = x - x0, fy = y - y0;
      const ux = fx * fx * (3 - 2 * fx);
      const uy = fy * fy * (3 - 2 * fy);
      const h = (ix, iy) => hash2(((ix % period) + period) % period, ((iy % period) + period) % period);
      const a = h(x0, y0), b = h(x0 + 1, y0), c = h(x0, y0 + 1), d = h(x0 + 1, y0 + 1);
      return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
    }

    function fbm(x, y, period) {
      let v = 0, amp = 0.55, f = 1, p = period;
      for (let i = 0; i < 4; i++) {
        v += amp * vnoise(x * f, y * f, p);
        f *= 2;
        amp *= 0.5;
        p *= 2;
      }
      return v;
    }

    function finishTex(tex, wrap) {
      tex.anisotropy = aniso;
      tex.needsUpdate = true;
      if (wrap) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      return tex;
    }

    function makeDrawTexture(size, draw, wrap) {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const ctx = c.getContext('2d');
      draw(ctx, size);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return finishTex(tex, wrap);
    }

    function makeDataTexture(size, fill, srgb, wrap) {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(size, size);
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const v = fill(x, y, size);
          const i = (y * size + x) * 4;
          img.data[i] = v[0];
          img.data[i + 1] = v[1];
          img.data[i + 2] = v[2];
          img.data[i + 3] = v.length > 3 ? v[3] : 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      return finishTex(tex, wrap);
    }

    /** 由高度场烘焙切线空间法线 */
    function makeNormalMap(size, heightFn, strength, wrap) {
      const h = new Float32Array(size * size);
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) h[y * size + x] = heightFn(x, y, size);
      }
      const at = (x, y) => h[(((y % size) + size) % size) * size + (((x % size) + size) % size)];
      return makeDataTexture(size, (x, y) => {
        const l = at(x - 1, y), r = at(x + 1, y);
        const u = at(x, y - 1), d = at(x, y + 1);
        let nx = (l - r) * strength;
        let ny = (u - d) * strength;
        const nz = 1;
        const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
        nx *= inv; ny *= inv;
        return [(nx * 0.5 + 0.5) * 255, (ny * 0.5 + 0.5) * 255, ((nz * inv) * 0.5 + 0.5) * 255, 255];
      }, false, wrap);
    }

    function clampByte(v) { return v < 0 ? 0 : v > 255 ? 255 : v; }

    // ---- 草地贴图（棋盘深浅绿 + 细碎草叶） ----
    const grassTex = makeDrawTexture(TEX, (ctx, s) => {
      for (let i = 0; i < 40; i++) {
        const n = hash01(i * 2.3);
        ctx.fillStyle = n > 0.5 ? '#79c95a' : '#6db84f';
        ctx.beginPath();
        ctx.ellipse(hash01(i * 4.1) * s, hash01(i * 7.7) * s, 20 + n * 30, 14 + n * 20, n * 3, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let i = 0; i < 160; i++) {
        const n = hash01(i * 1.7);
        const x = n * s, y = hash01(i * 4.3) * s;
        const h = 10 + hash01(i + 5) * 22;
        const lean = (hash01(i + 9) - 0.5) * 12;
        ctx.strokeStyle = i % 5 === 0 ? '#a2e07a' : i % 3 ? '#82cc5c' : '#5fa842';
        ctx.lineWidth = 1.2 + hash01(i + 1) * 1.4;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + lean, y - h * 0.55, x + lean * 0.6, y - h);
        ctx.stroke();
      }
    }, true);
    grassTex.repeat.set(W / 3, H / 3);
    const grassNormal = makeNormalMap(TEX, (x, y, s) => 0.4 + fbm((x / s) * 3, (y / s) * 3, 3) * 0.35, 1.6, true);
    grassNormal.repeat.copy(grassTex.repeat);

    // ---- 砖块贴图（沿用 tank3D 的砌砖绘制，颜色偏暖红） ----
    const BRICK_COLS = 8, BRICK_ROWS = 8;
    function brickMetrics(s) {
      return { bw: s / BRICK_COLS, bh: s / BRICK_ROWS, gap: Math.max(4, s * 0.028) };
    }
    function brickHeight(x, y, s) {
      const { bw, bh, gap } = brickMetrics(s);
      const row = Math.min(BRICK_ROWS - 1, Math.max(0, Math.floor(y / bh)));
      const off = (row % 2) * (bw * 0.5);
      const period = BRICK_COLS * bw;
      const lx = (((x - off) % period) + period) % period;
      const col = Math.floor(lx / bw);
      const fx = lx - col * bw;
      const fy = y - row * bh;
      const inset = gap * 0.5;
      const n = hash01(row * 17.1 + col * 9.3);
      if (fx < inset || fx > bw - inset || fy < inset || fy > bh - inset) {
        return 0.16 + hash01(x * 0.17 + y * 0.13) * 0.05;
      }
      const nx = (fx - inset) / (bw - gap);
      const ny = (fy - inset) / (bh - gap);
      const edge = Math.min(nx, ny, 1 - nx, 1 - ny);
      const bevel = Math.min(1, edge / 0.14);
      let h = (0.58 + n * 0.16) * (0.72 + bevel * 0.28);
      h += (hash01(x * 1.7 + y * 2.1) - 0.5) * 0.035;
      if (n > 0.9 && nx > 0.62 && ny < 0.38) h *= 0.5;
      return h;
    }
    function paintBricks(ctx, s) {
      const { bw, bh, gap } = brickMetrics(s);
      ctx.fillStyle = '#3a241c';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 220; i++) {
        const mx = hash01(i * 1.7) * s, my = hash01(i * 2.9) * s;
        const g = 78 + hash01(i * 4) * 36;
        ctx.fillStyle = `rgba(${g | 0},${(g * 0.82) | 0},${(g * 0.68) | 0},0.45)`;
        ctx.fillRect(mx, my, 2, 2);
      }
      for (let row = 0; row < BRICK_ROWS; row++) {
        const off = (row % 2) * (bw * 0.5);
        for (let col = -1; col <= BRICK_COLS; col++) {
          const n = hash01(row * 17.1 + col * 9.3);
          const n2 = hash01(row * 3.4 + col * 8.2);
          let r = 172 + n * 54, g = 82 + n * 34, b = 52 + n * 20;
          if (n2 > 0.84) { r *= 0.7; g *= 0.68; b *= 0.66; }
          else if (n2 < 0.07) { r = 196; g = 172; b = 148; }
          const x = col * bw + off + gap * 0.5;
          const y = row * bh + gap * 0.5;
          const w = bw - gap, h = bh - gap;
          ctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
          ctx.fillRect(x, y, w, h);
          ctx.fillStyle = 'rgba(255,226,196,0.2)';
          ctx.fillRect(x, y, w, Math.max(2, h * 0.14));
          ctx.fillStyle = 'rgba(48,18,12,0.32)';
          ctx.fillRect(x, y + h * 0.78, w, h * 0.22);
          if (n > 0.9) {
            ctx.fillStyle = 'rgba(42,22,16,0.72)';
            ctx.beginPath();
            ctx.moveTo(x + w * 0.68, y + 1);
            ctx.lineTo(x + w - 1, y + 1);
            ctx.lineTo(x + w - 1, y + h * 0.36);
            ctx.closePath();
            ctx.fill();
          }
        }
      }
    }
    const brickTex = makeDrawTexture(TEX, paintBricks);
    const brickNormal = makeNormalMap(TEX, brickHeight, 3.2, false);

    // ---- 硬墙（石柱）贴图：拋光花岗岩 ----
    function steelSeam(px, py) {
      return Math.min(px, 1 - px, Math.abs(px - 0.5), py, 1 - py, Math.abs(py - 0.5));
    }
    function steelHeight(x, y, s) {
      const px = x / s, py = y / s;
      const seam = steelSeam(px, py);
      let h = 0.74;
      if (seam < 0.016) h = 0.1;
      else if (seam < 0.055) h = 0.1 + ((seam - 0.016) / 0.039) * 0.64;
      return h + (hash01(x * 0.2 + y) - 0.5) * 0.02;
    }
    const steelTex = makeDataTexture(TEX, (x, y, s) => {
      const brush = 0.5 + 0.5 * Math.sin(y * 0.72 + Math.sin(x * 0.11) * 2.2);
      const n = hash01(x * 0.37 + y * 1.91);
      let v = 120 + brush * 34 + n * 10;
      const seam = steelSeam(x / s, y / s);
      if (seam < 0.02) v = 52;
      else if (seam < 0.05) v = 68 + ((seam - 0.02) / 0.03) * 70;
      else if (seam < 0.055) v += 22;
      const scratch = Math.abs((y / s - 0.22) - (x / s - 0.12) * 0.22);
      if (scratch < 0.004 && x / s > 0.12 && x / s < 0.78) v += 28;
      return [clampByte(v * 0.92), clampByte(v * 0.96), clampByte(v)];
    }, true, false);
    const steelNormal = makeNormalMap(TEX, steelHeight, 2.6, false);

    // ---- 地面 ----
    const ground = new THREE.Mesh(
      new THREE.BoxGeometry(W, 0.4, H),
      new THREE.MeshLambertMaterial({ map: grassTex, normalMap: grassNormal })
    );
    ground.position.set(W / 2, -0.2, H / 2);
    ground.receiveShadow = true;
    scene.add(ground);

    // ---- 地形（实例化：硬墙 / 砖块各一层 InstancedMesh） ----
    const terrainRoot = new THREE.Group();
    scene.add(terrainRoot);
    const MAX_TILES = W * H;
    const tileSlots = [];
    for (let y = 0; y < H; y++) tileSlots.push(new Array(W).fill(null));

    const _m = new THREE.Matrix4();
    const _rx = new THREE.Matrix4();

    function makeLayer(geo, mat, cast, order) {
      if (mat.normalMap) geo.computeTangents();
      const mesh = new THREE.InstancedMesh(geo, mat, MAX_TILES);
      mesh.count = 0;
      mesh.castShadow = !!cast && !!qs.shadows;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.renderOrder = order || 0;
      mesh.userData.recs = [];
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      terrainRoot.add(mesh);
      return mesh;
    }

    const nsBrick = new THREE.Vector2(1.15, 1.15);
    const nsSteel = new THREE.Vector2(0.9, 0.9);
    const layers = {
      brick: makeLayer(new THREE.BoxGeometry(0.94, 0.55, 0.94), new THREE.MeshLambertMaterial({
        map: brickTex, normalMap: brickNormal, normalScale: nsBrick,
      }), true, 0),
      hard: makeLayer(new THREE.BoxGeometry(0.98, 0.72, 0.98), new THREE.MeshPhongMaterial({
        map: steelTex, normalMap: steelNormal, normalScale: nsSteel,
        shininess: 30, specular: new THREE.Color(0x8a9098),
      }), true, 0),
    };
    const layerList = [layers.brick, layers.hard];

    function writePart(rec, lift) {
      _m.makeRotationY(rec.yaw || 0);
      if (rec.rotX) {
        _rx.makeRotationX(rec.rotX);
        _m.multiply(_rx);
      }
      _m.setPosition(rec.x + 0.5, rec.worldY + (lift || 0), rec.y + 0.5);
      rec.layer.setMatrixAt(rec.index, _m);
    }

    function addPart(layer, x, y, worldY, rotX, yaw) {
      const index = layer.count;
      if (index >= MAX_TILES) return null;
      const rec = { layer, index, x, y, worldY, rotX: rotX || 0, yaw: yaw || 0 };
      layer.userData.recs[index] = rec;
      layer.count = index + 1;
      writePart(rec, 0);
      layer.instanceMatrix.needsUpdate = true;
      return rec;
    }

    function removePart(rec) {
      if (!rec) return;
      const layer = rec.layer;
      const i = rec.index;
      const last = layer.count - 1;
      if (i < 0 || i > last) return;
      if (i < last) {
        const moved = layer.userData.recs[last];
        layer.getMatrixAt(last, _m);
        layer.setMatrixAt(i, _m);
        moved.index = i;
        layer.userData.recs[i] = moved;
      }
      layer.userData.recs[last] = undefined;
      layer.count = last;
      layer.instanceMatrix.needsUpdate = true;
    }

    function removeSlot(slot) {
      if (!slot) return;
      for (let i = 0; i < slot.parts.length; i++) removePart(slot.parts[i]);
    }

    function setTile(x, y, t) {
      const old = tileSlots[y][x];
      if (old) {
        removeSlot(old);
        tileSlots[y][x] = null;
      }
      if (t === TILE.BRICK) {
        // 不旋转：0.94 方块旋转后对角线 1.33 格会伸进相邻通道，视觉上堵路
        const parts = [addPart(layers.brick, x, y, 0.275, 0, 0)];
        tileSlots[y][x] = { x, y, t, parts };
      } else if (t === TILE.HARD) {
        const parts = [addPart(layers.hard, x, y, 0.36, 0, 0)];
        tileSlots[y][x] = { x, y, t, parts };
      }
    }

    function buildTerrain(map) {
      clearFlames();
      for (let i = 0; i < layerList.length; i++) {
        layerList[i].count = 0;
        layerList[i].userData.recs = [];
        layerList[i].instanceMatrix.needsUpdate = true;
      }
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++)
          setTile(x, y, map[y][x]);
      for (let i = 0; i < layerList.length; i++) layerList[i].instanceMatrix.needsUpdate = true;
    }

    function updateTile(x, y, t) {
      if (y < 0 || x < 0 || y >= H || x >= W) return;
      setTile(x, y, t);
    }

    // ---- 火焰（十字火焰的 3D 呈现：贴地火盘 + 中心火柱，视觉覆盖整格） ----
    const flamePool = new Map();   // key → mesh
    const flameDiskGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.04, 20);
    const flamePillarGeo = new THREE.CylinderGeometry(0.2, 0.34, 1.0, 12);
    const flameBallGeo = new THREE.SphereGeometry(0.26, 12, 8);
    const flameDiskMat = new THREE.MeshBasicMaterial({ color: 0xff6a10, transparent: true, opacity: 0.65 });
    const flamePillarMat = new THREE.MeshBasicMaterial({ color: 0xffb02e, transparent: true, opacity: 0.8 });
    const flameBallMat = new THREE.MeshBasicMaterial({ color: 0xffe873, transparent: true, opacity: 0.95 });

    function flushFlames() {
      for (const [, mesh] of flamePool) mesh.userData._active = false;
      for (const f of pendingFlames) {
        const key = f.tx + ',' + f.ty;
        let mesh = flamePool.get(key);
        if (!mesh) {
          mesh = new THREE.Group();
          const disk = new THREE.Mesh(flameDiskGeo, flameDiskMat.clone());
          disk.position.y = 0.03;
          const pillar = new THREE.Mesh(flamePillarGeo, flamePillarMat.clone());
          pillar.position.y = 0.5;
          const ball = new THREE.Mesh(flameBallGeo, flameBallMat.clone());
          ball.position.y = 0.9;
          mesh.add(disk); mesh.add(pillar); mesh.add(ball);
          mesh.userData.disk = disk;
          mesh.userData.pillar = pillar;
          mesh.userData.ball = ball;
          entityRoot.add(mesh);
          flamePool.set(key, mesh);
        }
        mesh.userData._active = true;
        // frac：1 → 0（剩余生命比例）。首 15% 迅速升腾，随后渐弱
        const a = Math.max(0, Math.min(1, f.frac));
        const flick = 0.9 + 0.1 * Math.sin(animT * 26 + f.tx * 3.1 + f.ty * 5.7);
        const rise = a > 0.85 ? (a - 0.85) / 0.15 : 1;   // 0→1 升腾系数
        mesh.position.set(f.tx + 0.5, 0, f.ty + 0.5);
        mesh.userData.disk.scale.set(flick * (0.75 + a * 0.35), 1, flick * (0.75 + a * 0.35));
        mesh.userData.disk.material.opacity = (0.35 + a * 0.4) * rise;
        const ph = (0.35 + a * 0.75) * rise;
        mesh.userData.pillar.scale.set(flick, ph, flick);
        mesh.userData.pillar.position.y = ph / 2 + 0.03;
        mesh.userData.pillar.material.opacity = (0.45 + a * 0.4) * rise;
        mesh.userData.ball.scale.setScalar(rise * (0.5 + a * 0.6) * flick);
        mesh.userData.ball.position.y = ph + 0.12;
        mesh.userData.ball.material.opacity = (0.6 + a * 0.35) * rise;
      }
      for (const [key, mesh] of flamePool) {
        if (!mesh.userData._active) {
          entityRoot.remove(mesh);
          mesh.userData.disk.material.dispose();
          mesh.userData.pillar.material.dispose();
          mesh.userData.ball.material.dispose();
          flamePool.delete(key);
        }
      }
    }

    function clearFlames() {
      for (const [, mesh] of flamePool) {
        entityRoot.remove(mesh);
        mesh.userData.disk.material.dispose();
        mesh.userData.pillar.material.dispose();
        mesh.userData.ball.material.dispose();
      }
      flamePool.clear();
    }

    // ---- 实体（对象池） ----
    const FX = Effects3D.create(scene, { maxParticles: qs.particleMax });
    const hud = Hud3D.create(wrap);

    const entityRoot = new THREE.Group();
    scene.add(entityRoot);

    const playerPool = new Map();   // key → mesh
    const enemyPool = new Map();
    const bombPool = new Map();
    const puPool = new Map();
    let exitMesh = null;

    let idSeq = 1;
    function entKey(e) {
      if (!e._meshId) e._meshId = 'e' + (idSeq++);
      return e._meshId;
    }

    let pendingPlayers = [];
    let pendingEnemies = [];
    let pendingBombs = [];
    let pendingPowerups = [];
    let pendingFlames = [];
    let pendingExit = null;

    function beginEntityPass() {
      pendingPlayers = [];
      pendingEnemies = [];
      pendingBombs = [];
      pendingPowerups = [];
      pendingFlames = [];
      pendingExit = null;
      playerPool.forEach(m => { m.userData._active = false; });
      enemyPool.forEach(m => { m.userData._active = false; });
      bombPool.forEach(m => { m.userData._active = false; });
      puPool.forEach(m => { m.userData._active = false; });
    }

    function disposeMesh(mesh) {
      entityRoot.remove(mesh);
      mesh.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          if (Array.isArray(o.material)) o.material.forEach(m => m.dispose());
          else o.material.dispose();
        }
      });
    }

    let animT = 0;

    /** 玩家 / 敌人通用姿态更新（脚步交替 + 手臂反向摆动 + 朝向） */
    function syncBiped(mesh, x, y, dir, moving, alpha, t) {
      mesh.position.set(x + 0.5, 0, y + 0.5);
      mesh.rotation.y = Bombers3D.yawFromDir(dir);
      const step = moving ? Math.sin(t * 12) * 0.05 : 0;
      if (mesh.userData.footL) mesh.userData.footL.position.z = -0.02 + step;
      if (mesh.userData.footR) mesh.userData.footR.position.z = -0.02 - step;
      if (mesh.userData.handL) mesh.userData.handL.position.z = mesh.userData.handLz - step;
      if (mesh.userData.handR) mesh.userData.handR.position.z = mesh.userData.handRz + step;
      if (moving) mesh.position.y = Math.abs(Math.sin(t * 12)) * 0.03;
      mesh.visible = alpha > 0.02;
      if (mesh.material) mesh.material.opacity = 1;
      // 无敌闪烁：直接开关可见
      mesh.visible = mesh.visible && (alpha >= 0.35);
    }

    function setMeshOpacity(mesh, v) {
      mesh.traverse(o => {
        if (o.isMesh && o.material) {
          o.material.transparent = v < 1 || !!mesh.userData.transparent;
          o.material.opacity = v;
        }
      });
    }

    function flushEntities() {
      // 玩家
      for (const ent of pendingPlayers) {
        const key = 'p' + ent.id;
        let mesh = playerPool.get(key);
        const remote = !!ent.remote;
        if (!mesh || mesh.userData.remote !== remote) {
          if (mesh) disposeMesh(mesh);
          mesh = Bombers3D.makePlayerMesh(ent.id, remote);
          mesh.userData.remote = remote;
          entityRoot.add(mesh);
          playerPool.set(key, mesh);
        }
        mesh.userData._active = true;
        if (!ent.alive) {
          // 死亡动画：缩小下沉
          const t = Math.min(ent.deathT / 1.2, 1);
          mesh.visible = t < 1;
          mesh.position.set(ent.x + 0.5, 0.3 - t * 0.3, ent.y + 0.5);
          const s = Math.max(0.05, 1 - t);
          mesh.scale.set(s, s, s);
          continue;
        }
        mesh.scale.set(1, 1, 1);
        const alpha = (ent.invuln > 0 && (Math.floor(animT * 12) % 2 === 0)) ? 0.3 : 1;
        const wallAlpha = ent.wallPass ? 0.72 : 1;
        syncBiped(mesh, ent.x, ent.y, ent.dir, ent.moving, alpha * wallAlpha, animT);
        setMeshOpacity(mesh, alpha * wallAlpha);
        // 星星无敌：金色脉动发光
        const starred = ent.starT > 0;
        if (mesh.userData._star !== starred) {
          mesh.userData._star = starred;
          for (const m of (mesh.userData.flashMats || [])) {
            m.emissive.setHex(starred ? 0xffd23f : 0x000000);
          }
        }
        if (starred) {
          const glow = 0.55 + 0.35 * Math.sin(animT * 10);
          for (const m of mesh.userData.flashMats) m.emissiveIntensity = glow;
        }
      }
      playerPool.forEach((mesh, key) => {
        if (!mesh.userData._active) mesh.visible = false;
      });

      // 敌人
      for (const ent of pendingEnemies) {
        const key = entKey(ent);
        let mesh = enemyPool.get(key);
        const kind = ent.kind;
        if (!mesh || mesh.userData.kind !== kind) {
          if (mesh) disposeMesh(mesh);
          mesh = Bombers3D.makeEnemyMesh(kind);
          mesh.userData.kind = kind;
          entityRoot.add(mesh);
          enemyPool.set(key, mesh);
        }
        mesh.userData._active = true;
        if (!ent.alive) {
          const t = Math.min(ent.dieT / 0.4, 1);
          mesh.visible = t < 1;
          const s = Math.max(0.05, 1 - t * 0.7);
          mesh.scale.set(s, s, s);
          mesh.position.set(ent.x + 0.5, 0.2 * (1 - t), ent.y + 0.5);
          continue;
        }
        mesh.scale.set(1, 1, 1);
        const frozen = !!(ent._frozen);
        // 瞳孔追踪最近玩家（由 game 层算好偏移量 _eyeDx/_eyeDy）
        const pupils = mesh.userData.pupils;
        if (pupils) {
          const dx = Math.max(-0.05, Math.min(0.05, ent._eyeDx || 0));
          const dy = Math.max(-0.05, Math.min(0.05, ent._eyeDy || 0));
          pupils[0].position.set(-0.11 + dx, 0.36 + dy, 0.29);
          pupils[1].position.set(0.11 + dx, 0.36 + dy, 0.29);
        }
        // 幽灵漂浮
        if (mesh.userData.transparent) {
          mesh.position.set(ent.x + 0.5, 0.1 + Math.sin(animT * 3 + ent.t) * 0.05, ent.y + 0.5);
          mesh.rotation.y = Bombers3D.yawFromDir(ent.dir);
        } else {
          syncBiped(mesh, ent.x, ent.y, ent.dir, true, 1, animT + ent.t);
        }
        // 冻结：偏蓝色调（克隆材质标色）
        if (mesh.userData._frozen !== frozen) {
          mesh.userData._frozen = frozen;
          const bm = mesh.userData.bodyMat;
          if (bm) bm.color.setHex(frozen ? 0x88c8ff : (Bombers3D.COLORS[kind] ? Bombers3D.COLORS[kind].body : 0xe84545));
        }
      }
      enemyPool.forEach((mesh) => {
        if (!mesh.userData._active) mesh.visible = false;
      });

      // 炸弹（脉动 + 火花闪烁；被踢滑行时按实时位置渲染）
      for (const ent of pendingBombs) {
        const key = entKey(ent);   // 滑行中 tx/ty 会变，改用稳定实体键
        let mesh = bombPool.get(key);
        const remote = !!ent.remote;
        if (!mesh || mesh.userData.remote !== remote) {
          if (mesh) disposeMesh(mesh);
          mesh = Bombers3D.makeBombMesh(remote);
          mesh.userData.remote = remote;
          entityRoot.add(mesh);
          bombPool.set(key, mesh);
        }
        mesh.userData._active = true;
        const urgent = !ent.remote && ent.fuse < 0.7;
        const pulse = urgent ? 1 + 0.12 * Math.sin(animT * 30) : 1 + 0.04 * Math.sin(animT * 6);
        mesh.scale.set(pulse, pulse, pulse);
        const px = ent.bx != null ? ent.bx : ent.tx;
        const pz = ent.by != null ? ent.by : ent.ty;
        mesh.position.set(px + 0.5, 0, pz + 0.5);
        const spark = mesh.userData.spark;
        if (spark) {
          const blink = 0.4 + 0.6 * Math.abs(Math.sin(animT * (remote ? 8 : 20)));
          spark.material.emissiveIntensity = blink;
          spark.scale.setScalar(remote ? 0.8 + blink * 0.4 : 0.7 + blink * 0.6);
        }
      }
      bombPool.forEach((mesh) => {
        if (!mesh.userData._active) mesh.visible = false;
      });

      // 道具（徽章朝镜头 + 上下浮动）
      for (const pu of pendingPowerups) {
        const key = pu.type + '@' + pu.tx + ',' + pu.ty;
        let mesh = puPool.get(key);
        if (!mesh) {
          mesh = Bombers3D.makePowerupMesh(pu.type);
          entityRoot.add(mesh);
          puPool.set(key, mesh);
        }
        mesh.userData._active = true;
        mesh.position.set(pu.tx + 0.5, 0, pu.ty + 0.5);
        const bob = Math.sin(animT * 3) * 0.08;
        const badge = mesh.userData.badge;
        if (badge) {
          badge.position.y = 0.45 + bob;
          badge.quaternion.copy(camera.quaternion); // 始终面向镜头
        }
        const halo = mesh.userData.halo;
        if (halo) {
          halo.material.opacity = 0.35 + 0.25 * Math.abs(Math.sin(animT * 4));
          halo.rotation.z += 0.02;
        }
      }
      puPool.forEach((mesh) => {
        if (!mesh.userData._active) mesh.visible = false;
      });

      // 出口门（全灭敌人后金色发光 + 脉动）
      if (pendingExit) {
        if (!exitMesh) {
          exitMesh = Bombers3D.makeExitMesh();
          entityRoot.add(exitMesh);
        }
        exitMesh.visible = true;
        exitMesh.position.set(pendingExit.tx + 0.5, 0, pendingExit.ty + 0.5);
        const ready = pendingExit.ready;
        const dm = exitMesh.userData.doorMat;
        const sm = exitMesh.userData.starMat;
        if (dm) {
          dm.color.setHex(ready ? 0xffd23f : 0x7c89ab);
          dm.opacity = ready ? 0.8 + 0.2 * Math.sin(animT * 5) : 0.85;
        }
        if (sm) sm.color.setHex(ready ? 0xffe873 : 0x9aa7c7);
      } else if (exitMesh) {
        exitMesh.visible = false;
      }
    }

    let shakeOff = { x: 0, y: 0 };

    function resize() {
      const w = wrap.clientWidth || 600;
      const h = wrap.clientHeight || 520;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      fitCamera();   // 宽高比变化时重新取景，整图始终铺满画布
      hud.setSize(w, h);
    }

    resize();
    window.addEventListener('resize', resize);

    const RenderAPI = {
      init() { resize(); },
      buildTerrain,
      updateTile,
      beginFrame(off) {
        shakeOff = off || { x: 0, y: 0 };
        beginEntityPass();
      },
      endFrame() {
        flushEntities();
        flushFlames();
        animT += 0.0167;
        camera.position.copy(CENTER).addScaledVector(camDir, camDist);
        camera.position.x += shakeOff.x * 8;
        camera.position.z += shakeOff.y * 8;
        camera.lookAt(CENTER.x + shakeOff.x * 2, 0.2, CENTER.z + shakeOff.y * 2);
        renderer.render(scene, camera);
        hud.render(camera, FX.getTexts());
      },
      drawExit(tx, ty, revealed, ready) {
        if (revealed && tx >= 0) pendingExit = { tx, ty, ready };
      },
      drawPowerup(type, tx, ty) { pendingPowerups.push({ type, tx, ty }); },
      drawPlayerEntity(p) { pendingPlayers.push(p); },
      drawEnemyEntity(e, opt) {
        e._frozen = opt && opt.frozen;
        pendingEnemies.push(e);
      },
      drawBombEntity(b) { pendingBombs.push(b); },
      drawFlame(tx, ty, frac) { pendingFlames.push({ tx, ty, frac }); },
      drawMenuBg(t) {
        beginEntityPass();
        const tt = (t || 0) * 0.1;
        camera.position.set(
          CENTER.x + Math.sin(tt) * camSpan * 0.3,
          camSpan * 0.9 + Math.sin(tt * 0.7) * 1.5,
          CENTER.z + camSpan * 0.6 + Math.cos(tt) * camSpan * 0.15
        );
        camera.lookAt(CENTER.x, 0.5, CENTER.z);
        renderer.render(scene, camera);
        hud.render(camera, FX.getTexts());
      },
    };

    window.FX = FX;
    window.Render = RenderAPI;
    return { Render: RenderAPI, FX, resize, scene, camera, renderer };
  }

  return { create };
})();
