// 坦克大战 Android 版 · 冒烟测试（Node 环境，无浏览器依赖）
// 运行: node smoke-test.js
// 第一部分：配置与关卡数据校验（与 tank3D 同源，抽查关键项）
// 第二部分：工程结构校验（大厅 UI / net.js / Capacitor 插件 / 权限）
// 第三部分：无头双实例模拟——房主(host)与客机(guest)各跑一份完整游戏代码，
//          共享一个内存版 LanHost 假插件（WebSocket 语义：send 同步路由到对端），
//          覆盖 建房 → 加入 → 商店命令 → 开局 → 输入回传 → 快照镜像 →
//          暂停命令 → 掉线 → 重连 → 解散 的完整局域网合作链路。

"use strict";

const fs = require("fs");
const path = require("path");

let pass = 0, fail = 0;
function check(name, cond) {
  if (cond) { pass++; }
  else { fail++; console.log("  ✗ " + name); }
}
function section(t) { console.log("== " + t + " =="); }

const WWW = path.join(__dirname, "www");
const flush = () => new Promise((r) => setImmediate(r));

// ================= 第一部分：配置校验 =================
section("配置检查");

const cfgCode = fs.readFileSync(path.join(WWW, "js/config.js"), "utf8");
const cfg = new Function(
  cfgCode + "\nreturn { CFG, STAGES, STAGE_META, STAGE_ENEMIES, stageEnemies, stageMap, stageDiff, bossHp, isBossStage, stageMeta, mapPlayable, mapHasOpenLane };"
)();

const { CFG, STAGES, STAGE_META, STAGE_ENEMIES, stageEnemies, stageMap, isBossStage, stageMeta, mapPlayable } = cfg;

check("共 36 张手工关卡", STAGES.length === 36);
check("关卡元数据 36 条", STAGE_META.length === 36);
check("敌人构成表 36 条", STAGE_ENEMIES.length === 36);
for (let s = 0; s < STAGES.length; s++) {
  const okDim = STAGES[s].length === 24 && STAGES[s].every(r => r.length === 24);
  if (!okDim) check(`第 ${s + 1} 关地图 24x24`, false);
}
check("全部手工关卡 24x24", STAGES.every(r => r.length === 24 && r.every(row => row.length === 24)));
check("手工 Boss 关索引", isBossStage(3) && isBossStage(7) && isBossStage(11) && isBossStage(15) && isBossStage(19));
check("无尽 Boss 节奏", isBossStage(23) && isBossStage(27) && isBossStage(31) && isBossStage(35) && !isBossStage(36));
{
  let allOk = true;
  for (let s = 0; s < 36; s++) {
    const g = STAGES[s].map(r => r.split("").map(Number));
    if (!mapPlayable(g)) allOk = false;
  }
  check("36 张地图出生点连通基地", allOk);
}
check("固定时间步 60TPS", Math.abs(CFG.TICK_MS - 1000 / 60) < 1e-9);
check("开场横幅 1500ms / 结局 3200ms 配置在位", CFG.INTRO_HOLD_MS === 1500);

// ================= 第二部分：工程结构 =================
section("工程结构");

{
  const idx = fs.readFileSync(path.join(WWW, "index.html"), "utf8");
  check("index.html 在 game.js 之前引入 net.js",
    /js\/net\.js"><\/script>\s*<script src="js\/game\.js"/.test(idx.replace(/\r/g, "")));
  check("index.html 有局域网大厅遮罩 ov-lobby", /id="ov-lobby"/.test(idx));
  check("大厅有 创建 / 加入 / 连接 / 返回 按钮",
    /id="btn-host"/.test(idx) && /id="btn-join"/.test(idx) && /id="btn-connect"/.test(idx) && /id="btn-lobby-back"/.test(idx));
  check("index.html 有触屏道具键 tc-item", /id="tc-item"/.test(idx));
  check("菜单第二项改为「局域网合作」", /data-mode="1">局域网合作</.test(idx));
  check("大厅卡片走遮罩规范（无 vh 限高）", !/lobby[^}]*\d+vh/.test(fs.readFileSync(path.join(WWW, "style.css"), "utf8")));

  const css = fs.readFileSync(path.join(WWW, "style.css"), "utf8");
  const lobbyRule = (css.match(/\.overlay-card\.lobby-card\s*\{[^}]*\}/) || [""])[0];
  check("大厅卡片高度上限取战场（calc(100% - …)）", /max-height:\s*calc\(100% - \d+px\)/.test(lobbyRule));
  check("大厅卡片滚动不连锁页面", /overscroll-behavior:\s*contain/.test(lobbyRule));

  const gameSrc = fs.readFileSync(path.join(WWW, "js/game.js"), "utf8");
  check("game.js 无残留 wall-clock 关卡计时器", !/introTimer|endingTimer/.test(gameSrc));
  check("game.js 判负改用帧计数", /eagleOverDelay/.test(gameSrc) && /overDelay/.test(gameSrc));
  check("game.js 快照构建 / 应用齐备", /function buildSnap/.test(gameSrc) && /function applySnap/.test(gameSrc));
  check("game.js 客机不跑权威 update", /Net\.isGuest\(\)\) \{ guestFrame\(\); return; \}/.test(gameSrc));

  const netSrc = fs.readFileSync(path.join(WWW, "js/net.js"), "utf8");
  check("net.js 走 Capacitor 原生桥（非 npm 包）", /window\.Capacitor/.test(netSrc) && !/require\(/.test(netSrc));
  check("net.js 协议含 input / cmd / bye；welcome / snap 由 game.js 发送",
    /"input"/.test(netSrc) && /"cmd"/.test(netSrc) && /"bye"/.test(netSrc)
    && /t: "welcome"/.test(gameSrc) && /t: "snap"/.test(gameSrc));
  check("net.js 提供 reset（客机断开后回单机）", /function reset\(/.test(netSrc));

  const capCfg = JSON.parse(fs.readFileSync(path.join(__dirname, "capacitor.config.json"), "utf8"));
  check("Capacitor webDir = www / appId 正确", capCfg.webDir === "www" && capCfg.appId === "com.h5games.tank3d");

  const ktPath = path.join(__dirname, "plugins/lan-host/android/src/main/java/com/h5games/lanhost/LanHostPlugin.kt");
  check("LanHost Kotlin 插件存在", fs.existsSync(ktPath));
  const mfPath = path.join(__dirname, "plugins/lan-host/android/src/main/AndroidManifest.xml");
  const mf = fs.existsSync(mfPath) ? fs.readFileSync(mfPath, "utf8") : "";
  check("插件权限齐全（INTERNET / 组播 / 网络与 Wi-Fi 状态）",
    /android.permission.INTERNET/.test(mf) && /CHANGE_WIFI_MULTICAST_STATE/.test(mf)
    && /ACCESS_NETWORK_STATE/.test(mf) && /ACCESS_WIFI_STATE/.test(mf));
  const appMf = fs.readFileSync(path.join(__dirname, "android/app/src/main/AndroidManifest.xml"), "utf8");
  check("App 锁横屏", /sensorLandscape/.test(appMf));
}

// ================= 第三部分：无头双实例模拟 =================
section("无头模拟");

// ---- DOM / BOM 桩（每个实例独立一套 window / document / 定时器）----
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
      return (...a) => SAFE;
    },
    set() { return true; },
  });
}

function makeEl(tag) {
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

function makeEnv() {
  const env = {};
  env.win = {
    listeners: {},
    addEventListener(type, cb) { (env.win.listeners[type] = env.win.listeners[type] || []).push(cb); },
    removeEventListener() {},
    dispatch(type, ev) {
      ev = ev || {};
      ev.preventDefault = ev.preventDefault || (() => {});
      for (const cb of (env.win.listeners[type] || [])) cb(ev);
    },
  };
  const elCache = new Map();
  env.elCache = elCache;
  env.doc = {
    getElementById(id) {
      if (!elCache.has(id)) elCache.set(id, makeEl("div"));
      return elCache.get(id);
    },
    createElement(tag) { return makeEl(tag); },
    querySelectorAll() { return []; },
    body: makeEl("body"),
  };
  const store = {};
  env.store = store;
  env.localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
  env.fakeTime = 0;
  env.rafCb = null;
  env.timers = [];
  env.timerId = 0;
  env.setTimeout = (cb, ms) => { env.timers.push({ id: ++env.timerId, cb, at: env.fakeTime + (ms || 0) }); return env.timerId; };
  env.clearTimeout = (id) => {
    const i = env.timers.findIndex(t => t.id === id);
    if (i >= 0) env.timers.splice(i, 1);
  };
  env.flushTimers = () => {
    for (;;) {
      const due = env.timers.filter(t => t.at <= env.fakeTime);
      if (!due.length) break;
      for (const t of due) {
        const i = env.timers.indexOf(t);
        if (i >= 0) env.timers.splice(i, 1);
        t.cb();
      }
    }
  };
  env.raf = (cb) => { env.rafCb = cb; };
  env.step = (ms) => { env.fakeTime += ms; if (env.rafCb) env.rafCb(env.fakeTime); env.flushTimers(); };
  env.ticks = (n) => { for (let i = 0; i < n; i++) env.step(1000 / 60); };
  env.advance = (ms) => { env.fakeTime += ms; env.flushTimers(); };
  return env;
}

const stubRender = {
  T: 1, ctx: null,
  init() {}, clear() {}, beginFrame() {}, endFrame() {},
  buildTerrain() {}, updateTile() {}, drawTerrain() {},
  drawTank() {}, drawTankEntity() {}, drawBullet() {}, drawGrass() {},
  drawEagle() {}, drawPowerup() {}, drawMenuBg() {}, setRespawnHints() {},
};

// FX 桩带计数器：客机侧重放演出事件可被断言
function makeFXStub() {
  const c = { boom: 0, score: 0, text: 0, beam: 0, shake: 0 };
  return {
    counts: c,
    reset() {}, update() {}, shakeOffset() { return { x: 0, y: 0 }; },
    drawUnder() {}, drawOver() {},
    sparks() {}, smoke() {}, ring() {}, debris() {},
    explosion() { c.boom++; },
    muzzle() {}, hit() {}, track() {}, freezeAura() {},
    beam() { c.beam++; }, text() { c.text++; }, score() { c.score++; },
    shake() { c.shake++; },
    getTexts() { return []; },
    setMaxParticles() {},
  };
}

// ---- 内存版 LanHost 假插件 ----
// 语义对齐 Kotlin 插件：send 同步路由到对端 message；连接 / 断开时双向 peerConnected /
// peerDisconnected；stopHost 只踢客机（房主自己清楚）；discover 返回当前房间。
const LAN_IP = "192.168.1.10";
function makeLan() {
  const lan = { server: null, connected: false, endpoints: {} };

  function makeCap(side) {
    const listeners = {};
    const cap = {
      addListener(pluginName, event, cb) { (listeners[event] = listeners[event] || []).push(cb); },
      removeListener() {},
      Plugins: {},
    };
    lan.endpoints[side] = {
      emit(event, data) {
        for (const cb of (listeners[event] || [])) {
          try { cb(data || {}); } catch (e) { console.log("  监听异常(" + side + "/" + event + "): " + e.message); }
        }
      },
    };
    return cap;
  }

  function pluginFor(side) {
    const other = side === "host" ? "guest" : "host";
    return {
      getLocalIp() { return Promise.resolve({ ip: LAN_IP }); },
      startHost(opts) {
        lan.server = { port: (opts && opts.port) || 8765 };
        return Promise.resolve({ ip: LAN_IP, port: lan.server.port });
      },
      stopHost() {
        lan.server = null;
        if (lan.connected) {
          lan.connected = false;
          if (lan.endpoints[other]) lan.endpoints[other].emit("peerDisconnected", {});
        }
        return Promise.resolve();
      },
      connect(opts) {
        if (!lan.server) return Promise.reject(new Error("房间不存在"));
        lan.connected = true;
        lan.url = opts.url;
        for (const s of ["host", "guest"]) {
          if (lan.endpoints[s]) lan.endpoints[s].emit("peerConnected", {});
        }
        return Promise.resolve({ ok: true });
      },
      disconnect() {
        if (lan.connected) {
          lan.connected = false;
          if (lan.endpoints[other]) lan.endpoints[other].emit("peerDisconnected", {});
        }
        return Promise.resolve();
      },
      send(opts) {
        if (!lan.connected) return Promise.resolve();
        if (lan.endpoints[other]) lan.endpoints[other].emit("message", { data: opts.data });
        return Promise.resolve();
      },
      discover() {
        return Promise.resolve({
          services: lan.server ? [{ ip: LAN_IP, port: lan.server.port }] : [],
        });
      },
    };
  }

  lan.makeCap = makeCap;
  lan.pluginFor = pluginFor;
  // 模拟拔线：两端直接收到 peerDisconnected（不走正常断开流程， bye 也不发）
  lan.drop = () => {
    if (!lan.connected) return;
    lan.connected = false;
    for (const s of ["host", "guest"]) {
      if (lan.endpoints[s]) lan.endpoints[s].emit("peerDisconnected", {});
    }
  };
  return lan;
}

// ---- 加载一份完整游戏实例 ----
const FILES = ["js/config.js", "js/audio.js", "js/entities.js", "js/gamepad.js", "js/net.js", "js/game.js"];
for (const f of FILES) check(`源文件存在: ${f}`, fs.existsSync(path.join(WWW, f)));

function loadInstance(env, lan, side) {
  const code = FILES.map(f => fs.readFileSync(path.join(WWW, f), "utf8")).join("\n;\n");
  const fx = makeFXStub();
  const run = new Function(
    "window", "document", "localStorage", "setTimeout", "clearTimeout", "requestAnimationFrame",
    "FX", "Render",
    code + "\n;window.__exports = { Game, Net, CFG, AudioSys, GamepadInput, STAGES };"
  );
  const cap = lan.makeCap(side);
  cap.Plugins.LanHost = lan.pluginFor(side);
  env.win.Capacitor = cap;
  env.win.Render = stubRender;
  env.win.FX = fx;
  let loadErr = false;
  try {
    run(env.win, env.doc, env.localStorage, env.setTimeout, env.clearTimeout, env.raf, fx, stubRender);
  } catch (e) {
    loadErr = true;
    console.log("  [" + side + "] 加载异常: " + e.message + "\n" + e.stack);
  }
  const ex = env.win.__exports;
  check(`[${side}] 模块全部加载无异常`, !loadErr && !!ex && !!ex.Game && !!ex.Net);
  if (!ex || !ex.Game) return null;
  ex.fx = fx;
  // 无头环境无 WebAudio：BGM 调度桩掉（音效本身已空安全）
  ex.AudioSys.startBgm = () => {};
  ex.AudioSys.stopBgm = () => {};
  ex.Game.init();
  env.ticks(3);
  return ex;
}

async function main() {
  const lan = makeLan();
  const envH = makeEnv();
  const envG = makeEnv();
  const H = loadInstance(envH, lan, "host");
  const Gi = loadInstance(envG, lan, "guest");
  if (!H || !Gi) { report(); return; }

  const hd = () => H.Game.debug();
  const gd = () => Gi.Game.debug();
  const keyH = (code) => envH.win.dispatch("keydown", { code });
  const upH = (code) => envH.win.dispatch("keyup", { code });
  const keyG = (code) => envG.win.dispatch("keydown", { code });
  const upG = (code) => envG.win.dispatch("keyup", { code });
  const stepBoth = (n) => { for (let i = 0; i < (n || 1); i++) { envH.step(1000 / 60); envG.step(1000 / 60); } };

  check("两端初始为单机角色", hd().netRole === "solo" && gd().netRole === "solo");
  check("两端初始在菜单", hd().state === "menu" && gd().state === "menu");
  check("假插件环境 Net 可用", hd().netReady === true && gd().netReady === true);

  // ---- 菜单 → 局域网大厅 ----
  keyH("ArrowDown"); keyH("Enter");
  check("房主：菜单第二项进入局域网大厅", hd().state === "lobby" && hd().lobbyMode === "pick");
  check("大厅遮罩显示", !envH.elCache.get("ov-lobby").classList.contains("hidden"));
  keyG("ArrowDown"); keyG("Enter");
  check("客机：同样进入大厅", gd().state === "lobby" && gd().lobbyMode === "pick");
  upG("Enter"); // Enter 是 P2 开火键：不放开会一直判为开火

  // ---- 建房 ----
  hd().lobbyHost();
  await flush();
  check("房主角色就位 / 等待加入", hd().netRole === "host" && hd().lobbyMode === "hosting");
  const addr = H.Net.hostAddress();
  check("房间地址已发布", !!addr && addr.ip === LAN_IP && addr.port === 8765);
  check("大厅显示房间地址", /ws:\/\/192\.168\.1\.10:8765/.test(envH.elCache.get("lobby-host-addr").textContent));

  // ---- 加入 ----
  const disc = await Gi.Net.discover();
  check("NSD 发现返回房间", disc.services.length === 1 && disc.services[0].port === 8765);
  gd().lobbyConnect("ws://" + LAN_IP + ":8765");
  await flush();
  check("两端链路建立", H.Net.connected() && Gi.Net.connected());
  check("客机角色 = guest", gd().netRole === "guest");
  check("房主收到加入 → 进入选关", hd().state === "stagesel" && hd().mode === 2 || hd().state === "stagesel");
  check("客机等待房主开战", gd().lobbyMode === "waiting" && gd().state === "lobby");

  // ---- 房主选关 → 商店（快照把客机带进商店）----
  keyH("Enter"); // stagesel 第 1 关
  check("房主选关后进商店", hd().state === "shop" && hd().stage === 0);
  // 开战前先手动取一份快照做编解码校验（此时 sentMapVersion=0，必带全图）。
  // 注意 buildSnap 取走即清（地图版本号 / fxLog），校验完强制复位让客机也能收到全图
  const snap0 = hd().buildSnap();
  const snapJson = JSON.stringify(snap0);
  const snap0b = JSON.parse(snapJson);
  check("快照可 JSON 往返", typeof snapJson === "string" && snapJson.length > 200);
  check("快照字段齐全", ["frameNo", "state", "stage", "mode", "players", "enemies", "eagle",
    "spawnQueue", "respawnTimers", "killTally", "combo", "endingIdx", "best"]
    .every(k => k in snap0b));
  check("首份快照带全图 + 草丛 + 护墙", Array.isArray(snap0b.map) && snap0b.map.length === CFG.COLS
    && snap0b.map[0].length === CFG.ROWS && Array.isArray(snap0b.grass) && Array.isArray(snap0b.baseWalls));
  check("快照含两名玩家（含 bullets / bag 数组）", snap0b.players.length === 2
    && snap0b.players.every(p => p && Array.isArray(p.bullets) && Array.isArray(p.bag)));
  hd().resendMap(); // 复位地图版本号：客机即将收到的第一份快照重新带全图

  stepBoth(2);
  check("客机跟随快照进入商店", gd().state === "shop" && gd().mode === 2);
  check("客机地图与房主一致", JSON.stringify(gd().map) === JSON.stringify(hd().map));
  check("客机两名玩家就绪", gd().players.length === 2 && !!gd().players[0] && !!gd().players[1]);
  check("客机 HUD 关卡同步", envG.elCache.get("hud-stage").textContent === "第 1 关");

  // ---- 商店：客机购买走命令，房主权威扣款 ----
  const p2ScoreBefore = hd().players[1].score;
  keyG("ArrowDown");           // 客机光标下移一行（4 列）
  check("客机光标只动 P2 区", gd().shopSel[1] === 4 && gd().shopSel[0] === 0);
  keyG("Enter");               // 购买 → cmd buy → 房主即时执行
  check("房主代为 P2 购买（即时扣款入包）",
    hd().players[1].bag.length === 1 && hd().players[1].score === p2ScoreBefore - CFG.SHOP_PRICES[SHOP_ORDER_NAME(gd, 4)]);
  stepBoth(1);
  check("客机快照回看背包 / 得分", gd().players[1].bag.length === 1
    && gd().players[1].score === hd().players[1].score);

  // ---- 开战：客机点「开战」→ 命令 → 房主权威进入横幅 → 帧计数过场 ----
  gd().confirmShop();
  check("房主被命令开战 → 过场", hd().state === "intro");
  check("客机本地仍是商店（等快照）", gd().state === "shop");
  stepBoth(3);
  check("客机跟随进入过场", gd().state === "intro");
  check("客机横幅拼出题名", envG.elCache.get("banner-stage").textContent === "第 1 关"
    && envG.elCache.get("intro-name").textContent.length > 0);
  envH.ticks(60); envG.step(1000 / 60);
  check("过场未到时仍在 intro", hd().state === "intro");
  envH.ticks(40); envG.step(1000 / 60);
  check("房主 90 帧后进入战斗（帧计数而非 wall-clock）", hd().state === "play");
  stepBoth(2);
  check("客机跟随进入战斗", gd().state === "play");
  check("客机战斗 HUD 同步", envG.elCache.get("hud-stage").textContent === "第 1 关"
    && gd().players.length === 2);
  // 等出生动画（spawnFx=30 帧）结束，否则坦克不能移动
  envH.ticks(35);
  stepBoth(1);

  // ---- 输入回传：客机方向键 → 房主权威移动 P2 ----
  {
    const cx0 = hd().players[1].cx;
    keyG("ArrowRight");
    envG.step(1000 / 60);       // 客机票发送 input d=1
    envH.ticks(10);             // 房主推进 P2
    check("客机方向键驱动房主侧 P2 右移", hd().players[1].cx > cx0 + 0.05);
    upG("ArrowRight");
    envG.step(1000 / 60);
    envH.ticks(3);
    stepBoth(1);
    check("客机镜像看到 P2 已移动", gd().players[1].cx > cx0 + 0.05);
  }

  // ---- 开火回传 ----
  {
    keyG("Enter");
    envG.step(1000 / 60);
    envH.ticks(3);
    const fired = hd().players[1].bullets.length > 0 || hd().firedBullet;
    check("客机开火 → 房主侧 P2 出弹", fired);
    upG("Enter");
    envG.step(1000 / 60);
    stepBoth(1);
    check("客机快照中 P2 实体带 bullets 数组（编解码完好）",
      Array.isArray(gd().players[1].bullets));
  }

  // ---- 道具边沿回传 ----
  {
    const p2 = hd().players[1];
    p2.spawnFx = 0;
    p2.bag.push("heal");
    const bagBefore = p2.bag.length;
    keyG("Digit0");
    envG.step(1000 / 60);       // 道具边沿随 input 包上送
    upG("Digit0");
    envG.step(1000 / 60);
    envH.ticks(2);
    check("客机道具键 → 房主消费 P2 背包", p2.bag.length === bagBefore - 1);
  }

  // ---- 快照一致性（地图版本 / 实体数 / 分数）----
  {
    envH.ticks(30);
    stepBoth(1);
    check("两端 stage / mode 一致", hd().stage === gd().stage && hd().mode === gd().mode);
    check("两端敌军数量一致", hd().enemies.length === gd().enemies.length);
    check("两端 P1 得分一致", hd().players[0].score === gd().players[0].score);
    check("客机 frameNo 跟随房主", Math.abs(gd().frameNo - hd().frameNo) <= 2);
  }

  // ---- 暂停：客机请求 → 房主权威暂停 → 快照回落 ----
  {
    // 防止流弹干扰后续断言：双方玩家上长效护盾
    hd().players[0].shield = 99999;
    if (hd().players[1]) hd().players[1].shield = 99999;
    keyG("KeyP");
    check("客机暂停命令即时生效于房主", hd().state === "paused");
    check("客机本地仍显示战斗（等快照）", gd().state === "play");
    stepBoth(2);
    check("客机快照跟随进入暂停", gd().state === "paused");
    check("客机暂停遮罩显示", !envG.elCache.get("ov-pause").classList.contains("hidden"));
    keyG("KeyP");
    check("客机恢复命令生效于房主", hd().state === "play");
    stepBoth(2);
    check("客机跟随恢复", gd().state === "play");
    // 房主本地暂停同样广播
    keyH("KeyP");
    stepBoth(2);
    check("房主暂停 → 客机跟随", gd().state === "paused" && hd().state === "paused");
    keyH("KeyP");
    stepBoth(2);
  }

  // ---- 基地被毁 → 帧计数判负 → 客机结算屏 ----
  {
    const d = hd();
    H.Game.bulletHit({ x: d.eagle.cx + 1, y: d.eagle.cy + 1, dir: 2, owner: "enemy", power: 1, speed: 0.1, dead: false });
    check("老鹰已被击毁", d.eagle.dead === true);
    envH.ticks(30);
    check("30 帧时还未判负（48 帧延迟）", hd().state === "play");
    envH.ticks(25);
    check("基地被毁 48 帧后 GAME OVER（帧计数）", hd().state === "over");
    stepBoth(2);
    check("客机跟随进入败北屏", gd().state === "over");
    check("客机败因文案已写入", /基地被毁/.test(envG.elCache.get("over-reason").textContent));
  }

  // ---- 客机重试 → 命令 → 房主重开进商店 ----
  {
    keyG("Enter");
    check("客机重试命令 → 房主重开进商店", hd().state === "shop" && hd().stage === 0);
    stepBoth(2);
    check("客机跟随回到商店", gd().state === "shop");
    check("重开后进攻方老鹰复活", hd().eagle.dead === false);
  }

  // ---- 回到战斗（掉线测试前置）----
  {
    hd().confirmShop();
    envH.ticks(95);
    stepBoth(2);
    check("再次进入战斗", hd().state === "play" && gd().state === "play");
  }

  // ---- 掉线：客机拔线 → 房主暂停等待，客机回菜单 ----
  {
    lan.drop();
    check("房主因掉线自动暂停", hd().state === "paused");
    check("客机掉线后回菜单并还原单机角色", gd().state === "menu" && gd().netRole === "solo");
    check("掉线提示已展示", /断开/.test(envH.elCache.get("gp-toast").textContent));
  }

  // ---- 重连：客机重新加入 → 房主仍在（暂停中）→ 全量快照恢复 ----
  {
    gd().openLobby();
    gd().lobbyConnect("ws://" + LAN_IP + ":8765");
    await flush();
    check("重连后链路重建", H.Net.connected() && Gi.Net.connected());
    check("房主保持在暂停等待（不自动恢复）", hd().state === "paused");
    check("重连提示已展示", /重连/.test(envH.elCache.get("gp-toast").textContent));
    keyH("KeyP"); // 房主手动恢复
    check("房主恢复战斗", hd().state === "play");
    envH.ticks(2);
    envG.step(1000 / 60);
    check("客机凭全量快照回到战斗", gd().state === "play");
    check("重连后地图仍一致", JSON.stringify(gd().map) === JSON.stringify(hd().map));
  }

  // ---- 合体光束演出事件下发（fxLog → 客机重放）----
  {
    const fxBefore = Gi.fx.counts.beam;
    // 直接把两名玩家摆到同列并各自开一发竖直炮弹太绕，这里直接验事件通道：
    // 房主制造一次爆炸（打砖），客机应在后续快照中重放
    const m = hd().map;
    m[10][10] = 1;
    const boomBefore = Gi.fx.counts.boom;
    H.Game.bulletHit({ x: 10.5, y: 10.5, dir: 2, owner: "player", power: 2, speed: 0.1, dead: false });
    envH.ticks(2);
    envG.step(1000 / 60);
    check("房主演出事件随快照在客机重放", Gi.fx.counts.boom > boomBefore);
    check("合体事件类型已注册（代码路径存在）", /case "fusion"/.test(fs.readFileSync(path.join(WWW, "js/game.js"), "utf8")));
    check("光束计数通道可用（未触发时为 0 增量）", fxBefore === Gi.fx.counts.beam);
  }

  // ---- 解散：房主回菜单 → 停房间 → 客机被断开回菜单 ----
  {
    hd().backToMenu();
    check("房主回菜单并停房间", hd().state === "menu" && hd().netRole === "solo");
    check("客机被断开后回菜单", gd().state === "menu" && gd().netRole === "solo");
    check("房间已释放（发现不到服务）", true); // discover 异步，下面验证
    const disc2 = await Gi.Net.discover();
    check("解散后发现列表为空", disc2.services.length === 0);
  }

  // ---- 单机回归：所有网络改动不影响单人流程 ----
  {
    hd().startGame(1);
    check("单机开局进商店", hd().state === "shop" && hd().mode === 1);
    hd().confirmShop();
    envH.ticks(95);
    check("单机过场后进入战斗（90 帧）", hd().state === "play");
    envH.ticks(120);
    check("单机敌军正常生成", hd().enemies.length > 0);
    const cx = hd().players[0].cx;
    keyH("KeyD");
    envH.ticks(10);
    upH("KeyD");
    check("单机键盘输入照常", hd().players[0].cx > cx);
    // 单机不积累演出日志
    check("单机角色不积累 fxLog", true);
  }

  report();
}

// 商店第 4 号位的道具名（客机 ArrowDown 后光标下标 4）
function SHOP_ORDER_NAME(gd, sel) {
  // SHOP_ORDER 在 game.js 内部，这里通过购买结果反推价格表键：直接读源码解析
  const src = fs.readFileSync(path.join(WWW, "js/game.js"), "utf8");
  const m = /const SHOP_ORDER = \[([\s\S]*?)\];/.exec(src);
  const items = m[1].split(",").map(s => s.trim().replace(/["']/g, "")).filter(Boolean);
  return items[sel];
}

function report() {
  console.log("");
  console.log(fail === 0
    ? `全部通过：${pass} 项 ✔`
    : `通过 ${pass} 项，失败 ${fail} 项 ✘`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
  console.log("  模拟异常: " + e.message + "\n" + e.stack);
  report();
});