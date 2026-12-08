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
  // language list: every language by its own name, so the choice is visible before it applies
  const menu = anchor => {
    const old = document.getElementById('langMenu');
    if (old) { old.remove(); return; }
    const box = document.createElement('div');
    box.id = 'langMenu';
    box.setAttribute('role', 'menu');
    box.dataset.noI18n = '';
    box.style.cssText = 'position:fixed;z-index:9999;background:#fff;color:#1d1d1f;border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.25);padding:6px;min-width:168px;font:600 15px/1.2 system-ui,sans-serif;';
    const r = anchor.getBoundingClientRect();
    box.style.top = (r.bottom + 6) + 'px';
    box.style.right = Math.max(8, innerWidth - r.right) + 'px';
    for (const l of LANGS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'menuitemradio');
      b.setAttribute('aria-checked', String(l === lang));
      b.textContent = NAMES[l] + (l === lang ? '  ✓' : '');
      b.style.cssText = 'display:block;width:100%;text-align:left;padding:10px 12px;border:0;border-radius:9px;font:inherit;color:inherit;cursor:pointer;background:' + (l === lang ? '#e8ecff' : 'transparent') + ';';
      b.onclick = () => set(l);
      box.appendChild(b);
    }
    document.body.appendChild(box);
    const close = e => {
      if (box.contains(e.target) || e.target === anchor) return;
      box.remove(); document.removeEventListener('pointerdown', close, true);
    };
    setTimeout(() => document.addEventListener('pointerdown', close, true), 0);
  };
  // auto-made player names are stored as Korean '{adjective}{noun}{number}'; show them in the chosen language
  const NICK_ADJ = ['빠른', '차분한', '용감한', '영리한', '조용한', '반짝이는', '느긋한', '단단한', '수줍은', '날랜', '엉뚱한', '든든한', '푸른', '붉은', '노란', '하얀', '검은', '졸린', '배고픈', '신나는', '당당한', '고요한', '명랑한', '꼼꼼한', '대담한', '새침한', '포근한', '쌩쌩한', '느린', '진지한', '장난꾸러기', '떠도는', '숨은', '웃는', '춤추는', '달리는', '잠든', '깜찍한', '듬직한', '날쌘'], NICK_NOUN = ['말', '돌', '벽', '별', '숲', '강', '새', '달', '여우', '고래', '토끼', '호랑이', '다람쥐', '펭귄', '부엉이', '수달', '고양이', '너구리', '사슴', '두루미', '해달', '곰', '늑대', '거북', '나비', '파도', '구름', '바람', '노을', '도토리', '감자', '고구마', '밤하늘', '여행자', '탐험가', '기사', '마법사', '도깨비', '용', '유령'];
  // a stored nickname is shown exactly as stored (never translated), whoever sees it
  const nick = n => n;
  // a new automatic nickname is written in the language it was made in, then stored as is
  const autoNick = num => {
    const a = NICK_ADJ[Math.floor(Math.random() * NICK_ADJ.length)], b = NICK_NOUN[Math.floor(Math.random() * NICK_NOUN.length)];
    return api.t(a) + ((lang === 'ja' || lang === 'zh') ? '' : ' ') + api.t(b) + num;
  };
  const api = { lang, set, next, menu, names: NAMES, short: () => SHORT[lang], nextName: () => NAMES[LANGS[(LANGS.indexOf(lang) + 1) % LANGS.length]], t: s => s, nick, autoNick, ready: Promise.resolve() };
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
