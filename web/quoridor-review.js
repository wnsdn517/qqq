// "돌아보기" of the Quoridor page: how a game went, for the player to look back on. One sentence, the win-chance curve, and the moves
// that cost the most, each on a small board with the move played and the better one. A tap on a move opens that position.
//   QuoridorReview.open(read, go)   read() -> game (asked again while the outlook is still filling in), go(ply): show that position
//   QuoridorReview.text(game)       the record as compact text, for the copy button
//   game = { names: [1P, 2P], colors: [css, css], winner: 0 | 1 | null, first, count, url, done: 0..1 (how much is judged),
//            pos: [state before move 0, ..., after the last], moves: [{ type, pos | r, c, o }], label: [text of each move], code: ['e2', 'e3h'],
//            time: [total thinking time of the first mover, of the second] as text, or undefined,
//            curve: [1P win chance or null per position], swing: [{ before, after } of the mover, or null], best: [move or null], bestLabel: [text], flip }
(function () {
  const T = s => (window.I18n && I18n.t ? I18n.t(s) : s);
  const pct = q => Math.round(100 * q), whose = n => (n === '나' ? '내' : n);
  // moves that lost 8 points or more against the judge's better move (25: a big mistake)
  const mistakes = g => g.swing.map((s, i) => ({ i, by: g.pos[i].turn, ...s, loss: s ? s.before - s.after : 0 })).filter(m => m.loss >= .08 && g.best[m.i] && g.bestLabel[m.i] !== g.label[m.i]);
  const moments = g => mistakes(g).sort((a, b) => b.loss - a.loss).slice(0, 3).sort((a, b) => a.i - b.i);
  // one sentence: who led, how far, and when it turned
  function story(g) {
    const p = g.curve.map(q => (q === null ? .5 : q)), w = g.winner;
    if (w === null) { const q = p[p.length - 1], c = q >= .5 ? 0 : 1, v = pct(c ? 1 - q : q); return v < 58 ? T('아직 팽팽해요') : T(`지금은 ${whose(g.names[c])} 쪽이 ${v}%로 앞서요`); }
    let turn = 0, flips = 0, side = 0, low = 1;
    p.map(q => (w ? 1 - q : q)).forEach((q, i) => { const s = q >= .55 ? 1 : q <= .45 ? -1 : 0; if (s && side && s !== side) { flips++; if (s > 0) turn = i; } else if (s > 0 && !side) turn = i; if (s) side = s; low = Math.min(low, q); });
    const loser = whose(g.names[1 - w]), winner = whose(g.names[w]);
    if (flips >= 4) return T(`앞선 쪽이 ${flips}번 바뀐 접전이었어요`);
    // it rarely turns on one move: from the last time the loser was near the peak to the move where the lead changed
    if (low <= .4) {
      let from = turn; for (let i = 0; i < turn; i++) if ((w ? 1 - p[i] : p[i]) <= low + .08) from = i + 1;
      return T(turn - from < 3 ? `${loser} 쪽이 ${pct(1 - low)}%까지 앞섰지만 ${turn}수에 뒤집혔어요` : `${loser} 쪽이 ${pct(1 - low)}%까지 앞섰지만 ${from}~${turn}수 사이에 뒤집혔어요`);
    }
    return turn > Math.max(5, .12 * g.count) ? T(`팽팽하다가 ${turn}수부터 ${winner} 쪽으로 기울었어요`) : T(`처음부터 ${winner} 쪽이 앞섰어요`);
  }
  // result, story, then five turns a line (walls as e3h 가로 / e3v 세로) and the link that opens the game again
  function text(g) {
    const turns = [], rows = []; for (let i = 0; i < g.code.length; i += 2) turns.push(`${i / 2 + 1}. ${g.code[i]}${g.code[i + 1] ? ' ' + g.code[i + 1] : ''}`);
    for (let i = 0; i < turns.length; i += 5) rows.push(turns.slice(i, i + 5).join('  '));
    return [[T('쿼리도'), `${g.names[g.first]} vs ${g.names[1 - g.first]}`, ...(g.winner === null ? [] : [T(`${g.names[g.winner]} 승리`)]), T(`${g.count}수`)].join(' · '), ...(g.time ? [T('생각 시간') + ' · ' + [0, 1].map(k => `${g.names[k ? 1 - g.first : g.first]} ${T(g.time[k])}`).join(' · ')] : []), ...(g.done === 1 ? [story(g)] : []), '', ...rows, '', g.url].join('\n');
  }

  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, cls, s) => { const e = document.createElement(tag); if (cls) e.className = cls; if (s != null) e.textContent = s; return e; };
  const sv = (tag, at, to) => { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); to?.append(e); return e; };
  // the position before a move, the move played (the mover's colour) and the better one (green)
  function board(g, m) {
    const s = g.pos[m.i], v = sv('svg', { viewBox: '0 0 178 178', class: 'qr-board', 'aria-hidden': 'true' }), X = c => (g.flip ? c : 8 - c) * 20, Y = r => (g.flip ? r : 8 - r) * 20;
    for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) sv('rect', { x: X(c), y: Y(r), width: 17, height: 17, rx: 4, class: 'cell' }, v);
    const wall = (w, cls, fill) => sv('rect', { ...(w.o === 'H' ? { x: Math.min(X(w.c), X(w.c + 1)), y: Math.min(Y(w.r), Y(w.r + 1)) + 16.5, width: 37, height: 4 } : { x: Math.min(X(w.c), X(w.c + 1)) + 16.5, y: Math.min(Y(w.r), Y(w.r + 1)), width: 4, height: 37 }), rx: 2, class: cls, ...(fill ? { style: 'fill:' + fill } : {}) }, v);
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) { if (s.hWall[r][c]) wall({ r, c, o: 'H' }, 'wall'); if (s.vWall[r][c]) wall({ r, c, o: 'V' }, 'wall'); }
    for (const c of [0, 1]) sv('circle', { cx: X(s.pawns[c].c) + 8.5, cy: Y(s.pawns[c].r) + 8.5, r: 6.5, style: 'fill:' + g.colors[c] }, v);
    const show = (mv, color, cls) => {
      if (mv.type === 'wall') return wall(mv, cls, color);
      const a = s.pawns[m.by]; sv('line', { x1: X(a.c) + 8.5, y1: Y(a.r) + 8.5, x2: X(mv.pos.c) + 8.5, y2: Y(mv.pos.r) + 8.5, class: 'step', style: 'stroke:' + color }, v);
      sv('circle', { cx: X(mv.pos.c) + 8.5, cy: Y(mv.pos.r) + 8.5, r: 5.5, class: 'to', style: 'stroke:' + color }, v);
    };
    show(g.best[m.i], 'var(--ok)', 'move'); show(g.moves[m.i], g.colors[m.by], 'move');
    return v;
  }
  function graph(g, M, open) {
    const wrap = el('div', 'qr-graph'), v = sv('svg', { viewBox: '0 0 300 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, wrap), n = g.curve.length - 1, X = i => i * 300 / Math.max(1, n), Y = q => 4 + (1 - q) * 92;
    const pts = g.curve.map((q, i) => (q === null ? null : `${X(i).toFixed(1)},${Y(q).toFixed(1)}`)).filter(Boolean), id = 'qr' + Math.random().toString(36).slice(2, 7);
    [0, 1].forEach(c => {
      const cp = sv('clipPath', { id: id + c }, v); sv('rect', { x: 0, y: c ? 50 : 0, width: 300, height: 50 }, cp);
      if (pts.length < 2) return; const at = { 'clip-path': `url(#${id + c})` };
      sv('polygon', { ...at, points: `${pts[0].split(',')[0]},50 ${pts.join(' ')} ${pts[pts.length - 1].split(',')[0]},50`, style: `fill:${g.colors[c]};opacity:.22` }, v);
      sv('polyline', { ...at, points: pts.join(' '), style: `stroke:${g.colors[c]}`, class: 'ln' }, v);
    });
    sv('line', { x1: 0, x2: 300, y1: 50, y2: 50, class: 'mid' }, v);
    [0, 1].forEach(c => { const l = el('span', 'qr-side ' + (c ? 'b' : 't'), T(`${g.names[c]} 유리`)); l.style.color = g.colors[c]; wrap.append(l); });
    M.forEach((m, k) => { const b = el('button', 'qr-dot', k + 1); b.type = 'button'; b.style.cssText = `left:${X(m.i + 1) / 3}%;top:${Y(g.curve[m.i + 1] ?? .5)}%;background:${g.colors[m.by]}`; b.setAttribute('aria-label', T(`${m.i + 1}수`)); b.onclick = () => open(m); wrap.append(b); });
    return wrap;
  }

  let dlg = null, read = null, go = null, timer = 0;
  const CSS = `
.dlg-review .dlg-card{max-width:500px}
.qr-story{margin:0;font-size:20px;line-height:1.35;font-weight:800;letter-spacing:-.02em;text-wrap:balance}
.qr-sub{margin:4px 0 14px;font-size:13.5px;color:var(--dim)}
.qr-graph{position:relative;height:112px;margin:0 0 6px;border-radius:14px;background:var(--surface-2)}
.qr-graph svg{position:absolute;inset:0;width:100%;height:100%;border-radius:14px}
.qr-graph .ln{fill:none;stroke-width:2;vector-effect:non-scaling-stroke;stroke-linejoin:round}
.qr-graph .mid{stroke:var(--line);stroke-width:1;vector-effect:non-scaling-stroke}
.qr-side{position:absolute;left:11px;font-size:12px;font-weight:700;pointer-events:none}.qr-side.t{top:7px}.qr-side.b{bottom:7px}
.qr-dot{position:absolute;width:24px;height:24px;margin:-12px 0 0 -12px;padding:0;border:2px solid var(--surface);border-radius:50%;color:#fff;font:800 12px/1 var(--font);cursor:pointer}
.qr-dot::after{content:"";position:absolute;inset:-9px}
.qr-list{display:grid;margin:0}
.qr-move{display:grid;grid-template-columns:118px minmax(0,1fr);gap:14px;align-items:center;width:100%;padding:12px 0;border:0;border-top:1px solid var(--line);background:none;color:var(--ink);font:inherit;text-align:left;cursor:pointer}
.qr-list .qr-move:first-child{border-top:0}
.qr-move:hover .qr-go,.qr-move:focus-visible .qr-go{color:var(--ink)}
.qr-board{display:block;width:118px;height:118px}
.qr-board .cell{fill:var(--surface-2)}.qr-board .wall{fill:var(--dim)}
.qr-board .to{fill:none;stroke-width:2.6}.qr-board .step{stroke-width:2.2;stroke-linecap:round;opacity:.75}
.qr-txt{display:grid;gap:3px;min-width:0;font-size:14px}
.qr-head{display:flex;align-items:center;gap:7px;font-size:13px;font-weight:700;color:var(--dim)}
.qr-head i{display:grid;place-items:center;width:20px;height:20px;border-radius:50%;color:#fff;font:800 11px/1 var(--font)}
.qr-go{margin-left:auto;font-weight:700;color:var(--dim)}
.qr-played{font-size:16px;font-weight:800}
.qr-better{font-weight:700;color:var(--ok)}
.qr-drop{font-variant-numeric:tabular-nums;color:var(--dim)}.qr-drop b{color:var(--ink)}
.qr-none{padding:22px 0;text-align:center;color:var(--dim);font-size:14px}
.qr-sum{display:grid;grid-template-columns:minmax(0,1fr) auto auto auto;gap:6px 20px;padding:13px 0 2px;border-top:1px solid var(--line);font-size:14px;font-variant-numeric:tabular-nums}
.qr-sum small{font-size:12.5px;color:var(--dim);text-align:right}.qr-sum b{font-weight:800;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.qr-sum span{text-align:right;font-weight:800}
.qr-sum b::before{content:"";display:inline-block;width:9px;height:9px;margin-right:8px;border-radius:50%;background:var(--c)}`;
  function paint() {
    const g = read(), box = dlg.body, ready = g.done === 1, M = ready ? moments(g) : [], open = m => { dlg.close(); go(m.i); };
    const keep = box.scrollTop; box.textContent = '';
    box.append(el('p', 'qr-story', ready ? story(g) : T(`분석 중 ${pct(g.done)}%`)), el('p', 'qr-sub', [`${g.names[g.first]} vs ${g.names[1 - g.first]}`, ...(g.winner === null ? [] : [T(`${g.names[g.winner]} 승리`)]), T(`${g.count}수`)].join(' · ')), graph(g, M, open));
    const list = el('div', 'qr-list');
    M.forEach((m, k) => {
      const b = el('button', 'qr-move'); b.type = 'button'; b.onclick = () => open(m);
      const t = el('span', 'qr-txt'), h = el('span', 'qr-head'), n = el('i', '', k + 1); n.style.background = g.colors[m.by]; h.append(n, el('span', '', `${T(`${m.i + 1}수`)} · ${g.names[m.by]}`), el('span', 'qr-go', '보기'));
      const d = el('span', 'qr-drop', T('승률') + ' '); d.append(el('b', '', `${pct(m.before)}% → ${pct(m.after)}%`));
      const p = el('span', 'qr-played', T(g.label[m.i])); t.append(h, p, el('span', 'qr-better', T(`더 좋은 수: ${g.bestLabel[m.i]}`)), d); b.append(board(g, m), t); list.append(b);
    });
    if (ready && !M.length) list.append(el('p', 'qr-none', '승부를 가른 큰 실수가 없었어요'));
    box.append(list);
    if (ready) {
      const sum = el('div', 'qr-sum'), all = mistakes(g), last = g.pos[g.pos.length - 1]; sum.append(el('small'), el('small', '', '실수'), el('small', '', '큰 실수'), el('small', '', '쓴 벽'));
      for (const c of [0, 1]) { const mine = all.filter(m => m.by === c), big = mine.filter(m => m.loss >= .25).length, b = el('b', '', g.names[c]); b.style.setProperty('--c', g.colors[c]); sum.append(b, el('span', '', mine.length - big), el('span', '', big), el('span', '', 10 - last.wallsLeft[c])); }
      box.append(sum);
    }
    box.scrollTop = keep; if (!ready) timer = setTimeout(paint, 700);
  }
  window.QuoridorReview = {
    text, story, moments,
    open(r, g) {
      if (!dlg) { const st = document.createElement('style'); st.textContent = CSS; document.head.append(st); dlg = window.Fx.dialog('돌아보기', { cls: 'dlg-review' }); dlg.onclose = () => clearTimeout(timer); }
      read = r; go = g; clearTimeout(timer); paint(); dlg.open();
    },
  };
})();
