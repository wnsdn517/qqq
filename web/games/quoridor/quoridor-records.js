/* The records of the Quoridor page: every game as the board it ended on.
   QRecords.render(box, recs, { rating: {r, n}, href(rec), onDelete(rec) }); the opponents come from Records.models. */
(function () {
  'use strict';
  const PITCH = 12, CELL = 9.6, GAP = PITCH - CELL, EDGE = 4, SIZE = 2 * EDGE + 9 * PITCH - GAP;
  const LV = ['easy', 'normal', 'hard'];
  const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter(k => k != null)); return e; };
  const at = k => EDGE + k * PITCH;

  // Both ways as smooth lines that keep apart: where they share a stretch (or one of them comes back over it) each gets
  // its own lane beside the others, and the turns are rounded. Lanes are counted across the direction of the first to pass.
  function threads(ways, mid) {
    const edges = new Map(), key = (a, b) => Math.min(a, b) * 81 + Math.max(a, b);
    const mine = ways.map(w => w.slice(1).map((b, i) => {
      const a = w[i], k = key(a, b); let e = edges.get(k);
      if (!e) { const [ax, ay] = mid(a), [bx, by] = mid(b), d = Math.hypot(bx - ax, by - ay); edges.set(k, e = { x: (ax + bx) / 2, y: (ay + by) / 2, nx: (ay - by) / d, ny: (bx - ax) / d, n: 0 }); }
      return { e, lane: Math.min(e.n++, 3) };
    }));
    const beside = ({ e, lane }, x = e.x, y = e.y) => { const n = Math.min(e.n, 4), o = (lane - (n - 1) / 2) * Math.min(3, 6.6 / Math.max(1, n - 1)); return [x + e.nx * o, y + e.ny * o]; };
    return ways.map((w, s) => {
      const pts = [mine[s].length ? beside(mine[s][0], ...mid(w[0])) : mid(w[0])];
      mine[s].forEach((m, i) => { pts.push(beside(m)); if (i + 2 < w.length && w[i] === w[i + 2]) pts.push(mid(w[i + 1])); });   // turned back: as far as the cell itself
      if (w.length > 1) pts.push(mid(w[w.length - 1]));
      let d = `M${pts[0].join(' ')}`;
      for (let i = 0; i + 1 < pts.length; i++) {
        const [a, b, c, e] = [pts[Math.max(0, i - 1)], pts[i], pts[i + 1], pts[Math.min(pts.length - 1, i + 2)]];
        d += 'C' + [b[0] + (c[0] - a[0]) / 5.4, b[1] + (c[1] - a[1]) / 5.4, c[0] - (e[0] - b[0]) / 5.4, c[1] - (e[1] - b[1]) / 5.4, c[0], c[1]].map(v => v.toFixed(2)).join(' ');
      }
      return d;
    });
  }

  // The first n moves of a game seen from the player's side (at the bottom): both ways, the walls of each side, and where
  // a cell or a wall lies in the picture.
  const homeOf = rec => rec.mode === 'local' ? 0 : rec.you === 1 ? 1 : 0;
  function replay(rec, n = 1e9) {
    const home = homeOf(rec), turn = home === 0, ways = [[4], [76]], walls = ['', '']; let seat = rec.first === 1 ? 1 : 0;
    const mid = cell => { const r = Math.floor(cell / 9), c = cell % 9; return [at(turn ? 8 - c : c) + CELL / 2, at(turn ? 8 - r : r) + CELL / 2]; };
    const wall = code => {
      const k = code - 100, v = k >> 6, r = (k & 63) >> 3, c = k & 7, y = at(turn ? 7 - r : r) + (v ? 1.1 : CELL + GAP / 2), x = at(turn ? 7 - c : c) + (v ? CELL + GAP / 2 : 1.1), len = PITCH + CELL - 2.2;
      return { d: `M${x.toFixed(1)} ${y.toFixed(1)}${v ? 'v' : 'h'}${len}`, x: v ? x : x + len / 2, y: v ? y + len / 2 : y };
    };
    for (const code of (rec.moves || []).slice(0, n)) {
      if (code < 81) {
        const w = ways[seat], from = w[w.length - 1], dr = Math.floor(code / 9) - Math.floor(from / 9), dc = code % 9 - from % 9;
        if (Math.abs(dr) + Math.abs(dc) === 2) w.push(dr && dc ? ways[1 - seat][ways[1 - seat].length - 1] : (from + code) / 2);   // a jump goes over the other pawn
        w.push(code);
      } else walls[seat] += wall(code).d;
      seat = 1 - seat;
    }
    return { home, ways, walls, mid, wall, seat, end: s => mid(ways[s][ways[s].length - 1]), cls: s => s === home ? 'p1' : 'p2' };
  }
  const wallsOf = (R, s) => R.walls[s] ? `<path class="rb-walls ${R.cls(s)}" d="${R.walls[s]}"/>` : '';
  const pawnOf = (R, s) => `<circle class="rb-pawn ${R.cls(s)}" cx="${R.end(s)[0]}" cy="${R.end(s)[1]}" r="3.4"/>`;

  // a whole game: the walls in their owners' colours, both ways, and the winner's light where it ended (a lost game stays unlit)
  function board(rec) {
    const R = replay(rec), { home } = R, win = { win: home, loss: 1 - home, p1: 0, p2: 1 }[rec.result], order = [1 - home, home], d = threads([R.ways[home], R.ways[1 - home]], R.mid);
    const lit = win !== undefined && (win === home || rec.mode === 'local' || rec.watch), [lx, ly] = lit ? R.end(win) : [0, 0];
    return `<svg class="rb-board" viewBox="0 0 ${SIZE} ${SIZE}" aria-hidden="true"><use href="#rbCells"/>`
      + (lit ? `<circle class="rb-light" cx="${lx}" cy="${ly}" r="${SIZE * .7}" fill="url(#rb-${R.cls(win)})"/>` : '')
      + order.map(s => wallsOf(R, s)).join('') + order.map(s => `<path class="rb-way ${R.cls(s)}" pathLength="1" d="${d[s === home ? 0 : 1]}"/>`).join('') + order.map(s => pawnOf(R, s)).join('') + '</svg>';
  }
  // a moment: the part of the board around it, the move played (in the mover's colour) and the better one (green)
  function moment(rec, n, played, better) {
    const R = replay(rec, n), s = R.seat, p = R.end(s), at2 = code => code < 81 ? R.mid(code) : [R.wall(code).x, R.wall(code).y], all = [p, at2(played), at2(better)], V = 5 * PITCH;
    const box = [0, 1].map(k => { const v = all.map(a => a[k]), m = (Math.min(...v) + Math.max(...v)) / 2 - V / 2; return Math.max(EDGE - 1.2, Math.min(SIZE - EDGE + 1.2 - V, m)); });
    const mark = (code, cls) => code < 81 ? `<path class="rb-step ${cls}" d="M${p.join(' ')}L${R.mid(code).join(' ')}"/><circle class="rb-to ${cls}" cx="${R.mid(code)[0]}" cy="${R.mid(code)[1]}" r="2.7"/>` : `<path class="rb-new ${cls}" d="${R.wall(code).d}"/>`;
    return `<svg class="rb-board" viewBox="${box.map(v => v.toFixed(1)).join(' ')} ${V} ${V}" aria-hidden="true"><g class="rb-cells">${cells}</g>${wallsOf(R, 0)}${wallsOf(R, 1)}${mark(played, R.cls(s))}${mark(better, 'good')}${pawnOf(R, 0)}${pawnOf(R, 1)}</svg>`;
  }
  const cells = Array.from({ length: 81 }, (_, i) => `<rect x="${at(i % 9)}" y="${at(Math.floor(i / 9))}" width="${CELL}" height="${CELL}" rx="2.2"/>`).join('');
  const glow = p => `<radialGradient id="rb-${p}"><stop class="${p}" offset="0" stop-opacity=".42"/><stop class="${p}" offset=".5" stop-opacity=".12"/><stop class="${p}" offset="1" stop-opacity="0"/></radialGradient>`;
  const DEFS = `<svg class="rb-defs" aria-hidden="true"><defs>${glow('p1')}${glow('p2')}<g id="rbCells">${cells}</g></defs></svg>`;

  const KIND = {
    all: ['전체', '<path d="M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z"/>'],
    local: ['둘이서', '<circle cx="8.500" cy="12" r="3.800"/><circle cx="16.500" cy="12" r="3.800"/>'],
    online: ['온라인', '<circle cx="12" cy="12" r="7.500"/><path d="M4.500 12h15M12 4.500c4.500 4.500 4.500 10.500 0 15M12 4.500c-4.500 4.500-4.500 10.500 0 15"/>'],
    watch: ['AI끼리', '<rect x="4" y="7" width="16" height="11" rx="3"/><path d="M12 7V4M9 11.500v2M15 11.500v2"/>'],
  };
  const icon = p => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
  const foeOf = r => r.engine || r.model, kindOf = r => r.watch ? 'watch' : r.mode === 'ai' ? foeOf(r) : r.mode;
  const count = recs => ({ w: recs.filter(r => r.result === 'win').length, l: recs.filter(r => r.result === 'loss').length });
  const nameOf = id => (Records.models.info(id) || [id])[0].replace('SigmaQuoridor', 'Sigma');
  const clock = d => { const t = new Date(d), a = new Date(), day = x => new Date(x).setHours(0, 0, 0, 0), n = Math.round((day(a) - day(t)) / 864e5); return n === 0 ? '오늘' : n === 1 ? '어제' : `${t.getMonth() + 1}월 ${t.getDate()}일`; };

  let pick = 'all', people = null;     // people: everyone's results per opponent and level, asked for once (shown from ten games on)

  function hero(recs, fair, o) {
    const box = el('div', 'rb-hero');
    if (Records.models.list.includes(pick)) {
      const { w, l } = count(fair), lv = el('div', 'rb-lvs');
      box.append(el('p', 'rb-big', el('b', null, nameOf(pick)), el('span', null, w + l ? `${w}승 ${l}패` : '둔 적 없음')), lv);
      for (const k of LV) {
        const c = count(fair.filter(r => r.level === k)), all = people && people.find(x => x.model === pick && x.level === k), n = all ? all.w + all.l : 0;
        const it = el('div', 'rb-lv' + (c.w ? ' won' : ''), el('b', null, Records.models.levels[k]), el('span', null, c.w + c.l ? `${c.w}승 ${c.l}패` : '–'), n < 10 ? null : el('small', null, `모두 ${Math.round(all.w / n * 100)}%`));
        if (c.w) it.style.setProperty('--q', c.w / (c.w + c.l) * 100 + '%');
        lv.append(it);
      }
      if (!people) Cloud.models('quoridor').then(rows => { if (!rows) return; people = rows; if (box.isConnected) box.replaceWith(hero(recs, fair, o)); });
      return box;
    }
    const mine = recs.filter(r => !r.watch), { w, l } = count(mine), e = o.rating || { n: 0 };
    if (pick === 'all' && e.n) box.append(el('p', 'rb-big', el('b', null, String(e.r)), el('span', null, '레이팅')));
    else box.append(el('p', 'rb-big', el('b', null, `${recs.length}판`), w + l ? el('span', null, `${w}승 ${l}패`) : null));
    // the last results as walls, the newest on the right: a win stands tall
    const last = mine.filter(r => r.result === 'win' || r.result === 'loss').slice(0, 16).reverse();
    if (last.length > 1) {
      const c = count(last), row = el('div', 'rb-form');
      row.setAttribute('role', 'img'); row.setAttribute('aria-label', `${c.w}승 ${c.l}패`);
      for (const r of last) row.append(el('i', r.result));
      box.append(el('div', 'rb-last', row, el('small', null, `최근 ${last.length}판 중 ${c.w}승`)));
    }
    return box;
  }

  function picker(recs, fair, redraw) {
    const M = Records.models, has = new Set(recs.map(kindOf)), row = el('div', 'foes rb-foes'); row.setAttribute('role', 'radiogroup'); row.setAttribute('aria-label', '상대');
    for (const id of ['all', ...M.list, ...['local', 'online', 'watch'].filter(k => has.has(k))]) {
      const b = el('button', 'foe'), i = el('i'), info = M.info(id); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(id === pick)); b.dataset.k = id;
      i.innerHTML = KIND[id] ? icon(KIND[id][1]) : M.sign(id); if (!KIND[id]) b.style.setProperty('--ico', info ? info[2] : 'var(--dim)');
      b.append(i, el('span', null, KIND[id] ? KIND[id][0] : nameOf(id)));
      if (!KIND[id]) { const p = el('em', 'rb-pips'); for (const k of LV) p.append(el('u', fair.some(r => foeOf(r) === id && r.level === k && r.result === 'win') ? 'on' : '')); b.append(p); }
      b.onclick = () => { pick = id; redraw(id); };
      row.append(b);
    }
    return row;
  }

  function more(r, o) {
    const d = Fx.dialog(r.title, { cls: 'dlg-small dlg-new' });
    const way = (k, path, head, small, run) => { const b = el('button', 'new-way'), i = el('i'); b.type = 'button'; b.dataset.k = k; i.innerHTML = icon(path); b.append(i, el('span', null, el('b', null, head), el('small', null, small))); b.onclick = () => run(b); return b; };
    d.body.append(
      way('link', '<path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1"/>', '링크 보내기', '링크를 받은 사람은 이 판을 볼 수 있어요', b => { b.disabled = true; RecordList.share(r.rec).finally(() => d.close()); }),
      way('del', '<path d="M5 7.500h14M9.500 7.500V5h5v2.500M7 7.500l.800 11.500h8.400L17 7.500"/>', '지우기', '지운 기록은 되돌릴 수 없어요', () => { d.close(); o.onDelete(r.rec); }));
    d.onclose = () => setTimeout(() => d.el.remove(), 0);
    d.open();
  }

  function card(rec, o) {
    const M = Records.models, id = foeOf(rec), k = kindOf(rec), res = (rec.watch ? { win: '파랑 승', loss: '주황 승' } : { win: '승리', loss: '패배', p1: '파랑 승', p2: '주황 승' })[rec.result] || '';
    const title = rec.mode === 'ai' ? (id ? nameOf(id) : 'AI') : KIND[k] ? KIND[k][0] : '', lv = rec.mode === 'ai' && M.levels[rec.level];
    const a = el('a', 'rb-game ' + (!rec.watch && { win: 'won', loss: 'lost' }[rec.result] || '')); a.href = o.href(rec); a.innerHTML = board(rec);
    const name = el('b', null, el('span', null, title)); if (lv) name.append(' ', el('span', 'lv', lv));
    a.append(name, el('small', null, el('span', 'res', res), ' ', el('span', null, `${rec.moveCount ?? (rec.moves || []).length}수`), ' ', el('span', null, clock(rec.date))));
    const li = el('li', null, a), b = el('button', 'rb-more'); b.type = 'button'; b.setAttribute('aria-label', '더 보기'); b.innerHTML = icon('<path d="M6 12h.01M12 12h.01M18 12h.01"/>');
    b.onclick = () => more({ rec, title }, o); li.append(b);
    return li;
  }

  // a card draws its ways and lights up when it comes into view
  const seen = window.IntersectionObserver && new IntersectionObserver(es => { let n = 0; for (const e of es) if (e.isIntersecting) { e.target.style.setProperty('--d', n++ * 60 + 'ms'); e.target.classList.add('in'); seen.unobserve(e.target); } }, { threshold: .15 });

  const QRecords = {
    moment, picture: rec => board(rec).replace('<use href="#rbCells"/>', `<g class="rb-cells">${cells}</g>`),
    render(box, recs, o) {
      const again = focus => { const x = box.querySelector('.rb-foes')?.scrollLeft; QRecords.render(box, recs, o); const row = box.querySelector('.rb-foes'); if (!row) return; row.scrollLeft = x; if (focus) row.querySelector(`[data-k="${focus}"]`)?.focus({ preventScroll: true }); };
      box.className = 'rb'; box.textContent = ''; box.insertAdjacentHTML('beforeend', DEFS);
      if (!recs.length) {
        const e = el('div', 'rb-none'); e.innerHTML = board({ moves: [] }); e.append(el('b', null, '아직 둔 판이 없어요'), el('small', null, '한 판을 끝내면 그 모습이 여기에 남아요')); box.append(e); return;
      }
      // counted: whole games played alone; the pictures show every game
      const fair = recs.filter(r => Records.modelOf(r));
      if (pick !== 'all' && !Records.models.list.includes(pick) && !recs.some(r => kindOf(r) === pick)) pick = 'all';
      const mine = pick === 'all' ? recs : recs.filter(r => kindOf(r) === pick), list = el('ul', 'rb-games');
      box.append(el('div', 'rb-side', hero(mine, fair.filter(r => foeOf(r) === pick), o), picker(recs, fair, again)));
      for (const r of mine) { const li = card(r, o); list.append(li); if (seen) seen.observe(li); else li.classList.add('in'); }
      box.append(el('div', 'rb-main', mine.length ? list : el('p', 'rb-empty', '아직 이 상대와 둔 판이 없어요'), el('p', 'rb-note', '승패는 무르기 없이 끝까지 둔 판만 세요 · 결과는 IP 주소와 함께 서버에 저장돼요')));
    },
  };
  window.QRecords = QRecords;
})();
