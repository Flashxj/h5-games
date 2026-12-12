/* ============================================================
 * 中国象棋 · 界面与交互
 * ============================================================ */
(function () {
  'use strict';

  const XQ = window.XQ;
  const XQAI = window.XQAI;
  const {
    RED, BLACK, NAMES, idx, rowOf, colOf, sideOf, other,
    initialBoard, legalMoves, makeMove, isInCheck,
    moveToChinese, inBoard, findKing, positionKey, countKey,
  } = XQ;

  /* ---------- 几何常量（与 engine 的 10x9 棋盘对应） ---------- */
  const CELL = 60, PAD = 40;
  const W = PAD * 2 + CELL * 8; // 560
  const H = PAD * 2 + CELL * 9; // 620
  const KAI = '"KaiTi","STKaiti","BiauKai","SimSun",serif';

  const $ = (s) => document.querySelector(s);
  const wrap = $('#board-wrap');
  const canvas = $('#board-canvas');
  const piecesLayer = $('#pieces-layer');
  const dotsLayer = $('#dots-layer');
  const turnText = $('#turn-text');
  const checkBadge = $('#check-badge');

  /* ---------- 对局状态 ---------- */
  let board, turn;
  let mode = 'pvp';          // pvp 双人 | ai 人机
  let level = 'normal';      // easy | normal | hard
  let selected = null;       // { from, moves }
  let lastMove = null;
  let history = [];          // 每步：{snap, turn, lastMove, capRed, capBlack, notation}
  let snapshots = [];        // snapshots[k] = 第 k 步之后的局面
  let captured = { red: [], black: [] };
  let gameOver = null;       // { winner, reason }
  let browsing = null;       // null 或 history 下标（复盘模式）
  let aiThinking = false;
  let aiJobId = 0;           // 递增，用于丢弃过期的 Worker 回包
  let muted = false;
  let hintTimer = null;
  let posHistory = [];       // 每步之后的局面指纹（含开局）
  let aiWorker = null;

  /* ============================================================
   * 棋盘绘制（Canvas）
   * ============================================================ */
  function setupCanvas() {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawBoard(ctx);
  }

  function drawBoard(ctx) {
    const X = (c) => PAD + c * CELL;
    const Y = (r) => PAD + r * CELL;

    // 木纹底色
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#f0dcae');
    g.addColorStop(0.5, '#e7cb92');
    g.addColorStop(1, '#dcb977');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // 轻微晕影
    const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.78);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(90,50,10,0.16)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = '#7a4a1f';
    ctx.lineWidth = 1.4;

    // 横线（10 条）
    for (let r = 0; r <= 9; r++) {
      ctx.beginPath(); ctx.moveTo(X(0), Y(r)); ctx.lineTo(X(8), Y(r)); ctx.stroke();
    }
    // 竖线（9 条，中间 7 条在河界处断开）
    for (let c = 0; c <= 8; c++) {
      if (c === 0 || c === 8) {
        ctx.beginPath(); ctx.moveTo(X(c), Y(0)); ctx.lineTo(X(c), Y(9)); ctx.stroke();
      } else {
        ctx.beginPath(); ctx.moveTo(X(c), Y(0)); ctx.lineTo(X(c), Y(4)); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(X(c), Y(5)); ctx.lineTo(X(c), Y(9)); ctx.stroke();
      }
    }
    // 九宫斜线
    ctx.beginPath();
    ctx.moveTo(X(3), Y(0)); ctx.lineTo(X(5), Y(2));
    ctx.moveTo(X(5), Y(0)); ctx.lineTo(X(3), Y(2));
    ctx.moveTo(X(3), Y(7)); ctx.lineTo(X(5), Y(9));
    ctx.moveTo(X(5), Y(7)); ctx.lineTo(X(3), Y(9));
    ctx.stroke();

    // 外框（双线）
    ctx.lineWidth = 2.6;
    ctx.strokeRect(X(0) - 6, Y(0) - 6, CELL * 8 + 12, CELL * 9 + 12);
    ctx.lineWidth = 1.4;

    // 炮位与兵站标记
    const marks = [
      [2, 1], [2, 7], [7, 1], [7, 7],
      [3, 0], [3, 2], [3, 4], [3, 6], [3, 8],
      [6, 0], [6, 2], [6, 4], [6, 6], [6, 8],
    ];
    for (const [r, c] of marks) drawPointMark(ctx, r, c);

    // 楚河漢界
    ctx.fillStyle = 'rgba(122, 74, 31, 0.72)';
    ctx.font = '30px ' + KAI;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('楚', X(1.25), Y(4.5));
    ctx.fillText('河', X(2.55), Y(4.5));
    ctx.fillText('漢', X(5.45), Y(4.5));
    ctx.fillText('界', X(6.75), Y(4.5));

    // 坐标文字（帮助学习记谱）：上=黑方路数，下=红方路数
    ctx.font = '15px ' + KAI;
    ctx.fillStyle = 'rgba(122, 74, 31, 0.8)';
    for (let c = 0; c <= 8; c++) {
      ctx.fillText(String(c + 1), X(c), 17);
      ctx.fillText(XQ.CN_NUM[8 - c], X(c), H - 17);
    }
  }

  // 炮位/兵站的「角标」
  function drawPointMark(ctx, r, c) {
    const x = PAD + c * CELL, y = PAD + r * CELL;
    const d = 5, len = 10;
    ctx.lineWidth = 1.2;
    const seg = (x1, y1, x2, y2) => {
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    };
    if (c > 0) {
      seg(x - d, y - d - len, x - d, y - d); seg(x - d, y - d, x - d - len, y - d);
      seg(x - d, y + d + len, x - d, y + d); seg(x - d, y + d, x - d - len, y + d);
    }
    if (c < 8) {
      seg(x + d, y - d - len, x + d, y - d); seg(x + d, y - d, x + d + len, y - d);
      seg(x + d, y + d + len, x + d, y + d); seg(x + d, y + d, x + d + len, y + d);
    }
    ctx.lineWidth = 1.4;
  }

  /* ============================================================
   * 棋子渲染
   * ============================================================ */
  function pieceChar(p) { return NAMES[sideOf(p)][p.toUpperCase()]; }

  function placeAt(el, i) {
    el.style.left = ((PAD + colOf(i) * CELL) / W * 100) + '%';
    el.style.top = ((PAD + rowOf(i) * CELL) / H * 100) + '%';
  }

  function renderPieces(b) {
    piecesLayer.innerHTML = '';
    for (let i = 0; i < b.length; i++) {
      const p = b[i];
      if (!p) continue;
      const el = document.createElement('div');
      el.className = 'piece ' + (sideOf(p) === RED ? 'c-red' : 'c-black');
      el.textContent = pieceChar(p);
      el.dataset.cell = i;
      placeAt(el, i);
      piecesLayer.appendChild(el);
    }
  }

  // 走子动画：移动棋子元素、淡出被吃棋子
  function animateMove(m, cap) {
    if (cap) {
      const ce = piecesLayer.querySelector('[data-cell="' + m.to + '"]');
      if (ce) {
        ce.classList.add('captured');
        setTimeout(() => ce.remove(), 300);
      }
    }
    const el = piecesLayer.querySelector('[data-cell="' + m.from + '"]');
    if (el) {
      el.classList.remove('selected');
      el.dataset.cell = m.to;
      placeAt(el, m.to);
    }
  }

  /* ============================================================
   * 标记层：可走点 / 最近一步 / 将军脉冲 / 提示
   * ============================================================ */
  function renderMarks() {
    dotsLayer.innerHTML = '';
    piecesLayer.querySelectorAll('.in-check').forEach((e) => e.classList.remove('in-check'));
    if (browsing !== null) return;

    if (lastMove) {
      for (const i of [lastMove.from, lastMove.to]) {
        const el = document.createElement('div');
        el.className = 'last-mark';
        placeAt(el, i);
        dotsLayer.appendChild(el);
      }
    }
    if (selected) {
      for (const m of selected.moves) {
        const el = document.createElement('div');
        el.className = 'dot' + (board[m.to] ? ' capture' : '');
        placeAt(el, m.to);
        dotsLayer.appendChild(el);
      }
    }
    if (!gameOver && isInCheck(board, turn)) {
      const k = findKing(board, turn);
      const el = piecesLayer.querySelector('[data-cell="' + k + '"]');
      if (el) el.classList.add('in-check');
    }
  }

  /* ============================================================
   * 状态栏 / 吃子 / 棋谱
   * ============================================================ */
  function updateStatus() {
    const panels = document.querySelectorAll('.player-panel');
    panels[0].classList.toggle('active-turn', !gameOver && browsing === null && turn === RED);
    panels[1].classList.toggle('active-turn', !gameOver && browsing === null && turn === BLACK);

    if (browsing !== null) {
      turnText.textContent = '回顾第 ' + (browsing + 1) + ' 手';
      checkBadge.classList.add('hidden');
      return;
    }
    if (gameOver) {
      turnText.textContent = gameOver.winner
        ? ((gameOver.winner === RED ? '紅方' : '黑方') + '获胜')
        : '和棋';
      checkBadge.classList.add('hidden');
      return;
    }
    let txt;
    if (mode === 'ai') {
      txt = turn === RED ? '你的回合（红）' : '电脑思考中…';
    } else {
      txt = (turn === RED ? '紅方' : '黑方') + '回合';
    }
    turnText.textContent = txt;
    checkBadge.classList.toggle('hidden', !isInCheck(board, turn));
  }

  function renderChips() {
    const fill = (el, arr) => {
      el.innerHTML = '';
      for (const p of arr) {
        const c = document.createElement('span');
        c.className = 'chip ' + (sideOf(p) === RED ? 'c-red' : 'c-black');
        c.textContent = pieceChar(p);
        el.appendChild(c);
      }
    };
    fill($('#chips-red'), captured.red);     // 红方吃掉的（黑子）
    fill($('#chips-black'), captured.black); // 黑方吃掉的（红子）
  }

  function renderMoveList() {
    const ol = $('#move-list');
    ol.innerHTML = '';
    $('#moves-empty').classList.toggle('hidden', history.length > 0);
    for (let i = 0; i < history.length; i++) {
      let li = ol.lastElementChild;
      if (!li || i % 2 === 0) {
        li = document.createElement('li');
        const no = document.createElement('span');
        no.className = 'no';
        no.textContent = ((i / 2) | 0) + 1 + '.';
        li.appendChild(no);
        ol.appendChild(li);
      }
      const btn = document.createElement('button');
      btn.className = 'mv ' + (i % 2 === 0 ? 'mv-red' : 'mv-black');
      btn.textContent = history[i].notation;
      btn.title = '点击回顾这步之后的局面';
      if (browsing === i) btn.classList.add('active');
      btn.addEventListener('click', () => browse(i));
      li.appendChild(btn);
    }
  }

  /* ============================================================
   * 复盘浏览
   * ============================================================ */
  function browse(k) {
    if (aiThinking) return;
    browsing = k;
    selected = null;
    renderPieces(snapshots[k + 1]);
    renderMarks();
    renderMoveList();
    updateStatus();
    $('#browse-banner').classList.remove('hidden');
    $('#browse-text').textContent =
      '正在回顾第 ' + (k + 1) + ' 手之后的局面，点一下棋盘回到当前';
  }

  function exitBrowse() {
    if (browsing === null) return;
    browsing = null;
    renderPieces(board);
    renderMarks();
    renderMoveList();
    updateStatus();
    $('#browse-banner').classList.add('hidden');
  }

  /* ============================================================
   * 走子流程
   * ============================================================ */
  function select(i) {
    deselect();
    const moves = legalMoves(board, turn).filter((m) => m.from === i);
    selected = { from: i, moves };
    const el = piecesLayer.querySelector('[data-cell="' + i + '"]');
    if (el) el.classList.add('selected');
    renderMarks();
  }

  function deselect() {
    if (selected) {
      const el = piecesLayer.querySelector('[data-cell="' + selected.from + '"]');
      if (el) el.classList.remove('selected');
    }
    selected = null;
    renderMarks();
  }

  function applyMove(m) {
    const notation = moveToChinese(board, m.from, m.to);
    const cap = board[m.to];

    history.push({
      snap: board.slice(),
      turn,
      lastMove,
      capRed: captured.red.slice(),
      capBlack: captured.black.slice(),
      notation,
    });
    snapshots.push(null);

    makeMove(board, m);
    snapshots[snapshots.length - 1] = board.slice();

    if (cap) captured[sideOf(cap) === BLACK ? 'red' : 'black'].push(cap);
    lastMove = m;
    selected = null;

    animateMove(m, cap);
    renderChips();
    renderMoveList();

    if (cap) sndCapture(); else sndMove();

    turn = other(turn);
    const key = positionKey(board, turn);
    posHistory.push(key);
    const chk = isInCheck(board, turn);
    const over = legalMoves(board, turn).length === 0;

    renderMarks();
    updateStatus();

    if (over) {
      endGame(other(turn), chk ? '将死' : '困毙');
    } else if (countKey(posHistory, key) >= 3) {
      // 同一局面（含走棋方）出现 3 次：长将判负，否则和棋
      if (chk) endGame(turn, '长将');
      else endGame(null, '重复局面');
    } else {
      if (chk) sndCheck();
      if (mode === 'ai' && turn === BLACK) scheduleAI();
    }
  }

  function endGame(winner, reason) {
    gameOver = { winner, reason };
    cancelAI();

    if (!winner) {
      $('#result-emoji').textContent = '🤝';
      $('#result-title').textContent = '和棋';
      $('#result-sub').textContent = reason === '重复局面'
        ? '同一局面重复三次，判和'
        : '双方议和';
      sndMove();
      $('#gameover-modal').classList.remove('hidden');
      renderMarks();
      updateStatus();
      return;
    }

    const sideName = winner === RED ? '紅方' : '黑方';
    const loserName = winner === RED ? '黑方' : '紅方';
    $('#result-emoji').textContent = '🏆';
    $('#result-title').textContent = sideName + '获胜！';
    let sub;
    if (reason === '将死') sub = loserName + '的老将被将死';
    else if (reason === '困毙') sub = loserName + '无子可动（困毙）';
    else if (reason === '长将') sub = loserName + '长将不变，判负';
    else sub = loserName + '认输';

    if (mode === 'ai') {
      if (winner === RED) {
        sub += '，恭喜你赢了电脑！';
        $('#result-emoji').textContent = '🎉';
        sndWin();
      } else {
        sub += '，电脑获胜，再接再厉！';
        $('#result-emoji').textContent = '🤖';
        sndLose();
      }
    } else {
      sndWin();
    }
    $('#result-sub').textContent = sub;
    $('#gameover-modal').classList.remove('hidden');
    renderMarks();
    updateStatus();
  }

  function ensureAIWorker() {
    if (aiWorker) return aiWorker;
    if (typeof Worker === 'undefined') return null;
    try {
      aiWorker = new Worker('ai-worker.js');
      return aiWorker;
    } catch (err) {
      console.warn('AI Worker 不可用，回退到主线程:', err);
      aiWorker = null;
      return null;
    }
  }

  function cancelAI() {
    aiJobId++;
    aiThinking = false;
  }

  function finishAIMove(jobId, m) {
    if (jobId !== aiJobId) return; // 已悔棋 / 重开，丢弃过期结果
    aiThinking = false;
    if (m && !gameOver && turn === BLACK && browsing === null) applyMove(m);
    else updateStatus();
  }

  function scheduleAI() {
    const jobId = ++aiJobId;
    aiThinking = true;
    updateStatus();

    const worker = ensureAIWorker();
    if (worker) {
      const onMsg = (e) => {
        if (!e.data || e.data.id !== jobId) return;
        worker.removeEventListener('message', onMsg);
        if (!e.data.ok) {
          console.error('AI Worker 出错:', e.data.error);
          finishAIMove(jobId, null);
          return;
        }
        finishAIMove(jobId, e.data.move);
      };
      worker.addEventListener('message', onMsg);
      worker.postMessage({
        id: jobId,
        board: board.slice(),
        side: BLACK,
        level: level,
      });
      return;
    }

    // 回退：主线程计算（加一点延迟让「思考中」状态能画出来）
    setTimeout(() => {
      if (jobId !== aiJobId) return;
      let m = null;
      try {
        m = XQAI.findBestMove(board, BLACK, level);
      } catch (err) {
        console.error('AI 出错:', err);
      }
      finishAIMove(jobId, m);
    }, 320);
  }

  /* ============================================================
   * 悔棋 / 提示 / 重新開始
   * ============================================================ */
  function restore(entry) {
    board = entry.snap.slice();
    turn = entry.turn;
    lastMove = entry.lastMove;
    captured.red = entry.capRed.slice();
    captured.black = entry.capBlack.slice();
  }

  function undo() {
    if (aiThinking || history.length === 0) return;
    cancelAI(); // 作废进行中的「提示」Worker 回包
    exitBrowse();
    restore(history.pop());
    // 人机模式：一直退到玩家（红方）走棋之前
    if (mode === 'ai' && turn !== RED && history.length > 0) restore(history.pop());
    snapshots.length = history.length + 1;
    posHistory.length = history.length + 1;
    gameOver = null;
    selected = null;
    $('#gameover-modal').classList.add('hidden');
    renderAll();
  }

  function showHintMarks(m) {
    if (!m) return;
    clearTimeout(hintTimer);
    dotsLayer.querySelectorAll('.hint-mark').forEach((e) => e.remove());
    for (const i of [m.from, m.to]) {
      const el = document.createElement('div');
      el.className = 'hint-mark';
      placeAt(el, i);
      dotsLayer.appendChild(el);
    }
    hintTimer = setTimeout(() => {
      dotsLayer.querySelectorAll('.hint-mark').forEach((e) => e.remove());
    }, 2600);
  }

  function hint() {
    if (gameOver || aiThinking || browsing !== null) return;
    if (mode === 'ai' && turn !== RED) return;
    const side = turn;
    const worker = ensureAIWorker();
    if (worker) {
      const jobId = ++aiJobId;
      const onMsg = (e) => {
        if (!e.data || e.data.id !== jobId) return;
        worker.removeEventListener('message', onMsg);
        if (jobId !== aiJobId) return;
        if (e.data.ok && !gameOver && browsing === null) showHintMarks(e.data.move);
      };
      worker.addEventListener('message', onMsg);
      worker.postMessage({
        id: jobId,
        board: board.slice(),
        side: side,
        level: 'normal',
      });
      return;
    }
    showHintMarks(XQAI.findBestMove(board, side, 'normal'));
  }

  function newGame() {
    cancelAI();
    board = initialBoard();
    turn = RED;
    history = [];
    snapshots = [board.slice()];
    posHistory = [positionKey(board, turn)];
    captured = { red: [], black: [] };
    gameOver = null;
    selected = null;
    lastMove = null;
    browsing = null;
    clearTimeout(hintTimer);
    $('#gameover-modal').classList.add('hidden');
    $('#browse-banner').classList.add('hidden');
    renderAll();
  }

  function renderAll() {
    renderPieces(board);
    renderMarks();
    renderChips();
    renderMoveList();
    updateStatus();
  }

  /* ============================================================
   * 点击棋盘
   * ============================================================ */
  wrap.addEventListener('click', (e) => {
    ensureAudio();
    if (browsing !== null) { exitBrowse(); return; }
    if (gameOver || aiThinking) return;
    if (mode === 'ai' && turn !== RED) return;

    const rect = wrap.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width * W;
    const py = (e.clientY - rect.top) / rect.height * H;
    const c = Math.round((px - PAD) / CELL);
    const r = Math.round((py - PAD) / CELL);
    if (!inBoard(r, c)) return;
    if (Math.abs(px - (PAD + c * CELL)) > CELL * 0.48 ||
        Math.abs(py - (PAD + r * CELL)) > CELL * 0.48) return;

    const i = idx(r, c);
    if (selected) {
      if (selected.from === i) { deselect(); return; }
      const m = selected.moves.find((mm) => mm.to === i);
      if (m) { applyMove(m); return; }
    }
    const p = board[i];
    if (p && sideOf(p) === turn) select(i);
    else deselect();
  });

  /* ============================================================
   * 模式 / 难度 / 声音
   * ============================================================ */
  function updateLabels() {
    $('#red-label').textContent = mode === 'ai' ? '你（紅方）' : '紅方';
    $('#black-label').textContent = mode === 'ai' ? '电脑（黑方）' : '黑方';
  }

  function setMode(m) {
    if (m === mode) return;
    if (history.length > 0 &&
        !confirm('切换模式将重新开始当前对局，确定吗？')) return;
    mode = m;
    localStorage.setItem('xq-mode', m);
    document.querySelectorAll('.seg-btn').forEach((b) =>
      b.classList.toggle('active', b.dataset.mode === m));
    $('#level-box').classList.toggle('hidden', m !== 'ai');
    updateLabels();
    newGame();
  }

  let actx = null;
  function ensureAudio() {
    if (!actx) {
      try { actx = new (window.AudioContext || window.webkitAudioContext)(); }
      catch (e) { actx = null; }
    }
    if (actx && actx.state === 'suspended') actx.resume();
  }
  function tone(freq, dur, type, vol, delay) {
    if (muted || !actx) return;
    const t = actx.currentTime + (delay || 0);
    const o = actx.createOscillator();
    const g = actx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.12, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(actx.destination);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  const sndMove = () => { tone(540, 0.07, 'triangle', 0.09); tone(270, 0.05, 'sine', 0.06); };
  const sndCapture = () => { tone(170, 0.13, 'square', 0.07); tone(95, 0.16, 'sine', 0.12, 0.02); };
  const sndCheck = () => { tone(880, 0.12, 'sine', 0.11); tone(660, 0.12, 'sine', 0.11, 0.14); };
  const sndWin = () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.16, 'triangle', 0.09, i * 0.13));
  const sndLose = () => [392, 330, 262, 196].forEach((f, i) => tone(f, 0.16, 'sine', 0.09, i * 0.13));

  function refreshSoundBtn() { $('#btn-sound').textContent = muted ? '🔇' : '🔊'; }

  /* ============================================================
   * 教程示意图（SVG 生成）
   * ============================================================ */
  const DIAGRAMS = {
    R: { // 车
      cols: 7, rows: 5, piece: { r: 2, c: 3, char: '車', side: 'red' },
      arrows: [
        { from: [2, 3], to: [2, 0] }, { from: [2, 3], to: [2, 6] },
        { from: [2, 3], to: [0, 3] }, { from: [2, 3], to: [4, 3] },
      ],
    },
    N: { // 马
      cols: 7, rows: 5, piece: { r: 2, c: 3, char: '馬', side: 'red' },
      dots: [
        { r: 0, c: 2 }, { r: 0, c: 4 }, { r: 4, c: 2 }, { r: 4, c: 4 },
        { r: 1, c: 1 }, { r: 1, c: 5 }, { r: 3, c: 1 }, { r: 3, c: 5 },
      ],
    },
    B: { // 象
      cols: 7, rows: 5, piece: { r: 2, c: 3, char: '相', side: 'red' },
      dots: [
        { r: 0, c: 1 }, { r: 0, c: 5 }, { r: 4, c: 1 }, { r: 4, c: 5 },
        { r: 1, c: 2, kind: 'eye' }, { r: 1, c: 4, kind: 'eye' },
        { r: 3, c: 2, kind: 'eye' }, { r: 3, c: 4, kind: 'eye' },
      ],
    },
    A: { // 仕
      cols: 5, rows: 5, piece: { r: 2, c: 2, char: '仕', side: 'red' },
      palace: [2, 2],
      dots: [{ r: 1, c: 1 }, { r: 1, c: 3 }, { r: 3, c: 1 }, { r: 3, c: 3 }],
    },
    K: { // 帅
      cols: 5, rows: 5, piece: { r: 2, c: 2, char: '帥', side: 'red' },
      palace: [2, 2],
      dots: [{ r: 1, c: 2 }, { r: 3, c: 2 }, { r: 2, c: 1 }, { r: 2, c: 3 }],
    },
    C: { // 炮
      cols: 7, rows: 7, piece: { r: 3, c: 3, char: '炮', side: 'red' },
      arrows: [
        { from: [3, 3], to: [3, 0] }, { from: [3, 3], to: [3, 6] }, { from: [3, 3], to: [6, 3] },
      ],
      dots: [
        { r: 2, c: 3 }, { r: 4, c: 3 }, { r: 3, c: 2 }, { r: 3, c: 4 },
        { r: 0, c: 3, kind: 'capture' },
      ],
      minis: [
        { r: 1, c: 3, char: '馬', side: 'black' },  // 炮架
        { r: 0, c: 3, char: '卒', side: 'black' },  // 隔子被吃
      ],
    },
    P: { // 兵
      cols: 7, rows: 5, river: 1.5,
      piece: { r: 1, c: 3, char: '兵', side: 'red' },
      arrows: [
        { from: [1, 3], to: [0, 3] }, { from: [1, 3], to: [1, 2] }, { from: [1, 3], to: [1, 4] },
        { from: [3, 3], to: [2, 3] },
      ],
      minis: [{ r: 3, c: 3, char: '兵', side: 'red', faded: true }],
    },
  };

  function bigPiece(x, y, ch, side, faded) {
    const color = side === 'red' ? '#c23a2b' : '#22303e';
    const op = faded ? ' opacity="0.35"' : '';
    return '<g' + op + '>' +
      '<circle cx="' + x + '" cy="' + y + '" r="11" fill="#f7e8c6" stroke="#7a4a1f" stroke-width="1.6"/>' +
      '<circle cx="' + x + '" cy="' + y + '" r="8.4" fill="none" stroke="' + color + '" stroke-width="0.9" opacity="0.55"/>' +
      '<text x="' + x + '" y="' + (y + 4.5) + '" font-size="12.5" font-weight="bold" fill="' + color +
      '" text-anchor="middle" font-family="KaiTi,STKaiti,SimSun,serif">' + ch + '</text></g>';
  }

  function miniPiece(x, y, ch, side, faded) {
    const color = side === 'red' ? '#c23a2b' : '#22303e';
    const op = faded ? ' opacity="0.4"' : '';
    return '<g' + op + '>' +
      '<circle cx="' + x + '" cy="' + y + '" r="8.5" fill="#f3e2bb" stroke="#7a4a1f" stroke-width="1.2"/>' +
      '<text x="' + x + '" y="' + (y + 3.5) + '" font-size="9.5" font-weight="bold" fill="' + color +
      '" text-anchor="middle" font-family="KaiTi,STKaiti,SimSun,serif">' + ch + '</text></g>';
  }

  function svgDiagram(cfg) {
    const cell = 26, pad = 13;
    const w = cfg.cols * cell + pad * 2;
    const h = cfg.rows * cell + pad * 2;
    const X = (c) => pad + c * cell;
    const Y = (r) => pad + r * cell;
    let s = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h +
      '" viewBox="0 0 ' + w + ' ' + h + '">';
    s += '<rect width="' + w + '" height="' + h + '" rx="7" fill="#ecd6a8"/>';

    // 河界带
    if (cfg.river != null) {
      const ry = Y(cfg.river);
      s += '<rect x="' + (pad - 6) + '" y="' + (ry - cell / 2) + '" width="' + (w - pad * 2 + 12) +
        '" height="' + cell + '" fill="rgba(96,148,196,0.4)"/>';
      s += '<text x="' + (w / 2) + '" y="' + (ry + 3.5) + '" font-size="9" fill="rgba(30,60,100,0.85)" ' +
        'text-anchor="middle" font-family="serif">河界</text>';
    }

    // 网格
    s += '<g stroke="#8a5a2b" stroke-width="1" opacity="0.7">';
    for (let r = 0; r < cfg.rows; r++)
      s += '<line x1="' + X(0) + '" y1="' + Y(r) + '" x2="' + X(cfg.cols - 1) + '" y2="' + Y(r) + '"/>';
    for (let c = 0; c < cfg.cols; c++)
      s += '<line x1="' + X(c) + '" y1="' + Y(0) + '" x2="' + X(c) + '" y2="' + Y(cfg.rows - 1) + '"/>';
    s += '</g>';

    // 九宫斜线
    if (cfg.palace) {
      const pr = cfg.palace[0], pc = cfg.palace[1];
      s += '<g stroke="#8a5a2b" stroke-width="1" opacity="0.85">';
      s += '<line x1="' + X(pc - 1) + '" y1="' + Y(pr - 1) + '" x2="' + X(pc + 1) + '" y2="' + Y(pr + 1) + '"/>';
      s += '<line x1="' + X(pc + 1) + '" y1="' + Y(pr - 1) + '" x2="' + X(pc - 1) + '" y2="' + Y(pr + 1) + '"/>';
      s += '</g>';
    }

    // 箭头
    for (const a of (cfg.arrows || [])) {
      const x1 = X(a.from[1]), y1 = Y(a.from[0]);
      const x2 = X(a.to[1]), y2 = Y(a.to[0]);
      const ang = Math.atan2(y2 - y1, x2 - x1);
      const hx = x2 - Math.cos(ang) * 8, hy = y2 - Math.sin(ang) * 8;
      s += '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + hx + '" y2="' + hy +
        '" stroke="#1f8a4c" stroke-width="2.2"/>';
      s += '<polygon points="' + x2 + ',' + y2 + ' ' +
        (x2 - Math.cos(ang - 0.45) * 8.5) + ',' + (y2 - Math.sin(ang - 0.45) * 8.5) + ' ' +
        (x2 - Math.cos(ang + 0.45) * 8.5) + ',' + (y2 - Math.sin(ang + 0.45) * 8.5) +
        '" fill="#1f8a4c"/>';
    }

    // 落点
    for (const d of (cfg.dots || [])) {
      const x = X(d.c), y = Y(d.r);
      if (d.kind === 'eye') {
        s += '<circle cx="' + x + '" cy="' + y + '" r="3" fill="#8a5a2b" opacity="0.55"/>';
      } else if (d.kind === 'capture') {
        s += '<circle cx="' + x + '" cy="' + y + '" r="10" fill="none" stroke="#d43a2f" stroke-width="2.4"/>';
      } else {
        s += '<circle cx="' + x + '" cy="' + y + '" r="4.6" fill="#2ecc71" opacity="0.92"/>';
      }
    }

    // 小棋子（炮架 / 被吃目标 / 未过河兵）
    for (const m of (cfg.minis || [])) {
      s += miniPiece(X(m.c), Y(m.r), m.char, m.side, m.faded);
    }

    // 主棋子
    if (cfg.piece) {
      s += bigPiece(X(cfg.piece.c), Y(cfg.piece.r), cfg.piece.char, cfg.piece.side, cfg.piece.faded);
    }

    return s + '</svg>';
  }

  function insertDiagrams() {
    document.querySelectorAll('[data-diagram]').forEach((el) => {
      const cfg = DIAGRAMS[el.dataset.diagram];
      if (cfg) el.innerHTML = svgDiagram(cfg);
    });
  }

  /* ============================================================
   * 自适应尺寸
   * ============================================================ */
  function layout() {
    const w = wrap.clientWidth || W;
    wrap.style.setProperty('--piece-size', (w * 52 / W) + 'px');
    wrap.style.setProperty('--piece-font', (w * 33 / W) + 'px');
    wrap.style.setProperty('--dot-size', (w * 15 / W) + 'px');
    wrap.style.setProperty('--ring-size', (w * 56 / W) + 'px');
    wrap.style.setProperty('--mark-size', (w * 58 / W) + 'px');
  }
  window.addEventListener('resize', layout);

  /* ============================================================
   * 事件绑定 & 初始化
   * ============================================================ */
  function bindEvents() {
    $('#btn-restart').addEventListener('click', () => newGame());
    $('#btn-again').addEventListener('click', (e) => { e.stopPropagation(); newGame(); });
    $('#btn-undo').addEventListener('click', () => undo());
    $('#btn-hint').addEventListener('click', () => hint());
    $('#btn-back-live').addEventListener('click', () => exitBrowse());

    $('#level-select').addEventListener('change', (e) => {
      level = e.target.value;
      localStorage.setItem('xq-level', level);
    });

    document.querySelectorAll('.seg-btn').forEach((b) =>
      b.addEventListener('click', () => setMode(b.dataset.mode)));

    $('#btn-sound').addEventListener('click', () => {
      muted = !muted;
      localStorage.setItem('xq-muted', muted ? '1' : '0');
      refreshSoundBtn();
      ensureAudio();
    });

    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach((b) =>
          b.classList.toggle('active', b === btn));
        $('#tab-tutorial').classList.toggle('hidden', btn.dataset.tab !== 'tutorial');
        $('#tab-moves').classList.toggle('hidden', btn.dataset.tab !== 'moves');
      });
    });
  }

  function init() {
    mode = localStorage.getItem('xq-mode') === 'ai' ? 'ai' : 'pvp';
    level = ['easy', 'normal', 'hard'].includes(localStorage.getItem('xq-level'))
      ? localStorage.getItem('xq-level') : 'normal';
    muted = localStorage.getItem('xq-muted') === '1';

    $('#level-select').value = level;
    document.querySelectorAll('.seg-btn').forEach((b) =>
      b.classList.toggle('active', b.dataset.mode === mode));
    $('#level-box').classList.toggle('hidden', mode !== 'ai');
    refreshSoundBtn();
    updateLabels();

    setupCanvas();
    layout();
    insertDiagrams();
    bindEvents();
    newGame();
  }

  init();
})();