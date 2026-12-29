'use strict';

/* ================= 3D 浮字 / 头顶血条（世界坐标投影到 DOM，兼容 file://） ================= */
const Hud3D = (() => {
  function create(container) {
    const layer = document.createElement('div');
    layer.className = 'hud3d-layer';
    layer.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:4;';
    container.appendChild(layer);

    const bars = new Map(); // key -> { root, fill }
    const floatEls = [];
    const _v = new THREE.Vector3();
    let width = 1, height = 1;

    function ensureBar(key, cls) {
      let rec = bars.get(key);
      if (rec) {
        if (cls && rec.cls !== cls) {   // 样式类变化（如玩家条 ↔ Boss 宽条）时同步
          rec.cls = cls;
          rec.root.className = cls;
        }
        return rec;
      }
      const root = document.createElement('div');
      root.className = cls || 'hp-bar hp-player';
      root.style.position = 'absolute';
      root.style.transform = 'translate(-50%, -100%)';
      root.style.display = 'none';
      const fill = document.createElement('div');
      fill.className = 'hp-fill';
      root.appendChild(fill);
      layer.appendChild(root);
      rec = { root, fill, worldY: HP_BAR_Y, mesh: null, shown: false, pct: -1, low: null, cls: root.className };
      bars.set(key, rec);
      return rec;
    }

    function project(x, y, z, camera) {
      _v.set(x, y, z);
      _v.project(camera);
      if (_v.z > 1) return null;
      return {
        left: (_v.x * 0.5 + 0.5) * width,
        top: (-_v.y * 0.5 + 0.5) * height,
      };
    }

    function syncBar(key, mesh, hpFrac, worldY, cls) {
      if (!mesh || hpFrac === undefined || hpFrac < 0) {
        hideBar(key);
        return;
      }
      const rec = ensureBar(key, cls);
      rec.mesh = mesh;
      rec.worldY = worldY != null ? worldY : HP_BAR_Y;
      if (!rec.shown) {
        rec.shown = true;
        rec.root.style.display = 'block';
      }
      const pct = Math.max(0, Math.min(1, hpFrac)) * 100;
      if (pct !== rec.pct) {
        rec.pct = pct;
        rec.fill.style.width = pct + '%';
        const low = pct <= 35;
        if (low !== rec.low) {
          rec.low = low;
          rec.fill.classList.toggle('low', low);
        }
      }
    }

    function hideBar(key) {
      const rec = bars.get(key);
      if (!rec || !rec.shown) return;
      rec.shown = false;
      rec.root.style.display = 'none';
      rec.mesh = null;
    }

    function clearBars() {
      for (const key of bars.keys()) hideBar(key);
    }

    function syncOverlayList(pool, items, className, place) {
      while (pool.length < items.length) {
        const el = document.createElement('div');
        el.className = className;
        el.style.position = 'absolute';
        el.style.transform = 'translate(-50%, -100%)';
        el.style.pointerEvents = 'none';
        layer.appendChild(el);
        pool.push(el);
      }
      for (let i = 0; i < pool.length; i++) {
        const el = pool[i];
        if (i >= items.length) {
          el.style.display = 'none';
          continue;
        }
        const item = items[i];
        const pos = place(item);
        if (!pos) {
          el.style.display = 'none';
          continue;
        }
        el.style.display = 'block';
        el.style.left = pos.left + 'px';
        el.style.top = pos.top + 'px';
        el.textContent = item.text;
        if (item.color) el.style.color = item.color;
        if (item.size) el.style.fontSize = item.size + 'px';
        if (item.opacity != null) el.style.opacity = String(item.opacity);
      }
    }

    function setSize(w, h) {
      width = w;
      height = h;
    }

    function render(camera, texts) {
      for (const rec of bars.values()) {
        if (!rec.mesh || !rec.shown) continue;
        const p = project(rec.mesh.position.x, rec.worldY, rec.mesh.position.z, camera);
        if (!p) {
          rec.root.style.display = 'none';
          rec.shown = false;
          rec.mesh = null;
          continue;
        }
        rec.root.style.left = p.left + 'px';
        rec.root.style.top = p.top + 'px';
      }

      syncOverlayList(floatEls, texts || [], 'fx-float', (t) => {
        const p = project(t.x, 1.2 + (1 - t.life / t.max) * 0.6, t.y, camera);
        if (!p) return null;
        t.opacity = Math.max(0.25, t.life / t.max);
        return p;
      });
    }

    return { syncBar, hideBar, clearBars, setSize, render };
  }

  return { create };
})();
