'use strict';

/* ================= 地图快照（Level → 数组，供渲染层拉取） ================= */
const LevelMap = (() => {
  let snapshot = [];

  return {
    /** 由 game.js 在 loadLevel / 逻辑变动时调用 */
    rebuild() {
      snapshot = [];
      for (let y = 0; y < ROWS; y++) {
        const row = [];
        for (let x = 0; x < COLS; x++) row.push(Level.cell(x, y));
        snapshot.push(row);
      }
      return snapshot;
    },
    snapshot() {
      if (!snapshot.length) this.rebuild();
      return snapshot;
    },
  };
})();
