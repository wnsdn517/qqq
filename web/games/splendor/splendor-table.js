// What a game of Splendor looks like on the table of cards-scene.js: the nobles, three rows of four cards with their piles, the stones in the bank, and below them what is mine: per colour the stones, and
// under them the cards I bought, laid over one another; the others stand above (on a computer at the left) in small numbers. window.SplendorTable (the table) and window.SplendorLobby (the start screen).
(() => {
'use strict';
const RT = 316/232, CHIP = [0, 2, 3, 1, 4, 5], GOLD = 5, RGB = [[.80, .86, 1.], [.16, .42, 1.], [.08, .74, .45], [1., .22, .24], [.40, .36, .62], [1., .72, .12]], sum = a => a.reduce((x, y) => x + y, 0);
window.SplendorTable = P => {
  const S = CardsScene, A = { quiet: true }, on = new Set(); let W, H, cw, ch, gw, bw, mw, hw, pw, low, cardAt, nobleAt, bankAt, mineAt, holeAt, boxAt = 0, plates = [], over = false, ready = false, sel = null, g = [], back = null, guest = null, hov = null, peek = -1, kept, U = 1;
  const G = () => P.G, st = () => P.G.state, n = () => P.seats.length, know = j => P.T?.know(j), me = () => st().players[P.me], myTurn = () => !over && ready && G().turn === P.me && G().phase === 'play';
  const loc = Array.from({ length: 6 }, () => []);      // where every single stone lies: -1 in the bank, else the seat
  A.layout = () => {
    W = A.W = P.W; H = P.H; S.table({ x: -400, y: -400, w: W + 800, h: H + 800, r: 30 }); const top = P.wide ? 74 : 60, others = Array.from({ length: n() - 1 }, (_, k) => (P.me + 1 + k) % n()), m = others.length, line = (k, len, gap) => (k - (len - 1)/2)*gap;
    if (P.wide) {
      const u = Math.min(1.25, (H - 74)/726); boxAt = 0; U = u; gw = 74*u; ch = Math.min(142*u, 150); cw = ch/RT; const cy = top + gw + 12 + ch/2, px = cw + 10, mid = W/2;
      cardAt = (t, i) => ({ x: mid + (i - 1.5 + .06)*px + (i < 0 ? -8 : 0), y: cy + (2 - t)*(ch + 8) }); nobleAt = (i, k) => ({ x: mid + line(i, k, gw + 10), y: top + gw/2 }); bw = 54*u; bankAt = c => ({ x: mid + 2.5*px + 62*u, y: top + gw + 26 + bw/2 + c*(3*(ch + 8) - bw - 10)/5 });
      const floor = cy + 2*(ch + 8) + ch/2; mw = 44*u; pw = Math.min(62*u, (H - floor - 62*u)/RT*.62); hw = Math.min(82*u, (H - floor - 24)/RT); mineAt = c => ({ x: mid + line(c, 6, 82*u), chip: floor + 32*u, top: floor + 58*u }); low = H - 10; holeAt = i => ({ x: Math.min(W - hw*2.7, mid + 3.55*px + hw*.2) + i*(hw + 8), y: H - 14 - hw*RT/2 });
      others.forEach((s, k) => { plates[s] = { x: Math.max(120, mid - 3.35*px - 50), y: top + 50 + k*(116 + 52*u) }; }); kept = (s, i) => ({ x: plates[s].x + (i - 1)*(52*U/RT + 6), y: plates[s].y + 90 + 26*U, w: 52*U/RT, h: 52*U, z: 4 }); plates[P.me] = { x: Math.max(100, mid - 3.2*px), y: floor + 50*u }; const bl = Math.max(14, plates[P.me].x - 110); A.bar = { bottom: 12, left: bl, width: Math.min(300, mineAt(0).x - pw/2 - 18 - bl) };
    } else {
      const free = H - top - 58 - 72 - 48 - 56 - 126 - 60, side = Math.min(W - 14, 440); ch = Math.max(66, Math.min(96, (free + 58)/3 - 4, (side - 16)/5*RT)); cw = ch/RT; gw = Math.max(38, Math.min(54, ch*.56)); const px = Math.min((side - cw)/4, cw + 8), y0 = top + 74 + gw + 6 + ch/2, mid = W/2;
      cardAt = (t, i) => ({ x: mid + (i - 1)*px, y: y0 + (2 - t)*(ch + 5) }); nobleAt = (i, k) => ({ x: mid + line(i, k, gw + 9), y: top + 74 + gw/2 }); const floor = y0 + 2*(ch + 5) + ch/2; bw = 42; bankAt = c => ({ x: mid + line(c, 6, side/6), y: floor + 32 });
      hw = 42; mw = 30; pw = Math.min(40, side/6 - 12); low = H - 66; const y1 = floor + 62; holeAt = i => ({ x: W/2 + side/2 - hw/2 - 4 - (2 - i)*(hw + 6), y: y1 + hw*RT/2 }); mineAt = c => ({ x: mid + line(c, 6, side/6), chip: y1 + hw*RT + 21, top: y1 + hw*RT + 39 });
      others.forEach((s, k) => { plates[s] = { x: W/2 + line(k, m, Math.min(W/m, 200)) - (m > 2 ? 18 : m > 1 ? 24 : 0), y: top + 16 }; }); { const tight = m > 2, w = tight ? 18 : 23; kept = (s, i) => ({ x: plates[s].x + (tight ? 57 : 63) + i*(tight ? 6.5 : 13), y: plates[s].y, w, h: w*RT, z: 4 + i*.6 }); boxAt = tight ? 18 : 0; } plates[P.me] = { x: W/2 - side/2 + 58, y: y1 + hw*RT/2 }; A.bar = { bottom: 8, left: 10, width: W - 20 };
    }
    document.getElementById('felt').style.setProperty('--say', (P.wide ? A.bar.left + A.bar.width/2 : W/2) + 'px'); P.seats.forEach((_, i) => { P.put(P.plate(i), plates[i].x, plates[i].y); }); info(); A.sync(0); if (myTurn()) moves();
  };
  // ----- the numbers -----
  const cell = (c, cards, stones) => { const e = P.el('span', 'spc s' + c); e.append(P.el('b', cards ? '' : 'no', cards ? String(cards) : ''), P.el('i', stones ? '' : 'no', stones ? String(stones) : '')); return e; }, put = (id, cls, x, y, text) => { const e = P.label(id, cls); if (e.textContent !== text) e.textContent = text; e.dataset.noI18n = ''; return P.put(e, x, y); };
  function info() {
    if (!P.G || !st().bank.length) return; const s = st();
    s.players.forEach((p, i) => { P.plate(i).querySelector('.v').textContent = P.fill('{0}점', p.pts); if (i === P.me) return; const e = P.label('o' + i, 'sp-o'); e.textContent = ''; e.dataset.noI18n = ''; for (let c = 0; c < 6; c++) e.append(c < 5 ? cell(c, p.bonus[c], p.tok[c]) : cell(c, 0, p.tok[c])); P.put(e, plates[i].x + boxAt, plates[i].y + (P.wide ? 52 : 38)); e.classList.toggle('off', p.folded); });
    for (let c = 0; c < 6; c++) { const b = bankAt(c), k = s.bank[c] - g.filter(x => x === c).length; put('b' + c, 'sp-n', b.x + bw*.5, b.y + bw*.36, String(k)).classList.toggle('no', !k); const a = mineAt(c), h = me().tok[c] - (back || []).filter(x => x === c).length + (back ? g.filter(x => x === c).length + (c === GOLD ? A.gold || 0 : 0) : 0);
      const l = c < 5 ? column(c).length : 0; put('m' + c, 'sp-n', a.x + pw*.5, a.top + (l - 1)*step(l) + (P.wide ? pw*RT*.86 : 13), String(l)).classList.toggle('no', l < 4); put('t' + c, 'sp-n', a.x + mw*.55, a.chip + mw*.36, String(h)).classList.toggle('no', !h); }
    { const k = sum(me().tok); put('ten', 'sp-ten', plates[P.me].x + (P.wide ? 92 : 84), plates[P.me].y, k + ' / 10').classList.toggle('no', k < 8); } for (let t = 0; t < 3; t++) { const p = cardAt(t, -1); put('d' + t, 'sp-d', p.x, p.y + ch*.36, String(G().left(t))); }
  }
  // ----- where a thing lies -----
  // the cards I bought lie under the stones of their colour, each a little lower than the one before, as far as there is room
  const column = c => me().cards.filter(j => know(j) !== undefined && Splendor.CARDS[know(j)].c === c), step = l => l < 2 ? 0 : Math.max(3, Math.min(pw*.42, (low - mineAt(0).top - (P.wide ? pw*RT : 20))/(l - 1)));
  const mark = j => sel?.j === j ? [1, .82, .3] : guest?.includes(j) ? [.7, .5, 1] : null, able = j => myTurn() && window.Fx?.hints.on !== false && !back && know(j) !== undefined && !!G().price(P.me, know(j));
  function spot(j) {
    const s = st(), f = know(j), up = f === undefined ? 0 : 1, bk = 100 + Splendor.tierOf(j) % 3, base = { face: f ?? 0, back: bk, up, rot: 0, alpha: 1, dim: 0, glow: mark(j) || (able(j) ? [.42, .46, .62] : null) }, big = sel?.j === j ? 1.08 : hov === j ? 1.04 : 1;
    for (let t = 0; t < 3; t++) { const i = s.show[t].indexOf(j); if (i >= 0) return { ...base, ...cardAt(t, i), w: cw*big, h: ch*big, z: sel?.j === j ? 22 : 3 }; }
    let i = s.guests.indexOf(j); if (i >= 0) return { ...base, ...nobleAt(i, s.guests.length), w: gw, h: gw, z: 3 };
    if (me().cards.includes(j) && f !== undefined) { const c = Splendor.CARDS[f].c, l = column(c), k = l.indexOf(j), a = mineAt(c); return { ...base, x: a.x, y: a.top + pw*RT/2 + k*step(l.length), w: pw, h: pw*RT, z: 2 + k*.9, glow: null }; }
    i = me().guests.indexOf(j); if (i >= 0) { const a = mineAt(GOLD); return { ...base, x: a.x, y: a.top + pw/2 + i*pw*.55, w: pw, h: pw, z: 2 + i*.9, glow: null }; }
    i = me().hole.indexOf(j); if (i >= 0) return { ...base, ...holeAt(i), w: hw*big, h: hw*RT*big, z: sel?.j === j ? 22 : 4 };
    for (let q = 0; q < n(); q++) if (q !== P.me && s.players[q].hole.includes(j)) { const k = s.players[q].hole.indexOf(j), l = s.players[q].hole.length, b = Math.min(cw*1.35, (Math.min(W, 520) - 40)/3); return { ...base, ...(peek === q ? { x: W/2 + (k - (l - 1)/2)*(b + 10), y: H/2 - 40, w: b, h: b*RT, z: 60 + k } : kept(q, k)), glow: null }; }
    return null;
  }
  const home = (q, j) => q === P.me ? (c => c === undefined || c < 0 ? { ...plates[q] } : { x: mineAt(c).x, y: mineAt(c).top + pw*RT/2 })(know(j) === undefined ? undefined : Splendor.CARDS[know(j)].c) : { x: plates[q].x, y: plates[q].y + 24 };
  function pile(ms) { for (let t = 0; t < 3; t++) { const l = Math.min(3, Math.ceil(G().left(t)/8)), p = cardAt(t, -1); for (let k = 0; k < 3; k++) { const id = 'd' + t + k; if (k < l) S.set(id, { x: p.x - k*1.3, y: p.y - k*1.6, w: cw, h: ch, z: k*1.5, up: 0, face: 0, back: 100 + t, rot: 0, glow: sel?.t === t && k === l - 1 ? [1, .82, .3] : null }, { ms }); else S.drop(id); } } }
  const chipAt = (c, w, k) => { if (w < 0) { const b = bankAt(c); return { x: b.x, y: b.y - k*(P.wide ? 3.4 : 2.6), w: bw, h: bw, z: 2 + k*5, alpha: 1 }; } if (w === P.me) { const a = mineAt(c); return { x: a.x, y: a.chip - k*2.2, w: mw, h: mw, z: 2 + k*4, alpha: 1 }; } return { x: plates[w].x, y: plates[w].y + 30, w: 15, h: 15, z: 8, alpha: 0 }; };
  function chips(ms, gap = 0) {
    const s = st(); let moved = 0; for (let c = 0; c < 6; c++) { const L = loc[c], want = q => q < 0 ? s.bank[c] : s.players[q].tok[c], all = sum(s.players.map(p => p.tok[c])) + s.bank[c]; while (L.length > all) S.drop('t' + c + '_' + --L.length); while (L.length < all) L.push(-1);
      const cnt = q => L.filter(x => x === q).length, who = [-1, ...P.seats.map((_, i) => i)], free = []; for (const q of who) for (let k = cnt(q) - want(q); k > 0; k--) { const i = L.lastIndexOf(q); L[i] = 99; free.push(i); } for (const q of who) for (let k = want(q) - cnt(q); k > 0; k--) L[free.pop()] = q;
      const at = {}; L.forEach((q, i) => { const k = at[q] = (at[q] ?? -1) + 1, id = 't' + c + '_' + i, to = { ...chipAt(c, q, k), kind: 1, face: CHIP[c], back: 103 + c, up: 1, rot: (i*7 % 5 - 2)*.13, glow: null }, lifted = q < 0 && g.includes(c) && k >= s.bank[c] - g.filter(x => x === c).length, gone = q === P.me && back?.includes(c) && k >= s.players[q].tok[c] - back.filter(x => x === c).length; if (lifted) { to.y -= P.wide ? 13 : 11; to.z += 30; to.glow = [1, .85, .4]; } if (gone) to.alpha = .25; const it = S.get(id), far = it && Math.hypot(it.x - to.x, it.y - to.y) > 60; S.set(id, to, { ms: far ? Math.max(ms, 320) : Math.min(ms, 160), delay: far ? gap*moved++ : 0, lift: far ? 60 : 0, order: far }); }); }
    return moved;
  }
  A.sync = (ms = 320, gap = 0) => {
    if (!P.G || !ready) return; const s = st(), now = [...s.show.flat().filter(j => j !== null), ...s.guests, ...s.players.flatMap(p => p.hole), ...me().cards, ...me().guests], keep = new Set(now);
    for (const j of on) if (!keep.has(j)) { on.delete(j); const q = s.players.findIndex(p => p.cards.includes(j) || p.guests.includes(j)); if (q < 0) { S.drop('c' + j); continue; } S.drop('c' + j, { ...home(q, j), w: 24, h: 24*RT, alpha: 0, glow: null, z: 12 }, { ms: Math.max(ms, 460), lift: 70 }); }
    for (const j of now) { const to = spot(j), t = Splendor.tierOf(j), id = 'c' + j; on.add(j); if (S.has(id)) S.set(id, to, { ms, order: false }); else { const p = t < 3 ? cardAt(t, -1) : { x: W/2, y: -60 }; S.set(id, to, { from: { ...to, x: p.x, y: p.y, w: t < 3 ? cw : gw, h: t < 3 ? ch : gw, up: 0, alpha: 1, z: 9 }, ms: Math.max(ms, 380), lift: 30 }); } }
    pile(ms); chips(ms, gap); info();
  };
  A.deal = async plan => {
    over = false; peek = -1; sel = guest = back = null; g = []; S.hush(0); S.clear(); on.clear(); loc.forEach(l => { l.length = 0; }); ready = true; info(); pile(0); chips(0);
    plan.forEach(([j], i) => { const to = { ...spot(j), glow: null }, t = Splendor.tierOf(j), p = t < 3 ? cardAt(t, -1) : { x: W/2, y: -60 }; on.add(j); S.set('c' + j, { ...to, up: 0 }, { from: { ...to, x: p.x, y: p.y, up: 0, z: 9 }, ms: 340, delay: i*45*P.scale, lift: 26 }); if (i % 2 === 0) setTimeout(() => P.sound('slide', to.x), i*45*P.scale); });
    await P.wait(plan.length*45 + 320); if (plan.some(([j]) => know(j) !== undefined)) P.sound('flip'); A.sync(340);
  };
  let lt = 0; A.learn = j => { if (!S.has('c' + j)) return; clearTimeout(lt); lt = setTimeout(() => A.sync(300), 40); };
  const clean = () => { sel = guest = back = null; g = []; };
  A.play = async ev => {
    if (peek >= 0) { peek = -1; S.hush(0); }
    for (const e of ev) {
      const at = e.p === undefined || e.p < 0 ? null : plates[e.p]; if (e.p === P.me) clean();
      if (e.k === 'laid') { A.sync(320); await P.wait(260); }
      if (e.k === 'take') { A.sync(420, 90); e.g.forEach((_, i) => setTimeout(() => P.sound('stone', at.x), i*90*P.scale)); await P.wait(560 + (e.back.length ? 160 : 0)); if (e.back.length && e.p !== P.me) P.bubble(e.p, P.fill('{0}개 돌려줌', e.back.length)); }
      if (e.k === 'keep') { P.sound('slide', at.x); A.sync(460); if (e.p !== P.me) P.bubble(e.p, e.open ? '찜했어요' : '더미에서 찜', 'cool'); await P.wait(520); if (e.gold) P.sound('stone', at.x); }
      if (e.k === 'buy') {
        const id = 'c' + e.j, far = e.p !== P.me; if (S.has(id)) { const c = cardAt(1, 1.5), big = far ? 1.5 : 1.2, it = S.get(id); S.set(id, { ...(far ? { x: c.x, y: c.y } : { x: it.x, y: it.y }), w: cw*big, h: ch*big, up: 1, face: know(e.j) ?? 0, alpha: 1, glow: [1, .85, .4], z: 40 }, { ms: 260, lift: 30 }); }
        const s = st(); P.sound('pay'); chips(360, 40); await P.wait(far ? 620 : 300); const k = Splendor.CARDS[know(e.j)]; A.sync(460); if (k) S.ring(home(e.p, e.j).x, home(e.p, e.j).y, RGB[k.c], .7, 260, 700); P.sound('gem', at.x); if (k?.pts) P.bubble(e.p, '+' + k.pts, 'hot'); void s; await P.wait(420);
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
  A.turn = s => { const p = plates[s]; S.lamp(p.x + (s === P.me && !P.wide ? 110 : 0), p.y + 20, s === P.me ? [.55, .62, 1] : [.62, .38, 1], .5); if (s === P.me) clean(); A.sync(200); if (s === P.me) moves(); };
  // ----- my turn: stones out of the bank, or a card -----
  const fits = () => { const have = st().bank.slice(0, 5).filter(x => x > 0).length; return g.length === 2 && g[0] === g[1] || g.length > 0 && g.length === Math.min(3, have) && new Set(g).size === g.length; };
  const bar = (...k) => { const b = P.bar(...k); Object.assign(b.style, { bottom: `max(${A.bar.bottom}px, env(safe-area-inset-bottom))`, left: A.bar.left + 'px', width: A.bar.width + 'px', transform: 'none' }); return b; }, cancel = () => P.button('취소', () => { clean(); A.sync(140); moves(); });
  let next = null; const send = a => { const add = a.k === 'take' ? a.g.length : a.k === 'keep' && st().bank[GOLD] > 0 ? 1 : 0, much = sum(me().tok) + add - 10; if (much > 0) { next = a; back = []; back.need = much; A.gold = a.k === 'keep' ? add : 0; A.sync(140); return moves(); } go(a); }, go = a => { clean(); A.gold = 0; P.act(a); };
  function buy(j) { const k = Splendor.CARDS[know(j)], b = me().bonus.slice(); b[k.c]++; const l = st().guests.filter(x => know(x) !== undefined && Splendor.CARDS[know(x)].cost.every((q, c) => b[c] >= q)); if (l.length > 1) { guest = l; next = { k: 'buy', j }; A.sync(140); return moves(); } go({ k: 'buy', j }); }
  function moves() {
    if (!myTurn()) return; const s = st();
    if (guest) return bar(P.el('p', 'cp-note', '어느 귀족을 부를까요?'), cancel());
    if (back) { const left = back.need - back.length, b = P.button('돌려주기', () => go({ ...next, back: back.slice() }), 'primary'); b.disabled = left > 0; return bar(P.el('p', 'cp-note', left ? P.fill('10개까지 가질 수 있어요. 돌려줄 보석을 {0}개 누르세요', left) : '이대로 돌려줄까요?'), cancel(), b); }
    if (g.length) { const b = P.button('가져오기', () => send({ k: 'take', g: g.slice() }), 'primary'); b.disabled = !fits(); return bar(b); }
    if (sel) {
      const id = sel.j === undefined ? undefined : know(sel.j), kids = [], kept = me().hole.includes(sel.j); if (!kept) { const b = P.button('찜하기', () => send(sel.j === undefined ? { k: 'keep', t: sel.t } : { k: 'keep', j: sel.j })); b.append(P.el('small', '', me().hole.length > 2 ? '3장까지 돼요' : s.bank[GOLD] ? '황금 1개를 받아요' : '황금이 없어요')); b.disabled = me().hole.length > 2; kids.push(b); }
      if (id !== undefined) { const pay = G().price(P.me, id), b = P.button('사기', () => buy(sel.j), 'primary'); b.append(P.el('small', '', !pay ? '보석이 모자라요' : pay[GOLD] ? P.fill('황금 {0}개 사용', pay[GOLD]) : sum(pay) ? P.fill('보석 {0}개', sum(pay)) : '공짜')); b.disabled = !pay; kids.push(b); } return bar(...kids);
    }
    const stuck = !s.bank.slice(0, 5).some(x => x) && me().hole.length > 2 && ![...s.show.flat(), ...me().hole].some(j => j !== null && know(j) !== undefined && G().price(P.me, know(j))); if (stuck) return bar(P.button('넘기기', () => go({ k: 'pass' })));
    if (me().cards.length || sum(me().tok)) P.bar(); else bar(P.el('p', 'cp-note', '보석이나 카드를 누르세요'));      // said once, at the first turn
  }
  const near = (x, y, p, w, h = w) => Math.abs(x - p.x) < w/2 && Math.abs(y - p.y) < h/2, hit = (x, y) => { const id = S.pick(x, y, i => i[0] === 'c' && on.has(+i.slice(1)) && !me().cards.includes(+i.slice(1)) && !me().guests.includes(+i.slice(1)) && !st().players.some((p, q) => q !== P.me && p.hole.includes(+i.slice(1)))); if (id) return { j: +id.slice(1) }; for (let t = 0; t < 3; t++) if (near(x, y, cardAt(t, -1), cw + 6, ch + 6)) return { t }; for (let c = 0; c < 6; c++) { if (near(x, y, bankAt(c), bw + 12, bw + 18)) return { bank: c }; const a = mineAt(c); if (near(x, y, { x: a.x, y: a.chip }, 50, 40)) return { own: c }; } return null; };
  A.hover = (x, y, mouse) => { if (!mouse) return; const h = ready ? hit(x, y) : null, j = h?.j !== undefined && !st().guests.includes(h.j) ? h.j : null, act = myTurn() && (back ? h?.own !== undefined : guest ? guest.includes(h?.j) : j !== null || h?.t !== undefined || h?.bank !== undefined && h.bank < 5); document.body.style.cursor = act ? 'pointer' : ''; if (j !== hov) { hov = j; A.sync(110); } };
  // the cards somebody else has put by: a touch on them, or on the box, shows them large, the next one puts them back
  const whose = (x, y) => st().players.findIndex((p, q) => q !== P.me && p.hole.length && Math.abs(x - plates[q].x - boxAt) < (P.wide ? 100 : 66) + (P.wide || boxAt ? 0 : 34) && y > plates[q].y - 24 && y < plates[q].y + (P.wide ? 92 + 52*U : 58));
  A.tap = (x, y) => {
    if (!ready) return; if (peek >= 0) { peek = -1; S.hush(0); return A.sync(240); } { const q = whose(x, y); if (q >= 0) { peek = q; P.sound('slide', x); S.hush(.6); return A.sync(280); } }
    if (!ready || !myTurn()) return; const h = hit(x, y), s = st(); if (!h) { if (sel || g.length) { sel = null; g = []; A.sync(120); moves(); } return; }
    if (guest) { if (guest.includes(h.j)) go({ ...next, v: h.j }); return; }
    if (back) { const c = h.own; if (c === undefined) return; const have = me().tok[c] + (next.k === 'take' ? next.g.filter(x => x === c).length : c === GOLD ? A.gold : 0) - back.filter(x => x === c).length; if (have > 0 && back.length < back.need) { back.push(c); P.sound('stone', x); } else { const need = back.need, i = back.lastIndexOf(c); if (i >= 0) { back.splice(i, 1); back.need = need; } } A.sync(120); return moves(); }
    if (h.bank !== undefined) {
      const c = h.bank; sel = null; if (c === GOLD) { g = []; A.sync(120); return bar(P.el('p', 'cp-note', '황금은 카드를 찜하면 받아요')); } const k = g.filter(q => q === c).length;
      if (k === 1 && g.length === 1 && s.bank[c] >= 4) g.push(c); else if (k) g = g.filter(q => q !== c); else if (!s.bank[c]) return; else if (g.length === 3 || g.length === 2 && g[0] === g[1]) { P.sound('thud'); return; } else g.push(c); P.sound('stone', x); A.sync(130); return moves();
    }
    if (h.own !== undefined || h.j !== undefined && s.guests.includes(h.j)) return; g = []; const same = sel && sel.j === h.j && sel.t === h.t; sel = same ? null : h; P.sound('slide', x); A.sync(130); moves();
  };
  A.key = e => { if (e.key === 'Escape' && myTurn() && (sel || g.length || back || guest)) { clean(); A.sync(120); moves(); } }; A.end = () => { document.body.style.cursor = ''; };
  A.over = () => {
    over = true; clean(); A.sync(400); const r = st().result, card = []; if (r.void) return { res: '', card: null }; const same = r.w < 0; if (!same) { S.lamp(plates[r.w].x, plates[r.w].y, RGB[5], .8); P.sound(r.w === P.me ? 'win' : 'lose'); }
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
