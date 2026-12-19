// Three.js 场景：丰富环境 + 地形 + 实体同步（经典脚本）
"use strict";

const Scene3D = (() => {
  const TILE = {
    EMPTY: 0, BRICK: 1, STEEL: 2, WATER: 3, GRASS: 4, ICE: 5, BRICK_HALF: 6,
  };

  /**
   * 固定画质：细节放在烘焙贴图上，运行时压像素比、阴影分辨率和光源数量。
   * 高分屏封顶 1.5，已有足够像素时关掉 MSAA，避免和超采样叠乘。
   */
  function qualitySettings() {
    const dpr = (typeof window !== "undefined" && window.devicePixelRatio) || 1;
    const pixelRatio = Math.min(dpr, 1.5);
    return {
      pixelRatio, shadows: true, shadowMapSize: 1024, propCastShadow: false,
      grassCastShadow: false, lampLights: false, terrainCastShadow: true,
      particleMax: 420, detail: 2, antialias: pixelRatio < 1.5,
      hemi: 1.35, fill: 0, sun: 2.05, exposure: 1.42,
    };
  }

  function create(canvas, wrap) {
    const W = CFG.COLS;
    const H = CFG.ROWS;
    const CENTER = new THREE.Vector3(W / 2, 0, H / 2);

    const qs = qualitySettings();

    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !!qs.antialias,
      alpha: false,
      powerPreference: "high-performance",
      stencil: false,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = qs.exposure;
    renderer.setPixelRatio(qs.pixelRatio);
    renderer.shadowMap.enabled = qs.shadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // 只有静态地形（砖 / 钢层）投影，坦克 / 道具 / 粒子一律不投影：
    // 阴影贴图无需每帧重渲，关掉自动更新，地形增删（addPart / removePart）时再置 needsUpdate
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    // 泥土战场：背景压暗衬亮砖（「亮砖暗地」，见 BIOMES 注释）；默认值与 BIOMES.yard 保持一致
    renderer.setClearColor(0x6a614e, 1);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x80755e, 0.0032);

    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 220);
    // 俯角沿用最初机位（高 26.5、后移 21）。具体落点由 frameBattlefield 按画布宽高比装下整张地图。
    const CAM_PITCH = Math.atan2(26.5, 21);
    const camHome = new THREE.Vector3(W / 2, 26.5, H / 2 + 21);
    const lookHome = new THREE.Vector3(CENTER.x, 0, CENTER.z);
    camera.position.copy(camHome);
    camera.lookAt(lookHome);
    camera.up.set(0, 1, 0);

    // ---- 天空穹顶 ----
    const skyGeo = new THREE.SphereGeometry(90, 24, 12);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0xa8b2b8) },
        midColor: { value: new THREE.Color(0x8a8478) },
        bottomColor: { value: new THREE.Color(0x665a4a) },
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
          // 轻微冷灰过渡，贴近 FC 灰框氛围
          col += vec3(0.04, 0.04, 0.05) * pow(1.0 - abs(vWorld.y), 5.0);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    scene.add(new THREE.Mesh(skyGeo, skyMat));

    // ---- 灯光 ----
    const hemi = new THREE.HemisphereLight(0xe8e4d8, 0x544430, qs.hemi);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffffff, qs.sun);
    sun.position.set(16, 28, 8);
    sun.castShadow = qs.shadows;
    sun.shadow.bias = -0.00045;
    sun.shadow.normalBias = 0.035;
    sun.shadow.radius = 1.25;
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 80;
    sun.shadow.camera.left = -22;
    sun.shadow.camera.right = 22;
    sun.shadow.camera.top = 22;
    sun.shadow.camera.bottom = -22;
    sun.shadow.mapSize.set(qs.shadowMapSize, qs.shadowMapSize);
    scene.add(sun);
    const rim = new THREE.DirectionalLight(0xc8c8c8, 0.55);
    rim.position.set(-12, 10, -18);
    scene.add(rim);
    // 点光源按片元计费，战场只留半球光 + 主光 + 轮廓光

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

    // 整数格点哈希按周期预建成查找表：烘焙贴图时每像素要做几十次 hash2（各一次 sin），
    // 而格点取值只有 period×period 种。查表结果与逐点计算完全一致，省掉绝大部分三角函数（首屏快约 100ms）
    const latticeTables = new Map();
    function latticeHash(period) {
      let t = latticeTables.get(period);
      if (!t) {
        t = new Float64Array(period * period);
        for (let y = 0; y < period; y++)
          for (let x = 0; x < period; x++) t[y * period + x] = hash2(x, y);
        latticeTables.set(period, t);
      }
      return t;
    }

    /** 周期噪声，保证贴图左右/上下无缝，地面可以重复铺 */
    function vnoise(x, y, period) {
      const x0 = Math.floor(x), y0 = Math.floor(y);
      const fx = x - x0, fy = y - y0;
      const ux = fx * fx * (3 - 2 * fx);
      const uy = fy * fy * (3 - 2 * fy);
      const p = period;
      const ix0 = ((x0 % p) + p) % p, iy0 = ((y0 % p) + p) % p;
      const ix1 = ix0 + 1 === p ? 0 : ix0 + 1;
      const iy1 = iy0 + 1 === p ? 0 : iy0 + 1;
      const t = latticeHash(p);
      const a = t[iy0 * p + ix0], b = t[iy0 * p + ix1];
      const c = t[iy1 * p + ix0], d = t[iy1 * p + ix1];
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
      const c = document.createElement("canvas");
      c.width = c.height = size;
      const ctx = c.getContext("2d");
      draw(ctx, size);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return finishTex(tex, wrap);
    }

    /** 画笔内容按 3×3 平移复制绘制：越边图案在对侧补全，贴图四向无缝 */
    function drawWrapped(ctx, s, fn) {
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          ctx.save();
          ctx.translate(ox * s, oy * s);
          fn(ctx);
          ctx.restore();
        }
      }
    }

    function makeDataTexture(size, fill, srgb, wrap) {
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
          img.data[i + 3] = v.length > 3 ? v[3] : 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      return finishTex(tex, wrap);
    }

    /** 由高度场烘焙切线空间法线（细节在贴图里，不再堆网格） */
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

    // 灰度泥土：色相交给材质颜色，关卡生物群系仍可染成雪地 / 丛林 / 湿地
    const DIRT_PERIOD = 4;
    function dirtHeight(x, y, s) {
      const u = (x / s) * DIRT_PERIOD, v = (y / s) * DIRT_PERIOD;
      let h = 0.4 + fbm(u, v, DIRT_PERIOD) * 0.48;
      const pebble = vnoise(u * 5 + 9, v * 5 + 3, DIRT_PERIOD * 5);
      if (pebble > 0.74) h += (pebble - 0.74) * 1.15;
      else if (pebble < 0.12) h -= 0.06;
      return Math.max(0, Math.min(1, h));
    }
    const dirtTex = makeDataTexture(TEX, (x, y, s) => {
      const u = (x / s) * DIRT_PERIOD, v = (y / s) * DIRT_PERIOD;
      const n = fbm(u, v, DIRT_PERIOD);
      const pebble = vnoise(u * 5 + 9, v * 5 + 3, DIRT_PERIOD * 5);
      let tone = 158 + n * 70;
      if (pebble > 0.8) tone += 42;
      else if (pebble < 0.1) tone -= 32;
      const grit = hash01(x * 0.17 + y * 0.31) * 14 - 7;
      const c = clampByte(tone + grit);
      return [c, c, c];
    }, true, true);
    const dirtNormal = makeNormalMap(TEX, dirtHeight, 2.4, true);
    dirtTex.repeat.set(5, 5);
    dirtNormal.repeat.copy(dirtTex.repeat);
    dirtNormal.wrapS = dirtNormal.wrapT = THREE.RepeatWrapping;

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
    function paintBricks(ctx, s, broken) {
      const { bw, bh, gap } = brickMetrics(s);
      // 灰缝压暗 + 砖体走高饱和橙红（经典坦克大战的「亮砖」）：地面改暗调后，
      // 砖墙靠亮度和饱和度从背景里跳出来，不再是亮沙地上的泥巴块
      ctx.fillStyle = broken ? "#2c1f1a" : "#3a2a22";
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
          if (broken && n2 > 0.72) continue;
          let r = 178 + n * 62, g = 90 + n * 40, b = 54 + n * 26;
          if (n2 > 0.84) { r *= 0.7; g *= 0.68; b *= 0.66; }
          else if (n2 < 0.07) { r = 200; g = 178; b = 156; }
          const x = col * bw + off + gap * 0.5;
          const y = row * bh + gap * 0.5;
          const w = bw - gap, h = bh - gap;
          ctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
          ctx.fillRect(x, y, w, h);
          ctx.fillStyle = "rgba(255,226,196,0.2)";
          ctx.fillRect(x, y, w, Math.max(2, h * 0.14));
          ctx.fillStyle = "rgba(48,18,12,0.32)";
          ctx.fillRect(x, y + h * 0.78, w, h * 0.22);
          ctx.fillStyle = "rgba(255,220,190,0.16)";
          for (let k = 0; k < 3; k++) {
            const sx = x + hash01(row * 40 + col * 13 + k) * w;
            const sy = y + hash01(k * 9 + row + col * 4) * h;
            ctx.fillRect(sx, sy, 2, 2);
          }
          if (n > 0.9) {
            ctx.fillStyle = "rgba(42,22,16,0.72)";
            ctx.beginPath();
            ctx.moveTo(x + w * 0.68, y + 1);
            ctx.lineTo(x + w - 1, y + 1);
            ctx.lineTo(x + w - 1, y + h * 0.36);
            ctx.closePath();
            ctx.fill();
          }
        }
      }
      if (broken) {
        ctx.fillStyle = "rgba(28,18,14,0.82)";
        ctx.beginPath();
        ctx.moveTo(s * 0.48, 0);
        ctx.lineTo(s, 0);
        ctx.lineTo(s, s * 0.55);
        ctx.lineTo(s * 0.62, s * 0.22);
        ctx.closePath();
        ctx.fill();
        for (let i = 0; i < 16; i++) {
          const n = hash01(i * 5.1);
          ctx.fillStyle = `rgb(${120 + n * 40 | 0},${62 + n * 20 | 0},40)`;
          ctx.fillRect(hash01(i * 2.2) * s, hash01(i * 8.4) * s, 10 + n * 18, 7 + n * 10);
        }
      }
    }
    const brickTex = makeDrawTexture(TEX, (ctx, s) => paintBricks(ctx, s, false));
    const brickNormal = makeNormalMap(TEX, brickHeight, 3.2, false);
    const brickHalfTex = makeDrawTexture(TEX, (ctx, s) => paintBricks(ctx, s, true));
    function brickHalfHeight(x, y, s) {
      if (x > s * 0.5 && y < s * 0.5 && (x / s - 0.48) * 0.9 + y / s < 0.62) return 0.08;
      return brickHeight(x, y, s) * 0.85;
    }
    const brickHalfNormal = makeNormalMap(TEX, brickHalfHeight, 3.2, false);

    function steelSeam(px, py) {
      return Math.min(px, 1 - px, Math.abs(px - 0.5), py, 1 - py, Math.abs(py - 0.5));
    }
    const STEEL_RIVET = [0.12, 0.38, 0.62, 0.88];
    function steelHeight(x, y, s) {
      const px = x / s, py = y / s;
      const seam = steelSeam(px, py);
      let h = 0.74;
      if (seam < 0.016) h = 0.1;
      else if (seam < 0.055) h = 0.1 + ((seam - 0.016) / 0.039) * 0.64;
      for (let a = 0; a < STEEL_RIVET.length; a++) {
        for (let b = 0; b < STEEL_RIVET.length; b++) {
          const dx = px - STEEL_RIVET[a], dy = py - STEEL_RIVET[b];
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d < 0.026) h = Math.max(h, 0.96 - d / 0.026 * 0.18);
          if (d < 0.008) h = 0.35;
        }
      }
      return h + (hash01(x * 0.2 + y) - 0.5) * 0.02;
    }
    const steelTex = makeDataTexture(TEX, (x, y, s) => {
      const brush = 0.5 + 0.5 * Math.sin(y * 0.72 + Math.sin(x * 0.11) * 2.2);
      const n = hash01(x * 0.37 + y * 1.91);
      let v = 112 + brush * 36 + n * 10;
      const seam = steelSeam(x / s, y / s);
      if (seam < 0.02) v = 42;
      else if (seam < 0.05) v = 58 + ((seam - 0.02) / 0.03) * 70;
      else if (seam < 0.055) v += 22;
      const px = x / s, py = y / s;
      for (let a = 0; a < STEEL_RIVET.length; a++) {
        for (let b = 0; b < STEEL_RIVET.length; b++) {
          const dx = px - STEEL_RIVET[a], dy = py - STEEL_RIVET[b];
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d < 0.01) v = 210 + (1 - d / 0.01) * 30;
          else if (d < 0.024) v = v * 0.75 + 150 * 0.25;
        }
      }
      const scratch = Math.abs((py - 0.22) - (px - 0.12) * 0.22);
      if (scratch < 0.004 && px > 0.12 && px < 0.78) v += 28;
      return [clampByte(v * 0.9), clampByte(v * 0.95), clampByte(v)];
    }, true, false);
    const steelNormal = makeNormalMap(TEX, steelHeight, 2.6, false);

    function waterWave(u, v) {
      const w1 = Math.sin((u * 4 + v) * Math.PI * 2);
      const w2 = Math.sin((u * -2 + v * 5) * Math.PI * 2 + 1.2);
      const w3 = Math.sin((u * 7 - v * 3) * Math.PI * 2);
      return w1 * 0.5 + w2 * 0.32 + w3 * 0.18;
    }
    const waterTex = makeDataTexture(TEX, (x, y, s) => {
      const u = x / s, v = y / s;
      const w = waterWave(u, v);
      const ca = Math.pow(Math.max(0, Math.sin((u * 6 + v * 2) * Math.PI * 2) * Math.sin((-u + v * 8) * Math.PI * 2)), 2);
      const foam = Math.max(0, 0.55 - Math.abs(w)) * (hash01(x * 0.7 + y) > 0.72 ? 1 : 0);
      const t = w * 0.5 + 0.5;
      return [
        clampByte(18 + t * 36 + ca * 90 + foam * 80),
        clampByte(78 + t * 58 + ca * 80 + foam * 70),
        clampByte(128 + t * 48 + ca * 60 + foam * 40),
      ];
    }, true, true);
    const waterNormal = makeNormalMap(TEX, (x, y, s) => 0.5 + waterWave(x / s, y / s) * 0.5, 2.2, true);
    waterNormal.offset = waterTex.offset;

    function grassHeight(x, y, s) {
      return 0.35 + fbm((x / s) * 3, (y / s) * 3, 3) * 0.4;
    }
    const grassTex = makeDrawTexture(TEX, (ctx, s) => {
      ctx.fillStyle = "#2a3824";
      ctx.fillRect(0, 0, s, s);
      // 跨边循环绘制：色斑与草叶越边时在对侧补画，相邻草皮才能严丝合缝
      drawWrapped(ctx, s, (ctx) => {
        for (let i = 0; i < 26; i++) {
          const n = hash01(i * 2.3);
          ctx.fillStyle = n > 0.5 ? "#245a30" : "#1c4424";
          ctx.beginPath();
          ctx.ellipse(
            hash01(i * 4.1) * s, hash01(i * 7.7) * s,
            18 + n * 28, 12 + n * 16, n * 3, 0, Math.PI * 2
          );
          ctx.fill();
        }
        // 草叶从根部向随机方向倒伏，避免整片草坪出现统一的梳向
        for (let i = 0; i < 170; i++) {
          const n = hash01(i * 1.7);
          const x = n * s;
          const y = hash01(i * 4.3) * s;
          const h = 10 + hash01(i + 5) * 26;
          const dir = hash01(i * 3.9) * Math.PI * 2;
          const mx = x + Math.cos(dir) * h * 0.5 + (hash01(i + 9) - 0.5) * 10;
          const my = y + Math.sin(dir) * h * 0.5;
          ctx.strokeStyle = i % 5 === 0 ? "#8fbe55" : i % 3 ? "#3e9a46" : "#2c6e34";
          ctx.lineWidth = 1.2 + hash01(i + 1) * 1.6;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.quadraticCurveTo(mx, my, x + Math.cos(dir) * h, y + Math.sin(dir) * h);
          ctx.stroke();
        }
      });
    });
    const grassNormal = makeNormalMap(TEX, grassHeight, 1.6, false);

    // 立起来的草叶：俯视斜角下挡住车体的灌丛轮廓
    const grassTuftTex = makeDrawTexture(TEX, (ctx, s) => {
      ctx.clearRect(0, 0, s, s);
      ctx.fillStyle = "rgba(24,70,32,0.92)";
      ctx.beginPath();
      ctx.ellipse(s * 0.5, s * 0.82, s * 0.28, s * 0.1, 0, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < 28; i++) {
        const n = hash01(i * 2.3);
        const x = 16 + (i + n) * ((s - 32) / 28);
        const h = s * (0.42 + hash01(i + 4) * 0.5);
        const lean = (hash01(i + 9) - 0.5) * 26;
        const grd = ctx.createLinearGradient(x, s, x + lean, s - h);
        grd.addColorStop(0, "#1e5228");
        grd.addColorStop(0.55, i % 3 ? "#3f9a48" : "#2f7a38");
        grd.addColorStop(1, i % 4 === 0 ? "#c6d86a" : "#7ec45a");
        ctx.strokeStyle = grd;
        ctx.lineWidth = 2.2 + hash01(i + 2) * 3.2;
        ctx.beginPath();
        ctx.moveTo(x, s - 4);
        ctx.quadraticCurveTo(x + lean * 0.45, s - h * 0.5, x + lean, s - h);
        ctx.stroke();
      }
    });

    function iceHeight(x, y, s) {
      let h = 0.72 + (hash01(x * 0.31 + y * 0.17) - 0.5) * 0.06;
      const u = x / s, v = y / s;
      const crack = Math.abs(Math.sin((u * 3 + v * 5) * Math.PI) * Math.sin((u * 7 - v * 2) * Math.PI));
      if (crack < 0.08) h -= (0.08 - crack) * 3.2;
      if (hash01(Math.floor(x / 9) * 3 + Math.floor(y / 9)) > 0.93) h += 0.12;
      return Math.max(0.05, Math.min(1, h));
    }
    const iceTex = makeDataTexture(TEX, (x, y, s) => {
      const u = x / s, v = y / s;
      const n = fbm(u * 3, v * 3, 3);
      let r = 214 + n * 28, g = 230 + n * 18, b = 242 + n * 10;
      const crack = Math.abs(Math.sin((u * 3 + v * 5) * Math.PI) * Math.sin((u * 7 - v * 2) * Math.PI));
      if (crack < 0.07) {
        const k = 1 - crack / 0.07;
        r -= 70 * k; g -= 40 * k; b -= 10 * k;
      }
      const spark = hash01(x * 0.77 + y * 1.3);
      if (spark > 0.96) { r = 255; g = 255; b = 255; }
      return [clampByte(r), clampByte(g), clampByte(b)];
    }, true, false);
    const iceNormal = makeNormalMap(TEX, iceHeight, 2.4, false);

    // 外围道具：木箱 / 油桶 / 沙袋 / 混凝土，共用贴图，不增加绘制次数
    const woodTex = makeDrawTexture(128, (ctx, s) => {
      ctx.fillStyle = "#5a3a22";
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 4; i++) {
        const y = (i * s) / 4;
        const n = hash01(i * 4.2);
        ctx.fillStyle = `rgb(${108 + n * 42 | 0},${64 + n * 28 | 0},${32 + n * 14 | 0})`;
        ctx.fillRect(3, y + 3, s - 6, s / 4 - 6);
        ctx.strokeStyle = "rgba(48,26,12,0.35)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let k = 0; k < 3; k++) {
          const gy = y + 8 + k * 8;
          ctx.moveTo(6, gy);
          ctx.bezierCurveTo(s * 0.35, gy + n * 6, s * 0.65, gy - 4, s - 6, gy + 2);
        }
        ctx.stroke();
      }
      ctx.fillStyle = "#8d949e";
      ctx.fillRect(0, s * 0.16, s, s * 0.07);
      ctx.fillRect(0, s * 0.74, s, s * 0.07);
      ctx.fillStyle = "#2c3138";
      for (const px of [0.22, 0.5, 0.78]) {
        ctx.beginPath(); ctx.arc(px * s, s * 0.195, 3, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(px * s, s * 0.775, 3, 0, Math.PI * 2); ctx.fill();
      }
    });
    const barrelTex = makeDrawTexture(128, (ctx, s) => {
      const g = ctx.createLinearGradient(0, 0, s, 0);
      g.addColorStop(0, "#243028");
      g.addColorStop(0.35, "#4e6a48");
      g.addColorStop(0.7, "#2e4634");
      g.addColorStop(1, "#1c2820");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, s, s);
      ctx.fillStyle = "#1a1e18";
      ctx.fillRect(0, s * 0.18, s, s * 0.06);
      ctx.fillRect(0, s * 0.72, s, s * 0.06);
      ctx.fillStyle = "rgba(210,200,140,0.85)";
      ctx.fillRect(s * 0.62, s * 0.38, s * 0.22, s * 0.16);
      ctx.strokeStyle = "rgba(0,0,0,0.35)";
      ctx.strokeRect(s * 0.62, s * 0.38, s * 0.22, s * 0.16);
    });
    const sandTex = makeDataTexture(128, (x, y, s) => {
      const n = fbm((x / s) * 4, (y / s) * 4, 4);
      const weave = 0.5 + 0.5 * Math.sin(x * 0.9) * Math.sin(y * 0.9);
      let r = 150 + n * 40 + weave * 18;
      let g = 128 + n * 30 + weave * 12;
      let b = 86 + n * 18;
      const edge = Math.min(x, y, s - 1 - x, s - 1 - y) / s;
      if (edge < 0.08) { r *= 0.75; g *= 0.75; b *= 0.75; }
      return [clampByte(r), clampByte(g), clampByte(b)];
    }, true, false);
    const concreteTex = makeDataTexture(128, (x, y, s) => {
      const n = fbm((x / s) * 5, (y / s) * 5, 5);
      let v = 118 + n * 46 + hash01(x * 0.4 + y) * 8;
      if (Math.abs((y / s) - 0.33) < 0.015 || Math.abs((y / s) - 0.66) < 0.015) v *= 0.72;
      if (Math.abs((x / s) - 0.5) < 0.012) v *= 0.8;
      return [clampByte(v), clampByte(v + 1), clampByte(v + 3)];
    }, true, true);
    concreteTex.repeat.set(2, 1);

    const nsDirt = new THREE.Vector2(0.7, 0.7);
    // ---- 地面：写实泥土战场（Lambert + 法线，比 Standard 便宜，碎石和车辙仍能吃光）----
    const groundGeo = new THREE.PlaneGeometry(W + 8, H + 8);
    groundGeo.computeTangents();
    const ground = new THREE.Mesh(
      groundGeo,
      new THREE.MeshLambertMaterial({
        map: dirtTex, normalMap: dirtNormal, normalScale: nsDirt, color: 0x8a744e, // 默认 yard，buildTerrain 时由 applyBiome 覆盖
      })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(W / 2, 0, H / 2);
    ground.receiveShadow = true;
    scene.add(ground);

    // 战场内圈：略深的碾压黄土，与外围区分
    const padGeo = new THREE.PlaneGeometry(W + 0.2, H + 0.2);
    padGeo.computeTangents();
    const pad = new THREE.Mesh(
      padGeo,
      new THREE.MeshLambertMaterial({
        map: dirtTex, normalMap: dirtNormal, normalScale: nsDirt, color: 0x745e3e, // 默认 yard，buildTerrain 时由 applyBiome 覆盖
      })
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(W / 2, 0.005, H / 2);
    pad.receiveShadow = true;
    scene.add(pad);

    // 细网格（淡土色，不抢地形）
    const grid = new THREE.GridHelper(W, W, 0x6a5238, 0x5a4430);
    grid.position.set(W / 2, 0.02, H / 2);
    grid.material.opacity = 0.18;
    grid.material.transparent = true;
    scene.add(grid);

    const _m = new THREE.Matrix4();
    const _rx = new THREE.Matrix4();
    const _p = new THREE.Vector3();
    const _q = new THREE.Quaternion();
    const _e = new THREE.Euler();
    const _s = new THREE.Vector3();

    // ---- 外围装饰：同类道具走实例化，不投影（阴影留给砖和钢）----
    const props = new THREE.Group();
    scene.add(props);
    const crateMat = new THREE.MeshLambertMaterial({ map: woodTex });
    const barrelMat = new THREE.MeshLambertMaterial({ map: barrelTex });
    const concreteMat = new THREE.MeshLambertMaterial({ map: concreteTex });
    const sandMat = new THREE.MeshLambertMaterial({ map: sandTex });
    const scrapMat = new THREE.MeshPhongMaterial({
      map: steelTex, color: 0x9aa4ae, shininess: 40, specular: new THREE.Color(0x666666),
    });
    const wallMat = new THREE.MeshLambertMaterial({ map: concreteTex });

    function makePropLayer(geo, mat, cap) {
      const mesh = new THREE.InstancedMesh(geo, mat, cap);
      mesh.count = 0;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      props.add(mesh);
      return mesh;
    }
    const crateLayer = makePropLayer(new THREE.BoxGeometry(1, 1, 1), crateMat, 16);
    const barrelLayer = makePropLayer(new THREE.CylinderGeometry(0.28, 0.3, 0.7, 8), barrelMat, 16);
    const sandLayer = makePropLayer(
      THREE.CapsuleGeometry ? new THREE.CapsuleGeometry(0.14, 0.35, 3, 6) : new THREE.BoxGeometry(0.55, 0.22, 0.28),
      sandMat, 32
    );

    function placeCrate(x, z, s) {
      const i = crateLayer.count++;
      _q.setFromEuler(_e.set(0, Math.random() * 0.5, 0));
      _m.compose(_p.set(x, s / 2, z), _q, _s.set(s, s, s));
      crateLayer.setMatrixAt(i, _m);
    }
    function placeBarrel(x, z) {
      const i = barrelLayer.count++;
      _q.setFromEuler(_e.set(0, Math.random() * Math.PI, 0));
      _m.compose(_p.set(x, 0.35, z), _q, _s.set(1, 1, 1));
      barrelLayer.setMatrixAt(i, _m);
    }
    function placeLamp(x, z) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 2.4, 6), concreteMat);
      pole.position.set(x, 1.2, z);
      pole.castShadow = false;
      const head = new THREE.Mesh(
        new THREE.BoxGeometry(0.35, 0.12, 0.35),
        new THREE.MeshLambertMaterial({ color: 0xffd090, emissive: 0xffaa55, emissiveIntensity: 1.1 })
      );
      head.position.set(x, 2.45, z);
      props.add(pole, head);
    }

    // 四角与边缘点缀
    const edge = [
      [-1.5, -1.5], [W + 1.5, -1.5], [-1.5, H + 1.5], [W + 1.5, H + 1.5],
      [W / 2, -2], [W / 2, H + 2], [-2, H / 2], [W + 2, H / 2],
      [W / 4, -2.2], [(W * 3) / 4, -2.2], [W / 4, H + 2.2], [(W * 3) / 4, H + 2.2],
    ];
    for (const [x, z] of edge) {
      placeCrate(x, z, 0.55 + Math.random() * 0.25);
      if (Math.random() > 0.35) placeBarrel(x + 0.7, z + 0.4);
    }
    placeLamp(-2.2, -2.2);
    placeLamp(W + 2.2, -2.2);
    placeLamp(-2.2, H + 2.2);
    placeLamp(W + 2.2, H + 2.2);

    // 沙袋堆
    function placeSandbag(x, z, rot) {
      const i = sandLayer.count++;
      _q.setFromEuler(_e.set(0, rot || 0, 0));
      _m.compose(_p.set(x, 0.16, z), _q, _s.set(1, 1, 1));
      sandLayer.setMatrixAt(i, _m);
    }
    for (let i = 0; i < 6; i++) {
      placeSandbag(-1.2, 3 + i * 3.2, 0.2);
      placeSandbag(W + 1.2, 4 + i * 3.2, -0.15);
      placeSandbag(3 + i * 3.5, -1.3, Math.PI / 2);
      placeSandbag(2 + i * 3.5, H + 1.3, Math.PI / 2);
    }

    // 废墟钢板 / 路障（数量少，单独网格即可，不进阴影贴图）
    for (const [x, z, ry] of [[-2.5, H / 3, 0.4], [W + 2.5, (H * 2) / 3, -0.3], [W / 3, -2.6, 0.8]]) {
      const scrap = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.08, 0.7), scrapMat);
      scrap.position.set(x, 0.2, z);
      scrap.rotation.set(0.3, ry, 0.15);
      scrap.castShadow = false;
      props.add(scrap);
    }

    function rimWall(x, z, sx, sz) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sx, 0.55, sz), wallMat);
      m.position.set(x, 0.28, z);
      m.castShadow = false;
      m.receiveShadow = true;
      props.add(m);
    }
    rimWall(W / 2, -1.8, W + 2, 0.4);
    rimWall(W / 2, H + 1.8, W + 2, 0.4);
    rimWall(-1.8, H / 2, 0.4, H + 2);
    rimWall(W + 1.8, H / 2, 0.4, H + 2);
    crateLayer.instanceMatrix.needsUpdate = true;
    barrelLayer.instanceMatrix.needsUpdate = true;
    sandLayer.instanceMatrix.needsUpdate = true;

    // ---- 地形：每种格子一层 InstancedMesh，细节烘焙在贴图和法线里 ----
    const terrainRoot = new THREE.Group();
    scene.add(terrainRoot);
    const tileSlots = Array.from({ length: H }, () => Array(W).fill(null));
    const waterList = []; // { x, y }
    // 正在被压晃的草格（键 = y * W + x，整数键比 "x,y" 字符串省去拼接与哈希开销）。
    // 两个 Set 轮换复用，不每帧新建
    let rustledPrev = new Set();
    let rustleKeys = new Set();
    const MAX_TILES = W * H;

    function makeLayer(geo, mat, cast, order, receive) {
      if (mat.normalMap) geo.computeTangents();
      const mesh = new THREE.InstancedMesh(geo, mat, MAX_TILES);
      mesh.count = 0;
      mesh.castShadow = !!cast && !!qs.shadows && !!qs.terrainCastShadow;
      mesh.receiveShadow = receive !== false;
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
    const nsGrass = new THREE.Vector2(0.45, 0.45);
    const nsIce = new THREE.Vector2(0.75, 0.75);
    const tuftMat = new THREE.MeshLambertMaterial({
      map: grassTuftTex, alphaTest: 0.35, side: THREE.DoubleSide,
    });
    const layers = {
      brick: makeLayer(new THREE.BoxGeometry(0.94, 0.5, 0.94), new THREE.MeshLambertMaterial({
        map: brickTex, normalMap: brickNormal, normalScale: nsBrick,
      }), true, 0),
      brickHalf: makeLayer(new THREE.BoxGeometry(0.94, 0.26, 0.94), new THREE.MeshLambertMaterial({
        map: brickHalfTex, normalMap: brickHalfNormal, normalScale: nsBrick,
      }), true, 0),
      steel: makeLayer(new THREE.BoxGeometry(0.94, 0.64, 0.94), new THREE.MeshPhongMaterial({
        map: steelTex, normalMap: steelNormal, normalScale: nsSteel,
        shininess: 36, specular: new THREE.Color(0x8a9098),
      }), true, 0),
      waterDeep: makeLayer(new THREE.BoxGeometry(0.96, 0.08, 0.96), new THREE.MeshLambertMaterial({
        color: 0x0e3354,
      }), false, 0),
      water: makeLayer(new THREE.PlaneGeometry(0.96, 0.96), new THREE.MeshPhongMaterial({
        map: waterTex, normalMap: waterNormal, normalScale: new THREE.Vector2(0.55, 0.55),
        shininess: 110, specular: new THREE.Color(0xc5e6ff),
        transparent: true, opacity: 0.9, depthWrite: false,
      }), false, 2),
      grassBase: makeLayer(new THREE.BoxGeometry(1.0, 0.05, 1.0), new THREE.MeshLambertMaterial({
        color: 0x2a3824,
      }), false, 0),
      grassTop: makeLayer(new THREE.PlaneGeometry(1.0, 1.0), new THREE.MeshLambertMaterial({
        map: grassTex, normalMap: grassNormal, normalScale: nsGrass,
      }), false, 0),
      grassTuftA: makeLayer(new THREE.PlaneGeometry(0.86, 0.78), tuftMat, false, 1, false),
      grassTuftB: makeLayer(new THREE.PlaneGeometry(0.86, 0.78), tuftMat, false, 1, false),
      ice: makeLayer(new THREE.BoxGeometry(0.96, 0.08, 0.96), new THREE.MeshPhongMaterial({
        map: iceTex, normalMap: iceNormal, normalScale: nsIce,
        shininess: 96, specular: new THREE.Color(0xf4fbff),
        transparent: true, opacity: 0.92,
      }), false, 1),
    };
    const layerList = [];
    for (const key in layers) layerList.push(layers[key]);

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
      renderer.shadowMap.needsUpdate = true; // 地形增删后才需要重渲阴影贴图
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
      renderer.shadowMap.needsUpdate = true;
    }

    function resetLayers() {
      for (let i = 0; i < layerList.length; i++) {
        layerList[i].count = 0;
        layerList[i].userData.recs = [];
        layerList[i].instanceMatrix.needsUpdate = true;
      }
      waterList.length = 0;
      rustledPrev.clear();
      rustleKeys.clear();
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) tileSlots[y][x] = null;
      }
    }

    function removeSlot(slot) {
      for (let i = 0; i < slot.parts.length; i++) removePart(slot.parts[i]);
      if (slot.water) {
        for (let i = waterList.length - 1; i >= 0; i--) {
          if (waterList[i].x === slot.x && waterList[i].y === slot.y) waterList.splice(i, 1);
        }
      }
    }

    function setTile(x, y, t) {
      const old = tileSlots[y][x];
      if (old) {
        removeSlot(old);
        tileSlots[y][x] = null;
      }
      if (!t) return;
      const parts = [];
      let water = false;
      if (t === TILE.BRICK) parts.push(addPart(layers.brick, x, y, 0.25, 0, 0));
      else if (t === TILE.BRICK_HALF) parts.push(addPart(layers.brickHalf, x, y, 0.13, 0, 0));
      else if (t === TILE.STEEL) parts.push(addPart(layers.steel, x, y, 0.32, 0, 0));
      else if (t === TILE.WATER) {
        parts.push(addPart(layers.waterDeep, x, y, 0.04, 0, 0));
        parts.push(addPart(layers.water, x, y, 0.1, -Math.PI / 2, 0));
        water = true;
        waterList.push({ x, y });
      } else if (t === TILE.GRASS) {
        // 草皮满格铺设、统一朝向：无缝贴图才能跨格连续；随机旋转只会让每格边界错乱
        parts.push(addPart(layers.grassBase, x, y, 0.025, 0, 0));
        parts.push(addPart(layers.grassTop, x, y, 0.07, -Math.PI / 2, 0));
        const yaw = hash01(x * 19.1 + y * 7.3) * Math.PI; // 随机朝向只留给立体草丛
        parts.push(addPart(layers.grassTuftA, x, y, 0.42, 0, yaw));
        parts.push(addPart(layers.grassTuftB, x, y, 0.42, 0, yaw + Math.PI * 0.5));
      } else if (t === TILE.ICE) parts.push(addPart(layers.ice, x, y, 0.04, 0, 0));
      else return;
      tileSlots[y][x] = { x, y, t, parts, water };
    }

    // 生态配色。对比原则「亮砖暗地」：砖贴图是高饱和橙红（见 paintBricks），
    // 地面 / 雾 / 背景一律压暗降饱和，砖墙才不会糊进背景；frost 例外——
    // 冰原是冷白调，和橙红砖是色相反差，保持浅亮。
    const BIOMES = {
      yard:     { ground: 0x8a744e, pad: 0x745e3e, fog: 0x80755e, clear: 0x6a614e, sky: [0xa8b2b8, 0x8a8478, 0x665a4a], hemi: [0xe8e4d8, 0x544430] },
      frost:    { ground: 0xc5d7e4, pad: 0x6d8798, fog: 0xd6e6f0, clear: 0xc5d6e2, sky: [0xe8f3fa, 0xc5d6e4, 0xa8becc], hemi: [0xf5fbff, 0x7a98ae] },
      jungle:   { ground: 0x6e8c4c, pad: 0x3c5c2c, fog: 0x7a8860, clear: 0x566444, sky: [0xc6d2ae, 0x8a9870, 0x586848], hemi: [0xe6f2d0, 0x3c5228] },
      canal:    { ground: 0x767a66, pad: 0x4e5850, fog: 0x7e888a, clear: 0x525a5c, sky: [0xc6d2d6, 0x9aa8a4, 0x686860], hemi: [0xe2eeea, 0x485850] },
      fortress: { ground: 0x74726a, pad: 0x54524e, fog: 0x8e8a82, clear: 0x5e5c56, sky: [0xcac8c4, 0xa8a49c, 0x6e6a64], hemi: [0xf2eee6, 0x585048] },
      swamp:    { ground: 0x66744a, pad: 0x3a4a28, fog: 0x6e745a, clear: 0x4a5040, sky: [0xb8c0a0, 0x7a8468, 0x4a5038], hemi: [0xd8e2c0, 0x384028] },
      ruins:    { ground: 0x8a6c50, pad: 0x66482e, fog: 0x94826e, clear: 0x64503e, sky: [0xd2c2b2, 0xb09880, 0x7a5848], hemi: [0xf2e2d2, 0x6a4030] },
    };

    function pickBiome(map) {
      let brick = 0, steel = 0, water = 0, grass = 0, ice = 0;
      for (let y = 1; y < H - 1; y++) {
        for (let x = 1; x < W - 1; x++) {
          const t = map[y][x];
          if (t === TILE.BRICK || t === TILE.BRICK_HALF) brick++;
          else if (t === TILE.STEEL) steel++;
          else if (t === TILE.WATER) water++;
          else if (t === TILE.GRASS) grass++;
          else if (t === TILE.ICE) ice++;
        }
      }
      if (ice >= 36 && ice >= grass) return "frost";
      if (water >= 24 && grass >= 24) return "swamp";
      if (grass >= 70) return "jungle";
      if (water >= 48) return "canal";
      if (steel >= 40) return "fortress";
      if (brick >= 90 && grass < 20 && water < 10) return "ruins";
      return "yard";
    }

    function applyBiome(map) {
      const b = BIOMES[pickBiome(map)] || BIOMES.yard;
      ground.material.color.setHex(b.ground);
      pad.material.color.setHex(b.pad);
      scene.fog.color.setHex(b.fog);
      renderer.setClearColor(b.clear, 1);
      skyMat.uniforms.topColor.value.setHex(b.sky[0]);
      skyMat.uniforms.midColor.value.setHex(b.sky[1]);
      skyMat.uniforms.bottomColor.value.setHex(b.sky[2]);
      hemi.color.setHex(b.hemi[0]);
      hemi.groundColor.setHex(b.hemi[1]);
    }

    function applyGrassRustle() {
      if (rustledPrev.size === 0 && rustleKeys.size === 0) return;
      const dirty = [];
      function liftTile(key, lift) {
        const x = key % W, y = (key / W) | 0;
        const row = tileSlots[y];
        const slot = row && row[x];
        if (!slot) return;
        for (let i = 0; i < slot.parts.length; i++) {
          const rec = slot.parts[i];
          writePart(rec, lift);
          if (dirty.indexOf(rec.layer) < 0) dirty.push(rec.layer);
        }
      }
      for (const key of rustledPrev) {
        if (!rustleKeys.has(key)) liftTile(key, 0); // 不再被压：落回原位
      }
      for (const key of rustleKeys) {
        const x = key % W, y = (key / W) | 0;
        liftTile(key, 0.045 * Math.sin(animT * 7 + x * 1.3 + y * 0.7));
      }
      for (let i = 0; i < dirty.length; i++) dirty[i].instanceMatrix.needsUpdate = true;
      // 轮换复用两个 Set，避免每帧 new Set
      const swapped = rustledPrev;
      rustledPrev = rustleKeys;
      rustleKeys = swapped;
      rustleKeys.clear();
    }

    function buildTerrain(map) {
      resetLayers();
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++)
          setTile(x, y, map[y][x]);
      for (let i = 0; i < layerList.length; i++) layerList[i].instanceMatrix.needsUpdate = true;
      applyBiome(map);
    }

    function updateTile(x, y, t) {
      if (y < 0 || x < 0 || y >= H || x >= W) return;
      setTile(x, y, t);
    }

    // ---- 实体 ----
    const tankPool = new Map();
    const turretPool = new Map();
    const minePool = [];
    let turretIdSeq = 1;
    const heliPool = new Map();   // 玩家直升机形态模型（按坦克实体键缓存；变身时与坦克模型并存，只隐藏不销毁）
    const heliAimPool = [];       // 直升机贴地瞄准点池（沿朝向标出真实弹道线；常驻复用，不进 sweepInactive）
    const heliAimGeo = new THREE.CircleGeometry(0.1, 10);
    const heliAimMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false });
    const heliAimCells = [];      // 本帧收集的瞄准格（平铺 gx,gy；复用缓冲，不每帧新建）
    const heliAimKeys = new Set();// 双人瞄准线重叠格去重（共面的两个点会深度打架）
    const bulletPool = [];
    const powerupPool = new Map();
    let eagleMesh = null;
    let eagleDead = false;
    const entityRoot = new THREE.Group();
    scene.add(entityRoot);

    const FX = Effects3D.create(scene, { maxParticles: qs.particleMax });
    const hud = Hud3D.create(wrap);

    let tankIdSeq = 1;
    function tankKey(t) {
      if (!t._meshId) t._meshId = "t" + (tankIdSeq++);
      return t._meshId;
    }

    function ensureTank(t) {
      const key = tankKey(t);
      let mesh = tankPool.get(key);
      const kind = t.kind === "boss" ? "boss" : t.kind;
      if (!mesh || mesh.userData.kind !== kind || mesh.userData.bossKind !== (t.bossKind || 0)) {
        if (mesh) {
          entityRoot.remove(mesh);
          mesh.traverse((o) => {
            if (o.isMesh && o.material && !o.material.userData.shared) {
              if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
              else o.material.dispose();
            }
          });
        }
        mesh = Tanks3D.makeTankMesh(kind, t.bossKind || 0);
        mesh.userData.bossKind = t.bossKind || 0;
        entityRoot.add(mesh);
        tankPool.set(key, mesh);
      }
      return mesh;
    }

    /** 玩家直升机形态模型：与坦克模型同键（tankKey），玩家阵营只可能是 p1 / p2，模型常驻复用 */
    function ensureHeli(t) {
      const key = tankKey(t);
      let mesh = heliPool.get(key);
      if (!mesh || mesh.userData.kind !== t.kind) {
        if (mesh) {
          entityRoot.remove(mesh);
          disposeMaterials(mesh);
          disposeGeometries(mesh);
        }
        mesh = Tanks3D.makeHeliMesh(t.kind);
        entityRoot.add(mesh);
        heliPool.set(key, mesh);
      }
      return mesh;
    }

    /** 地形顶面高度（贴地标记 / 瞄准点用）：钢 0.64 / 砖 0.5 / 半砖 0.26 / 水面 0.1，其余 0 */
    function groundTopAt(gx, gy) {
      const slot = tileSlots[gy] && tileSlots[gy][gx];
      if (!slot) return 0;
      if (slot.t === TILE.STEEL) return 0.64;
      if (slot.t === TILE.BRICK) return 0.5;
      if (slot.t === TILE.BRICK_HALF) return 0.26;
      if (slot.t === TILE.WATER) return 0.1;
      return 0;
    }

    /**
     * 直升机贴地瞄准点列：沿朝向逐格推进，止于第一格挡弹地形 / 老鹰 / 战场边界。
     * 高空机身在斜角相机下有近一格的屏幕视差，「看着机身对齐敌人」时逻辑弹道其实
     * 偏了一格（子弹 2D 判定按地面坐标）；这条地面点列与子弹判定同格同规则，
     * 照它瞄准即所见即所得。与子弹对砖 / 钢 / 半砖的挡弹规则保持一致。
     */
    function collectHeliAim(ent) {
      const d = DIRS[ent.dir] || DIRS[0];
      const size = ent.size || 1;
      let gx = Math.floor(ent.cx + size / 2), gy = Math.floor(ent.cy + size / 2);
      for (let i = 0; i < Math.max(W, H); i++) {
        gx += d.x; gy += d.y;
        if (gx < 1 || gx > W - 2 || gy < 1 || gy > H - 2) break; // 出界即弹道尽头（边界钢墙兜底）
        const t = tileSlots[gy][gx] ? tileSlots[gy][gx].t : 0;
        const key = gy * W + gx;
        if (!heliAimKeys.has(key)) { heliAimKeys.add(key); heliAimCells.push(gx, gy); }
        if (t === TILE.BRICK || t === TILE.BRICK_HALF || t === TILE.STEEL) break; // 挡弹墙：终点格
        if (pendingEagle && !pendingEagle.dead &&
            gx >= pendingEagle.cx && gx <= pendingEagle.cx + 1 &&
            gy >= pendingEagle.cy && gy <= pendingEagle.cy + 1) break;             // 老鹰：终点格
      }
    }

    function placeHeliAim() {
      const n = heliAimCells.length >> 1;
      while (heliAimPool.length < n) {
        const m = new THREE.Mesh(heliAimGeo, heliAimMat);
        m.rotation.x = -Math.PI / 2;
        m.renderOrder = 1;
        m.visible = false;
        entityRoot.add(m);
        heliAimPool.push(m);
      }
      for (let i = 0; i < heliAimPool.length; i++) {
        const m = heliAimPool[i];
        if (i >= n) { m.visible = false; continue; }
        m.visible = true;
        const gx = heliAimCells[i * 2], gy = heliAimCells[i * 2 + 1];
        m.position.set(gx + 0.5, groundTopAt(gx, gy) + 0.03, gy + 0.5);
      }
      heliAimCells.length = 0;
      heliAimKeys.clear();
    }

    const activeTankKeys = new Set();
    const activePuKeys = new Set();

    const pendingTanks = [];
    const pendingTurrets = [];
    const pendingMines = [];
    const pendingBullets = [];
    const pendingPowerups = [];
    let pendingEagle = null;
    let pendingGrass = [];
    let respawnHints = [];
    const NO_ENTITIES = [];

    function queueTank(ent, opt) { pendingTanks.push({ ent, opt }); }

    function turretKey(u) {
      if (!u._meshId) u._meshId = "u" + (turretIdSeq++);
      return u._meshId;
    }

    function beginEntityPass() {
      pendingTanks.length = 0;
      pendingTurrets.length = 0;
      pendingMines.length = 0;
      pendingBullets.length = 0;
      pendingPowerups.length = 0;
      pendingEagle = null;
      pendingGrass = NO_ENTITIES;
      respawnHints.length = 0;
      activeTankKeys.clear();
      activePuKeys.clear();
      // 直升机模型不在 sweepInactive 的隐藏/回收流程里（最多 2 个、常驻），每帧先隐藏，flush 时按需显示；
      // 瞄准点列同策略——菜单态只跑 beginEntityPass 不跑 flush，靠这里收干净防残留
      heliPool.forEach((m) => { m.visible = false; });
      for (let i = 0; i < heliAimPool.length; i++) heliAimPool[i].visible = false;
      turretPool.forEach((m) => { m.visible = false; });
      for (let i = 0; i < minePool.length; i++) minePool[i].visible = false;
    }

    // 草丛格位图：game 每帧传入同一个 grass 数组（关卡内不再变动），
    // 只在数组引用 / 长度变化时重建；原先每帧要为每块草拼 "x,y" 字符串再塞进 Set
    let grassMask = null;
    let grassSrc = null;
    let grassSrcLen = -1;
    function syncGrassMask(list) {
      if (!grassMask) grassMask = new Uint8Array(W * H);
      if (list === grassSrc && list.length === grassSrcLen) return;
      grassSrc = list;
      grassSrcLen = list.length;
      grassMask.fill(0);
      for (let i = 0; i < list.length; i++) {
        const g = list[i];
        if (g.x >= 0 && g.x < W && g.y >= 0 && g.y < H) grassMask[g.y * W + g.x] = 1;
      }
    }
    function inGrass(gx, gy) {
      return gx >= 0 && gx < W && gy >= 0 && gy < H && grassMask[gy * W + gx] === 1;
    }

    // 本帧没排队的模型：隐藏而不是销毁，但隐藏数有上限——
    // 全部销毁会让材质引用计数归零、着色器程序被删（Three 的 releaseProgram），下一关开局重新编译卡一下；
    // 只隐藏不销毁则模型 / 血条 DOM 随关数无限累积。折中：留少量隐藏模型保着色器热缓存，多余的释放
    const HIDDEN_TANK_CAP = 6;
    const HIDDEN_PU_CAP = 4;
    const hiddenTankKeys = [];
    const hiddenPuKeys = [];

    /** 释放模型自有材质（几何体可能与模板共享，由调用方决定是否释放） */
    function disposeMaterials(obj) {
      obj.traverse((o) => {
        if (!(o.isMesh || o.isSprite) || !o.material || o.material.userData.shared) return;
        if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
        else o.material.dispose();
      });
    }
    function disposeGeometries(obj) {
      obj.traverse((o) => { if (o.isMesh && o.geometry) o.geometry.dispose(); });
    }

    function sweepInactive() {
      tankPool.forEach((mesh, key) => {
        if (activeTankKeys.has(key)) return;
        mesh.visible = false;
        hud.hideBar(key);
        if (hiddenTankKeys.indexOf(key) < 0) hiddenTankKeys.push(key);
      });
      while (hiddenTankKeys.length > HIDDEN_TANK_CAP) {
        const key = hiddenTankKeys.shift();
        if (activeTankKeys.has(key)) continue; // 又被用上了，下次隐藏时再入队
        const mesh = tankPool.get(key);
        if (mesh) {
          entityRoot.remove(mesh);
          disposeMaterials(mesh); // 几何体与模板共享，不释放
          tankPool.delete(key);
          hud.removeBar(key);
        }
      }
      powerupPool.forEach((m, key) => {
        if (activePuKeys.has(key)) return;
        m.visible = false;
        if (hiddenPuKeys.indexOf(key) < 0) hiddenPuKeys.push(key);
      });
      while (hiddenPuKeys.length > HIDDEN_PU_CAP) {
        const key = hiddenPuKeys.shift();
        if (activePuKeys.has(key)) continue;
        const m = powerupPool.get(key);
        if (m) {
          entityRoot.remove(m);
          disposeMaterials(m);   // 图标贴图是缓存共享的，Material.dispose 不会释放贴图
          disposeGeometries(m);  // 环形底座几何是每个道具自有的
          powerupPool.delete(key);
        }
      }
    }

    function flushEntities() {
      syncGrassMask(pendingGrass);
      for (let i = 0; i < pendingTanks.length; i++) {
        const ent = pendingTanks[i].ent;
        const opt = pendingTanks[i].opt || {};
        const mesh = ensureTank(ent);
        const key = tankKey(ent);
        activeTankKeys.add(key);
        const size = ent.size || 1;
        // 玩家直升机形态：坦克模型只隐藏不销毁（保着色器热缓存），改用旋翼机模型
        if (opt.heli) {
          mesh.visible = false;
          const hm = ensureHeli(ent);
          const heliBlink = ((animT * 12) | 0) % 2 === 0;
          let vis = !opt.spawn || heliBlink;
          if (opt.heliT != null && opt.heliT < CFG.HELI_BLINK) vis = vis && heliBlink; // 到期前 2 秒闪烁提示
          hm.visible = vis;
          // 悬停 + 轻微上下浮动；机头朝向与坦克同一 yaw 约定（局部 −Z 前向）
          hm.position.set(ent.cx + size / 2, CFG.HELI_HOVER + Math.sin(animT * 5) * 0.05, ent.cy + size / 2);
          hm.rotation.y = Tanks3D.yawFromDir(ent.dir);
          const tilt = hm.userData.tilt;
          if (tilt) tilt.rotation.x += ((opt.moving ? -0.16 : 0) - tilt.rotation.x) * 0.15; // 前进时机头前倾
          if (hm.userData.rotor) hm.userData.rotor.rotation.y += 0.65;
          if (hm.userData.tailRotor) hm.userData.tailRotor.rotation.x += 1.1;
          // 贴地标记跟随所压格子的地形高度（砖 0.5 / 半砖 0.26 / 钢 0.64），否则飞越砖钢时标记会陷进方块里
          const marker = hm.userData.marker;
          if (marker) {
            const hgx = Math.floor(ent.cx + size / 2), hgy = Math.floor(ent.cy + size / 2);
            marker.position.y = groundTopAt(hgx, hgy) + 0.03 - CFG.HELI_HOVER;
          }
          collectHeliAim(ent); // 顺带收集贴地瞄准点列（视差下真实弹道线）
          hud.syncTankBar(key, hm, ent.maxHp > 0 ? ent.hp / ent.maxHp : 1, "player", CFG.HELI_HOVER + 0.72);
          continue;
        }
        const gx = Math.floor(ent.cx + size / 2);
        const gy = Math.floor(ent.cy + size / 2);
        // 草丛隐蔽：敌军（不含 Boss）藏进草里，受击时闪一下暴露位置；草叶跟着晃
        const inBush = inGrass(gx, gy);
        const hiddenBush = inBush && ent.kind !== "boss" && ent.isEnemy && ent.isEnemy() && !opt.flash;
        if (inBush && hiddenBush) rustleKeys.add(gy * W + gx);
        // 出生闪烁：约每 5 帧切换一次可见，对齐经典出场
        const blinkOn = ((animT * 12) | 0) % 2 === 0;
        mesh.visible = hiddenBush ? false : (!opt.spawn || blinkOn);
        // 格坐标左上角 → 世界中心（与 map 格 [cx,cx+size) 对齐）
        mesh.position.set(ent.cx + size / 2, 0, ent.cy + size / 2);
        mesh.rotation.y = Tanks3D.yawFromDir(ent.dir);
        if (ent.moving) mesh.position.y = Math.sin(ent.frame * 0.8) * 0.02;

        // 火力等级样式：车体缩放随 star 等级增长（L0 最小，L3 = 满级现状），炮塔识别环逐级变色
        if (opt.level != null && mesh.userData.baseScale != null) {
          const tbl = CFG.TANK_LEVEL_SCALES || [0.72, 0.82, 0.92, 1];
          const lv = Math.max(0, Math.min(tbl.length - 1, opt.level | 0));
          if (mesh.userData._lv !== lv) {
            mesh.userData._lv = lv;
            mesh.scale.setScalar(mesh.userData.baseScale * tbl[lv]);
          }
          const halo = mesh.userData.levelHalo;
          if (halo && mesh.userData._lvHalo !== lv) {
            mesh.userData._lvHalo = lv;
            const c = [null, 0x9be564, 0xffb347, 0xffd23f][lv]; // L0 保留本色，L1 绿 → L2 橙 → L3 金
            if (c) {
              halo.color.setHex(c);
              if (halo.emissive) {
                halo.emissive.setHex(c);
                halo.emissiveIntensity = 0.85 + lv * 0.2;
              }
            }
          }
        }

        // 道具携带者：车身在原色与红色之间闪，只在相位变化时改材质
        const carrierPhase = opt.carrier ? (blinkOn ? 1 : 0) : -1;
        if (mesh.userData._carrierPhase !== carrierPhase) {
          mesh.userData._carrierPhase = carrierPhase;
          const bodies = mesh.userData.bodyMats;
          if (bodies) {
            for (let b = 0; b < bodies.length; b++) {
              bodies[b].mat.color.setHex(carrierPhase === 1 ? 0xff2a2a : bodies[b].color);
            }
          }
        }

        const warn = mesh.userData.chargeWarn;
        if (warn) {
          warn.visible = !!opt.tele && mesh.visible;
          if (warn.visible && warn.material) {
            warn.material.opacity = 0.35 + 0.5 * Math.abs(Math.sin(animT * 14));
          }
        }

        const shield = mesh.userData.shieldMesh;
        if (shield) {
          shield.visible = !!opt.shield;
          if (opt.shield) shield.rotation.z += 0.04;
        }

        // 受击闪白：仅在状态变化时改材质，避免每帧 traverse
        const flashing = !!opt.flash;
        if (mesh.userData._flashing !== flashing) {
          mesh.userData._flashing = flashing;
          const list = mesh.userData.flashMats;
          if (list) {
            for (let i = 0; i < list.length; i++) {
              const o = list[i];
              if (!o.material || !o.material.emissive) continue;
              if (flashing) {
                o.material.emissive.setHex(0xffffff);
                o.material.emissiveIntensity = 0.9;
              } else if (o.userData.baseEmissive !== undefined) {
                o.material.emissive.setHex(o.userData.baseEmissive);
                o.material.emissiveIntensity = o.userData.baseEmissiveIntensity;
              }
            }
          }
        }

        if (opt.freeze) mesh.rotation.y += 0.02;

        let frac = 1;
        let style = "enemy";
        if (ent.isPlayer && ent.isPlayer()) {
          style = "player";
          frac = ent.maxHp > 0 ? ent.hp / ent.maxHp : 1;
        } else if (ent.kind === "boss") {
          style = "boss";
          frac = opt.hpFrac != null ? opt.hpFrac : (ent.maxHp > 0 ? ent.hp / ent.maxHp : 1);
        } else {
          frac = ent.maxHp > 0 ? ent.hp / ent.maxHp : 1;
        }
        if (hiddenBush) hud.hideBar(key);
        else if (ent.alive || (ent.dying && ent.dying > 0)) {
          hud.syncTankBar(key, mesh, frac, style);
        }
      }

      sweepInactive();

      const liveTurretKeys = new Set();
      for (let i = 0; i < pendingTurrets.length; i++) {
        const ent = pendingTurrets[i].ent;
        const opt = pendingTurrets[i].opt || {};
        const key = turretKey(ent);
        liveTurretKeys.add(key);
        let mesh = turretPool.get(key);
        if (!mesh) {
          mesh = Tanks3D.makeTurretMesh();
          entityRoot.add(mesh);
          turretPool.set(key, mesh);
        }
        const blinkOn = ((animT * 12) | 0) % 2 === 0;
        mesh.visible = !opt.spawn || blinkOn;
        mesh.position.set(ent.cx + 0.5, 0, ent.cy + 0.5);
        const head = mesh.userData.head;
        if (head) head.rotation.y = Tanks3D.yawFromDir(ent.dir);
        const flashing = !!opt.flash;
        if (mesh.userData._flashing !== flashing) {
          mesh.userData._flashing = flashing;
          const list = mesh.userData.flashMats || [];
          for (let f = 0; f < list.length; f++) {
            const o = list[f];
            if (!o.material || !o.material.emissive) continue;
            if (flashing) {
              o.material.emissive.setHex(0xffffff);
              o.material.emissiveIntensity = 0.9;
            } else if (o.userData.baseEmissive !== undefined) {
              o.material.emissive.setHex(o.userData.baseEmissive);
              o.material.emissiveIntensity = o.userData.baseEmissiveIntensity;
            }
          }
        }
        if (opt.freeze) mesh.rotation.y += 0.02;
        else mesh.rotation.y = 0;
        hud.syncTankBar(key, mesh, ent.maxHp > 0 ? ent.hp / ent.maxHp : 1, "enemy", 1.15);
      }
      turretPool.forEach((mesh, key) => {
        if (liveTurretKeys.has(key)) return;
        mesh.visible = false;
        hud.hideBar(key);
      });

      while (minePool.length < pendingMines.length) {
        const m = Tanks3D.makeMineMesh();
        entityRoot.add(m);
        minePool.push(m);
      }
      for (let i = 0; i < minePool.length; i++) {
        const mesh = minePool[i];
        if (i >= pendingMines.length) { mesh.visible = false; continue; }
        const mine = pendingMines[i];
        mesh.visible = ((animT * 10) | 0) % 2 === 0 || mine.life > 90;
        mesh.position.set(mine.cx + 0.5, 0, mine.cy + 0.5);
        const lamp = mesh.userData.lamp;
        if (lamp && lamp.material && lamp.material.emissive) {
          lamp.material.emissiveIntensity = 0.45 + 0.55 * Math.abs(Math.sin(animT * 8));
        }
      }

      placeHeliAim(); // 直升机瞄准点列（在坦克循环里收集完毕；无直升机时全部隐藏）

      while (bulletPool.length < pendingBullets.length) {
        const m = Tanks3D.makeBulletMesh(1);
        entityRoot.add(m);
        bulletPool.push(m);
      }
      for (let i = 0; i < bulletPool.length; i++) {
        const m = bulletPool[i];
        if (i >= pendingBullets.length) { m.visible = false; continue; }
        const b = pendingBullets[i];
        const wantPower = b.power >= 2 ? 2 : 1;
        if (m.userData.power !== wantPower) {
          entityRoot.remove(m);
          // 顶点缓冲要显式释放；材质与同款子弹共享着色器程序，留给 GC 即可，避免引用计数归零触发重编译
          disposeGeometries(m);
          const neu = Tanks3D.makeBulletMesh(wantPower);
          entityRoot.add(neu);
          bulletPool[i] = neu;
        }
        const bm = bulletPool[i];
        bm.visible = true;
        // 炮口高度；朝向与坦克同 yaw（局部 −Z 前进）。
        // 直升机弹也走地面弹道高度：命中 / 与敌弹对撞都按 2D 地面坐标，
        // 若画在悬停高度，斜角相机下会偏近一格，看起来擦过敌弹或坦克却抵消/打不中。
        const bh = wantPower >= 2 ? 0.62 : 0.58;
        bm.position.set(b.x, bh, b.y);
        const dir = (b.dir | 0) & 3;
        bm.rotation.y = Tanks3D.yawFromDir(dir);
      }

      for (let i = 0; i < pendingPowerups.length; i++) {
        const pu = pendingPowerups[i];
        const key = pu.kind + "@" + pu.cx + "," + pu.cy;
        activePuKeys.add(key);
        let m = powerupPool.get(key);
        if (!m || m.userData.iconVer !== 3) {
          if (m) entityRoot.remove(m);
          m = Tanks3D.makePowerupMesh(pu.kind);
          m.userData.iconVer = 3;
          entityRoot.add(m);
          powerupPool.set(key, m);
        }
        m.visible = true;
        const bob = Math.sin(animT * 3) * 0.1;
        m.position.set(pu.cx + 0.5, bob, pu.cy + 0.5);
        m.rotation.y += 0.05;
      }

      if (pendingEagle) {
        // 重开/下一关老鹰复活时，重建模型（阵亡时材质被换成焦黑并倾倒垂翅，无法还原）
        if (!pendingEagle.dead && eagleDead && eagleMesh) {
          entityRoot.remove(eagleMesh);
          eagleMesh.traverse((o) => {
            if (o.geometry) o.geometry.dispose();
            if (o.material) {
              if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
              else o.material.dispose();
            }
          });
          eagleMesh = null;
          eagleDead = false;
        }
        if (!eagleMesh) {
          eagleMesh = Tanks3D.makeEagleMesh();
          entityRoot.add(eagleMesh);
        }
        eagleMesh.visible = true;
        // 老鹰占 2×2 格，中心在 cx+1 / cy+1
        eagleMesh.position.set(pendingEagle.cx + 1, 0, pendingEagle.cy + 1);
        eagleMesh.rotation.y += 0.008;
        if (pendingEagle.dead && !eagleDead) {
          Tanks3D.markEagleDead(eagleMesh);
          eagleDead = true;
        }
      }
    }

    let shakeOff = { x: 0, y: 0 };
    let animT = 0; // flushEntities / endFrame 共用（闭包，create 返回后才调用）

    /**
     * 透视俯视下近端更宽。左右和远端墙留在画面内；
     * 下沿只保留近端钢墙，墙外的土可以出画，省出的高度用来把战场拉近。
     */
    function frameBattlefield(aspect) {
      const safeAspect = aspect > 0.2 && aspect < 5 ? aspect : 1;
      const cssH = wrap.clientHeight || 640;
      const edgeInset = 18 / (cssH * 0.5);
      const margin = Math.min(0.96, Math.max(0.82, 1 - edgeInset));
      // 钢墙贴底，只躲开圆角，不再为墙下的土留白
      const bottomLimit = Math.min(0.99, Math.max(margin, 1 - 12 / (cssH * 0.5)));
      const pad = 0.2;
      const wallZ = H - 0.5 + 0.47;
      const wallTop = 0.7;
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
            tmp.set(xs[xi], ys[yi], -pad).project(camera);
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
      const lookLo = H * 0.34;
      const lookHi = H * 0.74;
      const steps = 32;
      for (let i = 0; i <= steps; i++) {
        const lookZ = lookLo + (lookHi - lookLo) * (i / steps);
        let lo = 14;
        let hi = 110;
        let fit = null;
        for (let n = 0; n < 18; n++) {
          const dist = (lo + hi) * 0.5;
          const m = measure(dist, lookZ);
          const inside = m.maxAx <= margin && m.maxY <= margin && m.nearMin >= -bottomLimit;
          if (inside) { fit = dist; hi = dist; }
          else lo = dist;
        }
        if (fit == null) continue;
        const m = measure(fit, lookZ);
        // 钢墙尽量贴住下沿，贴住之后再选更近的机位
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
      const w = wrap.clientWidth || 640;
      const h = wrap.clientHeight || 640;
      renderer.setSize(w, h, false);
      frameBattlefield(w / h);
      hud.setSize(w, h);
    }

    resize();
    window.addEventListener("resize", resize);

    // 画布 CSS 默认透明（canvas.webgl-board），首帧真正渲染完才加 ready 淡入：
    // 场景构建 / 着色器编译期间先露出战场底色，避免先黑一下再突然出现场景
    let shown = false;
    function markShown() {
      if (shown) return;
      shown = true;
      if (canvas.classList && canvas.classList.add) canvas.classList.add("ready");
    }

    // 遮罩态隔帧渲染：game 在全屏遮罩盖住战场时传 lowRate=true，3D 场景与 DOM 血条每两帧才刷新一次
    // （模糊后看不出 30fps，省一半着色器渲染与 backdrop-filter 重模糊）；实体同步照常每帧跑
    let frameLowRate = false;
    const NO_SHAKE = { x: 0, y: 0 };

    const RenderAPI = {
      T: 1,
      get ctx() { return null; },
      init() { resize(); },
      clear() {},
      beginFrame(off, lowRate) {
        shakeOff = off || NO_SHAKE;
        frameLowRate = !!lowRate;
        beginEntityPass();
      },
      endFrame() {
        flushEntities();
        applyGrassRustle();
        animT += 0.02;
        // 整片水面共用一张无缝贴图，匀速滚动不会逐格跳动
        if (waterList.length) {
          waterTex.offset.x = (animT * 0.012) % 1;
          waterTex.offset.y = (animT * 0.007) % 1;
        }
        if (frameLowRate && shown) return; // 首帧必须渲，画布要靠它淡入
        camera.position.set(
          camHome.x + shakeOff.x * 8,
          camHome.y,
          camHome.z + shakeOff.y * 8
        );
        camera.lookAt(lookHome.x + shakeOff.x * 2, lookHome.y, lookHome.z + shakeOff.y * 2);
        renderer.render(scene, camera);
        hud.render(camera, FX.getTexts(), respawnHints);
        markShown();
      },
      buildTerrain,
      updateTile,
      drawTerrain() {},
      drawTile() {},
      drawTankEntity(ent, opt) { queueTank(ent, opt || {}); },
      drawTurret(ent, opt) { pendingTurrets.push({ ent, opt: opt || {} }); },
      drawMine(ent) { pendingMines.push(ent); },
      drawTank(kind, dir, frame, cx, cy, opt) {
        queueTank({
          kind, dir, frame, cx, cy,
          size: kind === "boss" ? 2 : 1,
          alive: true,
          hp: opt && opt.hpFrac !== undefined ? opt.hpFrac : 1,
          maxHp: 1,
          bossKind: (opt && opt.kind) || 0,
          moving: false,
          isPlayer: function () { return kind === "p1" || kind === "p2"; },
          _meshId: kind + ":" + Math.round(cx * 10) + ":" + Math.round(cy * 10),
        }, opt || {});
      },
      drawBullet(b) { pendingBullets.push(b); },
      drawGrass(g) { pendingGrass = g || NO_ENTITIES; },
      drawEagle(cx, cy, dead) { pendingEagle = { cx, cy, dead }; },
      drawPowerup(kind, cx, cy) { pendingPowerups.push({ kind, cx, cy }); },
      drawMenuBg(t, lowRate) {
        beginEntityPass();
        sweepInactive(); // 回菜单：上一局的坦克 / 道具收进隐藏缓存，超出上限的释放
        if (lowRate && shown) return;
        const tm = Date.now() * 0.00012;
        camera.position.set(
          CENTER.x + Math.sin(tm) * 10,
          20 + Math.sin(tm * 0.7) * 1.5,
          CENTER.z + 16 + Math.cos(tm) * 5
        );
        camera.lookAt(CENTER.x, 0.5, CENTER.z);
        renderer.render(scene, camera);
        hud.render(camera, NO_ENTITIES, NO_ENTITIES);
        markShown();
      },
      setRespawnHints(list) { respawnHints = list || NO_ENTITIES; },
    };

    window.FX = FX;
    window.Render = RenderAPI;
    return { Render: RenderAPI, FX, resize, scene, camera, renderer };
  }

  return { create };
})();
