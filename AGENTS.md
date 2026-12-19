# AGENTS.md — 小游戏合集（games）

仓库根目录。每个子目录是一个**独立、自包含**的网页小游戏，各自有 `AGENTS.md` 描述其架构。**开发新游戏前请先读目标游戏的 AGENTS.md，并遵循本文件的公共约定。**

## 游戏索引

| 目录 | 游戏 | 技术要点 | 文档 |
|------|------|----------|------|
| `snake/` | 贪吃蛇 | 单文件 Canvas，最小模板 | [snake/AGENTS.md](snake/AGENTS.md) |
| `wuziqi/` | 五子棋 | 双人 Canvas 对战 + 统计持久化 | [wuziqi/AGENTS.md](wuziqi/AGENTS.md) |
| `xiangqi/` | 中国象棋 | 规则引擎/AI/UI 分层 + Web Worker | [xiangqi/AGENTS.md](xiangqi/AGENTS.md) |
| `bomber/` | 炸弹人 | SVG data-URI 精灵 + WebAudio 合成 | [bomber/AGENTS.md](bomber/AGENTS.md) |
| `tank/` | 坦克大战 | 固定时间步 + 流场 AI + 离屏渲染 | [tank/AGENTS.md](tank/AGENTS.md) |
| `tank3D/` | 坦克大战 3D | 同 tank + Three.js r170 本地 IIFE | [tank3D/AGENTS.md](tank3D/AGENTS.md) |
| `tank3D-android/` | 坦克大战 3D 手机版 | tank3D + Capacitor WebView + 局域网合作（Kotlin WebSocket 插件，npm 仅构建用） | [tank3D-android/AGENTS.md](tank3D-android/AGENTS.md) |
| `bomber3D/` | 炸弹人 3D | 同 bomber + Three.js r170 本地 IIFE + 双手柄 | [bomber3D/AGENTS.md](bomber3D/AGENTS.md) |

根目录 `index.html` 是卡片式导航页，**新增游戏后要把卡片加进去**。

## 公共约定（所有游戏一致）

1. **零依赖、零构建、零外部资源**：原生 HTML/CSS/JS；不引 CDN、npm 运行时依赖、外部图片/字体/音频。
2. **`file://` 直开可玩**：经典 `<script>` 标签，**不用 ES Module**（避免 CORS）；Three.js 等库须打包为本地 IIFE（参考 `tank3D/lib/three.min.js` + `scripts/bundle-three.mjs`）。
3. **音频一律 WebAudio 实时合成**，不放音频文件（参考 `tank/js/audio.js`、`bomber/js/audio.js`）。
4. **图形资源程序化生成**：SVG data-URI 精灵（`bomber/js/sprites.js`）、程序化 3D 模型（`tank3D/js/tanks3d.js`）或纯 Canvas 绘制。
5. **Canvas 2D 高清适配**：按 `devicePixelRatio` 放大物理像素 + `ctx.setTransform`，resize 时重建。
6. **游戏循环**：实时动作用 rAF + dt；逻辑敏感的（坦克类）用**固定时间步累加器**（`CFG.TICK_MS`，单帧限步防堆积）。
7. **状态机驱动**：`title/menu → playing → paused → over/clear` 之类的显式 `state` + 覆盖层。
8. **localStorage 持久化必须容错**：try/catch 包装（隐私模式会抛异常），键名带 `.v1` 后缀。
9. **全中文 UI 与注释**；常量集中配置（`config.js` 或文件顶部常量区），不写魔法数字。
10. **冒烟测试**：中等以上复杂度的游戏提供 `smoke-test.js`，`node smoke-test.js` 用 `vm` + 无头 DOM/Canvas/WebGL 桩跑全流程，纯逻辑模块（如 `xiangqi/engine.js`）同时兼容 Node `module.exports` 以便测试。

## 新游戏建议结构

```
newgame/
├── index.html      # 页面结构（画布 + HUD + 覆盖层/菜单）
├── style.css       # 暗色主题样式
├── smoke-test.js   # 可选：node smoke-test.js
└── js/             # 简单游戏可单文件 game.js；复杂游戏按职责分文件
    ├── config.js   # 常量/关卡/难度
    ├── audio.js    # WebAudio 合成（如需音频）
    └── game.js     # 状态机 + 实体 + 渲染
```

分层参考：简单 → `snake/`（单文件）；双人+持久化 → `wuziqi/`；规则+AI 分离 → `xiangqi/`（engine/ai/ui + Worker）；程序化美术 → `bomber/`；大型多系统 → `tank/`（config/audio/effects/entities/render/gamepad/game）；3D → `tank3D/`。
