// Shared play records for every game page and the home page (kept in localStorage).
//   Cloud     : finished games go to the shared server (everyone's win rates), records shared by link (#s=<id>).
//               Stored with the sender's IP (read on the server, never returned). Offline or server down: ignored.
//   Records   : save / list / find / remove / recent. Key 'bg-records-v1' = { [game]: Record[] }, newest first, max 50 per game.
//   MoveList  : renders a move list (two-colour games: one row per turn) with tap-to-review.
//   RecordList: renders the 기록 rows (date, mode, result, move count, 다시 보기 / 삭제).
(function () {
  'use strict';
  const KEY = 'bg-records-v1', MAX = 50;
  const LEVEL = { easy: '쉬움', normal: '보통', hard: '어려움' };
  const MODE = { ai: 'AI 대전', local: '둘이서', online: '온라인' };
  const SKEY = 'bg-stats-v1';
  const readStats = () => { const v = JSON.parse(localStorage.getItem(SKEY) || '{}'); return v && typeof v === 'object' ? v : {}; };
  const tally = (acc, r) => {
    // games played on from a record, against another engine or watched AI-vs-AI are not the player's results
    if (!r || r.mode !== 'ai' || !LEVEL[r.level] || r.custom || r.engine || r.watch || r.shared) return acc;
    const k = r.result === 'win' ? 'w' : r.result === 'loss' ? 'l' : 'd';
    const t = acc[r.level] || (acc[r.level] = { w: 0, l: 0, d: 0 });
    t[k]++;
    return acc;
  };

  // ---- shared server (Supabase, supabase/schema.sql): only the publishable key here; the tables are closed and
  // the rpc functions never return the IP the server stores with each result / shared record ----
  const SB = 'https://tdbdfnkenqjdenjcvjrw.supabase.co/rest/v1/rpc/', SBKEY = 'sb_publishable_wr__WzeFMkA9bduKSbVSlw_TF4-72S-';
  const BASE = new URL('./', document.currentScript?.src || location.href);   // site root (records.js sits there)
  const rpc = (fn, body, keepalive) => fetch(SB + fn, {
    method: 'POST', keepalive: !!keepalive, headers: { apikey: SBKEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
  }).then(res => res.ok ? (res.status === 204 ? null : res.json()) : Promise.reject(new Error('cloud ' + res.status)));
  let statsP = null, sent = Promise.resolve();   // sent: the last result on its way, so the totals read after it include it
  const Cloud = {
    // a finished game -> everyone's win rates (shared records opened here are someone else's game)
    report(r) {
      if (!r || !r.game || !r.result || r.shared) return;
      // p_engine: the model a person played to the end (empty for AI vs AI and for games played on from a record)
      sent = rpc('submit_result', {
        p_game: r.game, p_mode: r.mode, p_level: r.mode === 'ai' ? r.level || null : null, p_result: r.result,
        p_engine: r.mode === 'ai' && !r.custom && !r.watch ? r.engine || r.model || null : null, p_rated: !(r.custom || r.engine || r.watch),
      }, true).catch(() => {}).then(() => { statsP = null; try { sessionStorage.removeItem('qqq-cloud-stats'); } catch {} });
    },
    // upload a record -> link that opens its replay on any device
    share(r) {
      return rpc('share_record', { p_game: r.game, p_record: r }).then(id => BASE.href + r.game + '/#s=' + id);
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
    // one page load -> visit counters (vid: random id kept in this browser, tells visitors apart)
    visit() {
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
        const r = x && x.record;
        if (!r || !r.id || !/^[A-Za-z0-9_-]+$/.test(r.id)) return fail();
        const game = x.game;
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

  const Records = {
    KEY, MAX, LEVEL, MODE,
    all() {
      try { const v = JSON.parse(localStorage.getItem(KEY) || '{}'); return v && typeof v === 'object' ? v : {}; }
      catch { return {}; }
    },
    list(game) { const a = this.all()[game]; return Array.isArray(a) ? a : []; },
    find(game, id) { return this.list(game).find(r => r.id === id) || null; },
    // rec: { game, mode, level, you, result, reason, moveCount, moves, durationSec }; id and date are added here
    save(rec) {
      try {
        const db = this.all();
        const r = Object.assign({
          id: 'r_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
          date: new Date().toISOString(),
        }, rec);
        this.stats(r.game);   // seed the totals from older records before this one is added
        db[r.game] = [r, ...this.list(r.game)].slice(0, MAX);
        localStorage.setItem(KEY, JSON.stringify(db));
        try { const s = readStats(); s[r.game] = tally(s[r.game] || {}, r); localStorage.setItem(SKEY, JSON.stringify(s)); } catch {}
        Cloud.report(r);
        return r;
      } catch { return null; }   // quota or private mode: fail quietly, the game keeps working
    },
    remove(game, id) {
      try {
        const db = this.all();
        db[game] = this.list(game).filter(r => r.id !== id);
        localStorage.setItem(KEY, JSON.stringify(db));
        return true;
      } catch { return false; }
    },
    // results vs the AI per level, kept apart from the 50-record list so deleting a record does not change them:
    // { easy: { w, l, d }, normal: ..., hard: ... } (w/l = the player's wins/losses)
    stats(game) {
      try {
        const s = readStats();
        if (!s[game]) { s[game] = this.list(game).reduce(tally, {}); localStorage.setItem(SKEY, JSON.stringify(s)); }
        return s[game];
      } catch { return {}; }
    },
    // newest records across all games (home page)
    recent(limit) {
      const db = this.all(), out = [];
      for (const g of Object.keys(db)) if (Array.isArray(db[g])) for (const r of db[g]) if (r && r.game) out.push(r);
      return out.sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, limit || 10);
    },
  };

  // Move list. entries = moves.map(fmt) where fmt(move, i) returns a string or { t: 'd3', side: 'b' | 'w' }.
  // Entries with side 'b'/'w' pair up into rows (black, white); entries without a side get one row each.
  // current = number of moves applied (0 = start); the button for that move is aria-current="step".
  // Tapping a move calls showAt(n) where n = moves applied after that move.
  const MoveList = {
    render(container, moves, fmt, current, showAt) {
      const entries = moves.map((m, i) => { const f = fmt ? fmt(m, i) : m; return typeof f === 'object' && f ? f : { t: String(f) }; });
      const rows = []; let cur = null;
      entries.forEach((e, i) => {
        const item = { t: e.t, n: i + 1, nag: e.nag || '' };
        if (!e.side) { rows.push({ a: item }); cur = null; return; }
        if (!cur || cur[e.side]) { cur = {}; rows.push(cur); }
        cur[e.side] = item;
      });
      container.textContent = '';
      // the replay bar (fx.js) steps through the same positions as a tap here
      MoveList.nav = showAt ? { go: showAt, cur: current, total: moves.length } : null;
      document.dispatchEvent(new CustomEvent('movelist:render'));
      container.onclick = ev => {
        const b = ev.target.closest && ev.target.closest('button[data-n]');
        if (b && showAt) showAt(+b.dataset.n);
      };
      rows.forEach((row, k) => {
        const li = document.createElement('li');
        const num = document.createElement('span'); num.className = 'n'; num.textContent = String(k + 1);
        li.append(num);
        for (const it of row.a ? [row.a] : [row.b, row.w]) {
          if (!it) { const ph = document.createElement('span'); ph.className = 'mv-empty'; ph.textContent = '·'; li.append(ph); continue; }
          const btn = document.createElement('button');
          btn.type = 'button'; btn.className = 'mv'; btn.dataset.n = String(it.n); btn.textContent = it.t;
          // an analysis mark (!!, !, !?, ?!, ?, ??) as a coloured badge after the move
          if (it.nag) { const g = document.createElement('span'); g.className = 'nag ' + (/^!+$/.test(it.nag) ? 'good' : /^\?+$/.test(it.nag) ? 'bad' : 'odd'); g.textContent = it.nag; btn.append(g); }
          if (it.n === current) btn.setAttribute('aria-current', 'step');
          li.append(btn);
        }
        container.append(li);
      });
      // keep the current move visible inside the list only (never scroll the page)
      const cb = container.querySelector('[aria-current="step"]');
      if (cb && container.scrollHeight > container.clientHeight) {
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
  const modeText = r => (r.watch ? 'AI끼리' : MODE[r.mode] || r.mode || '') + (r.engine ? ' · ' + (r.engineName || r.engine) : r.model && Records.models ? ' · ' + (Records.models.info(r.model) || [r.model])[0] : '')
    + (r.mode === 'ai' && (Records.models ? Records.models.levels : LEVEL)[r.level] && !(r.engine && !Records.models) ? ' · ' + (Records.models ? Records.models.levels : LEVEL)[r.level] : '')
    + (r.custom ? ' · 이어 둔 판' : '');
  const resText = r => ({ win: '승리', loss: '패배', draw: '무승부', p1: '선공 승', p2: '후공 승' })[r.result] || '';
  // how a game ended (the reasons game pages save; others are left out)
  const REASON = { goal: '도착', mate: '체크메이트', resign: '기권', timeout: '시간 초과', nomoves: '둘 곳 없음', repeat: '반복', noprogress: '진행 없음',
    connect: '연결', allsunk: '모두 격침', bikjang: '빅장', score: '점수', rounds: '라운드 종료' };
  const modeKey = r => r.watch ? 'watch' : r.mode || '';
  const MODEF = { ai: 'AI 대전', local: '둘이서', online: '온라인', watch: 'AI끼리' };
  // summary of a record list: games, w/l/d (results with a side), streaks, averages
  function summary(recs) {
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

  // 전체 기록: everyone's results per level (shared server), filled in when it answers
  let recTab = 'mine';
  // Results by AI model, for a page with several opponents: it sets Records.models = { info: id => [name, letter, colour] or
  // null, levels: { easy: '쉬움', ... }, old: 'ariadne' } (old: the model most results without a model name were played
  // against). rows: [{ model, level, w, l, d }], always the person's side.
  function modelTable(rows, who) {
    const M = Records.models, by = new Map();
    for (const r of rows) {
      const m = by.get(r.model) || { id: r.model, w: 0, l: 0, d: 0, lv: {} }, v = m.lv[r.level] || (m.lv[r.level] = { w: 0, l: 0, d: 0 });
      for (const k of 'wld') { m[k] += r[k]; v[k] += r[k]; }
      by.set(r.model, m);
    }
    const n = m => m.w + m.l + m.d, pct = m => (m.w + m.l ? Math.round(m.w / (m.w + m.l) * 100) : 0), score = m => `${m.w}승 ${m.l}패` + (m.d ? ` ${m.d}무` : '');
    const box = el('div', 'rec-models'), list = [...by.values()].filter(n).sort((a, b) => n(b) - n(a));
    if (!list.length) return null;
    const sum = list.reduce((a, m) => ({ w: a.w + m.w, l: a.l + m.l, d: a.d + m.d }), { w: 0, l: 0, d: 0 });
    const bar = m => { const b = el('span', 'rec-bar'), i = el('i'); i.style.width = pct(m) + '%'; b.append(i); return b; };
    const head = el('div', 'rec-vs');
    const side = (label, value, cls) => { const s = el('span', cls); s.append(el('small', null, label), el('b', null, value)); return s; };
    head.append(side(who, `${sum.w}승`, 'me'), side('AI', `${sum.l}승`, 'ai'), bar(sum));
    box.append(head);
    for (const m of list) {
      const [name, letter, colour] = M.info(m.id) || [m.id, m.id.slice(0, 1).toUpperCase(), 'var(--dim)'];
      const d = el('details', 'rec-model'), s = el('summary'), ic = el('span', 'rec-ic', letter), t = el('span', 'rec-mt'), p = el('span', 'rec-pct');
      ic.style.background = colour; ic.setAttribute('aria-hidden', 'true');
      t.append(el('b', null, name), el('small', null, `${n(m)}판 · ${score(m)}`));
      p.append(el('b', null, pct(m) + '%'), el('small', null, '승률'));
      s.append(ic, t, p, bar(m)); d.append(s);
      const lv = el('div', 'rec-lvs');
      for (const k of [...Object.keys(M.levels), ...Object.keys(m.lv).filter(k => !M.levels[k])]) if (m.lv[k] && n(m.lv[k])) {
        const row = el('div'); row.append(el('span', null, M.levels[k] || k || '–'), bar(m.lv[k]), el('small', null, score(m.lv[k]))); lv.append(row);
      }
      d.append(lv); box.append(d);
    }
    return box;
  }
  function allStats(container, game) {
    const box = el('div', 'rec-all');
    const note = el('p', 'rec-note', '불러오는 중…');
    box.append(note); container.append(box);
    if (!game) return;
    if (Records.models) {
      Promise.all([Cloud.models(game), sent.then(() => Cloud.stats())]).then(([rows, v]) => {
        if (!rows && !v) { note.textContent = '서버에 연결할 수 없어요 · 인터넷 연결을 확인해 주세요.'; return; }
        // results from before the model was sent with them: the level totals minus what the named models of ours account for
        const all = (rows || []).slice(), own = Records.models.own || [], g = (v && v[game]) || {};
        let older = false;
        for (const k of Object.keys(g)) {
          const x = { model: Records.models.old, level: k };
          for (const c of 'wld') x[c] = Math.max(0, (g[k][c] || 0) - all.filter(r => own.includes(r.model) && r.level === k).reduce((a, r) => a + r[c], 0));
          if (x.w + x.l + x.d) { all.push(x); older = true; }
        }
        const t = modelTable(all, '사람');
        if (t) box.prepend(t);
        note.textContent = [t ? '' : '아직 모두의 기록이 없어요', '사람이 끝까지 둔 판만 세요', '승률은 사람 쪽이에요', older ? '모델 이름이 없던 예전 판은 Ariadne로 세요' : '', '결과는 IP 주소와 함께 서버에 저장돼요'].filter(Boolean).join(' · ');
      });
      return;
    }
    Cloud.stats().then(v => {
      const g = v && v[game];
      note.textContent = '';
      if (!g) { note.textContent = '서버에 연결할 수 없어요 · 인터넷 연결을 확인해 주세요.'; return; }
      const cards = el('div', 'rec-stats');
      for (const k of Object.keys(LEVEL)) {
        const { w = 0, l = 0, d = 0 } = g[k] || {}, n = w + l + d;
        if (!n) continue;
        const pct = w + l ? Math.round(w / (w + l) * 100) : 0;
        const card = el('div', 'rec-stat');
        const ring = el('span', 'rec-ring'); ring.style.setProperty('--p', pct);
        ring.append(el('b', null, pct + '%'));
        const txt = el('span', 'rec-stat-txt');
        txt.append(el('b', null, 'AI ' + LEVEL[k]), el('small', null, `${n}판 · 승률 ${pct}%`));
        card.append(ring, txt); cards.append(card);
      }
      if (cards.children.length) box.prepend(cards);
      note.textContent = (cards.children.length ? '' : '아직 모두의 기록이 없어요. ') + '모든 플레이어의 AI 대전 결과예요. 끝난 판의 결과는 IP 주소와 함께 서버에 저장돼요.';
    });
  }

  // Records rows. opts: { names: {game: title} (show game name), href(rec) -> link (다시 보기), onDelete(rec), empty: text }
  const RecordList = {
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
        const lv = Object.keys(LEVEL).filter(k => st[k] && st[k].w + st[k].l + st[k].d);
        if (Records.models) {
          const t = modelTable(recs.filter(r => r.mode === 'ai' && !r.watch && !r.custom && !r.shared && /^(win|loss|draw)$/.test(r.result))
            .map(r => ({ model: r.engine || r.model || Records.models.old, level: r.level || '', w: +(r.result === 'win'), l: +(r.result === 'loss'), d: +(r.result === 'draw') })), '나');
          if (t) container.append(t);
        } else if (lv.length) {
          const box = el('div', 'rec-stats');
          for (const k of lv) {
            const { w, l, d } = st[k], n = w + l + d, pct = Math.round(w / n * 100);
            const card = el('div', 'rec-stat');
            const ring = el('span', 'rec-ring'); ring.style.setProperty('--p', pct);
            ring.append(el('b', null, pct + '%'));
            const txt = el('span', 'rec-stat-txt');
            txt.append(el('b', null, 'AI ' + LEVEL[k]), el('small', null, `${w}승 ${l}패` + (d ? ` ${d}무` : '')));
            card.append(ring, txt); box.append(card);
          }
          container.append(box);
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
        if (recs.length) {
          const t = summary(recs), wl = t.w + t.l;
          const k = el('div', 'rec-kpis');
          const kpi = (b, small) => { const d = el('div', 'rec-kpi'); d.append(el('b', null, b), el('small', null, small)); k.append(d); };
          kpi(`${t.n}판`, recs.length >= MAX ? `최근 ${MAX}판` : '저장된 판');
          if (wl || t.d) kpi(wl ? Math.round(t.w / wl * 100) + '%' : '–', `${t.w}승 ${t.l}패` + (t.d ? ` ${t.d}무` : ''));
          if (t.cur) kpi(t.cur + (t.curKind === 'win' ? '연승' : '연패'), t.best ? `최다 ${t.best}연승` : '현재');
          kpi(Math.round(t.moves / t.n) + '수', t.durN ? '평균 ' + fmtDur(Math.round(t.dur / t.durN)) : '평균 수');
          container.append(k);
          // last results, newest on the right
          const form = el('div', 'rec-form'); form.setAttribute('aria-label', '최근 결과');
          for (const r of recs.slice(0, 15).reverse()) { const i = el('i', resClass(r)); i.title = resText(r); form.append(i); }
          container.append(form);
        }
        const note = el('p', 'rec-note', '내 기록은 이 기기에만 저장돼요. 다른 사람과 합친 기록은 “전체 기록” 탭에서 볼 수 있어요.');
        container.append(note);
      }
      if (!recs.length) { container.append(el('p', 'rec-empty', opts.empty || '아직 저장된 기록이 없어요')); return; }
      const ul = el('ul', 'rec-list');
      let day = '';
      for (const r of recs) {
        const dl = dayLabel(r.date);
        if (dl !== day) {
          day = dl;
          const same = recs.filter(x => dayLabel(x.date) === dl), w = same.filter(x => x.result === 'win').length, l = same.filter(x => x.result === 'loss').length;
          const h = el('li', 'rec-day', dl);
          h.append(el('span', null, `${same.length}판` + (w + l ? ` · ${w}승 ${l}패` : '')));
          ul.append(h);
        }
        const li = el('li', 'rec');
        const row = el(opts.href ? 'a' : 'div', 'rec-row');
        if (opts.href) { row.href = opts.href(r); row.title = '다시 보기'; }
        const main = el('span', 'rec-main');
        const n = r.moveCount ?? (r.moves || []).length;
        const meta = [fmtTime(r.date), n + '수'];
        if (r.durationSec > 0) meta.push(fmtDur(r.durationSec));
        if (REASON[r.reason]) meta.push(REASON[r.reason]);
        if ((r.you === 0 || r.you === 1) && (r.first === 0 || r.first === 1)) meta.push(r.you === r.first ? '선공' : '후공');
        if (r.shared) meta.push('공유받음');
        main.append(el('b', null, (opts.names ? (opts.names[r.game] || r.game) + ' · ' : '') + modeText(r)), el('small', null, meta.join(' · ')));
        row.append(el('span', 'rec-res ' + resClass(r), resText(r)), main);
        if (opts.href) { const go = el('span', 'rec-go'); go.setAttribute('aria-hidden', 'true'); row.append(go); }
        li.append(row);
        if (opts.onDelete) {
          const sh = el('button', 'rec-del rec-share'); sh.type = 'button'; sh.setAttribute('aria-label', '기록 링크 공유'); sh.title = '링크 공유';
          sh.onclick = () => {
            sh.disabled = true;
            const say = (title, body) => window.Fx?.ask ? window.Fx.ask({ title, body, cancel: '닫기', ok: '확인' }) : alert(title + (body ? '\n' + body : ''));
            Cloud.share(r).then(url => {
              if (navigator.share && matchMedia('(pointer: coarse)').matches) return navigator.share({ url }).catch(() => {});
              return navigator.clipboard.writeText(url).then(() => say('링크를 복사했어요', url), () => say('기록 링크', url));
            }, () => say('링크를 만들 수 없어요', '인터넷 연결을 확인해 주세요.')).finally(() => { sh.disabled = false; });
          };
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
  let target = null;
  const Setup = {
    on() { return target ?? document.body.classList.contains('setup'); },
    set(on, done) {
      if (on === Setup.on()) { if (done) done(); return; }
      target = on;
      let ran = false;
      const apply = () => { if (ran) return; ran = true; if (target !== null) document.body.classList.toggle('setup', target); target = null; if (done) done(); };
      if (document.startViewTransition && !document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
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
  // counted first, so "today" includes this visit; an element #siteCount (home footer) gets the counters
  const visited = Cloud.visit();
  visited.then(() => {
    const box = document.getElementById('siteCount');
    if (box) Cloud.site().then(v => {
      if (!v) return;
      const n = k => (+v[k] || 0).toLocaleString();
      box.textContent = `오늘 접속 ${n('today_visitors')}명 · 누적 ${n('total_visitors')}명 · 오늘 ${n('today_plays')}판 · 누적 ${n('total_plays')}판`;
      box.hidden = false;
    });
  });
  Cloud.visited = visited;
  addEventListener('hashchange', Cloud.open);
  window.MoveList = MoveList;
  window.RecordList = RecordList;
  window.Setup = Setup;
})();
