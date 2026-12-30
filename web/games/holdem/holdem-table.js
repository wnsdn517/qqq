// What a hand of hold'em looks like on the table of cards-scene.js: where everything lies, how it moves, and the row of buttons
(() => {
'use strict';
const D2 = [[2000, 4], [500, 1], [100, 2], [25, 3], [0, 0]], TYPE = { fold: ['폴드', 'dimmed'], check: ['체크', ''], call: ['콜', 'cool'], bet: ['베팅', 'hot'], raise: ['레이즈', 'hot'], allin: ['올인', 'hot'] }, ANG = { 2: [270], 3: [216, 324], 4: [216, 270, 324], 5: [156, 226, 314, 24], 6: [153, 214, 270, 326, 27], 7: [150, 200, 244, 296, 340, 30], 8: [146, 190, 230, 270, 310, 350, 34] };
const TALL = { 7: [[0, .70], [0, .24], [.30, 0], [.70, 0], [1, .24], [1, .70]], 8: [[0, .70], [0, .24], [.12, 0], [.5, 0], [.88, 0], [1, .24], [1, .70]] };      // on a phone the row of cards needs the whole width: nobody sits beside it
const num = x => x.toLocaleString('en-US'), RGB = [[.35, .57, 1], [1, .48, .42], [.18, .77, .63], [1, .71, .24], [.69, .48, 1], [1, .47, .71], [.5, .83, 1], [.76, .86, .29]];
window.HoldemTable = P => {
  const S = CardsScene, BACK = P.art.BACK, A = {}; let W, H, tb, cx, cy, by, bw, seat = [], hide = new Set(), glow = new Set(), pot = 0, bets = [], over = false, raiseTo = 0, ask = null;
  const G = () => P.G, st = () => P.G.state, me = () => st().players[P.me], out = i => st().players[i].out, folded = i => st().players[i].folded, colour = i => RGB[i === P.me ? 0 : 1 + (i + P.seats.length - P.me - 1) % (RGB.length - 1)];
  A.layout = () => {
    W = A.W = P.W; H = P.H; const n = P.seats.length, foot = P.wide ? 96 : 152, top = P.wide ? 74 : 66; tb = P.wide ? { w: Math.min(W - 90, (H - top - foot)*1.95), h: H - top - foot } : { w: W - 14, h: H - top - foot }; tb.x = (W - tb.w)/2; tb.y = top; tb.r = Math.min(tb.w, tb.h)*(P.wide ? .5 : .44); S.table(tb); cx = W/2; cy = tb.y + tb.h/2; const big = Math.max(.7, Math.min(1.5, H/800, W/1180)); bw = Math.min(P.wide ? 120*big : 60, (W - 64)/5.35, tb.h/(P.wide ? 4.7 : 5.6)); by = tb.y + tb.h*(P.wide ? .43 : .45);
    const cw = Math.min(P.wide ? 124*big : 78, tb.h/(P.wide ? 4.6 : 5)); seat = Array.from({ length: n }, (_, i) => { const k = (i - P.me + n) % n; if (!k) return { x: P.wide ? cx : cx + 11, y: tb.y + tb.h - cw*.7 - (P.wide ? 20 : 12), w: cw, px: cx - cw*1.12 - 66, py: tb.y + tb.h - (P.wide ? 40 : 30) }; if (!P.wide && TALL[n]) { const q = TALL[n][k - 1]; return { x: 54 + q[0]*(W - 108), y: tb.y + 36 + q[1]*(tb.h - 36), w: 32, tall: q[1] ? 2 : 1 }; } const a = ANG[n][k - 1]*Math.PI/180, x = cx + Math.cos(a)*tb.w*(P.wide ? .46 : .47), y = cy + Math.sin(a)*tb.h*(P.wide ? .47 : .455); return { x: Math.max(64, Math.min(W - 64, x)), y: Math.max(tb.y + (P.wide ? 62*big : 36), y), w: P.wide ? 66*big : 36, top: Math.abs(x - cx) < 40 }; });
    seat.forEach((s, i) => { if (i !== P.me) { s.px = s.x; s.py = s.y + s.w*.55; } else if (!P.wide) { s.px = Math.max(60, s.px); } P.put(P.plate(i), s.px, s.py); }); A.sync(0); money(true);
  };
  const betAt = i => { const s = seat[i]; return i === P.me ? { x: s.x, y: s.y - s.w*.7 - (P.wide ? 34 : 40) } : s.tall === 1 ? { x: s.x, y: s.y + 52 } : s.tall ? { x: s.x + Math.sign(cx - s.x)*70, y: s.y + (s.y > by ? -20 : 4) } : s.top ? { x: cx + (P.wide ? 70 : 62), y: s.y + 34 } : { x: s.x + (cx - s.x)*(P.wide ? .3 : .68), y: s.y + (by - s.y)*(P.wide ? .3 : .2) }; }, potAt = () => ({ x: cx, y: by - bw*.7 - (P.wide ? 46 : 38) });
  const ownerOf = j => st().players.findIndex(p => p.hole.includes(j));
  function spot(j) {
    const o = ownerOf(j), b = st().board.indexOf(j), f = P.T.know(j), lit = glow.size ? glow.has(j) ? { glow: [1, .82, .35], dim: 0 } : { glow: null, dim: .55 } : { glow: null, dim: 0 };
    if (b >= 0) return { x: cx + (b - 2)*(bw + 6), y: by, w: bw, h: bw*1.4, rot: 0, z: 0, face: f ?? BACK, up: f === undefined ? 0 : 1, ...lit, alpha: 1 }; if (o < 0) return null; const k = st().players[o].hole.indexOf(j), s = seat[o], open = f !== undefined && (o === P.me || st().players[o].shown), w = o === P.me ? s.w : open ? s.w*1.28 : s.w;
    return { x: s.x + (k ? 1 : -1)*w*(o === P.me ? .47 : open ? .42 : .24), y: s.y - (o === P.me ? 0 : s.w*.62) + (k ? 2 : 0), w, h: w*1.4, rot: (k ? 1 : -1)*(o === P.me ? .045 : open ? .05 : .13), z: k, face: f ?? BACK, up: open ? 1 : 0, ...lit, dim: o === P.me && folded(o) ? .62 : lit.dim, alpha: 1 };
  }
  A.sync = (ms = 320) => { for (let j = 0; j < 52; j++) { if (!S.has('c' + j)) continue; const s = spot(j); if (s && !hide.has(j)) S.set('c' + j, s, { ms, lift: 0, order: false }); } if (S.has('deck0')) for (let k = 0; k < 4; k++) S.drop('deck' + k); };
  // chips: a pile for an amount, seen from above, each a little higher than the one under it
  function pile(key, amount, at, from, ms = 340) {
    const list = []; let a = amount; for (const [v, c] of D2) { while (v ? a >= v : a > 0) { list.push(c); a -= v || a; if (list.length > 8) break; } } const w = P.wide ? 42 : 26; for (let k = 0; k < 12; k++) { const id = key + ':' + k; if (k >= list.length) { S.drop(id); continue; } const to = { x: at.x, y: at.y - k*w*.185, w, h: w, z: k*2, rot: k*.7, face: list[k], kind: 1, alpha: 1, glow: null, up: 1, dim: 0 }; S.set(id, to, { ms, lift: 26, delay: S.has(id) ? 0 : k*28, from: S.has(id) || !from ? null : { ...to, x: from.x, y: from.y } }); }
    const l = P.label(key, 'bet'); l.textContent = num(amount); if (!amount) return P.unlabel(key); P.put(l, at.x, at.y + w*.5 + 11);
  }
  function money(now) { if (!P.G || !st().hand) return; st().players.forEach((p, i) => { const e = P.plate(i); e.querySelector('.v').textContent = p.out ? P.fill('{0}등', p.place) : num(p.chips); e.classList.toggle('off', p.folded && !p.out); e.classList.toggle('gone', p.out); if (now && !over) pile('b' + i, p.bet, betAt(i)); }); if (now) pile('pot', pot, potAt()); }
  function strength() { const e = P.label('hand', 'hand'), h = me().hole; if (over || out(P.me) || folded(P.me) || h.some(j => P.T.know(j) === undefined)) return P.unlabel('hand'); const cs = [...h, ...st().board].map(j => P.T.know(j)); if (cs.some(c => c === undefined)) return; e.textContent = cs.length < 5 && cs[0] % 13 !== cs[1] % 13 ? '' : G().name(Holdem.handScore(cs)); const s = seat[P.me]; P.put(e, P.wide ? cx + s.w*1.1 + 62 : Math.min(W - 50, cx + s.w + 52), s.py); }

  A.deal = async plan => {
    over = false; pot = 0; hide.clear(); glow.clear(); S.hush(0); P.scale = P.room || !out(P.me) ? 1 : .4; for (let j = 0; j < 52; j++) if (S.has('c' + j)) S.drop('c' + j, { x: cx, y: -90, alpha: .4, up: 0 }, { ms: 260, lift: 40 }); for (let i = 0; i < P.seats.length; i++) pile('b' + i, 0); pile('pot', 0); P.unlabel('btn'); await P.wait(280);
    for (let j = 0; j < 52; j++) S.drop('c' + j); money(); const s = seat[st().button], d = P.label('btn', 'dealer'); d.textContent = 'D'; st().button === P.me ? P.put(d, P.wide ? s.px - (P.plate(P.me).offsetWidth || 104)/2 - 15 : s.px - 34, s.py + (P.wide ? 0 : -38)) : P.put(d, s.px + (s.px > cx ? -1 : 1)*(P.wide ? 58 : 46), s.py + 28); if (P.level !== st().bb) { if (P.level && st().hand > 1) P.say('블라인드 상승', `${st().sb} / ${st().bb}`, 'soft'); P.level = st().bb; }
    for (const i of [st().small, st().big]) if (st().players[i].bet) { P.sound('chip', seat[i].x); pile('b' + i, st().players[i].bet, betAt(i), { x: seat[i].px, y: seat[i].py }); }
    plan.forEach(([j], i) => { const to = spot(j); S.set('c' + j, { ...to, up: 0 }, { from: { ...to, x: cx, y: by, w: bw*.8, h: bw*1.12, up: 0, rot: 1, alpha: 0, back: BACK, z: 0 }, ms: 400, delay: i*85*P.scale, spin: .5, lift: 50 }); setTimeout(() => P.sound('slide', to.x), i*85*P.scale); }); await P.wait(plan.length*85 + 400); for (const j of me().hole) A.learn(j); await P.wait(200); strength();
  };
  A.learn = j => { if (!S.has('c' + j)) return; const it = S.get('c' + j), s = spot(j); if (s && !hide.has(j) && s.up && it.up < .5 && !it.a) { P.sound('flip', s.x); S.set('c' + j, s, { ms: 420, lift: 60 }); } };
  async function sweep(swept) { if (!swept.some(x => x)) return; P.sound('chips', cx); const at = potAt(); swept.forEach((b, i) => { if (b) { P.unlabel('b' + i); for (let k = 0; k < 12; k++) S.drop('b' + i + ':' + k, { x: at.x, y: at.y - k*3, alpha: .6 }, { ms: 340, lift: 10 }); } }); await P.wait(300); pot = G().pot(); pile('pot', pot, at, null, 0); }
  A.play = async ev => {
    for (const e of ev) {
      if (e.k === 'act') {
        const s = seat[e.p], [t, c] = TYPE[e.type]; P.bubble(e.p, e.to && e.type !== 'fold' && e.type !== 'check' ? P.fill(t + ' {0}', num(e.to)) : t, c + (e.p === P.me ? ' up' : '')); money(); if (e.p === P.me && (e.type === 'fold' || e.type === 'check')) pile('b' + e.p, st().players[e.p].bet, betAt(e.p));      // a wish to raise that ran out of time
        if (e.type === 'fold') { P.sound('slide', s.x); if (e.p !== P.me) for (const j of st().players[e.p].hole) { hide.add(j); S.drop('c' + j, { x: cx + (s.x - cx)*.3, y: cy + (s.y - cy)*.3, alpha: 0, rot: 2 }, { ms: 420, lift: 20 }); } else { A.sync(260); strength(); if (!P.room) P.scale = .4; } }
        else if (e.type === 'check') P.sound('knock', s.x); else { P.sound(e.type === 'allin' ? 'chips' : 'chip', s.x); pile('b' + e.p, st().players[e.p].bet, betAt(e.p), { x: s.px, y: s.py }); if (e.type === 'allin') { S.ring(s.x, s.y, colour(e.p), 1, 420); S.hush(.35); setTimeout(() => S.hush(0), 900); } } await P.wait(e.type === 'fold' || e.type === 'check' ? 300 : 430);
      }
      if (e.k === 'street') { await sweep(e.swept); for (const i in st().players) if (st().players[i].shown) st().players[i].hole.forEach(A.learn); const open = st().players.some(p => p.shown); if (open) await P.wait(500); let k = 0; for (const j of e.at) { const to = spot(j); setTimeout(() => P.sound('flip', to.x), k*150*P.scale + 170); S.set('c' + j, to, { from: { ...to, x: cx, y: by - 150, up: 0, alpha: 0, back: BACK, face: to.face }, ms: 460, delay: k++*150*P.scale, lift: 70 }); } await P.wait(480 + e.at.length*150 + (open ? 700 : 0)); strength(); money(); }
      if (e.k === 'show') { await sweep(e.swept); st().players.forEach((p, i) => { if (p.shown) { p.hole.forEach(A.learn); } }); await P.wait(800); }
      if (e.k === 'win') await won(e);
    }
  };
  async function won(e) {
    over = true; const r = e.result; P.unlabel('hand'); if (r.void) { P.say('카드를 다시 나눠요', [P.left && P.fill('{0} 님이 나갔어요', P.left), window.I18n?.t ? I18n.t('낸 칩은 돌려받아요') : '낸 칩은 돌려받아요'].filter(Boolean).join(' · '), 'soft', 2600); money(); await P.wait(900); return; } if (e.put.some((x, i) => x && S.has('b' + i + ':0'))) await sweep(st().players.map((_, i) => S.has('b' + i + ':0') ? 1 : 0)); const main = r.pots[0], ws = [...new Set(r.pots.flatMap(p => p.winners))], w = main.winners.includes(P.me) ? P.me : main.winners[0];
    if (!r.alone) { r.shown.forEach(s => P.bubble(s.seat, s.label, (ws.includes(s.seat) ? 'cool' : 'dimmed') + (s.seat === P.me ? ' up' : ''))); glow = new Set(G().best(w)); A.sync(300); }
    const mine = r.gains[P.me], gain = r.gains[w] - (e.put[w] || 0); P.say(P.fill(main.winners.length > 1 ? '{0} 무승부' : '{0} 승리', P.name(w)), [r.alone ? '' : main.label, gain > 0 ? '+' + num(gain) : ''].filter(Boolean).map(x => window.I18n?.t ? I18n.t(x) : x).join(' · '), mine ? 'good' : '', 2300); P.sound(mine ? 'gain' : 'chips', seat[w].x); S.ring(seat[w].x, seat[w].y, colour(w), .9, 460, 1300); S.lamp(seat[w].x, seat[w].y, colour(w), .8);
    P.unlabel('pot'); for (let k = 0; k < 12; k++) S.drop('pot:' + k, { x: seat[w].px, y: seat[w].py, alpha: 0 }, { ms: 620, delay: k*25, lift: 30 }); await P.wait(500); pot = 0; money(); await P.wait(r.alone ? 300 : 1300); for (const i of e.out) { P.bubble(i, P.fill('{0}등', st().players[i].place), 'dimmed' + (i === P.me ? ' up' : '')); }
  }
  A.pace = () => (450 + Math.random()*650)*P.scale;
  A.turn = s => { S.lamp(seat[s].x, seat[s].y, colour(s), .55); if (s === P.me) moves(); };
  function moves() {
    const L = G().legal(P.me); if (!L) return; const bb = st().bb, total = G().pot(), fold = P.button('폴드', () => P.act({ k: 'fold' })), call = P.button(L.canCheck ? '체크' : L.call >= me().chips ? '올인' : '콜', () => P.act({ k: L.canCheck ? 'check' : 'call' }), 'primary'); if (!L.canCheck) call.append(P.el('small', '', num(L.call)));
    const first = L.canCheck ? [call] : [fold, call];      // nobody folds where checking costs nothing
    if (L.raise) {
      const { min, max } = L.raise, had = me().bet, chips = me().chips, step = Math.max(5, Math.round(bb/10)*5), plateV = P.plate(P.me).querySelector('.v'); raiseTo = min;
      const go = P.button('', () => P.act({ k: 'raise', to: raiseTo }), 'hot'), row = P.el('div', 'rs'), pick = P.el('div', 'rq'), r = P.el('input'), presets = []; r.type = 'range'; r.min = 0; r.max = 1000; r.setAttribute('aria-label', '레이즈 금액');
      const place = v => 1000*Math.sqrt((v - min)/Math.max(1, max - min)), tidy = v => Math.max(min, Math.min(max, v >= max - 4 ? max : Math.round(v/5)*5));
      // the table shows the wish at once: the chips lie at my bet, my plate counts what is left
      const show = on => { pile('b' + P.me, on ? raiseTo : had, betAt(P.me), null, 160); plateV.textContent = num(on ? chips + had - raiseTo : chips); };
      const set = (v, slid) => { const was = raiseTo; raiseTo = tidy(v); go.textContent = ''; go.append(P.el('span', '', raiseTo === max ? '올인' : st().curBet ? '레이즈' : '베팅'), P.el('small', '', num(raiseTo))); if (!slid) r.value = place(raiseTo); r.style.setProperty('--q', place(raiseTo)/10 + '%'); for (const [b, x] of presets) b.classList.toggle('on', x === raiseTo); less.disabled = raiseTo <= min; more1.disabled = raiseTo >= max; if (row.isConnected && was !== raiseTo) { show(true); if (presets.some(([, x]) => x === raiseTo)) { P.sound('chip', betAt(P.me).x); navigator.vibrate?.(6); } } };
      r.oninput = () => { const near = presets.find(([b, x]) => !b.disabled && Math.abs(place(x) - r.value) < 22); set(near ? near[1] : min + (max - min)*(r.value/1000) ** 2, true); }; r.onchange = () => { r.value = place(raiseTo); };
      const nudge = d => set(d > 0 ? Math.floor(raiseTo/step + 1)*step : Math.ceil(raiseTo/step - 1)*step);
      r.onkeydown = e => { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); nudge(d); } };
      // held down it goes on, faster and faster
      const hold = (label, name, d) => { const b = P.button(label, e => { if (!e.detail) nudge(d); }, 'st'); b.setAttribute('aria-label', name); let t = 0; const stop = () => clearTimeout(t); b.onpointerdown = e => { if (e.button) return; let ms = 380; stop(); nudge(d); const again = () => { if (!b.isConnected || b.disabled) return; nudge(d); ms = Math.max(45, ms*.8); t = setTimeout(again, ms); }; t = setTimeout(again, ms); }; b.onpointerup = b.onpointerleave = b.onpointercancel = stop; b.oncontextmenu = e => e.preventDefault(); return b; };
      const less = hold('−', '줄이기', -1), more1 = hold('+', '늘리기', 1), q = (t, v) => { const x = tidy(v), b = P.button('', () => set(x), 'q'); b.append(P.el('span', '', t), P.el('small', '', num(x))); b.disabled = v < min || v >= max && t !== '올인'; if (b.disabled) b.lastChild.textContent = '–'; presets.push([b, b.disabled ? -1 : x]); return b; };
      pick.append(q('최소', min), q('½', st().curBet + (total + L.toCall)/2), q('팟', st().curBet + total + L.toCall), q('올인', max)); row.append(less, r, more1); set(min);
      row.onwheel = e => { e.preventDefault(); nudge(e.deltaY < 0 ? 1 : -1); };
      // how much comes only after the wish to raise: at first there are no more than three answers
      const back = P.button('', () => { show(false); plain(); }, 'x'); back.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M7 7l10 10M17 7 7 17"/></svg>'; back.setAttribute('aria-label', window.I18n?.t ? I18n.t('닫기') : '닫기');
      const more = P.button(st().curBet ? '레이즈' : '베팅', () => { P.bar(pick, row, back, go); show(true); ask = { fold: back, call: null, go }; }), plain = () => { P.bar(...first, max > min ? more : go); ask = { fold, call, go: max > min ? more : go }; }; plain();
    } else { ask = { fold, call }; P.bar(...first); }
  }
  A.key = e => { const b = { f: ask?.fold, c: ask?.call, r: ask?.go }[e.key.toLowerCase()]; if (b?.isConnected) { e.preventDefault(); b.click(); } };
  A.over = done => {
    const s = st(), p = me(), early = !done && p.out && !P.room; if (!done && !early) return { card: null, rest: 1500 };      // alone with the computer it ends when my chips are gone
    const order = s.players.map((x, i) => i).sort((a, b) => (s.players[a].out - s.players[b].out) || s.players[a].place - s.players[b].place || s.players[b].chips - s.players[a].chips), ul = P.el('ul', 'cp-rank'); for (const i of order) { const li = P.el('li', i === P.me ? 'me' : ''), n = P.el('span', '', P.name(i)); n.dataset.noI18n = ''; li.append(P.el('span', 'no', order.indexOf(i) + 1), n, P.el('span', '', s.players[i].out ? '' : num(s.players[i].chips))); ul.append(li); }
    return { final: early, res: p.place === 1 ? 'win' : 'loss', place: p.place, card: [P.el('h2', '', p.place === 1 ? '우승' : P.fill('{0}등', p.place)), P.el('p', '', P.fill('{0}번째 판에서 끝났어요', s.hand)), ul] };
  };
  // the lobby: the best hand there is, on the table that turns by itself
  return A;
};
window.HoldemLobby = P => { const S = CardsScene, W = P.W, H = P.H, cx = W/2, cy = H/2; S.table({ x: cx - 250, y: cy - 200, w: 500, h: 400, r: 190 }); S.lamp(cx, cy, [.45, .6, 1], .7); let s = 0; const put = () => { [12, 11, 10, 9, 8].forEach((r, i) => { const t = (i - 2)*.17; S.set('l' + i, { x: cx + Math.sin(t)*250, y: cy + 40 - Math.cos(t)*250 + 215, w: 92, h: 129, rot: t, z: i*1.5, face: r + s*13, back: 52, up: 1, alpha: 1 }, { ms: 0 }); }); }; put();
  for (const [x, y, n, c] of [[-150, 60, 7, 1], [-112, 92, 5, 2], [-168, 104, 3, 3], [150, 74, 6, 2], [116, 104, 4, 0]]) for (let k = 0; k < n; k++) S.set(`k${x}${k}`, { x: cx + x + (k % 3) - 1, y: cy + y, w: 40, h: 40, z: k*7.6, rot: k*.8, face: c, kind: 1, alpha: 1 }, { ms: 0 }); for (let k = 0; k < 6; k++) S.set('d' + k, { x: cx - 4 + k*.6, y: cy - 128, w: 66, h: 92, z: k*2, rot: 1.45, face: 52, back: 52, up: 0, alpha: 1 }, { ms: 0 });
  // the fan closes, turns over as one and opens in the next suit: cards that turn one by one would cut through their neighbours
  const go = (f, m) => Promise.all([0, 1, 2, 3, 4].map(i => S.has('l' + i) ? S.set('l' + i, f(i), { order: false, ...m(i) }) : 0)), at = i => { const t = (i - 2)*.17; return { x: cx + Math.sin(t)*250, y: cy + 255 - Math.cos(t)*250, rot: t }; }; let busy = false;
  return async () => { if (busy) return; busy = true; s = (s + 1) % 4; await go(() => at(2), () => ({ ms: 520, lift: 0 })); if (!P.live) await go(() => ({ up: -1 }), i => ({ ms: 900, lift: 80, ease: 'even', face: 12 - i + s*13 })); if (!P.live) await go(at, () => ({ ms: 620, lift: 0 })); busy = false; }; };
})();
