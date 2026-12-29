'use strict';

/* ================= 全局配置（与 2D 版 bomber/ 同构，单位改为「格/秒」） =================
   3D 版地图 21×13：比 2D 的 15×13 宽 6 列（面积 +40%），其余规则同构 */
const COLS = 21;            // 地图列数（长宽约为原 25×17 的 80%，减少跑图距离）
const ROWS = 13;            // 地图行数

/* 格子类型 */
const CELL = { FLOOR: 0, HARD: 1, BRICK: 2 };

const TICK_MS       = 1000 / 60;  // 固定时间步（逻辑帧长，毫秒）
const FUSE_TIME     = 2.0;   // 炸弹引信（秒）
const FLAME_TIME    = 0.45;  // 火焰持续时间（秒）
const BASE_SPEED    = 3.25;  // 玩家初始移速 格/秒（≈130px/s ÷ 40px）
const MAX_SPEED     = 5.5;
const SPEED_STEP     = 0.55;
const BASE_RANGE     = 1;     // 初始火力（格）——贴近 FC
const MAX_RANGE     = 5;
const MAX_BOMBS     = 8;
const SPAWN_INVULN   = 2.5;   // 出生无敌时间（秒）
const PLAYER_MAX_HP  = 3;     // 每条生命的血量：扣完 3 格才掉 1 命
const HIT_INVULN     = 1.2;   // 受击后短暂无敌（秒）：一次爆炸/一次接触只扣 1 格血
const START_LIVES    = 5;
const MAX_LIVES      = 6;
const MAX_LEVEL      = 50;    // 起始关卡选择上限（标题界面 ↑/↓ 选，敌人难度随关卡递进）
const LEVEL_TIME     = 200;   // 关卡限时（秒）——与 2D 版一致
const MAX_ENEMIES    = 12;    // 同屏敌人上限（炸门/道具刷怪）
const PONTAN_COUNT   = 9;     // 时间耗尽后的狂暴怪数量
const CLOCK_TIME     = 8;     // 时钟冻结敌人秒数
const HITBOX_INSET   = 0.125; // 实体碰撞盒内缩（格）：2D 版 40px 格内缩 5px 的等比换算
const MAX_TICK_STEPS = 6;     // 单帧逻辑步上限（防堆积）
const SLIDE_MAX      = 0.5;   // 转角滑入最大偏移（格）：含半格，避免卡在两格正中进不了通道

/* 手柄（对齐 tank3D：纯轮询、双手柄槽位、菜单长按重复） */
const GP_DEADZONE   = 0.35;  // 摇杆死区
const GP_DIAG_MIN   = 0.62;  // 摇杆斜向：两轴都要明显推出，避免轻微漂移变成斜走卡通道
const GP_NAV_DELAY  = 22;    // 菜单长按首次自动重复（帧 ≈ 0.37s）
const GP_NAV_RATE   = 7;     // 菜单长按重复间隔（帧 ≈ 0.12s）
const GP_RUMBLE_BOMB_MS = 50;
const GP_RUMBLE_BOMB_WEAK = 0.2;
const GP_RUMBLE_BOMB_STRONG = 0.45;
const GP_RUMBLE_DETONATE_MS = 70;
const GP_RUMBLE_DETONATE_WEAK = 0.25;
const GP_RUMBLE_DETONATE_STRONG = 0.5;
const GP_RUMBLE_DIE_MS = 320;
const GP_RUMBLE_DIE_WEAK = 0.4;
const GP_RUMBLE_DIE_STRONG = 1;
const GP_TOAST_MS = 2200;    // 手柄连接提示停留

/* 3D 战斗相机（scene.js 按画布宽高比取景，对齐 tank3D 的拉近铺满）：
   左右与远端墙留在画面内，近端墙贴住下沿；俯角略抬高以免 13 行被压扁，
   画布宽高比见 style.css --board-aspect，窗口缩放时自动重取景 */
const CAM_FOV         = 42;    // 垂直视场角（度）
const CAM_PITCH_H_K   = 1.32;  // 相机方向高度分量（略抬高俯角，减轻 13 行战场被压扁）
const CAM_PITCH_BK_K  = 0.68;  // 相机方向后退分量
const CAM_EDGE_PX     = 18;    // 左右/上沿留白（CSS 像素，躲开圆角）
const CAM_BOTTOM_PX   = 12;    // 近端墙距下沿（CSS 像素）
const CAM_PAD         = 0.06;  // 取景外扩（格）：包住边界墙外沿
const CAM_WALL_TOP    = 0.80;  // 取景采样高度：边界墙顶 0.72，略留玩家头顶
const CAM_LOOK_LO     = 0.34;  // 注视点 Z 搜索下限（相对行数）
const CAM_LOOK_HI     = 0.74;  // 注视点 Z 搜索上限（相对行数）
const CAM_DIST_MIN    = 8;     // 取景距离下限
const CAM_DIST_MAX    = 72;    // 取景距离上限（防极端竖屏拉太远）

/* 3D 场景外观 */
const FLOOR_COLOR = 0x7ab05c; // 地板纯色（Lambert 单色材质，不再用草地贴图，层次靠阴影与雾）
const FLAME_POOL_MAX = 96;    // 火焰网格池上限：闲置火组隐藏复用不销毁，超限回收最久未用的

/* 进阶奖励道具参数 */
const STAR_TIME       = 8;     // 星星无敌时长（秒）
const GOLD_SCORE      = 300;   // 金币直接加分
const BOMB_KICK_SPEED = 4.5;   // 被踢炸弹的滑动速度（格/秒）
const HP_BAR_Y        = 1.08;  // 玩家头顶血条挂点高度（天线约 0.85）

/* 借命（仅双人合作）：命尽出局的玩家按自己的用道具键
   （P1 E / P2 R / 手柄 LB / 触屏 🎒）向存活队友借 1 条命，立即回出生角重生；
   队友须存活且借出后仍保留至少 BORROW_KEEP_LIVES 条命，否则借不出去 */
const BORROW_KEEP_LIVES = 1;   // 借出方借命后至少保留的命数

/* 关前商店：各人用自己的得分购买道具，放入携带道具栏（不卖金币）。
   购买不立即生效：战斗中按使用键（P1 E / P2 R / 手柄 LB）依次使用，
   未用完的跨关保留、死亡不丢失、开新局清空 */
const SHOP_START_SCORE = 600;  // 开局补给，第一关没击杀也能买一件
const MAX_CARRY_ITEMS = 2;     // 携带道具栏容量：最多买 2 个道具带进战场
const SHOP_ORDER = ['B', 'F', 'S', 'P', 'C', 'I', 'K', 'W', 'V', 'X', 'R', 'H', 'L'];
const SHOP_PRICES = {
  B: 200, F: 200, S: 200,
  H: 300,
  P: 350,
  C: 400, I: 400,
  K: 500, W: 500, V: 500,
  X: 600, R: 600,
  L: 800,
};
const SHOP_NAMES = {
  B: '炸弹', F: '火力', S: '移速', P: '穿弹',
  C: '时钟', I: '星星', K: '拳套', W: '穿墙',
  V: '防火', X: '穿刺', R: '遥控', H: '血包', L: '生命',
};
const SHOP_DESC = {
  B: '使用后同时可放的炸弹数 +1，上限 8',
  F: '使用后爆炸火力 +1，上限 5',
  S: '使用后移动速度提升，有上限',
  P: '使用后可以穿过已经放下的炸弹',
  C: '使用后冻结全部敌人 8 秒',
  I: '使用后无敌 8 秒，撞到敌人可将其消灭',
  K: '使用后走向炸弹可把它踢出去，死亡后失去',
  W: '使用后可以穿过软砖，死亡后失去',
  V: '使用后免疫火焰伤害，死亡后失去',
  X: '使用后火焰贯穿软砖，一线炸到底，死亡后失去',
  R: '使用后炸弹改为遥控，按引爆键才爆炸',
  H: '使用后血量回满 3 格',
  L: '使用后生命 +1，上限 6',
};

/* 砖下道具池（权重靠重复）：B/F/S 常规强化 · R/W/P/V/C 特技 · K/X/I/G 进阶奖励
   生命 L 占 3 份（约 12%，与 B/F 同级）：掉命太少玩不痛快，已上调出现率 */
const POWERUP_POOL = [
  'B', 'B', 'B', 'F', 'F', 'F', 'S', 'S',
  'R', 'W', 'P', 'V', 'C',
  'L', 'L', 'L',  // 生命 +1：砖块炸开后出现率已上调
  'H', 'H',       // 血包：血量回满
  'K', 'K',       // 拳套：走向炸弹把它踢走
  'X',            // 穿刺弹：火焰贯穿软砖
  'I',            // 无敌星星：短时无敌 + 撞敌即灭
  'G', 'G',       // 金币：直接加分
];

/* 方向：0 右 1 下 2 左 3 上（与 2D 版一致） */
const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];

/* 玩家配色（普通 / 遥控形态）：3D 模型按索引取色 */
const PLAYER_HAT = ['#2f6bff', '#ff8a3d'];
const PLAYER_HAT_DARK = ['#1a3a8f', '#a85315'];
const PLAYER_HAT_REMOTE = ['#1ec98a', '#ffd23f'];
const PLAYER_HAT_REMOTE_DARK = ['#0e7a55', '#a8812a'];

/* 敌人种类（参考 FC；speed 单位：格/秒）
   ballom/onil/dahl/minvo 不穿砖；ovapi/kondoria/pass/pontan 穿软砖；pontan 仅超时狂暴
   速度按种类固定：关卡递进不加速，难度靠「种类变多 + 高级怪占比上升 + 数量增加」 */
const ENEMY = {
  ballom:   { speed: 1.375, score: 100,  chase: 0,    through: false, color: '#e84545', foot: '#8f2222' },
  onil:     { speed: 1.8,   score: 200,  chase: 0.55, through: false, color: '#3a9bff', foot: '#1d5a9a' },
  dahl:     { speed: 2.45,  score: 300,  chase: 0.08, through: false, color: '#3dcc6a', foot: '#1f7a3e' },
  minvo:    { speed: 2.625, score: 400,  chase: 0.35, through: false, color: '#ff9a2e', foot: '#a85f12' },
  ovapi:    { speed: 1.25,  score: 800,  chase: 0.2,  through: true,  color: '#b44cf0', foot: '#6d2a8f' },
  kondoria: { speed: 1.7,   score: 900,  chase: 0.6,  through: true,  color: '#3ad0c8', foot: '#1a7a74' },
  pass:     { speed: 2.85,  score: 1200, chase: 0.75, through: true,  color: '#ff7ab8', foot: '#b03d78' },
  pontan:   { speed: 3.5,   score: 1000, chase: 0.7,  through: true,  color: '#ffe873', foot: '#c9a012' },
};

/* 关卡敌人编成（pickEnemyKind 按权重抽取）：关卡越高解锁种类越多、高级怪占比越高 */
const ENEMY_UNLOCK_LV = {        // 各种类解锁关卡（pontan 仅超时狂暴，不进池）
  ballom: 1, onil: 2, dahl: 3, minvo: 4, ovapi: 6, kondoria: 6, pass: 8,
};
const ENEMY_WEIGHT = {           // 解锁时的基础抽取权重
  ballom: 10, onil: 6, dahl: 5, minvo: 4, ovapi: 3, kondoria: 3, pass: 2,
};
const ENEMY_WEIGHT_GROWTH = 0.4; // 解锁后每关权重增量：高级怪逐渐成为主力
const ENEMY_BALLOM_DECAY  = 1;   // Ballom（第 1 关唯一主力）每关权重 -1，逐渐退场
const ENEMY_WEIGHT_MIN    = 2;   // 权重下限：已解锁种类始终会出场

/* 出生安全（level.js 出生角验证用）：开局角点放火力 1 的炸弹，
   火焰覆盖角点 + L 形两邻格，逃生格保证 L 形外有安全落脚点 */
const SPAWN_SAFE_AREA = 4;       // 出生角连通空地下限（L 形 3 格 + 逃生格）

/* ================= Boss 关（每 BOSS_EVERY 关一个 Boss，level.js buildBoss 专属竞技场） =================
   进度解锁：打过第 N 关才解锁第 N+1 关（localStorage 持久化，见 game.js loadProgress/saveProgress）；
   Boss 逻辑 2×2 格占地，血量靠炸弹消耗（每次爆炸扣 1 血），吐子弹攻击（钢柱挡弹、软砖被炸开）；
   超时不刷 Pontan，改 Boss 狂暴（移速与吐弹冷却下降） */
const BOSS_EVERY        = 5;     // Boss 关周期：关卡数为 BOSS_EVERY 的倍数即 Boss 关
const BOSS_HP_BASE      = 6;     // 首个 Boss 关（第 5 关）血量：每次炸弹爆炸扣 1 血
const BOSS_HP_GROWTH    = 2;     // 每轮（每 BOSS_EVERY 关）血量增量
const BOSS_SIZE         = 2;     // Boss 占地（格）：逻辑碰撞盒占 BOSS_SIZE × BOSS_SIZE 格
const BOSS_SPEED        = 1.05;  // Boss 移动速度（格/秒）
const BOSS_ENRAGE_SPEED = 1.55;  // 狂暴（超时）后移动速度
const BOSS_FIRE_FIRST   = 1.6;   // 开局首发子弹延迟（秒）：给玩家进场缓冲
const BOSS_FIRE_CD      = 1.7;   // 常规吐弹冷却（秒）
const BOSS_ENRAGE_CD    = 0.75;  // 狂暴后吐弹冷却（秒）
const BOSS_BULLET_SPEED = 4.2;   // 子弹飞行速度（格/秒）：快过走慢、慢于冲刺，可躲
const BOSS_BULLET_R     = 0.14;  // 子弹碰撞半径（格）
const BOSS_BULLET_LIFE  = 6;     // 子弹存活上限（秒）：防无限滞留
const BOSS_MAX_BULLETS  = 8;     // 同屏子弹上限
const BOSS_SCORE        = 5000;  // 击破首个 Boss 得分
const BOSS_SCORE_GROWTH = 2500;  // 每轮击破得分增量
const BOSS_BAR_Y        = 2.35;  // Boss 头顶血条挂点高度（巨型模型约 2 格高）
const PROGRESS_KEY      = 'bomber3d.progress.v1';   // 通关进度存档键（localStorage，try/catch 容错）

/** 是否 Boss 关（BOSS_EVERY 的倍数） */
function isBossLevel(levelNo) { return levelNo % BOSS_EVERY === 0; }

/** Boss 轮次（第 5 关 = 1、第 10 关 = 2 …） */
function bossTierOf(levelNo) { return Math.max(1, Math.round(levelNo / BOSS_EVERY)); }

/** Boss 血量：基础 + 每轮增量 */
function bossHpFor(levelNo) { return BOSS_HP_BASE + (bossTierOf(levelNo) - 1) * BOSS_HP_GROWTH; }
