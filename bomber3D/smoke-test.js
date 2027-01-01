'use strict';

/* ================= 炸弹人 3D · 冒烟测试 =================
   第一部分：配置 / 关卡结构校验
   第二部分：无头 DOM + Render/FX 桩，驱动完整游戏流程（vm 共享作用域）
   运行: node smoke-test.js */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

let pass = 0, fail = 0;
function check(name, cond) {
  if (cond) { pass++; }
  else { fail++; console.log('  ✗ ' + name); }
}
function section(t) { console.log('== ' + t + ' =='); }

/* ================= 第一部分：配置校验 ================= */
section('配置检查');

const configCode = fs.readFileSync(path.join(__dirname, 'js/config.js'), 'utf8');
const levelCode = fs.readFileSync(path.join(__dirname, 'js/level.js'), 'utf8');

{
  const cfg = new Function(
    configCode + '\nreturn { COLS, ROWS, CELL, FUSE_TIME, FLAME_TIME, BASE_SPEED, MAX_SPEED, SPEED_STEP, BASE_RANGE, MAX_RANGE, MAX_BOMBS, SPAWN_INVULN, PLAYER_MAX_HP, HIT_INVULN, START_LIVES, MAX_LIVES, MAX_LEVEL, LEVEL_TIME, MAX_ENEMIES, PONTAN_COUNT, CLOCK_TIME, STAR_TIME, GOLD_SCORE, BOMB_KICK_SPEED, BORROW_KEEP_LIVES, POWERUP_POOL, DX, DY, ENEMY, ENEMY_UNLOCK_LV, ENEMY_WEIGHT, ENEMY_WEIGHT_GROWTH, ENEMY_BALLOM_DECAY, ENEMY_WEIGHT_MIN, SPAWN_SAFE_AREA, TICK_MS, SHOP_START_SCORE, MAX_CARRY_ITEMS, SHOP_ORDER, SHOP_PRICES, SHOP_DESC, BOSS_EVERY, BOSS_HP_BASE, BOSS_HP_GROWTH, BOSS_SIZE, BOSS_SPEED, BOSS_ENRAGE_SPEED, BOSS_FIRE_CD, BOSS_ENRAGE_CD, BOSS_BULLET_SPEED, BOSS_MAX_BULLETS, BOSS_SCORE, PROGRESS_KEY, isBossLevel, bossTierOf, bossHpFor };'
  )();
  check('地图尺寸 21×13（紧凑版）', cfg.COLS === 21 && cfg.ROWS === 13);
  check('固定时间步 = 1000/60', Math.abs(cfg.TICK_MS - 1000 / 60) < 1e-9);
  check('FC 初始火力 = 1', cfg.BASE_RANGE === 1);
  check('初始生命 = 5', cfg.START_LIVES === 5);
  check('每命血量 = 3', cfg.PLAYER_MAX_HP === 3 && cfg.HIT_INVULN > cfg.FLAME_TIME);
  check('限时 200 秒', cfg.LEVEL_TIME === 200);
  check('同屏敌人上限 12', cfg.MAX_ENEMIES === 12);
  check('道具池含 13 种（踢弹默认自带，不再做成道具）',
    ['B', 'F', 'S', 'R', 'W', 'P', 'V', 'C', 'L', 'H', 'X', 'I', 'G'].every(k => cfg.POWERUP_POOL.includes(k))
    && !cfg.POWERUP_POOL.includes('K'));
  check('生命道具出现率已上调（池中 ≥ 3 份）',
    cfg.POWERUP_POOL.filter(k => k === 'L').length >= 3
    && cfg.POWERUP_POOL.filter(k => k === 'L').length / cfg.POWERUP_POOL.length >= 0.1);
  check('借命保留命数合法（借出方至少留 1 命）',
    cfg.BORROW_KEEP_LIVES >= 1 && cfg.BORROW_KEEP_LIVES < cfg.MAX_LIVES);
  check('进阶道具参数合法', cfg.STAR_TIME > 0 && cfg.GOLD_SCORE > 0 && cfg.BOMB_KICK_SPEED > 0);
  check('商店售价覆盖可买道具', cfg.SHOP_START_SCORE > 0 && cfg.SHOP_ORDER.length === 12
    && cfg.SHOP_ORDER.every(k => cfg.SHOP_PRICES[k] > 0) && !cfg.SHOP_ORDER.includes('G')
    && !cfg.SHOP_ORDER.includes('K')
    && cfg.SHOP_ORDER.includes('H'));
  check('商店道具都有说明', cfg.SHOP_ORDER.every(k => cfg.SHOP_DESC && cfg.SHOP_DESC[k]));
  check('携带道具栏容量 = 2', cfg.MAX_CARRY_ITEMS === 2);
  check('起始关卡上限合法', cfg.MAX_LEVEL >= 10);
  check('敌人共 8 种', Object.keys(cfg.ENEMY).length === 8);
  check('FC 补齐 Dahl/Kondoria/Pass',
    cfg.ENEMY.dahl && cfg.ENEMY.kondoria && cfg.ENEMY.pass
    && cfg.ENEMY.dahl.through === false
    && cfg.ENEMY.kondoria.through === true
    && cfg.ENEMY.pass.through === true);
  check('敌人速度分层',
    cfg.ENEMY.pontan.speed > cfg.ENEMY.pass.speed
    && cfg.ENEMY.pass.speed > cfg.ENEMY.minvo.speed
    && cfg.ENEMY.minvo.speed > cfg.ENEMY.onil.speed
    && cfg.ENEMY.dahl.speed > cfg.ENEMY.onil.speed);
  check('移速上限 > 初始', cfg.MAX_SPEED > cfg.BASE_SPEED);
  check('敌人编成表覆盖 7 种（pontan 仅超时狂暴）',
    Object.keys(cfg.ENEMY_UNLOCK_LV).length === 7
    && !('pontan' in cfg.ENEMY_UNLOCK_LV)
    && Object.keys(cfg.ENEMY_WEIGHT).every(k => cfg.ENEMY_UNLOCK_LV[k] != null));
  check('编成权重与解锁关卡合法',
    Object.values(cfg.ENEMY_WEIGHT).every(w => w > 0)
    && Object.values(cfg.ENEMY_UNLOCK_LV).every(lv => lv >= 1 && lv <= 8)
    && cfg.ENEMY_WEIGHT_GROWTH >= 0 && cfg.ENEMY_BALLOM_DECAY >= 0
    && cfg.ENEMY_WEIGHT_MIN > 0 && cfg.SPAWN_SAFE_AREA >= 4);
  check('Boss 每 5 关一个（5/10/50 是，1~4/6 否）',
    cfg.isBossLevel(5) && cfg.isBossLevel(10) && cfg.isBossLevel(50)
    && !cfg.isBossLevel(1) && !cfg.isBossLevel(4) && !cfg.isBossLevel(6));
  check('Boss 血量随轮次递增（第5关 6 血、第10关 8 血、第15关 10 血）',
    cfg.bossHpFor(5) === 6 && cfg.bossHpFor(10) === 8 && cfg.bossHpFor(15) === 10);
  check('Boss 2×2 占地且战斗参数合法',
    cfg.BOSS_SIZE === 2 && cfg.BOSS_BULLET_SPEED > 0 && cfg.BOSS_MAX_BULLETS > 0
    && cfg.BOSS_ENRAGE_CD < cfg.BOSS_FIRE_CD && cfg.BOSS_ENRAGE_SPEED > cfg.BOSS_SPEED);
  check('进度存档键带 .v1 后缀', typeof cfg.PROGRESS_KEY === 'string' && cfg.PROGRESS_KEY.endsWith('.v1'));
}

/* Level.build 独立跑（依赖 config） */
{
  const lvl = new Function(configCode + '\n' + levelCode + '\nreturn Level;')();
  let ok = true;
  let spawnOk = true;
  const spawnCorners = [
    { corner: [1, 1], l: [[1, 1], [2, 1], [1, 2]], escapes: [[3, 1], [1, 3]] },           // P1 左上
    { corner: [19, 1], l: [[19, 1], [18, 1], [19, 2]], escapes: [[17, 1], [19, 3]] },      // P2 右上（COLS-2=19）
  ];
  try {
    for (let i = 0; i < 30; i++) {
      lvl.build();
      const cnt = { hard: 0, brick: 0, floor: 0 };
      for (let y = 0; y < 13; y++)          // 字面量：外层作用域无 COLS/ROWS
        for (let x = 0; x < 21; x++) {
          const c = lvl.cell(x, y);
          if (c === 1) cnt.hard++;
          else if (c === 2) cnt.brick++;
          else cnt.floor++;
        }
      if (cnt.hard < 60) ok = false;             // 边界 + 石柱
      if (cnt.brick < 10) ok = false;             // 至少一些软砖
      const ex = lvl.exit();
      if (ex.tx < 0 || ex.ty < 0) ok = false;     // 出口存在
      if (lvl.cell(ex.tx, ex.ty) === 1) ok = false; // 出口不在硬墙上
      if (lvl.cell(ex.tx, ex.ty) !== 0) ok = false; // 出口开局落在空地上
      if (!ex.revealed) ok = false;               // 出口开局即可见，不藏砖下
      // 出生安全：玩家角完整 L 形为空地 + 逃生格至少一格空地（开局放弹有处可躲）
      for (const c of spawnCorners) {
        if (!c.l.every(([x, y]) => lvl.cell(x, y) === 0)) spawnOk = false;
        if (!c.escapes.some(([x, y]) => lvl.cell(x, y) === 0)) spawnOk = false;
      }
    }
  } catch (e) { ok = false; console.log('  ' + e.message); }
  check('Level.build 30 次结构合法', ok);
  check('出生点 1,1 可站立', lvl.cell(1, 1) !== 1);
  check('出生角 L 形空地 + 逃生格（30 次开局不堵人）', spawnOk);
}

/* Level.buildBoss 独立跑：Boss 竞技场结构（钢柱环 + 四边缺口 + 内场全空 + 出口隐藏） */
{
  const lvl = new Function(configCode + '\n' + levelCode + '\nreturn Level;')();
  let ok = true, exitOk = true, spawnOk = true;
  try {
    for (let i = 0; i < 20; i++) {
      lvl.buildBoss();
      // 边界钢柱
      if (lvl.cell(0, 0) !== 1 || lvl.cell(20, 12) !== 1) ok = false;
      // 钢柱环：上下边（中央缺口 x∈[9,11] 除外）+ 左右边（中央缺口 y∈[5,7] 除外）
      for (const [x, y] of [[6, 3], [7, 3], [8, 3], [12, 3], [13, 3], [14, 3],
        [6, 9], [7, 9], [8, 9], [12, 9], [13, 9], [14, 9],
        [6, 4], [6, 8], [14, 4], [14, 8]]) {
        if (lvl.cell(x, y) !== 1) ok = false;
      }
      // 四边中央缺口开放（2×2 的 Boss 可出入，玩家更易穿行）
      for (const [x, y] of [[9, 3], [10, 3], [11, 3], [9, 9], [10, 9], [11, 9],
        [6, 5], [6, 6], [6, 7], [14, 5], [14, 6], [14, 7]]) {
        if (lvl.cell(x, y) !== 0) ok = false;
      }
      // 中央内场全空（掏空区域 7..13 × 4..8）
      for (let y = 4; y <= 8; y++)
        for (let x = 7; x <= 13; x++)
          if (lvl.cell(x, y) !== 0) ok = false;
      // Boss 出生位（内场中心 2×2，左上角 9,5）四格全空
      for (const [x, y] of [[9, 5], [10, 5], [9, 6], [10, 6]])
        if (lvl.cell(x, y) !== 0) ok = false;
      // 出口：开局隐藏且落在空地（内场中心）
      const ex = lvl.exit();
      if (ex.revealed || lvl.cell(ex.tx, ex.ty) !== 0) exitOk = false;
      // 出生角安全（与 ensureSafeSpawns 同口径）：L 形 3 格空地 + 只走空地的 BFS 可达 ≥ 4
      // （Boss 关无石柱格阵，逃生路线可能走其他方向，故验连通面积而非固定逃生格）
      const bfsArea = (sx, sy) => {
        const seen = new Set([sy * 21 + sx]);
        const q = [[sx, sy]];
        let area = 0;
        while (q.length) {
          const [cx, cy] = q.shift();
          area++;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = cx + dx, ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= 21 || ny >= 13) continue;
            const k = ny * 21 + nx;
            if (seen.has(k)) continue;
            seen.add(k);
            if (lvl.cell(nx, ny) === 0) q.push([nx, ny]);
          }
        }
        return area;
      };
      for (const [sx, sy, l] of [
        [1, 1, [[1, 1], [2, 1], [1, 2]]],
        [19, 1, [[19, 1], [18, 1], [19, 2]]],
      ]) {
        if (!l.every(([x, y]) => lvl.cell(x, y) === 0)) spawnOk = false;
        if (bfsArea(sx, sy) < 4) spawnOk = false;
      }
      // 外圈有一定数量软砖（道具载体）
      let bricks = 0;
      for (let y = 1; y < 12; y++)
        for (let x = 1; x < 20; x++)
          if (lvl.cell(x, y) === 2) bricks++;
      if (bricks < 5) ok = false;
    }
  } catch (e) { ok = false; console.log('  ' + e.message); }
  check('Level.buildBoss 20 次结构合法（钢柱环 + 缺口 + 内场全空）', ok);
  check('Boss 关出口开局隐藏且落在空地', exitOk);
  check('Boss 关出生角安全（20 次开局不堵人）', spawnOk);
}

/* ================= 第二部分：无头模拟 ================= */
section('无头模拟');

/* ---- DOM / BOM 桩 ---- */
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
      tagName: 'div',
      textContent: '',
      innerHTML: '',
      width: 0, height: 0,
      style: {},
      dataset: {},
      children: [],
      classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
      addEventListener: noop,
      removeEventListener: noop,
      querySelectorAll: () => [],
      appendChild(c) { elements[id].children.push(c); return c; },
      getContext: () => makeCtxStub(),
      insertAdjacentHTML: noop,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 600, height: 520 }),
    };
  }
  return elements[id];
}

let rafCb = null;
const listeners = {};
let t = 0;
const store = new Map();   // localStorage 内存桩：验证进度存档读写
const sandbox = {
  console,
  Math,
  performance: { now: () => t },
  requestAnimationFrame: cb => { rafCb = cb; return 1; },
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: id => clearTimeout(id),
  addEventListener(type, cb) { (listeners[type] = listeners[type] || []).push(cb); },
  removeEventListener: () => {},
  navigator: { userAgent: 'node' },
  matchMedia: () => ({ matches: false }),
  devicePixelRatio: 1,
  AudioContext: undefined,
  webkitAudioContext: undefined,
  document: {
    getElementById: el,
    createElement(tag) { return el('_' + tag + '_' + Math.random().toString(36).slice(2)); },
    querySelectorAll: () => [],
    body: { appendChild: () => {}, addEventListener: () => {} },
  },
  localStorage: {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: k => { store.delete(k); },
  },
};
sandbox.window = sandbox;
vm.createContext(sandbox);

/* ---- 无头 Render / FX 桩（3D 层不进测试） ---- */
const stubFX = {
  reset() {}, update() {}, shakeOffset() { return { x: 0, y: 0 }; },
  sparks() {}, smoke() {}, ring() {}, debris() {}, explosion() {},
  hit() {}, freezeAura() {}, text() {}, score() {}, shake() {},
  getTexts() { return []; }, setMaxParticles() {},
};
const stubRender = {
  init() {}, buildTerrain() {}, updateTile() {},
  beginFrame() {}, endFrame() {}, drawMenuBg() {},
  drawExit() {}, drawPowerup() {}, drawPlayerEntity() {},
  drawEnemyEntity() {}, drawBombEntity() {}, drawFlame() {},
  drawBossEntity() {}, drawBossBullet() {},
};
sandbox.Render = stubRender;
sandbox.FX = stubFX;

/* ---- 加载逻辑脚本（顺序 = index.html 顺序，跳过 3D 视图层） ----
   vm 同一 context 的脚本共享全局词法环境：config/level/game 的顶层
   const 声明对后续 runInContext 可见（与浏览器 <script> 一致）。 */
const logicFiles = ['config.js', 'audio.js', 'level.js', 'levelmap.js', 'gamepad.js', 'game.js'];
for (const f of logicFiles) check(`源文件存在: js/${f}`, fs.existsSync(path.join(__dirname, 'js', f)));

for (const f of logicFiles) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'js', f), 'utf8'), sandbox, { filename: f });
}

/* ---- 手动调 Game.init()（模拟 main.js），并导出内部引用 ---- */
vm.runInContext(`
  Game.init();
  __test = { game, keys, startGame, placeBomb, update, updateClear, render, loadLevel,
    tryBombAction, detonateRemote, killPlayer, hurtPlayer, flameDamage, applyPowerup, enemyPassable,
    blocked, tilesOf, makeEnemy, pickEnemyKind,
    useCarriedItem, changeLevel,
    get players(){return players}, get enemies(){return enemies},
    get bombs(){return bombs}, get flames(){return flames},
    get droppedPowerups(){return droppedPowerups},
    get boss(){return boss}, get bossBullets(){return bossBullets},
    get titleIdx(){return titleIdx}, get selLevel(){return selLevel},
    confirmShop, buyShopItem, shopCanBuy };
`, sandbox);
const T = sandbox.__test;

function frames(n, stepMs = 16) {
  for (let i = 0; i < n; i++) {
    t += stepMs;
    const cb = rafCb; rafCb = null;
    if (cb) cb(t);
  }
}
function key(k) {
  for (const cb of (listeners.keydown || [])) cb({ key: k, preventDefault: () => {} });
}
function keyUp(k) {
  for (const cb of (listeners.keyup || [])) cb({ key: k, preventDefault: () => {} });
}
const run = code => vm.runInContext(code, sandbox);

check('初始状态为 title', T.game.state === 'title');

/* ---- 基础流程 ---- */
T.startGame('1p');
T.confirmShop();
check('开局进入 playing', T.game.state === 'playing');
check('单人模式 1 名玩家', T.players.length === 1);
check('初始火力 = 1', T.players[0].range === 1);

/* 模拟移动 */
T.keys['arrowright'] = true;
frames(30);
const x1 = T.players[0].x;
T.keys['arrowright'] = false;
frames(30);
check('玩家可以移动', x1 > 1);

/* 放炸弹爆炸 */
run(`
  for (let y = 1; y < 3; y++) for (let x = 1; x < 5; x++) if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
  players[0].x = 1; players[0].y = 1;
  placeBomb(players[0]);
`);
check('炸弹已放置', T.bombs.length === 1);
frames(200);
check('引信耗尽炸弹爆炸', T.bombs.length === 0);

/* 敌人接触致死（局部死亡，世界仍 playing） */
T.startGame('1p');
T.confirmShop();
frames(5);
run(`
  for (let y = 1; y < 4; y++) for (let x = 1; x < 5; x++) if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
  players[0].invuln = 0;
  players[0].x = 1; players[0].y = 1;
  enemies.length = 0;
  enemies.push(makeEnemy(1, 1, 'ballom', 1));
`);
frames(3);
check('敌人接触扣 1 格血不掉命', T.players[0].alive && T.players[0].hp === 2 && T.players[0].lives === 5);
check('受伤后世界仍 playing', T.game.state === 'playing');

/* 跑一段时间稳定 */
T.startGame('1p');
T.confirmShop();
let stable = true;
try { frames(600); } catch (e) { stable = false; console.log('  ' + e.message); }
check('600 帧运行稳定', stable);

/* 强制通关：清敌 + 踩门 */
T.startGame('1p');
T.confirmShop();
frames(5);
run(`
  enemies.forEach(e => { e.alive = false; e.dieT = 0.4; });
  Level.setExit(2, 1, true);
  if (Level.cell(2, 1) === 2) Level.removeBrick(2, 1);
  players[0].x = 2; players[0].y = 1;
`);
frames(10);
check('踩出口过关', T.game.state === 'clear');
frames(200);
check('过关后进入下一关商店', T.game.levelNo === 2 && T.game.state === 'shop');
T.confirmShop();
check('商店确认后进入下一关', T.game.state === 'playing');

/* 死亡局部重生：地图不重建 */
T.startGame('1p');
T.confirmShop();
frames(5);
run(`
  if (Level.cell(3, 3) !== 1) Level.setBrick(3, 3);
  Level.setBrick(5, 3);
`);
const markerBefore = run('Level.cell(5,3) === 2');
run(`players[0].invuln = 0; killPlayer(players[0]);`);
frames(120);
const afterDeath = run(`({ alive: players[0].alive, marker: Level.cell(5,3) === 2 })`);
check('死亡后原地重生', afterDeath.alive);
check('死亡不重建地图', markerBefore && afterDeath.marker);

/* 生命耗尽 → Game Over */
T.startGame('1p');
T.confirmShop();
frames(5);
run(`players[0].lives = 0; players[0].invuln = 0; killPlayer(players[0]);`);
frames(120);
check('生命耗尽 Game Over', T.game.state === 'over');

/* ---- 遥控炸弹 ---- */
T.startGame('1p');
T.confirmShop();
frames(5);
run(`
  for (let y = 1; y < 3; y++) for (let x = 1; x < 5; x++) if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
  players[0].x = 1; players[0].y = 1;
  players[0].remote = true;
  placeBomb(players[0]);
`);
const remoteBomb = run('bombs[0] && bombs[0].remote && bombs[0].fuse > 100 && bombs[0].ownerId === 0');
check('遥控炸弹挂起待引爆', remoteBomb);
run('detonateRemote(players[0])');
frames(5);
const exploded = run('bombs.length === 0 && flames.length > 0');
check('遥控引爆成功', exploded);

/* ---- 时间耗尽刷 Pontan（顺带验证 BGM 多主题调度） ---- */
T.startGame('1p');
check('商店专属 BGM（shop 主题）', run('Bgm.theme') === 'shop');
T.confirmShop();
check('普通关旋律 A（奇数关 playA）', run('Bgm.theme') === 'playA');
run('game.timeLeft = 29');
frames(2);
check('最后 30 秒切紧急 BGM（urgent）', run('Bgm.theme') === 'urgent');
frames(5);
run('game.timeLeft = 0.05');
frames(20);
const frenzy = run('game.frenzy && enemies.some(e => e.alive && e.kind === "pontan")');
check('超时狂暴 Pontan', frenzy);

/* ---- 双人模式 ---- */
T.startGame('2p');
T.confirmShop();
frames(5);
check('双人两名玩家', T.players.length === 2 && T.players[0].alive && T.players[1].alive);
check('P2 出生在右侧', T.players[1].x > T.players[0].x);

/* P2 WASD 移动 */
const p2x0 = T.players[1].x;
T.keys['a'] = true;
frames(30);
T.keys['a'] = false;
check('P2 WASD 移动', T.players[1].x < p2x0);

/* P2 放弹 */
run(`
  for (let y = 1; y < 3; y++) for (let x = COLS - 5; x < COLS - 1; x++)
    if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
  players[1].x = (COLS - 2); players[1].y = 1;
  placeBomb(players[1]);
`);
check('P2 炸弹归属正确', T.bombs.length === 1 && T.bombs[0].ownerId === 1);

/* 友伤：P1 被火焰炸到 */
T.startGame('2p');
T.confirmShop();
frames(5);
run(`
  for (let y = 1; y < 4; y++) for (let x = 1; x < 6; x++)
    if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
  players[0].x = 1; players[0].y = 1; players[0].invuln = 0;
  players[1].x = 3; players[1].y = 1; players[1].invuln = 999;
  bombs.length = 0; flames.length = 0;
  flames.push({ tx: 1, ty: 1, t: 1 });
  flameDamage();
`);
check('友伤只打中 P1', T.players[0].alive && T.players[0].hp === 2 && T.players[1].alive);

/* 双人任一踩门过关 */
T.startGame('2p');
T.confirmShop();
frames(5);
run(`
  enemies.forEach(e => { e.alive = false; e.dieT = 0.4; });
  Level.setExit(COLS - 3, 1, true);
  if (Level.cell(COLS - 3, 1) === 2) Level.removeBrick(COLS - 3, 1);
  players[1].x = (COLS - 3); players[1].y = 1;
`);
frames(10);
check('P2 踩门过关', T.game.state === 'clear');

/* 双人都无命 → Game Over */
T.startGame('2p');
T.confirmShop();
frames(5);
run(`
  players[0].lives = 0; players[0].invuln = 0; killPlayer(players[0]);
  players[1].lives = 0; players[1].invuln = 0; killPlayer(players[1]);
`);
frames(120);
check('双灭 Game Over', T.game.state === 'over');

/* ---- 借命（双人：命尽出局按用道具键向存活队友借 1 命） ---- */
T.startGame('2p');
T.confirmShop();
frames(5);
run(`
  players[0].lives = 1; players[0].invuln = 0; killPlayer(players[0]);   // 命尽出局（lives → 0）
  players[1].lives = 4;
`);
frames(5);
key('e');   // P1 出局时按用道具键 → 向 P2 借命
check('借命成功：出局玩家立即重生',
  T.players[0].alive && T.players[0].lives === 1 && T.players[0].hp === 3 && T.players[0].invuln > 0);
check('借命扣队友 1 条命', T.players[1].lives === 3);
check('借命后世界仍 playing', T.game.state === 'playing');

/* 队友只剩 1 命（借出后留 0 命）时借不出去 */
run(`
  players[0].lives = 1; players[0].invuln = 0; killPlayer(players[0]);
  players[1].lives = 1;
`);
frames(5);
key('e');
check('队友只剩 1 命无法借命',
  !T.players[0].alive && T.players[0].lives === 0 && T.players[1].lives === 1);
check('借命失败不算 Game Over（队友存活）', T.game.state === 'playing');

/* 队友也阵亡（有命待重生）时借不出去 */
run(`
  players[1].lives = 3; players[1].invuln = 0; killPlayer(players[1]);
`);
frames(5);
key('e');
check('队友阵亡期间无法借命', !T.players[0].alive && T.players[0].lives === 0);
frames(200);
check('P2 自动重生后局面不受借命影响', T.players[1].alive && T.players[1].lives === 2);

/* 有剩余生命的玩家死亡走自动重生，不消耗队友生命 */
run(`
  players[1].lives = 4;
  players[0].alive = true; players[0].deathT = 0; players[0].hp = 3;
  players[0].lives = 2; players[0].invuln = 0; killPlayer(players[0]);
`);
key('e');
check('有命玩家不借命', !T.players[0].alive && T.players[0].lives === 1 && T.players[1].lives === 4);
frames(120);
check('有命玩家正常自动重生', T.players[0].alive);

/* P2 用 R 键借命 */
run(`
  players[1].lives = 1; players[1].invuln = 0; killPlayer(players[1]);
  players[0].lives = 5;
`);
frames(5);
key('r');
check('P2 按 R 借命成功', T.players[1].alive && T.players[1].lives === 1 && T.players[0].lives === 4);

/* 单人模式没有队友，无法借命 */
T.startGame('1p');
T.confirmShop();
frames(5);
run(`players[0].lives = 1; players[0].invuln = 0; killPlayer(players[0]);`);
frames(5);
key('e');
check('单人模式无法借命', !T.players[0].alive);
frames(120);
check('单人命尽照常 Game Over', T.game.state === 'over');

/* ---- 道具效果 ---- */
T.startGame('1p');
T.confirmShop();
frames(5);
const wallOk = run(`
  (() => {
    for (let y = 1; y < 4; y++) for (let x = 1; x < 5; x++)
      if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
    Level.setBrick(2, 1);
    players[0].x = 1; players[0].y = 1;
    players[0].wallPass = true;
    return !blocked(2, 1, tilesOf(players[0].x, players[0].y), players[0]);
  })()
`);
check('穿墙靴穿软砖', wallOk);

const bombPassOk = run(`
  (() => {
    for (let y = 1; y < 3; y++) for (let x = 1; x < 5; x++)
      if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
    players[0].wallPass = false;
    players[0].bombPass = true;
    players[0].x = 1; players[0].y = 1;
    bombs.length = 0;
    bombs.push({ tx: 2, ty: 1, fuse: 9, range: 1, remote: false, ownerId: 0 });
    return !blocked(2, 1, tilesOf(players[0].x, players[0].y), players[0]);
  })()
`);
check('穿炸弹穿炸弹格', bombPassOk);

run(`
  players[0].x = 1; players[0].y = 1;
  players[0].invuln = 0; players[0].flamePass = true; players[0].alive = true;
  flames.length = 0;
  flames.push({ tx: 1, ty: 1, t: 1 });
  flameDamage();
`);
check('防火衣免火焰', T.players[0].alive);

run(`applyPowerup(players[0], 'C', 1, 1);`);
check('时钟冻结生效', run('game.freezeT >= CLOCK_TIME - 0.01'));

run(`
  enemies.length = 0;
  const e = makeEnemy(3, 1, 'ballom', 1);
  e.x = 3; e.y = 1; e.tx = 3; e.ty = 1; e.next = { tx: 4, ty: 1 }; e.dir = 0;
  enemies.push(e);
  const bx = e.x;
  update(0.2);
  __freezeMoved = Math.abs(enemies[0].x - bx) > 0.01;
`);
check('冻结时敌人不移动', !sandbox.__freezeMoved);

{
  const lifeOk = run(`
    (() => {
      const before = players[0].lives;
      applyPowerup(players[0], 'L', 1, 1);
      return players[0].lives === Math.min(MAX_LIVES, before + 1);
    })()
  `);
  check('生命 +1', lifeOk);
}

/* ---- 血量：三次扣血掉命 · 血包回满 ---- */
{
  T.startGame('1p');
  T.confirmShop();
  frames(5);
  check('开局血量满格', T.players[0].hp === 3 && T.players[0].maxHp === 3);
  run(`
    players[0].invuln = 0; players[0].alive = true; players[0].hp = 3; players[0].starT = 0;
    players[0].flamePass = false;
    flames.length = 0;
    flames.push({ tx: Math.floor(players[0].x + 0.5), ty: Math.floor(players[0].y + 0.5), t: 1 });
    flameDamage();
    flameDamage();
  `);
  check('同一团火只扣 1 格血', T.players[0].alive && T.players[0].hp === 2 && T.players[0].lives === 5);
  run(`players[0].invuln = 0; flameDamage();`);
  check('再中一击剩 1 格血', T.players[0].alive && T.players[0].hp === 1);
  run(`applyPowerup(players[0], 'H', 1, 1);`);
  check('血包回满血', T.players[0].hp === 3 && T.players[0].alive);
  run(`
    players[0].hp = 1; players[0].invuln = 0;
    flameDamage();
  `);
  check('第 3 次扣血掉 1 命', !T.players[0].alive && T.players[0].lives === 4);
  frames(120);
  check('重生后血量回满', T.players[0].alive && T.players[0].hp === 3);
}

/* ---- 进阶奖励道具：踢弹（默认自带）/ 穿刺弹 / 星星 / 金币 ---- */
/* 金币：直接加分 */
{
  const goldOk = run(`
    (() => {
      const before = players[0].score;
      const other = players[1] ? players[1].score : 0;
      applyPowerup(players[0], 'G', 1, 1);
      return players[0].score - before === GOLD_SCORE && (!players[1] || players[1].score === other);
    })()
  `);
  check('金币 +300 分', goldOk);
}

/* 踢弹：默认自带，走向炸弹把它踢走（不设任何开关标志） */
{
  T.startGame('1p');
T.confirmShop();
  frames(5);
  run(`
    for (let y = 1; y < 3; y++) for (let x = 1; x < 8; x++)
      if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
    players[0].x = 1; players[0].y = 1;
    bombs.length = 0; flames.length = 0;
    bombs.push({ tx: 2, ty: 1, fuse: 6, range: 1, remote: false, pierce: false, ownerId: 0 });
  `);
  T.keys['arrowright'] = true;
  frames(30);
  T.keys['arrowright'] = false;
  const kicked = run('bombs.length === 1 && (bombs[0].tx > 2 || (bombs[0].bx != null && bombs[0].bx > 2))');
  check('默认踢弹把炸弹踢走（滑出原格）', kicked);
  // 停止滑行并引爆，确认清理正常
  run(`
    if (bombs.length) { bombs[0].mv = null; bombs[0].bx = null; bombs[0].by = null; bombs[0].fuse = 0.05; }
    players[0].x = 1; players[0].y = 9;
  `);
  frames(30);
  check('被踢炸弹正常引爆', T.bombs.length === 0 && T.players[0].alive);
}

/* 穿刺弹：火焰贯穿软砖（对照组：普通弹止步于第一块砖） */
{
  const pierce = run(`
    (() => {
      for (let x = 1; x < 8; x++) {
        for (const y of [1, 3]) {   // y=2 的 (4,2) 是石柱，普通弹对照改走 y=3
          if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
          Level.setBrick(3, y); Level.setBrick(4, y);
        }
      }
      players[0].x = 1; players[0].y = 9;
      bombs.length = 0; flames.length = 0;
      bombs.push({ tx: 2, ty: 1, fuse: 0.05, range: 2, remote: false, pierce: true, ownerId: 0 });
      bombs.push({ tx: 2, ty: 3, fuse: 0.05, range: 2, remote: false, pierce: false, ownerId: 0 });
      return true;
    })()
  `);
  frames(30);
  const res = run(`({
    p1: Level.cell(3, 1) !== 2 && Level.cell(4, 1) !== 2,   // 穿刺：两块全碎
    p0: Level.cell(3, 3) !== 2 && Level.cell(4, 3) === 2,   // 普通：止步第一块
  })`);
  check('穿刺弹贯穿软砖', pierce && res.p1);
  check('普通弹仍被软砖挡住', res.p0);
}

/* 星星：火焰免疫 + 撞敌即灭（分两步，避免火焰先杀死敌人干扰判定） */
{
  T.startGame('1p');
T.confirmShop();
  frames(5);
  run(`
    for (let y = 1; y < 3; y++) for (let x = 1; x < 5; x++)
      if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
    players[0].x = 1; players[0].y = 1;
    players[0].invuln = 0; players[0].alive = true;
    players[0].starT = 5;
    flames.length = 0;
    flames.push({ tx: 1, ty: 1, t: 1 });
    flameDamage();
  `);
  check('星星免火焰', T.players[0].alive === true);
  // 清掉火焰后放敌人，靠身体接触击杀
  run(`
    flames.length = 0;
    enemies.length = 0;
    enemies.push(makeEnemy(1, 1, 'ballom', 1));
  `);
  frames(5);
  const starKill = run('enemies.length > 0 && enemies[0].alive === false && players[0].alive === true');
  check('星星撞敌即灭', starKill);
  // 星星到时失效
  run('players[0].starT = 0.05');
  frames(20);
  check('星星到时失效', run('players[0].starT === 0'));
}

/* ---- 普通怪不能穿砖；幽灵可以 ---- */
{
  const pass = run(`
    (() => {
      bombs.length = 0;
      for (let y = 1; y < 5; y++) for (let x = 1; x < 6; x++)
        if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
      Level.setBrick(2, 1);
      const a = makeEnemy(1, 1, 'ballom', 1);
      const d = makeEnemy(1, 1, 'dahl', 3);
      const g = makeEnemy(1, 1, 'ovapi', 6);
      const k = makeEnemy(1, 1, 'kondoria', 6);
      const p = makeEnemy(1, 1, 'pass', 8);
      return {
        solid: !enemyPassable(a, 0) && !enemyPassable(d, 0),
        ghost: enemyPassable(g, 0) && enemyPassable(k, 0) && enemyPassable(p, 0),
      };
    })()
  `);
  check('砖块阻挡普通怪 / 幽灵可穿', pass.solid && pass.ghost);
}

/* ---- 高关卡可刷出新增种类 ---- */
{
  const seen = run(`
    (() => {
      const s = {};
      for (let i = 0; i < 500; i++) s[pickEnemyKind(10)] = 1;
      return s;
    })()
  `);
  check('第 10 关可抽到 dahl', !!seen.dahl);
  check('第 10 关可抽到 kondoria', !!seen.kondoria);
  check('第 10 关可抽到 pass', !!seen.pass);
  const early = run(`
    (() => {
      const s = {};
      for (let i = 0; i < 200; i++) s[pickEnemyKind(1)] = 1;
      return Object.keys(s);
    })()
  `);
  check('第 1 关只刷 Ballom', early.length === 1 && early[0] === 'ballom');
  const lv2 = run(`
    (() => {
      const s = {};
      for (let i = 0; i < 300; i++) s[pickEnemyKind(2)] = 1;
      return Object.keys(s);
    })()
  `);
  check('第 2 关解锁 Onil', lv2.indexOf('onil') >= 0 && lv2.indexOf('dahl') < 0);
}

/* ---- 敌人速度按种类固定，不随关卡加速 ---- */
{
  const sp = run(`
    (() => {
      const lv1 = makeEnemy(1, 1, 'onil', 1).speed;
      const lv50 = makeEnemy(1, 1, 'onil', 50).speed;
      return { lv1, lv50, def: ENEMY.onil.speed,
               b1: makeEnemy(1, 1, 'ballom', 1).speed, b50: makeEnemy(1, 1, 'ballom', 50).speed,
               bd: ENEMY.ballom.speed };
    })()
  `);
  check('敌人速度不随关卡加速（关 1 = 关 50 = 种类基础值）',
    sp.lv1 === sp.def && sp.lv50 === sp.def && sp.b1 === sp.bd && sp.b50 === sp.bd);
}

/* ---- 暂停 / 恢复 ---- */
T.startGame('1p');
T.confirmShop();
frames(5);
key('p');
check('P 键暂停', T.game.state === 'paused');
frames(10);
const timeAtPause = T.game.timeLeft;
frames(30);
check('暂停时时间不流逝', Math.abs(T.game.timeLeft - timeAtPause) < 1e-6);
key('p');
check('P 键恢复', T.game.state === 'playing');

/* ---- 键盘开火链路 ---- */
T.startGame('1p');
T.confirmShop();
frames(5);
run(`
  for (let y = 1; y < 3; y++) for (let x = 1; x < 5; x++) if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
  players[0].x = 1; players[0].y = 1;
`);
key(' ');
check('空格放炸弹', T.bombs.length === 1);
keyUp(' ');
frames(150);
check('炸弹自动爆炸', T.bombs.length === 0);

/* ---- 回归：放炸弹后可以离开，返回被挡 ---- */
T.startGame('1p');
T.confirmShop();
frames(10);
run(`
  for (let y = 1; y < 3; y++) for (let x = 1; x < 5; x++) if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
  enemies.forEach(e => { e.alive = false; e.dieT = 0.4; });   // 去随机化：避免敌人恰好在无敌到期时接触
  players[0].x = 1; players[0].y = 1;
  placeBomb(players[0]);
`);
T.keys['arrowright'] = true;
frames(60);
T.keys['arrowright'] = false;
check('能离开自己的炸弹', T.players[0].x > 2.5);

T.keys['arrowleft'] = true;
frames(50);
T.keys['arrowleft'] = false;
const bx = T.players[0].x;
check('返回被炸弹阻挡', bx < 2.0 && bx > 1.4);

T.keys['arrowright'] = true;
frames(25);
T.keys['arrowright'] = false;
run('bombs.forEach(b => b.fuse = 0.05)');
frames(20);
check('逃离后自己的爆炸不伤己', T.game.state === 'playing' && T.players[0].lives === 5 && T.players[0].alive);

/* ---- 手柄支持（注入虚拟手柄，驱动真实游戏循环全链路）---- */
section('手柄支持');
const GI = vm.runInContext('typeof GamepadInput !== "undefined" ? GamepadInput : null', sandbox);
check('GamepadInput 模块存在', !!GI && typeof GI.poll === 'function');

if (GI) {
  const mkPad = (idx) => ({
    index: idx, id: '虚拟手柄 ' + idx, connected: true, mapping: 'standard',
    buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })),
    axes: [0, 0, 0, 0],
  });
  const press = (pad, i) => { pad.buttons[i].pressed = true; };
  const lift = (pad, i) => { pad.buttons[i].pressed = false; };
  const clearKeys = () => { for (const k of Object.keys(T.keys)) T.keys[k] = false; };

  check('无手柄环境安全降级', vm.runInContext('Game.debug().gamepads.count', sandbox) === 0);

  clearKeys();
  run("game.state = 'title'; showOverlay('title');");
  frames(2);

  // 连接瞬间按住 A（浏览器要求按键后才上报手柄）：不应误触发开局
  const pad1 = mkPad(0);
  press(pad1, 0);
  GI.injectPads([pad1]);
  frames(1);
  check('手柄连接被检测', vm.runInContext('Game.debug().gamepads.count', sandbox) === 1);
  check('连接帧按住的 A 不误开局', T.game.state === 'title' && T.titleIdx === 0);
  lift(pad1, 0);
  frames(1);

  // 十字键右：选中双人合作
  press(pad1, 15); frames(1); lift(pad1, 15); frames(1);
  check('十字键右选中双人', T.titleIdx === 1);
  press(pad1, 14); frames(1); lift(pad1, 14); frames(1);
  check('十字键左选中单人', T.titleIdx === 0);

  // 摇杆长按自动重复：右 → 双人
  pad1.axes[0] = 1; frames(35); pad1.axes[0] = 0; frames(1);
  check('摇杆长按自动重复导航', T.titleIdx === 1);

  // 十字键上下调整起始关卡
  const lv0 = T.selLevel;
  press(pad1, 13); frames(1); lift(pad1, 13); frames(1);   // DDOWN
  check('手柄 ↓ 起始关卡 +1', T.selLevel === lv0 + 1);
  press(pad1, 12); frames(1); lift(pad1, 12); frames(1);   // DUP
  check('手柄 ↑ 起始关卡 -1', T.selLevel === lv0);

  // A 确认 → 双人开局
  press(pad1, 0); frames(1); lift(pad1, 0); frames(1);
  check('A 键确认进入双人商店', T.game.state === 'shop' && T.game.mode === '2p' && T.players.length === 2);
  press(pad1, 9); frames(1); lift(pad1, 9); frames(1);
  check('Start 离开商店进入战斗', T.game.state === 'playing');
  check('确认开局当帧不误放弹', T.bombs.length === 0);

  run(`
    for (let y = 1; y < 4; y++) for (let x = 1; x < 6; x++) if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
    for (let y = 1; y < 4; y++) for (let x = COLS - 6; x < COLS - 1; x++) if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
    players[0].x = 1; players[0].y = 1;
    players[1].x = COLS - 2; players[1].y = 1;
  `);

  // 双人仅一只手柄：① → P2（P1 留给键盘）
  const p2x0 = T.players[1].x;
  const p1x0 = T.players[0].x;
  pad1.axes[0] = -1; frames(8); pad1.axes[0] = 0; frames(1);
  check('单手柄驱动 P2 左移', T.players[1].x < p2x0);
  check('单手柄不影响键盘玩家的 P1', Math.abs(T.players[0].x - p1x0) < 1e-9);

  const p2y0 = T.players[1].y;
  press(pad1, 13); frames(8); lift(pad1, 13); frames(1);
  check('十字键驱动 P2 下移', T.players[1].y > p2y0);

  press(pad1, 0); frames(1); lift(pad1, 0); frames(1);
  check('单手柄 A 键给 P2 放弹', T.bombs.length === 1 && T.bombs[0].ownerId === 1);

  press(pad1, 9); frames(1); lift(pad1, 9); frames(1);
  check('Start 键暂停', T.game.state === 'paused');
  press(pad1, 9); frames(1); lift(pad1, 9); frames(1);
  check('Start 键恢复', T.game.state === 'playing');

  // 双手柄：①→P1 · ②→P2
  const pad2 = mkPad(1);
  GI.injectPads([pad1, pad2]);
  frames(1);
  check('双手柄连接', vm.runInContext('Game.debug().gamepads.count', sandbox) === 2);
  run('bombs.length = 0; flames.length = 0; players[0].x = 1; players[0].y = 1; players[1].x = COLS - 2; players[1].y = 1;');
  const y0b = T.players[0].y;
  const y1b = T.players[1].y;
  pad1.axes[1] = 1; frames(8); pad1.axes[1] = 0; frames(1);
  check('1 号手柄驱动 P1 下移', T.players[0].y > y0b);
  pad2.axes[1] = 1; frames(8); pad2.axes[1] = 0; frames(1);
  check('2 号手柄驱动 P2 下移', T.players[1].y > y1b);
  press(pad1, 0); frames(1); lift(pad1, 0); frames(1);
  check('1 号手柄 A 键给 P1 放弹', T.bombs.some(b => b.ownerId === 0));
  press(pad2, 0); frames(1); lift(pad2, 0); frames(1);
  check('2 号手柄 A 键给 P2 放弹', T.bombs.some(b => b.ownerId === 1));

  // 遥控引爆：B
  run(`
    bombs.length = 0; flames.length = 0; chainQueue.length = 0;
    players[0].remote = true;
    players[0].x = 1; players[0].y = 1;
    placeBomb(players[0]);
  `);
  press(pad1, 1); frames(1); lift(pad1, 1); frames(8);
  check('手柄 B 引爆遥控炸弹', T.bombs.length === 0 && T.flames.length > 0);

  // LB 使用携带道具
  run(`
    players[0].items = ['S'];
    players[0].speed = BASE_SPEED;
  `);
  const sp0 = T.players[0].speed;
  press(pad1, 4); frames(1); lift(pad1, 4); frames(1);   // LB
  check('手柄 LB 使用携带道具', T.players[0].items.length === 0 && T.players[0].speed > sp0);

  // 出局玩家按 LB 借命（双手柄：②→P2，向存活的 P1 借 1 命）
  run(`
    players[0].lives = 4;
    players[1].lives = 1; players[1].invuln = 0; killPlayer(players[1]);
  `);
  press(pad2, 4); frames(1); lift(pad2, 4); frames(1);   // ②号手柄 LB
  check('手柄 LB 借命', T.players[1].alive && T.players[1].lives === 1 && T.players[0].lives === 3);

  // 断开 2 号手柄：回到单手柄→P2
  GI.injectPads([pad1]);
  frames(1);
  check('断开 2 号手柄被检测', vm.runInContext('Game.debug().gamepads.count', sandbox) === 1);
  run('players[0].x = 1; players[0].y = 1; players[1].x = COLS - 3; players[1].y = 1;');
  const p2x1 = T.players[1].x;
  pad1.axes[0] = -1; frames(8); pad1.axes[0] = 0; frames(1);
  check('单手柄重新驱动 P2', T.players[1].x < p2x1);
  const p1x1 = T.players[0].x;
  pad2.axes[0] = 1;
  frames(8);
  check('断开的手柄不再驱动 P1', Math.abs(T.players[0].x - p1x1) < 1e-9);

  // 键盘与手柄并存（P1 键盘 + P2 手柄）
  const p1y1 = T.players[0].y;
  T.keys['arrowdown'] = true; frames(8); T.keys['arrowdown'] = false; frames(1);
  check('键盘与手柄输入并存', T.players[0].y > p1y1);

  // 单人：① → P1
  T.startGame('1p');
T.confirmShop();
  frames(3);
  GI.injectPads([pad1]);
  frames(1);
  run(`
    for (let y = 1; y < 4; y++) for (let x = 1; x < 6; x++) if (Level.cell(x, y) === 2) Level.removeBrick(x, y);
    players[0].x = 1; players[0].y = 1;
  `);
  const s1y = T.players[0].y;
  pad1.axes[1] = 1; frames(8); pad1.axes[1] = 0; frames(1);
  check('单人模式手柄①驱动 P1', T.players[0].y > s1y);

  GI.injectPads(null);
  frames(1);
  check('清空注入后回到零手柄', vm.runInContext('Game.debug().gamepads.count', sandbox) === 0);
}

/* ---- 关前商店（购买入携带道具栏，最多 2 件） ---- */
section('关前商店');
{
  const shopCfg = vm.runInContext('({ SHOP_START_SCORE, SHOP_PRICES, MAX_BOMBS, CLOCK_TIME, BASE_SPEED, SPEED_STEP })', sandbox);
  T.startGame('1p');
  check('开局进入商店', T.game.state === 'shop');
  check('开局补给可买炸弹', T.players[0].score === shopCfg.SHOP_START_SCORE && T.shopCanBuy(T.players[0], 'B'));
  const before = T.players[0].score;
  check('购买炸弹进入携带栏（不立即生效）', T.buyShopItem(0, 'B')
    && T.players[0].items.length === 1 && T.players[0].items[0] === 'B'
    && T.players[0].maxBombs === 1
    && T.players[0].score === before - shopCfg.SHOP_PRICES.B);
  check('不重复携带同款', !T.shopCanBuy(T.players[0], 'B') && !T.buyShopItem(0, 'B'));
  check('第二件可携带', T.buyShopItem(0, 'F') && T.players[0].items.length === 2);
  check('携带栏满 2 件拒买', !T.shopCanBuy(T.players[0], 'S') && !T.buyShopItem(0, 'S'));
  T.confirmShop();
  check('开战不再自动生效', T.game.state === 'playing' && T.players[0].maxBombs === 1);
  key('e');
  check('E 键使用第一件道具', T.players[0].items.length === 1
    && T.players[0].items[0] === 'F' && T.players[0].maxBombs === 2);
  key('e');
  check('E 键用完第二件', T.players[0].items.length === 0 && T.players[0].range === 2);
  key('e');
  check('栏空再按使用键无效', T.players[0].items.length === 0 && T.players[0].range === 2);

  /* 满级拒买 + 时钟改为战斗中手动使用 */
  T.startGame('1p');
  T.players[0].maxBombs = shopCfg.MAX_BOMBS;
  check('满级拒买炸弹', !T.shopCanBuy(T.players[0], 'B') && !T.buyShopItem(0, 'B'));
  check('购买时钟入携带栏', T.buyShopItem(0, 'C') && T.players[0].items[0] === 'C');
  T.confirmShop();
  check('开战时钟不再自动冻结', T.game.freezeT === 0);
  key('e');
  check('战斗中使用时钟冻结', T.game.freezeT >= shopCfg.CLOCK_TIME - 0.01);

  /* 死亡不丢携带道具 */
  T.startGame('1p');
  T.buyShopItem(0, 'V');
  T.confirmShop();
  frames(5);
  run('players[0].invuln = 0; killPlayer(players[0]);');
  frames(120);
  check('死亡不丢携带道具', T.players[0].alive === true
    && T.players[0].items.length === 1 && T.players[0].items[0] === 'V');

  /* 踢弹默认自带：商店已移除拳套（不可购买） */
  T.startGame('1p');
  const shopOrder = vm.runInContext('SHOP_ORDER', sandbox);
  check('拳套移出商店（不可购买）',
    shopOrder.indexOf('K') < 0 && !T.shopCanBuy(T.players[0], 'K') && !T.buyShopItem(0, 'K'));

  /* 未用完的道具跨关保留 */
  T.startGame('1p');
  T.buyShopItem(0, 'C');
  T.confirmShop();
  frames(5);
  run(`
    enemies.forEach(e => { e.alive = false; e.dieT = 0.4; });
    Level.setExit(2, 1, true);
    if (Level.cell(2, 1) === 2) Level.removeBrick(2, 1);
    players[0].x = 2; players[0].y = 1;
  `);
  frames(200);
  check('过关进下一关商店', T.game.levelNo === 2 && T.game.state === 'shop');
  check('道具跨关保留', T.players[0].items.length === 1 && T.players[0].items[0] === 'C');

  /* 双人分账购买 + P2 的 R 键 */
  T.startGame('2p');
  const p2 = T.players[1].score;
  T.players[0].score = 0;
  check('不能花对方的分', !T.buyShopItem(0, 'F') && T.players[1].score === p2);
  T.players[0].score = shopCfg.SHOP_START_SCORE;
  check('双人各自购买入携带栏', T.buyShopItem(0, 'F') && T.buyShopItem(1, 'S')
    && T.players[0].items[0] === 'F' && T.players[1].items[0] === 'S');
  T.confirmShop();
  key('r');
  check('P2 R 键使用道具', T.players[1].items.length === 0 && T.players[1].speed > shopCfg.BASE_SPEED);
  key('r');
  check('P2 栏空后 R 无效', T.players[1].speed === shopCfg.BASE_SPEED + shopCfg.SPEED_STEP
    && T.players[1].items.length === 0 && T.players[0].items.length === 1);
}

/* ---- 选关解锁 + 起始关卡选择（打过才能选下一关） ---- */
section('选关解锁 + 起始关卡选择');
{
  const maxLv = vm.runInContext('MAX_LEVEL', sandbox);
  run("game.state = 'title'; showOverlay('title');");
  // 锁定：只解锁到第 3 关时，选不过 3
  vm.runInContext('Game.debug().setUnlocked(3)', sandbox);
  T.changeLevel(999);
  check('未解锁的关卡不能选（上限 = 已解锁数）', T.selLevel === 3);
  T.changeLevel(-999);
  check('changeLevel 回到 1', T.selLevel === 1);
  // 全解锁：恢复原有选关用例
  vm.runInContext('Game.debug().setUnlocked(' + maxLv + ')', sandbox);
  check('标题界面关卡初始为 1', T.selLevel === 1);
  key('arrowdown');
  check('↓ 起始关卡 +1', T.selLevel === 2);
  key('arrowup');
  check('↑ 起始关卡 -1', T.selLevel === 1);
  key('arrowup');
  check('关卡不低于 1', T.selLevel === 1);
  T.changeLevel(999);
  check('关卡不高于上限', T.selLevel === maxLv);
  T.changeLevel(-999);
  check('changeLevel 回到 1', T.selLevel === 1);
  key('s');
  check('W/S 也可调关卡', T.selLevel === 2);
  T.changeLevel(-1);
  T.changeLevel(3);
  key('enter');   // activateTitle → startGame
  check('按选定关卡开局', T.game.state === 'shop' && T.game.levelNo === 4);
  T.confirmShop();
  run('players[0].lives = 0; players[0].invuln = 0; killPlayer(players[0]);');
  frames(120);
  check('Game Over 回结算', T.game.state === 'over');
  key('enter');
  check('重开沿用所选起始关卡', T.game.state === 'shop' && T.game.levelNo === 4);
  T.confirmShop();
  T.changeLevel(-3);   // 归位，避免影响后续用例
}

/* ---- Boss 关（每 5 关一个：2×2 巨型怪 / 血条 / 吐子弹 / 专属竞技场 / 过关解锁） ---- */
section('Boss 关');
{
  // 上一段已把解锁上限设为 MAX_LEVEL；选第 5 关开局
  run("game.state = 'title'; showOverlay('title');");
  T.changeLevel(-999);
  T.changeLevel(4);
  check('选中第 5 关（Boss 关）', T.selLevel === 5 && run('isBossLevel(selLevel)'));
  T.startGame('1p');
  check('Boss 关先商店后开战', T.game.state === 'shop' && T.game.levelNo === 5);
  T.confirmShop();
  check('Boss 关专属战曲（boss 主题）', run('Bgm.theme') === 'boss');
  check('Boss 关不刷普通敌人', T.enemies.length === 0);
  check('Boss 已生成（第 5 关 = 6 血）', !!T.boss && T.boss.alive && T.boss.hp === 6 && T.boss.maxHp === 6);
  check('Boss 出生在内场中心（2×2 左上角 9,5）', T.boss.x === 9 && T.boss.y === 5);
  check('Boss 关出口开局隐藏', run('!Level.exit().revealed'));
  check('Boss 关竞技场：内场空 + 钢柱环',
    run('Level.cell(10, 6) === 0 && Level.cell(8, 3) === 1'));

  /* 冻结时钟做可控实验：Boss 不动，放炸弹炸它 */
  run(`
    game.freezeT = 999;
    players[0].x = 8; players[0].y = 5;      // 站 Boss 左侧（内场空地）
    players[0].invuln = 999;
    bombs.length = 0; flames.length = 0;
    placeBomb(players[0]);
  `);
  frames(140);
  check('炸弹爆炸扣 Boss 1 血', T.boss.hp === 5);
  check('冻结时 Boss 不移动', run('boss.x === 9 && boss.y === 5'));

  /* 直接伤害扣到残血，再一颗炸弹击败 */
  run('game.freezeT = 0;');
  run('damageBoss(0); damageBoss(0); damageBoss(0); damageBoss(0);');   // 5 → 1
  check('连续命中把 Boss 打到残血', T.boss.hp === 1 && T.boss.alive);
  const scoreBefore = T.players[0].score;
  run(`
    bombs.length = 0; flames.length = 0;
    players[0].x = 8; players[0].y = 5;
    placeBomb(players[0]);
  `);
  frames(140);
  check('爆炸击败 Boss', !T.boss.alive && T.boss.hp === 0);
  check('击败 Boss 加分（第 1 轮 5000）', T.players[0].score >= scoreBefore + 5000);
  check('Boss 死后出口显形', run('Level.exit().revealed'));
  check('Boss 被击败后战曲切回关卡旋律（playA）', run('Bgm.theme') === 'playA');

  /* 踩门过关 → 下一关普通关 + 解锁进度写入存档 */
  vm.runInContext('Game.debug().setUnlocked(5)', sandbox);   // 重置解锁上限，精确验证「过关解锁」
  run(`
    const ex = Level.exit();
    players[0].x = ex.tx; players[0].y = ex.ty;
  `);
  frames(10);
  check('Boss 关踩门过关', T.game.state === 'clear');
  frames(200);
  check('过关后进第 6 关（普通关）商店', T.game.levelNo === 6 && T.game.state === 'shop');
  check('过关解锁第 6 关', run('Game.debug().unlockedMax') === 6);
  check('解锁进度已持久化到 localStorage', store.get('bomber3d.progress.v1') === '6');
  run('unlockedMax = 1; loadProgress();');
  check('重读进度存档恢复解锁数', run('Game.debug().unlockedMax') === 6);
  check('商店 BGM 复播（shop 主题）', run('Bgm.theme') === 'shop');
  T.confirmShop();
  check('第 6 关是普通关（有敌人、无 Boss）', T.enemies.length > 0 && !T.boss && T.game.state === 'playing');
  check('普通关旋律 B（偶数关 playB 轮换）', run('Bgm.theme') === 'playB');

  /* 吐子弹与各类碰撞（重开一关 Boss 做子弹实验） */
  vm.runInContext('Game.debug().setUnlocked(' + vm.runInContext('MAX_LEVEL', sandbox) + ')', sandbox);
  run("game.state = 'title'; showOverlay('title');");
  T.changeLevel(-999);
  T.changeLevel(4);
  T.startGame('1p');
  T.confirmShop();
  frames(3);
  run('boss.fireT = 0;');
  frames(2);
  check('Boss 朝玩家吐子弹', T.bossBullets.length >= 1);

  // 子弹被钢柱挡住（掩体有效）
  run(`
    bossBullets.length = 0;
    boss.fireT = 999;    // 实验期间不再产生新弹
    bossBullets.push({ x: 7.5, y: 4.5, vx: -3, vy: 0, t: 0 });   // 向左飞向 (6,4) 钢柱
  `);
  frames(30);
  check('子弹撞钢柱消失（掩体有效）', T.bossBullets.length === 0 && run('Level.cell(6, 4) === 1'));

  // 子弹炸开软砖
  run(`
    Level.setBrick(7, 6);
    bossBullets.length = 0;
    bossBullets.push({ x: 7.5, y: 6.5, vx: -3, vy: 0, t: 0 });
  `);
  frames(20);
  check('子弹炸开软砖开路', run('Level.cell(7, 6) === 0') && T.bossBullets.length === 0);

  // 子弹命中玩家扣 1 格血
  run(`
    game.freezeT = 5;    // Boss 定住，排除接触伤害干扰
    players[0].x = 10; players[0].y = 8;
    players[0].invuln = 0; players[0].starT = 0; players[0].hp = 3;
    bossBullets.length = 0;
    bossBullets.push({ x: 10.5, y: 9.5, vx: 0, vy: -3, t: 0 });   // 向上飞向玩家
  `);
  frames(20);
  check('子弹命中玩家扣 1 格血', T.players[0].hp === 2 && T.bossBullets.length === 0);

  // 火焰摧毁子弹
  run(`
    players[0].x = 1; players[0].y = 1;
    flames.length = 0;
    flames.push({ tx: 8, ty: 6, t: 1 });
    bossBullets.length = 0;
    bossBullets.push({ x: 7.5, y: 6.5, vx: 3, vy: 0, t: 0 });
  `);
  frames(16);
  check('火焰摧毁子弹', T.bossBullets.length === 0);
  run('flames.length = 0; game.freezeT = 0;');

  // 超时 → Boss 狂暴（不刷 Pontan）
  run('game.timeLeft = 0.05;');
  frames(20);
  check('Boss 关超时触发狂暴', run('game.frenzy && boss.enraged'));
  check('狂暴不刷 Pontan', T.enemies.length === 0);
  check('狂暴切 Boss 狂暴变奏曲（bossRage）', run('Bgm.theme') === 'bossRage');

  // Boss 身体接触扣血；星星免疫且不反杀
  run(`
    game.freezeT = 999;
    players[0].x = boss.x + 0.5; players[0].y = boss.y + 0.5;   // 站进 Boss 占地
    players[0].invuln = 0; players[0].starT = 0; players[0].hp = 3;
  `);
  frames(3);
  check('Boss 身体接触扣 1 格血', T.players[0].hp === 2);
  run(`
    players[0].hp = 3; players[0].invuln = 0; players[0].starT = 5;
  `);
  frames(3);
  check('星星撞 Boss：不扣血也不反杀', T.players[0].hp === 3 && T.boss.alive && T.boss.hp === 6);
  run('game.freezeT = 0; players[0].starT = 0;');

  // Boss 关炸道具不刷怪
  run(`
    boss.x = 12; boss.y = 5; boss.tx = 12; boss.ty = 5;   // 把 Boss 挪离实验区
    droppedPowerups.length = 0;
    droppedPowerups.push({ tx: 8, ty: 8, type: 'G' });
    players[0].x = 8; players[0].y = 7;
    players[0].invuln = 999;
    bombs.length = 0; flames.length = 0;
    placeBomb(players[0]);
  `);
  frames(140);
  check('Boss 关炸道具不刷怪', T.enemies.length === 0 && T.droppedPowerups.length === 0);

  // 第 10 关 Boss：轮次 2 → 8 血、加分提升、换配色轮次
  vm.runInContext('Game.debug().setUnlocked(' + vm.runInContext('MAX_LEVEL', sandbox) + ')', sandbox);
  run("game.state = 'title'; showOverlay('title');");
  T.changeLevel(-999);
  T.changeLevel(9);
  T.startGame('1p');
  T.confirmShop();
  check('第 10 关 Boss = 轮次 2 · 8 血 · 7500 分',
    !!T.boss && T.boss.tier === 2 && T.boss.maxHp === 8 && T.boss.score === 7500);
}

/* ---- HTML / 交付检查 ---- */
section('交付检查');
const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const htmlIds = new Set([...html.matchAll(/id="([^"]+)"/g)].map(m => m[1]));
const missing = Object.keys(elements).filter(id => !id.startsWith('_') && !htmlIds.has(id));
check(`HTML 包含脚本引用的元素 ID（缺失: ${missing.join(',') || '无'}）`, missing.length === 0);
for (const f of logicFiles) {
  check(`HTML 引用脚本: js/${f}`, html.includes(`js/${f}`));
}
for (const f of ['bombers3d.js', 'effects3d.js', 'hud3d.js', 'scene.js', 'main.js']) {
  check(`HTML 引用 3D 脚本: js/${f}`, html.includes(`js/${f}`));
}
check('HTML 引用本地 Three.js', html.includes('lib/three.min.js'));
check('本地 Three.js 文件存在', fs.existsSync(path.join(__dirname, 'lib/three.min.js')));
check('AGENTS.md 存在', fs.existsSync(path.join(__dirname, 'AGENTS.md')));
check('README.md 存在', fs.readFileSync(path.join(__dirname, 'README.md'), 'utf8').length > 0);
{
  const models = fs.readFileSync(path.join(__dirname, 'js/bombers3d.js'), 'utf8');
  check('模型含新敌人 kind',
    ['dahl', 'kondoria', 'pass'].every(k => models.includes(k)));
  const audio = fs.readFileSync(path.join(__dirname, 'js/audio.js'), 'utf8');
  check('音效含新增方法',
    ['brick', 'detonate', 'freeze', 'pause', 'over', 'respawn', 'frenzy', 'bump', 'fuse',
      'pickupGold', 'pickupStar', 'pickupLife', 'pickupHeal', 'hurt', 'shopBuy',
      'spit', 'bossHit', 'bossDie'].every(n => audio.includes(n + '(')));
  check('BGM 七主题齐备（标题/商店/双关卡曲/紧急/Boss/狂暴）',
    ['title:', 'shop:', 'playA:', 'playB:', 'urgent:', 'boss:', 'bossRage:']
      .every(t => audio.includes(t)));
  check('BGM 编曲引擎含琶音/鼓组/回声总线与音名编译',
    ['arp', 'drums', 'hats', 'drumLane', 'noteHz', 'createDelay', 'StereoPanner']
      .every(t => audio.includes(t)));
  const sceneSrc = fs.readFileSync(path.join(__dirname, 'js/scene.js'), 'utf8');
  check('场景含 Boss / 子弹渲染接口',
    sceneSrc.includes('drawBossEntity') && sceneSrc.includes('drawBossBullet')
    && sceneSrc.includes('makeBossMesh'));
  check('模型含 Boss 巨型怪', models.includes('makeBossMesh') && models.includes('bossPalette'));
  check('Boss 五种造型按轮次差异化',
    ['makeBossGolem', 'makeBossBat', 'makeBossKraken', 'makeBossThorn', 'makeBossColossus']
      .every(n => models.includes(n)));
  check('道具徽章分形状分色底板（13 类样式齐备，不再一律白圆）',
    ['B', 'F', 'S', 'R', 'W', 'P', 'V', 'C', 'L', 'X', 'I', 'G', 'H']
      .every(t => models.includes(t + ': { shape:')));
  const gpSrc = fs.readFileSync(path.join(__dirname, 'js/gamepad.js'), 'utf8');
  check('手柄模块含双手柄与注入接口',
    gpSrc.includes('双手柄') && gpSrc.includes('injectPads') && gpSrc.includes('bombEdge')
    && gpSrc.includes('itemEdge'));
  const gameSrc = fs.readFileSync(path.join(__dirname, 'js/game.js'), 'utf8');
  check('BGM 切换统一走 syncBgm 调度（商店曲 / Boss 战曲 / 狂暴变奏 / 关卡轮换）',
    gameSrc.includes('function syncBgm') && gameSrc.includes("Bgm.play('shop')")
    && !gameSrc.includes("Bgm.play('play')"));
  check('HTML 含手柄提示节点', html.includes('id="gp-toast"') && html.includes('id="gp-tip"'));
  check('HTML 含关前商店', html.includes('id="ov-shop"') && html.includes('id="btn-shop-go"'));
  const css = fs.readFileSync(path.join(__dirname, 'style.css'), 'utf8');
  const shopCardRule = (css.match(/\.shop-card\s*\{[^}]*\}/) || [''])[0];
  const shopPanelsRule = (css.match(/\.shop-panels\s*\{[^}]*\}/) || [''])[0];
  check('商店卡片上限取战场高度', /max-height:\s*calc\(100% - \d+px\)/.test(shopCardRule));
  check('商店列表滚动不连锁页面', /overscroll-behavior:\s*contain/.test(shopPanelsRule));
}

/* ---- 3D 模型无头执行（最小 THREE 桩：玩家 / 8 敌人 / 5 Boss 造型 / 炸弹 / 出口真构建） ----
   捕捉模型层的引用错误与未定义方法；并验证 Boss 五造型按轮次差异化（formId 互异 + 循环） */
{
  class V3 { set(x, y, z) { this.x = x; this.y = y; this.z = z; } }
  class Euler { set(x, y, z) { this.x = x; this.y = y; this.z = z; } }
  class Obj3D {
    constructor() {
      this.position = new V3(); this.rotation = new Euler(); this.scale = new V3();
      this.children = []; this.userData = {}; this.visible = true;
    }
    add(o) { this.children.push(o); return this; }
  }
  class Group extends Obj3D {}
  class Mesh extends Obj3D { constructor(geo, mat) { super(); this.geometry = geo; this.material = mat; } }
  class Lambert { constructor(p) { Object.assign(this, { color: 0, emissive: 0 }, p); } }
  class Basic { constructor(p) { Object.assign(this, { color: 0 }, p); } }
  const geos = {};
  for (const c of ['SphereGeometry', 'BoxGeometry', 'ConeGeometry', 'CylinderGeometry',
    'TorusGeometry', 'RingGeometry', 'CircleGeometry', 'PlaneGeometry']) geos[c] = class {};
  const stubTHREE = { Group, Mesh, MeshLambertMaterial: Lambert, MeshBasicMaterial: Basic, DoubleSide: 2, ...geos };
  const ms = { THREE: stubTHREE, console };
  vm.createContext(ms);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'js', 'bombers3d.js'), 'utf8'), ms, { filename: 'bombers3d.js' });
  const B = vm.runInContext('Bombers3D', ms);
  let built = true, forms = [], cycleOk = false, contractOk = true;
  try {
    B.makePlayerMesh(0, false); B.makePlayerMesh(1, true);
    for (const k of ['ballom', 'onil', 'dahl', 'minvo', 'ovapi', 'kondoria', 'pass', 'pontan']) B.makeEnemyMesh(k);
    B.makeBombMesh(false); B.makeBombMesh(true); B.makeExitMesh();
    for (let t = 1; t <= 5; t++) {
      const u = B.makeBossMesh(t).userData;
      forms.push(u.formId);
      if (!(u.barY > 0 && Array.isArray(u.flashMats) && u.flashMats.length >= 2
        && u.bodyMat && typeof u.baseColor === 'number')) contractOk = false;
      if (!('footL' in u) || !('footR' in u)) contractOk = false;
    }
    cycleOk = B.makeBossMesh(6).userData.formId === forms[0]      // 第 6 轮循环回造型 1
           && B.makeBossMesh(12).userData.formId === forms[1];    // 第 12 轮循环回造型 2
  } catch (e) { built = false; console.error('  模型无头构建异常:', e && e.message); }
  check('模型无头构建成功（玩家 / 8 敌人 / 双形态炸弹 / 出口门）', built);
  check('Boss 五造型按轮次差异化且循环（formId 互异 + 第 6/12 轮回到 1/2）', built && new Set(forms).size === 5 && cycleOk);
  check('Boss 五造型渲染契约齐备（barY / flashMats / bodyMat / baseColor / footL·R）', built && contractOk);
}

console.log(`\n通过 ${pass} · 失败 ${fail}`);
process.exit(fail ? 1 : 0);
