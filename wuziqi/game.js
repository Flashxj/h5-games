/* ==========================================================
   五子棋 · 双人对战
   - 设置黑白双方名称
   - 对局（悔棋 / 重开 / 认输）
   - 统计：按玩家聚合胜负 + 完整对局记录（localStorage 持久化）
   ========================================================== */

// ---------- 常量 ----------
const COLS = 15, ROWS = 15;
const CELL = 44, PAD = 40;
const SIZE = PAD * 2 + CELL * (COLS - 1); // 696
const KEY_PLAYERS = 'gomoku.players.v1';
const KEY_HISTORY = 'gomoku.history.v1';

// ---------- DOM ----------
const $ = (id) => document.getElementById(id);
const views = { setup: $('view-setup'), game: $('view-game'), stats: $('view-stats') };
const canvas = $('board');
const ctx = canvas.getContext('2d');

// ---------- 状态 ----------
let board = [];            // ROWS x COLS：0 空 / 1 黑 / 2 白
let current = 1;           // 当前落子方
let moves = [];            // [{row, col, player}]
let gameOver = false;
let winner = 0;            // 0 未分 / 1 黑 / 2 白 / 3 平局
let winLine = null;        // 获胜连线的格子
let hover = null;          // 悬停点
let hasActiveGame = false; // 是否存在可返回的对局（切到统计/设置后可点「对局」回来）
let config = { blackName: '', whiteName: '', first: 'black' };

// ==========================================================
//  存储
// ==========================================================
function loadPlayers() {
  try { return JSON.parse(localStorage.getItem(KEY_PLAYERS)) || {}; } catch (e) { return {}; }
}
function savePlayers(p) { localStorage.setItem(KEY_PLAYERS, JSON.stringify(p)); }
function loadHistory() {
  try { return JSON.parse(localStorage.getItem(KEY_HISTORY)) || []; } catch (e) { return []; }
}
function saveHistory(h) { localStorage.setItem(KEY_HISTORY, JSON.stringify(h)); }

// ==========================================================
//  视图切换
// ==========================================================
function showView(name) {
  Object.entries(views).forEach(([k, el]) => el.classList.toggle('hidden', k !== name));
  document.querySelectorAll('.nav-btn').forEach(b =>
    b.classList.toggle('active', b.dataset.view === name));
  window.scrollTo(0, 0);
}

// 控制「对局」导航按钮显隐
function updateNav() {
  $('nav-game').classList.toggle('hidden', !hasActiveGame);
}

// ==========================================================
//  对局流程
// ==========================================================
function startGame() {
  config.blackName = $('black-name').value.trim() || '黑方';
  config.whiteName = $('white-name').value.trim() || '白方';
  const firstEl = document.querySelector('input[name="first"]:checked');
  config.first = firstEl ? firstEl.value : 'black';

  savePlayers({ blackName: config.blackName, whiteName: config.whiteName, first: config.first });

  hasActiveGame = true;
  updateNav();
  setPlayerLabels();
  newBoard();
  hideResult();
  showView('game');
}

function setPlayerLabels() {
  $('black-label').textContent = config.blackName;
  $('white-label').textContent = config.whiteName;
  const blackFirst = config.first === 'black';
  $('black-tag').textContent = '执黑' + (blackFirst ? ' · 先手' : '');
  $('white-tag').textContent = '执白' + (!blackFirst ? ' · 先手' : '');
}

function newBoard() {
  board = Array.from({ length: ROWS }, () => Array(COLS).fill(0));
  moves = [];
  gameOver = false;
  winner = 0;
  winLine = null;
  hover = null;
  current = config.first === 'white' ? 2 : 1;
  render();
  updateHUD();
}

function place(row, col) {
  board[row][col] = current;
  moves.push({ row, col, player: current });

  const win = checkWin(row, col, current);
  if (win) {
    winner = current;
    winLine = win;
    gameOver = true;
  } else if (moves.length === ROWS * COLS) {
    winner = 3; // 下满无胜负 → 平局
    gameOver = true;
  } else {
    current = current === 1 ? 2 : 1;
  }

  hover = null;
  render();
  updateHUD();
  if (gameOver) endGame();
}

function resign() {
  if (gameOver) return;
  winner = current === 1 ? 2 : 1; // 对方获胜
  gameOver = true;
  winLine = null;
  hover = null;
  render();
  updateHUD();
  endGame();
}

function undo() {
  if (gameOver || moves.length === 0) return;
  const last = moves.pop();
  board[last.row][last.col] = 0;
  current = last.player;
  render();
  updateHUD();
}

// 终局：记录结果 + 弹出结果
function endGame() {
  const record = {
    id: Date.now(),
    date: new Date().toISOString(),
    blackName: config.blackName,
    whiteName: config.whiteName,
    winner: winner === 1 ? 'black' : winner === 2 ? 'white' : 'draw',
    moves: moves.length
  };
  const h = loadHistory();
  h.push(record);
  saveHistory(h);

  const stoneEl = $('result-stone');
  const titleEl = $('result-title');
  if (winner === 3) {
    stoneEl.className = 'result-stone draw';
    titleEl.textContent = '平局';
  } else {
    stoneEl.className = 'result-stone ' + (winner === 1 ? 'black' : 'white');
    titleEl.textContent = (winner === 1 ? config.blackName : config.whiteName) + ' 获胜！';
  }
  $('result-sub').textContent =
    `共 ${moves.length} 手 · ${config.blackName} vs ${config.whiteName}`;
  $('result-overlay').classList.remove('hidden');
}

function hideResult() { $('result-overlay').classList.add('hidden'); }

// ==========================================================
//  胜负判定（五连及以上）
// ==========================================================
const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];
function checkWin(row, col, player) {
  for (const [dr, dc] of DIRS) {
    const line = [{ row, col }];
    let r = row + dr, c = col + dc;
    while (r >= 0 && r < ROWS && c >= 0 && c < COLS && board[r][c] === player) {
      line.push({ row: r, col: c }); r += dr; c += dc;
    }
    r = row - dr; c = col - dc;
    while (r >= 0 && r < ROWS && c >= 0 && c < COLS && board[r][c] === player) {
      line.push({ row: r, col: c }); r -= dr; c -= dc;
    }
    if (line.length >= 5) return line;
  }
  return null;
}

// ==========================================================
//  HUD
// ==========================================================
function currentName() { return current === 1 ? config.blackName : config.whiteName; }
function updateHUD() {
  $('move-number').textContent = moves.length;
  $('turn-indicator').textContent = gameOver ? '对局结束' : currentName() + ' 的回合';
  $('panel-black').classList.toggle('active', !gameOver && current === 1);
  $('panel-white').classList.toggle('active', !gameOver && current === 2);
  $('undo-btn').disabled = gameOver || moves.length === 0;
}

// ==========================================================
//  渲染（Canvas）
// ==========================================================
function setupCanvas() {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.round(SIZE * dpr);
  if (canvas.width !== w) { canvas.width = w; canvas.height = w; }
}

function render() {
  setupCanvas();
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawBoard();
  drawStones();
  drawHover();
  drawLastMove();
  drawWinLine();
}

function drawBoard() {
  // 木纹底色
  const g = ctx.createLinearGradient(0, 0, SIZE, SIZE);
  g.addColorStop(0, '#ecc98d');
  g.addColorStop(1, '#d7a55c');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, SIZE, SIZE);

  // 细微木纹
  ctx.strokeStyle = 'rgba(120, 72, 20, 0.05)';
  ctx.lineWidth = 1;
  for (let i = 6; i < SIZE; i += 8) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, SIZE); ctx.stroke();
  }

  // 网格线
  ctx.strokeStyle = '#5a3a1a';
  ctx.lineWidth = 1;
  for (let i = 0; i < COLS; i++) {
    const x = PAD + i * CELL;
    ctx.beginPath(); ctx.moveTo(x, PAD); ctx.lineTo(x, PAD + (ROWS - 1) * CELL); ctx.stroke();
  }
  for (let i = 0; i < ROWS; i++) {
    const y = PAD + i * CELL;
    ctx.beginPath(); ctx.moveTo(PAD, y); ctx.lineTo(PAD + (COLS - 1) * CELL, y); ctx.stroke();
  }
  // 外框加粗
  ctx.lineWidth = 2;
  ctx.strokeRect(PAD, PAD, (COLS - 1) * CELL, (ROWS - 1) * CELL);

  // 星位
  ctx.fillStyle = '#5a3a1a';
  for (const [r, c] of [[3, 3], [3, 11], [11, 3], [11, 11], [7, 7]]) {
    ctx.beginPath(); ctx.arc(PAD + c * CELL, PAD + r * CELL, 4, 0, Math.PI * 2); ctx.fill();
  }
}

function drawStone(x, y, player) {
  const rad = CELL * 0.42;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 4;
  ctx.shadowOffsetX = 1;
  ctx.shadowOffsetY = 2;
  const g = ctx.createRadialGradient(x - rad * 0.35, y - rad * 0.35, rad * 0.1, x, y, rad);
  if (player === 1) { g.addColorStop(0, '#5a5a5a'); g.addColorStop(1, '#0a0a0a'); }
  else { g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#c7c7c7'); }
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  if (player === 2) {
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.stroke();
  }
}

function drawStones() {
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const v = board[r][c];
      if (!v) continue;
      drawStone(PAD + c * CELL, PAD + r * CELL, v);
    }
  }
}

function drawHover() {
  if (!hover || gameOver) return;
  ctx.save();
  ctx.globalAlpha = 0.4;
  const rad = CELL * 0.42;
  ctx.beginPath();
  ctx.arc(PAD + hover.col * CELL, PAD + hover.row * CELL, rad, 0, Math.PI * 2);
  ctx.fillStyle = current === 1 ? '#1a1a1a' : '#f2f2f2';
  ctx.fill();
  ctx.restore();
}

function drawLastMove() {
  if (moves.length === 0) return;
  const last = moves[moves.length - 1];
  const x = PAD + last.col * CELL, y = PAD + last.row * CELL;
  ctx.fillStyle = '#ff4d4d';
  const s = 5;
  ctx.fillRect(x - s, y - s, s * 2, s * 2);
}

function drawWinLine() {
  if (!winLine) return;
  ctx.strokeStyle = '#ff4d4d';
  ctx.lineWidth = 3;
  for (const p of winLine) {
    const x = PAD + p.col * CELL, y = PAD + p.row * CELL;
    ctx.beginPath(); ctx.arc(x, y, CELL * 0.42 + 3, 0, Math.PI * 2); ctx.stroke();
  }
}

// ==========================================================
//  交互（点击 / 悬停）
// ==========================================================
function eventToCell(e) {
  const rect = canvas.getBoundingClientRect();
  const x = (e.clientX - rect.left) * (SIZE / rect.width);
  const y = (e.clientY - rect.top) * (SIZE / rect.height);
  const col = Math.round((x - PAD) / CELL);
  const row = Math.round((y - PAD) / CELL);
  if (row < 0 || row >= ROWS || col < 0 || col >= COLS) return null;
  return { row, col };
}

canvas.addEventListener('click', (e) => {
  if (gameOver) return;
  const cell = eventToCell(e);
  if (!cell || board[cell.row][cell.col] !== 0) return;
  place(cell.row, cell.col);
});

canvas.addEventListener('mousemove', (e) => {
  if (gameOver) return;
  const cell = eventToCell(e);
  const h = cell && board[cell.row][cell.col] === 0 ? cell : null;
  if ((h?.row ?? -1) !== (hover?.row ?? -1) || (h?.col ?? -1) !== (hover?.col ?? -1)) {
    hover = h;
    render();
  }
});

canvas.addEventListener('mouseleave', () => { hover = null; render(); });

window.addEventListener('resize', () => {
  setupCanvas();
  if (!views.game.classList.contains('hidden')) render();
});

// ==========================================================
//  设置视图
// ==========================================================
function initSetup() {
  const p = loadPlayers();
  if (p.blackName) $('black-name').value = p.blackName;
  if (p.whiteName) $('white-name').value = p.whiteName;
  if (p.first) {
    const el = document.querySelector(`input[name="first"][value="${p.first}"]`);
    if (el) el.checked = true;
  }
  // 用历史中出现过的名字做快捷选择
  const names = new Set();
  loadHistory().forEach(r => { names.add(r.blackName); names.add(r.whiteName); });
  const dl = $('name-list');
  dl.innerHTML = '';
  [...names].sort((a, b) => a.localeCompare(b, 'zh'))
    .forEach(n => { const o = document.createElement('option'); o.value = n; dl.appendChild(o); });
}

// ==========================================================
//  统计视图
// ==========================================================
function showStats() {
  renderStats();
  showView('stats');
}

function renderStats() {
  const h = loadHistory();
  renderSummary(h);
  renderPlayerStats(h);
  renderHistory(h);
}

function renderSummary(h) {
  const el = $('stats-summary');
  if (h.length === 0) { el.innerHTML = '<p class="empty">暂无对局记录</p>'; return; }
  let b = 0, w = 0, d = 0;
  h.forEach(r => {
    if (r.winner === 'black') b++;
    else if (r.winner === 'white') w++;
    else d++;
  });
  el.innerHTML = `
    <div class="stat-chip"><div class="stat-num">${h.length}</div><div class="stat-label">总对局</div></div>
    <div class="stat-chip black"><div class="stat-num">${b}</div><div class="stat-label">黑方胜</div></div>
    <div class="stat-chip white"><div class="stat-num">${w}</div><div class="stat-label">白方胜</div></div>
    <div class="stat-chip draw"><div class="stat-num">${d}</div><div class="stat-label">平局</div></div>`;
}

function renderPlayerStats(h) {
  const el = $('player-stats');
  const stats = {};
  h.forEach(r => {
    const winnerName = r.winner === 'black' ? r.blackName : r.winner === 'white' ? r.whiteName : null;
    for (const name of [r.blackName, r.whiteName]) {
      if (!name) continue;
      stats[name] = stats[name] || { games: 0, wins: 0, losses: 0, draws: 0 };
      stats[name].games++;
      if (r.winner === 'draw') stats[name].draws++;
      else if (name === winnerName) stats[name].wins++;
      else stats[name].losses++;
    }
  });

  const entries = Object.entries(stats);
  if (entries.length === 0) { el.innerHTML = '<p class="empty">暂无数据</p>'; return; }
  entries.sort((a, b2) => (b2[1].wins - a[1].wins) || (a[1].losses - b2[1].losses));

  let html = `<table class="stats-table">
    <thead><tr><th>玩家</th><th>场次</th><th>胜</th><th>负</th><th>平</th><th>胜率</th></tr></thead><tbody>`;
  for (const [name, s] of entries) {
    const rate = s.games ? Math.round((s.wins / s.games) * 100) : 0;
    html += `<tr>
      <td class="name">${escapeHtml(name)}</td>
      <td>${s.games}</td>
      <td class="win">${s.wins}</td>
      <td class="loss">${s.losses}</td>
      <td>${s.draws}</td>
      <td>${rate}%</td>
    </tr>`;
  }
  el.innerHTML = html + '</tbody></table>';
}

function renderHistory(h) {
  const el = $('history');
  if (h.length === 0) { el.innerHTML = '<p class="empty">暂无对局记录</p>'; return; }
  let html = `<table class="stats-table">
    <thead><tr><th>时间</th><th>黑方</th><th>白方</th><th>胜者</th><th>手数</th></tr></thead><tbody>`;
  for (let i = h.length - 1; i >= 0; i--) {
    const r = h[i];
    const d = new Date(r.date);
    const dateStr = d.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    const winnerTxt = r.winner === 'black'
      ? '黑方 · ' + r.blackName
      : r.winner === 'white'
        ? '白方 · ' + r.whiteName
        : '平局';
    html += `<tr>
      <td>${dateStr}</td>
      <td>${escapeHtml(r.blackName)}</td>
      <td>${escapeHtml(r.whiteName)}</td>
      <td class="winner">${escapeHtml(winnerTxt)}</td>
      <td>${r.moves}</td>
    </tr>`;
  }
  el.innerHTML = html + '</tbody></table>';
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ==========================================================
//  事件绑定 + 初始化
// ==========================================================
$('start-btn').onclick = startGame;
$('undo-btn').onclick = undo;
$('restart-btn').onclick = () => { hideResult(); newBoard(); };
$('resign-btn').onclick = resign;
$('again-btn').onclick = () => { hideResult(); newBoard(); };
$('change-btn').onclick = () => { hideResult(); initSetup(); showView('setup'); };
$('view-stats-btn').onclick = showStats;
$('clear-history').onclick = () => {
  if (confirm('确定要清空所有对局记录吗？此操作不可恢复。')) {
    saveHistory([]);
    renderStats();
  }
};
document.querySelectorAll('.nav-btn').forEach(b => {
  b.onclick = () => {
    const v = b.dataset.view;
    if (v === 'stats') showStats();
    else if (v === 'setup') { initSetup(); showView('setup'); }
    else if (v === 'game') {
      // 直接回到原对局（状态仍在内存中，不重置）
      if (hasActiveGame) { render(); showView('game'); }
    }
  };
});
$('logo').onclick = () => { initSetup(); showView('setup'); };

// 回车直接开始
document.querySelectorAll('#black-name, #white-name').forEach(inp => {
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') startGame(); });
});

setupCanvas();
initSetup();
showView('setup');
