# AGENTS.md — 炸弹人 3D Bomber3D

## 项目简介

用 **Three.js** 重绘的立体炸弹人：玩法与 2D 版 `bomber/` 同构并扩展（单人 / 双人
合作、双手柄、**起始关卡选择（1~50，过关解锁：打过第 N 关才能选第 N+1 关，进度存
localStorage `bomber3d.progress.v1`）**、**每 5 关一个 Boss 战（2×2 巨型怪 + 血条 + 吐子弹 +
专属竞技场）**、**携带道具栏（每人最多 2 件，战斗中手动使用）**、
8 种敌人、13 种道具、**每命 3 格血 + 头顶血条 + 血包**、**双人借命**、遥控炸弹、踢弹默认自带（拳套已从商店/道具池移除）、穿刺弹、无敌星星、出口门过关、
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
    ├── config.js       # 全局常量（格/秒单位）/ 道具池 / 敌人表（8 种）/ Boss 参数（BOSS_*）/ 进度存档键
    ├── audio.js        # WebAudio 合成音效 + 多主题 BGM（标题/商店/关卡 A·B 轮换/紧急/Boss 战/狂暴变奏；编曲引擎：旋律/低音/琶音/鼓组/回声总线；含 Boss 吐弹/受击/被击败）
    ├── level.js        # Level 模块：地图生成 / 砖下道具 / 出口门（与 2D 版同构）+ 出生角安全验证 + Boss 竞技场 buildBoss
    ├── levelmap.js     # 地图快照（Level → 数组，供渲染层拉取）
    ├── gamepad.js      # 手柄：纯轮询 / 双手柄槽位 / 菜单导航 / 震动
    ├── game.js         # 主逻辑：状态机 / 双人 / 敌人 AI / Boss 与子弹 / 道具 / 进度存档 / 固定时间步 → Game
    ├── bombers3d.js    # 程序化模型（Bombers3D：玩家 / 敌人 / Boss / 炸弹 / 道具 / 出口门）
    ├── effects3d.js    # 3D 粒子 / 震屏 / 浮字（Effects3D）
    ├── hud3d.js        # 世界坐标投影浮字 / 头顶血条（玩家 + Boss 宽血条，Hud3D）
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

- **起始关卡选择（带解锁锁）**：标题 / 结算遮罩常驻「起始关卡 ◀ N ▶」行（`#ov-level`，`selLevel` 模块变量，
  旁边 `#lv-max` 显示已解锁上限）。**只能选已解锁的关卡**：上限 = `min(MAX_LEVEL, unlockedMax)`，
  `unlockedMax` = 最高通关数 + 1，过关即时写 localStorage（`PROGRESS_KEY`，try/catch 容错，
  `loadProgress`/`saveProgress`；测试可用 `Game.debug().setUnlocked(n)` 注入）。
  键盘 ↑/↓ 或 W/S、手柄十字键上下、◀ ▶ 按钮调节；←/→ 仍选单人/双人。
  `startGame` 从 `selLevel` 开局（防御钳制不超解锁上限），Game Over 后「再来一局」沿用所选关卡。
- **Boss 关（每 `BOSS_EVERY`=5 关一个，`isBossLevel(n)` 判定）**：
  - **专属 BGM**：Boss 战曲 `boss`（D 小调压迫感）；超时狂暴切变奏 `bossRage`（上移大二度 + 加速 +
    双倍底鼓）；Boss 被击败切回关卡旋律；普通关旋律 `playA`/`playB` 按关卡奇偶轮换，最后 30 秒切
    `urgent`，商店独立 `shop` 曲——统一由 `game.js syncBgm()` 调度（见 audio.js「BGM」区）
  - **场地**：`level.js buildBoss()` 生成专属竞技场——中央掏空为开阔内场（7..13 × 4..8 全空），
    四周环形钢柱掩体（环框 x∈[6, COLS-7] × y∈[3, ROWS-4]，每边中央留 3 格宽缺口供 2×2 Boss 出入），
    外圈随机软砖藏道具（4~5 个）；**出口门开局隐藏于内场中心，击败 Boss 后在 Boss 位置显形**
    （`killBoss` → `Level.setExit`）；出生角安全验证与普通关同一套
  - **Boss 实体**（`game.js`，模块变量 `boss`）：逻辑 **2×2 格**占地（`BOSS_SIZE`，x/y 为左上角），
    血量 `bossHpFor(levelNo)` = 6 + 2×(轮次-1)，**每次炸弹爆炸扣 1 血**——`explode()` 收集本次新火焰格
    （整数键数组）经 `flamesHitBoss` 判定，余焰不连扣；踢弹/穿刺弹/遥控引爆同算一次。
    缓慢追击最近玩家（`updateBossMove`，2×2 碰撞盒 `bossBlocked`，卡住随机游走）；
    身体接触扣玩家 1 格血（星星只免疫、**不反杀**）；时钟冻结停摆（移动+吐弹）
  - **吐子弹**（`bossBullets`，`updateBossFire`/`updateBossBullets`）：朝最近玩家直线飞行，
    撞钢柱消失、**炸开软砖**（`breakBrick` 不计分）、遇火焰被摧毁、命中无保护玩家扣 1 格血
    （无敌/星星帧穿过）；冷却 `BOSS_FIRE_CD`，同屏上限 `BOSS_MAX_BULLETS`
  - **超时狂暴**：Boss 关不刷 Pontan——`triggerBossEnrage`（移速 `BOSS_ENRAGE_SPEED` + 吐弹冷却
    `BOSS_ENRAGE_CD`，红色发光脉动）；`onHazardBombed` 在 Boss 关不刷怪
  - **过关**：`levelCleared()`（Boss 关 = Boss 已死，普通关 = 全灭）驱动踩门判定；
    击败加分 `BOSS_SCORE + 2500×(轮次-1)`，头顶宽血条（`Hud3D.syncBar` 第 5 参传 `hp-bar hp-boss` 样式）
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
- **踢弹（默认自带能力，不再是道具）**：走向相邻炸弹 → `kickBomb` 赋 `mv/bx/by/ntx/nty`，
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
  ——**Boss 关例外**：过关条件 = 击败 Boss（`levelCleared()`）、不刷怪、超时改狂暴（见上文 Boss 关）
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
- Boss（`makeBossMesh(tier)`）：约 2 格宽高的巨型怪，**五种造型按轮次循环（`BOSS_FORMS`，造型与
  `COLORS.bossPalette` 配色同序绑定，前 5 轮剪影 + 配色互不相同）**——
  轮 1 熔岩魔像（独眼方岩·赤红）/ 轮 2 暗夜蝠魔（三角展翼悬浮·暗紫）/ 轮 3 深渊海妖（穹顶六触手·深蓝）/
  轮 4 荆棘魔王（环身尖刺棘球·墨绿）/ 轮 5 鎏金巨像（装甲躯干 + 发光核心 + 横缝监视器眼·鎏金）；
  `userData` 契约由 `bossContract` 统一填充：`footL/footR` 行走摆动、`handL/handR(+handLz/handRz)` 臂摆、
  `bodyMat/baseColor` 冻结还原、`flashMats` 狂暴发光、**`barY` 各造型血条挂点**（scene.js 优先取该值，
  缺省回退 `BOSS_BAR_Y`）；瞳孔 `pupils/pupilRest` 数量不限（独眼 = 1 颗），`aimEnemyPupils` 按数组长度遍历
- 炸弹：黑球 + 金属顶盖 + 缠绕引信火花（脉动 + 濒爆加速）；遥控弹蓝身 + 闪烁红灯
- 道具：**朝向镜头的 Canvas 徽章**（`badge.quaternion.copy(camera.quaternion)`）+ 地面光环
  （13 种图标全程序化绘制）；**底板形状 / 底色 / 描边按类型区分**（`PU_BADGE`：圆 / 六边 / 三角 /
  方 / 圆角方 / 菱 / 盾 / 五边 / 八边，强化橙黄·特技蓝紫·生存红粉·奖励金边，不再一律白圆包裹），
  光环颜色跟随类型描边色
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

smoke-test 覆盖：配置/关卡结构校验（含 8 种敌人与速度/穿砖分层、编成表合法、**Boss 参数与
`isBossLevel`/`bossHpFor` 判定**）、
**出生角安全验证（完整 L 形 + 逃生格，30 次开局不堵人）**、
**Boss 竞技场结构（20 次：钢柱环 + 四边缺口 + 内场全空 + Boss 出生位 + 出口隐藏 + 出生安全）**、
**敌人速度不随关卡加速（关 1 = 关 50 = 种类基础值）**、编成解锁（第 1 关只 Ballom /
第 2 关解锁 Onil / 第 10 关 7 种全开）、完整流程（移动 / 放弹 /
爆炸 / 敌杀 / 过关 / 重生 / Game Over）、遥控炸弹、超时狂暴、双人（分键 / 友伤 / 任一踩门 / 双灭）、
全部道具效果（含默认踢弹 / 穿刺弹贯穿对照 / 星星免疫+反杀 / 金币加分 / 血包回血）、
**BGM 多主题调度（商店曲 / playA·playB 轮换 / 紧急曲 / Boss 战曲 / 狂暴变奏 / Boss 倒下切回）**、
玩家血量（三击掉命 / 同团火只扣 1 格 / 重生回满）、双人借命（E·R·LB 触发 / 队友命不足
或阵亡拒借 / 有命玩家不借 / 单人无队友 / 借命不算 Game Over）、关前商店（购买入携带栏 /
满 2 件拒买 / 重复拒买 / 满级拒买 / 拳套已移出商店 / E·R·LB 使用 / 死亡不丢 / 跨关保留 / 分账购买）、
选关解锁（未解锁不能选 / 过关解锁下一关 / localStorage 进度持久化与重读）、起始关卡选择（键盘 / 手柄 / 上下限 / 开局与重开沿用）、
**Boss 关全流程（无小怪 / 出生 2×2 与血量轮次 / 冻结放弹扣血 / 击败显形出口与加分 / 踩门过关进普通关 /
吐子弹 / 子弹被钢柱挡·炸软砖·命中扣血·被火焰摧毁 / 超时狂暴不刷 Pontan / 身体接触扣血·星星免反杀 /
炸道具不刷怪 / 第 10 关轮次 2 参数）**、暂停、键盘链路、
手柄链路（双手柄 / 单手柄留给 P2 / 遥控引爆 / LB 用道具）、HTML 交付完整性
（含 **Boss 五造型 golem/bat/kraken/thorn/colossus 齐备**）、
**3D 模型无头执行**（最小 THREE 桩真构建玩家/8 敌人/炸弹/出口，
并验证 Boss 五造型 formId 互异、第 6/12 轮循环与渲染契约字段齐备）。
WebGL 在无头环境用 Render/FX 桩替代。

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