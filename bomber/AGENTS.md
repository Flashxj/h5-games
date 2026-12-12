# AGENTS.md — 炸弹人 Bomber

## 项目简介

纯前端网页版经典炸弹人（参考 FC《Bomberman》）：HTML5 Canvas 绘制，**零依赖、无外部资源、无构建**。人物/敌人/道具/炸弹全部是运行时内联生成的 **SVG 矢量精灵**（`js/sprites.js`，共 53 张 data-URI），音效与 BGM 由 **WebAudio 实时合成**。支持单人 / 双人合作、移动端虚拟按键（仅控制 P1）。

## 技术栈

- **原生 HTML / CSS / JavaScript**（无框架、无依赖）
- **Canvas 2D** 渲染 + DPR 高清适配（`setupCanvas()`，钳制 ≤2）
- **SVG data-URI 精灵**：加载时一次性生成全部图片，无网络请求
- **WebAudio 合成音频**：无任何音频文件
- 经典 `<script>` 顺序加载（非 ES Module），全局变量共享（`config.js` 先行）

## 文件结构

```
bomber/
├── index.html        # 画布 + 覆盖层（标题/暂停/结算）+ 移动端虚拟按键
├── style.css         # 样式
├── smoke-test.js     # node smoke-test.js（vm + DOM 桩，无头跑游戏）
└── js/
    ├── config.js     # 全局常量（格子/速度/火力/限时/道具池/敌人表）
    ├── sprites.js    # SVG 精灵生成（玩家 4 向×2 帧、5 种敌人、9 种道具、炸弹）
    ├── audio.js      # WebAudio 合成音效 + BGM
    ├── level.js      # Level 模块：地图生成、砖下道具、出口门
    └── game.js       # 主逻辑（1500+ 行）：状态机 / 双人 / 敌人 AI / 道具 / 渲染
```

**加载顺序即依赖顺序**：config → sprites → audio → level → game（index.html 中按此排列，全部挂全局）。

## 核心架构

### 地图与关卡（level.js → `Level`）

- `map[y][x]` 格子类型 `CELL.FLOOR/HARD/BRICK`（15×13，每格 40px）
- `build()`：边界硬墙 + 双偶数坐标石柱 + 36% 概率软砖 + 出生点 L 形空地
- `powerups[y][x]`：藏在软砖下的道具（`B/F/S/R/W/P/V/C/L` 或 null）
- 出口门 `exitX/exitY` 藏在砖下，`exitRevealed` 后才可见

### 状态机（game.js `game.state`）

`title` → `playing` ⇄ `paused` → `over` / `clear`（过关演出）→ 下一关。`loop(now)` 用 rAF + `dt`，仅 `playing` 时 `update(dt)`。

### 实体

`players[]`（移速/火力/炸数/特技/无敌时间）、`enemies[]`（5 种：Ballom 巡逻 / Onil 追击 / Minvo 快速 / Ovapi 穿软砖幽灵 / Pontan 超时狂暴穿墙）、`bombs[]`（2 秒引信、十字火焰、连锁 `chainQueue`）、`flames[]`、`droppedPowerups[]`。

### 玩法规则要点

- 消灭全部敌人后踩出口过关；**炸出口或地上道具会刷更多敌人**（上限 `MAX_ENEMIES=10`）
- 每关 200 秒，超时刷狂暴怪；友伤开启；死亡只重生该玩家，特技道具死亡丢失
- 双人：任一玩家踩出口即过关；两人都耗尽生命才结束

### 渲染与精灵

- 玩家/敌人/道具为 `Image`（SVG data-URI）+ 帧动画；**敌人瞳孔由 Canvas 实时叠加追踪最近玩家**
- 无头测试环境 `Image` 不可用时，自动回退原 Canvas 绘制路径（smoke-test 依赖此回退）

## 运行与测试

```bash
# 游玩：浏览器打开 index.html（或 python3 -m http.server 8000）
# 测试：
node smoke-test.js
```

smoke-test 用 `vm` + 无头 DOM/Canvas 桩加载全部脚本并跑若干帧，验证不抛错。

## 约定与注意点

- 全中文 UI 与注释
- 新常量一律进 `config.js`（含注释），不要在 game.js 里散落魔法数字
- 新道具：`POWERUP_POOL` 加权重 + sprites.js 加图 + game.js 加效果 + README 道具表同步
- 新敌人：config 敌人表 + sprites.js 加 2 帧图 + game.js AI 分支
- 保持 `file://` 直开可用：不引入 ES Module、fetch、CDN
