/* ============================================================
 * 中国象棋 · 电脑 AI
 * 迭代加深 + Alpha-Beta 剪枝 + 吃子优先排序
 * 难度：easy 入门（会犯错）/ normal 进阶 / hard 挑战
 * ============================================================ */
(function () {
  'use strict';

  const XQ = (typeof module !== 'undefined' && module.exports)
    ? require('./engine.js')
    : (typeof window !== 'undefined' ? window.XQ : self.XQ);

  const {
    RED, BLACK, idx, rowOf, colOf, legalMoves,
    makeMove, unmakeMove, VALUE, sideOf, other, isInCheck,
  } = XQ;

  const MATE = 1000000;

  /* 局面评估：返回对 side 方而言的分数（越大越好） */
  function evaluate(board, side) {
    let s = 0; // 以红方为正
    for (let i = 0; i < board.length; i++) {
      const p = board[i];
      if (!p) continue;
      const t = p.toUpperCase();
      let v = VALUE[t];
      const r = rowOf(i), c = colOf(i);

      if (t === 'P') {
        // 按棋子自身颜色判断是否过河（与评估方无关，保证对称）
        const crossed = (p === 'P' && r <= 4) || (p === 'p' && r >= 5);
        if (crossed) v += 100;          // 过河卒猛一半
        if (c >= 3 && c <= 5) v += 8;   // 中兵略优
      } else if (t === 'N' || t === 'C') {
        v += (4 - Math.abs(c - 4)) * 3; // 马炮居中稍好
        if (t === 'N' && (r === 4 || r === 5)) v += 10;
      } else if (t === 'R') {
        v += 15;                        // 车喜欢活跃，少量奖励过河
        const advanced = (p === 'R' && r <= 4) || (p === 'r' && r >= 5);
        if (advanced) v += 20;
      }

      s += (p === p.toUpperCase()) ? v : -v;
    }
    return side === RED ? s : -s;
  }

  /* 走法排序：吃子优先（MVV-LVA），利于剪枝 */
  function orderMoves(board, moves) {
    return moves
      .map((m) => {
        const victim = board[m.to];
        let s = 0;
        if (victim) {
          s = VALUE[victim.toUpperCase()] * 10 - VALUE[board[m.from].toUpperCase()];
        }
        return { m, s };
      })
      .sort((a, b) => b.s - a.s)
      .map((x) => x.m);
  }

  /* 静态搜索（quiescence）：叶子节点只继续探索「吃子→反吃」序列，
   * 消除水平线效应（避免看不见几步之后的回吃而误判送吃）。
   * 返回值同样站在 root 方视角。 */
  function quiesce(board, alpha, beta, turn, root, ctx, qd) {
    ctx.nodes++;
    if (ctx.nodes > ctx.cap || qd > 24) ctx.abort = true;
    if ((ctx.nodes & 255) === 0 && Date.now() > ctx.deadline) ctx.abort = true;
    if (ctx.abort) return evaluate(board, root);

    const stand = evaluate(board, root);
    const maximizing = turn === root;

    // stand-pat：可以选择「不继续吃」，作为搜索下界/上界
    if (maximizing) {
      if (stand >= beta) return stand;
      if (stand > alpha) alpha = stand;
    } else {
      if (stand <= alpha) return stand;
      if (stand < beta) beta = stand;
    }

    // 只探索吃子走法（MVV-LVA 排序）
    const caps = orderMoves(board, legalMoves(board, turn).filter((m) => board[m.to]));
    if (caps.length === 0) return stand;

    let best = stand;
    for (const m of caps) {
      const cap = makeMove(board, m);
      const v = quiesce(board, alpha, beta, other(turn), root, ctx, qd + 1);
      unmakeMove(board, m, cap);
      if (maximizing) {
        if (v > best) best = v;
        if (best > alpha) alpha = best;
      } else {
        if (v < best) best = v;
        if (best < beta) beta = best;
      }
      if (beta <= alpha) break;
    }
    return best;
  }

  /* 搜索：返回值永远站在 root 方视角（正 = 对 root 有利） */
  function search(board, depth, alpha, beta, turn, root, ply, ctx) {
    ctx.nodes++;
    if (ctx.nodes > ctx.cap) ctx.abort = true;
    if ((ctx.nodes & 255) === 0 && Date.now() > ctx.deadline) ctx.abort = true;
    if (ctx.abort) return evaluate(board, root);

    if (depth === 0) {
      // 叶子处的将死/困毙快查（仅在已被将军时才展开，控制开销）
      if (isInCheck(board, turn)) {
        const mv = legalMoves(board, turn);
        if (mv.length === 0) return turn === root ? -(MATE - ply) : (MATE - ply);
      }
      return quiesce(board, alpha, beta, turn, root, ctx, 0);
    }

    const moves = orderMoves(board, legalMoves(board, turn));
    if (moves.length === 0) {
      // 无棋可走：被将死或困毙，走棋方输
      return turn === root ? -(MATE - ply) : (MATE - ply);
    }

    const maximizing = turn === root;
    let best = maximizing ? -Infinity : Infinity;

    for (const m of moves) {
      const cap = makeMove(board, m);
      const v = search(board, depth - 1, alpha, beta, other(turn), root, ply + 1, ctx);
      unmakeMove(board, m, cap);

      if (maximizing) {
        if (v > best) best = v;
        if (best > alpha) alpha = best;
      } else {
        if (v < best) best = v;
        if (best < beta) beta = best;
      }
      if (beta <= alpha) break;
    }
    return best;
  }

  const LEVELS = {
    easy:   { depth: 1, noise: 150, cap: 30000,  budget: 500,  randomChance: 0.3 },
    normal: { depth: 2, noise: 25,  cap: 150000, budget: 1500, randomChance: 0 },
    hard:   { depth: 3, noise: 0,   cap: 500000, budget: 3500, randomChance: 0 },
  };

  /* 为 side 方挑一步棋；返回 {from,to} 或 null（无棋可走） */
  function findBestMove(board, side, level) {
    const cfg = LEVELS[level] || LEVELS.normal;
    const moves = legalMoves(board, side);
    if (moves.length === 0) return null;
    if (moves.length === 1) return moves[0];

    // 入门难度：一定概率随机走，让新手有赢的机会
    if (cfg.randomChance && Math.random() < cfg.randomChance) {
      return moves[(Math.random() * moves.length) | 0];
    }

    const ctx = {
      nodes: 0,
      cap: cfg.cap,
      deadline: Date.now() + cfg.budget,
      abort: false,
    };

    let ordered = orderMoves(board, moves);
    let best = ordered[0];
    let lastScores = null;

    // 迭代加深：只在完整算完一层后采纳结果
    for (let d = 1; d <= cfg.depth; d++) {
      const scores = [];
      let completed = true;

      for (const m of ordered) {
        const cap = makeMove(board, m);
        const v = search(board, d - 1, -Infinity, Infinity,
          side === RED ? BLACK : RED, side, 1, ctx);
        unmakeMove(board, m, cap);
        scores.push({ m, v });
        if (ctx.abort) { completed = false; break; }
      }

      if (!completed) break; // 超时/超节点：沿用上一层的结果
      scores.sort((a, b) => b.v - a.v);
      ordered = scores.map((s) => s.m);
      best = ordered[0];
      lastScores = scores;
      if (Math.abs(scores[0].v) >= MATE / 2) break; // 已找到杀棋，不必再深算
    }

    // 低难度加入随机扰动，避免下得太「精准」
    if (cfg.noise > 0 && lastScores) {
      const bestV = lastScores[0].v;
      const pool = lastScores.filter((s) =>
        s.v >= bestV - cfg.noise && Math.abs(s.v) < MATE / 2);
      if (pool.length > 1) {
        best = pool[(Math.random() * pool.length) | 0].m;
      }
    }
    return best;
  }

  const XQAI = { evaluate, findBestMove, orderMoves, search, quiesce };

  if (typeof module !== 'undefined' && module.exports) module.exports = XQAI;
  if (typeof window !== 'undefined') window.XQAI = XQAI;
  if (typeof self !== 'undefined') self.XQAI = XQAI;
})();