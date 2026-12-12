'use strict';
/* 无头冒烟测试：模拟浏览器环境，加载游戏脚本并跑若干帧 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function makeCtxStub() {
  const noop = () => {};
  return new Proxy({}, {
    get(t, p) {
      if (p === 'canvas') return {};
      return typeof p === 'string' ? (t[p] !== undefined ? t[p] : noop) : noop;
    },
    set(t, p, v) { t[p] = v; return true; },
  });
}

const elements = {};
function el(id) {
  if (!elements[id]) {
    const noop = () => {};
    elements[id] = {
      id,
      textContent: '',
      innerHTML: '',
      width: 0, height: 0,
      style: {},
      classList: { add: noop, remove: noop, contains: () => false },
      addEventListener: noop,
      dataset: {},
      getContext: () => makeCtxStub(),
    };
  }
  return elements[id];
}

let rafCb = null;
const sandbox = {
  console,
  Math,
  performance: { now: () => Date.now() },
  requestAnimationFrame: cb => { rafCb = cb; return 1; },
  addEventListener: () => {},
  removeEventListener: () => {},
  window: {},
  document: {
    getElementById: el,
    querySelectorAll: () => [],
  },
  AudioContext: undefined,
  webkitAudioContext: undefined,
  devicePixelRatio: 1,
};
sandbox.window = sandbox;
vm.createContext(sandbox);

for (const f of ['config.js', 'sprites.js', 'audio.js', 'level.js', 'game.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'js', f), 'utf8'), sandbox, { filename: f });
}

let t = 0;
sandbox.performance.now = () => t;
function frames(n, stepMs = 16) {
  for (let i = 0; i < n; i++) {
    t += stepMs;
    const cb = rafCb; rafCb = null;
    cb(t);
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error('ASSERT FAIL: ' + msg);
}

frames(5);

vm.runInContext(`
  __test = { get game(){return game}, keys, startGame, placeBomb, update, render, loadLevel,
    tryBombAction, detonateRemote, killPlayer, get players(){return players},
    get enemies(){return enemies}, get bombs(){return bombs}, get flames(){return flames} };
`, sandbox);

const T = sandbox.__test;
T.startGame('1p');
console.log('state after start:', T.game.state);
assert(T.game.state === 'playing', 'should start playing');
assert(T.game.mode === '1p', '1p mode');
assert(T.players.length === 1, 'one player in 1p');
assert(T.players[0].range === 1, 'FC-like base range=1');

// 模拟移动
T.keys['arrowright'] = true;
frames(30);
const x1 = T.players[0].x;
T.keys['arrowright'] = false;
frames(30);
console.log('player moved:', Math.round(x1), x1 > 40 ? 'OK' : 'FAIL');
assert(x1 > 40, 'player should move');

// 放炸弹爆炸
vm.runInContext(`
  for (let y = 1; y < 3; y++) for (let x = 1; x < 5; x++) if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
  players[0].x = TILE; players[0].y = TILE;
  placeBomb(players[0]);
`, sandbox);
frames(200);
console.log('after bomb: state=', T.game.state, 'score=', T.game.score);

// 敌人接触应致死（局部死亡，世界仍 playing）
T.startGame('1p');
frames(5);
vm.runInContext(`
  for (let y = 1; y < 4; y++) for (let x = 1; x < 5; x++) if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
  players[0].invuln = 0;
  players[0].x = TILE; players[0].y = TILE;
  enemies.length = 0;
  enemies.push(makeEnemy(1, 1, 'ballom', 1));
`, sandbox);
frames(3);
console.log('enemy touch kill:', !T.players[0].alive, T.players[0].lives, !T.players[0].alive ? 'OK' : 'FAIL');
assert(!T.players[0].alive, 'enemy should kill player on contact');
assert(T.game.state === 'playing', 'world keeps playing after one death');

// 跑一段时间
T.startGame('1p');
frames(600);
console.log('after ~10s: state=', T.game.state, 'lives=', T.players[0].lives, 'timeLeft=', Math.ceil(T.game.timeLeft));

// 强制通关：清敌 + 踩门
T.startGame('1p');
frames(5);
vm.runInContext(`
  enemies.forEach(e => { e.alive = false; e.dieT = 0.4; });
  Level.setExit(2, 1, true);
  if (Level.cell(2, 1) === 2) Level.removeBrick(2, 1);
  players[0].x = 2 * TILE; players[0].y = 1 * TILE;
`, sandbox);
frames(10);
console.log('exit clear: state=', T.game.state, 'level=', T.game.levelNo,
  T.game.state === 'clear' ? 'OK' : 'FAIL');
assert(T.game.state === 'clear', 'standing on exit after clear should finish level');
frames(200);
console.log('next level: levelNo=', T.game.levelNo, 'state=', T.game.state);
assert(T.game.levelNo === 2, 'should advance to level 2');

// 死亡局部重生：地图不应重建（砖布局特征保留）
T.startGame('1p');
frames(5);
vm.runInContext(`
  // 在空地上钉一标记砖，死后应仍在
  if (Level.cell(3, 3) === 1) { /* hard pillar skip */ }
  else Level.setBrick(3, 3);
  Level.setBrick(5, 3);
`, sandbox);
const markerBefore = vm.runInContext('Level.cell(5,3) === 2', sandbox);
vm.runInContext(`players[0].invuln = 0; killPlayer(players[0]);`, sandbox);
frames(120);
const afterDeath = vm.runInContext(`
  ({
    alive: players[0].alive,
    lives: players[0].lives,
    marker: Level.cell(5,3) === 2,
  })
`, sandbox);
console.log('local respawn:', afterDeath, (afterDeath.alive && afterDeath.marker) ? 'OK' : 'FAIL');
assert(markerBefore, 'marker brick placed');
assert(afterDeath.alive, 'should respawn with lives left');
assert(afterDeath.marker, 'map should not rebuild on death');

// 双灭 Game Over
T.startGame('1p');
frames(5);
vm.runInContext(`players[0].lives = 0; players[0].invuln = 0; killPlayer(players[0]);`, sandbox);
frames(120);
console.log('game over: state=', T.game.state);
assert(T.game.state === 'over', 'game over');

T.startGame('1p');
frames(10);
console.log('restart ok:', T.game.state === 'playing' ? 'OK' : 'FAIL');

/* ===== 回归：放炸弹后可以离开，返回被挡，不死 ===== */
T.startGame('1p');
frames(10);
vm.runInContext(`
  for (let y = 1; y < 3; y++) for (let x = 1; x < 5; x++) if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
  players[0].x = TILE; players[0].y = TILE;
  placeBomb(players[0]);
`, sandbox);
T.keys['arrowright'] = true;
frames(60);
T.keys['arrowright'] = false;
const ex = T.players[0].x;
console.log('escape own bomb: x=', Math.round(ex), ex > 100 ? 'OK' : 'FAIL');
assert(ex > 100, 'escape bomb');

T.keys['arrowleft'] = true;
frames(50);
T.keys['arrowleft'] = false;
const bx = T.players[0].x;
console.log('re-entry blocked: x=', Math.round(bx), (bx < 76 && bx > 60) ? 'OK' : 'FAIL');
assert(bx < 76 && bx > 60, 're-entry blocked by bomb');

T.keys['arrowright'] = true;
frames(25);
T.keys['arrowright'] = false;
vm.runInContext('bombs.forEach(b => b.fuse = 0.05)', sandbox);
frames(20);
console.log('survive own boom:', T.game.state, 'lives=', T.players[0].lives,
  (T.game.state === 'playing' && T.players[0].lives === 3 && T.players[0].alive) ? 'OK' : 'FAIL');
assert(T.game.state === 'playing' && T.players[0].lives === 3 && T.players[0].alive, 'survive own boom');

/* ===== 回归：贴石柱转角 ===== */
T.startGame('1p');
frames(10);
vm.runInContext(`
  for (let y = 1; y < 4; y++) for (let x = 1; x < 5; x++) if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
  Level.setBrick(2, 1);
  players[0].x = TILE; players[0].y = TILE;
`, sandbox);
T.keys['arrowdown'] = true;
frames(1);
T.keys['arrowright'] = true;
frames(100);
T.keys['arrowdown'] = false;
T.keys['arrowright'] = false;
const cpx = T.players[0].x;
const cpy = T.players[0].y;
console.log('corner turn: x=', Math.round(cpx), 'y=', Math.round(cpy),
  (cpx > 100 && cpy > 110) ? 'OK' : 'FAIL');
assert(cpx > 100 && cpy > 110, 'corner turn');

/* ===== 回归：微偏滑入通道 ===== */
T.startGame('1p');
frames(10);
vm.runInContext(`
  for (let y = 1; y < 5; y++) for (let x = 1; x < 6; x++)
    if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
  players[0].x = 3 * TILE;
  players[0].y = 1 * TILE + 8;
`, sandbox);
T.keys['arrowdown'] = true;
frames(80);
T.keys['arrowdown'] = false;
const sx = T.players[0].x;
const sy = T.players[0].y;
console.log('slide into corridor: x=', Math.round(sx), 'y=', Math.round(sy),
  (sy > 70 && Math.abs(sx - 120) < 8) ? 'OK' : 'FAIL');
assert(sy > 70 && Math.abs(sx - 120) < 8, 'slide into corridor');

/* ===== 普通怪不能穿砖；幽灵可以 ===== */
T.startGame('1p');
frames(5);
const pass = vm.runInContext(`
  (() => {
    for (let y = 1; y < 5; y++) for (let x = 1; x < 6; x++)
      if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
    Level.setBrick(2, 1);
    const a = makeEnemy(1, 1, 'ballom', 1);
    const g = makeEnemy(1, 1, 'ovapi', 6);
    return { solid: !enemyPassable(a, 0), ghost: enemyPassable(g, 0) };
  })()
`, sandbox);
console.log('brick block normal / ghost pass:', pass, (pass.solid && pass.ghost) ? 'OK' : 'FAIL');
assert(pass.solid && pass.ghost, 'brick pass rules');

/* ===== 遥控炸弹 ===== */
T.startGame('1p');
frames(5);
vm.runInContext(`
  for (let y = 1; y < 3; y++) for (let x = 1; x < 5; x++) if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
  players[0].x = TILE; players[0].y = TILE;
  players[0].remote = true;
  placeBomb(players[0]);
`, sandbox);
const remoteBomb = vm.runInContext('bombs[0] && bombs[0].remote && bombs[0].fuse > 100 && bombs[0].ownerId === 0', sandbox);
assert(remoteBomb, 'remote bomb pending');
vm.runInContext('detonateRemote(players[0])', sandbox);
frames(5);
const exploded = vm.runInContext('bombs.length === 0 && flames.length > 0', sandbox);
console.log('remote detonate:', exploded ? 'OK' : 'FAIL');
assert(exploded, 'remote detonate');

/* ===== 时间耗尽刷 Pontan ===== */
T.startGame('1p');
frames(5);
vm.runInContext('game.timeLeft = 0.05', sandbox);
frames(20);
const frenzy = vm.runInContext('game.frenzy && enemies.some(e => e.alive && e.kind === "pontan")', sandbox);
console.log('time frenzy pontan:', frenzy ? 'OK' : 'FAIL');
assert(frenzy, 'pontan frenzy');

/* ===== 双人：开局人数、分键、友伤、任一踩门 ===== */
T.startGame('2p');
frames(5);
assert(T.game.mode === '2p', '2p mode');
assert(T.players.length === 2, 'two players');
assert(T.players[0].alive && T.players[1].alive, 'both alive');
assert(T.players[1].x > T.players[0].x, 'P2 spawns on the right');

// P2 WASD 移动
const p2x0 = T.players[1].x;
T.keys['a'] = true;
frames(30);
T.keys['a'] = false;
console.log('P2 moved left:', Math.round(T.players[1].x), T.players[1].x < p2x0 ? 'OK' : 'FAIL');
assert(T.players[1].x < p2x0, 'P2 WASD move');

// P2 放弹
vm.runInContext(`
  for (let y = 1; y < 3; y++) for (let x = COLS - 5; x < COLS - 1; x++)
    if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
  players[1].x = (COLS - 2) * TILE; players[1].y = TILE;
  placeBomb(players[1]);
`, sandbox);
assert(T.bombs.length === 1 && T.bombs[0].ownerId === 1, 'P2 bomb owner');

// 友伤：P1 被火焰炸到
T.startGame('2p');
frames(5);
vm.runInContext(`
  for (let y = 1; y < 4; y++) for (let x = 1; x < 6; x++)
    if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
  players[0].x = TILE; players[0].y = TILE; players[0].invuln = 0;
  players[1].x = 3 * TILE; players[1].y = TILE; players[1].invuln = 999;
  bombs.length = 0; flames.length = 0;
  flames.push({ tx: 1, ty: 1, t: 1 });
  flameDamage();
`, sandbox);
console.log('friendly fire:', !T.players[0].alive && T.players[1].alive ? 'OK' : 'FAIL');
assert(!T.players[0].alive && T.players[1].alive, 'friendly fire kills P1 only');

// 双人任一踩门过关
T.startGame('2p');
frames(5);
vm.runInContext(`
  enemies.forEach(e => { e.alive = false; e.dieT = 0.4; });
  Level.setExit(COLS - 3, 1, true);
  if (Level.cell(COLS - 3, 1) === 2) Level.removeBrick(COLS - 3, 1);
  players[1].x = (COLS - 3) * TILE; players[1].y = TILE;
`, sandbox);
frames(10);
console.log('P2 exit clear:', T.game.state === 'clear' ? 'OK' : 'FAIL');
assert(T.game.state === 'clear', 'either player can clear exit');

// 双人都无命 → Game Over
T.startGame('2p');
frames(5);
vm.runInContext(`
  players[0].lives = 0; players[0].invuln = 0; killPlayer(players[0]);
  players[1].lives = 0; players[1].invuln = 0; killPlayer(players[1]);
`, sandbox);
frames(120);
console.log('2p game over:', T.game.state);
assert(T.game.state === 'over', 'both out => game over');

/* ===== 新道具：穿墙 / 穿弹 / 防火 / 时钟 / 生命 ===== */
T.startGame('1p');
frames(5);
const wallOk = vm.runInContext(`
  (() => {
    for (let y = 1; y < 4; y++) for (let x = 1; x < 5; x++)
      if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
    Level.setBrick(2, 1);
    players[0].x = TILE; players[0].y = TILE;
    players[0].wallPass = true;
    return !blocked(2 * TILE, TILE, tilesOf(players[0].x, players[0].y), players[0]);
  })()
`, sandbox);
console.log('wall pass:', wallOk ? 'OK' : 'FAIL');
assert(wallOk, 'wall pass through brick');

const bombPassOk = vm.runInContext(`
  (() => {
    for (let y = 1; y < 3; y++) for (let x = 1; x < 5; x++)
      if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
    players[0].wallPass = false;
    players[0].bombPass = true;
    players[0].x = TILE; players[0].y = TILE;
    bombs.length = 0;
    bombs.push({ tx: 2, ty: 1, fuse: 9, range: 1, remote: false, ownerId: 0 });
    return !blocked(2 * TILE, TILE, tilesOf(players[0].x, players[0].y), players[0]);
  })()
`, sandbox);
console.log('bomb pass:', bombPassOk ? 'OK' : 'FAIL');
assert(bombPassOk, 'bomb pass through bomb');

vm.runInContext(`
  players[0].x = TILE; players[0].y = TILE;
  players[0].invuln = 0; players[0].flamePass = true; players[0].alive = true;
  flames.length = 0;
  flames.push({ tx: 1, ty: 1, t: 1 });
  flameDamage();
`, sandbox);
console.log('flame pass:', T.players[0].alive ? 'OK' : 'FAIL');
assert(T.players[0].alive, 'flame pass survives fire');

vm.runInContext(`
  applyPowerup(players[0], 'C', 1, 1);
`, sandbox);
const clockOk = vm.runInContext('game.freezeT >= CLOCK_TIME - 0.01', sandbox);
assert(clockOk, 'clock freezes enemies');
// 冻结时敌人不应移动
vm.runInContext(`
  enemies.length = 0;
  const e = makeEnemy(3, 1, 'ballom', 1);
  e.x = 3 * TILE; e.y = TILE; e.tx = 3; e.ty = 1; e.next = { tx: 4, ty: 1 }; e.dir = 0;
  enemies.push(e);
  const bx = e.x;
  update(0.2);
  __freezeMoved = Math.abs(enemies[0].x - bx) > 0.01;
`, sandbox);
console.log('clock freeze:', !sandbox.__freezeMoved ? 'OK' : 'FAIL');
assert(!sandbox.__freezeMoved, 'enemies frozen by clock');

const lifeOk = vm.runInContext(`
  const before = players[0].lives;
  applyPowerup(players[0], 'L', 1, 1);
  players[0].lives === Math.min(MAX_LIVES, before + 1);
`, sandbox);
assert(lifeOk, 'life +1');

/* ===== BGM 主题切换 / 静音 ===== */
vm.runInContext(`Bgm.play('play');`, sandbox);
assert(vm.runInContext(`Bgm.theme === 'play'`, sandbox), 'bgm play theme');
vm.runInContext(`Bgm.toggleMute();`, sandbox);
assert(vm.runInContext(`Bgm.getMuted() && Sfx.getMuted()`, sandbox), 'mute toggles bgm+sfx');
vm.runInContext(`Bgm.toggleMute();`, sandbox);
assert(vm.runInContext(`!Bgm.getMuted()`, sandbox), 'unmute');
vm.runInContext(`Bgm.play('title');`, sandbox);
assert(vm.runInContext(`Bgm.theme === 'title'`, sandbox), 'bgm title theme');

console.log('SMOKE TEST PASSED');
