---
name: Android LAN Co-op
overview: 在 `h5-games/tank3D-android/` 新建 Capacitor + WebView 移植版：单人本地照旧；原「双人合作」改为两台 Android 局域网主机权威合作（Host=P1，Guest=P2）。
todos:
  - id: scaffold
    content: 新建 tank3D-android：复制 www 资源、Capacitor Android 脚手架、单机可运行
    status: pending
  - id: mobile-ui
    content: 大厅 UI 壳、菜单改局域网合作、触控道具键与 WebView 适配
    status: pending
  - id: lan-plugin
    content: 实现 LanHost Capacitor 插件：WS 服务/客户端、本机 IP、NSD 发现
    status: pending
  - id: net-protocol
    content: 新增 net.js；game.js Host 权威 update + Guest applySnap 分流
    status: pending
  - id: sync-flow
    content: 商店/暂停/选关/断线重连与 setTimeout→tick 对齐
    status: pending
  - id: docs-test
    content: smoke-test、AGENTS.md、父级索引与根导航卡片
    status: pending
isProject: false
---

# Android 局域网合作移植计划（Capacitor）详细方案如下。

## 目标与边界

- **新建目录**：[E:\h5-games\tank3D-android\](E:\h5-games\tank3D-android\)，不改动现有 [tank3D/](E:\h5-games\tank3D\)。
- **壳**：Capacitor Android + WebView（`https://localhost` 加载 `www/`），保留经典 `<script>` + 本地 Three IIFE，无 CDN / 无 ES Module 运行时依赖。
- **玩法**：单人 / 单人选关 / 无尽仍本机单机；菜单「双人合作」改为 **局域网合作**（两机各控一辆，打 AI，保留借命与合体光束）。不做 PvP。
- **角色**：建房方 = Host = P1；加入方 = Guest = P2。

## 架构

```mermaid
sequenceDiagram
  participant HostUI as Host_WebView
  participant HostNative as LanHost_Plugin
  participant GuestUI as Guest_WebView

  HostUI->>HostNative: startServer
  HostNative-->>HostUI: localIp_port
  GuestUI->>HostNative: connect ws://ip:port
  loop 每逻辑帧
    GuestUI->>HostNative: input
    HostNative->>HostUI: onMessage input
    HostUI->>HostUI: update 权威模拟
    HostUI->>HostNative: broadcast snapshot
    HostNative->>GuestUI: state
    GuestUI->>GuestUI: 仅 apply + draw
  end
```

- **权威模拟只在 Host**：完整跑现有 `update()`（生成、AI、弹道、地形、道具、借命、合体、胜负）。
- **Guest**：采集本机触控/手柄 → 发输入；收快照后写实体并 `draw`；不跑 `Math.random` / AI / 碰撞权威逻辑。
- **本机表现**：Three 渲染、`FX`、`AudioSys`、HUD、震动两端各自播放（Host 在快照里带事件标记：爆炸/拾取/合体等）。

## 目录结构

```
tank3D-android/
├── AGENTS.md
├── package.json              # @capacitor/core/cli/android + sync/copy 脚本
├── capacitor.config.json
├── www/                      # 从 tank3D 拷贝并改造的游戏
│   ├── index.html
│   ├── style.css
│   ├── lib/three.min.js
│   └── js/                   # 原 10 个脚本 + net.js
├── android/                  # Capacitor 生成
├── plugins/lan-host/         # 本地 Capacitor 插件（Kotlin WS + 局域网发现）
└── smoke-test.js             # 协议/角色/输入序列化冒烟
```

同步更新父级 [E:\h5-games\AGENTS.md](E:\h5-games\AGENTS.md) 游戏索引，以及根 [index.html](E:\h5-games\index.html) 导航卡片。

## 原生插件 `LanHost`

WebView **不能监听端口**，Host 侧必须原生提供服务。

Kotlin 插件职责：

- `getLocalIp()`：返回 Wi‑Fi IPv4
- `startHost(port)` / `stopHost()`：本机 WebSocket 服务（如 OkHttp / Java-WebSocket），只接受 1 个 Guest
- `connect(url)` / `disconnect()`：Guest 客户端
- `send(data)` / 事件 `message` / `peerConnected` / `peerDisconnected`
- `advertise()` / `discover()`：Android NSD（`_tank3d._tcp`），失败时 UI 回退为「显示 IP + 手动输入」

权限：`INTERNET`、`CHANGE_WIFI_MULTICAST_STATE`、`ACCESS_NETWORK_STATE`。

## JS 联网层 [`www/js/net.js`](E:\h5-games\tank3D-android\www\js\net.js)

精简二进制/JSON 文本协议（LAN 两人对延迟不敏感，优先可读 JSON）：

| 方向 | 类型 | 内容 |
|------|------|------|
| G→H | `hello` | 协议版本 |
| H→G | `welcome` | 分配 `p2`、难度、关卡锁信息 |
| G→H | `input` | `frameAck`, `dir`, `fire`, `item`, 商店/菜单命令 |
| H→G | `snap` | `frameNo`, `state`, 双方坦克/敌军/Boss/子弹/道具、脏地形格、HUD 数字、FX 事件队列 |
| 双向 | `ping`/`lobby` | 准备、断线、返回菜单 |

输入：Guest 每渲染帧或状态变化发一次；Host 在自己的固定步 `update` 前合并「本机 P1 输入 + 最新 Guest P2 输入」（缺包沿用上一帧）。

## 游戏逻辑改造（相对 tank3D 的差分）

主要改 [`www/js/game.js`](E:\h5-games\tank3D-android\www\js\game.js) / [`www/index.html`](E:\h5-games\tank3D-android\www\index.html)：

1. **菜单**：`data-mode="1"` 文案改为「局域网合作」→ 进入大厅遮罩（创建房间 / 加入房间 / 返回），不再同机双键盘开双人。
2. **大厅**：Host 点创建 → 启插件、展示 IP/房间名、等 Guest；Guest 发现列表或填 IP 连接；双方确认难度后 Host 进选关（或大厅直接带关卡列表仅 Host 可选）。
3. **输入分流**：触控摇杆/开火/新增道具键只驱动 **本机角色**；去掉「双人单手柄把垫 ① 分给 P2」的同机逻辑。
4. **模拟分流**：
   - `net.role === 'host'`：现有 `update()` + 广播 `snap`
   - `net.role === 'guest'`：跳过 `update()`，`applySnap()` 后只渲染
   - `net.role === 'solo'`：行为与现 tank3D 单人一致
5. **墙钟改 tick**：intro / 基地毁 / 全灭等 `setTimeout` 改为 Host 帧计数，避免两端不同步。
6. **商店**：各买各的背包；「开战」仅 Host 可点（Guest 显示等待）；购买命令经 `input` 上报。
7. **暂停**：任一方请求 → Host 置 `paused` 并写入快照；失焦自动暂停改为「仅 Host 失焦暂停」，Guest 失焦不停主机模拟（避免误停），可选提示「已后台」。
8. **断线**：Guest 掉线 → Host 暂停并提示重连/回菜单；重连成功后发全量 `snap`。

渲染层（`scene.js` 等）尽量不动；逻辑仍只经 `Render.*` / `FX.*`。

## 移动端体验（移植必做）

- 沿用现有 `#touch-ui`，补 **道具键**（原双人 F/0 在手机上不可用）。
- Capacitor 沉浸式状态栏 / 横屏锁定（游戏为俯视战场，保持与 H5 相同竖屏或按现布局竖屏；若现 UI 偏竖屏则锁定 portrait）。
- 首点菜单 `AudioSys.unlock()`（已有）确保 WebAudio 在 WebView 可播。
- `localStorage` 继续 try/catch；键名加 `tank3d_android` 前缀避免与浏览器版互相覆盖（可选但推荐）。

## 测试与交付

- `npm test`：在 Node 里测协议编解码、`applySnap` 字段完整性、大厅状态机（WebGL 仍用桩）。
- 真机：同 Wi‑Fi 两机，建房→加入→选关→商店→战斗→借命/合体→过关/断线重连。
- 文档：`tank3D-android/AGENTS.md` 写清启动（`npx cap sync` / Android Studio 运行）、Host 权威模型、插件 API；父级索引加一行。

## 实施顺序

1. 脚手架：复制 tank3D → `www/`，Capacitor init，能单机打一关。
2. 触控道具键 + 菜单文案/大厅 UI 壳。
3. `LanHost` 插件：WS + IP + NSD。
4. `net.js` + `game.js` Host/Guest 分流与快照协议。
5. 商店/暂停/断线与 tick 化定时器。
6. 冒烟测试、父级索引与 AGENTS。

## 明确不做

- 不改 [tank3D/](E:\h5-games\tank3D\) 原版。
- 不做公网联机、不做 PvP、不做同机双人键鼠模式（本移植内移除）。
- 不引入 Unity / 原生渲染重写。"

---

## 目标与边界

- **新建目录**：[E:\h5-games\tank3D-android\](E:\h5-games\tank3D-android\)，不改动现有 [tank3D/](E:\h5-games\tank3D\)。
- **壳**：Capacitor Android + WebView（`https://localhost` 加载 `www/`），保留经典 `<script>` + 本地 Three IIFE，无 CDN / 无 ES Module 运行时依赖。
- **玩法**：单人 / 单人选关 / 无尽仍本机单机；菜单「双人合作」改为 **局域网合作**（两机各控一辆，打 AI，保留借命与合体光束）。不做 PvP。
- **角色**：建房方 = Host = P1；加入方 = Guest = P2。

## 架构

```mermaid
sequenceDiagram
  participant HostUI as Host_WebView
  participant HostNative as LanHost_Plugin
  participant GuestUI as Guest_WebView

  HostUI->>HostNative: startServer
  HostNative-->>HostUI: localIp_port
  GuestUI->>HostNative: connect ws://ip:port
  loop 每逻辑帧
    GuestUI->>HostNative: input
    HostNative->>HostUI: onMessage input
    HostUI->>HostUI: update 权威模拟
    HostUI->>HostNative: broadcast snapshot
    HostNative->>GuestUI: state
    GuestUI->>GuestUI: 仅 apply + draw
  end
```

- **权威模拟只在 Host**：完整跑现有 `update()`（生成、AI、弹道、地形、道具、借命、合体、胜负）。
- **Guest**：采集本机触控/手柄 → 发输入；收快照后写实体并 `draw`；不跑 `Math.random` / AI / 碰撞权威逻辑。
- **本机表现**：Three 渲染、`FX`、`AudioSys`、HUD、震动两端各自播放（Host 在快照里带事件标记：爆炸/拾取/合体等）。

## 目录结构

```
tank3D-android/
├── AGENTS.md
├── package.json              # @capacitor/core/cli/android + sync/copy 脚本
├── capacitor.config.json
├── www/                      # 从 tank3D 拷贝并改造的游戏
│   ├── index.html
│   ├── style.css
│   ├── lib/three.min.js
│   └── js/                   # 原 10 个脚本 + net.js
├── android/                  # Capacitor 生成
├── plugins/lan-host/         # 本地 Capacitor 插件（Kotlin WS + 局域网发现）
└── smoke-test.js             # 协议/角色/输入序列化冒烟
```

同步更新父级 [E:\h5-games\AGENTS.md](E:\h5-games\AGENTS.md) 游戏索引，以及根 [index.html](E:\h5-games\index.html) 导航卡片。

## 原生插件 `LanHost`

WebView **不能监听端口**，Host 侧必须原生提供服务。

Kotlin 插件职责：

- `getLocalIp()`：返回 Wi‑Fi IPv4
- `startHost(port)` / `stopHost()`：本机 WebSocket 服务（如 OkHttp / Java-WebSocket），只接受 1 个 Guest
- `connect(url)` / `disconnect()`：Guest 客户端
- `send(data)` / 事件 `message` / `peerConnected` / `peerDisconnected`
- `advertise()` / `discover()`：Android NSD（`_tank3d._tcp`），失败时 UI 回退为「显示 IP + 手动输入」

权限：`INTERNET`、`CHANGE_WIFI_MULTICAST_STATE`、`ACCESS_NETWORK_STATE`。

## JS 联网层 `www/js/net.js`

精简 JSON 文本协议（LAN 两人对延迟不敏感，优先可读）：

- Guest→Host `hello` / `input`（方向、开火、道具、商店与菜单命令）
- Host→Guest `welcome` / `snap`（`frameNo`、`state`、双方坦克/敌军/Boss/子弹/道具、脏地形格、HUD、FX 事件）
- 双向 `lobby` / 断线提示

输入：Guest 按变化或每帧发送；Host 在固定步 `update` 前合并「本机 P1 + 最新 Guest P2」（缺包沿用上一帧）。

## 游戏逻辑改造（相对 tank3D 的差分）

主要改 `www/js/game.js` / `www/index.html`：

1. **菜单**：原双人项改为「局域网合作」→ 大厅（创建 / 加入 / 返回）。
2. **大厅**：Host 启插件并展示 IP；Guest 发现或填 IP；难度与选关由 Host 主导。
3. **输入**：触控只控本机角色；增加触控道具键；去掉同机双人键鼠/单手柄分派逻辑。
4. **模拟**：Host 跑 `update()` 并广播；Guest `applySnap()` 后只渲染；solo 与现单人一致。
5. **定时器**：intro / 基地毁 / 全灭等改为 Host 帧计数。
6. **商店 / 暂停 / 断线**：开战仅 Host；暂停经 Host；Guest 掉线 Host 暂停并可全量快照重连。

渲染层（`scene.js` 等）尽量不动。

## 移动端体验

- 触控补道具键；Capacitor 沉浸式与屏幕方向与现 UI 对齐；菜单手势解锁 WebAudio；`localStorage` try/catch，键名建议 `tank3d_android_*` 前缀。

## 测试与交付

- Node 冒烟：协议编解码、`applySnap`、大厅状态机（WebGL 桩）。
- 真机：同 Wi‑Fi 建房→战斗→借命/合体→断线重连。
- `AGENTS.md` + 父级索引 + 根导航卡片。

## 明确不做

- 不改原版 `tank3D/`；不做公网/PvP/同机双人；不引入 Unity 或原生渲染重写。
