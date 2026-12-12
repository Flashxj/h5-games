/* ============================================================
 * 中国象棋 · 规则引擎 / AI 冒烟测试
 * 运行：node smoke-test.js
 * ============================================================ */
'use strict';

const XQ = require('./engine.js');
const XQAI = require('./ai.js');

let pass = 0;
let fail = 0;

function ok(cond, msg) {
  if (cond) { pass++; console.log('  \x1b[32m✓\x1b[0m ' + msg); }
  else { fail++; console.error('  \x1b[31m✗ ' + msg + '\x1b[0m'); }
}
function eq(actual, expected, msg) {
  ok(actual === expected, msg + '（期望 ' + expected + '，实际 ' + actual + '）');
}

function emptyBoard() { return new Array(XQ.ROWS * XQ.COLS).fill(null); }
function setup(pieces) {
  const b = emptyBoard();
  for (const [r, c, p] of pieces) b[XQ.idx(r, c)] = p;
  return b;
}
function hasMove(moves, fr, fc, tr, tc) {
  return moves.some((m) => m.from === XQ.idx(fr, fc) && m.to === XQ.idx(tr, tc));
}
function movesOf(b, side, fr, fc) {
  return XQ.legalMoves(b, side).filter((m) => m.from === XQ.idx(fr, fc));
}

/* ---------------- 1. 初始局面 ---------------- */
console.log('\n[1] 初始局面');
{
  const b = XQ.initialBoard();
  let count = 0;
  for (const p of b) if (p) count++;
  eq(count, 32, '共 32 个棋子');
  eq(b[XQ.idx(0, 4)], 'k', '黑将在 (0,4)');
  eq(b[XQ.idx(9, 4)], 'K', '红帅在 (9,4)');
  eq(b[XQ.idx(7, 1)], 'C', '红炮在 (7,1)');
  eq(b[XQ.idx(2, 7)], 'c', '黑炮在 (2,7)');
  eq(b[XQ.idx(6, 0)], 'P', '红兵在 (6,0)');
  eq(b[XQ.idx(3, 8)], 'p', '黑卒在 (3,8)');

  const redMoves = XQ.legalMoves(b, XQ.RED);
  eq(redMoves.length, 44, '红方初始合法走法共 44 种（经典结论）');
  ok(XQ.legalMoves(b, XQ.BLACK).length === 44, '黑方初始合法走法也是 44 种');
  ok(!XQ.isInCheck(b, XQ.RED) && !XQ.isInCheck(b, XQ.BLACK), '初始局面无人被将军');
}

/* ---------------- 2. 基础走法数量 ---------------- */
console.log('\n[2] 子力走法');
{
  const b = XQ.initialBoard();
  eq(movesOf(b, XQ.RED, 9, 0).length, 2, '角落的红车只能走 2 步（向上两步）');
  eq(movesOf(b, XQ.RED, 7, 1).length, 12, '红炮初始 12 步（含翻山吃马）');
  eq(movesOf(b, XQ.RED, 9, 1).length, 2, '初始马各 2 步（另一侧被象蹩腿）');
  eq(movesOf(b, XQ.RED, 9, 4).length, 1, '初始帅只能上一步');
  eq(movesOf(b, XQ.RED, 9, 3).length, 1, '初始仕只能斜上一步');
  eq(movesOf(b, XQ.RED, 6, 4).length, 1, '未过河的红兵只能前进');
}

/* ---------------- 3. 蹩马腿 ---------------- */
console.log('\n[3] 蹩马腿');
{
  const b = setup([[9, 3, 'K'], [0, 4, 'k'], [5, 4, 'N'], [4, 4, 'p']]);
  const ms = movesOf(b, XQ.RED, 5, 4);
  ok(!hasMove(ms, 5, 4, 3, 3), '腿 (4,4) 被堵 → 不能跳到 (3,3)');
  ok(!hasMove(ms, 5, 4, 3, 5), '腿 (4,4) 被堵 → 不能跳到 (3,5)');
  ok(hasMove(ms, 5, 4, 7, 3), '腿空 → 可以跳到 (7,3)');
  ok(hasMove(ms, 5, 4, 4, 2), '腿空 → 可以跳到 (4,2)');
  eq(ms.length, 6, '马共 6 个合法目标（8 - 2 个被蹩）');
}

/* ---------------- 4. 塞象眼 / 象不过河 ---------------- */
console.log('\n[4] 象');
{
  const b = setup([[9, 3, 'K'], [0, 4, 'k'], [5, 4, 'B'], [6, 3, 'p']]);
  const ms = movesOf(b, XQ.RED, 5, 4);
  ok(!hasMove(ms, 5, 4, 7, 2), '象眼 (6,3) 被堵 → 不能飞 (7,2)');
  ok(hasMove(ms, 5, 4, 7, 6), '象眼空 → 可以飞 (7,6)');
  ok(!hasMove(ms, 5, 4, 3, 2), '象不能过河（(3,2) 在对岸）');
  eq(ms.length, 1, '象只有 1 个合法目标');
}

/* ---------------- 5. 炮打隔子 ---------------- */
console.log('\n[5] 炮');
{
  // 有炮架：红炮(5,4)，黑马(3,4)为架，黑卒(2,4)可被打
  const b1 = setup([[9, 3, 'K'], [0, 4, 'k'], [5, 4, 'C'], [3, 4, 'n'], [2, 4, 'p']]);
  const m1 = movesOf(b1, XQ.RED, 5, 4);
  ok(hasMove(m1, 5, 4, 2, 4), '隔一个炮架 → 可以吃到 (2,4) 的卒');
  ok(!hasMove(m1, 5, 4, 3, 4), '炮不能直接吃紧邻的炮架');
  ok(!XQ.isInCheck(b1, XQ.BLACK), '炮架后面的将不被将军');

  // 无炮架：打不到
  const b2 = setup([[9, 3, 'K'], [0, 4, 'k'], [5, 4, 'C'], [2, 4, 'p']]);
  const m2 = movesOf(b2, XQ.RED, 5, 4);
  ok(!hasMove(m2, 5, 4, 2, 4), '没有炮架 → 吃不到 (2,4)');
  ok(hasMove(m2, 5, 4, 3, 4), '没有炮架 → 可以走到 (3,4) 空位');
}

/* ---------------- 6. 兵/卒 ---------------- */
console.log('\n[6] 兵卒');
{
  const kings = [[9, 3, 'K'], [0, 5, 'k']];
  // 红兵未过河：只能进
  let b = setup([...kings, [5, 4, 'P']]);
  let ms = movesOf(b, XQ.RED, 5, 4);
  eq(ms.length, 1, '未过河红兵只能前进 1 步');
  ok(hasMove(ms, 5, 4, 4, 4), '前进方向正确');

  // 红兵过河：进 + 横
  b = setup([...kings, [4, 4, 'P']]);
  ms = movesOf(b, XQ.RED, 4, 4);
  eq(ms.length, 3, '过河红兵可进可横（3 步）');
  ok(!hasMove(ms, 4, 4, 5, 4), '兵永远不能后退');

  // 黑卒过河（row>=5）
  b = setup([...kings, [5, 4, 'p']]);
  ms = movesOf(b, XQ.BLACK, 5, 4);
  eq(ms.length, 3, '过河黑卒可进可横（3 步）');

  // 黑卒未过河
  b = setup([...kings, [4, 4, 'p']]);
  ms = movesOf(b, XQ.BLACK, 4, 4);
  eq(ms.length, 1, '未过河黑卒只能前进');
}

/* ---------------- 7. 将帅不照面 ---------------- */
console.log('\n[7] 将帅不照面（飞将规则）');
{
  // 双帅对面，中间无子：红不能走 (8,4)
  let b = setup([[9, 4, 'K'], [0, 4, 'k']]);
  let ms = movesOf(b, XQ.RED, 9, 4);
  ok(!hasMove(ms, 9, 4, 8, 4), '帅不能走到与黑将照面的位置');
  ok(hasMove(ms, 9, 4, 9, 3) && hasMove(ms, 9, 4, 9, 5), '帅可以横走避开照面');
  eq(ms.length, 2, '只有 2 个合法目标');

  // 仕可以垫将解照面
  b = setup([[9, 4, 'K'], [0, 4, 'k'], [9, 3, 'A']]);
  ms = movesOf(b, XQ.RED, 9, 3);
  ok(hasMove(ms, 9, 3, 8, 4), '仕上 (8,4) 垫住中线 → 合法');
  ok(!hasMove(ms, 9, 3, 8, 2), '仕走 (8,2) 露空照面 → 非法');

  // 车挡在中间则安全
  ok(XQ.kingsFacing(setup([[9, 4, 'K'], [0, 4, 'k'], [5, 4, 'R']])) === false,
    '中间有车 → 不照面');
  ok(XQ.kingsFacing(setup([[9, 4, 'K'], [0, 4, 'k']])) === true,
    '中间无子 → 照面');
}

/* ---------------- 8. 将死 ---------------- */
console.log('\n[8] 将死判定');
{
  // 黑将(0,4)：红车(0,0)照将，红车(1,8)封住第二行 → 黑无解
  const b = setup([[0, 4, 'k'], [0, 0, 'R'], [1, 8, 'R'], [9, 8, 'K']]);
  ok(XQ.isInCheck(b, XQ.BLACK), '黑方被将军');
  eq(XQ.legalMoves(b, XQ.BLACK).length, 0, '黑方无合法走法 → 将死');
}

/* ---------------- 9. 困毙 ---------------- */
console.log('\n[9] 困毙判定');
{
  // 黑将(0,3)：未被将军，但所有出路都被红车封死
  const b = setup([[0, 3, 'k'], [1, 0, 'R'], [3, 2, 'R'], [3, 4, 'R'], [9, 8, 'K']]);
  ok(!XQ.isInCheck(b, XQ.BLACK), '黑方目前未被将军');
  eq(XQ.legalMoves(b, XQ.BLACK).length, 0, '黑方无子可动 → 困毙');
}

/* ---------------- 10. 中文记谱 ---------------- */
console.log('\n[10] 中文记谱');
{
  const b = XQ.initialBoard();
  const note = (fr, fc, tr, tc) => XQ.moveToChinese(b, XQ.idx(fr, fc), XQ.idx(tr, tc));
  eq(note(7, 7, 7, 4), '炮二平五', '右炮平中路 = 炮二平五');
  eq(note(7, 1, 7, 4), '炮八平五', '左炮平中路 = 炮八平五');
  eq(note(9, 0, 9, 4), '車九平五', '红车横向 = 車九平五');
  eq(note(9, 1, 7, 0), '馬八進九', '红马跳边 = 馬八進九');
  eq(note(9, 7, 7, 6), '馬二進三', '红马正跳 = 馬二進三');
  eq(note(6, 4, 5, 4), '兵五進一', '红兵向前 = 兵五進一');
  eq(note(7, 7, 4, 7), '炮二進三', '红炮前进三步 = 炮二進三');

  const noteB = (fr, fc, tr, tc, board) =>
    XQ.moveToChinese(board || b, XQ.idx(fr, fc), XQ.idx(tr, tc));
  eq(noteB(0, 0, 0, 5), '車1平6', '黑车横移 = 車1平6');
  eq(noteB(3, 4, 4, 4), '卒5進1', '黑卒前进 = 卒5進1');
  eq(noteB(0, 1, 2, 2), '馬2進3', '黑马正跳 = 馬2進3');
  eq(noteB(2, 1, 2, 4), '砲2平5', '黑炮平中 = 砲2平5');

  // 同列两车 → 前/后
  const b2 = setup([[9, 3, 'K'], [0, 5, 'k'], [5, 4, 'R'], [8, 4, 'R']]);
  eq(XQ.moveToChinese(b2, XQ.idx(5, 4), XQ.idx(5, 0)), '前車平九', '同列前车 = 前車平九');
  eq(XQ.moveToChinese(b2, XQ.idx(8, 4), XQ.idx(8, 0)), '後車平九', '同列后车 = 後車平九');
}

/* ---------------- 11. make/unmake 可逆 ---------------- */
console.log('\n[11] 走子/复原');
{
  const b = XQ.initialBoard();
  const before = b.slice();
  const ms = XQ.legalMoves(b, XQ.RED);
  const m = ms[7];
  const cap = XQ.makeMove(b, m);
  ok(cap === null, '走一步空位，无吃子');
  XQ.unmakeMove(b, m, cap);
  ok(b.every((p, i) => p === before[i]), 'unmake 后棋盘完全恢复');

  // 吃子可逆
  const b2 = setup([[9, 3, 'K'], [0, 5, 'k'], [5, 4, 'R'], [5, 7, 'p']]);
  const before2 = b2.slice();
  const cap2 = XQ.makeMove(b2, { from: XQ.idx(5, 4), to: XQ.idx(5, 7) });
  ok(cap2 === 'p', '车吃到卒');
  XQ.unmakeMove(b2, { from: XQ.idx(5, 4), to: XQ.idx(5, 7) }, cap2);
  ok(b2.every((p, i) => p === before2[i]), '吃子后 unmake 完全恢复');
}

/* ---------------- 12. AI ---------------- */
console.log('\n[12] AI');
{
  const b = XQ.initialBoard();
  const legal = XQ.legalMoves(b, XQ.RED);
  for (const level of ['easy', 'normal', 'hard']) {
    const t0 = Date.now();
    const m = XQAI.findBestMove(b, XQ.RED, level);
    const dt = Date.now() - t0;
    ok(m && legal.some((x) => x.from === m.from && x.to === m.to),
      level + ' 难度返回合法走法（' + dt + 'ms）');
  }

  // AI 应该白吃送吃的马
  const b2 = setup([[0, 4, 'k'], [9, 3, 'K'], [5, 8, 'r'], [5, 4, 'N']]);
  const m2 = XQAI.findBestMove(b2, XQ.BLACK, 'normal');
  ok(m2 && m2.to === XQ.idx(5, 4), '进阶 AI 会吃掉送吃的马');

  // AI 能找到一步杀（黑车照将 + 封宫）
  const b3 = setup([[0, 4, 'k'], [9, 3, 'K'], [1, 8, 'R'], [2, 0, 'R']]);
  const m3 = XQAI.findBestMove(b3, XQ.RED, 'normal');
  // 红车(2,0)平... 检验：任意走法后黑无解即为杀
  let isMate = false;
  if (m3) {
    const bb = b3.slice();
    XQ.makeMove(bb, m3);
    isMate = XQ.legalMoves(bb, XQ.BLACK).length === 0;
  }
  ok(isMate, 'AI 找到一步杀棋');

  // 静态搜索：识别「吃子→回吃」，消除水平线效应
  {
    const b4 = XQ.initialBoard();
    XQ.makeMove(b4, { from: XQ.idx(6, 4), to: XQ.idx(5, 4) }); // 红兵五进一
    XQ.makeMove(b4, { from: XQ.idx(2, 1), to: XQ.idx(2, 4) }); // 黑砲2平5
    XQ.makeMove(b4, { from: XQ.idx(7, 7), to: XQ.idx(0, 7) }); // 红炮隔子吃马
    const staticV = XQAI.evaluate(b4, XQ.BLACK);
    ok(staticV < -300, '静态评估：黑方丢失一个马（' + staticV + '）');
    const ctx = { nodes: 0, cap: 1e9, deadline: Date.now() + 8000, abort: false };
    const qv = XQAI.quiesce(b4, -Infinity, Infinity, XQ.BLACK, XQ.BLACK, ctx, 0);
    ok(qv > -200, '静态搜索看到黑车可回吃炮，评分回升（' + qv + '）');
  }

  // 评估对称：双方各自过河兵，红/黑视角加分一致
  {
    const br = setup([[9, 3, 'K'], [0, 5, 'k'], [3, 4, 'P']]);
    const bb = setup([[9, 3, 'K'], [0, 5, 'k'], [6, 4, 'p']]);
    eq(XQAI.evaluate(br, XQ.RED), XQAI.evaluate(bb, XQ.BLACK),
      '己方过河兵：红视角与黑视角评分对称');
    eq(XQAI.evaluate(bb, XQ.RED), XQAI.evaluate(br, XQ.BLACK),
      '对方过河兵：红视角与黑视角评分对称');
    ok(XQAI.evaluate(bb, XQ.RED) <= -200,
      '红视角正确计入黑方过河卒加分（' + XQAI.evaluate(bb, XQ.RED) + '）');
  }
}

/* ---------------- 13. 重复局面指纹 ---------------- */
console.log('\n[13] 重复局面');
{
  const b = XQ.initialBoard();
  const k0 = XQ.positionKey(b, XQ.RED);
  const k1 = XQ.positionKey(b, XQ.BLACK);
  ok(k0 !== k1, '同一棋盘不同走棋方 → 指纹不同');
  eq(XQ.countKey([k0, k1, k0], k0), 2, 'countKey 统计正确');
  const b2 = b.slice();
  XQ.makeMove(b2, { from: XQ.idx(6, 4), to: XQ.idx(5, 4) });
  ok(XQ.positionKey(b2, XQ.BLACK) !== k0, '走子后指纹变化');
}

/* ---------------- 汇总 ---------------- */
console.log('\n========================================');
console.log('通过: ' + pass + '  失败: ' + fail);
console.log('========================================');
process.exit(fail > 0 ? 1 : 0);