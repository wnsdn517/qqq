// Languages: ko is the source text. Each language has a common dictionary <lang>.json, per game page <game>.<lang>.json (the page names it
// with data-dict on its i18n.js script), and parts <part>.<lang>.json that belong to shared code: online, board, records, games (the lines
// of the home cards). The code that shows the texts of a part asks for it itself, before or after this file has loaded:
//   (window.I18N_NEED ||= []).push('online');
// So a page gets only what it uses, and a changed text brings only its own small file. tools/split-lang.py sorts texts into the parts.
// A key missing in the chosen language falls back to English, then to the Korean source.
const LANG_CODES = ['ko', 'en', 'ja', 'zh', 'es', 'fr', 'de', 'pt'];
const LANG_NAMES = { ko: '한국어', en: 'English', ja: '日本語', zh: '中文', es: 'Español', fr: 'Français', de: 'Deutsch', pt: 'Português' };
const LANG_SHORT = { ko: '한', en: 'EN', ja: '日', zh: '中', es: 'ES', fr: 'FR', de: 'DE', pt: 'PT' };
(() => {
  let lang = 'ko';
  try { lang = localStorage.getItem('qqq-lang') || ''; } catch {}
  if (!LANG_CODES.includes(lang)) {
    // the first visit. Some browsers put English first though the person reads something else ("en-US, ko-KR, ko, en"), so English is
    // taken only if nothing speaks for another language: the language of the browser itself, then in Korea Korean (the site's own), then where the clock is
    const code = v => LANG_CODES.find(l => String(v || '').toLowerCase().split('-')[0] === l), list = [...(navigator.languages || []), navigator.language].map(code).filter(Boolean);
    lang = list[0] || 'en';
    if (lang === 'en') {
      let o = {}; try { o = Intl.DateTimeFormat().resolvedOptions(); } catch {}
      const own = code(o.locale), zone = o.timeZone || '', near = { 'Asia/Tokyo': 'ja', 'Asia/Shanghai': 'zh', 'Asia/Taipei': 'zh', 'Asia/Hong_Kong': 'zh', 'Europe/Madrid': 'es', 'Europe/Paris': 'fr', 'Europe/Berlin': 'de', 'Europe/Vienna': 'de', 'Europe/Lisbon': 'pt', 'America/Sao_Paulo': 'pt', 'America/Mexico_City': 'es' }[zone];
      if (own && own !== 'en') lang = own; else if (zone === 'Asia/Seoul') lang = 'ko'; else if (near && list.includes(near)) lang = near;
    }
  }
  const set = l => { try { localStorage.setItem('qqq-lang', l); } catch {} location.reload(); };
  const next = () => set(LANG_CODES[(LANG_CODES.indexOf(lang) + 1) % LANG_CODES.length]);
  // language picker (Apple-style): press the globe, drag over a language, let go to choose it. A plain tap opens the
  // list and stays open; a tap on a language chooses it. The list uses the page's own colours (common.css variables),
  // grows out of the button, and its rows fan in one after another.
  const PICK_CSS = `
#langMenu{position:fixed;z-index:9999;min-width:200px;padding:6px;border-radius:var(--r-lg,16px);transform-origin:0 0;background:color-mix(in srgb,var(--surface) 90%,transparent);-webkit-backdrop-filter:blur(18px) saturate(1.5);backdrop-filter:blur(18px) saturate(1.5);border:1px solid var(--line);box-shadow:0 18px 40px -14px rgb(0 0 0 / .45);color:var(--ink);font:600 15px/1.2 system-ui,-apple-system,sans-serif;}
#langMenu.out{animation:lmClose .16s ease-in forwards}
#langMenu.drag button{transition:none}
[data-lang-anchor]{-webkit-touch-callout:none;-webkit-user-select:none;user-select:none;touch-action:none}
#langMenu button{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;padding:0 12px;border:0;border-radius:calc(var(--r-lg,16px) - 6px);background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;transition:background .14s,transform .14s;animation:lmRow .34s cubic-bezier(.2,.9,.25,1) backwards;animation-delay:calc(var(--i,0) * 24ms + 40ms)}
#langMenu button.hot{background:var(--p1-soft);transform:scale(1.025)}
#langMenu button:focus-visible{outline:2px solid var(--p1);outline-offset:-2px}
#langMenu .nm{flex:1;min-width:0;white-space:nowrap}
#langMenu .sh{font-size:12px;font-weight:800;letter-spacing:.04em;color:var(--dim)}
#langMenu .tk{width:16px;text-align:center;color:var(--p1);font-weight:800;opacity:0;transform:scale(.4);transition:opacity .18s,transform .22s cubic-bezier(.2,.9,.25,1.3)}
#langMenu button[aria-checked="true"] .tk{opacity:1;transform:none}
@keyframes lmOpen{from{opacity:0;transform:scale(.6) translateY(-8px)}to{opacity:1;transform:none}}
@keyframes lmClose{to{opacity:0;transform:scale(.92) translateY(-6px)}}
@keyframes lmRow{from{opacity:0;transform:translateX(10px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){#langMenu,#langMenu button,#langMenu.out{animation:none}}`;
  let pressed = null, pickerReady = false, lastPtr = 0;   // lastPtr: last pointer down/up, so a touch-made click never picks
  const menuBox = () => document.getElementById('langMenu');
  const rowAt = (x, y) => { const e = document.elementFromPoint(x, y); return e && e.closest ? e.closest('#langMenu button') : null; };
  const hot = b => { menuBox()?.querySelectorAll('button.hot').forEach(x => { if (x !== b) x.classList.remove('hot'); }); if (b) b.classList.add('hot'); };
  function closeMenu(now) {
    const box = menuBox(); if (!box) return;
    if (now) return box.remove();
    box.classList.add('out'); setTimeout(() => box.remove(), 170);
  }
  function openMenu(anchor) {
    closeMenu(true);
    if (!document.getElementById('langMenuCss')) { const s = document.createElement('style'); s.id = 'langMenuCss'; s.textContent = PICK_CSS; document.head.appendChild(s); }
    const box = document.createElement('div');
    box.id = 'langMenu'; box.setAttribute('role', 'menu'); box.dataset.noI18n = '';
    LANG_CODES.forEach((l, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.lang = l; b.setAttribute('role', 'menuitemradio');
      b.setAttribute('aria-checked', String(l === lang)); b.style.setProperty('--i', i);
      b.innerHTML = `<span class="tk" aria-hidden="true">✓</span><span class="nm">${LANG_NAMES[l]}</span><span class="sh">${LANG_SHORT[l]}</span>`;
      // keyboard activation only: a click that follows a pointer press (touch or mouse) never picks a language
      b.onclick = e => { if (e.detail === 0 && performance.now() - lastPtr > 700) set(l); };
      box.appendChild(b);
    });
    document.body.appendChild(box);
    const r = anchor.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight;
    const top = Math.round(r.bottom + 8), left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w));
    box.style.top = top + 'px';
    box.style.left = left + 'px';
    // the globe grows into the list: the panel starts as the button's box and expands to its place
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const sx = r.width / w, sy = r.height / h, dx = r.left - left, dy = r.top - top;
      box.animate([
        { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, borderRadius: `${r.height / 2}px`, opacity: .6 },
        { transform: 'none', borderRadius: '16px', opacity: 1 },
      ], { duration: 280, easing: 'cubic-bezier(.2,.9,.25,1.05)' });
    }
  }
  function armPicker() {
    if (pickerReady) return; pickerReady = true;
    addEventListener('pointermove', e => { if (pressed) { if (Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > (pressed.opened ? 14 : 6)) pressed.moved = true; hot(rowAt(e.clientX, e.clientY)); } }, { passive: true });
    const release = e => {
      if (!pressed) return;
      const p = pressed; pressed = null;
      menuBox()?.classList.remove('drag');
      // a plain tap on the globe keeps the list open; the list is still growing from the button here,
      // so a row under the tap point must not be picked by it
      // a tap on the globe (or a finger that wobbled a little) keeps the list open; a language is picked
      // only by a real drag that lasts past the opening animation
      if (p.opened && (!p.moved || performance.now() - p.t < 350)) return;
      const b = rowAt(e.clientX, e.clientY);
      if (b) { set(b.dataset.lang); return; }          // released on a language: choose it
      closeMenu();                                     // released elsewhere: close
    };
    addEventListener('pointerup', release);
    addEventListener('pointerdown', () => { lastPtr = performance.now(); }, true);
    addEventListener('pointerup', () => { lastPtr = performance.now(); }, true);
    addEventListener('pointercancel', release);        // the browser took the touch (e.g. long-press): same as a release
    addEventListener('pointerdown', e => {
      const row = menuBox() && e.target.closest('#langMenu button');
      if (row) { pressed = { x: e.clientX, y: e.clientY, moved: false, opened: false }; return; }   // a tap on a language: choose on release
      if (menuBox() && !e.target.closest('#langMenu') && !e.target.closest('[data-lang-anchor]')) closeMenu();
    }, true);
    addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });
  }
  // a picker button: press to open and drag onto a language; a tap opens it, a second tap on the button closes it
  const picker = anchor => {
    armPicker();
    anchor.dataset.langAnchor = '';
    // no long-press menu or text selection on the button; touch drags stay with the button (pointer capture)
    anchor.addEventListener('contextmenu', e => e.preventDefault());
    anchor.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      if (menuBox()) { closeMenu(); return; }
      try { anchor.setPointerCapture(e.pointerId); } catch {}
      openMenu(anchor);
      menuBox()?.classList.add('drag');
      pressed = { x: e.clientX, y: e.clientY, moved: false, opened: true, t: performance.now() };
    });
    anchor.addEventListener('click', e => { if (e.detail === 0) { if (menuBox()) closeMenu(); else openMenu(anchor); } });   // keyboard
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
  const api = { lang, set, next, menu: openMenu, picker, names: LANG_NAMES, short: () => LANG_SHORT[lang], nextName: () => LANG_NAMES[LANG_CODES[(LANG_CODES.indexOf(lang) + 1) % LANG_CODES.length]], t: s => s, nick, autoNick, ready: Promise.resolve() };
  window.I18n = api;
  if (lang === 'ko') return;
  document.documentElement.lang = lang;
  // The page's own list names Korean fonts first: they draw kanji in the Korean shape and lack some, so signs from two fonts stood side by side.
  const FONTS = { ja: "'Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Noto Sans JP', 'Noto Sans CJK JP', 'Yu Gothic', Meiryo, sans-serif", zh: "'PingFang SC', 'Microsoft YaHei UI', 'Microsoft YaHei', 'Noto Sans SC', 'Noto Sans CJK SC', sans-serif" };
  if (FONTS[lang]) { document.documentElement.style.setProperty('--font', FONTS[lang]); document.documentElement.style.lineBreak = 'strict'; }   // strict: no line begins with a lone 'ー'

  const HANGUL = /[가-힣]/;
  let exact = new Map(), tpls = [], pieces = new Map();   // pieces: halves of an 'A · B' line, for a page that shows them apart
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
          return glued ? '([^\\s\uac00-\ud7a3]+?)' : '(.+?)';
        });
        // the chosen language comes after English and takes its place, as in `exact`
        const p = { k, re: new RegExp('^' + src + '$'), order, v, len: lit.length, parts: k.split(' · ').length }, was = tpls.findIndex(x => x.k === k);
        if (was < 0) tpls.push(p); else tpls[was] = p;
      } else {
        exact.set(k, v);
        const ks = k.split(' · '), vs = v.split(' · '); if (ks.length > 1 && ks.length === vs.length) ks.forEach((x, i) => pieces.set(x, vs[i]));
      }
    }
    tpls.sort((a, b) => b.len - a.len);   // most specific first
  }
  // n: 0 any template, 1 any with ' · ', else only one with that many parts
  function tpl(core, n) {
    for (const p of tpls) {
      if (n && (p.parts < 2 || (n > 1 && p.parts !== n))) continue;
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
      // (one with fewer parts would swallow the rest in a slot: only when the parts alone leave Korean)
      const src = core.split(' · '); r = tpl(core, src.length);
      if (r === undefined) { const parts = src.map(t), line = parts.join(' · '); r = HANGUL.test(line) ? tpl(core, 1) ?? (line !== core ? line : undefined) : line; }
    }
    // '· hint' or 'result ·' written as a piece of its own: the words without the dot
    const dot = r === undefined && core.match(/^(·\s*)?(.*?)(\s*·)?$/s);
    if (dot && (dot[1] || dot[3])) { const w = t(dot[2]); if (w !== dot[2]) r = (dot[1] || '') + w + (dot[3] || ''); }
    if (r === undefined) r = tpl(core, 0) ?? pieces.get(core);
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
  // what is on the page, in the order it counts: common, parts, the game's own; a later one takes the place of an earlier one
  const dicts = new Map(), RANK = k => k === '' ? 0 : k === game ? 2 : 1, waiting = new Set(); let shown = false;
  const fetchAll = name => { if (dicts.has(name)) return; dicts.set(name, null);
    const p = Promise.all(files.map(l => fetch(new URL((name ? name + '.' : '') + l + '.json', base)).then(r => (r.ok ? r.json() : {})).catch(() => ({}))))
      .then(ds => { dicts.set(name, ds); waiting.delete(p); if (shown) { build(); node(document.body); } }); waiting.add(p); };
  function build() { exact = new Map(); tpls = []; pieces = new Map(); const l = [...dicts].filter(x => x[1]).sort((a, b) => RANK(a[0]) - RANK(b[0])); for (let i = 0; i < files.length; i++) for (const [, ds] of l) load(ds[i]); }
  // the parts asked for on this page last time are fetched at once, before the code that wants them has loaded
  const NKEY = 'qqq-i18n-parts', here = game || '-'; let past = {}; try { past = JSON.parse(localStorage.getItem(NKEY) || '{}') || {}; } catch {}
  const known = Array.isArray(past[here]) ? past[here].filter(x => /^[a-z]{1,16}$/.test(x)) : null, asked = new Set();
  const need = name => { if (!/^[a-z]{1,16}$/.test(name) || asked.has(name)) return; asked.add(name); fetchAll(name); if (!known?.includes(name)) try { past = JSON.parse(localStorage.getItem(NKEY) || '{}') || {}; past[here] = [...new Set([...(past[here] || []), ...asked])]; localStorage.setItem(NKEY, JSON.stringify(past)); } catch {} };
  fetchAll(''); if (game) fetchAll(game); known?.forEach(fetchAll); (window.I18N_NEED || []).forEach(need); window.I18N_NEED = { push: need };
  // hide Korean flashes until the dictionaries arrive (at most 1.5 s)
  const hide = document.createElement('style');
  hide.textContent = 'body{visibility:hidden}';
  document.head.appendChild(hide);
  const reveal = () => hide.remove();
  setTimeout(reveal, 1500);
  // Offline: every page registers the service worker (it keeps the site on the device) and tells it the files the page
  // came with and the language, so that these are kept too and the page works without a network.
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    addEventListener('load', () => {
      navigator.serviceWorker.register(new URL('sw.js', base), { scope: new URL('./', base).pathname })
        .then(() => navigator.serviceWorker.ready)
        .then(r => { if (r.active) r.active.postMessage({ lang, used: [location.href, ...performance.getEntriesByType('resource').map(x => x.name)].filter(u => u.startsWith(location.origin)) }); })
        .catch(() => {});
    });
  }
  // the first time on a page nobody knows its parts yet: wait until its code has loaded and has asked for them
  const parsed = new Promise(ok => document.readyState === 'loading' ? addEventListener('DOMContentLoaded', ok, { once: true }) : ok());
  const settled = async () => { while (waiting.size) await Promise.all(waiting); };
  api.ready = (known ? settled() : parsed.then(settled)).then(() => {
    build();
    const go = () => { shown = true; run(); reveal(); };
    if (document.body) go(); else addEventListener('DOMContentLoaded', go, { once: true });
  });
})();
