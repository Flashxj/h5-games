# AGENTS.md — 中国象棋 Xiangqi

## 项目简介

纯前端网页版中国象棋：人机 / 双人对战、内置新手教程、悔棋、复盘浏览、中文记谱、长将判负与重复和棋判定。零依赖、无构建，双击 `index.html` 即可游玩（AI 计算在 Web Worker 中，避免 Hard 难度卡主线程）。

## 技术栈

- **原生 HTML / CSS / JavaScript**（无框架、无依赖）
- **Canvas 2D** 画棋盘 + **DOM 层**（`#pieces-layer` / `#dots-layer`）叠加棋子与提示点
- **Web Worker**（`ai-worker.js`）跑 AI 搜索；不可用时回退主线程
- 经典 `<script>` 加载（非 ES Module）；`engine.js` / `ai.js` 同时兼容 Node（`module.exports`）以便无头测试

## 文件结构

```
xiangqi/
├── index.html      # 顶栏（模式/难度/声音）+ 棋盘区 + 侧边栏（教程 / 棋谱 tab）
├── style.css       # 暗色木纹风样式
├── engine.js       # 规则引擎（纯逻辑，无 DOM 依赖，354 行）→ window.XQ
├── ai.js           # 电脑 AI（搜索 + 评估，216 行）→ window.XQAI
├── ai-worker.js    # AI 的 Web Worker 包装（importScripts engine+ai）
├── ui.js           # 界面与交互（903 行）：绘制 / 点击 / 悔棋 / 复盘 / 教程
└── smoke-test.js   # node smoke-test.js（无头跑引擎+AI）
```

**分层原则**：`engine.js` 纯逻辑可被 Node `require`；`ai.js` 只依赖 engine；`ui.js` 只碰 DOM。改规则只动 engine，改强度只动 ai。

## 核心架构

### 引擎（engine.js → `XQ`）

- 棋盘：**长度 90 的一维数组** `board[r * 9 + c]`（`idx/rowOf/colOf` 换算）
- 棋子：**单个字母**，大写 = 红、小写 = 黑：`K`将帅 `A`士仕 `B`象相 `N`马 `R`车 `C`炮 `P`兵卒
- 坐标：`row 0..9`（黑上方 0..4，红下方 5..9），`col 0..8`（左→右）
- 关键 API：`initialBoard` `legalMoves`（含送将过滤）`makeMove/unmakeMove` `isInCheck` `kingsFacing`（将帅照面）`positionKey/countKey`（局面指纹，判重复）`moveToChinese`（中文记谱）
- 导出：浏览器挂 `window.XQ`，Node 下 `module.exports = XQ`

### AI（ai.js → `XQAI`）

- **迭代加深 + Alpha-Beta 剪枝 + 吃子优先排序（MVV-LVA）**
- `evaluate()`：子力价值 `VALUE` + 位置加成（过河卒、中兵、马炮居中、车活跃）
- 难度：`easy`（会犯错）/ `normal` / `hard`
- 导出 `window.XQAI`，Node 下 `module.exports`

### AI Worker 协议（ai-worker.js ↔ ui.js）

- Worker `importScripts('engine.js','ai.js')`
- 请求 `{ id, board, side, level }` → 回包 `{ id, ok, move }` 或 `{ id, ok:false, error }`
- ui.js 用**递增 `aiJobId` 丢弃过期回包**；`ensureAIWorker()` 失败时回退主线程（加延迟让「思考中」能渲染）

### 界面（ui.js）

- 几何：`CELL=60, PAD=40`，棋盘 `W=560, H=620`；Canvas 画棋盘线/河界/九宫，DOM 层放棋子与走法提示点
- 状态：`mode`（pvp/ai）、`level`、`selected`、`history`（每步快照 `snap` + 记谱）、`snapshots`（复盘用）、`captured`、`browsing`（复盘下标）、`posHistory`（局面指纹）
- **复盘**：`browsing` 指向 `history` 下标，浏览时禁止落子；退出 `exitBrowse()`
- **重复判定**：每步 `positionKey` 入 `posHistory`；同一局面（含走棋方）第 3 次 → 一直在将军则**长将判负**，否则**和棋**
- 教程：index.html 侧边栏 tab + ui.js 生成 SVG 示意图

## 运行与测试

```bash
# 游玩：浏览器打开 index.html
# 测试（引擎 + AI 无头验证）：
node smoke-test.js
```

## 约定与注意点

- 全中文 UI 与注释；记谱用中文数字（`CN_NUM`）
- 棋盘一维数组是核心约定，**不要**改成二维
- 大小写 = 红黑双方，所有遍历用 `p === p.toUpperCase()` 判红
- AI 强度调整只动 `ai.js` 的 `evaluate` / 搜索参数；规则调整只动 `engine.js`
- 新增局面规则（如长将、重复）依赖 `positionKey`，务必把走棋方纳入指纹
