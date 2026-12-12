// Shared play records for every game page and the home page (localStorage only, nothing leaves the device).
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
    if (!r || r.mode !== 'ai' || !LEVEL[r.level] || r.custom || r.engine || r.watch) return acc;
    const k = r.result === 'win' ? 'w' : r.result === 'loss' ? 'l' : 'd';
    const t = acc[r.level] || (acc[r.level] = { w: 0, l: 0, d: 0 });
    t[k]++;
    return acc;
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
  const modeText = r => (r.watch ? 'AI끼리' : MODE[r.mode] || r.mode || '') + (r.engine ? ' · ' + (r.engineName || r.engine) : r.mode === 'ai' && LEVEL[r.level] ? ' · ' + LEVEL[r.level] : '')
    + (r.custom ? ' · 이어 둔 판' : '');
  const resText = r => ({ win: '승리', loss: '패배', draw: '무승부', p1: '선공 승', p2: '후공 승' })[r.result] || '';
  const resClass = r => (['win', 'loss', 'p1', 'p2'].includes(r.result) ? r.result : 'draw');

  // Records rows. opts: { names: {game: title} (show game name), href(rec) -> link (다시 보기), onDelete(rec), empty: text }
  const RecordList = {
    render(container, recs, opts) {
      opts = opts || {};
      container.textContent = '';
      if (!opts.names) {   // a game page: my AI 대전 results per level
        const game = recs[0]?.game || (location.pathname.match(/([a-z0-9]+)(?:\.html|\/)?$/i) || [])[1];
        const st = game ? Records.stats(game) : {};
        const lv = Object.keys(LEVEL).filter(k => st[k] && st[k].w + st[k].l + st[k].d);
        if (lv.length) {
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
      }
      if (!recs.length) { container.append(el('p', 'rec-empty', opts.empty || '아직 저장된 기록이 없어요')); return; }
      const ul = el('ul', 'rec-list');
      let day = '';
      for (const r of recs) {
        const dl = dayLabel(r.date);
        if (dl !== day) { day = dl; ul.append(el('li', 'rec-day', dl)); }
        const li = el('li', 'rec');
        const row = el(opts.href ? 'a' : 'div', 'rec-row');
        if (opts.href) { row.href = opts.href(r); row.title = '다시 보기'; }
        const main = el('span', 'rec-main');
        const n = r.moveCount ?? (r.moves || []).length;
        const meta = [fmtTime(r.date), n + '수'];
        if (r.durationSec > 0) meta.push(fmtDur(r.durationSec));
        main.append(el('b', null, (opts.names ? (opts.names[r.game] || r.game) + ' · ' : '') + modeText(r)), el('small', null, meta.join(' · ')));
        row.append(el('span', 'rec-res ' + resClass(r), resText(r)), main);
        if (opts.href) { const go = el('span', 'rec-go'); go.setAttribute('aria-hidden', 'true'); row.append(go); }
        li.append(row);
        if (opts.onDelete) {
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
  window.MoveList = MoveList;
  window.RecordList = RecordList;
  window.Setup = Setup;
})();
