// 坦克大战 · 主逻辑（固定时间步 / Boss 战 / 连击 / 关卡选择）
"use strict";

const Game = (() => {
  // ---- 状态 ----
  let mode = 1;                 // 1单人 2双人
  let state = "menu";           // menu / stagesel / intro / play / paused / clear / over
  let stage = 0;
  let map = [];
  let grass = [];
  let players = [];
  let enemies = [];
  let boss = null;
  let powerups = [];
  let spawnQueue = [];
  let spawnTimer = 0;
  let frameNo = 0;
  let freezeTimer = 0;
  let respawnTimers = { 1: 0, 2: 0 };
  let eagle = { cx: 12, cy: 23, dead: false };
  let baseWalls = [];
  let baseSteelTimer = 0;
  let diff = stageDiff(0);
  let bossWarnTimer = 0;
  let bossDefeated = true;
  let bossKiller = 0;
  let menuIdx = 0;
  let stageSelIdx = 0;
  let combo = 0, comboTimer = 0;
  let killTally = {};
  let introTimer = 0;
  let firedBullet = false;
  let best = +(localStorage.getItem("tank_best") || 1);
  let muted = localStorage.getItem("tank_muted") === "1";
  let crtOn = localStorage.getItem("tank_crt") !== "0";
  let isTouch = false;
  let touchDir = -1, touchFire = false;
  let pauseIdx = 0;             // 暂停菜单选中项（手柄导航）
  let gpSeen = 0;               // 已见手柄数（连接提示去重）
  let gpToastTimer = 0;
  let runId = 0;                // 局次令牌：换关/回菜单时递增，作废跨局延时回调
  let flowDist = null;          // 敌军流场（到基地的 BFS 距离场）
  let flowTick = 0;

  // 难度选择（菜单 ←→ 切换，localStorage 持久化）
  const DIFF_KEYS = ["easy", "normal", "hard"];
  let diffKey = DIFF_KEYS.includes(localStorage.getItem("tank_diff"))
    ? localStorage.getItem("tank_diff") : "normal";
  const diffPreset = () => DIFFICULTY[diffKey] || DIFFICULTY.normal;
  const savedVol = parseFloat(localStorage.getItem("tank_vol"));
  let volume = isNaN(savedVol) ? 0.8 : Math.max(0, Math.min(1, savedVol));

  const $ = (id) => document.getElementById(id);
  const WEAPON_NAMES = ["标准", "速射", "双发", "穿甲"];
  const TYPE_NAMES = { 1: "轻型", 2: "快速", 3: "重炮", 4: "装甲" };
  const BOSS_KIND_NAMES = ["冲撞型", "召唤型", "弹幕型"];
  const BOSS_WARN_TEXT = [
    "⚠ 冲锋重坦逼近 ⚠", "⚠ 召唤要塞逼近 ⚠", "⚠ 弹幕君主逼近 ⚠",
  ];

  // 最近的存活玩家（AI 锁定目标用）
  function nearestPlayer(t) {
    let best = null, bd = Infinity;
    for (const p of players) {
      if (!p || !p.alive) continue;
      const dx = p.cx - t.cx, dy = p.cy - t.cy;
      const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  // ---- 敌军流场寻路 ----
  // 从基地区域 BFS 得到全场距离（砖可被击穿视为可通行，钢/水阻挡），
  // 敌人沿距离递减方向移动即可绕开钢墙、水域直达基地
  function computeFlow() {
    const W = CFG.COLS, H = CFG.ROWS;
    const dist = new Int16Array(W * H).fill(-1);
    const q = [];
    for (const [x, y] of [[eagle.cx, eagle.cy], [eagle.cx + 1, eagle.cy],
                          [eagle.cx, eagle.cy + 1], [eagle.cx + 1, eagle.cy + 1]]) {
      const i = y * W + x;
      if (x > 0 && y > 0 && x < W - 1 && y < H - 1 && dist[i] === -1) { dist[i] = 0; q.push(x, y); }
    }
    let head = 0;
    while (head < q.length) {
      const x = q[head++], y = q[head++];
      const d = dist[y * W + x] + 1;
      for (const dv of DIRS) {
        const nx = x + dv.x, ny = y + dv.y;
        if (nx < 1 || ny < 1 || nx >= W - 1 || ny >= H - 1) continue;
        const i = ny * W + nx;
        if (dist[i] !== -1) continue;
        const t = map[ny][nx];
        if (t === 2 || t === 3) continue; // 钢/水不可通行（砖可击穿）
        dist[i] = d;
        q.push(nx, ny);
      }
    }
    flowDist = dist;
  }

  // 取流场推荐方向（朝基地距离递减），无场或不可达时返回 -1
  function flowDir(cx, cy) {
    if (!flowDist) return -1;
    const W = CFG.COLS;
    const x = Math.max(1, Math.min(W - 2, Math.round(cx)));
    const y = Math.max(1, Math.min(CFG.ROWS - 2, Math.round(cy)));
    const cur = flowDist[y * W + x];
    let best = -1, bestD = (cur === -1 ? 9999 : cur);
    for (let dir = 0; dir < 4; dir++) {
      const nx = x + DIRS[dir].x, ny = y + DIRS[dir].y;
      if (nx < 1 || ny < 1 || nx >= W - 1 || ny >= CFG.ROWS - 1) continue;
      const d = flowDist[ny * W + nx];
      if (d !== -1 && d < bestD) { bestD = d; best = dir; }
    }
    return best;
  }

  // ---- 输入 ----
  const keys = {};
  const KEYMAP_P1 = { up: "KeyW", down: "KeyS", left: "KeyA", right: "KeyD", fire: "Space" };
  const KEYMAP_P2 = { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", fire: "Enter" };

  // 手柄槽位映射（键盘优先 P1，手柄加入不挤占键盘玩家）：
  // 双人模式：1 号手柄 → P2 · 2 号手柄 → P1（补位）
  // 单人模式：1 号手柄 → P1（独立手柄玩家可单人游玩）
  function padSlotOf(playerIdx) {
    if (mode === 2) return playerIdx === 0 ? 1 : 0;
    return 0;
  }

  // ---- 地图构建 ----
  function buildMap(stageIdx) {
    const raw = stageMap(stageIdx);
    const rows = CFG.ROWS, cols = CFG.COLS;
    map = [];
    grass = [];
    for (let y = 0; y < rows; y++) {
      const line = [];
      for (let x = 0; x < cols; x++) {
        if (x === 0 || y === 0 || x === cols - 1 || y === rows - 1) { line.push(2); continue; }
        const ch = raw[y - 1] ? +(raw[y - 1][x - 1] || 0) : 0;
        line.push(ch || 0);
        if (ch === 4) grass.push({ x, y });
      }
      map.push(line);
    }
    // 基地：老鹰 2x2 + 经典三面砖墙（各难度一致）
    eagle = { cx: 12, cy: 23, dead: false };
    const ex = eagle.cx, ey = eagle.cy;
    map[ey][ex] = 0; map[ey][ex + 1] = 0;
    map[ey + 1][ex] = 0; map[ey + 1][ex + 1] = 0;
    baseWalls = []; // [x, y, 原始地形]（wall 道具到期后按此还原）
    const setBase = (x, y, t) => { map[y][x] = t; baseWalls.push([x, y, t]); };
    for (let x = ex - 1; x <= ex + 2; x++) setBase(x, ey - 1, 1);
    for (let y = ey; y <= ey + 1; y++) { setBase(ex - 1, y, 1); setBase(ex + 2, y, 1); }

    // 基地外围纵深工事：打断敌军出生区→基地之间的净空直线走廊。
    // 多数关卡与无尽地图的中路两列（正对老鹰）可让子弹无阻挡直飞护墙，
    // 敌人站桩连射数发即破防 —— 以下按难度铺设阶梯工事（错列留缝，迫使掘进/绕行）：
    //   简单 = 全幅前幕（两翼钢柱）+ 二线砖幕：正面需掘 3 层
    //   标准 = 两翼侧幕 + 二线砖幕：正面掘 2 层、侧翼 3 层
    //   困难 = 仅中线减速砖：正面掘 2 层，侧翼全开阔
    // 仅填空地/草丛（草不挡弹，替换为工事），不覆盖关卡原有砖/钢/水结构
    const FIELD = diffKey === "easy"
      ? [[17, 10, 2], [17, 11, 1], [17, 12, 1], [17, 13, 1], [17, 14, 1], [17, 15, 2],
         [19, 11, 1], [19, 12, 1], [19, 13, 1], [19, 14, 1]]
      : diffKey === "normal"
      ? [[17, 10, 1], [17, 11, 1], [17, 14, 1], [17, 15, 1],
         [19, 11, 1], [19, 12, 1], [19, 13, 1], [19, 14, 1]]
      : [[19, 12, 1], [19, 13, 1]];
    for (const [y, x, t] of FIELD) {
      const cur = map[y][x];
      if (cur === 0 || cur === 4) {
        setBase(x, y, t);
        if (cur === 4) { // 从草丛覆盖层移除，避免草盖在工事上
          const i = grass.findIndex(g => g.x === x && g.y === y);
          if (i >= 0) grass.splice(i, 1);
        }
      }
    }
    // 出生点清理
    clearZone(8, 24); clearZone(16, 24);
    clearZone(8, 1); clearZone(16, 1); clearZone(12, 1);

    computeFlow();
    flowTick = 30;
    Render.buildTerrain(map);
  }

  function clearZone(cx, cy) {
    for (let y = cy - 1; y <= cy + 1; y++)
      for (let x = cx - 1; x <= cx + 1; x++)
        if (map[y] && map[y][x] !== undefined && map[y][x] !== 2) map[y][x] = 0;
  }

  // ---- 关卡流程 ----
  function startGame(m) {
    mode = m;
    players = [];
    AudioSys.unlock();
    startStage(0, "new");
  }

  function startStage(n, kind) {
    runId++;
    if (kind === "new") players = [];
    if (kind === "retry") {
      for (const p of players) if (p) { p.lives = diffPreset().lives; p.level = 0; }
    }
    stage = n;
    // 关卡难度曲线 × 难度预设修正
    const base = stageDiff(n), dp = diffPreset();
    diff = {
      speed: base.speed * dp.speed,
      fire: base.fire * dp.fire,
      bullet: base.bullet * dp.bullet,
      think: base.think,
      spawn: base.spawn * dp.spawn,
    };
    buildMap(n);
    enemies = [];
    boss = null;
    bossDefeated = !isBossStage(n);
    bossKiller = 0;
    powerups = [];
    FX.reset();
    spawnQueue = stageEnemies(n);
    spawnTimer = 30;
    killTally = {
      1: { 1: 0, 2: 0, 3: 0, 4: 0, boss: 0 },
      2: { 1: 0, 2: 0, 3: 0, 4: 0, boss: 0 },
    };
    combo = 0; comboTimer = 0;
    freezeTimer = 0;
    baseSteelTimer = 0;
    respawnTimers = { 1: 0, 2: 0 };
    firedBullet = false;
    for (let i = 1; i <= mode; i++) spawnPlayer(i);

    state = "intro";
    if (introTimer) clearTimeout(introTimer);
    $("boss-warn").classList.add("hidden");
    const meta = stageMeta(n);
    $("intro-num").textContent = n + 1;
    $("intro-name").textContent = meta.name;
    $("intro-sub").textContent = meta.sub + (meta.boss ? " · BOSS 关" : "");
    hideAllExcept("ov-intro");
    introTimer = setTimeout(() => {
      introTimer = 0;
      if (state === "intro") { state = "play"; hideAllExcept(null); syncHud(); }
    }, 1500);
    AudioSys.startBgm("battle");
    syncHud();
  }

  function spawnPlayer(idx) {
    const cx = idx === 1 ? 8 : 16;
    if (!players[idx - 1]) {
      players[idx - 1] = new Tank(idx === 1 ? "p1" : "p2", cx, 24, 0);
      players[idx - 1].lives = diffPreset().lives;
      players[idx - 1].score = 0;
    } else {
      const p = players[idx - 1];
      Object.assign(p, { cx, cy: 24, dir: 0, alive: true, spawnFx: 30, cooldown: 0 });
      p.bullets = [];
    }
    players[idx - 1].shield = CFG.SHIELD_TIME;
  }

  function hideAllExcept(id) {
    for (const ov of ["ov-menu", "ov-stages", "ov-intro", "ov-pause", "ov-clear", "ov-over"])
      $(ov).classList.toggle("hidden", ov !== id);
  }

  // ---- 敌人生成 ----
  function makeEnemy(type, lane, powerup) {
    const e = new Tank("e" + type, lane, 1, 2);
    e.type = type;
    e.powerup = !!powerup;
    if (type === 2) e.speed = CFG.ENEMY_FAST * diff.speed;
    else if (type === 4) e.speed = CFG.ENEMY_FAST * 0.9 * diff.speed;
    else e.speed = CFG.ENEMY_SLOW * (type === 3 ? 1.15 : 1) * diff.speed;
    e.hp = type === 3 ? 3 : type === 4 ? 4 : 1;
    enemies.push(e);
    AudioSys.spawn();
    return e;
  }

  function spawnEnemy() {
    if (spawnQueue.length === 0) return;
    if (enemies.filter(e => e.spawnFx > 0).length >= 2) return;
    const lanes = [8, 12, 16];
    const lane = lanes[(Math.random() * 3) | 0];
    if (tanksAt(lane, 1).length > 0) return;
    const info = spawnQueue.shift();
    makeEnemy(info.type, lane, info.powerup);
  }

  function spawnBoss() {
    const hp = bossHp(stage);
    const kind = bossKindOf(stage);
    const e = new Tank("boss", 12, 1, 2);
    e.size = 2;
    e.hp = hp; e.maxHp = hp;
    e.bossKind = kind;
    e.speed = [0.013, 0.010, 0.012][kind] * diff.speed;
    e.spawnFx = 60;
    e.bossFireTimer = [150, 210, 180][kind];
    e.bossSpreadTimer = 340;
    // 冲撞型：蓄力冲锋状态机（0 待机 / 1 预警 / 2 冲刺）
    e.bossChargeTimer = 340;
    e.chargeState = 0; e.chargeT = 0; e.chargeDir = 2;
    // 召唤型：增援计时
    e.bossSummonTimer = 260;
    // 弹幕型：旋转弹幕
    e.bossRingTimer = 200; e.spiralT = 0; e.spiralDir = 0;
    enemies.push(e);
    boss = e;
    FX.explosion(13, 2, true, "#c04a55");
    AudioSys.spawn();
    AudioSys.alarm();
    syncHud();
  }

  // ---- AI ----
  function dirToward(from, tx, ty, size) {
    const f = size === 2 ? 1 : 0.5;
    const dx = tx - (from.cx + f), dy = ty - (from.cy + f);
    if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 1 : 3;
    return dy > 0 ? 2 : 0;
  }

  function enemyBulletSpeed(e) {
    return CFG.BULLET_SPEED * 0.75 * diff.bullet * (e.type === 3 ? 1.35 : 1);
  }

  function enemyAI(e) {
    if (e.spawnFx > 0) return;
    e.aiTimer -= diff.think;
    if (e.aiTimer <= 0) {
      e.aiTimer = 60 + Math.random() * 90;
      const r = Math.random();
      if (r < 0.5) {
        // 流场导航：沿距离递减方向绕开钢墙/水域直取基地
        e.aiDir = flowDir(e.cx, e.cy);
        if (e.aiDir < 0) e.aiDir = dirToward(e, eagle.cx, eagle.cy, 1);
      } else if (r < 0.75) {
        const target = nearestPlayer(e);
        e.aiDir = target ? dirToward(e, target.cx, target.cy, 1)
                         : (flowDir(e.cx, e.cy) >= 0 ? flowDir(e.cx, e.cy) : (Math.random() * 4) | 0);
      } else e.aiDir = (Math.random() * 4) | 0;
    }
    tryMove(e, e.aiDir, e.speed);
    if (!e.moved) {
      e.aiTimer = 0; // 下一帧重新决策
      // 卡在砖墙前 → 朝墙开火掘进（流场穿砖路径的前提）
      const d = DIRS[e.aiDir];
      const fx = Math.floor(e.cx + 0.5 + d.x * 0.9);
      const fy = Math.floor(e.cy + 0.5 + d.y * 0.9);
      const t = map[fy] && map[fy][fx];
      if (t === 1 || t === 6) e.fire(enemyBulletSpeed(e));
    }
    enemyTryFire(e);
  }

  function enemyTryFire(e) {
    const bs = enemyBulletSpeed(e);
    let aligned = !eagle.dead && Math.abs(e.cx - eagle.cx) < 0.6 && e.dir === 2;
    if (!aligned) {
      for (const p of players) {
        if (!p || !p.alive) continue;
        if (Math.abs(p.cx - e.cx) < 0.6 && (p.cy > e.cy) === (e.dir === 2)) { aligned = true; break; }
        if (Math.abs(p.cy - e.cy) < 0.6 && (p.cx > e.cx) === (e.dir === 1)) { aligned = true; break; }
      }
    }
    const chance = (aligned ? 0.09 : 0.014) * diff.fire;
    if (Math.random() < chance) e.fire(bs);
  }

  // ---- 冲撞型 Boss：冲刺移动（碾碎砖墙、无视坦克、被钢/水/边界拦停）----
  function chargeMove(e, spd) {
    const d = DIRS[e.chargeDir];
    const nx = e.cx + d.x * spd, ny = e.cy + d.y * spd;
    const s = 2, m = 0.02;
    const x0 = Math.floor(nx + m), x1 = Math.ceil(nx + s - m) - 1;
    const y0 = Math.floor(ny + m), y1 = Math.ceil(ny + s - m) - 1;
    let smashed = false;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (map[y] === undefined || map[y][x] === undefined) return false; // 边界
        const t = map[y][x];
        if (t === 2 || t === 3) return false; // 钢/水拦停
        if (t === 1 || t === 6) {           // 碾碎砖墙
          map[y][x] = 0;
          Render.updateTile(x, y, 0);
          FX.explosion(x + 0.5, y + 0.5, false, "#c06a48");
          smashed = true;
        }
      }
    }
    if (smashed) AudioSys.brick();
    e.cx = nx; e.cy = ny;
    e.frame++;
    return true;
  }

  function bossAI(e) {
    if (e.spawnFx > 0) return;
    const enraged = e.phase === 2;
    const kind = e.bossKind || 0;

    // ---- 冲撞状态机（冲撞型）----
    if (kind === 0) {
      if (e.chargeState === 1) {
        // 预警：原地蓄力，红色光带提示冲刺路线
        e.chargeT--;
        if (e.chargeT <= 0) {
          e.chargeState = 2;
          e.chargeT = 70;
          AudioSys.chargeRush();
          FX.shake(3, 26);
          GamepadInput.rumble("all", 220, 0.6, 0.6);
        }
        return;
      }
      if (e.chargeState === 2) {
        // 冲刺：高速碾进 + 碾杀无护盾玩家，撞钢/水/边界结束
        e.chargeT--;
        const spd = 0.055 * (enraged ? 1.25 : 1);
        const ok = chargeMove(e, spd);
        if (frameNo % 4 === 0) FX.smoke(e.cx + 1, e.cy + 1, 1, false);
        for (const p of players) {
          if (!p || !p.alive || p.shield > 0) continue;
          if (Math.abs(p.cx - e.cx) < 1.4 && Math.abs(p.cy - e.cy) < 1.4) killPlayer(p);
        }
        if (!ok || e.chargeT <= 0) {
          e.chargeState = 0;
          e.bossChargeTimer = enraged ? 260 : 380;
        }
        return;
      }
      e.bossChargeTimer--;
      if (e.bossChargeTimer <= 0) {
        const tgt = nearestPlayer(e) || eagle;
        e.chargeDir = dirToward(e, tgt.cx, tgt.cy, 2);
        e.dir = e.chargeDir;
        e.chargeState = 1;
        e.chargeT = 50;
        AudioSys.chargeWarn();
        FX.text(e.cx + 1, e.cy - 0.6, "!!", "#ff6050", 14);
        GamepadInput.rumble("all", 120, 0.3, 0.4);
        return;
      }
    }

    // ---- 通用移动 ----
    e.aiTimer--;
    if (e.aiTimer <= 0) {
      e.aiTimer = 70 + Math.random() * 60;
      const r = Math.random();
      if (r < 0.45) e.aiDir = dirToward(e, eagle.cx, eagle.cy, 2);
      else if (r < 0.8) {
        const target = nearestPlayer(e);
        e.aiDir = target ? dirToward(e, target.cx, target.cy, 2) : dirToward(e, eagle.cx, eagle.cy, 2);
      } else e.aiDir = (Math.random() * 4) | 0;
    }
    tryMove(e, e.aiDir, e.speed * (enraged ? 1.7 : 1));
    if (!e.moved) e.aiTimer = 0;

    // ---- 瞄准射击（各类型节奏不同）----
    e.bossFireTimer--;
    if (e.bossFireTimer <= 0) {
      e.bossFireTimer = enraged ? [55, 90, 70][kind] : [100, 150, 115][kind];
      const tgt = nearestPlayer(e) || eagle;
      e.dir = dirToward(e, tgt.cx, tgt.cy, 2);
      e.fire(CFG.BULLET_SPEED * 1.0 * diff.bullet, { power: 2 });
    }

    // ---- 类型专属攻击 ----
    if (kind === 0) {
      // 冲撞型：无散射（冲刺即威胁）
    } else if (kind === 1) {
      // 召唤型：定期召唤增援
      e.bossSummonTimer--;
      if (e.bossSummonTimer <= 0) {
        e.bossSummonTimer = enraged ? 400 : 580;
        if (enemies.length < CFG.MAX_ON_FIELD + 3) {
          const lanes = [8, 12, 16].filter(l => tanksAt(l, 1).length === 0);
          let n = 0;
          while (lanes.length && n < 2) {
            const lane = lanes.splice((Math.random() * lanes.length) | 0, 1)[0];
            const type = Math.random() < 0.6 ? 2 : 1;
            const m = makeEnemy(type, lane, false);
            m.spawnFx = 30;
            FX.explosion(lane + 0.5, 1.5, false, "#8aff9a");
            n++;
          }
          if (n > 0) {
            AudioSys.summon();
            FX.text(e.cx + 1, e.cy - 0.5, "增援!", "#8aff9a");
          }
        }
      }
    } else {
      // 弹幕型：扇形齐射 + 旋转弹幕
      e.bossSpreadTimer--;
      if (e.bossSpreadTimer <= 0) {
        e.bossSpreadTimer = enraged ? 160 : 250;
        e.fireSpread(CFG.BULLET_SPEED * 0.75 * diff.bullet, [-1, 0, 1], 2);
        AudioSys.ringShot();
      }
      e.bossRingTimer--;
      if (e.bossRingTimer <= 0) {
        e.bossRingTimer = enraged ? 240 : 360;
        e.spiralT = 96;
      }
      if (e.spiralT > 0) {
        e.spiralT--;
        const every = enraged ? 8 : 10;
        if (e.spiralT % every === 0) {
          const k = e.spiralDir++ % 8;
          e.fireRing(CFG.BULLET_SPEED * 0.55 * diff.bullet, [k, (k + 4) % 8], 1);
          FX.ring(e.cx + 1, e.cy + 1, 0.5);
        }
      }
    }
  }

  // ---- 移动与碰撞 ----
  function canOccupy(tank, nx, ny) {
    const s = tank.size || 1;
    const m = 0.02;
    const x0 = Math.floor(nx + m), x1 = Math.ceil(nx + s - m) - 1;
    const y0 = Math.floor(ny + m), y1 = Math.ceil(ny + s - m) - 1;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (map[y] === undefined || map[y][x] === undefined) return false;
        const t = map[y][x];
        if (t === 1 || t === 2 || t === 3 || t === 6 || t === 9) return false;
      }
    }
    for (const o of allTanks()) {
      if (o === tank || !o.alive) continue;
      const os = o.size || 1;
      const dx = (nx + s / 2) - (o.cx + os / 2);
      const dy = (ny + s / 2) - (o.cy + os / 2);
      if (Math.abs(dx) < (s + os) / 2 - 0.08 && Math.abs(dy) < (s + os) / 2 - 0.08) return false;
    }
    return true;
  }

  function allTanks() {
    const list = [...enemies];
    for (const p of players) if (p) list.push(p);
    return list;
  }

  function tanksAt(cx, cy) {
    return allTanks().filter(t => t.alive && Math.abs(t.cx - cx) < 1 && Math.abs(t.cy - cy) < 1);
  }

  function attemptMove(tank, d, speed) {
    const nx = tank.cx + d.x * speed;
    const ny = tank.cy + d.y * speed;
    if (canOccupy(tank, nx, ny)) {
      tank.cx = nx; tank.cy = ny;
      tank.moved = true;
      tank.frame++;
      return true;
    }
    return false;
  }

  function tryMove(tank, dir, speed, assist) {
    const d = DIRS[dir];
    tank.dir = dir;
    tank.moved = false;
    if (attemptMove(tank, d, speed)) return true;
    // 转角辅助：贴墙时向网格对齐方向微调，便于滑入通道
    if (assist) {
      const axis = (dir === 0 || dir === 2) ? "x" : "y";
      const cur = axis === "x" ? tank.cx : tank.cy;
      const targets = [Math.round(cur), Math.floor(cur), Math.ceil(cur)];
      for (const tgt of targets) {
        if (Math.abs(tgt - cur) < 0.02) continue;
        const nudge = Math.sign(tgt - cur) * Math.min(Math.abs(tgt - cur), speed);
        const sx = tank.cx, sy = tank.cy;
        if (axis === "x") tank.cx = cur + nudge; else tank.cy = cur + nudge;
        if (attemptMove(tank, d, speed)) return true;
        tank.cx = sx; tank.cy = sy;
      }
    }
    return false;
  }

  // ---- 子弹碰撞（Bullet.update 回调）----
  function bulletHit(b) {
    if (b.x < 1 || b.y < 1 || b.x > CFG.COLS - 1 || b.y > CFG.ROWS - 1) {
      b.dead = true;
      FX.hit(b.x, b.y);
      return;
    }
    const gx = Math.floor(b.x), gy = Math.floor(b.y);
    const tile = map[gy] && map[gy][gx];
    if (tile === 1 || tile === 2 || tile === 6) {
      b.dead = true;
      if (tile === 2) {
        if (b.power < 2) { // 钢墙：普通弹无效
          FX.hit(b.x, b.y);
          AudioSys.steel();
          return;
        }
        map[gy][gx] = 0;
        Render.updateTile(gx, gy, 0);
        FX.explosion(b.x, b.y, false, "#c8c8c8");
        AudioSys.steel();
        return;
      }
      // 砖墙耐久：完整砖 2 次命中击毁；穿甲弹一发摧毁
      if (b.power >= 2) {
        map[gy][gx] = 0;
      } else {
        map[gy][gx] = tile === 1 ? 6 : 0; // 6 = 半毁砖
      }
      Render.updateTile(gx, gy, map[gy][gx]);
      FX.explosion(b.x, b.y, false, tile === 6 ? "#6b3a26" : "#c06a48");
      AudioSys.brick();
      return;
    }
    if (!eagle.dead &&
        b.x > eagle.cx && b.x < eagle.cx + 2 &&
        b.y > eagle.cy && b.y < eagle.cy + 2) {
      b.dead = true;
      killEagle();
      return;
    }
    for (const t of allTanks()) {
      if (!t.alive || t.spawnFx > 0 || t.dying > 0) continue;
      const s = t.size || 1;
      if (b.x > t.cx && b.x < t.cx + s && b.y > t.cy && b.y < t.cy + s) {
        if (b.owner === "enemy" && t.isEnemy()) continue;
        if (b.owner === "player" && t.isPlayer()) continue;
        b.dead = true;
        hitTank(t, b);
        return;
      }
    }
    // 子弹对撞
    const allBullets = [];
    for (const t of allTanks()) allBullets.push(...t.bullets);
    for (const ob of allBullets) {
      if (ob === b || ob.dead) continue;
      if (Math.abs(ob.x - b.x) < 0.3 && Math.abs(ob.y - b.y) < 0.3) {
        b.dead = true; ob.dead = true;
        FX.hit(b.x, b.y);
        return;
      }
    }
  }

  function ownerIdx(b) {
    for (const t of allTanks()) {
      if (t.bullets && t.bullets.includes(b)) {
        if (t.kind === "p1") return 1;
        if (t.kind === "p2") return 2;
      }
    }
    return 0;
  }

  function hitTank(t, b) {
    if (t.isPlayer()) {
      if (t.shield > 0) { FX.hit(b.x, b.y); AudioSys.steel(); return; }
      killPlayer(t);
      return;
    }
    if (t.kind === "boss") { hitBoss(t, b); return; }
    t.hp -= b.power >= 2 ? 2 : 1;
    t.hitFlash = 5;
    if (t.hp > 0) { FX.hit(b.x, b.y); AudioSys.hit(); return; }
    killEnemy(t, b.owner === "player" ? ownerIdx(b) : 0);
  }

  function killEnemy(e, pIdx) {
    if (!e.alive) return;
    e.alive = false;
    const c = e.center();
    FX.explosion(c.x, c.y, true, e.color());
    AudioSys.boom();
    if (e.powerup) dropPowerup();
    const p = pIdx ? players[pIdx - 1] : null;
    if (p) {
      combo++; comboTimer = 120;
      const base = CFG.ENEMY_SCORE[e.type] || 100;
      const bonus = Math.min(500, (combo - 1) * 50);
      p.score += base + bonus;
      killTally[pIdx][e.type]++;
      FX.score(c.x, c.y, base + bonus);
      if (combo >= 2) {
        FX.text(c.x, c.y - 0.7, "COMBO x" + combo, "#ffd23f");
        AudioSys.combo(combo);
      }
    }
    syncHud();
  }

  function hitBoss(t, b) {
    if (t.dying > 0) return;
    t.hp -= b.power >= 2 ? 2 : 1;
    t.hitFlash = 5;
    FX.hit(b.x, b.y);
    FX.sparks(b.x, b.y, 4, "#ff9a80", 0.06);
    AudioSys.bossHit();
    if (t.hp <= t.maxHp / 2 && t.phase === 1) {
      t.phase = 2;
      FX.text(t.cx + 1, t.cy, "狂暴模式!", "#ff6050", 13);
      FX.explosion(t.cx + 1, t.cy + 1, false, "#ff6050");
      AudioSys.enrage();
      GamepadInput.rumble("all", 350, 0.5, 1);
    }
    if (t.hp <= 0) {
      t.hp = 0;
      t.alive = false;
      t.dying = 96;
      bossKiller = b.owner === "player" ? ownerIdx(b) : 0;
      FX.explosion(t.cx + 1, t.cy + 1, true, "#ff6050");
      AudioSys.bigBoom();
      GamepadInput.rumble("all", 500, 0.8, 1);
    }
    syncHud();
  }

  function partnerOf(p) {
    if (mode !== 2 || !p) return null;
    return players[p.kind === "p1" ? 1 : 0] || null;
  }

  function killPlayer(p) {
    p.alive = false;
    const c = p.center();
    FX.explosion(c.x, c.y, true, p.color());
    AudioSys.bigBoom();
    GamepadInput.rumble(padSlotOf(p.kind === "p1" ? 0 : 1), 320, 0.4, 1); // 阵亡强震
    p.lives--;
    p.level = 0;
    combo = 0;
    const idx = p.kind === "p1" ? 1 : 2;
    if (p.lives > 0) {
      respawnTimers[idx] = CFG.RESPAWN_DELAY;
    } else {
      p.lives = 0;
      // 双人：自己没命时向队友借 1 命重生
      const other = partnerOf(p);
      if (other && other.lives > 0) {
        other.lives--;
        respawnTimers[idx] = CFG.RESPAWN_DELAY;
        const from = other.kind === "p1" ? "P1" : "P2";
        const to = p.kind === "p1" ? "P1" : "P2";
        FX.text(c.x, c.y - 0.6, `${to} 借 ${from} 命!`, "#68d0e8", 12);
      }
    }
    syncHud();
    checkGameOver();
  }

  function killEagle() {
    if (eagle.dead || state === "over") return;
    eagle.dead = true;
    respawnTimers = { 1: 0, 2: 0 };
    FX.explosion(eagle.cx + 1, eagle.cy + 1, true, "#d8b749");
    AudioSys.bigBoom();
    GamepadInput.rumble("all", 500, 0.8, 1);
    // runId 令牌：期间重开/回菜单则本回调作废（防 GAME OVER 弹在菜单上）
    const id = runId;
    setTimeout(() => { if (id === runId && eagle.dead) gameOver("基地被毁"); }, 800);
  }

  function playerStillInFight(p) {
    if (!p) return false;
    if (p.alive || p.lives > 0) return true;
    const idx = p.kind === "p1" ? 1 : 2;
    if (respawnTimers[idx] > 0) return true;
    // 尚可向队友借命
    const other = partnerOf(p);
    return !!(other && other.lives > 0);
  }

  function checkGameOver() {
    const alive = players.filter(playerStillInFight);
    if (alive.length === 0) {
      const id = runId;
      setTimeout(() => {
        if (id !== runId) return;
        if (players.filter(playerStillInFight).length === 0) gameOver("全军覆没");
      }, 900);
    }
  }

  // ---- 本地排行榜（localStorage Top 10）----
  function loadScores() {
    try {
      const list = JSON.parse(localStorage.getItem("tank_scores") || "[]");
      if (!Array.isArray(list)) return [];
      for (const e of list) if (e && typeof e === "object") delete e.fresh;
      return list.filter(e => e && typeof e.score === "number");
    } catch (err) { return []; }
  }

  // 结算时记录本局各玩家得分，返回（含高亮标记的）榜单
  function recordScores() {
    let list = loadScores();
    const fresh = [];
    for (let i = 1; i <= mode; i++) {
      const p = players[i - 1];
      if (!p) continue;
      const entry = {
        who: "P" + i, score: p.score, stage: stage + 1,
        mode, diff: diffKey, fresh: true,
      };
      list.push(entry);
      fresh.push(entry);
    }
    list.sort((a, b) => b.score - a.score);
    if (list.length > 10) list.length = 10;
    localStorage.setItem("tank_scores", JSON.stringify(list.map(e => ({
      who: e.who, score: e.score, stage: e.stage, mode: e.mode, diff: e.diff,
    }))));
    return { list, fresh: fresh.filter(e => list.includes(e)) };
  }

  function rankHtml(list) {
    if (!list || !list.length) return "";
    let html = `<div class="rank-title">🏆 本地排行榜</div>`;
    for (let i = 0; i < Math.min(5, list.length); i++) {
      const e = list[i];
      const dLabel = (DIFFICULTY[e.diff] || {}).label || "标准";
      html += `<div class="rank-row${e.fresh ? " fresh" : ""}">` +
        `<b>${i + 1}</b><span>${e.who}${e.mode === 2 ? " · 双人" : ""}</span>` +
        `<i>${e.score}</i><em>第 ${e.stage} 关 · ${dLabel}</em></div>`;
    }
    return html;
  }

  function gameOver(reason) {
    if (state === "over") return;
    state = "over";
    const reached = stage + 1;
    if (reached > best) { best = reached; localStorage.setItem("tank_best", best); }
    AudioSys.stopBgm();
    const rec = recordScores();
    if (rec.list.length && rec.list[0].fresh) AudioSys.hiScore();
    $("over-title").textContent = "GAME OVER";
    $("over-reason").textContent = reason + " · 止步第 " + reached + " 关";
    $("over-stats").innerHTML = playerStatLine(1) + (mode === 2 ? playerStatLine(2) : "");
    $("over-rank").innerHTML = rankHtml(rec.list);
    hideAllExcept("ov-over");
    AudioSys.gameOver();
    syncHud();
  }

  function playerStatLine(idx) {
    const p = players[idx - 1];
    if (!p) return "";
    const kills = Object.values(killTally[idx]).reduce((a, b) => a + b, 0);
    return `<div class="stat-line"><i class="tank-chip p${idx}"></i>得分 <b>${p.score}</b> · 击杀 <b>${kills}</b></div>`;
  }

  function stageClear() {
    if (state !== "play") return;
    state = "clear";
    AudioSys.stopBgm();
    AudioSys.stageClear();
    const bonusLines = [];
    for (let i = 1; i <= mode; i++) {
      const p = players[i - 1];
      if (!p) continue;
      p.lives++; // 过关：各方 +1 命
      const lb = p.lives * 500;
      p.score += lb + 1000;
      bonusLines.push(`P${i} 过关生命 +1 · 生命奖励 +${lb} · 基地完好 +1000`);
    }
    const reached = stage + 2;
    if (reached > best) { best = reached; localStorage.setItem("tank_best", best); }
    const special = stage === 11 ? `<div class="clear-special">🏆 恭喜通关！无尽模式已解锁</div>` : "";
    $("clear-stats").innerHTML =
      `<div class="clear-title">第 ${stage + 1} 关 · ${stageMeta(stage).name}</div>` +
      special + tallyHtml() +
      bonusLines.map(s => `<div class="bonus-line">${s}</div>`).join("") +
      playerStatLine(1) + (mode === 2 ? playerStatLine(2) : "");
    hideAllExcept("ov-clear");
    syncHud();
  }

  function tallyHtml() {
    let html = `<div class="tally tally-head"><span>击杀统计</span><b>P1</b>${mode === 2 ? "<b>P2</b>" : ""}</div>`;
    for (const t of [1, 2, 3, 4]) {
      const a = killTally[1][t], b = mode === 2 ? killTally[2][t] : null;
      if (!a && !b) continue;
      html += `<div class="tally tally-row"><span>${TYPE_NAMES[t]} ${CFG.ENEMY_SCORE[t]}</span><b>${a}</b>${b !== null ? `<b>${b}</b>` : ""}</div>`;
    }
    if (isBossStage(stage) && bossDefeated) {
      const a = killTally[1].boss, b = mode === 2 ? killTally[2].boss : null;
      if (a || b) html += `<div class="tally tally-row boss-row"><span>BOSS</span><b>${a}</b>${b !== null ? `<b>${b}</b>` : ""}</div>`;
    }
    return html;
  }

  // ---- 道具 ----
  function dropPowerup() {
    const kind = POWERUP_KINDS[(Math.random() * POWERUP_KINDS.length) | 0];
    let cx, cy, tries = 0;
    do {
      cx = 2 + ((Math.random() * (CFG.COLS - 5)) | 0);
      cy = 2 + ((Math.random() * (CFG.ROWS - 5)) | 0);
      tries++;
    } while (tries < 30 && map[cy] && (map[cy][cx] === 2 || map[cy][cx] === 3));
    powerups.push(new Powerup(kind, cx, cy));
    AudioSys.powerup();
  }

  const PU_NAMES = { star: "火力提升!", helmet: "能量护盾!", bomb: "全弹引爆!", timer: "敌军冻结!", wall: "基地加固!", life: "生命 +1!" };

  function applyPowerup(p, pu) {
    const c = p.center();
    switch (pu.kind) {
      case "star": p.level = Math.min(3, p.level + 1); break;
      case "helmet": p.shield = 600; break;
      case "bomb":
        for (const e of [...enemies]) {
          if (e.alive && e.spawnFx <= 0 && e.kind !== "boss") killEnemy(e, p.kind === "p1" ? 1 : 2);
        }
        AudioSys.bigBoom();
        break;
      case "timer": freezeTimer = 480; break;
      case "wall":
        for (const [x, y] of baseWalls)
          if (map[y] && map[y][x] !== undefined) { map[y][x] = 2; Render.updateTile(x, y, 2); }
        baseSteelTimer = 1200;
        break;
      case "life": p.lives++; AudioSys.life(); break;
    }
    GamepadInput.rumble(padSlotOf(p.kind === "p1" ? 0 : 1), 120, 0.6, 0.3); // 拾取道具
    if (pu.kind !== "life") AudioSys.powerup();
    FX.text(c.x, c.y - 0.6, PU_NAMES[pu.kind] || "", "#ffd23f");
    p.score += 500;
    FX.score(c.x + 0.5, c.y, 500);
    syncHud();
  }

  // ---- 主循环（固定时间步）----
  let last = 0, acc = 0;
  function frame(t) {
    handleGamepad(GamepadInput.poll()); // 手柄轮询：菜单事件 + 连接检测
    const now = t || Date.now();
    let dt = now - last;
    if (dt > 100) dt = 100;
    if (dt < 0) dt = 0;
    last = now;
    acc += dt;
    let steps = 0;
    while (acc >= CFG.TICK_MS && steps < 6) {
      acc -= CFG.TICK_MS;
      steps++;
      frameNo++;
      if (state === "play") update();
      else FX.update();
    }
    if (acc >= CFG.TICK_MS) acc = 0; // 防堆积
    draw();
    requestAnimationFrame(frame);
  }

  function update() {
    // 流场周期重算（钢墙被击穿后路径会变化）
    if (--flowTick <= 0) { flowTick = 30; computeFlow(); }

    // 敌人生成
    spawnTimer--;
    const onField = enemies.filter(e => e.alive).length;
    if (spawnTimer <= 0 && spawnQueue.length > 0 && onField < CFG.MAX_ON_FIELD) {
      spawnEnemy();
      spawnTimer = CFG.SPAWN_INTERVAL * diff.spawn;
    }

    // Boss 警报与召唤
    if (bossWarnTimer > 0) {
      bossWarnTimer--;
      if (bossWarnTimer === 0) {
        $("boss-warn").classList.add("hidden");
        spawnBoss();
      }
    } else if (isBossStage(stage) && !bossDefeated && !boss &&
               spawnQueue.length === 0 && enemies.length === 0) {
      bossWarnTimer = 120;
      $("boss-warn-text").textContent = BOSS_WARN_TEXT[bossKindOf(stage)] || BOSS_WARN_TEXT[0];
      $("boss-warn").classList.remove("hidden");
      AudioSys.alarm();
    }

    if (freezeTimer > 0) {
      freezeTimer--;
      if (freezeTimer > 0 && frameNo % 10 === 0) {
        for (const e of enemies) if (e.alive && e.kind !== "boss") FX.freezeAura(e.cx + 0.5, e.cy + 0.5);
      }
    }

    // 基地钢墙时限（到期按各格原始地形还原：砖位回砖，钢位仍为钢）
    if (baseSteelTimer > 0) {
      baseSteelTimer--;
      if (baseSteelTimer === 0) {
        for (const [x, y, t] of baseWalls)
          if (map[y] && map[y][x] === 2) { map[y][x] = t; Render.updateTile(x, y, t); }
      }
    }

    // 玩家复活
    for (const idx of [1, 2]) {
      if (respawnTimers[idx] > 0) {
        respawnTimers[idx]--;
        if (respawnTimers[idx] === 0 && idx <= mode) {
          spawnPlayer(idx);
          syncHud();
        }
      }
    }

    // 玩家控制
    for (let i = 0; i < mode; i++) {
      const p = players[i];
      if (!p) continue;
      if (p.alive) {
        if (p.spawnFx > 0) p.spawnFx--;
        if (p.shield > 0) p.shield--;
        const km = i === 0 ? KEYMAP_P1 : KEYMAP_P2;
        const gp = padSlotOf(i); // 该玩家对应的手柄槽位
        let dir = -1;
        if (keys[km.up]) dir = 0;
        else if (keys[km.right]) dir = 1;
        else if (keys[km.down]) dir = 2;
        else if (keys[km.left]) dir = 3;
        if (dir < 0) dir = GamepadInput.direction(gp); // 手柄：十字键 / 左摇杆
        if (dir < 0 && i === 0 && touchDir >= 0) dir = touchDir;
        if (dir >= 0 && p.spawnFx <= 0) {
          const moved = tryMove(p, dir, CFG.PLAYER_SPEED * (p.level >= 3 ? 1.2 : 1), true);
          if (moved && frameNo % 3 === 0) FX.track(p.cx + 0.5, p.cy + 0.5, dir);
        }
        if ((keys[km.fire] || GamepadInput.firing(gp) || (i === 0 && touchFire)) && p.spawnFx <= 0) {
          if (p.fire(CFG.BULLET_SPEED * (p.level >= 1 ? 1.5 : 1)) && GamepadInput.connected(gp)) {
            GamepadInput.rumble(gp, 45, 0.15, 0.45); // 开火后坐力
          }
        }
        if (p.bullets.length > 0) firedBullet = true;
      }
      p.updateBullets();
    }

    // 敌人
    for (const e of enemies) {
      if (e.alive) {
        if (e.spawnFx > 0) { e.spawnFx--; e.updateBullets(); continue; }
        if (e.kind === "boss") bossAI(e);
        else if (freezeTimer <= 0) enemyAI(e);
        else if (frameNo % 4 === 0) { e.frame++; }
      }
      e.updateBullets();
    }

    // Boss 死亡演出
    if (boss && boss.dying > 0) {
      boss.dying--;
      if (boss.dying % 12 === 0) {
        FX.explosion(boss.cx + 0.5 + Math.random(), boss.cy + 0.5 + Math.random() * 1, true, "#ff7043");
        AudioSys.boom();
      }
      if (boss.dying === 0) {
        const p = bossKiller ? players[bossKiller - 1] : null;
        if (p) {
          const pts = CFG.BOSS_SCORE + stage * 100;
          p.score += pts;
          killTally[bossKiller].boss++;
          FX.score(boss.cx + 1, boss.cy + 1, pts);
        }
        FX.text(boss.cx + 1, boss.cy + 0.5, "BOSS 击破!", "#ffd23f", 14);
        dropPowerup();
        AudioSys.bigBoom();
        boss = null;
        bossDefeated = true;
      }
    }

    // 道具
    for (const pu of powerups) pu.update();
    powerups = powerups.filter(pu => !pu.dead);
    for (const p of players) {
      if (!p || !p.alive) continue;
      for (const pu of powerups) {
        if (pu.life <= 0) continue; // 已被拾取，防止同帧重复生效
        if (Math.abs(p.cx - pu.cx) < 1 && Math.abs(p.cy - pu.cy) < 1) {
          pu.life = 0;
          applyPowerup(p, pu);
        }
      }
    }

    FX.update();

    // 老鹰残骸冒烟
    if (eagle.dead && frameNo % 25 === 0) FX.smoke(eagle.cx + 1, eagle.cy + 1, 1, false);

    // 连击窗口
    if (comboTimer > 0) { comboTimer--; if (comboTimer === 0) combo = 0; }

    enemies = enemies.filter(e => e.alive || e.bullets.length > 0 || e.dying > 0);

    // 过关判定（老鹰被毁时判负，由 killEagle 流程接管）
    if (!eagle.dead && spawnQueue.length === 0 && enemies.length === 0 && bossWarnTimer === 0 && bossDefeated) {
      stageClear();
    }

    if (frameNo % 10 === 0) syncHud();
  }

  // ---- 绘制 ----
  function draw() {
    Render.clear();
    if (state === "menu" || state === "stagesel") {
      Render.drawMenuBg(Date.now());
      return;
    }
    const ctx = Render.ctx;
    if (!ctx) return;
    const off = FX.shakeOffset();
    Render.beginFrame(off);
    const T = Render.T;
    const t = Date.now();

    FX.drawUnder(ctx, T);

    // 地形：预渲染层一次贴图 + 水面动画（草单独覆盖层）
    Render.drawTerrain(t);

    Render.drawEagle(eagle.cx, eagle.cy, eagle.dead);

    // 坦克
    for (const e of enemies) {
      if (!e.alive && e.dying <= 0) continue;
      if (e.kind === "boss") {
        Render.drawTank("boss", e.dir, e.frame, e.cx, e.cy, {
          spawn: e.spawnFx > 0,
          flash: e.hitFlash > 0,
          hpFrac: e.dying > 0 ? e.dying / 96 : e.hp / e.maxHp,
          kind: e.bossKind || 0,
          tele: e.chargeState === 1,
          teleDir: e.chargeDir,
        });
        continue;
      }
      if (!e.alive) continue;
      Render.drawTank(e.kind, e.dir, e.frame, e.cx, e.cy, {
        spawn: e.spawnFx > 0,
        flash: e.hitFlash > 0,
        carrier: e.powerup,
        freeze: freezeTimer > 0,
      });
    }
    for (const p of players) {
      if (!p || !p.alive) continue;
      Render.drawTank(p.kind, p.dir, p.frame, p.cx, p.cy, {
        spawn: p.spawnFx > 0,
        shield: p.shield > 0,
        level: p.level,
        flash: p.hitFlash > 0,
      });
    }

    // 子弹
    for (const tk of allTanks())
      for (const b of (tk.bullets || []))
        if (!b.dead) Render.drawBullet(b);

    // 重生提示
    if (state === "play") {
      ctx.font = "bold 11px 'Courier New', monospace";
      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      for (const idx of [1, 2]) {
        if (respawnTimers[idx] > 0 && idx <= mode) {
          const cx = idx === 1 ? 8.5 : 16.5;
          ctx.fillText(`P${idx} 重生 ${Math.ceil(respawnTimers[idx] / 60)}s`, cx * T, 24.4 * T);
        }
      }
    }

    // 草（覆盖坦克）→ 道具 → 粒子
    Render.drawGrass(grass);
    for (const pu of powerups) Render.drawPowerup(pu.kind, pu.cx, pu.cy);
    FX.drawOver(ctx, T);

    Render.endFrame();
  }

  // ---- HUD ----
  function syncHud() {
    $("hud-stage").textContent = state === "menu" ? "-" : `第 ${stage + 1} 关`;
    $("hud-best").textContent = `第 ${best} 关`;
    $("hud-diff").textContent = diffPreset().label;
    const remain = spawnQueue.length + enemies.filter(e => e.alive && e.kind !== "boss").length + (boss && boss.alive ? 1 : 0);
    $("enemy-count").textContent = remain;
    const total = isBossStage(stage) ? 13 : CFG.ENEMIES_PER_STAGE;
    const frac = Math.max(0, Math.min(1, remain / total));
    const bar = $("enemy-bar");
    if (bar) bar.style.width = (frac * 100).toFixed(1) + "%";

    const icons = $("enemy-icons");
    if (icons.childElementCount !== remain) {
      icons.innerHTML = "";
      for (let i = 0; i < remain; i++) icons.appendChild(document.createElement("i"));
    }

    for (const idx of [1, 2]) {
      const p = players[idx - 1];
      const active = idx === 1 || mode === 2;
      $(`p${idx}-score`).textContent = p && active ? p.score : "-";
      $(`p${idx}-lives`).textContent = p && active ? p.lives : "-";
      $(`p${idx}-weapon`).textContent = p && active ? WEAPON_NAMES[p.level] : "-";
      const pips = $(`p${idx}-pips`);
      if (pips) {
        for (let i = 0; i < pips.childElementCount; i++) {
          pips.children[i].classList.toggle("on", !!(p && active && i < p.level));
        }
      }
      $(`panel-p${idx}`).classList.toggle("dim", !active);
    }

    const chip = $("combo-chip");
    if (chip) {
      chip.textContent = "COMBO x" + combo;
      chip.classList.toggle("show", combo >= 2);
    }

    // Boss 面板
    const bp = $("boss-panel");
    if (bp) {
      const show = !!boss;
      bp.classList.toggle("hidden", !show);
      if (boss) {
        $("boss-name").textContent = stageMeta(stage).name + " · " + (BOSS_KIND_NAMES[boss.bossKind || 0] || "");
        $("boss-hp").style.width = Math.max(0, boss.hp / boss.maxHp * 100) + "%";
        $("boss-hp-text").textContent = Math.max(0, boss.hp) + " / " + boss.maxHp;
      }
    }

    $("menu-best").textContent = `第 ${best} 关`;
    const tu = $("touch-ui");
    if (tu) tu.classList.toggle("hidden", !(isTouch && state === "play"));
    refreshGamepadUi(GamepadInput.status().count);
  }

  // ---- 菜单 / 关卡选择 ----
  function menuSelect(idx) {
    menuIdx = idx;
    document.querySelectorAll(".menu-btn").forEach((b, i) => b.classList.toggle("selected", i === idx));
  }

  function menuActivate(idx) {
    AudioSys.menuSelect();
    if (idx === 0) startGame(1);
    else if (idx === 1) startGame(2);
    else openStages();
  }

  // ---- 难度选择（菜单内 ←→ 循环切换）----
  function refreshDiffRow() {
    document.querySelectorAll(".diff-opt").forEach(b => {
      b.classList.toggle("active", b.dataset.diff === diffKey);
    });
  }

  function setDiffKey(k) {
    if (!DIFF_KEYS.includes(k) || k === diffKey) return;
    diffKey = k;
    localStorage.setItem("tank_diff", k);
    refreshDiffRow();
    syncHud();
  }

  function cycleDiff(dir) {
    const i = DIFF_KEYS.indexOf(diffKey);
    setDiffKey(DIFF_KEYS[(i + dir + DIFF_KEYS.length) % DIFF_KEYS.length]);
    AudioSys.menuMove();
  }

  function openStages() {
    state = "stagesel";
    stageSelIdx = 0;
    buildStageGrid();
    hideAllExcept("ov-stages");
    syncHud();
  }

  function buildStageGrid() {
    const grid = $("stage-grid");
    grid.innerHTML = "";
    for (let i = 0; i < 12; i++) {
      const btn = document.createElement("button");
      const locked = i + 1 > best;
      btn.className = "stage-cell" + (locked ? " locked" : "") + (isBossStage(i) ? " boss" : "");
      btn.innerHTML = `<b>${i + 1}</b><span>${STAGE_META[i].name}</span>${isBossStage(i) ? "<i>BOSS</i>" : ""}`;
      const idx = i;
      btn.addEventListener("click", () => {
        if (idx + 1 <= best) { AudioSys.menuSelect(); startStage(idx, "new"); }
        else AudioSys.steel();
      });
      btn.addEventListener("mouseenter", () => { stageSelIdx = idx; highlightStageSel(); });
      grid.appendChild(btn);
    }
    const eb = document.createElement("button");
    const endlessLocked = best <= 12;
    eb.className = "stage-cell endless" + (endlessLocked ? " locked" : "");
    eb.innerHTML = `<b>∞</b><span>无尽模式</span><i>ENDLESS</i>`;
    eb.addEventListener("click", () => {
      if (!endlessLocked) { AudioSys.menuSelect(); startStage(12, "new"); }
      else AudioSys.steel();
    });
    eb.addEventListener("mouseenter", () => { stageSelIdx = 12; highlightStageSel(); });
    grid.appendChild(eb);
    $("stage-best").textContent = `已解锁 ${Math.min(best, 13)} / 13 个关卡`;
    highlightStageSel();
  }

  function highlightStageSel() {
    const grid = $("stage-grid");
    for (let i = 0; i < grid.children.length; i++) {
      grid.children[i].classList.toggle("sel", i === stageSelIdx);
    }
  }

  function stageSelActivate() {
    const locked = stageSelIdx === 12 ? best <= 12 : stageSelIdx + 1 > best;
    if (locked) { AudioSys.steel(); return; }
    AudioSys.menuSelect();
    startStage(stageSelIdx, "new");
  }

  // ---- 暂停 ----
  function togglePause() {
    if (state === "play") {
      state = "paused";
      hideAllExcept("ov-pause");
      pauseSelect(0);
      AudioSys.stopBgm();
      AudioSys.pause();
    } else if (state === "paused") {
      hideAllExcept(null);
      state = "play";
      // 原版开局军号只播一次，恢复暂停不重播
    }
  }

  function backToMenu() {
    runId++;
    state = "menu";
    players = [];
    enemies = [];
    boss = null;
    spawnQueue = [];
    if (introTimer) { clearTimeout(introTimer); introTimer = 0; }
    $("boss-warn").classList.add("hidden");
    FX.reset();
    hideAllExcept("ov-menu");
    menuSelect(0);
    AudioSys.stopBgm();
    syncHud();
  }

  // ---- 触屏 ----
  function setupTouch() {
    const pad = $("tc-pad"), stick = $("tc-stick"), fire = $("tc-fire");
    if (!pad || !fire) return;
    let padId = null;
    const updateDir = (e) => {
      const r = pad.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      const dist = Math.hypot(dx, dy);
      if (dist < 10) return;
      touchDir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0);
      const k = Math.min(dist, 24) / dist;
      stick.style.transform = `translate(calc(-50% + ${dx * k}px), calc(-50% + ${dy * k}px))`;
    };
    const end = (e) => {
      if (e.pointerId === padId) {
        padId = null;
        touchDir = -1;
        stick.style.transform = "translate(-50%, -50%)";
      }
    };
    pad.addEventListener("pointerdown", (e) => {
      padId = e.pointerId;
      if (pad.setPointerCapture) { try { pad.setPointerCapture(e.pointerId); } catch (err) {} }
      updateDir(e);
    });
    pad.addEventListener("pointermove", (e) => { if (e.pointerId === padId) updateDir(e); });
    pad.addEventListener("pointerup", end);
    pad.addEventListener("pointercancel", end);
    fire.addEventListener("pointerdown", (e) => { e.preventDefault(); touchFire = true; });
    fire.addEventListener("pointerup", () => { touchFire = false; });
    fire.addEventListener("pointercancel", () => { touchFire = false; });
    const tp = $("tc-pause");
    if (tp) tp.addEventListener("click", togglePause);
  }

  // ---- 手柄 ----
  // 离散操作（菜单导航 / 确认 / 暂停）；移动与开火在 update() 中持续轮询
  function handleGamepad(ev) {
    if (!ev) return;
    if (ev.mute) toggleMute(); // Select/Back = M
    if (ev.start && (state === "play" || state === "paused")) { togglePause(); return; }

    if (state === "menu") {
      if (ev.up) { menuSelect(Math.max(0, menuIdx - 1)); AudioSys.menuMove(); }
      if (ev.down) { menuSelect(Math.min(2, menuIdx + 1)); AudioSys.menuMove(); }
      if (ev.left) cycleDiff(-1);
      if (ev.right) cycleDiff(1);
      if (ev.confirm) menuActivate(menuIdx);
      return;
    }
    if (state === "stagesel") {
      if (ev.left) { stageSelIdx = Math.max(0, stageSelIdx - 1); highlightStageSel(); AudioSys.menuMove(); }
      if (ev.right) { stageSelIdx = Math.min(12, stageSelIdx + 1); highlightStageSel(); AudioSys.menuMove(); }
      if (ev.up) { stageSelIdx = Math.max(0, stageSelIdx - 4); highlightStageSel(); AudioSys.menuMove(); }
      if (ev.down) { stageSelIdx = Math.min(12, stageSelIdx + 4); highlightStageSel(); AudioSys.menuMove(); }
      if (ev.confirm) stageSelActivate();
      else if (ev.back) backToMenu();
      return;
    }
    if (state === "paused") {
      if (ev.up) pauseSelect(pauseIdx - 1);
      if (ev.down) pauseSelect(pauseIdx + 1);
      if (ev.confirm) pauseActivate();
      else if (ev.back) togglePause(); // B = Esc：恢复
      return;
    }
    if (state === "clear" && ev.confirm) { startStage(stage + 1, "next"); return; }
    if (state === "over" && ev.confirm) { startStage(stage, "retry"); return; }
  }

  // 暂停菜单三项：继续 / 重新本关 / 返回菜单
  function pauseSelect(i) {
    pauseIdx = ((i % 3) + 3) % 3;
    const btns = [$("btn-resume"), $("btn-restart"), $("btn-quit")];
    for (let j = 0; j < btns.length; j++) btns[j].classList.toggle("selected", j === pauseIdx);
  }

  function pauseActivate() {
    if (pauseIdx === 0) togglePause();
    else if (pauseIdx === 1) startStage(stage, "retry");
    else backToMenu();
  }

  function toggleMute() {
    muted = AudioSys.toggle();
    localStorage.setItem("tank_muted", muted ? "1" : "0");
    $("btn-mute").textContent = muted ? "🔇" : "🔊";
  }

  function onGamepadChange(info) {
    const n = info.count;
    if (n > gpSeen) gamepadToast(n >= 2 ? "🎮 双手柄就绪 · ①→P2 / ②→P1"
      : mode === 2 ? "🎮 手柄已连接 · ①→P2" : "🎮 手柄已连接 · ①→P1");
    else if (n < gpSeen) gamepadToast("🎮 手柄已断开");
    gpSeen = n;
    refreshGamepadUi(n);
  }

  let gpTextCache = "";
  function refreshGamepadUi(n) {
    const row = $("gp-ctl"), text = $("gp-ctl-text");
    if (!row || !text) return;
    row.classList.toggle("hidden", n === 0);
    // 映射随模式变化：双人 ①→P2 / ②→P1，单人 ①→P1（syncHud 周期刷新保持最新）
    const t = n >= 2 ? "已连接 · ①→P2 / ②→P1"
      : mode === 2 ? "已连接 · ①→P2" : "已连接 · ①→P1";
    if (t !== gpTextCache) { gpTextCache = t; text.textContent = t; }
  }

  function gamepadToast(msg) {
    const t = $("gp-toast");
    if (!t) return;
    t.textContent = msg;
    t.classList.add("show");
    if (gpToastTimer) clearTimeout(gpToastTimer);
    gpToastTimer = setTimeout(() => { t.classList.remove("show"); gpToastTimer = 0; }, 2200);
  }

  // ---- 事件绑定 ----
  function bindEvents() {
    window.addEventListener("keydown", (e) => {
      keys[e.code] = true;
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) e.preventDefault();

      if (e.code === "KeyM") { toggleMute(); return; }
      if (e.code === "KeyP" || e.code === "Escape") {
        if (state === "stagesel" && e.code === "Escape") { backToMenu(); return; }
        togglePause();
        return;
      }

      if (state === "menu") {
        if (e.code === "ArrowUp" || e.code === "KeyW") { menuSelect(Math.max(0, menuIdx - 1)); AudioSys.menuMove(); }
        if (e.code === "ArrowDown" || e.code === "KeyS") { menuSelect(Math.min(2, menuIdx + 1)); AudioSys.menuMove(); }
        if (e.code === "ArrowLeft" || e.code === "KeyA") cycleDiff(-1);
        if (e.code === "ArrowRight" || e.code === "KeyD") cycleDiff(1);
        if (e.code === "Enter" || e.code === "Space") menuActivate(menuIdx);
        return;
      }
      if (state === "paused") {
        // 键盘导航暂停菜单（与手柄/鼠标一致）
        if (e.code === "ArrowUp" || e.code === "KeyW") { pauseSelect(pauseIdx - 1); AudioSys.menuMove(); }
        if (e.code === "ArrowDown" || e.code === "KeyS") { pauseSelect(pauseIdx + 1); AudioSys.menuMove(); }
        if (e.code === "Enter" || e.code === "Space") pauseActivate();
        return;
      }
      if (state === "stagesel") {
        if (e.code === "ArrowLeft" || e.code === "KeyA") { stageSelIdx = Math.max(0, stageSelIdx - 1); highlightStageSel(); AudioSys.menuMove(); }
        if (e.code === "ArrowRight" || e.code === "KeyD") { stageSelIdx = Math.min(12, stageSelIdx + 1); highlightStageSel(); AudioSys.menuMove(); }
        if (e.code === "ArrowUp" || e.code === "KeyW") { stageSelIdx = Math.max(0, stageSelIdx - 4); highlightStageSel(); AudioSys.menuMove(); }
        if (e.code === "ArrowDown" || e.code === "KeyS") { stageSelIdx = Math.min(12, stageSelIdx + 4); highlightStageSel(); AudioSys.menuMove(); }
        if (e.code === "Enter" || e.code === "Space") stageSelActivate();
        return;
      }
      if (state === "clear" && (e.code === "Enter" || e.code === "Space")) { startStage(stage + 1, "next"); return; }
      if (state === "over" && (e.code === "Enter" || e.code === "Space")) { startStage(stage, "retry"); return; }
    });
    window.addEventListener("keyup", (e) => { keys[e.code] = false; });

    // 失焦自动暂停 + 清空按键（防卡键）
    window.addEventListener("blur", () => {
      for (const k in keys) keys[k] = false;
      touchDir = -1; touchFire = false;
      if (state === "play") togglePause();
    });

    document.querySelectorAll(".menu-btn").forEach((b, i) => {
      b.addEventListener("mouseenter", () => menuSelect(i));
      b.addEventListener("click", () => menuActivate(+(b.dataset.mode)));
    });
    $("btn-next").addEventListener("click", () => startStage(stage + 1, "next"));
    $("btn-retry").addEventListener("click", () => startStage(stage, "retry"));
    $("btn-back").addEventListener("click", backToMenu);
    $("btn-home").addEventListener("click", backToMenu);
    $("btn-resume").addEventListener("click", togglePause);
    $("btn-restart").addEventListener("click", () => startStage(stage, "retry"));
    $("btn-pause").addEventListener("click", togglePause);
    $("btn-quit").addEventListener("click", backToMenu);
    ["btn-resume", "btn-restart", "btn-quit"].forEach((id, i) => {
      const b = $(id);
      if (b) b.addEventListener("mouseenter", () => pauseSelect(i));
    });
    $("btn-mute").addEventListener("click", toggleMute);
    $("btn-crt").addEventListener("click", () => {
      crtOn = !crtOn;
      localStorage.setItem("tank_crt", crtOn ? "1" : "0");
      $("crt-layer").classList.toggle("off", !crtOn);
      $("btn-crt").classList.toggle("active", crtOn);
    });

    // 难度行（点击切换）
    document.querySelectorAll(".diff-opt").forEach(b => {
      b.addEventListener("click", () => {
        if (b.dataset.diff !== diffKey) { setDiffKey(b.dataset.diff); AudioSys.menuSelect(); }
      });
    });

    // 音量滑杆
    const vol = $("vol-slider");
    if (vol) {
      vol.value = String(Math.round(volume * 100));
      vol.addEventListener("input", () => {
        const v = +vol.value;
        volume = Math.max(0, Math.min(1, isNaN(v) ? 0 : v / 100));
        localStorage.setItem("tank_vol", String(volume));
        AudioSys.setVolume(volume);
      });
    }
  }

  // ---- 初始化 ----
  function init() {
    Render.init($("board"));
    isTouch = (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) ||
               ("ontouchstart" in window);
    AudioSys.setMuted(muted);
    AudioSys.setVolume(volume);
    $("btn-mute").textContent = muted ? "🔇" : "🔊";
    $("crt-layer").classList.toggle("off", !crtOn);
    $("btn-crt").classList.toggle("active", crtOn);
    bindEvents();
    setupTouch();
    GamepadInput.init({ onChange: onGamepadChange }); // 手柄连接变化 → 提示与侧栏状态
    refreshGamepadUi(0);
    refreshDiffRow();
    menuSelect(0);
    // 菜单无 BGM；开局军号在进关时由 startBgm("battle") 播一次
    syncHud();
    last = Date.now();
    requestAnimationFrame(frame);
  }

  return {
    init,
    bulletHit,
    debug: () => ({
      get state() { return state; },
      get stage() { return stage; },
      get players() { return players; },
      get enemies() { return enemies; },
      get boss() { return boss; },
      get spawnQueue() { return spawnQueue; },
      get map() { return map; },
      get eagle() { return eagle; },
      get bossWarnTimer() { return bossWarnTimer; },
      get firedBullet() { return firedBullet; },
      get menuIdx() { return menuIdx; },
      get pauseIdx() { return pauseIdx; },
      get difficulty() { return diffKey; },
      get flowReady() { return !!flowDist; },
      flowDirAt: (cx, cy) => flowDir(cx, cy),
      get gamepads() { return GamepadInput.status(); },
      startStage: (n) => startStage(n, "retry"),
      startGame: (m) => startGame(m),
      backToMenu,
    }),
  };
})();

window.addEventListener("DOMContentLoaded", Game.init);
