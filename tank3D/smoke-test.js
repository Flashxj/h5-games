// 坦克大战 · 冒烟测试（Node 环境，无浏览器依赖）
// 运行: node smoke-test.js
// 第一部分：配置与关卡数据校验
// 第二部分：无头 DOM 模拟，驱动完整游戏流程

"use strict";

const fs = require("fs");
const path = require("path");

let pass = 0, fail = 0;
function check(name, cond) {
  if (cond) { pass++; }
  else { fail++; console.log("  ✗ " + name); }
}
function section(t) { console.log("== " + t + " =="); }

// ================= 第一部分：配置校验 =================
section("配置检查");

const cfgCode = fs.readFileSync(path.join(__dirname, "js/config.js"), "utf8");
const cfg = new Function(
  cfgCode + "\nreturn { CFG, STAGES, STAGE_META, STAGE_ENEMIES, stageEnemies, stageMap, stageDiff, bossHp, isBossStage, bossFightOf, stageMeta, mapPlayable, mapHasOpenLane };"
)();

const { CFG, STAGES, STAGE_META, STAGE_ENEMIES, stageEnemies, stageMap, stageDiff, bossHp, isBossStage, bossFightOf, stageMeta } = cfg;

check("共 36 张手工关卡", STAGES.length === 36);
check("关卡元数据 36 条", STAGE_META.length === 36);
check("敌人构成表 36 条", STAGE_ENEMIES.length === 36);

for (let s = 0; s < STAGES.length; s++) {
  const okDim = STAGES[s].length === 24 && STAGES[s].every(r => r.length === 24);
  check(`第 ${s + 1} 关地图 24x24`, okDim);
  const okChar = STAGES[s].every(r => /^[0-5]+$/.test(r));
  check(`第 ${s + 1} 关字符合法 (0-5)`, okChar);
}

check("关卡名称唯一", new Set(STAGE_META.map(m => m.name)).size === 36);
check("关卡名称非空", STAGE_META.every(m => m.name && m.sub));

for (let s = 0; s < STAGES.length; s++) {
  check(`第 ${s + 1} 关 Boss 标记正确`, isBossStage(s) === STAGE_META[s].boss);
  const total = STAGE_ENEMIES[s].reduce((a, [n]) => a + n, 0);
  const want = STAGE_META[s].boss ? 12 : 20;
  check(`第 ${s + 1} 关敌人合计 ${want}（实际 ${total}）`, total === want);
  check(`第 ${s + 1} 关敌人队列 = ${want}`, stageEnemies(s).length === want);
  const carriers = stageEnemies(s).filter(e => e.powerup).length;
  const wantCarriers = STAGE_META[s].boss ? 3 : (s >= 12 ? 4 : 3);
  check(`第 ${s + 1} 关道具携带者 ${wantCarriers} 个`, carriers === wantCarriers);
}

check("Boss 血量随关卡递增", bossHp(3) < bossHp(7) && bossHp(7) < bossHp(11) && bossHp(11) < bossHp(15) && bossHp(15) < bossHp(19));
check("手工 Boss 关索引", isBossStage(3) && isBossStage(7) && isBossStage(11) && isBossStage(15) && isBossStage(19));
check("战役后段与无尽 Boss 节奏", isBossStage(23) && isBossStage(27) && isBossStage(31) && isBossStage(35) && !isBossStage(36) && isBossStage(40) && isBossStage(45));
check("Boss 阶段血线与炮台参数", CFG.BOSS_PHASE2_HP === 2 / 3 && CFG.BOSS_PHASE3_HP === 1 / 3 && CFG.TURRET_HP === 4);
{
  const f4 = bossFightOf(3), f16 = bossFightOf(15), f36 = bossFightOf(35), fEnd = bossFightOf(40);
  check("第 4 关编制为 2 座炮台", !!f4 && f4.kind === 0 && f4.turrets2.length === 2);
  check("第 16 关编制多于第 4 关且含连续冲锋", !!f16 && f16.turrets2.length === 3 && f16.extras.indexOf("doubleCharge") >= 0);
  check("第 36 关含四向弹幕与齐射", !!f36 && f36.extras.indexOf("ring4") >= 0 && f36.extras.indexOf("volley") >= 0);
  check("无尽冲撞 Boss 有通用编制", !!fEnd && fEnd.kind === 0 && fEnd.turrets2.length >= 2);
  check("非 Boss 关无编制", bossFightOf(0) === null);
}

{
  let mono = true;
  for (let s = 1; s < 30; s++) {
    const a = stageDiff(s - 1), b = stageDiff(s);
    if (b.speed < a.speed - 1e-9 || b.fire < a.fire - 1e-9 || b.bullet < a.bullet - 1e-9) mono = false;
    if (b.think > a.think + 1e-9 || b.spawn > a.spawn + 1e-9) mono = false;
  }
  check("难度曲线随关卡单调上升", mono);
}

{
  const a = stageMap(36), b = stageMap(36);
  check("程序地图确定性生成", JSON.stringify(a) === JSON.stringify(b));
  check("程序地图 24x24", a.length === 24 && a.every(r => r.length === 24));
  check("程序地图字符合法", a.every(r => /^[0-5]+$/.test(r)));
  let allOk = true;
  for (let s = 36; s < 54; s++) {
    const g = stageMap(s);
    if (!(g.length === 24 && g.every(r => r.length === 24 && /^[0-5]+$/.test(r)))) allOk = false;
    if (!cfg.mapPlayable(g.map(r => r.split("").map(Number)))) allOk = false;
  }
  check("无尽模式 18 张程序地图全部合法且连通", allOk);
  check("无尽模式元数据", stageMeta(36).name.includes("无尽") && stageMeta(40).name.includes("领主"));
  check("无尽模式敌人队列补足 20", stageEnemies(36).length === 20);
  check("无尽 Boss 队列截断为 12", stageEnemies(40).length === 12);
  {
    const m = cfgCode.match(/const POWERUP_WEIGHTS = \{([\s\S]*?)\};/);
    const body = m ? m[1] : "";
    const num = (k) => {
      const hit = new RegExp(k + ":\\s*(\\d+)").exec(body);
      return hit ? +hit[1] : 0;
    };
    check("闪红掉落：火力权重大于加命和直升机", num("star") > num("life") && num("star") > num("heli") && num("helmet") > num("life"));
    check("破障已从掉落权重表移除", num("drill") === 0 && num("heli") > 0);
  }
}

for (let s = 0; s < STAGES.length; s++) {
  const grid = STAGES[s].map(r => r.split("").map(Number));
  check(`第 ${s + 1} 关出生点连通基地区域`, cfg.mapPlayable(grid));
  check(`第 ${s + 1} 关有不拆砖通路`, cfg.mapHasOpenLane(grid));
}

{
  const entSrc = fs.readFileSync(path.join(__dirname, "js/entities.js"), "utf8");
  check("道具种类含新扩展", /boot/.test(entSrc) && /heal/.test(entSrc) && /emp/.test(entSrc) && /heli/.test(entSrc) && /rapid/.test(entSrc));
  const kinds = ["star", "helmet", "bomb", "timer", "wall", "life", "boot", "heal", "emp", "heli", "rapid", "ship"];
  check("道具种类共 12 种", (entSrc.match(/POWERUP_KINDS\s*=\s*\[([\s\S]*?)\]/) || [])[1]
    ? kinds.every(k => entSrc.includes(`"${k}"`))
    : false);
  // 破障道具整体移除：逻辑层任何地方都不应再出现 drill（避免遗留死代码 / 幽灵道具）
  const gameSrc = fs.readFileSync(path.join(__dirname, "js/game.js"), "utf8");
  check("破障道具已移除（entities / game 无 drill）", !/"drill"/.test(entSrc) && !/"drill"/.test(gameSrc));
}

// ================= 第二部分：无头模拟 =================
section("无头模拟");

// ---- DOM / BOM 桩 ----
// 递归安全对象：任何属性访问返回可调用函数，任何调用返回自身
function makeSafe() {
  const safe = new Proxy(function () {}, {
    get(t, p) {
      if (p === Symbol.toPrimitive) return () => 0;
      return (...a) => safe;
    },
    set() { return true; },
    apply() { return safe; },
  });
  return safe;
}
const SAFE = makeSafe();

function makeCtxStub(board) {
  return new Proxy({}, {
    get(t, p) {
      if (p === "canvas") return board;
      if (p === Symbol.toPrimitive) return () => 0;
      return (...a) => SAFE; // createRadialGradient 等返回可继续链式调用的安全对象
    },
    set() { return true; },
  });
}

const requestedIds = new Set();
const elCache = new Map();
function makeEl(tag) {
  // classList 用集合记录，测试可断言 hidden / leaving 等状态类
  const classes = new Set();
  const el = {
    tagName: (tag || "div").toUpperCase(),
    style: {},
    dataset: {},
    children: [],
    textContent: "",
    innerHTML: "",
    width: 0,
    height: 0,
    classList: {
      add(...cs) { for (const c of cs) classes.add(c); },
      remove(...cs) { for (const c of cs) classes.delete(c); },
      toggle(c, force) {
        const on = force === undefined ? !classes.has(c) : !!force;
        if (on) classes.add(c); else classes.delete(c);
        return on;
      },
      contains(c) { return classes.has(c); },
    },
    addEventListener() {},
    removeEventListener() {},
    appendChild(c) { el.children.push(c); return c; },
    remove() {},
    setAttribute() {},
    querySelectorAll() { return []; },
    querySelector() { return null; },
    getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 100 }; },
    getContext() { return makeCtxStub(el); },
    setPointerCapture() {},
  };
  Object.defineProperty(el, "childElementCount", { get() { return el.children.length; } });
  return el;
}

const win = {
  listeners: {},
  addEventListener(type, cb) { (win.listeners[type] = win.listeners[type] || []).push(cb); },
  removeEventListener() {},
  dispatch(type, ev) {
    ev = ev || {};
    ev.preventDefault = ev.preventDefault || (() => {});
    for (const cb of (win.listeners[type] || [])) cb(ev);
  },
};

const store = {};
const localStorageStub = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
};

const documentStub = {
  getElementById(id) {
    requestedIds.add(id);
    if (!elCache.has(id)) elCache.set(id, makeEl("div"));
    return elCache.get(id);
  },
  createElement(tag) { return makeEl(tag); },
  querySelectorAll() { return []; },
  body: makeEl("body"),
};

// 时间与定时器
let fakeTime = 0;
let rafCb = null;
const timers = [];
let timerId = 0;
function setTimeoutStub(cb, ms) {
  timers.push({ id: ++timerId, cb, at: fakeTime + (ms || 0) });
  return timerId;
}
function clearTimeoutStub(id) {
  const i = timers.findIndex(t => t.id === id);
  if (i >= 0) timers.splice(i, 1);
}
function flushTimers() {
  for (;;) {
    const due = timers.filter(t => t.at <= fakeTime);
    if (!due.length) break;
    for (const t of due) {
      const i = timers.indexOf(t);
      if (i >= 0) timers.splice(i, 1);
      t.cb();
    }
  }
}
function rafStub(cb) { rafCb = cb; }
function step(ms) {
  fakeTime += ms;
  if (rafCb) rafCb(fakeTime);
  flushTimers();
}
function ticks(n) { for (let i = 0; i < n; i++) step(1000 / 60); }
function advance(ms) { fakeTime += ms; flushTimers(); } // 只推进时间不跑帧

// ---- 加载游戏代码（共享作用域）----
// 3D 版：逻辑脚本 + 无头 Render/FX 桩（WebGL 由浏览器侧 main.js 提供）
const files = ["js/config.js", "js/audio.js", "js/entities.js", "js/gamepad.js", "js/game.js"];
const viewFiles = ["js/main.js", "js/scene.js", "js/tanks3d.js", "js/effects3d.js", "js/hud3d.js"];
for (const f of files) check(`源文件存在: ${f}`, fs.existsSync(path.join(__dirname, f)));
for (const f of viewFiles) check(`3D 源文件存在: ${f}`, fs.existsSync(path.join(__dirname, f)));
let allExist = true;
for (const f of files) if (!fs.existsSync(path.join(__dirname, f))) allExist = false;

const stubFX = {
  reset() {}, update() {}, shakeOffset() { return { x: 0, y: 0 }; },
  drawUnder() {}, drawOver() {},
  sparks() {}, smoke() {}, ring() {}, debris() {}, explosion() {},
  muzzle() {}, hit() {}, track() {}, freezeAura() {}, beam() {}, text() {}, score() {}, shake() {},
  getTexts() { return []; },
  setMaxParticles() {},
};
const stubRender = {
  T: 1, ctx: null,
  init() {}, clear() {}, beginFrame() {}, endFrame() {},
  buildTerrain() {}, updateTile() {}, drawTerrain() {},
  drawTank() {}, drawTankEntity() {}, drawTurret() {}, drawMine() {}, drawBullet() {}, drawGrass() {},
  drawEagle() {}, drawPowerup() {}, drawMenuBg() {}, setRespawnHints() {},
};

let G = null, FXRef = null, AudioRef = null;
if (allExist) {
  const code = files.map(f => fs.readFileSync(path.join(__dirname, f), "utf8")).join("\n;\n");
  const run = new Function(
    "window", "document", "localStorage", "setTimeout", "clearTimeout", "requestAnimationFrame",
    "FX", "Render",
    code + "\n;window.__exports = { Game, CFG, FX, Render, AudioSys, GamepadInput, stageMap, stageEnemies, stageDiff, STAGES, STAGE_META, DIFFICULTY };"
  );
  let loadErr = false;
  try {
    win.Render = stubRender;
    win.FX = stubFX;
    run(win, documentStub, localStorageStub, setTimeoutStub, clearTimeoutStub, rafStub, stubFX, stubRender);
  } catch (e) {
    loadErr = true;
    console.log("  加载异常: " + e.message + "\n" + e.stack);
  }
  const ex = win.__exports;
  G = ex && ex.Game;
  FXRef = stubFX;
  AudioRef = ex && ex.AudioSys;
  check("模块全部加载无异常", !loadErr && !!G && !!FXRef);
}

if (G) {
  const key = (code, type) => win.dispatch(type || "keydown", { code });
  const up = (code) => win.dispatch("keyup", { code });
  const leaveShop = () => { if (G.debug().state === "shop") G.debug().confirmShop(); };
  const pastShopIntro = () => {
    leaveShop();
    if (G.debug().state === "intro") advance(1600);
  };
  const startPlay = (n) => {
    G.debug().startStage(n);
    pastShopIntro();
  };

  const originalStartBgm = AudioRef.startBgm;
  const originalStopBgm = AudioRef.stopBgm;
  const bgmStarts = [];
  AudioRef.startBgm = (name) => bgmStarts.push(name);
  AudioRef.stopBgm = () => {};

  // 3D 版由 main.js 调 Game.init；冒烟测试直接初始化
  G.init();
  ticks(5);
  check("初始状态为菜单", G.debug().state === "menu");
  check("启动即标题屏：body 带 menu-open（顶栏隐藏）", documentStub.body.classList.contains("menu-open"));

  const titleEl = () => elCache.get("board-stage-title");
  const ovIntro = () => elCache.get("ov-intro");
  const ovShop = () => elCache.get("ov-shop");

  // 菜单 → 战前商店 → 过场 → 战斗
  check("标题屏顶栏关卡名隐藏（行高常驻占位，不用 display）", titleEl().style.visibility === "hidden"
    && titleEl().style.display !== "none");
  key("Enter");
  check("回车进入第 1 关商店", G.debug().state === "shop" && G.debug().stage === 0);
  check("战前补给不提前播放关卡音乐", bgmStarts.length === 0);
  check("离开菜单：摘掉 menu-open，顶栏关卡名可见", !documentStub.body.classList.contains("menu-open")
    && titleEl().style.visibility === "visible");
  check("菜单→商店属遮罩间切换：商店不做 fadeIn（no-fade），菜单已隐藏", ovShop().classList.contains("no-fade")
    && elCache.get("ov-menu").classList.contains("hidden"));
  leaveShop();
  check("商店确认后进入过场", G.debug().state === "intro");
  check("确认补给后才播放关卡音乐", bgmStarts.length === 1 && bgmStarts[0] === "battle");
  check("过场遮罩切换：商店隐藏、横幅显示（自带 thinIn，不加 no-fade）且不带退场态", ovShop().classList.contains("hidden")
    && !ovIntro().classList.contains("hidden") && !ovIntro().classList.contains("no-fade")
    && !ovIntro().classList.contains("leaving"));
  check("横幅期间顶栏关卡名隐藏（横幅已有关卡名，不同屏重复）", titleEl().style.visibility === "hidden");
  advance(1600);
  check("过场结束进入战斗", G.debug().state === "play");
  check("战斗 HUD 只显示关卡名（关号由顶栏「关卡」stat 显示，不重复）", titleEl().textContent === "经典演武场"
    && elCache.get("hud-stage").textContent === "第 1 关"
    && titleEl().style.visibility === "visible");
  check("横幅淡出而非瞬间消失：进入战斗时带 leaving，淡完才隐藏", ovIntro().classList.contains("leaving")
    && !ovIntro().classList.contains("hidden"));
  advance(400);
  check("横幅淡出后隐藏", ovIntro().classList.contains("hidden") && !ovIntro().classList.contains("leaving"));
  AudioRef.startBgm = originalStartBgm;
  AudioRef.stopBgm = originalStopBgm;

  // 标准难度外围工事：两翼侧幕 + 二线砖幕（基地护墙保持经典布局）
  {
    const m = G.debug().map;
    check("标准难度外围侧幕", m[17][10] === 1 && m[17][11] === 1 && m[17][14] === 1 && m[17][15] === 1);
    check("标准难度外围二线幕", m[19][11] === 1 && m[19][12] === 1 && m[19][13] === 1 && m[19][14] === 1);
    check("标准难度基地经典护墙", m[22][12] === 1 && m[21][12] === 0 && m[23][11] === 1);
  }

  // 战斗模拟：敌人出生、玩家开火
  ticks(120);
  check("敌坦克已生成", G.debug().enemies.length > 0);
  key("Space");
  ticks(90);
  {
    const d = G.debug();
    const p1 = d.players[0];
    check("玩家开火产生子弹", !!p1 && (p1.bullets.length > 0 || d.firedBullet));
  }
  up("Space");

  // 前进 600 tick 稳定性
  // 智能敌军会向基地掘进：挂机模拟先给基地钢墙 + 玩家长效护盾，
  // 避免老鹰/玩家随机阵亡导致后续流程分叉（本段只验证无崩溃）
  {
    const m = G.debug().map;
    for (let x = 11; x <= 14; x++) m[22][x] = 2;
    for (let y = 23; y <= 24; y++) { m[y][11] = 2; m[y][14] = 2; }
    if (G.debug().players[0]) G.debug().players[0].shield = 100000;
  }
  let stable = true;
  try { ticks(600); } catch (e) { stable = false; console.log("  异常: " + e.message); }
  check("600 tick 无异常", stable);

  // 若模拟期间意外结束，重置到战斗状态再继续
  if (G.debug().state !== "play") {
    startPlay(1);
  }

  // 移动输入
  key("KeyD"); ticks(10);
  key("KeyA"); ticks(10);
  up("KeyA");
  check("方向输入无异常", true);

  // 清场 → 过关
  {
    const d = G.debug();
    d.spawnQueue.length = 0;
    for (const e of d.enemies) { e.alive = false; e.bullets.length = 0; e.dying = 0; }
    d.enemies.length = 0;
    ticks(10);
  }
  check("全灭敌人后过关", G.debug().state === "clear");
  advance(100);
  key("Enter");
  check("结算未完成时确认只快进", G.debug().state === "clear" && G.debug().stage === 0);
  key("Enter");
  check("快进后再确认进入下一关商店", G.debug().stage === 1 && G.debug().state === "shop");
  leaveShop();
  advance(1600);

  // 暂停 / 恢复
  ticks(30);
  key("KeyP");
  check("P 键暂停", G.debug().state === "paused");
  check("战斗→暂停：从场景淡入（无 no-fade）", !elCache.get("ov-pause").classList.contains("no-fade")
    && !elCache.get("ov-pause").classList.contains("hidden"));
  key("KeyP");
  check("P 键恢复", G.debug().state === "play");
  check("恢复时暂停遮罩淡出（leaving），淡完才隐藏", elCache.get("ov-pause").classList.contains("leaving")
    && !elCache.get("ov-pause").classList.contains("hidden"));
  advance(400);
  check("暂停遮罩淡出后隐藏", elCache.get("ov-pause").classList.contains("hidden")
    && !elCache.get("ov-pause").classList.contains("leaving"));
  // 淡出中途再次暂停：应取消淡出并重新显示
  key("KeyP"); key("KeyP"); key("KeyP");
  check("淡出中途再暂停", G.debug().state === "paused" && !elCache.get("ov-pause").classList.contains("leaving")
    && !elCache.get("ov-pause").classList.contains("hidden"));
  key("KeyP");

  // ---- Boss 关流程 ----
  startPlay(3);
  ticks(30);
  {
    const d = G.debug();
    d.spawnQueue.length = 0;
    for (const e of d.enemies) { e.alive = false; e.bullets.length = 0; e.dying = 0; }
    d.enemies.length = 0;
    ticks(10);
  }
  check("Boss 关出现警报", G.debug().bossWarnTimer > 0 || !!G.debug().boss);
  ticks(140);
  check("Boss 登场", !!G.debug().boss);
  ticks(120); // 等出生动画结束
  {
    const b = G.debug().boss;
    check("Boss 存活且有血量", !!b && b.hp > 0 && b.size === 2);
    let guard = 0;
    while (G.debug().boss && G.debug().boss.hp > 0 && guard++ < 200) {
      const bb = G.debug().boss;
      G.bulletHit({
        x: bb.cx + 1, y: bb.cy + 1, dir: 2, owner: "player",
        power: 1, speed: 0.1, dead: false,
      });
      ticks(1);
    }
    check("Boss 被连续命中后死亡", !G.debug().boss || G.debug().boss.hp <= 0);
    ticks(220); // 死亡动画 + 过关判定
    advance(200);
    check("击败 Boss 后过关", G.debug().state === "clear");
  }

  // ---- 战役最后一关 → 结局字幕（不进入下一关）----
  startPlay(35);
  ticks(20);
  {
    const d = G.debug();
    d.spawnQueue.length = 0;
    for (const e of d.enemies) { e.alive = false; e.bullets.length = 0; e.dying = 0; }
    d.enemies.length = 0;
    ticks(5);
  }
  {
    let guard = 0;
    while (!G.debug().boss && G.debug().state === "play" && guard++ < 240) ticks(1);
  }
  check("结局关 Boss 登场", !!G.debug().boss && G.debug().stage === 35);
  {
    let guard = 0;
    while (G.debug().boss && G.debug().boss.spawnFx > 0 && guard++ < 90) ticks(1);
    const b = G.debug().boss;
    if (b) b.hp = 1;
    if (b && b.spawnFx <= 0) {
      const gx = Math.floor(b.cx + 1), gy = Math.floor(b.cy + 1);
      const m = G.debug().map;
      if (m[gy] && m[gy][gx] !== undefined) m[gy][gx] = 0;
      G.bulletHit({
        x: b.cx + 1, y: b.cy + 1, dir: 2, owner: "player",
        power: 1, speed: 0.1, dead: false,
      });
    }
    guard = 0;
    while (G.debug().state === "play" && guard++ < 200) ticks(1);
    advance(200);
  }
  check("击败最后一关 Boss 后结算", G.debug().state === "clear" && G.debug().stage === 35);
  advance(100);
  key("Enter");
  check("结局关结算未完成时确认只快进", G.debug().state === "clear" && G.debug().stage === 35);
  key("Enter");
  check("最后一关确认后进入结局且不进下一关", G.debug().state === "ending" && G.debug().stage === 35);
  key("Enter");
  advance(3200);
  key("Enter");
  advance(3200);
  {
    let guard = 0;
    while (G.debug().state === "ending" && guard++ < 6) {
      key("Enter");
      advance(3200);
    }
  }
  check("结局字幕结束后回到菜单", G.debug().state === "menu");
  if (G.debug().state === "ending") G.debug().backToMenu();

  // ---- 基地被毁 → 游戏结束 ----
  startPlay(0);
  ticks(60);
  {
    const d = G.debug();
    G.bulletHit({ x: d.eagle.cx + 1, y: d.eagle.cy + 1, dir: 2, owner: "enemy", power: 1, speed: 0.1, dead: false });
    advance(900);
    ticks(10);
  }
  check("基地被毁后游戏结束", G.debug().state === "over");
  key("Enter");
  check("回车重开本关进商店", G.debug().state === "shop");
  leaveShop();
  check("商店后进入过场", G.debug().state === "intro");
  check("重开后基地之鹰复活", G.debug().eagle.dead === false);

  // ---- 关卡选择流程 ----
  G.debug().backToMenu();
  ticks(5);
  check("返回菜单", G.debug().state === "menu");
  key("ArrowDown"); key("ArrowDown"); key("Enter");
  check("打开关卡选择", G.debug().state === "stagesel");
  key("ArrowRight"); key("Enter");
  check("选择关卡后进入商店", G.debug().state === "shop" && G.debug().stage === 1);

  // ---- 砖墙耐久：完整砖 2 次命中，穿甲弹一发 ----
  G.debug().backToMenu();
  ticks(5);
  startPlay(0);
  {
    const m = G.debug().map;
    m[10][10] = 1;
    G.bulletHit({ x: 10.5, y: 10.5, dir: 2, owner: "player", power: 1, speed: 0.1, dead: false });
    check("砖墙第一次命中变为半毁砖", m[10][10] === 6);
    G.bulletHit({ x: 10.5, y: 10.5, dir: 2, owner: "player", power: 1, speed: 0.1, dead: false });
    check("半毁砖第二次命中被摧毁", m[10][10] === 0);
    m[10][10] = 1;
    G.bulletHit({ x: 10.5, y: 10.5, dir: 2, owner: "player", power: 2, speed: 0.1, dead: false });
    check("穿甲弹一发摧毁完整砖", m[10][10] === 0);
    m[10][10] = 2;
    G.bulletHit({ x: 10.5, y: 10.5, dir: 2, owner: "player", power: 1, speed: 0.1, dead: false });
    check("普通弹无法击穿钢墙", m[10][10] === 2);
  }

  // ---- 两人模式快速验证 ----
  G.debug().backToMenu();
  ticks(5);
  G.debug().startGame(2);
  pastShopIntro();
  ticks(60);
  {
    const d = G.debug();
    check("双人模式两名玩家", d.players.length === 2 && !!d.players[1] && d.players[1].alive);
  }
  let twoOk = true;
  try { ticks(300); } catch (e) { twoOk = false; console.log("  异常: " + e.message); }
  check("双人模式运行稳定", twoOk);

  // ---- 手柄支持（注入虚拟手柄，驱动真实游戏循环全链路）----
  section("手柄支持");
  const GI = win.__exports.GamepadInput;
  check("GamepadInput 模块存在", !!GI && typeof GI.poll === "function");

  if (GI) {
    // 虚拟手柄：标准映射 16 键 + 双摇杆
    const mkPad = (idx) => ({
      index: idx, id: "虚拟手柄 " + idx, connected: true, mapping: "standard",
      buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })),
      axes: [0, 0, 0, 0],
    });
    const press = (pad, i) => { pad.buttons[i].pressed = true; };
    const lift = (pad, i) => { pad.buttons[i].pressed = false; };

    check("无手柄环境安全降级", G.debug().gamepads.count === 0);

    // 早前各节存在“按下未释放”的键（KeyD / 方向键 / Enter 等），
    // 键盘优先级高于手柄，会盖掉手柄输入 —— 先全部清空
    for (const c of ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown",
                     "ArrowLeft", "ArrowRight", "Space", "Enter", "KeyP"]) up(c);
    ticks(1);

    G.debug().backToMenu();
    ticks(5);

    // 连接瞬间按住 A（浏览器要求按键后才上报手柄）：不应误触发菜单
    const pad1 = mkPad(0);
    press(pad1, 0);
    GI.injectPads([pad1]);
    ticks(1);
    check("手柄连接被检测", G.debug().gamepads.count === 1);
    check("连接帧按住的 A 不误触发菜单", G.debug().state === "menu" && G.debug().menuIdx === 0);
    lift(pad1, 0);
    ticks(1);

    // 十字键导航主菜单（每次松开后跑一帧，让轮询观察到释放）
    press(pad1, 13); ticks(1); lift(pad1, 13); ticks(1); // 十字键下
    check("十字键下移菜单选项", G.debug().menuIdx === 1);
    press(pad1, 12); ticks(1); lift(pad1, 12); ticks(1); // 十字键上
    check("十字键上移菜单选项", G.debug().menuIdx === 0);

    // 摇杆长按自动重复（0 → 1 → 2）
    pad1.axes[1] = 1; ticks(35); pad1.axes[1] = 0; ticks(1);
    check("摇杆长按自动重复导航", G.debug().menuIdx === 2);
    press(pad1, 12); ticks(1); lift(pad1, 12); ticks(1); // 上：选中双人合作
    check("选中双人合作选项", G.debug().menuIdx === 1);

    // A 确认 → 双人选关（不再直接开局）
    press(pad1, 0); ticks(1); lift(pad1, 0); ticks(1);
    check("A 键确认进入双人选关", G.debug().state === "stagesel");
    // 再 A 确认第 1 关
    press(pad1, 0); ticks(1); lift(pad1, 0); ticks(1);
    check("选关确认后进入商店", G.debug().state === "shop");
    leaveShop();
    check("商店后进入过场", G.debug().state === "intro");
    advance(1600);
    ticks(45); // 出生动画 30 帧 + 余量
    check("过场后进入战斗", G.debug().state === "play");
    check("双人选关开局为双人模式", G.debug().players.length === 2);

    // 1 号手柄 → P2：左摇杆移动（P1 交给键盘，手柄不挤占）
    const cx1 = G.debug().players[1].cx;
    const cx0 = G.debug().players[0].cx;
    pad1.axes[0] = 1; ticks(3); pad1.axes[0] = 0; ticks(1);
    check("左摇杆驱动 P2 右移", G.debug().players[1].cx > cx1);
    check("手柄①不影响键盘玩家的 P1", Math.abs(G.debug().players[0].cx - cx0) < 1e-9);

    // 1 号手柄 → P2：十字键移动（上）
    const cyP2 = G.debug().players[1].cy;
    press(pad1, 12); ticks(3); lift(pad1, 12); ticks(1);
    check("十字键驱动 P2 上移", G.debug().players[1].cy < cyP2);

    // 1 号手柄 → P2：A 开火
    press(pad1, 0); ticks(1); lift(pad1, 0); ticks(1);
    check("A 键开火", G.debug().firedBullet && G.debug().players[1].bullets.length > 0);

    // Start 暂停 → 暂停菜单导航 → Start 恢复
    press(pad1, 9); ticks(1); lift(pad1, 9); ticks(1);
    check("Start 键暂停", G.debug().state === "paused");
    check("暂停菜单默认选中继续", G.debug().pauseIdx === 0);
    press(pad1, 13); ticks(1); lift(pad1, 13); ticks(1);
    check("暂停菜单下移到重新本关", G.debug().pauseIdx === 1);
    press(pad1, 13); ticks(1); lift(pad1, 13); ticks(1);
    check("暂停菜单下移到返回菜单", G.debug().pauseIdx === 2);
    press(pad1, 13); ticks(1); lift(pad1, 13); ticks(1);
    check("暂停菜单循环回到继续", G.debug().pauseIdx === 0);
    press(pad1, 9); ticks(1); lift(pad1, 9); ticks(1);
    check("Start 键恢复", G.debug().state === "play");

    // 双手柄：①→P1 · ②→P2
    const pad2 = mkPad(1);
    GI.injectPads([pad1, pad2]);
    ticks(1);
    check("双手柄连接", G.debug().gamepads.count === 2);
    const cy0b = G.debug().players[0].cy;
    const cy1b = G.debug().players[1].cy;
    pad1.axes[1] = -1; ticks(3); pad1.axes[1] = 0; ticks(1);
    check("1 号手柄驱动 P1 上移", G.debug().players[0].cy < cy0b);
    pad2.axes[1] = -1; ticks(3); pad2.axes[1] = 0; ticks(1);
    check("2 号手柄驱动 P2 上移", G.debug().players[1].cy < cy1b);
    press(pad1, 0); ticks(1); lift(pad1, 0); ticks(1);
    check("1 号手柄 A 键给 P1 开火", G.debug().players[0].bullets.length > 0);
    press(pad2, 0); ticks(1); lift(pad2, 0); ticks(1);
    check("2 号手柄 A 键给 P2 开火", G.debug().players[1].bullets.length > 0);

    // 断开 2 号手柄：回到单手柄→P2，P1 改由键盘
    GI.injectPads([pad1]);
    ticks(1);
    check("断开 2 号手柄被检测", G.debug().gamepads.count === 1);
    const cxP2 = G.debug().players[1].cx;
    pad1.axes[0] = 1; ticks(3); pad1.axes[0] = 0; ticks(1);
    check("单手柄重新驱动 P2", G.debug().players[1].cx > cxP2);
    const cxP1 = G.debug().players[0].cx;
    pad2.axes[0] = 1; // 已断开手柄的输入应无效
    ticks(3);
    check("断开的手柄不再驱动 P1", Math.abs(G.debug().players[0].cx - cxP1) < 1e-9);

    // 键盘与手柄并存（P1 键盘 + P2 手柄）
    const cy1 = G.debug().players[0].cy;
    key("KeyW"); ticks(2); up("KeyW");
    check("键盘与手柄输入并存", G.debug().players[0].cy < cy1);

    // 清空注入 → 恢复真实轮询（Node 无 Gamepad API → 0）
    GI.injectPads(null);
    ticks(1);
    check("清空注入后回到零手柄", G.debug().gamepads.count === 0);
  }

  // ---- 新增功能：难度 / 流场 / Boss 差异化 / 排行榜 / 延时判负守卫 / 音频空安全 ----
  section("新增功能");
  {
    const AS = win.__exports.AudioSys;
    let audioSafe = true;
    try {
      AS.setVolume(0.5); AS.startBgm("battle"); AS.stopBgm();
      AS.startBgm("boss", 1); AS.setBossBgmTier(2); AS.setBossBgmTier(3); AS.setBossBgmTier(3); AS.stopBgm();
      AS.bossAppear(); AS.chargeWarn(); AS.chargeRush(); AS.summon(); AS.ringShot(); AS.hiScore();
      AS.fusion();
      AS.turretDeploy(); AS.turretDown();
      AS.enemyFire(); AS.clash(); AS.ice(); AS.splash(); AS.shopBuy(); AS.thaw(); AS.wallFade();
      AS.helmet(); AS.heal(); AS.boot(); AS.rapid(); AS.ship(); AS.timer(); AS.wall(); AS.emp();
    } catch (e) { audioSafe = false; console.log("  异常: " + e.message); }
    check("音频模块无头环境空安全", audioSafe);
    check("Boss BGM 换档无副作用", AS.bossBgmTier === 0);
  }

  G.debug().backToMenu();
  ticks(5);

  // 难度切换（键盘 ←→）
  key("ArrowRight");
  check("右方向键切难度到困难", G.debug().difficulty === "hard");
  key("ArrowLeft");
  check("左方向键切回标准", G.debug().difficulty === "normal");
  key("ArrowLeft");
  check("左方向键切到简单", G.debug().difficulty === "easy");

  // 难度作用于生命数
  G.debug().startGame(1);
  pastShopIntro();
  check("简单难度 5 条命", G.debug().players[0].lives === 5);
  check("流场已生成", G.debug().flowReady);

  // 简单难度外围工事：全幅前幕（两翼钢柱）+ 二线砖幕
  {
    const m = G.debug().map;
    check("简单难度外围钢柱", m[17][10] === 2 && m[17][15] === 2);
    check("简单难度外围全幅前幕", m[17][11] === 1 && m[17][12] === 1 && m[17][13] === 1 && m[17][14] === 1);
    check("简单难度外围二线幕", m[19][12] === 1 && m[19][13] === 1);
    check("简单难度基地经典护墙", m[22][11] === 1 && m[21][12] === 0 && m[23][11] === 1);
  }

  // 流场寻路：方向场的确定性断言（选取距离严格递减的单元格，避开 BFS 等距平局）
  check("流场：基地护墙上方直取（下）", G.debug().flowDirAt(13, 21) === 2);
  check("流场：玩家出生点绕向基地（右）", G.debug().flowDirAt(8, 24) === 1);
  check("流场：基地右侧绕回（左）", G.debug().flowDirAt(20, 24) === 3);

  // 流场寻路：行为断言（AI 决策含随机性，验证敌人离开出生区移动）
  ticks(400);
  check("敌军离开出生区展开", G.debug().enemies.some(e => e.cy > 1.4 || e.cx < 7.6 || e.cx > 16.4));

  // 延时判负不跨状态泄漏：玩家全灭后立刻回菜单，定时器应作废
  {
    const d = G.debug();
    d.players[0].shield = 0;
    d.players[0].lives = 1;
    d.players[0].hp = 1;
    G.bulletHit({
      x: d.players[0].cx + 0.5, y: d.players[0].cy + 0.5, dir: 2,
      owner: "enemy", power: 1, speed: 0.1, dead: false,
    });
    G.debug().backToMenu();
    advance(1200);
    check("全军覆没判定不弹到菜单上", G.debug().state === "menu");
  }

  // 玩家多格 HP：未扣完血量不掉命
  {
    G.debug().startGame(1);
    pastShopIntro();
    const d = G.debug();
    const p = d.players[0];
    p.shield = 0;
    p.spawnFx = 0;
    p.maxHp = 3;
    p.hp = 3;
    const livesBefore = p.lives;
    G.bulletHit({
      x: p.cx + 0.5, y: p.cy + 0.5, dir: 2,
      owner: "enemy", power: 1, speed: 0.1, dead: false,
    });
    check("玩家受伤扣血", p.hp === 2 && p.alive);
    check("扣血不掉命", p.lives === livesBefore);
    G.debug().backToMenu();
    ticks(5);
  }

  // 过关各 +1 命
  {
    G.debug().startGame(1);
    pastShopIntro();
    const before = G.debug().players[0].lives;
    const d = G.debug();
    d.spawnQueue.length = 0;
    for (const e of d.enemies) { e.alive = false; e.bullets.length = 0; e.dying = 0; }
    d.enemies.length = 0;
    ticks(5);
    check("过关后状态为 clear", G.debug().state === "clear");
    check("过关我方 +1 命", G.debug().players[0].lives === before + 1);
    G.debug().backToMenu();
    ticks(5);
  }

  // 双人借命：P1 无剩余命时可消耗 P2 的命重生
  {
    G.debug().startGame(2);
    pastShopIntro();
    const d = G.debug();
    d.players[0].shield = 0;
    d.players[0].spawnFx = 0;
    d.players[0].hp = 1; // 一击致死 → 向 P2 借命
    d.players[0].lives = 1; // 死后无库存 → 向 P2 借命
    d.players[0].alive = true;
    d.players[1].lives = 3;
    const p2Before = d.players[1].lives;
    G.bulletHit({
      x: d.players[0].cx + 0.5, y: d.players[0].cy + 0.5, dir: 2,
      owner: "enemy", power: 1, speed: 0.1, dead: false,
    });
    check("借命后队友生命 -1", d.players[1].lives === p2Before - 1);
    check("借命后未立刻判负", G.debug().state === "play");
    // 等重生计时结束（需处于 play 才会扣复活计时）
    ticks(CFG.RESPAWN_DELAY + 5);
    check("借命后 P1 重生", G.debug().players[0].alive === true);
    check("重生后血量回满", G.debug().players[0].hp === G.debug().players[0].maxHp);
    G.debug().backToMenu();
    ticks(5);
  }

  // 困难难度 = 经典单层薄墙
  key("ArrowRight");
  check("右方向键切回标准", G.debug().difficulty === "normal");
  key("ArrowRight");
  check("右方向键切到困难", G.debug().difficulty === "hard");
  G.debug().startGame(1);
  pastShopIntro();
  {
    const m = G.debug().map;
    check("困难难度外围轻工事", m[19][12] === 1 && m[19][13] === 1 && m[17][11] === 0);
    check("困难难度基地经典护墙", m[22][11] === 1 && m[21][12] === 0 && m[23][11] === 1);
  }
  G.debug().backToMenu();
  ticks(5);
  key("ArrowLeft");
  key("ArrowLeft");
  check("切回简单难度", G.debug().difficulty === "easy");

  // Boss 差异化：第 4 关冲撞型 + 冲锋状态机
  startPlay(3);
  {
    const d = G.debug();
    d.spawnQueue.length = 0;
    for (const e of d.enemies) { e.alive = false; e.bullets.length = 0; e.dying = 0; }
    d.enemies.length = 0;
    ticks(150);
  }
  {
    const b = G.debug().boss;
    check("第 4 关 Boss 为冲撞型", !!b && b.bossKind === 0);
    if (b) {
      ticks(80); // 出生动画
      const b2 = G.debug().boss;
      if (b2) {
        b2.bossChargeTimer = 1;
        ticks(2);
        check("冲锋进入预警状态", G.debug().boss.chargeState === 1);
        ticks(60);
        check("预警结束进入冲刺", G.debug().boss.chargeState === 2);
        const cy0 = G.debug().boss.cy;
        ticks(20);
        const b3 = G.debug().boss;
        check("冲刺中 Boss 高速逼近", !!b3 && (b3.cy > cy0 || b3.chargeState === 0));
      }
    }
  }

  // Boss 差异化：第 8 关召唤型 + 增援
  G.debug().backToMenu();
  ticks(5);
  startPlay(7);
  {
    const d = G.debug();
    d.spawnQueue.length = 0;
    for (const e of d.enemies) { e.alive = false; e.bullets.length = 0; e.dying = 0; }
    d.enemies.length = 0;
    ticks(150);
  }
  {
    const b = G.debug().boss;
    check("第 8 关 Boss 为召唤型", !!b && b.bossKind === 1);
    ticks(80); // 等出生动画结束（spawnFx 期间 bossAI 不动作）
    const b2 = G.debug().boss;
    if (b2) {
      const before = G.debug().enemies.length;
      b2.bossSummonTimer = 1;
      ticks(3);
      check("召唤型 Boss 召唤增援", G.debug().enemies.length > before);
    }
  }

  // Boss 差异化：第 12 关弹幕型 + 旋转弹幕
  G.debug().backToMenu();
  ticks(5);
  startPlay(11);
  {
    const d = G.debug();
    d.spawnQueue.length = 0;
    for (const e of d.enemies) { e.alive = false; e.bullets.length = 0; e.dying = 0; }
    d.enemies.length = 0;
    ticks(150);
  }
  {
    const b = G.debug().boss;
    check("第 12 关 Boss 为弹幕型", !!b && b.bossKind === 2);
    ticks(80); // 等出生动画结束
    const b2 = G.debug().boss;
    if (b2) {
      // 挪到场地中央再触发：Boss 位于顶部时朝上弹幕会立刻撞边界自灭，断言不稳定
      b2.cx = 12; b2.cy = 12;
      b2.bossRingTimer = 1;
      ticks(15);
      check("弹幕型 Boss 释放旋转弹幕", !!G.debug().boss && G.debug().boss.bullets.length > 0);
    }
  }

  // Boss 分层：二层刷炮台、可击毁、三层狂暴、清场拆炮、死后清空
  G.debug().backToMenu();
  ticks(5);
  startPlay(3);
  {
    const d = G.debug();
    d.spawnQueue.length = 0;
    for (const e of d.enemies) { e.alive = false; e.bullets.length = 0; e.dying = 0; }
    d.enemies.length = 0;
    ticks(150);
    let guard = 0;
    while (G.debug().boss && G.debug().boss.spawnFx > 0 && guard++ < 90) ticks(1);
  }
  {
    const b = G.debug().boss;
    check("第 4 关一层无炮台", !!b && b.phase === 1 && G.debug().turrets.filter(u => u.alive).length === 0);
    if (b) {
      b.cx = 12; b.cy = 1; b.chargeState = 0;
      b.hp = Math.floor(b.maxHp * 2 / 3);
      G.bulletHit({ x: b.cx + 1, y: b.cy + 1, dir: 2, owner: "player", power: 1, speed: 0.1, dead: false });
      const live = G.debug().turrets.filter(u => u.alive);
      check("血量进入二层后刷出炮台", G.debug().boss.phase === 2 && live.length === 2);
      if (live[0]) {
        const u = live[0];
        u.spawnFx = 0;
        const hp0 = u.hp;
        G.bulletHit({ x: u.cx + 0.5, y: u.cy + 0.5, dir: 0, owner: "player", power: 2, speed: 0.1, dead: false });
        check("穿甲弹可伤害炮台", !u.alive || u.hp === hp0 - 2);
        let guard = 0;
        while (u.alive && guard++ < 6) {
          G.bulletHit({ x: u.cx + 0.5, y: u.cy + 0.5, dir: 0, owner: "player", power: 2, speed: 0.1, dead: false });
        }
        check("炮台可被击毁", !u.alive);
      }
      const b2 = G.debug().boss;
      if (b2) {
        b2.hp = Math.floor(b2.maxHp / 3);
        G.bulletHit({ x: b2.cx + 1, y: b2.cy + 1, dir: 2, owner: "player", power: 1, speed: 0.1, dead: false });
        check("血量进入三层并狂暴", !!G.debug().boss && G.debug().boss.phase === 3);
      }
      for (const u of G.debug().turrets) u.spawnFx = 0;
      const p = G.debug().players[0];
      if (p) p.spawnFx = 0;
      if (p && G.debug().turrets.some(u => u.alive)) {
        p.bag = ["bomb"];
        G.debug().useBagItem(0);
        check("清场炸掉剩余炮台", G.debug().turrets.every(u => !u.alive));
      } else {
        check("清场炸掉剩余炮台", false);
      }
    }
  }

  // 第 16 关编制与第 4 关不同
  G.debug().backToMenu();
  ticks(5);
  startPlay(15);
  {
    const d = G.debug();
    d.spawnQueue.length = 0;
    for (const e of d.enemies) { e.alive = false; e.bullets.length = 0; e.dying = 0; }
    d.enemies.length = 0;
    ticks(150);
    let guard = 0;
    while (G.debug().boss && G.debug().boss.spawnFx > 0 && guard++ < 90) ticks(1);
  }
  {
    const b = G.debug().boss;
    if (b) {
      b.cx = 12; b.cy = 1; b.chargeState = 0;
      b.hp = Math.floor(b.maxHp * 2 / 3);
      G.bulletHit({ x: b.cx + 1, y: b.cy + 1, dir: 2, owner: "player", power: 1, speed: 0.1, dead: false });
    }
    check("第 16 关二层刷出 3 座炮台", G.debug().turrets.filter(u => u.alive).length === 3);
  }

  // 排行榜：游戏结束时记录
  G.debug().backToMenu();
  ticks(5);
  startPlay(0);
  {
    const d = G.debug();
    G.bulletHit({ x: d.eagle.cx + 1, y: d.eagle.cy + 1, dir: 2, owner: "enemy", power: 1, speed: 0.1, dead: false });
    advance(900);
  }
  check("基地被毁结算游戏结束", G.debug().state === "over");
  {
    let scores = [];
    let ok = false;
    try { scores = JSON.parse(store["tank3d_scores"] || "[]"); } catch (e) {}
    if (scores.length >= 1) {
      const s = scores[0];
      ok = typeof s.score === "number" && s.who && s.stage > 0 && ["easy", "normal", "hard"].includes(s.diff);
    }
    check("排行榜已记录且字段完整", ok);
    check("排行榜按分数降序", scores.every((s, i) => i === 0 || scores[i - 1].score >= s.score));
  }
  key("Enter");
  pastShopIntro();
  check("回车重开后回到战斗", G.debug().state === "play");

  // DIFFICULTY 含 maxHp
  {
    const D = win.__exports.DIFFICULTY;
    check("难度含玩家 maxHp", D.easy.maxHp === 3 && D.normal.maxHp === 3 && D.hard.maxHp === 2);
    check("CFG.PLAYER_MAX_HP", win.__exports.CFG.PLAYER_MAX_HP === 3);
  }

  // ---- 画质固定最高 ----
  section("画质");
  {
    const sceneSrc = fs.readFileSync(path.join(__dirname, "js/scene.js"), "utf8");
    const gameSrc = fs.readFileSync(path.join(__dirname, "js/game.js"), "utf8");
    check("scene 固定画质且实例化地形", /qualitySettings\s*\(/.test(sceneSrc) && /shadowMapSize:\s*1024/.test(sceneSrc) && /InstancedMesh/.test(sceneSrc));
    check("scene 无画质切换 API", !/setQuality\s*\(/.test(sceneSrc) && !/getQuality\s*\(/.test(sceneSrc));
    check("game 无画质切换", !/setQualityKey|cycleQuality|tank3d_quality/.test(gameSrc));
    check("scene 水面索引列表", /waterList/.test(sceneSrc));
    check("debug 无 quality API", G.debug().quality === undefined && typeof G.debug().setQuality !== "function");
  }

  // ---- 冰面滑行 ----
  section("冰面滑行");
  {
    G.debug().backToMenu();
    ticks(5);
    startPlay(0);
    const d = G.debug();
    const p = d.players[0];
    const m = d.map;
    // 铺一条水平冰道（避开边框），清空阻挡
    for (let x = 4; x <= 18; x++) {
      m[10][x] = 5;
      m[11][x] = 5;
      m[9][x] = 0;
      m[12][x] = 0;
    }
    p.cx = 6; p.cy = 10; p.dir = 1; p.slideDir = 1; p.spawnFx = 0; p.shield = 999;
    p.alive = true;
    // 清掉挡路敌军，但保留一只远端占位敌 + 队列，避免误触发过关
    for (const e of d.enemies) { e.alive = false; e.bullets.length = 0; }
    d.enemies.length = 0;
    d.spawnQueue.length = 0;
    d.spawnQueue.push({ type: 1, powerup: false });
    d.enemies.push({
      kind: "e1", type: 1, alive: true, cx: 20, cy: 2, dir: 2, size: 1,
      spawnFx: 999999, shield: 0, bullets: [], hp: 1, maxHp: 1, slideDir: -1,
      updateBullets() {}, fire() { return false; },
      isEnemy() { return true; }, isPlayer() { return false; },
    });
    // 松开可能残留的方向键
    ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].forEach(up);
    check("中心格判定在冰上", d.onIce(p) === true);
    check("仍在战斗态（防误过关）", d.state === "play");
    const x0 = p.cx;
    // 无按键：仅靠 slideDir 惯性
    ticks(40);
    check("冰面无输入仍向右滑动", G.debug().state === "play" && p.cx > x0 + 0.5);
    // 撞钢墙应停滑（整列加厚，防止边缘蹭缝）
    const wallX = Math.min(22, Math.floor(p.cx) + 2);
    for (let y = 8; y <= 13; y++) m[y][wallX] = 2;
    ticks(80);
    check("撞墙后停止滑行", p.slideDir < 0);
    const xStop = p.cx;
    ticks(20);
    check("停滑后不再前进", Math.abs(p.cx - xStop) < 0.01);
    // 出冰面清惯性
    p.cx = 8; p.cy = 10; p.dir = 1; p.slideDir = 1;
    for (let x = 4; x <= 18; x++) { m[10][x] = 0; m[11][x] = 0; }
    ticks(5);
    check("离冰后清除惯性", p.slideDir < 0);
  }

  // ---- 一格通道通过性（紧碰撞 + 转角磁吸，避免缩盒穿模）----
  section("通道通过");
  {
    check("碰撞内缩仅浮点容差", CFG.HITBOX_INSET > 0 && CFG.HITBOX_INSET <= 0.06);
    check("转角磁吸侧滑配置", CFG.ASSIST_NUDGE >= 0.18 && CFG.ASSIST_RANGE >= 0.35);
    G.debug().backToMenu();
    ticks(5);
    startPlay(0);
    const d = G.debug();
    const p = d.players[0];
    const m = d.map;
    // 竖直一格通道：左右砖墙，中间空列；偏位后靠磁吸侧滑对齐再穿过
    for (let y = 4; y <= 16; y++) {
      for (let x = 8; x <= 12; x++) m[y][x] = 0;
      m[y][9] = 1;
      m[y][11] = 1;
    }
    for (const e of d.enemies) { e.alive = false; e.bullets.length = 0; }
    d.enemies.length = 0;
    d.spawnQueue.length = 0;
    d.spawnQueue.push({ type: 1, powerup: false });
    d.enemies.push({
      kind: "e1", type: 1, alive: true, cx: 20, cy: 2, dir: 2, size: 1,
      spawnFx: 999999, shield: 0, bullets: [], hp: 1, maxHp: 1, slideDir: -1,
      updateBullets() {}, fire() { return false; },
      isEnemy() { return true; }, isPlayer() { return false; },
    });
    ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].forEach(up);
    p.alive = true;
    p.spawnFx = 0;
    p.shield = 999;
    p.slideDir = -1;
    p.cx = 10.28;
    p.cy = 5;
    p.dir = 2;
    const y0 = p.cy;
    key("KeyS");
    ticks(90);
    up("KeyS");
    check("偏位仍能磁吸入一格通道", p.cy > y0 + 2.5 && Math.abs(p.cx - 10) < 0.08);
    check("通道测试后仍在战斗", d.state === "play");
  }

  // ---- 关前商店 / 背包道具 ----
  section("关前商店");
  {
    const prices = win.__exports.CFG.SHOP_PRICES;
    check("商店价格表齐全", !!prices && prices.heal === 800 && prices.life === 3000 && prices.bomb === 2500);
    check("背包格数配置", win.__exports.CFG.BAG_SLOTS === 2);
    check("开局补给分", win.__exports.CFG.SHOP_START_SCORE === 2000);
    G.debug().backToMenu();
    ticks(5);
    G.debug().startStage(0);
    check("开局进入商店", G.debug().state === "shop");
    const p = G.debug().players[0];
    check("第一关自带补给分", p.score === 2000);
    p.score = 5000;
    check("买维修扣分入包", G.debug().buyShopItem(0, "heal") === true && p.score === 4200 && p.bag[0] === "heal");
    check("买护盾入第二格", G.debug().buyShopItem(0, "helmet") === true && p.bag.length === 2);
    check("满包拒绝购买", G.debug().buyShopItem(0, "boot") === false && p.bag.length === 2);
    check("满包拒绝购买其他道具", G.debug().buyShopItem(0, "star") === false && p.bag.length === 2);
    pastShopIntro();
    check("商店后进入战斗", G.debug().state === "play");
    p.spawnFx = 0;
    const scoreBefore = p.score;
    check("F 键使用队首道具", G.debug().useBagItem(0) === true && p.bag.length === 1 && p.bag[0] === "helmet");
    check("商店道具不加拾取分", p.score === scoreBefore);
    check("HP 已修复", p.hp === p.maxHp);
    key("KeyF");
    ticks(2);
    up("KeyF");
    check("键盘 F 再消一格", p.bag.length === 0);

    // 双人分栏：P1/P2 各自购买
    G.debug().backToMenu();
    ticks(5);
    G.debug().startGame(2);
    check("双人开局进商店", G.debug().state === "shop");
    const d2 = G.debug();
    check("双人商店两名玩家", d2.players.length === 2);
    d2.players[0].score = 2000;
    d2.players[1].score = 2000;
    d2.players[0].bag = [];
    d2.players[1].bag = [];
    check("P1 独立购买", G.debug().buyShopItem(0, "helmet") === true && d2.players[0].bag[0] === "helmet");
    check("P2 独立购买", G.debug().buyShopItem(1, "boot") === true && d2.players[1].bag[0] === "boot");
    check("互不挤占背包", d2.players[0].bag.length === 1 && d2.players[1].bag.length === 1);
    check("互不扣对方分", d2.players[0].score === 1000 && d2.players[1].score === 1000);
    const t3src = fs.readFileSync(path.join(__dirname, "js/tanks3d.js"), "utf8");
    check("战场道具图标导出给商店", /powerupIconURL/.test(t3src) && /drawPowerupIcon/.test(t3src));

    // 双手柄各自买：商店 ①→P1 / ②→P2
    {
      const GI = win.__exports.GamepadInput;
      const mkPad = (idx) => ({
        index: idx, id: "虚拟手柄 " + idx, connected: true, mapping: "standard",
        buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })),
        axes: [0, 0, 0, 0],
      });
      const press = (pad, i) => { pad.buttons[i] = { pressed: true, value: 1 }; };
      const lift = (pad, i) => { pad.buttons[i] = { pressed: false, value: 0 }; };
      const pad1 = mkPad(0), pad2 = mkPad(1);
      d2.players[0].score = 2000; d2.players[1].score = 2000;
      d2.players[0].bag = []; d2.players[1].bag = [];
      GI.injectPads([pad1, pad2]);
      ticks(1); // 连接帧吞边沿
      press(pad1, 0); ticks(1); lift(pad1, 0); ticks(1); // A → P1 买选中项（默认 heal）
      check("手柄①可为 P1 购买", d2.players[0].bag.length === 1 && d2.players[0].score < 2000);
      press(pad2, 0); ticks(1); lift(pad2, 0); ticks(1);
      check("手柄②可为 P2 购买", d2.players[1].bag.length === 1 && d2.players[1].score < 2000);
      GI.injectPads(null);
      ticks(1);
    }
    G.debug().confirmShop();
    advance(1600);
  }

  // ---- 商店布局：卡片不超出战场、光标按网格列数移动、开战时页面滚动复位 ----
  section("商店布局");
  {
    // 页面滚动复位：用计数桩替代 window.scrollTo
    let scrollCalls = 0;
    win.scrollTo = () => { scrollCalls++; };
    G.debug().backToMenu();
    ticks(5);
    check("回菜单时复位页面滚动", scrollCalls >= 1);

    // 单人 6 列：W/S 上下移动 6 格，A/D 左右移动 1 格
    scrollCalls = 0;
    G.debug().startGame(1);
    check("单人商店列数 6", G.debug().shopCols() === 6);
    check("进商店时复位页面滚动", scrollCalls >= 1 && G.debug().state === "shop");
    key("KeyS");
    check("单人 S 下移一整行（6 格）", G.debug().shopSel[0] === 6);
    key("KeyD");
    check("D 右移一格", G.debug().shopSel[0] === 7);
    key("KeyW"); key("KeyA");
    check("W 上移一行、A 左移一格", G.debug().shopSel[0] === 0);
    key("KeyS"); key("KeyA");
    check("第 2 行 A 左移一格", G.debug().shopSel[0] === 5);
    key("KeyW");
    check("首行 W 夹到 0", G.debug().shopSel[0] === 0);
    key("KeyS"); key("KeyS");
    check("末行 S 夹到最后一个道具", G.debug().shopSel[0] === 11);
    key("KeyD");
    check("末尾 D 夹住不越界", G.debug().shopSel[0] === 11);
    key("KeyW"); key("KeyD"); key("KeyD");
    check("回到第 2 行第 2 格（下标 7 = 钢墙）", G.debug().shopSel[0] === 7);
    const ps = G.debug().players[0];
    ps.score = 9000; ps.bag = [];
    key("Space");
    check("空格购买当前光标道具", ps.bag[0] === "wall" && ps.score === 9000 - win.__exports.CFG.SHOP_PRICES.wall);
    scrollCalls = 0;
    G.debug().confirmShop();
    check("开战时复位页面滚动", scrollCalls >= 1 && G.debug().state === "intro");
    advance(1600);

    // 双人 4 列：P1 与 P2 各自按列数移动
    G.debug().backToMenu();
    ticks(5);
    G.debug().startGame(2);
    check("双人商店列数 4", G.debug().shopCols() === 4 && G.debug().state === "shop");
    key("KeyS");
    check("双人 P1 S 下移 4 格", G.debug().shopSel[0] === 4);
    key("ArrowDown");
    check("双人 P2 ↓ 下移 4 格", G.debug().shopSel[1] === 4 && G.debug().shopSel[0] === 4);
    key("ArrowRight");
    check("双人 P2 → 右移一格", G.debug().shopSel[1] === 5);
    G.debug().confirmShop();
    advance(1600);
    delete win.scrollTo;

    // 样式约束：商店卡片以战场高度为上限，内部滚动不连锁到页面
    const css = fs.readFileSync(path.join(__dirname, "style.css"), "utf8");
    const shopCardRule = (css.match(/\.shop-card\s*\{[^}]*\}/) || [""])[0];
    check("商店卡片上限取战场高度", /max-height:\s*calc\(100% - \d+px\)/.test(shopCardRule));
    check("商店卡片滚动不连锁页面", /overscroll-behavior:\s*contain/.test(shopCardRule));
    check("商店卡片不再按视口 88vh 限高", !/88vh/.test(shopCardRule));
  }

  // ---- 轮船道具：渡水 ----
  section("轮船渡水");
  {
    check("轮船价格入表", win.__exports.CFG.SHOP_PRICES.ship === 1500);
    G.debug().backToMenu();
    ticks(5);
    G.debug().startStage(1); // 第 2 关水域要塞，必有水域
    check("进入商店", G.debug().state === "shop");
    const p = G.debug().players[0];
    p.score = 5000;
    check("购买轮船入包", G.debug().buyShopItem(0, "ship") === true && p.bag.includes("ship"));
    pastShopIntro();
    check("商店后进入战斗", G.debug().state === "play");
    // useBagItem 有出生保护守卫（spawnFx > 0 拒用），而 advance 只推定时器不跑逻辑帧，
    // 进战斗后还没跑过一帧——先清掉出生保护和流弹干扰，再使用道具
    p.spawnFx = 0;
    p.shield = 99999;        // 测试期间免受流弹干扰
    for (const e of G.debug().enemies) { e.alive = false; e.dying = 0; } // 清场防碰撞干扰
    G.debug().useBagItem(0);
    check("轮船效果生效", p.ship === true);

    // 找一块上邻可通行格的水格，玩家从下方北上渡水
    const d = G.debug();
    const pass = (t) => t === 0 || t === 4 || t === 5;
    let wx = -1, wy = -1;
    for (let y = 2; y < win.__exports.CFG.ROWS - 2 && wx < 0; y++) {
      for (let x = 2; x < win.__exports.CFG.COLS - 2 && wx < 0; x++) {
        if (d.map[y][x] === 3 && d.map[y + 1] && pass(d.map[y + 1][x])) { wx = x; wy = y; }
      }
    }
    check("本关存在邻水通路", wx >= 0);
    if (wx >= 0) {
      p.cx = wx; p.cy = wy + 1; p.ship = false;
      key("KeyW"); ticks(30); up("KeyW");
      check("无船被水拦截", Math.abs(p.cy - (wy + 1)) < 0.02);
      p.cx = wx; p.cy = wy + 1; p.ship = true;
      key("KeyW"); ticks(30); up("KeyW");
      check("有船渡水北进", p.cy < wy + 0.9 && Math.abs(p.cx - wx) < 0.3);
    }
    G.debug().backToMenu();
    ticks(5);
  }

  // ---- 武装直升机道具：25 秒变身，无视地形飞行，满级穿甲 + 连射，空中无敌 ----
  section("武装直升机");
  {
    const C = win.__exports.CFG;
    check("直升机价格入表 / 破障价格已删", C.SHOP_PRICES.heli === 2500 && C.SHOP_PRICES.drill === undefined);
    check("直升机参数：25 秒 / 速度同疾行", C.HELI_TIME === 1500 && C.HELI_SPEED_MULT === 1.55);
    // 「商店布局」一节按下了 WASD / 空格 / 方向键却未释放，键盘优先级最高会盖掉本节的输入 —— 先全部松开
    for (const c of ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown",
                     "ArrowLeft", "ArrowRight", "Space", "Enter", "KeyP", "KeyF"]) up(c);
    ticks(1);
    G.debug().backToMenu();
    ticks(5);
    G.debug().startStage(1); // 第 2 关水域要塞：有钢有水
    check("进入商店", G.debug().state === "shop");
    const p = G.debug().players[0];
    p.score = 5000;
    p.bag.length = 0;        // 前面段落可能残留道具，清空背包避免满包拒买
    check("购买直升机入包", G.debug().buyShopItem(0, "heli") === true && p.bag.includes("heli"));
    pastShopIntro();
    check("商店后进入战斗", G.debug().state === "play");
    p.spawnFx = 0;
    p.shield = 99999;        // 测试期间免受流弹干扰（无敌判定单独把护盾清零）
    for (const e of G.debug().enemies) { e.alive = false; e.dying = 0; e.bullets.length = 0; }
    G.debug().useBagItem(0);
    check("变身生效：25 秒", p.heliT === C.HELI_TIME);
    check("HUD 显示穿甲 + 直升机倒计时", /穿甲/.test(documentStub.getElementById("p1-weapon").textContent)
      && /🚁/.test(documentStub.getElementById("p1-weapon").textContent));

    const d = G.debug();
    const pass = (t) => t === 0 || t === 4 || t === 5;
    // 找一块「下方格可通行」的钢 / 砖格与水格，玩家从下方北上撞入
    const findObstacle = (kinds) => {
      for (let y = 2; y < C.ROWS - 2; y++)
        for (let x = 2; x < C.COLS - 2; x++)
          if (kinds.includes(d.map[y][x]) && pass(d.map[y + 1][x])) return [x, y];
      return null;
    };
    const wall = findObstacle([2, 1]);
    const water = findObstacle([3]);
    check("本关存在可测试的钢/砖与水域", !!wall && !!water);
    if (wall) {
      const [wx, wy] = wall;
      // 对照：坦克形态被同一格拦住
      p.heliT = 0;
      p.cx = wx; p.cy = wy + 1;
      key("KeyW"); ticks(30); up("KeyW");
      check("坦克形态被钢/砖拦住", p.cy >= wy + 0.9);
      // 直升机形态直接飞入
      p.heliT = 600;
      p.cx = wx; p.cy = wy + 1;
      key("KeyW"); ticks(30); up("KeyW");
      check("直升机无视钢/砖飞行", p.cy < wy + 0.9 && Math.abs(p.cx - wx) < 0.3);
    }
    if (water) {
      const [wx, wy] = water;
      p.ship = false;
      p.cx = wx; p.cy = wy + 1;
      key("KeyW"); ticks(30); up("KeyW");
      check("直升机无视水面飞行", p.cy < wy + 0.9 && Math.abs(p.cx - wx) < 0.3);
    }
    // 边界钢墙仍不可飞出
    p.cx = 1; p.cy = 12;
    key("KeyA"); ticks(20); up("KeyA");
    check("地图边界不可飞出", p.cx === 1 && p.cy === 12);

    // 速度 = 疾行：找一段两格长的竖直空走廊（远离敌方出生道），飞行 / 疾行各走 10 帧位移相等
    let corridor = null;
    for (let y = 10; y < C.ROWS - 4 && !corridor; y++)
      for (let x = 2; x < C.COLS - 2 && !corridor; x++)
        if (pass(d.map[y][x]) && pass(d.map[y + 1][x])) corridor = [x, y];
    check("本关存在可测试的空走廊", !!corridor);
    const walkDown = () => {
      p.cx = corridor[0]; p.cy = corridor[1]; p.level = 0;
      key("KeyS"); ticks(10); up("KeyS");
      return p.cy - corridor[1];
    };
    if (corridor) {
      p.heliT = 600; p.boostTimer = 0;
      const distFly = walkDown();
      p.heliT = 0; p.boostTimer = 480;
      const distBoot = walkDown();
      check("飞行移速 = 疾行靴", distFly > 0.5 && Math.abs(distFly - distBoot) < 1e-9);
    }

    // 火力：满级穿甲 + 连射冷却 + 双发弹容
    p.heliT = 600; p.level = 0; p.cooldown = 0; p.bullets.length = 0;
    check("直升机开火 = 穿甲弹", p.fire(C.BULLET_SPEED) === true && p.bullets.length === 1
      && p.bullets[0].power === 2 && p.bullets[0].heli === true);
    check("直升机冷却 4 帧（连射）", p.cooldown === 4);
    p.cooldown = 0;
    check("直升机可双发", p.fire(C.BULLET_SPEED) === true && p.bullets.length === 2);
    p.cooldown = 0;
    check("第三发被弹容拦下", p.fire(C.BULLET_SPEED) === false);
    p.bullets.length = 0;

    // 直升机弹与敌弹同列对飞应互相抵消（命中按地面 2D 坐标，与坦克弹同一套对撞）
    {
      p.heliT = 600; p.cx = 4; p.cy = 8; p.dir = 1; p.cooldown = 0;
      let host = G.debug().enemies.find(e => e.alive) || G.debug().enemies[0];
      if (!host) {
        ticks(180);
        host = G.debug().enemies[0];
      }
      check("对撞测试有敌弹宿主", !!host);
      if (host) {
        host.alive = true; host.dying = 0; host.spawnFx = 0;
        host.cx = 16; host.cy = 8; host.dir = 3; host.cooldown = 0; host.bullets.length = 0;
        p.fire(C.BULLET_SPEED * 1.5 * 1.25);
        check("直升机弹已出膛", p.bullets.length === 1 && p.bullets[0].heli === true);
        host.fire(C.BULLET_SPEED * 0.75);
        host.cooldown = 9999;
        check("敌弹已出膛", host.bullets.length === 1);
        let clashed = false;
        for (let t = 0; t < 80 && !clashed; t++) {
          p.cx = 4; p.cy = 8; p.dir = 1; p.heliT = 600;
          host.cx = 16; host.cy = 8; host.dir = 3; host.cooldown = 9999;
          ticks(1);
          if (p.bullets.length === 0 && host.bullets.length === 0) clashed = true;
        }
        check("直升机弹可抵消敌弹", clashed);
        p.bullets.length = 0;
        host.bullets.length = 0;
        host.alive = false; host.dying = 0;
      }
    }

    // 空中无敌：护盾清零、站在空地上，敌弹打在身上不扣血；对照：落地后同一发弹会扣血
    if (corridor) {
      p.cx = corridor[0]; p.cy = corridor[1]; p.shield = 0; p.hp = p.maxHp;
      G.bulletHit({ x: p.cx + 0.5, y: p.cy + 0.5, dir: 2, owner: "enemy", power: 2, speed: 0.1, dead: false });
      check("空中无敌：敌弹穿身而过", p.hp === p.maxHp && p.alive);
      p.heliT = 0;
      G.bulletHit({ x: p.cx + 0.5, y: p.cy + 0.5, dir: 2, owner: "enemy", power: 1, speed: 0.1, dead: false });
      check("对照：坦克形态同一发敌弹扣血", p.hp === p.maxHp - 1 && p.alive);
      p.hp = p.maxHp;
    }
    p.shield = 99999;

    // 到期落地：悬停在钢/砖上，倒计时归零 → 自动落到最近可通行格
    if (wall) {
      p.cx = wall[0]; p.cy = wall[1]; p.heliT = 1;
      ticks(1);
      const cell = d.map[Math.floor(p.cy)][Math.floor(p.cx)];
      check("到期自动落到最近可通行格", p.heliT === 0 && pass(cell));
    }
    // 换关 / 重开清零变身
    p.heliT = 100;
    G.debug().startStage(1);
    check("换关 / 重开清零变身", p.heliT === 0);
    G.debug().backToMenu();
    ticks(5);
  }

  // ---- 双人合体攻击：同列同步开火 → 贯穿光束 ----
  section("双人合体攻击");
  {
    const C = win.__exports.CFG;
    check("合体参数配置",
      C.COMBO_WINDOW > 0 && C.COMBO_COOLDOWN > C.COMBO_WINDOW
      && C.COMBO_BEAM_DMG >= 2 && C.COMBO_BEAM_WIDTH > 0 && C.COMBO_ALIGN > 0 && C.COMBO_ALIGN < 1);
    // 前面段落可能残留按键，先全部松开
    for (const c of ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown",
                     "ArrowLeft", "ArrowRight", "Space", "Enter", "KeyP", "KeyF", "Digit0"]) up(c);
    ticks(1);
    G.debug().backToMenu();
    ticks(5);
    G.debug().startGame(2);
    pastShopIntro();
    check("双人模式进入战斗", G.debug().state === "play" && G.debug().players.length === 2);
    // pastShopIntro 的 advance 只推时间不跑帧，首步 dt 被钳到 100ms 会连补 6 个逻辑帧；
    // 先烧掉这帧突发，之后的 ticks(1) 才是严格的单逻辑帧（合体断言依赖精确帧数）
    ticks(1);

    const d = G.debug();
    const p1 = d.players[0], p2 = d.players[1];
    const m = d.map;
    const COL = 11;
    // 第 11 列清出竖直通道：行 15 埋钢墙（截断光束）、行 8 放普通砖（应被贯穿）、
    // 行 17 放基地护墙砖（easy 难度工事位，baseWalls 内，光束应豁免）
    for (let y = 2; y <= 24; y++) m[y][COL] = 0;
    m[8][COL] = 1;
    m[15][COL] = 2;
    m[17][COL] = 1;
    check("护墙豁免用例就绪（简单难度工事位）", d.difficulty === "easy");
    // 长快进期间防智能敌军掘进拆家：基地外围临时加钢（同 600 tick 稳定性小节）
    for (let x = 11; x <= 14; x++) m[22][x] = 2;
    for (let y = 23; y <= 24; y++) { m[y][11] = 2; m[y][14] = 2; }
    // 两人同列竖直站位（P1 下 / P2 上），同帧朝上开火
    p1.cx = COL; p1.cy = 20; p1.dir = 0; p1.slideDir = -1;
    p2.cx = COL; p2.cy = 6; p2.dir = 0; p2.slideDir = -1;
    p1.spawnFx = 0; p2.spawnFx = 0;
    p1.cooldown = 0; p2.cooldown = 0;
    p1.bullets.length = 0; p2.bullets.length = 0;
    p1.shield = 99999; p2.shield = 99999;
    // 敌占位：列内覆盖段（12 行）、钢墙所在行（15 行，截断外）、列外（20 行 14 列）
    const mkStub = (cx, cy) => ({
      kind: "e1", type: 1, alive: true, cx, cy, dir: 2, size: 1,
      spawnFx: 0, shield: 0, hitFlash: 0, slideDir: -1, moved: false, frame: 0,
      hp: 1, maxHp: 1, powerup: false, bullets: [],
      aiTimer: 999999, aiDir: 2, speed: 0, cooldown: 999999,
      updateBullets() {}, fire() { return false; },
      isEnemy() { return true; }, isPlayer() { return false; },
      center() { return { x: cx + 0.5, y: cy + 0.5 }; }, color() { return "#a87878"; },
    });
    for (const e of d.enemies) { e.alive = false; e.bullets.length = 0; }
    d.enemies.length = 0;
    d.spawnQueue.length = 0;
    d.spawnQueue.push({ type: 1, powerup: false });
    const inCol = mkStub(COL, 12);
    const blocked = mkStub(COL, 15);
    const offCol = mkStub(COL + 3, 20);
    d.enemies.push(inCol, blocked, offCol);
    key("Space"); key("Enter");
    ticks(1);
    up("Space"); up("Enter");
    check("同列同步开火触发合体（进入冷却）", d.comboCd === C.COMBO_COOLDOWN);
    check("光束击杀列内覆盖段敌军", inCol.alive === false);
    check("钢墙截断：钢墙行敌军不波及", blocked.alive === true);
    check("列外敌军不波及", offCol.alive === true);
    check("光束贯穿摧毁列内砖墙", m[8][COL] === 0);
    check("基地护墙豁免（合体不拆自家防线）", m[17][COL] === 1);
    ticks(1);
    check("两发炮弹合而为一（弹匣清空）", p1.bullets.length === 0 && p2.bullets.length === 0);

    // 冷却期内再次同步开火：不触发，且同步记录被吞（冷却结束不补触发）
    ticks(40);
    const fresh = mkStub(COL, 13);
    d.enemies.push(fresh);
    p1.cooldown = 0; p2.cooldown = 0;
    p1.bullets.length = 0; p2.bullets.length = 0;
    key("Space"); key("Enter");
    ticks(1);
    up("Space"); up("Enter");
    check("冷却期内合体不触发", d.comboCd > 0 && fresh.alive === true);
    ticks(C.COMBO_COOLDOWN + 5);
    check("冷却结束无陈旧补触发", fresh.alive === true && d.comboCd === 0);
    // 冷却转好后再次同步开火 → 再次合体
    p1.cooldown = 0; p2.cooldown = 0;
    p1.bullets.length = 0; p2.bullets.length = 0;
    key("Space"); key("Enter");
    ticks(1);
    up("Space"); up("Enter");
    check("冷却后可再次合体", fresh.alive === false && d.comboCd === C.COMBO_COOLDOWN);

    // ---- Boss 关：合体光束重创 Boss + 血量联动音乐档位 ----
    startPlay(3); // mode 仍为 2，retry 保留双玩家
    {
      const dd = G.debug();
      dd.players[0].shield = 99999;
      dd.players[1].shield = 99999;
      dd.spawnQueue.length = 0;
      for (const e of dd.enemies) { e.alive = false; e.bullets.length = 0; e.dying = 0; }
      dd.enemies.length = 0;
      ticks(10);
    }
    check("Boss 关出现警报", G.debug().bossWarnTimer > 0 || !!G.debug().boss);
    ticks(140);
    check("Boss 登场", !!G.debug().boss);
    ticks(80); // 出生动画 60 + 起乐倒计时 55
    check("Boss 登场起乐档 1", G.debug().bossMusTier === 1);
    {
      const dd = G.debug();
      const b = dd.boss;
      if (!b) {
        check("Boss 存在（后续断言依赖）", false);
      } else {
        // 挪回出生净空区（clearZone 已清地形），保证后续弹着点不撞墙
        b.cx = 12; b.cy = 1; b.chargeState = 0;
        b.hp = Math.ceil(b.maxHp * 2 / 3) + 1;
        G.bulletHit({ x: b.cx + 1, y: b.cy + 1, dir: 2, owner: "player", power: 1, speed: 0.1, dead: false });
        check("血量跌破 2/3：音乐换档 2", dd.bossMusTier === 2);
        b.hp = Math.ceil(b.maxHp / 3) + 1;
        G.bulletHit({ x: b.cx + 1, y: b.cy + 1, dir: 2, owner: "player", power: 1, speed: 0.1, dead: false });
        check("血量跌破 1/3：音乐换档 3", dd.bossMusTier === 3);
        // 合体光束按固定伤害重创 Boss：两人挪入 Boss 所在列同步开火
        const m3 = dd.map;
        const BCOL = 12;
        for (let y = 2; y <= 23; y++) m3[y][BCOL] = 0;
        const q1 = dd.players[0], q2 = dd.players[1];
        q1.cx = BCOL; q1.cy = 20; q1.dir = 0; q1.slideDir = -1;
        q2.cx = BCOL; q2.cy = 6; q2.dir = 0; q2.slideDir = -1;
        q1.spawnFx = 0; q2.spawnFx = 0;
        q1.cooldown = 0; q2.cooldown = 0;
        q1.bullets.length = 0; q2.bullets.length = 0;
        q1.shield = 99999; q2.shield = 99999;
        b.hp = 6;
        key("Space"); key("Enter");
        ticks(1);
        up("Space"); up("Enter");
        check("合体光束按固定伤害重创 Boss",
          b.hp === 6 - C.COMBO_BEAM_DMG && dd.comboCd === C.COMBO_COOLDOWN);
        // 普通弹补刀 → 死亡分支即刻收束 BGM
        b.hp = 1;
        m3[Math.floor(b.cy + 1)][Math.floor(b.cx + 1)] = 0;
        G.bulletHit({ x: b.cx + 1, y: b.cy + 1, dir: 2, owner: "player", power: 1, speed: 0.1, dead: false });
        check("Boss 阵亡：战斗 BGM 即刻收束", dd.bossMusTier === 0 && b.dying > 0);
        ticks(220); // 死亡演出 + 过关判定
        advance(200);
      }
    }
    check("Boss 战后过关", G.debug().state === "clear");
    G.debug().backToMenu();
    ticks(5);
  }

  // ---- HTML 引用完整性 ----
  section("交付检查");
  const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  const htmlIds = new Set([...html.matchAll(/id="([^"]+)"/g)].map(m => m[1]));
  // 运行时动态创建的元素 id（buildShopPanel 用 createElement 造商店面板后按 id 回查），
  // 本来就不在静态 HTML 里，不能算缺失
  const dynamicIds = new Set(["shop-panel-0", "shop-panel-1"]);
  const missing = [...requestedIds].filter(id => !htmlIds.has(id) && !dynamicIds.has(id));
  check(`HTML 包含全部脚本引用的元素 ID（缺失: ${missing.join(",") || "无"}）`, missing.length === 0);
  check("关卡标题位于右上统计下方且不在战场 HUD 内",
    html.indexOf('id="board-stage-title"') < html.indexOf('id="board-hud-tr"')
      && html.includes('class="top-right-info"'));
  check("HTML 含战前商店与左右 HUD", html.includes('id="ov-shop"') && html.includes("pilot-block") && html.includes("board-hud-tr"));
  // 同屏文字不重复：标题屏顶栏隐藏、操作说明只在系统栏、页脚（与副标题/道具表重复）已删
  const cssSrc = fs.readFileSync(path.join(__dirname, "style.css"), "utf8");
  const gameSrc = fs.readFileSync(path.join(__dirname, "js/game.js"), "utf8");
  check("标题屏隐藏顶栏（logo/难度/最远只在菜单卡显示一次）", /body\.menu-open\s+\.topbar\s*\{[^}]*visibility:\s*hidden/.test(cssSrc)
    && /setMenuOpen\(id === "ov-menu"\)/.test(gameSrc) && /setMenuOpen\(true\)/.test(gameSrc));
  const menuHelpIdx = html.indexOf('class="menu-help"');
  const menuHelp = menuHelpIdx >= 0 ? html.slice(menuHelpIdx, menuHelpIdx + 400) : "";
  check("菜单不再重复操作说明（统一在系统栏）", menuHelpIdx >= 0 && !/WASD/.test(menuHelp) && !/方向键/.test(menuHelp));
  check("手柄开火/暂停提示并入手柄行", /A 开火 · Start 暂停/.test(gameSrc) && html.includes('id="gp-ctl-text"'));
  check("页脚已移除（副标题与道具表重复）", !html.includes("<footer") && !/\.footer\s*\{/.test(cssSrc));
  // 过场不闪：首屏即隐藏顶栏、画布首帧后淡入、横幅底色从商店色过渡并淡出退场、顶栏关卡名常驻占位
  const sceneSrc = fs.readFileSync(path.join(__dirname, "js/scene.js"), "utf8");
  check("首屏即标题屏：body 初始带 menu-open（不等脚本，避免顶栏先显示再消失）", /<body class="menu-open">/.test(html));
  check("画布首帧渲染后才淡入（不先黑一下再出现场景）", /canvas\.webgl-board\s*\{[^}]*opacity:\s*0\s*;/.test(cssSrc)
    && /canvas\.webgl-board\.ready\s*\{\s*opacity:\s*1/.test(cssSrc) && /classList\.add\("ready"\)/.test(sceneSrc));
  const thinRule = (cssSrc.match(/\.overlay\.thin\s*\{[^}]*\}/) || [""])[0];
  check("横幅遮罩从商店底色过渡（不再从全透明淡入闪一下）", /animation:\s*thinIn/.test(thinRule) && !/fadeIn/.test(thinRule));
  check("遮罩淡出退场（.overlay.leaving）而非瞬间消失", /\.overlay\.leaving\s*\{[^}]*opacity:\s*0/.test(cssSrc)
    && /\.overlay\s*\{[^}]*transition:\s*opacity/.test(cssSrc)
    && /classList\.add\("leaving"\)/.test(gameSrc) && /classList\.remove\("leaving"\)/.test(gameSrc));
  check("遮罩→遮罩切换新遮罩不做 fadeIn（.overlay.no-fade）", /\.overlay\.no-fade\s*\{\s*animation:\s*none/.test(cssSrc)
    && /classList\.toggle\("no-fade"/.test(gameSrc));
  check("继续游戏也用淡出", /hideAllExcept\(null, CFG\.OVERLAY_FADE_MS\)/.test(gameSrc)
    && win.__exports.CFG.OVERLAY_FADE_MS === 350);
  check("顶栏关卡名常驻占位、只切 visibility（开战不把整页往下推）", /\.top-stage-title\s*\{[^}]*min-height:/.test(cssSrc)
    && /boardStageTitle\.style\.visibility\s*=/.test(gameSrc) && !/boardStageTitle\.style\.display/.test(gameSrc));
  check("页面滚动复位用平滑滚动（开战不猛跳）", /behavior:\s*"smooth"/.test(gameSrc));
  for (const f of files) {
    check(`HTML 引用脚本: ${f}`, html.includes(f));
  }
  check("HTML 引用 main 脚本", html.includes('src="js/main.js"'));
  check("HTML 引用本地 Three.js", html.includes("lib/three.min.js"));
  check("HTML 无画质选择", !html.includes('id="quality-row"') && !html.includes("data-quality"));
  check("本地 Three.js 文件存在", fs.existsSync(path.join(__dirname, "lib/three.min.js")));
  check("README 存在", fs.existsSync(path.join(__dirname, "README.md")));
}

console.log(`\n通过 ${pass} · 失败 ${fail}`);
process.exit(fail ? 1 : 0);
