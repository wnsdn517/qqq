// Languages: ko is the source text. Each language has a shared dictionary <lang>.json and, per game page,
// <game>.<lang>.json (the page names it with data-dict on its i18n.js script). A key missing in the chosen
// language falls back to English, then to the Korean source.
const LANGS = ['ko', 'en', 'ja', 'zh', 'es', 'fr', 'de', 'pt'];
const NAMES = { ko: '한국어', en: 'English', ja: '日本語', zh: '中文', es: 'Español', fr: 'Français', de: 'Deutsch', pt: 'Português' };
const SHORT = { ko: '한', en: 'EN', ja: '日', zh: '中', es: 'ES', fr: 'FR', de: 'DE', pt: 'PT' };
(() => {
  let lang = 'ko';
  try { lang = localStorage.getItem('qqq-lang') || ''; } catch {}
  if (!LANGS.includes(lang)) {
    const nav = (navigator.language || '').toLowerCase();
    lang = LANGS.find(l => l !== 'ko' && nav.startsWith(l)) || (/^ko/.test(nav) ? 'ko' : 'en');
  }
  const set = l => { try { localStorage.setItem('qqq-lang', l); } catch {} location.reload(); };
  const next = () => set(LANGS[(LANGS.indexOf(lang) + 1) % LANGS.length]);
  const api = { lang, set, next, names: NAMES, short: () => SHORT[lang], nextName: () => NAMES[LANGS[(LANGS.indexOf(lang) + 1) % LANGS.length]], t: s => s, ready: Promise.resolve() };
  window.I18n = api;
  if (lang === 'ko') return;
  document.documentElement.lang = lang;

  const HANGUL = /[가-힣]/;
  let exact = new Map(), tpls = [];
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function load(dict) {
    // fragments written as ' · hint' or 'result ·' also stand alone once a line is split at ' · '
    for (const [k, v] of Object.entries(dict)) {
      const bk = k.replace(/^·\s*|\s*·$/g, '');
      if (bk !== k && !(bk in dict)) dict[bk] = v.replace(/^·\s*|\s*·$/g, '');
    }
    for (const [k, v] of Object.entries(dict)) {
      if (/\{\d+\}/.test(k)) {
        const lit = k.replace(/\{\d+\}/g, '');
        if (!HANGUL.test(lit)) continue;   // a pure '{0} {1}' would swallow every line
        const order = [];
        // a slot glued to Korean text ('{0}수', '{0}번째') is a number or a short token, never Korean words
        const src = esc(k).replace(/\\{(\d+)\\}/g, (m, n, i, str) => {
          order.push(+n);
          const glued = /[가-힣]/.test(str[i + m.length] || '') || /[가-힣]/.test(str[i - 1] || '');
          return glued ? '([^\s\uac00-\ud7a3]+?)' : '(.+?)';
        });
        tpls.push({ re: new RegExp('^' + src + '$'), order, v, len: lit.length, dot: k.includes(' · ') });
      } else exact.set(k, v);
    }
    tpls.sort((a, b) => b.len - a.len);   // most specific first
  }
  function tpl(core, dotOnly) {
    for (const p of tpls) {
      if (dotOnly && !p.dot) continue;
      const m = core.match(p.re);
      if (!m) continue;
      const vals = {}; p.order.forEach((n, i) => { vals[n] = t(m[i + 1]); });
      return p.v.replace(/\{(\d+)\}/g, (_, n) => vals[n] ?? '');
    }
  }
  function t(s) {
    if (!s || !HANGUL.test(s)) return s;
    const lead = s.match(/^\s*/)[0], trail = s.match(/\s*$/)[0], core = s.trim();
    let r = exact.get(core);
    if (r === undefined && core.includes(' · ')) {
      // a line of parts joined by ' · ': a template made for the whole line, else part by part
      r = tpl(core, true);
      if (r === undefined) { const src = core.split(' · '), parts = src.map(t); if (parts.some((x, i) => x !== src[i])) r = parts.join(' · '); }
    }
    if (r === undefined) r = tpl(core, false);
    return r === undefined ? s : lead + r + trail;
  }
  api.t = t;

  const ATTRS = ['title', 'aria-label', 'placeholder', 'alt'];
  const skip = el => el && (el.closest('script, style, [data-no-i18n]'));
  function node(n) {
    if (n.nodeType === 3) {
      if (!HANGUL.test(n.data) || skip(n.parentElement)) return;
      const v = t(n.data); if (v !== n.data) n.data = v;
    } else if (n.nodeType === 1) {
      if (skip(n)) return;
      for (const a of ATTRS) { const v = n.getAttribute(a); if (v && HANGUL.test(v)) { const w = t(v); if (w !== v) n.setAttribute(a, w); } }
      const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
      let c; while ((c = w.nextNode())) {
        if (c.nodeType === 3) { if (HANGUL.test(c.data) && !skip(c.parentElement)) { const v = t(c.data); if (v !== c.data) c.data = v; } }
        else for (const a of ATTRS) { const v = c.getAttribute(a); if (v && HANGUL.test(v)) { const x = t(v); if (x !== v) c.setAttribute(a, x); } }
      }
    }
  }
  function run() {
    node(document.body);
    if (HANGUL.test(document.title)) document.title = t(document.title);
    new MutationObserver(ms => {
      for (const m of ms) {
        if (m.type === 'characterData') node(m.target);
        else if (m.type === 'attributes') node(m.target);
        else for (const a of m.addedNodes) node(a);
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }
  // dictionaries sit next to this script; the page's game dictionary comes from its data-dict attribute
  const script = document.currentScript;
  const base = (script && script.src) || location.href;
  const game = script && script.dataset.dict;
  const files = lang === 'en' ? [lang] : ['en', lang];   // English first, the chosen language overrides it
  const urls = [];
  for (const l of files) { urls.push(new URL(l + '.json', base)); if (game) urls.push(new URL(game + '.' + l + '.json', base)); }
  // hide Korean flashes until the dictionaries arrive (at most 1.5 s)
  const hide = document.createElement('style');
  hide.textContent = 'body{visibility:hidden}';
  document.head.appendChild(hide);
  const reveal = () => hide.remove();
  setTimeout(reveal, 1500);
  api.ready = Promise.all(urls.map(u => fetch(u).then(r => (r.ok ? r.json() : {})).catch(() => ({})))).then(ds => ds.forEach(load)).then(() => {
    const go = () => { run(); reveal(); };
    if (document.body) go(); else addEventListener('DOMContentLoaded', go, { once: true });
  });
})();
