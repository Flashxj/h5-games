'use strict';

/* ================= 全局配置 ================= */
const COLS = 15;            // 地图列数
const ROWS = 13;            // 地图行数
const TILE = 40;            // 每格像素
const MAP_W = COLS * TILE;  // 画布宽
const MAP_H = ROWS * TILE;  // 画布高

/* 格子类型 */
const CELL = { FLOOR: 0, HARD: 1, BRICK: 2 };

const FUSE_TIME      = 2.0;   // 炸弹引信（秒）
const FLAME_TIME     = 0.45;  // 火焰持续时间（秒）
const BASE_SPEED     = 130;   // 玩家初始移速 px/s
const MAX_SPEED      = 220;
const SPEED_STEP     = 22;
const BASE_RANGE     = 1;     // 初始火力（格）——贴近 FC
const MAX_RANGE      = 5;
const MAX_BOMBS      = 8;
const SPAWN_INVULN   = 2.5;   // 出生无敌时间（秒）
const START_LIVES    = 3;
const MAX_LIVES      = 6;
const LEVEL_TIME     = 200;   // 关卡限时（秒）
const MAX_ENEMIES    = 10;    // 同屏敌人上限（炸门/道具刷怪）
const PONTAN_COUNT   = 8;     // 时间耗尽后的狂暴怪数量
const CLOCK_TIME     = 8;     // 时钟冻结敌人秒数

/* 砖下道具池（权重靠重复） */
const POWERUP_POOL = [
  'B', 'B', 'B', 'F', 'F', 'F', 'S', 'S',
  'R', 'W', 'P', 'V', 'C', 'L',
];

/* 方向：0 右 1 下 2 左 3 上 */
const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];

/* 玩家配色（普通 / 遥控形态）：sprites.js 在 game.js 之前加载，常量须放这里 */
const PLAYER_HAT = ['#2f6bff', '#ff8a3d'];
const PLAYER_HAT_DARK = ['#1a3a8f', '#a85315'];
const PLAYER_HAT_REMOTE = ['#1ec98a', '#ffd23f'];
const PLAYER_HAT_REMOTE_DARK = ['#0e7a55', '#a8812a'];

/* 敌人种类（参考 FC） */
const ENEMY = {
  ballom: { speed: 55,  score: 100, chase: 0,    through: false, color: '#e84545', foot: '#8f2222' },
  onil:   { speed: 72,  score: 200, chase: 0.55, through: false, color: '#3a9bff', foot: '#1d5a9a' },
  minvo:  { speed: 105, score: 400, chase: 0.35, through: false, color: '#ff9a2e', foot: '#a85f12' },
  ovapi:  { speed: 50,  score: 800, chase: 0.2,  through: true,  color: '#b44cf0', foot: '#6d2a8f' },
  pontan: { speed: 140, score: 1000, chase: 0.7, through: true,  color: '#ffe873', foot: '#c9a012' },
};
