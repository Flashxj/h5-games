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
    const _pos = { left: 0, top: 0 }; // project() 复用的返回对象，调用方只能立即读取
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
      rec = { root, fill, worldY: style === "boss" ? 1.8 : 1.05, mesh: null, shown: false, style: "", pct: -1, low: null };
      bars.set(key, rec);
      return rec;
    }

    function project(x, y, z, camera) {
      _v.set(x, y, z);
      _v.project(camera);
      if (_v.z > 1) return null;
      _pos.left = (_v.x * 0.5 + 0.5) * width;
      _pos.top = (-_v.y * 0.5 + 0.5) * height;
      return _pos;
    }

    // 每帧对每辆坦克调用：display / className / 宽度只在变化时写 DOM，
    // 原先每帧重设 className 会让浏览器重新解析类名并做样式失效
    // worldY 可选：血条挂点高度（默认 Boss 1.8 / 其它 1.05；直升机等悬停模型由调用方传入）
    function syncTankBar(key, mesh, hpFrac, style, worldY) {
      if (!mesh || hpFrac === undefined || hpFrac < 0) {
        hideBar(key);
        return;
      }
      const rec = ensureBar(key, style);
      rec.mesh = mesh;
      rec.worldY = worldY != null ? worldY : (style === "boss" ? 1.8 : 1.05);
      if (!rec.shown) {
        rec.shown = true;
        rec.root.style.display = "block";
      }
      if (rec.style !== style) {
        rec.style = style;
        rec.root.className = "hp-bar" + (style === "boss" ? " hp-boss" : style === "player" ? " hp-player" : " hp-enemy");
      }
      const pct = Math.max(0, Math.min(1, hpFrac)) * 100;
      if (pct !== rec.pct) {
        rec.pct = pct;
        rec.fill.style.width = pct + "%";
        const low = pct <= 35;
        if (low !== rec.low) {
          rec.low = low;
          rec.fill.classList.toggle("low", low);
        }
      }
    }

    function hideBar(key) {
      const rec = bars.get(key);
      if (!rec || !rec.shown) return;
      rec.shown = false;
      rec.root.style.display = "none";
      rec.mesh = null;
    }

    // 模型被回收时连血条节点一起删掉，否则隐藏的 div 会随关数无限累积
    function removeBar(key) {
      const rec = bars.get(key);
      if (!rec) return;
      if (rec.root.parentNode) rec.root.parentNode.removeChild(rec.root);
      else if (rec.root.remove) rec.root.remove();
      bars.delete(key);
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
        // 文字 / 颜色 / 字号未变就不写（textContent 赋值会替换文本节点），透明度是渐隐必须每帧写
        const txt = item.text;
        if (el._t !== txt) { el._t = txt; el.textContent = txt; }
        const color = item.color || "";
        if (el._c !== color) { el._c = color; el.style.color = color; }
        const size = item.size ? item.size + "px" : "";
        if (el._s !== size) { el._s = size; el.style.fontSize = size; }
        if (item.opacity != null) el.style.opacity = String(item.opacity);
      }
    }

    function setSize(w, h) {
      width = w;
      height = h;
    }

    function render(camera, texts, hints) {
      for (const [key, rec] of bars) {
        if (!rec.mesh || !rec.shown) continue;
        const p = project(rec.mesh.position.x, rec.worldY, rec.mesh.position.z, camera);
        if (!p) {
          hideBar(key);
          continue;
        }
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

    return { syncTankBar, hideBar, removeBar, clearBars, setSize, render };
  }

  return { create };
})();
