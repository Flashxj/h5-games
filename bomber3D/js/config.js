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
const START_LIVES    = 3;
const MAX_LIVES      = 6;
const LEVEL_TIME     = 200;   // 关卡限时（秒）——与 2D 版一致
const MAX_ENEMIES    = 12;    // 同屏敌人上限（炸门/道具刷怪）
const PONTAN_COUNT   = 9;     // 时间耗尽后的狂暴怪数量
const CLOCK_TIME     = 8;     // 时钟冻结敌人秒数
const HITBOX_INSET   = 0.125; // 实体碰撞盒内缩（格）：2D 版 40px 格内缩 5px 的等比换算
const MAX_TICK_STEPS = 6;     // 单帧逻辑步上限（防堆积）

/* 3D 战斗相机（scene.js 整图精确取景）：旧实现按「跨度 × 系数」估算相机距离，
   地图只占画布约 55%、四周留白过大；改为按视场角/画面宽高比反解相机距离，
   让整张场地恰好铺满画布（保留少量震屏余量），窗口缩放时自动重取景 */
const CAM_FOV        = 42;    // 垂直视场角（度）
const CAM_PITCH_H_K  = 1.05;  // 相机方向高度分量（与后退分量共同决定俯角，沿用原视角）
const CAM_PITCH_BK_K = 0.78;  // 相机方向后退分量
const CAM_FILL       = 0.92;  // 地图外接矩形占画布短边的比例上限（余量给震屏/HUD 边距）
const CAM_DIST_MIN   = 12;    // 取景距离下限（防异常宽高比把镜头贴太近）
const CAM_DIST_MAX   = 60;    // 取景距离上限（防极端竖屏拉太远）

/* 3D 场景外观 */
const FLOOR_COLOR = 0x7ab05c; // 地板纯色（Lambert 单色材质，不再用草地贴图，层次靠阴影与雾）

/* 进阶奖励道具参数 */
const STAR_TIME       = 8;     // 星星无敌时长（秒）
const GOLD_SCORE      = 300;   // 金币直接加分
const BOMB_KICK_SPEED = 4.5;   // 被踢炸弹的滑动速度（格/秒）

/* 砖下道具池（权重靠重复）：B/F/S 常规强化 · R/W/P/V/C/L 特技 · K/X/I/G 进阶奖励 */
const POWERUP_POOL = [
  'B', 'B', 'B', 'F', 'F', 'F', 'S', 'S',
  'R', 'W', 'P', 'V', 'C', 'L',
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

/* 敌人种类（参考 FC；speed 单位：格/秒） */
const ENEMY = {
  ballom: { speed: 1.375, score: 100, chase: 0,    through: false, color: '#e84545', foot: '#8f2222' },
  onil:   { speed: 1.8,   score: 200, chase: 0.55, through: false, color: '#3a9bff', foot: '#1d5a9a' },
  minvo:  { speed: 2.625, score: 400, chase: 0.35, through: false, color: '#ff9a2e', foot: '#a85f12' },
  ovapi:  { speed: 1.25,  score: 800, chase: 0.2,  through: true,  color: '#b44cf0', foot: '#6d2a8f' },
  pontan: { speed: 3.5,   score: 1000, chase: 0.7, through: true,  color: '#ffe873', foot: '#c9a012' },
};
