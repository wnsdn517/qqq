// What a game of rummikub looks like on the table of cards-scene.js: the sets in the middle, my rack below in two or three rows, the pile, the others' tiles as backs with their count.
// A turn is prepared on a working copy (wk): tiles are picked up (drag, or tap) and put on a set (where it fits), on free table, or back to the rack (only tiles that came from the rack this turn).
(() => {
'use strict';
const AR = 212/160, WRONG = [1, .22, .16], LIGHT = [1, .85, .3];
const sig = sets => JSON.stringify(sets.map(x => x.tiles ?? x));
window.RummikubTable = P => {
  const S = CardsScene, R = Rummikub, BACK = P.art.BACK, A = { quiet: true };
  let W = 360, H = 640, ready = false, over = false, wk = null, orig = [], order = [], held = [], origin = new Map(), fromRack = new Set(), drag = null, sortBy = 'num', hintOn = false, tw = 40, rackW = 40, geo = {};
  const G = () => P.G, st = () => P.G.state, me = P.me, n = P.seats.length, hole = () => st().players[me].hole;
  const fc = j => P.T?.know(j) ?? G().face(j);            // a face this browser may see, or undefined
  const myTurn = () => !over && G().turn === me;
  const faces = js => js.map(fc);
  const valid = tiles => tiles.length >= 3 && R.check(faces(tiles)).ok;
  const num = j => R.number(fc(j)), col = j => R.colour(fc(j)), isJ = j => R.joker(fc(j));
  // ---- the working copy ----
  function sorted(js) { const k = j => { if (fc(j) === undefined) return 9e5; if (isJ(j)) return 1e6; return sortBy === 'col' ? col(j)*100 + num(j) : num(j)*100 + col(j); }; return js.slice().sort((a, b) => k(a) - k(b)); }
  // the arrangement of the rack stays from turn to turn; new tiles come last
  function startTurn() {
    const h = hole(); order = order.filter(j => h.includes(j)); for (const j of h) if (!order.includes(j)) order.push(j);
    orig = st().table.map(x => x.slice()); reset();
  }
  function reset() { wk = { sets: orig.map(x => ({ tiles: x.slice(), chg: false })), rack: order.slice() }; held = []; origin = new Map(); fromRack = new Set(); drag = null; }
  // the tiles on the table or held now are not in the rack
  const placed = () => new Set([...wk.sets.flatMap(s => s.tiles), ...held]);
  function sets() { return wk.sets.filter(s => s.tiles.length); }
  function verdict() {
    const h = hole(), laid = wk.rack.length !== h.length || sig(wk.sets) !== sig(orig);
    if (!laid) return { laid, ok: true };
    if (held.length) return { laid, ok: false, why: '들고 있는 패를 놓아 주세요' };
    if (sets().some(s => !valid(s.tiles))) return { laid, ok: false, why: '빨간 묶음이 맞지 않아요' };
    if (!st().players[me].melded) {
      const kept = new Set(wk.sets.map(s => s.tiles.join(',')));
      if (orig.some(x => !kept.has(x.join(',')))) return { laid, ok: false, why: '처음엔 내 패로만 만들어요' };
      const old = new Set(orig.map(x => x.join(','))), p = wk.sets.filter(s => s.tiles.length && !old.has(s.tiles.join(','))).reduce((t, s) => t + R.check(faces(s.tiles)).points, 0);
      if (p < 30) return { laid, ok: false, why: P.fill('처음엔 합이 30 이상 · 지금 {0}', p) };
    }
    return { laid, ok: true };
  }
  // ---- where a tile fits: the end of a run or a group, by its number in a run, or a split of a run into two ----
  function fitOne(tiles, t) {
    const all = [...tiles, t], opts = [[...tiles, t], [t, ...tiles]];
    if (!all.some(isJ)) opts.push(all.slice().sort((a, b) => num(a) - num(b)));
    for (const o of opts) if (valid(o)) return [o];
    if (tiles.length >= 3 && !tiles.some(isJ) && !isJ(t)) {
      const s = tiles.slice().sort((a, b) => num(a) - num(b)), k = num(t), c = col(t);
      if (s.every(x => col(x) === c) && k >= num(s[0]) && k <= num(s[s.length - 1])) {
        const lo = s.filter(x => num(x) <= k), hi = s.filter(x => num(x) >= k);
        for (const [a, b] of [[lo, [t, ...hi.slice(1)]], [[...lo.slice(0, -1), t], hi]]) if (valid(a) && valid(b)) return [a, b];
      }
    }
    return null;
  }
  // ---- geometry ----
  function layoutGeo() {
    const cnt = Math.max(hole().length, wk ? wk.rack.length : 0), rows = cnt > 15 ? 3 : 2, perRow = Math.ceil(Math.max(cnt, 1) / rows);
    rackW = Math.min(P.wide ? 62 : 56, (W - 28)/perRow - 4); let rh = rows*(rackW*AR + 6);
    while (rh > H*.36 && rackW > 22) { rackW -= 2; rh = rows*(rackW*AR + 6); }
    const bar = 88, rackTop = H - bar - rh - 4, oppTop = P.wide ? 88 : 80, oppH = 24;
    geo = { rows, perRow, rackTop, rh, y0: oppTop + oppH + 40, y1: rackTop - 74, oppTop, oppH };
  }
  // the sets flow from the top left, each in one piece; the tiles shrink until everything is on the table area
  function packTable() {
    layoutGeo(); const area = geo.y1 - geo.y0, L = P.wide ? Math.max(10, W/2 - 440) : 10, R = W - L;
    for (tw = P.wide ? 54 : 48; tw >= 14; tw--) {
      const pos = {}; let x = L, y = geo.y0, far = L, fits = true; const rowH = tw*AR + 6;
      for (const s of sets()) { const w = s.tiles.length*(tw + 3) - 3; if (w > R - L) fits = false; if (x > L && x + w > R) { x = L; y += rowH; } for (const j of s.tiles) { if (x + tw > R) { x = L; y += rowH; } pos[j] = { x, y, w: tw, h: tw*AR }; x += tw + 3; } far = Math.max(far, x - 3); x += tw*.36; }
      if (fits && y + rowH - geo.y0 <= area || tw === 14) { const d = (R - far)/2; if (d > 0) for (const j in pos) pos[j].x += d; return pos; }
    }
  }
  function rackPos() {
    const js = wk.rack.filter(j => !held.includes(j)), pos = {}, per = geo.perRow, rw = rackW, rh = rw*AR;
    js.forEach((j, k) => { const r = Math.floor(k / per), c = k % per, cnt = Math.min(per, js.length - r*per), x0 = W/2 - (cnt*(rw + 4) - 4)/2; pos[j] = { x: x0 + c*(rw + 4), y: geo.rackTop + r*(rh + 6), w: rw, h: rh }; });
    return pos;
  }
  // the place of every tile I can move: sets, rack, and the held tiles floating above the rack
  function places() {
    const out = Object.assign({}, packTable(), rackPos());
    held.forEach((j, k) => { const w = rackW*1.1, h = w*AR, x0 = W/2 - (held.length*(w + 4) - 4)/2; out[j] = { x: x0 + k*(w + 4), y: geo.rackTop - h - 14, w, h, z: 50 + k }; });
    if (drag) held.forEach((j, k) => { const w = rackW*1.1; out[j] = { x: drag.x - w/2 + k*6, y: drag.y - w*AR - 22 + k*2, w, h: w*AR, z: 90 + k }; });
    return out;
  }
  const ctrOf = q => ({ ...q, x: q.x + q.w/2, y: q.y + q.h/2 });
  const pileAt = () => { const pw = P.wide ? 40 : 34; return { x: (P.wide ? W/2 + 330 : W - 16) - pw, y: geo.rackTop - pw*AR - 20, w: pw, h: pw*AR }; };
  // ---- drawing ----
  A.layout = () => { W = A.W = P.W; H = P.H; ready = true; S.table({ x: -400, y: -400, w: W + 800, h: H + 800, r: 30 }); A.sync(0); };
  A.sync = (ms = 260) => {
    if (!ready || !P.G?.state?.players?.length) return;
    if (!wk) startTurn();
    const p = places(), dealt = st().table.flat().concat(hole(), held);
    for (const j of [...new Set(dealt)]) {
      const q = p[j]; if (!q) continue; const s = wk.sets.find(x => x.tiles.includes(j)), f = fc(j), up = f !== undefined ? 1 : 0, sel = held.includes(j);
      let glow = null; if (s) { if (!held.length && !valid(s.tiles)) glow = WRONG; if (hintOn && s.hint) glow = LIGHT; }
      const pile = pileAt(); S.set('c' + j, { x: q.x + q.w/2, y: q.y + q.h/2, w: q.w, h: q.h, rot: 0, face: f ?? BACK, back: BACK, up, glow, dim: 0, alpha: 1, z: q.z ?? 1 + (j % 7)*.01, lift: sel ? 10 : 0 }, { ms, from: S.has('c' + j) ? undefined : { ...ctrOf(pile), up: 0, z: 1, back: BACK } });
    }
    // the others: backs with the count
    const others = [...Array(n).keys()].filter(i => i !== me);
    others.forEach((i, k) => {
      const q = st().players[i], cnt = q.hole.length, slot = n === 2 ? W/2 : W/2 + (k - (n - 2)/2)*Math.min(W/(n - 1), 260), w = 18, h = w*AR, step = Math.min(w*.6, (Math.min(W/(n - 1), 220) - 40)/Math.max(1, cnt - 1));
      P.put(P.plate(i), slot, geo.oppTop); P.plate(i).querySelector('.v').textContent = P.fill('{0}개', cnt);
      q.hole.forEach((j, kk) => S.set('c' + j, { x: slot - (cnt - 1)*step/2 + kk*step, y: geo.oppTop + geo.oppH + 4 + h/2, w, h, rot: 0, face: BACK, back: BACK, up: 0, glow: null, dim: 0, alpha: 1, z: 2 + kk*.01 }, { ms, from: S.has('c' + j) ? undefined : { ...ctrOf(pileAt()), up: 0, z: 1, back: BACK } }));
    });
    // the pile of the rest
    const left = 106 - st().top, pl = pileAt();
    for (let k = 0; k < 4; k++) { if (k < Math.ceil(left/16)) S.set('pile' + k, { x: pl.x + pl.w/2 - k*.6, y: pl.y + pl.h/2 - k*1.2, w: pl.w, h: pl.h, rot: 0, face: BACK, back: BACK, up: 0, z: k, alpha: 1, dim: 0 }, { ms }); else S.drop('pile' + k); }
    P.put(P.label('pileN', 'npl'), pl.x - 18, pl.y + pl.h/2).textContent = left;
    { const w = P.wide ? Math.min(W - 80, geo.perRow*(rackW + 4) + 40) : W - 8, h = rackW*AR + 6; for (let r = 0; r < 3; r++) if (r < geo.rows) S.set('rack' + r, { x: W/2, y: geo.rackTop + r*h + h/2, w, h, rot: 0, face: P.art.RACK, back: P.art.RACK, up: 1, z: 0, alpha: 1, dim: 0, glow: null }, { ms: 0 }); else S.drop('rack' + r); }
    A.info();
  };
  A.info = () => {
    const v = myTurn() ? verdict() : null, txt = !myTurn() ? '' : v.laid ? (v.ok ? '완료를 누르면 끝나요' : v.why) : '패를 끌어다 놓으세요';
    const e = P.label('info', 'info'); e.textContent = txt; e.hidden = !txt; e.classList.toggle('no', !!v?.laid && !v.ok); { const mid = !sets().length && !v?.laid; e.classList.toggle('mid', mid); if (mid) P.put(e, W/2, (geo.y0 + geo.y1)/2); else P.put(e, P.wide ? W/2 : (W - 74)/2, geo.rackTop - 42); }
  };
  // ---- deal, play, turn ----
  A.deal = async plan => {
    over = false; drag = null; held = []; P.bar(); order = []; startTurn(); layoutGeo();
    for (const [j] of plan) if (S.has('c' + j)) S.drop('c' + j);
    await P.wait(120); const p = places(), from = { x: W - 50 + 17, y: geo.rackTop - 40 + 22, w: 34, h: 34*AR, up: 0, z: 1, back: BACK, rot: 0 };
    plan.forEach(([j, who], i) => {
      const to = p[j] || { x: W/2, y: H/2, w: 30, h: 40 };
      S.set('c' + j, { x: to.x + to.w/2, y: to.y + to.h/2, w: to.w, h: to.h, rot: 0, face: who === me ? (fc(j) ?? BACK) : BACK, back: BACK, up: who === me && fc(j) !== undefined ? 1 : 0, glow: null, dim: 0, alpha: 1, z: 1 }, { from, ms: 300, delay: i*36*P.scale, lift: 26 });
      if (i % 3 === 0) P.sound('slide', to.x);
    });
    await P.wait(plan.length*36 + 320); A.sync(300);
  };
  let lt = 0; A.learn = () => { if (!ready) return; clearTimeout(lt); lt = setTimeout(() => A.sync(200), 40); };
  A.play = async ev => {
    for (const e of ev) {
      if (e.k === 'lay') { P.sound('fan'); if (e.p !== me) { P.bubble(e.p, '놓았어요', ''); } A.sync(420); await P.wait(480); }
      if (e.k === 'bad') { P.say('잘못 낸 묶음이에요', '세 개를 더 받아요', 'bad', 1400); P.sound('thud'); A.sync(260); await P.wait(560); }
      if (e.k === 'draw') { P.sound('slide'); if (e.p !== me) P.bubble(e.p, '뽑았어요', ''); A.sync(260); await P.wait(260); }
      if (e.k === 'pass') { P.bubble(e.p, '넘겼어요', ''); }
      if (e.k === 'fold') { P.say(P.fill('{0} 님이 나갔어요', P.name(e.p)), '', 'soft', 1500); }
      if (e.k === 'void') { P.say('이 판은 무효예요', '누군가 자리를 떠났어요', 'soft', 2400); await P.wait(900); }
      if (e.k === 'stop' && e.out !== undefined) { P.say(P.fill('{0} 님이 다 냈어요', P.name(e.out)), '', e.out === me ? 'good' : '', 1200); await P.wait(700); }
    }
    A.sync(200);
  };
  A.pace = () => 500 + Math.random()*400;
  A.turn = s => { if (s === me) { startTurn(); moves(); } else { held = []; drag = null; P.bar(); } A.sync(220); };
  function moves() {
    P.bar(); if (!myTurn()) return;
    const v = verdict(), pile = st().top < 106;
    const by = P.button(sortBy === 'col' ? '숫자 순' : '색 순', () => { sortBy = sortBy === 'col' ? 'num' : 'col'; wk.rack = sorted(wk.rack); order = wk.rack.slice(); moves(); A.sync(260); });
    const main = v.laid ? P.button('완료', commit, 'primary') : P.button(pile ? '뽑기' : '넘기기', () => P.act(pile ? { k: 'draw' } : { k: 'pass' }), 'primary'); main.disabled = v.laid && !v.ok; main.style.flex = '1.6';
    P.bar(by, v.laid ? P.button('되돌리기', () => { reset(); hintOn = false; moves(); A.sync(260); }) : P.button('추천', hintAct), main); A.info();
  }
  function commit() { const v = verdict(); if (!v.ok) return; order = wk.rack.slice(); P.act({ k: 'lay', sets: sets().map(x => x.tiles.slice()) }); }
  async function hintAct() {
    hintOn = false; let mv = null;
    try { mv = await window.CardAI?.move(G(), me, P.T.know, 'hard'); } catch { mv = null; }
    if (!mv) mv = G().hint?.(me, P.T.know) ?? null;
    if (!mv || mv.k !== 'lay') { P.say('지금은 뽑는 게 좋아요', '', 'soft', 1400); return; }
    const lay = mv.sets.map(x => x.slice()), kept = new Set(lay.flat());
    wk = { sets: lay.map(x => ({ tiles: x, chg: !orig.some(o => o.join(',') === x.join(',')), hint: true })), rack: wk.rack.filter(j => !kept.has(j)) };
    held = []; origin = new Map(); fromRack = new Set(); hintOn = true; moves(); A.sync(300);
    setTimeout(() => { hintOn = false; A.sync(200); }, 1400);
  }
  // ---- the hand: pick, drag, put ----
  const inside = (q, x, y) => { const pad = Math.max(6, (40 - q.w)/2); return x >= q.x - pad && y >= q.y - pad && x <= q.x + q.w + pad && y <= q.y + q.h + pad; };
  function hitTile(x, y) {
    const p = places(); let best = null;
    for (const k of Object.keys(p)) { const q = p[k]; if (drag && held.includes(+k)) continue; if (inside(q, x, y) && (best === null || (q.z ?? 0) >= (p[best].z ?? 0))) best = +k; }
    return best;
  }
  // the target under the finger: a set (by index), the free table, the rack
  function target(x, y) {
    const p = places();
    for (let i = 0; i < wk.sets.length; i++) { const s = wk.sets[i], xs = s.tiles.map(j => p[j]).filter(Boolean); if (!xs.length) continue; const x0 = Math.min(...xs.map(q => q.x)) - 10, y0 = Math.min(...xs.map(q => q.y)) - 10, x1 = Math.max(...xs.map(q => q.x + q.w)) + 10, y1 = Math.max(...xs.map(q => q.y + q.h)) + 10; if (x >= x0 && x <= x1 && y >= y0 && y <= y1) return { kind: 'set', i }; }
    if (y >= geo.rackTop - 6 && y <= H) return { kind: 'rack' };
    if (y >= geo.y0 && y < geo.rackTop - 6) return { kind: 'free' };
    return null;
  }
  function take(j) {
    const si = wk.sets.findIndex(s => s.tiles.includes(j));
    if (si >= 0) { const s = wk.sets[si]; origin.set(j, { set: s }); s.tiles = s.tiles.filter(x => x !== j); s.chg = true; if (!s.tiles.length) wk.sets.splice(si, 1); }
    else { origin.set(j, { rack: true }); fromRack.add(j); wk.rack = wk.rack.filter(x => x !== j); }
    held.push(j);
  }
  // what is held goes back to where it was
  function putBack() {
    for (const j of held) { const o = origin.get(j); if (!o || o.rack) wk.rack.push(j); else if (wk.sets.includes(o.set)) o.set.tiles.push(j); else wk.sets.push({ tiles: [j], chg: true }); }
    held = []; origin = new Map(); drag = null;
  }
  function dropAt(x, y) {
    const t = target(x, y);
    if (!held.length) return;
    if (!t) return putBack();
    if (t.kind === 'rack') {
      const ok = held.filter(j => fromRack.has(j)); if (ok.length < held.length) P.say('바닥의 패는 가져올 수 없어요', '', 'soft', 1300);
      for (const j of ok) wk.rack.push(j); held = held.filter(j => !ok.includes(j)); if (held.length) putBack(); return;
    }
    if (t.kind === 'free') { wk.sets.push({ tiles: held.slice(), chg: true }); held = []; origin = new Map(); return;
    }
    let idx = t.i, any = false;
    for (const j of held.slice()) { const cur = wk.sets[idx]; if (!cur) break; const r = fitOne(cur.tiles, j); if (!r) break; wk.sets.splice(idx, 1, ...r.map(tiles => ({ tiles, chg: true }))); held = held.filter(q => q !== j); any = true; }
    if (!any) { P.say('그 자리에는 맞지 않아요', '', 'soft', 1100); putBack(); }
  }
  // a press only notes the tile; the first move takes a rack tile up, a tap picks, returns or drops
  A.down = (x, y) => { if (!myTurn()) return; const j = hitTile(x, y); drag = { j, x, y, moved: false, was: j !== null && held.includes(j) }; };
  A.hover = (x, y) => { if (!drag) return; if (Math.abs(x - drag.x) + Math.abs(y - drag.y) > 6) drag.moved = true; drag.x = x; drag.y = y; if (drag.moved && drag.j !== null && !drag.was && !held.includes(drag.j)) { take(drag.j); A.sync(40); } };
  A.tap = (x, y) => {
    const d = drag; drag = null; if (!myTurn() || !d) return;
    if (d.moved) { if (held.length) dropAt(x, y); moves(); A.sync(200); return; }
    if (d.j !== null) { if (d.was) { held = held.filter(q => q !== d.j); putBackOne(d.j); } else take(d.j); }
    else if (held.length) { if (target(x, y)) dropAt(x, y); else putBack(); }
    moves(); A.sync(180);
  };
  function putBackOne(j) { const o = origin.get(j); if (!o || o.rack) wk.rack.push(j); else if (wk.sets.includes(o.set)) o.set.tiles.push(j); else wk.sets.push({ tiles: [j], chg: true }); origin.delete(j); }
  A.key = () => {};
  A.end = () => {};
  A.over = done => {
    over = true; held = []; drag = null; P.bar(); A.sync(420);
    const s = st(), r = s.result, card = [];
    const all = s.players.map(p => p.score), top = Math.max(...all), rank = P.seats.map((_, i) => i).sort((a, b) => done ? all[b] - all[a] : r.points?.[b] - r.points?.[a]);
    const res = r.void && !done ? '' : done ? all[me] < top ? 'loss' : all.filter(x => x === top).length > 1 ? 'draw' : 'win' : r.w === me ? 'win' : r.w < 0 ? 'draw' : 'loss';
    card.push(P.el('h2', '', r.void ? '무효' : res === 'win' ? '이겼어요' : res === 'draw' ? '비겼어요' : P.fill('{0} 승리', P.name(done ? rank[0] : r.w))));
    if (!r.void && r.points) { const ul = P.el('ul', 'cp-rank'); for (const i of rank) { if (s.players[i].folded) continue; const li = P.el('li', i === me ? 'me' : ''), nm = P.el('span', '', P.name(i)), v = P.el('span', r.points[i] > 0 ? 'plus' : '', (r.points[i] > 0 ? '+' : '') + r.points[i]); nm.dataset.noI18n = ''; li.append(nm, P.el('small', '', P.fill('{0}개 남음', s.players[i].hole.length))); if (all[i] !== r.points[i]) v.append(P.el('em', '', P.fill('합계 {0}', all[i]))); li.append(v); ul.append(li); } card.push(ul); }
    if (r.w >= 0 && !r.void) { S.lamp(W/2, H/2, [1, .85, .5], .6); P.sound(r.w === me ? 'win' : 'lose'); }
    return { res, card, final: null };
  };
  return A;
};
// the lobby: a few tiles on a bright table; the tiles lie still
window.RummikubLobby = P => {
  const S = CardsScene, cx = P.W/2, cy = P.H/2, w = 66, h = w*AR, at = (id, n, x, y, rot = 0, z = 2) => S.set(id, { x: cx + x, y: cy + y, w, h, rot, z, face: n, back: 106, up: 1, alpha: 1 }, { ms: 0 });
  S.table({ x: cx - 2000, y: cy - 2000, w: 4000, h: 4000, r: 60 }); S.lamp(cx, cy, [1, .95, .7], .4); S.tone([1, .95, .7]);
  [10, 23, 36].forEach((n, i) => at('a' + i, n, -104 + i*(w + 5), -112)); [17, 18, 19, 20].forEach((n, i) => at('b' + i, n, -132 + i*(w + 5), -14)); at('j', 104, 148, -82, .26, 6); at('k', 45, 150, 104, -.2, 4);
};
})();
