// What a game of rummikub looks like on the table of cards-scene.js, seen leaning: the sets lie in the middle, my tiles stand on a rack in two or three rows below, the others' stand with their backs to us, the rest lies in piles.
// A turn is prepared on a working copy (wk = { sets, rack }): tiles are dragged, or chosen by a tap (any number) and put where the next tap goes. A set may be unfinished on the way; what does not count yet glows. Every step can be taken back.
// Places: on the table in the table's own measure (S.project / S.onTable go between it and the screen), sizes too.
(() => {
'use strict';
const AR = 224/160, THICK = .23, LEAN = 1.06, WRONG = [1, .22, .16], OPEN = [1, .74, .25], LIGHT = [1, .88, .42], GOOD = [.35, 1, .62];
const sig = sets => JSON.stringify(sets.map(x => x.tiles ?? x));
window.RummikubTable = P => {
  const S = CardsScene, R = Rummikub, BACK = P.art.BACK, RACK = P.art.RACK, A = { quiet: true };
  let W = 360, H = 640, ready = false, over = false, wk = null, orig = [], sel = [], held = [], drag = null, spot = null, past = [], news = new Set(), from = new Set(), gone = new Set(), late = new Set(), live = null, peeked = null, told = '', tellT = 0, foes = {}, mixing = false, showing = false, began = 0, geo = {}, base = {};
  let sortBy = 'col'; try { sortBy = localStorage.getItem('rummikub-sort') || 'col'; } catch { }
  const G = () => P.G, st = () => P.G.state, me = P.me, n = P.seats.length, hole = () => st().players[me].hole;
  const fc = j => P.T?.know(j) ?? G().face(j) ?? live?.f.get(j);            // a face this browser may see, or undefined
  const pic = j => { const f = fc(j); return f === undefined ? BACK : R.base(f); };      // the third copy of the big game looks like the others
  const myTurn = () => !showing && !over && G().turn === me, faces = js => js.map(fc), valid = tiles => tiles.length >= 3 && R.check(faces(tiles)).ok;
  const num = j => R.number(fc(j)), col = j => R.colour(fc(j)), isJ = j => R.joker(fc(j)), mine = j => hole().includes(j);
  // ---- the working copy ----
  function sorted(js) { const k = j => { if (fc(j) === undefined) return 9e5; if (isJ(j)) return 1e6; return sortBy === 'col' ? col(j)*100 + num(j) : num(j)*100 + col(j); }; return js.slice().sort((a, b) => k(a) - k(b)); }
  // the rack has places (row*100 + column). A tile stays where it was put, with gaps between, from turn to turn; a new one takes the first free place after the last
  // from five players on (the big set) the racks are small and the table gets the room: on a phone two rows, a third only for a long hand
  const full = n > 4, ROWS = () => P.wide || full && (P.G?.state?.players?.[me]?.hole?.length || 0) < 18 ? 2 : 3; let cols = 7, at = new Map();
  const fits = js => { cols = Math.max(P.wide ? 14 : full ? 9 : 7, Math.ceil((hole().length + 3)/ROWS()), ...js.map(j => (at.get(j) ?? 0) % 100 + 1)); };
  function seats(js, was = js) {
    const h = hole(); for (const j of at.keys()) if (!h.includes(j)) at.delete(j); const taken = new Map(); fits(js.filter(j => at.has(j)));
    for (const j of js.slice().sort((a, b) => was.includes(b) - was.includes(a))) { const s = at.get(j); if (s === undefined || taken.has(s) || s >= ROWS()*100) at.delete(j); else taken.set(s, j); }
    const all = []; for (let r = 0; r < ROWS(); r++) for (let c = 0; c < cols; c++) all.push(r*100 + c); const end = Math.max(-1, ...taken.keys());
    for (const j of js) if (!at.has(j)) { const s = all.find(s => s > end && !taken.has(s)) ?? all.find(s => !taken.has(s)); at.set(j, s); taken.set(s, j); }
  }
  // in order, and to be seen as such: sets that are complete stand first, each by itself, then the rest by colour (or number) with a gap between, as far as there is room
  function lineUp(of = hole()) {
    at = new Map(); fits([]); const js = sorted(of), plain = js.filter(j => fc(j) !== undefined && !isJ(j)), other = js.filter(j => !plain.includes(j)), left = new Set(plain), sets = [], key = j => sortBy === 'col' ? col(j) : num(j);
    if (sortBy === 'col') for (let c = 0; c < 4; c++) { let run = []; for (let v = 1; v <= 14; v++) { const j = plain.find(j => col(j) === c && num(j) === v); if (j !== undefined) run.push(j); else { if (run.length >= 3) sets.push(run); run = []; } } }
    else for (let v = 1; v <= 13; v++) { const l = []; for (const j of plain) if (num(j) === v && !l.some(q => col(q) === col(j))) l.push(j); if (l.length >= 3) sets.push(l); }
    for (const x of sets) for (const j of x) left.delete(j); const rest = []; for (const j of plain) if (left.has(j)) { const l = rest[rest.length - 1]; l && sortBy === 'col' && key(l[0]) === key(j) ? l.push(j) : l && sortBy !== 'col' && key(l[0]) === key(j) ? l.push(j) : rest.push([j]); }
    if (sortBy !== 'col') { const one = rest.filter(g => g.length < 2).flat(), two = rest.filter(g => g.length > 1); rest.length = 0; rest.push(...two); if (one.length) rest.push(one); }
    const lay = groups => { const out = new Map(); let p = 0; for (const g of groups) { if (p % cols) p++; if (p % cols && p % cols + g.length > cols && g.length <= cols) p += cols - p % cols; for (const j of g) out.set(j, Math.floor(p/cols)*100 + p++ % cols); } return p <= ROWS()*cols ? out : null; };
    const tail = other.length ? [other] : []; at = lay([...sets, ...rest, ...tail]) || lay([...sets, [...rest.flat(), ...other]].filter(g => g.length)) || new Map(js.map((j, k) => [j, Math.floor(k/cols)*100 + k % cols]));
  }
  // where everything stands when js are put from place s on: what is in the way moves aside, to the nearest gap of the row
  function aside(js, s) {
    const r = Math.floor(s/100), row = Array(cols).fill(null), out = new Map(at), c0 = Math.max(0, Math.min(cols - js.length, s % 100)), off = []; for (const j of js) out.delete(j);
    for (const j of wk.rack) if (!js.includes(j) && Math.floor(out.get(j)/100) === r) row[out.get(j) % 100] = j;
    js.forEach((j, i) => { const c = c0 + i; if (c >= cols) return off.push(j); if (row[c] !== null) { let e = c; while (e < cols && row[e] !== null) e++; if (e < cols) { for (let k = e; k > c; k--) row[k] = row[k - 1]; } else { e = c; while (e >= 0 && (row[e] !== null)) e--; if (e >= 0 && !js.includes(row[e + 1])) { for (let k = e; k < c; k++) row[k] = row[k + 1]; } else off.push(row[c]); } } row[c] = j; });
    row.forEach((j, c) => { if (j !== null) out.set(j, r*100 + c); }); const used = new Set(wk.rack.concat(js).filter(j => !off.includes(j)).map(j => out.get(j)));
    for (const j of off) { let best = -1; for (let q = 0; q < ROWS(); q++) for (let c = 0; c < cols; c++) { const t = q*100 + c; if (!used.has(t) && (best < 0 || Math.abs(q - r)*3 + Math.abs(c - c0) < Math.abs(Math.floor(best/100) - r)*3 + Math.abs(best % 100 - c0))) best = t; } out.set(j, best); used.add(best); } return out;
  }
  // the tiles of a group always lie in the order of their colours, jokers last, so nothing has to be put in order later
  const neat = x => { const l = x.filter(j => !isJ(j)); return l.length > 1 && l.every(j => num(j) === num(l[0])) ? l.sort((a, b) => col(a) - col(b)).concat(x.filter(isJ)) : x.slice(); };
  function arrange(table) {
    table = table.map(neat); if (!wk) return table; const at = new Map(); wk.sets.forEach((q, i) => q.tiles.forEach((j, k) => at.set(j, i*100 + k)));
    const rank = x => { const l = x.filter(j => at.has(j)), c = {}; if (!l.length) return 1e9; for (const j of l) { const i = Math.floor(at.get(j)/100); c[i] = (c[i] || 0) + 1; } const i = +Object.keys(c).sort((a, b) => c[b] - c[a])[0]; return Math.min(...l.filter(j => Math.floor(at.get(j)/100) === i).map(j => at.get(j))); };
    return table.map(x => [rank(x), x.slice()]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  }
  // somebody else's lay, one move after another. Nothing moves in advance: what is about to move turns gold where it lies, then it goes to its place while the room for it opens;
  // the tiles from the hand follow one by one (green) into the places kept for them, already in order
  async function show(table) {
    const home = new Map(), fin = arrange(table), was = new Set(orig.flat()), claim = new Map(), steps = []; wk.sets.forEach((q, i) => q.tiles.forEach(j => home.set(j, i))); from = new Set([...home.keys()].filter(j => !was.has(j))); gone = new Set(); late = new Set(); live = null;      // what I have watched being laid lies there already and only turns its face up
    const by = fin.map(x => { const m = new Map(); for (const j of x) if (home.has(j)) m.set(home.get(j), (m.get(home.get(j)) || []).concat(j)); return m; });
    // what stays: of each old set its largest part, and one old set in each new one
    const parts = by.flatMap((m, k) => [...m].map(([h, js]) => ({ k, h, js }))).sort((a, b) => b.js.length - a.js.length), used = new Set(); for (const q of parts) if (!used.has(q.h) && !claim.has(q.k)) { used.add(q.h); claim.set(q.k, q.h); }
    fin.forEach((x, k) => { let begins = true; const add = (js, old) => { steps.push({ k, js, old, begins }); begins = false; }; for (const [h, js] of by[k]) if (claim.get(k) !== h) add(js, true); for (const j of x) if (!home.has(j)) add([j], false); });
    const old = wk.sets.map(q => q.tiles.slice()), there = fin.map((x, k) => new Set(claim.has(k) ? by[k].get(claim.get(k)) : [])), begun = new Set(), left = new Set(), ms = Math.max(200, Math.min(P.T.behind ? 240 : P.room ? 340 : 480, (P.room ? 3000 : 6500)/Math.max(1, steps.reduce((t, q) => t + (q.old ? 2 : 1), 0))));
    // a set that has begun: what is there and the places of the tiles still in the hand; the others lie as before, without what has left them
    const now = () => { const out = [], own = new Set(); for (const k of begun) { const t = fin[k].filter(j => there[k].has(j) || !home.has(j)); t.forEach(j => own.add(j)); out.push({ tiles: t }); } for (const t of old) { const l = t.filter(j => !own.has(j) && !left.has(j)); if (l.length) out.push({ tiles: l }); } wk.sets = out; };
    for (const x of fin) for (const j of x) if (!home.has(j)) late.add(j); await P.wait(steps.length ? 140 : 0); let first = true;
    for (const { k, js, old: lay, begins } of steps) {
      if (begins && !first) await P.wait(ms*.5); first = false; gone = new Set(lay ? js : []); if (lay) { A.sync(120); await P.wait(P.room ? ms : Math.max(340, ms)); }
      begun.add(k); for (const j of js) { there[k].add(j); late.delete(j); if (lay) left.add(j); else from.add(j); } now(); P.sound('slide'); A.sync(Math.min(420, ms*.85)); await P.wait(ms);
    }
    wk.sets = fin.map(tiles => ({ tiles })); gone = new Set(); late = new Set();
  }
  // the working copy anew from what lies on the table; a tile of the rack that is just under the finger stays there
  function fresh() {
    live = null;
    const h = hole(), keep = drag?.on && held.length && held.every(j => h.includes(j)) ? held : []; seats(h);
    orig = arrange(st().table); wk = { sets: orig.map(x => ({ tiles: x.slice() })), rack: h.slice() }; past = []; sel = sel.filter(j => h.includes(j)); if (keep.length) { drag.was = copy(); wk.rack = wk.rack.filter(j => !keep.includes(j)); } else { held = []; spot = null; if (drag) drag.j = null; }
  }
  const copy = () => ({ sets: wk.sets.map(x => ({ tiles: x.tiles.slice() })), rack: wk.rack.slice() }), step = was => { past.push(was || copy()); from = new Set(); gone = new Set(); };
  // online the others see what I am trying, as at a real table: how the sets lie, and the faces of the tiles I have put there (f).
  // the others see my rack as they would across a real table: its rows and places (h, c), where each tile stands (r) and which are lifted (u). Its backs only: what is on a tile is never sent before it is laid
  function tell() {
    if (!P.room?.live || tellT || over || mixing) return; tellT = setTimeout(() => {
      tellT = 0; if (!wk || !P.T || over || mixing || !hole().length) return; const w = drag?.on && held.length ? drag.was : wk, up = held.length ? held : sel, on = new Set(w.sets.flatMap(q => q.tiles)), x = { h: ROWS(), c: cols, r: w.rack.filter(j => at.has(j)).map(j => [j, at.get(j)]), u: up.filter(j => !on.has(j)) };
      if (myTurn()) Object.assign(x, { n: P.T.k, s: w.sets.map(q => q.tiles), l: up.filter(j => on.has(j)), f: hole().filter(j => on.has(j)).map(j => [j, fc(j)]) }); const key = JSON.stringify(x); if (key === told) return; told = key; P.room.live(x);
    }, 80);
  }
  const foe = i => foes[i] ||= { h: ROWS(), c: wide() ? 14 : full ? 9 : 7, up: new Set(), at: new Map(), hit: new Set(), t: 0 }, ids = q => Array.isArray(q) && q.every(Number.isInteger);
  A.peek = (p, x) => {
    const h = p !== me && st()?.players?.[p]?.hole; if (!h || !(x.h === 2 || x.h === 3) || !Number.isInteger(x.c) || x.c < 7 || x.c > 60 || !ids(x.u) || !Array.isArray(x.r) || !x.r.every(q => ids(q) && q.length === 2 && h.includes(q[0]) && q[1] >= 0 && q[1] < x.h*100 && q[1] % 100 < x.c) || new Set(x.r.map(q => q[0])).size !== x.r.length || new Set(x.r.map(q => q[1])).size !== x.r.length) return;
    const f = foe(p), now = new Map(x.r), moved = x.r.filter(([j, s]) => f.at.has(j) && f.at.get(j) !== s).map(q => q[0]), put = moved.filter(j => f.up.has(j)); Object.assign(f, { h: x.h, c: x.c, at: now, up: new Set(x.u.filter(j => now.has(j))) });
    if (put.length) { f.hit = new Set(put); clearTimeout(f.t); f.t = setTimeout(() => { f.hit = new Set(); if (!over && ready && wk && !showing) A.sync(300); }, 1300); }      // where it went stays lit for a moment
    if (x.s) { peeked = { p, x }; if (look()) return; } if (!showing && !mixing && !over && ready && wk) A.sync(300);
  };
  // what I have not been told (the computer's rack, a tile just drawn) stands in the first free place
  function stand(i, hs) {
    const f = foe(i), at = f.at; if (hs.length > f.h*f.c) f.c = Math.ceil((hs.length + 3)/f.h); for (const j of at.keys()) if (!hs.includes(j)) { at.delete(j); f.up.delete(j); }
    const taken = new Set(at.values()), next = () => { for (let s = 0; ; s++) { const q = Math.floor(s/f.c)*100 + s % f.c; if (!taken.has(q)) { taken.add(q); return q; } } }; for (const j of hs) if (!at.has(j)) at.set(j, next()); return f;
  }
  function look() {
    if (!peeked || over || showing || mixing || !ready || !wk || peeked.p === me || G().turn !== peeked.p || peeked.x.n !== P.T?.k) return false; const { p, x } = peeked; peeked = null;
    const h = st().players[p]?.hole, table = st().table.flat(); if (!h || !Array.isArray(x.s) || !x.s.every(q => ids(q) && q.length) || !ids(x.l)) return false; const all = x.s.flat(), on = new Set(all);
    if (on.size !== all.length || !table.every(j => on.has(j)) || !all.every(j => table.includes(j) || h.includes(j)) || !x.l.every(j => on.has(j))) return false;      // every tile of the table and tiles of that hand, each once
    const f0 = new Map((Array.isArray(x.f) ? x.f : []).filter(q => ids(q) && q.length === 2 && q[1] >= 0 && q[1] < G().size && h.includes(q[0]) && on.has(q[0])));
    const moved = sig(wk.sets) !== JSON.stringify(x.s); live = { p, up: new Set(x.l), on, f: f0 }; from = new Set(); wk.sets = x.s.map(q => ({ tiles: q.slice() })); if (moved) P.sound('slide'); A.sync(300); return true;
  }
  // the reason a red group is wrong, said in words: the group is named by what is off in it
  function reasonOf(t) { const v = t.filter(j => !isJ(j)), ns = v.map(num); if (new Set(ns).size === 1 && ns.length) return t.length > 4 ? '같은 숫자는 4개까지예요' : '같은 숫자는 색이 서로 달라야 해요'; if (new Set(v.map(col)).size > 1) return '한 묶음은 한 색이어야 해요'; return '숫자가 이어져야 해요'; }
  function verdict() {
    const laid = wk.rack.length + held.length !== hole().length || sig(wk.sets) !== sig(orig); if (!laid) return { laid, ok: true };
    { const bad = wk.sets.find(s => s.tiles.length >= 3 && !valid(s.tiles)); if (bad) return { laid, ok: false, why: '빨간 묶음: ' + reasonOf(bad.tiles) }; }
    if (wk.sets.some(s => s.tiles.length < 3)) return { laid, ok: false, soft: true, why: '3개부터예요' };
    if (!wk.sets.some(s => s.tiles.some(mine))) return { laid, ok: false, why: '내 패도 내야 해요' };
    if (!st().players[me].melded) {
      const kept = new Set(wk.sets.map(s => s.tiles.join(','))); if (orig.some(x => !kept.has(x.join(',')))) return { laid, ok: false, why: '처음엔 내 패로만' };
      const old = new Set(orig.map(x => x.join(','))), p = wk.sets.filter(s => !old.has(s.tiles.join(','))).reduce((t, s) => t + R.check(faces(s.tiles)).points, 0); if (p < 30) return { laid, ok: false, why: P.fill('합 {0}/30', p) };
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
  // any tiles may be brought together: where they make a set they take its order, otherwise they stay where they were put
  function tidy(tiles) { if (valid(tiles)) return tiles; const js = tiles.slice(); if (!js.some(isJ)) { const s = js.sort((a, b) => num(a) - num(b) || col(a) - col(b)), one = s.every(j => col(j) === col(s[0])); if (one || valid(s)) return s; } else if (tiles.length <= 13) { const pl = js.filter(j => !isJ(j)).sort((a, b) => num(a) - num(b)), jk = js.filter(isJ); for (let i = 0; i <= pl.length; i++) for (let k = i; k <= pl.length; k++) { const o = pl.slice(); if (jk[1] !== undefined) o.splice(k, 0, jk[1]); o.splice(i, 0, jk[0]); if (valid(o)) return o; } } return tiles; }
  // the joker of a set whose tile j is: j takes the place and the joker comes free
  function swap(tiles, j) { if (isJ(j) || !valid(tiles)) return null; for (let i = 0; i < tiles.length; i++) if (isJ(tiles[i])) { const o = tiles.slice(); o[i] = j; if (valid(o)) return [o, tiles[i]]; } return null; }
  // tiles that make no set together may make two: 7777 and two more sevens are 777 and 777. A loose rest of the same kind elsewhere on the table counts, too. -> the sets, and the one used up
  const halves = pool => {
    const n = pool.length; if (n < 6 || n > 12) return null; let best = null, most = -1;
    for (let m = 1; m < 1 << n - 1; m++) { const x = [], y = []; for (let k = 0; k < n; k++) (m >> k & 1 ? x : y).push(pool[k]); if (x.length < 3 || y.length < 3) continue; let near = 0; for (let k = 1; k < n; k++) near += (m >> k & 1) === (m >> k - 1 & 1); if (near <= most) continue; const a = tidy(x); if (!valid(a)) continue; const b = tidy(y); if (valid(b)) { best = [a, b]; most = near; } }
    return best;
  };
  let known = ['', null];
  function twos(i, js) {
    const cur = wk.sets[i].tiles, key = JSON.stringify([i, js, wk.sets.map(q => q.tiles)]); if (known[0] === key) return known[1]; const all = [...cur, ...js]; let out = null;
    const nums = new Set(all.filter(j => !isJ(j)).map(num)); for (let e = 0; !out && e < wk.sets.length; e++) { const t = wk.sets[e].tiles; if (e === i || nums.size !== 1 || valid(t) || !t.every(j => isJ(j) || nums.has(num(j)))) continue; const h = halves([...all, ...t]); if (h) out = { sets: h, eat: e }; }
    if (!out && !valid(tidy(all))) {
      const two = halves(all); if (two) out = { sets: two, eat: -1 };
      // a fifth of the same number: three stay, the fourth goes with it and waits for one more
      if (!out && js.length === 1 && cur.length === 4 && nums.size === 1 && valid(cur)) for (const q of cur.slice().reverse()) { const l = cur.filter(j => j !== q); if ((isJ(q) || isJ(js[0]) || col(q) !== col(js[0])) && valid(l)) { out = { sets: [l, neat([q, js[0]])], eat: -1 }; break; } }
    }
    known = [key, out]; return out;
  }
  function join(i, js, at) {
    { const w = twos(i, js), one = js.length === 1 && valid(wk.sets[i].tiles) && (fitOne(wk.sets[i].tiles, js[0]) || swap(wk.sets[i].tiles, js[0])); if (w && (w.eat >= 0 || !one)) { wk.sets = wk.sets.flatMap((q, k) => k === i ? w.sets.map(tiles => ({ tiles })) : k === w.eat ? [] : [q]); return; } }
    let rest = js.slice(), k = i; const cur = () => wk.sets[k].tiles;
    if (js.length === 1 && !fitOne(cur(), js[0])) { const w = swap(cur(), js[0]); if (w) { wk.sets[k] = { tiles: w[0] }; wk.sets.push({ tiles: [w[1]] }); P.say('조커가 나왔어요', '다른 묶음에 써 주세요', 'soft', 1500); return; } }
    for (const j of js) { const r = valid(cur()) ? fitOne(cur(), j) : null; if (!r) continue; wk.sets.splice(k, 1, ...r.map(tiles => ({ tiles }))); rest = rest.filter(q => q !== j); if (r.length > 1) k += r[1].includes(rest[0]) ? 1 : 0; }
    if (rest.length) { const t = cur().slice(); t.splice(Math.min(at ?? t.length, t.length), 0, ...rest); wk.sets[k] = { tiles: tidy(t) }; }
  }
  // a run whose middle is taken out is two runs
  function pull(js) {
    wk.rack = wk.rack.filter(j => !js.includes(j)); const out = [];
    for (const s of wk.sets) { const was = s.tiles, left = was.filter(j => !js.includes(j)); if (left.length === was.length) { out.push(s); continue; } if (!left.length) continue;
      const run = valid(was) && !was.some(isJ) && col(was[0]) === col(was[1]); if (!run) { out.push({ tiles: neat(tidy(left)) }); continue; } let part = [left[0]]; for (let i = 1; i < left.length; i++) { if (num(left[i]) !== num(left[i - 1]) + 1) { out.push({ tiles: part }); part = []; } part.push(left[i]); } out.push({ tiles: part }); }
    wk.sets = out;
  }
  // ---- geometry: the rows of the rack stand at the lower edge of the screen, the table is what is left above ----
  const GAP = () => P.wide ? 7 : 3;
  const wide = () => P.wide, barW = () => wide() ? Math.min(W - 40, geo.per*(geo.w + GAP()) + 30) : W, LIFT = 28;      // LIFT: how far above the finger a tile hangs, so that it is seen
  function layoutGeo() {
    const rows = ROWS(), per = cols, tilt = Math.acos(eyeCt()), face = Math.cos(LEAN - tilt);
    const big = Math.max(.7, Math.min(1.5, H/800, W/1180)); let w = Math.min(wide() ? 76*big : 50, (W - (wide() ? 120 : 26))/per - GAP()); const rh = () => w*AR*face + w*THICK*Math.sin(LEAN - tilt) + 13; while (rows*rh() > H*(wide() ? full ? .21 : .30 : .28) && w > 22) w -= 1;
    const bottom = H - (wide() ? 26 : 20), top = bottom - rows*rh(), oppY = wide() ? 88 : 72, list = [];
    for (let r = 0; r < rows; r++) { const sy = bottom - (rows - 1 - r)*rh() - 9, q = S.onTable(W/2, sy), k = S.project(W/2, q.y).k; list.push({ sy, y: q.y, k, w: w/k, step: (w + GAP())/k, h: w/k*AR }); }
    geo = { rows, per, w, rh: rh(), top, list, oppY, foeH: foeH(), y0: oppY + (wide() ? full ? 48 : 62 : full ? 30 : 46) + foeH(), y1: top - (wide() ? 74 : 36) };
  }
  const eyeCt = () => { const a = S.project(W/2, H/2 - 1), b = S.project(W/2, H/2); return Math.min(1, b.y - a.y); };
  // the table remembers where each set lies (row and left edge) and leaves it there. A set that grows moves its neighbours in the row aside by just as much; the row stays the row.
  // Only where a row is full, one set of it goes to a free place; only where no place is left, everything gets smaller, still in its rows
  let grid = null; const want = new Map();
  function pack(sets) {
    const key = [W, H, P.wide].join(), top = wide() ? 82*Math.max(.7, Math.min(1.5, H/800, W/1180)) : 54; if (!grid || grid.key !== key || !sets.length && !held.length) grid = { key, tw: top, at: new Map(), live: new Set() };
    const Y0 = S.onTable(0, geo.y0).y, Y1 = S.onTable(0, geo.y1).y, half = y => Math.min(wide() ? full ? 620 : 520 : 1e4, (W/2 - (wide() ? 40 : 9))/S.project(W/2, y).k);
    const lay = (tw, keep) => {
      const rowH = tw*AR + tw*THICK + 5, R = Math.max(1, Math.floor((Y1 - Y0)/rowH)), sp = tw + 1.5, g = tw*.42, wall = [], rows = [], k0 = tw/grid.tw; for (let r = 0; r < R; r++) { wall.push(half(Y0 + (r + 1)*rowH)); rows.push([]); }
      const loose = [], all = sets.map((q, i) => ({ i, n: q.tiles.length, w: q.tiles.length*sp })), size = (o, r) => Math.min(o.w, 2*wall[r]), sum = r => rows[r].reduce((t, o) => t + size(o, r), 0);
      // in order from left to right, none over another, none over the wall
      const settle = r => { const l = rows[r].sort((a, b) => a.x - b.x), h = wall[r], gap = l.length > 1 ? Math.min(g, (2*h - sum(r))/(l.length - 1)) : g; let e = -h; for (const o of l) { o.x = Math.max(o.x, e); e = o.x + size(o, r) + gap; } e = h; for (const o of l.slice().reverse()) { o.x = Math.min(o.x, e - size(o, r)); e = o.x - gap; } };
      const room = (r, more = 0, c = 0) => sum(r) + more + (rows[r].length + c - 1)*tw*.14 <= 2*wall[r] + .5;
      for (const o of all) {
        const t = sets[o.i].tiles, has = q => grid.at.has(q), l = t.filter(q => grid.live.has(q) && has(q)), src = l.length ? l : t.filter(has), by = {}; if (want.has(t[0]) || !src.length || !keep) { loose.push(o); continue; }
        for (const q of src) { const r = grid.at.get(q).r; (by[r] ||= []).push(q); } const r = +Object.keys(by).sort((a, b) => by[b].length - by[a].length)[0], q = by[r][0], a = grid.at.get(q); if (r >= R) { loose.push(o); continue; }
        const h0 = a.h; o.x = -wall[r] + (a.x + h0)*k0 - t.indexOf(q)*sp; o.r = r; rows[r].push(o);
      }
      for (let r = 0; r < R; r++) while (rows[r].length > 1 && !room(r)) { const l = rows[r].slice().sort((a, b) => a.w - b.w), over = sum(r) + (rows[r].length - 1)*tw*.14 - 2*wall[r], out = l.find(o => o.w >= over) || l[l.length - 1]; rows[r].splice(rows[r].indexOf(out), 1); loose.push(out); }
      for (let r = 0; r < R; r++) settle(r);
      if (!keep) loose.sort((a, b) => { const p = grid.at.get(sets[a.i].tiles[0]), q = grid.at.get(sets[b.i].tiles[0]); return (p ? p.r*1e4 + p.x : 1e7 + a.i) - (q ? q.r*1e4 + q.x : 1e7 + b.i); }); else loose.sort((a, b) => want.has(sets[b.i].tiles[0]) - want.has(sets[a.i].tiles[0]));
      for (const o of loose) {
        const w = want.get(sets[o.i].tiles[0]); let done = false; if (w) { const r = Math.max(0, Math.min(R - 1, Math.floor((w.y - Y0)/rowH))); if (room(r, size(o, r), 1)) { o.r = r; o.x = w.x - W/2 - size(o, r)/2; rows[r].push(o); settle(r); done = true; } }
        for (let r = 0; r < R && !done; r++) { const l = rows[r], h = wall[r], sz = size(o, r); let e = -h, best = null; for (let m = 0; m <= l.length; m++) { const hi = m < l.length ? l[m].x - g : h; if (hi - e >= sz - .5) { const x = wide() ? Math.max(e, Math.min(hi - sz, -sz/2)) : e; if (best === null || Math.abs(x + sz/2) < Math.abs(best + sz/2)) best = wide() || best === null ? x : best; } if (m < l.length) e = l[m].x + size(l[m], r) + g; }
          if (best === null && room(r, sz, 1)) best = h; if (best !== null) { o.r = r; o.x = best; l.push(o); settle(r); done = true; } }
        if (!done) return null;
      }
      const pos = {}, at = []; for (const o of all) { const h = wall[o.r], f = size(o, o.r)/o.w, step = sp*f, w = tw*f; sets[o.i].tiles.forEach((j, k) => { const x = o.x + k*step; pos[j] = { x: W/2 + x + w/2, y: Y0 + o.r*rowH + tw*AR/2, w, h: w*AR, layer: 0, lean: 0, z: 0, set: o.i, step, r: o.r }; at.push([j, { r: o.r, x, h }]); }); }
      grid.tw = tw; grid.live = new Set(at.map(q => q[0])); for (const [j, q] of at) grid.at.set(j, q); want.clear(); geo.tw = tw; return pos;
    };
    for (let tw = grid.tw; tw >= 20; tw *= .92) { const p = lay(tw, true); if (p) return p; } for (let tw = Math.min(top, grid.tw*1.2); ; tw *= .94) { const p = lay(tw, false); if (p || tw < 6) return p || {}; }
  }
  // a dragged tile over a set: from there on the set moves aside by the tile, and what it touches in the row as far as needed, over the wall if need be; nothing else moves, so the place under the finger stays
  function nudge(pos, gap) {
    const o = {}, t = wk.sets[gap.i]?.tiles; if (!t) return pos; const step = pos[t[0]].step, r = pos[t[0]].r, by = gap.n*step; for (const j in pos) o[j] = pos[j]; t.forEach((j, k) => { if (k >= gap.at) o[j] = { ...pos[j], x: pos[j].x + by }; });
    let e = pos[t[t.length - 1]].x + step/2 + by; const rest = wk.sets.map((q, i) => i).filter(i => i !== gap.i && pos[wk.sets[i].tiles[0]]?.r === r && pos[wk.sets[i].tiles[0]].x > pos[t[0]].x).sort((a, b) => pos[wk.sets[a].tiles[0]].x - pos[wk.sets[b].tiles[0]].x);
    for (const i of rest) { const l = wk.sets[i].tiles, a = pos[l[0]], d = e + step*.14 - (a.x - a.w/2); if (d <= 0) break; for (const j of l) o[j] = { ...pos[j], x: pos[j].x + d }; e = pos[l[l.length - 1]].x + a.w/2 + d; } return o;
  }
  const aim = (to, x, y) => to?.kind === 'free' ? { ...to, ...S.onTable(x, y) } : to, free = (to, js) => { const t = tidy(js.slice()); if (to.x !== undefined) want.set(neat(t)[0], { x: to.x, y: to.y }); wk.sets.push({ tiles: t }); };
  function rackAt(s) { const r = Math.min(geo.rows - 1, Math.floor(s/100)), L = geo.list[r]; return { x: W/2 + (s % 100 - (geo.per - 1)/2)*L.step, y: L.y - L.h/2*Math.cos(LEAN), w: L.w, h: L.h, layer: 11 + r*4, lean: LEAN, z: 1.5, rack: s }; }
  function rackPos(gap) { const m = gap ? aside(held, gap.s) : at, pos = {}; for (const j of wk.rack) pos[j] = rackAt(m.get(j)); return pos; }
  const places = live => { const g = live ? spot : null; return Object.assign(g?.kind === 'set' && !g.sure ? nudge(pack(wk.sets), g) : pack(wk.sets), rackPos(g?.kind === 'rack' && held.every(mine) ? g : null)); };
  // the others' racks have the shape of mine: as many rows and places. With one other person there is room to see them well
  const crowd = () => full && !wide();
  const foeH = () => crowd() ? 24 : n > 2 ? (wide() ? full ? 36 : 50 : 30) : wide() ? 72 : H < 680 ? 46 : 62, foeY = () => geo.oppY + (wide() ? full ? 32 : 40 : full ? 12 : 16) + geo.foeH/2;
  const PITCH = 1.34;
  const pile = () => { const w = wide() ? 46 : 34, q = S.onTable(wide() ? W/2 + barW()/2 - 118 : W - 104, geo.top - (wide() ? 40 : 34)); return { x: q.x, y: q.y, w, h: w*AR, up: 0, lean: 0, z: 14, layer: 0, face: BACK, back: BACK, rot: 0 }; };
  // the frame of a tile on the screen, for the finger
  const frame = q => { const s = Math.sin(q.lean), c = Math.cos(q.lean), t = q.w*THICK, lowZ = q.z + (q.lean ? 0 : t), a = S.project(q.x, q.y - q.h/2*c, lowZ + q.h*s), b = S.project(q.x, q.y + q.h/2*c, lowZ), w = q.w*(a.k + b.k)/2; return { x: (a.x + b.x)/2 - w/2, y: a.y, w, h: b.y - a.y }; };
  // ---- drawing ----
  A.layout = () => { W = A.W = P.W; H = P.H; ready = true; S.table({ x: W/2 - 3000, y: H/2 - 3000, w: 6000, h: 6000, r: 30 }); if (wk && P.G?.state?.players?.length) { seats(wk.rack); A.sync(0); if (!over) moves(); } else A.sync(0); };
  const flying = k => { const w = Math.min(64, Math.max(40, geo.w*1.12)), z = 60 + k*2, q = S.onTable(drag.x + (k - (held.length - 1)/2)*Math.min(w*.8, 34), drag.y - (drag.touch ? LIFT : 0), z), s = S.project(q.x, q.y, z).k; return { x: q.x, y: q.y, w: w/s, h: w/s*AR, z, layer: 60 + k, lean: .42, rot: 0 }; };
  function hold(ms) { held.forEach((j, k) => S.set('c' + j, { ...flying(k), thick: undefined, face: pic(j), back: BACK, up: 1, glow: spot?.kind === 'set' ? spot.sure ? GOOD : OPEN : null, dim: 0, alpha: 1 }, { ms, lift: 0 })); }
  A.sync = (ms = 260) => {
    if (!ready || mixing || !P.G?.state?.players?.length) return; if (!wk) fresh(); layoutGeo(); base = places(false); const p = spot ? places(true) : base, my = myTurn();
    for (const k in p) {
      if (late.has(+k)) continue; const j = +k, q = p[k], f = fc(j), on = sel.includes(j) || !!live?.up.has(j) && q.set !== undefined, s = q.set !== undefined ? wk.sets[q.set] : null; let glow = null;
      if (s && my) { if (s.tiles.length >= 3 ? !valid(s.tiles) : true) glow = s.tiles.length >= 3 ? (!s.tiles.some(mine) || mine(j) ? WRONG : null) : OPEN; if (spot?.kind === 'set' && spot.i === q.set) glow = spot.sure ? GOOD : OPEN; } if (s && !glow) glow = from.has(j) ? GOOD : gone.has(j) ? OPEN : null; if (s && my && mine(j) && glow !== WRONG && glow !== OPEN) glow = GOOD; if (on) glow = LIGHT; if (alarm && s) glow = alarm.on && alarm.sets.has(q.set) && (!s.tiles.some(mine) || mine(j)) ? WRONG : null; if (news.has(j) && q.rack !== undefined) glow = GOOD;
      const up = on ? 13 : 0, set = { x: q.x, y: q.y - up*Math.cos(q.lean), z: q.z + (q.lean ? up*Math.sin(q.lean) : up), w: q.w, h: q.h, rot: 0, lean: q.lean, layer: q.layer, face: pic(j), back: BACK, up: f !== undefined ? 1 : 0, glow, dim: 0, alpha: 1 };
      S.set('c' + j, set, { ms, lift: S.has('c' + j) && Math.hypot(S.get('c' + j).x - q.x, S.get('c' + j).y - q.y) > 90 ? 40 : 0, from: S.has('c' + j) ? undefined : pile() });
    }
    if (held.length) hold(0);
    // the others: their tiles stand with the backs to us
    const others = [...Array(n).keys()].filter(i => i !== me);
    others.forEach((i, k) => {
      const q = st().players[i], hs = live?.p === i ? q.hole.filter(j => !live.on.has(j)) : q.hole, f = stand(i, hs), room = Math.min((W - (crowd() ? 10 : 0))/(n - 1), wide() ? 600 : 400), sx = n === 2 ? W/2 : W/2 + (k - (n - 2)/2)*room;
      const R = f.h, C = f.c, wp = Math.min(36, (room - (crowd() ? 9 : 22))/C - 1, geo.foeH/R/PITCH), mid = foeY();
      P.put(P.plate(i), sx, geo.oppY); P.plate(i).querySelector('.v').textContent = P.fill(...(q.done ? ['{0}등', st().order.indexOf(i) + 1] : ['{0}개', hs.length]));
      const row = r => { const at = S.onTable(sx, mid + (r - (R - 1)/2)*wp*PITCH + (R > 1 ? 4 : 0)), s = S.project(at.x, at.y).k; return { x: at.x, y: at.y, w: wp/s, gap: (wp + 1)/s, s }; }, L = Array.from({ length: R }, (_, r) => row(r));
      for (let r = 0; r < 6; r++) { const l = L[r], a = 'fb' + i + '-' + r, b = 'fl' + i + '-' + r; if (!l) { S.drop(a); S.drop(b); continue; } const all = { x: l.x, w: C*l.gap + l.w*.5, rot: 0, z: 0, face: RACK, back: RACK, up: 1, alpha: 1, dim: 0, glow: null }; S.set(a, { ...all, y: l.y - l.w*AR*.42*Math.cos(LEAN) - l.w*.24, h: l.w*AR*.80, thick: 3, lean: LEAN, layer: 3 + r*2, kind: 1 }, { ms: 0 }); S.set(b, { ...all, y: l.y + l.w*.16, h: l.w*.34, thick: l.w*.16, lean: 0, layer: 4.5 + r*2, kind: 3 }, { ms: 0 }); }
      hs.forEach(j => { const s = f.at.get(j), r = Math.floor(s/100), c = s % 100, l = L[r], up = f.up.has(j), hit = f.hit.has(j); S.set('c' + j, { x: l.x + (c - (C - 1)/2)*l.gap, y: l.y - (up ? l.w*.36 : 0), w: l.w, h: l.w*AR, rot: 0, lean: LEAN, layer: hit ? 40 : 4 + r*2, face: BACK, back: BACK, up: 1, glow: up || hit ? LIGHT : null, dim: 0, alpha: 1, z: 0 }, { ms: hit ? 520 : ms, lift: hit ? 34 : 0, from: S.has('c' + j) ? undefined : pile() }); });
    });
    // what is left lies in a pile, as high as there are tiles
    const left = G().size - st().top, pl = pile(), high = Math.min(7, Math.ceil(left/13));
    for (let k = 0; k < 7; k++) if (k < high) S.set('pile' + k, { ...pl, x: pl.x + (k*37 % 5 - 2)*.5, z: k*pl.w*THICK, rot: (k*53 % 7 - 3)*.012, up: 1, alpha: 1, dim: 0 }, { ms: 0 }); else S.drop('pile' + k);
    { const q = S.project(pl.x, pl.y, high*pl.w*THICK); P.put(P.label('pileN', 'npl'), q.x, q.y).textContent = left || ''; }
    A.racks(); A.info(); tell();
  };
  A.racks = () => {
    // the rack is one dark body with steps: for each row a leaning back, and a bright ledge the tiles stand on
    const n = geo.list.length, A0 = geo.list[0], Z = geo.list[n - 1], wide1 = L => Math.min((W - 12)/L.k, geo.per*L.step + 22/L.k), all = { x: W/2, rot: 0, face: RACK, back: RACK, up: 1, alpha: 1, dim: 0, glow: null, z: 0 };
    const y0 = A0.y - A0.h*Math.cos(LEAN) - A0.w*.42, y1 = Z.y + Z.w*.42; S.set('body', { ...all, kind: 2, y: (y0 + y1)/2, w: Math.min((W - 2)/Z.k, wide1(Z) + 26/Z.k), h: y1 - y0, thick: 5, lean: 0, layer: 9 }, { ms: 0 });
    for (let r = 0; r < 3; r++) { const L = geo.list[r]; if (!L) { S.drop('back' + r); S.drop('ledge' + r); continue; } const w = wide1(L), t = L.w*THICK;
      S.set('back' + r, { ...all, kind: 1, w: w*.978, y: L.y - L.h*.46*Math.cos(LEAN) - t*1.02, h: L.h*.92, thick: 5, lean: LEAN, layer: 10 + r*4 }, { ms: 0 }); S.set('ledge' + r, { ...all, kind: 3, w, y: L.y + t*.45 + 1, h: 8, thick: L.w*.09, lean: 0, layer: 12 + r*4 }, { ms: 0 }); }
  };
  A.info = () => {
    const my = myTurn(), v = my ? verdict() : null, mid = !wk.sets.length && !v?.laid, txt = !my ? '' : sel.length && !mid ? '놓을 곳 선택' : v.laid ? (v.ok ? '좋아요!' : v.why) : mid ? sel.length ? '놓을 곳 선택' : '패를 끌어다 놓으세요' : '', e = P.label('info', 'info');      // words only where something is missing
    e.textContent = txt; e.hidden = !txt; e.classList.toggle('no', !!v?.laid && !v.ok && !v.soft); e.classList.toggle('mid', mid); e.classList.toggle('yes', !!v?.laid && v.ok); if (mid) P.put(e, W/2, (geo.y0 + geo.y1)/2); else P.put(e, wide() ? W/2 : (108 + W - 126)/2, geo.top - 28);      // in the row of the signs: no tile lies there
  };
  // ---- deal, play, turn ----
  // the start: all tiles lie with their backs up and are mixed by hand, then they go to the racks in a wave, turn over and stand up; what is left becomes the pile
  A.deal = async plan => {
    over = false; drag = null; P.bar(); sel = []; held = []; news = new Set(); from = new Set(); gone = new Set(); touched = false; dealt = true; wk = null; grid = null; lineUp(); fresh(); layoutGeo();
    for (let j = 0; j < 160; j++) if (S.has('c' + j)) S.drop('c' + j);      // also what was drawn and laid in the last hand
    for (let k = 0; k < 7; k++) S.drop('pile' + k); P.label('pileN', 'npl').textContent = '';
    mixing = true; foes = {}; A.racks(); const ids = plan.map(x => 'c' + x[0]), rest = 26, all = ids.concat(Array.from({ length: rest }, (_, k) => 'mix' + k)), N = all.length, tw = wide() ? 70 : 36, mid = S.onTable(W/2, (geo.y0 + geo.y1)/2), rx = Math.min(W*.40, wide() ? 330 : 150), ry = Math.min((geo.y1 - geo.y0)*.42, wide() ? 150 : 170);
    // places in rings, filled in an order that looks thrown; a stir turns the rings against each other
    const spots = all.map((_, k) => { const q = (k*37 % N + .5)/N, a = k*2.39996; return { d: Math.sqrt(q), a, r: k*1.7 % 6.28 - 3.14 }; }), lie = (q, t, z) => { const a = q.a + t*(q.d < .55 ? -1.15 : .95), d = q.d*(1 - .10*(t % 2)); return { x: mid.x + Math.cos(a)*d*rx, y: mid.y + Math.sin(a)*d*ry, z, rot: q.r + t*(q.d < .55 ? -.9 : .7) }; };
    const flat = { w: tw, h: tw*AR, lean: 0, layer: 2, face: BACK, back: BACK, up: 0, glow: null, dim: 0, alpha: 1 };
    all.forEach((id, k) => { const l = lie(spots[k], 0, k % 3*tw*.06); S.set(id, { ...flat, ...l }, { from: { ...flat, ...l, x: mid.x + (l.x - mid.x)*.55, y: mid.y + (l.y - mid.y)*.55 - ry*.25, z: 130, alpha: 0 }, ms: 420, delay: spots[k].d*200, lift: 0 }); });
    P.sound('fan'); await P.wait(560);
    for (let t = 1; t <= 2; t++) { P.sound(t === 1 ? 'fan' : 'slide'); all.forEach((id, k) => S.set(id, lie(spots[k], t, k % 3*tw*.06), { ms: 430, delay: k % 5*12, lift: 0 })); await P.wait(400); }
    const p = places(false), seat = {}, mine0 = plan.filter(x => x[1] === me).map(x => x[0]).sort((a, b) => p[a].rack - p[b].rack), o = [...Array(n).keys()].filter(k => k !== me); let last = 0;
    plan.forEach(([j, who]) => {
      const c = seat[who] = (seat[who] || 0) + 1, i = who === me ? mine0.indexOf(j) : c - 1, wait = 60 + i*44 + (who === me ? 0 : 20); last = Math.max(last, wait);
      if (who === me) { const q = p[j]; S.set('c' + j, { x: q.x, y: q.y, z: q.z, w: q.w, h: q.h, lean: q.lean, layer: q.layer, rot: 0, face: pic(j), back: BACK, up: fc(j) !== undefined ? 1 : 0 }, { ms: 440, delay: wait, lift: 70 }); setTimeout(() => P.sound('slide', q.x), wait*P.scale); }
      else { const k = o.indexOf(who), room = Math.min((W - (crowd() ? 10 : 0))/(n - 1), wide() ? 600 : 400), at = S.onTable(n === 2 ? W/2 : W/2 + (k - (n - 2)/2)*room, foeY()), s = S.project(at.x, at.y).k, w = Math.min(wide() ? 34 : 16, (room - 26)/14)/s; S.set('c' + j, { x: at.x + (c - 7.5)*Math.min(w*1.06, (room - 26)/s/14), y: at.y, z: 0, w, h: w*AR, lean: LEAN, layer: 5, rot: 0, up: 1 }, { ms: 440, delay: wait, lift: 50 }); }
    });
    await P.wait(last*.6); const pl = pile(); for (let k = 0; k < rest; k++) S.drop('mix' + k, { x: pl.x, y: pl.y, z: k % 7*pl.w*THICK, w: pl.w, h: pl.h, rot: 0 }, { ms: 380, delay: k*9, lift: 30 }); P.sound('fan');
    await P.wait(Math.max(last*.4 + 460, 640)); mixing = false; if (!touched) lineUp(); A.sync(300); await P.wait(200);
  };
  // the tiles are lined up once, when they are dealt; after that the order is mine
  let alarm = null, lt = 0, touched = false, dealt = true; A.learn = () => { if (!ready) return; clearTimeout(lt); lt = setTimeout(() => { if (dealt && !touched && !held.length) lineUp(); A.sync(200); }, 40); };
  A.play = async ev => {
    for (const e of ev) {
      if (e.k === 'lay') { if (e.p === me) { fresh(); P.sound('fan'); A.sync(300); await P.wait(320); } else { P.bubble(e.p, '놓았어요', ''); showing = true; try { await show(e.sets); } finally { showing = false; } fresh(); A.sync(260); await P.wait(260); } }
      if (e.k === 'bad') { fresh(); P.say('잘못 낸 묶음이에요', '세 개를 더 받아요', 'bad', 1400); P.sound('thud'); A.sync(260); await P.wait(560); }
      if (e.k === 'draw') { fresh(); P.sound('slide'); if (e.p !== me) P.bubble(e.p, '뽑았어요', ''); else news = new Set([e.j]); A.sync(260); await P.wait(260); }
      if (e.k === 'pass') { P.bubble(e.p, '넘겼어요', ''); }
      if (e.k === 'fold') { P.say(P.fill('{0} 님이 나갔어요', P.name(e.p)), '', 'soft', 1500); }
      if (e.k === 'void') { P.say('카드를 다시 나눠요', P.left ? P.fill('{0} 님이 나갔어요', P.left) : '', 'soft', 2000); await P.wait(900); }
      if (e.k === 'place') { A.sync(200); P.say(P.fill('{0}등', e.place), e.p === me ? '남은 사람끼리 이어서 해요' : P.fill('{0} 님이 다 냈어요', P.name(e.p)), e.p === me ? 'good' : '', 1600); P.sound(e.p === me ? 'win' : 'fan'); await P.wait(900); }
      if (e.k === 'stop' && e.out !== undefined) { P.say(P.fill('{0} 님이 다 냈어요', P.name(e.out)), '', e.out === me ? 'good' : '', 1200); await P.wait(700); }
    }
    A.sync(200);
  };
  A.pace = () => 500 + Math.random()*400;
  A.turn = s => { if (s !== me) sel = []; if (hole().length !== 14 || touched) dealt = false; fresh(); told = ''; if (s === me) { began = performance.now(); setTimeout(() => A.info(), 2600); } moves(); if (news.size) setTimeout(() => { if (news.size) { news = new Set(); A.sync(300); } }, 1500); const lit = from; if (lit.size) setTimeout(() => { if (from === lit) { from = new Set(); A.sync(500); } }, 3200); A.sync(220); look(); };
  // small signs above the rack: two arrows bring the tiles in order, an arrow back takes a step back, the arrow at the right ends the turn (with nothing laid it takes a tile first, as a tap on the pile does)
  const SIGN = { sort: '<path d="M7.500 5v14m-3.500-3.500L7.500 19l3.500-3.500M16.500 19V5M13 8.500 16.500 5 20 8.500"/>', back: '<path d="M8.500 5 4 9.500 8.500 14M4.500 9.500H14a5.500 5.500 0 0 1 0 11h-3"/>', go: '<path d="M4.500 12h15m-6-6 6 6-6 6"/>' };
  const sign = (k, name, run, cls = '') => { const b = P.button('', run, cls); b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${SIGN[k]}</svg>`; b.title = I18n.t(name); b.setAttribute('aria-label', b.title); return b; };
  const take = () => { if (myTurn()) P.act(st().top < G().size ? { k: 'draw' } : { k: 'pass' }); };
  function moves() {
    if (over) return void P.bar(); const kids = [sign('sort', sortBy === 'col' ? '숫자 순' : '색 순', () => { sortBy = sortBy === 'col' ? 'num' : 'col'; try { localStorage.setItem('rummikub-sort', sortBy); } catch { } lineUp(wk.rack); touched = true; sel = []; P.sound('fan'); moves(); A.sync(340); })];
    if (myTurn()) {
      const v = verdict(); if (past.length) kids.push(all(sign('back', '되돌리기', () => { const was = wk.rack; wk = past.pop(); seats(wk.rack, was); sel = []; P.sound('slide'); moves(); A.sync(260); })));
      const go = v.laid ? sign('go', '차례 끝내기', v.ok ? commit : wrong, 'go' + (v.ok ? ' primary' : '')) : sign('go', st().top < G().size ? '하나 뽑고 넘기기' : '넘기기', take, 'go'); kids.push(go);      // also while tiles are chosen: they stay chosen, and the turn goes on
    }
    const b = P.bar(...kids); b.style.top = geo.top - 6 + 'px'; b.style.width = wide() ? barW() + 'px' : ''; A.info();
  }
  // it cannot stay like this: what is wrong blinks red, and nothing is moved
  function wrong() {
    if (alarm) return; const old = new Set(orig.map(x => x.join())), ix = f => new Set(wk.sets.flatMap((s, i) => f(s) ? [i] : [])); let sets = ix(s => !valid(s.tiles)); if (!sets.size) sets = ix(s => !old.has(s.tiles.join())); if (!sets.size) sets = ix(() => true);
    const my = alarm = { sets, on: true }; P.sound('thud'); const e = P.label('info', 'info'); e.classList.add('no', 'hit'); A.sync(90); for (let k = 1; k < 6; k++) setTimeout(() => { if (alarm !== my) return; if (over || !myTurn() || k === 5) { alarm = null; e.classList.remove('hit'); } else my.on = k % 2 === 0; if (!over && wk) A.sync(90); }, k*190);
  }
  A.late = () => { if (!myTurn() || held.length) return false; const v = verdict(); if (!v.ok || !v.laid) return false; commit(); return true; };      // the time is up: what can stand is played
  // held down, the arrow back takes everything back at once; pressed again, it brings the work out again
  function all(b) { let t = 0; b.addEventListener('pointerdown', () => { t = setTimeout(undo, 480); }); for (const k of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(k, () => clearTimeout(t)); b.addEventListener('contextmenu', e => e.preventDefault()); return b; }
  // held down: back to the last state that could be laid (when this one cannot); held down on one that can, back to the start of the turn
  function undo() {
    if (!myTurn() || held.length) return; const cur = copy(), was = [...past, cur], ok = q => { const k = wk; wk = q; try { const v = verdict(); return v.laid && v.ok; } finally { wk = k; } }; sel = [];
    if (!ok(cur)) for (let j = was.length - 2; j >= 0; j--) if (ok(was[j])) { const prev = wk.rack; past = was; wk = { sets: was[j].sets.map(x => ({ tiles: x.tiles.slice() })), rack: was[j].rack.slice() }; seats(wk.rack, prev); P.sound('slide'); P.say('낼 수 있던 때로 돌아왔어요', '', 'soft', 1300); moves(); A.sync(260); return; }
    fresh(); past = was; P.sound('slide'); P.say('패가 돌아왔어요', '', 'soft', 1300); moves(); A.sync(300);
  }
  function commit() { const v = verdict(); if (!v.ok || !v.laid) return; sel = sel.filter(j => wk.rack.includes(j)); const key = x => x.slice().sort((a, b) => a - b).join(), was = new Map(st().table.map(x => [key(x), x])); P.act({ k: 'lay', sets: wk.sets.map(x => (was.get(key(x.tiles)) && sig([neat(was.get(key(x.tiles)))]) === sig([x]) ? was.get(key(x.tiles)) : x.tiles).slice()) }); }
  // ---- the hand ----
  function tileAt(x, y) { let best = null, far = 1e9; for (const k in base) { const f = frame(base[k]), pad = Math.max(3, (38 - f.w)/2); if (x < f.x - pad || y < f.y - 5 || x > f.x + f.w + pad || y > f.y + f.h + 9) continue; const d = Math.hypot(x - f.x - f.w/2, (y - f.y - f.h/2)*.6); if (d < far) { far = d; best = +k; } } return best; }
  const onPile = (x, y) => { const p = pile(), q = S.project(p.x, p.y, 20); return Math.abs(x - q.x) < 28 && Math.abs(y - q.y) < 34; };
  // what lies under the finger: a set and the place in it, free table, or a place in the rack
  function under(x, y, js) {
    if (y > geo.top - 6) { const r = Math.max(0, Math.min(geo.rows - 1, Math.floor((y - geo.top)/geo.rh))), c = Math.round((x - W/2)/(geo.w + GAP()) + (geo.per - 1)/2 - (js.length - 1)/2); return { kind: 'rack', s: r*100 + Math.max(0, Math.min(geo.per - 1, c)) }; }
    if (y < geo.y0 - 50) return null; const box = {}; for (const k in base) { const q = base[k]; if (q.set === undefined) continue; const f = frame(q); if (x > f.x - 16 && x < f.x + f.w + 16 && y > f.y - 9 && y < f.y + f.h + 11) { const d = Math.abs(x - f.x - f.w/2); if (!(box.d <= d)) Object.assign(box, { d, i: q.set, j: +k, right: x > f.x + f.w/2 }); } }
    if (box.i === undefined) return { kind: 'free' }; const tiles = wk.sets[box.i].tiles, sure = valid(tidy([...tiles, ...js])) || js.length === 1 && valid(tiles) && !!(fitOne(tiles, js[0]) || swap(tiles, js[0])) || !!twos(box.i, js); return { kind: 'set', i: box.i, at: tiles.indexOf(box.j) + (box.right ? 1 : 0), n: js.length, sure };
  }
  // only some of the chosen tiles make a set there: the largest such part goes, the rest stays chosen
  function part(to, js) {
    if (!to || js.length < 2 || js.length > 12) return null; const base = to.kind === 'set' ? wk.sets[to.i]?.tiles : to.kind === 'free' ? [] : null; if (!base || valid(tidy([...base, ...js]))) return null;
    let best = null; for (let m = 1; m < 1 << js.length; m++) { const S = js.filter((_, k) => m >> k & 1); if (S.length <= (best?.length || 0) || base.length + S.length < 3 || !valid(tidy([...base, ...S]))) continue; best = S; }
    return best;
  }
  // the chosen or dragged tiles go there; was: how it lay before
  function put(to, js = sel, was = copy()) {
    const back = () => { wk = was; };
    if (!to) back(); else if (to.kind === 'rack') { if (js.some(j => !mine(j))) { back(); P.say('바닥의 패는 가져올 수 없어요', '', 'soft', 1300); } else { js = js.slice(); pull(js); at = aside(js, to.s); touched = true; wk.rack.push(...js); if (sig(wk.sets) !== sig(was.sets)) step(was); P.sound('slide'); } }
    else { let i = to.i; if (to.kind === 'set') { const anchor = was.sets === wk.sets ? null : wk.sets[i]?.tiles[0]; pull(js); if (anchor !== undefined && anchor !== null) { const k = wk.sets.findIndex(s => s.tiles.includes(anchor)); if (k >= 0) i = k; } } else pull(js); if (to.kind === 'free' || !wk.sets[i]) free(to, js); else join(i, js, to.at); wk.sets = wk.sets.map(q => ({ tiles: neat(tidy(q.tiles)) })); if (sig(wk.sets) !== sig(was.sets)) step(was); P.sound('slap'); }
    sel = []; held = []; spot = null; moves(); A.sync(200);
  }
  A.down = (x, y, e) => { if (over || !wk) return; back0(); drag = { id: e?.pointerId, j: tileAt(x, y), x, y, x0: x, y0: y, touch: e?.pointerType !== 'mouse', on: false }; const d = drag; if (d.j !== null && (wk.rack.includes(d.j) || myTurn())) d.t = setTimeout(() => {
      if (drag !== d || d.on || !wk) return; const set = wk.rack.includes(d.j) ? along(d.j) : myTurn() && wk.sets.find(q => q.tiles.includes(d.j))?.tiles; if (!set) return; d.long = true; sel = [...new Set([...sel, ...set])]; news = new Set(); try { navigator.vibrate?.(18); } catch { } P.sound('slap'); moves(); A.sync(130);
    }, 360); };
  const almost = l => { const t = l.filter(j => !isJ(j)), v = t.map(num); if (t.some(j => fc(j) === undefined) || !t.length) return false; if (new Set(v).size === 1) return l.length < 4 && new Set(t.map(col)).size === t.length; return new Set(v).size === t.length && t.every(j => col(j) === col(t[0])) && Math.max(...v) - Math.min(...v) <= l.length; };
  // held down, a tile of the table takes along its set, one of the rack what stands right beside it, as far as it makes a set
  function along(j) {
    const s = at.get(j), by = new Map(wk.rack.map(q => [at.get(q), q])); let a = s, b = s; while (a % 100 > 0 && by.has(a - 1)) a--; while (by.has(b + 1)) b++; const row = []; for (let k = a; k <= b; k++) row.push(by.get(k)); const i = row.indexOf(j);
    for (let len = row.length; len > 2; len--) for (let k = Math.max(0, i - len + 1); k <= i && k + len <= row.length; k++) { const l = row.slice(k, k + len); if (valid(tidy(l))) return l; }
    // no whole set: what only waits for one tile more, to be put round or into something on the table
    for (let len = row.length; len > 1; len--) for (let k = Math.max(0, i - len + 1); k <= i && k + len <= row.length; k++) { const l = row.slice(k, k + len); if (almost(l)) return l; } return [j];
  }
  A.hover = (x, y, mouse) => {
    if (!drag) { if (mouse && ready) document.body.style.cursor = !over && tileAt(x, y) !== null ? 'grab' : ''; return; } drag.x = x; drag.y = y; if (drag.j === null) return;
    if (!drag.on) { if (Math.hypot(x - drag.x0, y - drag.y0) < (drag.touch ? 16 : 7)) return; clearTimeout(drag.t); const inRack = wk.rack.includes(drag.j); if (!myTurn() && !inRack) { drag.j = null; return; } const js = sel.includes(drag.j) ? sel.slice() : [drag.j]; drag.on = true; drag.was = copy(); sel = []; pull(js); held = myTurn() ? js : js.filter(j => mine(j)); P.sound('slide'); document.body.style.cursor = 'grabbing'; news = new Set(); A.sync(140); hold(90); }
    let to = under(x, y - (drag.touch ? LIFT : 0), held); if (!myTurn() && to?.kind !== 'rack') to = null; const key = JSON.stringify(to); if (key !== drag.key) { drag.key = key; spot = to; A.sync(150); } else hold(0);
  };
  A.tap = (x, y) => {
    const d = drag; drag = null; clearTimeout(d?.t); document.body.style.cursor = ''; if (!d || over) return; if (d.on) { if (!held.length) return; const js = held, to = aim(spot, x, y - (d.touch ? LIFT : 0)); held = []; return drop(to, js, d.was); }
    if (d.long) return; const j = d.j, table = j !== null && !wk.rack.includes(j), my = myTurn(); if (!my && table) return;
    if (my && j === null && (!sel.length || sel.every(q => wk.rack.includes(q))) && onPile(x, y)) return verdict().laid ? P.say('만들던 패가 있어요', '되돌리기를 길게 누르면 모두 돌아와요', 'soft', 1700) : take();      // a stray touch must not throw the work away
    if (sel.length && !(j !== null && sel.includes(j)) && (j === null || table)) { const to = under(x, y, sel); if (!my && to?.kind !== 'rack') sel = []; else if (to && !(to.kind === 'set' && wk.sets[to.i].tiles.some(q => sel.includes(q)))) { const t = aim(to, x, y), p = part(t, sel); if (p) { const rest = sel.filter(q => !p.includes(q)); put(t, p); sel = rest; moves(); A.sync(200); return; } return put(t); } }
    if (j !== null) { sel = sel.includes(j) ? sel.filter(q => q !== j) : [...sel, j]; news = new Set(); P.sound('slide'); } moves(); A.sync(130);
  };
  // the dragged tiles are out of the working copy already
  function drop(to, js, was) {
    if (to?.kind === 'rack' && js.every(mine)) { at = aside(js, to.s); touched = true; wk.rack.push(...js); if (sig(wk.sets) !== sig(was.sets)) step(was); P.sound('slide'); }
    else if (!to || to.kind === 'rack') { wk = was; if (to) P.say('바닥의 패는 가져올 수 없어요', '', 'soft', 1300); }
    else { if (to.kind === 'free' || !wk.sets[to.i]) free(to, js); else join(to.i, js, to.at); wk.sets = wk.sets.map(q => ({ tiles: neat(tidy(q.tiles)) })); if (sig(wk.sets) !== sig(was.sets)) step(was); P.sound('slap'); }
    spot = null; moves(); A.sync(180);
  }
  // let go over a button, or taken away by the system: back to where it was
  const back0 = () => { clearTimeout(drag?.t); if (drag?.on && held.length) { const w = drag.was; drag = null; held = []; spot = null; wk = w; moves(); A.sync(200); } else drag = null; }, lost = e => { const d = drag; if (d && (d.id === undefined || d.id === e.pointerId)) setTimeout(() => { if (drag === d) back0(); }, 0); }; addEventListener('pointercancel', lost); addEventListener('pointerup', lost);
  A.frame = j => base[j] && frame(base[j]); A.key = () => {};
  A.end = () => { document.body.style.cursor = ''; removeEventListener('pointercancel', lost); removeEventListener('pointerup', lost); };
  A.over = done => {
    over = true; held = []; sel = []; spot = null; drag = null; fresh(); P.bar(); A.sync(420);
    const s = st(), r = s.result, card = []; if (r.void) return { res: '', card: null };
    const all = s.players.map(p => p.score), top = Math.max(...all), rank = P.seats.map((_, i) => i).sort((a, b) => done ? all[b] - all[a] : r.points?.[b] - r.points?.[a]);
    const res = done ? all[me] < top ? 'loss' : all.filter(x => x === top).length > 1 ? 'draw' : 'win' : r.w === me ? 'win' : r.w < 0 ? 'draw' : 'loss';
    card.push(P.el('h2', '', res === 'win' ? '이겼어요' : res === 'draw' ? '비겼어요' : r.places?.[me] && st().hand === 1 ? P.fill('{0}등', r.places[me]) : P.fill('{0} 승리', P.name(done ? rank[0] : r.w))));
    const out = s.players.findIndex(p => p.folded); if (out >= 0 && s.players.filter(p => !p.folded).length < 2) card.push(P.el('p', '', P.fill('{0} 님이 나갔어요', P.name(out)))); else if (r.points) { const ul = P.el('ul', 'cp-rank'); for (const i of rank) { if (s.players[i].folded) continue; const li = P.el('li', i === me ? 'me' : ''), nm = P.el('span', '', P.name(i)), v = P.el('span', r.points[i] > 0 ? 'plus' : '', (r.points[i] > 0 ? '+' : '') + r.points[i]); nm.dataset.noI18n = ''; li.append(nm, P.el('small', '', s.players[i].done || r.places && !s.players[i].hole.length ? P.fill('{0}등', r.places[i]) : P.fill('{0}개 남음', s.players[i].hole.length))); if (all[i] !== r.points[i]) v.append(P.el('em', '', P.fill('합계 {0}', all[i]))); li.append(v); ul.append(li); } card.push(ul); }
    if (r.w >= 0) { S.lamp(W/2, H/2, [1, .85, .5], .6); P.sound(r.w === me ? 'win' : 'lose'); }
    return { res, card, final: null };
  };
  return A;
};
// the lobby: finished sets lie on a bright table
window.RummikubLobby = P => {
  const S = CardsScene, cx = P.W/2, cy = P.H/2, w = 62, h = w*AR, at = (id, n, x, y, rot = 0, z = 0) => S.set(id, { x: cx + x, y: cy + y, w, h, rot, z, face: n, back: 106, up: 1, alpha: 1 }, { ms: 0 });
  S.table({ x: cx - 3000, y: cy - 3000, w: 6000, h: 6000, r: 60 }); S.lamp(cx, cy, [1, .95, .7], .4); S.tone([1, .95, .7]);
  [10, 23, 36].forEach((n, i) => at('a' + i, n, -104 + i*(w + 2), -112)); [17, 18, 19, 20].forEach((n, i) => at('b' + i, n, -132 + i*(w + 2), -8)); at('p0', 106, 150, -84, .10); at('j', 104, 154, -88, .30, w*.22); at('k', 45, 152, 96, -.24);
};
})();
