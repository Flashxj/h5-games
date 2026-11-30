'use strict';

/* ================= 炸弹人 · 主逻辑（参考 FC Bomberman） ================= */

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const overlay = document.getElementById('overlay');
const ovTitle = document.getElementById('ov-title');
const ovText = document.getElementById('ov-text');
const ovBtn = document.getElementById('ov-btn');
const $ = id => document.getElementById(id);

function setupCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = MAP_W * dpr;
  canvas.height = MAP_H * dpr;
  canvas.style.width = MAP_W + 'px';
  canvas.style.height = MAP_H + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
setupCanvas();

/* ---------------- 状态 ---------------- */
const game = {
  state: 'title',   // title | playing | paused | dead | over | clear
  score: 0,
  lives: START_LIVES,
  levelNo: 1,
  time: 0,
  timeLeft: LEVEL_TIME,
  frenzy: false,    // 时间耗尽后的狂暴模式
  shake: 0,
  deathT: 0,
  clearT: 0,
  clearBonus: 0,
};

let player = null;
let enemies = [];
let bombs = [];
let flames = [];
let droppedPowerups = [];
let toasts = [];
let chainQueue = [];
let keys = {};
let lastAxis = null;   // 最后按下的移动轴 'x' | 'y'
let bombKeyLatch = false;

/* 敌人出生点（按关卡顺序使用） */
const SPAWNS = [
  [COLS - 2, 1], [1, ROWS - 2], [COLS - 2, ROWS - 2],
  [7, 1], [1, 6], [COLS - 2, 6], [7, ROWS - 2],
  [4, 1], [10, 1], [4, ROWS - 2], [10, ROWS - 2],
  [1, 3], [COLS - 2, 3], [1, 9], [COLS - 2, 9],
];

/* ---------------- 工具 ---------------- */
function rectsOverlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}
function hitbox(x, y) {
  return { x: x + 5, y: y + 5, w: TILE - 10, h: TILE - 10 };
}
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function toast(text, x, y) {
  toasts.push({ text, x, y, t: 1.1 });
}
function allEnemiesDead() {
  return enemies.length > 0 && enemies.every(e => !e.alive);
}
function aliveCount() {
  return enemies.filter(e => e.alive).length;
}

/* ---------------- 实体 ---------------- */
function makePlayer(keep) {
  const p = {
    x: 1 * TILE,
    y: 1 * TILE,
    dir: 1,
    moving: false,
    maxBombs: 1,
    range: BASE_RANGE,
    speed: BASE_SPEED,
    remote: false,     // 遥控炸弹（死亡丢失）
    invuln: SPAWN_INVULN,
  };
  if (keep) {
    p.maxBombs = keep.maxBombs;
    p.range = keep.range;
    p.speed = keep.speed;
    // remote 死亡后丢失，过关保留
    p.remote = keep.remote;
  }
  return p;
}

function pickEnemyKind(levelNo) {
  if (levelNo >= 6 && Math.random() < 0.2) return 'ovapi';
  if (levelNo >= 4 && Math.random() < 0.3) return 'minvo';
  if (levelNo >= 2 && Math.random() < 0.4) return 'onil';
  return 'ballom';
}

function makeEnemy(tx, ty, kind, levelNo) {
  const def = ENEMY[kind] || ENEMY.ballom;
  const boost = Math.min((levelNo - 1) * 4, 36);
  return {
    x: tx * TILE,
    y: ty * TILE,
    tx, ty,
    next: null,
    dir: Math.floor(Math.random() * 4),
    kind,
    speed: def.speed + boost,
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
    const p = Level.pickupAt(sx, sy);
    if (p) droppedPowerups.push({ tx: sx, ty: sy, type: p });
  }
}

function spawnEnemies(levelNo, kindOverride, count) {
  const list = [];
  const n = count != null ? count : Math.min(3 + Math.floor((levelNo - 1) * 0.8), 8);
  const spots = SPAWNS.slice();
  // 打乱后续点，保留优先角点
  for (let i = spots.length - 1; i > 3; i--) {
    const j = 3 + Math.floor(Math.random() * (i - 2));
    [spots[i], spots[j]] = [spots[j], spots[i]];
  }
  for (let i = 0; i < n && spots.length; i++) {
    const [sx, sy] = spots.shift();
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
      const ptx = Math.floor((player.x + TILE / 2) / TILE);
      const pty = Math.floor((player.y + TILE / 2) / TILE);
      if (Math.abs(x - ptx) + Math.abs(y - pty) < 3) continue;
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
  if (need > 0) {
    toast('敌袭！', MAP_W / 2, MAP_H / 2);
    Sfx.alert();
  }
}

function loadLevel(newGame, keepRemote) {
  Level.build();
  bombs = [];
  flames = [];
  droppedPowerups = [];
  toasts = [];
  chainQueue = [];
  game.timeLeft = LEVEL_TIME;
  game.frenzy = false;
  game.clearBonus = 0;
  const keep = newGame ? null : player;
  player = makePlayer(keep);
  if (newGame) player.remote = false;
  else if (!keepRemote) player.remote = false; // 死亡丢遥控
  enemies = spawnEnemies(game.levelNo);
}

/* ---------------- 玩家 ---------------- */
function tilesOf(x, y) {
  const hb = hitbox(x, y);
  const set = new Set();
  const minTx = Math.floor(hb.x / TILE), maxTx = Math.floor((hb.x + hb.w - 0.01) / TILE);
  const minTy = Math.floor(hb.y / TILE), maxTy = Math.floor((hb.y + hb.h - 0.01) / TILE);
  for (let ty = minTy; ty <= maxTy; ty++)
    for (let tx = minTx; tx <= maxTx; tx++)
      set.add(tx + ',' + ty);
  return set;
}

function playerSolid(tx, ty, ignoreCur) {
  const c = Level.cell(tx, ty);
  if (c === CELL.HARD || c === CELL.BRICK) return true;
  if (ignoreCur && ignoreCur.has(tx + ',' + ty)) return false;
  if (bombs.some(b => b.tx === tx && b.ty === ty)) return true;
  return false;
}

function blocked(x, y, ignoreCur) {
  const hb = hitbox(x, y);
  const minTx = Math.floor(hb.x / TILE), maxTx = Math.floor((hb.x + hb.w - 0.01) / TILE);
  const minTy = Math.floor(hb.y / TILE), maxTy = Math.floor((hb.y + hb.h - 0.01) / TILE);
  for (let ty = minTy; ty <= maxTy; ty++)
    for (let tx = minTx; tx <= maxTx; tx++)
      if (playerSolid(tx, ty, ignoreCur)) return true;
  return false;
}

/** 主轴被挡时，沿副轴滑向最近可通行对齐格 */
function slideInto(axis, dir, sp, cur) {
  const SLIDE_MAX = TILE * 0.5 - 1;
  if (axis === 'x') {
    const targets = new Set([
      Math.floor(player.y / TILE) * TILE,
      Math.ceil(player.y / TILE) * TILE,
      Math.round(player.y / TILE) * TILE,
    ]);
    let best = null, bestDist = Infinity;
    for (const ty of targets) {
      const dist = Math.abs(ty - player.y);
      if (dist < 0.01 || dist > SLIDE_MAX || dist >= bestDist) continue;
      if (blocked(player.x, ty, cur)) continue;
      if (blocked(player.x + dir * sp, ty, cur)) continue;
      best = ty; bestDist = dist;
    }
    if (best === null) return false;
    player.y += Math.sign(best - player.y) * Math.min(sp, bestDist);
    if (!blocked(player.x + dir * sp, player.y, cur)) player.x += dir * sp;
    return true;
  }
  const targets = new Set([
    Math.floor(player.x / TILE) * TILE,
    Math.ceil(player.x / TILE) * TILE,
    Math.round(player.x / TILE) * TILE,
  ]);
  let best = null, bestDist = Infinity;
  for (const tx of targets) {
    const dist = Math.abs(tx - player.x);
    if (dist < 0.01 || dist > SLIDE_MAX || dist >= bestDist) continue;
    if (blocked(tx, player.y, cur)) continue;
    if (blocked(tx, player.y + dir * sp, cur)) continue;
    best = tx; bestDist = dist;
  }
  if (best === null) return false;
  player.x += Math.sign(best - player.x) * Math.min(sp, bestDist);
  if (!blocked(player.x, player.y + dir * sp, cur)) player.y += dir * sp;
  return true;
}

function movePlayer(dt) {
  let wantX = 0, wantY = 0;
  if (keys['arrowleft'] || keys['a']) wantX = -1;
  if (keys['arrowright'] || keys['d']) wantX = 1;
  if (keys['arrowup'] || keys['w']) wantY = -1;
  if (keys['arrowdown'] || keys['s']) wantY = 1;
  if (!wantX && !wantY) { player.moving = false; return; }

  const cur = tilesOf(player.x, player.y);
  const sp = player.speed * dt;

  const order = (wantX && wantY)
    ? (lastAxis === 'y' ? ['y', 'x'] : ['x', 'y'])
    : (wantX ? ['x'] : ['y']);
  let movedAxis = null;
  for (const ax of order) {
    if (ax === 'x') {
      const nx = player.x + wantX * sp;
      if (!blocked(nx, player.y, cur)) { player.x = nx; movedAxis = 'x'; break; }
      if (slideInto('x', wantX, sp, cur)) { movedAxis = 'x'; break; }
    } else {
      const ny = player.y + wantY * sp;
      if (!blocked(player.x, ny, cur)) { player.y = ny; movedAxis = 'y'; break; }
      if (slideInto('y', wantY, sp, cur)) { movedAxis = 'y'; break; }
    }
  }
  player.moving = movedAxis !== null;

  if (movedAxis === 'x') player.dir = wantX > 0 ? 0 : 2;
  else if (movedAxis === 'y') player.dir = wantY > 0 ? 1 : 3;
  else {
    const ax = (wantX && wantY) ? (lastAxis === 'y' ? 'y' : 'x') : order[0];
    player.dir = ax === 'x' ? (wantX > 0 ? 0 : 2) : (wantY > 0 ? 1 : 3);
  }
}

function placeBomb() {
  const tx = Math.floor((player.x + TILE / 2) / TILE);
  const ty = Math.floor((player.y + TILE / 2) / TILE);
  if (bombs.length >= player.maxBombs) return false;
  if (bombs.some(b => b.tx === tx && b.ty === ty)) return false;
  if (Level.cell(tx, ty) !== CELL.FLOOR) return false;
  bombs.push({
    tx, ty,
    fuse: player.remote ? 9999 : FUSE_TIME,
    range: player.range,
    remote: player.remote,
  });
  Sfx.bomb();
  return true;
}

function detonateRemote() {
  if (!player.remote) return false;
  let any = false;
  for (const b of bombs) {
    if (b.remote && chainQueue.indexOf(b) === -1) {
      chainQueue.push(b);
      any = true;
    }
  }
  if (any) Sfx.bomb();
  return any;
}

function tryBombAction() {
  // 遥控且已放满 / 无法再放：改为引爆
  if (player.remote && bombs.length > 0) {
    const tx = Math.floor((player.x + TILE / 2) / TILE);
    const ty = Math.floor((player.y + TILE / 2) / TILE);
    const canPlace = bombs.length < player.maxBombs
      && !bombs.some(b => b.tx === tx && b.ty === ty)
      && Level.cell(tx, ty) === CELL.FLOOR;
    if (!canPlace) { detonateRemote(); return; }
  }
  placeBomb();
}

function killPlayer() {
  if (game.state !== 'playing') return;
  game.lives--;
  game.state = 'dead';
  game.deathT = 0;
  game.shake = 1;
  Sfx.die();
}

/* ---------------- 炸弹 & 火焰 ---------------- */
function addFlame(tx, ty) {
  if (!flames.some(f => f.tx === tx && f.ty === ty)) flames.push({ tx, ty, t: FLAME_TIME });
}

function breakBrick(tx, ty, byBomb) {
  if (Level.cell(tx, ty) !== CELL.BRICK) return;
  Level.removeBrick(tx, ty);
  if (byBomb) game.score += 10;
  const p = Level.pickupAt(tx, ty);
  if (p) droppedPowerups.push({ tx, ty, type: p });
}

function onHazardBombed(tx, ty) {
  // 炸到已露出的出口或地上道具 → 刷怪（FC 经典惩罚）
  const hitExit = Level.isExit(tx, ty) && Level.exit().revealed;
  const hitItem = droppedPowerups.some(d => d.tx === tx && d.ty === ty);
  if (!hitExit && !hitItem) return;
  if (hitItem) {
    for (let i = droppedPowerups.length - 1; i >= 0; i--)
      if (droppedPowerups[i].tx === tx && droppedPowerups[i].ty === ty)
        droppedPowerups.splice(i, 1);
  }
  const kind = pickEnemyKind(Math.max(2, game.levelNo));
  spawnExtraEnemies(kind, MAX_ENEMIES - aliveCount());
}

function explode(b) {
  Sfx.boom();
  game.shake = Math.min(1, game.shake + 0.6);
  addFlame(b.tx, b.ty);
  onHazardBombed(b.tx, b.ty);
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (const [dx, dy] of dirs) {
    for (let s = 1; s <= b.range; s++) {
      const tx = b.tx + dx * s, ty = b.ty + dy * s;
      if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) break;
      const c = Level.cell(tx, ty);
      if (c === CELL.HARD) break;
      addFlame(tx, ty);
      onHazardBombed(tx, ty);
      if (c === CELL.BRICK) {
        breakBrick(tx, ty, true);
        break;
      }
      const hb = bombs.find(x => x.tx === tx && x.ty === ty);
      if (hb && bombs.indexOf(hb) !== -1 && chainQueue.indexOf(hb) === -1) {
        chainQueue.push(hb);
      }
    }
  }
  const ix = bombs.indexOf(b);
  if (ix >= 0) bombs.splice(ix, 1);
}

function flameDamage() {
  if (!flames.length) return;
  const hurt = hb => flames.some(f =>
    rectsOverlap(hb, { x: f.tx * TILE, y: f.ty * TILE, w: TILE, h: TILE }));
  if (player.invuln <= 0 && hurt(hitbox(player.x, player.y))) killPlayer();
  for (const e of enemies)
    if (e.alive && hurt(hitbox(e.x, e.y))) killEnemy(e);
}

function killEnemy(e) {
  if (!e.alive) return;
  e.alive = false;
  e.dieT = 0;
  game.score += e.score || 100;
  Sfx.kill();
  toast('+' + (e.score || 100), e.x + TILE / 2, e.y);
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

function dirTowardPlayer(e) {
  const ptx = Math.floor((player.x + TILE / 2) / TILE);
  const pty = Math.floor((player.y + TILE / 2) / TILE);
  if (e.tx === ptx) return pty > e.ty ? 1 : 3;
  if (e.ty === pty) return ptx > e.tx ? 0 : 2;
  // 优先距离更大的轴
  if (Math.abs(ptx - e.tx) >= Math.abs(pty - e.ty)) return ptx > e.tx ? 0 : 2;
  return pty > e.ty ? 1 : 3;
}

function seesPlayer(e) {
  const ptx = Math.floor((player.x + TILE / 2) / TILE);
  const pty = Math.floor((player.y + TILE / 2) / TILE);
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
  // 直线惯性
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
  if (player.invuln > 0) return;
  const ph = hitbox(player.x, player.y);
  for (const e of enemies) {
    if (!e.alive) continue;
    if (rectsOverlap(ph, hitbox(e.x, e.y))) {
      killPlayer();
      return;
    }
  }
}

/* ---------------- 道具 ---------------- */
function applyPowerup(type, tx, ty) {
  Sfx.pickup();
  game.score += 50;
  let text;
  if (type === 'B') {
    player.maxBombs = Math.min(player.maxBombs + 1, MAX_BOMBS);
    text = '炸弹 +1';
  } else if (type === 'F') {
    player.range = Math.min(player.range + 1, MAX_RANGE);
    text = '火力 +1';
  } else if (type === 'R') {
    player.remote = true;
    // 已放置的普通炸弹也改为可遥控
    for (const b of bombs) { b.remote = true; b.fuse = 9999; }
    text = '遥控炸弹！';
  } else {
    player.speed = Math.min(player.speed + SPEED_STEP, MAX_SPEED);
    text = '移速 +1';
  }
  toast(text, tx * TILE + TILE / 2, ty * TILE);
}

function checkPickup() {
  const ptx = Math.floor((player.x + TILE / 2) / TILE);
  const pty = Math.floor((player.y + TILE / 2) / TILE);
  for (let i = droppedPowerups.length - 1; i >= 0; i--) {
    const d = droppedPowerups[i];
    if (d.tx === ptx && d.ty === pty) {
      applyPowerup(d.type, d.tx, d.ty);
      droppedPowerups.splice(i, 1);
    }
  }
}

function checkExit() {
  if (!allEnemiesDead()) return;
  const ex = Level.exit();
  if (!ex.revealed) return;
  const ptx = Math.floor((player.x + TILE / 2) / TILE);
  const pty = Math.floor((player.y + TILE / 2) / TILE);
  if (ptx !== ex.tx || pty !== ex.ty) return;

  const bonus = Math.floor(Math.max(0, game.timeLeft) * 2) + 500;
  game.clearBonus = bonus;
  game.score += bonus;
  if (game.lives < MAX_LIVES) game.lives++;
  game.state = 'clear';
  game.clearT = 0;
  Sfx.clear();
}

function triggerFrenzy() {
  if (game.frenzy) return;
  game.frenzy = true;
  game.timeLeft = 0;
  // 清除现有怪，换成高速穿墙 Pontan
  for (const e of enemies) {
    if (e.alive) { e.alive = false; e.dieT = 0.4; }
  }
  spawnExtraEnemies('pontan', PONTAN_COUNT);
  toast('时间到！', MAP_W / 2, MAP_H / 2 - 20);
  Sfx.alert();
}

/* ---------------- 主更新 ---------------- */
function update(dt) {
  movePlayer(dt);
  if (player.invuln > 0) player.invuln -= dt;

  // 限时
  if (!game.frenzy) {
    game.timeLeft -= dt;
    if (game.timeLeft <= 0) triggerFrenzy();
  }

  // 炸弹倒计时 + 连锁
  for (const b of bombs.slice()) {
    if (b.remote) continue;
    b.fuse -= dt;
    if (b.fuse <= 0) chainQueue.push(b);
  }
  while (chainQueue.length) {
    const b = chainQueue.shift();
    if (bombs.indexOf(b) === -1) continue;
    explode(b);
  }

  // 火焰
  for (const f of flames) f.t -= dt;
  flames = flames.filter(f => f.t > 0);
  flameDamage();
  if (game.state !== 'playing') return;

  // 敌人
  for (const e of enemies) {
    if (e.alive) updateEnemy(e, dt);
    else if (e.dieT < 0.4) e.dieT += dt;
  }
  enemyTouchPlayer();
  if (game.state !== 'playing') return;

  checkPickup();
  checkExit();

  for (const t of toasts) t.t -= dt;
  toasts = toasts.filter(t => t.t > 0);
  game.shake = Math.max(0, game.shake - dt * 2.5);
}

function updateDead(dt) {
  game.deathT += dt;
  game.shake = Math.max(0, game.shake - dt * 2);
  if (game.deathT > 1.3) {
    if (game.lives <= 0) {
      game.state = 'over';
      showOverlay('over');
    } else {
      loadLevel(false, false); // 死亡丢遥控，保留火力/炸弹数/移速
      game.state = 'playing';
    }
  }
}

function updateClear(dt) {
  game.clearT += dt;
  if (game.clearT > 2.4) {
    game.levelNo++;
    loadLevel(false, true); // 过关保留遥控
    game.state = 'playing';
  }
}

/* ================= 渲染 ================= */
function drawFloor() {
  for (let y = 0; y < ROWS; y++)
    for (let x = 0; x < COLS; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#7cc85c' : '#85d164';
      ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
    }
}

function drawExit() {
  const ex = Level.exit();
  if (!ex.revealed || ex.tx < 0) return;
  const px = ex.tx * TILE, py = ex.ty * TILE;
  const ready = allEnemiesDead();
  ctx.fillStyle = '#2a3144';
  roundRect(px + 6, py + 6, TILE - 12, TILE - 12, 6);
  ctx.fill();
  ctx.strokeStyle = ready ? '#ffe873' : '#7c89ab';
  ctx.lineWidth = 2;
  roundRect(px + 9, py + 9, TILE - 18, TILE - 18, 4);
  ctx.stroke();
  // 门缝
  ctx.strokeStyle = ready ? '#ffd23f' : '#5a657e';
  ctx.beginPath();
  ctx.moveTo(px + TILE / 2, py + 10);
  ctx.lineTo(px + TILE / 2, py + TILE - 10);
  ctx.stroke();
  ctx.fillStyle = ready ? '#ffe873' : '#9aa7c7';
  ctx.beginPath();
  ctx.arc(px + TILE / 2 + 5, py + TILE / 2, 2.2, 0, Math.PI * 2);
  ctx.fill();
  if (ready) {
    const a = 0.35 + 0.35 * Math.sin(game.time * 6);
    ctx.fillStyle = 'rgba(255,210,63,' + a + ')';
    roundRect(px + 4, py + 4, TILE - 8, TILE - 8, 8);
    ctx.fill();
  }
}

function drawBricks() {
  for (let y = 0; y < ROWS; y++)
    for (let x = 0; x < COLS; x++) {
      if (Level.cell(x, y) !== CELL.BRICK) continue;
      const px = x * TILE, py = y * TILE;
      ctx.fillStyle = '#c4693a';
      ctx.fillRect(px, py, TILE, TILE);
      ctx.fillStyle = '#7c3a1d';
      ctx.fillRect(px, py + 9, TILE, 2);
      ctx.fillRect(px, py + 19, TILE, 2);
      ctx.fillRect(px, py + 29, TILE, 2);
      ctx.fillRect(px + 20, py, 2, 9);
      ctx.fillRect(px + 10, py + 11, 2, 8);
      ctx.fillRect(px + 30, py + 11, 2, 8);
      ctx.fillRect(px + 20, py + 21, 2, 8);
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(px, py, TILE, 3);
      ctx.fillStyle = 'rgba(0,0,0,0.2)';
      ctx.fillRect(px, py + TILE - 3, TILE, 3);
    }
}

function drawWalls() {
  for (let y = 0; y < ROWS; y++)
    for (let x = 0; x < COLS; x++) {
      if (Level.cell(x, y) !== CELL.HARD) continue;
      const px = x * TILE, py = y * TILE;
      ctx.fillStyle = '#6f7a92';
      ctx.fillRect(px, py, TILE, TILE);
      ctx.fillStyle = '#8d99b5';
      ctx.fillRect(px + 3, py + 3, TILE - 6, 7);
      ctx.fillStyle = '#525d78';
      ctx.fillRect(px + 3, py + TILE - 8, TILE - 6, 5);
      ctx.strokeStyle = '#3c455e';
      ctx.lineWidth = 2;
      ctx.strokeRect(px + 1, py + 1, TILE - 2, TILE - 2);
    }
}

function drawPowerups() {
  for (const d of droppedPowerups) {
    const a = 0.55 + 0.45 * Math.sin(game.time * 6);
    const px = d.tx * TILE, py = d.ty * TILE;
    ctx.save();
    ctx.globalAlpha = Math.max(0.35, a);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    roundRect(px + 6, py + 6, TILE - 12, TILE - 12, 8);
    ctx.fill();
    ctx.globalAlpha = 1;
    const cx = px + TILE / 2, cy = py + TILE / 2;
    if (d.type === 'B') {
      ctx.fillStyle = '#2b2b33';
      ctx.beginPath(); ctx.arc(cx, cy + 2, 9, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.beginPath(); ctx.arc(cx - 3, cy - 1, 3, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#7a5230'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx, cy - 6); ctx.quadraticCurveTo(cx + 4, cy - 10, cx + 7, cy - 8); ctx.stroke();
    } else if (d.type === 'F') {
      ctx.fillStyle = '#ff7b1c';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 11);
      ctx.quadraticCurveTo(cx + 10, cy, cx, cy + 11);
      ctx.quadraticCurveTo(cx - 10, cy, cx, cy - 11);
      ctx.fill();
      ctx.fillStyle = '#ffe873';
      ctx.beginPath(); ctx.arc(cx, cy + 3, 4.5, 0, Math.PI * 2); ctx.fill();
    } else if (d.type === 'R') {
      ctx.strokeStyle = '#2f6bff'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx, cy, 9, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#2f6bff';
      ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ff5a5a';
      ctx.fillRect(cx + 6, cy - 10, 4, 8);
    } else {
      ctx.fillStyle = '#ffd23f';
      ctx.beginPath();
      ctx.moveTo(cx + 3, cy - 12);
      ctx.lineTo(cx - 6, cy + 2);
      ctx.lineTo(cx - 1, cy + 2);
      ctx.lineTo(cx - 3, cy + 12);
      ctx.lineTo(cx + 6, cy - 2);
      ctx.lineTo(cx + 1, cy - 2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawBombs() {
  for (const b of bombs) {
    const cx = b.tx * TILE + TILE / 2, cy = b.ty * TILE + TILE / 2;
    const urgent = !b.remote && b.fuse < 0.7;
    const pulse = urgent ? 1 + 0.12 * Math.sin(game.time * 30) : 1;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(pulse, pulse);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(0, 13, 11, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = b.remote ? '#1a3a8f' : '#2b2b33';
    ctx.beginPath(); ctx.arc(0, 2, 13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath(); ctx.arc(-4.5, -3, 4, 0, Math.PI * 2); ctx.fill();
    if (b.remote) {
      ctx.fillStyle = '#ff5a5a';
      ctx.beginPath(); ctx.arc(5, -4, 3, 0, Math.PI * 2); ctx.fill();
      const blink = 0.4 + 0.6 * Math.abs(Math.sin(game.time * 8));
      ctx.globalAlpha = blink;
      ctx.fillStyle = '#ffe873';
      ctx.beginPath(); ctx.arc(5, -4, 1.5, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    } else {
      ctx.strokeStyle = '#7a5230'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(0, -11); ctx.quadraticCurveTo(3, -16, 7, -14); ctx.stroke();
      const sp = 0.6 + 0.4 * Math.abs(Math.sin(game.time * 20));
      ctx.fillStyle = '#ffb02e';
      ctx.beginPath(); ctx.arc(7, -14, 3 * sp, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffe873';
      ctx.beginPath(); ctx.arc(7, -14, 1.5 * sp, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
}

function drawFlames() {
  for (const f of flames) {
    const a = Math.min(1, (f.t / FLAME_TIME) * 1.6);
    const px = f.tx * TILE, py = f.ty * TILE;
    const flick = 0.85 + 0.15 * Math.sin(game.time * 30 + f.tx * 3.1 + f.ty * 5.7);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = '#ff7b1c';
    roundRect(px + 3, py + 3, TILE - 6, TILE - 6, 8 * flick);
    ctx.fill();
    ctx.fillStyle = '#ffb02e';
    roundRect(px + 8, py + 8, TILE - 16, TILE - 16, 6 * flick);
    ctx.fill();
    ctx.fillStyle = '#ffe873';
    ctx.beginPath(); ctx.arc(px + TILE / 2, py + TILE / 2, 7 * flick, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
}

function drawPlayerBody(alpha) {
  const bob = player.moving ? Math.sin(game.time * 16) * 1.5 : 0;
  const step = player.moving ? Math.sin(game.time * 16) * 3 : 0;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(player.x + TILE / 2, player.y + TILE / 2 + bob * 0.4);

  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.ellipse(0, 15, 11, 4, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#3a3f52';
  ctx.beginPath(); ctx.ellipse(-5, 13 + step * 0.5, 4, 3, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(5, 13 - step * 0.5, 4, 3, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f7f8fc';
  ctx.beginPath(); ctx.arc(0, 3, 12, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = player.remote ? '#1ec98a' : '#2f6bff';
  ctx.beginPath(); ctx.arc(0, 1, 12.5, Math.PI, Math.PI * 2); ctx.fill();
  ctx.fillRect(-12.5, -1.5, 25, 3.5);

  if (player.dir === 3) {
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-5, -8); ctx.lineTo(5, -1); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(5, -8); ctx.lineTo(-5, -1); ctx.stroke();
  } else {
    const offX = player.dir === 0 ? 2 : player.dir === 2 ? -2 : 0;
    const offY = player.dir === 1 ? 2.5 : 0;
    ctx.fillStyle = '#20242e';
    ctx.beginPath(); ctx.arc(-4 + offX, 6 + offY, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(4 + offX, 6 + offY, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(-3.3 + offX, 5.2 + offY, 0.9, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(4.7 + offX, 5.2 + offY, 0.9, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function drawPlayer() {
  if (game.state === 'dead') {
    const t = Math.min(game.deathT / 1.2, 1);
    const cx = player.x + TILE / 2, cy = player.y + TILE / 2;
    ctx.save();
    ctx.globalAlpha = 1 - t;
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(cx, cy, 6 + t * 28, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = (1 - t) * 0.8;
    ctx.fillStyle = '#ff7b1c';
    ctx.beginPath(); ctx.arc(cx, cy, 4 + t * 16, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    return;
  }

  // 无敌：半透闪烁，不再整人消失
  const alpha = (player.invuln > 0 && Math.floor(game.time * 12) % 2 === 0) ? 0.35 : 1;
  drawPlayerBody(alpha);
}

function drawEnemies() {
  for (const e of enemies) {
    if (!e.alive && e.dieT >= 0.4) continue;
    let scale = 1, alpha = 1;
    if (!e.alive) {
      scale = 1 - (e.dieT / 0.4) * 0.6;
      alpha = 1 - e.dieT / 0.4;
    }
    const def = ENEMY[e.kind] || ENEMY.ballom;
    const cx = e.x + TILE / 2, cy = e.y + TILE / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.globalAlpha = alpha;

    const body = def.color;
    const wob = Math.sin(e.t * 12) * 2;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(0, 14, 10, 3.5, 0, 0, Math.PI * 2); ctx.fill();

    if (e.through) {
      // 穿墙怪：幽灵外形
      ctx.globalAlpha = alpha * 0.85;
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.arc(0, 0, 11, Math.PI, 0);
      ctx.lineTo(11, 12);
      ctx.lineTo(5.5, 8);
      ctx.lineTo(0, 12);
      ctx.lineTo(-5.5, 8);
      ctx.lineTo(-11, 12);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.fillStyle = def.foot;
      ctx.beginPath(); ctx.ellipse(-5, 12 + wob * 0.4, 4, 3, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(5, 12 - wob * 0.4, 4, 3, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = body;
      ctx.beginPath(); ctx.arc(0, 2, 11, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = body; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(0, -13); ctx.stroke();
      ctx.fillStyle = e.kind === 'minvo' ? '#fff' : '#ffd23f';
      ctx.beginPath(); ctx.arc(0, -14, 2, 0, Math.PI * 2); ctx.fill();
    }

    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(-4, 0, 3.6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(4, 0, 3.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#20242e';
    const look = e.chase > 0.4 ? 0.8 : 0.3;
    const ptx = Math.floor((player.x + TILE / 2) / TILE);
    const eye = Math.sign(ptx - e.tx) * look;
    ctx.beginPath(); ctx.arc(-3.4 + eye, 0.5, 1.7, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(4.6 + eye, 0.5, 1.7, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
}

function drawToasts() {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = 'bold 14px "PingFang SC", "Microsoft YaHei", sans-serif';
  for (const t of toasts) {
    const a = Math.min(1, t.t / 0.5);
    const y = t.y - (1.1 - t.t) * 26;
    ctx.globalAlpha = a;
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = 3;
    ctx.strokeText(t.text, t.x, y);
    ctx.fillStyle = '#ffe873';
    ctx.fillText(t.text, t.x, y);
  }
  ctx.restore();
}

function drawBanner() {
  if (game.state !== 'clear') return;
  const t = Math.min(game.clearT / 0.4, 1);
  ctx.save();
  ctx.globalAlpha = t;
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  roundRect(MAP_W / 2 - 140, MAP_H / 2 - 58, 280, 116, 14);
  ctx.fill();
  ctx.fillStyle = '#ffe873';
  ctx.font = 'bold 26px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('第 ' + game.levelNo + ' 关完成！', MAP_W / 2, MAP_H / 2 - 14);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 16px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('通关奖励 +' + game.clearBonus, MAP_W / 2, MAP_H / 2 + 22);
  ctx.restore();
}

function render() {
  ctx.clearRect(0, 0, MAP_W, MAP_H);
  ctx.save();
  if (game.shake > 0.01) {
    ctx.translate((Math.random() - 0.5) * 8 * game.shake, (Math.random() - 0.5) * 8 * game.shake);
  }
  drawFloor();
  drawExit();
  drawPowerups();
  drawBricks();
  drawWalls();
  drawEnemies();
  drawBombs();
  drawPlayer();
  drawFlames();
  drawToasts();
  drawBanner();
  ctx.restore();
}

/* ---------------- HUD ---------------- */
let hudCache = '';
function updateHud() {
  const tLeft = Math.max(0, Math.ceil(game.timeLeft));
  const s = [game.score, game.lives, game.levelNo, player.maxBombs, player.range, tLeft, player.remote ? 1 : 0].join('|');
  if (s === hudCache) return;
  hudCache = s;
  $('score').textContent = game.score;
  $('lives').textContent = '❤'.repeat(Math.max(0, game.lives));
  $('level').textContent = game.levelNo;
  $('bombs').textContent = player.maxBombs;
  $('range').textContent = player.range;
  const timeEl = $('time');
  if (timeEl) {
    timeEl.textContent = tLeft;
    timeEl.style.color = tLeft <= 30 || game.frenzy ? '#ff6b6b' : '';
  }
  const remoteEl = $('remote');
  if (remoteEl) remoteEl.textContent = player.remote ? 'ON' : '—';
}

/* ---------------- 遮罩 ---------------- */
function showOverlay(kind) {
  overlay.classList.remove('hidden');
  if (kind === 'title') {
    ovTitle.textContent = '💣 炸弹人';
    ovText.innerHTML =
      '方向键 / WASD 移动 · 空格 / J 放炸弹 · K 引爆遥控 · P 暂停<br>' +
      '消灭全部敌人后，踩上砖块下的<strong>出口门</strong>过关！';
    ovBtn.textContent = '开始游戏';
  } else if (kind === 'over') {
    ovTitle.textContent = '游戏结束';
    ovText.innerHTML = '最终得分 <b>' + game.score + '</b><br>到达关卡 ' + game.levelNo;
    ovBtn.textContent = '再来一局';
  } else if (kind === 'paused') {
    ovTitle.textContent = '已暂停';
    ovText.innerHTML = '按 P 或点击按钮继续';
    ovBtn.textContent = '继续';
  }
}
function hideOverlay() { overlay.classList.add('hidden'); }

function startGame() {
  Sfx.start();
  game.score = 0;
  game.lives = START_LIVES;
  game.levelNo = 1;
  loadLevel(true);
  hideOverlay();
  game.state = 'playing';
}

function togglePause() {
  if (game.state === 'playing') {
    game.state = 'paused';
    showOverlay('paused');
  } else if (game.state === 'paused') {
    game.state = 'playing';
    hideOverlay();
  }
}

ovBtn.addEventListener('click', () => {
  Sfx.unlock();
  if (game.state === 'paused') togglePause();
  else startGame();
});

/* ---------------- 输入 ---------------- */
window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  Sfx.unlock();
  keys[k] = true;
  if (k === 'arrowleft' || k === 'arrowright' || k === 'a' || k === 'd') lastAxis = 'x';
  if (k === 'arrowup' || k === 'arrowdown' || k === 'w' || k === 's') lastAxis = 'y';

  if (k === 'p') togglePause();
  if ((k === ' ' || k === 'j') && game.state === 'playing') {
    if (!bombKeyLatch) { bombKeyLatch = true; tryBombAction(); }
  }
  if (k === 'k' && game.state === 'playing') detonateRemote();
  if (k === 'enter' && (game.state === 'title' || game.state === 'over')) startGame();
  if (k === ' ' && game.state === 'title') startGame();
});
window.addEventListener('keyup', e => {
  const k = e.key.toLowerCase();
  keys[k] = false;
  if (k === ' ' || k === 'j') bombKeyLatch = false;
});
window.addEventListener('blur', () => {
  keys = {};
  bombKeyLatch = false;
  if (game.state === 'playing') togglePause();
});

/* 触屏按钮 */
document.querySelectorAll('#touch [data-k]').forEach(btn => {
  const k = btn.dataset.k;
  const down = e => {
    e.preventDefault();
    Sfx.unlock();
    keys[k] = true;
    if (k === 'arrowleft' || k === 'arrowright') lastAxis = 'x';
    if (k === 'arrowup' || k === 'arrowdown') lastAxis = 'y';
  };
  const up = e => { e.preventDefault(); keys[k] = false; };
  btn.addEventListener('pointerdown', down);
  btn.addEventListener('pointerup', up);
  btn.addEventListener('pointercancel', up);
  btn.addEventListener('pointerleave', up);
});
document.getElementById('t-bomb').addEventListener('pointerdown', e => {
  e.preventDefault();
  Sfx.unlock();
  if (game.state === 'playing') tryBombAction();
});
const tDet = document.getElementById('t-detonate');
if (tDet) {
  tDet.addEventListener('pointerdown', e => {
    e.preventDefault();
    Sfx.unlock();
    if (game.state === 'playing') detonateRemote();
  });
}

/* ---------------- 主循环 ---------------- */
let last = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  game.time += dt;

  if (game.state === 'playing') update(dt);
  else if (game.state === 'dead') updateDead(dt);
  else if (game.state === 'clear') updateClear(dt);

  render();
  updateHud();
}

/* ---------------- 启动 ---------------- */
loadLevel(true);
game.state = 'title';
showOverlay('title');
requestAnimationFrame(loop);
