// Shared play records for every game page and the home page (kept in localStorage).
//   Cloud     : finished games go to the shared server (everyone's win rates), records shared by link (#s=<id>).
//               Stored with the sender's IP (read on the server, never returned). Offline or server down: ignored.
//   Records   : save / list / find / remove / recent. Key 'bg-records-v1' = { [game]: Record[] }, newest first, max 50 per game.
//   Sync      : the same records on all devices of one player, joined by a code (all of them go to the server).
//   MoveList  : renders a move list (two-colour games: one row per turn) with tap-to-review.
//   RecordList: renders the 기록 rows (date, mode, result, move count, 다시 보기 / 삭제).
(function () {
  'use strict';
  (window.I18N_NEED ||= []).push('records');      // its texts (i18n.js)
  const KEY = 'bg-records-v1', MAX = 50, older = {};
  // 어려움 stands between 보통 and 강함 where a game has both; the pages still in the old look call their strongest level 어려움
  const LEVEL = { auto: '자동', easy: '쉬움', normal: '보통', skilled: '어려움', get hard() { return !window.Stage && /^[a-z0-9]+(\/|\.html)/.test(location.pathname.slice(BASE.pathname.length)) ? '어려움' : '강함'; } };
  // Reversi's levels moved up one name on 29 December 2026: a game of before is shown under the level that plays like that now
  const MOVED = Date.parse('2026-12-29T15:39:00+09:00'), UP = { easy: 'normal', normal: 'skilled' };
  const levelOf = r => r.game === 'reversi' && r.mode === 'ai' && UP[r.level] && Date.parse(r.date) < MOVED ? UP[r.level] : r.level;
  const levelName = r => r.game === 'chess' && r.level === 'hard' ? '어려움' : LEVEL[levelOf(r)];
  const MODE = { ai: 'AI 대전', local: '둘이서', online: '온라인' };
  const SKEY = 'bg-stats-v1';
  const readStats = () => { const v = JSON.parse(localStorage.getItem(SKEY) || '{}'); return v && typeof v === 'object' ? v : {}; };
  // two games an AI played on the player's side (Reversi, 10 and 23 December 2026): kept as AI against AI, out of the totals, and the rating is worked out anew without them
  try {
    const db = JSON.parse(localStorage.getItem(KEY) || '{}'), l = (db.reversi || []).filter(r => (r.id === 'r_mxgb39wfarol' || r.id === 'r_my002vajil5b') && !r.watch);
    if (l.length) {
      const s = readStats(), t = s.reversi?.hard, e = JSON.parse(localStorage.getItem('qqq-elo-reversi') || 'null'); for (const r of l) { r.watch = true; if (t?.w > 0) t.w--; }
      localStorage.setItem(KEY, JSON.stringify(db)); if (t) localStorage.setItem(SKEY, JSON.stringify(s)); if (e) localStorage.setItem('qqq-elo-reversi', JSON.stringify({ ...e, v: 1 }));
    }
  } catch { }
  const tally = (acc, r) => {
    // games played on from a record, against another engine or watched AI-vs-AI are not the player's results
    if (!r || r.mode !== 'ai' || !LEVEL[r.level] || r.custom || r.engine || r.watch || r.shared) return acc;
    const k = r.result === 'win' ? 'w' : r.result === 'loss' ? 'l' : 'd';
    const v = levelOf(r), t = acc[v] || (acc[v] = { w: 0, l: 0, d: 0 });
    t[k]++;
    return acc;
  };

  // ---- shared server (Supabase, supabase/schema.sql): only the publishable key here; the tables are closed and
  // the rpc functions never return the IP the server stores with each result / shared record ----
  const HOST = 'tdbdfnkenqjdenjcvjrw.supabase.co', SB = `https://${HOST}/rest/v1/rpc/`, SBKEY = 'sb_publishable_wr__WzeFMkA9bduKSbVSlw_TF4-72S-';
  const TEST = navigator.webdriver || /Headless/.test(navigator.userAgent);   // a browser driven by a test: not a player, not a visitor
  const BASE = new URL('./', document.currentScript?.src || location.href);   // site root (records.js sits there)
  const rpc = (fn, body, keepalive) => fetch(SB + fn, {
    method: 'POST', keepalive: !!keepalive, headers: { apikey: SBKEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
  }).then(res => res.ok ? (res.status === 204 ? null : res.json()) : Promise.reject(new Error('cloud ' + res.status)));
  // the AI model a game counts for: played from start to end by a person alone, without undo or hint, at a set level.
  // null: AI vs AI, played on from a record, helped, a shared record, or a record from before the model was kept
  const modelOf = r => { const m = r.engine || r.model, M = Records.models; return r.mode === 'ai' && m && !r.custom && !r.watch && !r.helped && !r.shared && LEVEL[r.level] && (!M || M.list.includes(m)) ? m : null; };
  const tenth = x => x == null ? null : Math.round(x/100);
  const KEPT = () => window.__chatTest || !TEST && !/^(localhost|[\d.]+|\[.*\]|.*\.(local|test))$/.test(location.hostname); let saying = Promise.resolve();      // not from a copy of the site on this computer
  let statsP = null, sent = Promise.resolve();   // sent: the last result on its way, so the totals read after it include it
  const Cloud = {
    // a finished game -> everyone's win rates (shared records opened here are someone else's game)
    report(r) {
      if (!r || !r.game || !r.result || r.shared || TEST) return;
      // p_engine: the model a person played to the end by themselves (modelOf); empty for every other game
      sent = rpc('submit_result', {
        p_game: r.game, p_mode: r.mode, p_level: r.mode === 'ai' ? r.level || null : null, p_result: r.result,
        p_engine: modelOf(r), p_rated: !(r.custom || r.engine || r.watch),
      }, true).catch(() => {}).then(() => { statsP = null; try { sessionStorage.removeItem('qqq-cloud-stats'); } catch {} });
    },
    // upload a record -> link that opens its replay on any device
    share(r) {
      return rpc('share_record', { p_game: r.game, p_record: r }).then(id => BASE.href + r.game + '/#s=' + id);
    },
    // the lobby chat is kept on the server (supabase/chat.sql). A line goes there after it went out over the broker, one after the other: a change must
    // not overtake its line. Lines: what is new since a number, or the lines before a time
    // the answer is true for a line of the site's owner: the server knows them by the key of their device, and only what it says so counts
    say(line) { if (!KEPT()) return Promise.resolve(false); const go = (n) => rpc('chat_say', { p_line: line, p_key: Sync.read().k || null }, true).catch(e => { if (!/cloud 4/.test(e.message) && n < 5) return new Promise(ok => setTimeout(ok, 3000*(n + 1))).then(() => go(n + 1)); }); return saying = saying.then(() => go(0)); },
    // may I go by this name, and is it mine now (supabase/names.sql)? null: the server did not say. here: only when this device is known there already
    name(n, here) {
      if (!KEPT()) return Promise.resolve(null); let s = Sync.read(); if (!s.k && !s.off && !here) s = Sync.begin(); if (here && (!s.k || s.fresh)) return Promise.resolve(null);
      return Promise.race([(s.k && s.fresh && Sync.on() ? Sync.run() : Promise.resolve()).then(() => rpc('name_take', { p_key: Sync.read().k || null, p_name: n })).catch(() => null), new Promise(ok => setTimeout(ok, 5000, null))]);
    },
    lines(after, before) {
      if (!KEPT()) return Promise.reject(new Error('not here')); const at = { p_after: after || 0, p_before: before || null }, s = Sync.read();
      return s.k && !s.fresh ? rpc('chat_look', { p_key: s.k, ...at }).catch(e => { if (/cloud 404/.test(e.message)) return rpc('chat_read', at); throw e; }) : rpc('chat_read', at);
    },
    // everyone's results vs the AI: { [game]: { easy: { w, l, d }, ... } } (player's side), cached 5 min per tab
    stats() {
      if (statsP) return statsP;
      try { const c = JSON.parse(sessionStorage.getItem('qqq-cloud-stats') || 'null'); if (c && Date.now() - c.t < 3e5) return (statsP = Promise.resolve(c.v)); } catch {}
      return (statsP = rpc('global_stats').then(rows => {
        const v = {};
        for (const x of rows || []) (v[x.game] || (v[x.game] = {}))[x.level] = { w: +x.w, l: +x.l, d: +x.d };
        try { sessionStorage.setItem('qqq-cloud-stats', JSON.stringify({ t: Date.now(), v })); } catch {}
        return v;
      }).catch(() => { statsP = null; return null; }));
    },
    // everyone's results per AI model of one game: [{ model, level, w, l, d }] (the person's side), or null
    // (supabase/model-stats.sql not run yet, or offline)
    models(game) { return sent.then(() => rpc('model_stats', { p_game: game })).then(rows => (rows || []).map(x => ({ model: x.model, level: x.level, w: +x.w, l: +x.l, d: +x.d }))).catch(() => null); },
    // one page load -> visit counters (vid: random id kept in this browser, tells visitors apart). Only people on the
    // site itself: not a browser driven by a test, nor a copy of the site on this computer or network
    visit() {
      if (TEST || /^(localhost|[\d.]+|\[.*\]|.*\.(local|test))$/.test(location.hostname)) return Promise.resolve();
      let vid;
      try {
        vid = localStorage.getItem('qqq-vid');
        if (!/^[A-Za-z0-9]{8,32}$/.test(vid || '')) { vid = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[b % 62]).join(''); localStorage.setItem('qqq-vid', vid); }
      } catch { return Promise.resolve(); }
      const page = location.pathname.slice(BASE.pathname.length).replace(/\.html$|\/$/g, '').toLowerCase() || 'home';
      return rpc('log_visit', { p_vid: vid, p_page: /^[a-z0-9-]{1,32}$/.test(page) ? page : 'other' }, true).catch(() => {});
    },
    // { today_visitors, total_visitors, today_visits, total_visits, today_plays, total_plays, total_shared, ... } or null
    site() { return rpc('site_stats').catch(() => null); },
    // #s=<id>: fetch the shared record, keep it with this device's records and open it as #replay=<id>
    open() {
      const m = /^#s=([A-Za-z0-9]{4,16})$/.exec(location.hash);
      if (!m) return;
      const fail = () => {
        history.replaceState(null, '', location.pathname + location.search);
        const t = '공유된 기록을 열 수 없어요', b = '링크가 잘못됐거나 인터넷에 연결되지 않았어요.';
        if (window.Fx?.ask) window.Fx.ask({ title: t, body: b, cancel: '닫기', ok: '확인' }); else alert(t);
      };
      rpc('get_shared_record', { p_id: m[1] }).then(x => {
        // anybody can put a record on the server: only one for the game of this page is taken, and nothing in it that could be read as markup
        const r = plain(x && x.record), game = x && x.game, here = (location.pathname.match(/([a-z0-9]+)(?:\.html|\/)?$/) || [])[1];
        if (!r || typeof r.id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(r.id) || r.moves != null && !Array.isArray(r.moves) || game !== here) return fail();
        if (!Records.find(game, r.id)) {
          const db = Records.all();
          db[game] = [Object.assign({}, r, { game, shared: true }), ...Records.list(game)].slice(0, MAX);
          localStorage.setItem(KEY, JSON.stringify(db));
        }
        // the record's own game page reads #replay=<id> at load
        location.replace(BASE.href + game + '/#replay=' + r.id);
        if (location.pathname.replace(/\/$/, '').endsWith('/' + game)) location.reload();
      }).catch(fail);
    },
  };

  // a record from somebody else: plain data only
  const plain = (v, deep = 0) => typeof v === 'string' ? v.replace(/[<>&"'`]/g, '').slice(0, 2000) : !v || typeof v !== 'object' ? v : deep > 8 ? null : Array.isArray(v) ? v.slice(0, 5000).map(x => plain(x, deep + 1))
    : Object.fromEntries(Object.entries(v).filter(([k]) => !/[<>&"'`]|^__proto__$/.test(k)).map(([k, x]) => [k, plain(x, deep + 1)]));
  // the moves taken back that a record tells of: [{ n: after how many moves, t: [what the list said of each] }], whoever wrote it
  const undosOf = r => (Array.isArray(r?.undos) ? r.undos : []).filter(u => u && Number.isInteger(u.n) && u.n >= 0 && Array.isArray(u.t));
  // how a game ended (the reasons game pages save; others are left out)
  const REASON = { goal: '도착', mate: '체크메이트', resign: '기권', timeout: '시간 초과', nomoves: '둘 곳 없음', 'no-moves': '둘 곳 없음', stuck: '둘 곳 없음', trapped: '둘 곳 없음', block: '둘 곳 없음', repeat: '반복', repetition: '반복', rep: '반복', noprogress: '진행 없음',
    connect: '연결', allsunk: '모두 격침', bikjang: '빅장', score: '점수', rounds: '라운드 종료', foul: '규칙 위반', stale: '스테일메이트', fifty: '50수 규칙', material: '기물 부족', chase: '연속 장군', limit: '수 제한', 'move-limit': '수 제한', cap: '수 제한',
    pass: '둘 다 둘 곳 없음', captures: '다섯 쌍 잡음', wipeout: '전멸', enclosed: '포위' };
  // how a game of the older pages usually ends: not worth a word in its list
  const USUAL = { clobber: 'no-moves', domineering: 'no-moves', shards: 'pass', baghchal: 'captures', yacht: 'rounds', seabattle: 'allsunk' };
  // the board was not played to its end: somebody gave up, ran out of time, went away or broke the rules
  const quit = reason => /^(resign|timeout|forfeit|foul)$/.test(reason);
  // the words for an ending worth telling: any but the usual one of that game
  const endOf = (r, usual) => !r?.reason || r.reason === usual ? '' : r.reason === 'forfeit' ? (r.result === 'win' ? '상대가 나감' : '자리 비움') : Object.hasOwn(REASON, r.reason) ? REASON[r.reason] : '';
  // the last line of the move list: [what happened, who did it]
  const quitLine = r => !r || !quit(r.reason) ? null : [endOf(r), r.reason === 'forfeit' ? '' : r.result === 'loss' ? '나' : r.result === 'win' ? r.mode === 'ai' ? 'AI' : '상대' : ''];
  // The rating of a game (stage.js, G.elo) goes along in its records: the newest one holds. When two devices that both played alone are joined, that would throw
  // away the longer row of games for a shorter one, so then it is worked out again from the games of both (v: 1, as stage.js does with an old rating)
  function parted(g, r) {
    try {
      const k = 'qqq-elo-' + g, e = JSON.parse(localStorage.getItem(k) || 'null'); if (e?.v !== 2 || r.elo?.v !== 2) return;
      const more = r.elo.n - e.n; if (String(r.date) > String(e.at || '') ? more <= -3 : more >= 3) localStorage.setItem(k, JSON.stringify({ ...e, v: 1 }));
    } catch {}
  }
  const Records = {
    server: { host: HOST, key: SBKEY },      // for ai-remote.js: the address stands here only
    KEY, MAX, LEVEL, levelOf, MODE, modelOf, undosOf, quit, endOf, quitLine,
    // what the card of a saved game tells besides: a special ending, moves taken back
    manyOnly: r => manyOnly(r),
    tags(r, usual) {
      const l = [endOf(r, usual), undosOf(r).length ? `무르기 ${undosOf(r).length}번` : '', r.twin ? 'AI와 같은 판 · 통계 제외' : '', ...(r.hr || [])].filter(Boolean); if (!l.length) return '';
      const e = el('span', 'rb-tags'); for (const t of l) e.append(el('i', null, t)); return e;
    },
    // 무르기 in the game on the page, oldest first: save() puts them into the record. A page empties it when a game begins
    undos: [],
    // the saved game that is on the page now: the one of the address, or the one just finished (until the list of moves gets shorter: a new game)
    last: null,
    here() { const at = /^#replay=([A-Za-z0-9_-]+)$/.exec(location.hash), g = (location.pathname.match(/([a-z0-9]+)(?:\.html|\/)?$/) || [])[1]; if (at) return this.find(g, at[1]); if (this.last && MoveList.texts.length < this.last.moveCount) this.last = null; return this.last; },
    // a game against an AI of this site that is going on in this browser, kept for twin(): { you, first, moves, times (tenths of a second), t0 }
    going(game, g) {
      if (g.moves.length < 10) return; try { localStorage.setItem('qqq-going', JSON.stringify({ game, at: Date.now(), rec: { mode: 'ai', ...(g.ais && { mode: g.mode || 'ai', ais: g.ais }), you: g.you, ...(g.first == null ? null : { first: g.first }), moves: g.moves, times: g.times.map(tenth), date: new Date().toISOString(), durationSec: Math.round((Date.now() - g.t0)/1000) } })); } catch {}
    },
    // did the other side of an online game take its moves from an AI here? The same moves in the same order at the same time as a game against an AI, asked of the server
    // (supabase/same-game.sql) after the end, and again later: that other game may end a little after this one. done(n): n moves are the same.
    // g: { lines: [moves, the same on a turned board], you, first: I began, foe: [this move is the other's], times (ms), t0 }
    twin(game, g, done) {
      if ((g.foe || g.by).length < 10 || Records.noTwin || !(window.__sameTest || KEPT())) return; let own = null;
      try { const o = JSON.parse(localStorage.getItem('qqq-going') || 'null'), m = o?.rec?.moves; if (o && o.game === game && o.at > g.t0 && Array.isArray(m) && g.lines.some(l => l.slice(0, 10).every((x, i) => JSON.stringify(x) === JSON.stringify(m[i])))) own = o.rec; } catch {}
      const ask = { p_game: game, p_lines: g.lines, p_you: g.you, p_first: g.first, p_foe: g.foe, p_times: g.times.map(tenth), p_start: g.t0/1000 };
      // seats: more than two may play, or one board may have people and computers side by side: each of these seats is asked for by itself (supabase/same-game-many.sql)
      if (g.seats) { for (const s of g.seats) { const foe = g.by.map(x => x === s), go = k => setTimeout(() => rpc('same_game_many', { p_game: game, p_moves: g.lines[0], p_seat: s, p_foe: foe, p_times: ask.p_times, p_start: ask.p_start, p_own: k ? null : own }).then(n => n > 0 ? (this.mark(game, g.lines, n), done(n, s)) : k < 2 && go(k + 1)).catch(e => { if (/cloud 404/.test(e.message)) Records.noTwin = true; }), [2500, 20000, 90000][k]); if (foe.some(Boolean)) go(0); } return; }
      const go = k => setTimeout(() => rpc('same_game', { ...ask, p_own: k ? null : own }).then(n => n > 0 ? (this.mark(game, g.lines, n), done(n)) : k < 2 && go(k + 1)).catch(e => { if (/cloud 404/.test(e.message)) Records.noTwin = true; }), [2500, 20000, 90000][k]); go(0);
    },
    // a game found to be copied from an AI counts in nobody's statistics here (summary): the mark stays with the record on this device
    mark(game, lines, twin) { try { const is = lines.map(l => JSON.stringify(l)), db = this.all(), r = (db[game] || []).find(x => x.mode === 'online' && is.includes(JSON.stringify(x.moves))); if (r) { r.twin = twin; localStorage.setItem(KEY, JSON.stringify(db)); } } catch {} },
    // the game goes back to its first n moves: called while the list still shows the moves that go
    cut(n) {
      const t = MoveList.texts.slice(n).map(x => String(x).slice(0, 60)); if (!t.length) return;
      // what was taken back later in the line than this happened before the move that comes here now
      this.undos = [...this.undos.map(u => u.n > n ? { ...u, n } : u), { n, t }].slice(-200);
    },
    all() {
      try { const v = JSON.parse(localStorage.getItem(KEY) || '{}'); return v && typeof v === 'object' ? v : {}; }
      catch { return {}; }
    },
    list(game) { const a = this.all()[game]; return Array.isArray(a) ? a : []; },
    find(game, id) { return this.past(game).find(r => r.id === id) || null; },
    // The device keeps the newest MAX games, the server all of them: older ones are fetched on a press and stay until the page is left (supabase/records-older.sql)
    past(game) { const l = this.list(game), o = older[game]?.list || []; return o.length ? [...l, ...o.filter(r => !l.some(x => x.id === r.id))] : l; },
    async fetchOlder(game) {
      const o = older[game] ||= { list: [], end: false }, k = Sync.read().k, last = this.past(game).at(-1); if (!k || !last) return;
      const a = await rpc('records_older', { p_key: k, p_game: game, p_before: last.date, p_id: last.id }), l = (Array.isArray(a?.items) ? a.items : []).map(plain).filter(r => r && r.id && (r.moves == null || Array.isArray(r.moves)));
      for (const r of l) { parted(game, r); o.list.push(Object.assign({}, r, { game })); } o.end = !a?.more;
    },
    // the button under the list, or null when there is nothing older
    more(game, then) {
      const s = Sync.read(); if (!Sync.on() || !s.k || s.off || older[game]?.end || this.list(game).length < MAX - 10) return null;
      const b = el('button', 'btn rb-older', '이전 기록 더 보기'); b.type = 'button';
      b.onclick = () => { b.disabled = true; b.textContent = '불러오는 중…'; this.fetchOlder(game).then(then, () => { b.disabled = false; b.textContent = '불러오지 못했어요 · 다시'; }); }; return b;
    },
    // rec: { game, mode, level, you, result, reason, moveCount, moves, durationSec }; id and date are added here
    save(rec) {
      try {
        const db = this.all();
        const r = Object.assign({
          id: 'r_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
          date: new Date().toISOString(),
        }, this.undos.length ? { undos: this.undos } : null, rec);
        this.stats(r.game);   // seed the totals from older records before this one is added
        db[r.game] = [r, ...this.list(r.game)].slice(0, MAX);
        localStorage.setItem(KEY, JSON.stringify(db));
        try { const s = readStats(); s[r.game] = tally(s[r.game] || {}, r); localStorage.setItem(SKEY, JSON.stringify(s)); } catch {}
        if (!r.house) Cloud.report(r); this.last = r; Sync.put(r.game, r.id);
        return r;
      } catch { return null; }   // quota or private mode: fail quietly, the game keeps working
    },
    // the rating that fits games already played best: [[the opponent's Elo, 1 | .5 | 0]], held a little to the 1000 everyone starts with (few games say little)
    estimate(games) {
      let best = 1000, top = -1e9; for (let r = 100; r <= 3000; r += 5) { let l = -((r - 1000) ** 2)/(2*350 ** 2); for (const [f, s] of games) { const p = 1/(1 + 10 ** ((f - r)/400)); l += s*Math.log(p) + (1 - s)*Math.log(1 - p); } if (l > top) { top = l; best = r; } } return best;
    },
    // how far one game moves a rating after n others: much while little is known, 20 once it is settled (as Glicko does). Within about 150 points after ten games
    // and 80 after thirty, against opponents 120 above
    step: n => Math.max(20, Math.min(200, Math.LN10/400/(1/350 ** 2 + 7.5e-6*(n + 1)))), SETTLED: 10,
    // what a win against the AI is worth telling: how many in a row by now, whether that is more than ever, and whether it is the first one at this level
    prize(r) {
      if (!r || r.mode !== 'ai' || r.result !== 'win' || r.watch || r.house) return null;
      const all = this.list(r.game).filter(x => x.mode === 'ai' && !x.watch), k = all.findIndex(x => x.id === r.id); if (k < 0) return null;
      const run = summary(all.slice(k)).cur, first = r.level !== 'auto' && !all.slice(k + 1).some(x => x.result === 'win' && levelOf(x) === levelOf(r) && x.engine === r.engine) && (!!r.engine || (this.stats(r.game)?.[r.level]?.w ?? 1) <= 1);
      return run > 1 || first ? { run, first, best: run > 1 && run > summary(all.slice(k + 1)).best } : null;
    },
    remove(game, id) {
      try {
        const db = this.all(); if (older[game]) older[game].list = older[game].list.filter(r => r.id !== id);
        this.stats(game); db[game] = this.list(game).filter(r => r.id !== id);
        localStorage.setItem(KEY, JSON.stringify(db)); Sync.put(game, id, true);
        return true;
      } catch { return false; }
    },
    // results vs the AI per level, kept apart from the 50-record list so deleting a record does not change them:
    // { easy: { w, l, d }, normal: ..., hard: ... } (w/l = the player's wins/losses)
    stats(game) {
      const o = Sync.read().others?.[game], a = Sync.own(game); return o ? plus(a, o) : a;      // with those of the player's other devices
    },
    // newest records across all games (home page)
    recent(limit) {
      const db = this.all(), out = [];
      for (const g of Object.keys(db)) if (Array.isArray(db[g])) for (const r of db[g]) if (r && r.game) out.push(r);
      return out.sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, limit || 10);
    },
  };

  // the tally of this device moves with the names, once (see MOVED)
  try {
    if (!localStorage.getItem('qqq-rv-moved')) {
      const late = Records.list('reversi').filter(r => !r.from && Date.parse(r.date) >= MOVED).reduce(tally, {}), n = (t, k) => t?.[k] || { w: 0, l: 0, d: 0 };
      const go = t => { const o = { easy: n(late, 'easy') }; for (const k of ['easy', 'normal']) { o[UP[k]] = { ...n(late, UP[k]) }; for (const x of ['w', 'l', 'd']) o[UP[k]][x] += Math.max(0, n(t, k)[x] - n(late, k)[x]); } o.hard = n(t, 'hard'); for (const k of Object.keys(o)) if (!o[k].w && !o[k].l && !o[k].d) delete o[k]; return o; };
      for (const [key, at] of [[SKEY, v => v], ['qqq-stats', v => v.games]]) { const v = JSON.parse(localStorage.getItem(key) || 'null'), g = v && at(v); if (g?.reversi) { g.reversi = go(g.reversi); localStorage.setItem(key, JSON.stringify(v)); } }
      localStorage.setItem('qqq-rv-moved', '1');
    }
  } catch {}

  // ---- one player on several devices (supabase/records-sync.sql) ----
  // No accounts: each device makes a long key for itself that never leaves it. To join another one, a device asks the server for a code that
  // is good for ten minutes and once; the records of both come together, and from then on what is played, deleted or renamed on one shows on the other.
  // Kept here: { k: key, in: the player on the server, seq: how far the server has been read, q: [[game, id, deleted]] still to be sent, others: wins and losses of the other devices }
  const YKEY = 'qqq-sync-v1', SIGNS = '23456789ABCDEFGHJKMNPQRSTVWXYZ', newKey = () => draw(24, 'abcdefghijklmnopqrstuvwxyz0123456789'), AI3 = ['auto', 'easy', 'normal', 'skilled', 'hard'];
  const draw = (n, from) => { let s = ''; while (s.length < n) for (const b of crypto.getRandomValues(new Uint8Array(n*2))) if (b < 256 - 256 % from.length && s.length < n) s += from[b % from.length]; return s; };
  const count3 = t => AI3.reduce((a, k) => a + (t?.[k] ? (+t[k].w || 0) + (+t[k].l || 0) + (+t[k].d || 0) : 0), 0);
  const plus = (a, b) => { const o = {}; for (const k of AI3) if (a?.[k] || b?.[k]) o[k] = { w: (+a?.[k]?.w || 0) + (+b?.[k]?.w || 0), l: (+a?.[k]?.l || 0) + (+b?.[k]?.l || 0), d: (+a?.[k]?.d || 0) + (+b?.[k]?.d || 0) }; return o; };
  const word = v => v && typeof v === 'object' ? v.r + '/' + v.n : v;      // to compare a name or a rating: the server gives the parts of a rating back in another order
  let running = null, syncTimer = 0, blocked = 0;
  const Sync = {
    on: () => (!TEST && !/^(localhost|[\d.]+|\[.*\]|.*\.(local|test))$/.test(location.hostname)) || !!window.__syncTest,
    read() { try { const s = JSON.parse(localStorage.getItem(YKEY) || 'null'); return s && typeof s === 'object' && (!s.k || s.k.length === 24) ? s : {}; } catch { return {}; } },
    write(s) { try { localStorage.setItem(YKEY, JSON.stringify(s)); return true; } catch { return false; } },
    clean: v => { const m = /#link=([^&]*)/.exec(String(v)); return (m ? m[1] : String(v || '')).toUpperCase().replace(/[^0-9A-Z]/g, ''); },
    everything() { const db = Records.all(), q = []; for (const g of Object.keys(db)) if (Array.isArray(db[g])) for (const r of db[g]) if (r && r.id) q.push([g, r.id]); return q; },
    // the key of this device, made when there is something to keep
    begin() {
      const s = this.read(); if (s.k || s.off) return s;
      const n = Object.assign(s, { k: newKey(), seq: 0, q: this.everything(), fresh: 1 });
      return this.write(n) ? n : {};
    },
    put(game, id, gone) {
      if (!this.on()) return; const s = this.read(); if (s.off) return;
      if (!s.k) { if (gone) return; this.begin(); } else { s.q = (s.q || []).filter(x => x[0] !== game || x[1] !== id); s.q.push(gone ? [game, id, 1] : [game, id]); this.write(s); }
      this.soon(gone ? 1200 : 200);
    },
    soon(ms) { clearTimeout(syncTimer); syncTimer = setTimeout(() => this.run(), ms); },
    // this device's own tally of a game: the one of the records, or the one some games keep themselves when that has seen more
    own(game) {
      let a = {}, b = null;
      try { const s = readStats(); if (!s[game]) { s[game] = Records.list(game).filter(r => !r.from).reduce(tally, {}); localStorage.setItem(SKEY, JSON.stringify(s)); } a = s[game]; } catch {}
      try { b = JSON.parse(localStorage.getItem('qqq-stats') || '{}').games?.[game]; } catch {}
      return count3(b) > count3(a) ? b : a;
    },
    totals() {
      const o = {}, ids = new Set(Object.keys(Records.all())); try { for (const g of Object.keys(readStats())) ids.add(g); for (const g of Object.keys(JSON.parse(localStorage.getItem('qqq-stats') || '{}').games || {})) ids.add(g); } catch {}
      for (const g of ids) { const t = this.own(g); if (count3(t)) o[g] = plus(t); } return o;
    },
    // name and rating: whoever changed it last is right
    mine() {
      const o = {}; try { const n = localStorage.getItem('qqq-lobby-nick'); if (n) o.nick = n; } catch {}
      try { const e = JSON.parse(localStorage.getItem('qqq-elo') || 'null'); if (e && Number.isFinite(e.r) && Number.isFinite(e.n)) o.elo = { r: e.r, n: e.n }; } catch {}
      return o;
    },
    take(p) {
      const n = p?.nick?.v, e = p?.elo?.v, now = this.mine();
      if (typeof n === 'string' && n && n.length <= 16 && !/[<>\u0000-\u001f]/.test(n) && n !== now.nick) { try { localStorage.setItem('qqq-lobby-nick', n); } catch {} try { window.Lobby?.adopt?.(n); } catch {} }
      if (e && Number.isFinite(e.r) && Number.isFinite(e.n) && word(e) !== word(now.elo)) try { localStorage.setItem('qqq-elo', JSON.stringify({ r: e.r, n: e.n })); } catch {}
    },
    // what came from the server goes among the records of this device. True: something is different now
    merge(items) {
      const db = Records.all(); let news = false;
      for (const it of items || []) {
        if (!it || !/^[a-z0-9]{1,24}$/.test(it.g) || !/^[A-Za-z0-9_-]{1,40}$/.test(it.id)) continue;
        const l = Array.isArray(db[it.g]) ? db[it.g] : [], has = l.some(r => r.id === it.id);
        if (it.x) { if (has) { db[it.g] = l.filter(r => r.id !== it.id); news = true; } continue; }
        const r = plain(it.r); if (has || !r || r.id !== it.id || r.moves != null && !Array.isArray(r.moves)) continue;
        parted(it.g, r); this.own(it.g);      // the tally of this device is made before the games of the others stand beside its own
        db[it.g] = [Object.assign({}, r, { game: it.g }, it.m ? { from: undefined } : { from: 1 }), ...l].sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, MAX); news = true;
      }
      if (news) try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { return false; }
      return news;
    },
    run() { return running ||= (navigator.locks ? navigator.locks.request('qqq-sync', { ifAvailable: true }, l => l ? this.rounds() : (this.soon(3000), 'busy')) : this.rounds()).catch(() => 'fail').finally(() => { running = null; }); },
    async rounds() {
      if (!this.on() || Date.now() < blocked) return 'fail'; let news = false;
      for (let i = 0; i < 80; i++) {
        const s = this.read(); if (!s.k || s.off) return 'off';
        const send = [], items = []; let size = 0;
        for (const x of s.wait > Date.now() ? [] : (s.q || []).slice(0, 50)) {
          const r = x[2] ? null : Records.find(x[0], x[1]); if (!x[2] && !r) { send.push(x); continue; }
          const it = x[2] ? { g: x[0], id: x[1], x: 1 } : { g: x[0], id: x[1], r }, n = JSON.stringify(it).length; if (items.length && size + n > 600000) break; size += n; items.push(it); send.push(x);
        }
        const now = this.mine(), was = s.prof || {}, prof = {}; if (!s.join) for (const k of Object.keys(now)) if (word(now[k]) !== word(was[k]?.v)) prof[k] = { v: now[k], t: Date.now() };
        let a; try { a = await rpc('records_sync', { p_key: s.k, p_in: s.in || null, p_since: s.seq || 0, p_items: items, p_totals: this.totals(), p_profile: Object.keys(prof).length ? prof : null, p_make: !!s.fresh }, size < 12000); }
        catch (e) { blocked = Date.now() + 2e4; if (/404/.test(e.message)) { const c = this.read(); c.none = Date.now(); this.write(c); return 'none yet'; } throw e; }
        const c = this.read(); if (c.k !== s.k) return 'off';
        if (!a) { this.write({ off: 1 }); this.tell(); return 'off'; }      // parted on another device, or all taken off the server
        if (a.parted) this.alone();
        // no room today: what was not taken stays in the queue, and is tried again in an hour
        const left = a.full && Number.isInteger(a.took) ? new Set(items.slice(a.took).map(x => x.g + '/' + x.id)) : new Set(); if (a.full) c.wait = Date.now() + 36e5; else if (!(c.wait > Date.now())) delete c.wait;
        const sent = new Set(send.filter(x => !left.has(x[0] + '/' + x[1])).map(x => x.join('/'))); c.q = (c.q || []).filter(x => !sent.has(x.join('/')));
        if (this.merge(a.items)) news = true;
        const others = {}; for (const t of Array.isArray(a.others) ? a.others : []) for (const g of Object.keys(t || {})) if (/^[a-z0-9]{1,24}$/.test(g)) others[g] = plus(others[g], t[g]);
        if (JSON.stringify(others) !== JSON.stringify(c.others || {})) news = true;
        const p = a.profile || {}, elo = c.join && now.elo && !(p.elo?.v?.n >= now.elo.n); if (elo) delete p.elo;      // joining: the name of the others, but the rating of whoever played more
        this.take(p); Object.assign(c, { in: a.in, seq: a.seq, others, prof: p, devices: a.devices, n: a.n, full: a.full ? 1 : 0, at: Date.now() }); delete c.fresh; delete c.join; delete c.none;
        if (!this.write(c)) return 'fail'; if (news) this.tell();
        if (a.full || (!c.q.length || c.wait) && !a.more && !elo) break;
      }
      this.tell(); return 'ok';
    },
    tell() { document.dispatchEvent(new CustomEvent('records:sync')); },
    // a code for another device: { code, secs }, or null
    async open() { this.begin(); blocked = 0; if (await this.run() === 'fail') return null; const s = this.read(); return s.k && !s.fresh ? rpc('pair_open', { p_key: s.k }).catch(() => null) : null; },
    // this device joins the one that shows the code. 'ok' | 'none' (no such code, or over) | 'same' | 'full' | 'wait' | 'bad' | 'fail'
    async join(v) {
      const code = this.clean(v); if (code.length !== 8 || [...code].some(c => !SIGNS.includes(c))) return 'bad';
      if (running) await running; const s = this.read(), k = s.k || newKey(); let a; try { a = await rpc('pair_join', { p_code: code, p_key: k }); } catch { return 'fail'; } if (a !== 'ok') return a;
      blocked = 0; this.write({ k, seq: 0, q: s.k && !s.fresh ? s.q || [] : this.everything(), join: 1 }); return await this.run() === 'ok' ? 'ok' : 'fail';
    },
    // only the games played on this device stay on it
    alone() { const db = Records.all(); for (const g of Object.keys(db)) if (Array.isArray(db[g])) db[g] = db[g].filter(r => !r?.from); try { localStorage.setItem(KEY, JSON.stringify(db)); } catch {} },
    // others false: this device goes its own way again, with the games played on it. True: the others are parted from this one, which keeps everything
    async leave(others) {
      if (running) await running; blocked = 0; if (await this.run() === 'fail') throw new Error('offline');      // what was played last goes to the others first
      const s = this.read(); if (!s.k) return; await rpc('pair_leave', { p_key: s.k, p_others: !!others });
      if (!others) {
        this.alone(); this.write({ k: s.k, seq: 0, q: this.everything(), fresh: 1 }); }
      blocked = 0; this.tell(); if (others || this.everything().length) await this.run();
    },
    // nothing of this player on the server any more; the records of this device stay
    start() { this.write({}); this.begin(); blocked = 0; return this.run(); },
    // is the server made ready for this (supabase/records-sync.sql)?
    ready() { if (!this.on()) return Promise.resolve(false); const s = this.read(); return s.at ? Promise.resolve(true) : rpc('records_sync', { p_key: newKey() }).then(() => { const c = this.read(); if (c.none) { delete c.none; this.write(c); blocked = 0; this.look(); } return true; }, () => false); },
    look() {
      if (!this.on() || document.hidden) return; let s = this.read(); if (s.off || Date.now() - (s.none || 0) < 3e5) return;
      if (!s.k) { if (!this.everything().length) return; s = this.begin(); }
      if ((s.q || []).length || Date.now() - (s.at || 0) > 20000) this.run();
    },
  };

  // Move list. entries = moves.map(fmt) where fmt(move, i) returns a string or { t: 'd3', side: 'b' | 'w' }.
  // Entries with side 'b'/'w' pair up into rows (black, white); entries without a side get one row each.
  // current = number of moves applied (0 = start); the button for that move is aria-current="step".
  // Tapping a move calls showAt(n) where n = moves applied after that move.
  // undos: the moves taken back, a line of their own where the game went back to. Not given: those of the record in the address, or of the game on the page.
  // end: [how the game ended, who], the last line, for an ending that the last move does not show
  const MoveList = {
    texts: [],
    render(container, moves, fmt, current, showAt, undos, end) {
      const at = !undos && /^#replay=([A-Za-z0-9_-]+)$/.exec(location.hash), saved = at && Records.find((location.pathname.match(/([a-z0-9]+)(?:\.html|\/)?$/) || [])[1], at[1]);
      if (!undos) { undos = at ? undosOf(saved) : Records.undos; end = quitLine(saved); }
      const entries = moves.map((m, i) => { const f = fmt ? fmt(m, i) : m; return typeof f === 'object' && f ? f : { t: String(f) }; });
      MoveList.texts = entries.map(e => e.t);
      const rows = []; let cur = null, nth = 0, half = false;
      // the moves taken back before move n + 1: they part the row they fall into, and its second half keeps the number
      const back = n => { const us = undos.filter(u => u.n === n); if (us.length) { rows.push({ undo: us.flatMap(u => u.t), times: us.length }); half = !!cur && !cur.w; cur = null; } };
      entries.forEach((e, i) => {
        back(i);
        const item = { t: e.t, n: i + 1, nag: e.nag || '', label: e.label, time: e.time, pic: e.pic, cap: e.cap, way: e.way, tag: e.tag };
        if (!e.side) { rows.push({ a: item, k: ++nth }); cur = null; return; }
        if (!cur || cur[e.side] || e.side === 'b' && cur.w) { cur = { k: half && e.side === 'w' ? nth : ++nth }; rows.push(cur); }
        cur[e.side] = item; half = false;
      });
      back(entries.length); if (end) rows.push({ end });
      // the replay bar (fx.js) steps through the same positions as a tap here
      MoveList.nav = showAt ? { go: showAt, cur: current, total: moves.length } : null;
      document.dispatchEvent(new CustomEvent('movelist:render'));
      container.onclick = ev => {
        const b = ev.target.closest && ev.target.closest('button[data-n]');
        if (b && showAt) showAt(+b.dataset.n);
      };
      // a row that reads as it did stays in the page: the list is drawn again at every move and every mark, and building it all takes long in a long game
      const old = container._rows || [], keep = old.length === container.children.length && old.every((r, k) => r.li === container.children[k]) ? old : (container.textContent = '', []), now = container._rows = [];
      while (keep.length > rows.length) keep.pop().li.remove();
      let fresh = !keep.length; const last = container._last ?? moves.length, one = moves.length === last + 1 && !matchMedia('(prefers-reduced-motion: reduce)').matches; container._last = moves.length;
      rows.forEach((row, k) => {
        const sig = JSON.stringify(row); if (keep[k]?.sig === sig) { now.push(keep[k]); return; } fresh = true;
        const li = document.createElement('li');
        const num = document.createElement('span'); num.className = 'n'; num.textContent = row.k ? String(row.k) : '';
        li.append(num);
        if (row.undo) {
          li.className = 'mv-undo'; num.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7l-5 5 5 5M4 12h10a5 5 0 0 1 0 10h-2" transform="translate(0 -2.500)"/></svg>';
          const p = document.createElement('p'), b = document.createElement('b'); b.textContent = row.times > 1 ? `무르기 ${row.times}번` : '무르기'; p.append(b); for (const x of row.undo) { const s = document.createElement('s'); s.textContent = x; p.append(' ', s); } li.append(p);
        } else if (row.end) {
          li.className = 'mv-undo mv-end'; num.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 21V4M6 5h11l-2.500 4L17 13H6"/></svg>';
          const p = document.createElement('p'), b = document.createElement('b'); b.textContent = row.end[0]; p.append(b); if (row.end[1]) { const s = document.createElement('span'); s.textContent = row.end[1]; p.append(' ', s); } li.append(p);
        } else for (const it of row.a ? [row.a] : [row.b, row.w]) {
          if (!it) { const ph = document.createElement('span'); ph.className = 'mv-empty'; ph.textContent = '·'; li.append(ph); continue; }
          const btn = document.createElement('button');
          btn.type = 'button'; btn.className = 'mv'; btn.dataset.n = String(it.n); btn.textContent = it.t;
          if (it.pic) { const i = document.createElement('i'); i.className = 'mv-pic'; i.innerHTML = it.pic; btn.prepend(i); }      // the piece that moves
          // what the move does besides goes on a second line: the piece it takes, how it is made (way), what it calls (tag)
          let more = null; if (it.cap || it.way || it.tag) { more = document.createElement('span'); more.className = 'mv-more'; btn.classList.add('two'); }
          if (it.cap) { const i = document.createElement('i'); i.className = 'mv-cap'; i.innerHTML = it.cap; more.append(i); }
          for (const [k, c] of [['way', 'mv-way'], ['tag', 'mv-tag']]) if (it[k]) { const g = document.createElement('span'); g.className = c; g.textContent = it[k]; more.append(g); }
          // an analysis mark (!!, !, !?, ?!, ?, ??) as a coloured badge after the move
          if (it.nag) { const g = document.createElement('span'); g.className = 'nag ' + (/^!+$/.test(it.nag) ? 'good' : /^\?+$/.test(it.nag) ? 'bad' : 'odd'); g.textContent = it.nag; if (it.label) g.title = it.label; (more || btn).append(g); }
          if (it.time) { const m = document.createElement('small'); m.className = 'tm'; m.textContent = it.time; btn.append(m); }   // how long the move took
          if (more) btn.append(more);
          li.append(btn); if (one && it.n === moves.length) btn.animate?.([{ opacity: 0, transform: 'translateY(9px)' }, { opacity: 1, transform: 'none' }], { duration: 340, easing: 'cubic-bezier(.16,1,.3,1)' });      // the move just made comes in
        }
        if (keep[k]) keep[k].li.replaceWith(li); else container.append(li); now.push({ li, sig });
      });
      // keep the current move visible inside the list only (never scroll the page)
      const was = container.querySelector('[aria-current="step"]'), cb = current ? container.querySelector(`button[data-n="${current}"]`) : null;
      if (was !== cb) { was?.removeAttribute('aria-current'); cb?.setAttribute('aria-current', 'step'); }
      if (cb && (fresh || was !== cb) && container.scrollHeight > container.clientHeight) {
        container.scrollTop = cb.offsetTop - (container.clientHeight - cb.offsetHeight) / 2;
      }
      return { el: container };
    },
  };

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const pad = n => String(n).padStart(2, '0');
  const fmtTime = d => { const t = new Date(d); return isNaN(t) ? '' : pad(t.getHours()) + ':' + pad(t.getMinutes()); };
  const fmtDur = sec => sec < 60 ? sec + '초' : sec < 3600 ? Math.round(sec / 60) + '분' : Math.floor(sec / 3600) + '시간 ' + Math.round(sec % 3600 / 60) + '분';
  const dayLabel = d => {
    const t = new Date(d); if (isNaN(t)) return '';
    const a = new Date(); a.setHours(0, 0, 0, 0);
    const b = new Date(t); b.setHours(0, 0, 0, 0);
    const diff = Math.round((a - b) / 864e5);
    if (diff === 0) return '오늘';
    if (diff === 1) return '어제';
    return (t.getFullYear() === a.getFullYear() ? '' : t.getFullYear() + '년 ') + (t.getMonth() + 1) + '월 ' + t.getDate() + '일';
  };
  // three or four players by the usual rules: no house rule, but apart from the games of two all the same
  const manyOnly = r => r.house?.np > 2 && (r.hr || []).length < 2;
  const modeText = r => (r.watch ? 'AI끼리' : MODE[r.mode] || r.mode || '') + (r.engine ? ' · ' + (r.engineName || r.engine) : r.model && Records.models ? ' · ' + (Records.models.info(r.model) || [r.model])[0] : '')
    + (r.mode === 'ai' && (Records.models ? Records.models.levels[r.level] : levelName(r)) && !(r.engine && !Records.models) ? ' · ' + (Records.models ? Records.models.levels[r.level] : levelName(r)) : '')
    + (r.house ? (manyOnly(r) ? '' : ' · 하우스룰') + (r.hr || []).map(x => ' · ' + x).join('') : '') + (r.custom ? ' · 이어 둔 판' : '');
  const resText = r => ({ win: '승리', loss: '패배', draw: '무승부', p1: '선공 승', p2: '후공 승' })[r.result] || '';
  const modeKey = r => r.watch ? 'watch' : r.mode || '';
  const MODEF = { ai: 'AI 대전', local: '둘이서', online: '온라인', watch: 'AI끼리' };
  // summary of a record list: games, w/l/d (results with a side), streaks, averages
  function summary(recs) {
    recs = recs.filter(r => !r.twin && !r.house);      // house rules have numbers of their own
    const t = { n: recs.length, w: 0, l: 0, d: 0, moves: 0, dur: 0, durN: 0, best: 0, cur: 0, curKind: '' };
    let run = 0, runKind = '';
    for (const r of recs) {
      if (r.result === 'win') t.w++; else if (r.result === 'loss') t.l++; else if (r.result === 'draw') t.d++;
      t.moves += +(r.moveCount ?? (r.moves || []).length) || 0;
      if (r.durationSec > 0) { t.dur += r.durationSec; t.durN++; }
    }
    // streaks over win/loss results, oldest first (recs are newest first)
    for (const r of [...recs].reverse()) {
      if (r.result !== 'win' && r.result !== 'loss') { run = 0; runKind = ''; continue; }
      if (r.result === runKind) run++; else { run = 1; runKind = r.result; }
      if (runKind === 'win') t.best = Math.max(t.best, run);
    }
    t.cur = run; t.curKind = runKind;
    return t;
  }
  let recFilter = 'all';
  const resClass = r => (['win', 'loss', 'p1', 'p2'].includes(r.result) ? r.result : 'draw');

  // the score at a glance: a ring of wins, draws and losses with the rate in it (draws left out of the rate), the last results, a bar for each level.
  // o: { t: { w, l, d }, note, facts: [[number, label]], form: [record], levels: [[label, { w, l, d }]] }
  const rateOf = t => t.w + t.l ? Math.round(t.w / (t.w + t.l) * 100) : null;
  const wdlBar = t => { const b = el('span', 'sc-bar'); b.setAttribute('aria-hidden', 'true'); for (const k of ['w', 'd', 'l']) if (t[k]) { const i = el('i', k); i.style.flexGrow = t[k]; b.append(i); } return b; };
  function scoreCard(o) {
    const card = el('div', 'sc'), t = o.t, n = t ? t.w + t.l + t.d : 0;
    if (n) {
      const top = el('div', 'sc-top'), ring = el('div', 'sc-ring'), C = 263.9, parts = ['w', 'd', 'l'].filter(k => t[k]), gap = parts.length > 1 ? 2.4 : 0; let at = 0, arcs = '';
      for (const k of parts) { const len = t[k] / n * C; arcs += `<circle class="${k}" cx="50" cy="50" r="42" stroke-dasharray="${Math.max(1.2, len - gap).toFixed(1)} ${C}" stroke-dashoffset="${(-at - gap / 2).toFixed(1)}"/>`; at += len; }
      ring.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true">${arcs}</svg>`;
      const mid = el('div', 'sc-mid'), rate = rateOf(t); const big = el('b', null, rate == null ? '–' : String(rate)); if (rate != null) big.append(el('i', null, '%')); mid.append(big, el('small', null, '승률')); ring.append(mid);
      const side = el('div', 'sc-side'), wdl = el('div', 'sc-wdl');
      for (const [k, name] of [['w', '승'], ['d', '무'], ['l', '패']]) { if (t[k] > 999) wdl.classList.add('many'); const c = el('div', k); c.append(el('b', null, t[k].toLocaleString()), el('span', null, name)); wdl.append(c); }
      side.append(wdl); if (o.note) side.append(el('p', 'sc-note', o.note));
      if (o.form?.length > 1) { const f = el('div', 'sc-form'); f.setAttribute('role', 'img'); f.setAttribute('aria-label', '최근 결과'); for (const x of o.form.slice(0, 12).reverse()) { const i = el('i', resClass(x)); i.title = resText(x); f.append(i); } side.append(f); }
      top.append(ring, side); card.append(top);
    }
    if (o.facts?.length) { const f = el('div', 'sc-facts'); for (const [b, small] of o.facts) { const d = el('div'); d.append(el('b', null, b), el('small', null, small)); f.append(d); } card.append(f); }
    const lv = (o.levels || []).filter(([, x]) => x && x.w + x.l + x.d);
    if (lv.length) card.append(levelRows(lv));
    return card;
  }
  function levelRows(lv) {
    const box = el('div', 'sc-levels');
    for (const [name, x] of lv) { const row = el('div', 'sc-lv'), rate = rateOf(x); row.append(el('span', null, name), wdlBar(x), el('b', null, rate == null ? '–' : rate + '%'), el('small', null, (x.w + x.l + x.d).toLocaleString() + '판')); box.append(row); }
    return box;
  }
  const add = list => list.reduce((a, x) => x ? { w: a.w + (x.w || 0), l: a.l + (x.l || 0), d: a.d + (x.d || 0) } : a, { w: 0, l: 0, d: 0 });

  // 전체 기록: everyone's results per level (shared server), filled in when it answers
  let recTab = 'mine';
  function allStats(container, game) {
    const box = el('div', 'rec-all');
    const note = el('p', 'rec-note', '불러오는 중…');
    box.append(note); container.append(box);
    if (!game) return;
    Cloud.stats().then(v => {
      const g = v && v[game];
      note.textContent = '';
      if (!g) { note.textContent = '서버에 연결할 수 없어요 · 인터넷 연결을 확인해 주세요.'; return; }
      const t = add(Object.keys(LEVEL).map(k => g[k])), n = t.w + t.l + t.d;
      if (n) box.prepend(scoreCard({ t, note: `모두 합쳐 ${n.toLocaleString()}판`, levels: Object.keys(LEVEL).filter(k => k !== 'skilled' && k !== 'auto' || g[k]).map(k => [LEVEL[k], g[k] && add([g[k]])]) }));
      note.textContent = (n ? '' : '아직 모두의 기록이 없어요. ') + '모든 플레이어의 AI 대전 결과예요. 끝난 판의 결과는 IP 주소와 함께 서버에 저장돼요.';
    });
  }

  // Records rows. opts: { names: {game: title} (show game name), href(rec) -> link (다시 보기), onDelete(rec), empty: text }
  const RecordList = {
    // the game goes into the chat (of the room, else the public one) as a card that opens it
    toChat(r) {
      const say = () => window.Fx?.ask ? window.Fx.ask({ title: '채팅에 보내지 못했어요', body: '인터넷 연결을 확인해 주세요.', cancel: '닫기', ok: '확인' }) : alert('채팅에 보내지 못했어요');
      const pop = window.OlPop ? Promise.resolve(window.OlPop) : window.__olPopP ||= new Promise(ok => { const s = document.createElement('script'); s.src = new URL('ol-pop.js', BASE).href; s.onload = () => ok(window.OlPop || null); s.onerror = () => ok(null); document.head.append(s); });
      const words = [modeText(r), resText(r), (r.moveCount ?? (r.moves || []).length) + '수'].filter(Boolean).join(' · ');
      return Promise.all([Cloud.share(r), pop]).then(([url, P]) => P ? P.post(words + ' ' + url) : false).then(ok => { if (!ok) say(); }, say);
    },
    // the older pages have one button for both ways
    send: r => window.Fx?.ask ? new Promise(ok => window.Fx.ask({ title: '이 판 보내기', body: '받은 사람은 이 판을 다시 볼 수 있어요.', cancel: '링크 복사', onCancel: () => RecordList.share(r).finally(ok), ok: '채팅에 보내기', confirm: () => RecordList.toChat(r).finally(ok) })) : RecordList.share(r),
    // a link that opens the record on any device: the phone's share sheet, or the clipboard
    share(r) {
      const say = (title, body) => window.Fx?.ask ? window.Fx.ask({ title, body, cancel: '닫기', ok: '확인' }) : alert(title + (body ? '\n' + body : ''));
      return Cloud.share(r).then(url => {
        if (navigator.share && matchMedia('(pointer: coarse)').matches) return navigator.share({ url }).catch(() => {});
        return navigator.clipboard.writeText(url).then(() => say('링크를 복사했어요', url), () => say('기록 링크', url));
      }, () => say('링크를 만들 수 없어요', '인터넷 연결을 확인해 주세요.'));
    },
    render(container, recs, opts) {
      opts = opts || {};
      container.textContent = '';
      if (!opts.names) {   // a game page: 나의 기록 (this device) or 전체 기록 (everyone's results, shared server)
        const game = recs[0]?.game || (location.pathname.match(/([a-z0-9]+)(?:\.html|\/)?$/i) || [])[1];
        const tabs = el('div', 'rec-tabs'); tabs.setAttribute('role', 'tablist');
        for (const [k, t] of [['mine', '나의 기록'], ['all', '전체 기록']]) {
          const b = el('button', null, t); b.type = 'button'; b.setAttribute('role', 'tab');
          b.setAttribute('aria-selected', String(recTab === k));
          b.onclick = () => { recTab = k; RecordList.render(container, recs, opts); };
          tabs.append(b);
        }
        container.append(tabs);
        if (recTab === 'all') { allStats(container, game); return; }
        const st = game ? Records.stats(game) : {};
        // the tally of games against the AI, and with it the games online
        const online = add([summary(recs.filter(r => modeKey(r) === 'online'))]), t = add([...Object.keys(LEVEL).map(k => st[k]), online]), n = t.w + t.l + t.d;
        if (recs.length || n) {
          const sided = recs.filter(r => ['win', 'loss', 'draw'].includes(r.result) && !r.watch), u = summary(sided), all = summary(recs), facts = [];
          if (u.cur) facts.push([u.cur + (u.curKind === 'win' ? '연승' : '연패'), '지금']);
          if (u.best > 1) facts.push([u.best + '연승', '최고']);
          if (all.n) { facts.push([Math.round(all.moves / all.n) + '수', '평균 수']); if (all.durN) facts.push([fmtDur(Math.round(all.dur / all.durN)), '평균 시간']); }
          container.append(scoreCard({ t, note: `${n.toLocaleString()}판`, facts, form: sided, levels: [...Object.keys(LEVEL).filter(k => k !== 'skilled' && k !== 'auto' || st[k]).map(k => [LEVEL[k], st[k]]), ['온라인', online]] }));
        }
        // mode filter (only when this game has records in more than one mode)
        const modes = [...new Set(recs.map(modeKey))].filter(k => MODEF[k]);
        if (!modes.includes(recFilter)) recFilter = 'all';
        if (modes.length > 1) {
          const f = el('div', 'rec-filter');
          for (const k of ['all', ...modes]) {
            const b = el('button', null, k === 'all' ? `전체 ${recs.length}` : `${MODEF[k]} ${recs.filter(r => modeKey(r) === k).length}`);
            b.type = 'button'; b.setAttribute('aria-pressed', String(recFilter === k));
            b.onclick = () => { recFilter = k; RecordList.render(container, recs, opts); };
            f.append(b);
          }
          container.append(f);
        }
        if (recFilter !== 'all') recs = recs.filter(r => modeKey(r) === recFilter);
        const note = el('p', 'rec-note', Sync.read().off ? '내 기록은 이 기기에만 저장돼요. 다른 사람과 합친 기록은 “전체 기록” 탭에서 볼 수 있어요.' : '내 기록은 서버에도 저장돼요. 홈의 통계에서 다른 기기와 이으면 똑같이 나와요.');
        container.append(note);
      }
      if (!recs.length) { container.append(el('p', 'rec-empty', opts.empty || '아직 저장된 기록이 없어요')); return; }
      const ul = el('ul', 'rec-list');
      let day = '';
      for (const r of recs) {
        const dl = dayLabel(r.date);
        if (dl !== day) {
          day = dl;
          const same = recs.filter(x => dayLabel(x.date) === dl), w = same.filter(x => !x.twin && !x.house && x.result === 'win').length, l = same.filter(x => !x.twin && !x.house && x.result === 'loss').length;
          const h = el('li', 'rec-day', dl);
          h.append(el('span', null, `${same.length}판` + (w + l ? ` · ${w}승 ${l}패` : '')));
          ul.append(h);
        }
        const li = el('li', 'rec');
        const row = el(opts.href ? 'a' : 'div', 'rec-row');
        if (opts.href) { row.href = opts.href(r); row.title = '다시 보기'; }
        const main = el('span', 'rec-main');
        const n = r.moveCount ?? (r.moves || []).length;
        const meta = [fmtTime(r.date), n + '수'], took = undosOf(r).length;
        if (took) meta.push(`무르기 ${took}번`);
        if (r.durationSec > 0) meta.push(fmtDur(r.durationSec));
        if (endOf(r, USUAL[r.game])) meta.push(endOf(r, USUAL[r.game]));
        if (!(r.house?.np > 2) && (r.you === 0 || r.you === 1) && (r.first === 0 || r.first === 1)) meta.push(r.you === r.first ? '선공' : '후공');
        if (r.shared) meta.push('공유받음');
        if (r.helped) meta.push('집계 제외');
        main.append(el('b', null, (opts.names ? (opts.names[r.game] || r.game) + ' · ' : '') + modeText(r)), el('small', null, meta.join(' · ')));
        row.append(el('span', 'rec-res ' + resClass(r), resText(r)), main);
        if (opts.href) { const go = el('span', 'rec-go'); go.setAttribute('aria-hidden', 'true'); row.append(go); }
        li.append(row);
        if (opts.onDelete) {
          const sh = el('button', 'rec-del rec-share'); sh.type = 'button'; sh.setAttribute('aria-label', '기록 링크 공유'); sh.title = '링크 공유';
          sh.onclick = () => { sh.disabled = true; RecordList.send(r); setTimeout(() => { sh.disabled = false; }, 600); };
          li.append(sh);
          const d = el('button', 'rec-del'); d.type = 'button'; d.setAttribute('aria-label', '기록 삭제'); d.title = '삭제';
          d.onclick = () => {
            if (window.Fx?.ask) window.Fx.ask({ title: '이 기록을 삭제할까요?', body: '삭제한 기록은 되돌릴 수 없어요.', cancel: '취소', ok: '삭제', confirm: () => opts.onDelete(r) });
            else if (confirm('이 기록을 삭제할까요?')) opts.onDelete(r);
          };
          li.append(d);
        }
        ul.append(li);
      }
      container.append(ul);
    },
  };

  // Setup state: body.setup shows the settings card before a game starts (see common.css, body.setup rules).
  // enter/leave toggle the class inside a view transition when the browser has one (never under reduced motion);
  // done runs once the class has changed, or at once when it already matched.
  // on() answers with the state last asked for while a change is pending, not the class on <body>: the class
  // only changes inside the view transition, and a second call made before that
  // (an online room restored right at load) must not be compared with a stale class.
  // A transition that never runs its callback (page still busy with the navigation
  // transition, hidden tab) is applied by the fallback timer instead.
  let target = null, coming = 0, going = 0;
  // the big name of the lobby and the small one beside the mark are one thing: it flies from the one place to the other.
  // Called before the class changes; what it answers with is called after
  function nameFlies() {
    const h = document.querySelector('.app > header > h1'); if (!h || !h.animate) return null;
    const see = () => { const r = document.createRange(); r.selectNodeContents(h); const b = r.getBoundingClientRect(); return { x: b.left, y: b.top + b.height/2, s: parseFloat(getComputedStyle(h).fontSize) }; }, a = see();
    return () => {
      h.getAnimations().forEach(m => { if (m.id === 'flies') m.cancel(); }); const b = see(); if (!a.s || !b.s || Math.abs(a.s - b.s) < 1) return;
      h.animate([{ opacity: 1, transformOrigin: '0 50%', transform: `translate(${a.x - b.x}px, ${a.y - b.y}px) scale(${a.s/b.s})` }, { opacity: 1, transformOrigin: '0 50%', transform: 'none' }], { id: 'flies', duration: 620, easing: 'cubic-bezier(.3,.9,.25,1)' });
    };
  }
  // the lobby has just come up: a press meant for what was there before does not start the next game
  let up = -1e9; document.addEventListener('click', e => { if (e.detail && performance.now() - up < 550 && e.target.closest?.('.rail')) { e.preventDefault(); e.stopPropagation(); } }, true);
  const Setup = {
    on() { return target ?? document.body.classList.contains('setup'); },
    // a game comes onto the lit table: what stands around the board appears once the camera has come down (body.arrive, quoridor.css)
    arrive() { document.body.classList.add('arrive'); clearTimeout(coming); coming = setTimeout(() => document.body.classList.remove('arrive'), 2200); },
    set(on, done) {
      if (on === Setup.on()) { if (done) done(); return; }
      target = on;
      let ran = false; const body = document.body, calm = document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches || !!window.UI && !body.classList.contains('ready');
      const apply = () => { if (ran) return; ran = true; if (target !== null) { const flies = window.UI && !calm && nameFlies(); body.classList.toggle('setup', target); if (target) up = performance.now(); if (flies) flies(); if (!target && !window.Boot?.back) Setup.arrive(); } target = null; if (done) done(); };
      // the pages of ui.js: the card leaves in front of the game (setup-out) or comes back up (setup-in, quoridor.css). Leaving, it is already on its way
      // when the page has the most to do: a new game (done) is laid out one frame later
      if (window.UI) {
        clearTimeout(going); body.classList.toggle('setup-in', on && !calm); body.classList.toggle('setup-out', !on && !calm);
        if (on || calm || !done) apply(); else { requestAnimationFrame(() => setTimeout(apply)); setTimeout(apply, 150); }
        if (!on) going = setTimeout(() => body.classList.remove('setup-out'), 560); else window.UI.homeTip?.(true); return;
      }
      if (document.startViewTransition && !calm) {
        try {
          const vt = document.startViewTransition(apply);
          // a transition superseded by a newer one rejects with "Transition was skipped": the newer one still applies the state
          for (const p of [vt.ready, vt.finished, vt.updateCallbackDone]) if (p) p.catch(() => {});
        } catch { apply(); }
        setTimeout(apply, 700);
      } else apply();
    },
    enter(done) { Setup.set(true, done); },
    leave(done) { Setup.set(false, done); },
  };

  window.Records = Records;
  window.Cloud = Cloud;
  Cloud.open();
  // counted first, so that the home page's totals (Cloud.visited, then Cloud.site) include this visit
  Cloud.visited = Cloud.visit();
  addEventListener('hashchange', Cloud.open);
  window.MoveList = MoveList; window.Sync = Sync;
  setTimeout(() => Sync.look(), 1200); document.addEventListener('visibilitychange', () => Sync.look());
  window.RecordList = RecordList;
  window.Score = { card: scoreCard, levels: levelRows, bar: wdlBar, rate: rateOf, add, summary, dur: fmtDur, modeKey };
  window.Setup = Setup;
})();
