// Tank3D 入口：本地 Three.js + 经典脚本，支持 file:// 打开
"use strict";

(function boot() {
  const canvas = document.getElementById("board");
  const wrap = document.getElementById("board-wrap");
  if (!canvas || !wrap) {
    console.error("Tank3D: missing board canvas");
    return;
  }

  canvas.removeAttribute("width");
  canvas.removeAttribute("height");
  canvas.classList.add("webgl-board");

  if (typeof THREE === "undefined") {
    wrap.insertAdjacentHTML(
      "beforeend",
      '<div class="boot-error">未加载到 Three.js（lib/three.min.js）。</div>'
    );
    return;
  }

  try {
    Scene3D.create(canvas, wrap);
  } catch (err) {
    console.error("Tank3D scene failed", err);
    wrap.insertAdjacentHTML(
      "beforeend",
      '<div class="boot-error">3D 场景加载失败。<br>' +
        (err && err.message ? err.message : String(err)) +
        "</div>"
    );
    return;
  }

  if (typeof Game === "undefined" || !Game.init) {
    console.error("Tank3D: Game not loaded");
    return;
  }
  Game.init();
})();
