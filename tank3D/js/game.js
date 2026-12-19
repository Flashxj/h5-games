// 坦克大战 · 主逻辑（固定时间步 / Boss 战 / 连击 / 关卡选择）
"use strict";

const Game = (() => {
  // ---- 状态 ----
  let mode = 1;                 // 1单人 2双人
  let state = "menu";           // menu / stagesel / shop / intro / play / paused / clear / over / ending
  let stage = 0;
  let map = [];
  let grass = [];
  let players = [];
  let enemies = [];
  let boss = null;
  let turrets = [];             // Boss 关固定炮台（不进 enemies，避免被当成杂兵）
  let mines = [];               // 召唤型后期布雷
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
  let endingTimer = 0;          // 结局字幕自动翻页
  let endingIdx = 0;
  let runEndless = false;       // 仅主菜单「无尽模式」为真；重试本关保留
  let firedBullet = false;
  let best = +(localStorage.getItem("tank3d_best") || localStorage.getItem("tank_best") || 1);
  let muted = localStorage.getItem("tank3d_muted") === "1"
    || (localStorage.getItem("tank3d_muted") === null && localStorage.getItem("tank_muted") === "1");
  let isTouch = false;
  let touchDir = -1, touchFire = false;
  let pauseIdx = 0;             // 暂停菜单选中项（手柄导航）
  let gpSeen = 0;               // 已见手柄数（连接提示去重）
  let gpToastTimer = 0;
  let runId = 0;                // 局次令牌：换关/回菜单时递增，作废跨局延时回调
  let flowDist = null;          // 敌军流场（到基地的 BFS 距离场）
  let flowTick = 0;
  let clearRun = null;          // 过关结算逐辆计数状态
  let shopSel = [0, 0];         // 各玩家商店选中下标
  let itemKeyPrev = [false, false];
  let itemPulse = [false, false];
  // 双人合体攻击：同列同步竖直开火 → 贯穿光束（详见 triggerFusionBeam）
  let comboAtkCd = 0;           // 冷却剩余帧
  let duoFireTick = [-1, -1];   // 各玩家最近一次「同列竖直开火」的帧号
  let duoFireX = [0, 0];        // 开火时的列中心（格坐标）
  // Boss 战 BGM：血量分层驱动（1 = 满血~2/3 · 2 = 2/3~1/3 · 3 = <1/3），0 = 停
  let bossMusTier = 0;
  let bossMusDelay = 0;         // Boss 登场后起乐倒计时（登场音效让路）
  let bossFight = null;         // 本关编制（bossFightOf）
  let bossDeployed = 1;         // 已落地的阶段编制（1 = 尚未刷炮台）
  let bossDeployWait = false;   // 冲刺中延后刷炮台，避免刷进冲锋路径

  // 难度选择（菜单 ←→ 切换，localStorage 持久化）
  const DIFF_KEYS = ["easy", "normal", "hard"];
  let diffKey = DIFF_KEYS.includes(localStorage.getItem("tank3d_diff") || localStorage.getItem("tank_diff"))
    ? (localStorage.getItem("tank3d_diff") || localStorage.getItem("tank_diff")) : "normal";
  const diffPreset = () => DIFFICULTY[diffKey] || DIFFICULTY.normal;
  const playerMaxHp = () => diffPreset().maxHp || CFG.PLAYER_MAX_HP || 3;
  const savedVol = parseFloat(localStorage.getItem("tank3d_vol") || localStorage.getItem("tank_vol"));
  let volume = isNaN(savedVol) ? 0.8 : Math.max(0, Math.min(1, savedVol));

  const $ = (id) => document.getElementById(id);
  const WEAPON_NAMES = ["标准", "速射", "双发", "穿甲"];
  const TYPE_NAMES = { 1: "轻型", 2: "快速", 3: "重炮", 4: "装甲" };
  const BOSS_KIND_NAMES = ["冲撞型", "召唤型", "弹幕型"];
  const BOSS_PHASE_NAMES = ["", "一层 · 本体战", "二层 · 炮台就位", "三层 · 决战"];
  const BOSS_WARN_TEXT = [
    "⚠ 冲锋重坦逼近 ⚠", "⚠ 召唤要塞逼近 ⚠", "⚠ 弹幕君主逼近 ⚠",
  ];
  const ENDING_MS = 3200;
  const ENDING_LINES = [
    { title: "硝烟散去", body: "第三十六道防线守住了。基地的老鹰还在。" },
    { title: "巨兽倒下", body: "铁蹄停了，祭坛碎了，弹幕散进夜里。" },
    { title: "旗帜归位", body: "旗帜插回鹰巢。这场战役结束了。" },
    { title: "引擎未歇", body: "地平线外还有引擎声。无尽模式已出现在主菜单。" },
  ];

  function stageTitle(n) {
    if (n >= STAGES.length) return "无尽 " + (n - STAGES.length + 1);
    return "第 " + (n + 1) + " 关";
  }
  function bestTitle() {
    return best > STAGES.length ? "已通关" : ("第 " + best + " 关");
  }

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
  const KEYMAP_P1 = { up: "KeyW", down: "KeyS", left: "KeyA", right: "KeyD", fire: "Space", item: "KeyF" };
  const KEYMAP_P2 = { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", fire: "Enter", item: "Digit0" };
  const SHOP_ORDER = [
    "heal", "helmet", "boot", "ship", "rapid", "star", "timer",
    "wall", "emp", "heli", "bomb", "life",
  ];
  const PU_SHORT = {
    star: "火力", helmet: "护盾", bomb: "清场", timer: "冻结",
    wall: "钢墙", life: "加命", boot: "疾行", heal: "维修",
    emp: "电磁", heli: "直升机", rapid: "连射", ship: "轮船",
  };

  // 手柄槽位映射：
  // 单人：① → P1
  // 双人且双手柄：① → P1 · ② → P2
  // 双人仅一只手柄：① → P2（P1 留给键盘，避免挤占）
  function padSlotOf(playerIdx) {
    if (mode !== 2) return 0;
    const n = GamepadInput.count(); // 无对象分配（双人时每 tick 每名玩家都会调用）
    if (n >= 2) return playerIdx;
    return playerIdx === 1 ? 0 : -1;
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
    runEndless = false;
    players = [];
    AudioSys.unlock();
    startStage(0, "new");
  }

  function startStage(n, kind) {
    runId++;
    if (kind === "new") players = [];
    if (kind === "retry") {
      for (const p of players) if (p) {
        p.lives = diffPreset().lives;
        p.level = 0;
        p.boostTimer = 0;
        p.rapidTimer = 0;
        p.ship = false;
        p.heliT = 0; // 重开本关：直升机变身不保留
        p.maxHp = playerMaxHp();
        p.hp = p.maxHp;
      }
    }
    clearRun = null;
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
    turrets = [];
    mines = [];
    bossFight = isBossStage(n) ? bossFightOf(n) : null;
    bossDeployed = 1;
    bossDeployWait = false;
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
    comboAtkCd = 0;
    duoFireTick = [-1, -1];
    bossMusTier = 0;
    bossMusDelay = 0;
    for (let i = 1; i <= mode; i++) spawnPlayer(i);

    if (introTimer) clearTimeout(introTimer);
    if (endingTimer) { clearTimeout(endingTimer); endingTimer = 0; }
    $("boss-warn").classList.add("hidden");
    const meta = stageMeta(n);
    const banner = $("banner-stage");
    if (banner) banner.textContent = stageTitle(n);
    $("intro-name").textContent = meta.name;
    $("intro-sub").textContent = meta.sub + (meta.boss ? " · BOSS 关" : "");
    openShop();
  }

  function openShop() {
    state = "shop";
    AudioSys.stopBgm();
    shopSel = [0, 0];
    if (introTimer) { clearTimeout(introTimer); introTimer = 0; }
    hideAllExcept("ov-shop");
    refreshShopUi();
    syncHud();
    resetPageScroll();
  }

  function beginIntro() {
    state = "intro";
    AudioSys.startBgm("battle");
    hideAllExcept("ov-intro");
    resetPageScroll();
    if (introTimer) clearTimeout(introTimer);
    introTimer = setTimeout(() => {
      introTimer = 0;
      if (state !== "intro") return;
      state = "play";
      syncHud();
      // 横幅淡出而不是瞬间消失：战场由虚化渐变到清晰，淡完由 hideAllExcept 真正隐藏
      hideAllExcept(null, CFG.OVERLAY_FADE_MS);
    }, CFG.INTRO_HOLD_MS);
    syncHud();
  }

  function confirmShop() {
    if (state !== "shop") return;
    beginIntro();
  }

  function buyShopItem(playerIdx, kind) {
    const p = players[playerIdx];
    if (!p || !kind) return false;
    const price = (CFG.SHOP_PRICES && CFG.SHOP_PRICES[kind]) || 0;
    if (price <= 0) return false;
    if (!p.bag) p.bag = [];
    if (p.bag.length >= (CFG.BAG_SLOTS || 3)) return false;
    if (p.score < price) return false;
    p.score -= price;
    p.bag.push(kind);
    AudioSys.shopBuy();
    refreshShopUi();
    syncHud();
    return true;
  }

  function shopIconURL(kind) {
    if (typeof Tanks3D !== "undefined" && Tanks3D.powerupIconURL) return Tanks3D.powerupIconURL(kind, 72);
    return "";
  }

  function shopBuyFor(playerIdx) {
    if (state !== "shop") return;
    const sel = shopSel[playerIdx] || 0;
    const kind = SHOP_ORDER[sel];
    if (!buyShopItem(playerIdx, kind)) AudioSys.steel();
  }

  // 商店网格列数：单人 6×2、双人 4×3；窄屏统一 4 列保证触控目标够大。
  // CSS 只作兜底，实际列数由 buildShopPanel 写入内联样式，这里用同一换算移动光标。
  function shopCols() {
    if (mode === 2) return 4;
    const narrow = typeof window.innerWidth === "number" && window.innerWidth < 720;
    return narrow ? 4 : 6;
  }

  // 页面若被滚轮连锁 / 小屏拖到下方，打开商店与开战时把页面拉回顶部，
  // 保证战场（含顶栏）完整可见，不必再手动上拉。
  // 支持平滑滚动的浏览器用滑动而不是瞬跳（开战时页面猛地一跳也像在闪）
  function resetPageScroll() {
    if (typeof window.scrollTo !== "function") return;
    const de = document.documentElement;
    const smooth = !!(de && de.style && "scrollBehavior" in de.style);
    if (smooth) window.scrollTo({ top: 0, left: 0, behavior: "smooth" });
    else window.scrollTo(0, 0);
  }

  function moveShopSel(playerIdx, delta, vertical) {
    const cols = shopCols();
    const max = SHOP_ORDER.length - 1;
    let s = shopSel[playerIdx] || 0;
    if (vertical) s = Math.max(0, Math.min(max, s + delta * cols));
    else s = Math.max(0, Math.min(max, s + delta));
    shopSel[playerIdx] = s;
    highlightShopSel(playerIdx);
  }

  function highlightShopSel(playerIdx) {
    const panel = $("shop-panel-" + playerIdx);
    if (!panel) return;
    const nodes = panel.querySelectorAll(".shop-item");
    const sel = shopSel[playerIdx] || 0;
    for (let i = 0; i < nodes.length; i++) nodes[i].classList.toggle("selected", i === sel);
  }

  function buildShopPanel(playerIdx) {
    const p = players[playerIdx];
    const panel = document.createElement("div");
    panel.className = "shop-panel p" + (playerIdx + 1);
    panel.id = "shop-panel-" + playerIdx;

    const head = document.createElement("div");
    head.className = "shop-panel-head";
    const bagLen = (p && p.bag) ? p.bag.length : 0;
    head.innerHTML = `<span class="who">玩家${playerIdx + 1}</span>`
      + `<span class="sc">得分 <b>${p ? p.score : 0}</b></span>`
      + `<span class="bg">背包 ${bagLen}/${CFG.BAG_SLOTS || 3}</span>`;
    panel.appendChild(head);

    const grid = document.createElement("div");
    grid.className = "shop-grid";
    grid.style.gridTemplateColumns = "repeat(" + shopCols() + ", 1fr)";
    const full = bagLen >= (CFG.BAG_SLOTS || 3);
    const sel = shopSel[playerIdx] || 0;
    for (let i = 0; i < SHOP_ORDER.length; i++) {
      const kind = SHOP_ORDER[i];
      const price = (CFG.SHOP_PRICES && CFG.SHOP_PRICES[kind]) || 0;
      const can = p && !full && p.score >= price;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "shop-item" + (i === sel ? " selected" : "") + (can ? "" : " disabled");
      btn.dataset.idx = String(i);
      const icon = shopIconURL(kind);
      btn.innerHTML = (icon ? `<img class="ic" src="${icon}" alt="">` : "")
        + `<span class="nm">${PU_SHORT[kind] || kind}</span>`
        + `<span class="pr">${price}</span>`;
      btn.addEventListener("mouseenter", () => {
        shopSel[playerIdx] = i;
        highlightShopSel(playerIdx);
      });
      btn.addEventListener("click", () => {
        shopSel[playerIdx] = i;
        shopBuyFor(playerIdx);
      });
      grid.appendChild(btn);
    }
    panel.appendChild(grid);

    const bagRow = document.createElement("div");
    bagRow.className = "shop-bag-row";
    for (let s = 0; s < (CFG.BAG_SLOTS || 3); s++) {
      const slot = document.createElement("i");
      slot.className = "shop-bag-slot";
      const kind = p && p.bag && p.bag[s];
      if (kind) {
        slot.classList.add("filled");
        const url = shopIconURL(kind);
        if (url) slot.innerHTML = `<img src="${url}" alt="">`;
        else slot.textContent = PU_SHORT[kind] || kind;
      }
      bagRow.appendChild(slot);
    }
    panel.appendChild(bagRow);
    return panel;
  }

  function refreshShopUi() {
    const root = $("shop-panels");
    if (!root) return;
    root.className = "shop-panels" + (mode === 2 ? " duo" : " solo");
    root.innerHTML = "";
    for (let i = 0; i < mode; i++) root.appendChild(buildShopPanel(i));
    const hint = $("shop-hint");
    if (hint) {
      hint.textContent = mode === 2
        ? "P1：WASD/手柄① · 空格或A购买　P2：方向键/手柄② · 回车或A购买　Esc/B 开战"
        : "WASD / 手柄选择 · 空格或A购买 · Esc/B 开战";
    }
  }

  function spawnPlayer(idx) {
    const cx = idx === 1 ? 8 : 16;
    if (!players[idx - 1]) {
      players[idx - 1] = new Tank(idx === 1 ? "p1" : "p2", cx, 24, 0);
      players[idx - 1].lives = diffPreset().lives;
      players[idx - 1].score = CFG.SHOP_START_SCORE || 0;
    } else {
      const p = players[idx - 1];
      Object.assign(p, { cx, cy: 24, dir: 0, alive: true, spawnFx: 30, cooldown: 0, onWater: false });
      p.bullets = [];
    }
    const p = players[idx - 1];
    p.maxHp = playerMaxHp();
    p.hp = p.maxHp;
    p.shield = CFG.SHIELD_TIME;
    p.heliT = 0; // 新关 / 重生都以坦克形态出场
  }

  // 标题屏（主菜单打开）时给 body 打标：顶栏的 logo / 难度 / 最远进度在菜单卡里都有，
  // CSS 据此整条隐藏顶栏，避免同屏重复；离开菜单即恢复
  function setMenuOpen(on) {
    if (document.body && document.body.classList) document.body.classList.toggle("menu-open", on);
  }

  // ---- 遮罩层切换（切换时底色 / 虚化保持连续，不闪）----
  const OVERLAYS = ["ov-menu", "ov-stages", "ov-shop", "ov-intro", "ov-pause", "ov-clear", "ov-over", "ov-ending"];
  const fadeTimers = {};
  function cancelFade(ov) {
    if (fadeTimers[ov]) { clearTimeout(fadeTimers[ov]); delete fadeTimers[ov]; }
  }
  // 遮罩退场：加 leaving（CSS 淡出，且不拦截触控），ms 毫秒后再真正 hidden。
  // 用于开场横幅结束 / 继续游戏：战场从虚化渐变到清晰，而不是瞬间 display:none 闪一下
  function fadeOutOverlay(ov, ms) {
    const el = $(ov);
    if (!el) return;
    cancelFade(ov);
    el.classList.add("leaving");
    fadeTimers[ov] = setTimeout(() => {
      delete fadeTimers[ov];
      el.classList.add("hidden");
      el.classList.remove("leaving");
    }, ms);
  }
  // id 为 null 隐藏全部；fadeMs > 0 且 id 为 null 时，当前显示的遮罩淡出后再隐藏（回到战斗）。
  // 遮罩 → 遮罩（菜单→商店、过关→商店、选关→菜单…）时新遮罩加 no-fade 不再做 fadeIn：
  // 两张遮罩底色和虚化相同，从全透明淡入反而会先露出清晰战场再变暗，像闪一下。
  // 开场横幅例外：它自带 thinIn，底色从商店的深色过渡到浅色
  function hideAllExcept(id, fadeMs) {
    const fade = id === null && fadeMs > 0;
    // 先记录切换前显示着的遮罩（必须在改动之前算，否则结果取决于遍历顺序）
    const shown = OVERLAYS.filter(ov => {
      const el = $(ov);
      return !!el && !el.classList.contains("hidden");
    });
    const fromOverlay = shown.length > 0;
    for (const ov of OVERLAYS) {
      const el = $(ov);
      if (!el) continue;
      cancelFade(ov);
      el.classList.remove("leaving");
      const keep = ov === id || (fade && shown.includes(ov));
      el.classList.toggle("hidden", !keep);
      el.classList.toggle("no-fade", ov === id && fromOverlay && ov !== "ov-intro");
    }
    if (fade) for (const ov of shown) fadeOutOverlay(ov, fadeMs);
    setMenuOpen(id === "ov-menu");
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
    e.maxHp = e.hp;
    enemies.push(e);
    AudioSys.spawn();
    return e;
  }

  function spawnEnemy() {
    if (spawnQueue.length === 0) return;
    let spawning = 0;
    for (let i = 0; i < enemies.length; i++) if (enemies[i].spawnFx > 0) spawning++;
    if (spawning >= 2) return;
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
    e.phase = 1;
    e.chargeRepeat = false;
    enemies.push(e);
    boss = e;
    bossFight = bossFightOf(stage);
    bossDeployed = 1;
    bossDeployWait = false;
    turrets = [];
    mines = [];
    FX.explosion(13, 2, true, "#c04a55");
    AudioSys.bossAppear();
    bossMusTier = 1;
    bossMusDelay = 55; // 约 0.9s：登场音效收尾后进入 Boss 战 BGM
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
    if (e.moved && onIce(e)) e.slideDir = e.dir;
    else e.slideDir = -1;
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
    // 冲锋碾碎路径上的炮台
    for (let i = 0; i < turrets.length; i++) {
      const u = turrets[i];
      if (!u.alive) continue;
      if (nx < u.cx + 1 && nx + 2 > u.cx && ny < u.cy + 1 && ny + 2 > u.cy) {
        destroyTurret(u, 0);
      }
    }
    e.cx = nx; e.cy = ny;
    e.frame++;
    return true;
  }

  function bossAI(e) {
    if (e.spawnFx > 0) return;
    const enraged = e.phase >= 3;
    const kind = e.bossKind || 0;
    const extras = (bossFight && bossFight.extras) || [];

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
          if (!p || !p.alive || p.shield > 0 || p.heliT > 0) continue; // 空中直升机碾不到
          if (Math.abs(p.cx - e.cx) < 1.4 && Math.abs(p.cy - e.cy) < 1.4) killPlayer(p);
        }
        if (!ok || e.chargeT <= 0) {
          // 后期冲撞：第一次冲刺结束后立刻接第二次短预警
          if (enraged && extras.indexOf("doubleCharge") >= 0 && !e.chargeRepeat) {
            e.chargeRepeat = true;
            const tgt2 = nearestPlayer(e) || eagle;
            e.chargeDir = dirToward(e, tgt2.cx, tgt2.cy, 2);
            e.dir = e.chargeDir;
            e.chargeState = 1;
            e.chargeT = 28;
            AudioSys.chargeWarn();
            FX.text(e.cx + 1, e.cy - 0.6, "!!", "#ff6050", 14);
            return;
          }
          e.chargeRepeat = false;
          e.chargeState = 0;
          e.bossChargeTimer = enraged ? 260 : 380;
          flushBossDeploy();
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
        const boosted = enraged && extras.indexOf("summonBoost") >= 0;
        e.bossSummonTimer = boosted ? 280 : (enraged ? 400 : 580);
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
          const dirs = (enraged && extras.indexOf("ring4") >= 0)
            ? [k, (k + 2) % 8, (k + 4) % 8, (k + 6) % 8]
            : [k, (k + 4) % 8];
          e.fireRing(CFG.BULLET_SPEED * 0.55 * diff.bullet, dirs, 1);
          FX.ring(e.cx + 1, e.cy + 1, 0.5);
        }
      }
    }
  }

  // ---- 移动与碰撞 ----
  function canOccupy(tank, nx, ny) {
    const s = tank.size || 1;
    // 仅浮点容差；通道手感不靠缩小碰撞盒（避免车身穿进墙）
    const m = CFG.HITBOX_INSET != null ? CFG.HITBOX_INSET : 0.04;
    const x0 = Math.floor(nx + m), x1 = Math.ceil(nx + s - m) - 1;
    const y0 = Math.floor(ny + m), y1 = Math.ceil(ny + s - m) - 1;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (map[y] === undefined || map[y][x] === undefined) return false;
        const t = map[y][x];
        if (t === 1 || t === 2 || t === 6 || t === 9) return false;
        if (t === 3 && !(tank.isPlayer() && tank.ship)) return false; // 轮船：玩家可渡水
      }
    }
    for (let i = 0; i < turrets.length; i++) {
      const u = turrets[i];
      if (!u.alive) continue;
      const dx = (nx + s / 2) - (u.cx + 0.5);
      const dy = (ny + s / 2) - (u.cy + 0.5);
      if (Math.abs(dx) < (s + 1) / 2 - 0.08 && Math.abs(dy) < (s + 1) / 2 - 0.08) return false;
    }
    for (const o of allTanks()) {
      if (o === tank || !o.alive || o.heliT > 0) continue; // 飞行中的直升机在空中，不占地面
      const os = o.size || 1;
      const dx = (nx + s / 2) - (o.cx + os / 2);
      const dy = (ny + s / 2) - (o.cy + os / 2);
      if (Math.abs(dx) < (s + os) / 2 - 0.08 && Math.abs(dy) < (s + os) / 2 - 0.08) return false;
    }
    return true;
  }

  // 全部坦克列表。canOccupy（每次移动最多 7 次探测）和 bulletHit（每发子弹每个子步）每 tick 高频调用，
  // 原先每次 [...enemies] 都新建数组；现在复用同一缓冲——返回值只能立即遍历，不要保存引用
  const _allTanks = [];
  function allTanks() {
    _allTanks.length = 0;
    for (let i = 0; i < enemies.length; i++) _allTanks.push(enemies[i]);
    for (let i = 0; i < players.length; i++) if (players[i]) _allTanks.push(players[i]);
    return _allTanks;
  }
  const PLAYER_IDX = [1, 2]; // 复用的下标表，避免每 tick 的 [1, 2] 字面量

  function tanksAt(cx, cy) {
    // 飞行中的直升机不算占位：敌人可从其下方出生 / 被召唤
    const hit = allTanks().filter(t => t.alive && !(t.heliT > 0) && Math.abs(t.cx - cx) < 1 && Math.abs(t.cy - cy) < 1);
    for (let i = 0; i < turrets.length; i++) {
      const u = turrets[i];
      if (u.alive && Math.abs(u.cx - cx) < 1 && Math.abs(u.cy - cy) < 1) hit.push(u);
    }
    return hit;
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
    // 转角磁吸：碰撞保持贴格，不靠缩盒；贴墙前进时若对齐整数格后能通过，则侧滑吸入通道
    if (assist) {
      const axis = (dir === 0 || dir === 2) ? "x" : "y";
      const cur = axis === "x" ? tank.cx : tank.cy;
      const range = CFG.ASSIST_RANGE != null ? CFG.ASSIST_RANGE : 0.42;
      const maxNudge = Math.max(speed * 4, CFG.ASSIST_NUDGE != null ? CFG.ASSIST_NUDGE : 0.24);
      const targets = [Math.round(cur), Math.floor(cur), Math.ceil(cur)]
        .filter((t, i, arr) => arr.indexOf(t) === i)
        .filter((t) => {
          const dist = Math.abs(t - cur);
          return dist >= 0.008 && dist <= range;
        })
        .sort((a, b) => Math.abs(a - cur) - Math.abs(b - cur));
      for (const tgt of targets) {
        // 先探测：完全对齐后能否前进——只有通道真能过才磁吸，避免乱蹭墙
        const px = axis === "x" ? tgt : tank.cx;
        const py = axis === "y" ? tgt : tank.cy;
        if (!canOccupy(tank, px + d.x * speed, py + d.y * speed)) continue;

        const sx = tank.cx, sy = tank.cy;
        const nudge = Math.sign(tgt - cur) * Math.min(Math.abs(tgt - cur), maxNudge);
        const nx = axis === "x" ? cur + nudge : tank.cx;
        const ny = axis === "y" ? cur + nudge : tank.cy;
        if (!canOccupy(tank, nx, ny)) continue;
        tank.cx = nx;
        tank.cy = ny;
        // 已对齐或足够近时顺带前进；否则先保留侧滑进度，下几帧继续吸入
        if (attemptMove(tank, d, speed)) return true;
        tank.moved = true;
        tank.frame++;
        return true;
      }
    }
    return false;
  }

  // 冰面：车体中心格为地形 5
  function onIce(tank) {
    if (!tank || !tank.alive) return false;
    const s = tank.size || 1;
    const x = Math.floor(tank.cx + s / 2);
    const y = Math.floor(tank.cy + s / 2);
    return !!(map[y] && map[y][x] === 5);
  }

  // 水面：车体中心格为地形 3（轮船渡水）
  function onWater(tank) {
    if (!tank || !tank.alive) return false;
    const s = tank.size || 1;
    const x = Math.floor(tank.cx + s / 2);
    const y = Math.floor(tank.cy + s / 2);
    return !!(map[y] && map[y][x] === 3);
  }

  // 无输入时沿 slideDir 继续滑行；撞墙或离冰则清除惯性
  function applyIceSlide(tank, speed, assist) {
    if (!tank || tank.slideDir < 0 || !onIce(tank)) {
      if (tank) tank.slideDir = -1;
      return false;
    }
    const moved = tryMove(tank, tank.slideDir, speed, !!assist);
    if (!moved || !onIce(tank)) tank.slideDir = -1;
    return moved;
  }

  // ---- 武装直升机：空中飞行 ----
  // 无视一切地形与坦克，只被最外圈钢墙（地图边界）拦住；不做转角磁吸、不受冰面影响
  function flyMove(t, dir, speed) {
    const d = DIRS[dir];
    t.dir = dir;
    t.moved = false;
    t.slideDir = -1;
    const s = t.size || 1;
    const nx = Math.max(1, Math.min(CFG.COLS - 1 - s, t.cx + d.x * speed));
    const ny = Math.max(1, Math.min(CFG.ROWS - 1 - s, t.cy + d.y * speed));
    if (Math.abs(nx - t.cx) > 1e-6 || Math.abs(ny - t.cy) > 1e-6) {
      t.cx = nx;
      t.cy = ny;
      t.moved = true;
      t.frame++;
    }
    return t.moved;
  }

  // 直升机能否在格 (tx,ty) 落地：复用坦克通行规则（地形 / 轮船渡水 / 不与其他坦克重叠），另排除老鹰基地区
  function heliCanLand(p, tx, ty) {
    const s = p.size || 1;
    if (tx < 1 || ty < 1 || tx + s > CFG.COLS - 1 || ty + s > CFG.ROWS - 1) return false;
    if (tx < eagle.cx + 2 && tx + s > eagle.cx && ty < eagle.cy + 2 && ty + s > eagle.cy) return false;
    return canOccupy(p, tx, ty);
  }

  // 变身结束：若下方不可通行（砖 / 钢 / 水 / 被坦克占据），从中心格 BFS 找最近可落地格原地降落
  function landHeli(p) {
    AudioSys.heliLand();
    const sx = Math.floor(p.cx + (p.size || 1) / 2);
    const sy = Math.floor(p.cy + (p.size || 1) / 2);
    let lx = -1, ly = -1;
    if (heliCanLand(p, sx, sy)) {
      lx = sx; ly = sy;
    } else {
      const W = CFG.COLS, H = CFG.ROWS;
      const seen = new Uint8Array(W * H);
      const q = [sx, sy];
      seen[sy * W + sx] = 1;
      for (let h = 0; h < q.length && lx < 0; h += 2) {
        const x = q[h], y = q[h + 1];
        for (const dv of DIRS) {
          const nx = x + dv.x, ny = y + dv.y;
          if (nx < 1 || ny < 1 || nx >= W - 1 || ny >= H - 1) continue;
          const i = ny * W + nx;
          if (seen[i]) continue;
          seen[i] = 1;
          if (heliCanLand(p, nx, ny)) { lx = nx; ly = ny; break; }
          q.push(nx, ny);
        }
      }
    }
    if (lx < 0) { // 兜底：全图无空地（理论不会发生）→ 回出生点
      lx = p.kind === "p1" ? 8 : 16;
      ly = 24;
    }
    p.cx = lx;
    p.cy = ly;
    p.slideDir = -1;
    FX.ring(lx + 0.5, ly + 0.5, 0.7);
    FX.text(lx + 0.5, ly, "落地", "#ffd23f", 11);
  }

  function bossExtra(name) {
    return !!(bossFight && bossFight.extras && bossFight.extras.indexOf(name) >= 0);
  }

  function turretCellFree(x, y) {
    if (x < 1 || y < 1 || x >= CFG.COLS - 1 || y >= CFG.ROWS - 1) return false;
    const t = map[y] && map[y][x];
    if (t !== 0 && t !== 4 && t !== 5) return false;
    if (x >= eagle.cx - 1 && x <= eagle.cx + 2 && y >= eagle.cy - 1 && y <= eagle.cy + 1) return false;
    if (y <= 3 && x >= 11 && x <= 14) return false; // Boss 出生净空
    for (let i = 0; i < turrets.length; i++) {
      if (turrets[i].alive && turrets[i].cx === x && turrets[i].cy === y) return false;
    }
    for (const o of allTanks()) {
      if (!o.alive || o.heliT > 0) continue;
      const s = o.size || 1;
      if (x >= Math.floor(o.cx) && x < Math.ceil(o.cx + s) && y >= Math.floor(o.cy) && y < Math.ceil(o.cy + s)) return false;
    }
    return true;
  }

  // 首选格被占时，从近到远找可放炮台的空地
  function findTurretCell(px, py) {
    if (turretCellFree(px, py)) return [px, py];
    for (let r = 1; r <= 6; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          if (turretCellFree(px + dx, py + dy)) return [px + dx, py + dy];
        }
      }
    }
    return null;
  }

  function spawnTurrets(spots) {
    if (!spots || !spots.length) return;
    let n = 0;
    for (let i = 0; i < spots.length; i++) {
      const cell = findTurretCell(spots[i][0], spots[i][1]);
      if (!cell) continue;
      const u = new Turret(cell[0], cell[1]);
      turrets.push(u);
      FX.explosion(cell[0] + 0.5, cell[1] + 0.5, false, "#c04a55");
      n++;
    }
    if (n > 0) {
      AudioSys.turretDeploy();
      FX.text(13, 4, "炮台就位", "#ff9a80", 13);
    }
  }

  function destroyTurret(u, pIdx) {
    if (!u || !u.alive) return;
    u.alive = false;
    u.hp = 0;
    FX.explosion(u.cx + 0.5, u.cy + 0.5, true, "#c04a55");
    AudioSys.turretDown();
    if (pIdx) {
      const p = players[pIdx - 1];
      if (p) {
        const pts = CFG.TURRET_SCORE || 200;
        p.score += pts;
        FX.score(u.cx + 0.5, u.cy + 0.5, pts);
      }
    }
    syncHud();
  }

  function wipeTurrets() {
    for (let i = 0; i < turrets.length; i++) {
      if (turrets[i].alive) destroyTurret(turrets[i], 0);
    }
    mines.length = 0;
  }

  function hitTurret(u, b) {
    if (!u.alive || u.spawnFx > 0) return;
    u.hp -= b.power >= 2 ? 2 : 1;
    u.hitFlash = 5;
    FX.hit(b.x, b.y);
    AudioSys.hit();
    if (u.hp <= 0) destroyTurret(u, b.owner === "player" ? ownerIdx(b) : 0);
  }

  function spawnMines() {
    const spots = [];
    for (let i = 0; i < turrets.length && spots.length < 2; i++) {
      const u = turrets[i];
      if (!u.alive) continue;
      const cand = [[u.cx + 1, u.cy], [u.cx - 1, u.cy], [u.cx, u.cy + 1], [u.cx, u.cy - 1]];
      for (let k = 0; k < cand.length && spots.length < 2; k++) {
        const x = cand[k][0], y = cand[k][1];
        if (!turretCellFree(x, y)) continue;
        let used = false;
        for (let m = 0; m < mines.length; m++) if (mines[m].cx === x && mines[m].cy === y) used = true;
        if (used) continue;
        spots.push([x, y]);
      }
    }
    for (let i = 0; i < spots.length; i++) {
      mines.push({ cx: spots[i][0], cy: spots[i][1], life: CFG.MINE_LIFE || 480 });
      FX.ring(spots[i][0] + 0.5, spots[i][1] + 0.5, 0.45);
    }
    if (spots.length) FX.text(13, 5, "地雷!", "#ffb347", 12);
  }

  function volleyTurrets() {
    const spd = CFG.BULLET_SPEED * 0.7 * diff.bullet;
    for (let i = 0; i < turrets.length; i++) {
      const u = turrets[i];
      if (!u.alive) continue;
      u.cooldown = 0;
      u.spawnFx = 0;
      const tgt = nearestPlayer(u);
      if (tgt) u.dir = dirToward(u, tgt.cx, tgt.cy, 1);
      if (u.fire(spd)) u.cooldown = (boss && boss.phase >= 3) ? (CFG.TURRET_FIRE_P3 || 58) : (CFG.TURRET_FIRE_P2 || 96);
    }
  }

  function onEnterBossPhase(phase) {
    if (phase === 2) {
      spawnTurrets(bossFight && bossFight.turrets2);
    } else if (phase === 3) {
      if (boss) {
        FX.text(boss.cx + 1, boss.cy, "狂暴模式!", "#ff6050", 13);
        FX.explosion(boss.cx + 1, boss.cy + 1, false, "#ff6050");
      }
      AudioSys.enrage();
      GamepadInput.rumble("all", 350, 0.5, 1);
      if (bossExtra("mines")) spawnMines();
      if (bossExtra("volley")) volleyTurrets();
    }
  }

  function flushBossDeploy() {
    if (!boss || !boss.alive || boss.dying > 0) return;
    if (boss.chargeState === 1 || boss.chargeState === 2) {
      bossDeployWait = true;
      return;
    }
    bossDeployWait = false;
    while (bossDeployed < boss.phase) {
      bossDeployed++;
      onEnterBossPhase(bossDeployed);
    }
  }

  function syncBossPhase(t) {
    if (!t || t.hp <= 0) return;
    const r = t.hp / t.maxHp;
    const want = r <= (CFG.BOSS_PHASE3_HP || 1 / 3) ? 3 : r <= (CFG.BOSS_PHASE2_HP || 2 / 3) ? 2 : 1;
    if (want > t.phase) t.phase = want;
    flushBossDeploy();
  }

  function updateTurrets() {
    const gap = (boss && boss.phase >= 3) ? (CFG.TURRET_FIRE_P3 || 58) : (CFG.TURRET_FIRE_P2 || 96);
    const spd = CFG.BULLET_SPEED * 0.72 * diff.bullet;
    for (let i = 0; i < turrets.length; i++) {
      const u = turrets[i];
      if (u.alive && u.spawnFx <= 0 && freezeTimer <= 0) {
        u.turnT--;
        if (u.turnT <= 0) {
          u.turnT = CFG.TURRET_TURN || 8;
          const tgt = nearestPlayer(u);
          if (tgt) u.dir = dirToward(u, tgt.cx, tgt.cy, 1);
        }
        if (u.cooldown <= 0) {
          if (u.fire(spd)) u.cooldown = gap;
        }
      }
      u.updateBullets();
    }
    let alive = 0;
    for (let i = 0; i < turrets.length; i++) {
      const u = turrets[i];
      if (u.alive || u.bullets.length > 0) turrets[alive++] = u;
    }
    turrets.length = alive;
  }

  function updateMines() {
    for (let i = 0; i < mines.length; i++) {
      const m = mines[i];
      m.life--;
      if (m.life <= 0) {
        FX.explosion(m.cx + 0.5, m.cy + 0.5, false, "#ffb347");
        mines[i] = null;
        continue;
      }
      for (let p = 0; p < players.length; p++) {
        const pl = players[p];
        if (!pl || !pl.alive || pl.shield > 0 || pl.heliT > 0 || pl.spawnFx > 0) continue;
        if (pl.cx < m.cx + 1 && pl.cx + 1 > m.cx && pl.cy < m.cy + 1 && pl.cy + 1 > m.cy) {
          pl.hp -= CFG.MINE_DMG || 1;
          pl.hitFlash = 5;
          FX.explosion(m.cx + 0.5, m.cy + 0.5, false, "#ffb347");
          AudioSys.hit();
          mines[i] = null;
          if (pl.hp <= 0) { pl.hp = 0; killPlayer(pl); }
          else syncHud();
          break;
        }
      }
    }
    let n = 0;
    for (let i = 0; i < mines.length; i++) if (mines[i] && mines[i].life > 0) mines[n++] = mines[i];
    mines.length = n;
  }

  // ---- 子弹碰撞（Bullet.update 回调）----
  const _otherBullets = []; // 子弹对撞用的复用缓冲
  function collectLiveBullets(list, except) {
    for (let i = 0; i < list.length; i++) {
      const ob = list[i];
      if (ob !== except && !ob.dead) _otherBullets.push(ob);
    }
  }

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
      if (!t.alive || t.spawnFx > 0 || t.dying > 0 || t.heliT > 0) continue; // 空中直升机：地面弹道打不到
      const s = t.size || 1;
      // 火力等级缩碰撞盒：车体视觉随等级增大，低等级目标更小（L3 与原版一致）
      const inset = t.isPlayer() ? (1 - ((CFG.TANK_LEVEL_SCALES && CFG.TANK_LEVEL_SCALES[t.level]) || 1)) / 2 : 0;
      if (b.x > t.cx + inset && b.x < t.cx + s - inset && b.y > t.cy + inset && b.y < t.cy + s - inset) {
        if (b.owner === "enemy" && t.isEnemy()) continue;
        if (b.owner === "player" && t.isPlayer()) continue;
        b.dead = true;
        hitTank(t, b);
        return;
      }
    }
    if (b.owner === "player") {
      for (let i = 0; i < turrets.length; i++) {
        const u = turrets[i];
        if (!u.alive || u.spawnFx > 0) continue;
        if (b.x > u.cx && b.x < u.cx + 1 && b.y > u.cy && b.y < u.cy + 1) {
          b.dead = true;
          hitTurret(u, b);
          return;
        }
      }
    }
    // 子弹对撞：收集其它在飞子弹到复用缓冲（每发子弹每个子步都会走到这里，不能每次新建数组）
    _otherBullets.length = 0;
    for (let i = 0; i < enemies.length; i++) collectLiveBullets(enemies[i].bullets, b);
    for (let i = 0; i < turrets.length; i++) collectLiveBullets(turrets[i].bullets, b);
    for (let i = 0; i < players.length; i++) {
      if (players[i]) collectLiveBullets(players[i].bullets, b);
    }
    for (let i = 0; i < _otherBullets.length; i++) {
      const ob = _otherBullets[i];
      if (Math.abs(ob.x - b.x) < 0.3 && Math.abs(ob.y - b.y) < 0.3) {
        b.dead = true; ob.dead = true;
        FX.hit(b.x, b.y);
        AudioSys.clash();
        return;
      }
    }
  }

  function ownerIdx(b) {
    // 只有玩家能记人头，不必扫全部坦克（也避免在 bulletHit 遍历 allTanks() 时重置同一缓冲）
    for (const t of players) {
      if (t && t.bullets && t.bullets.includes(b)) {
        if (t.kind === "p1") return 1;
        if (t.kind === "p2") return 2;
      }
    }
    return 0;
  }

  function hitTank(t, b) {
    if (t.isPlayer()) {
      if (t.shield > 0) { FX.hit(b.x, b.y); AudioSys.steel(); return; }
      const dmg = b.power >= 2 ? 2 : 1;
      t.hp -= dmg;
      t.hitFlash = 5;
      FX.hit(b.x, b.y);
      AudioSys.hit();
      GamepadInput.rumble(padSlotOf(t.kind === "p1" ? 0 : 1), 120, 0.3, 0.6);
      if (t.hp > 0) { syncHud(); return; }
      t.hp = 0;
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

  // dmg：伤害覆盖（合体光束固定伤害）；killer：击杀者玩家号覆盖（光束无实体弹可归属）
  function hitBoss(t, b, dmg, killer) {
    if (t.dying > 0) return;
    t.hp -= dmg != null ? dmg : (b.power >= 2 ? 2 : 1);
    t.hitFlash = 5;
    FX.hit(b.x, b.y);
    FX.sparks(b.x, b.y, 4, "#ff9a80", 0.06);
    AudioSys.bossHit();
    if (t.hp <= 0) {
      t.hp = 0;
      t.alive = false;
      t.dying = 96;
      wipeTurrets();
      bossKiller = b.owner === "player" ? (killer != null ? killer : ownerIdx(b)) : 0;
      // Boss 阵亡：战斗 BGM 即刻收束，余下交给死亡演出的爆炸声
      bossMusTier = 0;
      bossMusDelay = 0;
      AudioSys.stopBgm();
      FX.explosion(t.cx + 1, t.cy + 1, true, "#ff6050");
      AudioSys.bigBoom();
      GamepadInput.rumble("all", 500, 0.8, 1);
    } else {
      // 血量联动音乐与玩法分层同一条线：2/3 进二层，1/3 进三层
      updateBossMusicTier(t);
      syncBossPhase(t);
    }
    syncHud();
  }

  function updateBossMusicTier(t) {
    const r = t.hp / t.maxHp;
    const tier = r > 2 / 3 ? 1 : r > 1 / 3 ? 2 : 3;
    if (tier === bossMusTier) return;
    bossMusTier = tier;
    // 起乐前（登场倒计时中）只记档位，倒计时结束按当前档起乐
    if (bossMusDelay === 0) AudioSys.setBossBgmTier(tier);
  }

  // ---- 双人合体攻击：同列同步开火 → 贯穿光束 ----
  // 触发：双人模式、两人存活且列对齐（横向偏差 ≤ CFG.COMBO_ALIGN）、在 CFG.COMBO_WINDOW 帧窗口内
  // 各射出一发竖直炮弹（朝上 / 朝下）、冷却已转好。两弹合体为贯穿光束：沿列清除敌坦克与敌弹、
  // 贯穿摧毁砖墙（钢墙截断光束）、Boss 受 CFG.COMBO_BEAM_DMG 固定伤害；
  // 基地护墙（含难度工事）与老鹰豁免——合体光束不拆自家防线。
  function checkFusionCombo() {
    if (comboAtkCd > 0) comboAtkCd--;
    if (mode !== 2) return;
    const a = players[0], b = players[1];
    if (!a || !b || !a.alive || !b.alive) return;
    if (a.spawnFx > 0 || b.spawnFx > 0) return;
    if (duoFireTick[0] < 0 || duoFireTick[1] < 0) return;
    if (Math.abs(duoFireTick[0] - duoFireTick[1]) > CFG.COMBO_WINDOW) return;
    if (Math.abs(duoFireX[0] - duoFireX[1]) > CFG.COMBO_ALIGN) return;
    if (comboAtkCd > 0) {
      // 冷却中完成的同步开火：吞掉记录，避免冷却一结束被陈旧记录自动补触发
      duoFireTick[0] = duoFireTick[1] = -1;
      return;
    }
    // 后开火者完成合体（同帧记 P1），击杀记入其名下
    const completer = duoFireTick[0] >= duoFireTick[1] ? 1 : 2;
    triggerFusionBeam(a, b, completer);
    duoFireTick[0] = duoFireTick[1] = -1;
  }

  // 该格是否属于基地护墙（wall 道具加固范围，含难度外围工事）
  function isBaseWall(x, y) {
    for (let i = 0; i < baseWalls.length; i++) {
      if (baseWalls[i][0] === x && baseWalls[i][1] === y) return true;
    }
    return false;
  }

  function triggerFusionBeam(a, b, pIdx) {
    comboAtkCd = CFG.COMBO_COOLDOWN;
    // 两发炮弹合而为一：吞掉各自最近射出的那发竖直弹
    for (const p of [a, b]) {
      for (let i = p.bullets.length - 1; i >= 0; i--) {
        const bb = p.bullets[i];
        if (!bb.dead && (bb.dir === 0 || bb.dir === 2)) { bb.dead = true; break; }
      }
    }
    const x = (a.cx + b.cx) / 2 + 0.5; // 光束列中心（格中心）
    const col = Math.max(1, Math.min(CFG.COLS - 2, Math.floor(x)));
    // 列覆盖：从各玩家所在行上下延伸，钢墙截断（端点自身不拦——直升机可悬停在钢上方）
    const reachFrom = (y0) => {
      let lo = y0, hi = y0;
      while (lo > 1 && map[lo - 1][col] !== 2) lo--;
      while (hi < CFG.ROWS - 2 && map[hi + 1][col] !== 2) hi++;
      return [lo, hi];
    };
    const ra = reachFrom(Math.floor(a.cy));
    const rb = reachFrom(Math.floor(b.cy));
    const covered = (y) => (y >= ra[0] && y <= ra[1]) || (y >= rb[0] && y <= rb[1]);
    const yTop = Math.min(ra[0], rb[0]);
    const yBot = Math.max(ra[1], rb[1]);

    // 视听演出：贯穿光柱 + 震屏 + 双人手柄震动
    FX.beam(x, yTop, yBot);
    FX.text(x, (yTop + yBot + 1) / 2, "合体攻击!", "#7dffd8", 14);
    FX.shake(5, 26);
    AudioSys.fusion();
    GamepadInput.rumble("all", 260, 0.7, 1);

    // 贯穿摧毁砖墙（覆盖范围内；基地护墙豁免）
    for (let y = yTop; y <= yBot; y++) {
      const t = map[y][col];
      if ((t === 1 || t === 6) && covered(y) && !isBaseWall(col, y)) {
        map[y][col] = 0;
        Render.updateTile(col, y, 0);
        FX.explosion(col + 0.5, y + 0.5, false, "#c06a48");
      }
    }
    // 敌坦克（含 Boss）：光束横向宽度与坦克占位盒重叠且纵向在覆盖行内
    const w = CFG.COMBO_BEAM_WIDTH / 2;
    for (const e of enemies) {
      if (!e.alive || e.spawnFx > 0) continue;
      if (!(e.cx < x + w && e.cx + e.size > x - w)) continue;
      let inSpan = false;
      for (let y = Math.floor(e.cy); y < Math.ceil(e.cy + e.size); y++) {
        if (covered(y)) { inSpan = true; break; }
      }
      if (!inSpan) continue;
      if (e.kind === "boss") {
        if (e.dying === 0) {
          hitBoss(e, { owner: "player", power: 2, x, y: e.cy + 1 }, CFG.COMBO_BEAM_DMG, pIdx);
        }
        continue;
      }
      killEnemy(e, pIdx);
    }
    const wBeam = CFG.COMBO_BEAM_WIDTH / 2;
    for (let i = 0; i < turrets.length; i++) {
      const u = turrets[i];
      if (!u.alive) continue;
      if (!(u.cx < x + wBeam && u.cx + 1 > x - wBeam)) continue;
      if (!covered(u.cy)) continue;
      destroyTurret(u, pIdx);
    }
    // 敌弹湮灭（玩家弹不受影响，已各留一发被吞）
    for (const e of enemies) {
        for (const bl of e.bullets) {
        if (bl.dead || bl.owner !== "enemy") continue;
        if (bl.x > x - w && bl.x < x + w && covered(Math.floor(bl.y))) {
          bl.dead = true;
          FX.hit(bl.x, bl.y);
        }
      }
    }
    for (let i = 0; i < turrets.length; i++) {
      const bls = turrets[i].bullets;
      for (let j = 0; j < bls.length; j++) {
        const bl = bls[j];
        if (bl.dead || bl.owner !== "enemy") continue;
        if (bl.x > x - w && bl.x < x + w && covered(Math.floor(bl.y))) {
          bl.dead = true;
          FX.hit(bl.x, bl.y);
        }
      }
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
    p.boostTimer = 0;
    p.rapidTimer = 0;
    p.ship = false; // 轮船随阵亡失效
    p.heliT = 0;    // 直升机随阵亡失效（重生为坦克）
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
      const list = JSON.parse(localStorage.getItem("tank3d_scores") || "[]");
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
    localStorage.setItem("tank3d_scores", JSON.stringify(list.map(e => ({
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
    if (reached > best) { best = reached; localStorage.setItem("tank3d_best", best); }
    bossMusTier = 0;
    bossMusDelay = 0;
    AudioSys.stopBgm();
    const rec = recordScores();
    if (rec.list.length && rec.list[0].fresh) AudioSys.hiScore();
    $("over-title").textContent = "GAME OVER";
    $("over-reason").textContent = reason + " · 止步" + stageTitle(stage);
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

  function clearCell(parent, tag, text) {
    const n = document.createElement(tag);
    n.textContent = text;
    parent.appendChild(n);
    return n;
  }

  function stageClear() {
    if (state !== "play") return;
    state = "clear";
    bossMusTier = 0;
    bossMusDelay = 0;
    AudioSys.stopBgm();
    const bonusSnap = [];
    for (let i = 1; i <= mode; i++) {
      const p = players[i - 1];
      if (!p) continue;
      p.lives++; // 过关：各方 +1 命（结算动画只回放这个数）
      const lb = p.lives * 500;
      p.score += lb + 1000;
      bonusSnap.push({ idx: i, lives: p.lives, lifeBonus: lb, baseBonus: 1000, score: p.score });
    }
    const reached = stage + 2;
    if (reached > best) { best = reached; localStorage.setItem("tank3d_best", best); }

    const rows = [];
    for (const t of [1, 2, 3, 4]) {
      rows.push({
        name: TYPE_NAMES[t],
        unit: CFG.ENEMY_SCORE[t],
        target: [killTally[1][t] || 0, mode === 2 ? (killTally[2][t] || 0) : 0],
        shown: [0, 0],
        locked: false,
        boss: false,
      });
    }
    if (isBossStage(stage)) {
      rows.push({
        name: "BOSS",
        unit: CFG.BOSS_SCORE + stage * 100,
        target: [killTally[1].boss || 0, mode === 2 ? (killTally[2].boss || 0) : 0],
        shown: [0, 0],
        locked: false,
        boss: true,
      });
    }
    const bonuses = [];
    let bonusSum = 0;
    for (let i = 0; i < bonusSnap.length; i++) {
      const b = bonusSnap[i];
      bonuses.push({ text: "P" + b.idx + " 生命 +1", pts: "" });
      bonuses.push({ text: "P" + b.idx + " 生命奖励", pts: b.lives + " × 500 = " + b.lifeBonus });
      bonuses.push({ text: "P" + b.idx + " 基地完好", pts: "+1000" });
      bonusSum += b.lifeBonus + b.baseBonus;
    }
    clearRun = {
      rows, bonuses, bonusSnap, bonusSum,
      bonusShown: 0,
      row: 0,
      phase: "wait",
      timer: 24,
      ready: false,
      jingled: false,
      special: !runEndless && stage === STAGES.length - 1,
      bonusEl: null,
      totalEl: null,
    };
    buildClearBoard();
    const btn = $("btn-next");
    if (btn) {
      btn.textContent = (!runEndless && stage === STAGES.length - 1)
        ? "观看结局"
        : (runEndless ? "下一波 →" : "下一关 →");
      btn.classList.add("hidden");
    }
    const sp = $("clear-special");
    if (sp) { sp.textContent = ""; sp.classList.add("hidden"); }
    hideAllExcept("ov-clear");
    syncHud();
  }

  function buildClearBoard() {
    const meta = stageMeta(stage);
    const sub = $("clear-sub");
    if (sub) sub.textContent = stageTitle(stage) + " · " + meta.name + " · " + meta.sub;
    const box = $("clear-stats");
    if (!box || !clearRun) return;
    box.classList.toggle("duo", mode === 2);
    box.innerHTML = "";
    const head = document.createElement("div");
    head.className = "tally tally-head";
    clearCell(head, "span", "击杀");
    clearCell(head, "b", mode === 2 ? "P1" : "数量");
    if (mode === 2) clearCell(head, "b", "P2");
    clearCell(head, "em", "得分");
    box.appendChild(head);
    for (let i = 0; i < clearRun.rows.length; i++) {
      const r = clearRun.rows[i];
      const row = document.createElement("div");
      row.className = "tally tally-row" + (r.boss ? " boss-row" : "");
      clearCell(row, "span", r.name);
      r.n0 = clearCell(row, "b", "0");
      r.n1 = mode === 2 ? clearCell(row, "b", "0") : null;
      r.pts = clearCell(row, "em", "");
      r.el = row;
      box.appendChild(row);
    }
    const bonusEl = document.createElement("div");
    bonusEl.className = "clear-bonus";
    const totalEl = document.createElement("div");
    totalEl.className = "clear-total";
    box.appendChild(bonusEl);
    box.appendChild(totalEl);
    clearRun.bonusEl = bonusEl;
    clearRun.totalEl = totalEl;
  }

  function writeClearRow(r) {
    if (r.n0) r.n0.textContent = String(r.shown[0]);
    if (r.n1) r.n1.textContent = String(r.shown[1]);
    if (!r.pts) return;
    if (!r.locked) { r.pts.textContent = ""; return; }
    if (mode === 2) {
      const a = r.target[0] * r.unit;
      const b = r.target[1] * r.unit;
      r.pts.textContent = r.target[0] + "×" + r.unit + " + " + r.target[1] + "×" + r.unit + " = " + (a + b);
    } else {
      r.pts.textContent = r.target[0] + " × " + r.unit + " = " + (r.target[0] * r.unit);
    }
  }

  function markClearRows() {
    if (!clearRun) return;
    const active = (clearRun.phase === "tick" || clearRun.phase === "lock" || clearRun.phase === "hold")
      ? clearRun.row : -1;
    for (let i = 0; i < clearRun.rows.length; i++) {
      const el = clearRun.rows[i].el;
      if (!el) continue;
      el.classList.toggle("active", i === active);
      el.classList.toggle("locked", !!clearRun.rows[i].locked);
    }
  }

  function lockClearRow() {
    const s = clearRun;
    const r = s.rows[s.row];
    r.locked = true;
    r.shown[0] = r.target[0];
    r.shown[1] = r.target[1];
    writeClearRow(r);
    AudioSys.tallyLine();
    s.phase = "hold";
    s.timer = 8;
    markClearRows();
  }

  function beginClearRow() {
    const s = clearRun;
    const r = s.rows[s.row];
    const cols = mode === 2 ? 2 : 1;
    let empty = true;
    for (let p = 0; p < cols; p++) if (r.target[p] > 0) empty = false;
    markClearRows();
    if (empty) { lockClearRow(); return; }
    s.phase = "tick";
    s.timer = 8;
  }

  function revealBonusLine(i) {
    const s = clearRun;
    const b = s.bonuses[i];
    if (!s.bonusEl || !b) return;
    const row = document.createElement("div");
    row.className = "bonus-line";
    clearCell(row, "span", b.text);
    clearCell(row, "b", b.pts);
    s.bonusEl.appendChild(row);
  }

  function writeClearTotals() {
    const s = clearRun;
    const box = s.totalEl;
    if (!box) return;
    box.innerHTML = "";
    const sum = document.createElement("div");
    sum.className = "bonus-sum";
    sum.textContent = "本关奖励 " + s.bonusSum;
    box.appendChild(sum);
    for (let i = 0; i < s.bonusSnap.length; i++) {
      const p = s.bonusSnap[i];
      const line = document.createElement("div");
      line.className = "score-now";
      line.textContent = "P" + p.idx + " 总分 " + p.score;
      box.appendChild(line);
    }
  }

  function finishClearTally() {
    const s = clearRun;
    if (!s || s.ready) return;
    for (let i = 0; i < s.rows.length; i++) {
      const r = s.rows[i];
      r.locked = true;
      r.shown[0] = r.target[0];
      r.shown[1] = r.target[1];
      writeClearRow(r);
    }
    while (s.bonusShown < s.bonuses.length) revealBonusLine(s.bonusShown++);
    writeClearTotals();
    const sp = $("clear-special");
    if (sp && s.special) {
      sp.textContent = "战役完成。结局即将开始";
      sp.classList.remove("hidden");
    }
    const btn = $("btn-next");
    if (btn) btn.classList.remove("hidden");
    s.phase = "fin";
    s.ready = true;
    markClearRows();
    if (!s.jingled) {
      s.jingled = true;
      AudioSys.stageClear();
    }
  }

  function beginClearBonus() {
    clearRun.phase = "bonus";
    clearRun.timer = 8;
    markClearRows();
  }

  function tickClearTally() {
    const s = clearRun;
    if (!s || s.ready) return;
    if (s.phase === "wait") {
      if (--s.timer <= 0) beginClearRow();
      return;
    }
    if (s.phase === "tick") {
      if (--s.timer > 0) return;
      s.timer = 8;
      const r = s.rows[s.row];
      const cols = mode === 2 ? 2 : 1;
      let moved = false;
      for (let p = 0; p < cols; p++) {
        if (r.shown[p] < r.target[p]) { r.shown[p]++; moved = true; }
      }
      if (moved) {
        AudioSys.tallyTick();
        writeClearRow(r);
      }
      let done = true;
      for (let p = 0; p < cols; p++) if (r.shown[p] < r.target[p]) done = false;
      if (done) {
        s.phase = "lock";
        s.timer = 4;
      }
      return;
    }
    if (s.phase === "lock") {
      if (--s.timer <= 0) lockClearRow();
      return;
    }
    if (s.phase === "hold") {
      if (--s.timer > 0) return;
      s.row++;
      if (s.row >= s.rows.length) beginClearBonus();
      else beginClearRow();
      return;
    }
    if (s.phase === "bonus") {
      if (--s.timer > 0) return;
      if (s.bonusShown < s.bonuses.length) {
        revealBonusLine(s.bonusShown++);
        AudioSys.tallyLine();
        s.timer = 14;
        return;
      }
      finishClearTally();
    }
  }

  function onClearConfirm() {
    if (state !== "clear") return;
    if (clearRun && !clearRun.ready) { finishClearTally(); return; }
    if (!runEndless && stage === STAGES.length - 1) { beginEnding(); return; }
    startStage(stage + 1, "next");
  }

  function clearEndingTimer() {
    if (endingTimer) { clearTimeout(endingTimer); endingTimer = 0; }
  }

  function showEndingLine() {
    const line = ENDING_LINES[endingIdx];
    if (!line) return;
    const title = $("ending-title");
    const body = $("ending-body");
    if (title) title.textContent = line.title;
    if (body) body.textContent = line.body;
  }

  function armEndingTimer() {
    clearEndingTimer();
    endingTimer = setTimeout(() => {
      endingTimer = 0;
      if (state !== "ending") return;
      advanceEnding();
    }, ENDING_MS);
  }

  function advanceEnding() {
    if (state !== "ending") return;
    clearEndingTimer();
    if (endingIdx >= ENDING_LINES.length - 1) {
      backToMenu();
      return;
    }
    endingIdx++;
    showEndingLine();
    armEndingTimer();
  }

  function beginEnding() {
    state = "ending";
    endingIdx = 0;
    AudioSys.stopBgm();
    AudioSys.ending();
    showEndingLine();
    hideAllExcept("ov-ending");
    armEndingTimer();
  }

  // ---- 道具 ----
  function pickPowerupKind() {
    const kinds = POWERUP_KINDS;
    let total = 0;
    for (let i = 0; i < kinds.length; i++) total += POWERUP_WEIGHTS[kinds[i]] || 1;
    let r = Math.random() * total;
    for (let i = 0; i < kinds.length; i++) {
      r -= POWERUP_WEIGHTS[kinds[i]] || 1;
      if (r < 0) return kinds[i];
    }
    return kinds[kinds.length - 1];
  }

  function dropPowerup() {
    const kind = pickPowerupKind();
    let cx, cy, tries = 0;
    do {
      cx = 2 + ((Math.random() * (CFG.COLS - 5)) | 0);
      cy = 2 + ((Math.random() * (CFG.ROWS - 5)) | 0);
      tries++;
    } while (tries < 30 && map[cy] && (map[cy][cx] === 2 || map[cy][cx] === 3));
    powerups.push(new Powerup(kind, cx, cy));
    AudioSys.powerup();
  }

  const PU_NAMES = {
    star: "火力提升!", helmet: "能量护盾!", bomb: "全弹引爆!", timer: "敌军冻结!",
    wall: "基地加固!", life: "生命 +1!", boot: "疾行加速!", heal: "装甲修复!",
    emp: "电磁清弹!", heli: "武装直升机!", rapid: "连射狂潮!",
    ship: "两栖渡水!",
  };

  function applyPowerupEffect(p, kind) {
    switch (kind) {
      case "star": p.level = Math.min(3, p.level + 1); break;
      case "bomb":
        for (const e of [...enemies]) {
          if (e.alive && e.spawnFx <= 0 && e.kind !== "boss") killEnemy(e, p.kind === "p1" ? 1 : 2);
        }
        for (let i = 0; i < turrets.length; i++) {
          if (turrets[i].alive && turrets[i].spawnFx <= 0) destroyTurret(turrets[i], p.kind === "p1" ? 1 : 2);
        }
        AudioSys.bigBoom();
        break;
      case "timer":
        freezeTimer = 480;
        AudioSys.timer();
        break;
      case "wall":
        for (const [x, y] of baseWalls)
          if (map[y] && map[y][x] !== undefined) { map[y][x] = 2; Render.updateTile(x, y, 2); }
        baseSteelTimer = 1200;
        AudioSys.wall();
        break;
      case "life":
        p.lives++;
        p.maxHp = playerMaxHp();
        p.hp = p.maxHp;
        AudioSys.life();
        break;
      case "boot":
        p.boostTimer = Math.max(p.boostTimer, 480);
        AudioSys.boot();
        break;
      case "heal":
        p.maxHp = playerMaxHp();
        p.hp = p.maxHp;
        AudioSys.heal();
        break;
      case "emp":
        for (const e of enemies) {
          for (const b of e.bullets) b.dead = true;
          e.bullets.length = 0;
        }
        if (boss) {
          for (const b of boss.bullets) b.dead = true;
          boss.bullets.length = 0;
        }
        for (let i = 0; i < turrets.length; i++) {
          const u = turrets[i];
          for (let j = 0; j < u.bullets.length; j++) u.bullets[j].dead = true;
          u.bullets.length = 0;
        }
        freezeTimer = Math.max(freezeTimer, 300); // 附带 5 秒短冻结
        AudioSys.emp();
        break;
      case "ship":
        p.ship = true; // 永久渡水，直到阵亡
        AudioSys.ship();
        break;
      case "heli":
        // 变身武装直升机 25 秒：无视地形飞行（速度同疾行）、满级穿甲 + 连射、空中无敌；
        // 到期若在不可通行格上方，landHeli 自动落到最近空地；重复拾取刷新时长
        p.heliT = CFG.HELI_TIME;
        p.slideDir = -1;
        FX.ring(p.cx + 0.5, p.cy + 0.5, 1.2);
        AudioSys.heli();
        break;
      case "rapid":
        p.rapidTimer = Math.max(p.rapidTimer, 420);
        if (p.level < 1) p.level = 1;
        AudioSys.rapid();
        break;
      case "helmet":
        p.shield = 600;
        AudioSys.helmet();
        break;
    }
    GamepadInput.rumble(padSlotOf(p.kind === "p1" ? 0 : 1), 120, 0.6, 0.3);
    // 未单独配音的种类（目前仅 star）仍走经典道具琶音
    if (kind === "star") AudioSys.powerup();
    const c = p.center();
    FX.text(c.x, c.y - 0.6, PU_NAMES[kind] || "", "#ffd23f");
  }

  function applyPowerup(p, pu) {
    applyPowerupEffect(p, pu.kind);
    const c = p.center();
    p.score += 500;
    FX.score(c.x + 0.5, c.y, 500);
    syncHud();
  }

  function useBagItem(p) {
    if (!p || !p.alive || p.spawnFx > 0) return false;
    if (!p.bag || !p.bag.length) return false;
    const kind = p.bag.shift();
    applyPowerupEffect(p, kind);
    syncHud();
    return true;
  }

  // ---- 主循环（固定时间步）----
  let last = 0, acc = 0;
  function frame(t) {
    handleGamepad(GamepadInput.poll()); // 手柄轮询：菜单事件 + 连接检测
    // 道具键边沿每渲染帧采样一次，避免固定步多 tick 连消
    for (let i = 0; i < 2; i++) {
      const km = i === 0 ? KEYMAP_P1 : KEYMAP_P2;
      const down = !!keys[km.item];
      itemPulse[i] = (down && !itemKeyPrev[i]) || GamepadInput.itemEdge(padSlotOf(i));
      itemKeyPrev[i] = down;
    }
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
      else {
        FX.update();
        if (state === "clear") tickClearTally();
      }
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
    let onField = 0;
    for (let i = 0; i < enemies.length; i++) if (enemies[i].alive) onField++;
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

    // Boss 战 BGM：登场音效收尾后起乐（暂停时倒计时冻结；Boss 提前阵亡则作废）
    if (bossMusDelay > 0) {
      if (boss && boss.alive) {
        if (--bossMusDelay === 0) AudioSys.startBgm("boss", bossMusTier);
      } else bossMusDelay = 0;
    }

    if (freezeTimer > 0) {
      freezeTimer--;
      if (freezeTimer === 0) AudioSys.thaw();
      else if (frameNo % 10 === 0) {
        for (const e of enemies) if (e.alive && e.kind !== "boss") FX.freezeAura(e.cx + 0.5, e.cy + 0.5);
      }
    }

    // 基地钢墙时限（到期按各格原始地形还原：砖位回砖，钢位仍为钢）
    if (baseSteelTimer > 0) {
      baseSteelTimer--;
      if (baseSteelTimer === 0) {
        for (const [x, y, t] of baseWalls)
          if (map[y] && map[y][x] === 2) { map[y][x] = t; Render.updateTile(x, y, t); }
        AudioSys.wallFade();
      }
    }

    // 玩家复活
    for (const idx of PLAYER_IDX) {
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
        if (p.boostTimer > 0) p.boostTimer--;
        if (p.rapidTimer > 0) p.rapidTimer--;
        p.moved = false;
        // 直升机变身倒计时：到期自动落地（下方不可通行时找最近空地）
        if (p.heliT > 0 && --p.heliT === 0) landHeli(p);
        const fly = p.heliT > 0;
        const pSpeed = fly
          ? CFG.PLAYER_SPEED * CFG.HELI_SPEED_MULT
          : CFG.PLAYER_SPEED
            * (p.level >= 3 ? 1.2 : 1)
            * (p.boostTimer > 0 ? 1.55 : 1);
        if (dir >= 0 && p.spawnFx <= 0) {
          if (fly) flyMove(p, dir, pSpeed);
          else {
            tryMove(p, dir, pSpeed, true);
            p.slideDir = onIce(p) ? p.dir : -1;
          }
        } else if (!fly && p.spawnFx <= 0 && p.slideDir >= 0) {
          // 惯性滑行不做转角辅助，避免贴墙时绕行穿出
          applyIceSlide(p, pSpeed, false);
        }
        if (fly && frameNo % 15 === 0) AudioSys.rotor();
        // 地面：冰上移动/滑行摩擦音；轮船刚踏入水面播水花
        if (!fly) {
          if (p.moved && onIce(p) && frameNo % 8 === 0) AudioSys.ice();
          if (p.ship) {
            const wet = onWater(p);
            if (wet && !p.onWater) AudioSys.splash();
            p.onWater = wet;
          } else p.onWater = false;
        }
        if ((keys[km.fire] || GamepadInput.firing(gp) || (i === 0 && touchFire)) && p.spawnFx <= 0) {
          // 直升机按满级火力（弹速 ×1.5）+ 连射（弹速 ×1.25）结算
          const fl = fly ? 3 : p.level;
          const bSpeed = CFG.BULLET_SPEED
            * (fl >= 1 ? 1.5 : 1)
            * ((fly || p.rapidTimer > 0) ? 1.25 : 1);
          const fired = p.fire(bSpeed);
          if (fired && GamepadInput.connected(gp)) {
            GamepadInput.rumble(gp, 45, 0.15, 0.45); // 开火后坐力
          }
          // 合体攻击记录：竖直方向（0 上 / 2 下）的射击参与同列同步判定
          if (fired && (p.dir === 0 || p.dir === 2)) {
            duoFireTick[i] = frameNo;
            duoFireX[i] = p.cx + 0.5;
          }
        }
        if (itemPulse[i]) { useBagItem(p); itemPulse[i] = false; }
        if (p.bullets.length > 0) firedBullet = true;
      }
      p.updateBullets();
    }

    // 双人合体攻击判定（同列 + 同步窗口内各射一发竖直炮弹）
    checkFusionCombo();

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

    if (boss && boss.alive && bossDeployWait) flushBossDeploy();
    updateTurrets();
    updateMines();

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
        wipeTurrets();
      }
    }

    // 道具
    for (const pu of powerups) pu.update();
    {
      // 原地剔除过期 / 已拾取的道具，不每 tick filter 新建数组
      let alive = 0;
      for (let i = 0; i < powerups.length; i++) if (!powerups[i].dead) powerups[alive++] = powerups[i];
      powerups.length = alive;
    }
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

    {
      // 原地剔除已退场的敌军（阵亡且子弹飞完、死亡演出结束），不每 tick filter 新建数组
      let alive = 0;
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (e.alive || e.bullets.length > 0 || e.dying > 0) enemies[alive++] = e;
      }
      enemies.length = alive;
    }

    // 过关判定（老鹰被毁时判负，由 killEagle 流程接管）
    let turretLeft = 0;
    for (let i = 0; i < turrets.length; i++) if (turrets[i].alive) turretLeft++;
    if (!eagle.dead && spawnQueue.length === 0 && enemies.length === 0 && bossWarnTimer === 0 && bossDefeated && turretLeft === 0) {
      stageClear();
    }

    if (frameNo % 10 === 0) syncHud();
  }

  // ---- 绘制（Three.js）----
  // 被全屏遮罩盖住战场的状态（半透明底 + backdrop-filter 模糊）：3D 场景与 DOM 血条隔帧渲染。
  // 模糊后 30fps 看不出区别，省一半着色器渲染与合成器的重模糊；战斗与开场横幅仍每帧渲
  const LOW_RATE_STATES = { menu: 1, stagesel: 1, shop: 1, paused: 1, clear: 1, over: 1, ending: 1 };
  const NO_HINTS = [];
  let lowRateTick = 0;
  function draw() {
    if (!window.Render) return;
    Render.clear();
    const lowRate = !!LOW_RATE_STATES[state] && (lowRateTick++ & 1) === 1;
    if (state === "menu" || state === "stagesel") {
      Render.drawMenuBg(Date.now(), lowRate);
      return;
    }
    const off = FX.shakeOffset();
    Render.beginFrame(off, lowRate);
    const t = Date.now();

    FX.drawUnder();
    Render.drawTerrain(t);
    Render.drawEagle(eagle.cx, eagle.cy, eagle.dead);

    for (const e of enemies) {
      if (!e.alive && e.dying <= 0) continue;
      if (e.kind === "boss") {
        Render.drawTankEntity(e, {
          spawn: e.spawnFx > 0,
          flash: e.hitFlash > 0,
          // 死亡演出期间保持空血，避免 dying/96 把血条瞬间拉满（看起来像回血）
          hpFrac: e.dying > 0 ? 0 : e.hp / e.maxHp,
          kind: e.bossKind || 0,
          tele: e.chargeState === 1,
          teleDir: e.chargeDir,
        });
        continue;
      }
      if (!e.alive) continue;
      Render.drawTankEntity(e, {
        spawn: e.spawnFx > 0,
        flash: e.hitFlash > 0,
        carrier: e.powerup,
        freeze: freezeTimer > 0,
      });
    }
    for (const p of players) {
      if (!p || !p.alive) continue;
      Render.drawTankEntity(p, {
        spawn: p.spawnFx > 0,
        shield: p.shield > 0,
        level: p.level,
        flash: p.hitFlash > 0,
        heli: p.heliT > 0,        // 直升机形态：渲染层换用旋翼机模型
        heliT: p.heliT,           // 剩余帧（到期前闪烁提示）
        moving: p.moved,          // 本帧有位移 → 机头前倾
      });
    }

    for (let i = 0; i < turrets.length; i++) {
      const u = turrets[i];
      if (u.alive && Render.drawTurret) {
        Render.drawTurret(u, { spawn: u.spawnFx > 0, flash: u.hitFlash > 0, freeze: freezeTimer > 0 });
      }
      for (let j = 0; j < u.bullets.length; j++) {
        if (!u.bullets[j].dead) Render.drawBullet(u.bullets[j]);
      }
    }
    if (Render.drawMine) {
      for (let i = 0; i < mines.length; i++) Render.drawMine(mines[i]);
    }

    for (const tk of allTanks())
      for (const b of (tk.bullets || []))
        if (!b.dead) Render.drawBullet(b);

    if (state === "play" && Render.setRespawnHints) {
      const hints = [];
      for (const idx of PLAYER_IDX) {
        if (respawnTimers[idx] > 0 && idx <= mode) {
          hints.push({
            idx,
            x: idx === 1 ? 8.5 : 16.5,
            y: 24.4,
            text: `P${idx} 重生 ${Math.ceil(respawnTimers[idx] / 60)}s`,
          });
        }
      }
      Render.setRespawnHints(hints);
    } else if (Render.setRespawnHints) {
      Render.setRespawnHints(NO_HINTS);
    }

    Render.drawGrass(grass);
    for (const pu of powerups) Render.drawPowerup(pu.kind, pu.cx, pu.cy);
    FX.drawOver();
    Render.endFrame();
  }

  function renderEnemyIcons() {
    const icons = $("enemy-icons");
    if (!icons) return;
    const bits = [];
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.alive || e.kind === "boss") continue;
      bits.push(String(e.type || 1) + (e.powerup ? "c" : ""));
    }
    for (let i = 0; i < spawnQueue.length; i++) {
      const q = spawnQueue[i];
      bits.push(String(q.type) + (q.powerup ? "c" : ""));
    }
    const sig = bits.join(",");
    if (icons.dataset.sig === sig) return;
    icons.dataset.sig = sig;
    icons.innerHTML = "";
    for (let i = 0; i < bits.length; i++) {
      const node = document.createElement("i");
      const carrier = bits[i].charAt(1) === "c";
      node.className = "t" + bits[i].charAt(0) + (carrier ? " carrier" : "");
      icons.appendChild(node);
    }
  }

  // ---- HUD ----
  // 各玩家背包槽上次写入的道具：syncHud 每 10 tick 跑一次，道具没变就不要重建槽里的 <img>（图片重解码 + 重排）
  const bagSlotKind = [[], []];
  function syncHud() {
    $("hud-stage").textContent = state === "menu" ? "-" : stageTitle(stage);
    $("hud-best").textContent = bestTitle();
    $("hud-diff").textContent = diffPreset().label;
    const boardStageTitle = $("board-stage-title");
    if (boardStageTitle) {
      // 「第 N 关」已由上方「关卡」stat 显示，这里只补关卡名，不再重复关号。
      // 菜单 / 选关 / 开场横幅期间隐藏文字（横幅本身有关卡名，避免同屏重复）；
      // 这一行由 CSS 常驻占位，这里只切 visibility——用 display 切会让开战瞬间顶栏长高、整页下移
      boardStageTitle.textContent = stageMeta(stage).name;
      const showTitle = state !== "menu" && state !== "stagesel" && state !== "intro";
      boardStageTitle.style.visibility = showTitle ? "visible" : "hidden";
    }
    let remain = spawnQueue.length + (boss && boss.alive ? 1 : 0);
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e.alive && e.kind !== "boss") remain++;
    }
    $("enemy-count").textContent = remain;
    const total = isBossStage(stage) ? 13 : CFG.ENEMIES_PER_STAGE;
    const frac = Math.max(0, Math.min(1, remain / total));
    const bar = $("enemy-bar");
    if (bar) bar.style.width = (frac * 100).toFixed(1) + "%";

    renderEnemyIcons();

    for (const idx of PLAYER_IDX) {
      const p = players[idx - 1];
      const active = idx === 1 || mode === 2;
      $(`p${idx}-score`).textContent = p && active ? p.score : "-";
      $(`p${idx}-lives`).textContent = p && active ? p.lives : "-";
      // 直升机形态按满级火力显示，并带剩余秒数（每 10 tick 刷新一次）
      const flying = !!(p && active && p.heliT > 0);
      const fl = flying ? 3 : (p ? p.level : 0);
      $(`p${idx}-weapon`).textContent = p && active
        ? WEAPON_NAMES[fl] + (flying ? " 🚁" + Math.ceil(p.heliT / 60) + "s" : "")
        : "-";
      const hpEl = $(`p${idx}-hp`);
      if (hpEl) {
        hpEl.textContent = p && active ? `${Math.max(0, p.hp)}/${p.maxHp || playerMaxHp()}` : "-";
      }
      const hpBar = $(`p${idx}-hp-bar`);
      if (hpBar && p && active && p.maxHp) {
        hpBar.style.width = Math.max(0, Math.min(1, p.hp / p.maxHp)) * 100 + "%";
      }
      const pips = $(`p${idx}-pips`);
      if (pips) {
        for (let i = 0; i < pips.childElementCount; i++) {
          pips.children[i].classList.toggle("on", !!(p && active && i < fl));
        }
      }
      $(`panel-p${idx}`).classList.toggle("dim", !active);
      for (let s = 0; s < (CFG.BAG_SLOTS || 3); s++) {
        const slot = $(`p${idx}-slot-${s}`);
        if (!slot) continue;
        const kind = (p && active && p.bag && p.bag[s]) || "";
        if (bagSlotKind[idx - 1][s] === kind) continue;
        bagSlotKind[idx - 1][s] = kind;
        slot.classList.toggle("filled", !!kind);
        if (kind) {
          const url = shopIconURL(kind);
          slot.innerHTML = url ? `<img src="${url}" alt="">` : (PU_SHORT[kind] || kind);
        } else {
          slot.innerHTML = "";
        }
      }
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
        $("boss-name").textContent = stageMeta(stage).name;
        const phaseEl = $("boss-phase");
        if (phaseEl) {
          const kindName = BOSS_KIND_NAMES[boss.bossKind || 0] || "";
          const phaseName = BOSS_PHASE_NAMES[boss.phase] || BOSS_PHASE_NAMES[1];
          phaseEl.textContent = kindName ? kindName + " · " + phaseName : phaseName;
        }
        $("boss-hp").style.width = Math.max(0, boss.hp / boss.maxHp * 100) + "%";
        $("boss-hp-text").textContent = Math.max(0, boss.hp) + " / " + boss.maxHp;
      }
    }

    $("menu-best").textContent = bestTitle();
    const tu = $("touch-ui");
    if (tu) tu.classList.toggle("hidden", !(isTouch && state === "play"));
    refreshGamepadUi(GamepadInput.status().count);
  }

  // ---- 菜单 / 关卡选择 ----
  function menuSelect(idx) {
    menuIdx = idx;
    document.querySelectorAll(".menu-btn").forEach((b, i) => b.classList.toggle("selected", i === idx));
  }

  function endlessLocked() {
    return best <= STAGES.length;
  }

  function refreshEndlessLock() {
    const btn = $("btn-endless");
    if (btn) btn.classList.toggle("locked", endlessLocked());
  }

  function menuActivate(idx) {
    if (idx === 3) {
      if (endlessLocked()) { AudioSys.steel(); return; }
      AudioSys.menuSelect();
      mode = 1;
      runEndless = true;
      AudioSys.unlock();
      startStage(STAGES.length, "new");
      return;
    }
    runEndless = false;
    AudioSys.menuSelect();
    if (idx === 0) startGame(1);           // 单人：直接第 1 关
    else if (idx === 1) { mode = 2; openStages(); } // 双人：先选关
    else { mode = 1; openStages(); }       // 关卡选择：单人选关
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
    localStorage.setItem("tank3d_diff", k);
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
    const hand = STAGES.length;
    for (let i = 0; i < hand; i++) {
      const btn = document.createElement("button");
      const locked = i + 1 > best;
      btn.className = "stage-cell" + (locked ? " locked" : "") + (isBossStage(i) ? " boss" : "");
      btn.innerHTML = `<b>${i + 1}</b><span>${STAGE_META[i].name}</span>${isBossStage(i) ? "<i>BOSS</i>" : ""}`;
      const idx = i;
      btn.addEventListener("click", () => {
        if (idx + 1 <= best) { AudioSys.menuSelect(); runEndless = false; startStage(idx, "new"); }
        else AudioSys.steel();
      });
      btn.addEventListener("mouseenter", () => { stageSelIdx = idx; highlightStageSel(); });
      grid.appendChild(btn);
    }
    const modeLabel = mode === 2 ? "双人合作" : "单人闯关";
    $("stage-best").textContent = `${modeLabel} · 已解锁 ${Math.min(best, hand)} / ${hand} 个关卡`;
    const title = $("stages-title");
    if (title) title.textContent = mode === 2 ? "双人 · 选择关卡" : "选择关卡";
    highlightStageSel();
  }

  function highlightStageSel() {
    const grid = $("stage-grid");
    for (let i = 0; i < grid.children.length; i++) {
      grid.children[i].classList.toggle("sel", i === stageSelIdx);
    }
  }

  function stageSelActivate() {
    const locked = stageSelIdx + 1 > best;
    if (locked) { AudioSys.steel(); return; }
    AudioSys.menuSelect();
    runEndless = false;
    startStage(stageSelIdx, "new");
  }

  // ---- 暂停 ----
  function togglePause() {
    if (state === "play") {
      state = "paused";
      hideAllExcept("ov-pause");
      pauseSelect(0);
      AudioSys.stopBgm(); // 连 Boss 战 BGM 一并停（档位留在 bossMusTier，恢复时重启）
      AudioSys.pause();
    } else if (state === "paused") {
      // 暂停遮罩淡出（战场由虚化渐变到清晰），期间已是 play、遮罩不拦截触控
      hideAllExcept(null, CFG.OVERLAY_FADE_MS);
      state = "play";
      // 原版开局军号只播一次，恢复暂停不重播；Boss 战 BGM 按当前档位重启
      if (bossMusTier > 0 && bossMusDelay === 0 && boss && boss.alive && boss.dying === 0) {
        AudioSys.setBossBgmTier(bossMusTier);
      }
    }
  }

  function backToMenu() {
    runId++;
    state = "menu";
    players = [];
    enemies = [];
    boss = null;
    turrets = [];
    mines = [];
    bossFight = null;
    spawnQueue = [];
    clearRun = null;
    runEndless = false;
    bossMusTier = 0;
    bossMusDelay = 0;
    comboAtkCd = 0;
    duoFireTick = [-1, -1];
    if (introTimer) { clearTimeout(introTimer); introTimer = 0; }
    clearEndingTimer();
    $("boss-warn").classList.add("hidden");
    FX.reset();
    hideAllExcept("ov-menu");
    menuSelect(0);
    refreshEndlessLock();
    AudioSys.stopBgm();
    syncHud();
    resetPageScroll();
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
    if (state === "ending") {
      if (ev.confirm) advanceEnding();
      return;
    }
    if (ev.mute) toggleMute(); // Select/Back = M
    if (ev.start && (state === "play" || state === "paused")) { togglePause(); return; }

    if (state === "menu") {
      if (ev.up) { menuSelect(Math.max(0, menuIdx - 1)); AudioSys.menuMove(); }
      if (ev.down) { menuSelect(Math.min(3, menuIdx + 1)); AudioSys.menuMove(); }
      if (ev.left) cycleDiff(-1);
      if (ev.right) cycleDiff(1);
      if (ev.confirm) menuActivate(menuIdx);
      return;
    }
    if (state === "stagesel") {
      const maxSel = STAGES.length - 1;
      const cols = 6;
      if (ev.left) { stageSelIdx = Math.max(0, stageSelIdx - 1); highlightStageSel(); AudioSys.menuMove(); }
      if (ev.right) { stageSelIdx = Math.min(maxSel, stageSelIdx + 1); highlightStageSel(); AudioSys.menuMove(); }
      if (ev.up) { stageSelIdx = Math.max(0, stageSelIdx - cols); highlightStageSel(); AudioSys.menuMove(); }
      if (ev.down) { stageSelIdx = Math.min(maxSel, stageSelIdx + cols); highlightStageSel(); AudioSys.menuMove(); }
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
    if (state === "shop") {
      if (ev.back) { confirmShop(); return; }
      // 商店固定 ①→P1 / ②→P2（不走战斗里「单手柄留给 P2」的映射）
      for (let pi = 0; pi < mode; pi++) {
        const gp = mode !== 2 ? 0 : pi;
        const st = GamepadInput.slotState(gp);
        if (!st) continue;
        if (st.impulse === 3) { moveShopSel(pi, -1, false); AudioSys.menuMove(); }
        if (st.impulse === 1) { moveShopSel(pi, 1, false); AudioSys.menuMove(); }
        if (st.impulse === 0) { moveShopSel(pi, -1, true); AudioSys.menuMove(); }
        if (st.impulse === 2) { moveShopSel(pi, 1, true); AudioSys.menuMove(); }
        if (st.edges.A || st.edges.X) shopBuyFor(pi);
      }
      return;
    }
    if (state === "clear" && ev.confirm) { onClearConfirm(); return; }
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
    localStorage.setItem("tank3d_muted", muted ? "1" : "0");
    $("btn-mute").textContent = muted ? "静音" : "音效";
  }

  function onGamepadChange(info) {
    const n = info.count;
    if (n > gpSeen) gamepadToast(n >= 2 ? "🎮 双手柄就绪 · ①→P1 / ②→P2"
      : mode === 2 ? "🎮 手柄已连接 · ①→P2（键盘 P1）" : "🎮 手柄已连接 · ①→P1");
    else if (n < gpSeen) gamepadToast("🎮 手柄已断开");
    gpSeen = n;
    refreshGamepadUi(n);
  }

  let gpTextCache = "";
  function refreshGamepadUi(n) {
    const row = $("gp-ctl"), text = $("gp-ctl-text");
    if (!row || !text) return;
    row.classList.toggle("hidden", n === 0);
    // 手柄操作说明统一放这一行（连接后才显示），菜单里不再重复写一遍
    const t = n >= 2 ? "A 开火 · Start 暂停 · ①→P1 / ②→P2"
      : mode === 2 ? "A 开火 · Start 暂停 · ①→P2（键盘打 P1）" : "A 开火 · Start 暂停 · ①→P1";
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

      if (state === "ending") {
        if (e.code === "Enter" || e.code === "Space") advanceEnding();
        return;
      }

      if (e.code === "KeyM") { toggleMute(); return; }
      if (state === "shop") {
        // P1：WASD 选、空格买
        if (e.code === "KeyA") { moveShopSel(0, -1, false); AudioSys.menuMove(); }
        if (e.code === "KeyD") { moveShopSel(0, 1, false); AudioSys.menuMove(); }
        if (e.code === "KeyW") { moveShopSel(0, -1, true); AudioSys.menuMove(); }
        if (e.code === "KeyS") { moveShopSel(0, 1, true); AudioSys.menuMove(); }
        if (e.code === "Space") { e.preventDefault(); shopBuyFor(0); return; }
        // P2：方向键选、回车买（双人）
        if (mode === 2) {
          if (e.code === "ArrowLeft") { moveShopSel(1, -1, false); AudioSys.menuMove(); }
          if (e.code === "ArrowRight") { moveShopSel(1, 1, false); AudioSys.menuMove(); }
          if (e.code === "ArrowUp") { moveShopSel(1, -1, true); AudioSys.menuMove(); }
          if (e.code === "ArrowDown") { moveShopSel(1, 1, true); AudioSys.menuMove(); }
          if (e.code === "Enter") { shopBuyFor(1); return; }
        } else if (e.code === "Enter") {
          shopBuyFor(0); return;
        }
        if (e.code === "Escape") { confirmShop(); return; }
        return;
      }
      if (e.code === "KeyP" || e.code === "Escape") {
        if (state === "stagesel" && e.code === "Escape") { backToMenu(); return; }
        togglePause();
        return;
      }

      if (state === "menu") {
        if (e.code === "ArrowUp" || e.code === "KeyW") { menuSelect(Math.max(0, menuIdx - 1)); AudioSys.menuMove(); }
        if (e.code === "ArrowDown" || e.code === "KeyS") { menuSelect(Math.min(3, menuIdx + 1)); AudioSys.menuMove(); }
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
        const maxSel = STAGES.length - 1;
        const cols = 6;
        if (e.code === "ArrowLeft" || e.code === "KeyA") { stageSelIdx = Math.max(0, stageSelIdx - 1); highlightStageSel(); AudioSys.menuMove(); }
        if (e.code === "ArrowRight" || e.code === "KeyD") { stageSelIdx = Math.min(maxSel, stageSelIdx + 1); highlightStageSel(); AudioSys.menuMove(); }
        if (e.code === "ArrowUp" || e.code === "KeyW") { stageSelIdx = Math.max(0, stageSelIdx - cols); highlightStageSel(); AudioSys.menuMove(); }
        if (e.code === "ArrowDown" || e.code === "KeyS") { stageSelIdx = Math.min(maxSel, stageSelIdx + cols); highlightStageSel(); AudioSys.menuMove(); }
        if (e.code === "Enter" || e.code === "Space") stageSelActivate();
        return;
      }
      if (state === "clear" && (e.code === "Enter" || e.code === "Space")) { onClearConfirm(); return; }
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
    $("btn-next").addEventListener("click", () => { if (state === "clear") onClearConfirm(); });
    const btnShopGo = $("btn-shop-go");
    if (btnShopGo) btnShopGo.addEventListener("click", () => { if (state === "shop") confirmShop(); });
    const endingOv = $("ov-ending");
    if (endingOv) endingOv.addEventListener("click", () => { if (state === "ending") advanceEnding(); });
    const clearCard = $("clear-card");
    if (clearCard) clearCard.addEventListener("click", (e) => {
      if (state !== "clear" || !clearRun || clearRun.ready) return;
      if (e.target && e.target.id === "btn-next") return;
      finishClearTally();
    });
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
        localStorage.setItem("tank3d_vol", String(volume));
        AudioSys.setVolume(volume);
      });
    }
  }

  // ---- 初始化（由 main.js 在 Three.js 就绪后调用）----
  function init() {
    if (window.Render) Render.init($("board"));
    isTouch = (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) ||
               ("ontouchstart" in window);
    AudioSys.setMuted(muted);
    AudioSys.setVolume(volume);
    $("btn-mute").textContent = muted ? "静音" : "音效";
    bindEvents();
    setupTouch();
    GamepadInput.init({ onChange: onGamepadChange });
    refreshGamepadUi(0);
    refreshDiffRow();
    menuSelect(0);
    refreshEndlessLock();
    setMenuOpen(true);   // 启动即标题屏：先隐藏顶栏（后续由 hideAllExcept 随状态切换）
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
      get turrets() { return turrets; },
      get mines() { return mines; },
      get spawnQueue() { return spawnQueue; },
      get map() { return map; },
      get eagle() { return eagle; },
      get bossWarnTimer() { return bossWarnTimer; },
      get firedBullet() { return firedBullet; },
      get comboCd() { return comboAtkCd; },
      get bossMusTier() { return bossMusTier; },
      get menuIdx() { return menuIdx; },
      get pauseIdx() { return pauseIdx; },
      get shopSel() { return shopSel; },
      shopCols: () => shopCols(),
      get difficulty() { return diffKey; },
      onIce: (t) => onIce(t),
      get flowReady() { return !!flowDist; },
      flowDirAt: (cx, cy) => flowDir(cx, cy),
      get gamepads() { return GamepadInput.status(); },
      startStage: (n) => startStage(n, "retry"),
      startGame: (m) => startGame(m),
      confirmShop,
      buyShopItem,
      useBagItem: (idx) => useBagItem(players[idx]),
      backToMenu,
    }),
  };
})();

// 由 main.js 在 Three.js 场景就绪后调用 Game.init()
