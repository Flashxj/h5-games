'use strict';

/* ================= 炸弹人 · 主逻辑（单人 / 双人合作） ================= */

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const overlay = document.getElementById('overlay');
const ovTitle = document.getElementById('ov-title');
const ovText = document.getElementById('ov-text');
const ovBtn = document.getElementById('ov-btn');
const ovBtn2 = document.getElementById('ov-btn-2');
const $ = id => document.getElementById(id);

const PLAYER_SPAWN = [
  [1, 1],
  [COLS - 2, 1],
];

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
  state: 'title',   // title | playing | paused | over | clear
  mode: '1p',       // 1p | 2p
  score: 0,
  levelNo: 1,
  time: 0,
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
let toasts = [];
let chainQueue = [];
let keys = {};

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
function alivePlayers() {
  return players.filter(p => p.alive);
}
function playerCount() {
  return game.mode === '2p' ? 2 : 1;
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
    deathT: 0,
    maxBombs: 1,
    range: BASE_RANGE,
    speed: BASE_SPEED,
    remote: false,
    wallPass: false,   // 穿软砖
    bombPass: false,   // 穿炸弹
    flamePass: false,  // 防火焰（死亡丢失）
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
    p.lives = keep.lives;
  }
  return p;
}

function respawnPlayer(p) {
  p.x = p.spawnTx * TILE;
  p.y = p.spawnTy * TILE;
  p.dir = 1;
  p.moving = false;
  p.alive = true;
  p.deathT = 0;
  p.invuln = SPAWN_INVULN;
  p.remote = false;
  p.wallPass = false;
  p.bombPass = false;
  p.flamePass = false;
  p.bombKeyLatch = false;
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
  game.freezeT = 0;
  game.clearBonus = 0;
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
      p.deathT = 99;
    }
    players.push(p);
  }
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

function playerSolid(tx, ty, ignoreCur, p) {
  const c = Level.cell(tx, ty);
  if (c === CELL.HARD) return true;
  if (c === CELL.BRICK && !(p && p.wallPass)) return true;
  if (ignoreCur && ignoreCur.has(tx + ',' + ty)) return false;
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
  const SLIDE_MAX = TILE * 0.5 - 1;
  if (axis === 'x') {
    const targets = new Set([
      Math.floor(p.y / TILE) * TILE,
      Math.ceil(p.y / TILE) * TILE,
      Math.round(p.y / TILE) * TILE,
    ]);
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
  const targets = new Set([
    Math.floor(p.x / TILE) * TILE,
    Math.ceil(p.x / TILE) * TILE,
    Math.round(p.x / TILE) * TILE,
  ]);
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
      if (slideInto(p, 'x', wantX, sp, cur)) { movedAxis = 'x'; break; }
    } else {
      const ny = p.y + wantY * sp;
      if (!blocked(p.x, ny, cur, p)) { p.y = ny; movedAxis = 'y'; break; }
      if (slideInto(p, 'y', wantY, sp, cur)) { movedAxis = 'y'; break; }
    }
  }
  p.moving = movedAxis !== null;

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
  if (any) Sfx.place();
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
  placeBomb(p);
}

function killPlayer(p) {
  if (!p || !p.alive || game.state !== 'playing') return;
  p.alive = false;
  p.deathT = 0;
  p.lives--;
  p.moving = false;
  game.shake = 1;
  Sfx.die();
}

function checkGameOver() {
  const anyoneLeft = players.some(p => p.alive || p.lives > 0);
  if (!anyoneLeft) {
    game.state = 'over';
    showOverlay('over');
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
function addFlame(tx, ty) {
  if (!flames.some(f => f.tx === tx && f.ty === ty)) flames.push({ tx, ty, t: FLAME_TIME });
}

function breakBrick(tx, ty, byBomb) {
  if (Level.cell(tx, ty) !== CELL.BRICK) return;
  const wasHiddenExit = Level.isExit(tx, ty) && !Level.exit().revealed;
  Level.removeBrick(tx, ty);
  Sfx.kick();
  if (wasHiddenExit) Sfx.reveal();
  if (byBomb) game.score += 10;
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
  const kind = pickEnemyKind(Math.max(2, game.levelNo));
  spawnExtraEnemies(kind, MAX_ENEMIES - aliveCount());
}

function explode(b) {
  Sfx.boom();
  game.shake = Math.min(1, game.shake + 0.6);
  addFlame(b.tx, b.ty);  onHazardBombed(b.tx, b.ty);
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
  for (const p of players) {
    if (p.alive && p.invuln <= 0 && !p.flamePass && hurt(hitbox(p.x, p.y))) killPlayer(p);
  }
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
        killPlayer(p);
        break;
      }
    }
  }
}

/* ---------------- 道具 ---------------- */
function applyPowerup(p, type, tx, ty) {
  Sfx.pickup();
  game.score += 50;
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
    text = '时间冻结！';
  } else if (type === 'L') {
    if (p.lives < MAX_LIVES) p.lives++;
    text = '生命 +1';
  } else {
    p.speed = Math.min(p.speed + SPEED_STEP, MAX_SPEED);
    text = '移速 +1';
  }
  toast(text, tx * TILE + TILE / 2, ty * TILE);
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

function checkExit() {
  if (!allEnemiesDead()) return;
  const ex = Level.exit();
  if (!ex.revealed) return;
  for (const p of alivePlayers()) {
    const ptx = Math.floor((p.x + TILE / 2) / TILE);
    const pty = Math.floor((p.y + TILE / 2) / TILE);
    if (ptx !== ex.tx || pty !== ex.ty) continue;

    const bonus = Math.floor(Math.max(0, game.timeLeft) * 2) + 500;
    game.clearBonus = bonus;
    game.score += bonus;
    for (const q of players) {
      if (q.lives < MAX_LIVES) q.lives++;
      // 出局玩家过关后给 1 命并带回
      if (!q.alive && q.lives > 0) {
        // 下一关 loadLevel 会重建；此处先标记有命
      }
    }
    game.state = 'clear';
    game.clearT = 0;
    Sfx.clear();
    Bgm.stop();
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
  toast('时间到！', MAP_W / 2, MAP_H / 2 - 20);
  Sfx.alert();
}

/* ---------------- 主更新 ---------------- */
function update(dt) {
  for (const p of players) {
    if (p.alive) {
      const wasMoving = p.moving;
      const wasX = p.x, wasY = p.y;
      movePlayer(p, dt);
      if (p.invuln > 0) p.invuln -= dt;
      /* 脚步声：移动状态变化或每 0.28s 一步 */
      p._stepT = (p._stepT || 0) + dt;
      if (p.moving && Math.hypot(p.x - wasX, p.y - wasY) > 0.5 && p._stepT > 0.28) {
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
    if (game.timeLeft <= 0) triggerFrenzy();
  }
  if (game.freezeT > 0) game.freezeT -= dt;

  // 临近结束切紧急 BGM
  if (!game.frenzy && game.timeLeft <= 30) Bgm.play('urgent');
  else if (!game.frenzy) Bgm.play('play');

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

  checkPickup();
  checkExit();

  for (const t of toasts) t.t -= dt;
  toasts = toasts.filter(t => t.t > 0);
  game.shake = Math.max(0, game.shake - dt * 2.5);
}

function updateClear(dt) {
  game.clearT += dt;
  if (game.clearT > 2.4) {
    game.levelNo++;
    // 过关：出局玩家若已有补命，新关重生
    for (const p of players) {
      if (!p.alive && p.lives > 0) p.alive = true;
    }
    loadLevel(false, true);
    game.state = 'playing';
    Bgm.play('play');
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
    const img = Sprites.get('pw-' + d.type);
    if (img) {
      ctx.drawImage(img, px, py, TILE, TILE);
      ctx.restore();
      continue;
    }
    /* 无 Image 支持时的 Canvas 回退 */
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
    } else if (d.type === 'W') {
      ctx.fillStyle = '#5a7a9a';
      roundRect(cx - 10, cy - 4, 20, 12, 3); ctx.fill();
      ctx.fillStyle = '#c5d4e8';
      roundRect(cx - 8, cy - 2, 7, 8, 2); ctx.fill();
      roundRect(cx + 1, cy - 2, 7, 8, 2); ctx.fill();
    } else if (d.type === 'P') {
      ctx.fillStyle = '#2b2b33';
      ctx.beginPath(); ctx.arc(cx, cy + 1, 8, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#7ee0ff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx, cy + 1, 11, 0, Math.PI * 2); ctx.stroke();
    } else if (d.type === 'V') {
      ctx.fillStyle = '#e8e8f0';
      roundRect(cx - 9, cy - 8, 18, 16, 4); ctx.fill();
      ctx.fillStyle = '#ff6b6b';
      ctx.fillRect(cx - 6, cy - 2, 12, 3);
      ctx.fillStyle = '#2f6bff';
      ctx.beginPath(); ctx.arc(cx, cy + 4, 3, 0, Math.PI * 2); ctx.fill();
    } else if (d.type === 'C') {
      ctx.fillStyle = '#ffe873';
      ctx.beginPath(); ctx.arc(cx, cy, 10, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#a85f12'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx, cy, 10, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx, cy - 6); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + 5, cy + 2); ctx.stroke();
    } else if (d.type === 'L') {
      ctx.fillStyle = '#ff5a7a';
      ctx.beginPath();
      ctx.moveTo(cx, cy + 8);
      ctx.bezierCurveTo(cx + 12, cy - 2, cx + 6, cy - 10, cx, cy - 4);
      ctx.bezierCurveTo(cx - 6, cy - 10, cx - 12, cy - 2, cx, cy + 8);
      ctx.fill();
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
    const img = Sprites.get(b.remote ? 'bomb-r' : 'bomb');
    if (img) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(pulse, pulse);
      if (b.remote) {
        const blink = 0.4 + 0.6 * Math.abs(Math.sin(game.time * 8));
        ctx.globalAlpha = blink;
        ctx.fillStyle = '#ffe873';
        ctx.beginPath(); ctx.arc(7, -17, 3, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
      } else {
        const sp = 0.6 + 0.4 * Math.abs(Math.sin(game.time * 20));
        ctx.fillStyle = '#ffb02e';
        ctx.beginPath(); ctx.arc(9, -17, 3.6 * sp, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffe873';
        ctx.beginPath(); ctx.arc(9, -17, 1.8 * sp, 0, Math.PI * 2); ctx.fill();
      }
      ctx.drawImage(img, -TILE / 2, -TILE / 2, TILE, TILE);
      ctx.restore();
      continue;
    }
    /* 无 Image 支持时的 Canvas 回退 */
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

function drawPlayerBody(p, alpha) {
  const frame = p.moving ? (Math.floor(game.time * 9) % 2) : 0;
  const hat = p.remote ? 'r' : '';
  const name = `player-${p.id}${hat}-${p.dir}-${frame}`;
  const img = Sprites.get(name);
  ctx.save();
  ctx.globalAlpha = alpha * (p.wallPass ? 0.75 : 1);

  if (img) {
    ctx.drawImage(img, p.x, p.y, TILE, TILE);
  } else {
    /* 无 Image 支持时的 Canvas 回退 */
    const step = p.moving ? Math.sin(game.time * 16) * 3 : 0;
    const bob = p.moving ? Math.sin(game.time * 16) * 1.5 : 0;
    const hatColor = p.remote ? (PLAYER_HAT_REMOTE[p.id] || PLAYER_HAT_REMOTE[0])
      : (PLAYER_HAT[p.id] || PLAYER_HAT[0]);
    ctx.translate(p.x + TILE / 2, p.y + TILE / 2 + bob * 0.4);
    if (p.flamePass) {
      ctx.strokeStyle = 'rgba(255,120,80,0.55)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 2, 16, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(0, 15, 11, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3a3f52';
    ctx.beginPath(); ctx.ellipse(-5, 13 + step * 0.5, 4, 3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(5, 13 - step * 0.5, 4, 3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f7f8fc';
    ctx.beginPath(); ctx.arc(0, 3, 12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = hatColor;
    ctx.beginPath(); ctx.arc(0, 1, 12.5, Math.PI, Math.PI * 2); ctx.fill();
    ctx.fillRect(-12.5, -1.5, 25, 3.5);
    if (p.dir === 3) {
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-5, -8); ctx.lineTo(5, -1); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(5, -8); ctx.lineTo(-5, -1); ctx.stroke();
    } else {
      const offX = p.dir === 0 ? 2 : p.dir === 2 ? -2 : 0;
      const offY = p.dir === 1 ? 2.5 : 0;
      ctx.fillStyle = '#20242e';
      ctx.beginPath(); ctx.arc(-4 + offX, 6 + offY, 2.4, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(4 + offX, 6 + offY, 2.4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(-3.3 + offX, 5.2 + offY, 0.9, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(4.7 + offX, 5.2 + offY, 0.9, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    return;
  }

  /* 精灵叠加层：防火光环 / 无敌帽徽 */
  if (p.flamePass) {
    ctx.strokeStyle = 'rgba(255,120,80,0.55)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(p.x + TILE / 2, p.y + TILE / 2 + 2, 16, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (p.invuln > 0) {
    ctx.fillStyle = '#7ee0ff';
    ctx.beginPath();
    ctx.arc(p.x + TILE / 2, p.y + 4, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawPlayer(p) {
  if (!p.alive) {
    if (p.deathT >= 1.2) return;
    const t = Math.min(p.deathT / 1.2, 1);
    const cx = p.x + TILE / 2, cy = p.y + TILE / 2;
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

  const alpha = (p.invuln > 0 && Math.floor(game.time * 12) % 2 === 0) ? 0.35 : 1;
  drawPlayerBody(p, alpha);
}

function drawEnemies() {
  for (const e of enemies) {
    if (!e.alive && e.dieT >= 0.4) continue;
    let scale = 1, alpha = 1;
    if (!e.alive) {
      scale = 1 - (e.dieT / 0.4) * 0.6;
      alpha = 1 - e.dieT / 0.4;
    }
    const frame = (Math.floor(e.t * 7) % 2);
    const def = ENEMY[e.kind] || ENEMY.ballom;
    const cx = e.x + TILE / 2, cy = e.y + TILE / 2;
    const img = Sprites.get(`enemy-${e.kind}-${frame}`);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.globalAlpha = alpha * (e.through ? 0.88 : 1);

    if (img) {
      /* 精灵主体 */
      ctx.drawImage(img, -TILE / 2, -TILE / 2, TILE, TILE);
      /* 瞳孔动态追踪玩家（ballom/onil/minvo） */
      const ey = Sprites.eyes(e.kind, frame);
      if (ey && alivePlayers().length) {
        const target = nearestAlivePlayer(e);
        const dx = target ? Math.sign(Math.floor((target.x + TILE / 2) / TILE) - e.tx) * 1.4 : 0;
        const dy = target ? Math.sign(Math.floor((target.y + TILE / 2) / TILE) - e.ty) * 0.9 : 0;
        ctx.fillStyle = '#20242e';
        ctx.beginPath(); ctx.arc(ey.lx + dx, ey.dy + dy, ey.r, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(ey.rx + dx, ey.dy + dy, ey.r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
      continue;
    }

    /* 无 Image 支持时的 Canvas 回退 */
    const body = def.color;
    const wob = Math.sin(e.t * 12) * 2;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(0, 14, 10, 3.5, 0, 0, Math.PI * 2); ctx.fill();

    if (e.through) {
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
    const target = nearestAlivePlayer(e);
    const ptx = target ? Math.floor((target.x + TILE / 2) / TILE) : e.tx;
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

function drawFreezeOverlay() {
  if (game.freezeT <= 0 || game.state !== 'playing') return;
  ctx.save();
  const a = 0.12 + 0.06 * Math.sin(game.time * 8);
  ctx.fillStyle = 'rgba(140,200,255,' + a + ')';
  ctx.fillRect(0, 0, MAP_W, MAP_H);
  ctx.fillStyle = 'rgba(200,230,255,0.85)';
  ctx.font = 'bold 14px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('冻结 ' + Math.ceil(game.freezeT) + 's', MAP_W / 2, 22);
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
  for (const p of players) drawPlayer(p);
  drawFlames();
  drawToasts();
  drawFreezeOverlay();
  drawBanner();
  ctx.restore();
}

/* ---------------- HUD ---------------- */
let hudCache = '';
function updateHud() {
  const tLeft = Math.max(0, Math.ceil(game.timeLeft));
  const p1 = players[0];
  const p2 = players[1];
  const spec = p => {
    if (!p) return '';
    const bits = [];
    if (p.remote) bits.push('R');
    if (p.wallPass) bits.push('W');
    if (p.bombPass) bits.push('P');
    if (p.flamePass) bits.push('V');
    return bits.join('') || '—';
  };
  const s = [
    game.score, game.levelNo, tLeft, game.mode, Math.ceil(game.freezeT),
    Bgm.getMuted() ? 1 : 0,
    p1 ? [p1.lives, p1.maxBombs, p1.range, spec(p1)].join(',') : '',
    p2 ? [p2.lives, p2.maxBombs, p2.range, spec(p2)].join(',') : '',
  ].join('|');
  if (s === hudCache) return;
  hudCache = s;

  $('score').textContent = game.score;
  $('level').textContent = game.levelNo;
  const timeEl = $('time');
  if (timeEl) {
    timeEl.textContent = tLeft;
    timeEl.style.color = tLeft <= 30 || game.frenzy ? '#ff6b6b' : '';
  }
  const muteEl = $('mute');
  if (muteEl) muteEl.textContent = Bgm.getMuted() ? '关' : '开';

  const fillPlayerHud = (prefix, p) => {
    const livesEl = $(prefix + '-lives');
    const bombsEl = $(prefix + '-bombs');
    const rangeEl = $(prefix + '-range');
    const remoteEl = $(prefix + '-remote');
    if (!livesEl) return;
    if (!p) {
      livesEl.textContent = '';
      if (bombsEl) bombsEl.textContent = '';
      if (rangeEl) rangeEl.textContent = '';
      if (remoteEl) remoteEl.textContent = '—';
      return;
    }
    livesEl.textContent = '❤'.repeat(Math.max(0, p.lives)) || '—';
    if (bombsEl) bombsEl.textContent = p.maxBombs;
    if (rangeEl) rangeEl.textContent = p.range;
    if (remoteEl) remoteEl.textContent = spec(p);
  };

  fillPlayerHud('p1', p1);
  fillPlayerHud('p2', p2);

  const p2block = $('hud-p2');
  if (p2block) p2block.style.display = game.mode === '2p' ? '' : 'none';
}

/* ---------------- 遮罩 ---------------- */
function showOverlay(kind) {
  overlay.classList.remove('hidden');
  const dual = ovBtn2;
  if (kind === 'title') {
    ovTitle.textContent = '💣 炸弹人';
    ovText.innerHTML =
      'P1：方向键移动 · 空格/J 放炸弹 · K 引爆<br>' +
      'P2：WASD 移动 · F 放炸弹 · G 引爆<br>' +
      '道具：B炸弹 F火力 S移速 R遥控 W穿墙 P穿弹 V防火 C时钟 L生命<br>' +
      '消灭全部敌人后踩<strong>出口门</strong>过关 · <strong>M</strong> 静音';
    ovBtn.textContent = '单人游戏';
    if (dual) {
      dual.style.display = '';
      dual.textContent = '双人合作';
    }
    Bgm.play('title');
  } else if (kind === 'over') {
    ovTitle.textContent = '游戏结束';
    ovText.innerHTML = '最终得分 <b>' + game.score + '</b><br>到达关卡 ' + game.levelNo;
    ovBtn.textContent = '再来一局';
    if (dual) {
      dual.style.display = '';
      dual.textContent = '双人再来';
    }
    Bgm.play('title');
  } else if (kind === 'paused') {
    ovTitle.textContent = '已暂停';
    ovText.innerHTML = '按 P 或点击按钮继续 · M 静音';
    ovBtn.textContent = '继续';
    if (dual) dual.style.display = 'none';
  }
}
function hideOverlay() { overlay.classList.add('hidden'); }

function startGame(mode) {
  Sfx.start();
  game.mode = mode === '2p' ? '2p' : '1p';
  game.score = 0;
  game.levelNo = 1;
  loadLevel(true);
  hideOverlay();
  game.state = 'playing';
  Bgm.play('play');
  hudCache = '';
  updateHud();
}

function togglePause() {
  if (game.state === 'playing') {
    game.state = 'paused';
    showOverlay('paused');
  } else if (game.state === 'paused') {
    game.state = 'playing';
    hideOverlay();
    Bgm.play(game.timeLeft <= 30 && !game.frenzy ? 'urgent' : 'play');
  }
}

ovBtn.addEventListener('click', () => {
  Sfx.unlock();
  if (game.state === 'paused') togglePause();
  else startGame('1p');
});
if (ovBtn2) {
  ovBtn2.addEventListener('click', () => {
    Sfx.unlock();
    if (game.state === 'paused') return;
    startGame('2p');
  });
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

window.addEventListener('keydown', e => {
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
  }

  if (k === 'enter' && (game.state === 'title' || game.state === 'over')) startGame(game.mode || '1p');
  if (k === ' ' && game.state === 'title') startGame('1p');
  if (k === '2' && (game.state === 'title' || game.state === 'over')) startGame('2p');
  if (k === '1' && (game.state === 'title' || game.state === 'over')) startGame('1p');
});
window.addEventListener('keyup', e => {
  const k = e.key.toLowerCase();
  keys[k] = false;
  if ((k === ' ' || k === 'j') && players[0]) players[0].bombKeyLatch = false;
  if (k === 'f' && players[1]) players[1].bombKeyLatch = false;
});
window.addEventListener('blur', () => {
  keys = {};
  for (const p of players) p.bombKeyLatch = false;
  if (game.state === 'playing') togglePause();
});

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
document.getElementById('t-bomb').addEventListener('pointerdown', e => {
  e.preventDefault();
  Sfx.unlock();
  if (game.state === 'playing' && players[0]) tryBombAction(players[0]);
});
const tDet = document.getElementById('t-detonate');
if (tDet) {
  tDet.addEventListener('pointerdown', e => {
    e.preventDefault();
    Sfx.unlock();
    if (game.state === 'playing' && players[0]) detonateRemote(players[0]);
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
  else if (game.state === 'clear') updateClear(dt);
  // 死亡动画在 playing 内的 updatePlayerDeaths 处理；over/title/paused 只渲染

  Bgm.tick(dt);
  render();
  updateHud();
}

/* ---------------- 启动 ---------------- */
loadLevel(true);
game.state = 'title';
showOverlay('title');
requestAnimationFrame(loop);
