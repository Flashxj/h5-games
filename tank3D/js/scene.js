// Three.js 场景：丰富环境 + 地形 + 实体同步（经典脚本）
"use strict";

const Scene3D = (() => {
  const TILE = {
    EMPTY: 0, BRICK: 1, STEEL: 2, WATER: 3, GRASS: 4, ICE: 5, BRICK_HALF: 6,
  };

  /** 固定最高画质（不再提供档位切换） */
  function qualitySettings() {
    const dpr = (typeof window !== "undefined" && window.devicePixelRatio) || 1;
    return {
      pixelRatio: Math.min(dpr, 2), shadows: true, shadowMapSize: 2048, propCastShadow: true,
      grassCastShadow: true, lampLights: true, terrainCastShadow: true,
      particleMax: 700, detail: 2, antialias: true,
      hemi: 1.15, fill: 1.2, sun: 1.7, exposure: 1.5,
    };
  }

  function makeNoiseTexture(size, fn) {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const ctx = c.getContext("2d");
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        const v = fn(x, y, size);
        img.data[i] = v[0];
        img.data[i + 1] = v[1];
        img.data[i + 2] = v[2];
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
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
    // 泥土战场：暖灰雾，避免冷灰盖在黄土上发脏
    renderer.setClearColor(0x8a7a62, 1);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0xa09078, 0.0032);

    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 140);
    const camHome = new THREE.Vector3(W / 2, 26.5, H / 2 + 21);
    camera.position.copy(camHome);
    camera.lookAt(CENTER);
    camera.up.set(0, 1, 0);

    // ---- 天空穹顶 ----
    const skyGeo = new THREE.SphereGeometry(90, 24, 12);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0xb8c0c6) },
        midColor: { value: new THREE.Color(0x9a9080) },
        bottomColor: { value: new THREE.Color(0x7a6a52) },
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
    const hemi = new THREE.HemisphereLight(0xe8e4d8, 0x6a5038, qs.hemi);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffffff, qs.sun);
    sun.position.set(16, 28, 8);
    sun.castShadow = qs.shadows;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.04;
    sun.shadow.radius = 2;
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
    const fill = new THREE.PointLight(0xe8e0d0, qs.fill, 50, 2);
    fill.position.set(W / 2, 8, H / 2 + 6);
    scene.add(fill);
    const lampGlows = [];

    // ---- 程序化贴图：泥土噪点（干土 + 碎石感）----
    const dirtTex = makeNoiseTexture(128, (x, y, s) => {
      const n = ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1 + 1) % 1;
      const n2 = ((Math.sin(x * 3.1 + y * 5.7) * 12345.67) % 1 + 1) % 1;
      const base = 0.72 + n * 0.28;
      const pebble = n2 > 0.92 ? 1.15 : n2 < 0.08 ? 0.82 : 1;
      const r = Math.min(255, (118 + n * 36) * base * pebble);
      const g = Math.min(255, (86 + n * 28) * base * pebble);
      const b = Math.min(255, (52 + n * 18) * base * pebble);
      return [r, g, b];
    });
    dirtTex.repeat.set(16, 16);

    /** 画布贴图：把复杂造型烤进纹理，地形每格只需 1～2 个 Mesh */
    function makeDrawTexture(size, draw) {
      const c = document.createElement("canvas");
      c.width = c.height = size;
      const ctx = c.getContext("2d");
      draw(ctx, size);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
      tex.needsUpdate = true;
      return tex;
    }

    function rndHash(n) {
      const x = Math.sin(n * 127.1) * 43758.5453;
      return x - Math.floor(x);
    }

    const brickTex = makeDrawTexture(128, (ctx, s) => {
      ctx.fillStyle = "#6a5a4c";
      ctx.fillRect(0, 0, s, s);
      const cols = 4, rows = 4;
      const bw = s / cols, bh = s / rows;
      for (let row = 0; row < rows; row++) {
        const off = (row % 2) * (bw * 0.5);
        for (let col = -1; col <= cols; col++) {
          const n = rndHash(row * 17 + col * 9);
          const r = 150 + n * 40, g = 78 + n * 22, b = 48 + n * 12;
          ctx.fillStyle = `rgb(${r|0},${g|0},${b|0})`;
          const x = col * bw + off + 1;
          const y = row * bh + 1;
          ctx.fillRect(x, y, bw - 2, bh - 2);
          ctx.fillStyle = "rgba(255,220,180,0.12)";
          ctx.fillRect(x, y, bw - 2, 2);
          ctx.fillStyle = "rgba(0,0,0,0.18)";
          ctx.fillRect(x, y + bh - 4, bw - 2, 2);
        }
      }
    });

    const brickHalfTex = makeDrawTexture(128, (ctx, s) => {
      ctx.fillStyle = "#5a4a3c";
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 18; i++) {
        const n = rndHash(i * 3.7);
        const x = n * s, y = rndHash(i * 8.1) * s;
        const w = 18 + rndHash(i) * 28, h = 10 + rndHash(i + 2) * 16;
        ctx.fillStyle = `rgb(${140 + n * 40|0},${70 + n * 20|0},${45|0})`;
        ctx.fillRect(x, y, w, h);
      }
      ctx.fillStyle = "rgba(40,28,20,0.35)";
      ctx.beginPath();
      ctx.moveTo(s * 0.55, 0);
      ctx.lineTo(s, 0);
      ctx.lineTo(s, s * 0.45);
      ctx.closePath();
      ctx.fill();
    });

    const steelTex = makeDrawTexture(128, (ctx, s) => {
      const grd = ctx.createLinearGradient(0, 0, s, s);
      grd.addColorStop(0, "#c8d0dc");
      grd.addColorStop(0.5, "#9aa6b4");
      grd.addColorStop(1, "#7a8694");
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, s, s);
      // 2×2 面板缝
      ctx.strokeStyle = "#5a6470";
      ctx.lineWidth = 3;
      ctx.strokeRect(4, 4, s / 2 - 6, s / 2 - 6);
      ctx.strokeRect(s / 2 + 2, 4, s / 2 - 6, s / 2 - 6);
      ctx.strokeRect(4, s / 2 + 2, s / 2 - 6, s / 2 - 6);
      ctx.strokeRect(s / 2 + 2, s / 2 + 2, s / 2 - 6, s / 2 - 6);
      ctx.strokeStyle = "#3a4250";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(s / 2, 2); ctx.lineTo(s / 2, s - 2);
      ctx.moveTo(2, s / 2); ctx.lineTo(s - 2, s / 2);
      ctx.stroke();
      // 铆钉
      const rivets = [[16, 16], [s / 2 - 16, 16], [s / 2 + 16, 16], [s - 16, 16],
        [16, s / 2 - 16], [s - 16, s / 2 - 16], [16, s / 2 + 16], [s - 16, s / 2 + 16],
        [16, s - 16], [s / 2 - 16, s - 16], [s / 2 + 16, s - 16], [s - 16, s - 16]];
      for (const [x, y] of rivets) {
        ctx.fillStyle = "#2a3038";
        ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#8a949e";
        ctx.beginPath(); ctx.arc(x - 1, y - 1, 2, 0, Math.PI * 2); ctx.fill();
      }
    });

    const waterTex = makeDrawTexture(128, (ctx, s) => {
      const grd = ctx.createRadialGradient(s * 0.35, s * 0.3, 8, s * 0.5, s * 0.5, s * 0.7);
      grd.addColorStop(0, "#5a9ecc");
      grd.addColorStop(0.45, "#2a6aaa");
      grd.addColorStop(1, "#143a5c");
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = "rgba(200,230,255,0.35)";
      ctx.lineWidth = 2;
      for (let i = 0; i < 5; i++) {
        const y = 20 + i * 22 + Math.sin(i) * 4;
        ctx.beginPath();
        ctx.moveTo(0, y);
        for (let x = 0; x <= s; x += 8) {
          ctx.lineTo(x, y + Math.sin(x * 0.08 + i) * 5);
        }
        ctx.stroke();
      }
      ctx.fillStyle = "rgba(220,240,255,0.2)";
      ctx.fillRect(8, 8, s - 16, 6);
    });

    const grassTex = makeDrawTexture(128, (ctx, s) => {
      ctx.clearRect(0, 0, s, s);
      ctx.fillStyle = "#3a3428";
      ctx.fillRect(0, 0, s, s);
      ctx.fillStyle = "#2d5a32";
      ctx.fillRect(8, 8, s - 16, s - 16);
      for (let i = 0; i < 70; i++) {
        const n = rndHash(i * 1.7);
        const x = n * s;
        const y = rndHash(i * 4.3) * s;
        const h = 10 + rndHash(i + 5) * 22;
        ctx.strokeStyle = i % 3 ? "#3a8a45" : "#2d6e36";
        ctx.lineWidth = 1.5 + rndHash(i + 1);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + (rndHash(i + 2) - 0.5) * 10, y - h * 0.5, x + (rndHash(i + 3) - 0.5) * 6, y - h);
        ctx.stroke();
      }
      for (let i = 0; i < 8; i++) {
        const n = rndHash(i * 11);
        ctx.fillStyle = i % 2 ? "#4a9a50" : "#2a6e34";
        ctx.beginPath();
        ctx.ellipse(20 + n * (s - 40), 20 + rndHash(i * 7) * (s - 40), 14 + n * 10, 10 + n * 8, n * 3, 0, Math.PI * 2);
        ctx.fill();
      }
    });
    grassTex.premultiplyAlpha = false;

    const iceTex = makeDrawTexture(128, (ctx, s) => {
      const grd = ctx.createLinearGradient(0, 0, s, s);
      grd.addColorStop(0, "#e8f4fc");
      grd.addColorStop(0.5, "#b8d4e8");
      grd.addColorStop(1, "#8ab0c8");
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = "rgba(80,110,140,0.55)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(10, 40); ctx.lineTo(70, 55); ctx.lineTo(110, 30);
      ctx.moveTo(30, 90); ctx.lineTo(80, 70); ctx.lineTo(120, 100);
      ctx.moveTo(20, 20); ctx.lineTo(50, 80);
      ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      ctx.fillRect(12, 12, 40, 14);
      ctx.fillRect(70, 80, 35, 12);
    });

    // ---- 地面：写实泥土战场 ----
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(W + 8, H + 8),
      new THREE.MeshStandardMaterial({
        map: dirtTex,
        color: 0xc4a574,
        metalness: 0.04,
        roughness: 0.97,
      })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(W / 2, 0, H / 2);
    ground.receiveShadow = true;
    scene.add(ground);

    // 战场内圈：略深的碾压黄土，与外围区分
    const pad = new THREE.Mesh(
      new THREE.PlaneGeometry(W + 0.2, H + 0.2),
      new THREE.MeshStandardMaterial({
        map: dirtTex,
        color: 0x8b6a42,
        metalness: 0.03,
        roughness: 0.98,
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

    // ---- 外围装饰：沙袋 / 油桶 / 灯柱 ----
    const props = new THREE.Group();
    scene.add(props);
    const crateMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2a, metalness: 0.2, roughness: 0.8 });
    const barrelMat = new THREE.MeshStandardMaterial({ color: 0x3d5a3a, metalness: 0.55, roughness: 0.4 });
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x5a5e66, metalness: 0.15, roughness: 0.9 });

    function placeCrate(x, z, s) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), crateMat);
      m.position.set(x, s / 2, z);
      m.rotation.y = Math.random() * 0.5;
      m.userData.propShadow = true;
      m.castShadow = qs.propCastShadow;
      m.receiveShadow = true;
      props.add(m);
    }
    function placeBarrel(x, z) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.3, 0.7, 10), barrelMat);
      m.position.set(x, 0.35, z);
      m.userData.propShadow = true;
      m.castShadow = qs.propCastShadow;
      props.add(m);
    }
    function placeLamp(x, z) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 2.4, 6), concreteMat);
      pole.position.set(x, 1.2, z);
      const head = new THREE.Mesh(
        new THREE.BoxGeometry(0.35, 0.12, 0.35),
        new THREE.MeshStandardMaterial({ color: 0xffd090, emissive: 0xffaa55, emissiveIntensity: 0.6 })
      );
      head.position.set(x, 2.45, z);
      const glow = new THREE.PointLight(0xffc070, 0.55, 8, 2);
      glow.position.set(x, 2.3, z);
      glow.visible = qs.lampLights;
      lampGlows.push(glow);
      props.add(pole, head, glow);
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
    const sandMat = new THREE.MeshStandardMaterial({ color: 0x8a7a55, roughness: 0.92, metalness: 0.05 });
    function placeSandbag(x, z, rot) {
      const bag = new THREE.Mesh(new THREE.CapsuleGeometry
        ? new THREE.CapsuleGeometry(0.14, 0.35, 4, 8)
        : new THREE.BoxGeometry(0.55, 0.22, 0.28), sandMat);
      bag.position.set(x, 0.14, z);
      bag.rotation.y = rot || 0;
      bag.userData.propShadow = true;
      bag.castShadow = qs.propCastShadow;
      props.add(bag);
    }
    for (let i = 0; i < 6; i++) {
      placeSandbag(-1.2, 3 + i * 3.2, 0.2);
      placeSandbag(W + 1.2, 4 + i * 3.2, -0.15);
      placeSandbag(3 + i * 3.5, -1.3, Math.PI / 2);
      placeSandbag(2 + i * 3.5, H + 1.3, Math.PI / 2);
    }

    // 废墟钢板 / 路障
    const scrapMat = new THREE.MeshStandardMaterial({ color: 0x4a5058, metalness: 0.7, roughness: 0.45 });
    for (const [x, z, ry] of [[-2.5, H / 3, 0.4], [W + 2.5, (H * 2) / 3, -0.3], [W / 3, -2.6, 0.8]]) {
      const scrap = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.08, 0.7), scrapMat);
      scrap.position.set(x, 0.2, z);
      scrap.rotation.set(0.3, ry, 0.15);
      scrap.userData.propShadow = true;
      scrap.castShadow = qs.propCastShadow;
      props.add(scrap);
    }

    // 外墙矮墙
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x6e6e6e, metalness: 0.25, roughness: 0.7 });
    function rimWall(x, z, sx, sz) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sx, 0.55, sz), wallMat);
      m.position.set(x, 0.28, z);
      m.castShadow = true;
      m.receiveShadow = true;
      props.add(m);
    }
    rimWall(W / 2, -1.8, W + 2, 0.4);
    rimWall(W / 2, H + 1.8, W + 2, 0.4);
    rimWall(-1.8, H / 2, 0.4, H + 2);
    rimWall(W + 1.8, H / 2, 0.4, H + 2);

    // ---- 地形：贴图方块（每格 1～2 Mesh，细节烤进纹理）----
    const terrainRoot = new THREE.Group();
    scene.add(terrainRoot);
    const tileMeshes = Array.from({ length: H }, () => Array(W).fill(null));
    const waterList = []; // { x, y, surf }

    function markShared(geo) {
      geo.userData.shared = true;
      return geo;
    }
    const GEO = {
      brick: markShared(new THREE.BoxGeometry(0.94, 0.5, 0.94)),
      brickHalf: markShared(new THREE.BoxGeometry(0.94, 0.26, 0.94)),
      steel: markShared(new THREE.BoxGeometry(0.94, 0.64, 0.94)),
      flat: markShared(new THREE.BoxGeometry(0.96, 0.08, 0.96)),
      grassBase: markShared(new THREE.BoxGeometry(0.92, 0.05, 0.92)),
      grassTop: markShared(new THREE.PlaneGeometry(0.92, 0.92)),
      waterSurf: markShared(new THREE.PlaneGeometry(0.9, 0.9)),
    };

    const tileMats = {
      brick: new THREE.MeshStandardMaterial({
        map: brickTex, color: 0xffffff, roughness: 0.86, metalness: 0.06,
      }),
      brickHalf: new THREE.MeshStandardMaterial({
        map: brickHalfTex, color: 0xffffff, roughness: 0.9, metalness: 0.04,
      }),
      steel: new THREE.MeshStandardMaterial({
        map: steelTex, color: 0xffffff, roughness: 0.34, metalness: 0.86,
      }),
      water: new THREE.MeshStandardMaterial({
        map: waterTex, color: 0xffffff, roughness: 0.12, metalness: 0.45,
        transparent: true, opacity: 0.88,
      }),
      waterDeep: new THREE.MeshStandardMaterial({
        color: 0x143a5c, roughness: 0.5, metalness: 0.2,
      }),
      grassBase: new THREE.MeshStandardMaterial({
        color: 0x3a3428, roughness: 0.95, metalness: 0.04,
      }),
      grassTop: new THREE.MeshStandardMaterial({
        map: grassTex, color: 0xffffff, roughness: 0.85, metalness: 0.03,
        transparent: true, alphaTest: 0.15, depthWrite: true,
      }),
      ice: new THREE.MeshStandardMaterial({
        map: iceTex, color: 0xffffff, roughness: 0.18, metalness: 0.35,
        transparent: true, opacity: 0.9,
      }),
    };

    function disposeTileObj(obj) {
      obj.traverse((o) => {
        if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
      });
    }

    function makeSolidTile(geo, mat, height) {
      const m = new THREE.Mesh(geo, mat);
      m.position.y = height / 2;
      m.castShadow = !!qs.terrainCastShadow;
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      return m;
    }

    function makeBrickTile(half) {
      const g = new THREE.Group();
      const body = makeSolidTile(
        half ? GEO.brickHalf : GEO.brick,
        half ? tileMats.brickHalf : tileMats.brick,
        half ? 0.26 : 0.5
      );
      g.add(body);
      g.userData.baseY = 0;
      g.matrixAutoUpdate = false;
      return g;
    }

    function makeSteelTile() {
      const g = new THREE.Group();
      g.add(makeSolidTile(GEO.steel, tileMats.steel, 0.64));
      g.userData.baseY = 0;
      g.matrixAutoUpdate = false;
      return g;
    }

    function makeWaterTile() {
      const g = new THREE.Group();
      const deep = new THREE.Mesh(GEO.flat, tileMats.waterDeep);
      deep.position.y = 0.04;
      deep.receiveShadow = true;
      deep.matrixAutoUpdate = false;
      deep.updateMatrix();
      g.add(deep);
      const surf = new THREE.Mesh(GEO.waterSurf, tileMats.water);
      surf.rotation.x = -Math.PI / 2;
      surf.position.y = 0.09;
      surf.name = "waterSurface";
      g.add(surf);
      g.userData.baseY = 0;
      g.matrixAutoUpdate = false;
      return g;
    }

    function makeGrassTile() {
      const g = new THREE.Group();
      const base = new THREE.Mesh(GEO.grassBase, tileMats.grassBase);
      base.position.y = 0.025;
      base.receiveShadow = true;
      base.matrixAutoUpdate = false;
      base.updateMatrix();
      g.add(base);
      const top = new THREE.Mesh(GEO.grassTop, tileMats.grassTop);
      top.rotation.x = -Math.PI / 2;
      top.position.y = 0.08;
      top.receiveShadow = true;
      top.matrixAutoUpdate = false;
      top.updateMatrix();
      g.add(top);
      g.userData.baseY = 0;
      g.matrixAutoUpdate = false;
      return g;
    }

    function makeIceTile() {
      const g = new THREE.Group();
      g.add(makeSolidTile(GEO.flat, tileMats.ice, 0.08));
      g.userData.baseY = 0;
      g.matrixAutoUpdate = false;
      return g;
    }

    function buildTileMesh(t) {
      if (t === TILE.BRICK) return makeBrickTile(false);
      if (t === TILE.BRICK_HALF) return makeBrickTile(true);
      if (t === TILE.STEEL) return makeSteelTile();
      if (t === TILE.WATER) return makeWaterTile();
      if (t === TILE.GRASS) return makeGrassTile();
      if (t === TILE.ICE) return makeIceTile();
      return null;
    }

    function removeWaterEntry(x, y) {
      for (let i = waterList.length - 1; i >= 0; i--) {
        if (waterList[i].x === x && waterList[i].y === y) waterList.splice(i, 1);
      }
    }

    function setTile(x, y, t) {
      const old = tileMeshes[y][x];
      if (old) {
        if (old.userData.tile === TILE.WATER) removeWaterEntry(x, y);
        terrainRoot.remove(old);
        disposeTileObj(old);
        tileMeshes[y][x] = null;
      }
      const mesh = buildTileMesh(t);
      if (!mesh) return;
      mesh.position.set(x + 0.5, 0, y + 0.5);
      mesh.updateMatrix();
      mesh.userData.tile = t;
      mesh.userData.tx = x;
      mesh.userData.ty = y;
      terrainRoot.add(mesh);
      tileMeshes[y][x] = mesh;
      if (t === TILE.WATER) {
        waterList.push({ x, y, surf: mesh.getObjectByName("waterSurface") });
      }
    }

    function buildTerrain(map) {
      // 整图重建：先清空再铺，避免逐格 dispose 抖动
      waterList.length = 0;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const old = tileMeshes[y][x];
          if (old) {
            terrainRoot.remove(old);
            disposeTileObj(old);
            tileMeshes[y][x] = null;
          }
        }
      }
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++)
          setTile(x, y, map[y][x]);
    }

    function updateTile(x, y, t) {
      if (y < 0 || x < 0 || y >= H || x >= W) return;
      setTile(x, y, t);
    }

    // ---- 实体 ----
    const tankPool = new Map();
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
        if (mesh) entityRoot.remove(mesh);
        mesh = Tanks3D.makeTankMesh(kind, t.bossKind || 0);
        mesh.userData.bossKind = t.bossKind || 0;
        entityRoot.add(mesh);
        tankPool.set(key, mesh);
      }
      return mesh;
    }

    const activeTankKeys = new Set();
    const activePuKeys = new Set();

    let pendingTanks = [];
    let pendingBullets = [];
    let pendingPowerups = [];
    let pendingEagle = null;
    let pendingGrass = [];
    let respawnHints = [];

    function queueTank(ent, opt) { pendingTanks.push({ ent, opt }); }

    function beginEntityPass() {
      pendingTanks = [];
      pendingBullets = [];
      pendingPowerups = [];
      pendingEagle = null;
      pendingGrass = [];
      respawnHints = [];
      activeTankKeys.clear();
      activePuKeys.clear();
    }

    function flushEntities() {
      for (let i = 0; i < pendingTanks.length; i++) {
        const ent = pendingTanks[i].ent;
        const opt = pendingTanks[i].opt || {};
        const mesh = ensureTank(ent);
        const key = tankKey(ent);
        activeTankKeys.add(key);
        const size = ent.size || 1;
        // 出生闪烁：约每 5 帧切换一次可见，对齐经典出场
        const blinkOn = ((animT * 12) | 0) % 2 === 0;
        mesh.visible = !opt.spawn || blinkOn;
        // 格坐标左上角 → 世界中心（与 map 格 [cx,cx+size) 对齐）
        mesh.position.set(ent.cx + size / 2, 0, ent.cy + size / 2);
        mesh.rotation.y = Tanks3D.yawFromDir(ent.dir);
        if (ent.moving) mesh.position.y = Math.sin(ent.frame * 0.8) * 0.02;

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
        if (ent.alive || (ent.dying && ent.dying > 0)) {
          hud.syncTankBar(key, mesh, frac, style);
        }
      }

      tankPool.forEach((mesh, key) => {
        if (!activeTankKeys.has(key)) {
          mesh.visible = false;
          hud.hideBar(key);
        }
      });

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
          const neu = Tanks3D.makeBulletMesh(wantPower);
          entityRoot.add(neu);
          bulletPool[i] = neu;
        }
        const bm = bulletPool[i];
        bm.visible = true;
        // 炮口高度；朝向与坦克同 yaw（局部 −Z 前进）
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
      powerupPool.forEach((m, key) => {
        if (!activePuKeys.has(key)) m.visible = false;
      });

      if (pendingEagle) {
        // 重开/下一关老鹰复活时，重建模型（死亡时材质被直接换成灰色，无法还原）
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

    function resize() {
      const w = wrap.clientWidth || 640;
      const h = wrap.clientHeight || 640;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      hud.setSize(w, h);
    }

    resize();
    window.addEventListener("resize", resize);

    const RenderAPI = {
      T: 1,
      get ctx() { return null; },
      init() { resize(); },
      clear() {},
      beginFrame(off) {
        shakeOff = off || { x: 0, y: 0 };
        beginEntityPass();
      },
      endFrame() {
        flushEntities();
        animT += 0.02;
        // 水面贴图保持静止，避免逐格起伏/UV 滚动造成跳动感
        camera.position.set(
          camHome.x + shakeOff.x * 8,
          camHome.y,
          camHome.z + shakeOff.y * 8
        );
        camera.lookAt(CENTER.x + shakeOff.x * 2, 0, CENTER.z + shakeOff.y * 2);
        renderer.render(scene, camera);
        hud.render(camera, FX.getTexts(), respawnHints);
      },
      buildTerrain,
      updateTile,
      drawTerrain() {},
      drawTile() {},
      drawTankEntity(ent, opt) { queueTank(ent, opt || {}); },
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
      drawGrass(g) { pendingGrass = g || []; },
      drawEagle(cx, cy, dead) { pendingEagle = { cx, cy, dead }; },
      drawPowerup(kind, cx, cy) { pendingPowerups.push({ kind, cx, cy }); },
      drawMenuBg() {
        beginEntityPass();
        const t = Date.now() * 0.00012;
        camera.position.set(
          CENTER.x + Math.sin(t) * 10,
          20 + Math.sin(t * 0.7) * 1.5,
          CENTER.z + 16 + Math.cos(t) * 5
        );
        camera.lookAt(CENTER.x, 0.5, CENTER.z);
        renderer.render(scene, camera);
        hud.render(camera, [], []);
      },
      setRespawnHints(list) { respawnHints = list || []; },
    };

    window.FX = FX;
    window.Render = RenderAPI;
    return { Render: RenderAPI, FX, resize, scene, camera, renderer };
  }

  return { create };
})();
