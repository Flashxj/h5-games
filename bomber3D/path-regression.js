'use strict';

/* ================= 通道回归测试：爆炸后无隐形障碍 =================
   场景一：炸开水平通道 → 玩家往返横穿（用户报告的「没障碍却过不去」）
   场景二：遥控炸弹主人死亡必须引爆（否则永久堵路）
   场景三：垂直通道往返
   地形要点：石柱在双偶数 (x,y) —— 走廊必须选奇数坐标线，砖才能被炸开。
   运行: node path-regression.js */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

let pass = 0, fail = 0;
function check(name, cond) {
  if (cond) { pass++; }
  else { fail++; console.log('  ✗ ' + name); }
}

/* ---- 无头环境（与 smoke-test 同构） ---- */
const noop = () => {};
const elements = {};
function el(id) {
  if (!elements[id]) {
    elements[id] = {
      id, textContent: '', innerHTML: '', width: 0, height: 0, style: {}, dataset: {},
      children: [], classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
      addEventListener: noop, removeEventListener: noop, appendChild: noop,
      querySelectorAll: () => [],
      getContext: () => ({}), insertAdjacentHTML: noop,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 600, height: 520 }),
    };
  }
  return elements[id];
}

let rafCb = null;
let t = 0;
const listeners = {};
const sandbox = {
  console, Math,
  performance: { now: () => t },
  requestAnimationFrame: cb => { rafCb = cb; return 1; },
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: id => clearTimeout(id),
  addEventListener(type, cb) { (listeners[type] = listeners[type] || []).push(cb); },
  removeEventListener: () => {},
  navigator: {}, matchMedia: () => ({ matches: false }), devicePixelRatio: 1,
  AudioContext: undefined, webkitAudioContext: undefined,
  document: { getElementById: el, createElement: () => el('_' + Math.random()), querySelectorAll: () => [], body: { appendChild: noop } },
  localStorage: { getItem: () => null, setItem: noop },
};
sandbox.window = sandbox;
sandbox.Render = new Proxy({}, { get: () => noop });
sandbox.FX = new Proxy({}, {
  get(t, p) {
    if (p === 'shakeOffset') return () => ({ x: 0, y: 0 });
    if (p === 'getTexts') return () => [];
    return noop;
  },
});
vm.createContext(sandbox);

for (const f of ['config.js', 'audio.js', 'level.js', 'levelmap.js', 'gamepad.js', 'game.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'js', f), 'utf8'), sandbox, { filename: f });
}
vm.runInContext(`
  Game.init();
  __t = { game, keys, startGame, confirmShop, placeBomb, update,
    get players(){return players}, get bombs(){return bombs}, get flames(){return flames},
    get enemies(){return enemies} };
`, sandbox);
const T = sandbox.__t;
const run = code => vm.runInContext(code, sandbox);
function frames(n, stepMs = 16) {
  for (let i = 0; i < n; i++) {
    t += stepMs;
    const cb = rafCb; rafCb = null;
    if (cb) cb(t);
  }
}

/* ============ 场景一：水平走廊往返 ============ */
T.startGame('1p');
T.confirmShop();
frames(5);

/* 走廊选 y=3（奇数行，无石柱）。清上下邻行的干扰：
   y=2 行有石柱（x 偶数）+ 可能的砖 → 全清掉 y=2 的砖便于玩家在 y=3 自由行动。
   y=3 行本身铺满砖，然后从 (1,3) 开始逐格炸。 */
run(`
  for (let x = 1; x <= 12; x++) {
    for (const y of [2, 3]) {
      if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
    }
    if (x > 1) Level.setBrick(x, 3);   // 走廊铺砖（玩家站立的 x=1 留空地以便放弹）
  }
  players[0].x = 1; players[0].y = 3;
  players[0].invuln = 999;
`);
// 第一颗炸弹炸开 (2,3)（range=1 → 右侧一格砖）
run('placeBomb(players[0])');
frames(130);
check('首炸炸开 (2,3)', run('Level.cell(2, 3) === 0'));

/* 向右走到 (2,3)——用户报告「进不去」的那类格子 */
T.keys['arrowright'] = true;
frames(25);
T.keys['arrowright'] = false;
check('能走进刚炸开的格子', run('players[0].x >= 2.05'));
console.log('  进入炸开格后 x =', run('(+players[0].x).toFixed(2)'));

/* 连续炸穿：放弹→等爆→前进（range=1 每轮净推进约 2 格） */
for (let k = 0; k < 3; k++) {
  run('if (players[0].invuln < 900) players[0].invuln = 999; placeBomb(players[0]);');
  frames(135);
  T.keys['arrowright'] = true;
  frames(70);
  T.keys['arrowright'] = false;
}
const deepX = run('players[0].x');
check('连续爆破深入通道', deepX > 4.5);
console.log('  连续爆破后 x =', deepX.toFixed(2),
  ' 沿途格:', run('[3,4,5,6,7,8].map(x => Level.cell(x, 3)).join("")'));

/* 向左返程：走到底（贴左墙 x≈0.89）。判据：
   若某采样窗内完全静止且前方格是空地 → 存在「隐形墙」 */
frames(90);  // 余焰全灭
check('余焰全部熄灭', run('flames.length === 0'));

T.keys['arrowleft'] = true;
let minX = deepX;
let stuckBack = null;
for (let i = 0; i < 60; i++) {
  const before = run('players[0].x');
  frames(10);
  const after = run('players[0].x');
  if (after < minX - 0.001) minX = after;
  if (Math.abs(after - before) < 0.001) {
    // 已贴到边界极限（hitbox 左沿抵住 x=1 墙线，x≈0.875）不算卡死
    if (after > 0.95) {
      // hitbox 左沿 - 半步所在格是「下一步将进入的格」
      const frontTile = run('Level.cell(Math.floor(players[0].x + 0.125 - 0.06), 3)');
      if (frontTile === 0) { stuckBack = after; break; }  // 前方空地却被挡 = 隐形墙
    }
  }
}
T.keys['arrowleft'] = false;
check(stuckBack === null ? `返程畅通无隐形墙（回到 x=${minX.toFixed(2)}）` : `返程在 x=${stuckBack.toFixed(2)} 被隐形挡住`, stuckBack === null);
console.log('  返程最远回到 x =', minX.toFixed(2));

/* 再向右去程：继续边炸边走 4 轮（range=1 下每轮净进 1 格是正确规则：
   砖在 2 格外挡住碰撞盒，需要放弹炸开才能继续） */
T.keys['arrowright'] = true;
const xBeforeFwd = run('players[0].x');
for (let k = 0; k < 4; k++) {
  frames(70);
  T.keys['arrowright'] = false;
  run('if (players[0].invuln < 900) players[0].invuln = 999; placeBomb(players[0]);');
  frames(135);
  T.keys['arrowright'] = true;
}
frames(70);
T.keys['arrowright'] = false;
const xAfterFwd = run('players[0].x');
check(`去程循环炸穿推进 ${xBeforeFwd.toFixed(2)} → ${xAfterFwd.toFixed(2)}`, xAfterFwd > xBeforeFwd + 3);
let stuckFwd = null;
{
  // 纯走 60 帧：若几乎没动且前方相邻格（hitbox 右沿格）是空地 → 隐形墙
  const before = run('players[0].x');
  T.keys['arrowright'] = true;
  frames(60);
  const after = run('players[0].x');
  T.keys['arrowright'] = false;
  if (after < before + 0.4) {
    // hitbox 右沿 + 半步所在格是「下一步将进入的格」
    const nextTile = run('Level.cell(Math.floor(players[0].x + 0.875 + 0.06), 3)');
    if (nextTile === 0) stuckFwd = after;
  }
}
check(stuckFwd === null ? '去程无隐形墙（前方阻挡均为真实砖块）' : `去程在 x=${stuckFwd.toFixed(2)} 被隐形挡住`, stuckFwd === null);
console.log('  去程到达 x =', run('(+players[0].x).toFixed(2)'),
  ' 前方格:', run('Level.cell(Math.floor(players[0].x + 0.875), 3)'));

/* ============ 场景二：遥控弹主人死亡必须引爆 ============ */
T.startGame('1p');
T.confirmShop();
frames(5);
run(`
  for (let y = 1; y < 4; y++) for (let x = 1; x < 6; x++)
    if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
  players[0].x = 1; players[0].y = 1;
  players[0].remote = true;
  players[0].invuln = 999;
  placeBomb(players[0]);
`);
check('遥控弹已放置', run('bombs.length === 1 && bombs[0].remote'));
run(`
  players[0].invuln = 0;
  killPlayer(players[0]);
`);
frames(10);
check('主人死亡后遥控弹被引爆', run('bombs.length === 0'));
check('爆炸真实发生（有火焰）', run('flames.length > 0'));

/* ============ 场景三：垂直走廊往返 ============ */
T.startGame('1p');
T.confirmShop();
frames(5);
run(`
  /* 垂直走廊选 x=3（奇数列）。y=1..8，玩家站立的 (3,1) 留空地 */
  for (let y = 1; y <= 8; y++) {
    for (const x of [2, 3, 4]) {
      if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
    }
    if (y > 1) Level.setBrick(3, y);   // 走廊铺砖
  }
  players[0].x = 3; players[0].y = 1;
  players[0].invuln = 999;
`);
for (let k = 0; k < 3; k++) {
  run('if (players[0].invuln < 900) players[0].invuln = 999; placeBomb(players[0]);');
  frames(135);
  T.keys['arrowdown'] = true;
  frames(70);
  T.keys['arrowdown'] = false;
}
const deepY = run('players[0].y');
check('垂直通道可推进', deepY > 3.5);
console.log('  垂直推进到 y =', deepY.toFixed(2),
  ' 沿途格:', run('[3,4,5,6].map(y => Level.cell(3, y)).join("")'));

frames(90);
T.keys['arrowup'] = true;
let minY = deepY;
let stuckUp = null;
for (let i = 0; i < 60; i++) {
  const before = run('players[0].y');
  frames(10);
  const after = run('players[0].y');
  if (after < minY - 0.001) minY = after;
  if (Math.abs(after - before) < 0.001) {
    // 已贴到上边界极限（hitbox 上沿抵住 y=1 墙线，y≈0.875）不算卡死
    if (after > 0.95) {
      // hitbox 上沿 - 半步所在格是「下一步将进入的格」
      const frontTile = run('Level.cell(3, Math.floor(players[0].y + 0.125 - 0.06))');
      if (frontTile === 0) { stuckUp = after; break; }  // 前方空地却被挡 = 隐形墙
    }
  }
}
T.keys['arrowup'] = false;
check(stuckUp === null ? `垂直返程畅通无隐形墙（回到 y=${minY.toFixed(2)}）` : `垂直返程在 y=${stuckUp.toFixed(2)} 被隐形挡住`, stuckUp === null);
console.log('  垂直返程回到 y =', minY.toFixed(2));

/* ============ 场景四：半格偏离仍能滑入空通道 ============ */
T.startGame('1p');
T.confirmShop();
frames(5);
run(`
  for (let y = 1; y < ROWS - 1; y++)
    for (let x = 1; x < COLS - 1; x++)
      if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
  for (let x = 1; x <= 10; x++) {
    if (Level.cell(x, 2) !== 1) Level.setBrick(x, 2);
    if (Level.cell(x, 4) !== 1) Level.setBrick(x, 4);
  }
  players[0].x = 1; players[0].y = 3.5;
  players[0].invuln = 999;
`);
check('半格偏离时前方通道为空', run('Level.cell(2, 3) === 0'));
T.keys['arrowright'] = true;
frames(30);
T.keys['arrowright'] = false;
check('半格偏离仍能滑入空通道', run('players[0].x > 1.4 && Math.abs(players[0].y - 3) < 0.2'));

console.log(`\n通过 ${pass} · 失败 ${fail}`);
process.exit(fail ? 1 : 0);
