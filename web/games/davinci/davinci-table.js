// What a game of the Da Vinci code looks like on the table of cards-scene.js, seen leaning: a tile that is still secret stands, its number towards its owner; one that was found lies open before its place. In the middle the
// tiles nobody has taken, below my row, above the others'. A number is asked for on the keys that come up in the middle. window.DavinciTable (the table) and window.DavinciLobby (the start screen).
(() => {
'use strict';
const AR = 1.5, THICK = .30, LEAN = 1.06, YES = [.35, 1, .62], NO = [1, .55, .3], LIGHT = [1, .95, .8];
window.DavinciTable = P => {
  const S = CardsScene, A = { quiet: true }, me = P.me; let W = 360, H = 640, ready = false, over = false, base = {}, plates = [], rows = [], mid = null, sel = [], aim = null, asked = null, told = null, wrong = null, joker = null, local = null, first = { draw: true, guess: true }, order = 0;
  const G = () => P.G, st = () => P.G.state, n = P.seats.length, know = j => P.T?.know(j), K = () => G().K, pic = j => { const f = G().face(j) ?? know(j), c = G().colour(j); return f === undefined ? 26 + c : c*13 + G().num(f); }, my = () => !over && G().turn === me, now = p => my() && G().phase === p;
  // a place on the screen -> on the table: xs, sy where the lower edge is seen, w how wide it is seen
  const at = (xs, sy, w, stands, layer) => { const q = S.onTable(xs, sy), k = S.project(q.x, q.y).k, tw = w/k, h = tw*AR; return { x: q.x, y: q.y - h/2*(stands ? Math.cos(LEAN) : 1), z: 0, w: tw, h, thick: tw*THICK, lean: stands ? LEAN : 0, layer, rot: 0 }; };
  const frame = q => { const s = Math.sin(q.lean), c = Math.cos(q.lean), t = q.w*THICK, z = q.z + (q.lean ? 0 : t), a = S.project(q.x, q.y - q.h/2*c, z + q.h*s), b = S.project(q.x, q.y + q.h/2*c, z), w = q.w*(a.k + b.k)/2; return { x: (a.x + b.x)/2 - w/2, y: a.y, w, h: b.y - a.y }; };
  const row = s => s === me && local ? local : st().players[s].hole;
  A.layout = () => {
    W = A.W = P.W; H = P.H; ready = true; S.table({ x: W/2 - 3000, y: H/2 - 3000, w: 6000, h: 6000, r: 30 }); const top = P.wide ? 88 : 80, others = Array.from({ length: n - 1 }, (_, k) => (me + 1 + k) % n), m = others.length, u = Math.max(.72, Math.min(1.25, H/780));
    if (P.wide) { others.forEach((s, k) => { const cx = W*(k + .5)/m, room = W/m - 50; plates[s] = { x: cx, y: top }; rows[s] = { cx, y: top + 122*u, room, w: 58*u, fall: 22*u }; }); }
    else if (m === 1) { const s = others[0]; plates[s] = { x: W/2, y: top + 8 }; rows[s] = { cx: W/2, y: top + 95, room: W - 16, w: 44, fall: 15 }; }
    else { const block = Math.min(m > 2 ? 82 : 96, (H - 430)/m + 6), w = Math.min(m > 2 ? 36 : 40, block*.44); others.forEach((s, k) => { const y = top - 6 + (k + 1)*block - block*.2; plates[s] = { x: 52, y: y - w*.62 }; rows[s] = { cx: (W + 56)/2, y, room: W - 156, w, fall: block*.11, end: W - 25 }; }); }
    const mw = P.wide ? 70*u : 48*Math.min(1, H/700), y = H - (P.wide ? 30 : 24); rows[me] = { cx: W/2, y, room: P.wide ? Math.min(W - 80, 1000) : W - 14, w: mw, fall: -mw*.36 }; const line = y - mw*(AR*1.42 + .36) - 34; plates[me] = { x: P.wide ? W/2 - 210 : 62, y: line }; A.line = line;
    const y0 = Math.max(...others.map(s => rows[s].y + rows[s].fall)) + 16, y1 = line - 88; mid = { y0, y1, x: W/2 }; P.seats.forEach((_, i) => { P.put(P.plate(i), plates[i].x, plates[i].y); }); const F = document.getElementById('felt'); F.style.setProperty('--say', line - 64 + 'px'); F.style.setProperty('--line', line + 'px'); F.style.setProperty('--right', (P.wide ? W/2 - 270 : 12) + 'px'); A.sync(0); if (my()) moves(); if (aim !== null) keys();
  };
  // the tiles nobody has taken lie in the middle, the black ones above the white ones, each where it lay from the start
  function pool() { const k = K(), h = mid.y1 - mid.y0, two = P.wide ? false : h > 185, per = two ? Math.ceil(k/2) : k, lines = two ? 4 : 2, step = Math.min((Math.min(W, P.wide ? 900 : 440) - 16)/per, P.wide ? 66 : 54), w = Math.min(step*.84, h/lines/AR*.98), dy = Math.min(h/lines, w*AR*1.02 + 5), y = (mid.y0 + mid.y1)/2 + dy*lines/2 - 4; return j => { const c = G().colour(j), i = j % k, r = c*(two ? 2 : 1) + (two ? i/per | 0 : 0), len = two && i >= per ? k - per : per, x = W/2 + (i % per - (len - 1)/2)*step, q = at(x, y - (lines - 1 - r)*dy, w, false, 0); return { ...q, rot: ((j*37 % 11) - 5)*.012 }; }; }
  const hold = s => { const r = rows[s], w = r.w*(s === me ? .92 : .9); return s === me ? at(P.wide ? W/2 - 80 : W/2 - 4, A.line + w*.68, w, true, 40) : r.end ? at(r.end, r.y, w, true, 6) : at(plates[s].x + (P.wide ? 92 : 78), plates[s].y + (P.wide ? 26 : 20), w*.84, true, 6); };
  function places() {
    const s = st(), pos = {}, pl = pool(); for (const j of s.pool) pos[j] = pl(j); if (s.drawn >= 0) { const o = G().phase === 'answer' ? s.ask.s : s.ask && ['hit', 'miss', 'yes'].includes(G().phase) ? s.ask.s : order; pos[s.drawn] = { ...hold(o), held: o }; } if (joker) pos[joker.j] = { ...hold(me), held: me };
    s.players.forEach((p, q) => { const l = row(q), r = rows[q], len = Math.max(l.length, 1), step = Math.min(r.w*1.12, r.room/len), w = Math.min(r.w, step*.93); l.forEach((j, k) => { const x = r.cx + (k - (len - 1)/2)*step, flat = G().up(j) || over && G().face(j) !== undefined; pos[j] = { ...at(x, r.y + (flat ? r.fall : 0), w, !flat, flat ? 2 : q === me ? 30 : 5), seat: q, flat }; }); }); return pos;
  }
  A.sync = (ms = 300) => {
    if (!ready || !P.G?.state?.players?.length || !st().hand) return; base = places(); const s = st(), k = K();
    for (let j = 0; j < 2*k; j++) { const q = base[j], id = 'c' + j; if (!q) { S.drop(id); continue; } const known = know(j) !== undefined || G().face(j) !== undefined, mine = q.seat === me || q.held === me, lift = sel.includes(j) || aim === j || asked?.j === j; let glow = lift ? LIGHT : null; if (told?.j === j) glow = told.ok ? YES : NO; if (wrong === j) glow = NO; if (!glow && now('draw') && q.seat === undefined && q.held === undefined) glow = null;
      const raise = lift ? 12 : 0, c = Math.cos(q.lean), f = known && (mine || q.flat || G().face(j) !== undefined); S.set(id, { x: q.x, y: q.y - raise*c, z: raise*(q.lean ? Math.sin(q.lean) : 1), w: q.w, h: q.h, thick: q.thick, lean: q.lean, layer: lift && !q.lean ? 20 : q.layer, rot: q.rot, face: f ? pic(j) : 26 + G().colour(j), up: f ? 1 : 0, glow, dim: q.seat !== undefined && s.players[q.seat].folded ? .6 : 0, alpha: 1 }, { ms, lift: S.has(id) && Math.hypot(S.get(id).x - q.x, S.get(id).y - q.y) > 70 ? 46 : 0 }); }
    info();
  };
  function info() { P.seats.forEach((_, i) => { const p = st().players[i], k = G().hidden(i).length, e = P.plate(i); e.querySelector('.v').textContent = p.done ? P.fill('{0}등', n - st().order.indexOf(i)) : P.fill('{0}개', k); e.classList.toggle('off', p.folded || p.done); }); }
  A.deal = async () => { over = false; aim = asked = told = wrong = joker = local = null; sel = []; first = { draw: true, guess: true }; order = st().first; S.clear(); P.unlabel('keys'); P.sound('fan'); A.sync(0); await P.wait(420); };
  let lt = 0; A.learn = () => { clearTimeout(lt); lt = setTimeout(() => A.sync(320), 30); };
  const mark = (j, text, cls = '') => { const q = base[j]; if (!q) return; const f = frame(q), e = P.label('ask', 'ask'); e.className = 'lb ask ' + cls; e.dataset.noI18n = ''; e.textContent = text; e.style.animation = 'none'; void e.offsetWidth; e.style.animation = ''; P.put(e, Math.max(26, Math.min(W - 26, f.x + f.w/2)), q.seat === me ? f.y - 34 : f.y + f.h + 24); }, nm = v => v === Davinci.JOKER ? '–' : String(v);
  A.play = async ev => {
    for (const e of ev) {
      if (e.p === me && e.k !== 'yes' && e.k !== 'no') close();
      if (e.k === 'start') { sel = []; P.sound('slide'); A.sync(420); await P.wait(420); }
      if (e.k === 'sort') { local = joker = null; A.sync(320); P.sound('slap'); await P.wait(260); }
      if (e.k === 'draw') { order = e.p; P.sound('slide'); A.sync(380); await P.wait(380); }
      if (e.k === 'guess') { asked = e; A.sync(180); mark(e.j, nm(e.v) + '?'); P.sound('ask'); const q = plates[e.q]; S.lamp(q.x, q.y + 50, [1, .8, .6], .5); await P.wait(820); }
      if (e.k === 'hit') { asked = null; told = { j: e.j, ok: true }; P.sound('hit'); A.sync(420); mark(e.j, '맞음', 'yes'); const q = base[e.j]; if (q) S.ring(q.x, q.y, YES, .8, 260, 800); await P.wait(820); told = null; P.unlabel('ask'); A.sync(200); }
      if (e.k === 'no') { asked = null; told = { j: e.j, ok: false }; P.sound('miss'); A.sync(160); mark(e.j, '아니에요', 'no'); await P.wait(760); told = null; P.unlabel('ask'); A.sync(200); }
      if (e.k === 'wrong') { wrong = e.j; P.sound('flip'); A.sync(360); await P.wait(620); }
      if (e.k === 'put') { wrong = joker = null; P.sound('slap'); A.sync(420); await P.wait(420); }
      if (e.k === 'opened') { P.sound('flip'); told = { j: e.j, ok: false }; A.sync(420); await P.wait(620); told = null; }
      if (e.k === 'out') { info(); P.say(e.p === me ? '다 들켰어요' : P.fill('{0} 님은 다 들켰어요', P.name(e.p)), '', e.p === me ? 'bad' : '', 1500); P.sound(e.p === me ? 'lose' : 'win'); await P.wait(900); }
      if (e.k === 'skip') { P.bubble(e.p, '넘김'); await P.wait(260); }
      if (e.k === 'fold') { P.bubble(e.p, '나갔어요'); asked = null; P.unlabel('ask'); A.sync(300); await P.wait(300); }
      if (e.k === 'void') { P.say('카드를 다시 나눠요', P.left ? P.fill('{0} 님이 나갔어요', P.left) : '', 'soft', 2000); await P.wait(900); }
    } if (!ev.length) A.sync(200); info();
  };
  A.pace = () => ({ answer: 260, sort: 200, put: 200, start: 500, draw: 500 })[G().phase] ?? 800 + Math.random()*700;
  let run = 0; const until = async f => { const k = ++run; for (let i = 0; i < 900; i++) { if (k !== run || P.game !== A) return false; if (f()) return true; await new Promise(r => setTimeout(r, 30)); } return false; };
  A.turn = async s => {
    const ph = G().phase; if (ph !== 'answer') { order = s; const p = plates[s]; S.lamp(p.x, p.y + (s === me ? 30 : 50), s === me ? [1, .92, .8] : [1, .7, .5], .5); } A.sync(200); if (s !== me) return; if (!G().quiet) return moves();
    // what only I can do and need not think about: say whether the number is right, stand the tiles in order. A joker's place I choose
    if (!await until(() => G().turn === me && G().phase === ph && G().sees(me, know))) return;
    if (ph === 'answer') return P.T.act({ k: G().num(know(st().ask.j)) === st().ask.v ? 'yes' : 'no' });
    if (ph === 'sort') { const js = st().players[me].hole, isJ = j => G().num(know(j)) === Davinci.JOKER; let l = G().row(js.filter(j => !isJ(j)), know); for (const j of js.filter(isJ)) { local = l; const i = await ask(j); if (i === null) return; l = l.slice(); l.splice(i, 0, j); } local = null; return P.T.act({ k: 'sort', js: l }); }
    const i = G().slot(me, know(st().drawn), know), to = i < 0 ? await ask(st().drawn) : i; if (to !== null) P.T.act({ k: 'put', at: to });
  };
  // where shall the joker stand? A touch between two tiles of my row
  const ask = j => { joker?.ok(null); return new Promise(ok => { joker = { j, ok }; hint('조커를 세울 자리를 누르세요'); A.sync(260); }); };
  const hint = t => { if (!t) return P.unlabel('hint'); const e = P.label('hint', 'hint'); e.textContent = t; P.put(e, W/2, A.line - 64); }, close = () => { hint(''); aim = null; P.unlabel('keys'); P.bar(); };
  const stop = async () => { const s = st(); close(); if (s.drawn < 0) return P.act({ k: 'stop' }); const i = G().slot(me, know(s.drawn), know), to = i < 0 ? await ask(s.drawn) : i; if (to !== null) P.act({ k: 'stop', at: to }); };
  function moves() {
    if (!my()) return; const s = st(), ph = G().phase; if (joker) return;
    if (ph === 'start') return hint(P.fill('패 {0}개를 고르세요', G().first)); if (ph === 'draw') { P.bar(); return hint(first.draw ? '패를 하나 뽑으세요' : ''); } if (ph === 'lose') { P.bar(); return hint('내 패 하나를 골라 보여 주세요'); }
    if (ph === 'guess') { hint(first.guess && aim === null ? '상대 패를 누르고 숫자를 맞혀요' : ''); if (s.hits) P.bar(P.button('멈추기', stop, 'primary')); else P.bar(); }
  }
  // the numbers, where the tiles in the middle lie. Dark is what cannot be: it lies open, is mine, or was already asked of this very tile
  function keys() {
    const e = P.label('keys', 'keys'), c = G().colour(aim), out = new Set(st().no.filter(x => x[0] === aim).map(x => x[1])); for (let j = 0; j < 2*K(); j++) { const f = G().face(j) ?? know(j); if (f !== undefined && G().colour(j) === c) out.add(G().num(f)); }
    e.textContent = ''; e.className = 'lb keys k' + c; for (let v = 0; v < K(); v++) { const b = P.el('button', '', nm(v)); b.type = 'button'; b.dataset.noI18n = ''; if (v === Davinci.JOKER) b.setAttribute('aria-label', '조커'); b.disabled = out.has(v); b.onclick = () => { const j = aim; first.guess = false; close(); P.act({ k: 'guess', j, v }); }; e.append(b); } P.put(e, W/2, (mid.y0 + mid.y1)/2);
  }
  const hit = (x, y) => { let best = null, far = 1e9; for (const k in base) { const f = frame(base[k]); if (x < f.x - 4 || x > f.x + f.w + 4 || y < f.y - 8 || y > f.y + f.h + 8) continue; const d = Math.hypot(x - f.x - f.w/2, y - f.y - f.h/2); if (d < far) { far = d; best = +k; } } return best; };
  const can = j => { if (j === null || !my()) return false; const q = base[j], ph = G().phase; if (ph === 'start' || ph === 'draw') return st().pool.includes(j); if (ph === 'guess') return q?.seat !== undefined && q.seat !== me && !G().up(j) && !st().players[q.seat].folded; return ph === 'lose' && q?.seat === me && !G().up(j); };
  A.hover = (x, y, mouse) => { if (mouse && ready && P.G) document.body.style.cursor = joker || can(hit(x, y)) ? 'pointer' : ''; };
  A.tap = (x, y) => {
    if (!ready || over) return; if (joker) { const r = rows[me]; if (y < A.line - 60) return; const l = row(me).filter(j => j !== joker.j), i = l.filter(j => { const f = frame(base[j]); return f.x + f.w/2 < x; }).length, ok = joker.ok; void r; joker = null; hint(''); return ok(i); }
    const j = hit(x, y), ph = G().phase; if (!can(j)) { if (aim !== null) { aim = null; P.unlabel('keys'); A.sync(140); moves(); } return; }
    if (ph === 'start') { sel = sel.includes(j) ? sel.filter(q => q !== j) : [...sel, j]; P.sound('slide'); if (sel.length === G().first) { const js = sel; hint(''); return P.act({ k: 'start', js }); } return A.sync(120); }
    if (ph === 'draw') { first.draw = false; hint(''); return P.act({ k: 'draw', j }); } if (ph === 'lose') { hint(''); return P.act({ k: 'open', j }); }
    aim = aim === j ? null : j; P.sound('slide'); A.sync(130); if (aim === null) P.unlabel('keys'); else keys(); moves();
  };
  A.key = e => { if (e.key === 'Escape' && aim !== null) { aim = null; P.unlabel('keys'); A.sync(120); moves(); } }; A.frame = j => base[j] && frame(base[j]); A.end = () => { run++; document.body.style.cursor = ''; };
  A.over = () => {
    over = true; run++; close(); joker?.ok(null); joker = local = asked = null; P.unlabel('ask'); A.sync(520); const s = st(), r = s.result, card = []; if (r.void) return { res: '', card: null }; if (r.w >= 0) { S.lamp(plates[r.w].x, plates[r.w].y, [1, .9, .7], .8); P.sound(r.w === me ? 'win' : 'lose'); }
    card.push(P.el('h2', '', r.w === me ? '이겼어요' : n > 2 && r.places[me] ? P.fill('{0}등', r.places[me]) : P.fill('{0} 승리', P.name(r.w)))); if (s.liars.length) card.push(P.el('p', '', P.fill('{0} 님의 대답이 사실과 달랐어요', P.name(s.liars[0]))));
    if (n > 2) { const list = P.el('ul', 'cp-rank'); for (const i of P.seats.map((_, i) => i).filter(i => r.places[i]).sort((a, b) => r.places[a] - r.places[b])) { const li = P.el('li', i === me ? 'me' : ''), q = P.el('span', '', P.name(i)); q.dataset.noI18n = ''; li.append(q, P.el('span', i === r.w ? 'plus' : '', P.fill('{0}등', r.places[i]))); list.append(li); } card.push(list); }
    return { res: r.w === me ? 'win' : 'loss', card };
  };
  return A;
};
window.DavinciLobby = P => {
  const S = CardsScene, cx = P.W/2, cy = P.H/2, w = 58, h = w*AR; S.table({ x: cx - 3000, y: cy - 3000, w: 6000, h: 6000, r: 60 }); S.lamp(cx, cy, [1, .8, .6], .5);
  const put = (id, face, x, y, stands, rot = 0) => S.set(id, { x: cx + x, y: cy + y, w, h, thick: w*THICK, z: 0, lean: stands ? 1.25 : 0, rot, face, up: 1, alpha: 1, layer: 0 }, { ms: 0 });
  [2, 17, 5, 20, 12, 10].forEach((f, i) => put('a' + i, f, (i - 2.5)*(w + 9), 10, i !== 1 && i !== 3)); [27, 26, 26, 27].forEach((f, i) => put('b' + i, f, (i - 1.5)*(w + 14), -130, false, (i - 1.5)*.12)); let k = 0;
  return () => { const i = [1, 3][k++ % 2]; S.set('a' + i, { lean: k % 4 < 2 ? 1.25 : 0 }, { ms: 700, lift: 20 }); };
};
})();
