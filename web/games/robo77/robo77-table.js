// What Lobo 77 looks like on the table of cards-scene.js: a dial with the total in the middle, a point on it at every number that costs a chip, my five cards below, the others above with their
// chips as three lights. The whole table takes the heat of the total. window.Robo77Table (the table) and window.Robo77Lobby (the start screen).
(() => {
'use strict';
const RT = 350/232, C = 2*Math.PI*90, HEAT = [[0, [.02, .50, .60]], [22, [.10, .32, .92]], [44, [.46, .16, .90]], [60, [.88, .12, .52]], [70, [.95, .20, .10]], [77, [1, .06, .06]]];
const heat = t => { t = Math.max(0, Math.min(77, t)); let i = 1; while (HEAT[i][0] < t) i++; const [a, x] = HEAT[i - 1], [b, y] = HEAT[i], k = (t - a)/(b - a); return x.map((v, c) => v + (y[c] - v)*k); }, hash = j => (j*2654435761) >>> 0;
window.Robo77Table = P => {
  const S = CardsScene, X = P.art, A = { quiet: true }, plates = []; let W, H, hw, hy, handTop, step, cw, fw, fx, fy, dx, cx, cy, size, small = false, held = null, over = false, ready = false, total = 0, chips = [], bad = null;
  const G = () => P.G, st = () => P.G.state, n = () => P.seats.length, know = j => P.T?.know(j), mine = () => st().players[P.me].hole, mineNow = () => !over && ready && G().turn === P.me && G().phase === 'play', cell = j => { const f = know(j) ?? G().face(j); return f === undefined ? X.BACK : X.of(f); };
  const rank = k => k === 'two' ? 100 : k === 'rev' ? 99 : k === 0 ? 98 : k === -10 ? 97 : k, sorted = () => mine().slice().sort((a, b) => { const x = know(a), y = know(b); return x === undefined || y === undefined ? a - b : rank(G().kind(x)) - rank(G().kind(y)) || a - b; });
  A.layout = () => {
    W = A.W = P.W; H = P.H; S.table({ x: -400, y: -400, w: W + 800, h: H + 800, r: 30 }); const top = P.wide ? 76 : 62, others = Array.from({ length: n() - 1 }, (_, k) => (P.me + 1 + k) % n()), m = others.length, two = !P.wide && m > 4, big = Math.max(.72, Math.min(1.35, H/820));
    hw = P.wide ? 128*big : Math.min(92, (W - 20)/4.3); const hh = hw*RT; step = P.wide ? hw*1.03 : Math.min(hw*.86, (W - 20 - hw)/4); hy = H - (P.wide ? 30 : 26) - hh/2; handTop = hy - hh/2; cw = P.wide ? 40*big : 20; small = two;
    // more than four others stand in two rows on a phone; the rows go round the table: up at the left, back at the right
    others.forEach((s, k) => { if (two) { const low = m - Math.ceil(m/2), up = k >= Math.floor(low/2) && k < m - Math.ceil(low/2), i = up ? k - Math.floor(low/2) : k < Math.floor(low/2) ? k : low - 1 - (k - (m - Math.ceil(low/2))), l = up ? m - low : low; plates[s] = { x: W/2 + (i - (l - 1)/2)*W/l*(up ? .98 : .92), y: top + (up ? 16 : 62) }; } else plates[s] = { x: W/2 + (k - (m - 1)/2)*Math.min((W - (P.wide ? 40 : 0))/m, P.wide ? 200 : 180), y: top + 18 }; });
    plates[P.me] = { x: P.wide ? W/2 - 2.6*step - 96 : 70, y: P.wide ? hy : handTop - 34 }; P.seats.forEach((_, i) => P.put(P.plate(i), plates[i].x, plates[i].y));
    const roof = top + (two ? 92 : 46 + cw*RT + 12), floor = handTop - (P.wide ? 40 : 62), room = floor - roof; cx = W/2;
    if (P.wide) { size = Math.min(room, 330); cy = roof + room/2; fw = Math.min(room*.62/RT, 140); fy = cy; fx = cx + size/2 + 60 + fw/2; dx = cx - size/2 - 60 - fw/2; } else { size = Math.min(W*.62, room*.62, 250); cy = roof + size/2; fw = Math.min(78, (room - size - 14)/RT); fy = roof + size + 14 + fw*RT/2; fx = cx + fw*.6; dx = cx - fw*.6; }
    document.getElementById('felt').style.setProperty('--sy', (P.wide ? cy + size/2 + 26 : fy) + 'px'); dial(); info(); A.sync(0); if (mineNow()) moves();
  };
  // ----- the dial -----
  function dial(pop) {
    const e = P.label('dial', 'dial'); if (!e.firstChild) { const at = (t, r) => { const a = t/77*2*Math.PI - Math.PI/2; return `${(Math.cos(a)*r).toFixed(1)} ${(Math.sin(a)*r).toFixed(1)}`; }; let dots = ''; for (let k = 1; k < 7; k++) { const [x, y] = at(k*11, 90).split(' '); dots += `<circle class="tw" data-t="${k*11}" cx="${x}" cy="${y}" r="5"/>`; } let arrows = ''; for (let k = 0; k < 6; k++) arrows += `<path transform="rotate(${k*60 + 30}) translate(0 -106)" d="M-3 -4.500 3 0 -3 4.500"/>`;
      e.innerHTML = `<svg viewBox="-114 -114 228 228" aria-hidden="true"><g class="way"><g class="go">${arrows}</g></g><circle class="tr" r="90"/><circle class="fl" r="90" transform="rotate(-90)" stroke-dasharray="${C}" stroke-dashoffset="${C}"/>${dots}</svg><b></b><i></i>`; e.dataset.noI18n = ''; }
    P.put(e, cx, cy); e.style.width = e.style.height = size + 'px'; e.style.setProperty('--s', size/228); const c = heat(total); e.style.setProperty('--h', `rgb(${c.map(v => Math.round(90 + v*165)).join()})`); e.querySelector('.fl').style.strokeDashoffset = C*(1 - Math.max(0, Math.min(77, total))/77); e.querySelector('b').textContent = total < 0 ? '−' + -total : total; e.querySelector('i').textContent = '/ 77'; e.classList.toggle('back', st()?.dir < 0); e.classList.toggle('hot', total > 60); e.classList.toggle('long', total > 99);
    for (const d of e.querySelectorAll('.tw')) d.classList.toggle('by', +d.dataset.t < total); if (pop) { e.classList.remove('pop'); void e.offsetWidth; e.classList.add('pop'); } S.tone(c, cx, cy);
  }
  function info() { if (!P.G || !st().players.length) return; P.seats.forEach((_, i) => { const e = P.plate(i), p = st().players[i], c = chips[i] ?? p.chips, gone = p.place > 1, key = gone ? 'x' : c, v = e.querySelector('.v'); e.classList.toggle('swim', !gone && c === 0); e.classList.toggle('gone', gone); if (v.dataset.c === String(key)) return; v.dataset.c = key; v.textContent = gone ? P.fill('{0}등', p.place) : ''; if (!gone) for (let k = 0; k < 3; k++) v.append(P.el('u', k < c ? 'on' : '')); v.setAttribute('aria-label', gone ? v.textContent : P.fill('칩 {0}개', c)); }); }
  // ----- where a card lies -----
  const discSpot = j => { const h = hash(j), k = st().disc.length - 1 - st().disc.indexOf(j); return { x: fx + (h % 9 - 4)*1.3, y: fy + ((h >> 4) % 7 - 3)*1.1, rot: ((h >> 8) % 13 - 6)*.026, w: fw, h: fw*RT, up: 1, face: cell(j), back: X.BACK, z: 20 - k*1.4, dim: 0, glow: null, alpha: 1 }; };
  function spot(j) {
    if (st().disc.includes(j)) return discSpot(j); const base = { face: cell(j), back: X.BACK, alpha: 1, glow: null, dim: 0 };
    if (mine().includes(j)) { const l = sorted(), k = l.indexOf(j), a = k - (l.length - 1)/2, id = know(j), now = mineNow(), may = now && G().can(P.me, { k: 'play', j }), hints = window.Fx?.hints.on !== false, pays = hints && now && id !== undefined && (st().total + Robo77.add(id) >= 77 || Robo77.reaches(st().total, id)); return { ...base, x: W/2 + a*step, y: hy + a*a*(P.wide ? 3 : 2.4) - (now && may && !pays ? 14 : 0) - (held === j ? 14 : 0), w: hw, h: hw*RT, rot: a*.035, up: id === undefined ? 0 : 1, z: 40 + k*1.2 + (held === j ? 14 : 0), dim: now && !may ? .8 : pays ? .62 : 0, glow: bad === j ? [1, .12, .12] : null }; }
    for (let i = 0; i < n(); i++) if (i !== P.me) { const k = st().players[i].hole.indexOf(j); if (k >= 0) { const a = k - (st().players[i].hole.length - 1)/2; return { ...base, face: X.BACK, x: plates[i].x + a*cw*.42, y: plates[i].y + 28 + cw*RT/2, w: cw, h: cw*RT, rot: a*.06, up: 0, z: 2 + k*.4, alpha: small ? 0 : 1 }; } }
    return null;
  }
  const deck = () => ({ x: dx, y: fy, w: fw, h: fw*RT, rot: 0, up: 0, face: X.BACK, back: X.BACK, z: 9, alpha: 1, dim: 0, glow: null });
  function pile(ms) { const l = Math.min(4, Math.ceil(G().left()/5)); for (let k = 0; k < 4; k++) if (k < l) S.set('d' + k, { ...deck(), x: dx - k*1.4, y: fy - k*1.8, z: k*1.6 }, { ms }); else S.drop('d' + k); }
  A.sync = (ms = 320) => {
    if (!P.G || !ready) return; const keep = new Set([...st().disc.slice(-6), ...st().players.flatMap(p => p.hole)]); let late = 0;
    for (let j = 0; j < 56; j++) { const id = 'c' + j; if (!keep.has(j)) { if (S.has(id)) S.drop(id, st().disc.includes(j) ? undefined : { alpha: 0 }, { ms: 260 }); continue; } const to = spot(j); if (S.has(id)) S.set(id, to, { ms, order: false }); else { S.set(id, to, { from: { ...deck(), alpha: to.alpha }, ms: Math.max(ms, 340), delay: late++*110, lift: 26 }); } }
    pile(ms); info(); return late;
  };
  A.deal = async plan => {
    over = false; ready = true; held = bad = null; S.hush(0); total = 0; chips = st().players.map(p => p.chips); dial(); for (let j = 0; j < 56; j++) if (S.has('c' + j)) S.drop('c' + j, { x: dx, y: fy, up: 0, w: fw, h: fw*RT, rot: 0, alpha: 0 }, { ms: 320, lift: 20 }); if (st().hand > 1) { P.sound('fan'); await P.wait(340); } info(); pile(0);
    const gap = Math.max(16, 44 - n()*3); plan.forEach(([j], i) => { const to = spot(j); S.set('c' + j, { ...to, up: 0 }, { from: { ...deck(), alpha: to.alpha }, ms: 300, delay: i*gap*P.scale, lift: 30 }); if (i % 2 === 0) setTimeout(() => P.sound('slide', to.x), i*gap*P.scale); });
    await P.wait(plan.length*gap + 320); if (mine().some(j => know(j) !== undefined)) P.sound('flip'); A.sync(340);
  };
  let lt = 0; A.learn = j => { if (!S.has('c' + j)) return; clearTimeout(lt); lt = setTimeout(() => A.sync(300), 40); };
  A.play = async ev => {
    for (const e of ev) {
      const nm = e.p === undefined || e.p < 0 ? '' : P.name(e.p), me = e.p === P.me;
      if (e.k === 'put') {
        const id = 'c' + e.j, at = plates[e.p]; held = null; if (small && !me) S.set(id, { x: at.x, y: at.y + 14, w: 30, h: 30*RT, alpha: 1 }, { ms: 0 }); S.set(id, { ...discSpot(e.j), z: 24 }, { ms: P.wide ? 380 : 300, lift: 80, land: () => S.ring(cx, cy, heat(e.total), .5, size*1.1, 620) }); await P.wait(P.wide ? 300 : 230);
        const was = total; total = e.total; dial(was !== total); P.sound('slap', fx); if (was !== total) P.sound('up' + Math.max(0, Math.min(5, Math.floor(total/13)))); await P.wait(260);
      }
      if (e.k === 'rev') { P.bubble(e.p, '방향 바뀜', 'cool'); P.sound('rev'); dial(); await P.wait(260); }
      if (e.k === 'two') { P.bubble(e.to, '두 장 내기', 'hot'); P.sound('two'); await P.wait(300); }
      if (e.k === 'twin') { P.say(String(e.total), P.fill('{0} 님이 칩을 하나 내요', nm), 'bad', 1100); P.sound('twin'); S.ring(cx, cy, [1, .2, .3], 1, 420, 800); await P.wait(420); }
      if (e.k === 'bust') { P.say(String(e.total), me ? '77을 넘겨서 칩을 잃었어요' : P.fill('{0} 님이 77에 걸렸어요', nm), 'bad', 1700); P.sound('bust'); S.ring(cx, cy, [1, .1, .1], 1.4, Math.max(W, H)*.8, 1100); await P.wait(640); }
      if (e.k === 'chip') { chips[e.p] = e.n; info(); P.sound('chip', plates[e.p].x); if (e.n === 0) P.bubble(e.p, '마지막 기회', 'hot'); await P.wait(420); }
      if (e.k === 'dead') { info(); A.sync(300); P.say(me ? P.fill('{0}등', e.place) : P.fill('{0} 님 탈락', nm), '', me ? 'bad' : '', 1500); P.sound('dead'); await P.wait(800); }
      if (e.k === 'draw') { if (A.sync(300)) P.sound('flip', dx); await P.wait(120); }
      if (e.k === 'bad') { P.bubble(e.p, '×2 위에 ×2는 안 돼요', 'hot'); P.sound('thud'); A.sync(200); await P.wait(500); }
      if (e.k === 'rest') { P.bubble(e.p, '쉬어요'); await P.wait(260); }
      if (e.k === 'fold') { P.bubble(e.p, '나갔어요'); chips = st().players.map(p => p.chips); A.sync(300); await P.wait(300); }
      if (e.k === 'void') { P.say('카드를 다시 나눠요', P.left ? P.fill('{0} 님이 나갔어요', P.left) : '', 'soft', 2000); await P.wait(900); }
      if (e.k === 'over') await P.wait(300);
    } if (!ev.length) { total = st().total; chips = st().players.map(p => p.chips); dial(); } A.sync(200);
  };
  A.pace = () => 620 + Math.random()*420;
  A.turn = s => { S.lamp(s === P.me ? W/2 : plates[s].x, s === P.me ? hy : plates[s].y + 26, heat(total), .5); if (total !== st().total) { total = st().total; dial(); } A.sync(200); if (s === P.me) moves(); };
  function moves() { if (!mineNow()) return; const s = st(); if (s.owe < 2) return P.bar(); const b = P.bar(P.el('p', 'cp-note', s.laid ? '한 장 더 내세요' : '두 장을 내세요')); Object.assign(b.style, { bottom: H - handTop + 18 + 'px' }); }
  function choose(j) {
    if (!mineNow() || !mine().includes(j) || know(j) === undefined) return; if (!G().can(P.me, { k: 'play', j })) { bad = j; P.sound('thud'); A.sync(80); P.say('×2 위에 ×2는 안 돼요', '', 'soft', 1000); return void setTimeout(() => { bad = null; A.sync(220); }, 420); } P.act({ k: 'play', j });
  }
  const own = id => id[0] === 'c' && mine().includes(+id.slice(1)); let from = null;
  A.down = (x, y) => { const id = mineNow() ? S.pick(x, y, own) : null; from = held = id ? +id.slice(1) : null; if (held !== null) A.sync(90); };
  A.hover = (x, y, mouse) => { if (!mouse && from === null) return; const id = mineNow() ? S.pick(x, y, own) : null, h = id ? +id.slice(1) : null; if (h !== held) { held = h; A.sync(110); } document.body.style.cursor = mouse && h !== null ? 'pointer' : ''; };
  A.tap = (x, y) => { const id = S.pick(x, y, own); from = held = null; if (id) choose(+id.slice(1)); else A.sync(110); };
  A.key = e => { const k = '12345'.indexOf(e.key); if (k >= 0 && mineNow()) { const l = sorted(); if (l[k] !== undefined) choose(l[k]); } };
  A.end = () => { document.body.style.cursor = ''; };
  A.over = done => {
    over = true; const s = st(), r = s.result, me = s.players[P.me], early = !done && me.place > 1 && !P.room; if (r.void) return { res: '', card: null }; if (!done && !early) return { card: null, rest: 1100 };      // alone with the computer it ends when I am out
    if (done) S.lamp(plates[r.w].x, plates[r.w].y, [1, .75, .3], .8); const order = s.players.map((_, i) => i).sort((a, b) => (s.players[a].place || 0) - (s.players[b].place || 0) || s.players[b].chips - s.players[a].chips), ul = P.el('ul', 'cp-rank');
    for (const i of order) { const li = P.el('li', i === P.me ? 'me' : ''), nm = P.el('span', '', P.name(i)), p = s.players[i]; nm.dataset.noI18n = ''; li.append(nm, P.el('span', p.place === 1 ? 'plus' : '', p.place ? P.fill('{0}등', p.place) : P.fill('칩 {0}개', p.chips))); ul.append(li); }
    const card = [P.el('h2', '', me.place === 1 ? '이겼어요' : P.fill('{0}등', me.place)), ...(r.left !== undefined ? [P.el('p', '', P.fill('{0} 님이 나갔어요', P.name(r.left)))] : []), ul]; return { final: early, res: me.place === 1 ? 'win' : 'loss', place: me.place, card };
  };
  return A;
};
window.Robo77Lobby = P => {
  const S = CardsScene, cx = P.W/2, cy = P.H/2, w = 92, h = w*RT, SHOW = [17, 5, 10, 18, 19], ALL = Array.from({ length: 20 }, (_, i) => i); S.table({ x: cx - 2000, y: cy - 2000, w: 4000, h: 4000, r: 60 }); S.lamp(cx, cy, heat(40), .5); S.tone(heat(8));
  SHOW.forEach((c, i) => { const t = (i - 2)*.21; S.set('l' + i, { x: cx + Math.sin(t)*270, y: cy + 262 - Math.cos(t)*270, w, h, rot: t, z: 4 + i*1.6, face: c, back: 20, up: 1, alpha: 1 }, { ms: 0 }); });
  // the last card turns over as another, and the table takes its heat
  let k = 0; return () => { k = (k + 1) % 6; S.tone(heat([8, 22, 41, 58, 70, 76][k]), cx, cy); const i = [4, 1, 3, 0, 2][k % 5]; if (S.has('l' + i)) S.set('l' + i, { up: -1 }, { ms: 950, lift: 90, ease: 'even', face: ALL[(k*7 + i*3) % 20], order: false }); };
};
})();
