/* 中国象棋 · AI Web Worker（避免 Hard 难度卡住主线程） */
/* global importScripts, XQAI */
'use strict';

importScripts('engine.js', 'ai.js');

self.onmessage = function (e) {
  const data = e.data || {};
  const id = data.id;
  try {
    const move = XQAI.findBestMove(data.board, data.side, data.level);
    self.postMessage({ id: id, ok: true, move: move });
  } catch (err) {
    self.postMessage({
      id: id,
      ok: false,
      error: (err && err.message) ? err.message : String(err),
    });
  }
};
