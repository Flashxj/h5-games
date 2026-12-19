// 坦克大战 · 实体类（坦克 / 子弹 / 道具）
"use strict";

// 方向: 0上 1右 2下 3左
const DIRS = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];

// 8 方向（前 4 个与 DIRS 一致，4-7 为对角线）——弹幕 Boss 的环形散射用
const DIRS8 = [
  { x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 },
  { x: 0.7071, y: -0.7071 }, { x: 0.7071, y: 0.7071 }, { x: -0.7071, y: 0.7071 }, { x: -0.7071, y: -0.7071 },
];

// 阵营配色：玩家亮金/亮青，敌军统一暖红系（ dusty 玫瑰 → 绯红），
// 与玩家色相拉开，避免 e4 金色撞 P1、e3 绿色撞 P2/草丛
const TANK_COLORS = {
  p1: "#ffd84a", p2: "#4ad8ff",
  e1: "#a87878", e2: "#d4a090", e3: "#7a5a9e", e4: "#c04048",
  boss: "#c04a55",
};

class Tank {
  constructor(kind, cx, cy, dir) {
    this.kind = kind;         // p1 / p2 / e1~e4 / boss
    this.cx = cx; this.cy = cy; // 格坐标（浮点，左上角）
    this.dir = dir;
    this.moving = false;
    this.frame = 0;           // 履带动画帧
    this.alive = true;
    this.spawnFx = 30;        // 出生星光帧
    this.size = 1;            // 占格数（boss=2）
    this.shield = kind === "p1" || kind === "p2" ? CFG.SHIELD_TIME : 0;
    this.hitFlash = 0;        // 受击白闪
    this.slideDir = -1;       // 冰面惯性方向（-1 = 未滑行）
    this.onWater = false;     // 中心格是否在水上（轮船入水音只在刚踏入时播）

    // 玩家属性
    this.level = 0;           // 火力等级 0-3
    this.bullets = [];
    this.cooldown = 0;
    this.lives = 0;
    this.score = 0;
    this.bag = [];            // 战前购买的道具队列（最多 CFG.BAG_SLOTS）
    this.boostTimer = 0;      // 疾行靴剩余帧
    this.rapidTimer = 0;      // 连射匣剩余帧
    this.ship = false;        // 轮船：可渡水地形（永久，死亡失效）
    this.heliT = 0;           // 武装直升机变身剩余帧（>0 = 飞行中：无视地形、空中无敌、满级穿甲 + 连射）

    // 生命值（玩家 / 重型敌 / Boss）
    this.hp = 1;
    this.maxHp = 1;

    // 敌人属性
    this.type = 0;
    this.speed = CFG.ENEMY_SLOW;
    this.powerup = false;
    this.aiTimer = 0;
    this.aiDir = dir;

    // Boss 属性
    this.phase = 1;
    this.dying = 0;
    this.bossKind = 0;
  }

  isEnemy() { return this.kind[0] === "e" || this.kind === "boss"; }
  isPlayer() { return this.kind === "p1" || this.kind === "p2"; }
  color() { return TANK_COLORS[this.kind] || "#9c9c9c"; }

  center() {
    return { x: this.cx + this.size / 2, y: this.cy + this.size / 2 };
  }

  fire(speed, opts) {
    opts = opts || {};
    if (this.cooldown > 0 || !this.alive) return false;
    // 直升机形态：火力按满级（穿甲 / 双发 / 弹速加成）结算，并自带连射冷却
    const heli = this.heliT > 0;
    const lv = heli ? 3 : this.level;
    const rapid = heli || this.rapidTimer > 0;
    const maxB = this.isPlayer() ? (lv >= 2 ? 2 : 1) : (this.kind === "boss" ? 3 : 1);
    let mine = 0;
    for (let i = 0; i < this.bullets.length; i++) if (!this.bullets[i].dead) mine++;
    if (mine >= maxB) return false;
    const d = DIRS[this.dir];
    // 从车体正中沿朝向伸出到炮口（与 Tanks3D.MUZZLE_Z / boss scale 对齐）
    let muzzle = this.size === 2 ? 1.55 : 0.88;
    if (this.isPlayer() && CFG.TANK_LEVEL_SCALES) {
      muzzle *= CFG.TANK_LEVEL_SCALES[lv] || 1; // 低火力车体更小，炮口同步缩进
    }
    const ox = this.cx + this.size / 2 + d.x * muzzle;
    const oy = this.cy + this.size / 2 + d.y * muzzle;
    const bullet = new Bullet(
      ox, oy,
      this.dir,
      speed,
      this.isEnemy() ? "enemy" : "player",
      lv >= 3 || opts.power === 2 ? 2 : 1
    );
    if (heli) bullet.heli = true; // 标记直升机弹；命中与对撞仍按 2D 地面坐标，渲染也贴地以免视差
    this.bullets.push(bullet);
    // 玩家冷却：火力等级 ≥1（速射）缩短；连射匣更短；Boss 弹容更大
    this.cooldown = this.isEnemy() ? (this.kind === "boss" ? 30 : 40 + Math.random() * 40)
      : (rapid ? 4 : (lv >= 1 ? 8 : 12));
    if (this.isPlayer()) AudioSys.fire();
    else AudioSys.enemyFire();
    FX.muzzle(ox, oy, this.dir);
    return true;
  }

  // Boss 专用：多向散射（相对朝向）
  fireSpread(speed, angles, power) {
    if (!this.alive) return;
    const dirs = angles.map(a => (this.dir + a + 4) % 4);
    const seen = new Set();
    for (const dir of dirs) {
      if (seen.has(dir)) continue;
      seen.add(dir);
      const d = DIRS[dir];
      this.bullets.push(new Bullet(
        this.cx + 1 + d.x * 1.05,
        this.cy + 1 + d.y * 1.05,
        dir, speed, "enemy", power || 2
      ));
    }
  }

  // Boss 专用：绝对方向环形散射（支持 8 向对角，弹幕 Boss 用）
  fireRing(speed, dirs, power) {
    if (!this.alive) return;
    for (const dir of dirs) {
      const d = DIRS8[dir] || DIRS[dir % 4];
      this.bullets.push(new Bullet(
        this.cx + 1 + d.x * 1.0,
        this.cy + 1 + d.y * 1.0,
        dir, speed, "enemy", power || 1
      ));
    }
  }

  updateBullets() {
    const bs = this.bullets;
    for (let i = 0; i < bs.length; i++) bs[i].update();
    // 原地剔除已消亡的子弹，不每 tick 新建数组
    let alive = 0;
    for (let i = 0; i < bs.length; i++) if (!bs[i].dead) bs[alive++] = bs[i];
    bs.length = alive;
    if (this.cooldown > 0) this.cooldown--;
    if (this.hitFlash > 0) this.hitFlash--;
  }
}

class Bullet {
  constructor(x, y, dir, speed, owner, power) {
    this.x = x; this.y = y;
    this.dir = dir;       // 0-3 直向（坦克）；4-7 对角（弹幕 Boss）
    this.speed = speed;
    this.owner = owner;   // "player" | "enemy"
    this.power = power;   // 1 普通 / 2 穿甲（破钢、双倍伤害）
    this.dead = false;
    this.dist = 0;        // 已飞行距离（格）；命中判定不读此字段
  }

  update() {
    const d = DIRS8[this.dir] || DIRS[this.dir];
    // 对角方向分量归一化，保持与直向相同的标量速度
    const k = this.dir >= 4 ? Math.SQRT1_2 : 1;
    const v = this.speed * k;
    // 分步移动防穿透
    const steps = Math.max(1, Math.ceil(v / 0.05));
    for (let i = 0; i < steps && !this.dead; i++) {
      this.x += (d.x * v) / steps;
      this.y += (d.y * v) / steps;
      this.dist += v / steps;
      Game.bulletHit(this);
    }
  }
}

// 经典六件套 + 疾行 / 维修 / 电磁 / 直升机 / 连射 / 轮船
const POWERUP_KINDS = [
  "star", "helmet", "bomb", "timer", "wall", "life",
  "boot", "heal", "emp", "heli", "rapid", "ship",
];

// Boss 关固定炮台：占 1 格、可被玩家击毁，子弹挂在自己的 bullets 上
class Turret {
  constructor(cx, cy) {
    this.kind = "turret";
    this.cx = cx;
    this.cy = cy;
    this.dir = 2;
    this.size = 1;
    this.alive = true;
    this.hp = CFG.TURRET_HP || 4;
    this.maxHp = this.hp;
    this.spawnFx = 24;
    this.hitFlash = 0;
    this.cooldown = 36;
    this.turnT = 0;
    this.bullets = [];
    this._meshId = null;
  }

  fire(speed) {
    if (!this.alive || this.cooldown > 0 || this.spawnFx > 0) return false;
    let mine = 0;
    for (let i = 0; i < this.bullets.length; i++) if (!this.bullets[i].dead) mine++;
    if (mine >= 2) return false;
    const d = DIRS[this.dir];
    const ox = this.cx + 0.5 + d.x * 0.52;
    const oy = this.cy + 0.5 + d.y * 0.52;
    this.bullets.push(new Bullet(ox, oy, this.dir, speed, "enemy", 1));
    this.cooldown = 8;
    AudioSys.enemyFire();
    FX.muzzle(ox, oy, this.dir);
    return true;
  }

  updateBullets() {
    const bs = this.bullets;
    for (let i = 0; i < bs.length; i++) bs[i].update();
    let alive = 0;
    for (let i = 0; i < bs.length; i++) if (!bs[i].dead) bs[alive++] = bs[i];
    bs.length = alive;
    if (this.cooldown > 0) this.cooldown--;
    if (this.hitFlash > 0) this.hitFlash--;
    if (this.spawnFx > 0) this.spawnFx--;
  }
}

class Powerup {
  constructor(kind, cx, cy) {
    this.kind = kind;
    this.cx = cx;
    this.cy = cy;
    this.life = 1400; // 存在帧数（约 23s @60TPS，原 700 延长 2 倍）
  }
  update() { this.life--; }
  get dead() { return this.life <= 0; }
}
