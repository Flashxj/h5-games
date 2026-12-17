// 局域网合作 · 联网层（Host 权威 / Guest 快照）
// 传输走 Capacitor 原生插件 LanHost（WebSocket + NSD 发现）；
// 浏览器 / 冒烟测试环境没有插件时 available() 为 false，游戏层据此禁用局域网入口。
//
// 角色：solo（单机，行为与原 tank3D 一致）/ host（建房 = P1，跑权威模拟）
//       / guest（加入 = P2，只发输入、收快照）。
//
// 消息（JSON 文本，t 为类型）：
//   G→H  input {d, f, it}          本机输入（方向 -1..3 / 开火 / 道具边沿）
//   G→H  cmd   {c, ...}            商店 / 暂停 / 菜单命令（各命令见 game.js）
//   G→H  hello {}                  连接握手
//   H→G  welcome {dk, ver}         握手应答（难度等）
//   H→G  snap  {...}               权威快照（字段见 game.js buildSnap）
//   双向  bye {}                    主动断开提示
"use strict";

const Net = (() => {
  const PROTO = 1;

  let role = "solo";            // solo / host / guest
  let plugin = null;            // window.Capacitor.Plugins.LanHost（无则 null）
  let connected = false;        // 对端链路已建立
  let hostInfo = null;          // host 侧：{ ip, port }
  let guestInfo = null;         // guest 侧：{ url }
  let inputHandlers = null;     // { onMessage, onPeerConnected, onPeerDisconnected }
  let listenersBound = false;

  // host 缓存的最新 Guest 输入（缺包沿用上一帧）
  const guestInput = { dir: -1, fire: false };
  let guestItemPending = false; // Guest 道具键边沿（host 消费一次即清）
  let lastSeq = 0;              // 输入序号（去重 / 排序用）

  // ---- 插件获取 ----
  function getPlugin() {
    const cap = typeof window !== "undefined" ? window.Capacitor : null;
    if (cap && cap.Plugins && cap.Plugins.LanHost) return cap.Plugins.LanHost;
    return null;
  }

  function bindEvents() {
    if (listenersBound || !plugin) return;
    listenersBound = true;
    const cap = window.Capacitor;
    const emit = (name, data) => {
      const h = inputHandlers || {};
      const fn = h["on" + name];
      if (fn) { try { fn(data); } catch (e) { /* 回调异常不影响传输层 */ } }
    };
    // 原生桥事件：window.Capacitor.addListener(pluginName, eventName, cb)
    if (typeof cap.addListener === "function") {
      cap.addListener("LanHost", "message", (ev) => {
        if (!ev || typeof ev.data !== "string") return;
        let m = null;
        try { m = JSON.parse(ev.data); } catch (e) { return; }
        handleIncoming(m);
      });
      cap.addListener("LanHost", "peerConnected", () => {
        connected = true;
        emit("PeerConnected", {});
      });
      cap.addListener("LanHost", "peerDisconnected", (ev) => {
        connected = false;
        guestInput.dir = -1;
        guestInput.fire = false;
        guestItemPending = false;
        emit("PeerDisconnected", ev || {});
      });
    }
  }

  // 入站分发：input 走输入缓存（host 侧），其余交给游戏层
  function handleIncoming(m) {
    if (!m || typeof m !== "object") return;
    if (m.t === "input" && role === "host") {
      if (typeof m.n === "number") {
        if (m.n <= lastSeq) return; // 乱序 / 重复包丢弃
        lastSeq = m.n;
      }
      if (typeof m.d === "number") guestInput.dir = m.d;
      guestInput.fire = !!m.f;
      if (m.it) guestItemPending = true;
      return;
    }
    const h = inputHandlers;
    if (h && h.onMessage) { try { h.onMessage(m); } catch (e) { /* 同上 */ } }
  }

  // ---- 公开 API ----
  function init(opts) {
    inputHandlers = opts || {};
    plugin = getPlugin();
    bindEvents();
    return available();
  }

  function available() { return !!plugin; }
  function lanActive() { return (role === "host" || role === "guest") && connected; }

  function send(obj) {
    if (!plugin || !connected) return false;
    try {
      const pr = plugin.send({ data: JSON.stringify(obj) });
      if (pr && typeof pr.catch === "function") pr.catch(() => {});
      return true;
    } catch (e) { return false; }
  }

  function sendCmd(c, extra) {
    const m = Object.assign({ t: "cmd", c }, extra || {});
    return send(m);
  }

  // Guest 每帧发送本机输入（dir -1..3 / fire / 道具边沿）
  let inputSeq = 0;
  function sendInput(dir, fire, itemEdge) {
    if (role !== "guest" || !connected) return;
    inputSeq = (inputSeq + 1) & 0x7fffffff;
    send({ t: "input", n: inputSeq, d: dir, f: fire ? 1 : 0, it: itemEdge ? 1 : 0 });
  }

  // Host 侧：取最新 Guest 输入 / 消费道具边沿
  function getGuestInput() { return guestInput; }
  function consumeGuestItem() {
    const v = guestItemPending;
    guestItemPending = false;
    return v;
  }
  function resetInput() {
    guestInput.dir = -1;
    guestInput.fire = false;
    guestItemPending = false;
  }

  function startHost(port) {
    if (!plugin) return Promise.reject(new Error("LanHost 插件不可用"));
    role = "host";
    connected = false;
    resetInput();
    lastSeq = 0;
    return plugin.startHost(port ? { port } : {})
      .then((r) => { hostInfo = { ip: r.ip, port: r.port }; return hostInfo; });
  }

  function stopHost() {
    if (!plugin) return Promise.resolve();
    const pr = plugin.stopHost();
    role = "solo";
    connected = false;
    hostInfo = null;
    resetInput();
    return pr && pr.catch ? pr.catch(() => {}) : Promise.resolve();
  }

  function connect(url) {
    if (!plugin) return Promise.reject(new Error("LanHost 插件不可用"));
    role = "guest";
    connected = false;
    guestInfo = { url };
    const pr = plugin.connect({ url });
    if (pr && pr.catch) return pr.catch((e) => { throw e; });
    return pr;
  }

  function disconnect() {
    if (!plugin) return Promise.resolve();
    try { send({ t: "bye" }); } catch (e) { /* 链路可能已断 */ }
    const pr = plugin.disconnect();
    connected = false;
    resetInput();
    return pr && pr.catch ? pr.catch(() => {}) : Promise.resolve();
  }

  function discover() {
    if (!plugin) return Promise.resolve({ services: [] });
    const pr = plugin.discover();
    if (!pr || !pr.then) return Promise.resolve({ services: [] });
    return pr.then((r) => ({ services: (r && r.services) || [] }),
                  () => ({ services: [] }));
  }

  function getLocalIp() {
    if (!plugin) return Promise.resolve("");
    return plugin.getLocalIp().then((r) => (r && r.ip) || "", () => "");
  }

  function reset() {
    role = "solo";
    connected = false;
    hostInfo = null;
    guestInfo = null;
    inputSeq = 0;
    lastSeq = 0;
    resetInput();
  }

  function hostAddress() { return hostInfo; }
  function guestAddress() { return guestInfo; }

  return {
    PROTO,
    init, available, lanActive,
    role: () => role,
    isHost: () => role === "host",
    isGuest: () => role === "guest",
    connected: () => connected,
    startHost, stopHost, connect, disconnect, discover, getLocalIp,
    send, sendCmd, sendInput,
    getGuestInput, consumeGuestItem, resetInput,
    hostAddress, guestAddress, reset,
  };
})();

if (typeof window !== "undefined") window.Net = Net;