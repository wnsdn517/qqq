// What Dobble looks like: round cards as large as the window allows, drawn by the page itself so that every picture is sharp, over the moving ground of cards-scene.js. The middle card above (on a computer at the
// left), mine below; with the poisoned gift the others' cards above and the middle one below. A touch counts when the finger comes down. window.DobbleTable (the table) and window.DobbleLobby (the start screen).
(() => {
'use strict';
window.DobbleTable = P => {
  const S = CardsScene, C = DobbleCards, A = { quiet: true }, plates = [], at = {}; let W, H, over = false, ready = false, open = false, lock = 0, openAt = 0, sent = -1, nums = [], shown = {}, mode;
  const G = () => P.G, st = () => P.G.state, n = () => P.seats.length, felt = document.getElementById('felt'), id = j => j === undefined || j < 0 ? undefined : G().face(j), gift = () => mode === 'gift', still = matchMedia('(prefers-reduced-motion: reduce)');
  const others = () => Array.from({ length: n() - 1 }, (_, k) => (P.me + 1 + k) % n()), roles = () => gift() ? ['mid', ...others().map(s => 'o' + s)] : ['mid', 'me'], place = r => r === 'mid' ? st().mid : r === 'me' ? G().up(P.me) : G().up(+r.slice(1));
  A.layout = () => {
    W = A.W = P.W; H = P.H; mode = G().mode; S.table({ x: -400, y: -400, w: W + 800, h: H + 800, r: 30 }); const top = P.wide ? 76 : 62, l = others(), m = l.length, row = (k, len, y, w) => ({ x: W/2 + (k - (len - 1)/2)*w, y });
    if (gift()) {
      const cols = P.wide ? m : m < 2 ? 1 : m < 5 ? 2 : 3, rows = Math.ceil(m/cols), room = H - top - 24, md = Math.min(W - 36, P.wide ? room*.50 : room*(rows > 1 ? .42 : .47), 440), h = room - md - 26, d = Math.min((W - 20)/cols - 12, h/rows - 40, 300);
      l.forEach((s, k) => { const r = Math.floor(k/cols), len = Math.min(cols, m - r*cols), p = row(k % cols, len, top + 34 + r*(d + 40), Math.min((W - 12)/cols, d + (P.wide ? 60 : 14))); plates[s] = { x: p.x, y: top + 14 + r*(d + 40) }; at['o' + s] = { x: p.x, y: p.y + d/2 + 2, d }; });
      at.mid = { x: W/2, y: H - 16 - md/2, d: md }; plates[P.me] = { x: P.wide ? W/2 - md/2 - 90 : 52, y: P.wide ? H - 60 : H - 30 }; A.left = { x: P.wide ? W/2 + md/2 + 70 : W - 44, y: plates[P.me].y };
    } else {
      const two = !P.wide && m > 4, up = two ? 88 : 46; l.forEach((s, k) => { const c = two ? Math.ceil(m/2) : m, r = Math.floor(k/c), len = r ? m - c : c; plates[s] = row(k % c, len, top + 16 + r*44, Math.min(W/len, 200)); }); const roof = top + up;
      if (P.wide) { const d = Math.min(H - roof - 60, W*.40, 560), y = roof + 14 + (H - roof - 14)/2 - 8; at.mid = { x: W/2 - d/2 - 26, y, d }; at.me = { x: W/2 + d/2 + 26, y, d }; plates[P.me] = { x: W/2 + d + 26, y: y + d/2 - 10 }; A.left = { x: W/2 - d - 26, y: y + d/2 - 10 }; }
      else { const d = Math.min(W - 20, (H - roof - 30)/2); at.mid = { x: W/2, y: roof + 8 + d/2, d }; at.me = { x: W/2, y: roof + 18 + d*1.5, d }; plates[P.me] = { x: 54, y: roof + 13 + d }; A.left = { x: W - 40, y: roof + 13 + d }; }
    }
    seat(true); felt.style.setProperty('--sy', (gift() ? at.mid.y : P.wide ? at.mid.y : roofline()) + 'px'); info(); A.sync(0);
  };
  // a long name must not run off the edge
  let seated = ''; function seat(anew) { const l = P.seats.map((_, i) => P.plate(i)), key = l.map(e => (e.querySelector('.v')?.textContent || '').length).join(); if (!anew && key === seated) return; seated = key; const w = l.map(e => e.offsetWidth/2 + 8); l.forEach((e, i) => P.put(e, Math.max(w[i], Math.min(W - w[i], plates[i].x)), plates[i].y)); }      // measured only when the length has changed, and all before any is moved
  const roofline = () => (at.mid.y + at.me.y)/2;
  // ----- a card -----
  function fill(e, c) { if (e.dataset.c === String(c)) return; e.dataset.c = c; const f = e.querySelector('.fr'); f.textContent = ''; if (c === undefined) return; for (const o of C.lay(c)) { const i = document.createElement('i'), s = o.r*100; i.dataset.y = o.y; i.style.cssText = `left:${50 + o.x*50}%;top:${50 + o.z*50}%;width:${s}%;height:${s}%;--t:${o.t}deg;background-position:${o.y % 8*100/7}% ${(o.y >> 3)*100/7}%`; f.append(i); } }
  function disc(key, p) { let e = felt.querySelector(`[data-id="d-${key}"]`); if (!e) { e = P.label('d-' + key, 'dsc ' + key.replace(/\d+/, '')); e.innerHTML = '<div class="in"><div class="bk"></div><div class="fr"></div></div>'; } P.put(e, p.x, p.y); e.style.width = e.style.height = p.d + 'px'; return e; }
  // what lies on the table now; only at the start do the cards turn over, after that every card lies open
  A.sync = () => {
    if (!P.G || !ready) return; for (const r of roles()) { const j = place(r), c = id(j), e = disc(r, at[r]); e.classList.toggle('none', j === undefined || j < 0); if (c === undefined) continue; const seen = e.classList.contains('up'); fill(e, c); if (shown[r] !== c) { shown[r] = c; e.querySelectorAll('.hit').forEach(x => x.classList.remove('hit')); if (still.matches || P.still || seen) e.classList.add('up'); else { e.classList.remove('up'); void e.offsetWidth; e.classList.add('up'); } } else e.classList.add('up'); } info();
  };
  function info() { if (!P.G || !st().players.length) return; P.seats.forEach((_, i) => { P.plate(i).querySelector('.v').textContent = P.fill('{0}장', nums[i] ?? st().players[i].num); }); seat(); const k = G().left(), e = P.label('rest', 'rest'); if (at.mid) disc('mid', at.mid).style.setProperty('--pp', mode === 'well' ? 1 : (.12 + k/52*.95).toFixed(2)); e.dataset.noI18n = ''; e.textContent = k; e.hidden = !k; P.put(e, A.left.x, A.left.y); }
  A.deal = async () => { over = false; ready = true; open = false; sent = -1; shown = {}; nums = st().players.map(p => p.num); mode = G().mode; felt.querySelectorAll('.dsc').forEach(e => e.remove()); A.layout(); P.sound('slide'); await P.wait(320); };
  A.learn = () => { };
  const mark = (r, y, cls) => disc(r, at[r]).querySelector(`i[data-y="${y}"]`)?.classList.add(cls);
  // the card goes to where it belongs, as a copy; the table below already shows what comes next
  function fly(from, to, c, ms) { const e = disc('fly' + Math.random().toString(36).slice(2, 7), from); fill(e, c); e.classList.add('up', 'fly'); const k = to.d/from.d; e.animate([{ transform: 'translate(-50%,-50%) scale(1)' }, { transform: `translate(calc(-50% + ${(to.x - from.x)*.5}px), calc(-50% + ${(to.y - from.y)*.5 - 26}px)) scale(${(1 + k)/2*1.06})`, offset: .5 }, { transform: `translate(calc(-50% + ${to.x - from.x}px), calc(-50% + ${to.y - from.y}px)) scale(${k})`, opacity: to.d < 60 ? 0 : 1 }], { duration: ms, easing: 'cubic-bezier(.5,0,.2,1)', fill: 'forwards' }); setTimeout(() => e.remove(), ms + 30); }
  A.play = async ev => {
    for (const e of ev) {
      if (e.k === 'show') { if (e.first && !P.still) { P.say(gift() ? '가운데 카드와 같은 그림을 남의 카드에서 찾아 누르세요' : '두 카드에 똑같이 있는 그림을 누르세요', '', 'soft', 1150); await P.wait(1150); for (const x of ['3', '2', '1']) { P.say(x, '', 'cnt', 400); P.sound('tick'); await P.wait(420); } P.unlabel('say'); P.sound('go'); } else P.sound('flip'); A.sync(); await P.wait(e.first ? 240 : 70); }
      if (e.k === 'hit') {
        open = false; const me = e.p === P.me && !P.eye, src = gift() ? 'o' + e.to : 'me', mine = gift() ? e.to !== P.me : e.p === P.me, cm = id(e.mid), cu = id(e.up); if (P.still) continue;
        mark('mid', e.y, 'hit'); if (mine) mark(src, e.y, 'hit'); P.plate(e.p).classList.add('got'); setTimeout(() => P.plate(e.p).classList.remove('got'), 700); P.sound(me ? 'good' : 'other', plates[e.p].x); S.ring(at.mid.x, at.mid.y, me ? [1, .82, .24] : [.6, .7, 1], .8, at.mid.d*1.5, 700);
        if (gift()) { P.bubble(e.to, e.to === P.me ? '받았어요' : '선물', e.to === P.me ? 'hot' : ''); if (e.to === P.me) P.sound('ouch'); } else if (!me) P.bubble(e.p, '찾았다!', 'cool');
        await P.wait(me ? 260 : 320); nums = st().players.map(p => p.num); const small = { ...plates[e.to], d: 34 }, home = mine ? at[src] : small;
        if (mode === 'well') { shown.mid = cu; fly(home, at.mid, cu, 230); if (mine) { fill(disc('me', at.me)); shown.me = undefined; } await P.wait(210); fill(disc('mid', at.mid), cu); disc('mid', at.mid).querySelectorAll('.hit').forEach(x => x.classList.remove('hit')); }
        else { fill(disc('mid', at.mid)); shown.mid = undefined; fly(at.mid, home, cm, 230); await P.wait(210); if (mine) { shown[src] = cm; fill(disc(src, at[src]), cm); disc(src, at[src]).classList.add('up'); } }
        info(); P.sound('slide', home.x);
      }
      if (e.k === 'void') { P.say('카드를 다시 나눠요', P.left ? P.fill('{0} 님이 나갔어요', P.left) : '', 'soft', 2000); await P.wait(900); }
      if (e.k === 'over') { A.sync(); await P.wait(500); }
    }
  };
  A.turn = () => { nums = st().players.map(p => p.num); open = true; openAt = performance.now(); if (sent !== st().mid) { sent = -1; lock = Math.min(lock, performance.now() + 200); } A.sync(); P.bar(); };
  // ----- the finger -----
  function under(x, y) { let best = null; for (const r of roles()) { const p = at[r], c = shown[r]; if (c === undefined || Math.hypot(x - p.x, y - p.y) > p.d/2 + 6) continue; for (const o of C.lay(c)) { const d = C.away(o, (x - p.x)*2/p.d, (y - p.y)*2/p.d)*p.d/2; if (d < 16 && (!best || d < best.d)) best = { d, y: o.y, r }; } } return best; }
  A.down = (x, y) => {
    if (!ready || over || !open || P.eye || !G().race || sent === st().mid || performance.now() < lock) return; const h = under(x, y); if (!h) return; const a = { k: 'hit', c: st().mid, y: h.y };
    if (gift()) { const l = h.r === 'mid' ? others().filter(s => Dobble.CARDS[id(G().up(s))].includes(h.y)).sort((p, q) => st().players[p].num - st().players[q].num) : [+h.r.slice(1)]; a.to = l[0]; }
    if (G().can(P.me, a)) { sent = st().mid; mark(h.r, h.y, 'hit'); P.sound('touch', x); return void P.act(a); }
    // a wrong picture: a moment's rest. A finger that was still meant for the card before costs nothing
    if (performance.now() - openAt < 450) return;
    lock = performance.now() + 1100; const e = disc(h.r, at[h.r]), i = e.querySelector(`i[data-y="${h.y}"]`); i?.classList.add('miss'); felt.classList.add('wrong'); P.sound('miss', x); navigator.vibrate?.(40); setTimeout(() => { i?.classList.remove('miss'); felt.classList.remove('wrong'); }, 1050);
  };
  A.hover = (x, y, mouse) => { if (mouse) document.body.style.cursor = ready && !over && !P.eye && under(x, y) ? 'pointer' : ''; }; A.tap = () => { }; A.pace = () => 500; A.end = () => { document.body.style.cursor = ''; felt.classList.remove('wrong'); };
  A.over = () => {
    over = true; open = false; const r = st().result; nums = st().players.map(p => p.num); info(); if (r.void) return { res: '', card: null }; const mine = r.ws.includes(P.me), res = r.w === P.me ? 'win' : mine ? 'draw' : 'loss';
    const card = [P.el('h2', '', r.w === P.me ? '이겼어요' : mine ? '비겼어요' : P.fill('{0}등', r.places[P.me]))], ul = P.el('ul', 'cp-rank'); if (r.left !== undefined) card.push(P.el('p', '', P.fill('{0} 님이 나갔어요', P.name(r.left))));
    for (const i of P.seats.map((_, i) => i).sort((a, b) => r.places[a] - r.places[b])) { const li = P.el('li', i === P.me ? 'me' : ''), nm = P.el('span', '', P.name(i)); nm.dataset.noI18n = ''; li.append(P.el('span', 'no', r.places[i]), nm, P.el('span', r.places[i] === 1 ? 'plus' : '', P.fill('{0}장', r.nums[i]))); ul.append(li); } card.push(ul); return { res, place: r.places[P.me], card };
  };
  return A;
};
window.DobbleLobby = P => {
  const S = CardsScene, cx = P.W/2, cy = P.H/2, w = 168; S.table({ x: cx - 2000, y: cy - 2000, w: 4000, h: 4000, r: 60 }); S.lamp(cx, cy, [.6, .7, 1], .5); const L = [[-92, 34, 0, -.2], [94, 46, 1, .25], [2, -96, 2, .1]];
  L.forEach(([x, y, f, r], i) => S.set('l' + i, { x: cx + x, y: cy + y, w, h: w, rot: r, z: 4 + i*2, face: f, back: 7, up: 1, alpha: 1 }, { ms: 0 })); let k = 0, f = 2; return () => { const i = k++ % 3; f = (f + 1) % 7; if (S.has('l' + i)) S.set('l' + i, { up: -1, rot: (k*1.7 % 1 - .5) }, { ms: 950, lift: 90, ease: 'even', face: f, order: false }); };
};
})();
