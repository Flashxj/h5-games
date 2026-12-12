// 头顶血条 / 浮字：世界坐标投影到 DOM（不依赖 CSS2D，兼容 file://）
"use strict";

const Hud3D = (() => {
  function create(container) {
    const layer = document.createElement("div");
    layer.className = "hud3d-layer";
    layer.style.cssText = "position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:4;";
    container.appendChild(layer);

    const bars = new Map(); // key -> { root, fill, worldY }
    const floatEls = [];
    const hintEls = [];
    const _v = new THREE.Vector3();
    let width = 1, height = 1;

    function ensureBar(key, style) {
      let rec = bars.get(key);
      if (rec) return rec;
      const root = document.createElement("div");
      root.className = "hp-bar" + (style === "boss" ? " hp-boss" : style === "player" ? " hp-player" : " hp-enemy");
      root.style.position = "absolute";
      root.style.transform = "translate(-50%, -100%)";
      root.style.display = "none";
      const fill = document.createElement("div");
      fill.className = "hp-fill";
      root.appendChild(fill);
      layer.appendChild(root);
      rec = { root, fill, worldY: style === "boss" ? 1.8 : 1.05, mesh: null };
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

    function syncTankBar(key, mesh, hpFrac, style) {
      if (!mesh || hpFrac === undefined || hpFrac < 0) {
        hideBar(key);
        return;
      }
      const rec = ensureBar(key, style);
      rec.mesh = mesh;
      rec.worldY = style === "boss" ? 1.8 : 1.05;
      rec.root.style.display = "block";
      rec.root.className = "hp-bar" + (style === "boss" ? " hp-boss" : style === "player" ? " hp-player" : " hp-enemy");
      const pct = Math.max(0, Math.min(1, hpFrac)) * 100;
      rec.fill.style.width = pct + "%";
      if (pct <= 35) rec.fill.classList.add("low");
      else rec.fill.classList.remove("low");
    }

    function hideBar(key) {
      const rec = bars.get(key);
      if (!rec) return;
      rec.root.style.display = "none";
      rec.mesh = null;
    }

    function clearBars() {
      for (const key of [...bars.keys()]) hideBar(key);
    }

    function syncOverlayList(pool, items, className, place) {
      while (pool.length < items.length) {
        const el = document.createElement("div");
        el.className = className;
        el.style.position = "absolute";
        el.style.transform = "translate(-50%, -100%)";
        el.style.pointerEvents = "none";
        layer.appendChild(el);
        pool.push(el);
      }
      for (let i = 0; i < pool.length; i++) {
        const el = pool[i];
        if (i >= items.length) {
          el.style.display = "none";
          continue;
        }
        const item = items[i];
        const pos = place(item);
        if (!pos) {
          el.style.display = "none";
          continue;
        }
        el.style.display = "block";
        el.style.left = pos.left + "px";
        el.style.top = pos.top + "px";
        el.textContent = item.text;
        if (item.color) el.style.color = item.color;
        if (item.size) el.style.fontSize = item.size + "px";
        if (item.opacity != null) el.style.opacity = String(item.opacity);
      }
    }

    function setSize(w, h) {
      width = w;
      height = h;
    }

    function render(camera, texts, hints) {
      for (const [, rec] of bars) {
        if (!rec.mesh || rec.root.style.display === "none") continue;
        const p = project(rec.mesh.position.x, rec.worldY, rec.mesh.position.z, camera);
        if (!p) {
          rec.root.style.display = "none";
          continue;
        }
        rec.root.style.display = "block";
        rec.root.style.left = p.left + "px";
        rec.root.style.top = p.top + "px";
      }

      syncOverlayList(floatEls, texts || [], "fx-float", (t) => {
        const p = project(t.x, 1.2 + (1 - t.life / t.max) * 0.6, t.y, camera);
        if (!p) return null;
        t.opacity = Math.max(0.25, t.life / t.max);
        return p;
      });

      syncOverlayList(hintEls, hints || [], "fx-float respawn-hint", (h) => {
        const p = project(h.x, 1.4, h.y, camera);
        if (!p) return null;
        h.color = "#ffffff";
        h.size = 12;
        h.opacity = 0.9;
        return p;
      });
    }

    return { syncTankBar, hideBar, clearBars, setSize, render };
  }

  return { create };
})();
