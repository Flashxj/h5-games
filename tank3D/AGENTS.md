# AGENTS.md — 坦克大战 3D Tank3D（Battle City Stereo）

## 项目简介

用 **Three.js** 重绘的立体坦克大战：玩法对齐经典并扩展（36 关、分层 BOSS 战与固定炮台、主菜单无尽模式（通关后解锁）、通关结局字幕、双人、手柄、12 种道具、玩家多格 HP + 头顶血条、冰面滑行）。固定俯视斜角 3D 战场。**是 2D 版 `tank/` 的独立重绘，不修改原游戏**，逻辑层与 2D 版同构，便于对照。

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
    ├── config.js       # 关卡 / 难度（含 PLAYER_MAX_HP）/ BOSS 编制 / 商店价格 / 无尽生成
    ├── entities.js     # 坦克 / 子弹 / 炮台 / 道具（逻辑实体）
    ├── audio.js        # WebAudio 合成
    ├── gamepad.js      # 手柄
    ├── game.js         # 主逻辑（2900+ 行）：状态机 / AI / BOSS / 扣血→掉命
    ├── scene.js        # Three 场景 / 地形 / Render API（1500+ 行）→ window.Render / window.FX
    ├── tanks3d.js      # 程序化坦克模型（Tanks3D）+ 基地老鹰纪念碑（全 3D 零件按材质合批）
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
- **玩家多格 HP**（简单 / 标准 3、困难 2，`CFG.PLAYER_MAX_HP` / `DIFFICULTY`）+ 命数；头顶血条 + **地图左右对称 HUD**（左 P1 / 右 P2）；敌情叠在地图右上角；**扣血 → 掉命**分离
- **火力等级样式**：吃火力道具（star）车体外观随等级缩放变化（`CFG.TANK_LEVEL_SCALES`，L0 最小 → L3 满级现状），炮塔识别环 L1 绿 / L2 橙 / L3 金；子弹命中盒与炮口偏移同步缩放（死亡后等级归零、车体复位）
- **冰面滑行**：冰格上松手仍惯性滑动，撞墙或离冰停止；滑动中节流播 `AudioSys.ice`，轮船刚踏入水面播 `splash`
- **转角磁吸**：贴墙前进时若对齐整数格后通道真能通过，则侧滑吸入一格通道（`CFG.ASSIST_NUDGE` / `ASSIST_RANGE`，game.js 移动处理；先探测后吸入，避免乱蹭墙）；碰撞内缩 `CFG.HITBOX_INSET` 仅作浮点容差，通道手感靠磁吸；直升机 `flyMove` 不做磁吸、不受冰面影响
- **战斗补齐音**（WebAudio 合成）：敌军开火 `enemyFire`（约 40ms 节流）、弹弹对撞 `clash`、商店购买 `shopBuy`、冻结/基地钢墙到期 `thaw`/`wallFade`；吃道具按种类播分类音（掉落仍用 `powerup`）。另有 Boss 专属音（`bossAppear` / `chargeWarn` / `chargeRush` / `summon` / `ringShot` / `turretDeploy` / `turretDown` / `enrage` / `hiScore`）与结算音（逐车计数 `tallyTick` / `tallyLine`、`stageClear` / `ending` / `gameOver`）
- 12 种道具（火力/护盾/清场/冻结/钢墙/加命/疾行/维修/电磁/直升机/连射/轮船）；轮船为永久渡水（玩家可通行水格），阵亡即失效；关前商店用累计得分购买入背包（最多 2 格），战斗中 **F / 0 / 手柄 LB** FIFO 使用；掉落道具仍为朝向镜头的图标徽章
- **武装直升机**（`heli`，`Tank.heliT` 帧倒计时，`CFG.HELI_*`）：25 秒变身——`flyMove` 无视地形与坦克（仅边界钢墙拦停，敌人可从下方驶过、不占出生道）、移速同疾行、`Tank.fire` 按 `lv=3 + rapid` 结算（穿甲 / 双发 / 冷却 4）、敌弹与 Boss 冲撞均跳过飞行中玩家；到期 `landHeli` 从中心格 BFS 找最近可通行格（`canOccupy` + 排除老鹰区）原地降落。渲染：scene.js 用独立 `heliPool` 挂 `Tanks3D.makeHeliMesh`，变身期间坦克模型只隐藏不销毁（保着色器热缓存），悬停高度 `HELI_HOVER`、贴地 `marker` 标示所压格子、到期前 `HELI_BLINK` 帧闪烁；阵亡 / 换关清零。**弹道视差处理（重要）**：命中判定与敌弹对撞始终按 2D 地面坐标，而斜角相机下高空物体有近一格的屏幕视差（看着对齐实际偏格）。直升机子弹因此**贴地绘制**（与坦克弹同高），不要再按悬停高度俯冲——高空弹看起来会擦过敌弹/坦克，玩家会觉得子弹抵消不了。同时沿朝向画**贴地瞄准点列**（`collectHeliAim`，止于第一格挡弹墙 / 老鹰 / 边界，与子弹判定同规则），玩家照地面点列瞄准即所见即所得
- **双人合体攻击**（`CFG.COMBO_*`）：两人列对齐（偏差 ≤ `COMBO_ALIGN`）且在 `COMBO_WINDOW` 帧窗口内各射出一发竖直炮弹（朝上/朝下）→ `triggerFusionBeam` 两弹合体为贯穿光束：沿列清除敌坦克与敌弹、贯穿摧毁砖墙（钢墙截断覆盖范围）、Boss 受 `COMBO_BEAM_DMG` 固定伤害（`hitBoss(t, b, dmg, killer)` 支持伤害/击杀者覆盖）；基地护墙（`baseWalls`，含难度工事）与老鹰豁免。`COMBO_COOLDOWN` 冷却防连发；特效 `FX.beam`（effects3d.js 的 `beam` 粒子类型：沿世界 Z 拉伸的胶囊光柱），音效 `AudioSys.fusion`；击杀记到后开火者（完成合体者）名下
- **Boss 战 BGM 血量联动**（audio.js `startBgm("boss", tier)` / `setBossBgmTier`）：Boss 登场后约 0.9s 起循环战斗曲（C 小调 4 小节，每次预排一整个循环、`setTimeout` 续排、`bgmGen` 代际作废）；血量 2/3 与 1/3 两道换档线 → 三档强度（档 1 阴沉低音+疏旋律 → 档 2 加鼓组提速 → 档 3 再提速+旋律高八度+鼓点加密），换档掐断重进；玩法分层与音乐线对齐：一层本体战、二层刷固定炮台、三层狂暴（`enrage`）并强化该关招式。暂停即停（`stopBgm`），恢复 / 换档由 game 层 `bossMusTier` 驱动重启；Boss 阵亡、过关、判负、回菜单时收束
- 状态机含 **shop**（`startStage` → shop → intro → play）
- **输入链路**：键盘映射 `KEYMAP_P1 / KEYMAP_P2`（game.js 顶部，P1 道具 `F` / P2 道具 `0`）；gamepad.js 为**纯轮询**实现（主循环每帧 `poll()`，不依赖 `gamepadconnected` 事件；按键沿检测 + 菜单长按自动重复），开火 = A / X / RB / RT、道具 = LB、确认 = A / Start、返回 = B、静音 = BACK，`rumble` 震动反馈、`injectPads` 供冒烟测试注入虚拟手柄；触屏按 `pointer: coarse` / `ontouchstart` 检测，显示 `#touch-ui` 虚拟摇杆 + 开火键（仅 P1）
- 36 手工关卡 + 主菜单无尽（通关后解锁，通关后播结局字幕）；主菜单四项：单人闯关 / 双人合作·选关 / 单人·选关 / 无尽模式（`best <= STAGES.length` 时锁定）。第 4/8/12/16/20/24/28/32/36 关 BOSS（冲撞/召唤/弹幕轮换，`bossKindOf`）。Boss 战分三层：一层只打本体；血量 ≤2/3 进入二层，按 `bossFightOf` 编制（`BOSS_FIGHTS` 战役 / `ENDLESS_BOSS_FIGHTS` 无尽）刷出可击毁固定炮台（占格、挡路、转向玩家开火，射速 `TURRET_FIRE_P2` → 三层 `TURRET_FIRE_P3`）；血量 ≤1/3 进入三层狂暴，并按关卡启用连续冲锋 / 召唤加速 / 四向弹幕 / 炮台齐射 / 地雷（`extras`）。阶段血线 `BOSS_PHASE2_HP` / `BOSS_PHASE3_HP` 与 BGM 换档同线；侧栏 `#boss-panel` 的阶段 / 种类文字由 game.js 动态写入（`BOSS_PHASE_NAMES` / `BOSS_KIND_NAMES`），HTML 只放占位。炮台不进 `enemies`，清场可拆炮、冻结停火、电磁清弹、合体光束可拆；Boss 阵亡后剩余炮台引爆。冲刺中延后刷炮，避免刷进冲锋路径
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

smoke-test 覆盖配置、地图、无尽连通性、完整流程、BOSS 种类 / 分层 / 炮台、冰面滑行、通道通过、关前商店与商店布局、轮船渡水、武装直升机（含与敌弹对撞）、双人合体攻击、手柄链路、玩家 HP、音频安全与交付检查（HTML / CSS / 玩法约定断言）；WebGL 在无头环境用桩替代。

## 约定与注意点

- 全中文 UI 与注释
- **逻辑改 `game.js`/`config.js`/`entities.js`，渲染改 `scene.js`/`tanks3d.js`/`effects3d.js`/`hud3d.js`**，通过 `Render.*`/`FX.*` 通信，勿在逻辑里直接碰 THREE 对象
- 与 `tank/` 保持玩法同构，改动可对照 2D 版；但**不要**反向修改 `tank/`
- 地形/砖钢变化务必走 `Render.updateTile`，避免整层重建
- 坐标换算遵循上方约定，方向 0 = −Z
- **遮罩层卡片不得超出战场**：`.board-wrap` 是 `overflow:hidden`，`.overlay` 内的卡片高度上限要取战场高度（如商店 `max-height: calc(100% - 24px)`）而不是 `vh`，否则会被裁掉或出内部滚动条并连锁拖动页面；需要滚动的卡片加 `overscroll-behavior: contain`。页面在小屏可能比视口高（战场 + 顶栏刚好一屏），所以 `openShop` / `beginIntro` / `backToMenu` 会调 `resetPageScroll()` 把页面拉回顶部（支持时用平滑滚动，开战不猛跳）
- **同屏文字不重复**：标题屏整条隐藏顶栏（`body.menu-open`，**初始 class 写在 index.html 的 `<body>` 上**，首屏就隐藏；`hideAllExcept("ov-menu")` 随状态再打/摘），logo / 难度 / 最远进度只在菜单卡显示一次；进游戏后顶栏是唯一来源（`#board-stage-title` 只放关卡名，关号由「关卡」stat 显示；菜单/选关/开场横幅期间文字隐藏）。操作说明只写在底部 `.sys-bar`（手柄 A/Start 在 `#gp-ctl-text`，连接后显示），菜单卡只留自身的导航提示；不要新增页脚
- **战场内 HUD 文字要自行恢复行高**：`.board-wrap` 为贴齐画布把 `line-height` 收成 0，`.board-hud-tr` / `.boss-panel` / `.fx-float` 等文字容器必须在 style.css 显式声明行高，否则关卡名 / Boss 阶段 / 血量数字会叠在一行
- **状态切换不闪**：画布默认 `opacity:0`，scene.js 首帧渲染后才加 `ready` 淡入（不先黑一下）；顶栏里随状态出现的文字要常驻占位（`.top-stage-title` 的 `min-height`），只切 `visibility` 不切 `display`，否则整页会被往下推。遮罩统一走 `hideAllExcept(id, fadeMs)`：遮罩→遮罩（菜单→商店、过关→商店、选关→菜单）给新遮罩加 `no-fade` 跳过 `fadeIn`（底色/虚化本就相同，从全透明淡入会先露出清晰战场再变暗）；开场横幅自带 `thinIn` 从商店底色过渡；回到战斗（横幅结束、继续游戏）传 `fadeMs` 走 `.overlay.leaving` 淡出，淡完才 `hidden`，时长与 `CFG.OVERLAY_FADE_MS` 一致
- **场景配色遵循「亮砖暗地」**：砖贴图（scene.js `paintBricks`）是高饱和橙红，地面 / 雾 / 背景按生态压暗降饱和（`BIOMES` 表），砖墙才能从背景里跳出来；调战场颜色时两边要一起看，不要把地面调回亮黄土（砖会糊进背景）。frost 冰原是冷白调、靠色相反差，保持浅亮
- **性能约定**（改动时保持，详见各处注释）：
  - 阴影贴图 `renderer.shadowMap.autoUpdate = false`，只有砖 / 钢地形层投影，地形增删走 `addPart / removePart` 自动置 `needsUpdate`；**新增会投影或移动的物体必须同步置 `renderer.shadowMap.needsUpdate`**（或改回 autoUpdate），否则阴影不更新
  - 被全屏遮罩盖住的状态（game.js `LOW_RATE_STATES`：menu / stagesel / shop / paused / clear / over / ending）3D 场景与 DOM 血条隔帧渲染（`Render.beginFrame(off, lowRate)` / `drawMenuBg(t, lowRate)`），遮罩下不要放需要 60fps 的 3D 动画
  - 坦克 / 道具模型本帧没排队只隐藏不销毁，但隐藏数有上限（scene.js `HIDDEN_TANK_CAP` / `HIDDEN_PU_CAP`），超出才释放材质。**不要改成全部销毁**：Three 的 `releaseProgram` 在引用计数归零时会删着色器程序，下一关开局要重新编译卡一下
  - 逻辑层 `allTanks()` 返回的是复用缓冲，只能立即遍历、不能保存引用，也不要在遍历它时再调 `allTanks()`；子弹对撞用 `_otherBullets` 复用缓冲
  - 草丛判定走 `grassMask` 位图（按 `drawGrass` 传入数组的引用 / 长度缓存），game 的 `grass` 数组在关卡内不得原地增删；要改请换新数组
  - 烘焙贴图的整数格点哈希查 `latticeHash` 表（`vnoise`），新加贴图噪声请沿用 `vnoise / fbm`，不要在逐像素循环里直接调 `hash2`
- 保持 `file://` 直开：Three 用本地 IIFE，不引入 CDN / ES Module；**不引外部字体**（Google Fonts 已移除，`--font-display` / `--font-body` 用系统字体回退）
