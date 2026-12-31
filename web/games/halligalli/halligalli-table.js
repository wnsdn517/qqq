// What Halli Galli looks like on the table of cards-scene.js: everybody's pile and open card round a bell of steel, seen from above. The bell sinks and sounds the moment it is touched; who came first is said when the
// host has put the rings in order. window.HalliTable (the table) and window.HalliLobby (the start screen).
(() => {
'use strict';
const RT = 448/320, AUTO = 3000, KEEP = 3, SEEN = 90, BLIND = 150, calmer = matchMedia('(prefers-reduced-motion: reduce)').matches;
// a glove from above, fingers up
const HAND = '<svg viewBox="-50 -62 100 150"><path d="M-24 84V40h48v44z" fill="var(--c)"/><path d="M-27 36h54v13h-54z" fill="#fff" stroke="#1b2430" stroke-width="3.500" stroke-linejoin="round"/><path d="M-26 36C-34 22-46 8-45-3c1-7 10-8 14-1l7 11v-43c0-11 14-11 15 0l1 22v-31c0-11 15-11 15 0v31l2-26c1-10 15-9 14 1l-1 32 4-15c3-9 15-6 13 4-3 20-5 38-13 54z" fill="#fff" stroke="#1b2430" stroke-width="3.500" stroke-linejoin="round"/></svg>';
window.HalliTable = P => {
  const S = CardsScene, X = P.art, A = { quiet: true }, at = []; let W, H, bell, ready = false, over = false, rung = -1, flipped = -1, timer = 0, lit = null, since = 0, shown = -1, upAt = 0, coverAt = -1e9, calm = 0, lifted = false, soon = 0, want = false, first = null, hot = 0, pulse = 0, hitAt = 0, said = null;
  const G = () => P.G, st = () => P.G.state, n = () => P.seats.length, pl = i => st().players[i], cell = j => { const f = G().face(j); return f === undefined ? X.BACK : X.of(f); }, mineNow = () => ready && !over && !P.eye && G().race && st().cur === P.me && flipped !== st().beat && pl(P.me).deck.length > 0;
  A.layout = () => {
    W = A.W = P.W; H = P.H; S.table({ x: -400, y: -400, w: W + 800, h: H + 800, r: 30 }); const top = P.wide ? 74 : 60, others = Array.from({ length: n() - 1 }, (_, k) => (P.me + 1 + k) % n()), m = others.length, side = m > 2, up = side ? others.slice(1, -1) : others, room = H - top;
    const mw = Math.min(P.wide ? 150 : 124, room*.20/RT*1.02), mh = mw*RT, my = H - (P.wide ? 26 : 22) - mh/2, tw = Math.min(P.wide ? 150 : 88, (W/up.length - 26)/1.24, room*(P.wide ? .20 : .155)/RT*1.02), ty = top + 54 + tw*RT/2, roof = ty + tw*RT/2 + 14, floor = my - mh/2 - 56; at.length = 0;
    up.forEach((s, k) => { const gap = Math.min(W/up.length, P.wide ? 300 : 170), x = W/2 + (k - (up.length - 1)/2)*gap; at[s] = { x: x + tw*.12, y: ty, w: tw, dx: x - tw*.13, dy: ty - 7, px: x, py: top + 18 }; });
    const cy = roof + (floor - roof)/2, sw = P.wide ? tw : Math.min(tw, 84), d = Math.min(P.wide ? 250 : side ? W - 2*(sw*1.24 + 22) : 210, floor - roof - 6, P.wide ? 250 : 210); bell = { x: W/2, y: cy, d };
    if (side) [others[0], others[m - 1]].forEach((s, k) => { const off = P.wide ? Math.min(W*.27, 350) : W/2 - sw*.62 - 10, x = W/2 + (k ? off : -off), y = cy + 20; at[s] = { x: x + sw*.12, y, w: sw, dx: x - sw*.13, dy: y - 7, px: x, py: y - sw*RT/2 - 38 }; });
    at[P.me] = { x: W/2 + mw*.56, y: my, w: mw, dx: W/2 - mw*.56, dy: my, px: W/2, py: my - mh/2 - 34 }; seat(true); const e = P.label('bell', 'bell'); if (!e.firstChild) { e.dataset.noI18n = ''; e.innerHTML = '<i class="sh"></i><i class="ft"></i><i class="dm"></i><i class="bt"></i>'; } P.put(e, bell.x, bell.y); e.style.setProperty('--d', d + 'px');
    document.getElementById('felt').style.setProperty('--sy', cy + 'px'); document.getElementById('felt').style.setProperty('--su', Math.min((cy + d/2 + my - mh/2 - 56)/2, my - mh/2 - 103) + 'px'); info(); A.sync(0);
  };
  // the plates are measured only when what they say has another length, and all of them before any is moved: to measure means to lay out the whole page again, and that made the cards stutter
  let seated = ''; function seat(anew) { const l = P.seats.map((_, i) => P.plate(i)), key = l.map(e => (e.querySelector('.v')?.textContent || '').length).join(); if (!anew && key === seated) return; seated = key; const w = l.map(e => e.offsetWidth/2 + 6); l.forEach((e, i) => P.put(e, Math.max(w[i], Math.min(W - w[i], at[i].px)), at[i].py)); }
  let told = [];      // the piles as they are shown, while cards are still on their way
  function info() { if (!P.G || !st().players[0].deck) return; P.seats.forEach((_, i) => { const e = P.plate(i), p = pl(i), v = e.querySelector('.v'); e.classList.toggle('gone', p.out); e.classList.toggle('turn', !over && G().race && st().cur === i); const s = p.out ? P.fill('{0}등', p.place) : P.fill('{0}장', told[i] ?? p.deck.length); if (v.textContent !== s) v.textContent = s; }); seat(); heat(); }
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
  // what is drawn for the first time makes the page halt for a moment: the light, the waves and the hand are drawn once, all but unseen, while the cards are dealt
  let warm = false; function heatUp() { if (warm || P.still || calmer) return; warm = true; S.ring(bell.x, bell.y, [.02, .02, .02], .02, 40, 260); const felt = document.getElementById('felt'), e = document.createElement('div'); e.style.cssText = `position:absolute;left:${bell.x - bell.d/2}px;top:${bell.y - bell.d/2}px;opacity:.012;pointer-events:none`; e.innerHTML = `<div class="lb bell in" style="--d:${bell.d}px;transform:none"><i class="bt"></i></div><div class="hgh" style="left:50px;top:62px;--s:1;--x:0px;--y:0px;--r:0deg;--c:#fff">${HAND}</div><div class="lb say" style="position:static!important"><b>${P.fill('내가 먼저!')}</b><small>0</small></div>`; felt.append(e); setTimeout(() => e.remove(), 900); }
  A.deal = async () => {
    heatUp();
    over = false; ready = true; lay(); clearTimeout(soon); want = false; first = null; rung = flipped = shown = -1; calm = 0; lit = null; told = []; S.hush?.(0); for (let j = 0; j < 56; j++) if (S.has('c' + j)) S.drop('c' + j); P.unlabel?.('say'); info(); for (let k = 0; k < 10; k++) P.seats.forEach((_, i) => { if (S.has('d' + i + k)) S.drop('d' + i + k); if (k < high(pl(i).deck.length)) S.set('d' + i + k, deck(i, k), { from: { ...deck(i, k), x: bell.x, y: bell.y, w: 60, h: 60*RT, alpha: 0 }, ms: 360, delay: (k*n() + i)*15*P.scale, lift: 40 }); }); P.sound('fan'); await P.wait(n()*high(pl(0).deck.length)*15 + 380);
    if (!P.still) { P.say('같은 과일이 딱 5개 보이면 종을 치세요', '', 'soft', 1400); await P.wait(1150); }
  };
  A.learn = () => { };
  function press(mine) { const e = P.label('bell', 'bell'); e.classList.remove('in'); void e.offsetWidth; e.classList.add('in'); P.sound(mine ? 'ding' : 'dong', bell.x); }
  const fly = (id, to, o) => S.set(id, to, { order: false, ...o });
  A.play = async ev => {
    for (const e of ev) {
      const me = e.p === P.me && !P.eye, nm = e.p === undefined || e.p < 0 ? '' : P.name(e.p);
      if (e.k === 'up') { shown = st().beat; upAt = performance.now(); if (G().covered) coverAt = upAt; rung = -1; lit = null; const mine = lay() && e.p === P.me, i = e.p, id = 'c' + e.j; told[i] = pl(i).deck.length; if (S.has(id)) S.drop(id); const to = spot(i, e.j); S.set(id, { ...to, z: 34 }, { from: { ...(mine ? held() : deck(i, top(i))), up: 0, face: to.face }, ms: P.still ? 0 : 170, lift: at[i].w*.55 }); piles(120); info(); if (!mine) P.sound('flip', at[i].x); if (want) { want = false; strike(upAt, true); } await P.wait(150); }
      if (e.k === 'bell') {
        lay(); first = { t: performance.now(), mine: me, p: e.p, in: new Set() }; seconds(performance.now() - since); if (!me && !P.eye && (want || rung >= 0)) { first.said = 1; if (want) P.bubble(P.me, '한발 늦었어요', 'cool'); else second(hitAt - since); } want = false; shown = -1; calm = 1; if (!(me && rung >= 0)) { press(me); hand(e.p); } clearTimeout(timer); P.plate(e.p).classList.add(e.good ? 'got' : 'bad'); setTimeout(() => P.plate(e.p).classList.remove('got', 'bad'), 1300);
        if (e.good) { lit = { f: e.f, c: [1, .74, .12] }; S.ring(bell.x, bell.y, [1, .82, .30], 1.1, Math.max(W, H)*.7, 900); for (const [i, l] of (ev.find(x => x.k === 'take')?.at || []).entries()) { const j = l.at(-1); if (j !== undefined && S.has('c' + j) && HalliGalli.CARDS[G().face(j)]?.f === e.f) S.set('c' + j, { glow: lit.c, w: at[i].w*1.05, h: at[i].w*RT*1.05 }, { ms: 140, order: false }); } await P.wait(240); P.say(me ? '내가 먼저!' : P.fill('{0} 님이 먼저!', nm), P.fill('카드 {0}장', ev.find(x => x.k === 'take')?.l.length || 0), me ? 'good under' : 'under', 1050); await P.wait(330); P.sound(me ? 'good' : 'other'); }
        else { S.ring(bell.x, bell.y, [1, .12, .12], 1.1, 420, 700); await P.wait(200); P.say(e.blind ? '카드가 보이기 전에 쳤어요' : '5개가 아니에요', me ? '모두에게 한 장씩 줘요' : P.fill('{0} 님이 한 장씩 줘요', nm), 'bad under', 1500); P.sound('miss'); if (me) navigator.vibrate?.(50); await P.wait(430); }
      }
      if (e.k === 'take') { lit = null; const way = []; P.sound('slide', at[e.p].dx); e.at.forEach((l, i) => l.slice(-KEEP).forEach((j, k) => { const id = 'c' + j; if (!S.has(id)) S.set(id, { ...spot(i, j), z: 30 + k }, { ms: 0, order: false }); way.push(fly(id, { ...deck(e.p, top(e.p)), z: 30 + k, glow: null }, { ms: 340, delay: i*22, lift: 60 })); })); await Promise.race([Promise.all(way), P.wait(900)]); await P.wait(0); for (const l of e.at) for (const j of l) if (S.has('c' + j)) S.drop('c' + j); told = []; piles(100); info(); }
      if (e.k === 'pay') { e.to.forEach((i, k) => { const id = 'g' + k; S.set(id, { ...deck(i, top(i)), z: 40 }, { from: { ...deck(e.p, top(e.p)), z: 40 }, ms: 400, delay: k*70, lift: 60 }); }); P.sound('slide', at[e.p].dx); await P.wait(430 + e.to.length*70); e.to.forEach((_, k) => S.drop('g' + k)); told = []; piles(100); info(); }
      if (e.k === 'out') { info(); P.say(e.p === P.me ? P.fill('{0}등', e.place) : P.fill('{0} 님 탈락', nm), '', e.p === P.me ? 'bad' : '', 1300); P.sound('dead'); await P.wait(700); }
      if (e.k === 'last') { P.say('마지막 종이에요', '다음 종을 치면 끝나요', 'soft', 1900); P.sound('last'); await P.wait(1300); }
      if (e.k === 'void') { P.say('카드를 다시 나눠요', P.left ? P.fill('{0} 님이 나갔어요', P.left) : '', 'soft', 2000); await P.wait(900); }
      if (e.k === 'over') await P.wait(400);
    } if (!ev.length) told = [];
  };
  // everybody may ring; whoever has the turn turns a card up, and it turns itself when that takes long
  A.turn = () => { lay(); told = []; rung = flipped = -1; shown = st().beat; since = performance.now(); if (calm === 1) calm = since + 160; clearTimeout(timer); const c = st().cur; S.lamp(c === P.me ? W/2 : at[c].x, at[c].y, [1, .84, .52], .5); A.sync(160); P.bar(); if (mineNow()) { const b = st().beat; timer = setTimeout(() => { if (st().beat === b && mineNow()) flip(); }, AUTO); } };
  // a hand that is a little too quick is not lost, it only waits. The card leaves the pile at once and is carried to its place face down; its face shows when it is known (online after a moment)
  function flip() { if (!mineNow()) return; const c = st().beat, early = 120 - performance.now() + since; if (early > 0) { clearTimeout(soon); soon = setTimeout(() => { if (st().beat === c) flip(); }, early); return; } if (P.act({ k: 'flip', c }) !== false) { flipped = c; clearTimeout(timer); piles(90); if (G().phase === 'show' || !P.still) carry(); } }
  const held = () => { const d = deck(P.me, top(P.me)); return { ...d, x: d.x + (at[P.me].x - d.x)*.5, y: d.y + (at[P.me].y - d.y)*.5 - at[P.me].w*.12, z: 60 }; };
  function carry() { if (S.has('held')) S.drop('held'); S.set('held', held(), { from: { ...deck(P.me, top(P.me)), z: 60 }, ms: P.still ? 0 : 110, order: false }); P.sound('flip', at[P.me].x); lifted = true; }
  function lay() { const was = lifted; lifted = false; if (S.has('held')) S.drop('held'); return was; }
  // every stroke has an answer: right, wrong or too late. What counts is what lay there to be seen. A stroke before the face of a card shows was meant for the cards before it (SEEN), and one that comes with the card that
  // makes the five was blind (BLIND). While my own card is still being turned the stroke waits for it. After somebody else's ring, or over a five that has just been covered, a hand is only late and that costs nothing
  function ring() {
    if (!ready || over || P.eye || pl(P.me).out) return; const now = performance.now();
    if (calm === 1 || now < calm) { press(false); if (first && !first.mine && !first.said) { first.said = 1; hand(P.me, true); second(now - since); } return; }
    if (rung >= 0 || want) return void press(false); if (!G().race || flipped === st().beat || shown !== st().beat) { want = true; hit(); return; } strike(now); }
  const hit = () => { hitAt = performance.now(); press(true); hand(P.me); S.ring(bell.x, bell.y, [1, 1, 1], .5, bell.d*.9, 260); };
  function strike(t, waited) {
    const d = t - upAt, last = { k: 'bell', c: shown - 1 }; let a = { k: 'bell', c: shown }; if (G().covered && d < SEEN && G().can(P.me, last) || G().fresh && d < BLIND) a = last; else if (t - coverAt < 300 && G().five() < 0) { if (!waited) { press(false); hand(P.me); } P.bubble(P.me, '이미 덮였어요', 'cool'); return; }
    if (!G().can(P.me, a)) return; rung = shown; if (!waited) hit(); P.act(a); }
  // who was only second: their hands come down on top of the first one, each when it struck, with how much later that was. times: what the host has put in order (each seat's own reaction, the way of the line taken off);
  // without a room the computers' own times
  A.times = v => { said = v.every(x => Array.isArray(x) && Number.isInteger(x[0]) && P.seats[x[0]] && Number.isFinite(x[1])) ? v : null; };
  function seconds(gone) { const f = first, l = said || [...G().due || []].filter(([, d]) => d.c >= st().beat - 2).map(([i, d]) => [i, d.ms]); f.ms = said?.find(x => x[0] === f.p)?.[1] ?? (f.mine && hitAt ? hitAt - since : gone); said = null; G().due?.clear(); for (const [i, ms] of l) if (i !== f.p && ms - f.ms > -40 && ms - f.ms < 650) setTimeout(() => A.slow(i, f, ms), Math.max(45, ms - f.ms)); }
  A.slow = (i, f = first, ms) => { if (!f || f !== first || i === f.p || i === P.me && !P.eye || f.in.has(i) || performance.now() - f.t > 900 || over) return; f.in.add(i); hand(i, true); if (ms !== undefined) gap(i, ms - f.ms); P.sound('tap', bell.x); };
  A.peek = (i, x) => { if (Number.isFinite(x?.late)) A.slow(i, first, Math.max(0, Math.min(5000, x.late))); };
  // beside a hand: so much later than the first
  function gap(i, ms) { if (P.still) return; const own = i === P.me && !P.eye, [x, y] = own ? [.82, .57] : from(i), r = bell.d*.5 + (own ? 16 : 36), e = document.createElement('div'); e.className = 'hgt' + (own ? ' me' : ''); e.dataset.noI18n = ''; e.textContent = '+' + Math.max(.01, ms/1000).toFixed(2) + 's'; e.style.left = Math.max(34, Math.min(W - 34, bell.x + x*r)) + 'px'; e.style.top = bell.y + y*r + 'px'; document.getElementById('felt').append(e); setTimeout(() => e.remove(), 1250); }
  // I was only second: my hand is on the bell already, the first one is laid under it
  function second(ms) { gap(P.me, ms - first.ms); first.in.add(P.me); P.room?.live?.({ late: Math.round(ms) }); }
  const from = i => { const x = at[i].px - bell.x, y = (i === P.me ? H : at[i].py) - bell.y, l = Math.hypot(x, y) || 1; return [x/l, y/l]; };
  // a hand comes down on the bell from where its player sits
  function hand(i, late) { if (P.still) return; const e = document.createElement('div'), dx = at[i].px - bell.x, dy = (i === P.me ? H : at[i].py) - bell.y, l = Math.hypot(dx, dy) || 1; e.className = 'hgh' + (late ? ' late' : first && first.p === i && i !== P.me ? ' low' : ''); e.innerHTML = HAND; e.style.cssText = `left:${bell.x}px;top:${bell.y}px;--s:${bell.d*.0078};--x:${dx/l*bell.d}px;--y:${dy/l*bell.d}px;--r:${Math.atan2(dy, dx)*180/Math.PI - 90 + (late ? 14 : 0)}deg;--c:${getComputedStyle(P.plate(i).querySelector('.ch') || P.plate(i)).color}`; document.getElementById('felt').append(e); setTimeout(() => e.remove(), 640); }
  // the more cards lie there to be won, the darker it gets round the bell and the quicker the heart beats; also when my own pile runs out. It says nothing about the fruit
  function heat() { if (!P.G || !st().players[0].open) return; const felt = document.getElementById('felt'); let e = felt.querySelector('.hgv'); if (!e) { e = document.createElement('div'); e.className = 'hgv'; e.append(document.createElement('i')); felt.prepend(e); } const pot = st().players.reduce((x, p) => x + p.open.length, 0), low = !P.eye && !pl(P.me).out && pl(P.me).deck.length <= 3; hot = !ready || over ? 0 : Math.max(Math.min(1, pot/16), low ? .8 : 0); if (e.dataset.hot !== hot.toFixed(1)) { e.dataset.hot = hot.toFixed(1); e.style.opacity = hot.toFixed(1); } e.classList.toggle('low', low && !over); if (hot >= .3 && !pulse) beat(); }
  function beat() { clearTimeout(pulse); pulse = 0; if (hot < .3 || over || P.still || !P.live) return; if (!document.hidden && !calmer && calm !== 1) { P.sound(hot > .65 ? 'heart2' : 'heart'); const e = document.querySelector('#felt .hgv i'); e?.animate([{ opacity: .55 }, { opacity: 1, offset: .2 }, { opacity: .6, offset: .38 }, { opacity: 1, offset: .55 }, { opacity: .55 }], { duration: 460 }); } pulse = setTimeout(beat, 1080 - 560*hot); }
  const onBell = (x, y) => Math.hypot(x - bell.x, y - bell.y) < bell.d/2 + 14, onMine = (x, y) => { const a = at[P.me]; return y > a.y - a.w*RT/2 - 12 && Math.abs(x - W/2) < a.w*1.2; };
  A.down = (x, y) => { if (!ready || over) return; if (onBell(x, y)) ring(); else if (onMine(x, y)) flip(); };
  A.hover = (x, y, mouse) => { if (mouse) document.body.style.cursor = ready && !over && !P.eye && (onBell(x, y) || mineNow() && onMine(x, y)) ? 'pointer' : ''; }; A.tap = () => { };
  A.key = e => { if (e.repeat) return; if (e.key === ' ') { e.preventDefault(); ring(); } else if (e.key === 'Enter') { e.preventDefault(); flip(); } }; A.pace = () => 500; A.end = () => { clearTimeout(timer); clearTimeout(pulse); clearTimeout(soon); hot = pulse = 0; document.body.style.cursor = ''; };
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
