// Per-player win/loss/draw tally, kept per game and per AI difficulty (localStorage only).
//   Stats.record(game, level, result)   result: 'win' | 'loss' | 'draw'  -> true when stored
//   Stats.get(game, level?)             -> { w, l, d, rate }   rate = w / (w+l+d) as 0..1, null when no games
//                                          level omitted: totals across all levels
//   Stats.reset(game, level?)           clears one level, or the whole game when level is omitted
//   Stats.summary(s, lang?)             "12승 3패 · 80%"  (English: "12W 3L · 80%")
//   Stats.overview(catalog?, data?)    -> { rows: [{ game, levels: {easy,normal,hard}, total, games, aiRate }], missing: [id] }
//                                          rows: games with records, sorted by aiRate desc; aiRate = human losses / games
//   Stats.levelLine(game, level, lang?) "이 난이도 승률 80% (12승 3패)"  (English: "Win rate at this level 80% (12W 3L)")
// Storage: key 'qqq-stats', JSON { v: 1, games: { [game]: { [level]: { w, l, d } } } }.
// When localStorage is missing or throws, the tally lives in memory for the page's lifetime.
(function (root) {
  'use strict';
  (window.I18N_NEED ||= []).push('records');      // its texts (i18n.js)
  const KEY = 'qqq-stats', VERSION = 1;
  const OVERVIEW_LEVELS = ['auto', 'easy', 'normal', 'skilled', 'hard'];
  const RESULTS = { win: 'w', loss: 'l', draw: 'd' };
  let mem = null;   // in-memory fallback: { v, games }

  const blank = () => ({ v: VERSION, games: {} });
  const storage = () => { try { return root.localStorage || null; } catch { return null; } };

  function load() {
    const ls = storage();
    if (ls) {
      try {
        const raw = ls.getItem(KEY);
        if (raw) {
          const d = JSON.parse(raw);
          if (d && d.v === VERSION && d.games && typeof d.games === 'object') return d;
        }
        return blank();   // missing or another version: start clean, the next write replaces it
      } catch { /* unreadable JSON or blocked storage: fall through to memory */ }
    }
    if (!mem) mem = blank();
    return mem;
  }
  function save(d) {
    const ls = storage();
    if (ls) { try { ls.setItem(KEY, JSON.stringify(d)); return; } catch { /* quota or blocked: keep in memory */ } }
    mem = d;
  }
  const isText = s => typeof s === 'string' && s.length > 0;
  const lang = l => l || (root.I18n && root.I18n.lang) || 'ko';
  const pct = r => r == null ? '-' : Math.round(r * 100) + '%';

  function totals(levels) {
    const t = { w: 0, l: 0, d: 0 };
    for (const k of Object.keys(levels)) { const x = levels[k]; t.w += x.w; t.l += x.l; t.d += x.d; }
    return t;
  }
  function shape(t) {
    const n = t.w + t.l + t.d;
    return { w: t.w, l: t.l, d: t.d, rate: n ? t.w / n : null };
  }

  const Stats = {
    KEY, VERSION,
    record(game, level, result) {
      const k = RESULTS[result];
      if (!isText(game) || !isText(level) || !k) return false;
      const d = load();
      const levels = d.games[game] || (d.games[game] = {});
      const t = levels[level] || (levels[level] = { w: 0, l: 0, d: 0 });
      t[k]++;
      save(d);
      return true;
    },
    get(game, level) {
      const levels = load().games[game] || {};
      if (level === undefined) return shape(totals(levels));
      const t = levels[level];
      return shape(t ? { w: t.w, l: t.l, d: t.d } : { w: 0, l: 0, d: 0 });
    },
    reset(game, level) {
      const d = load();
      if (!d.games[game]) return;
      if (level === undefined) delete d.games[game];
      else delete d.games[game][level];
      save(d);
    },
    summary(s, l) {
      const en = lang(l) === 'en';
      const body = en ? `${s.w}W ${s.l}L` : `${s.w}승 ${s.l}패`;
      return s.w + s.l + s.d === 0 ? (en ? 'No games yet' : '기록 없음') : `${body} · ${pct(s.rate)}`;
    },
    // Overview rows for every game with records, from stored data (default: current storage).
    // Records are from the human's side, so aiRate = human losses / (wins + losses) (the AI's win rate; draws left out).
    // rows sorted by aiRate desc (strongest-looking AI first), then games desc.
    // missing: ids in `catalog` with no records at all.
    overview(catalog = [], data = load()) {
      const rows = [];
      for (const game of Object.keys(data.games)) {
        const levels = data.games[game];
        const total = totals(levels);
        const n = total.w + total.l + total.d;
        if (!n) continue;
        const byLevel = {};
        for (const lv of OVERVIEW_LEVELS) {
          const t = levels[lv] || { w: 0, l: 0, d: 0 };
          byLevel[lv] = shape({ w: t.w, l: t.l, d: t.d });
        }
        rows.push({ game, levels: byLevel, total: shape(total), games: n, aiRate: total.w + total.l ? total.l / (total.w + total.l) : 0 });
      }
      rows.sort((a, b) => (b.aiRate - a.aiRate) || (b.games - a.games) || (a.game < b.game ? -1 : a.game > b.game ? 1 : 0));
      const seen = new Set(rows.map(r => r.game));
      return { rows, missing: catalog.filter(id => !seen.has(id)) };
    },
    levelLine(game, level, l) {
      const en = lang(l) === 'en';
      const s = Stats.get(game, level);
      if (!s.w && !s.l && !s.d) return en ? 'No games at this level yet' : '이 난이도 기록 없음';
      // draws are not wins or losses: they are left out of the rate and shown as their own count
      const wl = s.w + s.l, rate = wl ? s.w / wl : null;
      const rec = en ? `${s.w}W ${s.l}L ${s.d}D` : `${s.w}승 ${s.l}패 ${s.d}무`;
      return en ? `Win rate at this level ${pct(rate)} (${rec})` : `이 난이도 승률 ${pct(rate)} (${rec})`;
    },
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = Stats;
  else root.Stats = Stats;
})(typeof globalThis !== 'undefined' ? globalThis : this);
