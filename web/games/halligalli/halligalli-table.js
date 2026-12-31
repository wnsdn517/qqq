// What Halli Galli looks like on the table of cards-scene.js: everybody's pile and open card round a bell of steel, seen from above. The bell sinks and sounds the moment it is touched; who came first is said when the
// host has put the rings in order. window.HalliTable (the table) and window.HalliLobby (the start screen).
(() => {
'use strict';
const RT = 448/320, AUTO = 3000, KEEP = 3, SEEN = 110, HUMAN = 210;
window.HalliTable = P => {
  const S = CardsScene, X = P.art, A = { quiet: true }, at = []; let W, H, bell, ready = false, over = false, rung = -1, flipped = -1, timer = 0, lit = null, since = 0, shown = -1, upAt = 0, coverAt = -1e9, calm = 0, lifted = false, soon = 0;
  const G = () => P.G, st = () => P.G.state, n = () => P.seats.length, pl = i => st().players[i], cell = j => { const f = G().face(j); return f === undefined ? X.BACK : X.of(f); }, mineNow = () => ready && !over && !P.eye && G().race && st().cur === P.me && flipped !== st().beat && pl(P.me).deck.length > 0;
  A.layout = () => {
    W = A.W = P.W; H = P.H; S.table({ x: -400, y: -400, w: W + 800, h: H + 800, r: 30 }); const top = P.wide ? 74 : 60, others = Array.from({ length: n() - 1 }, (_, k) => (P.me + 1 + k) % n()), m = others.length, side = m > 2, up = side ? others.slice(1, -1) : others, room = H - top;
    const mw = Math.min(P.wide ? 150 : 124, room*.20/RT*1.02), mh = mw*RT, my = H - (P.wide ? 26 : 22) - mh/2, tw = Math.min(P.wide ? 150 : 88, (W/up.length - 26)/1.24, room*(P.wide ? .20 : .155)/RT*1.02), ty = top + 54 + tw*RT/2, roof = ty + tw*RT/2 + 14, floor = my - mh/2 - 56; at.length = 0;
    up.forEach((s, k) => { const gap = Math.min(W/up.length, P.wide ? 300 : 170), x = W/2 + (k - (up.length - 1)/2)*gap; at[s] = { x: x + tw*.12, y: ty, w: tw, dx: x - tw*.13, dy: ty - 7, px: x, py: top + 18 }; });
    const cy = roof + (floor - roof)/2, sw = P.wide ? tw : Math.min(tw, 84), d = Math.min(P.wide ? 250 : side ? W - 2*(sw*1.24 + 22) : 210, floor - roof - 6, P.wide ? 250 : 210); bell = { x: W/2, y: cy, d };
    if (side) [others[0], others[m - 1]].forEach((s, k) => { const off = P.wide ? Math.min(W*.27, 350) : W/2 - sw*.62 - 10, x = W/2 + (k ? off : -off), y = cy + 20; at[s] = { x: x + sw*.12, y, w: sw, dx: x - sw*.13, dy: y - 7, px: x, py: y - sw*RT/2 - 38 }; });
    at[P.me] = { x: W/2 + mw*.56, y: my, w: mw, dx: W/2 - mw*.56, dy: my, px: W/2, py: my - mh/2 - 34 }; seat(); const e = P.label('bell', 'bell'); if (!e.firstChild) { e.dataset.noI18n = ''; e.innerHTML = '<i class="sh"></i><i class="ft"></i><i class="dm"></i><i class="bt"></i>'; } P.put(e, bell.x, bell.y); e.style.setProperty('--d', d + 'px');
    document.getElementById('felt').style.setProperty('--sy', cy + 'px'); info(); A.sync(0);
  };
  function seat() { P.seats.forEach((_, i) => { const e = P.plate(i), h = e.offsetWidth/2 + 6; P.put(e, Math.max(h, Math.min(W - h, at[i].px)), at[i].py); }); }
  let told = [];      // the piles as they are shown, while cards are still on their way
  function info() { if (!P.G || !st().players[0].deck) return; P.seats.forEach((_, i) => { const e = P.plate(i), p = pl(i), v = e.querySelector('.v'); e.classList.toggle('gone', p.out); e.classList.toggle('turn', !over && G().race && st().cur === i); v.textContent = p.out ? P.fill('{0}등', p.place) : P.fill('{0}장', told[i] ?? p.deck.length); }); seat(); }
  // ----- where things lie -----
  const hash = j => (j*2654435761) >>> 0, base = { back: X.BACK, alpha: 1, dim: 0, glow: null };
  function spot(i, j) { const a = at[i], h = hash(j), k = pl(i).open.length - 1 - pl(i).open.indexOf(j); return { ...base, x: a.x + (k ? (h % 7 - 3)*.8 : 0), y: a.y + (k ? ((h >> 4) % 5 - 2)*.7 : 0), rot: ((h >> 8) % 9 - 4)*.012, w: a.w, h: a.w*RT, face: cell(j), up: 1, z: 22 - k*2, glow: !k && lit?.f === HalliGalli.CARDS[G().face(j)]?.f && lit ? lit.c : null }; }
  const deck = (i, k = 0) => ({ ...base, x: at[i].dx - k*.7, y: at[i].dy + 9 - k*1.9, rot: 0, w: at[i].w, h: at[i].w*RT, face: X.BACK, up: 0, z: k*1.2 });
  // as high as there are cards in it: one back for every two
  const high = c => Math.min(10, Math.ceil(c/2)), top = i => Math.max(0, high(told[i] ?? pl(i).deck.length) - 1);
  function piles(ms) { P.seats.forEach((_, i) => { const c = told[i] ?? pl(i).deck.length, l = pl(i).out ? 0 : high(c), now = i === P.me && mineNow(); for (let k = 0; k < 10; k++) { const id = 'd' + i + k; if (k < l) S.set(id, { ...deck(i, k), y: deck(i, k).y - (now && k === l - 1 ? 9 : 0), glow: now && k === l - 1 ? [1, .80, .20] : null }, { ms, order: false }); else if (S.has(id)) S.drop(id); } }); }
  A.sync = (ms = 240) => {
    if (!P.G || !ready) return; const keep = new Map(); P.seats.forEach((_, i) => pl(i).open.slice(-KEEP).forEach(j => { if (G().face(j) !== undefined) keep.set(j, i); }));
    for (let j = 0; j < 56; j++) { const id = 'c' + j; if (keep.has(j)) S.set(id, spot(keep.get(j), j), { ms, order: false }); else if (S.has(id) && !S.flying?.has(id)) S.drop(id); } piles(ms); info();
  };
  A.deal = async () => {
    over = false; ready = true; lay(); clearTimeout(soon); rung = flipped = shown = -1; calm = 0; lit = null; told = []; S.hush?.(0); for (let j = 0; j < 56; j++) if (S.has('c' + j)) S.drop('c' + j); P.unlabel?.('say'); info(); for (let k = 0; k < 10; k++) P.seats.forEach((_, i) => { if (S.has('d' + i + k)) S.drop('d' + i + k); if (k < high(pl(i).deck.length)) S.set('d' + i + k, deck(i, k), { from: { ...deck(i, k), x: bell.x, y: bell.y, w: 60, h: 60*RT, alpha: 0 }, ms: 360, delay: (k*n() + i)*15*P.scale, lift: 40 }); }); P.sound('fan'); await P.wait(n()*high(pl(0).deck.length)*15 + 380);
    if (!P.still) { P.say('같은 과일이 딱 5개 보이면 종을 치세요', '', 'soft', 1400); await P.wait(1150); }
  };
  A.learn = () => { };
  function press(mine) { const e = P.label('bell', 'bell'); e.classList.remove('in'); void e.offsetWidth; e.classList.add('in'); P.sound(mine ? 'ding' : 'dong', bell.x); }
  const fly = (id, to, o) => S.set(id, to, { order: false, ...o });
  A.play = async ev => {
    for (const e of ev) {
      const me = e.p === P.me && !P.eye, nm = e.p === undefined || e.p < 0 ? '' : P.name(e.p);
      if (e.k === 'up') { shown = st().beat; upAt = performance.now(); if (G().covered) coverAt = upAt; rung = -1; lit = null; const mine = lay() && e.p === P.me, i = e.p, id = 'c' + e.j; told[i] = pl(i).deck.length; if (S.has(id)) S.drop(id); const to = spot(i, e.j); S.set(id, { ...to, z: 34 }, { from: { ...(mine ? held() : deck(i, top(i))), up: 0, face: to.face }, ms: P.still ? 0 : 170, lift: at[i].w*.55 }); piles(120); info(); if (!mine) P.sound('flip', at[i].x); await P.wait(150); }
      if (e.k === 'bell') {
        lay(); shown = -1; calm = 1; if (!(me && rung >= 0)) press(me); clearTimeout(timer); P.plate(e.p).classList.add(e.good ? 'got' : 'bad'); setTimeout(() => P.plate(e.p).classList.remove('got', 'bad'), 1300);
        if (e.good) { lit = { f: e.f, c: [1, .74, .12] }; S.ring(bell.x, bell.y, [1, .82, .30], 1.1, Math.max(W, H)*.7, 900); for (const [i, l] of (ev.find(x => x.k === 'take')?.at || []).entries()) { const j = l.at(-1); if (j !== undefined && S.has('c' + j) && HalliGalli.CARDS[G().face(j)]?.f === e.f) S.set('c' + j, { glow: lit.c, w: at[i].w*1.05, h: at[i].w*RT*1.05 }, { ms: 140, order: false }); } P.say(me ? '내가 먼저!' : P.fill('{0} 님이 먼저!', nm), '', me ? 'good' : '', 1150); await P.wait(470); P.sound(me ? 'good' : 'other'); }
        else { S.ring(bell.x, bell.y, [1, .12, .12], 1.1, 420, 700); P.say('5개가 아니에요', me ? '모두에게 한 장씩 줘요' : P.fill('{0} 님이 한 장씩 줘요', nm), 'bad', 1500); P.sound('miss'); if (me) navigator.vibrate?.(50); await P.wait(430); }
      }
      if (e.k === 'take') { lit = null; e.at.forEach((l, i) => l.slice(-KEEP).forEach((j, k) => { const id = 'c' + j; if (S.has(id)) fly(id, { ...deck(e.p, top(e.p)), z: 30 + k, glow: null }, { ms: 300, delay: i*22, lift: 60 }); })); P.sound('slide', at[e.p].dx); await P.wait(300 + n()*22); for (const l of e.at) for (const j of l) if (S.has('c' + j)) S.drop('c' + j); told = []; piles(100); info(); }
      if (e.k === 'pay') { e.to.forEach((i, k) => { const id = 'g' + k; S.set(id, { ...deck(i, top(i)), z: 40 }, { from: { ...deck(e.p, top(e.p)), z: 40 }, ms: 400, delay: k*70, lift: 60 }); }); P.sound('slide', at[e.p].dx); await P.wait(430 + e.to.length*70); e.to.forEach((_, k) => S.drop('g' + k)); told = []; piles(100); info(); }
      if (e.k === 'out') { info(); P.say(e.p === P.me ? P.fill('{0}등', e.place) : P.fill('{0} 님 탈락', nm), '', e.p === P.me ? 'bad' : '', 1300); P.sound('dead'); await P.wait(700); }
      if (e.k === 'last') { P.say('마지막 종이에요', '다음 종을 치면 끝나요', 'soft', 1900); P.sound('last'); await P.wait(1300); }
      if (e.k === 'void') { P.say('카드를 다시 나눠요', P.left ? P.fill('{0} 님이 나갔어요', P.left) : '', 'soft', 2000); await P.wait(900); }
      if (e.k === 'over') await P.wait(400);
    } if (!ev.length) told = [];
  };
  // everybody may ring; whoever has the turn turns a card up, and it turns itself when that takes long
  A.turn = () => { lay(); told = []; rung = flipped = -1; shown = st().beat; since = performance.now(); if (calm === 1) calm = since + 450; clearTimeout(timer); const c = st().cur; S.lamp(c === P.me ? W/2 : at[c].x, at[c].y, [1, .84, .52], .5); A.sync(160); P.bar(); if (mineNow()) { const b = st().beat; timer = setTimeout(() => { if (st().beat === b && mineNow()) flip(); }, AUTO); } };
  // a hand that is a little too quick is not lost, it only waits. The card leaves the pile at once and is carried to its place face down; its face shows when it is known (online after a moment)
  function flip() { if (!mineNow()) return; const c = st().beat, early = 120 - performance.now() + since; if (early > 0) { clearTimeout(soon); soon = setTimeout(() => { if (st().beat === c) flip(); }, early); return; } if (P.act({ k: 'flip', c }) !== false) { flipped = c; clearTimeout(timer); piles(90); if (G().phase === 'show' || !P.still) carry(); } }
  const held = () => { const d = deck(P.me, top(P.me)); return { ...d, x: d.x + (at[P.me].x - d.x)*.5, y: d.y + (at[P.me].y - d.y)*.5 - at[P.me].w*.12, z: 60 }; };
  function carry() { if (S.has('held')) S.drop('held'); S.set('held', held(), { from: { ...deck(P.me, top(P.me)), z: 60 }, ms: P.still ? 0 : 110, order: false }); P.sound('flip', at[P.me].x); lifted = true; }
  function lay() { const was = lifted; lifted = false; if (S.has('held')) S.drop('held'); return was; }
  // what counts is what lies there to be seen: while the cards of a ring are being taken, and for a moment after it, a hand that comes too late costs nothing. A hand that comes down before the face of
  // the next card can be seen was meant for the cards before it; a little later, over a five that is covered already, it neither wins nor costs. Nor does one
  // that comes down together with the card that makes the five: nobody can have seen it yet (HUMAN: the face shows after some 85 ms, and a hand needs its time)
  function ring() {
    if (!ready || over || P.eye || pl(P.me).out || rung >= 0) return; const now = performance.now(); if (shown !== st().beat || calm === 1 || now < calm) return void press(false); if (!G().race) return; if (now - upAt < HUMAN && G().fresh) return void press(false); let a = { k: 'bell', c: shown }; if (now - upAt < SEEN && G().can(P.me, { k: 'bell', c: shown - 1 })) a.c--; else if (now - coverAt < 450 && G().five() < 0) return void press(false); if (!G().can(P.me, a)) return; rung = shown; press(true); S.ring(bell.x, bell.y, [1, 1, 1], .5, bell.d*.9, 260); P.act(a); }
  const onBell = (x, y) => Math.hypot(x - bell.x, y - bell.y) < bell.d/2 + 14, onMine = (x, y) => { const a = at[P.me]; return y > a.y - a.w*RT/2 - 12 && Math.abs(x - W/2) < a.w*1.2; };
  A.down = (x, y) => { if (!ready || over) return; if (onBell(x, y)) ring(); else if (onMine(x, y)) flip(); };
  A.hover = (x, y, mouse) => { if (mouse) document.body.style.cursor = ready && !over && !P.eye && (onBell(x, y) || mineNow() && onMine(x, y)) ? 'pointer' : ''; }; A.tap = () => { };
  A.key = e => { if (e.repeat) return; if (e.key === ' ') { e.preventDefault(); ring(); } else if (e.key === 'Enter') { e.preventDefault(); flip(); } }; A.pace = () => 500; A.end = () => { clearTimeout(timer); document.body.style.cursor = ''; };
  A.over = () => {
    over = true; clearTimeout(timer); told = []; const r = st().result; info(); if (r.void) return { res: '', card: null }; const mine = r.ws.includes(P.me), res = r.w === P.me ? 'win' : mine ? 'draw' : 'loss';
    const card = [P.el('h2', '', r.w === P.me ? '이겼어요' : mine ? '비겼어요' : P.fill('{0}등', r.places[P.me]))], ul = P.el('ul', 'cp-rank'); if (r.left !== undefined) card.push(P.el('p', '', P.fill('{0} 님이 나갔어요', P.name(r.left))));
    for (const i of P.seats.map((_, i) => i).sort((a, b) => r.places[a] - r.places[b])) { const li = P.el('li', i === P.me ? 'me' : ''), nm = P.el('span', '', P.name(i)); nm.dataset.noI18n = ''; li.append(P.el('span', 'no', r.places[i]), nm, P.el('span', r.places[i] === 1 ? 'plus' : '', P.fill('{0}장', r.nums[i]))); ul.append(li); } card.push(ul); return { res, place: r.places[P.me], card };
  };
  return A;
};
window.HalliLobby = P => {
  const S = CardsScene, cx = P.W/2, cy = P.H/2, w = 104, h = w*RT, F = [4, 7, 11, 18]; S.table({ x: cx - 2000, y: cy - 2000, w: 4000, h: 4000, r: 60 }); S.lamp(cx, cy, [1, .84, .52], .5);
  [[-64, -84, -.10], [64, -78, .08], [-66, 80, .06], [66, 84, -.07]].forEach(([x, y, r], i) => S.set('l' + i, { x: cx + x, y: cy + y, w, h, rot: r, z: 4 + i*1.6, face: F[i], back: 20, up: 1, alpha: 1 }, { ms: 0 })); let k = 0; return () => { const i = k++ % 4; if (S.has('l' + i)) S.set('l' + i, { up: -1 }, { ms: 900, lift: 90, ease: 'even', face: i*5 + (k*3 + i) % 5, order: false }); };
};
})();
