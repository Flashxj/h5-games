'use strict';

/* ================= 地图 / 关卡（与 2D 版 bomber/level.js 同构） ================= */
const Level = (() => {
  let map;       // map[y][x]
  let powerups;  // 藏在砖块里的道具：B/F/S/R/W/P/V/C/L | null
  let exitX = -1, exitY = -1;
  let exitRevealed = false;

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

    // 出生点 L 形空地（FC 开局可立刻放炸弹）
    const free = [
      [1, 1], [2, 1], [1, 2],
      [COLS - 2, 1], [1, ROWS - 2], [COLS - 2, ROWS - 2],
    ];

    // 随机砖块
    for (let y = 1; y < ROWS - 1; y++)
      for (let x = 1; x < COLS - 1; x++) {
        if (map[y][x] !== CELL.FLOOR) continue;
        if (free.some(([fx, fy]) => fx === x && fy === y)) continue;
        if (Math.random() < 0.36) map[y][x] = CELL.BRICK;
      }

    const bricks = listBricks();
    // 出口藏在砖下（避开出生附近）
    const far = bricks.filter(([x, y]) => x + y > 6);
    const exitPool = far.length ? far : bricks.slice();
    if (exitPool.length) {
      const ei = Math.floor(Math.random() * exitPool.length);
      [exitX, exitY] = exitPool.splice(ei, 1)[0];
      // 从候选里去掉出口格，避免道具叠在出口上
      const bi = bricks.findIndex(([x, y]) => x === exitX && y === exitY);
      if (bi >= 0) bricks.splice(bi, 1);
    }

    // 每关 3~4 个道具（比 2D 版地图略大，适当加密）
    const nItems = 3 + (Math.random() < 0.5 ? 1 : 0);
    const kinds = POWERUP_POOL;
    for (let i = 0; i < nItems && bricks.length; i++) {
      const k = Math.floor(Math.random() * bricks.length);
      const [x, y] = bricks.splice(k, 1)[0];
      powerups[y][x] = kinds[Math.floor(Math.random() * kinds.length)];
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
    cell(tx, ty) {
      if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) return CELL.HARD;
      return map[ty][tx];
    },
    isBrick(tx, ty) { return this.cell(tx, ty) === CELL.BRICK; },
    removeBrick(tx, ty) {
      map[ty][tx] = CELL.FLOOR;
      if (tx === exitX && ty === exitY) exitRevealed = true;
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
    exit() { return { tx: exitX, ty: exitY, revealed: exitRevealed }; },
    revealExit() { exitRevealed = true; },
    isExit(tx, ty) { return tx === exitX && ty === exitY; },
    /** 测试用：强制指定出口 */
    setExit(tx, ty, revealed) {
      exitX = tx; exitY = ty;
      exitRevealed = !!revealed;
    },
  };
})();
