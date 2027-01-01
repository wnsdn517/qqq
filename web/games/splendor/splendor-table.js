// What a game of Splendor looks like on the table of cards-scene.js: the nobles, three rows of four cards with their piles, the stones in the bank, and below them what is mine: per colour the stones, and
// under them the cards I bought, laid over one another; above them how much of each colour that makes; the others stand above (on a computer at the left), a touch opens what they have. window.SplendorTable (the table) and window.SplendorLobby (the start screen).
(() => {
'use strict';
const RT = 316/232, CHIP = [0, 2, 3, 1, 4, 5], GOLD = 5, RGB = [[.80, .86, 1.], [.16, .42, 1.], [.08, .74, .45], [1., .22, .24], [.40, .36, .62], [1., .72, .12]], sum = a => a.reduce((x, y) => x + y, 0);
window.SplendorTable = P => {
  const S = CardsScene, A = { quiet: true }, on = new Set(); let W, H, cw, ch, gw, bw, mw, hw, tw, th, capAt, cardAt, nobleAt, bankAt, mineAt, holeAt, box = {}, plates = [], over = false, ready = false, sel = null, g = [], back = null, guest = null, hov = null, peek = -1, U = 1;
  const G = () => P.G, st = () => P.G.state, n = () => P.seats.length, know = j => P.T?.know(j), me = () => st().players[P.me], myTurn = () => !over && ready && G().turn === P.me && G().phase === 'play';
  const loc = Array.from({ length: 6 }, () => []);      // where every single stone lies: -1 in the bank, else the seat
  A.layout = () => {
    W = A.W = P.W; H = P.H; S.table({ x: -400, y: -400, w: W + 800, h: H + 800, r: 30 }); const top = P.wide ? 74 : 60, others = Array.from({ length: n() - 1 }, (_, k) => (P.me + 1 + k) % n()), m = others.length, line = (k, len, gap) => (k - (len - 1)/2)*gap;
    if (P.wide) {
      const u = Math.min(1.25, (H - 74)/726); U = u; gw = 74*u; ch = Math.min(142*u, 150); cw = ch/RT; const cy = top + gw + 12 + ch/2, px = cw + 10, mid = W/2;
      cardAt = (t, i) => ({ x: mid + (i - 1.5 + .06)*px + (i < 0 ? -8 : 0), y: cy + (2 - t)*(ch + 8) }); nobleAt = (i, k) => ({ x: mid + line(i, k, gw + 10), y: top + gw/2 }); bw = 54*u; bankAt = c => ({ x: mid + 2.5*px + 62*u, y: top + gw + 26 + bw/2 + c*(3*(ch + 8) - bw + 30)/5 });
      const floor = cy + 2*(ch + 8) + ch/2; mw = 44*u; tw = 46*u; th = 52*u; capAt = null; hw = Math.min(82*u, (H - floor - 24)/RT); mineAt = c => ({ x: mid + line(c, 6, 82*u), card: floor + 38*u, chip: floor + 96*u }); holeAt = i => ({ x: Math.min(W - hw*2.7 - 30, mid + 2.5*82*u + hw/2 + 56*u) + i*(hw + 8), y: H - 14 - hw*RT/2 });
      { const w = 206, right = mid - 2.44*px - cw/2 - 14, x = Math.max(12 + w/2, right - w/2), room = (floor - top)/Math.max(3, m); others.forEach((s, k) => { box[s] = { x, y: top + 60 + k*room, w, h: 112 }; plates[s] = { x, y: box[s].y - 30 }; }); } plates[P.me] = { x: Math.max(100, mid - 3.2*px), y: floor + 50*u }; const bl = Math.max(14, plates[P.me].x - 110); A.bar = { bottom: 12, left: bl, width: Math.min(300, mineAt(0).x - tw/2 - 18 - bl) }; const bx = bankAt(0).x + bw/2 + 26; A.bank = W - bx > 176 ? { bottom: H - cy - ch - 36, left: bx, width: Math.min(230, W - bx - 14) } : A.bar;
    } else {
      const free = H - top - 66 - 72 - 48 - 56 - 126 - 84, side = Math.min(W - 14, 440); ch = Math.max(66, Math.min(96, (free + 66)/3 - 4, (side - 16)/5*RT)); cw = ch/RT; gw = Math.max(38, Math.min(54, ch*.56)); const px = Math.min((side - cw)/4, cw + 8), y0 = top + 84 + gw + 6 + ch/2, mid = W/2;
      cardAt = (t, i) => ({ x: mid + (i - 1)*px, y: y0 + (2 - t)*(ch + 5) }); nobleAt = (i, k) => ({ x: mid + line(i, k, gw + 9), y: top + 84 + gw/2 }); const floor = y0 + 2*(ch + 5) + ch/2; bw = 42; bankAt = c => ({ x: mid + line(c, 6, side/6), y: floor + 42 }); capAt = { x: mid, y: floor + 11 };
      hw = 42; mw = 38; tw = Math.min(46, side/6 - 12); th = H < 740 ? 40 : 50; const tight = H < 740, y1 = floor + (tight ? 76 : 82); holeAt = i => ({ x: W/2 + side/2 - hw/2 - 4 - (2 - i)*(hw + 6), y: y1 + hw*RT/2 }); mineAt = c => ({ x: mid + line(c, 6, side/6), card: y1 + hw*RT + (tight ? 29 : 36), chip: y1 + hw*RT + (tight ? 70 : 88) });
      { const w = m === 1 ? Math.min(side, 230) : (side - (m - 1)*5)/m; others.forEach((s, k) => { box[s] = { x: W/2 + line(k, m, w + 5), y: top + 37, w, h: 86 }; plates[s] = { x: box[s].x, y: top + 17 }; }); } plates[P.me] = { x: W/2 - side/2 + 58, y: y1 + hw*RT/2 }; A.bar = A.bank = { bottom: H - y1 - hw*RT, left: W/2 - side/2 + 2, width: side - 4 };
    }
    document.getElementById('felt').style.setProperty('--say', (P.wide ? A.bar.left + A.bar.width/2 : W/2) + 'px'); P.seats.forEach((_, i) => { const e = P.plate(i); P.put(e, i === P.me ? plates[i].x : box[i].x - box[i].w/2 + 4, plates[i].y); e.style.transform = i === P.me ? '' : 'translate(0, -50%)'; }); info(); A.sync(0); if (P.G) moves();
  };
  // ----- the numbers -----
  // one shape for each thing, the same everywhere: a square is the cards somebody has bought of a colour, a circle is the stones they hold
  const gem = (c, k, cls = '') => { const e = P.el('span', 'sp-g s' + c + (cls && ' ' + cls)); e.innerHTML = SplendorCards.stone(c); e.append(P.el('b', '', String(k))); return e; }, put = (id, cls, x, y, text) => { const e = P.label(id, cls), c = 'lb ' + cls; if (e.dataset.c !== c) { e.className = c; e.dataset.c = c; } if (e.textContent !== text) e.textContent = text; e.dataset.noI18n = ''; return P.put(e, x, y); };
  const pair = (c, card, tok, nobles) => { const e = P.el('span', 'sp-col s' + c); e.append(P.el('i', 'sp-mc' + (c === GOLD ? ' crown' + (nobles ? '' : ' none') : card ? '' : ' none'), String(c === GOLD ? nobles : card)), P.el('i', 'sp-mt' + (tok ? '' : ' none'), String(tok))); return e; };
  function info() {
    if (!P.G || !st().bank.length) return; const s = st();
    s.players.forEach((p, i) => { P.plate(i).querySelector('.v').textContent = P.fill('{0}점', p.pts); if (i === P.me) return; const b = box[i], e = P.label('o' + i, 'sp-o'), l = P.el('span', 'sp-l'), key = p.hole.map(j => know(j) ?? 100 + Splendor.tierOf(j)).join() + '|' + b.w; e.classList.toggle('narrow', b.w < 130); e.style.width = b.w + 'px'; e.style.height = b.h + 'px'; for (const x of e.querySelectorAll('.sp-l')) x.remove(); e.dataset.noI18n = '';
      let q = e.querySelector('.sp-q'); if (!q || q.dataset.k !== key) { q?.remove(); q = P.el('span', 'sp-q'); q.dataset.k = key; const few = b.w < 150, cards = p.hole.slice(few ? -1 : -3).map(j => { const v = SplendorCards.picture(know(j) ?? 100 + Splendor.tierOf(j), P.wide ? 32 : few ? 19 : 22); v.style.width = (P.wide ? 32 : few ? 19 : 22) + 'px'; return v; }); q.append(...cards); if (few && p.hole.length > 1) q.append(P.el('b', '', String(p.hole.length))); e.append(q); }
      for (let c = 0; c < 6; c++) l.append(pair(c, p.bonus[c], p.tok[c], p.guests.length)); e.append(l); P.put(e, b.x, b.y); e.classList.toggle('off', p.folded); });
    for (let c = 0; c < 6; c++) { const b = bankAt(c), k = s.bank[c] - g.filter(x => x === c).length; put('e' + c, 'sp-slot s' + c, b.x, b.y, '').classList.toggle('no', !!s.bank[c]); put('b' + c, 'sp-n s' + c + (k ? '' : ' zero'), b.x, b.y + bw*.62, String(k));
      const a = mineAt(c), more = back ? 0 : g.filter(x => x === c).length, h = me().tok[c] - (back || []).filter(x => x === c).length + (back ? g.filter(x => x === c).length + (c === GOLD ? A.gold || 0 : 0) : 0);
      if (c < GOLD) { const t = put('m' + c, 'sp-tile s' + c + (me().bonus[c] ? '' : ' none'), a.x, a.card, String(me().bonus[c])); t.style.width = tw + 'px'; t.style.height = th + 'px'; }
      if (c === GOLD) { const t = put('nb', 'sp-crown', a.x, a.card, P.fill('귀족')); t.style.width = tw + 'px'; t.style.height = th + 'px'; t.classList.toggle('no', !!me().guests.length); }
      put('e' + (6 + c), 'sp-slot sp-mine s' + c, a.x, a.chip, '').classList.toggle('no', !!me().tok[c]); put('t' + c, 'sp-n sp-mine s' + c + (more ? ' up' : h + more ? '' : ' zero'), a.x, a.chip + mw*.62, String(h + more)); }
    { const k = sum(me().tok) + (back ? 0 : g.length), e = P.label('ten', 'sp-ten'); e.textContent = ''; e.dataset.noI18n = ''; e.append(P.el('b', k > 7 ? 'much' : '', P.fill('보석 {0}/10', k))); e.classList.toggle('no', !!back); P.put(e, plates[P.me].x + (P.wide ? 0 : 95), plates[P.me].y + (P.wide ? 54 : 0)); }
    { const q = sel && big(), end = q ? q.y + q.h/2 : 0; for (let c = 0; c < 6; c++) { const a = mineAt(c); for (const [id, y] of [['m' + c, a.card - th/2], ['e' + (6 + c), a.chip - 17], ['t' + c, a.chip], ...c === GOLD ? [['nb', a.card - th/2]] : []]) document.querySelector(`#felt [data-id="${id}"]`)?.classList.toggle('under', !!q && y < end); } }
    if (capAt) put('cap', 'sp-cap', capAt.x, capAt.y, P.fill('남은 보석'));
    for (let i = 0; i < 3; i++) { const q = holeAt(i), e = put('hs' + i, 'sp-hole', q.x, q.y, P.fill('찜')); e.style.width = hw + 'px'; e.style.height = hw*RT + 'px'; e.classList.toggle('no', me().hole[i] != null); }
    for (let t = 0; t < 3; t++) { const p = cardAt(t, -1); put('d' + t, 'sp-d', p.x, p.y + ch*.36, String(G().left(t))); for (let i = 0; i < 4; i++) { const j = s.show[t][i], q = cardAt(t, i); tick('k' + t + i, j, q.x + cw/2, q.y + ch/2); } }
    for (let i = 0; i < 3; i++) { const q = holeAt(i); tick('h' + i, me().hole[i] ?? null, q.x + hw/2, q.y + hw*RT/2); } document.getElementById('felt').classList.toggle('sp-big', sel?.j !== undefined); if (peek >= 0) look();
  }
  // a card I can pay has a tick at its corner
  function tick(id, j, x, y) { const e = put(id, 'sp-ok', x - (P.wide ? 13 : 9), y - (P.wide ? 13 : 9), '✓'); e.classList.toggle('no', j === null || !able(j)); }
  // what somebody else has, large: under each colour the stones and the cards, below them what is put by
  let seen = '';
  function look() {
    let e = document.getElementById('spSee'); if (peek < 0) { seen = ''; e?.remove(); return; } const p = st().players[peek], key = JSON.stringify([peek, p.tok, p.cards, p.guests, p.hole, p.hole.map(know), p.pts, W, H]); if (e && key === seen) return; seen = key; const fresh = !e; if (!e) { e = P.el('div', ''); e.id = 'spSee'; document.getElementById('felt').append(e); } e.className = fresh ? 'in' : ''; e.textContent = ''; e.dataset.noI18n = '';
    const w = Math.min(64, (Math.min(W, 520) - 76)/6), room = Math.max(60, H*.34), pic = (id, sq) => { const v = SplendorCards.picture(id, w); v.style.width = w + 'px'; v.style.height = w*(sq ? 1 : RT) + 'px'; return v; }, head = P.el('p', 'h'), cols = P.el('div', 'c'); head.append(P.el('b', '', P.name(peek)), P.el('b', 'p', P.fill('{0}점', p.pts)), P.el('small', '', P.fill('카드 {0}장', p.cards.length) + ' · ' + P.fill('보석 {0}/10', sum(p.tok))));
    for (let c = 0; c < 6; c++) { const l = c < 5 ? p.cards.filter(j => know(j) !== undefined && Splendor.CARDS[know(j)].c === c) : p.guests, col = P.el('div', p.tok[c] || l.length ? '' : 'none'), chip = P.el('span', 'sp-t s' + c), sq = c === 5, hgt = w*(sq ? 1 : RT), st1 = l.length < 2 ? 0 : Math.min(w*.46, (room - hgt)/(l.length - 1)); chip.innerHTML = SplendorCards.stone(c); chip.append(P.el('b', '', '×' + p.tok[c])); chip.classList.toggle('none', !p.tok[c]); col.append(chip); l.forEach((j, i) => { const v = pic(know(j), sq); if (i) v.style.marginTop = st1 - hgt + 'px'; col.append(v); }); cols.append(col); }
    e.append(head, cols); if (p.hole.length) { const r = P.el('div', 'k'); r.append(P.el('small', '', '찜한 카드'), ...p.hole.map(j => pic(know(j) ?? 100 + Splendor.tierOf(j)))); e.append(r); }
  }
  // ----- where a thing lies -----
  const mark = j => sel?.j === j ? [1, .82, .3] : guest?.includes(j) ? [.7, .5, 1] : null, able = j => !over && ready && !P.eye && G().phase !== 'over' && window.Fx?.hints.on !== false && !back && open(j) && know(j) !== undefined && !!G().price(P.me, know(j));
  // the chosen card stands large, near where it lay, with what it asks for and its buttons right under it
  function big() { const q = sel.j === undefined ? cardAt(sel.t, -1) : (() => { for (let t = 0; t < 3; t++) { const i = st().show[t].indexOf(sel.j); if (i >= 0) return cardAt(t, i); } return holeAt(Math.max(0, me().hole.indexOf(sel.j))); })(), w = sel.j === undefined ? cw : P.wide ? Math.min(190, Math.max(150, cw*1.4)) : Math.min(168, W*.44, (H - 250)/RT), h = w*RT, b = Math.max(w, sel.j === undefined ? 170 : 256), lim = (v, a, z) => Math.max(a, Math.min(z, v)); return sel.j === undefined ? { ...q, w, h, b, bx: lim(q.x, b/2 + 8, W - b/2 - 8) } : { x: lim(q.x, b/2 + 8, W - b/2 - 8), bx: lim(q.x, b/2 + 8, W - b/2 - 8), y: lim(q.y, (P.wide ? 74 : 66) + h/2, mineAt(0).card - th/2 - 112 - h/2), w, h, b }; }
  const open = j => st().show.some(l => l.includes(j)) || me().hole.includes(j);
  function spot(j) {
    const s = st(), f = know(j), up = f === undefined ? 0 : 1, bk = 100 + Splendor.tierOf(j) % 3, base = { face: f ?? 0, back: bk, up, rot: 0, alpha: 1, dim: 0, glow: mark(j) || (able(j) ? [.30, .95, .58] : null) }, up1 = hov === j ? 1.04 : 1; if (sel && sel.j === j && open(j)) { const b = big(); return { ...base, x: b.x, y: b.y, w: b.w, h: b.h, z: 64 }; }
    for (let t = 0; t < 3; t++) { const i = s.show[t].indexOf(j); if (i >= 0) return { ...base, ...cardAt(t, i), w: cw*up1, h: ch*up1, z: 3 }; }
    let i = s.guests.indexOf(j); if (i >= 0) return { ...base, ...nobleAt(i, s.guests.length), w: gw, h: gw, z: 3 };
    if (me().cards.includes(j) && f !== undefined) { const a = mineAt(Splendor.CARDS[f].c); return { ...base, x: a.x, y: a.card, w: tw*.6, h: tw*.6*RT, z: 2, alpha: 0, glow: null }; }
    i = me().guests.indexOf(j); if (i >= 0) { const a = mineAt(GOLD); return { ...base, x: a.x, y: a.card + (i - (me().guests.length - 1)/2)*tw*.3, w: tw, h: tw, z: 2 + i*.9, glow: null }; }
    i = me().hole.indexOf(j); if (i >= 0) return { ...base, ...holeAt(i), w: hw*up1, h: hw*RT*up1, z: 4 };
    for (let q = 0; q < n(); q++) if (q !== P.me && s.players[q].hole.includes(j)) return { ...base, x: box[q].x + box[q].w/2 - 22, y: plates[q].y, w: 22, h: 22*RT, z: 9, alpha: 0, glow: null };
    return null;
  }
  const home = (q, j) => q === P.me ? (c => c === undefined || c < 0 ? { ...plates[q] } : { x: mineAt(c).x, y: mineAt(c).card })(know(j) === undefined ? undefined : Splendor.CARDS[know(j)].c) : { x: plates[q].x, y: plates[q].y + 24 };
  function pile(ms) { for (let t = 0; t < 3; t++) { const l = Math.min(3, Math.ceil(G().left(t)/8)), p = cardAt(t, -1); for (let k = 0; k < 3; k++) { const id = 'd' + t + k; if (k < l) S.set(id, { x: p.x - k*1.3, y: p.y - k*1.6, w: cw, h: ch, z: k*1.5, up: 0, face: 0, back: 100 + t, rot: 0, glow: sel?.t === t && k === l - 1 ? [1, .82, .3] : null }, { ms }); else S.drop(id); } } }
  const chipAt = (c, w, k) => { if (w < 0) { const b = bankAt(c); return { x: b.x, y: b.y - k*(P.wide ? 3.4 : 2.6), w: bw, h: bw, z: 2 + k*5, alpha: 1 }; } if (w === P.me) { const a = mineAt(c); return { x: a.x, y: a.chip - k*2.2, w: mw, h: mw, z: 2 + k*4, alpha: 1 }; } return { x: plates[w].x, y: plates[w].y + 30, w: 15, h: 15, z: 8, alpha: 0 }; };
  function chips(ms, gap = 0) {
    const s = st(); let moved = 0; for (let c = 0; c < 6; c++) { const L = loc[c], want = q => q < 0 ? s.bank[c] : s.players[q].tok[c], all = sum(s.players.map(p => p.tok[c])) + s.bank[c]; while (L.length > all) S.drop('t' + c + '_' + --L.length); while (L.length < all) L.push(-1);
      const cnt = q => L.filter(x => x === q).length, who = [-1, ...P.seats.map((_, i) => i)], free = []; for (const q of who) for (let k = cnt(q) - want(q); k > 0; k--) { const i = L.lastIndexOf(q); L[i] = 99; free.push(i); } for (const q of who) for (let k = want(q) - cnt(q); k > 0; k--) L[free.pop()] = q;
      const at = {}; L.forEach((q, i) => { const k = at[q] = (at[q] ?? -1) + 1, id = 't' + c + '_' + i, to = { ...chipAt(c, q, k), kind: 1, face: CHIP[c], back: 103 + c, up: 1, rot: (i*7 % 5 - 2)*.13, glow: null }, lifted = q < 0 && g.includes(c) && k >= s.bank[c] - g.filter(x => x === c).length, gone = q === P.me && back?.includes(c) && k >= s.players[q].tok[c] - back.filter(x => x === c).length; if (lifted) { to.y -= P.wide ? 13 : 11; to.z += 30; to.glow = [1, .85, .4]; } if (gone) to.alpha = .25; const it = S.get(id), far = it && Math.hypot(it.x - to.x, it.y - to.y) > 60; S.set(id, to, { ms: far ? Math.max(ms, 320) : Math.min(ms, 160), delay: far ? gap*moved++ : 0, lift: far ? 60 : 0, order: far }); }); }
    return moved;
  }
  A.sync = (ms = 320, gap = 0) => {
    if (!P.G || !ready) return; if (sel && sel.j !== undefined && !open(sel.j)) { sel = null; P.bar(); } S.hush(peek >= 0 || sel?.j !== undefined ? .6 : 0); const s = st(), now = [...s.show.flat().filter(j => j !== null), ...s.guests, ...s.players.flatMap(p => p.hole), ...me().cards, ...me().guests], keep = new Set(now);
    for (const j of on) if (!keep.has(j)) { on.delete(j); const q = s.players.findIndex(p => p.cards.includes(j) || p.guests.includes(j)); if (q < 0) { S.drop('c' + j); continue; } S.drop('c' + j, { ...home(q, j), w: 24, h: 24*RT, alpha: 0, glow: null, z: 12 }, { ms: Math.max(ms, 460), lift: 70 }); }
    for (const j of now) { const to = spot(j), t = Splendor.tierOf(j), id = 'c' + j; on.add(j); if (S.has(id)) S.set(id, to, { ms, order: false }); else { const p = t < 3 ? cardAt(t, -1) : { x: W/2, y: -60 }; S.set(id, to, { from: { ...to, x: p.x, y: p.y, w: t < 3 ? cw : gw, h: t < 3 ? ch : gw, up: 0, alpha: 1, z: 9 }, ms: Math.max(ms, 380), lift: 30 }); } }
    pile(ms); chips(ms, gap); info();
  };
  A.deal = async plan => {
    over = false; peek = -1; look(); sel = guest = back = null; g = []; S.hush(0); S.clear(); on.clear(); loc.forEach(l => { l.length = 0; }); ready = true; info(); pile(0); chips(0);
    plan.forEach(([j], i) => { const to = { ...spot(j), glow: null }, t = Splendor.tierOf(j), p = t < 3 ? cardAt(t, -1) : { x: W/2, y: -60 }; on.add(j); S.set('c' + j, { ...to, up: 0 }, { from: { ...to, x: p.x, y: p.y, up: 0, z: 9 }, ms: 340, delay: i*45*P.scale, lift: 26 }); if (i % 2 === 0) setTimeout(() => P.sound('slide', to.x), i*45*P.scale); });
    await P.wait(plan.length*45 + 320); if (plan.some(([j]) => know(j) !== undefined)) P.sound('flip'); A.sync(340);
  };
  let lt = 0; A.learn = j => { if (!S.has('c' + j)) return; clearTimeout(lt); lt = setTimeout(() => A.sync(300), 40); };
  const clean = () => { sel = guest = back = null; g = []; };
  A.play = async ev => {
    for (const e of ev) {
      const at = e.p === undefined || e.p < 0 ? null : plates[e.p]; if (e.p === P.me) clean();
      if (e.k === 'laid') { A.sync(320); await P.wait(260); }
      if (e.k === 'take') { A.sync(420, 90); e.g.forEach((_, i) => setTimeout(() => P.sound('stone', at.x), i*90*P.scale)); await P.wait(560 + (e.back.length ? 160 : 0)); if (e.back.length && e.p !== P.me) P.bubble(e.p, P.fill('{0}개 돌려줌', e.back.length)); }
      if (e.k === 'keep') { P.sound('slide', at.x); A.sync(460); if (e.p !== P.me) P.bubble(e.p, e.open ? '찜했어요' : '더미에서 찜', 'cool'); await P.wait(520); if (e.gold) P.sound('stone', at.x); }
      if (e.k === 'buy') {
        const id = 'c' + e.j, far = e.p !== P.me, felt = document.getElementById('felt'); felt.classList.add('sp-fly'); if (S.has(id)) { const c = cardAt(1, 1.5), big = far ? 1.5 : 1.2, it = S.get(id); S.set(id, { ...(far ? { x: c.x, y: c.y } : { x: it.x, y: it.y }), w: cw*big, h: ch*big, up: 1, face: know(e.j) ?? 0, alpha: 1, glow: [1, .85, .4], z: 40 }, { ms: 260, lift: 30 }); }
        const s = st(); P.sound('pay'); chips(360, 40); await P.wait(far ? 620 : 300); felt.classList.remove('sp-fly'); const k = Splendor.CARDS[know(e.j)]; A.sync(460); if (k) S.ring(home(e.p, e.j).x, home(e.p, e.j).y, RGB[k.c], .7, 260, 700); P.sound('gem', at.x); if (k?.pts) P.bubble(e.p, '+' + k.pts, 'hot'); void s; await P.wait(420);
      }
      if (e.k === 'guest') { P.say('귀족이 왔어요', P.fill('{0} · 3점', P.name(e.p)), e.p === P.me ? 'good' : '', 1300); P.sound('noble'); A.sync(620); await P.wait(850); }
      if (e.k === 'final') { P.say('마지막 바퀴', P.fill('{0} 님이 15점에 닿았어요', P.name(e.p)), 'hot', 1700); P.sound('noble'); await P.wait(1100); }
      if (e.k === 'bad') { P.say('살 수 없는 카드예요', '', 'bad', 1200); P.sound('thud'); await P.wait(600); }
      if (e.k === 'pass') { P.bubble(e.p, '넘김'); await P.wait(260); }
      if (e.k === 'fold') { P.bubble(e.p, '나갔어요'); A.sync(300); await P.wait(300); }
      if (e.k === 'void') { P.say('카드를 다시 나눠요', P.left ? P.fill('{0} 님이 나갔어요', P.left) : '', 'soft', 2000); await P.wait(900); }
      if (e.k === 'over') await P.wait(400);
    } if (!ev.length) A.sync(160); info();
  };
  A.pace = () => 420 + Math.random()*360;
  A.turn = s => { const p = plates[s]; S.lamp(p.x + (s === P.me && !P.wide ? 110 : 0), p.y + 20, s === P.me ? [.55, .62, 1] : [.62, .38, 1], .5); if (s === P.me) { guest = back = null; g = []; } A.sync(200); moves(); };      // a card I was looking at stays open
  // ----- my turn: stones out of the bank, or a card -----
  const fits = () => { const have = st().bank.slice(0, 5).filter(x => x > 0).length; return g.length === 2 && g[0] === g[1] || g.length > 0 && g.length === Math.min(3, have) && new Set(g).size === g.length; };
  const bar = (...k) => { const b = P.bar(...k), r = guest || back ? A.bar : A.bank; if (sel) { const q = big(); Object.assign(b.style, { bottom: 'auto', top: q.y + q.h/2 + 8 + 'px', left: q.bx - q.b/2 + 'px', width: q.b + 'px', transform: 'none' }); } else Object.assign(b.style, { top: 'auto', bottom: r.bottom + 'px', left: r.left + 'px', width: r.width + 'px', transform: 'none' }); return b; }, cancel = () => P.button('취소', () => { clean(); A.sync(140); moves(); });
  let next = null; const send = a => { const add = a.k === 'take' ? a.g.length : a.k === 'keep' && st().bank[GOLD] > 0 ? 1 : 0, much = sum(me().tok) + add - 10; if (much > 0) { sel = null; next = a; back = []; back.need = much; A.gold = a.k === 'keep' ? add : 0; A.sync(140); return moves(); } go(a); }, go = a => { clean(); A.gold = 0; P.act(a); };
  function buy(j) { const k = Splendor.CARDS[know(j)], b = me().bonus.slice(); b[k.c]++; const l = st().guests.filter(x => know(x) !== undefined && Splendor.CARDS[know(x)].cost.every((q, c) => b[c] >= q)); if (l.length > 1) { sel = null; guest = l; next = { k: 'buy', j }; A.sync(140); return moves(); } go({ k: 'buy', j }); }
  // what a card asks for, colour by colour: how much of it I have, and red where it is not enough
  const price = id => { const r = P.el('p', 'sp-pay'); r.dataset.noI18n = ''; if (id !== undefined) Splendor.CARDS[id].cost.forEach((k, c) => { if (!k) return; const have = Math.min(k, me().bonus[c] + me().tok[c]), e = P.el('span', have < k ? 'few' : ''); e.innerHTML = SplendorCards.stone(c); e.append(P.el('b', '', have + '/' + k)); r.append(e); }); return r; };
  function moves() {
    if (!myTurn() || P.eye) { if (sel?.j !== undefined && !over) bar(price(know(sel.j))); return; } const s = st();
    if (guest) return bar(P.el('p', 'cp-note', '어느 귀족을 부를까요?'), cancel());
    if (back) { const left = back.need - back.length, b = P.button('돌려주기', () => go({ ...next, back: back.slice() }), 'primary'); b.disabled = left > 0; return bar(P.el('p', 'cp-note', left ? P.fill('10개까지 가질 수 있어요. 돌려줄 보석을 {0}개 누르세요', left) : '이대로 돌려줄까요?'), cancel(), b); }
    if (g.length) { const b = P.button('가져오기', () => send({ k: 'take', g: g.slice() }), 'primary'); b.disabled = !fits(); if (b.disabled) b.append(P.el('small', '', P.fill('{0}개 더 고르세요', Math.min(3, s.bank.slice(0, 5).filter(x => x > 0).length) - g.length))); return bar(b); }
    if (sel) {
      const id = sel.j === undefined ? undefined : know(sel.j), kids = [], kept = me().hole.includes(sel.j); if (id !== undefined) kids.push(price(id)); if (!kept) { const b = P.button('찜하기', () => send(sel.j === undefined ? { k: 'keep', t: sel.t } : { k: 'keep', j: sel.j })); b.append(P.el('small', '', me().hole.length > 2 ? '3장까지 돼요' : s.bank[GOLD] ? '황금 1개를 받아요' : '황금이 없어요')); b.disabled = me().hole.length > 2; kids.push(b); }
      if (id !== undefined) { const pay = G().price(P.me, id), b = P.button('사기', () => buy(sel.j), 'primary'); b.append(P.el('small', '', !pay ? '보석이 모자라요' : pay[GOLD] ? P.fill('황금 {0}개 사용', pay[GOLD]) : sum(pay) ? P.fill('보석 {0}개', sum(pay)) : '공짜')); b.disabled = !pay; kids.push(b); } return bar(...kids);
    }
    const stuck = !s.bank.slice(0, 5).some(x => x) && me().hole.length > 2 && ![...s.show.flat(), ...me().hole].some(j => j !== null && know(j) !== undefined && G().price(P.me, know(j))); if (stuck) return bar(P.button('넘기기', () => go({ k: 'pass' })));
    if (me().cards.length || sum(me().tok)) P.bar(); else bar(P.el('p', 'cp-note', '보석이나 카드를 누르세요'));      // said once, at the first turn
  }
  const near = (x, y, p, w, h = w) => Math.abs(x - p.x) < w/2 && Math.abs(y - p.y) < h/2, hit = (x, y) => { const id = S.pick(x, y, i => i[0] === 'c' && on.has(+i.slice(1)) && !me().cards.includes(+i.slice(1)) && !me().guests.includes(+i.slice(1)) && !st().players.some((p, q) => q !== P.me && p.hole.includes(+i.slice(1)))); if (id) return { j: +id.slice(1) }; for (let t = 0; t < 3; t++) if (near(x, y, cardAt(t, -1), cw + 6, ch + 6)) return { t }; for (let c = 0; c < 6; c++) { if (near(x, y, bankAt(c), bw + 12, bw + 18)) return { bank: c }; const a = mineAt(c); if (near(x, y, { x: a.x, y: a.chip }, 50, 40)) return { own: c }; } return null; };
  A.hover = (x, y, mouse) => { if (!mouse) return; const h = ready ? hit(x, y) : null, j = h?.j !== undefined && !st().guests.includes(h.j) ? h.j : null, act = ready && whose(x, y) >= 0 || myTurn() && (back ? h?.own !== undefined : guest ? guest.includes(h?.j) : j !== null || h?.t !== undefined || h?.bank !== undefined && h.bank < 5); document.body.style.cursor = act ? 'pointer' : ''; if (j !== hov) { hov = j; A.sync(110); } };
  // the cards somebody else has put by: a touch on them, or on the box, shows them large, the next one puts them back
  const whose = (x, y) => { for (let c = 0; c < 5; c++) { const a = mineAt(c); if (!back && !guest && near(x, y, { x: a.x, y: a.card }, tw + 8, th + 6)) return P.me; } return st().players.findIndex((p, q) => q !== P.me && box[q] && near(x, y, box[q], box[q].w + 4, box[q].h + 4)); };
  A.tap = (x, y) => {
    if (!ready) return; if (peek >= 0) { peek = -1; look(); return A.sync(240); } { const q = whose(x, y); if (q >= 0) { peek = q; if (sel) { sel = null; P.bar(); } P.sound('slide', x); A.sync(200); return moves(); } }
    const h = hit(x, y), s = st(); if (!myTurn()) { if (over) return; const j = h?.j !== undefined && open(h.j) && h.j !== sel?.j ? h.j : undefined; if (j === undefined && !sel) return; sel = j === undefined ? null : { j }; P.sound('slide', x); A.sync(150); if (!sel) P.bar(); return moves(); } if (!h) { if (sel || g.length) { sel = null; g = []; A.sync(120); moves(); } return; }
    if (guest) { if (guest.includes(h.j)) go({ ...next, v: h.j }); return; }
    if (back) { const c = h.own; if (c === undefined) return; const have = me().tok[c] + (next.k === 'take' ? next.g.filter(x => x === c).length : c === GOLD ? A.gold : 0) - back.filter(x => x === c).length; if (have > 0 && back.length < back.need) { back.push(c); P.sound('stone', x); } else { const need = back.need, i = back.lastIndexOf(c); if (i >= 0) { back.splice(i, 1); back.need = need; } } A.sync(120); return moves(); }
    if (h.bank !== undefined) {
      const c = h.bank; sel = null; if (c === GOLD) { g = []; A.sync(120); return bar(P.el('p', 'cp-note', '황금은 카드를 찜하면 받아요')); } const k = g.filter(q => q === c).length;
      if (k === 1 && g.length === 1 && s.bank[c] >= 4) g.push(c); else if (k) g = g.filter(q => q !== c); else if (!s.bank[c]) return; else if (g.length === 3 || g.length === 2 && g[0] === g[1]) { P.sound('thud'); return; } else g.push(c); P.sound('stone', x); A.sync(130); return moves();
    }
    if (h.own !== undefined || h.j !== undefined && s.guests.includes(h.j)) return; g = []; const same = sel && sel.j === h.j && sel.t === h.t; sel = same ? null : h; P.sound('slide', x); A.sync(130); moves();
  };
  A.key = e => { if (e.key === 'Escape' && peek >= 0) { peek = -1; look(); return A.sync(240); } if (e.key === 'Escape' && myTurn() && (sel || g.length || back || guest)) { clean(); A.sync(120); moves(); } }; A.end = () => { document.body.style.cursor = ''; };
  A.over = () => {
    over = true; peek = -1; look(); clean(); A.sync(400); const r = st().result, card = []; if (r.void) return { res: '', card: null }; const same = r.w < 0; if (!same) { S.lamp(plates[r.w].x, plates[r.w].y, RGB[5], .8); P.sound(r.w === P.me ? 'win' : 'lose'); }
    card.push(P.el('h2', '', same ? '비겼어요' : r.w === P.me ? '이겼어요' : P.fill('{0} 승리', P.name(r.w)))); const list = P.el('ul', 'cp-rank'); for (const i of r.order) { const li = P.el('li', i === P.me ? 'me' : ''), nm = P.el('span', '', P.name(i)); nm.dataset.noI18n = ''; li.append(nm, P.el('em', '', P.fill('카드 {0}장', st().players[i].cards.length)), P.el('span', i === r.w ? 'plus' : '', P.fill('{0}점', r.points[i]))); list.append(li); } card.push(list);
    return { res: r.w === P.me ? 'win' : same ? 'draw' : 'loss', card };
  };
  return A;
};
window.SplendorLobby = P => {
  const S = CardsScene, cx = P.W/2, cy = P.H/2, w = 84, h = w*RT; S.table({ x: cx - 2000, y: cy - 2000, w: 4000, h: 4000, r: 60 }); S.lamp(cx, cy, [.6, .4, 1], .6);
  const rows = [[86, 71, 80], [44, 53, 62], [7, 23, 31]]; rows.forEach((l, y) => l.forEach((c, x) => S.set('l' + y + x, { x: cx + (x - 1)*(w + 12), y: cy + (y - 1)*(h + 12) - 30, w, h, z: 2, face: c, back: 102 - y, up: 1, alpha: 1 }, { ms: 0 })));
  for (let c = 0; c < 6; c++) for (let k = 0; k < 4 + (c*3) % 3; k++) S.set('t' + c + k, { x: cx - 175 + c*70, y: cy + h*1.5 + 28, w: 50, h: 50, z: k*9.5, kind: 1, face: CHIP[c], back: 103 + c, up: 1, rot: (k*7 % 5 - 2)*.13, alpha: 1 }, { ms: 0 });
  let k = 0; return () => { const i = k++ % 9, y = i/3 | 0, t = 2 - y, from = [0, 40, 70][t], len = [40, 30, 20][t]; S.set('l' + y + i % 3, { up: -1 }, { ms: 950, lift: 80, ease: 'even', face: from + Math.floor(Math.random()*len), order: false }); };
};
})();
