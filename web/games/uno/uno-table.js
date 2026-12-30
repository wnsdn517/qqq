// What a game of uno looks like on the table of cards-scene.js: my hand in a fan, the discard pile in the middle with the last cards askew, the draw pile beside it, the others' backs
// above, a ring of arrows for the direction and the light for the colour now. window.UnoTable (the table) and window.UnoLobby (the start screen).
(() => {
'use strict';
const RT = 374/232, RGB = [[.93, .13, .20], [.96, .66, .02], [.07, .66, .32], [.10, .42, .92], [.42, .30, .86]], NAME = ['빨강', '노랑', '초록', '파랑'];
const hash = j => (j*2654435761) >>> 0;
window.UnoTable = P => {
  const S = CardsScene, BACK = P.art.BACK, A = { quiet: true }; let W, H, hw, fw, cw, fx, fy, dx, hy, handTop, step = 20, big = 1, plates = [], held = null, flash = null, over = false, ready = false, u = 1, armed = false, playable = new Set();
  const G = () => P.G, st = () => P.G.state, n = () => P.seats.length, know = j => P.T?.know(j), mine = () => st().players[P.me].hole, colour = id => Uno.colour(id), value = id => Uno.value(id);
  const rgbOf = c => RGB[c] || RGB[4];
  const sorted = () => mine().slice().sort((a, b) => { const x = know(a), y = know(b); if (x === undefined || y === undefined) return a - b; const kx = (colour(x) === 4 ? 4 : colour(x))*30 + value(x), ky = (colour(y) === 4 ? 4 : colour(y))*30 + value(y); return kx - ky || a - b; });
  A.layout = () => {
    W = A.W = P.W; H = P.H; u = P.k; const top = P.wide ? 76 : 62, foot = P.wide ? 18 : 12, col = Math.min(W - 16, P.wide ? 1180 : 460);
    S.table({ x: -400, y: -400, w: W + 800, h: H + 800, r: 30 });
    const len = Math.max(7, mine().length); big = Math.max(.7, Math.min(1.5, H/800, W/1180)); hw = P.wide ? 132*big : Math.min(76, W*.2); const hh = hw*RT;
    step = Math.max(14, Math.min(hw*.62, (col - hw)/Math.max(1, len - 1))); hy = H - foot - hh/2; handTop = hy - hh/2;
    // on a computer the others sit round the table, left, above and right, with cards of a size that can be seen
    cw = P.wide ? 64*big : 21; const roof = top + (P.wide ? n() === 3 ? 0 : 40 + cw*RT : 84), floor = handTop - 88; fw = Math.max(44, Math.min(P.wide ? 158*big : 88, (floor - roof)*(P.wide ? .84 : .74)/RT)); fy = (roof + floor)/2; fx = W/2 + fw*.58; dx = W/2 - fw*.58;
    const others = Array.from({ length: n() - 1 }, (_, k) => (P.me + 1 + k) % n()), m = others.length;
    others.forEach((s, k) => { plates[s] = { x: W/2 + (k - (m - 1)/2)*Math.min((W - (P.wide || m < 5 ? 0 : 10))/m, 220), y: top + 16 }; if (P.wide && m > 1 && (k === 0 || k === m - 1)) plates[s] = { x: k ? W - Math.max(120, W*.13) : Math.max(120, W*.13), y: (top + handTop)/2 - cw*RT*.62 }; });
    plates[P.me] = { x: P.wide ? W/2 - 232 : 66, y: handTop - 48 };
    P.seats.forEach((_, i) => P.put(P.plate(i), plates[i].x, plates[i].y));
    ringEl();
    A.col = col; info(); A.sync(0); if (ready && G().turn === P.me) moves();
  };
  // the fan spreads over the width of the table, and closes up when the hand grows
  const fan = () => { step = Math.max(9, Math.min(hw*.62, (A.col - hw)/Math.max(1, mine().length - 1))); };
  // the discard pile: each card lies a little askew, older ones further back
  function discSpot(j) { const h = hash(j); return { x: fx + ((h % 9) - 4)*1.5, y: fy + (((h >> 4) % 7) - 3)*1.2, rot: ((h >> 8) % 13 - 6)*.028, w: fw, h: fw*RT, up: 1, face: G().face(j) ?? BACK, z: 20 + st().disc.indexOf(j) }; }
  function oppSpot(s, j) { const k = st().players[s].hole.indexOf(j), len = st().players[s].hole.length, p = plates[s], vis = Math.min(7, len); const kk = Math.min(k, 6); const gap = P.wide ? cw*.30 : n() > 5 ? 6.2 : 7.2; return { x: p.x - (vis - 1)*gap/2 + kk*gap, y: p.y + (P.wide ? 32 + cw*RT/2 : 40), w: cw, h: cw*RT, rot: (kk - 3)*.02, up: 0, face: BACK, back: BACK, z: 2 + k*.1 }; }
  function spot(j) {
    const s = st(), f = know(j);
    if (s.disc.includes(j)) return discSpot(j);
    if (mine().includes(j)) { const l = sorted(), k = l.indexOf(j), pickable = playable.has(j) && !over, turn = G().turn === P.me && !over && window.Fx?.hints.on !== false, lift = pickable && turn ? 14 : 0; const a = k - (l.length - 1)/2, m = Math.max(1, (l.length - 1)/2); return { x: W/2 + a*step*.97, y: hy - 6 + (a/m)*(a/m)*8 - lift - (held === j ? 12 : 0), w: hw, h: hw*RT, rot: a/m*.07, up: 1, face: f ?? BACK, back: BACK, z: 40 + k*.1 + (held === j ? 14 : 0), glow: null, dim: turn && !pickable ? .42 : 0, alpha: 1 }; }
    for (let i = 0; i < n(); i++) if (i !== P.me && s.players[i].hole.includes(j)) return oppSpot(i, j);
    return { x: dx, y: fy, w: fw, h: fw*RT, rot: 0, up: 0, face: BACK, back: BACK, z: 2 + (j % 40)*.01 };
  }
  A.sync = (ms = 340, delay = 0) => {
    if (!P.G || !ready) return; fan(); const g = G(); playable = new Set(); if (g.turn === P.me && g.phase === 'play') for (const m of g.options(P.me, know)) if (m.k === 'play') playable.add(m.j);
    let k = 0; for (let j = 0; j < 108; j++) if (S.has('c' + j)) { const to = spot(j), it = S.get('c' + j), far = Math.hypot(to.x - it.x, to.y - it.y) > 30; S.set('c' + j, to, { ms, delay: far ? k++*delay : 0, order: far, ...(mine().includes(j) ? { lift: 6 } : null) }); }
    dirDraw(); info();
  };
  // which way it goes round: two thin arrows about the piles, in the colour that is asked for
  function ringEl() { const r = P.label('ring', 'ring'); if (!r.innerHTML) r.innerHTML = '<svg viewBox="-100 -100 200 200" aria-hidden="true"><g class="rg"><path d="M-78 -46A90.500 90.500 0 0 1 78 -46"/><path d="M78 46A90.500 90.500 0 0 1 -78 46"/><path d="M82 -62 79 -45 62 -48M-82 62 -79 45 -62 48"/></g></svg>'; P.put(r, W/2, fy); r.style.width = r.style.height = Math.round(Math.min(fw*(P.wide ? 3.2 : 3.5), W - 24)) + 'px'; return r; }
  function dirDraw() { const el = ringEl(); el.classList.toggle('rev', st().dir < 0); S.tone(rgbOf(st().col), fx, fy); }
  function info() { if (!P.G || !st().players.length) return; P.seats.forEach((_, i) => { P.plate(i).querySelector('.v').textContent = P.fill(...(st().players[i].done ? ['{0}등', st().order.indexOf(i) + 1] : ['{0}장', st().players[i].hole.length])); }); }
  A.deal = async plan => {
    over = false; ready = true; held = flash = null; armed = false; S.hush(0);
    for (let j = 0; j < 108; j++) if (S.has('c' + j)) S.set('c' + j, { x: dx, y: fy, up: 0, dim: 0, glow: null, rot: 0, w: fw, h: fw*RT }, { ms: 360, delay: j*3, lift: 20 });
    await P.wait(520); for (let j = 0; j < 108; j++) S.drop('c' + j); info();
    for (let j = 0; j < 108; j++) S.set('c' + j, { x: dx, y: fy, w: fw, h: fw*RT, rot: 0, up: 0, face: BACK, back: BACK, z: 2 + (j % 40)*.01 }, { ms: 0 });      // the draw pile: every card is here until it is dealt or drawn
    plan.forEach(([j, who], i) => { const s = spot(j); const to = who === 'open' ? { ...s, up: 0, z: 1 } : s; S.set('c' + j, { ...to, up: 0 }, { from: { ...to, x: dx, y: fy, w: fw, h: fw*RT, up: 0, z: 12, back: BACK }, ms: 300, delay: i*32*P.scale, lift: 30 }); if (i % 2 === 0) setTimeout(() => P.sound('slide', to.x), i*32*P.scale); });
    await P.wait(plan.length*32 + 340); if (mine().some(j => know(j) !== undefined)) P.sound('flip'); A.sync(380);
  };
  let lt = 0; A.learn = j => { if (!S.has('c' + j)) return; clearTimeout(lt); lt = setTimeout(() => A.sync(320), 40); };
  A.play = async ev => {
    for (const e of ev) {
      const at = e.p === undefined ? null : plates[e.p], nm = e.p === undefined ? '' : P.name(e.p);
      if (e.k === 'laid') { P.sound('slide'); A.sync(420, 30); await P.wait(560); }
      if (e.k === 'play') { A.sync(140); }
      if (e.k === 'put') { const j = st().disc.at(-1), far = e.p !== P.me; S.set('c' + j, discSpot(j), { ms: P.wide ? 460 : 340, lift: P.wide ? 130 : 60, spin: far ? .5 : 0, land: () => S.ring(fx, fy, rgbOf(e.col), .45, fw*1.5, 520) }); await P.wait(P.wide ? 330 : 210); A.sync(240, 40); S.tone(rgbOf(e.col), fx, fy); dirDraw(); P.sound('slap', fx); if (e.v >= 10) P.bubble(e.p, e.v === 10 ? '건너뛰기' : e.v === 11 ? '방향 바뀜' : e.v === 12 ? '+2' : '+4', 'hot'); await P.wait(260); }
      if (e.k === 'skip') { P.say('건너뛰기', P.fill('{0} 님 차례를 넘겨요', nm), 'hot', 900); P.sound('thud'); await P.wait(700); }
      if (e.k === 'rev') { P.say('방향이 바뀌었어요', '', 'hot', 900); P.sound('rev'); dirDraw(); S.ring(fx, fy, rgbOf(st().col), 1.1, 500, 900); await P.wait(620); }
      if (e.k === 'pen') { P.say(P.fill('+{0}', e.n), P.fill('{0} 님이 쌓았어요', nm), 'bad', 1100); P.sound('pen'); await P.wait(800); }
      if (e.k === 'draw') { P.sound('flip', dx); A.sync(300, 0); await P.wait(260); info(); }
      if (e.k === 'pass') { P.bubble(e.p, '넘김', ''); A.sync(200); await P.wait(200); }
      if (e.k === 'call') { P.say('우노!', P.fill('{0} 님', nm), 'hot', 1100); P.sound('call'); await P.wait(800); }
      if (e.k === 'forgot') { P.say('우노를 안 불렀어요', P.fill('{0}장 받아요', e.n), 'bad', 1400); P.sound('thud'); A.sync(300); await P.wait(900); }
      if (e.k === 'bad') { P.say('낼 수 없는 카드예요', P.fill('{0}장 받아요', e.n), 'bad', 1300); P.sound('thud'); A.sync(300); await P.wait(800); }
      if (e.k === 'fold') { P.bubble(e.p, '나갔어요', ''); A.sync(300); await P.wait(300); }
      if (e.k === 'void') { P.say('카드를 다시 나눠요', P.left ? P.fill('{0} 님이 나갔어요', P.left) : '', 'soft', 2000); await P.wait(900); }
      if (e.k === 'place') { info(); P.say(P.fill('{0}등', e.place), e.p === P.me ? '남은 사람끼리 이어서 해요' : P.fill('{0} 님', P.name(e.p)), e.p === P.me ? 'good' : '', 1600); P.sound(e.p === P.me ? 'win' : 'fan'); await P.wait(900); }
      if (e.k === 'over') { if (e.w === P.me) P.say('마지막 카드!', '', 'good', 1000); await P.wait(300); }
    } if (!ev.length) A.sync(160); info();
  };
  A.pace = () => 460 + Math.random()*380;
  A.turn = s => { S.lamp(s === P.me ? W/2 : plates[s].x, s === P.me ? hy : plates[s].y + 30, rgbOf(st().col), .45); A.sync(220); if (s === P.me) moves(); };
  let pt = 0; function moves() {
    const g = G(); if (g.phase !== 'play' || g.turn !== P.me) return; const opts = g.options(P.me, know), kids = [], drew = st().drew;
    // the drawn card cannot go, or there is nothing left to draw: the turn passes by itself
    if (!opts.some(m => m.k !== 'pass')) { P.bar(); const h = st().hand, p = st().passes; clearTimeout(pt); pt = setTimeout(() => { const g = G(); if (P.game === A && g.turn === P.me && g.phase === 'play' && st().hand === h && st().drew === drew && st().passes === p) P.act({ k: 'pass' }); }, drew >= 0 ? 650 : 300); return; }
    if (mine().length === 2 && opts.some(m => m.k === 'play')) kids.push(P.button(armed ? '우노! 불렀어요' : '우노!', () => { armed = !armed; moves(); }, 'hot uno' + (armed ? ' on' : '')));
    if (opts.some(m => m.k === 'draw')) kids.push(P.button(st().pen > 0 ? P.fill('{0}장 받기', st().pen) : '뽑기', () => P.act({ k: 'draw' })));
    if (opts.some(m => m.k === 'pass')) kids.push(P.button('안 낼래요', () => P.act({ k: 'pass' })));
    high(P.bar(...kids));
  }
  // the turn's buttons stand above the hand
  const high = b => { Object.assign(b.style, { bottom: H - handTop + 22 + 'px', transform: 'none', left: (P.wide ? W/2 - 150 : 134) + 'px', width: (P.wide ? 300 : W - 146) + 'px' }); return b; };
  function chooser(j) {
    const box = P.label('pick4', 'pick4'); box.textContent = ''; box.append(P.el('p', 'pk-t', '어느 색으로 할까요?'));
    for (let c = 0; c < 4; c++) { const b = P.el('button', 'pk pk' + c); b.type = 'button'; b.append(P.el('b', '', NAME[c])); b.onclick = () => { P.unlabel('pick4'); P.act({ k: 'play', j, c, uno: armed }); armed = false; }; box.append(b); }
    const x = P.el('button', 'pk-x', '취소'); x.type = 'button'; x.onclick = () => { P.unlabel('pick4'); A.sync(120); }; box.append(x); P.put(box, fx, fy);
  }
  function choose(j) {
    const g = G(); if (g.turn !== P.me || g.phase !== 'play' || !mine().includes(j)) return;
    if (!playable.has(j)) { P.say('낼 수 없는 카드예요', '', 'soft', 900); held = null; A.sync(120); return; }
    if (value(know(j)) >= 13) { chooser(j); return; }
    const uno = mine().length === 2 && armed; armed = false; P.act({ k: 'play', j, uno });
  }
  // a turn with a draw can only play the card just drawn, so only that card lifts
  const can = id => { const j = +id.slice(1); return id[0] === 'c' && G().turn === P.me && !over && playable.has(j); }, hitDeck = (x, y) => Math.abs(x - dx) < fw/2 && Math.abs(y - fy) < fw*RT/2;
  let from = null; A.down = (x, y) => { const id = S.pick(x, y, can); from = held = id ? +id.slice(1) : null; if (held !== null) A.sync(90); };
  A.hover = (x, y, mouse) => { const id = S.pick(x, y, can); const h = id ? +id.slice(1) : null; if (!mouse && from === null) return; if (h !== held) { held = h; A.sync(110); } document.body.style.cursor = mouse && (h !== null || hitDeck(x, y)) ? 'pointer' : ''; };
  A.tap = (x, y) => { const id = S.pick(x, y, can); from = null; held = null; if (id) { choose(+id.slice(1)); return; } if (G().turn === P.me && hitDeck(x, y) && moveDraw()) return; A.sync(110); };
  function moveDraw() { const opts = G().options(P.me, know); if (opts.some(m => m.k === 'draw')) { P.act({ k: 'draw' }); return true; } return false; }
  A.end = () => { document.body.style.cursor = ''; };
  A.key = e => { const k = '1234567890'.indexOf(e.key); if (k >= 0 && G().turn === P.me && G().phase === 'play') { const l = sorted(); if (l[k] !== undefined) choose(l[k]); } };
  A.over = done => {
    over = true; const s = st(), r = s.result; A.sync(500); info(); const card = []; if (r.void) return { res: '', card: null };
    if (r.w >= 0) { S.lamp(plates[r.w].x, r.w === P.me ? hy : plates[r.w].y, rgbOf(4), .8); P.sound(r.w === P.me ? 'win' : 'lose'); }
    card.push(P.el('h2', '', r.w < 0 ? '비겼어요' : r.w === P.me ? '이겼어요' : r.places?.[P.me] ? P.fill('{0}등', r.places[P.me]) : P.fill('{0} 승리', P.name(r.w))));
    if (r.left !== undefined) card.push(P.el('p', '', P.fill('{0} 님이 나갔어요', P.name(r.left)))); else if (r.out) card.push(P.el('p', '', '아무도 더 낼 수 없어서 카드가 적은 쪽이 이겨요'));
    const res = r.w === P.me ? 'win' : r.w < 0 ? 'draw' : 'loss';
    { const list = P.el('ul', 'cp-rank'), order = P.seats.map((_, i) => i).filter(i => r.hands[i] !== null).sort((a, b) => r.places ? r.places[a] - r.places[b] : r.hands[a] - r.hands[b]); for (const i of order) { const li = P.el('li', i === P.me ? 'me' : ''), nm = P.el('span', '', P.name(i)); nm.dataset.noI18n = ''; li.append(nm, P.el('span', i === r.w ? 'plus' : '', r.places && !r.hands[i] ? P.fill('{0}등', r.places[i]) : i === r.w && !r.hands[i] ? '다 냈어요' : P.fill('{0}장 남음', r.hands[i]))); list.append(li); } card.push(list); }
    return { res, card };
  };
  return A;
};
window.UnoLobby = P => {
  const S = CardsScene, W = P.W, H = P.H, cx = W/2, cy = H/2, w = 92, h = w*RT, SHOW = [22, 32, 104, 57, 82], LOOSE = [98, 20];
  S.table({ x: cx - 2000, y: cy - 2000, w: 4000, h: 4000, r: 60 }); S.lamp(cx, cy, rgbOf(4), .5); S.tone(rgbOf(3));
  SHOW.forEach((c, i) => { const t = (i - 2)*.23; S.set('l' + i, { x: cx + Math.sin(t)*250, y: cy + 262 - Math.cos(t)*250, w, h, rot: t, z: 4 + i*1.6, face: c, back: 108, up: 1, alpha: 1 }, { ms: 0 }); });
  [[-128, -124, .3], [112, -128, -.24]].forEach(([x, y, r], i) => S.set('s' + i, { x: cx + x, y: cy + y, w: w*.86, h: h*.86, rot: r, z: 0, face: LOOSE[i], back: 108, up: 1, alpha: 1 }, { ms: 0 }));
  let k = 0; return () => { const i = k++ % 2, m = Math.floor(Math.random()*108); S.tone(rgbOf(m >= 100 ? 4 : m/25 | 0), cx, cy); if (S.has('s' + i)) S.set('s' + i, { up: -1 }, { ms: 950, lift: 80, ease: 'even', face: m, order: false }); };
  function rgbOf(c) { return RGB[c] || RGB[4]; }
};
})();
