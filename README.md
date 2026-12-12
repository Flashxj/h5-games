# 小游戏合集

一组独立、自包含的网页小游戏。原生 HTML / CSS / JavaScript，零构建、零运行时依赖，用浏览器打开即可游玩。

## 运行

用浏览器直接打开根目录的 [`index.html`](index.html)（`file://` 可用），从卡片进入各游戏。

也可以起一个本地静态服务：

```bash
python3 -m http.server 8000
# 浏览器访问 http://localhost:8000
```

各游戏自带操作说明，打开对应目录下的 `index.html` 即可单独游玩。

## 游戏

| 游戏 | 目录 | 简介 |
|------|------|------|
| 炸弹人 | [`bomber/`](bomber/) | 放炸弹清场，单人 / 双人合作 |
| 贪吃蛇 | [`snake/`](snake/) | 越吃越长，别撞到自己 |
| 五子棋 | [`wuziqi/`](wuziqi/) | 双人对战，先连成五子 |
| 坦克大战 | [`tank/`](tank/) | FC 经典复刻，单 / 双人保卫基地 |
| 坦克大战 3D | [`tank3D/`](tank3D/) | Three.js 立体战场，俯视斜角 |
| 中国象棋 | [`xiangqi/`](xiangqi/) | 人机 / 双人对战，内置新手教程 |

各游戏的玩法与目录结构见其 `README.md`（贪吃蛇、五子棋、中国象棋以目录内 `AGENTS.md` 为准）。

## 约定

- 不引 CDN、不放图片 / 字体 / 音频文件；画面用 Canvas 或程序化生成，声音用 WebAudio 实时合成。
- 经典 `<script>` 标签加载，不用 ES Module，保证 `file://` 直开。
- 界面与注释为中文。
- 中等以上复杂度的游戏提供 `smoke-test.js`，在该游戏目录执行 `node smoke-test.js`。

`tank3D/` 的 Three.js 已打成本地脚本。只有升级 Three 时才需要在该目录执行 `npm install` 与 `npm run bundle:three`，日常游玩不需要安装依赖。

新增游戏时：在仓库根下建独立目录，并在根目录 [`index.html`](index.html) 加上导航卡片。开发约定见 [`AGENTS.md`](AGENTS.md)。
