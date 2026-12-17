# AGENTS.md — 坦克大战 3D 手机版（tank3D-android · LAN Co-op）

## 项目简介

`tank3D/` 的 **Android 移植 + 局域网合作重制版**：Capacitor WebView 壳加载 `www/`，玩法、渲染、UI 与 `tank3D/` 同源（架构约定见 [tank3D/AGENTS.md](../tank3D/AGENTS.md)，先读它）。差异只有一处核心改动：

- **单机 / 单人选关 / 无尽**：与原版的单机流程完全一致（`Net` 角色为 `solo`，所有网络分支短路）。
- **原「双人合作」→「局域网合作」**：两台手机连同一 Wi-Fi，一台**创建房间**（房主 = P1，跑全部权威模拟），一台**加入房间**（客机 = P2，只采输入发回、收快照只画不算）。对战 AI、借命、合体光束等全部保留；**没有** PvP、没有公网对战、没有同屏双人。

**`tank3D/` 是上游参照，绝不反向修改**；本目录 `www/` 是独立拷贝，改这里不动那边。

## 技术栈

- **Capacitor 6**（npm 仅作为构建工具，不进运行时）+ Android WebView，`androidScheme: https` 加载 `www/`
- 游戏层与原 tank3D 相同：原生 HTML/CSS/JS + **Three.js r170 本地 IIFE**（`www/lib/three.min.js`），经典 `<script>`，无 CDN / ES Module
- **`LanHost` Capacitor 插件（Kotlin）**：`plugins/lan-host/`
  - WebSocket 服务 / 客户端：Java-WebSocket 1.5.7（房主开服务端，默认端口 8765，**只接受 1 个客机**，满员回「房间已满」）
  - 房间发现：Android NSD（`_tank3d._tcp`）注册 / 发现；发现失败可手输 `ws://ip:port`
  - 权限（插件 manifest 合并注入）：`INTERNET`、`CHANGE_WIFI_MULTICAST_STATE`、`ACCESS_NETWORK_STATE`、`ACCESS_WIFI_STATE`
  - JS 侧直读 `window.Capacitor.Plugins.LanHost`（无打包器）；`plugins/lan-host/src/index.js` 只是 CJS 占位桩
- App 锁横屏（`sensorLandscape`）；appId `com.h5games.tank3d`

## 文件结构

```
tank3D-android/
├── package.json          # devDeps 性质：@capacitor/* + lan-host(file:)；scripts: test / sync / open:android
├── capacitor.config.json # appId / webDir=www / androidScheme=https
├── android/              # cap sync 生成的原生工程（不要手改，改动要么走 cap，要么进插件）
├── plugins/lan-host/     # Kotlin 原生插件（WebSocket + NSD）
│   ├── src/index.js      # CJS 占位（WebView 层不走它）
│   └── android/…/LanHostPlugin.kt
├── smoke-test.js         # node smoke-test.js（双实例 host/guest + 假插件，WebGL 桩替代）
└── www/                  # 游戏本体 = tank3D 拷贝 + 局域网层
    ├── index.html        # + 局域网大厅遮罩 ov-lobby + 触屏道具键 tc-item
    ├── style.css         # + 大厅 / tc-item 样式
    ├── lib/three.min.js  # 同 tank3D（升级 Three 参照 tank3D/scripts/bundle-three.mjs 重打包）
    └── js/
        ├── net.js        # ★ 联网层（本目录新增）：角色 / 插件桥 / 协议 / 输入缓存
        ├── game.js       # ★ 主逻辑：host 权威 + guest 快照镜像（见下）
        ├── config.js / entities.js / audio.js / gamepad.js
        └── scene.js / tanks3d.js / effects3d.js / hud3d.js / main.js  # 同 tank3D
```

## 网络架构（核心）

### 角色与权威

| | 房主 host（P1） | 客机 guest（P2） |
|---|---|---|
| 模拟 | 跑完整 `update()`（AI / 碰撞 / 随机全在这） | **绝不跑** `update()`、不碰 `Math.random` |
| 输入 | 本机 P1 键位 + 客机回传的 P2 输入 | 本机键位采成 `input` 包发出 |
| 画面 | 直接画 | 只按快照写实体再画（`applySnap`） |
| 状态切换 | 各入口函数直接切 | `guestEnterState(s)` 按快照状态搭遮罩 / 横幅 |

- `frame()`：客机在累加器逻辑**之前**分流到 `guestFrame()`（采样输入 → `Net.sendInput` → 应用最新快照 → 重放演出队列 → 画）；房主每渲染帧 `Net.send({t:"snap", ...buildSnap()})`（UDP 式：丢包等下一份覆盖，不重发）。
- 房主 `update()` 中 P2 的 dir/fire 取 `Net.getGuestInput()`（缺包沿用上一帧），道具边沿取 `Net.consumeGuestItem()`（消费一次即清）。

### 协议（JSON 文本，`t` 为类型；net.js 头注释有全表）

- G→H `input {n,d,f,it}`：每渲染帧一条（序号去重 / 乱序丢弃）
- G→H `cmd {c,…}`：`buy`（商店代购）/ `shopGo` / `pause` / `resume` / `restart` / `clearNext` / `overRetry` / `endingNext`——房主 `guestCmd()` 幂等执行（状态不符丢弃）
- G→H `hello`、H→G `welcome {dk,ver,mode}`（握手 / 难度同步）、双向 `bye`
- H→G `snap`：权威快照，字段见 `buildSnap()`

### 快照要点（改动时保持）

- **全图按需下发**：任何改地图格子的地方必须 `mapVersion++`（现有埋点：startStage / 冲撞碎砖 / 子弹打钢打砖 / 光束清墙 / wall 道具 / 基地钢墙还原）；`buildSnap` 仅在 `mapVersion !== sentMapVersion` 时带 `map/grass/baseWalls`。**新增地图修改点忘了 bump 版本号 = 客机地形不同步**。
- **坦克序列化**：`serTank` 遍历全部自有可枚举属性（class 方法不可枚举自动排除），子弹压成定长数组；`deserTank` 按快照重建 `Tank` 实例。Boss 不单独存——客机扫 `enemies` 里 `kind === "boss"` 重建引用。
- **演出事件不丢**：房主 `hostFx([...])` 追加进 `fxLog`（上限 96），`buildSnap` 取走即清进 `snap.fx`；**客机在收包侧（`onNetMessage`）就把 fx 挪进 `fxQueue`**、`guestFrame` 统一重放——因为一帧可能到达多份快照而只应用最后一份，事件若留在快照里会丢。新增演出同步 = hostFx 埋点 + `replayFx` 加 case。
- **setTimeout 全部改帧计数**（单机也一样）：开场横幅 `introFrames`（90）、基地被毁判负 `eagleOverDelay`（48）、全军覆没判负 `overDelay`（54）、结局翻页 `endingFrames`（192），由 `netTickTimers()` 在 tick 循环里递减；`startStage` / `backToMenu` 清零（等价原 runId 令牌作废）。**不要往这两个函数里加 wall-clock 定时器**，否则暂停 / 客机会漂移。

### 大厅与断线语义

- 菜单第二项「局域网合作」→ `openLobby()`（state `lobby`）：创建房间显示 `ws://ip:port`；加入侧 NSD 自动发现预填、可手输。无插件环境（浏览器直开）`Net.available()` 为 false，入口点击只提示不进大厅。
- 客机加入：房主发 `welcome` + 进选关；客机停在大厅卡等房主开战（`stagesel` 客机不参与，属预期 UX）。
- **客机掉线**：房主自动暂停 + 提示「等待重连或返回菜单」，房间保留；**重连**：`sentMapVersion = 0` 强制全量快照，房主保持暂停等手动「继续」。
- **房主掉线 / 解散**：客机 `backToMenu()`（内部 `Net.disconnect()` + `Net.reset()` 回 solo）；房主 `backToMenu()` 内部 `Net.stopHost()`。两个入口都收在 `backToMenu` 里，覆盖所有退出路径。
- 商店：各自只能动自己的栏（客机键盘 / 手柄分支只操作 P2 区），购买 / 开战发 `cmd` 由房主权威扣款；「开战」按钮双方都按也以后者房主为准。
- 暂停：任一方按暂停 → 客机发 `cmd`、房主直接切；快照把双方带进 `paused`。**失焦自动暂停只在非客机生效**（`!Net.isGuest()`）。

## 运行与测试

```bash
# 测试（无需 Android 环境）：配置 + 工程结构 + 双实例 host/guest 全流程
node smoke-test.js        # 或 npm test

# 装到手机：
npm install
npx cap sync android      # www + 插件同步进 android/
npx cap run android       # 或 Android Studio 打开 android/ 运行
```

游玩：两台手机装同一 APK、连**同一 Wi-Fi**，一台「创建房间」一台「加入房间」（发现失败手输地址）。APK 内才有 LanHost 插件；浏览器直开 `www/index.html` 只能玩单机。

smoke-test 覆盖：配置 / 地图、工程结构（大厅 UI / 权限 / 横屏锁）、**双完整游戏实例共享内存假插件**跑 建房→加入→商店命令→开战→输入回传→快照镜像→暂停→掉线→重连→解散→单机回归。假插件在 `smoke-test.js` 的 `makeLan()`，语义对齐 Kotlin 插件（send 同步路由、connect/disconnect 双向事件）。

## 约定与注意点

- **先读 [tank3D/AGENTS.md](../tank3D/AGENTS.md)**：渲染 / 逻辑分层（`Render.*` / `FX.*`）、`allTanks()` 复用缓冲、`grassMask` 引用缓存、烘焙贴图 `vnoise/fbm`、遮罩不出战场、状态切换不闪等约定全部继承适用。
- **客机铁律**：guest 分支里不出现 `update()` / 敌 AI / 碰撞判定 / 计分 / `Math.random`；一切状态以快照为准，本地只做 UI 与输入采集。`guestEnterState` 只搭遮罩不跑逻辑。
- **改地图必须 `mapVersion++`**（见上）；客机 `grass` 整体换新数组（符合 grassMask 按引用缓存约定）。
- **localStorage 键名不加前缀**：与 tank3D 相同（`tank3d_*`）——两个 App 的 WebView 存储天然隔离，浏览器直开时共享属预期。
- 全中文 UI 与注释；音频 WebAudio 合成（`AudioSys.unlock()` 已挂首次触摸 / 按键）。
- `game.js` 的 `debug()` 暴露了测试钩子（`buildSnap` / `applySnap` / `resendMap` / `openLobby` / `lobbyHost` / `lobbyConnect` 等），冒烟测试依赖它们，删改前先看 `smoke-test.js`。
- 原生侧改动流程：改 `plugins/lan-host/` 或 `android/` 后必须 `npx cap sync android`；插件回调一律 `Handler(Looper.getMainLooper())`  post 回主线程再发 Capacitor 事件。
- Three.js 升级：在 `tank3D/` 重打包后把 `lib/three.min.js` 拷过来，两边保持一致。