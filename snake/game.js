/* =====================================================
 * 贪吃蛇 Snake
 * 方向键 / WASD 控制，空格暂停，R 重开，手机支持滑动
 * 支持速度档位调节与随机障碍物
 * ===================================================== */
(() => {
  "use strict";

  /* ---------- 常量 ---------- */
  const SIZE = 600;          // 逻辑画布尺寸
  const GRID = 20;           // 网格数
  const CELL = SIZE / GRID;  // 每格像素
  const BEST_KEY = "snake.best.v1";
  const SPEED_KEY = "snake.speed.v1";
  const OBSTACLE_KEY = "snake.obstacles.v1";
  const WRAP_KEY = "snake.wrap.v1";

  const HEAD_RGB = [74, 222, 128];   // #4ade80
  const TAIL_RGB = [21, 94, 54];     // 深绿

  // 速度档位：数字越大越快
  const SPEEDS = [
    { label: "慢", interval: 175 },
    { label: "普通", interval: 140 },
    { label: "快", interval: 110 },
    { label: "很快", interval: 85 },
    { label: "极速", interval: 60 },
  ];

  // 障碍物档位：目标格子数
  const OBSTACLE_CELLS = { none: 0, few: 8, many: 18 };

  // 单帧最多追赶的步数：长时间卡顿/切后台回来时避免蛇"快进"导致必死
  const MAX_CATCHUP = 4;

  // 结算后锁定重开输入的时长，防止死亡瞬间连按方向键误触重开
  const RESTART_LOCK_MS = 500;

  /* ---------- 安全存储 ---------- */
  // 隐私模式、部分内嵌 WebView 下 localStorage 会抛异常，统一包一层容错
  const storage = {
    get(key) {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(key, value);
      } catch {
        /* 存储不可用时仅丢失持久化，不影响游玩 */
      }
    },
  };

  /* ---------- DOM ---------- */
  const canvas = document.getElementById("board");
  const ctx = canvas.getContext("2d");
  const scoreEl = document.getElementById("score");
  const bestEl = document.getElementById("best");
  const lengthEl = document.getElementById("length");
  const speedEl = document.getElementById("speedLevel");
  const overlay = document.getElementById("overlay");
  const overlayEmoji = document.getElementById("overlayEmoji");
  const overlayTitle = document.getElementById("overlayTitle");
  const overlayText = document.getElementById("overlayText");
  const startBtn = document.getElementById("startBtn");
  const pauseBtn = document.getElementById("pauseBtn");
  const restartBtn = document.getElementById("restartBtn");
  const wrapToggle = document.getElementById("wrapToggle");
  const toastEl = document.getElementById("toast");
  const speedBtns = Array.from(document.querySelectorAll("#speedGroup .seg-btn"));
  const obstacleBtns = Array.from(document.querySelectorAll("#obstacleGroup .seg-btn"));

  /* ---------- 画布高清适配 ---------- */
  function setupCanvas() {
    const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    canvas.width = SIZE * dpr;
    canvas.height = SIZE * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  setupCanvas();
  window.addEventListener("resize", setupCanvas);

  /* ---------- 状态 ---------- */
  let snake = [];            // [{x,y}], 蛇头在 [0]
  let dir = { x: 1, y: 0 };  // 当前移动方向
  let dirQueue = [];         // 方向输入队列，避免一帧内两次按键反向
  let food = { x: 5, y: 5 };
  let obstacles = [];        // 静态障碍物格子
  let obstacleSet = new Set();
  let score = 0;
  const savedBest = Number(storage.get(BEST_KEY));
  let best = Number.isFinite(savedBest) && savedBest > 0 ? Math.floor(savedBest) : 0;

  const savedSpeedRaw = storage.get(SPEED_KEY);
  const savedSpeed = savedSpeedRaw === null ? NaN : Number(savedSpeedRaw);
  let speedIndex = Number.isInteger(savedSpeed)
    ? Math.min(Math.max(savedSpeed, 0), SPEEDS.length - 1)
    : 1;
  let interval = SPEEDS[speedIndex].interval;

  const savedMode = storage.get(OBSTACLE_KEY);
  let obstacleMode = savedMode && OBSTACLE_CELLS[savedMode] !== undefined ? savedMode : "few";

  // 穿墙默认开启，只有明确存过 "0" 才关闭
  let wrapEnabled = storage.get(WRAP_KEY) !== "0";

  let state = "ready";       // ready | running | paused | over | win
  let rafId = null;
  let lastTime = 0;
  let acc = 0;
  let restartLockUntil = 0;  // 结算画面短暂锁定重开输入的时间戳

  bestEl.textContent = best;

  /* ---------- 小工具 ---------- */
  const rand = (n) => Math.floor(Math.random() * n);

  function lerpColor(a, b, t) {
    return `rgb(${Math.round(a[0] + (b[0] - a[0]) * t)},${Math.round(
      a[1] + (b[1] - a[1]) * t
    )},${Math.round(a[2] + (b[2] - a[2]) * t)})`;
  }

  function roundRectPath(x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
    else {
      // 兼容旧浏览器
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }
  }

  /* ---------- 速度 / 障碍设置 ---------- */
  function updateSpeedUI() {
    speedBtns.forEach((btn) => {
      const active = Number(btn.dataset.level) === speedIndex;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-checked", String(active));
    });
    speedEl.textContent = SPEEDS[speedIndex].label;
  }

  function setSpeed(index, persist = true) {
    speedIndex = Math.min(Math.max(index, 0), SPEEDS.length - 1);
    interval = SPEEDS[speedIndex].interval;
    updateSpeedUI();
    if (persist) storage.set(SPEED_KEY, String(speedIndex));
  }

  function updateObstacleUI() {
    obstacleBtns.forEach((btn) => {
      const active = btn.dataset.obstacles === obstacleMode;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-checked", String(active));
    });
  }

  function updateWrapUI() {
    wrapToggle.setAttribute("aria-checked", String(wrapEnabled));
    wrapToggle.title = `穿墙模式：${wrapEnabled ? "开" : "关"}`;
  }

  function setWrap(on, persist = true) {
    wrapEnabled = Boolean(on);
    updateWrapUI();
    if (persist) storage.set(WRAP_KEY, wrapEnabled ? "1" : "0");
  }

  function setObstacleMode(mode, persist = true) {
    if (OBSTACLE_CELLS[mode] === undefined) return;
    obstacleMode = mode;
    updateObstacleUI();
    if (persist) storage.set(OBSTACLE_KEY, mode);
    // 还没开局时立即刷新预览；游戏中则等下一局生效，避免障碍突然出现在蛇身上
    if (state === "ready") {
      generateObstacles();
      spawnFood();
      draw(performance.now());
    } else {
      showToast("障碍设置将在下一局生效");
    }
  }

  /* ---------- 遮罩 ---------- */
  function showOverlay(emoji, title, text, btnLabel) {
    overlayEmoji.textContent = emoji;
    overlayTitle.textContent = title;
    overlayText.textContent = text;
    startBtn.textContent = btnLabel;
    overlay.classList.remove("hidden");
  }

  function hideOverlay() {
    overlay.classList.add("hidden");
  }

  /* ---------- 轻提示 ---------- */
  let toastTimer = null;
  function showToast(text) {
    toastEl.textContent = text;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 1800);
  }

  /* ---------- 障碍物生成 ---------- */
  function generateObstacles() {
    const target = OBSTACLE_CELLS[obstacleMode];
    const mid = Math.floor(GRID / 2);

    // 出生区域留白，避免一开局就被堵死
    const safe = new Set();
    for (let x = mid - 4; x <= mid + 6; x++) {
      for (let y = mid - 2; y <= mid + 2; y++) {
        if (x >= 0 && x < GRID && y >= 0 && y < GRID) safe.add(x + "," + y);
      }
    }

    let attempt = 0;
    do {
      obstacles = [];
      const blocked = new Set(safe);
      let guard = 0;

      // 随机撒 1~3 格长的石块，凑够目标格子数
      while (obstacles.length < target && guard++ < target * 40) {
        const horizontal = Math.random() < 0.5;
        const len = 1 + rand(3);
        const x = rand(GRID);
        const y = rand(GRID);
        const cells = [];
        let ok = true;

        for (let i = 0; i < len; i++) {
          const cx = x + (horizontal ? i : 0);
          const cy = y + (horizontal ? 0 : i);
          const key = cx + "," + cy;
          if (cx >= GRID || cy >= GRID || blocked.has(key)) {
            ok = false;
            break;
          }
          cells.push({ x: cx, y: cy });
        }
        if (!ok) continue;

        for (const c of cells) {
          obstacles.push(c);
          blocked.add(c.x + "," + c.y);
        }
      }

      obstacleSet = new Set(obstacles.map((o) => o.x + "," + o.y));
      // 空白区域必须连通，避免食物被围死在封闭口袋里
    } while (!freeSpaceConnected() && ++attempt < 12);
  }

  // 从蛇头出发泛洪（蛇身视为可穿越，因为尾巴会让出通路），
  // 返回所有不被障碍挡住的可达格子集合；穿墙开启时跨边界相邻
  function floodFillReachable() {
    const reachable = new Set();
    const start = snake[0];
    reachable.add(start.x + "," + start.y);
    const stack = [start];
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];

    while (stack.length) {
      const p = stack.pop();
      for (const [dx, dy] of dirs) {
        let nx = p.x + dx;
        let ny = p.y + dy;
        if (wrapEnabled) {
          nx = (nx + GRID) % GRID;
          ny = (ny + GRID) % GRID;
        } else if (nx < 0 || nx >= GRID || ny < 0 || ny >= GRID) {
          continue;
        }
        const key = nx + "," + ny;
        if (obstacleSet.has(key) || reachable.has(key)) continue;
        reachable.add(key);
        stack.push({ x: nx, y: ny });
      }
    }
    return reachable;
  }

  function freeSpaceConnected() {
    return floodFillReachable().size === GRID * GRID - obstacleSet.size;
  }

  /* ---------- 游戏流程 ---------- */
  function reset() {
    const mid = Math.floor(GRID / 2);
    snake = [
      { x: mid, y: mid },
      { x: mid - 1, y: mid },
      { x: mid - 2, y: mid },
    ];
    dir = { x: 1, y: 0 };
    dirQueue = [];
    score = 0;
    generateObstacles();
    spawnFood();
    updateHud();
  }

  function spawnFood() {
    const occupied = new Set(snake.map((p) => p.x + "," + p.y));
    for (const o of obstacles) occupied.add(o.x + "," + o.y);
    if (occupied.size >= GRID * GRID) return false; // 棋盘被占满

    // 只在"蛇头可达"的空格里生成食物，避免落进被障碍封死的口袋
    const reachable = floodFillReachable();
    const candidates = [];
    for (let y = 0; y < GRID; y++) {
      for (let x = 0; x < GRID; x++) {
        const key = x + "," + y;
        if (!occupied.has(key) && reachable.has(key)) candidates.push({ x, y });
      }
    }
    if (candidates.length > 0) {
      food = candidates[rand(candidates.length)];
      return true;
    }

    // 兜底：理论上不会走到这里（可达集至少包含蛇头所在的连通域）
    let p;
    do {
      p = { x: rand(GRID), y: rand(GRID) };
    } while (occupied.has(p.x + "," + p.y));
    food = p;
    return true;
  }

  function updateHud() {
    scoreEl.textContent = score;
    // 实时展示最高分：本局超过纪录时立即刷新，不必等到结算
    bestEl.textContent = Math.max(best, score);
    lengthEl.textContent = snake.length;
  }

  function start(initialDir) {
    reset();
    if (initialDir) dir = initialDir;
    state = "running";
    hideOverlay();
    pauseBtn.textContent = "⏸ 暂停";
    lastTime = performance.now();
    acc = 0;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(loop);
  }

  function togglePause() {
    if (state === "running") {
      state = "paused";
      dirQueue = []; // 清空未消化的转向输入，避免恢复后"莫名转弯"
      pauseBtn.textContent = "▶ 继续";
      showOverlay("⏸️", "已暂停", "休息一下，随时继续", "继续游戏");
    } else if (state === "paused") {
      state = "running";
      pauseBtn.textContent = "⏸ 暂停";
      hideOverlay();
      lastTime = performance.now();
      acc = 0;
      rafId = requestAnimationFrame(loop);
    }
  }

  function gameOver(result) {
    const win = result === "win";
    state = win ? "win" : "over";
    if (rafId) cancelAnimationFrame(rafId);
    // 短暂锁定方向键/空格重开，避免死亡瞬间连按直接跳过结算画面
    restartLockUntil = performance.now() + RESTART_LOCK_MS;
    const isNewBest = score > best;
    if (isNewBest) {
      best = score;
      storage.set(BEST_KEY, String(best));
    }
    updateHud();
    if (win) {
      showOverlay("🏆", "你赢了！", `棋盘已被填满，最终得分 ${score} 分`, "再来一局");
    } else {
      const reason =
        { wall: "撞到墙壁了", self: "咬到自己的身体了", obstacle: "撞上障碍物了" }[result] ||
        "游戏结束";
      showOverlay(
        isNewBest ? "🎉" : "💥",
        isNewBest ? "新纪录！" : "游戏结束",
        `${reason}，本局得分 ${score} 分${
          isNewBest ? "，刷新了最高分！" : "，最高分 " + best + " 分"
        }`,
        "再来一局"
      );
    }
  }

  /* ---------- 核心逻辑 ---------- */
  function step() {
    // 从输入队列取出一个合法方向
    while (dirQueue.length) {
      const next = dirQueue.shift();
      if (next.x !== -dir.x || next.y !== -dir.y) {
        dir = next;
        break;
      }
    }

    const head = snake[0];
    let nx = head.x + dir.x;
    let ny = head.y + dir.y;

    // 撞墙：开启穿墙时从另一侧出现，否则结束
    if (nx < 0 || ny < 0 || nx >= GRID || ny >= GRID) {
      if (!wrapEnabled) {
        gameOver("wall");
        return;
      }
      nx = (nx + GRID) % GRID;
      ny = (ny + GRID) % GRID;
    }

    // 撞障碍物
    if (obstacleSet.has(nx + "," + ny)) {
      gameOver("obstacle");
      return;
    }

    const eating = nx === food.x && ny === food.y;

    // 撞自己（不吃时尾巴会让位，可排除尾格）
    const body = eating ? snake : snake.slice(0, -1);
    if (body.some((p) => p.x === nx && p.y === ny)) {
      gameOver("self");
      return;
    }

    snake.unshift({ x: nx, y: ny });
    if (eating) {
      score += 10;
      if (!spawnFood()) {
        updateHud();
        gameOver("win");
        return;
      }
    } else {
      snake.pop();
    }
    updateHud();
  }

  function loop(ts) {
    if (state !== "running") return;
    rafId = requestAnimationFrame(loop);
    acc += ts - lastTime;
    lastTime = ts;
    // 钳制累计时间并限制单帧步数：切后台/系统休眠回来时
    // 最多追赶 MAX_CATCHUP 步，避免蛇一瞬间"快进"几百格导致必死
    const maxAcc = interval * MAX_CATCHUP;
    if (acc > maxAcc) acc = maxAcc;
    let guard = 0;
    while (acc >= interval && state === "running" && guard++ < MAX_CATCHUP) {
      acc -= interval;
      step();
    }
    draw(ts);
  }

  /* ---------- 渲染 ---------- */
  function draw(ts) {
    // 背景
    ctx.fillStyle = "#0b1120";
    ctx.fillRect(0, 0, SIZE, SIZE);
    // 棋盘格
    ctx.fillStyle = "rgba(255,255,255,0.025)";
    for (let y = 0; y < GRID; y++) {
      for (let x = 0; x < GRID; x++) {
        if ((x + y) % 2 === 0) ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
      }
    }

    drawObstacles();
    drawFood(ts);
    drawSnake();
  }

  function drawObstacles() {
    const pad = 2;
    const radius = CELL * 0.18;

    for (const o of obstacles) {
      const x = o.x * CELL;
      const y = o.y * CELL;

      // 石块主体
      const g = ctx.createLinearGradient(x, y, x + CELL, y + CELL);
      g.addColorStop(0, "#64748b");
      g.addColorStop(0.5, "#475569");
      g.addColorStop(1, "#334155");
      ctx.fillStyle = g;
      roundRectPath(x + pad, y + pad, CELL - pad * 2, CELL - pad * 2, radius);
      ctx.fill();

      // 描边
      ctx.strokeStyle = "rgba(148,163,184,0.45)";
      ctx.lineWidth = 1;
      ctx.stroke();

      // 石砖高光
      ctx.strokeStyle = "rgba(226,232,240,0.18)";
      ctx.beginPath();
      ctx.moveTo(x + pad + CELL * 0.22, y + CELL * 0.34);
      ctx.lineTo(x + CELL - pad - CELL * 0.22, y + CELL * 0.34);
      ctx.stroke();

      // 暗角
      ctx.fillStyle = "rgba(15,23,42,0.28)";
      ctx.beginPath();
      ctx.arc(x + CELL * 0.74, y + CELL * 0.72, CELL * 0.09, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawFood(ts) {
    const cx = food.x * CELL + CELL / 2;
    const cy = food.y * CELL + CELL / 2;
    const pulse = Math.sin((ts || 0) / 250) * 1.5;
    const r = CELL * 0.32 + pulse;

    // 光晕
    const glow = ctx.createRadialGradient(cx, cy, r * 0.3, cx, cy, r * 2.2);
    glow.addColorStop(0, "rgba(248,113,113,0.45)");
    glow.addColorStop(1, "rgba(248,113,113,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 2.2, 0, Math.PI * 2);
    ctx.fill();

    // 果实
    const body = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.2, cx, cy, r);
    body.addColorStop(0, "#fca5a5");
    body.addColorStop(1, "#dc2626");
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // 叶子
    ctx.fillStyle = "#4ade80";
    ctx.beginPath();
    ctx.ellipse(cx + r * 0.25, cy - r * 1.05, r * 0.34, r * 0.18, -0.7, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawSnake() {
    const len = snake.length;
    const pad = 1.5;
    const radius = CELL * 0.32;

    // 从尾巴画到头，头部最后压在最上层
    for (let i = len - 1; i >= 0; i--) {
      const p = snake[i];
      const t = i / Math.max(1, len - 1); // 0 头 → 1 尾
      ctx.fillStyle = i === 0 ? `rgb(${HEAD_RGB.join(",")})` : lerpColor(HEAD_RGB, TAIL_RGB, t);
      roundRectPath(p.x * CELL + pad, p.y * CELL + pad, CELL - pad * 2, CELL - pad * 2, radius);
      ctx.fill();
    }

    // 头部高光描边
    const head = snake[0];
    ctx.strokeStyle = "rgba(255,255,255,0.35)";
    ctx.lineWidth = 1.5;
    roundRectPath(head.x * CELL + pad, head.y * CELL + pad, CELL - pad * 2, CELL - pad * 2, radius);
    ctx.stroke();

    // 眼睛（朝向当前移动方向）
    const hx = head.x * CELL + CELL / 2;
    const hy = head.y * CELL + CELL / 2;
    const d = dir;
    const px = -d.y; // 垂直方向
    const py = d.x;
    const fwd = CELL * 0.16;
    const side = CELL * 0.18;
    const eyeR = CELL * 0.13;
    const pupilR = eyeR * 0.55;

    for (const s of [1, -1]) {
      const ex = hx + d.x * fwd + px * side * s;
      const ey = hy + d.y * fwd + py * side * s;
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(ex, ey, eyeR, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#0f172a";
      ctx.beginPath();
      ctx.arc(ex + d.x * eyeR * 0.35, ey + d.y * eyeR * 0.35, pupilR, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /* ---------- 输入：方向 ---------- */
  const DIRS = {
    ArrowUp: { x: 0, y: -1 },
    ArrowDown: { x: 0, y: 1 },
    ArrowLeft: { x: -1, y: 0 },
    ArrowRight: { x: 1, y: 0 },
    w: { x: 0, y: -1 },
    s: { x: 0, y: 1 },
    a: { x: -1, y: 0 },
    d: { x: 1, y: 0 },
    W: { x: 0, y: -1 },
    S: { x: 0, y: 1 },
    A: { x: -1, y: 0 },
    D: { x: 1, y: 0 },
  };

  function enqueueDirection(d) {
    if (!d) return;
    // 与队列中最后一个（或当前）方向对比，忽略 180° 反向与重复
    const last = dirQueue.length ? dirQueue[dirQueue.length - 1] : dir;
    if ((d.x === -last.x && d.y === -last.y) || (d.x === last.x && d.y === last.y)) return;
    if (dirQueue.length < 3) dirQueue.push(d);
  }

  // 结算画面刚出现的一小段时间内忽略重开输入，防止连按误触
  const restartLocked = () => performance.now() < restartLockUntil;

  document.addEventListener("keydown", (e) => {
    const d = DIRS[e.key];
    if (d) {
      e.preventDefault();
      if (state === "ready" || state === "over" || state === "win") {
        if (!restartLocked()) start(d);
      } else if (state === "running") {
        enqueueDirection(d);
      }
      return;
    }
    if (e.key === "[" || e.key === "]") {
      e.preventDefault();
      setSpeed(speedIndex + (e.key === "]" ? 1 : -1));
      return;
    }
    if (e.key === " ") {
      e.preventDefault();
      if (state === "running" || state === "paused") togglePause();
      else if (state === "ready" || state === "over" || state === "win") {
        if (!restartLocked()) start();
      }
    } else if (e.key === "r" || e.key === "R") {
      if (state !== "ready") start();
    }
  });

  /* ---------- 输入：触屏滑动 ---------- */
  let touchStart = null;
  canvas.addEventListener(
    "touchstart",
    (e) => {
      const t = e.touches[0];
      touchStart = { x: t.clientX, y: t.clientY };
    },
    { passive: true }
  );

  canvas.addEventListener(
    "touchmove",
    (e) => {
      e.preventDefault(); // 阻止页面滚动
      if (!touchStart) return;
      const t = e.touches[0];
      const dx = t.clientX - touchStart.x;
      const dy = t.clientY - touchStart.y;
      const TH = 24;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < TH) return;
      const d =
        Math.abs(dx) > Math.abs(dy)
          ? dx > 0
            ? DIRS.ArrowRight
            : DIRS.ArrowLeft
          : dy > 0
          ? DIRS.ArrowDown
          : DIRS.ArrowUp;
      touchStart = { x: t.clientX, y: t.clientY }; // 连续滑动可连续转向
      if (state === "ready" || state === "over" || state === "win") {
        if (!restartLocked()) start(d);
      } else if (state === "running") enqueueDirection(d);
    },
    { passive: false }
  );

  /* ---------- 按钮 ---------- */
  startBtn.addEventListener("click", () => {
    if (state === "paused") togglePause();
    else start();
  });
  restartBtn.addEventListener("click", () => start());
  pauseBtn.addEventListener("click", () => {
    if (state === "running" || state === "paused") togglePause();
  });

  speedBtns.forEach((btn) => {
    btn.addEventListener("click", () => setSpeed(Number(btn.dataset.level)));
  });

  obstacleBtns.forEach((btn) => {
    btn.addEventListener("click", () => setObstacleMode(btn.dataset.obstacles));
  });

  wrapToggle.addEventListener("click", () => setWrap(!wrapEnabled));

  /* ---------- 切后台 / 失焦自动暂停 ---------- */
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && state === "running") togglePause();
  });
  window.addEventListener("blur", () => {
    if (state === "running") togglePause();
  });

  /* ---------- 初始化 ---------- */
  updateSpeedUI();
  updateObstacleUI();
  updateWrapUI();
  reset();
  draw(0);
  showOverlay(
    "🐍",
    "准备好了吗？",
    "方向键 / WASD 控制方向，躲避石块，吃到食物变长",
    "开始游戏"
  );
})();
