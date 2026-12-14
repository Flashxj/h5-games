# 炸弹人 3D Bomber3D

用 **Three.js r170** 重制的立体炸弹人：玩法与 2D 版 `bomber/` 同构并扩展（单人 / 双人合作、
5 种敌人、**13 种道具**、遥控炸弹、拳套踢弹、穿刺弹、无敌星星、出口门过关、200 秒限时 +
超时狂暴），渲染层按 `tank3D/` 的架构重绘——俯视斜角 3D 战场 + 整图精确取景（按视场角
反解相机距离，场地恰好铺满画布，窗口缩放自动重取景）、程序化模型、实例化地形、
WebAudio 合成音效。

**是 2D 版 `bomber/` 的独立重绘，不修改原游戏**。逻辑层与 2D 版同构（坐标单位从像素改为
格），便于对照。

## 玩法

- **P1**：方向键移动（单人时 WASD 也可）· `空格`/`J` 放炸弹 · `K` 引爆遥控炸弹
- **P2**：WASD 移动 · `F` 放炸弹 · `G` 引爆
- `P` 暂停 · `M` 静音 · 移动端虚拟按键（仅 P1）
- 消灭全部敌人后踩**出口门**过关；**炸出口或地上道具会刷更多敌人**（上限 12）
- 每关 200 秒，超时清场并刷 9 只狂暴 Pontan
- 地图 **21×13**（长宽约为初版 25×17 的 80%，比 2D 版 15×13 宽 6 列）

## 道具（藏在软砖下，每关 3~4 个）

| 图标 | 效果 | 说明 |
|------|------|------|
| B | 炸弹 +1 | 同时放置数，上限 8 |
| F | 火力 +1 | 十字火焰长度，上限 5 |
| S | 移速 +1 | 上限 5.5 格/秒 |
| R | 遥控炸弹 | 按引爆键才爆炸；K/G 键引爆 |
| W | 穿墙靴 | 可穿过软砖（死亡丢失） |
| P | 穿炸弹 | 可穿过炸弹（死亡丢失） |
| V | 防火衣 | 免疫火焰（死亡丢失） |
| C | 时钟 | 全场敌人冻结 8 秒 |
| L | 生命 +1 | 上限 6 |
| K | 拳套 | **走向炸弹把它踢走**，滑行中撞敌击飞、遇火引爆（死亡丢失） |
| X | 穿刺弹 | **火焰贯穿软砖**，一线全炸（死亡丢失） |
| I | 无敌星星 | 8 秒无敌 + **撞敌即灭**，金色发光粒子拖尾 |
| G | 金币 | 直接 +300 分 |

## 敌人

| 种类 | 速度 | 分值 | 行为 |
|------|------|------|------|
| Ballom 红 | 慢 | 100 | 巡逻 |
| Onil 蓝 | 中 | 200 | 追击 |
| Minvo 橙 | 快 | 400 | 追击 |
| Ovapi 紫幽灵 | 慢 | 800 | 穿软砖 |
| Pontan 黄狂暴 | 极快 | 1000 | 穿软砖（超时刷出） |

## 技术要点

- **Three.js 本地 IIFE 打包** `lib/three.min.js`（挂 `globalThis.THREE`），`file://` 直开可用，
  无 CDN / ES Module CORS 问题
- 经典 `<script>` 顺序加载；npm 仅用于重新打包 Three（esbuild），不参与游戏运行
- **逻辑 / 渲染解耦**：`game.js` 通过全局 `Render.*` / `FX.*` 调用 3D 层，不直接碰 THREE 对象
- **固定时间步**：rAF 渲染 + `TICK_MS = 1000/60` 累加器（单帧限步 6 防堆积）
- **程序化模型**：玩家（蛋形头身 + 粉脸双眼 + 头盔顶扣 + 腰带金扣 + 手套圆靴）/ 敌人 /
  炸弹 / 道具徽章 / 出口门全部运行时生成（`bombers3d.js`），行走时手脚摆动
- **实例化地形**：砖块 / 硬墙各一层 `InstancedMesh`，砖被炸时 `updateTile` 局部更新
- **音频 WebAudio 实时合成**（与 2D 版同曲同效），无音频文件
- 冒烟测试：`node smoke-test.js`（vm + 无头 DOM/Render/FX 桩跑全流程）

## 运行与测试

```bash
# 游玩：浏览器打开 index.html（file:// 可用）
# 测试：
node smoke-test.js        # 或 npm test（全流程冒烟）
node path-regression.js   # 通道回归：爆炸后无隐形障碍

# 升级 Three 后重新打包：
npm install
npm run bundle:three
```

## 文件结构

```
bomber3D/
├── index.html          # UI（经典脚本，无 module）
├── style.css           # 暗色主题样式
├── package.json        # 仅 devDeps：three + esbuild
├── lib/three.min.js    # 本地 Three.js r170 IIFE
├── scripts/bundle-three.mjs
├── smoke-test.js       # node smoke-test.js
├── AGENTS.md           # 架构说明
└── js/
    ├── config.js       # 常量（格/秒单位）/ 道具池 / 敌人表
    ├── audio.js        # WebAudio 合成音效 + BGM
    ├── level.js        # 地图生成 / 砖下道具 / 出口门（与 2D 版同构）
    ├── levelmap.js     # 地图快照（Level → 渲染层数组）
    ├── game.js         # 主逻辑：状态机 / 双人 / 敌人 AI / 道具 / 固定时间步
    ├── bombers3d.js    # 程序化模型（玩家 / 敌人 / 炸弹 / 道具 / 出口门）
    ├── effects3d.js    # 3D 粒子 / 震屏 / 浮字
    ├── hud3d.js        # 世界坐标投影浮字
    ├── scene.js        # Three 场景 / 地形 / Render API → window.Render / window.FX
    └── main.js         # 启动入口 boot()
```
