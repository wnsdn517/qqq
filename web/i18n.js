// Language: Korean is the source text of every page. For other languages the
// page is translated in place: text nodes and a few attributes are looked up in
// a dictionary (exact text first, then templates with {0}, {1} slots), and a
// MutationObserver keeps translating whatever the game writes later.
//
//   I18n.lang          'ko' | 'en'
//   I18n.set(lang)     switch and reload
//   I18n.t(text)       translate one string (returns it unchanged when unknown)
(() => {
  let lang = 'ko';
  try { lang = localStorage.getItem('qqq-lang') || ''; } catch {}
  if (lang !== 'ko' && lang !== 'en') lang = /^ko\b/i.test(navigator.language || '') ? 'ko' : 'en';
  const set = l => { try { localStorage.setItem('qqq-lang', l); } catch {} location.reload(); };
  const api = { lang, set, t: s => s, ready: Promise.resolve() };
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
  // the dictionary sits next to this script; pages are one level down (../en.json) or at the root (./en.json)
  const src = document.currentScript && document.currentScript.src;
  const url = new URL(lang + '.json', src || location.href);
  // a page may bring its own strings: <script src="../i18n.js" data-extra="yacht.en.json"> (merged after the shared file)
  const extra = document.currentScript && document.currentScript.getAttribute('data-extra');
  const read = u => fetch(u).then(r => r.json()).catch(() => ({}));
  // hide Korean flashes until the dictionary arrives (at most 1.5 s)
  const hide = document.createElement('style');
  hide.textContent = 'body{visibility:hidden}';
  document.head.appendChild(hide);
  const reveal = () => hide.remove();
  setTimeout(reveal, 1500);
  api.ready = Promise.all([read(url), extra ? read(new URL(extra, src || location.href)) : {}]).then(([a, b]) => load(Object.assign({}, a, b))).catch(() => {}).then(() => {
    const go = () => { run(); reveal(); };
    if (document.body) go(); else addEventListener('DOMContentLoaded', go, { once: true });
  });
})();
