// 坦克大战 · 主逻辑（固定时间步 / Boss 战 / 连击 / 关卡选择 / 局域网合作）
// Android 版：单机玩法与 tank3D 原版一致；「双人合作」改为局域网合作——
//   host（房主）= P1，跑全部权威模拟（生成 / AI / 弹道 / 道具 / 胜负）；
//   guest（客机）= P2，只采集本机输入发给房主、收快照只画不算。
//   原 wall-clock setTimeout（开场横幅 / 判负延迟 / 结局翻页）全部改为帧计数，
//   保证 host 暂停时倒计时同步冻结、guest 完全跟随快照状态。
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
  let introFrames = 0;         // 开场横幅倒计时（帧，替代原 setTimeout；host/单机用）
  let endingFrames = 0;        // 结局字幕自动翻页倒计时（帧）
  let eagleOverDelay = 0;      // 基地被毁 → GAME OVER 延迟（帧）
  let overDelay = 0;           // 全军覆没 → GAME OVER 延迟（帧）
  let overReason = "";         // 判负原因（快照给客机拼结算屏）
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

  // ---- 局域网合作（host / guest）----
  let netReady = false;         // Net.init 结果：false = 无 LanHost 插件（浏览器调试），局域网入口禁用
  let lobbyMode = "pick";       // 大厅 UI：pick 选创建/加入 / hosting 房主等待 / joining 输入地址 / waiting 客机已连等待开战
  let pendingSnap = null;       // 客机：帧内收到的最新快照（draw 前应用，旧的丢弃）
  let fxQueue = [];             // 客机：演出事件队列（收包即入队，防一帧多包丢事件）
  let mapVersion = 1;           // 地图版本号：任何格子变化递增，快照据此决定是否带全图
  let sentMapVersion = 0;       // 上次快照已带的地图版本（0 = 强制全量，重连时复位）
  let fxLog = [];               // host 端演出事件缓冲（爆炸 / 得分 / 光束…），随快照下发、客机重放
  let touchItemEdge = false;    // 触屏道具键边沿（本帧消费）
  let clearDomSig = "";         // 客机结算板已建标记（换关清空重建）
  let clearReadyDone = false;   // 客机结算是否已写完总计
  let guestBonusShown = 0;      // 客机结算已翻到的奖励行数
  let overDomDone = false;      // 客机败北屏数据已写入（防止 60Hz 重写 innerHTML）
  let guestEndingIdx = -1;      // 客机结局已显示的页码（去重）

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
    introFrames = 0; endingFrames = 0;
    eagleOverDelay = 0; overDelay = 0; overReason = "";
    mapVersion++;               // 新图：客机按新版本号重建地形
    sentMapVersion = 0;         // 强制下一份快照带全图
    fxLog.length = 0;
    for (let i = 1; i <= mode; i++) spawnPlayer(i);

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
    introFrames = 0;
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
    // 帧计数替代 wall-clock：host 暂停 / 切后台时横幅倒计时同步冻结，
    // 客机不跑该倒计时，intro → play 的切换由快照状态驱动
    introFrames = Math.round(CFG.INTRO_HOLD_MS / CFG.TICK_MS);
    syncHud();
  }

  function confirmShop() {
    // 客机：开战命令交房主权威执行（双方都点「开战」也以房主为准）
    if (Net.isGuest()) {
      if (state === "shop") Net.sendCmd("shopGo");
      return;
    }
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
    AudioSys.menuSelect();
    refreshShopUi();
    syncHud();
    return true;
  }

  function shopIconURL(kind) {
    if (typeof Tanks3D !== "undefined" && Tanks3D.powerupIconURL) return Tanks3D.powerupIconURL(kind, 72);
    return "";
  }

  function shopBuyFor(playerIdx) {
    // 客机：购买发命令由房主权威扣款（光标可本地随便动，结果以快照为准）
    if (Net.isGuest()) {
      if (state !== "shop" || playerIdx !== 1) return; // 客机设备只能给自己（P2）买
      const sel = shopSel[playerIdx] || 0;
      Net.sendCmd("buy", { pi: playerIdx, kind: SHOP_ORDER[sel] });
      return;
    }
    if (state !== "shop") return;
    const sel = shopSel[playerIdx] || 0;
    const kind = SHOP_ORDER[sel];
    if (!buyShopItem(playerIdx, kind)) AudioSys.steel();
  }

  // 商店网格列数：单人 6×2、双人 4×3；窄屏统一 4 列保证触控目标够大。
  // CSS 只作兜底，实际列数由 buildShopPanel 写入内联样式，这里用同一换算移动光标。
  function shopCols() {
    if (mode === 2) return 4;
    // 触屏 / 窄屏统一 4 列，保证点按目标够大且横屏一屏塞下
    if (isTouch) return 4;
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
    const bagMax = CFG.BAG_SLOTS || 2;
    head.innerHTML = `<span class="who">玩家${playerIdx + 1}</span>`
      + `<span class="sc">得分 <b>${p ? p.score : 0}</b></span>`
      + `<span class="bg">已购 ${bagLen}/${bagMax}</span>`;
    panel.appendChild(head);

    const grid = document.createElement("div");
    grid.className = "shop-grid";
    grid.style.gridTemplateColumns = "repeat(" + shopCols() + ", 1fr)";
    const full = bagLen >= bagMax;
    const sel = shopSel[playerIdx] || 0;
    for (let i = 0; i < SHOP_ORDER.length; i++) {
      const kind = SHOP_ORDER[i];
      const price = (CFG.SHOP_PRICES && CFG.SHOP_PRICES[kind]) || 0;
      const owned = (p && p.bag) ? p.bag.filter((k) => k === kind).length : 0;
      const can = p && !full && p.score >= price;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "shop-item"
        + (i === sel ? " selected" : "")
        + (owned ? " owned" : "")
        + (can ? "" : " disabled");
      btn.dataset.idx = String(i);
      const icon = shopIconURL(kind);
      // 已购用角标打勾代替底部道具栏；同种买多次显示数量
      const ck = owned
        ? `<span class="ck" aria-hidden="true">${owned > 1 ? "✓" + owned : "✓"}</span>`
        : "";
      btn.innerHTML = ck
        + (icon ? `<img class="ic" src="${icon}" alt="">` : "")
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

    // 桌面仍保留道具栏预览；触屏隐藏（已购打勾 + 头栏「已购 x/y」），腾出开战按钮空间
    if (!isTouch) {
      const bagRow = document.createElement("div");
      bagRow.className = "shop-bag-row";
      for (let s = 0; s < bagMax; s++) {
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
    }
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
      Object.assign(p, { cx, cy: 24, dir: 0, alive: true, spawnFx: 30, cooldown: 0 });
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
  const OVERLAYS = ["ov-menu", "ov-lobby", "ov-stages", "ov-shop", "ov-intro", "ov-pause", "ov-clear", "ov-over", "ov-ending"];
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
    enemies.push(e);
    boss = e;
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
    if (smashed) { mapVersion++; AudioSys.brick(); }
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
          if (!p || !p.alive || p.shield > 0 || p.heliT > 0) continue; // 空中直升机碾不到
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
    return allTanks().filter(t => t.alive && !(t.heliT > 0) && Math.abs(t.cx - cx) < 1 && Math.abs(t.cy - cy) < 1);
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
        mapVersion++;
        FX.explosion(b.x, b.y, false, "#c8c8c8");
        hostFx(["boom", b.x, b.y, false, "#c8c8c8"]);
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
      mapVersion++;
      FX.explosion(b.x, b.y, false, tile === 6 ? "#6b3a26" : "#c06a48");
      hostFx(["boom", b.x, b.y, false, tile === 6 ? "#6b3a26" : "#c06a48"]);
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
    // 子弹对撞：收集其它在飞子弹到复用缓冲（每发子弹每个子步都会走到这里，不能每次新建数组）
    _otherBullets.length = 0;
    for (let i = 0; i < enemies.length; i++) collectLiveBullets(enemies[i].bullets, b);
    for (let i = 0; i < players.length; i++) {
      if (players[i]) collectLiveBullets(players[i].bullets, b);
    }
    for (let i = 0; i < _otherBullets.length; i++) {
      const ob = _otherBullets[i];
      if (Math.abs(ob.x - b.x) < 0.3 && Math.abs(ob.y - b.y) < 0.3) {
        b.dead = true; ob.dead = true;
        FX.hit(b.x, b.y);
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
    hostFx(["boom", c.x, c.y, true, e.color()]);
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
      hostFx(["score", c.x, c.y, base + bonus]);
      if (combo >= 2) {
        FX.text(c.x, c.y - 0.7, "COMBO x" + combo, "#ffd23f");
        hostFx(["text", c.x, c.y - 0.7, "COMBO x" + combo, "#ffd23f"]);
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
      bossKiller = b.owner === "player" ? (killer != null ? killer : ownerIdx(b)) : 0;
      // Boss 阵亡：战斗 BGM 即刻收束，余下交给死亡演出的爆炸声
      bossMusTier = 0;
      bossMusDelay = 0;
      AudioSys.stopBgm();
      FX.explosion(t.cx + 1, t.cy + 1, true, "#ff6050");
      hostFx(["boom", t.cx + 1, t.cy + 1, true, "#ff6050"]);
      AudioSys.bigBoom();
      GamepadInput.rumble("all", 500, 0.8, 1);
    } else {
      // 血量联动音乐：2/3 与 1/3 两道换档线（50% 狂暴为玩法分层，与音乐错开）
      updateBossMusicTier(t);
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
    hostFx(["fusion", x, yTop, yBot]);
    AudioSys.fusion();
    GamepadInput.rumble("all", 260, 0.7, 1);

    // 贯穿摧毁砖墙（覆盖范围内；基地护墙豁免）
    let beamCleared = false;
    for (let y = yTop; y <= yBot; y++) {
      const t = map[y][col];
      if ((t === 1 || t === 6) && covered(y) && !isBaseWall(col, y)) {
        map[y][col] = 0;
        Render.updateTile(col, y, 0);
        FX.explosion(col + 0.5, y + 0.5, false, "#c06a48");
        beamCleared = true;
      }
    }
    if (beamCleared) mapVersion++;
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
    hostFx(["boom", c.x, c.y, true, p.color()]);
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
    hostFx(["boom", eagle.cx + 1, eagle.cy + 1, true, "#d8b749"]);
    AudioSys.bigBoom();
    GamepadInput.rumble("all", 500, 0.8, 1);
    // 帧计数替代 setTimeout：startStage / backToMenu 清零即等价于原 runId 作废
    eagleOverDelay = Math.round(800 / CFG.TICK_MS);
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
      // 帧计数替代 setTimeout（netTickTimers 中倒数，回菜单 / 重开清零作废）
      overDelay = Math.round(900 / CFG.TICK_MS);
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
    overReason = reason + " · 止步" + stageTitle(stage);
    const reached = stage + 1;
    if (reached > best) { best = reached; localStorage.setItem("tank3d_best", best); }
    bossMusTier = 0;
    bossMusDelay = 0;
    AudioSys.stopBgm();
    const rec = recordScores();
    if (rec.list.length && rec.list[0].fresh) AudioSys.hiScore();
    $("over-title").textContent = "GAME OVER";
    $("over-reason").textContent = overReason;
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
    // 客机：确认命令交房主执行（下一关 / 结局的推进以房主状态为准）
    if (Net.isGuest()) {
      if (state === "clear") Net.sendCmd("clearNext");
      return;
    }
    if (state !== "clear") return;
    if (clearRun && !clearRun.ready) { finishClearTally(); return; }
    if (!runEndless && stage === STAGES.length - 1) { beginEnding(); return; }
    startStage(stage + 1, "next");
  }

  function clearEndingTimer() {
    endingFrames = 0;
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
    // 帧计数替代 setTimeout（netTickTimers 中倒数；客机跟随快照的 endingIdx）
    endingFrames = Math.round(ENDING_MS / CFG.TICK_MS);
  }

  function advanceEnding() {
    // 客机：翻页命令交房主（双方都按也只需房主推进一次）
    if (Net.isGuest()) {
      if (state === "ending") Net.sendCmd("endingNext");
      return;
    }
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
        mapVersion++;
        baseSteelTimer = 1200;
        break;
      case "life":
        p.lives++;
        p.maxHp = playerMaxHp();
        p.hp = p.maxHp;
        AudioSys.life();
        break;
      case "boot":
        p.boostTimer = Math.max(p.boostTimer, 480);
        break;
      case "heal":
        p.maxHp = playerMaxHp();
        p.hp = p.maxHp;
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
        freezeTimer = Math.max(freezeTimer, 300); // 附带 5 秒短冻结
        AudioSys.bigBoom();
        break;
      case "ship":
        p.ship = true; // 永久渡水，直到阵亡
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
        break;
    }
    GamepadInput.rumble(padSlotOf(p.kind === "p1" ? 0 : 1), 120, 0.6, 0.3);
    if (kind !== "life" && kind !== "heli") AudioSys.powerup();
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
    if (touchItemEdge) { itemPulse[0] = itemPulse[0] || touchItemEdge; touchItemEdge = false; }

    // 客机：只发本机输入 + 应用快照 + 绘制，绝不跑权威 update（不随机、不 AI、不判定）
    if (Net.isGuest()) { guestFrame(); return; }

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
      netTickTimers(); // 横幅 / 判负 / 结局倒计时（独立于 play，暂停也走表——与原 wall-clock 一致）
    }
    if (acc >= CFG.TICK_MS) acc = 0; // 防堆积
    // 房主每渲染帧广播权威快照（UDP 式：丢包等下一份覆盖，不重发）
    if (Net.isHost() && Net.connected()) Net.send({ t: "snap", ...buildSnap() });
    draw();
    requestAnimationFrame(frame);
  }

  // 原 setTimeout 改成的帧计数倒计时（开场横幅 / 基地被毁判负 / 全军覆没判负 / 结局翻页）。
  // 仅 host 与单机运行；客机经快照跟随状态。清零点（startStage / backToMenu）
  // 等价于原 runId 令牌作废：回菜单 / 重开后旧倒计时不再触发。
  function netTickTimers() {
    if (state === "intro" && introFrames > 0 && --introFrames === 0) {
      introFrames = 0;
      state = "play";
      syncHud();
      // 横幅淡出而不是瞬间消失：战场由虚化渐变到清晰，淡完由 hideAllExcept 真正隐藏
      hideAllExcept(null, CFG.OVERLAY_FADE_MS);
    }
    if (state === "ending" && endingFrames > 0 && --endingFrames === 0) {
      endingFrames = 0;
      advanceEnding();
    }
    if (eagleOverDelay > 0 && --eagleOverDelay === 0 && eagle.dead && state !== "over") {
      gameOver("基地被毁");
    }
    if (overDelay > 0 && --overDelay === 0 && state !== "over") {
      if (players.filter(playerStillInFight).length === 0) gameOver("全军覆没");
    }
  }

  // ---- 客机（guest）主循环：采样本机输入 → 发送 → 应用最新快照 → 绘制 ----
  function guestFrame() {
    // 方向：方向键优先、WASD 兜底（客机键位随玩家习惯），再次手柄①、最后触屏摇杆
    let dir = -1;
    if (keys[KEYMAP_P2.up]) dir = 0;
    else if (keys[KEYMAP_P2.right]) dir = 1;
    else if (keys[KEYMAP_P2.down]) dir = 2;
    else if (keys[KEYMAP_P2.left]) dir = 3;
    if (dir < 0) {
      if (keys[KEYMAP_P1.up]) dir = 0;
      else if (keys[KEYMAP_P1.right]) dir = 1;
      else if (keys[KEYMAP_P1.down]) dir = 2;
      else if (keys[KEYMAP_P1.left]) dir = 3;
    }
    if (dir < 0) dir = GamepadInput.direction(0);
    if (dir < 0 && touchDir >= 0) dir = touchDir;
    const fire = !!(keys[KEYMAP_P2.fire] || keys[KEYMAP_P1.fire] || touchFire || GamepadInput.firing(0));
    // 道具边沿：任一键位道具键 / 手柄 / 触屏道具键（一次性，房主消费）
    const itemEdge = !!(itemPulse[0] || itemPulse[1] || GamepadInput.itemEdge(0));
    itemPulse[0] = false; itemPulse[1] = false;
    Net.sendInput(dir, fire, itemEdge);

    // 应用帧内收到的最新快照（多份到达只应用最后一份）
    const snap = pendingSnap;
    pendingSnap = null;
    if (snap) applySnap(snap);
    // 重放积压的演出事件（与快照应用解耦：状态以最新快照为准，事件一条不丢）
    if (fxQueue.length) { for (const ev of fxQueue) replayFx(ev); fxQueue.length = 0; }
    FX.update();
    draw();
    requestAnimationFrame(frame);
  }

  // ---- 局域网快照（host 权威 → guest 镜像）----
  // 演出事件日志：仅房主在线时积累（上限防断线堆积），随快照下发、客机重放
  function hostFx(ev) {
    if (Net.isHost() && fxLog.length < 96) fxLog.push(ev);
  }

  // 坦克序列化：遍历全部自有可枚举属性（class 方法不可枚举、自动排除），
  // 天然覆盖 Boss 的蓄力 / 召唤 / 弹幕等附加字段；子弹压成定长数组省流量
  function serTank(t) {
    if (!t) return null;
    const o = {};
    for (const k in t) {
      const v = t[k];
      if (k === "bullets") {
        const bs = [];
        for (const b of v) {
          if (b.dead) continue;
          bs.push([+b.x.toFixed(3), +b.y.toFixed(3), b.dir, +b.speed.toFixed(4),
                   b.owner, b.power, b.heli ? 1 : 0, +(b.dist || 0).toFixed(2)]);
        }
        o.bullets = bs;
      } else if (Array.isArray(v)) {
        o[k] = v.slice(); // bag 等：直接拷贝
      } else if (typeof v === "number") {
        o[k] = Number.isInteger(v) ? v : +v.toFixed(3); // 坐标浮点压精度
      } else if (typeof v !== "object" && typeof v !== "function") {
        o[k] = v;
      }
    }
    return o;
  }

  // 坦克反序列化：按快照重建实例（客机只用于渲染与 HUD，从不跑 update）
  function deserTank(o) {
    const t = new Tank(o.kind || "e1", o.cx || 0, o.cy || 0, o.dir || 0);
    for (const k in o) {
      if (k === "bullets") continue;
      t[k] = o[k];
    }
    t.bullets = (o.bullets || []).map((b) => ({
      x: b[0], y: b[1], dir: b[2], speed: b[3], owner: b[4], power: b[5],
      dead: false, dist: b[7] || 0, heli: !!b[6],
    }));
    return t;
  }

  function buildSnap() {
    const s = {
      frameNo, state, stage, mode,
      runEndless, best,
      eagle: { cx: eagle.cx, cy: eagle.cy, dead: eagle.dead },
      spawnQueue: spawnQueue.map((q) => ({ type: q.type, powerup: !!q.powerup })),
      spawnTimer, freezeTimer,
      respawnTimers: [respawnTimers[1], respawnTimers[2]],
      baseSteelTimer, bossWarnTimer,
      bossDefeated, bossKiller,
      killTally,
      combo, comboTimer, comboAtkCd,
      duoFireTick: duoFireTick.slice(), duoFireX: duoFireX.slice(),
      bossMusTier, bossMusDelay,
      endingIdx,
      players: [], enemies: [],
      powerups: powerups.map((pu) => ({ kind: pu.kind, cx: pu.cx, cy: pu.cy })),
    };
    for (let i = 0; i < mode; i++) s.players.push(serTank(players[i]));
    for (const e of enemies) s.enemies.push(serTank(e));
    // 全图仅在版本号变化时下发（客机据此重建地形与草丛位图）
    if (mapVersion !== sentMapVersion) {
      s.map = map;
      s.grass = grass;
      s.baseWalls = baseWalls;
      sentMapVersion = mapVersion;
    }
    if (fxLog.length) s.fx = fxLog.splice(0, fxLog.length);
    if (state === "clear" && clearRun) {
      s.clear = {
        rows: clearRun.rows.map((r) => ({
          name: r.name, unit: r.unit, target: r.target.slice(),
          shown: r.shown.slice(), locked: !!r.locked, boss: !!r.boss,
        })),
        bonuses: clearRun.bonuses, bonusSum: clearRun.bonusSum,
        bonusSnap: clearRun.bonusSnap, bonusShown: clearRun.bonusShown,
        phase: clearRun.phase, row: clearRun.row,
        ready: clearRun.ready, special: !!clearRun.special,
      };
    }
    if (state === "over") {
      s.over = {
        reason: overReason,
        stats: ($("over-stats") || {}).innerHTML || "",
        rank: ($("over-rank") || {}).innerHTML || "",
      };
    }
    return s;
  }

  function applySnap(s) {
    const prevState = state;
    frameNo = s.frameNo || 0;
    stage = s.stage;
    mode = s.mode;
    runEndless = !!s.runEndless;
    if (typeof s.best === "number" && s.best > best) best = s.best;
    eagle.cx = s.eagle.cx; eagle.cy = s.eagle.cy; eagle.dead = s.eagle.dead;
    spawnQueue = s.spawnQueue || [];
    spawnTimer = s.spawnTimer;
    freezeTimer = s.freezeTimer;
    respawnTimers[1] = (s.respawnTimers || [0, 0])[0];
    respawnTimers[2] = (s.respawnTimers || [0, 0])[1];
    baseSteelTimer = s.baseSteelTimer;
    bossWarnTimer = s.bossWarnTimer;
    bossDefeated = s.bossDefeated;
    bossKiller = s.bossKiller;
    if (s.killTally) killTally = s.killTally;
    combo = s.combo; comboTimer = s.comboTimer; comboAtkCd = s.comboAtkCd;
    duoFireTick = s.duoFireTick || [-1, -1];
    duoFireX = s.duoFireX || [0, 0];
    endingIdx = s.endingIdx || 0;

    // 地图版本变化 → 整层重建（grass 换新数组，符合 grassMask 按引用缓存的约定）
    if (s.map) {
      map = s.map;
      grass = s.grass || [];
      baseWalls = s.baseWalls || [];
      if (window.Render && Render.buildTerrain) Render.buildTerrain(map);
    }

    // Boss 警报条（文字按关卡本地拼，开关随快照）
    const bw = $("boss-warn");
    if (bw) {
      bw.classList.toggle("hidden", !(bossWarnTimer > 0));
      if (bossWarnTimer > 0) {
        const wt = $("boss-warn-text");
        if (wt) wt.textContent = BOSS_WARN_TEXT[bossKindOf(stage)] || BOSS_WARN_TEXT[0];
      }
    }

    // 实体：整表重建 Tank 实例（不复用旧对象——客机数量随战况增减）
    players = [];
    for (let i = 0; i < mode; i++) {
      const o = (s.players || [])[i];
      players.push(o ? deserTank(o) : null);
    }
    enemies = [];
    for (const o of (s.enemies || [])) enemies.push(deserTank(o));
    boss = null;
    for (const e of enemies) if (e.kind === "boss") { boss = e; break; }
    powerups = (s.powerups || []).map((pu) => ({ kind: pu.kind, cx: pu.cx, cy: pu.cy }));

    // Boss BGM 档位跟随（只负责放曲，倒计时逻辑在房主）
    const prevDelay = bossMusDelay;
    bossMusTier = s.bossMusTier || 0;
    bossMusDelay = s.bossMusDelay || 0;
    if (prevDelay > 0 && bossMusDelay === 0 && bossMusTier > 0 && boss && boss.alive) {
      AudioSys.startBgm("boss", bossMusTier);
    }

    // 演出事件重放已移到收包侧（onNetMessage 入队 → guestFrame 统一重放），
    // 这里不再处理 s.fx：一帧多包时快照只应用最后一份，事件却在队列里一条不丢

    // 状态切换 UI（客机只搭遮罩，不跑任何游戏逻辑）
    if (s.state !== prevState) guestEnterState(s);

    // 结算 / 败北 / 结局屏数据（进入时写一次，防止 60Hz 重写 DOM）
    if (s.state === "clear" && s.clear) renderClearSnap(s.clear);
    if (s.state === "over" && s.over && !overDomDone) {
      overDomDone = true;
      const r = $("over-reason"); if (r) r.textContent = s.over.reason;
      const st = $("over-stats"); if (st) st.innerHTML = s.over.stats;
      const rk = $("over-rank"); if (rk) rk.innerHTML = s.over.rank;
    }
    if (s.state === "ending" && s.endingIdx !== guestEndingIdx) {
      guestEndingIdx = s.endingIdx || 0;
      showEndingLine();
    }
    syncHud();
  }

  // 客机状态切换 UI：对齐 host 侧各状态入口函数的遮罩 / 横幅 / BGM 表现，
  // 不跑任何游戏逻辑（不生成、不倒计时、不加分）；数据全部来自快照
  function guestEnterState(s) {
    state = s.state;
    overDomDone = false;
    guestEndingIdx = -1;
    switch (state) {
      case "shop":
        hideAllExcept("ov-shop");
        refreshShopUi();
        break;
      case "intro": {
        AudioSys.startBgm("battle");
        const meta = stageMeta(stage);
        const banner = $("banner-stage");
        if (banner) banner.textContent = stageTitle(stage);
        const nm = $("intro-name"); if (nm) nm.textContent = meta.name;
        const sb = $("intro-sub"); if (sb) sb.textContent = meta.sub + (meta.boss ? " · BOSS 关" : "");
        hideAllExcept("ov-intro");
        break;
      }
      case "play":
        // 与 host 一致的横幅淡出（淡完由 hideAllExcept 真正隐藏）
        hideAllExcept(null, CFG.OVERLAY_FADE_MS);
        break;
      case "paused":
        AudioSys.stopBgm();
        hideAllExcept("ov-pause");
        pauseSelect(0);
        break;
      case "clear": {
        AudioSys.stopBgm();
        hideAllExcept("ov-clear");
        const btn = $("btn-next");
        if (btn) {
          btn.textContent = (!runEndless && stage === STAGES.length - 1)
            ? "观看结局"
            : (runEndless ? "下一波 →" : "下一关 →");
          btn.classList.add("hidden");
        }
        const sp = $("clear-special");
        if (sp) { sp.textContent = ""; sp.classList.add("hidden"); }
        clearDomSig = ""; clearReadyDone = false; guestBonusShown = 0;
        break;
      }
      case "over":
        AudioSys.stopBgm();
        hideAllExcept("ov-over");
        break;
      case "ending":
        AudioSys.stopBgm();
        hideAllExcept("ov-ending");
        break;
      case "menu":
        hideAllExcept("ov-menu");
        menuSelect(0);
        break;
      default:
        // stagesel 等：客机不参与选关，停留在大厅卡「等待房主…」
        break;
    }
    resetPageScroll();
    syncHud();
  }

  // 客机结算板：首到复用 host 的 buildClearBoard 一族函数搭 DOM，
  // 之后每份快照只更新数字 / 奖励行（结构不变，避免每帧全量重建）
  function renderClearSnap(ci) {
    if (clearDomSig !== "b" + stage) {
      clearDomSig = "b" + stage;
      clearRun = {
        rows: ci.rows.map((r) => ({
          name: r.name, unit: r.unit, target: r.target.slice(),
          shown: r.shown.slice(), locked: !!r.locked, boss: !!r.boss,
        })),
        bonuses: ci.bonuses || [], bonusSum: ci.bonusSum || 0,
        bonusSnap: ci.bonusSnap || [],
        bonusShown: 0, row: ci.row || 0, phase: ci.phase, timer: 0,
        ready: !!ci.ready, special: !!ci.special, jingled: true,
        bonusEl: null, totalEl: null,
      };
      guestBonusShown = 0;
      buildClearBoard();
    }
    const s = clearRun;
    s.phase = ci.phase; s.row = ci.row || 0; s.ready = !!ci.ready;
    for (let i = 0; i < s.rows.length; i++) {
      const sr = ci.rows[i];
      const r = s.rows[i];
      if (!sr || !r) continue;
      r.shown[0] = sr.shown[0]; r.shown[1] = sr.shown[1];
      r.locked = !!sr.locked;
      writeClearRow(r);
    }
    while (guestBonusShown < (ci.bonusShown || 0)) revealBonusLine(guestBonusShown++);
    s.bonusShown = guestBonusShown;
    markClearRows();
    if (ci.ready && !clearReadyDone) {
      clearReadyDone = true;
      writeClearTotals();
      const sp = $("clear-special");
      if (sp && ci.special) {
        sp.textContent = "战役完成。结局即将开始";
        sp.classList.remove("hidden");
      }
      const btn = $("btn-next");
      if (btn) btn.classList.remove("hidden");
      AudioSys.stageClear();
    }
  }

  // 演出事件重放（与 hostFx 的埋点一一对应）
  function replayFx(ev) {
    if (!ev || !ev.length) return;
    switch (ev[0]) {
      case "boom": FX.explosion(ev[1], ev[2], ev[3], ev[4]); break;
      case "score": FX.score(ev[1], ev[2], ev[3]); break;
      case "text": FX.text(ev[1], ev[2], ev[3], ev[4], ev[5]); break;
      case "fusion":
        FX.beam(ev[1], ev[2], ev[3]);
        FX.text(ev[1], (ev[2] + ev[3] + 1) / 2, "合体攻击!", "#7dffd8", 14);
        FX.shake(5, 26);
        break;
    }
  }

  // ---- 局域网大厅（菜单「局域网合作」入口）----
  function openLobby() {
    state = "lobby";
    lobbyMode = "pick";
    hideAllExcept("ov-lobby");
    refreshLobbyUi();
    syncHud();
    resetPageScroll();
  }

  function lobbySetStatus(msg) {
    const el = $("lobby-status");
    if (el) el.textContent = msg;
  }

  function refreshLobbyUi() {
    const pick = lobbyMode === "pick";
    const hosting = lobbyMode === "hosting";
    const joining = lobbyMode === "joining";
    const btnHost = $("btn-host"), btnJoin = $("btn-join");
    const hostbox = $("lobby-hostbox"), joinbox = $("lobby-joinbox");
    if (btnHost) btnHost.classList.toggle("hidden", !pick);
    if (btnJoin) btnJoin.classList.toggle("hidden", !pick);
    if (hostbox) hostbox.classList.toggle("hidden", !hosting);
    if (joinbox) joinbox.classList.toggle("hidden", !joining);
  }

  function lobbyHost() {
    if (!Net.available()) { AudioSys.steel(); return; }
    AudioSys.menuSelect();
    lobbyMode = "hosting";
    refreshLobbyUi();
    lobbySetStatus("正在创建房间…");
    Net.startHost(8765).then((info) => {
      const addr = $("lobby-host-addr");
      const text = "ws://" + info.ip + ":" + info.port;
      if (addr) addr.textContent = text;
      lobbySetStatus("房间已创建 · 等待对方加入…（同 Wi-Fi 设备会自动发现，也可手输 " + text + "）");
    }, (err) => {
      lobbyMode = "pick";
      refreshLobbyUi();
      lobbySetStatus("创建房间失败：" + ((err && err.message) || err) + "，请重试或返回菜单");
    });
  }

  function lobbyJoinShow() {
    AudioSys.menuSelect();
    lobbyMode = "joining";
    refreshLobbyUi();
    lobbySetStatus("输入房主地址后点「连接」（同网房间一般会自动发现）");
    // 自动发现：把发现的第一个房间预填进输入框（发现失败也不影响手输）
    Net.discover().then((r) => {
      const svcs = (r && r.services) || [];
      const input = $("lobby-addr-input");
      if (svcs.length && input && !input.value) {
        const s0 = svcs[0] || {};
        input.value = "ws://" + (s0.ip || s0.host || s0.address || "") + ":" + (s0.port || 8765);
        lobbySetStatus("发现房间 " + input.value + " · 点「连接」加入");
      }
    });
  }

  function lobbyConnect() {
    const input = $("lobby-addr-input");
    let url = input ? String(input.value || "").trim() : "";
    if (!url) { lobbySetStatus("请先输入房主地址"); AudioSys.steel(); return; }
    if (!/^wss?:\/\//i.test(url)) url = "ws://" + url;
    AudioSys.menuSelect();
    lobbySetStatus("正在连接 " + url + " …");
    Net.connect(url).then(() => {
      lobbyMode = "waiting";
      refreshLobbyUi();
      lobbySetStatus("已连接 · 等待房主开始战斗…");
    }, (err) => {
      lobbySetStatus("连接失败：" + ((err && err.message) || err) + "，请检查地址与 Wi-Fi 后重试");
    });
  }

  // ---- 网络消息处理（init 时注册给 Net）----
  function onNetMessage(m) {
    if (!m || !m.t) return;
    if (m.t === "snap") {
      // 演出事件收包即入队：一帧内到达多份快照时只应用最后一份，
      // 但事件必须全部重放（buildSnap 取走即清，丢帧 = 丢演出）
      if (m.fx && m.fx.length) {
        for (const ev of m.fx) fxQueue.push(ev);
        if (fxQueue.length > 256) fxQueue.splice(0, fxQueue.length - 256);
      }
      pendingSnap = m;
      return;
    }
    if (m.t === "welcome") {                            // 客机：握手应答（难度仅展示，权威在房主）
      if (m.dk && DIFF_KEYS.indexOf(m.dk) >= 0) { diffKey = m.dk; refreshDiffRow(); syncHud(); }
      return;
    }
    if (m.t === "bye") { onNetPeerLost(); return; }    // 对端主动断开
    if (m.t === "cmd") { guestCmd(m); return; }        // 房主：客机命令
  }

  function onNetPeerConnected() {
    if (Net.isHost()) {
      // 客机加入：发握手；战斗中重连则强制全量快照并提示房主手动恢复
      Net.send({ t: "welcome", ver: Net.PROTO, dk: diffKey, mode: 2 });
      sentMapVersion = 0;
      if (state === "lobby") {
        mode = 2;
        runEndless = false;
        lobbySetStatus("对方已加入 · 请选关");
        openStages();
      } else {
        gamepadToast("对方已重连 · 按「继续游戏」恢复战斗");
      }
    } else if (Net.isGuest()) {
      lobbyMode = "waiting";
      refreshLobbyUi();
      lobbySetStatus("已连接 · 等待房主开始战斗…");
    }
  }

  function onNetPeerLost() {
    if (Net.isHost()) {
      // 客机掉线：暂停等待重连或返回菜单（房间保留，客机可重连同一地址）
      if (state === "play") togglePause();
      sentMapVersion = 0;
      gamepadToast("对方已断开 · 等待重连或返回菜单");
    } else {
      // 房主掉线：客机回菜单并清理角色（backToMenu 内部 disconnect + reset）
      gamepadToast("与房主的连接已断开");
      backToMenu();
    }
  }

  // 房主执行客机发来的命令（幂等：状态不符直接丢弃）
  function guestCmd(m) {
    if (!Net.isHost()) return;
    switch (m.c) {
      case "buy":
        if (state === "shop") buyShopItem(1, m.kind); // 客机固定买给 P2
        break;
      case "shopGo": confirmShop(); break;
      case "pause": if (state === "play") togglePause(); break;
      case "resume": if (state === "paused") togglePause(); break;
      case "restart":
        if (state === "paused" || state === "over") startStage(stage, "retry");
        break;
      case "clearNext": onClearConfirm(); break;
      case "overRetry": if (state === "over") startStage(stage, "retry"); break;
      case "endingNext": advanceEnding(); break;
    }
  }

  // 「重试本关」统一入口：客机发命令，host / 单机直接执行
  function requestRetry() {
    if (Net.isGuest()) {
      if (state === "paused" || state === "over") Net.sendCmd("restart");
      return;
    }
    startStage(stage, "retry");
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
        mapVersion++;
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
      // 局域网房主：P2 的输入来自客机快照包（缺包沿用上一帧，掉线时 net 层已复位）
      const netP2 = Net.isHost() && i === 1;
      const gi = netP2 ? Net.getGuestInput() : null;
      if (p.alive) {
        if (p.spawnFx > 0) p.spawnFx--;
        if (p.shield > 0) p.shield--;
        const km = i === 0 ? KEYMAP_P1 : KEYMAP_P2;
        const gp = padSlotOf(i); // 该玩家对应的手柄槽位
        let dir = -1;
        if (netP2) {
          dir = gi.dir;
        } else {
          if (keys[km.up]) dir = 0;
          else if (keys[km.right]) dir = 1;
          else if (keys[km.down]) dir = 2;
          else if (keys[km.left]) dir = 3;
          if (dir < 0) dir = GamepadInput.direction(gp); // 手柄：十字键 / 左摇杆
          if (dir < 0 && i === 0 && touchDir >= 0) dir = touchDir;
        }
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
        const fireHeld = netP2 ? gi.fire
          : (keys[km.fire] || GamepadInput.firing(gp) || (i === 0 && touchFire));
        if (fireHeld && p.spawnFx <= 0) {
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
        // 道具：客机走网络边沿（host 消费一次即清），本机沿用按键边沿
        const useItem = netP2 ? Net.consumeGuestItem() : itemPulse[i];
        if (useItem) { useBagItem(p); itemPulse[i] = false; }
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

    // Boss 死亡演出
    if (boss && boss.dying > 0) {
      boss.dying--;
      if (boss.dying % 12 === 0) {
        const ex = boss.cx + 0.5 + Math.random(), ey = boss.cy + 0.5 + Math.random() * 1;
        FX.explosion(ex, ey, true, "#ff7043");
        hostFx(["boom", ex, ey, true, "#ff7043"]);
        AudioSys.boom();
      }
      if (boss.dying === 0) {
        const p = bossKiller ? players[bossKiller - 1] : null;
        if (p) {
          const pts = CFG.BOSS_SCORE + stage * 100;
          p.score += pts;
          killTally[bossKiller].boss++;
          FX.score(boss.cx + 1, boss.cy + 1, pts);
          hostFx(["score", boss.cx + 1, boss.cy + 1, pts]);
        }
        FX.text(boss.cx + 1, boss.cy + 0.5, "BOSS 击破!", "#ffd23f", 14);
        hostFx(["text", boss.cx + 1, boss.cy + 0.5, "BOSS 击破!", "#ffd23f", 14]);
        dropPowerup();
        AudioSys.bigBoom();
        boss = null;
        bossDefeated = true;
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
    if (!eagle.dead && spawnQueue.length === 0 && enemies.length === 0 && bossWarnTimer === 0 && bossDefeated) {
      stageClear();
    }

    if (frameNo % 10 === 0) syncHud();
  }

  // ---- 绘制（Three.js）----
  // 被全屏遮罩盖住战场的状态（半透明底 + backdrop-filter 模糊）：3D 场景与 DOM 血条隔帧渲染。
  // 模糊后 30fps 看不出区别，省一半着色器渲染与合成器的重模糊；战斗与开场横幅仍每帧渲
  const LOW_RATE_STATES = { menu: 1, lobby: 1, stagesel: 1, shop: 1, paused: 1, clear: 1, over: 1, ending: 1 };
  const NO_HINTS = [];
  let lowRateTick = 0;
  function draw() {
    if (!window.Render) return;
    Render.clear();
    const lowRate = !!LOW_RATE_STATES[state] && (lowRateTick++ & 1) === 1;
    if (state === "menu" || state === "stagesel" || state === "lobby") {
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
    $("hud-stage").textContent = (state === "menu" || state === "lobby") ? "-" : stageTitle(stage);
    $("hud-best").textContent = bestTitle();
    $("hud-diff").textContent = diffPreset().label;
    const boardStageTitle = $("board-stage-title");
    if (boardStageTitle) {
      // 「第 N 关」已由上方「关卡」stat 显示，这里只补关卡名，不再重复关号。
      // 菜单 / 大厅 / 选关 / 开场横幅期间隐藏文字（横幅本身有关卡名，避免同屏重复）；
      // 这一行由 CSS 常驻占位，这里只切 visibility——用 display 切会让开战瞬间顶栏长高、整页下移
      boardStageTitle.textContent = stageMeta(stage).name;
      const showTitle = state !== "menu" && state !== "lobby" && state !== "stagesel" && state !== "intro";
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
        $("boss-name").textContent = stageMeta(stage).name + " · " + (BOSS_KIND_NAMES[boss.bossKind || 0] || "");
        $("boss-hp").style.width = Math.max(0, boss.hp / boss.maxHp * 100) + "%";
        $("boss-hp-text").textContent = Math.max(0, boss.hp) + " / " + boss.maxHp;
      }
    }

    $("menu-best").textContent = bestTitle();
    const tu = $("touch-ui");
    const touchPlay = !!(isTouch && state === "play");
    if (tu) tu.classList.toggle("hidden", !touchPlay);
    if (document.documentElement && document.documentElement.classList) {
      const root = document.documentElement;
      const wasPlay = root.classList.contains("touch-play");
      root.classList.toggle("touch-play", touchPlay);
      // 侧栏展开/收起会改战场尺寸，补一次 resize 让相机重新取景
      if (wasPlay !== touchPlay && window.Render && typeof window.Render.resize === "function") {
        requestAnimationFrame(() => { try { window.Render.resize(); } catch (e) {} });
      }
    }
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
    else if (idx === 1) {
      // 局域网合作：两台设备各当 P1 / P2（无 LanHost 插件的环境禁用此入口）
      if (!Net.available()) {
        AudioSys.steel();
        gamepadToast("此设备不支持局域网对战（需在 App 内运行）");
        return;
      }
      mode = 2;
      openLobby();
    }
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
    // 客机：暂停 / 恢复发命令由房主执行，本地状态跟随快照
    if (Net.isGuest()) {
      if (state === "play") Net.sendCmd("pause");
      else if (state === "paused") Net.sendCmd("resume");
      return;
    }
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
    // 局域网清理：房主离开 = 停房间（客机随之收到断开）；客机离开 = 断开连接
    // （房主那边对应「对方已断开 · 等待重连或返回菜单」）
    if (Net.isHost()) Net.stopHost();
    else if (Net.isGuest()) { Net.disconnect(); Net.reset(); }
    lobbyMode = "pick";
    state = "menu";
    players = [];
    enemies = [];
    boss = null;
    spawnQueue = [];
    clearRun = null;
    runEndless = false;
    bossMusTier = 0;
    bossMusDelay = 0;
    comboAtkCd = 0;
    duoFireTick = [-1, -1];
    introFrames = 0;
    clearEndingTimer();
    eagleOverDelay = 0; overDelay = 0;
    fxLog.length = 0;
    fxQueue.length = 0;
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
  // 坦克只走四向：用「主轴 + 轻微横屏偏置」判定；杆头视觉也贴到四向，
  // 避免手指在对角线、车子却只走单轴时「眼手不一致」的怪感。
  // 外观盘 .tc-pad-face 尺寸不变；#tc-pad 是更大的透明感应区。
  function setupTouch() {
    const pad = $("tc-pad"), stick = $("tc-stick"), fire = $("tc-fire");
    if (!pad || !fire) return;
    const face = pad.querySelector(".tc-pad-face");
    let padId = null;
    // 横屏拇指标定：略偏左右（1.18），减少「想左右却判成上下」
    const H_BIAS = 1.18;
    const dirFromDelta = (dx, dy) => {
      const ax = Math.abs(dx) * H_BIAS;
      const ay = Math.abs(dy);
      if (ax >= ay) return dx >= 0 ? 1 : 3;
      return dy >= 0 ? 2 : 0;
    };
    const placeStick = (dir, mag) => {
      let sx = 0, sy = 0;
      if (dir === 0) sy = -mag;
      else if (dir === 1) sx = mag;
      else if (dir === 2) sy = mag;
      else if (dir === 3) sx = -mag;
      stick.style.transform = `translate(calc(-50% + ${sx}px), calc(-50% + ${sy}px))`;
    };
    const updateDir = (e) => {
      if (e.cancelable) e.preventDefault();
      const r = pad.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      const dist = Math.hypot(dx, dy);
      const fr = face ? face.getBoundingClientRect() : r;
      const visualR = Math.min(fr.width, fr.height) * 0.5;
      const dead = Math.max(10, visualR * 0.22);
      const travel = Math.max(20, visualR * 0.78);
      if (dist < dead) {
        // 回中即停：不再沿用旧方向，避免「杆已回中车还在跑偏」
        touchDir = -1;
        stick.style.transform = "translate(-50%, -50%)";
        return;
      }
      // 轻滞回：新主轴要比当前轴明显一点才切换，防抖但不锁死
      let next = dirFromDelta(dx, dy);
      if (touchDir >= 0 && next !== touchDir) {
        const curVert = touchDir === 0 || touchDir === 2;
        const nextVert = next === 0 || next === 2;
        if (curVert !== nextVert) {
          const ax = Math.abs(dx) * H_BIAS, ay = Math.abs(dy);
          const dominant = curVert ? ay : ax;
          const other = curVert ? ax : ay;
          if (other < dominant * 1.08) next = touchDir;
        } else {
          // 同轴反向（上↔下 / 左↔右）立即切，不滞回
          next = dirFromDelta(dx, dy);
        }
      }
      touchDir = next;
      placeStick(touchDir, Math.min(dist, travel));
    };
    const end = (e) => {
      if (e.pointerId === padId) {
        padId = null;
        touchDir = -1;
        stick.style.transform = "translate(-50%, -50%)";
      }
    };
    pad.addEventListener("pointerdown", (e) => {
      if (e.cancelable) e.preventDefault();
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
    const ti = $("tc-item");
    if (ti) ti.addEventListener("pointerdown", (e) => { e.preventDefault(); touchItemEdge = true; });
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

    if (state === "lobby") {
      if (ev.back) backToMenu();
      return;
    }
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
        if (Net.isGuest() && pi === 0) continue; // 客机设备只操作自己的 P2 区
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
    if (state === "over" && ev.confirm) { requestRetry(); return; }
  }

  // 暂停菜单三项：继续 / 重新本关 / 返回菜单
  function pauseSelect(i) {
    pauseIdx = ((i % 3) + 3) % 3;
    const btns = [$("btn-resume"), $("btn-restart"), $("btn-quit")];
    for (let j = 0; j < btns.length; j++) btns[j].classList.toggle("selected", j === pauseIdx);
  }

  function pauseActivate() {
    if (pauseIdx === 0) togglePause();
    else if (pauseIdx === 1) requestRetry();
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
        if (Net.isGuest()) {
          // 客机只操作自己的 P2 区：方向键选、回车买、Esc 开战（都发命令给房主）
          if (e.code === "ArrowLeft") { moveShopSel(1, -1, false); AudioSys.menuMove(); }
          if (e.code === "ArrowRight") { moveShopSel(1, 1, false); AudioSys.menuMove(); }
          if (e.code === "ArrowUp") { moveShopSel(1, -1, true); AudioSys.menuMove(); }
          if (e.code === "ArrowDown") { moveShopSel(1, 1, true); AudioSys.menuMove(); }
          if (e.code === "Enter") { shopBuyFor(1); return; }
          if (e.code === "Escape") { confirmShop(); return; }
          return;
        }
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
      if (state === "lobby") {
        if (e.code === "Escape") backToMenu();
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
      if (state === "over" && (e.code === "Enter" || e.code === "Space")) { requestRetry(); return; }
    });
    window.addEventListener("keyup", (e) => { keys[e.code] = false; });

    // 失焦自动暂停 + 清空按键（防卡键）；客机不发令（暂停权威在房主）
    window.addEventListener("blur", () => {
      for (const k in keys) keys[k] = false;
      touchDir = -1; touchFire = false;
      if (state === "play" && !Net.isGuest()) togglePause();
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
    $("btn-retry").addEventListener("click", requestRetry);
    $("btn-back").addEventListener("click", backToMenu);
    $("btn-home").addEventListener("click", backToMenu);
    $("btn-resume").addEventListener("click", togglePause);
    $("btn-restart").addEventListener("click", requestRetry);
    $("btn-pause").addEventListener("click", togglePause);
    $("btn-quit").addEventListener("click", backToMenu);
    ["btn-resume", "btn-restart", "btn-quit"].forEach((id, i) => {
      const b = $(id);
      if (b) b.addEventListener("mouseenter", () => pauseSelect(i));
    });
    $("btn-mute").addEventListener("click", toggleMute);

    // 局域网大厅按钮（创建 / 加入 / 连接 / 返回）
    const btnHost = $("btn-host");
    if (btnHost) btnHost.addEventListener("click", lobbyHost);
    const btnJoin = $("btn-join");
    if (btnJoin) btnJoin.addEventListener("click", lobbyJoinShow);
    const btnConnect = $("btn-connect");
    if (btnConnect) btnConnect.addEventListener("click", lobbyConnect);
    const btnLobbyBack = $("btn-lobby-back");
    if (btnLobbyBack) btnLobbyBack.addEventListener("click", backToMenu);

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
    const inCapacitor = !!(window.Capacitor && window.Capacitor.isNativePlatform &&
      window.Capacitor.isNativePlatform());
    isTouch = inCapacitor ||
      (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) ||
      ("ontouchstart" in window);
    // Capacitor App / 粗指针：打标给 CSS 走横屏侧栏布局（摇杆左右、战场最大化）
    if (document.documentElement && document.documentElement.classList) {
      document.documentElement.classList.toggle("is-touch", !!isTouch);
    }
    // 局域网层：注册消息回调；无插件环境（浏览器调试）available() 为 false，大厅入口禁用
    netReady = Net.init({
      onMessage: onNetMessage,
      onPeerConnected: onNetPeerConnected,
      onPeerDisconnected: onNetPeerLost,
    });
    // WebView / 浏览器自动播放策略：首次触摸或按键时恢复音频上下文（幂等）
    const unlockAudio = () => { AudioSys.unlock(); };
    window.addEventListener("pointerdown", unlockAudio, { once: true });
    window.addEventListener("keydown", unlockAudio, { once: true });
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
      get mode() { return mode; },
      get players() { return players; },
      get enemies() { return enemies; },
      get boss() { return boss; },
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
      // ---- 局域网调试 / 冒烟测试入口 ----
      get netRole() { return Net.role(); },
      get netConnected() { return Net.connected(); },
      get netReady() { return netReady; },
      get lobbyMode() { return lobbyMode; },
      get frameNo() { return frameNo; },
      get pendingSnap() { return pendingSnap; },
      get mapVersion() { return mapVersion; },
      resendMap: () => { sentMapVersion = 0; }, // 测试 / 重连：强制下一份快照带全图
      openLobby,
      lobbyHost,
      lobbyJoinShow,
      lobbyConnect: (url) => {
        const inp = $("lobby-addr-input");
        if (inp && url != null) inp.value = url;
        lobbyConnect();
      },
      buildSnap,
      applySnap,
      netCmd: (c, extra) => Net.sendCmd(c, extra),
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
