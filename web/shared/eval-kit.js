// Shared analysis for the game pages: the 형세 · 승률 panel (win bar, curve, per-side rows), the per-move rating
// (?! / ? / ??) and the bookkeeping behind both. The page's engine supplies the numbers; this file only keeps and shows them.
//
//   <section class="panel eval play-only" id="evalPanel" aria-label="형세 분석과 승률"></section>
//   const ek = EvalKit.mount(document.getElementById('evalPanel'), { a: '백', b: '흑', rows: ['백 기물', '흑 기물'] });
//
//   ek.set(n, p, best)            p: win chance (0..1) of side A after n plies (side A moves first); best: the engine's move
//                                 there, in any form you can compare with === to the played move (optional)
//   ek.truncate(n) / ek.reset()   forget plies after n (undo) / everything (new game)
//   ek.render({ at, over, rows, hide, src })
//                                 at: the ply shown (a history view shows its own); over: the game is finished;
//                                 rows: the text of each row's value; hide: hide the panel (e.g. online games); src: small caption
//   ek.nag(i, moverIsA, played)   '' | '?!' | '?' | '??' for ply i (0-based), from how much the mover's win chance fell;
//                                 the engine's own choice (played === best[i]) is never marked, search noise is no blunder
//   EvalKit.winChance(cp)         centipawns -> win chance (the Lichess curve)
//   EvalKit.fromScore(score, aToMove, mateAbove)   search score of the side to move -> side A's win chance (mate scores -> 0 or 1)
// Styles: .eval in common.css; a page sets --eval-a / --eval-b to its two colours.
(function (root) {
  'use strict';
  (window.I18N_NEED ||= []).push('board');      // its texts (i18n.js)
  const winChance = cp => 1 / (1 + Math.exp(-0.00368208 * cp));
  const fromScore = (score, aToMove, mateAbove) => {
    const p = Math.abs(score) > (mateAbove || 5e6) ? (score > 0 ? 1 : 0) : winChance(score);
    return aToMove ? p : 1 - p;
  };
  const NAGS = [[-0.30, '??'], [-0.18, '?'], [-0.09, '?!']];

  function mount(el, o) {
    o = o || {};
    const A = o.a || '1P', B = o.b || '2P', rows = o.rows || [];
    el.classList.add('eval');
    el.innerHTML = `<div class="panel-head"><h3>${o.title || '형세 · 승률'}</h3><span class="moves-count" data-e="src"></span></div>
      <div class="winbar" role="img" aria-label="${A} 승률과 ${B} 승률"><i data-e="bar"></i><i></i></div>
      <div class="winlab"><span data-e="la"></span><span data-e="verdict"></span><span data-e="lb"></span></div>
      <svg class="wingraph" data-e="graph" viewBox="0 0 300 64" preserveAspectRatio="none" role="img" aria-label="수마다 ${A} 승률 변화"></svg>
      <dl class="evalrows">${rows.map((r, i) => `<div><dt><span class="sw ${i ? 'b' : 'a'}" aria-hidden="true"></span>${r}</dt><dd data-e="row${i}"></dd></div>`).join('')}</dl>`;
    const q = k => el.querySelector(`[data-e="${k}"]`);
    let p = [], best = [], shown = false;   // shown: the bar holds a real value

    function render(s) {
      s = s || {};
      el.hidden = !!s.hide;
      if (el.hidden) return;
      const k = s.at == null ? p.length - 1 : s.at, v = p[k], a = Math.round((v === undefined ? 0.5 : v) * 100);
      // while a position is still being analysed the bar and numbers stay where they were (no swing back to 50%)
      if (v !== undefined || !shown) {
        q('bar').style.width = a + '%';
        q('la').textContent = v === undefined ? `${A} …` : `${A} ${a}%`;
        q('lb').textContent = v === undefined ? `… ${B}` : `${100 - a}% ${B}`;
        shown = v !== undefined;
      }
      q('verdict').textContent = v === undefined ? '분석 중' : s.over ? '대국 종료'
        : Math.abs(v - 0.5) < 0.06 ? '팽팽함' : v > 0.5 ? `${A} ${v > 0.8 ? '크게 ' : ''}유리` : `${B} ${v < 0.2 ? '크게 ' : ''}유리`;
      q('src').textContent = s.src || '';
      (s.rows || []).forEach((t, i) => { const d = q('row' + i); if (d) d.textContent = t; });
      const N = Math.max(p.length, 2), X = i => (i / (N - 1)) * 300, Y = w => (1 - w) * 64, pts = [];
      p.forEach((w, i) => { if (w !== undefined) pts.push([X(i).toFixed(1), Y(w).toFixed(1)]); });
      q('graph').innerHTML = '<line class="mid" x1="0" y1="32" x2="300" y2="32"/>'
        + (pts.length > 1 ? `<path class="area" d="M${pts[0][0]} 64 L${pts.map(t => t.join(' ')).join(' L')} L${pts[pts.length - 1][0]} 64Z"/><polyline class="ln" points="${pts.map(t => t.join(',')).join(' ')}"/>` : '')
        + `<line class="now" x1="${X(k).toFixed(1)}" y1="0" x2="${X(k).toFixed(1)}" y2="64"/>`;
    }
    return {
      set(n, w, b) { p[n] = w; best[n] = b; },
      get: n => p[n],
      has: n => p[n] !== undefined,
      truncate(n) { p.length = Math.min(p.length, n + 1); best.length = Math.min(best.length, n + 1); },
      reset() { p = []; best = []; shown = false; },
      render,
      nag(i, moverIsA, played) {
        const a = p[i], b = p[i + 1];
        if (a === undefined || b === undefined) return '';
        const d = moverIsA ? b - a : a - b;
        if (d < 0 && best[i] != null && played != null && best[i] === played) return '';
        for (const [lim, mark] of NAGS) if (d <= lim) return mark;
        return '';
      },
    };
  }
  root.EvalKit = { mount, winChance, fromScore };
})(typeof window !== 'undefined' ? window : globalThis);
