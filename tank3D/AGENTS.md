# AGENTS.md — 坦克大战 3D Tank3D（Battle City Stereo）

## 项目简介

用 **Three.js** 重绘的立体坦克大战：玩法对齐经典并扩展（36 关、三型 BOSS、主菜单无尽模式（通关后解锁）、通关结局字幕、双人、手柄、11 种道具、玩家多格 HP + 头顶血条、冰面滑行）。固定俯视斜角 3D 战场。**是 2D 版 `tank/` 的独立重绘，不修改原游戏**，逻辑层与 2D 版同构，便于对照。

## 技术栈

- **原生 HTML / CSS / JavaScript** + **Three.js r170**
- Three.js 为**本地 IIFE 打包** `lib/three.min.js`（挂 `globalThis.THREE`），无 CDN、无 ES Module CORS 问题 → `file://` 直开可用
- npm 仅用于**重新打包 Three**（esbuild），不参与游戏运行
- 经典 `<script>` 加载；`WebGLRenderer` 渲染 + Canvas/DOM 混合 HUD

## 文件结构

```
tank3D/
├── index.html          # UI（经典脚本，无 module）
├── style.css           # 暗色金属风 + 血条样式
├── package.json        # 仅 devDeps：three + esbuild；scripts: bundle:three / test
├── lib/three.min.js    # 本地 Three.js r170 IIFE（file:// 可用）
├── scripts/bundle-three.mjs  # 重新打包 Three 的入口
├── smoke-test.js       # node smoke-test.js（WebGL 无头环境用桩替代）
└── js/
    ├── config.js       # 关卡 / 难度（含 PLAYER_MAX_HP）/ BOSS 分配 / 无尽生成
    ├── entities.js     # 坦克 / 子弹 / 道具（逻辑实体）
    ├── audio.js        # WebAudio 合成
    ├── gamepad.js      # 手柄
    ├── game.js         # 主逻辑（1700+ 行）：状态机 / AI / BOSS / 扣血→掉命
    ├── scene.js        # Three 场景 / 地形 / Render API（900+ 行）→ window.Render / window.FX
    ├── tanks3d.js      # 程序化坦克模型（Tanks3D）
    ├── effects3d.js    # 3D 粒子 / 震屏（Effects3D）
    ├── hud3d.js        # 投影头顶血条
    └── main.js         # 启动入口 boot()
```

## 核心架构

### 启动顺序（main.js `boot()`）

1. 取 `#board` canvas，检查 `THREE` 是否加载（未加载显示 boot-error）
2. `Scene3D.create(canvas, wrap)` → 内部挂 **`window.Render`**（RenderAPI）与 **`window.FX`** 全局
3. `Game.init()` 启动逻辑

**关键**：`game.js` 通过全局 `Render.*` / `FX.*` 调用 3D 层，逻辑与渲染解耦。

### 渲染 API（scene.js → RenderAPI）

`Scene3D.create` 返回 `{ Render, FX, resize, scene, camera, renderer }`，并设 `window.Render / window.FX`。RenderAPI 供 game.js 调用：`buildTerrain(map)`、`updateTile(x,y,t)`（砖/钢变化局部更新）、`clear()`、`drawMenuBg(t)`、`beginFrame(off)`、`drawTerrain(t)`、`drawEagle(cx,cy,dead)`、`drawTankEntity(e, opts)` 等。

### 游戏循环（game.js `frame`）

**固定时间步**：rAF 渲染，逻辑按 `CFG.TICK_MS = 1000/60` 累加器推进（`while (acc >= TICK_MS && steps < 6)`，超限 `acc = 0` 防堆积），与 2D 版一致。

### 状态机 / 玩法

与 `tank/` 同构：menu / stagesel / intro / play / paused / clear / over，另有 ending 结局字幕。扩展点：
- **玩家多格 HP**（标准 3 / 困难 2，`CFG.PLAYER_MAX_HP`）+ 命数；头顶血条 + **地图左右对称 HUD**（左 P1 / 右 P2）；敌情叠在地图右上角；**扣血 → 掉命**分离
- **冰面滑行**：冰格上松手仍惯性滑动，撞墙或离冰停止
- 11 种道具（火力/护盾/清场/冻结/钢墙/加命/疾行/维修/电磁/破障/连射）；关前商店用累计得分购买入背包（最多 3 格），战斗中 **F / 0 / 手柄 LB** FIFO 使用；掉落道具仍为朝向镜头的图标徽章
- 状态机含 **shop**（`startStage` → shop → intro → play）
- 36 手工关卡 + 主菜单无尽（通关后解锁，通关后播结局字幕）；第 4/8/12/16/20/24/28/32/36 关 BOSS（冲撞/召唤/弹幕轮换）
- 画质固定、不提供档位：256 烘焙贴图 + 法线，地形与粒子实例化，软阴影 1024，像素比封顶 1.5

### 坐标约定（重要）

- 格坐标左上角 `(cx, cy)`、占 `size` 格 → 世界中心 `(cx + size/2, 0, cy + size/2)`
- 地图格 `map[y][x]` 渲染在 `(x+0.5, 0, y+0.5)`
- 方向 0（上）对应局部前向 **−Z**；子弹从炮口（`Tanks3D.MUZZLE_Z`）沿朝向发出

## 运行与测试

```bash
# 游玩：浏览器打开 index.html（file:// 可用）
# 测试：
node smoke-test.js        # 或 npm test

# 升级 Three 后重新打包：
npm install
npm run bundle:three
```

smoke-test 覆盖配置、地图、无尽连通性、完整流程、BOSS、手柄链路与玩家 HP；WebGL 在无头环境用桩替代。

## 约定与注意点

- 全中文 UI 与注释
- **逻辑改 `game.js`/`config.js`/`entities.js`，渲染改 `scene.js`/`tanks3d.js`/`effects3d.js`/`hud3d.js`**，通过 `Render.*`/`FX.*` 通信，勿在逻辑里直接碰 THREE 对象
- 与 `tank/` 保持玩法同构，改动可对照 2D 版；但**不要**反向修改 `tank/`
- 地形/砖钢变化务必走 `Render.updateTile`，避免整层重建
- 坐标换算遵循上方约定，方向 0 = −Z
- 保持 `file://` 直开：Three 用本地 IIFE，不引入 CDN / ES Module
