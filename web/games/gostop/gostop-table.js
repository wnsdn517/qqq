// What a hand of hwatu looks like on the table of cards-scene.js: the hand, the floor by months round the deck, what everybody has taken, and the questions a move may bring
(() => {
'use strict';
const RT = 374/232, KEY = { light: 0, beast: 1, ribbon: 2, plain: 3 }, WHY = { kiss: '쪽', ttadak: '따닥', bomb: '폭탄', heap: '뻑 먹기', sweep: '싹쓸이' }, HUE = [[1, .55, .6], [1, .75, .82], [1, .66, .76], [.75, .6, 1], [.55, .62, 1], [1, .45, .5], [.95, .45, .5], [.95, .95, .8], [1, .82, .3], [1, .5, .25], [.72, .55, 1], [.6, .75, .95]], RGB = [[.35, .57, 1], [1, .48, .42], [.18, .77, .63], [1, .71, .24]];
const sign = x => (x > 0 ? '+' : '') + x;
window.GostopTable = P => {
  const S = CardsScene, BACK = P.art.BACK, A = { quiet: true }; let W, H, hw, fw, cw, fx, fy, gx, gy, hy, rows, gotY, plates = [], slots = {}, held = null, chosen = null, flash = null, over = false, ready = false, u = 1;
  const G = () => P.G, st = () => P.G.state, n = P.seats.length, min = () => st().min, know = j => P.T?.know(j), mine = () => st().hands[P.me], colour = i => RGB[i === P.me ? 0 : 1 + (i + n - P.me - 1) % 3], others = Array.from({ length: n - 1 }, (_, k) => (P.me + 1 + k) % n), sorted = () => mine().slice().sort((a, b) => (know(a) ?? a + 99) - (know(b) ?? b + 99));
  A.layout = () => {
    W = A.W = P.W; H = P.H; u = P.k; const top = P.wide ? 76 : 62, foot = P.wide ? 18 : 12, col = Math.min(W - 16, P.wide ? 980 : 460); S.table({ x: P.wide ? 28 : -30, y: P.wide ? 66 : -30, w: P.wide ? W - 56 : W + 60, h: P.wide ? H - 82 : H + 60, r: P.wide ? 44 : 30 });
    const most = min() ? { 2: 10, 3: 7, 4: 5 }[n] : n === 2 ? 10 : 7; rows = P.wide || most <= 5 ? 1 : 2; hw = P.wide ? 70*u : Math.min(62*u, (col - 8)/(rows === 1 ? 5.3 : Math.ceil(most/2) + .25)); const hh = hw*RT; A.step = P.wide ? hw + 6 : (col - hw)/Math.max(1, Math.ceil(most/rows) - 1) > hw + 5 ? hw + 5 : (col - hw)/Math.max(1, Math.ceil(most/rows) - 1); A.lift = hh*.72; hy = H - foot - hh/2 - (rows - 1)*A.lift; cw = P.wide ? 40*u : 31*u;
    const handTop = hy - hh/2, ch = cw*RT; gotY = handTop - 14 - ch/2; plates[P.me] = { x: P.wide ? W/2 - col/2 + 60 : 66, y: gotY - ch/2 - 26 }; const each = col/(n - 1), ow = P.wide ? 30*u : n > 2 ? 20*u : 27*u; others.forEach((s, k) => { const x0 = W/2 - col/2 + each*k; plates[s] = { x: x0 + (P.wide || n > 2 ? each/2 : 66), y: top + 22, x0: x0 + 4, w: each - 8, got: top + 50 + ow*RT/2, cw: ow }; });
    const oppEnd = top + 50 + ow*RT*(n > 2 && !P.wide ? 2.06 : 1) + 8, myTop = plates[P.me].y - 24; fy = (oppEnd + myTop)/2; const room = myTop - oppEnd - 6; gy = Math.min(P.wide ? 130 : 104, room/3); fw = Math.min(P.wide ? 66 : 46, (gy - 8)/RT); gx = P.wide ? Math.min(120, col/5) : col/5; fx = W/2;
    P.seats.forEach((_, i) => P.put(P.plate(i), plates[i].x, plates[i].y)); A.col = col; info(); A.sync(0); if (ready && P.G?.turn === P.me) moves();
  };
  // months round the deck: the places nearest to it first
  const CELL = [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0], [-2, -1], [2, 1], [2, -1], [-2, 1], [-2, 0], [2, 0]];
  function cell(m) { if (slots[m] === undefined) { const used = new Set(Object.values(slots)); let k = 0; while (used.has(k)) k++; slots[m] = k; } const [a, b] = CELL[slots[m] % CELL.length]; return { x: fx + a*gx, y: fy + b*gy }; }
  function capture(i, j) {      // what somebody has taken, by kind
    const g = { 0: [], 1: [], 2: [], 3: [] }; for (const q of st().got[i]) { const c = know(q); if (c !== undefined) g[KEY[Gostop.kind(c)]].push(q); } const k = KEY[Gostop.kind(know(j))], at = g[k].indexOf(j), me = i === P.me, x0 = me ? W/2 - A.col/2 + 2 : plates[i].x0, w = me ? A.col - 4 : plates[i].w, c = me ? cw : plates[i].cw, two = !me && n > 2 && !P.wide, share = two ? [.42, .54, .54, .42] : [.17, .24, .24, .32], start = two ? [0, .46, 0, .58] : [0, .185, .44, .695], bx = x0 + w*start[k], bw = w*(two ? [.42, .54, .54, .42][k] : share[k]), stp = Math.min(c*.5, (bw - c)/Math.max(1, g[k].length - 1)); return { x: bx + c/2 + at*stp, y: me ? gotY : plates[i].got + (two && k > 1 ? c*RT + 3 : 0), w: c, h: c*RT, z: 1 + at*.2 };
  }
  function handAt(k, len) { const per = rows === 1 ? len : Math.ceil(Math.max(len, 6)/2), r = rows === 1 || len <= 5 ? 0 : k < len - per ? 0 : 1, cnt = rows === 1 || len <= 5 ? len : r ? per : len - per, q = r ? k - (len - per) : k; return { x: W/2 + (q - (cnt - 1)/2)*A.step, y: hy + (rows > 1 && len <= 5 ? A.lift*.6 : r*A.lift), z: 2 + r*2 + k*.1 }; }
  function spot(j) {
    const s = st(), f = know(j), up = f === undefined ? 0 : 1, base = { face: f ?? BACK, back: BACK, up, rot: 0, alpha: 1, glow: null, dim: 0 };
    if (flash?.js.includes(j)) { const k = flash.js.indexOf(j), m = flash.js.length; return { ...base, x: W/2 + (k - (m - 1)/2)*(fw*1.5 + 6), y: fy, w: fw*1.45, h: fw*1.45*RT, z: 60 + k, glow: [1, .8, .3] }; }
    const me = mine(); if (me.includes(j)) { const l = sorted(), at = handAt(l.indexOf(j), l.length), pickable = P.T.G.turn === P.me && !over, fit = pickable && G().phase === 'play' && f !== undefined && s.piles[Gostop.month(f)] && window.Fx?.hints.on !== false; return { ...base, x: at.x, y: at.y - (fit ? 5 : 0) - (held === j ? 12 : 0) - (chosen === j ? 18 : 0), w: hw, h: hw*RT, z: at.z + (held === j || chosen === j ? 14 : 0), glow: fit ? [1, .78, .28] : null, dim: chosen !== null && chosen !== j ? .4 : 0 }; }
    for (const i of others) { const k = s.hands[i].indexOf(j); if (k >= 0) { const p = plates[i], c = P.wide ? 22 : 17, far = n > 2 && !P.wide; return { ...base, x: far ? p.x - (s.hands[i].length - 1)*3.500 + k*7 : p.x + 78 + k*(P.wide ? 12 : 9), y: far ? p.y - 15 : p.y, w: far ? 13 : c, h: (far ? 13 : c)*RT, z: k*.1, ...(far ? { alpha: 0 } : null) }; } }
    for (let i = 0; i < n; i++) if (s.got[i].includes(j) && f !== undefined) return { ...base, ...capture(i, j), dim: over && s.result?.w >= 0 && s.result.w !== i ? .45 : 0 };
    if (G().flipped === j) return { ...base, x: fx, y: fy - 14, w: fw*1.25, h: fw*1.25*RT, z: 40, glow: [1, .8, .3] };
    if (f !== undefined && s.piles[Gostop.month(f)]?.js.includes(j)) { const m = Gostop.month(f), p = s.piles[m], k = p.js.indexOf(j), c = cell(m), len = p.js.length, of = G().of.includes(j) && G().turn === P.me; return { ...base, x: c.x + (k - (len - 1)/2)*(len > 2 ? 11 : fw*.36), y: c.y + (k - (len - 1)/2)*5, w: fw, h: fw*RT, rot: (((j*37) % 7) - 3)*.016, z: 1 + k, glow: of ? [.45, .7, 1] : null, dim: G().of.length && G().turn === P.me && !of ? .5 : 0 }; }
    return { ...base, x: fx, y: fy, w: fw, h: fw*RT, z: 30 };
  }
  function deck() { const left = 48 - st().top, c = Math.ceil(left/4); for (let k = 0; k < 6; k++) { if (k < c) S.set('deck' + k, { x: fx - k*.7, y: fy - k*1.5, w: fw, h: fw*RT, z: k*1.6, rot: 0, up: 0, face: BACK, back: BACK, alpha: 1, dim: 0 }, { ms: 0 }); else S.drop('deck' + k); } }
  A.sync = (ms = 340, delay = 0) => { if (!P.G || !ready) return; for (const m in slots) if (!st().piles[m]) delete slots[m]; let k = 0; for (let j = 0; j < 48; j++) if (S.has('c' + j)) { const to = spot(j), it = S.get('c' + j), stays = mine().includes(j) && Math.abs(it.w - to.w) < 1, far = !stays && Math.hypot(to.x - it.x, to.y - it.y) > 30; S.set('c' + j, to, { ms, delay: far ? k++*delay : 0, order: far, ...(stays ? { lift: 6 } : null) }); } deck(); };
  function info() { if (!P.G || !st().got.length) return; P.seats.forEach((_, i) => { const e = P.plate(i), t = min() ? null : G().tally(i), p = min() ? Gostop.tallyMin(st().got[i].map(know).filter(c => c !== undefined)).sum : t.sum; e.querySelector('.v').textContent = P.fill('{0}점', p) + (st().go[i] ? ' · ' + P.fill('{0}고', st().go[i]) : ''); let m = e.querySelector('.mo'); if (!m) { m = P.el('small', 'mo'); e.append(m); } const x = st().money[i]; m.textContent = x ? sign(x) : ''; m.classList.toggle('minus', x < 0);
      if (!min()) { const l = P.label('n' + i, 'npl'), last = capPlain(i); if (t.plain > 2 && last) { l.textContent = t.plain; P.put(l, Math.min(W - 13, last.x + last.w/2 - 1), last.y + last.h/2 - 3); } else P.unlabel('n' + i); } }); }
  const capPlain = i => { const js = st().got[i].filter(j => know(j) !== undefined && Gostop.kind(know(j)) === 'plain'); return js.length ? capture(i, js[js.length - 1]) : null; };

  A.deal = async plan => {
    over = false; ready = true; slots = {}; held = chosen = flash = null; S.hush(0); for (let j = 0; j < 48; j++) if (S.has('c' + j)) S.set('c' + j, { x: fx, y: fy, up: 0, dim: 0, glow: null, rot: 0, w: fw, h: fw*RT }, { ms: 360, delay: j*4, lift: 20 }); for (let i = 0; i < n; i++) P.unlabel('n' + i); await P.wait(560); for (let j = 0; j < 48; j++) S.drop('c' + j); info(); deck(); if (st().hand > 1 || st().carry > 1) P.say(P.fill('{0}번째 판', st().hand), st().carry > 1 ? P.fill('이번 판은 {0}배', st().carry) : '', 'soft');
    plan.forEach(([j, who], i) => { const s = spot(j), to = who === 'open' ? { ...s, ...spreadAt(i, plan), up: 0, z: 1 } : s; S.set('c' + j, { ...to, up: 0 }, { from: { ...to, x: fx, y: fy, w: fw, h: fw*RT, up: 0, z: 12, back: BACK }, ms: 320, delay: i*34*P.scale, lift: 34 }); if (i % 2 === 0) setTimeout(() => P.sound('slide', to.x), i*34*P.scale); });
    await P.wait(plan.length*34 + 360); if (mine().some(j => know(j) !== undefined)) P.sound('flip'); A.sync(420);
  };
  const spreadAt = (i, plan) => { const open = plan.filter(p => p[1] === 'open'), k = open.findIndex(p => p[0] === plan[i][0]), [a, b] = CELL[k % CELL.length]; return { x: fx + a*gx, y: fy + b*gy, w: fw, h: fw*RT }; };
  let lt = 0; A.learn = j => { if (!S.has('c' + j) || !mine().includes(j)) return; clearTimeout(lt); lt = setTimeout(() => A.sync(360), 40); };
  A.play = async ev => {
    chosen = held = null; for (const e of ev) {
      const at = e.p === undefined ? null : plates[e.p], up = e.p === P.me ? ' up' : '';
      if (e.k === 'laid') { P.sound('fan'); A.sync(420, 30); await P.wait(620); }
      if (e.k === 'play' || e.k === 'pass') { A.sync(160); if (e.k === 'pass') P.bubble(e.p, '넘기고 뒤집기', up); }
      if (e.k === 'shake') { flash = e; P.sound('shake'); P.bubble(e.p, '흔들기', 'hot' + up); A.sync(300); await P.wait(1150); flash = null; }
      if (e.k === 'bomb') { P.say('폭탄', '', 'hot'); S.ring(fx, fy, [1, .4, .3], 1.3, 700, 1200); P.sound('boom'); }
      if (e.k === 'put') { A.sync(230, 60); const m = Gostop.month(know(e.js[0])); S.tone(HUE[m]); await P.wait(210); const c = st().piles[m] && slots[m] !== undefined ? cell(m) : { x: fx, y: fy }; P.sound('slap', c.x); if (e.on.length) S.ring(c.x, c.y, [1, .85, .5], .7, 150, 600); await P.wait(260); }
      if (e.k === 'turn') { const s = spot(e.j); S.set('c' + e.j, s, { from: { ...s, x: fx, y: fy, w: fw, h: fw*RT, up: 0, z: 14, back: BACK }, ms: 420, lift: 70 }); deck(); P.sound('flip', fx); await P.wait(300); A.sync(260); await P.wait(170); P.sound('slap', s.x); await P.wait(230); }
      if (e.k === 'take') { A.sync(380, 45); P.sound('sweep', at.x); await P.wait(360 + e.js.length*40); info(); }
      if (e.k === 'steal') { P.say(WHY[e.why], e.got.length ? P.fill('피 {0}장을 가져와요', e.got.length) : '', e.p === P.me ? 'good' : '', 1100); A.sync(420, 50); await P.wait(620); info(); }
      if (e.k === 'ssa') { P.say('뻑', '세 장이 그대로 남아요', 'bad', 1100); P.sound('thud'); A.sync(300); await P.wait(620); }
      if (e.k === 'go') { P.say(P.fill('{0}고', e.n), '', 'hot', 1200); P.sound('go'); S.ring(at.x, at.y, colour(e.p), 1.1, 620, 1200); info(); await P.wait(850); }
      if (e.k === 'stop') { P.say('스톱', '', e.p === P.me ? 'good' : '', 1100); P.sound('go'); await P.wait(800); }
      if (e.k === 'four') { flash = e; A.sync(300); P.say('총통', '같은 달 네 장', 'hot', 1500); await P.wait(1400); flash = null; }
      if (e.k === 'void') { P.say('카드를 다시 나눠요', P.left ? P.fill('{0} 님이 나갔어요', P.left) : '', 'soft', 2000); await P.wait(900); }
    } if (!ev.length) A.sync(160); info();
  };
  A.pace = () => 480 + Math.random()*420;
  A.turn = s => { S.lamp(s === P.me ? W/2 : plates[s].x, s === P.me ? hy : plates[s].y + 30, colour(s), .45); A.sync(220); if (s === P.me) moves(); };
  function moves() {
    const g = G(); chosen = null; if (g.phase === 'go') { const t = g.tally(P.me); return P.bar(P.button(P.fill('{0}고', st().go[P.me] + 1), () => P.act({ k: 'go' }), 'hot'), P.button(P.fill('스톱 · {0}점', t.sum + st().go[P.me]), () => P.act({ k: 'stop' }), 'primary')); } if (g.phase === 'pick') return high(P.note('어느 쪽을 가져올까요?'));
    const kids = [], by = {}; for (const j of mine()) (by[Gostop.month(know(j))] ||= []).push(j); if (!min()) for (const k in by) if (by[k].length === 4 && g.can(P.me, { k: 'four', js: by[k] })) kids.push(P.button('총통으로 이기기', () => P.act({ k: 'four', js: by[k] }), 'hot')); if (st().free[P.me]) kids.push(P.button(P.fill('카드 안 내고 뒤집기 ({0})', st().free[P.me]), () => P.act({ k: 'pass' }))); high(P.bar(...kids));
  }
  // questions stand between the floor and the hand
  const high = b => { b.style.bottom = H - (hy - hw*RT/2) + 12 + 'px'; return b; };
  function choose(j) {
    const g = G(); if (g.turn !== P.me) return; if (g.phase === 'pick') { if (g.of.includes(j)) P.act({ k: 'pick', j }); return; } if (g.phase !== 'play' || !mine().includes(j) || know(j) === undefined) return;
    const m = Gostop.month(know(j)), own = mine().filter(x => Gostop.month(know(x)) === m && x !== j), c = st().piles[m]?.js.length || 0; if (!min() && own.length >= 2 && c < 2) { const two = own.slice(0, 2), kind = c ? 'bomb' : 'shake'; chosen = j; A.sync(160); high(P.bar(P.button(c ? '폭탄' : '흔들기', () => { chosen = null; P.act({ k: 'play', j, [kind]: two }); }, 'hot'), P.button('이 장만 내기', () => { chosen = null; P.act({ k: 'play', j }); }), P.button('취소', () => { moves(); A.sync(160); }))); return; }
    P.act({ k: 'play', j });
  }
  const can = id => { const j = +id.slice(1), g = P.G; if (id[0] !== 'c' || !g || g.turn !== P.me) return false; return g.phase === 'pick' ? g.of.includes(j) : g.phase === 'play' && mine().includes(j); }, hit = (x, y) => { const id = S.pick(x, y, can); return id ? +id.slice(1) : null; };
  let from = null; A.down = (x, y) => { from = held = hit(x, y); if (held !== null) A.sync(90); }; A.hover = (x, y, mouse) => { const h = hit(x, y); if (!mouse && from === null) return; if (h !== held) { held = h; A.sync(110); } document.body.style.cursor = mouse && h !== null ? 'pointer' : ''; }; A.tap = (x, y) => { const h = hit(x, y); from = null; held = null; if (h !== null) choose(h); else A.sync(110); }; A.end = () => { document.body.style.cursor = ''; };
  A.key = e => { const k = '1234567890'.indexOf(e.key); if (k >= 0 && G().turn === P.me && G().phase !== 'go') { const l = G().phase === 'pick' ? G().of : sorted(); if (l[k] !== undefined) choose(l[k]); } };
  A.over = done => {
    over = true; const s = st(), r = s.result; A.sync(500); info(); const card = []; for (let i = 0; i < n; i++) P.unlabel('n' + i); if (r.void) return { res: '', card: null, money: s.money[P.me] }; if (r.w >= 0) { S.lamp(plates[r.w].x, r.w === P.me ? hy : plates[r.w].y, colour(r.w), .8); P.sound(r.w === P.me ? 'gain' : 'thud'); }
    card.push(P.el('h2', '', r.w < 0 ? min() ? '비겼어요' : '나가리' : r.w === P.me ? '이겼어요' : P.fill('{0} 승리', P.name(r.w)))); if (r.left !== undefined) card.push(P.el('p', '', P.fill('{0} 님이 나갔어요', P.name(r.left)))); else if (r.w < 0 && !min()) card.push(P.el('p', '', P.fill('다음 판은 {0}배예요', r.carry)));
    const ul = P.el('ul', 'cp-parts'); for (const [t, p] of r.parts || []) { const li = P.el('li', '', t); li.append(P.el('b', '', p)); ul.append(li); } if (r.go) { const li = P.el('li', '', P.fill('{0}고', r.go)); li.append(P.el('b', '', '+' + r.go)); ul.append(li); } for (const [t, x] of r.times || []) { const li = P.el('li', 'x', t); li.append(P.el('b', '', '×' + x)); ul.append(li); } if (ul.children.length) card.push(ul);
    const list = P.el('ul', 'cp-rank'), order = P.seats.map((_, i) => i).sort((a, b) => s.money[b] - s.money[a]); for (const i of order) { const li = P.el('li', i === P.me ? 'me' : ''), nm = P.el('span', '', P.name(i)); nm.dataset.noI18n = ''; li.append(nm); for (const x of r.lacks?.[i] || []) li.append(P.el('small', '', x)); const g = r.gains[i]; const v = P.el('span', g > 0 ? 'plus' : '', sign(g)); if (s.hand > 1) v.append(P.el('em', '', P.fill('합계 {0}', sign(s.money[i])))); li.append(v); list.append(li); } card.push(list);
    const m = s.money, top = Math.max(...m), res = !done ? r.w === P.me ? 'win' : r.w < 0 ? '' : 'loss' : m[P.me] === top ? m.filter(x => x === top).length > 1 ? 'draw' : 'win' : 'loss'; if (done) { card[0].textContent = res === 'win' ? '최종 승리' : res === 'draw' ? '비겼어요' : P.fill('{0} 최종 승리', P.name(order[0])); } return { res, card, money: m[P.me] };
  };
  return A;
};
window.GostopLobby = P => { const S = CardsScene, W = P.W, H = P.H, cx = W/2, cy = H/2, w = 76, h = w*RT, LIGHT = [0, 8, 28, 40, 44], LOOSE = [4, 20, 36, 33, 9, 16, 24]; S.table({ x: cx - 250, y: cy - 210, w: 500, h: 420, r: 46 }); S.lamp(cx, cy, [1, .8, .7], .5); S.tone([1, .66, .76]);
  LIGHT.forEach((c, i) => { const t = (i - 2)*.19; S.set('l' + i, { x: cx + Math.sin(t)*290, y: cy + 250 - Math.cos(t)*290 + 50, w, h, rot: t, z: 3 + i*1.5, face: c, back: 48, up: 1, alpha: 1 }, { ms: 0 }); }); [[-170, -120, .4], [-78, -138, -.2], [20, -128, .15], [112, -140, -.35], [180, -70, .5], [186, 130, .3]].forEach(([x, y, r], i) => S.set('s' + i, { x: cx + x, y: cy + y, w: w*.8, h: h*.8, rot: r, z: 0, face: LOOSE[i], back: 48, up: 1, alpha: 1 }, { ms: 0 })); let k = 0;
  return () => { const i = k++ % 6, m = Math.floor(Math.random()*48); S.tone(HUE[m >> 2]); if (S.has('s' + i)) S.set('s' + i, { up: -1 }, { ms: 950, lift: 80, ease: 'even', face: m, order: false }); }; };
})();
