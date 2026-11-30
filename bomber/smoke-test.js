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
    function noop() {}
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

for (const f of ['config.js', 'audio.js', 'level.js', 'game.js']) {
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
    tryBombAction, detonateRemote, killPlayer };
`, sandbox);

const T = sandbox.__test;
T.startGame();
console.log('state after start:', T.game.state);
assert(T.game.state === 'playing', 'should start playing');
assert(vm.runInContext('player.range', sandbox) === 1, 'FC-like base range=1');

// 模拟移动
T.keys['arrowright'] = true;
frames(30);
const x1 = vm.runInContext('player.x', sandbox);
T.keys['arrowright'] = false;
frames(30);
console.log('player moved:', Math.round(x1), x1 > 40 ? 'OK' : 'FAIL');
assert(x1 > 40, 'player should move');

// 放炸弹爆炸
vm.runInContext(`
  for (let y = 1; y < 3; y++) for (let x = 1; x < 5; x++) if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
  player.x = TILE; player.y = TILE;
  placeBomb();
`, sandbox);
frames(200);
console.log('after bomb: state=', T.game.state, 'score=', T.game.score);

// 敌人接触应致死
T.startGame();
frames(5);
vm.runInContext(`
  for (let y = 1; y < 4; y++) for (let x = 1; x < 5; x++) if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
  player.invuln = 0;
  player.x = TILE; player.y = TILE;
  enemies.length = 0;
  enemies.push(makeEnemy(1, 1, 'ballom', 1));
`, sandbox);
frames(3);
console.log('enemy touch kill:', T.game.state, T.game.state === 'dead' ? 'OK' : 'FAIL');
assert(T.game.state === 'dead', 'enemy should kill player on contact');

// 跑一段时间
T.startGame();
frames(600);
console.log('after ~10s: state=', T.game.state, 'lives=', T.game.lives, 'timeLeft=', Math.ceil(T.game.timeLeft));

// 强制通关：清敌 + 踩门
T.startGame();
frames(5);
vm.runInContext(`
  enemies.forEach(e => { e.alive = false; e.dieT = 0.4; });
  Level.setExit(2, 1, true);
  if (Level.cell(2, 1) === 2) Level.removeBrick(2, 1);
  player.x = 2 * TILE; player.y = 1 * TILE;
`, sandbox);
frames(10);
console.log('exit clear: state=', T.game.state, 'level=', T.game.levelNo,
  T.game.state === 'clear' ? 'OK' : 'FAIL');
assert(T.game.state === 'clear', 'standing on exit after clear should finish level');
frames(200);
console.log('next level: levelNo=', T.game.levelNo, 'state=', T.game.state);
assert(T.game.levelNo === 2, 'should advance to level 2');

// 死亡 / 结束
vm.runInContext(`player.invuln = 0; killPlayer();`, sandbox);
frames(120);
console.log('death flow: lives=', T.game.lives, 'state=', T.game.state);

vm.runInContext(`game.lives = 0; killPlayer();`, sandbox);
frames(120);
console.log('game over: state=', T.game.state);
assert(T.game.state === 'over', 'game over');

T.startGame();
frames(10);
console.log('restart ok:', T.game.state === 'playing' ? 'OK' : 'FAIL');

/* ===== 回归：放炸弹后可以离开，返回被挡，不死 ===== */
T.startGame();
frames(10);
vm.runInContext(`
  for (let y = 1; y < 3; y++) for (let x = 1; x < 5; x++) if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
  player.x = TILE; player.y = TILE;
  placeBomb();
`, sandbox);
T.keys['arrowright'] = true;
frames(60);
T.keys['arrowright'] = false;
const ex = vm.runInContext('player.x', sandbox);
console.log('escape own bomb: x=', Math.round(ex), ex > 100 ? 'OK' : 'FAIL');
assert(ex > 100, 'escape bomb');

T.keys['arrowleft'] = true;
frames(50);
T.keys['arrowleft'] = false;
const bx = vm.runInContext('player.x', sandbox);
console.log('re-entry blocked: x=', Math.round(bx), (bx < 76 && bx > 60) ? 'OK' : 'FAIL');
assert(bx < 76 && bx > 60, 're-entry blocked by bomb');

T.keys['arrowright'] = true;
frames(25);
T.keys['arrowright'] = false;
vm.runInContext('bombs.forEach(b => b.fuse = 0.05)', sandbox);
frames(20);
console.log('survive own boom:', T.game.state, 'lives=', T.game.lives,
  (T.game.state === 'playing' && T.game.lives === 3) ? 'OK' : 'FAIL');
assert(T.game.state === 'playing' && T.game.lives === 3, 'survive own boom');

/* ===== 回归：贴石柱转角 ===== */
T.startGame();
frames(10);
vm.runInContext(`
  for (let y = 1; y < 4; y++) for (let x = 1; x < 5; x++) if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
  Level.setBrick(2, 1);
  player.x = TILE; player.y = TILE;
`, sandbox);
T.keys['arrowdown'] = true;
frames(1);
T.keys['arrowright'] = true;
frames(100);
T.keys['arrowdown'] = false;
T.keys['arrowright'] = false;
const cpx = vm.runInContext('player.x', sandbox);
const cpy = vm.runInContext('player.y', sandbox);
console.log('corner turn: x=', Math.round(cpx), 'y=', Math.round(cpy),
  (cpx > 100 && cpy > 110) ? 'OK' : 'FAIL');
assert(cpx > 100 && cpy > 110, 'corner turn');

/* ===== 回归：微偏滑入通道 ===== */
T.startGame();
frames(10);
vm.runInContext(`
  for (let y = 1; y < 5; y++) for (let x = 1; x < 6; x++)
    if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
  player.x = 3 * TILE;
  player.y = 1 * TILE + 8;
`, sandbox);
T.keys['arrowdown'] = true;
frames(80);
T.keys['arrowdown'] = false;
const sx = vm.runInContext('player.x', sandbox);
const sy = vm.runInContext('player.y', sandbox);
console.log('slide into corridor: x=', Math.round(sx), 'y=', Math.round(sy),
  (sy > 70 && Math.abs(sx - 120) < 8) ? 'OK' : 'FAIL');
assert(sy > 70 && Math.abs(sx - 120) < 8, 'slide into corridor');

/* ===== 普通怪不能穿砖；幽灵可以 ===== */
T.startGame();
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
T.startGame();
frames(5);
vm.runInContext(`
  for (let y = 1; y < 3; y++) for (let x = 1; x < 5; x++) if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
  player.x = TILE; player.y = TILE;
  player.remote = true;
  placeBomb();
`, sandbox);
const remoteBomb = vm.runInContext('bombs[0] && bombs[0].remote && bombs[0].fuse > 100', sandbox);
assert(remoteBomb, 'remote bomb pending');
vm.runInContext('detonateRemote()', sandbox);
frames(5);
const exploded = vm.runInContext('bombs.length === 0 && flames.length > 0', sandbox);
console.log('remote detonate:', exploded ? 'OK' : 'FAIL');
assert(exploded, 'remote detonate');

/* ===== 时间耗尽刷 Pontan ===== */
T.startGame();
frames(5);
vm.runInContext('game.timeLeft = 0.05', sandbox);
frames(20);
const frenzy = vm.runInContext('game.frenzy && enemies.some(e => e.alive && e.kind === "pontan")', sandbox);
console.log('time frenzy pontan:', frenzy ? 'OK' : 'FAIL');
assert(frenzy, 'pontan frenzy');

console.log('SMOKE TEST PASSED');
