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
    // 性能：全场只有地形层 castShadow（实体/特效/火焰均不投影），
    // 阴影图内容仅随地形变动 → 关闭每帧重绘，地形变化时置 needsUpdate 跑一遍
    renderer.shadowMap.autoUpdate = false;
    // 草绿底色（天空穹顶几乎全覆盖，仅作兜底）
    renderer.setClearColor(0x6e8a4e, 1);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x8aa070, 0.010);

    // ---- 相机（俯视斜角 + 按画布取景：墙体贴边、战场拉近铺满，窗口缩放自动重取景） ----
    const camera = new THREE.PerspectiveCamera(CAM_FOV, 1, 0.1, 160);
    const camSpan = Math.max(W, H);   // 整图跨度：仅供菜单巡航与阴影范围
    camera.up.set(0, 1, 0);

    // 俯角沿用原机位；具体距离与注视点由 frameBattlefield 按画布宽高比装下整张地图
    const CAM_PITCH = Math.atan2(CAM_PITCH_H_K, CAM_PITCH_BK_K);
    const camHome = new THREE.Vector3(W / 2, Math.sin(CAM_PITCH) * camSpan, H / 2 + Math.cos(CAM_PITCH) * camSpan);
    const lookHome = new THREE.Vector3(W / 2, 0, H / 2);
    camera.position.copy(camHome);
    camera.lookAt(lookHome);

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

    // ---- 地面（纯色地板：单色 Lambert 材质，层次交给阴影与雾） ----
    const ground = new THREE.Mesh(
      new THREE.BoxGeometry(W, 0.4, H),
      new THREE.MeshLambertMaterial({ color: FLOOR_COLOR })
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
      // 实例下标已作废：旧 slot 若再走 removeSlot，会按过期 index 误删新砖，留下看不见的碰撞砖
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++)
          tileSlots[y][x] = null;
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++)
          setTile(x, y, map[y][x]);
      for (let i = 0; i < layerList.length; i++) layerList[i].instanceMatrix.needsUpdate = true;
      markShadowDirty();
    }

    function updateTile(x, y, t) {
      if (y < 0 || x < 0 || y >= H || x >= W) return;
      setTile(x, y, t);
      markShadowDirty();
    }

    /** 地形是唯一投影物：变动后下一帧补一次阴影 pass（shadowMap.autoUpdate 已关） */
    function markShadowDirty() {
      renderer.shadowMap.needsUpdate = true;
    }

    // ---- 火焰（十字火焰的 3D 呈现：贴地火盘 + 外焰/内焰 + 两侧火舌） ----
    // 池化：熄灭的火组隐藏待复用（连锁爆炸时免频繁建/销 mesh 与克隆材质，消除 GC 抖动）
    const flamePool = new Map();   // key → mesh（不活跃仅 visible=false）
    const flameDiskGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.04, 20);
    const flamePillarGeo = new THREE.CylinderGeometry(0.2, 0.34, 1.0, 12);
    const flameInnerGeo = new THREE.CylinderGeometry(0.09, 0.16, 1.0, 10);
    const flameBallGeo = new THREE.SphereGeometry(0.26, 12, 8);
    const flameTongueGeo = new THREE.ConeGeometry(0.09, 0.38, 7);
    const flameDiskMat = new THREE.MeshBasicMaterial({ color: 0xff6a10, transparent: true, opacity: 0.65 });
    const flamePillarMat = new THREE.MeshBasicMaterial({ color: 0xffb02e, transparent: true, opacity: 0.8 });
    const flameInnerMat = new THREE.MeshBasicMaterial({ color: 0xfff3c4, transparent: true, opacity: 0.9 });
    const flameBallMat = new THREE.MeshBasicMaterial({ color: 0xffe873, transparent: true, opacity: 0.95 });
    const flameTongueMat = new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0.75 });

    function disposeFlameMesh(mesh) {
      entityRoot.remove(mesh);
      mesh.userData.disk.material.dispose();
      mesh.userData.pillar.material.dispose();
      mesh.userData.inner.material.dispose();
      mesh.userData.ball.material.dispose();
      mesh.userData.tongueL.material.dispose();
      mesh.userData.tongueR.material.dispose();
    }

    function makeFlameMesh() {
      const mesh = new THREE.Group();
      const disk = new THREE.Mesh(flameDiskGeo, flameDiskMat.clone());
      disk.position.y = 0.03;
      const pillar = new THREE.Mesh(flamePillarGeo, flamePillarMat.clone());
      pillar.position.y = 0.5;
      const inner = new THREE.Mesh(flameInnerGeo, flameInnerMat.clone());
      inner.position.y = 0.48;
      const ball = new THREE.Mesh(flameBallGeo, flameBallMat.clone());
      ball.position.y = 0.9;
      const tongueL = new THREE.Mesh(flameTongueGeo, flameTongueMat.clone());
      tongueL.position.set(-0.16, 0.42, 0.04);
      tongueL.rotation.z = 0.45;
      const tongueR = new THREE.Mesh(flameTongueGeo, flameTongueMat.clone());
      tongueR.position.set(0.16, 0.42, -0.04);
      tongueR.rotation.z = -0.45;
      mesh.add(disk); mesh.add(pillar); mesh.add(inner); mesh.add(ball);
      mesh.add(tongueL); mesh.add(tongueR);
      mesh.userData.disk = disk;
      mesh.userData.pillar = pillar;
      mesh.userData.inner = inner;
      mesh.userData.ball = ball;
      mesh.userData.tongueL = tongueL;
      mesh.userData.tongueR = tongueR;
      entityRoot.add(mesh);
      return mesh;
    }

    function flushFlames() {
      for (const [, mesh] of flamePool) mesh.userData._active = false;
      for (const f of pendingFlames) {
        const key = f.tx + ',' + f.ty;
        let mesh = flamePool.get(key);
        if (!mesh) {
          mesh = makeFlameMesh();
          flamePool.set(key, mesh);
        }
        mesh.userData._active = true;
        if (!mesh.visible) mesh.visible = true;
        // a：1 → 0（剩余生命比例）。首 15% 迅速升腾，随后渐弱
        const a = Math.max(0, Math.min(1, f.t / FLAME_TIME));
        const flick = 0.9 + 0.1 * Math.sin(animT * 26 + f.tx * 3.1 + f.ty * 5.7);
        const rise = a > 0.85 ? (a - 0.85) / 0.15 : 1;   // 0→1 升腾系数
        mesh.position.set(f.tx + 0.5, 0, f.ty + 0.5);
        mesh.userData.disk.scale.set(flick * (0.75 + a * 0.35), 1, flick * (0.75 + a * 0.35));
        mesh.userData.disk.material.opacity = (0.35 + a * 0.4) * rise;
        const ph = (0.35 + a * 0.75) * rise;
        mesh.userData.pillar.scale.set(flick, ph, flick);
        mesh.userData.pillar.position.y = ph / 2 + 0.03;
        mesh.userData.pillar.material.opacity = (0.45 + a * 0.4) * rise;
        mesh.userData.inner.scale.set(flick * 0.9, ph * 0.82, flick * 0.9);
        mesh.userData.inner.position.y = ph * 0.42 + 0.04;
        mesh.userData.inner.material.opacity = (0.55 + a * 0.35) * rise;
        mesh.userData.ball.scale.setScalar(rise * (0.5 + a * 0.6) * flick);
        mesh.userData.ball.position.y = ph + 0.12;
        mesh.userData.ball.material.opacity = (0.6 + a * 0.35) * rise;
        const th = rise * (0.55 + a * 0.55) * flick;
        mesh.userData.tongueL.scale.set(flick, th, flick);
        mesh.userData.tongueR.scale.set(flick, th, flick);
        mesh.userData.tongueL.position.y = 0.22 + ph * 0.28;
        mesh.userData.tongueR.position.y = 0.22 + ph * 0.28;
        mesh.userData.tongueL.material.opacity = (0.4 + a * 0.35) * rise;
        mesh.userData.tongueR.material.opacity = (0.4 + a * 0.35) * rise;
      }
      for (const [key, mesh] of flamePool) {
        if (mesh.userData._active) continue;
        if (mesh.visible) { mesh.visible = false; continue; }
        // 连续闲置且超出池上限：回收最久未用的火组，防池无界增长
        if (flamePool.size > FLAME_POOL_MAX) {
          disposeFlameMesh(mesh);
          flamePool.delete(key);
        }
      }
    }

    function clearFlames() {
      for (const [, mesh] of flamePool) {
        mesh.userData._active = false;
        mesh.visible = false;
      }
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
    const bossPool = new Map();     // key → mesh（每关一只 Boss，按实体键复用）
    const bulletPool = new Map();   // 下标 → mesh（子弹按槽位复用，免随实体增长）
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
    let pendingBullets = [];
    let pendingBoss = null;
    let pendingExit = null;
    const exitPending = { tx: 0, ty: 0, ready: false };   // 出口复用对象（免每帧新建）

    function beginEntityPass() {
      pendingPlayers.length = 0;
      pendingEnemies.length = 0;
      pendingBombs.length = 0;
      pendingPowerups.length = 0;
      pendingFlames.length = 0;
      pendingBullets.length = 0;
      pendingBoss = null;
      pendingExit = null;
      playerPool.forEach(m => { m.userData._active = false; });
      enemyPool.forEach(m => { m.userData._active = false; });
      bombPool.forEach(m => { m.userData._active = false; });
      puPool.forEach(m => { m.userData._active = false; });
      bossPool.forEach(m => { m.userData._active = false; });
      hud.clearBars();   // 本帧再按存活玩家重新挂血条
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
      // 无敌闪烁 / 穿墙半透明：直接开关可见
      mesh.visible = alpha >= 0.35;
    }

    /** 建 mesh 时一次性收集带材质的子网格，后续透明度更新不再逐帧 traverse */
    function cacheOpacityMats(mesh) {
      const mats = [];
      mesh.traverse(o => {
        if (o.isMesh && o.material && !Array.isArray(o.material)) mats.push(o.material);
      });
      mesh.userData.opacityMats = mats;
    }

    function setMeshOpacity(mesh, v) {
      if (mesh.userData._lastAlpha === v) return;   // 值未变直接跳过（免逐材质写属性）
      mesh.userData._lastAlpha = v;
      if (!mesh.userData.opacityMats) cacheOpacityMats(mesh);
      const transparent = v < 1 || !!mesh.userData.transparent;
      const mats = mesh.userData.opacityMats;
      for (let i = 0; i < mats.length; i++) {
        mats[i].transparent = transparent;
        mats[i].opacity = v;
      }
    }

    /** 敌人瞳孔朝最近存活玩家偏移（局部 XZ，幅度钳制） */
    function aimEnemyPupils(mesh, ent) {
      const pupils = mesh.userData.pupils;
      const rest = mesh.userData.pupilRest;
      if (!pupils || !rest) return;
      let best = null, bestD = Infinity;
      for (const p of pendingPlayers) {
        if (!p.alive) continue;
        const d = (p.x - ent.x) * (p.x - ent.x) + (p.y - ent.y) * (p.y - ent.y);
        if (d < bestD) { bestD = d; best = p; }
      }
      let lx = 0, lz = 0;
      if (best) {
        const wx = best.x - ent.x;
        const wz = best.y - ent.y;
        const yaw = mesh.rotation.y;
        const c = Math.cos(yaw), s = Math.sin(yaw);
        // Three.js rotation.y：世界 → 局部
        lx = wx * c - wz * s;
        lz = wx * s + wz * c;
        const len = Math.hypot(lx, lz) || 1;
        lx = (lx / len) * 0.035;
        lz = (lz / len) * 0.035;
      }
      for (let i = 0; i < pupils.length && i < rest.length; i++) {
        pupils[i].position.set(rest[i][0] + lx, rest[i][1], rest[i][2] + lz);
      }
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
          cacheOpacityMats(mesh);   // 一次性收集材质列表：后续 setMeshOpacity 不再逐帧 traverse
        }
        mesh.userData._active = true;
        if (!ent.alive) {
          // 死亡动画：缩小下沉
          const t = Math.min(ent.deathT / 1.2, 1);
          mesh.visible = t < 1;
          mesh.position.set(ent.x + 0.5, 0.3 - t * 0.3, ent.y + 0.5);
          const s = Math.max(0.05, 1 - t);
          mesh.scale.set(s, s, s);
          hud.hideBar(key);
          continue;
        }
        mesh.scale.set(1, 1, 1);
        hud.syncBar(key, mesh, ent.maxHp > 0 ? ent.hp / ent.maxHp : 1, HP_BAR_Y);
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
        // 幽灵漂浮 / 步行姿态（朝向先定，瞳孔再按局部坐标追踪）
        if (mesh.userData.transparent) {
          mesh.position.set(ent.x + 0.5, 0.1 + Math.sin(animT * 3 + ent.t) * 0.05, ent.y + 0.5);
          mesh.rotation.y = Bombers3D.yawFromDir(ent.dir);
        } else {
          syncBiped(mesh, ent.x, ent.y, ent.dir, true, 1, animT + ent.t);
        }
        if (mesh.userData.wingL) {
          const flap = Math.sin((animT + ent.t) * 11) * 0.38;
          mesh.userData.wingL.rotation.z = 0.45 + flap;
          mesh.userData.wingR.rotation.z = -0.45 - flap;
        }
        aimEnemyPupils(mesh, ent);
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

      // Boss（巨型 2×2：中心渲染 + 头顶宽血条 + 行走摆动 + 冻结/狂暴变色 + 死亡收缩下沉）
      if (pendingBoss) {
        const ent = pendingBoss;
        const key = entKey(ent);
        let mesh = bossPool.get(key);
        const tier = ent.tier || 1;
        if (!mesh || mesh.userData.tier !== tier) {
          if (mesh) disposeMesh(mesh);
          mesh = Bombers3D.makeBossMesh(tier);
          mesh.userData.tier = tier;
          entityRoot.add(mesh);
          bossPool.set(key, mesh);
        }
        mesh.userData._active = true;
        const cx = ent.x + BOSS_SIZE / 2, cz = ent.y + BOSS_SIZE / 2;
        if (!ent.alive) {
          // 死亡动画：收缩 + 下沉，播完隐藏
          const dt2 = Math.min(ent.dieT / 0.9, 1);
          mesh.visible = dt2 < 1;
          const s = Math.max(0.05, 1 - dt2);
          mesh.scale.set(s, s, s);
          mesh.position.set(cx, -dt2 * 0.5, cz);
          hud.hideBar(key);
        } else {
          mesh.scale.set(1, 1, 1);
          mesh.rotation.y = Bombers3D.yawFromDir(ent.dir);
          aimEnemyPupils(mesh, ent);   // Boss 瞳孔追踪最近玩家（独眼造型仅 1 颗瞳孔）
          const step = ent.moving ? Math.sin(animT * 7) * 0.12 : 0;
          if (mesh.userData.footL) mesh.userData.footL.position.z = 0.08 + step;
          if (mesh.userData.footR) mesh.userData.footR.position.z = 0.08 - step;
          if (mesh.userData.handL) mesh.userData.handL.position.z = mesh.userData.handLz - step * 0.5;
          if (mesh.userData.handR) mesh.userData.handR.position.z = mesh.userData.handRz + step * 0.5;
          mesh.position.set(cx, ent.moving ? Math.abs(Math.sin(animT * 7)) * 0.05 : 0, cz);
          // 头顶宽血条（Boss 专用样式；各造型身高不同，barY 由模型层给出）
          hud.syncBar(key, mesh, ent.maxHp > 0 ? ent.hp / ent.maxHp : 1,
            mesh.userData.barY || BOSS_BAR_Y, 'hp-bar hp-boss');
          // 冻结：偏蓝色调；狂暴：红色发光脉动（冻结时不叠发光）
          const frozen = !!ent._frozen;
          if (mesh.userData._frozen !== frozen) {
            mesh.userData._frozen = frozen;
            const bm = mesh.userData.bodyMat;
            if (bm) bm.color.setHex(frozen ? 0x88c8ff
              : (mesh.userData.baseColor != null ? mesh.userData.baseColor : 0xc0392b));
          }
          const glowOn = !!ent.enraged && !frozen;
          if (mesh.userData._enr !== glowOn) {
            mesh.userData._enr = glowOn;
            for (const m of (mesh.userData.flashMats || [])) m.emissive.setHex(glowOn ? 0x7a1010 : 0x000000);
          }
          if (glowOn) {
            const gi = 0.5 + 0.4 * Math.sin(animT * 9);
            for (const m of mesh.userData.flashMats) m.emissiveIntensity = gi;
          }
        }
      }
      bossPool.forEach((mesh) => {
        if (!mesh.userData._active) mesh.visible = false;
      });

      // Boss 子弹（发光小球，按下标槽位复用；脉动闪烁）
      for (let i = 0; i < pendingBullets.length; i++) {
        const ent = pendingBullets[i];
        let mesh = bulletPool.get(i);
        if (!mesh) {
          mesh = new THREE.Group();
          const core = new THREE.Mesh(
            new THREE.SphereGeometry(0.15, 12, 10),
            new THREE.MeshBasicMaterial({ color: 0xffb02e })
          );
          const glow = new THREE.Mesh(
            new THREE.SphereGeometry(0.24, 12, 10),
            new THREE.MeshBasicMaterial({ color: 0xff6a10, transparent: true, opacity: 0.45 })
          );
          mesh.add(core);
          mesh.add(glow);
          entityRoot.add(mesh);
          bulletPool.set(i, mesh);
        }
        mesh.visible = true;
        mesh.position.set(ent.x, 0.55, ent.y);
        const pulse = 1 + 0.18 * Math.sin(animT * 18 + i * 1.7);
        mesh.scale.set(pulse, pulse, pulse);
      }
      bulletPool.forEach((mesh, i) => {
        if (i >= pendingBullets.length) mesh.visible = false;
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

    /**
     * 透视俯视下近端更宽。左右和远端墙留在画面内；
     * 下沿只保留近端边界墙，省出的高度用来把战场拉近铺满。
     */
    function frameBattlefield(aspect) {
      const safeAspect = aspect > 0.2 && aspect < 5 ? aspect : 1;
      const cssH = wrap.clientHeight || 520;
      const edgeInset = CAM_EDGE_PX / (cssH * 0.5);
      const margin = Math.min(0.96, Math.max(0.82, 1 - edgeInset));
      const bottomLimit = Math.min(0.99, Math.max(margin, 1 - CAM_BOTTOM_PX / (cssH * 0.5)));
      const pad = CAM_PAD;
      const farZ = -pad;
      const wallZ = H + pad;
      const wallTop = CAM_WALL_TOP;
      const sinP = Math.sin(CAM_PITCH);
      const cosP = Math.cos(CAM_PITCH);
      const tmp = new THREE.Vector3();
      const xs = [-pad, W + pad];
      const ys = [0, wallTop];

      function measure(dist, lookZ) {
        camera.up.set(0, 1, 0);
        camera.position.set(W / 2, sinP * dist, lookZ + cosP * dist);
        camera.lookAt(W / 2, 0, lookZ);
        camera.aspect = safeAspect;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);
        let maxAx = 0, maxY = -2, nearMin = 2;
        for (let yi = 0; yi < ys.length; yi++) {
          for (let xi = 0; xi < xs.length; xi++) {
            tmp.set(xs[xi], ys[yi], farZ).project(camera);
            maxAx = Math.max(maxAx, Math.abs(tmp.x));
            if (tmp.y > maxY) maxY = tmp.y;
            tmp.set(xs[xi], ys[yi], wallZ).project(camera);
            maxAx = Math.max(maxAx, Math.abs(tmp.x));
            if (tmp.y < nearMin) nearMin = tmp.y;
          }
        }
        return { maxAx, maxY, nearMin };
      }

      let best = null;
      const lookLo = H * CAM_LOOK_LO;
      const lookHi = H * CAM_LOOK_HI;
      const steps = 32;
      for (let i = 0; i <= steps; i++) {
        const lookZ = lookLo + (lookHi - lookLo) * (i / steps);
        let lo = CAM_DIST_MIN;
        let hi = CAM_DIST_MAX;
        let fit = null;
        // 12 次二分：精度 ~0.01 格（亚像素），比原 18 次省一半投影测量
        for (let n = 0; n < 12; n++) {
          const dist = (lo + hi) * 0.5;
          const m = measure(dist, lookZ);
          const inside = m.maxAx <= margin && m.maxY <= margin && m.nearMin >= -bottomLimit;
          if (inside) { fit = dist; hi = dist; }
          else lo = dist;
        }
        if (fit == null) continue;
        const m = measure(fit, lookZ);
        // 近端墙尽量贴住下沿，贴住之后再选更近的机位
        const lower = !best || m.nearMin < best.nearMin - 0.012;
        const closer = best && Math.abs(m.nearMin - best.nearMin) <= 0.012 && fit < best.dist;
        if (lower || closer) {
          best = { dist: fit, lookZ, nearMin: m.nearMin };
        }
      }
      if (!best) return;
      camHome.set(W / 2, sinP * best.dist, best.lookZ + cosP * best.dist);
      lookHome.set(W / 2, 0, best.lookZ);
      camera.up.set(0, 1, 0);
      camera.position.copy(camHome);
      camera.lookAt(lookHome);
      camera.aspect = safeAspect;
      camera.updateProjectionMatrix();
    }

    function resize() {
      const w = wrap.clientWidth || 600;
      const h = wrap.clientHeight || 520;
      renderer.setSize(w, h, false);
      frameBattlefield(w / h);   // 宽高比变化时重新取景，战场始终拉近铺满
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
        camera.position.set(
          camHome.x + shakeOff.x * 8,
          camHome.y,
          camHome.z + shakeOff.y * 8
        );
        camera.lookAt(lookHome.x + shakeOff.x * 2, lookHome.y, lookHome.z + shakeOff.y * 2);
        renderer.render(scene, camera);
        hud.render(camera, FX.getTexts());
      },
      drawExit(tx, ty, revealed, ready) {
        if (revealed && tx >= 0) {
          exitPending.tx = tx;
          exitPending.ty = ty;
          exitPending.ready = ready;
          pendingExit = exitPending;   // 复用对象，免每帧新建
        }
      },
      drawPowerup(pu) { pendingPowerups.push(pu); },   // 直传逻辑实体（tx/ty/type 同名字段）
      drawPlayerEntity(p) { pendingPlayers.push(p); },
      drawEnemyEntity(e, opt) {
        e._frozen = opt && opt.frozen;
        pendingEnemies.push(e);
      },
      drawBossEntity(e, opt) {
        e._frozen = opt && opt.frozen;
        pendingBoss = e;
      },
      drawBossBullet(bl) { pendingBullets.push(bl); },   // 直传逻辑实体（x/y 中心坐标）
      drawBombEntity(b) { pendingBombs.push(b); },
      drawFlame(f) { pendingFlames.push(f); },         // 直传逻辑实体，寿命比例由 flushFlames 算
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
