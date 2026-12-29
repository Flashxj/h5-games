'use strict';

/* ================= 地图 / 关卡（砖下道具与 2D 版同构；出口门开局生成于空地） ================= */
const Level = (() => {
  let map;       // map[y][x]
  let powerups;  // 藏在砖块里的道具：B/F/S/R/W/P/V/C/L/H | null
  let exitX = -1, exitY = -1;
  let exitRevealed = false;
  /* 出口稳定对象：渲染层每帧读取，字段原地更新而非新建（免每帧分配） */
  const exitObj = { tx: -1, ty: -1, revealed: false };
  function syncExit() {
    exitObj.tx = exitX;
    exitObj.ty = exitY;
    exitObj.revealed = exitRevealed;
  }

  function build() {
    map = [];
    powerups = [];
    exitX = -1; exitY = -1;
    exitRevealed = false;
    for (let y = 0; y < ROWS; y++) {
      map.push(new Array(COLS).fill(CELL.FLOOR));
      powerups.push(new Array(COLS).fill(null));
    }

    // 边界
    for (let x = 0; x < COLS; x++) { map[0][x] = CELL.HARD; map[ROWS - 1][x] = CELL.HARD; }
    for (let y = 0; y < ROWS; y++) { map[y][0] = CELL.HARD; map[y][COLS - 1] = CELL.HARD; }

    // 石柱（双偶数坐标）
    for (let y = 2; y < ROWS - 1; y += 2)
      for (let x = 2; x < COLS - 1; x += 2)
        map[y][x] = CELL.HARD;

    // 出生点空地：玩家出生角完整 L 形（P1 左上 / P2 右上，与 game.js PLAYER_SPAWN 对应，
    // 保证开局可移动），加上敌人优先出生的两个远角
    const free = [
      [1, 1], [2, 1], [1, 2],
      [COLS - 2, 1], [COLS - 3, 1], [COLS - 2, 2],
      [1, ROWS - 2], [COLS - 2, ROWS - 2],
    ];
    const isFree = (x, y) => free.some(([fx, fy]) => fx === x && fy === y);

    // 每关先生成出口门：落在空地上、开局即可见（不藏在砖下），避开出生附近
    const exitCands = [];
    for (let y = 1; y < ROWS - 1; y++)
      for (let x = 1; x < COLS - 1; x++) {
        if (map[y][x] !== CELL.FLOOR) continue;
        if (isFree(x, y)) continue;
        if (x + y <= 6) continue;
        exitCands.push([x, y]);
      }
    if (!exitCands.length) {
      for (let y = 1; y < ROWS - 1; y++)
        for (let x = 1; x < COLS - 1; x++) {
          if (map[y][x] !== CELL.FLOOR) continue;
          if (isFree(x, y)) continue;
          exitCands.push([x, y]);
        }
    }
    if (exitCands.length) {
      const ei = Math.floor(Math.random() * exitCands.length);
      [exitX, exitY] = exitCands[ei];
      exitRevealed = true;
    }

    // 随机砖块（跳过出生空地与已生成的出口格）
    for (let y = 1; y < ROWS - 1; y++)
      for (let x = 1; x < COLS - 1; x++) {
        if (map[y][x] !== CELL.FLOOR) continue;
        if (isFree(x, y)) continue;
        if (x === exitX && y === exitY) continue;
        if (Math.random() < 0.36) map[y][x] = CELL.BRICK;
      }

    // 出生安全验证（详见 ensureSafeSpawns）：在道具分配前执行，被拆砖必无道具
    ensureSafeSpawns();
    syncExit();

    const bricks = listBricks();
    // 每关 3~4 个道具（比 2D 版地图略大，适当加密）；出口已在空地上，不会叠道具
    const nItems = 3 + (Math.random() < 0.5 ? 1 : 0);
    const kinds = POWERUP_POOL;
    for (let i = 0; i < nItems && bricks.length; i++) {
      const k = Math.floor(Math.random() * bricks.length);
      const [x, y] = bricks.splice(k, 1)[0];
      powerups[y][x] = kinds[Math.floor(Math.random() * kinds.length)];
    }
  }

  /* 出生角（与 game.js PLAYER_SPAWN 一致：P1 左上 / P2 右上） */
  const SPAWN_CORNERS = [
    [1, 1],
    [COLS - 2, 1],
  ];

  /* ================= Boss 关竞技场（buildBoss） =================
     布局：中央掏空为开阔内场（Boss 战场），四周环形钢柱掩体（挡子弹直线、挡火焰），
     每边中央留 3 格宽缺口（2×2 的 Boss 可出入，玩家更易穿行）；
     外圈随机软砖藏道具（进场前也可在商店补给）；出口门开局隐藏于内场中心，
     Boss 被击败后才显形（game.js killBoss → setExit）。
     环框范围随 COLS/ROWS 派生：x∈[6, COLS-7]、y∈[3, ROWS-4]（21×13 即 6..14 × 3..9） */
  function bossRing() {
    const cx = Math.floor(COLS / 2), cy = Math.floor(ROWS / 2);
    return {
      x0: 6, x1: COLS - 7,
      y0: 3, y1: ROWS - 4,
      cx, cy,
      gapX: 1,   // 上下边中央缺口半宽（|x-cx| ≤ gapX 留空 → 3 格宽）
      gapY: 1,
    };
  }

  function buildBoss() {
    map = [];
    powerups = [];
    exitX = -1; exitY = -1;
    exitRevealed = false;
    for (let y = 0; y < ROWS; y++) {
      map.push(new Array(COLS).fill(CELL.FLOOR));
      powerups.push(new Array(COLS).fill(null));
    }

    // 边界
    for (let x = 0; x < COLS; x++) { map[0][x] = CELL.HARD; map[ROWS - 1][x] = CELL.HARD; }
    for (let y = 0; y < ROWS; y++) { map[y][0] = CELL.HARD; map[y][COLS - 1] = CELL.HARD; }

    const R = bossRing();

    // 钢柱环：上下边（避开中央缺口）
    for (let x = R.x0; x <= R.x1; x++) {
      if (Math.abs(x - R.cx) <= R.gapX) continue;
      map[R.y0][x] = CELL.HARD;
      map[R.y1][x] = CELL.HARD;
    }
    // 钢柱环：左右边（避开中央缺口；角部已由上下边覆盖）
    for (let y = R.y0 + 1; y <= R.y1 - 1; y++) {
      if (Math.abs(y - R.cy) <= R.gapY) continue;
      map[y][R.x0] = CELL.HARD;
      map[y][R.x1] = CELL.HARD;
    }

    // 出口门：内场中心，开局隐藏（Boss 死后显形）
    exitX = R.cx; exitY = R.cy;
    exitRevealed = false;

    // 外圈随机软砖（内场保持全空；跳过出生空地与出口格）
    const free = [
      [1, 1], [2, 1], [1, 2],
      [COLS - 2, 1], [COLS - 3, 1], [COLS - 2, 2],
      [1, ROWS - 2], [COLS - 2, ROWS - 2],
    ];
    const isFree = (x, y) => free.some(([fx, fy]) => fx === x && fy === y);
    const inRing = (x, y) => x >= R.x0 && x <= R.x1 && y >= R.y0 && y <= R.y1;
    for (let y = 1; y < ROWS - 1; y++) {
      for (let x = 1; x < COLS - 1; x++) {
        if (map[y][x] !== CELL.FLOOR) continue;
        if (inRing(x, y)) continue;          // 环框线与内场不落砖
        if (isFree(x, y)) continue;
        if (x === exitX && y === exitY) continue;
        if (Math.random() < 0.3) map[y][x] = CELL.BRICK;
      }
    }

    // 出生安全验证（与普通关同一套 BFS 规则）
    ensureSafeSpawns();
    syncExit();

    // Boss 关道具略多（4~5 个）：进场前靠商店，场内砖块是补救
    const bricks = listBricks();
    const nItems = 4 + (Math.random() < 0.5 ? 1 : 0);
    for (let i = 0; i < nItems && bricks.length; i++) {
      const k = Math.floor(Math.random() * bricks.length);
      const [x, y] = bricks.splice(k, 1)[0];
      powerups[y][x] = POWERUP_POOL[Math.floor(Math.random() * POWERUP_POOL.length)];
    }
  }

  /* 从出生角只走空地 BFS：返回可达空地数 + 紧邻的边界软砖（按 BFS 层序，离出生点由近到远） */
  function spawnArea(sx, sy) {
    const seen = new Set([sy * COLS + sx]);
    const queue = [[sx, sy]];
    const edgeBricks = [];
    let area = 0;
    while (queue.length) {
      const [cx, cy] = queue.shift();
      area++;
      for (let d = 0; d < 4; d++) {
        const nx = cx + DX[d], ny = cy + DY[d];
        if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
        const key = ny * COLS + nx;
        if (seen.has(key)) continue;
        seen.add(key);
        const c = map[ny][nx];
        if (c === CELL.FLOOR) queue.push([nx, ny]);
        else if (c === CELL.BRICK) edgeBricks.push([nx, ny]);
      }
    }
    return { area, edgeBricks };
  }

  /* 出生安全验证：保证每个出生角只走空地的可达格数 ≥ SPAWN_SAFE_AREA
     （L 形 3 格 + 1 格逃生格——火力 1 的弹落在角点时火焰恰好覆盖 L 形，
     逃生格让玩家 2 秒引信内有处可躲）。不足则拆掉离出生点最近的软砖。
     L 形外延格 (3,1)/(1,3) 等奇坐标必非石柱，只会是砖或空地，拆砖必可扩大面积 */
  function ensureSafeSpawns() {
    for (const [sx, sy] of SPAWN_CORNERS) {
      let guard = 8;   // 拆砖次数上限（正常 1 次内达标，防御性兜底）
      while (guard-- > 0) {
        const { area, edgeBricks } = spawnArea(sx, sy);
        if (area >= SPAWN_SAFE_AREA) break;
        if (!edgeBricks.length) break;   // 被石柱围死（结构上不可能，防御）
        const [bx, by] = edgeBricks[0];
        map[by][bx] = CELL.FLOOR;
      }
    }
  }

  function listBricks() {
    const bricks = [];
    for (let y = 1; y < ROWS - 1; y++)
      for (let x = 1; x < COLS - 1; x++)
        if (map[y][x] === CELL.BRICK) bricks.push([x, y]);
    return bricks;
  }

  return {
    build,
    buildBoss,
    cell(tx, ty) {
      if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) return CELL.HARD;
      return map[ty][tx];
    },
    isBrick(tx, ty) { return this.cell(tx, ty) === CELL.BRICK; },
    removeBrick(tx, ty) {
      map[ty][tx] = CELL.FLOOR;
      if (tx === exitX && ty === exitY) {
        exitRevealed = true;
        syncExit();
      }
    },
    setBrick(tx, ty) {
      if (tx <= 0 || ty <= 0 || tx >= COLS - 1 || ty >= ROWS - 1) return;
      if (map[ty][tx] === CELL.HARD) return;
      map[ty][tx] = CELL.BRICK;
    },
    pickupAt(tx, ty) {
      const p = powerups[ty][tx];
      powerups[ty][tx] = null;
      return p;
    },
    peekPickup(tx, ty) {
      return powerups[ty] && powerups[ty][tx];
    },
    exit() { return exitObj; },
    revealExit() { exitRevealed = true; syncExit(); },
    isExit(tx, ty) { return tx === exitX && ty === exitY; },
    /** 强制指定出口（测试 / Boss 关击败后显形） */
    setExit(tx, ty, revealed) {
      exitX = tx; exitY = ty;
      exitRevealed = !!revealed;
      syncExit();
    },
  };
})();
