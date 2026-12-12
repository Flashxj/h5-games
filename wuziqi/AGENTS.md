# AGENTS.md — 五子棋 Wuziqi

## 项目简介

纯前端网页版五子棋，**纯双人同屏对战**（无 AI）。支持自定义双方名称与先手、悔棋、重开、认输，并按玩家名聚合胜负统计 + 完整对局记录（localStorage 持久化）。零依赖、无构建，双击 `index.html` 即可游玩。

## 技术栈

- **原生 HTML / CSS / JavaScript**（无框架、无依赖、无构建）
- **Canvas 2D** 绘制棋盘（15×15 路），DOM 负责 HUD / 视图切换
- 经典 `<script>` 加载（非 ES Module）
- 无音频、无网络请求

## 文件结构

```
wuziqi/
├── index.html    # 三个视图：view-setup（设置）/ view-game（对局）/ view-stats（统计）+ 顶部导航
├── style.css     # 暗色主题样式（.hidden 控制视图显隐）
└── game.js       # 全部逻辑（约 500 行）
```

## 核心架构

### 棋盘与几何

- `COLS = ROWS = 15`；`CELL = 44`、`PAD = 40`，画布 `SIZE = PAD*2 + CELL*(COLS-1) = 696`
- `board`：`ROWS × COLS` 二维数组，`0` 空 / `1` 黑 / `2` 白
- `moves`：`[{row, col, player}]` 落子序列（悔棋与平局判定都依赖它）
- `checkWin(row, col, player)`：从落子点向四个方向扫描连五，返回获胜连线格子数组（用于高亮 `winLine`）

### 视图切换

- `views = { setup, game, stats }`，`showView(name)` 用 `classList.toggle('hidden')` 切换
- 「对局」导航按钮仅在有进行中对局时显示（`hasActiveGame` + `updateNav()`），切到设置/统计后可返回

### 对局流程

`startGame()`（读设置 → 存玩家 → 开新局）→ `place(row, col)`（落子 → `checkWin` → 下满判平局 `winner=3` → 换手）→ `endGame()`（写历史记录）。

- **悔棋 `undo()`**：弹掉 `moves` 末尾一步、还原棋盘、换手；`gameOver` 或无子时按钮禁用
- **认输 `resign()`**：直接判对方胜

### 持久化（localStorage）

- `gomoku.players.v1`：双方名称与先手设置（`loadPlayers/savePlayers`，JSON）
- `gomoku.history.v1`：完整对局记录数组，用于统计页按玩家名聚合（胜/负/平/总场）与历史表格、清空

所有读写都包 try/catch（容错隐私模式）。

### 渲染

- Canvas 画棋盘线、星位、棋子（黑/白渐变圆）、悬停点 `hover`、获胜连线高亮
- 点击坐标 → 最近交叉点换算：`round((x - PAD) / CELL)`

## 运行与测试

```bash
# 直接浏览器打开 index.html，或：
python3 -m http.server 8000
```

无 smoke-test（逻辑简单，手工验证）。

## 约定与注意点

- 全中文 UI 与注释
- 统计按**玩家名**聚合，重名会合并——这是有意设计
- `winner` 约定：`0` 未分 / `1` 黑 / `2` 白 / `3` 平局
- 设置页用历史出现过的名字做快捷选择
- 新增功能时保持三视图结构（setup / game / stats）与 `.hidden` 切换模式
