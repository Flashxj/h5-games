'use strict';

/* ================= 3D 浮字 / 提示（世界坐标投影到 DOM，兼容 file://） ================= */
const Hud3D = (() => {
  function create(container) {
    const layer = document.createElement('div');
    layer.className = 'hud3d-layer';
    layer.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:4;';
    container.appendChild(layer);

    const floatEls = [];
    const _v = new THREE.Vector3();
    let width = 1, height = 1;

    function project(x, y, z, camera) {
      _v.set(x, y, z);
      _v.project(camera);
      if (_v.z > 1) return null;
      return {
        left: (_v.x * 0.5 + 0.5) * width,
        top: (-_v.y * 0.5 + 0.5) * height,
      };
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
      syncOverlayList(floatEls, texts || [], 'fx-float', (t) => {
        const p = project(t.x, 1.2 + (1 - t.life / t.max) * 0.6, t.y, camera);
        if (!p) return null;
        t.opacity = Math.max(0.25, t.life / t.max);
        return p;
      });
    }

    return { setSize, render };
  }

  return { create };
})();
