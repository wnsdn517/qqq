// "돌아보기" of the Quoridor page: how a game went, for the player to look back on. One sentence, the win-chance curve, the moves
// that cost the most and both sides in numbers. The moments themselves are shown on the real board (openTour in the page).
//   QuoridorReview.open(read, go)   read() -> game (asked again while the outlook is still filling in), go(k): show moment k on the board
//   QuoridorReview.text(game)       the record as compact text, for the copy button
//   game = { names: [1P, 2P], colors: [css, css], winner: 0 | 1 | null, first, count, url, done: 0..1 (how much is judged),
//            pos: [state before move 0, ..., after the last], moves: [{ type, pos | r, c, o }], label: [text of each move], code: ['e2', 'e3h'],
//            time: [total thinking time of the first mover, of the second] as text, or undefined,
//            mine: the player's seat, or null when both are people here (the moments shown are the player's own),
//            curve: [1P win chance or null per position], swing: [{ before, after } of the mover, or null], best: [move or null], bestLabel: [text],
//            good: [numbers of the good moves], flip, rec: the game as a record, bestCode: [move code or null] }
(function () {
  const T = s => (window.I18n && I18n.t ? I18n.t(s) : s);
  const pct = q => Math.round(100 * q), whose = n => (n === '나' ? '내' : n);
  // moves that lost 8 points or more against the judge's better move (25: a big mistake)
  const mistakes = g => g.swing.map((s, i) => ({ i, by: g.pos[i].turn, ...s, loss: s ? s.before - s.after : 0 })).filter(m => m.loss >= .08 && g.best[m.i] && g.bestLabel[m.i] !== g.label[m.i]);
  const moments = g => mistakes(g).filter(m => g.mine == null || m.by === g.mine).sort((a, b) => b.loss - a.loss).slice(0, 3).sort((a, b) => a.i - b.i);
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
    // dots that would lie on each other move apart, in order
    const at = M.map(m => X(m.i + 1) / 3); for (let k = 1; k < at.length; k++) at[k] = Math.max(at[k], at[k - 1] + 9); for (let k = at.length - 1; k >= 0; k--) at[k] = Math.min(at[k], 95 - 9 * (at.length - 1 - k)); if (at.length) { at[0] = Math.max(5, at[0]); for (let k = 1; k < at.length; k++) at[k] = Math.max(at[k], at[k - 1] + 9); }
    M.forEach((m, k) => { const b = el('button', 'qr-dot', k + 1); b.style.setProperty('--k', k); b.type = 'button'; b.style.cssText = `left:${at[k]}%;top:${Y(g.curve[m.i + 1] ?? .5)}%;background:${g.colors[m.by]}`; b.setAttribute('aria-label', T(`${m.i + 1}수`)); b.onclick = () => open(m); wrap.append(b); });
    return wrap;
  }

  let dlg = null, read = null, go = null, timer = 0;
  const CSS = `
.dlg-review .dlg-card{width:min(520px,100%)}
.dlg-review .dlg-body{padding:0 22px 22px}
.qr-story{margin:2px 0 0;font-size:25px;line-height:1.28;font-weight:780;letter-spacing:-.03em;text-wrap:balance}
.qr-sub{margin:8px 0 18px;font-size:14px;color:var(--dim)}
.qr-graph{position:relative;height:132px;margin:0 -22px 8px}
.qr-graph svg{position:absolute;inset:0;width:100%;height:100%}
.qr-graph .ln{fill:none;stroke-width:2.6;vector-effect:non-scaling-stroke;stroke-linejoin:round;stroke-linecap:round}
.qr-graph .mid{stroke:var(--line-strong);stroke-width:1;stroke-dasharray:2 5;vector-effect:non-scaling-stroke;opacity:.7}
.qr-side{position:absolute;left:22px;font-size:12.5px;font-weight:650;pointer-events:none}.qr-side.t{top:4px}.qr-side.b{bottom:4px}
.qr-dot{position:absolute;width:26px;height:26px;margin:-13px 0 0 -13px;padding:0;border:3px solid var(--surface);border-radius:50%;color:var(--on-p,#fff);font:750 12.5px/1 var(--font);cursor:pointer;animation:qrDot .45s cubic-bezier(.16,1,.3,1) calc(.35s + var(--k)*.09s) backwards}
.qr-dot::after{content:"";position:absolute;inset:-9px}
@keyframes qrDot{from{opacity:0;transform:scale(0)}}
.qr-list{display:grid;margin:10px 0 0}
.qr-move{display:grid;grid-template-columns:76px minmax(0,1fr) auto;gap:14px;align-items:center;width:100%;padding:9px 0;border:0;border-top:1px solid var(--line);background:none;color:var(--ink);font:inherit;text-align:left;cursor:pointer}
.qr-pic{position:relative;display:block}.qr-pic .rb-board{border-radius:14px}.qr-pic .rb-pawn{opacity:1}.qr-pic i{position:absolute;left:-5px;top:-5px;display:grid;place-items:center;width:24px;height:24px;border:3px solid var(--surface);border-radius:50%;color:var(--on-p,#fff);font:750 12px/1 var(--font)}
.qr-move b{display:block;font-size:16px;font-weight:720}
.qr-move small{display:block;margin-top:2px;font-size:14px;color:var(--dim)}
.qr-drop{font-size:19px;font-weight:720;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.qr-none{margin:0;padding:18px 0;border-top:1px solid var(--line);color:var(--dim);font-size:14.5px}
.qr-sum{display:grid;gap:0;margin-top:4px;border-top:1px solid var(--line);padding-top:12px;font-size:14.5px}
.qr-sum>div{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center;gap:12px;min-height:32px}
.qr-sum .h{font-weight:700;font-size:15px}.qr-sum .h span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.qr-sum span:first-child{text-align:left}.qr-sum span:last-child{text-align:right}.qr-sum div:not(.h) span{font-weight:720;font-size:16px;font-variant-numeric:tabular-nums}
.qr-sum small{font-size:13px;color:var(--dim)}
.qr-go{position:sticky;bottom:0;width:100%;margin-top:16px;box-shadow:0 0 0 1px var(--surface),0 -14px 26px 14px var(--surface),0 24px 0 22px var(--surface)}
@media (max-width:560px){.dlg-review .dlg-body{padding:0 18px 18px}.qr-graph{margin:0 -18px 8px;height:118px}.qr-side{left:18px}.qr-story{font-size:23px}}
@media (prefers-reduced-motion:reduce){.qr-dot{animation:none}}`;
  let sig = '';
  function paint() {
    clearTimeout(timer);
    const g = read(), box = dlg.body, ready = g.done === 1, M = ready ? moments(g) : [], open = k => { dlg.close(); go(k); }, now = ready + '|' + pct(g.done) + '|' + M.length;
    if (now !== sig) {
      sig = now; const keep = box.scrollTop; box.textContent = '';
      box.append(el('p', 'qr-story', ready ? story(g) : T(`분석 중 ${pct(g.done)}%`)), el('p', 'qr-sub', [`${g.names[g.first]} vs ${g.names[1 - g.first]}`, ...(g.winner === null ? [] : [T(`${g.names[g.winner]} 승리`)]), T(`${g.count}수`)].join(' · ')), graph(g, M, m => open(M.indexOf(m))));
      const list = el('div', 'qr-list');
      M.forEach((m, k) => {
        const b = el('button', 'qr-move'), t = el('span'), n = el('i', '', k + 1), pic = el('span', 'qr-pic'); b.type = 'button'; b.onclick = () => open(k); n.style.background = g.colors[m.by];
        pic.innerHTML = QRecords.moment(g.rec, m.i, g.rec.moves[m.i], g.bestCode[m.i]); pic.append(n); t.append(el('b', '', `${T(`${m.i + 1}수`)} · ${g.names[m.by]}`), el('small', '', T(`${g.label[m.i]} 대신 ${g.bestLabel[m.i]}`)));
        b.append(pic, t, el('span', 'qr-drop', `−${pct(m.loss)}%`)); list.append(b);
      });
      if (ready && !M.length) list.append(el('p', 'qr-none', '승부를 가른 큰 실수가 없었어요'));
      box.append(list);
      if (ready) {
        const sum = el('div', 'qr-sum'), all = mistakes(g), last = g.pos[g.pos.length - 1], L = g.flip ? [1, 0] : [0, 1], big = c => all.filter(m => m.by === c && m.loss >= .25).length;
        const row = (name, f, cls) => { const r = el('div', cls), v = L.map(c => el('span', '', f(c))); if (cls) v.forEach((x, i) => { x.style.color = g.colors[L[i]]; }); r.append(v[0], el('small', '', name), v[1]); sum.append(r); };
        row('', c => g.names[c], 'h'); row('실수', c => all.filter(m => m.by === c).length - big(c)); row('큰 실수', big); row('좋은 수', c => g.good.filter(i => g.pos[i].turn === c).length); row('쓴 벽', c => 10 - last.wallsLeft[c]);
        if (g.time) row('생각 시간', c => T(g.time[c === g.first ? 0 : 1]));
        box.append(sum);
        if (M.length) { const b = el('button', 'btn primary big qr-go', '장면 보기'); b.type = 'button'; b.onclick = () => open(0); box.append(b); }
      }
      box.scrollTop = keep;
    }
    if (!ready) timer = setTimeout(paint, 500);
  }
  window.QuoridorReview = {
    text, story, moments,
    // go(k): show moment k on the board
    open(r, g) {
      if (!dlg) { const st = document.createElement('style'); st.textContent = CSS; document.head.append(st); dlg = window.Fx.dialog('돌아보기', { cls: 'dlg-review' }); dlg.onclose = () => clearTimeout(timer); }
      read = r; go = g; sig = ''; paint(); dlg.open();
    },
  };
})();
