# AGENTS.md — 贪吃蛇 Snake

## 项目简介

纯前端网页版贪吃蛇，零依赖、无构建、无外部资源。双击 `index.html` 即可游玩（`file://` 可用）。支持速度档位、随机障碍物、穿墙模式、触屏滑动。

## 技术栈

- **原生 HTML / CSS / JavaScript**（ES2020+，无框架、无 npm 依赖）
- **Canvas 2D** 渲染，逻辑画布 600×600，20×20 网格
- 经典 `<script>` 标签加载（非 ES Module，保证 `file://` 直开）
- 无音频、无网络请求

## 文件结构

```
snake/
├── index.html    # 页面结构：画布 + HUD（分数/最高分/长度）+ 覆盖层 + 设置（速度/障碍/穿墙）
├── style.css     # 深色主题样式
└── game.js       # 全部逻辑（约 750 行，单个 IIFE 包裹）
```

> 本项目刻意保持**单文件逻辑**，是最小可运行模板，新游戏可参考其精简程度。

## 核心架构

### 游戏循环（game.js `loop`）

- `requestAnimationFrame` + **时间累加器**：`acc += dt`，每达到一个步进间隔（速度档位对应 60–175ms）走一步
- `MAX_CATCHUP = 4`：单帧最多追赶 4 步，防止切后台回来蛇「快进」必死
- 暂停/恢复时重置 `lastTime` 与 `acc`

### 状态机

`state`：`ready`（待开始）→ `running` ⇄ `paused` → `over` / `win`。覆盖层（overlay）随状态显隐。

### 输入

- 方向键 / WASD 移动，空格暂停，R 重开
- **方向输入队列 `dirQueue`**：一帧内两次按键不会直接反向（贪吃蛇经典 bug）
- 触屏滑动方向；结算后 `RESTART_LOCK_MS = 500` 锁定重开输入，防死亡瞬间连按误触

### 渲染

- `setupCanvas()` 按 `devicePixelRatio`（1–3 钳制）放大物理像素，`ctx.setTransform(dpr,…)` 统一逻辑坐标；窗口 resize 时重建
- 蛇头到蛇尾颜色线性插值（`HEAD_RGB` → `TAIL_RGB`）

### 持久化（localStorage）

键：`snake.best.v1`（最高分）、`snake.speed.v1`、`snake.obstacles.v1`、`snake.wrap.v1`。

⚠️ 统一通过 `storage.get/set` 包装器访问：隐私模式 / 内嵌 WebView 下 `localStorage` 会抛异常，必须 try/catch 容错，存储不可用只丢持久化、不影响游玩。

## 运行与测试

```bash
# 直接浏览器打开 index.html，或：
python3 -m http.server 8000
```

本项目无 smoke-test（逻辑极简，手工验证即可）。

## 约定与注意点

- 全中文 UI 与注释
- 常量集中在文件顶部「常量」区（含注释说明）
- 食物生成用 `do/while` + `occupied` 集合避开蛇身与障碍
- 障碍物数量档位：`OBSTACLE_CELLS = { none: 0, few: 8, many: 18 }`；游戏中改障碍只提示「下一局生效」，避免障碍刷在蛇身上
- 胜利条件：吃到食物后 `spawnFood()` 无处可放（`occupied.size >= GRID*GRID`，棋盘占满）即 `gameOver("win")`
