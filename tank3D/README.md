# 坦克大战 3D · Battle City Stereo

用 Three.js 重绘的立体坦克大战。玩法对齐经典坦克大战并扩展（36 关、Boss、主菜单无尽（通关后解锁）、通关结局字幕、双人、手柄、11 种道具），固定俯视斜角 3D 战场与头顶血条。不修改原 2D 游戏。

## 运行

与 2D 版一样，直接用浏览器打开 `index.html` 即可（`file://` 可用）。`lib/three.min.js` 为 **Three.js r170** 的本地 IIFE 打包，无需 CDN、无 ES Module CORS 问题。

也可本地服务：

```bash
cd tank3D
python3 -m http.server 8000
```

升级 Three 后重新打包：

```bash
npm install
npm run bundle:three
```

## 玩法要点

- 保卫基地老鹰，消灭本关敌军即可过关
- **玩家多格 HP**（标准 3 / 困难 2）+ 命数；头顶与侧栏均显示血条
- 敌军 / Boss 头顶血条；Boss 另有侧栏血槽
- 36 手工关卡 + 主菜单无尽（通关后解锁，通关后播结局字幕）；第 4 / 8 / 12 / 16 / 20 / 24 / 28 / 32 / 36 关 Boss（冲撞 / 召唤 / 弹幕轮换）
- **分层 Boss 战**：一层打本体；血量 2/3 以下进入二层并部署固定炮台（可击毁、会挡路开火）；1/3 以下进入三层狂暴，各关招式加码（连续冲锋、召唤加速、四向弹幕、炮台齐射、地雷）
- 12 种道具：火力 / 护盾 / 清场 / 冻结 / 钢墙 / 加命 / 疾行 / 维修 / 电磁 / 直升机 / 连射 / 轮船（永久渡水，阵亡失效）
- **武装直升机**：使用后变身 25 秒——无视地形空中飞行（砖 / 钢 / 水 / 坦克都不阻挡，边界钢墙除外），移速同疾行，开火按满级穿甲 + 连射结算（穿甲弹、双发、冷却 4 帧），空中完全无敌；到期若停在不可通行格上方，自动落到最近可通行格
- 双人合作（先进选关）、手柄、触屏、连击、本地排行榜
- **冰面滑行**：地形冰格上松手仍惯性滑动，撞墙或离冰停止
- 画质固定、不提供档位：烘焙贴图与法线、实例化地形和粒子、软阴影 1024、像素比封顶 1.5；阴影只在地形变化时重绘，全屏遮罩下的场景隔帧渲染
- 道具为朝向镜头的图标徽章

## 操作

| 玩家 | 移动 | 开火 |
|------|------|------|
| P1 | W A S D | 空格 |
| P2 | ↑ ↓ ← → | 回车 |

`P` / `Esc` 暂停 · `M` 静音

## 开发

```bash
node smoke-test.js
```

冒烟测试覆盖配置、地图、无尽连通性、完整流程、Boss 分层与炮台、手柄链路与玩家 HP；WebGL 在无头环境用桩替代。

## 结构

```
index.html       UI（经典脚本，无 module）
style.css        暗色金属风 + 血条样式
lib/three.min.js 本地 Three.js r170 IIFE（file:// 可用）
scripts/bundle-three.mjs  重新打包 Three
js/config.js     关卡 / 难度（含 PLAYER_MAX_HP）
js/entities.js   坦克 / 子弹 / 炮台 / 道具
js/audio.js      WebAudio
js/gamepad.js    手柄
js/game.js       主逻辑（扣血 → 掉命）
js/scene.js      Three.js 场景 / 地形 / Render API
js/tanks3d.js    程序化坦克模型
js/effects3d.js  3D 粒子 / 震屏
js/hud3d.js      投影头顶血条
js/main.js       启动入口
smoke-test.js
```

## 坐标约定

格坐标左上角 `(cx, cy)`、占 `size` 格 → 世界中心 `(cx + size/2, 0, cy + size/2)`；地图格 `map[y][x]` 渲染在 `(x+0.5, 0, y+0.5)`。方向 0（上）对应局部前向 **−Z**；子弹从炮口（`Tanks3D.MUZZLE_Z`）沿朝向发出。
