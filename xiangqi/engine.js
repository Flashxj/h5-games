/* ============================================================
 * 中国象棋 · 规则引擎（纯逻辑，无 DOM 依赖）
 * 棋盘用长度 90 的一维数组表示：board[r * 9 + c]
 * 棋子用单个字母：大写 = 红方，小写 = 黑方
 *   K 将/帅   A 士/仕   B 象/相   N 马
 *   R 车      C 炮      P 兵/卒
 * 坐标：row 0..9（黑在上方 0..4，红在下方 5..9），col 0..8（左→右）
 * ============================================================ */
(function () {
  'use strict';

  const RED = 'red';
  const BLACK = 'black';
  const ROWS = 10;
  const COLS = 9;

  const NAMES = {
    red:   { K: '帥', A: '仕', B: '相', N: '馬', R: '車', C: '炮', P: '兵' },
    black: { K: '將', A: '士', B: '象', N: '馬', R: '車', C: '砲', P: '卒' },
  };

  const VALUE = { K: 10000, R: 900, N: 420, C: 450, B: 200, A: 200, P: 100 };

  const CN_NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];

  function idx(r, c) { return r * COLS + c; }
  function rowOf(i) { return (i / COLS) | 0; }
  function colOf(i) { return i % COLS; }
  function inBoard(r, c) { return r >= 0 && r < ROWS && c >= 0 && c < COLS; }
  function sideOf(p) { return p === p.toUpperCase() ? RED : BLACK; }
  function other(side) { return side === RED ? BLACK : RED; }

  // 将（帅）/士（仕）活动的九宫
  function inPalace(side, r, c) {
    if (c < 3 || c > 5) return false;
    return side === RED ? (r >= 7 && r <= 9) : (r >= 0 && r <= 2);
  }

  // 是否在本方半场（河界以内）：红 row>=5，黑 row<=4
  function ownHalf(side, r) { return side === RED ? r >= 5 : r <= 4; }

  function initialBoard() {
    const b = new Array(ROWS * COLS).fill(null);
    const back = ['r', 'n', 'b', 'a', 'k', 'a', 'b', 'n', 'r'];
    for (let c = 0; c < COLS; c++) {
      b[idx(0, c)] = back[c];
      b[idx(9, c)] = back[c].toUpperCase();
    }
    b[idx(2, 1)] = 'c'; b[idx(2, 7)] = 'c';   // 黑炮
    b[idx(7, 1)] = 'C'; b[idx(7, 7)] = 'C';   // 红炮
    for (const c of [0, 2, 4, 6, 8]) {
      b[idx(3, c)] = 'p';                      // 黑卒
      b[idx(6, c)] = 'P';                      // 红兵
    }
    return b;
  }

  function findKing(board, side) {
    const k = side === RED ? 'K' : 'k';
    for (let i = 0; i < board.length; i++) if (board[i] === k) return i;
    return -1;
  }

  // 将帅是否「照面」：同一条竖线且中间无子
  function kingsFacing(board) {
    const kr = findKing(board, RED);
    const kb = findKing(board, BLACK);
    if (kr < 0 || kb < 0) return false;
    const c = colOf(kr);
    if (c !== colOf(kb)) return false;
    const lo = Math.min(rowOf(kr), rowOf(kb));
    const hi = Math.max(rowOf(kr), rowOf(kb));
    for (let r = lo + 1; r < hi; r++) if (board[idx(r, c)]) return false;
    return true;
  }

  /* 判断 (r,c) 是否被 by 方攻击。
   * 只用于判断将（帅）的安全，因此不需要考虑象/士（它们永远
   * 到不了对方九宫）。包含：兵卒、马（含蹩腿）、车、炮（含炮架）、
   * 将（帅） adjacency（贴脸）。 */
  function isSquareAttacked(board, r, c, by) {
    // ---- 兵/卒 ----
    if (by === RED) {
      // 红兵向上（row 减小）攻击；已过河（row<=4）可横向攻击
      if (inBoard(r + 1, c) && board[idx(r + 1, c)] === 'P') return true;
      if (r <= 4) {
        if (c > 0 && board[idx(r, c - 1)] === 'P') return true;
        if (c < COLS - 1 && board[idx(r, c + 1)] === 'P') return true;
      }
    } else {
      // 黑兵向下（row 增大）攻击；已过河（row>=5）可横向攻击
      if (inBoard(r - 1, c) && board[idx(r - 1, c)] === 'p') return true;
      if (r >= 5) {
        if (c > 0 && board[idx(r, c - 1)] === 'p') return true;
        if (c < COLS - 1 && board[idx(r, c + 1)] === 'p') return true;
      }
    }

    // ---- 马（蹩马腿）----
    const hn = by === RED ? 'N' : 'n';
    const jumps = [[-2, -1], [-2, 1], [2, -1], [2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2]];
    for (const [dr, dc] of jumps) {
      const hr = r + dr, hc = c + dc;
      if (!inBoard(hr, hc) || board[idx(hr, hc)] !== hn) continue;
      // 马在 (hr,hc)，目标 (r,c)：找出马腿
      const mdr = r - hr, mdc = c - hc;
      const lr = Math.abs(mdr) === 2 ? hr + mdr / 2 : hr;
      const lc = Math.abs(mdc) === 2 ? hc + mdc / 2 : hc;
      if (!board[idx(lr, lc)]) return true; // 腿不堵 → 攻击成立
    }

    // ---- 将（帅）贴近 ----
    const hk = by === RED ? 'K' : 'k';
    if (inBoard(r + 1, c) && board[idx(r + 1, c)] === hk) return true;
    if (inBoard(r - 1, c) && board[idx(r - 1, c)] === hk) return true;
    if (inBoard(r, c + 1) && board[idx(r, c + 1)] === hk) return true;
    if (inBoard(r, c - 1) && board[idx(r, c - 1)] === hk) return true;

    // ---- 车 / 炮（沿四条射线）----
    const hr2 = by === RED ? 'R' : 'r';
    const hc2 = by === RED ? 'C' : 'c';
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const [dr, dc] of dirs) {
      let rr = r + dr, cc = c + dc;
      let stage = 0; // 0 = 第一个棋子之前；1 = 已越过一个「炮架」
      while (inBoard(rr, cc)) {
        const p = board[idx(rr, cc)];
        if (!p) { rr += dr; cc += dc; continue; }
        if (stage === 0) {
          if (p === hr2) return true; // 无遮挡的车 → 攻击
          stage = 1;                  // 该子成为炮架
        } else {
          if (p === hc2) return true; // 炮打隔子 → 攻击
          break;
        }
        rr += dr; cc += dc;
      }
    }
    return false;
  }

  function isInCheck(board, side) {
    const k = findKing(board, side);
    if (k < 0) return true;
    return isSquareAttacked(board, rowOf(k), colOf(k), other(side));
  }

  /* 生成 side 方全部「伪合法」走法（未考虑送将/照面） */
  function genPseudoMoves(board, side) {
    const moves = [];
    const push = (from, rr, cc) => {
      if (!inBoard(rr, cc)) return;
      const q = board[idx(rr, cc)];
      if (!q || sideOf(q) !== side) moves.push({ from, to: idx(rr, cc) });
    };

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const p = board[idx(r, c)];
        if (!p || sideOf(p) !== side) continue;
        const from = idx(r, c);
        const t = p.toUpperCase();

        switch (t) {
          case 'K': // 将/帅：九宫内一步直线
            for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              const rr = r + dr, cc = c + dc;
              if (inPalace(side, rr, cc)) push(from, rr, cc);
            }
            break;

          case 'A': // 士/仕：九宫内一步斜线
            for (const [dr, dc] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
              const rr = r + dr, cc = c + dc;
              if (inPalace(side, rr, cc)) push(from, rr, cc);
            }
            break;

          case 'B': // 象/相：田字对角，不过河，塞象眼
            for (const [dr, dc] of [[2, 2], [2, -2], [-2, 2], [-2, -2]]) {
              const rr = r + dr, cc = c + dc;
              if (!inBoard(rr, cc)) continue;
              if (!ownHalf(side, rr)) continue;
              if (board[idx(r + dr / 2, c + dc / 2)]) continue; // 象眼
              push(from, rr, cc);
            }
            break;

          case 'N': // 马：日字，蹩马腿
            for (const [dr, dc] of [[-2, -1], [-2, 1], [2, -1], [2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2]]) {
              const rr = r + dr, cc = c + dc;
              if (!inBoard(rr, cc)) continue;
              const lr = Math.abs(dr) === 2 ? r + dr / 2 : r;
              const lc = Math.abs(dc) === 2 ? c + dc / 2 : c;
              if (board[idx(lr, lc)]) continue; // 马腿
              push(from, rr, cc);
            }
            break;

          case 'R': // 车：直线无限制
            for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              let rr = r + dr, cc = c + dc;
              while (inBoard(rr, cc) && !board[idx(rr, cc)]) {
                moves.push({ from, to: idx(rr, cc) });
                rr += dr; cc += dc;
              }
              if (inBoard(rr, cc)) {
                const q = board[idx(rr, cc)];
                if (sideOf(q) !== side) moves.push({ from, to: idx(rr, cc) });
              }
            }
            break;

          case 'C': // 炮：移动同车；吃子需翻一个炮架
            for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              let rr = r + dr, cc = c + dc;
              let jumped = false;
              while (inBoard(rr, cc)) {
                const q = board[idx(rr, cc)];
                if (!jumped) {
                  if (!q) moves.push({ from, to: idx(rr, cc) });
                  else jumped = true; // 成为炮架
                } else if (q) {
                  if (sideOf(q) !== side) moves.push({ from, to: idx(rr, cc) });
                  break;
                }
                rr += dr; cc += dc;
              }
            }
            break;

          case 'P': { // 兵/卒：一步向前；过河后可横走；永远不退
            const fwd = side === RED ? -1 : 1;
            push(from, r + fwd, c);
            const crossed = side === RED ? r <= 4 : r >= 5;
            if (crossed) { push(from, r, c - 1); push(from, r, c + 1); }
            break;
          }
        }
      }
    }
    return moves;
  }

  function makeMove(board, m) {
    const cap = board[m.to];
    board[m.to] = board[m.from];
    board[m.from] = null;
    return cap;
  }

  function unmakeMove(board, m, cap) {
    board[m.from] = board[m.to];
    board[m.to] = cap || null;
  }

  /* 真正的合法走法：走完后己方将（帅）不能被攻击，且将帅不能照面 */
  function legalMoves(board, side) {
    const res = [];
    const foe = other(side);
    for (const m of genPseudoMoves(board, side)) {
      const cap = makeMove(board, m);
      const kr = findKing(board, side);
      let ok = kr >= 0 && !kingsFacing(board);
      if (ok && isSquareAttacked(board, rowOf(kr), colOf(kr), foe)) ok = false;
      unmakeMove(board, m, cap);
      if (ok) res.push(m);
    }
    return res;
  }

  /* ---------- 中文记谱 ---------- */

  // 红方路数从己方右侧算起（col 8 = 一路），用汉字；黑方用数字
  function fileChar(side, c) {
    return side === RED ? CN_NUM[8 - c] : String(c + 1);
  }

  /* 把一步棋转成中文记谱，如「炮二平五」「馬8進7」「前車進一」。
   * 注意：需要在走子之前调用（board 还是走子前的局面）。 */
  function moveToChinese(board, from, to) {
    const p = board[from];
    if (!p) return '';
    const side = sideOf(p);
    const t = p.toUpperCase();
    const fr = rowOf(from), fc = colOf(from);
    const tr = rowOf(to), tc = colOf(to);

    // 同列同种棋子需要「前/后」区分（马、车、炮、兵常见）
    let prefix = '';
    if (t === 'N' || t === 'R' || t === 'C' || t === 'P') {
      const same = [];
      for (let r = 0; r < ROWS; r++) {
        const q = board[idx(r, fc)];
        if (q && q.toUpperCase() === t && sideOf(q) === side) same.push(r);
      }
      if (same.length > 1) {
        same.sort((a, b) => (side === RED ? a - b : b - a)); // 靠前者为「前」
        const pos = same.indexOf(fr);
        if (same.length === 2) prefix = pos === 0 ? '前' : '後';
        else if (same.length === 3) prefix = ['前', '中', '後'][pos];
        else return '(' + fc + ',' + fr + ')->(' + tc + ',' + tr + ')'; // 极少见，退回坐标
      }
    }

    const name = NAMES[side][t];
    const num = (n) => (side === RED ? CN_NUM[n - 1] : String(n));
    const advancing = side === RED ? tr < fr : tr > fr;
    // 有「前/後」前缀时不再写源路数（前車平九），否则写源路数（炮二平五）
    const filePart = prefix ? '' : fileChar(side, fc);

    let action;
    if (fc === tc) {
      // 直线子（车、炮、兵、将）：路数 + 进/退 + 步数
      action = filePart + (advancing ? '進' : '退') + num(Math.abs(tr - fr));
    } else if (fr === tr) {
      // 平移：源路数 + 平 + 目标路数
      action = filePart + '平' + fileChar(side, tc);
    } else {
      // 斜线子（马、象、士）：源路数 + 进/退 + 目标路数
      action = filePart + (advancing ? '進' : '退') + fileChar(side, tc);
    }
    return prefix + name + action;
  }

  /* 局面指纹：棋盘 + 走棋方，用于重复局面 / 长将判定 */
  function positionKey(board, side) {
    let s = side === RED ? 'R' : 'B';
    for (let i = 0; i < board.length; i++) s += board[i] || '.';
    return s;
  }

  function countKey(keys, key) {
    let n = 0;
    for (let i = 0; i < keys.length; i++) if (keys[i] === key) n++;
    return n;
  }

  const XQ = {
    RED, BLACK, ROWS, COLS, NAMES, VALUE, CN_NUM,
    idx, rowOf, colOf, inBoard, sideOf, other,
    inPalace, ownHalf,
    initialBoard, findKing, kingsFacing,
    isSquareAttacked, isInCheck,
    genPseudoMoves, legalMoves,
    makeMove, unmakeMove,
    fileChar, moveToChinese,
    positionKey, countKey,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = XQ;
  if (typeof window !== 'undefined') window.XQ = XQ;
  if (typeof self !== 'undefined') self.XQ = XQ;
})();