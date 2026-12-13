'use strict';

/* ================= 全局配置（与 2D 版 bomber/ 同构，单位改为「格/秒」） =================
   3D 版地图由 2D 的 15×13 扩大为 21×15（面积 +62%），其余规则同构 */
const COLS = 21;            // 地图列数
const ROWS = 15;            // 地图行数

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
const LEVEL_TIME     = 200;   // 关卡限时（秒）
const MAX_ENEMIES    = 10;    // 同屏敌人上限（炸门/道具刷怪）
const PONTAN_COUNT   = 8;     // 时间耗尽后的狂暴怪数量
const CLOCK_TIME     = 8;     // 时钟冻结敌人秒数
const HITBOX_INSET   = 0.125; // 实体碰撞盒内缩（格）：2D 版 40px 格内缩 5px 的等比换算
const MAX_TICK_STEPS = 6;     // 单帧逻辑步上限（防堆积）

/* 砖下道具池（权重靠重复） */
const POWERUP_POOL = [
  'B', 'B', 'B', 'F', 'F', 'F', 'S', 'S',
  'R', 'W', 'P', 'V', 'C', 'L',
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
