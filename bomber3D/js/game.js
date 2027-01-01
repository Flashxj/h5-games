'use strict';

/* ================= 炸弹人 3D · 主逻辑（单人 / 双人合作） =================
   与 2D 版 bomber/game.js 同构，坐标单位改为「格」（1 格 = 1 世界单位）。
   渲染通过全局 Render / FX 调用 3D 层（scene.js 注入），逻辑不直接碰 THREE。 */

const TILE = 1;                 // 单位：格（保留 2D 版变量名便于对照）
const HB_INSET = HITBOX_INSET;  // 碰撞盒内缩（config 统一配置）

const overlay = document.getElementById('overlay');
const ovTitle = document.getElementById('ov-title');
const ovText = document.getElementById('ov-text');
const ovBtn = document.getElementById('ov-btn');
const ovBtn2 = document.getElementById('ov-btn-2');
const banner = document.getElementById('banner');
const freezeFx = document.getElementById('freeze-fx');
const $ = id => document.getElementById(id);

const PLAYER_SPAWN = [
  [1, 1],
  [COLS - 2, 1],
];

/* ---------------- 状态 ---------------- */
const game = {
  state: 'title',   // title | shop | playing | paused | over | clear
  mode: '1p',       // 1p | 2p
  score: 0,         // 两人得分之和（结算用）
  levelNo: 1,
  time: 0,          // 动画时钟（秒）
  timeLeft: LEVEL_TIME,
  frenzy: false,
  freezeT: 0,       // 时钟冻结敌人剩余时间
  shake: 0,
  clearT: 0,
  clearBonus: 0,
};

let players = [];
let enemies = [];
let bombs = [];
let flames = [];
let droppedPowerups = [];
let chainQueue = [];
let boss = null;             // Boss 关实体（2×2 格占地，x/y 为左上角）；普通关为 null
let bossBullets = [];        // Boss 子弹：{ x, y, vx, vy, t }（世界格坐标，中心点）
let unlockedMax = 1;         // 已解锁到的最高关（= 最高通关数 + 1，localStorage 持久化）
let keys = {};
let titleIdx = 0;             // 标题/结算遮罩选中项：0 单人 · 1 双人
let selLevel = 1;             // 标题/结算界面选定的起始关卡（1~min(MAX_LEVEL, unlockedMax)，过关解锁）
let shopSel = [0, 0];         // 各玩家商店选中下标
let gpSeen = 0;               // 已见手柄数（连接提示去重）
let gpToastTimer = 0;
let gpTextCache = "";

// 手柄槽位映射（对齐 tank3D）：
// 单人：① → P1
// 双人且双手柄：① → P1 · ② → P2
// 双人仅一只手柄：① → P2（P1 留给键盘，避免挤占）
function padSlotOf(playerIdx) {
  if (typeof GamepadInput === "undefined") return -1;
  if (game.mode !== "2p") return 0;
  const n = GamepadInput.count();
  if (n >= 2) return playerIdx;
  return playerIdx === 1 ? 0 : -1;
}
function rumblePlayer(p, ms, weak, strong) {
  if (!p || typeof GamepadInput === "undefined") return;
  const gp = padSlotOf(p.id);
  if (gp >= 0 && GamepadInput.connected(gp)) GamepadInput.rumble(gp, ms, weak, strong);
}

/* 敌人出生点（按关卡顺序使用；按 COLS/ROWS 比例布点，适配地图尺寸） */
const SPAWNS = [
  [COLS - 2, 1], [1, ROWS - 2], [COLS - 2, ROWS - 2],
  [Math.floor(COLS * 0.32), 1], [1, Math.floor(ROWS * 0.4)],
  [COLS - 2, Math.floor(ROWS * 0.4)], [Math.floor(COLS * 0.32), ROWS - 2],
  [Math.floor(COLS * 0.18), 1], [Math.floor(COLS * 0.55), 1],
  [Math.floor(COLS * 0.18), ROWS - 2], [Math.floor(COLS * 0.55), ROWS - 2],
  [1, Math.floor(ROWS * 0.2)], [COLS - 2, Math.floor(ROWS * 0.2)],
  [1, Math.floor(ROWS * 0.65)], [COLS - 2, Math.floor(ROWS * 0.65)],
  [Math.floor(COLS * 0.44), Math.floor(ROWS * 0.5)],
  [Math.floor(COLS * 0.6), Math.floor(ROWS * 0.32)],
];

/* ---------------- 工具 ---------------- */
function rectsOverlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}
function hitbox(x, y) {
  return { x: x + HB_INSET, y: y + HB_INSET, w: TILE - HB_INSET * 2, h: TILE - HB_INSET * 2 };
}
/** 世界坐标 → 所在格（以中心点判定） */
function tileOfPos(v) {
  return Math.floor((v + TILE / 2) / TILE);
}
function allEnemiesDead() {
  return enemies.length > 0 && enemies.every(e => !e.alive);
}
/** 过关条件：Boss 关需击败 Boss，普通关需全灭敌人 */
function levelCleared() {
  return isBossLevel(game.levelNo) ? !!(boss && !boss.alive) : allEnemiesDead();
}
function aliveCount() {
  return enemies.filter(e => e.alive).length;
}
function alivePlayers() {
  return players.filter(p => p.alive);
}
function playerCount() {
  return game.mode === '2p' ? 2 : 1;
}
/** 浮字（3D 投影飘字，由 FX 层渲染） */
function toast(text, gx, gy, color) {
  if (FX.text) FX.text(gx, gy, text, color || '#ffe873');
}

/* ---------------- 实体 ---------------- */
function makePlayer(id, keep) {
  const [sx, sy] = PLAYER_SPAWN[id] || PLAYER_SPAWN[0];
  const p = {
    id,
    spawnTx: sx,
    spawnTy: sy,
    x: sx * TILE,
    y: sy * TILE,
    dir: 1,
    moving: false,
    alive: true,
    lives: START_LIVES,
    hp: PLAYER_MAX_HP,     // 当前血量：扣完 PLAYER_MAX_HP 格才掉 1 命
    maxHp: PLAYER_MAX_HP,
    score: SHOP_START_SCORE,
    items: [],          // 携带道具栏：商店买的道具，战斗中使用（死亡不丢、跨关保留）
    deathT: 0,
    maxBombs: 1,
    range: BASE_RANGE,
    speed: BASE_SPEED,
    remote: false,
    wallPass: false,   // 穿软砖
    bombPass: false,   // 穿炸弹
    flamePass: false,  // 防火焰（死亡丢失）
    pierce: false,     // 穿刺弹：火焰贯穿软砖（死亡丢失）
    starT: 0,          // 星星无敌剩余秒数
    invuln: SPAWN_INVULN,
    lastAxis: null,
    bombKeyLatch: false,
  };
  if (keep) {
    p.maxBombs = keep.maxBombs;
    p.range = keep.range;
    p.speed = keep.speed;
    p.remote = keep.remote;
    p.wallPass = keep.wallPass;
    p.bombPass = keep.bombPass;
    p.flamePass = keep.flamePass;
    p.pierce = keep.pierce;
    p.lives = keep.lives;
    p.score = keep.score;
    p.items = (keep.items || []).slice();   // 携带道具跨关保留
  }
  return p;
}

function addScore(ownerId, n) {
  const p = players[ownerId];
  if (!p || !n) return;
  p.score = (p.score || 0) + n;
  syncScore();
}

function syncScore() {
  let sum = 0;
  for (const p of players) sum += p.score || 0;
  game.score = sum;
}

function respawnPlayer(p) {
  p.x = p.spawnTx * TILE;
  p.y = p.spawnTy * TILE;
  p.dir = 1;
  p.moving = false;
  p.alive = true;
  p.deathT = 0;
  p.hp = PLAYER_MAX_HP;
  p.maxHp = PLAYER_MAX_HP;
  p.invuln = SPAWN_INVULN;
  p.remote = false;
  p.wallPass = false;
  p.bombPass = false;
  p.flamePass = false;
  p.pierce = false;
  p.starT = 0;
  p.bombKeyLatch = false;
  Sfx.respawn();
}

/* ---------------- 借命（仅双人合作） ---------------- */
/** 队友能否借出一条命：须存活，且借出后仍保留至少 BORROW_KEEP_LIVES 命 */
function canLendLife(q) {
  return !!(q && q.alive && q.lives > BORROW_KEEP_LIVES);
}
/** 命尽出局的玩家向存活队友借 1 条命并立即重生
    （借自己的用道具键触发：P1 E / P2 R / 手柄 LB / 触屏 🎒） */
function tryBorrowLife(p) {
  if (game.state !== 'playing' || game.mode !== '2p') return false;
  if (!p || p.alive || p.lives > 0) return false;   // 有命玩家等自动重生即可，不走借命
  const mate = players[1 - p.id];
  if (!canLendLife(mate)) return false;
  mate.lives--;
  p.lives = 1;
  respawnPlayer(p);
  hudCache = '';    // 立即刷新 HUD（两边命数与状态文字都变了）
  toast('借命成功！', p.x + 0.5, p.y, '#7ee0ff');
  toast('-1', mate.x + 0.5, mate.y, '#ff9a5a');
  FX.ring && FX.ring(p.x + 0.5, p.y + 0.5, 1.2);
  return true;
}

function pickEnemyKind(levelNo) {
  /* 关卡递进 = 敌人种类变多 + 高级怪占比上升（按权重抽取，见 config.js ENEMY_* 常量）。
     各种类速度固定（ENEMY 表），关卡不再整体加速——难度靠编成与数量，不靠速度膨胀 */
  let total = 0;
  const weights = [];
  const kinds = [];
  for (const kind in ENEMY_UNLOCK_LV) {
    const unlock = ENEMY_UNLOCK_LV[kind];
    if (levelNo < unlock) continue;
    let w = ENEMY_WEIGHT[kind];
    w += kind === 'ballom'
      ? -(levelNo - 1) * ENEMY_BALLOM_DECAY
      : (levelNo - unlock) * ENEMY_WEIGHT_GROWTH;
    w = Math.max(ENEMY_WEIGHT_MIN, w);
    kinds.push(kind);
    weights.push(w);
    total += w;
  }
  if (!kinds.length) return 'ballom';
  let r = Math.random() * total;
  for (let i = 0; i < kinds.length; i++) {
    r -= weights[i];
    if (r <= 0) return kinds[i];
  }
  return kinds[kinds.length - 1];
}

function makeEnemy(tx, ty, kind, levelNo) {
  const def = ENEMY[kind] || ENEMY.ballom;
  return {
    x: tx * TILE,
    y: ty * TILE,
    tx, ty,
    next: null,
    dir: Math.floor(Math.random() * 4),
    kind,
    speed: def.speed,   // 速度按种类固定，不随关卡加速（levelNo 仅保留给测试对照）
    chase: def.chase,
    through: def.through,
    score: def.score,
    alive: true,
    dieT: 0,
    t: Math.random() * 10,
  };
}

function clearSpawnTile(sx, sy) {
  if (Level.cell(sx, sy) === CELL.BRICK) {
    Level.removeBrick(sx, sy);
    if (Render.updateTile) Render.updateTile(sx, sy, CELL.FLOOR);
    const p = Level.pickupAt(sx, sy);
    if (p) droppedPowerups.push({ tx: sx, ty: sy, type: p });
  }
}

function spawnEnemies(levelNo, kindOverride, count) {
  const list = [];
  const n = count != null ? count : Math.min(4 + Math.floor((levelNo - 1) * 0.8), 10);
  const spots = SPAWNS.slice();
  // 双人时避免占用 P2 出生角作为优先刷怪点
  if (game.mode === '2p') {
    const idx = spots.findIndex(([x, y]) => x === COLS - 2 && y === 1);
    if (idx >= 0) spots.splice(idx, 1);
  }
  for (let i = spots.length - 1; i > 3; i--) {
    const j = 3 + Math.floor(Math.random() * (i - 2));
    [spots[i], spots[j]] = [spots[j], spots[i]];
  }
  for (let i = 0; i < n && spots.length; i++) {
    const [sx, sy] = spots.shift();
    if (Level.cell(sx, sy) === CELL.HARD) continue; // 防御：出生点不落石柱
    clearSpawnTile(sx, sy);
    const kind = kindOverride || pickEnemyKind(levelNo);
    list.push(makeEnemy(sx, sy, kind, levelNo));
  }
  return list;
}

/** 在空地刷怪（炸门/道具、时间耗尽） */
function spawnExtraEnemies(kind, want) {
  const need = Math.min(want, MAX_ENEMIES - aliveCount());
  if (need <= 0) return;
  const floors = [];
  for (let y = 1; y < ROWS - 1; y++)
    for (let x = 1; x < COLS - 1; x++) {
      if (Level.cell(x, y) !== CELL.FLOOR) continue;
      if (bombs.some(b => b.tx === x && b.ty === y)) continue;
      let near = false;
      for (const p of alivePlayers()) {
        const ptx = Math.floor((p.x + TILE / 2) / TILE);
        const pty = Math.floor((p.y + TILE / 2) / TILE);
        if (Math.abs(x - ptx) + Math.abs(y - pty) < 3) { near = true; break; }
      }
      if (near) continue;
      floors.push([x, y]);
    }
  for (let i = floors.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [floors[i], floors[j]] = [floors[j], floors[i]];
  }
  for (let i = 0; i < need && floors.length; i++) {
    const [sx, sy] = floors.shift();
    enemies.push(makeEnemy(sx, sy, kind, game.levelNo));
  }
  if (need > 0 && !game.frenzy) {
    toast('敌袭！', COLS / 2, ROWS / 2, '#ff6b6b');
    Sfx.alert();
    FX.ring && FX.ring(COLS / 2, ROWS / 2, 2);
  }
}

/* ---------------- 通关进度（选关解锁：打过第 N 关才能选第 N+1 关） ---------------- */
/** 读取进度存档：unlockedMax = 可达最高关；读取失败（隐私模式等）保持默认 1 */
function loadProgress() {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    const n = raw ? parseInt(raw, 10) : 0;
    if (n >= 1) unlockedMax = n;
  } catch (e) { /* 存储不可用：忽略，仅本次会话内解锁 */ }
  if (selLevel > unlockedMax) selLevel = unlockedMax;
}
/** 写入进度存档（过关即时调用） */
function saveProgress() {
  try { localStorage.setItem(PROGRESS_KEY, String(unlockedMax)); } catch (e) { /* 忽略 */ }
}

function loadLevel(newGame, keepRemote) {
  const bossLevel = isBossLevel(game.levelNo);
  if (bossLevel) Level.buildBoss();   // Boss 关：中央竞技场 + 钢柱环掩体
  else Level.build();
  bombs = [];
  flames = [];
  droppedPowerups = [];
  chainQueue = [];
  bossBullets = [];
  game.timeLeft = LEVEL_TIME;
  game.frenzy = false;
  game.freezeT = 0;
  game.clearBonus = 0;
  if (Render.buildTerrain) Render.buildTerrain(LevelMap.rebuild());
  const n = playerCount();
  const prev = players.slice();
  players = [];
  for (let i = 0; i < n; i++) {
    const keep = newGame ? null : prev[i];
    const p = makePlayer(i, keep);
    if (newGame || !keepRemote) {
      p.remote = false;
      p.wallPass = false;
      p.bombPass = false;
      p.flamePass = false;
    }
    // 过关时若该玩家已出局，仍带到新关但保持出局状态需有命；过关会补命
    if (!newGame && keep && keep.lives <= 0 && !keep.alive) {
      p.lives = 0;
      p.alive = false;
      p.hp = 0;
      p.deathT = 99;
    }
    players.push(p);
  }
  if (bossLevel) {
    enemies = [];          // Boss 关不刷小怪
    boss = makeBoss(game.levelNo);
  } else {
    boss = null;
    enemies = spawnEnemies(game.levelNo);
  }
  syncScore();
  FX.reset && FX.reset();
}

/* ---------------- 玩家 ---------------- */
function tilesOf(x, y) {
  const hb = hitbox(x, y);
  const set = new Set();
  const minTx = Math.floor(hb.x / TILE), maxTx = Math.floor((hb.x + hb.w - 0.01) / TILE);
  const minTy = Math.floor(hb.y / TILE), maxTy = Math.floor((hb.y + hb.h - 0.01) / TILE);
  for (let ty = minTy; ty <= maxTy; ty++)
    for (let tx = minTx; tx <= maxTx; tx++)
      set.add(ty * COLS + tx);   // 整数键：免每 tick 的字符串拼接（playerSolid 同款键）
  return set;
}

function playerSolid(tx, ty, ignoreCur, p) {
  const c = Level.cell(tx, ty);
  if (c === CELL.HARD) return true;
  if (c === CELL.BRICK && !(p && p.wallPass)) return true;
  if (ignoreCur && ignoreCur.has(ty * COLS + tx)) return false;
  if (bombs.some(b => b.tx === tx && b.ty === ty) && !(p && p.bombPass)) return true;
  return false;
}

function blocked(x, y, ignoreCur, p) {
  const hb = hitbox(x, y);
  const minTx = Math.floor(hb.x / TILE), maxTx = Math.floor((hb.x + hb.w - 0.01) / TILE);
  const minTy = Math.floor(hb.y / TILE), maxTy = Math.floor((hb.y + hb.h - 0.01) / TILE);
  for (let ty = minTy; ty <= maxTy; ty++)
    for (let tx = minTx; tx <= maxTx; tx++)
      if (playerSolid(tx, ty, ignoreCur, p)) return true;
  return false;
}

/** 主轴被挡时，沿副轴滑向最近可通行对齐格 */
function slideInto(p, axis, dir, sp, cur) {
  if (axis === 'x') {
    // 平铺数组代替 Set：候选仅 3 个且常重合，重复项会被 dist >= bestDist 跳过
    const targets = [
      Math.floor(p.y / TILE) * TILE,
      Math.ceil(p.y / TILE) * TILE,
      Math.round(p.y / TILE) * TILE,
    ];
    let best = null, bestDist = Infinity;
    for (const ty of targets) {
      const dist = Math.abs(ty - p.y);
      if (dist < 0.01 || dist > SLIDE_MAX || dist >= bestDist) continue;
      if (blocked(p.x, ty, cur, p)) continue;
      if (blocked(p.x + dir * sp, ty, cur, p)) continue;
      best = ty; bestDist = dist;
    }
    if (best === null) return false;
    p.y += Math.sign(best - p.y) * Math.min(sp, bestDist);
    if (!blocked(p.x + dir * sp, p.y, cur, p)) p.x += dir * sp;
    return true;
  }
  const targets = [
    Math.floor(p.x / TILE) * TILE,
    Math.ceil(p.x / TILE) * TILE,
    Math.round(p.x / TILE) * TILE,
  ];
  let best = null, bestDist = Infinity;
  for (const tx of targets) {
    const dist = Math.abs(tx - p.x);
    if (dist < 0.01 || dist > SLIDE_MAX || dist >= bestDist) continue;
    if (blocked(tx, p.y, cur, p)) continue;
    if (blocked(tx, p.y + dir * sp, cur, p)) continue;
    best = tx; bestDist = dist;
  }
  if (best === null) return false;
  p.x += Math.sign(best - p.x) * Math.min(sp, bestDist);
  if (!blocked(p.x, p.y + dir * sp, cur, p)) p.y += dir * sp;
  return true;
}

function wantMove(p) {
  let wantX = 0, wantY = 0;
  if (p.id === 0) {
    if (keys['arrowleft']) wantX = -1;
    if (keys['arrowright']) wantX = 1;
    if (keys['arrowup']) wantY = -1;
    if (keys['arrowdown']) wantY = 1;
    // 单人时 WASD 也可控 P1
    if (game.mode === '1p') {
      if (keys['a']) wantX = -1;
      if (keys['d']) wantX = 1;
      if (keys['w']) wantY = -1;
      if (keys['s']) wantY = 1;
    }
  } else {
    if (keys['a']) wantX = -1;
    if (keys['d']) wantX = 1;
    if (keys['w']) wantY = -1;
    if (keys['s']) wantY = 1;
  }
  // 键盘优先；无键盘输入时走对应手柄（十字键 / 左摇杆，允许斜向）
  if (!wantX && !wantY && typeof GamepadInput !== "undefined") {
    const gp = padSlotOf(p.id);
    if (gp >= 0) {
      const mv = GamepadInput.move(gp);
      wantX = mv.x;
      wantY = mv.y;
      if (wantX && !wantY) p.lastAxis = "x";
      else if (wantY && !wantX) p.lastAxis = "y";
    }
  }
  return { wantX, wantY };
}

function movePlayer(p, dt) {
  if (!p.alive) return;
  const { wantX, wantY } = wantMove(p);
  if (!wantX && !wantY) { p.moving = false; return; }

  const cur = tilesOf(p.x, p.y);
  const sp = p.speed * dt;

  const order = (wantX && wantY)
    ? (p.lastAxis === 'y' ? ['y', 'x'] : ['x', 'y'])
    : (wantX ? ['x'] : ['y']);
  let movedAxis = null;
  for (const ax of order) {
    if (ax === 'x') {
      const nx = p.x + wantX * sp;
      if (!blocked(nx, p.y, cur, p)) { p.x = nx; movedAxis = 'x'; break; }
      if (kickBombAhead(p, 'x', wantX)) { movedAxis = 'x'; break; }   // 踢弹默认自带
      if (slideInto(p, 'x', wantX, sp, cur)) { movedAxis = 'x'; break; }
    } else {
      const ny = p.y + wantY * sp;
      if (!blocked(p.x, ny, cur, p)) { p.y = ny; movedAxis = 'y'; break; }
      if (kickBombAhead(p, 'y', wantY)) { movedAxis = 'y'; break; }   // 踢弹默认自带
      if (slideInto(p, 'y', wantY, sp, cur)) { movedAxis = 'y'; break; }
    }
  }
  p.moving = movedAxis !== null;
  if (!p.moving && (wantX || wantY)) Sfx.throttled('bump', 0.16);

  if (movedAxis === 'x') p.dir = wantX > 0 ? 0 : 2;
  else if (movedAxis === 'y') p.dir = wantY > 0 ? 1 : 3;
  else {
    const ax = (wantX && wantY) ? (p.lastAxis === 'y' ? 'y' : 'x') : order[0];
    p.dir = ax === 'x' ? (wantX > 0 ? 0 : 2) : (wantY > 0 ? 1 : 3);
  }
}

function ownedBombCount(p) {
  return bombs.filter(b => b.ownerId === p.id).length;
}

/* ---------------- 踢弹（默认自带能力：走向相邻炸弹把它踢走） ---------------- */
/** 玩家推向 axis/dirSign 时，正前方相邻格是否有静止炸弹 → 踢走它 */
function kickBombAhead(p, axis, dirSign) {
  const cx = p.x + TILE / 2, cy = p.y + TILE / 2;
  const fx = axis === 'x' ? cx + dirSign * TILE : cx;
  const fy = axis === 'y' ? cy + dirSign * TILE : cy;
  const tx = Math.floor(fx / TILE), ty = Math.floor(fy / TILE);
  if (tx === tileOfPos(p.x) && ty === tileOfPos(p.y)) return false; // 自己脚下不踢
  const b = bombs.find(b => b.tx === tx && b.ty === ty && b.mv == null);
  if (!b) return false;
  kickBomb(b, axis === 'x' ? (dirSign > 0 ? 0 : 2) : (dirSign > 0 ? 1 : 3));
  return true;
}

function kickBomb(b, dir) {
  b.mv = dir;
  b.bx = b.tx;
  b.by = b.ty;
  b.ntx = b.tx + DX[dir];
  b.nty = b.ty + DY[dir];
  Sfx.kick();
  FX.sparks && FX.sparks(b.tx + 0.5, b.ty + 0.5, 5, '#cfd6e4', 0.04);
}

/** 被踢炸弹能否滑入 (tx,ty) */
function bombCanEnter(b, tx, ty) {
  if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) return false;
  if (Level.cell(tx, ty) !== CELL.FLOOR) return false;
  if (bombs.some(o => o !== b && o.tx === tx && o.ty === ty)) return false;
  for (const p of alivePlayers()) {
    if (tileOfPos(p.x) === tx && tileOfPos(p.y) === ty) return false; // 不闷玩家
  }
  return true;
}

/** 滑入新格的结算：撞火焰引爆 / 撞敌击飞 */
function enterBombTile(b) {
  if (flames.some(f => f.tx === b.tx && f.ty === b.ty)) {
    b.mv = null;          // 停止滑行，交给连锁队列起爆
    queueBomb(b);
    return;
  }
  for (const e of enemies) {
    if (e.alive && tileOfPos(e.x) === b.tx && tileOfPos(e.y) === b.ty) killEnemy(e, b.ownerId);
  }
}

function stopKickedBomb(b) {
  b.mv = null;
  b.bx = b.tx;
  b.by = b.ty;
}

function queueBomb(b) {
  if (chainQueue.indexOf(b) === -1) chainQueue.push(b);
}

/** 被踢炸弹逐帧滑动 */
function updateBombs(dt) {
  for (const b of bombs) {
    if (b.mv == null) continue;
    let remain = BOMB_KICK_SPEED * dt;
    while (remain > 0 && b.mv != null) {
      const dx = b.ntx - b.bx, dy = b.nty - b.by;
      const dist = Math.hypot(dx, dy);
      if (dist <= remain + 1e-9) {
        remain -= dist;
        b.bx = b.ntx; b.by = b.nty;
        b.tx = b.ntx; b.ty = b.nty;
        enterBombTile(b);
        if (b.mv == null) break;
        const nx = b.tx + DX[b.mv], ny = b.ty + DY[b.mv];
        if (bombCanEnter(b, nx, ny)) { b.ntx = nx; b.nty = ny; }
        else { stopKickedBomb(b); break; }
      } else {
        b.bx += dx / dist * remain;
        b.by += dy / dist * remain;
        remain = 0;
      }
    }
    // 滑行途中被余焰燎到 → 立刻引爆
    if (b.mv != null && flames.some(f => f.tx === Math.floor(b.bx + 0.5) && f.ty === Math.floor(b.by + 0.5)))
      queueBomb(b);
  }
}

function placeBomb(p) {
  if (!p || !p.alive) return false;
  const tx = Math.floor((p.x + TILE / 2) / TILE);
  const ty = Math.floor((p.y + TILE / 2) / TILE);
  if (ownedBombCount(p) >= p.maxBombs) return false;
  if (bombs.some(b => b.tx === tx && b.ty === ty)) return false;
  if (Level.cell(tx, ty) !== CELL.FLOOR) return false;
  bombs.push({
    tx, ty,
    fuse: p.remote ? 9999 : FUSE_TIME,
    range: p.range,
    remote: p.remote,
    pierce: p.pierce,
    ownerId: p.id,
  });
  Sfx.place();
  return true;
}

function detonateRemote(p) {
  if (!p || !p.alive || !p.remote) return false;
  let any = false;
  for (const b of bombs) {
    if (b.ownerId === p.id && b.remote && chainQueue.indexOf(b) === -1) {
      chainQueue.push(b);
      any = true;
    }
  }
  if (any) {
    Sfx.detonate();
    rumblePlayer(p, GP_RUMBLE_DETONATE_MS, GP_RUMBLE_DETONATE_WEAK, GP_RUMBLE_DETONATE_STRONG);
  }
  return any;
}

function tryBombAction(p) {
  if (!p || !p.alive) return;
  if (p.remote && ownedBombCount(p) > 0) {
    const tx = Math.floor((p.x + TILE / 2) / TILE);
    const ty = Math.floor((p.y + TILE / 2) / TILE);
    const canPlace = ownedBombCount(p) < p.maxBombs
      && !bombs.some(b => b.tx === tx && b.ty === ty)
      && Level.cell(tx, ty) === CELL.FLOOR;
    if (!canPlace) { detonateRemote(p); return; }
  }
  const placed = placeBomb(p);
  if (placed) rumblePlayer(p, GP_RUMBLE_BOMB_MS, GP_RUMBLE_BOMB_WEAK, GP_RUMBLE_BOMB_STRONG);
}

/** 扣 1 格血；血未扣完不掉命，并给短暂无敌避免同一团火连扣 */
function hurtPlayer(p) {
  if (!p || !p.alive || game.state !== 'playing') return;
  if (p.invuln > 0 || p.starT > 0) return;
  p.hp = Math.max(0, (p.hp == null ? PLAYER_MAX_HP : p.hp) - 1);
  if (p.hp <= 0) {
    killPlayer(p);
    return;
  }
  p.invuln = HIT_INVULN;
  Sfx.hurt();
  toast('-1', p.x + 0.5, p.y, '#ff6b6b');
  FX.sparks && FX.sparks(p.x + 0.5, p.y + 0.5, 4, '#ff6b6b', 0.05);
}

function killPlayer(p) {
  if (!p || !p.alive || game.state !== 'playing') return;
  p.alive = false;
  p.deathT = 0;
  p.hp = 0;
  p.lives--;
  p.moving = false;
  Sfx.die();
  rumblePlayer(p, GP_RUMBLE_DIE_MS, GP_RUMBLE_DIE_WEAK, GP_RUMBLE_DIE_STRONG);
  FX.shake && FX.shake(3, 20);
  FX.explosion && FX.explosion(p.x + 0.5, p.y + 0.5, true, '#ff8a5a');
  /* 遥控炸弹随身引爆：重生后 remote 已丢，若不引爆将成为永久路障 */
  let lost = false;
  for (let i = bombs.length - 1; i >= 0; i--) {
    const b = bombs[i];
    if (b.ownerId === p.id && b.remote && chainQueue.indexOf(b) === -1) {
      chainQueue.push(b);
      lost = true;
    }
  }
  if (lost) Sfx.detonate();
}

function checkGameOver() {
  const anyoneLeft = players.some(p => p.alive || p.lives > 0);
  if (!anyoneLeft) {
    game.state = 'over';
    showOverlay('over');
    Sfx.over();
    Bgm.stop();
  }
}

function updatePlayerDeaths(dt) {
  for (const p of players) {
    if (p.alive) continue;
    p.deathT += dt;
    if (p.deathT > 1.3) {
      if (p.lives > 0) respawnPlayer(p);
      else checkGameOver();
    }
  }
}

/* ---------------- 炸弹 & 火焰 ---------------- */
function addFlame(tx, ty, ownerId) {
  if (!flames.some(f => f.tx === tx && f.ty === ty)) {
    flames.push({ tx, ty, t: FLAME_TIME, ownerId: ownerId == null ? 0 : ownerId });
  }
}

function flameOwnerAt(tx, ty) {
  const f = flames.find(fl => fl.tx === tx && fl.ty === ty);
  return f && f.ownerId != null ? f.ownerId : 0;
}

function breakBrick(tx, ty, byBomb, ownerId) {
  if (Level.cell(tx, ty) !== CELL.BRICK) return;
  const wasHiddenExit = Level.isExit(tx, ty) && !Level.exit().revealed;
  Level.removeBrick(tx, ty);
  if (Render.updateTile) Render.updateTile(tx, ty, CELL.FLOOR);
  Sfx.throttled('brick', 0.05);
  if (wasHiddenExit) Sfx.reveal();
  if (byBomb) addScore(ownerId == null ? 0 : ownerId, 10);
  FX.debris && FX.debris(tx + 0.5, ty + 0.5, 6, '#c4693a');
  const p = Level.pickupAt(tx, ty);
  if (p) droppedPowerups.push({ tx, ty, type: p });
}

function onHazardBombed(tx, ty) {
  const hitExit = Level.isExit(tx, ty) && Level.exit().revealed;
  const hitItem = droppedPowerups.some(d => d.tx === tx && d.ty === ty);
  if (!hitExit && !hitItem) return;
  if (hitItem) {
    for (let i = droppedPowerups.length - 1; i >= 0; i--)
      if (droppedPowerups[i].tx === tx && droppedPowerups[i].ty === ty)
        droppedPowerups.splice(i, 1);
  }
  if (isBossLevel(game.levelNo)) return;   // Boss 关不刷怪（出口开局隐藏，只可能炸到道具）
  const kind = pickEnemyKind(Math.max(2, game.levelNo));
  spawnExtraEnemies(kind, MAX_ENEMIES - aliveCount());
}

function explode(b) {
  /* 滑行中的炸弹按实时位置起爆（可能停在两格之间） */
  const ox = b.mv != null ? Math.floor(b.bx + 0.5) : b.tx;
  const oy = b.mv != null ? Math.floor(b.by + 0.5) : b.ty;
  Sfx.boom();
  FX.shake && FX.shake(4, 16);
  FX.explosion && FX.explosion(ox + 0.5, oy + 0.5, false, '#ffb02e');
  /* 本次爆炸新产生的火焰格（整数键 ty*COLS+tx）：Boss 伤害只认新火焰，
     避免余焰持续灼烧导致一次爆炸连扣多血 */
  const newFlames = [];
  const addF = (tx, ty) => {
    addFlame(tx, ty, b.ownerId);
    newFlames.push(ty * COLS + tx);
    onHazardBombed(tx, ty);
  };
  addF(ox, oy);
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (const [dx, dy] of dirs) {
    for (let s = 1; s <= b.range; s++) {
      const tx = ox + dx * s, ty = oy + dy * s;
      if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) break;
      const c = Level.cell(tx, ty);
      if (c === CELL.HARD) break;
      addF(tx, ty);
      if (c === CELL.BRICK) {
        breakBrick(tx, ty, true, b.ownerId);
        if (!b.pierce) break;
        continue;   // 穿刺弹：火势贯穿软砖继续延伸
      }
      const hb = bombs.find(x => x.tx === tx && x.ty === ty);
      if (hb && bombs.indexOf(hb) !== -1 && chainQueue.indexOf(hb) === -1) {
        chainQueue.push(hb);
      }
    }
  }
  // Boss 伤害：每次爆炸固定扣 1 血（仅 Boss 关）
  if (boss && boss.alive && isBossLevel(game.levelNo) && flamesHitBoss(newFlames)) {
    damageBoss(b.ownerId);
  }
  const ix = bombs.indexOf(b);
  if (ix >= 0) bombs.splice(ix, 1);
}

function flameDamage() {
  if (!flames.length) return;
  /* 火焰判定内联（矩形恒为 1×1 格）：免每火焰×每实体的临时对象与闭包分配 */
  const hitAny = hb => {
    for (let i = 0; i < flames.length; i++) {
      const f = flames[i];
      if (hb.x < f.tx + TILE && hb.x + hb.w > f.tx && hb.y < f.ty + TILE && hb.y + hb.h > f.ty) return true;
    }
    return false;
  };
  for (const p of players) {
    if (p.alive && p.invuln <= 0 && p.starT <= 0 && !p.flamePass && hitAny(hitbox(p.x, p.y))) hurtPlayer(p);
  }
  for (const e of enemies) {
    if (!e.alive || !hitAny(hitbox(e.x, e.y))) continue;
    const tx = tileOfPos(e.x), ty = tileOfPos(e.y);
    killEnemy(e, flameOwnerAt(tx, ty));
  }
}

function killEnemy(e, ownerId) {
  if (!e.alive) return;
  e.alive = false;
  e.dieT = 0;
  addScore(ownerId == null ? 0 : ownerId, e.score || 100);
  Sfx.kill();
  toast('+' + (e.score || 100), e.x + 0.5, e.y, '#ffe873');
  FX.explosion && FX.explosion(e.x + 0.5, e.y + 0.5, false, ENEMY[e.kind] ? ENEMY[e.kind].color : '#e84545');
}

/* ---------------- 敌人 AI ---------------- */
function enemyPassable(e, d) {
  const nx = e.tx + DX[d], ny = e.ty + DY[d];
  if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) return false;
  const c = Level.cell(nx, ny);
  if (c === CELL.HARD) return false;
  if (c === CELL.BRICK && !e.through) return false;
  if (bombs.some(b => b.tx === nx && b.ty === ny)) return false;
  return true;
}

function nearestAlivePlayer(e) {
  let best = null, bestD = Infinity;
  for (const p of alivePlayers()) {
    const ptx = Math.floor((p.x + TILE / 2) / TILE);
    const pty = Math.floor((p.y + TILE / 2) / TILE);
    const d = Math.abs(ptx - e.tx) + Math.abs(pty - e.ty);
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

function dirTowardPlayer(e) {
  const p = nearestAlivePlayer(e);
  if (!p) return e.dir;
  const ptx = Math.floor((p.x + TILE / 2) / TILE);
  const pty = Math.floor((p.y + TILE / 2) / TILE);
  if (e.tx === ptx) return pty > e.ty ? 1 : 3;
  if (e.ty === pty) return ptx > e.tx ? 0 : 2;
  if (Math.abs(ptx - e.tx) >= Math.abs(pty - e.ty)) return ptx > e.tx ? 0 : 2;
  return pty > e.ty ? 1 : 3;
}

function seesPlayer(e) {
  const p = nearestAlivePlayer(e);
  if (!p) return false;
  const ptx = Math.floor((p.x + TILE / 2) / TILE);
  const pty = Math.floor((p.y + TILE / 2) / TILE);
  if (e.tx !== ptx && e.ty !== pty) return false;
  const dx = Math.sign(ptx - e.tx), dy = Math.sign(pty - e.ty);
  let x = e.tx, y = e.ty;
  while (x !== ptx || y !== pty) {
    x += dx; y += dy;
    const c = Level.cell(x, y);
    if (c === CELL.HARD) return false;
    if (c === CELL.BRICK && !e.through) return false;
  }
  return true;
}

function chooseEnemyDir(e) {
  const rev = (e.dir + 2) % 4;
  let dirs = [0, 1, 2, 3].filter(d => enemyPassable(e, d));
  if (!dirs.length) return e.dir;

  if (e.chase > 0 && seesPlayer(e) && Math.random() < e.chase) {
    const want = dirTowardPlayer(e);
    if (dirs.indexOf(want) >= 0) return want;
  }

  const fwd = dirs.filter(d => d !== rev);
  if (fwd.length) dirs = fwd;
  if (dirs.indexOf(e.dir) >= 0 && Math.random() < 0.65) return e.dir;
  return dirs[Math.floor(Math.random() * dirs.length)];
}

function updateEnemy(e, dt) {
  e.t += dt;
  if (!e.next) {
    e.dir = chooseEnemyDir(e);
    if (enemyPassable(e, e.dir)) {
      e.next = { tx: e.tx + DX[e.dir], ty: e.ty + DY[e.dir] };
    }
  }
  if (e.next) {
    const cx = e.next.tx * TILE, cy = e.next.ty * TILE;
    const dx = cx - e.x, dy = cy - e.y;
    const dist = Math.hypot(dx, dy);
    const step = e.speed * dt;
    if (dist <= step) {
      e.x = cx; e.y = cy;
      e.tx = e.next.tx; e.ty = e.next.ty;
      e.next = null;
    } else {
      e.x += dx / dist * step;
      e.y += dy / dist * step;
    }
  }
}

function enemyTouchPlayer() {
  for (const p of players) {
    if (!p.alive || p.invuln > 0) continue;
    const ph = hitbox(p.x, p.y);
    for (const e of enemies) {
      if (!e.alive) continue;
      if (rectsOverlap(ph, hitbox(e.x, e.y))) {
        if (p.starT > 0) {
          killEnemy(e, p.id);    // 星星无敌：撞敌即灭
        } else {
          hurtPlayer(p);
          break;
        }
      }
    }
  }
}

/* ---------------- Boss（Boss 关专属：每 BOSS_EVERY 关一个） ----------------
   体型巨大（逻辑 2×2 格）、头顶血条、炸弹每次爆炸扣 1 血、直线吐子弹攻击；
   超时不刷 Pontan，改狂暴（移速与吐弹冷却下降）。见 config.js BOSS_* 常量 */

/** Boss 实体：x/y 为左上角（格坐标），碰撞盒占 BOSS_SIZE × BOSS_SIZE 格 */
function makeBoss(levelNo) {
  const tier = bossTierOf(levelNo);
  const maxHp = bossHpFor(levelNo);
  // 出生在内场中心（2×2 左上角）：buildBoss 保证内场全空
  const bx = Math.floor(COLS / 2) - Math.floor(BOSS_SIZE / 2);
  const by = Math.floor(ROWS / 2) - Math.floor(BOSS_SIZE / 2);
  return {
    x: bx * TILE, y: by * TILE,
    tx: bx, ty: by,
    dir: 1, moving: false,
    alive: true, dieT: 0,
    hp: maxHp, maxHp,
    tier,
    score: BOSS_SCORE + (tier - 1) * BOSS_SCORE_GROWTH,
    speed: BOSS_SPEED,
    fireT: BOSS_FIRE_FIRST,   // 首发延迟：给玩家进场缓冲
    enraged: false,
    t: Math.random() * 10,
  };
}

/** Boss 的 2×2 碰撞盒（内缩）能否落在 (x, y)：覆盖格全为空地且无炸弹 */
function bossBlocked(x, y) {
  const x0 = Math.floor(x + HB_INSET);
  const x1 = Math.floor(x + BOSS_SIZE - HB_INSET - 0.01);
  const y0 = Math.floor(y + HB_INSET);
  const y1 = Math.floor(y + BOSS_SIZE - HB_INSET - 0.01);
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      if (Level.cell(tx, ty) !== CELL.FLOOR) return true;
      // 热路径禁闭包：平铺 for 代替 bombs.some（Boss 每 tick 移动判定都走这里）
      for (let i = 0; i < bombs.length; i++) {
        if (bombs[i].tx === tx && bombs[i].ty === ty) return true;
      }
    }
  }
  return false;
}

/** Boss 移动：缓慢追最近玩家（优先差值大的轴，被挡试另一轴），卡住时随机游走 */
function updateBossMove(b, dt) {
  const target = nearestAlivePlayer(b);
  const sp = (b.enraged ? BOSS_ENRAGE_SPEED : BOSS_SPEED) * dt;
  let moved = false;
  if (target) {
    const dcx = target.x + TILE / 2 - (b.x + BOSS_SIZE / 2);
    const dcy = target.y + TILE / 2 - (b.y + BOSS_SIZE / 2);
    const tryX = Math.sign(dcx), tryY = Math.sign(dcy);
    const xFirst = Math.abs(dcx) >= Math.abs(dcy);
    const order = xFirst ? [[tryX, 0], [0, tryY]] : [[0, tryY], [tryX, 0]];
    for (const [mx, my] of order) {
      if (!mx && !my) continue;
      const nx = b.x + mx * sp, ny = b.y + my * sp;
      if (!bossBlocked(nx, ny)) {
        b.x = nx; b.y = ny; moved = true;
        if (mx) b.dir = mx > 0 ? 0 : 2;
        else b.dir = my > 0 ? 1 : 3;
        break;
      }
    }
  }
  if (!moved && Math.random() < dt * 1.5) {
    // 卡住（如被炸弹围住）：随机方向游走
    const d = Math.floor(Math.random() * 4);
    const nx = b.x + DX[d] * sp, ny = b.y + DY[d] * sp;
    if (!bossBlocked(nx, ny)) { b.x = nx; b.y = ny; b.dir = d; moved = true; }
  }
  b.moving = moved;
  b.tx = Math.floor(b.x);
  b.ty = Math.floor(b.y);
}

/** Boss 吐弹：朝最近玩家直线飞行（钢柱挡弹、软砖被炸开、火焰可摧毁） */
function updateBossFire(b, dt) {
  b.fireT -= dt;
  if (b.fireT > 0) return;
  b.fireT = b.enraged ? BOSS_ENRAGE_CD : BOSS_FIRE_CD;
  if (bossBullets.length >= BOSS_MAX_BULLETS) return;
  const p = nearestAlivePlayer(b);
  if (!p) return;
  const cx = b.x + BOSS_SIZE / 2, cy = b.y + BOSS_SIZE / 2;
  let dx = p.x + TILE / 2 - cx, dy = p.y + TILE / 2 - cy;
  const len = Math.hypot(dx, dy) || 1;
  dx /= len; dy /= len;
  bossBullets.push({ x: cx, y: cy, vx: dx * BOSS_BULLET_SPEED, vy: dy * BOSS_BULLET_SPEED, t: 0 });
  Sfx.spit();
  FX.sparks && FX.sparks(cx, cy, 4, '#ff9a5a', 0.04);
}

/** 子弹逐 tick：出界/撞钢柱消失，撞软砖炸开开路，命中玩家扣血，遇火焰被摧毁 */
function updateBossBullets(dt) {
  const r = BOSS_BULLET_R;
  for (let i = bossBullets.length - 1; i >= 0; i--) {
    const bl = bossBullets[i];
    bl.t += dt;
    bl.x += bl.vx * dt;
    bl.y += bl.vy * dt;
    if (bl.t > BOSS_BULLET_LIFE || bl.x < 0 || bl.y < 0 || bl.x >= COLS || bl.y >= ROWS) {
      bossBullets.splice(i, 1);
      continue;
    }
    const tx = Math.floor(bl.x), ty = Math.floor(bl.y);
    const c = Level.cell(tx, ty);
    if (c === CELL.HARD) {
      FX.sparks && FX.sparks(bl.x, bl.y, 4, '#cfd6e4', 0.05);
      bossBullets.splice(i, 1);
      continue;
    }
    if (c === CELL.BRICK) {
      breakBrick(tx, ty, false, 0);   // 子弹炸开软砖（不计分）
      bossBullets.splice(i, 1);
      continue;
    }
    if (flames.some(f => f.tx === tx && f.ty === ty)) {
      FX.sparks && FX.sparks(bl.x, bl.y, 4, '#ffb02e', 0.05);
      bossBullets.splice(i, 1);
      continue;
    }
    // 命中玩家：只打无保护玩家（无敌/星星帧中子弹穿过不打）
    let hit = false;
    for (const p of players) {
      if (!p.alive || p.invuln > 0 || p.starT > 0) continue;
      const ph = hitbox(p.x, p.y);
      if (bl.x + r > ph.x && bl.x - r < ph.x + ph.w && bl.y + r > ph.y && bl.y - r < ph.y + ph.h) {
        hurtPlayer(p);
        hit = true;
        break;
      }
    }
    if (hit) bossBullets.splice(i, 1);
  }
}

/** Boss 身体接触：重叠的每个玩家各扣 1 格血（星星不反杀 Boss，只免疫接触；
    与 enemyTouchPlayer 同语义：逐玩家判定，不因第一人受伤而跳过其余） */
function bossTouchPlayer() {
  if (!boss || !boss.alive) return;
  const bh = {
    x: boss.x + HB_INSET, y: boss.y + HB_INSET,
    w: BOSS_SIZE - HB_INSET * 2, h: BOSS_SIZE - HB_INSET * 2,
  };
  for (const p of players) {
    if (!p.alive || p.invuln > 0 || p.starT > 0) continue;
    if (rectsOverlap(hitbox(p.x, p.y), bh)) hurtPlayer(p);
  }
}

/** 本次爆炸新火焰格（整数键 ty*COLS+tx 数组）是否覆盖 Boss 碰撞盒 */
function flamesHitBoss(cells) {
  if (!boss || !boss.alive) return false;
  const x0 = boss.x + HB_INSET, x1 = boss.x + BOSS_SIZE - HB_INSET;
  const y0 = boss.y + HB_INSET, y1 = boss.y + BOSS_SIZE - HB_INSET;
  for (let i = 0; i < cells.length; i++) {
    const k = cells[i];
    const tx = k % COLS, ty = (k - tx) / COLS;
    if (tx + TILE > x0 && tx < x1 && ty + TILE > y0 && ty < y1) return true;
  }
  return false;
}

/** Boss 受击：每次爆炸固定扣 1 血（踢弹 / 穿刺弹 / 遥控引爆同算一次） */
function damageBoss(ownerId) {
  if (!boss || !boss.alive) return;
  boss.hp -= 1;
  Sfx.bossHit();
  const cx = boss.x + BOSS_SIZE / 2, cy = boss.y + BOSS_SIZE / 2;
  FX.hit && FX.hit(cx, cy);
  toast('-1', cx, boss.y, '#ff9a5a');
  if (boss.hp <= 0) killBoss(ownerId);
}

/** Boss 被击败：大爆炸 + 加分 + 出口门在 Boss 位置显形 + 清屏子弹 */
function killBoss(ownerId) {
  if (!boss || !boss.alive) return;
  boss.alive = false;
  boss.hp = 0;
  boss.dieT = 0;
  bossBullets.length = 0;
  const sc = boss.score;
  addScore(ownerId == null ? 0 : ownerId, sc);
  Sfx.bossDie();
  syncBgm();   // 战曲落幕：切回关卡旋律（踩门途中不再压追感）
  FX.shake && FX.shake(6, 26);
  const cx = boss.x + BOSS_SIZE / 2, cy = boss.y + BOSS_SIZE / 2;
  FX.explosion && FX.explosion(cx, cy, true, '#ff8a5a');
  FX.explosion && FX.explosion(cx - 0.6, cy - 0.4, false, '#ffb02e');
  FX.explosion && FX.explosion(cx + 0.6, cy + 0.4, false, '#ffe873');
  FX.ring && FX.ring(cx, cy, 2.4);
  toast('+' + sc, cx, boss.y, '#ffe873');
  // 出口门显形：取 Boss 2×2 占地中靠地图中心的格（必为空地）
  const ex = Math.floor(boss.x) + BOSS_SIZE - 1;
  const ey = Math.floor(boss.y) + BOSS_SIZE - 1;
  Level.setExit(ex, ey, true);
  Sfx.reveal();
  toast('出口显形！', ex + 0.5, ey, '#7ee0ff');
}

/** Boss 关超时：狂暴（移速 + 吐弹加速），不刷 Pontan */
function triggerBossEnrage() {
  if (game.frenzy) return;
  game.frenzy = true;
  game.timeLeft = 0;
  if (boss && boss.alive) {
    boss.enraged = true;
    toast('Boss 狂暴！', COLS / 2, ROWS / 2 - 1, '#ff6b6b');
  }
  Sfx.frenzy();
  syncBgm();   // 狂暴切 Boss 狂暴变奏曲（加速 + 双倍底鼓）
}

/* ---------------- 道具 ---------------- */
function applyPowerup(p, type, tx, ty, opt) {
  const noScore = !!(opt && opt.noScore);   // 使用携带道具：不加拾取分（音效照常）
  if (type === 'G') Sfx.pickupGold();
  else if (type === 'I') Sfx.pickupStar();
  else if (type === 'L') Sfx.pickupLife();
  else if (type === 'H') Sfx.pickupHeal();
  else Sfx.pickup();
  if (!noScore) addScore(p.id, type === 'G' ? GOLD_SCORE : 50);   // 金币本身就是奖励，不叠基础分
  let text;
  if (type === 'B') {
    p.maxBombs = Math.min(p.maxBombs + 1, MAX_BOMBS);
    text = '炸弹 +1';
  } else if (type === 'F') {
    p.range = Math.min(p.range + 1, MAX_RANGE);
    text = '火力 +1';
  } else if (type === 'S') {
    p.speed = Math.min(p.speed + SPEED_STEP, MAX_SPEED);
    text = '移速 +1';
  } else if (type === 'R') {
    p.remote = true;
    for (const b of bombs) {
      if (b.ownerId === p.id) { b.remote = true; b.fuse = 9999; }
    }
    text = '遥控炸弹！';
  } else if (type === 'W') {
    p.wallPass = true;
    text = '穿墙靴！';
  } else if (type === 'P') {
    p.bombPass = true;
    text = '穿炸弹！';
  } else if (type === 'V') {
    p.flamePass = true;
    text = '防火衣！';
  } else if (type === 'C') {
    game.freezeT = Math.max(game.freezeT, CLOCK_TIME);
    Sfx.freeze();
    text = '时间冻结！';
  } else if (type === 'L') {
    if (p.lives < MAX_LIVES) p.lives++;
    p.hp = p.maxHp = PLAYER_MAX_HP;
    text = '生命 +1';
  } else if (type === 'H') {
    p.maxHp = PLAYER_MAX_HP;
    p.hp = PLAYER_MAX_HP;
    text = '血量回满！';
  } else if (type === 'X') {
    p.pierce = true;
    text = '穿刺弹！火势贯穿软砖';
  } else if (type === 'I') {
    p.starT = Math.max(p.starT || 0, STAR_TIME);
    text = '无敌星星！撞敌即灭';
  } else if (type === 'G') {
    text = '金币 +' + GOLD_SCORE;
  } else {
    p.speed = Math.min(p.speed + SPEED_STEP, MAX_SPEED);
    text = '移速 +1';
  }
  toast(text, tx + 0.5, ty, '#7ee0ff');
  FX.ring && FX.ring(tx + 0.5, ty + 0.5, 0.6);
}

function checkPickup() {
  for (const p of alivePlayers()) {
    const ptx = Math.floor((p.x + TILE / 2) / TILE);
    const pty = Math.floor((p.y + TILE / 2) / TILE);
    for (let i = droppedPowerups.length - 1; i >= 0; i--) {
      const d = droppedPowerups[i];
      if (d.tx === ptx && d.ty === pty) {
        applyPowerup(p, d.type, d.tx, d.ty);
        droppedPowerups.splice(i, 1);
      }
    }
  }
}

/* ---------------- 携带道具栏：战斗中使用 ---------------- */
/** 使用携带栏最前的一件道具（P1 E / P2 R / 手柄 LB / 触屏 🎒），按购买顺序生效 */
function useCarriedItem(p) {
  if (!p || !p.alive || game.state !== 'playing') return false;
  if (!p.items || !p.items.length) return false;
  const type = p.items.shift();
  const tx = Math.floor((p.x + TILE / 2) / TILE);
  const ty = Math.floor((p.y + TILE / 2) / TILE);
  applyPowerup(p, type, tx, ty, { noScore: true });
  hudCache = '';
  return true;
}

function checkExit() {
  if (!levelCleared()) return;
  const ex = Level.exit();
  if (!ex.revealed) return;
  for (const p of alivePlayers()) {
    const ptx = Math.floor((p.x + TILE / 2) / TILE);
    const pty = Math.floor((p.y + TILE / 2) / TILE);
    if (ptx !== ex.tx || pty !== ex.ty) continue;

    const bonus = Math.floor(Math.max(0, game.timeLeft) * 2) + 500;
    game.clearBonus = bonus;
    for (const q of players) addScore(q.id, bonus);
    for (const q of players) {
      if (q.lives < MAX_LIVES) q.lives++;
      // 出局玩家过关后给 1 命并带回：下一关 loadLevel 会重建
    }
    game.state = 'clear';
    game.clearT = 0;
    Sfx.clear();
    Bgm.stop();
    FX.text && FX.text(ex.tx + 0.5, ex.ty, '出口！', '#ffe873');
    return;
  }
}

function triggerFrenzy() {
  if (game.frenzy) return;
  game.frenzy = true;
  game.timeLeft = 0;
  for (const e of enemies) {
    if (e.alive) { e.alive = false; e.dieT = 0.4; }
  }
  spawnExtraEnemies('pontan', PONTAN_COUNT);
  toast('时间到！', COLS / 2, ROWS / 2 - 1, '#ff6b6b');
  Sfx.frenzy();
}

/* ---------------- BGM 调度 ----------------
   关卡旋律 playA / playB 按关卡奇偶轮换；最后 30 秒切紧急曲（普通关狂暴时保持紧急曲）。
   Boss 关专用战曲：Boss 超时狂暴切狂暴变奏 bossRage；Boss 被击败后切回关卡旋律。 */
function levelPlayTheme() {
  return (game.levelNo % 2 === 1) ? 'playA' : 'playB';
}
function syncBgm() {
  if (game.state !== 'playing') return;
  if (isBossLevel(game.levelNo)) {
    if (boss && boss.alive) Bgm.play(game.frenzy ? 'bossRage' : 'boss');
    else Bgm.play(levelPlayTheme());          // Boss 已倒下：踩门途中回轻松旋律
  } else if (!game.frenzy) {
    Bgm.play(game.timeLeft <= 30 ? 'urgent' : levelPlayTheme());
  }
}

/* ---------------- 主更新 ---------------- */
function update(dt) {
  for (const p of players) {
    if (p.alive) {
      const wasMoving = p.moving;
      const wasX = p.x, wasY = p.y;
      movePlayer(p, dt);
      if (p.invuln > 0) p.invuln -= dt;
      /* 星星无敌：倒计时 + 金色粒子拖尾 */
      if (p.starT > 0) {
        p.starT -= dt;
        if (p.starT < 0) p.starT = 0;
        p._fxT = (p._fxT || 0) + dt;
        if (p._fxT > 0.18) {
          p._fxT = 0;
          FX.sparks && FX.sparks(p.x + 0.5, p.y + 0.5, 2, '#ffe873', 0.03);
        }
      }
      /* 脚步声：移动状态变化或每 0.28s 一步 */
      p._stepT = (p._stepT || 0) + dt;
      if (p.moving && Math.hypot(p.x - wasX, p.y - wasY) > 0.01 && p._stepT > 0.28) {
        p._stepT = 0;
        Sfx.step();
      }
      if (!wasMoving && p.moving) p._stepT = 0.22;
    }
  }
  updatePlayerDeaths(dt);
  if (game.state !== 'playing') return;

  if (!game.frenzy) {
    game.timeLeft -= dt;
    if (game.timeLeft <= 0) {
      // Boss 关超时改 Boss 狂暴，普通关照常刷 Pontan
      if (isBossLevel(game.levelNo)) triggerBossEnrage();
      else triggerFrenzy();
    }
  }
  if (game.freezeT > 0) game.freezeT -= dt;

  syncBgm();   // 局势切曲：Boss 战曲 / 狂暴变奏 / 紧急曲 / 关卡旋律轮换

  updateBombs(dt);
  for (const b of bombs.slice()) {
    if (b.remote) continue;
    b.fuse -= dt;
    if (b.fuse <= 0.7 && !b._fuseWarned) {
      b._fuseWarned = true;
      Sfx.throttled('fuse', 0.06);
    }
    if (b.fuse <= 0) chainQueue.push(b);
  }
  while (chainQueue.length) {
    const b = chainQueue.shift();
    if (bombs.indexOf(b) === -1) continue;
    explode(b);
  }

  for (const f of flames) f.t -= dt;
  flames = flames.filter(f => f.t > 0);
  flameDamage();
  if (game.state !== 'playing') return;

  for (const e of enemies) {
    if (e.alive) {
      if (game.freezeT <= 0) updateEnemy(e, dt);
    } else if (e.dieT < 0.4) e.dieT += dt;
  }
  // 去掉已播完死亡动画的死体，但若全灭则留一只占位，保证可踩门过关
  {
    const livingOrAnim = enemies.filter(e => e.alive || e.dieT < 0.4);
    if (livingOrAnim.length > 0) enemies = livingOrAnim;
    else if (enemies.length > 0) enemies = [{ ...enemies[0], alive: false, dieT: 0.4 }];
  }

  enemyTouchPlayer();
  if (game.state !== 'playing') return;

  /* Boss：移动 + 吐弹（时钟冻结停摆）/ 死亡动画 / 子弹 / 身体接触 */
  if (boss) {
    if (boss.alive) {
      if (game.freezeT <= 0) {
        updateBossMove(boss, dt);
        updateBossFire(boss, dt);
      }
    } else if (boss.dieT < 5) {
      boss.dieT += dt;
    }
    updateBossBullets(dt);
    bossTouchPlayer();
    if (game.state !== 'playing') return;
  }

  checkPickup();
  checkExit();
}

function updateClear(dt) {
  game.clearT += dt;
  if (game.clearT > 2.4) {
    const cleared = game.levelNo;
    game.levelNo++;
    // 过关解锁：最高通关数 + 1 成为新的选关上限（持久化存档）
    if (cleared + 1 > unlockedMax) {
      unlockedMax = cleared + 1;
      saveProgress();
    }
    // 过关：出局玩家若已有补命，新关重生
    for (const p of players) {
      if (!p.alive && p.lives > 0) p.alive = true;
    }
    loadLevel(false, true);
    openShop();
  }
}

/* ================= 渲染（调用 3D 层） =================
   热路径零分配：偏移 / opt / 火焰与道具直接传实体（复用对象，渲染层只读） */
const RENDER_ZERO_OFF = { x: 0, y: 0 };
const RENDER_OPT_LIVE = { frozen: false };
const RENDER_OPT_FROZEN = { frozen: true };
function render() {
  const t = game.time;
  if (game.state === 'title' || game.state === 'over') {
    if (Render.drawMenuBg) Render.drawMenuBg(t);
    FX.update && FX.update();
    return;
  }
  // paused：战场静止渲染（不转相机）；clear 沿用战斗视角 + 过关横幅
  const off = (game.state === 'paused' || game.state === 'shop')
    ? RENDER_ZERO_OFF
    : (FX.shakeOffset ? FX.shakeOffset() : RENDER_ZERO_OFF);
  if (Render.beginFrame) Render.beginFrame(off);

  const ex = Level.exit();
  if (Render.drawExit) Render.drawExit(ex.tx, ex.ty, ex.revealed, levelCleared(), t);

  if (Render.drawPowerup) {
    for (const d of droppedPowerups) Render.drawPowerup(d);
  }
  const opt = game.freezeT > 0 ? RENDER_OPT_FROZEN : RENDER_OPT_LIVE;
  if (Render.drawEnemyEntity) {
    for (const e of enemies) Render.drawEnemyEntity(e, opt, t);
  }
  if (Render.drawBossEntity && boss) Render.drawBossEntity(boss, opt, t);
  if (Render.drawBossBullet) {
    for (const bl of bossBullets) Render.drawBossBullet(bl, t);
  }
  if (Render.drawBombEntity) {
    for (const b of bombs) Render.drawBombEntity(b, t);
  }
  if (Render.drawFlame) {
    for (const f of flames) Render.drawFlame(f);
  }
  if (Render.drawPlayerEntity) {
    for (const p of players) Render.drawPlayerEntity(p, opt, t);
  }

  if (Render.endFrame) Render.endFrame(t);
  FX.update && FX.update();
}

/* ---------------- 结算横幅 / 冻结遮罩（DOM） ---------------- */
let bannerCache = '';
let freezeTextCache = '';
function updateBanners() {
  if (banner) {
    if (game.state === 'clear') {
      const s = game.levelNo + '|' + game.clearBonus;
      if (s !== bannerCache) {
        bannerCache = s;
        banner.classList.remove('hidden');
        banner.innerHTML =
          '<div class="banner-title">第 ' + game.levelNo + ' 关完成！</div>' +
          '<div class="banner-sub">通关奖励 +' + game.clearBonus + '</div>';
      }
    } else if (bannerCache) {
      bannerCache = '';
      banner.classList.add('hidden');
    }
  }
  if (freezeFx) {
    const on = game.freezeT > 0 && game.state === 'playing';
    freezeFx.classList.toggle('hidden', !on);
    if (on) {
      const s = '冻结 ' + Math.ceil(game.freezeT) + 's';
      if (s !== freezeTextCache) {   // 秒数不变时不重写 DOM
        freezeTextCache = s;
        freezeFx.textContent = s;
      }
    } else if (freezeTextCache) {
      freezeTextCache = '';
    }
  }
}

/* ---------------- HUD ---------------- */
let hudCache = '';
/** 携带道具栏 HTML：2 格槽位，有道具显图标（无 3D 层时退化为文字） */
function itemBarHtml(p) {
  let html = '';
  for (let i = 0; i < MAX_CARRY_ITEMS; i++) {
    const type = p && p.items ? p.items[i] : null;
    if (!type) { html += '<span class="item-slot empty"></span>'; continue; }
    const name = SHOP_NAMES[type] || type;
    const icon = shopIconURL(type);
    html += '<span class="item-slot" title="' + name + '">'
      + (icon ? '<img src="' + icon + '" alt="' + name + '">'
              : '<span class="txt">' + name + '</span>')
      + '</span>';
  }
  return html;
}
function updateHud() {
  const tLeft = Math.max(0, Math.ceil(game.timeLeft));
  const p1 = players[0];
  const p2 = players[1];
  const spec = p => {
    if (!p) return '';
    const bits = [];
    if (p.remote) bits.push('遥控');
    if (p.wallPass) bits.push('穿墙');
    if (p.bombPass) bits.push('穿弹');
    if (p.flamePass) bits.push('防火');
    if (p.pierce) bits.push('穿刺');
    if (p.starT > 0) bits.push('★' + Math.ceil(p.starT));
    return bits.join(' ') || '—';
  };
  const s = [
    game.score, game.levelNo, tLeft, game.mode, Math.ceil(game.freezeT),
    Bgm.getMuted() ? 1 : 0,
    p1 ? [p1.score, p1.lives, p1.hp, p1.maxBombs, p1.range, Math.round(p1.speed * 100), spec(p1), (p1.items || []).join(''), p1.alive ? 1 : 0].join(',') : '',
    p2 ? [p2.score, p2.lives, p2.hp, p2.maxBombs, p2.range, Math.round(p2.speed * 100), spec(p2), (p2.items || []).join(''), p2.alive ? 1 : 0].join(',') : '',
  ].join('|');
  if (s === hudCache) return;
  hudCache = s;

  const hudEl = $('hud');
  if (hudEl) hudEl.classList.toggle('duo', game.mode === '2p');
  const p1Keys = $('p1-keys');
  if (p1Keys) {
    p1Keys.textContent = game.mode === '2p'
      ? '方向键移动 · 空格/J 放弹 · K 引爆 · E 用道具'
      : '方向键 / WASD · 空格/J 放弹 · K 引爆 · E 用道具';
  }
  $('score').textContent = game.mode === '2p' && p1 && p2
    ? String(p1.score + p2.score)
    : String(p1 ? p1.score : game.score);
  $('level').textContent = isBossLevel(game.levelNo) ? game.levelNo + '👹' : String(game.levelNo);
  const timeEl = $('time');
  if (timeEl) {
    timeEl.textContent = tLeft;
    timeEl.style.color = tLeft <= 30 || game.frenzy ? '#ff6b6b' : '';
  }
  const muteEl = $('mute');
  if (muteEl) muteEl.textContent = Bgm.getMuted() ? '关' : '开';

  const fillPlayerHud = (prefix, p) => {
    const livesEl = $(prefix + '-lives');
    const hpEl = $(prefix + '-hp');
    const hpBar = $(prefix + '-hp-bar');
    const bombsEl = $(prefix + '-bombs');
    const rangeEl = $(prefix + '-range');
    const speedEl = $(prefix + '-speed');
    const remoteEl = $(prefix + '-remote');
    const scoreEl = $(prefix + '-score');
    const itemsEl = $(prefix + '-items');
    const stateEl = $(prefix + '-state');
    const block = $('hud-' + prefix);
    if (itemsEl) itemsEl.innerHTML = itemBarHtml(p);
    if (!livesEl) return;
    if (!p) {
      livesEl.textContent = '';
      if (hpEl) hpEl.textContent = '';
      if (hpBar) hpBar.style.width = '0%';
      if (bombsEl) bombsEl.textContent = '';
      if (rangeEl) rangeEl.textContent = '';
      if (speedEl) speedEl.textContent = '';
      if (remoteEl) remoteEl.textContent = '—';
      if (scoreEl) scoreEl.textContent = '';
      if (stateEl) stateEl.textContent = '待命';
      if (block) block.classList.remove('down');
      return;
    }
    if (scoreEl) scoreEl.textContent = p.score;
    livesEl.textContent = '❤'.repeat(Math.max(0, p.lives)) || '—';
    const hp = p.alive ? Math.max(0, p.hp || 0) : 0;
    const maxHp = p.maxHp || PLAYER_MAX_HP;
    if (hpEl) hpEl.textContent = hp + '/' + maxHp;
    if (hpBar) hpBar.style.width = Math.max(0, Math.min(1, hp / maxHp)) * 100 + '%';
    if (bombsEl) bombsEl.textContent = p.maxBombs;
    if (rangeEl) rangeEl.textContent = p.range;
    if (speedEl) speedEl.textContent = speedLevel(p);   // 移速档位（与商店口径一致）
    if (remoteEl) remoteEl.textContent = spec(p);
    const down = !p.alive;
    if (stateEl) {
      if (!down) stateEl.textContent = '作战';
      else if (p.lives > 0) stateEl.textContent = '重生中';
      else if (game.mode === '2p' && canLendLife(players[1 - p.id]))
        stateEl.textContent = '按 ' + (p.id === 0 ? 'E' : 'R') + ' 借命';
      else stateEl.textContent = '出局';
    }
    if (block) block.classList.toggle('down', down);
  };

  fillPlayerHud('p1', p1);
  fillPlayerHud('p2', p2);

  const p2block = $('hud-p2');
  if (p2block) p2block.style.display = game.mode === '2p' ? 'flex' : 'none';
}

/* ---------------- 遮罩 ---------------- */
function highlightTitle() {
  if (ovBtn) ovBtn.classList.toggle('selected', titleIdx === 0);
  if (ovBtn2) ovBtn2.classList.toggle('selected', titleIdx === 1 && ovBtn2.style.display !== 'none');
}
function titleSelect(i) {
  titleIdx = i ? 1 : 0;
  highlightTitle();
}
function activateTitle() {
  startGame(titleIdx === 1 ? '2p' : '1p');
}

/* 起始关卡选择（标题/结算界面：↑/↓ 或 W/S、手柄十字键上下、◀ ▶ 按钮）。
   只能选已解锁的关卡：上限 = min(MAX_LEVEL, unlockedMax)，过关即时解锁下一关 */
function updateLevelLabel() {
  const numEl = $('lv-num');
  if (numEl) numEl.textContent = selLevel;
  const maxEl = $('lv-max');
  if (maxEl) maxEl.textContent = '已解锁至第 ' + Math.min(MAX_LEVEL, unlockedMax) + ' 关';
}
function changeLevel(delta) {
  const cap = Math.min(MAX_LEVEL, unlockedMax);
  const v = Math.max(1, Math.min(cap, selLevel + delta));
  if (v === selLevel) return;
  selLevel = v;
  updateLevelLabel();
  Sfx.menuSelect();
}

function showOverlay(kind) {
  hideShop();
  overlay.classList.remove('hidden');
  const dual = ovBtn2;
  const lvRow = $('ov-level');
  if (lvRow) lvRow.style.display = kind === 'paused' ? 'none' : 'flex';
  updateLevelLabel();
  if (kind === 'title') {
    ovTitle.textContent = '💣 炸弹人 3D';
    ovText.innerHTML =
      '<div class="ov-hints">' +
        '<div class="ov-hint ov-hint-p1"><b>P1</b>方向键移动 · 空格/J 放炸弹 · K 引爆 · <strong>E</strong> 用道具<br>单人时 WASD 也可</div>' +
        '<div class="ov-hint ov-hint-p2"><b>P2</b>WASD 移动 · F 放炸弹 · G 引爆 · <strong>R</strong> 用道具</div>' +
        '<div class="ov-hint ov-hint-shared">手柄：十字键/摇杆移动 · A 放炸弹 · B 引爆 · LB 用道具 · Start 暂停</div>' +
        '<div class="ov-hint ov-hint-shared">双人：命尽出局按自己的用道具键（E / R / LB）向队友借 1 条命复活</div>' +
      '</div>' +
      '道具：B炸弹 F火力 S移速 R遥控 W穿墙 P穿弹 V防火 C时钟 H血包 L生命<br>' +
      '奖励：X穿刺弹 ★无敌星 G金币 · 默认自带<strong>踢弹</strong>（走向炸弹踢走）· 每命 3 格血<br>' +
      '<strong>↑/↓ 选择起始关卡</strong>（打过才能选下一关）· 每 ' + BOSS_EVERY + ' 关一个 <strong>Boss 关</strong>：巨型怪吐子弹，用炸弹耗光它的血条<br>' +
      '商店最多带 ' + MAX_CARRY_ITEMS + ' 件道具，战斗中再用 · 消灭全部敌人后踩<strong>出口门</strong>过关 · <strong>M</strong> 静音';
    ovBtn.textContent = '单人游戏';
    if (dual) {
      dual.style.display = '';
      dual.textContent = '双人合作';
    }
    titleIdx = 0;
    highlightTitle();
    Bgm.play('title');
  } else if (kind === 'over') {
    ovTitle.textContent = '游戏结束';
    ovText.innerHTML = '最终得分 <b>' + game.score + '</b>'
      + (game.mode === '2p' && players[0] && players[1]
        ? '（P1 ' + players[0].score + ' · P2 ' + players[1].score + '）' : '')
      + '<br>到达关卡 ' + game.levelNo
      + '<br>↑/↓ 可重选起始关卡';
    ovBtn.textContent = '再来一局';
    if (dual) {
      dual.style.display = '';
      dual.textContent = '双人再来';
    }
    titleIdx = game.mode === '2p' ? 1 : 0;
    highlightTitle();
    Bgm.play('title');
  } else if (kind === 'paused') {
    ovTitle.textContent = '已暂停';
    ovText.innerHTML = '按 P / Start 或点击按钮继续 · M 静音';
    ovBtn.textContent = '继续';
    if (dual) dual.style.display = 'none';
    if (ovBtn) ovBtn.classList.add('selected');
  }
}
function hideOverlay() { overlay.classList.add('hidden'); }

function shopOverlay() { return $('ov-shop'); }

function hideShop() {
  const el = shopOverlay();
  if (el) el.classList.add('hidden');
}

function shopCols() {
  if (game.mode === '2p') return 4;
  const narrow = typeof window !== 'undefined' && typeof window.innerWidth === 'number' && window.innerWidth < 720;
  return narrow ? 4 : 6;
}

function speedLevel(p) {
  return Math.round(((p && p.speed) - BASE_SPEED) / SPEED_STEP) + 1;
}

function shopOwned(p, type) {
  if (!p) return false;
  if (p.items && p.items.indexOf(type) >= 0) return true;   // 已携带同款
  if (type === 'R') return !!p.remote;
  if (type === 'W') return !!p.wallPass;
  if (type === 'P') return !!p.bombPass;
  if (type === 'V') return !!p.flamePass;
  if (type === 'X') return !!p.pierce;
  return false;
}

function shopMaxed(p, type) {
  if (!p) return false;
  if (type === 'B') return p.maxBombs >= MAX_BOMBS;
  if (type === 'F') return p.range >= MAX_RANGE;
  if (type === 'S') return p.speed >= MAX_SPEED;
  if (type === 'L') return p.lives >= MAX_LIVES;
  return false;
}

function shopLoadoutText(p) {
  if (!p) return '';
  const owned = [];
  if (p.remote) owned.push('遥控');
  if (p.wallPass) owned.push('穿墙');
  if (p.bombPass) owned.push('穿弹');
  if (p.flamePass) owned.push('防火');
  if (p.pierce) owned.push('穿刺');
  return '炸弹 ' + p.maxBombs + '/' + MAX_BOMBS
    + ' · 火力 ' + p.range + '/' + MAX_RANGE
    + ' · 移速 ' + speedLevel(p)
    + ' · 生命 ' + p.lives
    + ' · 血量 ' + (p.alive ? p.hp : 0) + '/' + (p.maxHp || PLAYER_MAX_HP)
    + (owned.length ? '<br>已有 ' + owned.join(' ') : '');
}

function shopDescText(type) {
  return (SHOP_NAMES[type] || type) + '：' + (SHOP_DESC[type] || '');
}

function shopCanBuy(p, type) {
  if (!p || !type) return false;
  if (!p.items || p.items.length >= MAX_CARRY_ITEMS) return false;   // 携带栏已满
  if (p.items.indexOf(type) >= 0) return false;                      // 不重复携带同款
  const price = SHOP_PRICES[type] || 0;
  if (price <= 0 || (p.score || 0) < price) return false;
  if (type === 'B') return p.maxBombs < MAX_BOMBS;
  if (type === 'F') return p.range < MAX_RANGE;
  if (type === 'S') return p.speed < MAX_SPEED;
  if (type === 'L') return p.lives < MAX_LIVES;
  if (type === 'R') return !p.remote;
  if (type === 'W') return !p.wallPass;
  if (type === 'P') return !p.bombPass;
  if (type === 'V') return !p.flamePass;
  if (type === 'X') return !p.pierce;
  return true;   // C 时钟 / I 星星：无满级限制，仅受携带栏容量与重复约束
}

function shopIconURL(type) {
  if (typeof Bombers3D !== 'undefined' && Bombers3D.powerupIconURL) return Bombers3D.powerupIconURL(type);
  return '';
}

function buyShopItem(playerIdx, type) {
  if (game.state !== 'shop') return false;
  const p = players[playerIdx];
  if (!shopCanBuy(p, type)) return false;
  p.score -= SHOP_PRICES[type];
  syncScore();
  p.items.push(type);   // 放入携带道具栏（最多 MAX_CARRY_ITEMS 件，战斗中手动使用）
  Sfx.shopBuy();
  refreshShopUi();
  hudCache = '';
  updateHud();
  return true;
}

function shopBuyFor(playerIdx) {
  if (game.state !== 'shop') return;
  const type = SHOP_ORDER[shopSel[playerIdx] || 0];
  if (!buyShopItem(playerIdx, type)) Sfx.bump();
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
  const panel = $('shop-panel-' + playerIdx);
  if (!panel || !panel.querySelectorAll) return;
  const nodes = panel.querySelectorAll('.shop-item');
  const sel = shopSel[playerIdx] || 0;
  for (let i = 0; i < nodes.length; i++) nodes[i].classList.toggle('selected', i === sel);
  const desc = panel.querySelector('.shop-desc');
  if (desc) desc.textContent = shopDescText(SHOP_ORDER[sel]);
}

function buildShopPanel(playerIdx) {
  const p = players[playerIdx];
  const panel = document.createElement('div');
  panel.className = 'shop-panel p' + (playerIdx + 1);
  panel.id = 'shop-panel-' + playerIdx;

  const head = document.createElement('div');
  head.className = 'shop-panel-head';
  head.innerHTML = '<span class="who">玩家' + (playerIdx + 1) + '</span>'
    + '<span>得分 <b>' + (p ? p.score : 0) + '</b></span>'
    + '<div class="shop-loadout">' + shopLoadoutText(p) + '</div>';
  panel.appendChild(head);

  /* 携带道具栏：买下的道具显示在这里，开战后用使用键生效 */
  const carry = document.createElement('div');
  carry.className = 'carry-bar';
  let carryHtml = '<span class="cap">携带</span>';
  for (let i = 0; i < MAX_CARRY_ITEMS; i++) {
    const type = p ? p.items[i] : null;
    if (!type) { carryHtml += '<span class="item-slot empty"></span>'; continue; }
    const name = SHOP_NAMES[type] || type;
    const icon = shopIconURL(type);
    carryHtml += '<span class="item-slot" title="' + name + '">'
      + (icon ? '<img src="' + icon + '" alt="' + name + '">' : '<span class="txt">' + name + '</span>')
      + '</span>';
  }
  carryHtml += '<span class="cap">' + (p ? p.items.length : 0) + '/' + MAX_CARRY_ITEMS + '</span>';
  carry.innerHTML = carryHtml;
  panel.appendChild(carry);

  const sel = shopSel[playerIdx] || 0;
  const desc = document.createElement('div');
  desc.className = 'shop-desc';
  desc.textContent = shopDescText(SHOP_ORDER[sel]);
  panel.appendChild(desc);

  const grid = document.createElement('div');
  grid.className = 'shop-grid';
  grid.style.gridTemplateColumns = 'repeat(' + shopCols() + ', 1fr)';
  for (let i = 0; i < SHOP_ORDER.length; i++) {
    const type = SHOP_ORDER[i];
    const price = SHOP_PRICES[type] || 0;
    const can = shopCanBuy(p, type);
    const owned = shopOwned(p, type);
    const maxed = shopMaxed(p, type);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'shop-item' + (i === sel ? ' selected' : '') + (owned ? ' owned' : '') + (can ? '' : ' disabled');
    const icon = shopIconURL(type);
    const tag = owned ? '已有' : (maxed ? '满级' : String(price));
    btn.innerHTML = (icon ? '<img class="ic" src="' + icon + '" alt="">' : '')
      + '<span class="nm">' + (SHOP_NAMES[type] || type) + '</span>'
      + '<span class="pr">' + tag + '</span>';
    btn.addEventListener('mouseenter', () => {
      shopSel[playerIdx] = i;
      highlightShopSel(playerIdx);
    });
    btn.addEventListener('click', () => {
      shopSel[playerIdx] = i;
      shopBuyFor(playerIdx);
    });
    grid.appendChild(btn);
  }
  panel.appendChild(grid);
  return panel;
}

function refreshShopUi() {
  const root = $('shop-panels');
  if (!root) return;
  root.className = 'shop-panels' + (game.mode === '2p' ? ' duo' : ' solo');
  root.innerHTML = '';
  const n = playerCount();
  for (let i = 0; i < n; i++) root.appendChild(buildShopPanel(i));
  const hint = $('shop-hint');
  if (hint) {
    hint.textContent = game.mode === '2p'
      ? 'P1 方向键/空格购买 · P2 WASD/F 购买 · 回车开战 · 最多带 ' + MAX_CARRY_ITEMS + ' 件（战斗中 E/R 使用）'
      : '方向键或 WASD 选择 · 空格购买 · 回车开战 · 最多带 ' + MAX_CARRY_ITEMS + ' 件（战斗中 E 使用）';
  }
}

function openShop() {
  game.state = 'shop';
  shopSel = [0, 0];
  hideOverlay();
  const el = shopOverlay();
  if (el) el.classList.remove('hidden');
  refreshShopUi();
  hudCache = '';
  updateHud();
  Bgm.play('shop');   // 商店专属轻快小曲（不再静音）
}

function confirmShop() {
  if (game.state !== 'shop') return;
  hideShop();
  game.state = 'playing';
  syncBgm();
  hudCache = '';
  updateHud();
}

function startGame(mode) {
  Sfx.start();
  game.mode = mode === '2p' ? '2p' : '1p';
  game.score = 0;
  // 从选定的起始关卡开始（防御钳制：不得超过已解锁上限）
  game.levelNo = Math.max(1, Math.min(Math.min(MAX_LEVEL, unlockedMax), selLevel));
  loadLevel(true);
  hideOverlay();
  openShop();
  hudCache = '';
  updateHud();
  if (typeof GamepadInput !== "undefined") refreshGamepadUi(GamepadInput.count());
}

function togglePause() {
  if (game.state === 'playing') {
    game.state = 'paused';
    showOverlay('paused');
    Sfx.pause();
  } else if (game.state === 'paused') {
    game.state = 'playing';
    hideOverlay();
    Sfx.pause();
    syncBgm();
  }
}

/* ---------------- 输入 ---------------- */
function playerForBombKey(k) {
  if (k === ' ' || k === 'j') return players[0];
  if (k === 'f') return players[1] || (game.mode === '1p' ? null : null);
  return null;
}
function playerForDetonateKey(k) {
  if (k === 'k') return players[0];
  if (k === 'g') return players[1];
  return null;
}
function playerForItemKey(k) {
  if (k === 'e') return players[0];
  if (k === 'r') return game.mode === '2p' ? players[1] : null;   // 单人时 R 不属于 P1
  return null;
}

function onKeyDown(e) {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  Sfx.unlock();
  keys[k] = true;

  if (players[0]) {
    if (k === 'arrowleft' || k === 'arrowright') players[0].lastAxis = 'x';
    if (k === 'arrowup' || k === 'arrowdown') players[0].lastAxis = 'y';
    if (game.mode === '1p') {
      if (k === 'a' || k === 'd') players[0].lastAxis = 'x';
      if (k === 'w' || k === 's') players[0].lastAxis = 'y';
    }
  }
  if (players[1] && game.mode === '2p') {
    if (k === 'a' || k === 'd') players[1].lastAxis = 'x';
    if (k === 'w' || k === 's') players[1].lastAxis = 'y';
  }

  if (k === 'p') togglePause();
  if (k === 'm') {
    Bgm.toggleMute();
    hudCache = '';
    updateHud();
  }

  if (game.state === 'shop') {
    const p1Keys = game.mode === '1p';
    if (k === 'arrowleft' || (p1Keys && k === 'a')) { moveShopSel(0, -1, false); Sfx.menuSelect(); }
    if (k === 'arrowright' || (p1Keys && k === 'd')) { moveShopSel(0, 1, false); Sfx.menuSelect(); }
    if (k === 'arrowup' || (p1Keys && k === 'w')) { moveShopSel(0, -1, true); Sfx.menuSelect(); }
    if (k === 'arrowdown' || (p1Keys && k === 's')) { moveShopSel(0, 1, true); Sfx.menuSelect(); }
    if (k === ' ' || k === 'j') shopBuyFor(0);
    if (game.mode === '2p') {
      if (k === 'a') { moveShopSel(1, -1, false); Sfx.menuSelect(); }
      if (k === 'd') { moveShopSel(1, 1, false); Sfx.menuSelect(); }
      if (k === 'w') { moveShopSel(1, -1, true); Sfx.menuSelect(); }
      if (k === 's') { moveShopSel(1, 1, true); Sfx.menuSelect(); }
      if (k === 'f') shopBuyFor(1);
    }
    if (k === 'enter') confirmShop();
    return;
  }

  if (game.state === 'playing') {
    const bomber = playerForBombKey(k);
    if (bomber && bomber.alive) {
      if (!bomber.bombKeyLatch) {
        bomber.bombKeyLatch = true;
        tryBombAction(bomber);
      }
    }
    const deton = playerForDetonateKey(k);
    if (deton) detonateRemote(deton);
    const itemUser = playerForItemKey(k);
    if (itemUser) {
      if (itemUser.alive) useCarriedItem(itemUser);
      else tryBorrowLife(itemUser);   // 命尽出局：用道具键改为向队友借命
    }
  }

  if (game.state === 'title' || game.state === 'over') {
    /* ←/→（A/D）选模式 · ↑/↓（W/S）调起始关卡 */
    if (k === 'arrowleft' || k === 'a') { titleSelect(0); Sfx.menuSelect(); }
    if (k === 'arrowright' || k === 'd') { titleSelect(1); Sfx.menuSelect(); }
    if (k === 'arrowup' || k === 'w') changeLevel(-1);
    if (k === 'arrowdown' || k === 's') changeLevel(1);
    if (k === 'enter') activateTitle();
  } else if (k === 'enter' && game.state === 'paused') {
    togglePause();
  }
  if (k === ' ' && game.state === 'title') startGame('1p');
  // 商店里的空格已在上方购买并 return
  if (k === '2' && (game.state === 'title' || game.state === 'over')) startGame('2p');
  if (k === '1' && (game.state === 'title' || game.state === 'over')) startGame('1p');
}

function onKeyUp(e) {
  const k = e.key.toLowerCase();
  keys[k] = false;
  if ((k === ' ' || k === 'j') && players[0]) players[0].bombKeyLatch = false;
  if (k === 'f' && players[1]) players[1].bombKeyLatch = false;
}

function onBlur() {
  keys = {};
  for (const p of players) p.bombKeyLatch = false;
  if (game.state === 'playing') togglePause();
}

/* ---------------- 手柄 ---------------- */
function samplePadActions() {
  if (game.state !== "playing" || typeof GamepadInput === "undefined") return;
  const n = playerCount();
  for (let i = 0; i < n; i++) {
    const gp = padSlotOf(i);
    if (gp < 0) continue;
    const p = players[i];
    if (!p) continue;
    if (p.alive) {
      if (GamepadInput.bombEdge(gp)) tryBombAction(p);
      else if (GamepadInput.detonateEdge(gp)) detonateRemote(p);
      else if (GamepadInput.itemEdge(gp)) useCarriedItem(p);
    } else if (GamepadInput.itemEdge(gp)) {
      tryBorrowLife(p);   // 命尽出局：LB 借命（放弹/引爆不允许）
    }
  }
}

// 离散操作（菜单导航 / 确认 / 暂停）；移动与放弹在循环里持续轮询
function handleGamepad(ev) {
  if (!ev) return;
  if (ev.mute) {
    Bgm.toggleMute();
    hudCache = "";
    updateHud();
  }
  if (game.state === "shop") {
    if (ev.back || ev.start) { confirmShop(); return; }
    const n = playerCount();
    for (let pi = 0; pi < n; pi++) {
      const gp = game.mode === "2p" ? pi : 0;
      if (typeof GamepadInput === "undefined" || !GamepadInput.slotState) continue;
      const st = GamepadInput.slotState(gp);
      if (!st) continue;
      if (st.impulse === 3) { moveShopSel(pi, -1, false); Sfx.menuSelect(); }
      if (st.impulse === 1) { moveShopSel(pi, 1, false); Sfx.menuSelect(); }
      if (st.impulse === 0) { moveShopSel(pi, -1, true); Sfx.menuSelect(); }
      if (st.impulse === 2) { moveShopSel(pi, 1, true); Sfx.menuSelect(); }
      if (st.edges && (st.edges.A || st.edges.X)) shopBuyFor(pi);
    }
    return;
  }
  if (ev.start && (game.state === "playing" || game.state === "paused")) {
    togglePause();
    return;
  }
  if (game.state === "title" || game.state === "over") {
    /* ←/→ 选模式 · ↑/↓ 调起始关卡 */
    if (ev.left) { titleSelect(0); Sfx.menuSelect(); }
    if (ev.right) { titleSelect(1); Sfx.menuSelect(); }
    if (ev.up) changeLevel(-1);
    if (ev.down) changeLevel(1);
    if (ev.confirm) activateTitle();
    return;
  }
  if (game.state === "paused") {
    if (ev.confirm || ev.back) togglePause();
  }
}

function onGamepadChange(info) {
  const n = info.count;
  if (n > gpSeen) {
    gamepadToast(n >= 2 ? "🎮 双手柄就绪 · ①→P1 / ②→P2"
      : game.mode === "2p" ? "🎮 手柄已连接 · ①→P2（键盘 P1）" : "🎮 手柄已连接 · ①→P1");
  } else if (n < gpSeen) gamepadToast("🎮 手柄已断开");
  gpSeen = n;
  refreshGamepadUi(n);
}

function refreshGamepadUi(n) {
  const tip = $("gp-tip");
  if (!tip) return;
  tip.style.display = n ? "" : "none";
  const t = n >= 2 ? "A 放弹 · B 引爆 · Start 暂停 · ①→P1 / ②→P2"
    : game.mode === "2p" ? "A 放弹 · B 引爆 · Start 暂停 · ①→P2（键盘打 P1）"
    : "A 放弹 · B 引爆 · Start 暂停 · ①→P1";
  if (t !== gpTextCache) {
    gpTextCache = t;
    tip.textContent = "🎮 " + t;
  }
}

function gamepadToast(msg) {
  const t = $("gp-toast");
  if (!t) return;
  t.textContent = msg;
  t.classList.add("show");
  if (gpToastTimer) clearTimeout(gpToastTimer);
  gpToastTimer = setTimeout(() => { t.classList.remove("show"); gpToastTimer = 0; }, GP_TOAST_MS);
}

function bindEvents() {
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);

  ovBtn.addEventListener('click', () => {
    Sfx.unlock();
    Sfx.menuSelect();
    if (game.state === 'paused') togglePause();
    else if (game.state === 'title' || game.state === 'over') { titleSelect(0); startGame('1p'); }
  });
  if (ovBtn2) {
    ovBtn2.addEventListener('click', () => {
      Sfx.unlock();
      Sfx.menuSelect();
      if (game.state === 'paused' || game.state === 'shop') return;
      titleSelect(1);
      startGame('2p');
    });
  }
  if (ovBtn) ovBtn.addEventListener('mouseenter', () => {
    if (game.state === 'title' || game.state === 'over') titleSelect(0);
  });
  if (ovBtn2) ovBtn2.addEventListener('mouseenter', () => {
    if (game.state === 'title' || game.state === 'over') titleSelect(1);
  });

  /* 起始关卡选择按钮 */
  const lvPrev = $('lv-prev');
  const lvNext = $('lv-next');
  if (lvPrev) lvPrev.addEventListener('click', () => { Sfx.unlock(); changeLevel(-1); });
  if (lvNext) lvNext.addEventListener('click', () => { Sfx.unlock(); changeLevel(1); });

  /* 触屏按钮（仅 P1） */
  document.querySelectorAll('#touch [data-k]').forEach(btn => {
    const k = btn.dataset.k;
    const down = e => {
      e.preventDefault();
      Sfx.unlock();
      keys[k] = true;
      if (players[0]) {
        if (k === 'arrowleft' || k === 'arrowright') players[0].lastAxis = 'x';
        if (k === 'arrowup' || k === 'arrowdown') players[0].lastAxis = 'y';
      }
    };
    const up = e => { e.preventDefault(); keys[k] = false; };
    btn.addEventListener('pointerdown', down);
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('pointerleave', up);
  });
  const shopGo = document.getElementById('btn-shop-go');
  if (shopGo) {
    shopGo.addEventListener('click', () => {
      Sfx.unlock();
      confirmShop();
    });
  }
  const tItem = document.getElementById('t-item');
  if (tItem) {
    tItem.addEventListener('pointerdown', e => {
      e.preventDefault();
      Sfx.unlock();
      if (game.state === 'playing' && players[0]) {
        if (players[0].alive) useCarriedItem(players[0]);
        else tryBorrowLife(players[0]);   // 命尽出局：🎒 键改为向队友借命
      }
    });
  }
  const tBomb = document.getElementById('t-bomb');
  if (tBomb) {
    tBomb.addEventListener('pointerdown', e => {
      e.preventDefault();
      Sfx.unlock();
      if (game.state === 'playing' && players[0]) tryBombAction(players[0]);
    });
  }
  const tDet = document.getElementById('t-detonate');
  if (tDet) {
    tDet.addEventListener('pointerdown', e => {
      e.preventDefault();
      Sfx.unlock();
      if (game.state === 'playing' && players[0]) detonateRemote(players[0]);
    });
  }
}

/* ---------------- 主循环（固定时间步） ---------------- */
let last = 0;
let acc = 0;
function loop(now) {
  requestAnimationFrame(loop);
  if (typeof GamepadInput !== "undefined") {
    const wasPlaying = game.state === "playing";
    handleGamepad(GamepadInput.poll()); // 手柄轮询：菜单事件 + 连接检测
    if (wasPlaying) samplePadActions(); // 本帧才刚从菜单确认进战斗时，不把确认键当成放弹
  }
  let dt = now - last;
  if (dt > 100) dt = 100;
  if (dt < 0) dt = 0;
  last = now;
  game.time += dt / 1000;

  acc += dt;
  let steps = 0;
  const tickSec = TICK_MS / 1000;
  while (acc >= TICK_MS && steps < MAX_TICK_STEPS) {
    acc -= TICK_MS;
    steps++;
    if (game.state === 'playing') update(tickSec);
    else if (game.state === 'clear') updateClear(tickSec);
  }
  if (acc >= TICK_MS) acc = 0; // 防堆积

  Bgm.tick(dt / 1000);
  render();
  updateHud();
  updateBanners();
}

/* ---------------- 启动（由 main.js 在 Three.js 场景就绪后调用） ---------------- */
function init() {
  if (window.Render && Render.init) Render.init();
  bindEvents();
  if (typeof GamepadInput !== "undefined") {
    GamepadInput.init({ onChange: onGamepadChange });
    refreshGamepadUi(0);
  }
  loadProgress();   // 读取通关进度（选关解锁上限）
  loadLevel(true);
  game.state = 'title';
  showOverlay('title');
  last = performance.now();
  requestAnimationFrame(loop);
}

const Game = {
  init,
  startGame,
  togglePause,
  confirmShop,
  debug: () => ({
    get state() { return game.state; },
    get mode() { return game.mode; },
    get score() { return game.score; },
    get levelNo() { return game.levelNo; },
    get timeLeft() { return game.timeLeft; },
    get frenzy() { return game.frenzy; },
    get freezeT() { return game.freezeT; },
    get players() { return players; },
    get enemies() { return enemies; },
    get bombs() { return bombs; },
    get flames() { return flames; },
    get powerups() { return droppedPowerups; },
    get keys() { return keys; },
    get titleIdx() { return titleIdx; },
    get selLevel() { return selLevel; },
    get boss() { return boss; },
    get bossBullets() { return bossBullets; },
    get unlockedMax() { return unlockedMax; },
    setUnlocked(n) {
      unlockedMax = Math.max(1, n | 0);
      if (selLevel > unlockedMax) selLevel = unlockedMax;
      updateLevelLabel();
    },
    damageBoss,
    triggerBossEnrage,
    get gamepads() { return typeof GamepadInput !== "undefined" ? GamepadInput.status() : { count: 0 }; },
    placeBomb,
    detonateRemote,
    tryBombAction,
    killPlayer,
    hurtPlayer,
    applyPowerup,
    useCarriedItem,
    changeLevel,
    pickEnemyKind,
    update,
    updateClear,
    loadLevel,
    confirmShop,
    buyShopItem,
    shopCanBuy,
    get shopSel() { return shopSel; },
  }),
};
