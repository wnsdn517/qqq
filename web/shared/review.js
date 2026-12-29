/* 돌아보기: how a game went, for the player to look back on, the same window in every game. One sentence, the curve of the chances (a finger on it reads
   any move), the moments that cost the most as small boards, and both sides in numbers. The moments themselves are shown on the real board by the page.
     Review.open(read, go)   read() -> game, asked again while the judge is still at work; go(i): show the moment at move i on the board
     Review.story(game)      the sentence; Review.moments(game)
     game = { names: [seat 0, seat 1], colors: [css, css], home: the seat below, mine: the player's seat or null (two people here: both sides' moments), winner: 0 | 1 | 2 (draw) | null,
              count, done: 0..1 how much is judged, curve: [the chance of seat 0 after each move, or null], time: [ms of seat 0, of seat 1] or null, extra: [[name, [seat 0, seat 1]]],
              moves: [{ by, label, better: text or '', before, after: its mover's chances with the better move and with this one, or null }], pic(i) -> a small board of moment i } */
(function () {
  'use strict';
  const T = s => (window.I18n && I18n.t ? I18n.t(s) : s), pct = q => Math.round(100*q), whose = n => (n === '나' ? '내' : n), still = matchMedia('(prefers-reduced-motion: reduce)');
  const loss = m => (m && m.before != null ? Math.max(0, m.before - m.after) : 0), BAD = .09, BIG = .25;
  const mistakes = g => g.moves.map((m, i) => ({ ...m, i, loss: loss(m) })).filter(m => m.loss >= BAD && m.better && m.better !== m.label);
  const moments = g => { const seen = new Set(), new1 = m => { const k = m.by + m.label + '/' + m.better; return !seen.has(k) && seen.add(k); }; return mistakes(g).filter(m => g.mine == null || m.by === g.mine).sort((a, b) => b.loss - a.loss).filter(new1).slice(0, 5).sort((a, b) => a.i - b.i); };      // the same slip again and again is one moment
  // how near each side kept to the best that was there, 0..100: the mean over its moves, by the curve chess sites use (a move that gives away 10 points is worth about 64)
  function exact(g, c) { const v = g.moves.filter(m => m.by === c && m.before != null).map(m => Math.max(0, Math.min(100, 103.17*Math.exp(-4.354*loss(m)) - 3.17))); return v.length ? Math.round(v.reduce((a, b) => a + b)/v.length) : null; }

  // one sentence: who led, how far, and when it turned
  function story(g) {
    const p = g.curve.map(q => (q === null ? .5 : q)), w = g.winner;
    if (w === null) { const q = p[p.length - 1], c = q >= .5 ? 0 : 1, v = pct(c ? 1 - q : q); return v < 58 ? T('아직 팽팽해요') : T(`지금은 ${whose(g.names[c])} 쪽이 ${v}%로 앞서요`); }
    if (w === 2) { const a = Math.max(...p), b = 1 - Math.min(...p), c = a >= b ? 0 : 1, v = Math.max(a, b); return v < .65 ? T('끝까지 팽팽했어요') : T(`${whose(g.names[c])} 쪽이 ${pct(v)}%까지 앞섰지만 비겼어요`); }
    let turn = 0, flips = 0, side = 0, low = 1;
    p.map(q => (w ? 1 - q : q)).forEach((q, i) => { const s = q >= .55 ? 1 : q <= .45 ? -1 : 0; if (s && side && s !== side) { flips++; if (s > 0) turn = i; } else if (s > 0 && !side) turn = i; if (s) side = s; low = Math.min(low, q); });
    const loser = whose(g.names[1 - w]), winner = whose(g.names[w]);
    if (flips >= 4) return T(`앞선 쪽이 ${flips}번 바뀐 접전이었어요`);
    // it rarely turns on one move: from the last time the loser was near the peak to the move where the lead changed
    if (low <= .4) {
      let from = turn; for (let i = 0; i < turn; i++) if ((w ? 1 - p[i] : p[i]) <= low + .08) from = i + 1;
      return T(turn - from < 3 ? `${loser} 쪽이 ${pct(1 - low)}%까지 앞섰지만 ${turn}수에 뒤집혔어요` : `${loser} 쪽이 ${pct(1 - low)}%까지 앞섰지만 ${from}~${turn}수 사이에 뒤집혔어요`);
    }
    return turn > Math.max(5, .12*g.count) ? T(`팽팽하다가 ${turn}수부터 ${winner} 쪽으로 기울었어요`) : T(`처음부터 ${winner} 쪽이 앞섰어요`);
  }

  const el = (tag, cls, s) => { const e = document.createElement(tag); if (cls) e.className = cls; if (s != null) e.textContent = s; return e; };
  const CSS = `
.dlg-review .dlg-card{width:min(560px,100%)}
.dlg-review .dlg-head{padding-bottom:2px}.dlg-review .dlg-head h2{font-size:14px;font-weight:650;color:var(--dim)}
.dlg-review .dlg-body{padding:0 22px 22px;overflow-x:hidden;scrollbar-width:none}
.rv-story{margin:0;font-size:26px;line-height:1.26;font-weight:800;letter-spacing:-.035em;text-wrap:balance}
.rv-sub{margin:7px 0 0;font-size:14px;color:var(--dim)}
.rv-graph{position:relative;height:172px;margin:14px -22px 0;cursor:crosshair;touch-action:pan-y;user-select:none;-webkit-user-select:none}
.rv-graph svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.rv-graph .ln{fill:none;stroke-width:3;vector-effect:non-scaling-stroke;stroke-linejoin:round;stroke-linecap:round}
.rv-graph .mid{stroke:var(--line-strong);stroke-width:1;vector-effect:non-scaling-stroke;opacity:.6}
.rv-graph.busy svg{opacity:.38;transition:opacity .4s}
.rv-graph.busy::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,transparent 30%,color-mix(in srgb,var(--ink) 9%,transparent) 50%,transparent 70%) 0 0/260% 100%;animation:rvRead 1.9s linear infinite}
@keyframes rvRead{from{background-position:130% 0}to{background-position:-130% 0}}
.rv-side{position:absolute;left:22px;font-size:13px;font-weight:700;pointer-events:none}.rv-side.t{top:0}.rv-side.b{bottom:0}
.rv-pc{position:absolute;right:22px;top:0;font-size:13px;font-weight:650;color:var(--dim);font-variant-numeric:tabular-nums}
.rv-head{position:absolute;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;background:var(--ink);box-shadow:0 0 0 5px color-mix(in srgb,var(--ink) 16%,transparent),0 0 26px 8px color-mix(in srgb,var(--c) 60%,transparent);pointer-events:none;transition:opacity .4s}
.rv-dot{position:absolute;width:28px;height:28px;margin:-14px 0 0 -14px;padding:0;border:3px solid var(--surface);border-radius:50%;background:var(--bad);color:#fff;font:780 13px/1 var(--font);cursor:pointer;transform:scale(0);transition:transform .42s cubic-bezier(.2,1.5,.4,1)}
.rv-dot.in{transform:none}.rv-dot::after{content:"";position:absolute;inset:-9px;border-radius:50%}
.rv-dot::before{content:"";position:absolute;inset:-3px;border-radius:50%;background:var(--bad);opacity:0;z-index:-1}.rv-dot.in::before{animation:rvRing .8s ease-out}
@keyframes rvRing{from{opacity:.55;transform:scale(1)}to{opacity:0;transform:scale(2.5)}}
.rv-at{position:absolute;top:0;bottom:0;width:0;border-left:1.5px solid var(--ink);opacity:0;pointer-events:none;transition:opacity .2s}.rv-at.on{opacity:.75}
.rv-at span{position:absolute;top:50%;left:9px;transform:translateY(-50%);padding:6px 11px;border-radius:11px;background:var(--ink);color:var(--surface);font-size:13px;font-weight:700;white-space:nowrap;font-variant-numeric:tabular-nums}.rv-at.far span{left:auto;right:9px}
.rv-cards{display:flex;gap:12px;margin:22px -22px 0;padding:0 22px 4px;overflow-x:auto;overflow-anchor:none;scroll-snap-type:x proximity;scroll-padding:22px;scrollbar-width:none;overscroll-behavior-x:contain}.rv-cards::-webkit-scrollbar{display:none}
.rv-card{flex:0 0 150px;scroll-snap-align:start;padding:0;border:0;background:none;color:var(--ink);font:inherit;text-align:left;cursor:pointer}.rv-card.new{animation:rvUp .55s cubic-bezier(.16,1,.3,1) calc(var(--k)*.08s) backwards}.rv-cards[hidden],.rv-none[hidden],.rv-go[hidden]{display:none}.rv-none.dim{background:var(--surface-2);color:var(--dim)}
@keyframes rvUp{from{opacity:0;transform:translateY(26px)}}
.rv-pic{position:relative;display:block;overflow:hidden;border-radius:18px;aspect-ratio:1;background:var(--surface-2);transition:transform .3s cubic-bezier(.2,.9,.3,1)}.rv-card:active .rv-pic{transform:scale(.96)}
.rv-pic svg{display:block;width:100%;height:100%;border-radius:0}
.rv-card b i{display:grid;place-items:center;width:22px;height:22px;border-radius:50%;background:var(--bad);color:#fff;font:780 12px/1 var(--font)}.rv-card.wait{pointer-events:none;animation:none}.rv-card.wait .rv-pic{opacity:.6;animation:rvWait 1.6s ease-in-out calc(var(--k)*.2s) infinite}@keyframes rvWait{50%{opacity:.25}}
.rv-card b{display:flex;align-items:center;gap:7px;margin-top:9px;font-size:16px;font-weight:760;letter-spacing:-.02em;font-variant-numeric:tabular-nums}.rv-card b em{margin-left:auto;font-style:normal;color:var(--bad)}
.rv-card small{display:block;margin-top:2px;font-size:13px;line-height:1.35;color:var(--dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rv-pic .rb-pawn{opacity:1}.rv-pic :is(.rb-step,.rb-new):not(.good){stroke:var(--bad)}.rv-pic .rb-to:not(.good){fill:var(--bad)}
.rv-mark{--m:var(--bad);fill:none;stroke:var(--m);stroke-width:9;stroke-linecap:round;stroke-linejoin:round}.rv-mark.box{fill:color-mix(in srgb,var(--m) 24%,transparent);stroke-width:7}
.rv-mark.good{--m:var(--ok);animation:rvGood .5s ease-out calc(.5s + var(--k,0)*.1s) backwards}@keyframes rvGood{from{opacity:0;stroke-width:26}}
.rv-none{margin:22px 0 0;padding:16px 18px;border-radius:18px;background:color-mix(in srgb,var(--ok) 12%,transparent);font-size:15px;font-weight:650}
.rv-sum{display:grid;gap:15px;margin-top:26px}
.rv-row p{display:grid;grid-template-columns:1fr auto 1fr;align-items:baseline;gap:10px;margin:0;font-size:17px;font-weight:760;letter-spacing:-.02em;font-variant-numeric:tabular-nums}.rv-row p span:last-child{text-align:right}.rv-row small{font-size:13px;font-weight:600;letter-spacing:0;color:var(--dim)}
.rv-row.big p{font-size:30px;font-weight:800;letter-spacing:-.04em}.rv-row.who p{font-size:14px;letter-spacing:-.01em}.rv-row.who p span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rv-row div{display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-top:6px}.rv-row div i{height:6px;border-radius:3px;background:var(--surface-2);overflow:hidden}
.rv-row div i::before{content:"";display:block;height:100%;width:var(--q);margin-left:auto;border-radius:3px;background:var(--c);animation:rvGrow .9s cubic-bezier(.16,1,.3,1) calc(.55s + var(--k)*.07s) backwards}.rv-row div i:last-child::before{margin-left:0}
@keyframes rvGrow{from{width:0}}
.rv-go{position:sticky;bottom:0;z-index:2;width:100%;margin-top:24px;box-shadow:0 0 0 1px var(--surface),0 -14px 26px 14px var(--surface),0 24px 0 22px var(--surface)}
@media (max-width:560px){.dlg-review .dlg-body{padding:0 18px 18px}.rv-graph{margin:12px -18px 0;height:156px}.rv-side{left:18px}.rv-pc{right:18px}.rv-story{font-size:24px}.rv-cards{margin:20px -18px 0;padding:0 18px 4px;scroll-padding:18px}.rv-card{flex-basis:138px}}
@media (prefers-reduced-motion:reduce){.rv-card.new,.rv-mark.good,.rv-row div i::before,.rv-card.wait .rv-pic,.rv-graph.busy::after,.rv-dot.in::before{animation:none}.rv-dot{transition:none}}`;

  let dlg = null, read = null, go = null, timer = 0, raf = 0, sig = '';
  // the curve: my side above. It is drawn from the first move on by a light that runs ahead, and each moment comes up as the light passes it
  function graph(g, M, ready, open) {
    const box = el('div', 'rv-graph' + (ready ? '' : ' busy')), top = g.home, n = g.curve.length - 1, H = 100, id = 'rv' + Math.random().toString(36).slice(2, 7);
    let last = .5; const v = g.curve.map(q => (last = q === null ? last : top ? 1 - q : q)), hi = Math.max(.64, ...v), lo = Math.min(.36, ...v), up = q => 8 + (hi - q)/(hi - lo)*84, mid = up(.5), dx = 300/Math.max(1, n), y = v.map(up), d = Stage.parts.smooth(y, dx), c = [g.colors[top], g.colors[1 - top]];
    box.innerHTML = `<svg viewBox="0 0 300 ${H}" preserveAspectRatio="none" aria-hidden="true"><defs>${[0, 1].map(k => `<clipPath id="${id + k}"><rect x="-4" y="${k ? mid : -10}" width="308" height="${k ? 110 - mid : mid + 10}"/></clipPath><linearGradient id="${id}g${k}" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${k ? 100 : 0}" y2="${mid}"><stop style="stop-color:${c[k]}" stop-opacity=".55"/><stop offset="1" style="stop-color:${c[k]}" stop-opacity=".04"/></linearGradient>`).join('')}</defs>
      <line class="mid" x1="0" x2="300" y1="${mid}" y2="${mid}"/><g class="run">${[0, 1].map(k => `<g clip-path="url(#${id + k})"><path d="${d}L300,${mid}L0,${mid}Z" fill="url(#${id}g${k})"/><path class="ln" d="${d}" style="stroke:${c[k]}"/></g>`).join('')}</g></svg>`;
    [top, 1 - top].forEach((s, k) => { const l = el('span', 'rv-side ' + (k ? 'b' : 't'), T(`${g.names[s]} 유리`)); l.style.color = c[k]; box.append(l); });
    if (!ready) { box.append(el('span', 'rv-pc', T(`분석 중 ${pct(g.done)}%`))); return box; }
    const side = q => c[q >= .5 ? 0 : 1], val = x => { const i = Math.min(n, Math.floor(x)), a = v[i], b = v[Math.min(n, i + 1)]; return a + (b - a)*(x - i); }, pos = (e, x) => { const q = val(x); e.style.left = 100*x/Math.max(1, n) + '%'; e.style.top = up(q) + '%'; e.style.setProperty('--c', side(q)); };
    // dots that would lie on each other move apart, in order
    const at = M.map(m => 100*(m.i + 1)/Math.max(1, n)), W = 9; if (at.length) { at[0] = Math.max(5, at[0]); for (let k = 1; k < at.length; k++) at[k] = Math.max(at[k], at[k - 1] + W); for (let k = at.length - 1; k >= 0; k--) at[k] = Math.min(at[k], 95 - W*(at.length - 1 - k)); }
    const dots = M.map((m, k) => { const b = el('button', 'rv-dot', k + 1); b.type = 'button'; b.style.cssText = `left:${at[k]}%;top:${up(val(at[k]*n/100))}%`; b.setAttribute('aria-label', T(`${m.i + 1}수`)); b.onclick = () => open(m.i); box.append(b); return b; });
    const head = el('i', 'rv-head'), run = box.querySelector('.run'), all = x => { run.style.clipPath = x >= n ? '' : `polygon(-10px -20px, ${300*x/n}px -20px, ${300*x/n}px 120px, -10px 120px)`; pos(head, x); dots.forEach((b, k) => { if (at[k] <= 100*x/n + .5) b.classList.add('in'); }); }; box.append(head);
    if (still.matches || n < 2) all(n); else { const ms = Math.min(1900, 900 + n*14), t0 = performance.now() + 260, step = t => { const k = Math.max(0, Math.min(1, (t - t0)/ms)); all(n*(k < .5 ? 2*k*k : 1 - 2*(1 - k)*(1 - k))); if (k < 1 && box.isConnected) raf = requestAnimationFrame(step); }; all(0); cancelAnimationFrame(raf); raf = requestAnimationFrame(step); }
    // a finger or the mouse over it reads any move
    const mark = el('div', 'rv-at'), say = el('span'); mark.append(say); box.append(mark); let off = 0;
    const to = e => { if (e.target.closest('.rv-dot')) return mark.classList.remove('on'); const r = box.getBoundingClientRect(), i = Math.max(0, Math.min(n, Math.round((e.clientX - r.left)/r.width*n))), q = v[i], s = q >= .5 ? top : 1 - top; clearTimeout(off); mark.classList.add('on'); mark.classList.toggle('far', i > n*.55); mark.style.left = 100*i/n + '%'; say.textContent = `${i ? T(`${i}수`) : T('시작')} · ${T(g.names[s])} ${pct(Math.max(q, 1 - q))}%`; };
    box.addEventListener('pointerdown', to); box.addEventListener('pointermove', to); for (const k of ['pointerleave', 'pointerup', 'pointercancel']) box.addEventListener(k, e => { clearTimeout(off); off = setTimeout(() => mark.classList.remove('on'), k === 'pointerup' && e.pointerType !== 'mouse' ? 1400 : 200); });
    return box;
  }
  // both sides in numbers, mine on the left; the bars grow from the middle
  const clock = ms => (ms == null ? '–' : T(Stage.parts.clock(ms)));
  function numbers(g) {
    const box = el('div', 'rv-sum'), all = mistakes(g), L = [g.home, 1 - g.home], n = (c, a, b = 9) => all.filter(m => m.by === c && m.loss >= a && m.loss < b).length; let k = 0;
    const row = (name, v, show = x => x, of = 0, cls = '') => { if (!of && !v[0] && !v[1]) return; const r = el('div', 'rv-row ' + cls), p = el('p'), most = of || Math.max(1, v[0] || 0, v[1] || 0); p.append(el('span', '', show(v[0])), el('small', '', name), el('span', '', show(v[1]))); r.append(p); const bars = el('div'); v.forEach((x, i) => { const b = el('i'); b.style.cssText = `--q:${100*(x || 0)/most}%;--c:${g.colors[L[i]]};--k:${k}`; bars.append(b); }); r.append(bars); k++; box.append(r); };
    const who = el('div', 'rv-row who'), p = el('p'); L.forEach((c, i) => { const s = el('span', '', T(g.names[c])); s.style.color = g.colors[c]; p.append(s); if (!i) p.append(el('small')); }); who.append(p); box.append(who);
    const e = L.map(c => exact(g, c)); if (e[0] !== null && e[1] !== null) row('정확도', e, x => x + '%', 100, 'big');
    row('실수', L.map(c => n(c, BAD, BIG))); row('큰 실수', L.map(c => n(c, BIG))); for (const [name, v] of g.extra || []) row(name, L.map(c => v[c]));
    if (g.time?.some(x => x)) row('생각 시간', L.map(c => g.time[c]), clock); return box;
  }
  // the window is laid out once and filled in as the judge goes on: a moment found shows at once, so nobody waits for the whole game
  let part = null, cards = new Map();
  function lay() { const q = part = { story: el('p', 'rv-story'), sub: el('p', 'rv-sub'), graph: el('div'), cards: el('div', 'rv-cards'), none: el('p', 'rv-none'), sum: el('div'), go: el('button', 'btn primary big rv-go', '장면 보기') }; q.go.type = 'button'; for (const k of ['pointerdown', 'wheel']) q.cards.addEventListener(k, () => { q.moved = true; }, { passive: true }); cards = new Map(); dlg.body.replaceChildren(...Object.values(q)); }
  function card(g, m) {
    const b = el('button', 'rv-card new'), pic = el('span', 'rv-pic'), t = el('b'); b.type = 'button'; b.onclick = () => open(m.i); b.onanimationend = e => { if (e.target === b) b.classList.remove('new'); };
    try { pic.innerHTML = g.pic(m.i); } catch (e) { console.warn('review', e); }
    b.no = el('i'); b.drop = el('em'); t.append(b.no, el('span', '', T(`${m.i + 1}수`)), b.drop); b.append(pic, t, el('small', '', T(`${m.label} 대신 ${m.better}`))); return b;
  }
  const open = i => { dlg.close(); go(i); };
  function paint() {
    clearTimeout(timer); const g = read(); if (!g) return dlg.close();
    const ready = g.done >= 1, M = moments(g), q = part, known = g.moves.some(m => m.before != null), now = [ready, ready || pct(g.done), g.count, M.map(m => m.i)].join('|');
    if (now !== sig) {
      sig = now; const end = g.winner === null ? [] : [T(g.winner === 2 ? '무승부' : `${g.names[g.winner]} 승리`)];
      q.story.textContent = ready && known ? story(g) : end[0] || T('아직 팽팽해요'); q.sub.textContent = [`${T(g.names[g.home])} vs ${T(g.names[1 - g.home])}`, ...(ready && known ? end : []), T(`${g.count}수`)].join(' · '); q.graph.replaceChildren(graph(g, ready ? M : [], ready, open));
      M.forEach((m, k) => { let b = cards.get(m.i); if (!b) cards.set(m.i, b = card(g, m)); b.style.setProperty('--k', ready && cards.size === M.length ? k : 0); b.no.textContent = k + 1; b.drop.textContent = `−${pct(m.loss)}%`; if (q.cards.children[k] !== b) q.cards.insertBefore(b, q.cards.children[k] || null); });
      while (q.cards.children.length > M.length) q.cards.lastChild.remove();
      for (let k = M.length; !ready && k < 3; k++) { const b = el('span', 'rv-card wait'); b.style.setProperty('--k', k); b.append(el('span', 'rv-pic'), el('b', '', '\u00a0'), el('small', '', '\u00a0')); q.cards.append(b); }
      if (!q.moved) q.cards.scrollLeft = 0; q.cards.hidden = !q.cards.firstChild; q.none.hidden = !ready || M.length > 0; q.none.classList.toggle('dim', !known); q.none.textContent = known ? '승부를 가른 큰 실수가 없었어요' : '이 판은 분석하지 못했어요';
      if (ready && !q.sum.firstChild) q.sum.append(numbers(g)); q.go.hidden = !M.length; q.go.onclick = () => open(M[0].i);
    }
    if (!ready) timer = setTimeout(paint, 500);
  }
  window.Review = {
    story, moments, mistakes,
    open(r, g) {
      if (!dlg) { const st = document.createElement('style'); st.textContent = CSS; document.head.append(st); dlg = window.Fx.dialog('돌아보기', { cls: 'dlg-review' }); dlg.onclose = () => { clearTimeout(timer); cancelAnimationFrame(raf); }; }
      read = r; go = g; sig = ''; lay(); paint(); dlg.open(); dlg.body.scrollTop = 0;
    },
  };
})();
