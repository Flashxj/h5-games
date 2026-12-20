// 炸弹人 3D · 手柄输入（Gamepad API）
// 双手柄双人合作 · 菜单导航（长按自动重复）· 震动反馈 · 连接检测
// 纯轮询实现：由主循环每帧调用 poll()，不依赖 gamepadconnected 事件，兼容性最好
// 注意：浏览器要求连接后按任意键，手柄才会出现在 navigator.getGamepads() 中
"use strict";

const GamepadInput = (() => {
  // W3C 标准手柄按键索引
  const BTN = {
    A: 0, B: 1, X: 2, Y: 3,
    LB: 4, RB: 5, LT: 6, RT: 7,
    BACK: 8, START: 9, L3: 10, R3: 11,
    DUP: 12, DDOWN: 13, DLEFT: 14, DRIGHT: 15,
  };
  const BTN_KEYS = Object.keys(BTN);
  // 菜单导航方向：0上 1右 2下 3左（与 tank3D 一致；战斗移动走独立的 moveX/moveY）
  const DIR_NAMES = ["up", "right", "down", "left"];
  const HAT_MOVE = [
    [0, -1], [1, -1], [1, 0], [1, 1],
    [0, 1], [-1, 1], [-1, 0], [-1, -1],
  ];

  const DEADZONE = typeof GP_DEADZONE === "number" ? GP_DEADZONE : 0.35;
  const NAV_DELAY = typeof GP_NAV_DELAY === "number" ? GP_NAV_DELAY : 22;
  const NAV_RATE = typeof GP_NAV_RATE === "number" ? GP_NAV_RATE : 7;

  let changeListener = null; // 连接变化回调
  let testPads = null;       // 冒烟测试注入的虚拟手柄
  let lastPadCount = 0;      // 上次轮询到的手柄数（连接变化检测之一）
  let forceChange = false;   // 注入手柄后强制下一次轮询上报变化

  function makeSlot() {
    return {
      pad: null, padKey: "", connected: false, id: "",
      prev: {}, cur: {}, edges: {}, // 上一帧 / 本帧按键（两对象逐帧轮换，不新建）、本帧按键沿
      dir: -1, moveX: 0, moveY: 0,  // 菜单四向 / 战斗移动（可斜向，对齐键盘）
      nav: -1, hold: 0, impulse: -1, // 导航方向 / 按住帧数 / 本帧导航脉冲
    };
  }
  const slots = [makeSlot(), makeSlot()]; // 槽位 0 → 手柄①，槽位 1 → 手柄②

  function nav() {
    if (typeof navigator !== "undefined" && navigator && typeof navigator.getGamepads === "function") return navigator;
    if (typeof window !== "undefined" && window && window.navigator && typeof window.navigator.getGamepads === "function") return window.navigator;
    return null;
  }

  const NO_PADS = [];
  function livePads() {
    const n = nav();
    if (!n) return NO_PADS;
    try {
      const all = n.getGamepads();
      if (!all) return NO_PADS;
      // 按硬件 index 排序，避免稀疏数组/热插拔导致 ①② 对调
      const list = [];
      for (let i = 0; i < all.length; i++) if (all[i]) list.push(all[i]);
      if (list.length > 1) list.sort((a, b) => (a.index || 0) - (b.index || 0));
      return list;
    } catch (e) { return NO_PADS; }
  }

  function pads() {
    if (testPads) return testPads.filter(Boolean);
    return livePads();
  }

  // 读单个按键：pressed 或模拟量过半（扳机键）
  function btnOn(b, i) {
    const v = b[i];
    return !!v && (v.pressed === true || (v.value || 0) > 0.5);
  }

  // 菜单方向判定：十字键 > 帽开关轴（老式手柄 axes[9]）> 左摇杆（取主轴）
  function padDir(pad) {
    if (!pad) return -1;
    const b = pad.buttons || [];
    if (btnOn(b, BTN.DUP)) return 0;
    if (btnOn(b, BTN.DDOWN)) return 2;
    if (btnOn(b, BTN.DLEFT)) return 3;
    if (btnOn(b, BTN.DRIGHT)) return 1;
    const ax = pad.axes || [];
    if (ax.length >= 10) {
      const hat = Math.round(ax[9] === undefined ? -1 : ax[9]);
      if (hat >= 0 && hat <= 7) return [0, 0, 1, 1, 2, 2, 3, 3][hat];
    }
    if (ax.length >= 2) {
      const x = ax[0] || 0, y = ax[1] || 0;
      if (Math.abs(x) > DEADZONE || Math.abs(y) > DEADZONE) {
        return Math.abs(x) > Math.abs(y) ? (x > 0 ? 1 : 3) : (y > 0 ? 2 : 0);
      }
    }
    return -1;
  }

  // 战斗移动：十字键可斜向；帽开关保留斜向；左摇杆默认走主轴，两轴都明显推出才斜走
  function padMove(pad) {
    if (!pad) return { x: 0, y: 0 };
    const b = pad.buttons || [];
    let x = 0, y = 0;
    if (btnOn(b, BTN.DLEFT)) x -= 1;
    if (btnOn(b, BTN.DRIGHT)) x += 1;
    if (btnOn(b, BTN.DUP)) y -= 1;
    if (btnOn(b, BTN.DDOWN)) y += 1;
    if (x || y) return { x, y };
    const ax = pad.axes || [];
    if (ax.length >= 10) {
      const hat = Math.round(ax[9] === undefined ? -1 : ax[9]);
      if (hat >= 0 && hat <= 7) return { x: HAT_MOVE[hat][0], y: HAT_MOVE[hat][1] };
    }
    if (ax.length >= 2) {
      const sx = ax[0] || 0, sy = ax[1] || 0;
      const axOn = Math.abs(sx) > DEADZONE, ayOn = Math.abs(sy) > DEADZONE;
      if (axOn || ayOn) {
        const diagMin = typeof GP_DIAG_MIN === "number" ? GP_DIAG_MIN : 0.62;
        // 两轴都明显推出才斜走；否则取主轴，避免走廊里轻微漂移蹭墙
        if (axOn && ayOn && Math.abs(sx) >= diagMin && Math.abs(sy) >= diagMin) {
          return { x: sx > 0 ? 1 : -1, y: sy > 0 ? 1 : -1 };
        }
        if (!ayOn || Math.abs(sx) >= Math.abs(sy)) return { x: sx > 0 ? 1 : -1, y: 0 };
        return { x: 0, y: sy > 0 ? 1 : -1 };
      }
    }
    return { x: 0, y: 0 };
  }

  function padKeyOf(pad, i) {
    return pad ? (pad.id || "pad") + "#" + (pad.index === undefined ? i : pad.index) : "";
  }

  // 更新一个槽位；返回该槽位的连接 / 设备身份是否变化（供 poll 汇总上报）
  function updateSlot(i, pad) {
    const s = slots[i];
    const key = padKeyOf(pad, i);
    const isNewDevice = !!pad && key !== s.padKey; // 新连接 / 换手柄
    const identityChanged = (!!pad !== s.connected) || isNewDevice;
    s.pad = pad || null;
    s.padKey = key;
    s.connected = !!pad;
    s.id = pad ? (pad.id || "手柄 " + (i + 1)) : "";
    s.dir = -1; s.moveX = 0; s.moveY = 0; s.impulse = -1;

    if (!pad) {
      s.prev = {}; s.cur = {}; s.edges = {}; s.nav = -1; s.hold = 0; // 断开是罕见事件，这里新建无妨
      return identityChanged;
    }

    const b = pad.buttons || [];
    const cur = s.cur, prev = s.prev, e = s.edges;
    for (let k = 0; k < BTN_KEYS.length; k++) {
      const name = BTN_KEYS[k];
      cur[name] = btnOn(b, BTN[name]);
    }
    // 新连接的那次按压（浏览器要求按键才上报手柄）不产生事件，防误触发
    if (isNewDevice) {
      for (let k = 0; k < BTN_KEYS.length; k++) prev[BTN_KEYS[k]] = cur[BTN_KEYS[k]];
    }
    for (let k = 0; k < BTN_KEYS.length; k++) {
      const name = BTN_KEYS[k];
      e[name] = cur[name] && !prev[name];
    }
    // 轮换：本帧按键对象下一帧当作"上一帧"用，不每帧新建
    s.prev = cur;
    s.cur = prev;

    s.dir = padDir(pad);
    const mv = padMove(pad);
    s.moveX = mv.x;
    s.moveY = mv.y;

    // 导航脉冲：按下沿 + 长按自动重复（模仿键盘自动重复手感）
    if (s.dir !== s.nav) { s.nav = s.dir; s.hold = 0; }
    if (s.nav >= 0) {
      s.hold++;
      if (s.hold === 1 || (s.hold > NAV_DELAY && (s.hold - NAV_DELAY) % NAV_RATE === 0)) {
        s.impulse = s.nav;
      }
    }
    if (isNewDevice) s.impulse = -1; // 连接帧同样不产生导航脉冲
    return identityChanged;
  }

  // 汇总事件对象逐帧复用（handleGamepad 只读不存）
  const ev = {
    up: false, right: false, down: false, left: false,
    confirm: false, back: false, start: false, mute: false,
  };

  // 每帧调用：更新状态、检测连接变化，返回汇总的离散事件（供菜单等使用）
  function poll() {
    const list = pads();
    let changed = forceChange || list.length !== lastPadCount;
    forceChange = false;
    lastPadCount = list.length;
    for (let i = 0; i < 2; i++) {
      if (updateSlot(i, list[i])) changed = true;
    }

    if (changed && changeListener) {
      try {
        changeListener({ count: Math.min(list.length, 2), ids: slots.map(s => (s.connected ? s.id : "")) });
      } catch (e) { /* 回调异常不影响游戏 */ }
    }

    ev.up = ev.right = ev.down = ev.left = false;
    ev.confirm = ev.back = ev.start = ev.mute = false;
    for (const s of slots) {
      if (s.impulse >= 0) ev[DIR_NAMES[s.impulse]] = true;
      ev.confirm = ev.confirm || s.edges.A || s.edges.START;
      ev.back = ev.back || s.edges.B;
      ev.start = ev.start || s.edges.START;
      ev.mute = ev.mute || s.edges.BACK;
    }
    return ev;
  }

  function init(opts) {
    changeListener = (opts && opts.onChange) || null;
  }

  // ---- 持续输入查询（update 中调用）----
  function direction(i) {
    const s = slots[i];
    return s && s.connected ? s.dir : -1;
  }
  const NO_MOVE = { x: 0, y: 0 };
  function move(i) {
    const s = slots[i];
    if (!s || !s.connected) return NO_MOVE;
    return { x: s.moveX, y: s.moveY };
  }
  function bombEdge(i) {
    const s = slots[i];
    return !!(s && s.connected && s.edges && (s.edges.A || s.edges.X || s.edges.RB));
  }
  function detonateEdge(i) {
    const s = slots[i];
    // 战斗中 B 作引爆（对齐 FC）；暂停时 B 由 handleGamepad 当返回/继续
    return !!(s && s.connected && s.edges && (s.edges.B || s.edges.Y || s.edges.RT));
  }
  function itemEdge(i) {
    const s = slots[i];
    // 使用携带道具：LB / LT（其余键位已被移动/放弹/引爆占用）
    return !!(s && s.connected && s.edges && (s.edges.LB || s.edges.LT));
  }
  function connected(i) {
    const s = slots[i];
    return !!(s && s.connected);
  }
  // 单槽快照（需要按手柄独立读边沿时）
  function slotState(i) {
    const s = slots[i];
    if (!s || !s.connected) return null;
    return {
      impulse: s.impulse,
      edges: Object.assign({}, s.edges),
      dir: s.dir,
      moveX: s.moveX,
      moveY: s.moveY,
    };
  }

  // ---- 震动（支持 dual-rumble 的设备）----
  function rumbleOne(pad, ms, weak, strong) {
    const act = pad && pad.vibrationActuator;
    if (!act || typeof act.playEffect !== "function") return;
    try {
      const pr = act.playEffect("dual-rumble", {
        startDelay: 0,
        duration: ms,
        weakMagnitude: weak,
        strongMagnitude: strong,
      });
      if (pr && typeof pr.catch === "function") pr.catch(() => {});
    } catch (e) {}
  }

  // slot: 0 / 1 / "all"
  function rumble(slot, ms, weak, strong) {
    if (slot === "all") {
      for (const s of slots) rumbleOne(s.pad, ms, weak, strong);
      return;
    }
    const s = slots[slot];
    if (s) rumbleOne(s.pad, ms, weak, strong);
  }

  // 已连接手柄数（无对象分配，战斗中每 tick 的槽位映射用这个）
  function count() {
    return (slots[0].connected ? 1 : 0) + (slots[1].connected ? 1 : 0);
  }

  function status() {
    return {
      supported: !!nav(),
      count: count(),
      slots: slots.map(s => ({ connected: s.connected, id: s.id, dir: s.dir, moveX: s.moveX, moveY: s.moveY })),
    };
  }

  // 冒烟测试：注入虚拟手柄（传 null 恢复真实轮询）
  function injectPads(list) {
    testPads = list === null ? null : (list || []);
    forceChange = true; // 强制下次 poll 触发连接变化
  }

  return { init, poll, direction, move, bombEdge, detonateEdge, itemEdge, connected, slotState, rumble, status, count, injectPads };
})();
