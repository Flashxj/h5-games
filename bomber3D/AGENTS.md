# AGENTS.md — 炸弹人 3D Bomber3D

## 项目简介

用 **Three.js** 重绘的立体炸弹人：玩法与 2D 版 `bomber/` 同构并扩展（单人 / 双人
合作、双手柄、**起始关卡选择（1~50）**、**携带道具栏（每人最多 2 件，战斗中手动使用）**、
8 种敌人、14 种道具、**每命 3 格血 + 头顶血条 + 血包**、**双人借命**、遥控炸弹、拳套踢弹、穿刺弹、无敌星星、出口门过关、
200 秒限时 + 超时狂暴），俯视斜角 3D
战场 + **拉近铺满取景相机**（对齐 tank3D：左右与远端墙留在画面内，近端墙贴住下沿，
按画布宽高比反解距离与注视点，窗口缩放自动重取景，不做局部跟随；画布宽高比约 1.88，见 `style.css`）。**是 2D 版的独立重绘，不修改原游戏**，逻辑层与 2D 版同构、便于对照（坐标单位从
「像素」改为「格」，1 格 = 1 世界单位）。**地图为 21×13**（长宽约为初版 25×17 的 80%、
比 2D 版 15×13 宽 6 列，减少跑图距离；石柱走奇偶线；出生角为**完整 L 形空地 + BFS 逃生验证**——
P1 左上 / P2 右上两角保证 L 形 3 格空地且只走空地的连通面积 ≥ `SPAWN_SAFE_AREA`（4 格），
开局不被砖堵死、角点放火力 1 的弹有逃生格，此为 3D 版对 2D 版出生规则的安全加固）。

## 技术栈

- **原生 HTML / CSS / JavaScript** + **Three.js r170**
- Three.js 为**本地 IIFE 打包** `lib/three.min.js`（挂 `globalThis.THREE`），无 CDN、无 ES
  Module CORS 问题 → `file://` 直开可用
- npm 仅用于**重新打包 Three**（esbuild），不参与游戏运行
- 经典 `<script>` 加载；`WebGLRenderer` 渲染 + DOM HUD

## 文件结构

```
bomber3D/
├── index.html          # UI（经典脚本，无 module）
├── style.css           # 暗色主题样式
├── package.json        # 仅 devDeps：three + esbuild；scripts: bundle:three / test
├── lib/three.min.js    # 本地 Three.js r170 IIFE（file:// 可用）
├── scripts/bundle-three.mjs  # 重新打包 Three 的入口
├── smoke-test.js       # node smoke-test.js（WebGL 无头环境用桩替代）
├── AGENTS.md / README.md
└── js/
    ├── config.js       # 全局常量（格/秒单位）/ 道具池 / 敌人表（8 种）
    ├── audio.js        # WebAudio 合成音效 + BGM（与 2D 版同曲）
    ├── level.js        # Level 模块：地图生成 / 砖下道具 / 出口门（与 2D 版同构）+ 出生角安全验证
    ├── levelmap.js     # 地图快照（Level → 数组，供渲染层拉取）
    ├── gamepad.js      # 手柄：纯轮询 / 双手柄槽位 / 菜单导航 / 震动
    ├── game.js         # 主逻辑：状态机 / 双人 / 敌人 AI / 道具 / 固定时间步 → Game
    ├── bombers3d.js    # 程序化模型（Bombers3D）
    ├── effects3d.js    # 3D 粒子 / 震屏 / 浮字（Effects3D）
    ├── hud3d.js        # 世界坐标投影浮字 / 头顶血条（Hud3D）
    ├── scene.js        # Three 场景 / 地形 / Render API → window.Render / window.FX
    └── main.js         # 启动入口 boot()
```

## 核心架构

### 启动顺序（main.js `boot()`）

1. 取 `#board` canvas，检查 `THREE` 是否加载（未加载显示 boot-error）
2. `Scene3D.create(canvas, wrap)` → 内部挂 **`window.Render`**（RenderAPI）与
   **`window.FX`** 全局
3. `Game.init()` 启动逻辑（绑定事件 / 建图 / rAF 主循环）

**关键**：`game.js` 通过全局 `Render.*` / `FX.*` 调用 3D 层，逻辑与渲染解耦，逻辑里不直接
碰 THREE 对象。

### 渲染 API（scene.js → RenderAPI）

`Render.buildTerrain(map)`（实例化整层重建）、`Render.updateTile(x,y,t)`（砖被炸局部更新）、
`Render.beginFrame(off)` / `endFrame(t)`、`Render.drawExit / drawPowerup / drawPlayerEntity /
drawEnemyEntity / drawBombEntity / drawFlame`、`Render.drawMenuBg(t)`。
相机取景常量（FOV / 俯角系数 / 边距 / 墙顶采样 / 注视点搜索范围 / 距离上下限）集中在 `config.js` 的「3D 战斗相机」区。画布宽高比见 `style.css` 的 `--board-aspect`。
`FX.*`：粒子（sparks/smoke/ring/debris/explosion）、震屏（shake/shakeOffset）、浮字
（text/score/getTexts）。

### 游戏循环（game.js `loop`）

**固定时间步**：rAF 渲染，逻辑按 `TICK_MS = 1000/60` 累加器推进（`while (acc >= TICK_MS &&
steps < 6)`，超限 `acc = 0` 防堆积）。与 tank3D 一致；2D 版的 dt 变步长逻辑改为按 tick 推进。

### 状态机 / 玩法（与 2D 版 bomber 同构）

`title（含起始关卡选择）→ shop → playing ⇄ paused → over / clear → shop → 下一关`。

- **起始关卡选择**：标题 / 结算遮罩常驻「起始关卡 ◀ N ▶」行（`#ov-level`，`selLevel` 模块变量，
  上限 `MAX_LEVEL`）。键盘 ↑/↓ 或 W/S、手柄十字键上下、◀ ▶ 按钮调节；←/→ 仍选单人/双人。
  `startGame` 从 `selLevel` 开局，Game Over 后「再来一局」沿用所选关卡。
- **关前商店 + 携带道具栏**：每关开战前进入 `shop`。双人各记各的得分，用自己的分购买；
  **购买不再立即生效**，道具放入每人携带栏 `p.items`（容量 `MAX_CARRY_ITEMS = 2`，满栏 / 重复携带 /
  满级 / 已有特技拒买）。战斗中按使用键依次生效（`useCarriedItem`）：P1 `E`、P2 `R`、手柄 LB/LT、
  触屏 🎒；未用完跨关保留、死亡不丢失、开新局清空（原时钟/星星「买下挂起开战生效」机制已移除，
  改为手动使用）。商店面板与战斗 HUD 都显示 2 格道具槽（图标来自 `Bombers3D.powerupIconURL`）。
  商店键位跟战斗一致：P1 方向键（单人 WASD 也可）选择、空格/J 购买；P2 WASD 选择、F 购买；
  回车开战。手柄商店固定 ①→P1 / ②→P2，A 购买，B/Start 开战。
- **输入链路**：键盘 P1 方向键（单人 WASD 也可）/ 空格·J 放弹 / K 引爆 / E 用道具；P2 WASD / F / G / R。
  `gamepad.js` 为纯轮询（主循环每帧 `poll()`，不依赖 `gamepadconnected`；按键沿检测 + 菜单长按自动重复）。
  手柄：十字键 / 左摇杆移动（允许斜向）· A / X / RB 放炸弹 · B / Y / RT 引爆 · LB / LT 用道具 ·
  A / Start 确认 · Start 暂停 · Back 静音。
  槽位对齐 tank3D：单人 ①→P1；双人双手柄 ①→P1 / ②→P2；双人仅一只手柄 ①→P2（P1 留给键盘）。
  `rumble` 震动反馈；`injectPads` 供冒烟测试注入虚拟手柄。触屏虚拟按键仍仅 P1。

- 坐标单位：**格**（`TILE = 1`）。玩家/敌人 `x,y` 为格坐标（左上角），渲染中心
  `(x + 0.5, 0, y + 0.5)`；方向 0 右 1 下 2 左 3 上（DX/DY 同 2D 版），模型面朝 +Z
- 碰撞盒内缩 `HB_INSET = 0.125` 格（等比 2D 版 40px 格的 5px）；主轴被挡时沿副轴滑入通道，
  最大偏移 `SLIDE_MAX = 0.5` 格（含半格，避免卡在两格正中进不了空路）
- 炸弹 2 秒引信、十字火焰、`chainQueue` 连锁；遥控弹 fuse=9999 按键引爆
- **拳套踢弹**：`p.kick` 时走向相邻炸弹 → `kickBomb` 赋 `mv/bx/by/ntx/nty`，
  `updateBombs` 逐帧滑行（`BOMB_KICK_SPEED`），撞敌击飞、遇火引爆、前路堵死即停；
  渲染层用 `entKey` 稳定实体键 + `bx/by` 实时定位
- **穿刺弹**：`bomb.pierce` 放弹时从主人复制，`explode` 遇软砖炸开后 `continue` 贯穿
- **星星无敌**：`p.starT` 倒计时，免火焰 + 接触敌人反杀；渲染层金色 emissive 脉动
- **每命 3 格血**（`PLAYER_MAX_HP`）：火焰 / 撞敌各扣 1 格，受击后 `HIT_INVULN` 秒无敌；
  血扣完才掉 1 命并重生回满。头顶血条 + HUD 血量条；血包 `H` 回满血。
  玩家死亡只重生该玩家（局部，不重建地图），特技道具死亡丢失；过关全队 +1 命
- **借命（仅双人）**：命尽出局（`!alive && lives<=0`）的玩家按自己的用道具键
  （P1 `E` / P2 `R` / 手柄 LB / 触屏 🎒）触发 `tryBorrowLife`：存活队友 `lives-1`（借出后
  至少保留 `BORROW_KEEP_LIVES` 命，见 config.js），自己 `lives=1` 并立即 `respawnPlayer` 回出生角；
  有命的玩家不走借命（等自动重生）。HUD 状态文字显示「按 E/R 借命」提示，键盘 / 手柄 / 触屏
  三条输入链路都接了该分支（`onKeyDown` / `samplePadActions` / 触屏 `t-item`）
- 消灭全部敌人后踩出口过关；炸出口/道具刷怪（上限 MAX_ENEMIES=12）；超时刷 9 只 Pontan
- 敌人 8 种（ballom/onil/dahl/minvo/ovapi/kondoria/pass/pontan），`chase` 概率追击、
  `through` 穿软砖；**速度按种类固定（`ENEMY.speed`），关卡不加速**——难度递进 = 编成变化 +
  数量增加：`pickEnemyKind` 按 `config.js` 的 `ENEMY_UNLOCK_LV / ENEMY_WEIGHT /
  ENEMY_WEIGHT_GROWTH / ENEMY_BALLOM_DECAY / ENEMY_WEIGHT_MIN` 权重抽取，Onil 第 2 关、
  Dahl 第 3 关、Minvo 第 4 关、Ovapi/Kondoria 第 6 关、Pass 第 8 关起解锁并逐渐成为主力、
  Ballom 逐渐退场，数量随关卡增至上限 10；Pontan 仅超时狂暴

### 模型（bombers3d.js）

- 玩家：蛋形头身 + 粉肤面部（眼白高光/笑嘴/腮红，脸窗前伸便于俯视辨认朝向）+ 前倾天线 + 圆盔（盔体后移露出脸）+ 腰带金扣 + 手臂白手套 + 圆靴鞋底 + 背后大号炸弹瓶；行走时手脚摆动
  （`footL/footR/handL/handR`）；遥控形态绿帽 + 天线红灯
- 敌人按种类剪影：Ballom 半睁眼、Onil 冠鳍怒眉、Dahl 扁圆短角、Minvo 翅膀、
  Ovapi/Kondoria/Pass 半透明幽灵（Kondoria 尖头龙形、Pass 水滴+漩涡）、Pontan 步行刺球；
  瞳孔按 `pupilRest` 追踪最近玩家
- 炸弹：黑球 + 金属顶盖 + 缠绕引信火花（脉动 + 濒爆加速）；遥控弹蓝身 + 闪烁红灯
- 道具：**朝向镜头的 Canvas 徽章**（`badge.quaternion.copy(camera.quaternion)`）+ 地面光环
  （14 种图标全程序化绘制）
- 出口门：台阶 + 拱门框 + 门把手 + 发光门板（全灭敌人后转金色脉动）
- 火焰：火盘 + 外焰/内焰 + 两侧火舌，按剩余寿命升腾闪烁

## 运行与测试

```bash
# 游玩：浏览器打开 index.html（file:// 可用）
# 测试：
node smoke-test.js        # 或 npm test（全流程冒烟）
node path-regression.js   # 通道回归：爆炸后无隐形障碍 / 遥控弹死亡引爆

# 升级 Three 后重新打包：
npm install
npm run bundle:three
```

smoke-test 覆盖：配置/关卡结构校验（含 8 种敌人与速度/穿砖分层、编成表合法）、
**出生角安全验证（完整 L 形 + 逃生格，30 次开局不堵人）**、
**敌人速度不随关卡加速（关 1 = 关 50 = 种类基础值）**、编成解锁（第 1 关只 Ballom /
第 2 关解锁 Onil / 第 10 关 7 种全开）、完整流程（移动 / 放弹 /
爆炸 / 敌杀 / 过关 / 重生 / Game Over）、遥控炸弹、超时狂暴、双人（分键 / 友伤 / 任一踩门 / 双灭）、
全部道具效果（含拳套踢弹 / 穿刺弹贯穿对照 / 星星免疫+反杀 / 金币加分 / 血包回血）、
玩家血量（三击掉命 / 同团火只扣 1 格 / 重生回满）、双人借命（E·R·LB 触发 / 队友命不足
或阵亡拒借 / 有命玩家不借 / 单人无队友 / 借命不算 Game Over）、关前商店（购买入携带栏 /
满 2 件拒买 / 重复拒买 / 满级拒买 / E·R·LB 使用 / 死亡不丢 / 跨关保留 / 分账购买）、
起始关卡选择（键盘 / 手柄 / 上下限 / 开局与重开沿用）、暂停、键盘链路、
手柄链路（双手柄 / 单手柄留给 P2 / 遥控引爆 / LB 用道具）、HTML 交付完整性。WebGL 在无头环境用 Render/FX 桩替代。

path-regression 覆盖：水平/垂直走廊炸穿后往返畅通（静止时前方必为真实砖块，无隐形墙）、
遥控炸弹在主人死亡后立即引爆（不遗留永久路障）、半格偏离仍能滑入空通道。

## 约定与注意点

- 全中文 UI 与注释
- **新常量一律进 `config.js`（含注释）**，不要在 game.js 里散落魔法数字
- **逻辑改 `game.js`/`level.js`/`config.js`，渲染改 `scene.js`/`bombers3d.js`/
  `effects3d.js`/`hud3d.js`**，通过 `Render.*`/`FX.*` 通信，勿在逻辑里直接碰 THREE 对象
- 砖块变化务必走 `Render.updateTile`（局部更新），避免整层重建
- **性能约定**：`shadowMap.autoUpdate` 已关——全场只有地形层投影，阴影仅在地形变动时
  由 `buildTerrain` / `updateTile` 置 `needsUpdate` 补渲染；**给实体/特效开 castShadow 前需同步
  恢复阴影动态更新**。火焰网格池化复用（`FLAME_POOL_MAX` 上限，闲置隐藏不销毁）。
  渲染热路径零分配：`Render.drawFlame / drawPowerup` 直传逻辑实体、`draw*Entity` 的 opt、
  `Level.exit()` / `FX.shakeOffset()` 均返回复用对象（调用方只读）；玩家透明度更新按材质
  缓存表跳过未变化帧。逻辑热路径禁字符串键（碰撞格用 `ty * COLS + tx` 整数键）
- 与 `bomber/` 保持玩法同构，改动可对照 2D 版；但**不要**反向修改 `bomber/`
- 保持 `file://` 直开：Three 用本地 IIFE，不引入 CDN / ES Module / fetch
- 冒烟测试加载顺序 = index.html 的脚本顺序（跳过 3D 视图层），桩 `Render`/`FX` 必须在
  `Game.init()` 前注入；`gamepad.js` 须在 `game.js` 之前加载
- 手柄常量（死区 / 菜单重复 / 震动时长）一律进 `config.js`
- 非必要不要进行浏览器测试，冒烟测试即可，开发者自己会验证