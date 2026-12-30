/* What the pages of the new look (Quoridor and the stage games) share around the board: a choice that slides to where it was
   made, the lobby's card that glides from one set of choices to the next, the settings, and on a phone the record as a sheet from below.
     UI.phone({verdict, refit})                  phones: the outlook and the player of past positions stand under the board. verdict: the line about the
                                                 outlook comes along; refit(): something around the board came or went
     UI.prefs({scene, draw, ...})                환경 설정, opened from the header by gear(); -> {button(name, icon, run), gear()}
     UI.menu(title, ways, text)                  a question with a few big answers; UI.newGame / UI.record: the two of them every page has
     UI.prize(text, prize, name)                 under the words of a result: the wins in a row (Records.prize); name: who was beaten
     UI.rgb(css)                                 a colour as [r, g, b] from 0 to 1
     UI.hand({board, at, tap, wake, brush})             the hand over the lit table: its light, and the turning of the table before and after a game
     UI.dawn(w, night)                           the lamp is lit, w from 0 to 1 */
(() => {
  'use strict';
  const $ = id => document.getElementById(id), root = document.documentElement, still = matchMedia('(prefers-reduced-motion: reduce)'), small = matchMedia('(max-width: 899px)');
  const icon = (d, w = 1.9) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  // any css colour, a variable too, as three numbers from 0 to 1: for what is drawn by the graphics card
  const probe = document.createElement('i'); probe.hidden = true;
  function rgb(css) {
    if (!probe.isConnected) document.body.append(probe); probe.style.color = `color-mix(in srgb, ${css}, ${css})`;
    const s = getComputedStyle(probe).color, m = s.match(/-?[\d.]+(?:e-?\d+)?/g).slice(0, 3).map(Number); return m.map(v => Math.min(1, Math.max(0, s.startsWith('rgb') ? v/255 : v)));
  }
  const sky = () => { const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = '#' + rgb('var(--bg)').map(v => Math.round(v*255).toString(16).padStart(2, '0')).join(''); };      // the browser's own bar goes with the page
  const tick = () => { try { Fx.sound.play('pick'); if (matchMedia('(pointer: coarse)').matches) navigator.vibrate?.(5); } catch { } };

  // ---------- a choice of a few: the patch behind the chosen one (::after, quoridor.css) starts where it last lay ----------
  const SEG = '.seg, .tabs, .ol-fseg', ON = { 'aria-pressed': 1, 'aria-selected': 1 };
  function slide(from, to) {
    const a = from.getBoundingClientRect(), b = to.getBoundingClientRect(); if (still.matches || !a.width || !b.width || !to.animate) return;
    to.animate([{ transform: `translateX(${a.left - b.left}px) scaleX(${a.width/b.width})` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.22,1,.3,1)', pseudoElement: '::after' });
  }
  function thumbs() {
    new MutationObserver(list => {
      const went = new Map(), came = new Map();
      for (const m of list) { const b = m.target, box = b.parentElement; if (!box?.matches(SEG)) continue; const is = b.getAttribute(m.attributeName) === 'true', was = m.oldValue === 'true'; if (was && !is) went.set(box, b); else if (is && !was) came.set(box, b); }
      for (const [box, to] of came) if (went.has(box)) slide(went.get(box), to);
    }).observe(document.body, { attributes: true, subtree: true, attributeOldValue: true, attributeFilter: Object.keys(ON) });
    // held down, the finger takes the choice along
    let box = null, id = 0, last = null;
    document.addEventListener('pointerdown', e => { const b = e.target.closest?.('.seg button, .ol-fseg button'); box = b && !e.button ? b.parentElement : null; last = b; id = e.pointerId; }, { passive: true });
    document.addEventListener('pointermove', e => {
      if (!box || e.pointerId !== id) return; if (e.pointerType === 'mouse' && !e.buttons) { box = null; return; }
      const b = document.elementFromPoint(e.clientX, e.clientY)?.closest('button'); if (b && b !== last && b.parentElement === box && !b.disabled) { last = b; b.click(); }
    }, { passive: true });
    for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, () => { box = null; }, { passive: true });
  }

  // ---------- the lobby's card ----------
  // On a phone the card at the bottom is as tall as what is in it, and the board gets the rest (--hero); where that would leave the board too little, the text
  // about the opponent folds to its first line, and a tap opens it. Beside the board (wide screens) the card keeps its upper edge, so the tabs stay under the mouse.
  // The page only shows and hides rows. Whatever changed, each row glides from where it stood to where it stands now, what went leaves from its old place, and
  // what came slips in from the side it was asked for: a tab to the right brings its rows from the right.
  const GLIDE = 420, SOFT = 'cubic-bezier(.22,1,.36,1)';
  function lobby() {
    const free = $('lobbyFree'), rail = document.querySelector('.rail'), info = $('foeInfo'), body = document.body, title = document.querySelector('.app > header > h1'); if (!free || !rail) return;
    const side = matchMedia('(min-width: 540px) and (max-height: 520px) and (orientation: landscape)'), box = rail.querySelector('.controls'), seen = e => !!e?.offsetHeight;
    let hero = null, card = null, open = false, touched = false, was = null;
    const rows = () => [...rail.querySelectorAll('.mode-pick, .prep-page > *, #olIdle > *, #olRoom > *, .ol-state')].filter(e => seen(e) && !e.closest('.ghost'));
    const place = e => { let x = 0, y = -(e.closest('.controls, .online-panel')?.scrollTop || 0); for (let p = e; p && p !== rail; p = p.offsetParent) { x += p.offsetLeft; y += p.offsetTop; } return { x, y, w: e.offsetWidth, h: e.offsetHeight, said: [...e.querySelectorAll('.seg button')].map(b => b.textContent) }; };
    const tall = p => { if (!seen(p)) return 0; const l = [...p.children].filter(seen).at(-1); return Math.max(p.offsetHeight, l ? l.offsetTop + l.offsetHeight - (l.offsetParent === p ? 0 : p.offsetTop) + parseFloat(getComputedStyle(p).paddingBottom) : 0); };      // with all that is in it, though rows are on their way
    const loose = p => { if (small.matches || !p || tall(p) > p.offsetHeight + 1) return; p.style.overflow = 'visible'; clearTimeout(p._t); p._t = setTimeout(() => { p.style.overflow = ''; }, GLIDE + 200); };      // rows on their way pass its lower edge without a scroll bar
    const shift = (e, pseudo) => new DOMMatrix(getComputedStyle(e, pseudo).transform).f;      // still on its way from an earlier change
    const glide = (e, y, pseudoElement) => { if (Math.abs(y) > .5) e.animate([{ transform: `translateY(${y}px)` }, { transform: 'none' }], { duration: GLIDE, easing: SOFT, pseudoElement }); };

    function fit() {
      const fold = on => info?.classList.toggle('fold', on); fold(false);
      const need = small.matches && !!info && !!info.offsetParent && (side.matches ? box.scrollHeight > box.clientHeight + 1 : rail.offsetTop < innerHeight*.36);
      if (info) {
        info.classList.toggle('tap', need); fold(need && !open);
        if (need) { info.setAttribute('role', 'button'); info.tabIndex = 0; info.setAttribute('aria-expanded', open); } else for (const a of ['role', 'tabindex', 'aria-expanded']) info.removeAttribute(a);
      }
      if (!small.matches) {
        const h = [...rail.children].reduce((n, e) => n + (e.matches('.ghost') ? 0 : tall(e.id === 'onlineSlot' ? e.firstElementChild : e)), 0), room = innerHeight - 20;
        card = Math.max(76, Math.min(card ?? 76 + (room - 76 - h)/2, room - h)); body.style.setProperty('--card-top', Math.round(card) + 'px');
      }
      if (!small.matches || side.matches) { body.style.removeProperty('--hero'); hero = null; return; }
      const top = rail.offsetTop; if (top === hero) return;
      hero = top; body.style.setProperty('--hero', top + 'px'); window.Boot?.hero(top); window.StageScene?.refit();
    }
    function settle() {
      if (!body.classList.contains('setup')) { was = null; return; }
      const last = was, calm = still.matches || document.hidden || !touched, tabs = [...rail.querySelectorAll('.mode-pick .tabs button')], old = last && !calm ? copies([...last.at].filter(([e]) => !seen(e))) : []; fit();
      was = { top: rail.offsetTop, h: rail.offsetHeight, title: title.offsetTop, at: new Map(rows().map(e => [e, place(e)])), tab: tabs.findIndex(b => b.getAttribute('aria-selected') === 'true'), deep: +(seen($('prepDetail')) || seen($('olRoom'))) };
      const now = was; mo.takeRecords();
      if (!last) { if (!calm && body.classList.contains('setup-in')) loose(seen(box) ? box : null), [...now.at.keys()].forEach((e, i) => e.animate([{ opacity: 0, transform: 'translateY(20px)' }, { opacity: 1, transform: 'none' }], { duration: 480, delay: 130 + i*38, easing: SOFT, fill: 'backwards' })); return; }
      if (calm || !old.length && now.top === last.top && now.h === last.h && now.at.size === last.at.size && [...now.at].every(([e, p]) => { const q = last.at.get(e); return q && q.y === p.y && q.h === p.h && q.said.join() === p.said.join(); })) return;      // nothing moved: what is on its way goes on
      const dir = Math.sign(now.tab - last.tab) || Math.sign(now.deep - last.deep), up = last.top - now.top + (small.matches ? shift(rail, '::before') : 0), low = now.top + now.h - last.top - last.h, panel = seen(box) ? box : rail.querySelector('.online-panel'); let k = 0;
      if (small.matches) { glide(rail, up, '::before'); if (now.title !== last.title) glide(title, last.title - now.title + shift(title)); }
      else if (Math.abs(up) + Math.abs(low) > .5) rail.animate([{ inset: `${up}px 0 ${low}px` }, { inset: 0 }], { duration: GLIDE, easing: SOFT, pseudoElement: '::before' });
      if (panel && (up > .5 || low > .5)) panel.animate([{ clipPath: `inset(${Math.max(0, up)}px 0 ${small.matches ? 0 : Math.max(0, low)}px)` }, { clipPath: 'inset(0)' }], { duration: GLIDE, easing: SOFT });      // the card opens over what is new in it
      for (const [e, p] of now.at) {
        const q = last.at.get(e); if (!q) { e.animate([{ opacity: 0, transform: `translateX(${dir*26}px)` }, { opacity: 1, transform: 'none' }], { duration: 380, delay: 90 + 32*k++, easing: SOFT, fill: 'backwards' }); continue; }
        glide(e, last.top + q.y - now.top - p.y + shift(e)); if (p.h > q.h + 1) e.animate([{ clipPath: `inset(0 -9px ${p.h - q.h}px)` }, { clipPath: 'inset(0 -9px)' }], { duration: GLIDE, easing: SOFT });
        e.querySelectorAll('.seg button').forEach((b, i) => { if (q.said[i] !== undefined && q.said[i] !== p.said[i]) b.animate([{ color: 'transparent' }, {}], { duration: 300, easing: 'ease-out' }); });
      }
      // what went fades quickly at its old place, under the tabs where they come down over it
      for (const g of rail.querySelectorAll('.ghost')) if (old.length) g.remove(); else g.style.top = parseFloat(g.style.top) + last.top - now.top + 'px';
      const lid = rail.querySelector('.mode-pick').offsetHeight, cut = y => ({ clipPath: `inset(${y}px 0 0)` });
      for (const g of old) {
        g.style.top = last.top - now.top + 'px'; g.style.height = last.h + 'px'; rail.append(g); g.animate([cut(lid), cut(lid + Math.max(0, -up))], { duration: GLIDE, easing: SOFT, fill: 'forwards' });
        g.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${-dir*18}px)` }], { duration: 130, easing: 'cubic-bezier(.2,.2,.6,1)', fill: 'forwards' }).onfinish = () => g.remove();
      }
      loose(panel);
      mo.takeRecords();
    }
    // rows that went, once more at their old place: each in copies of what it stood in, so it looks as it did
    const copies = gone => [...new Set(gone.map(([e]) => [...rail.children].find(c => c.contains(e))))].filter(Boolean).map(top => {
      const g = top.cloneNode(false); g.classList.add('ghost'); g.setAttribute('aria-hidden', 'true'); g.inert = true;
      for (const [e, p] of gone) {
        if (!top.contains(e)) continue; let c = e.cloneNode(true); c.hidden = false; c.style.cssText += `; position: absolute; margin: 0; left: ${p.x}px; top: ${p.y}px; width: ${p.w}px; height: ${p.h}px; bottom: auto`;
        for (let a = e.parentElement; a && a !== top; a = a.parentElement) { const w = a.cloneNode(false); w.hidden = false; w.append(c); c = w; } g.append(c);
      }
      return g;
    });
    const mo = new MutationObserver(settle); mo.observe(rail, { attributes: true, attributeFilter: ['hidden', 'class', 'aria-selected'], childList: true, characterData: true, subtree: true }); mo.observe(body, { attributes: true, attributeFilter: ['class'] });
    const turn = () => { if (info.classList.contains('tap')) { open = !open; settle(); } };
    if (info) { info.addEventListener('click', turn); info.addEventListener('keydown', e => { if (e.target === info && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); turn(); } }); }
    for (const t of ['pointerdown', 'keydown']) addEventListener(t, () => { touched = true; }, { once: true, capture: true });
    addEventListener('resize', () => { was = card = null; settle(); }); new ResizeObserver(settle).observe(rail); settle();
  }

  // 무르기 against the AI: three in a game, so that a good move is thought of rather than tried out. The button says how many are left; -> that number
  const UNDOS = 3;
  function undos(b, ai) {
    const left = ai ? Math.max(0, UNDOS - Records.undos.length) : Infinity; let t = b.querySelector('.left'); if (!t) { t = document.createElement('i'); t.className = 'left'; t.dataset.noI18n = ''; b.append(t); }
    t.hidden = left === Infinity; if (ai && t.textContent !== String(left)) t.textContent = left; return left;
  }

  // ---------- phones ----------
  function phone({ verdict, refit }) {
    const body = document.body, game = document.querySelector('.game'), bar = document.querySelector('.toolbar'), rail = document.querySelector('.rail'), panel = $('evalPanel'), odds = $('odds'), graph = $('winGraph'), viewer = $('viewer'), said = $('winVerdict'); if (!bar) return;
    const seats = [...document.querySelectorAll('.seat-bar')]; for (const b of seats) b.addEventListener('click', e => { const on = b.dataset.ask === undefined && !e.target.closest('.seat-ai'); for (const s of seats) delete s.dataset.ask; if (on) b.dataset.ask = ''; });      // a press on a side shows its AI button (.seat-ai)
    const log = document.createElement('button'); log.type = 'button'; log.className = 'btn tb'; log.id = 'logBtn'; log.textContent = '기보'; bar.append(log);
    const sheet = on => { body.classList.toggle('sheet-open', on); if (on) { const l = $('moveList'), c = l.querySelector('[aria-current]'); l.scrollTop = c ? c.offsetTop - l.clientHeight/2 : l.scrollHeight; } };
    const put = () => {
      if (small.matches) { for (const e of [odds, verdict && said, graph, viewer]) if (e) game.insertBefore(e, bar); }
      else { if (panel) { if (verdict) panel.firstElementChild.append(said); panel.append(odds, graph); } rail.insertBefore(viewer, rail.querySelector('.records')); sheet(false); }
    };
    fit(); talk(); log.onclick = $('vwLog').onclick = $('resLog').onclick = () => sheet(true); $('sheetBg').onclick = () => sheet(false);
    rail.addEventListener('click', e => { if (body.classList.contains('sheet-open') && e.target.closest('.mv')) sheet(false); });
    Fx.pull(rail, { when: () => small.matches && body.classList.contains('sheet-open'), bg: $('sheetBg'), close: () => sheet(false) });
    addEventListener('keydown', e => { if (e.key === 'Escape') sheet(false); }); small.addEventListener('change', put); put();
    const ro = new ResizeObserver(() => refit()); for (const e of game.children) ro.observe(e);      // a card that comes or goes moves the board without changing its size
  }

  // ---------- 환경 설정: how this device shows the game ----------
  // scene: the lit table (StageScene); draw(): show the page anew; recolor(): the outlook bar reads its colours again; pref(key) / set(key, on): what is kept
  // for all games (outlook, coord, above); coords: the board has letters; above: true when the game can be seen from straight above
  function prefs({ scene, draw, recolor, pref, set, coords, above }) {
    const acts = document.querySelector('.hdr-acts'); if (!acts || !window.Fx) return null;
    const dlg = Fx.dialog('환경 설정', { cls: 'dlg-prefs' }), marks = [], paint = () => { for (const f of marks) f(); };
    const button = (name, d, run) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'hbtn'; b.title = name; b.setAttribute('aria-label', name); b.innerHTML = icon(d); b.onclick = run; acts.append(b); return b; };
    const row = (label, more, ctl) => { const r = document.createElement(ctl.type === 'checkbox' ? 'label' : 'div'), t = document.createElement('span'); r.className = 'knob sw'; t.textContent = label; if (more) { const m = document.createElement('small'); m.textContent = more; t.append(m); } r.append(t, ctl); dlg.body.append(r); };
    const sw = (label, more, get, put) => { const c = document.createElement('input'); c.type = 'checkbox'; c.setAttribute('role', 'switch'); c.onchange = () => { put(c.checked); paint(); tick(); }; marks.push(() => { c.checked = get(); }); row(label, more, c); };
    const seg = document.createElement('div'); seg.className = 'seg';
    for (const [v, t] of [['dark', '밤'], ['light', '낮'], ['auto', '자동']]) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = t; seg.append(b); marks.push(() => b.setAttribute('aria-pressed', (root.dataset.theme || 'auto') === v));
      b.onclick = () => { try { localStorage.setItem('qqq-q-theme', v); } catch { } if (v === 'auto') delete root.dataset.theme; else root.dataset.theme = v; sky(); scene.repaint(); draw(); setTimeout(recolor, 30); paint(); tick(); };
    }
    row('화면', '', seg); if (!scene.flat) sw('입체 효과', '빛과 그림자로 판을 그려요. 화면이 느리면 끄세요', () => scene.active, v => { scene.enable(v); draw(); });
    if (above) sw('위에서 보기', '말이 서로 가리지 않게 똑바로 내려다봐요', () => pref('above'), v => set('above', v));
    if (pref) sw('형세 보기', '지금 누가 앞서는지와 실수를 보여줘요', () => pref('outlook'), v => set('outlook', v));
    sw('힌트 보기', '둘 수 있는 곳과 위험한 자리를 판에 표시해요', () => Fx.hints.on, v => { if (set) set('hint', v); else Fx.hints.set(v); Fx.hints.paint(); draw(); }); if (coords) sw('좌표 보기', '', () => pref('coord'), v => set('coord', v)); sw('소리', '', () => Fx.sound.on, v => Fx.sound.set(v));
    const lang = document.createElement('select'); lang.dataset.noI18n = ''; lang.setAttribute('aria-label', '언어'); for (const [k, n] of Object.entries(I18n.names)) lang.add(new Option(n, k, false, k === I18n.lang)); lang.onchange = () => I18n.set(lang.value); row('언어', '', lang);
    document.querySelector('.rail').addEventListener('click', e => { if (document.body.classList.contains('setup') && e.target.closest('.foe, .seg button, .tabs button, .prep-more, .prep-back')) tick(); });
    for (const [id, k] of [['undoBtn', 'Z'], ['rotateBtn', 'R'], ['newBtn', 'N']]) if ($(id)) $(id).dataset.key = k;      // their keys, shown on hover
    const open = () => { paint(); dlg.open(); };
    return { button, gear() { button('환경 설정', '<path d="M4 7.5h9M18.5 7.5H20M4 16.5h1.5M11 16.5h9"/><circle cx="15.7" cy="7.5" r="2.6"/><circle cx="8.2" cy="16.5" r="2.6"/>', open).dataset.k = 'gear';
      // on a phone one button stands for all of them; the list is made anew each time, since a page may add a button later
      const menu = Fx.dialog('메뉴', { cls: 'dlg-menu' }), m = button('메뉴', '<path d="M5 7.500h14M5 12h14M5 16.500h14"/>', () => { const box = document.createElement('div'); box.className = 'menu-list'; for (const b of acts.children) { if (b === m || !b.classList.contains('hbtn') || b.hidden || b.hasAttribute('aria-pressed')) continue; const c = document.createElement('button'); c.type = 'button'; c.append(b.querySelector('svg').cloneNode(true), document.createTextNode(b.title || b.getAttribute('aria-label'))); c.onclick = () => { menu.close(); b.click(); }; box.append(c); } menu.body.replaceChildren(box); menu.open(); });
      m.classList.add('hdr-menu'); acts.classList.add('one'); } };
  }

  // ---------- a question with a few big answers ----------
  // ways: [{icon, head, small, run, blue: the likely one, bad: it cannot be undone, wait: run() gives a promise and the question stays until then}]
  function menu(title, ways, text) {
    const d = Fx.dialog(title, { cls: 'dlg-small dlg-new', once: true }), T = x => window.I18n?.t ? I18n.t(x) : x, el = (tag, cls, words) => { const e = document.createElement(tag); if (cls) e.className = cls; if (words) e.textContent = T(words); return e; };
    if (text) d.body.append(el('p', 'dlg-text', text));
    for (const w of ways) {
      const b = el('button', 'new-way' + (w.blue ? ' blue' : w.bad ? ' bad' : '')), i = el('i'), t = el('span'); b.type = 'button'; i.innerHTML = icon(w.icon, 2.1); t.append(el('b', '', w.head), el('small', '', w.small)); b.append(i, t); d.body.append(b);
      b.onclick = () => { if (w.wait) { b.disabled = true; w.run().finally(d.close); } else { d.close(); w.run(); } };
    }
    d.open(); return d;
  }
  // 새 게임 asks where to: the same opponent again at once, or the settings. foe: its name; lost: a game is still running
  const newGame = ({ foe, lost, again, other }) => menu('새 게임', [
    { blue: true, icon: '<path d="M4.5 12a7.5 7.5 0 1 1 2.3 5.4"/><path d="M4 20v-4.5h4.5"/>', head: foe ? `${foe}, 한 판 더` : '같은 설정으로 다시', small: '바로 시작해요', run: again },
    { icon: '<circle cx="9" cy="8.5" r="3.3"/><path d="M3 19c.6-3.3 3-5 6-5s5.4 1.7 6 5"/><path d="M15.500 5.500a3.200 3.200 0 0 1 0 6M17.500 14.300c1.900.7 3.100 2.200 3.500 4.700"/>', head: foe ? '상대나 난이도 바꾸기' : '설정 바꾸기', small: '로비로 나가요', run: other },
  ], lost && '지금 두던 판은 사라져요.');
  // a running game is in the way of what was chosen (another tab of the lobby)
  const dropGame = run => menu('새 게임을 시작할까요?', [
    { blue: true, icon: '<path d="M7 6.500v11M17 6.500v11"/>', head: '계속하기', small: '두던 판으로 돌아가요', run() { } },
    { icon: '<path d="M4.5 12a7.5 7.5 0 1 1 2.3 5.4"/><path d="M4 20v-4.5h4.5"/>', head: '새 게임', small: '진행 중인 판은 사라져요.', run },
  ]);
  // a running game has to be given up before a new one; winner: its name, for two at one board
  const giveUp = (run, winner) => Fx.ask({ title: '기권할까요?', body: winner ? `${winner} 승리` : '이 판은 상대의 승리로 끝나요.', cancel: '계속 두기', ok: '기권', confirm: run });
  // the headline of a result stays on one line: in some languages it is wider than the room beside the buttons, then it gets smaller (very long ones may break)
  function fit() {
    const t = $('statusText'); if (!t || !window.ResizeObserver) return; let was = null;
    const size = new ResizeObserver(() => { const h = was; if (!h?.isConnected) return; h.style.cssText = ''; if (!h.closest('.result')) return; h.style.width = 'max-content'; h.style.whiteSpace = 'nowrap'; const k = (t.clientWidth - 2)/h.offsetWidth; if (k < .6) h.style.cssText = ''; else if (k < 1) h.style.fontSize = Math.floor(parseFloat(getComputedStyle(h).fontSize)*k*2)/2 + 'px'; });
    const look = () => { const h = t.querySelector(':scope > b'); if (h === was) return; size.disconnect(); was = h; if (h) { size.observe(h); size.observe(t); } }; new MutationObserver(look).observe(t, { childList: true }); look();
  }
  // what can be done with a saved game
  const TALK = '<path d="M12 4.500c-4.700 0-8 2.900-8 6.700 0 2.200 1.100 4.100 2.900 5.300L6.500 20l3.700-2.200c.600.100 1.200.100 1.800.100 4.700 0 8-2.900 8-6.700s-3.300-6.700-8-6.700z"/>';
  const ways = rec => [
    { blue: true, icon: TALK, head: '채팅에 보내기', small: '채팅에서 바로 이 판을 볼 수 있어요', wait: true, run: () => RecordList.toChat(rec) },
    { icon: '<path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1"/>', head: '링크 보내기', small: '링크를 받은 사람은 이 판을 볼 수 있어요', wait: true, run: () => RecordList.share(rec) },
  ], record = (title, rec, del) => menu(title, [
    ...ways(rec),
    { icon: '<path d="M5 7.500h14M9.500 7.500V5h5v2.500M7 7.500l.800 11.500h8.400L17 7.500"/>', head: '이 기록 지우기', small: '지운 기록은 되돌릴 수 없어요', bad: true, run: del },
  ]);

  const SHARE = '<path d="M12 14.500V4M8 7.500L12 3.500l4 4M7 11H5.500v9h13v-9H17"/>', pass = rec => menu('이 판 공유하기', ways(rec));
  // a finished game on the page can be given to others, through a question where to: over the list of moves, in the bar of the viewer and on the card of the result
  function talk() {
    const all = [['copyMoves', 'moves-copy', 'beforebegin'], ['vwX', 'vw-x', 'beforebegin'], ['resLog', 'res-log', 'afterend']].flatMap(([at, cls, where]) => {
      const n = $(at); if (!n) return []; const b = document.createElement('button'); b.type = 'button'; b.className = cls + ' to-chat'; b.title = '공유'; b.setAttribute('aria-label', '공유'); b.innerHTML = icon(SHARE, 1.9); b.hidden = true; n.insertAdjacentElement(where, b);
      b.onclick = () => { const r = Records.here(); if (r) pass(r); }; return [b];
    });
    const look = () => { const on = !!Records.here(); for (const b of all) b.hidden = !on; }; document.addEventListener('movelist:render', look); addEventListener('hashchange', look); look();
  }

  // ---------- the hand over the lit table (stage-scene.js) ----------
  // at(): {on, name: 'lobby' | 'play' | 'end', tilt: the camera's, up: the board stands upright, eye: {m: its turn, x y f h} or null, px: canvas pixels to one of css, mine: may the player move}
  // tap([x, y], side): the table was tapped before a game, side: -1 left .. 1 right; wake(): there is something to draw
  // The near side of the table goes with the finger, wherever it was taken; on an upright one that is its front
  // The table itself stands firm in play; turned by hand it goes with the finger and never leans or swings back: what gives way to a hard turn (fling) or a hard rub (brush) is the pieces
  // What comes back: px, py: that lean (turned about the upright and the level axis of the screen); yaw, lean, drift: how far the table is turned by hand and turns on after the end; sx, sy: the mouse, softly; a: how strong the light is
  function hand({ board, at, tap, wake, brush, fling }) {
    const H = { x: 0, y: 0, r: 74, a: 0, yaw: 0, lean: 0, v: 0, drift: 0, held: null, sx: 0, sy: 0, px: 0, py: 0 }, now = () => performance.now(), free = $('lobbyFree'), HALF = 262;
    const SWING = .0165, HARD = .0048, WHIRL = .0065; let qx = 0, qy = 0, rub = null, trail = [];
    // a hard rub over the pieces: as fast as the whole board in a fifth of a second, and a third of it long at least. A tap, a drag, a light touch do nothing. brush(from, to, how hard) -> were there any
    const rubs = (e, q) => {
      const t = now(), w = board.getBoundingClientRect().width || 1, p = under(e), r = rub; if (!r || !p || !brush || q.grip || still.matches) { trail = p ? [[t, p]] : []; rub = { x: e.clientX, y: e.clientY, t, p, v: 0, way: r?.way || 0 }; return; }
      const dt = t - r.t, d = Math.hypot(e.clientX - r.x, e.clientY - r.y)/w; if (dt < 7) return; const v = dt > 90 ? 0 : r.v*.4 + d/dt*.6, way = r.way + d; rub = { x: e.clientX, y: e.clientY, t, p, v, way }; trail = trail.filter(z => t - z[0] < 150); trail.push([t, p]);
      if (v > HARD && way > .32 && r.p) { const k = Math.min(1, (v/HARD - 1)/1.4), way1 = H.rubbing || trail.length < 2 ? [r.p, p] : trail.map(z => z[1]); let any = false; for (let i = 1; i < way1.length; i++) if (brush(way1[i - 1], way1[i], k)) any = true; if (any) { H.rubbing = true; wake(); } }      // the first time from where it began
    };
    let mx = 0, my = 0, tx = 0, ty = 0, to = 0, down = false, touch = false, seen = 0, no = -1e9, moved = false, freed = 0;
    function under(e) {      // the spot of the table under the pointer
      const { eye, px } = at(); if (!eye) return null; const { m, x, y, f, h } = eye, a = (e.clientX*px - x)/f, b = (e.clientY*px - y)/f;
      const d = [0, 1, 2].map(i => m[i]*a + m[3 + i]*b - m[6 + i]), k = -m[8]*h/d[2], X = m[6]*h + d[0]*k, Y = m[7]*h + d[1]*k; return k > 0 && Math.max(Math.abs(X), Math.abs(Y)) < HALF + 8 ? [X, Y] : null;
    }
    const light = (e, a) => { const p = still.matches ? null : under(e); if (!p) { to = 0; return; } if (H.a < .02) [H.x, H.y] = p; [tx, ty] = p; to = a; touch = e.pointerType !== 'mouse'; seen = now(); wake(); };
    addEventListener('pointermove', e => {
      mx = e.clientX/innerWidth*2 - 1; my = e.clientY/innerHeight*2 - 1; const q = at(), h = H.held; if (!q.on) return; if (down && q.name === 'play') rubs(e, q);
      if (h && h.id === e.pointerId) {
        const dx = e.clientX - h.x, dy = e.clientY - h.y, k = 2.5/Math.min(innerWidth, 620), t = now(); h.way += Math.hypot(dx, dy); h.x = e.clientX; h.y = e.clientY; if (h.way < 7) return;
        if (!moved) { moved = true; document.body.classList.add('scene-held'); } H.yaw += dx*k*h.dir; H.v = H.v*.6 + dx*k*h.dir/Math.max(6, t - h.t)*.4; h.t = freed = t; if (fling && !still.matches && Math.abs(H.v) > WHIRL) fling(Math.sign(H.v), Math.min(1, Math.abs(H.v)/WHIRL - 1)); H.lean = Math.max((q.up ? -.5 : .30) - q.tilt, Math.min((q.up ? -.05 : 1.24) - q.tilt, H.lean - dy*k*.55)); to = 0; wake(); return;
      }
      if (!q.eye || (!board.contains(e.target) && e.target !== free) || (e.pointerType !== 'mouse' && !down)) { to = 0; return; } light(e, down ? 1 : q.name !== 'play' || q.mine ? .55 : .3);
    }, { passive: true });
    addEventListener('pointerdown', e => {
      const { on, name, up } = at(); if (!on || e.button || !e.isPrimary) return; const mine = name === 'end' ? board.contains(e.target) : name === 'lobby' && e.target === free; if (!mine && !board.contains(e.target)) return; down = true; light(e, 1); H.rubbing = false; rub = null; if (name === 'play') rubs(e, at());
      if (mine) { H.held = { id: e.pointerId, x: e.clientX, y: e.clientY, way: 0, t: now(), dir: up ? -1 : 1 }; moved = false; H.v = 0; try { e.target.setPointerCapture(e.pointerId); } catch { } }
    });
    const up = e => {
      down = false; H.rubbing = false; rub = null; seen = now(); if (e.pointerType !== 'mouse' || e.type === 'pointercancel') to = 0; const h = H.held; if (!h || h.id !== e.pointerId) return; H.held = null; freed = now(); document.body.classList.remove('scene-held'); if (now() - h.t > 60) H.v = 0; wake();
      if (h.way < 7 && at().name === 'lobby' && e.type === 'pointerup') { const p = under(e); if (p) { tap(p, e.clientX/innerWidth*2 - 1); wake(); } }
    };
    for (const t of ['pointerup', 'pointercancel']) addEventListener(t, up);
    document.documentElement.addEventListener('pointerleave', () => { to = 0; });
    board.addEventListener('click', e => { if (moved) { moved = false; e.stopImmediatePropagation(); e.preventDefault(); } }, true);      // the end of a turn by hand is no tap
    return Object.assign(H, {
      // one step on in time; rest: the camera has come to its place, so after a game the table may turn on a little. true: there is more to come
      step(t, dt, rest) {
        const { name } = at(), k = 1 - Math.exp(-dt/420), lean = name === 'lobby' && !still.matches ? 1 : 0; let busy = false; H.sx += (mx*lean - H.sx)*k; H.sy += (my*lean - H.sy)*k;
        if (H.a || to) {      // the light under the finger follows it softly, draws together when it presses, and goes out when the mouse rests
          const q = !touch && !down && t - seen > 1500 ? 0 : to, f = 1 - Math.exp(-dt/42), wide = touch ? 96 : down ? 52 : 78; H.x += (tx - H.x)*f; H.y += (ty - H.y)*f; H.r += (wide - H.r)*(1 - Math.exp(-dt/70));
          H.a += (q - H.a)*(1 - Math.exp(-dt/(q > H.a ? 70 : 230))); if (!q && H.a < .006) H.a = to = 0; busy = true;
        }
        const bx = 0, by = 0;      // only a kick swings it
        if (bx || by || H.px || H.py || qx || qy) {
          for (let left = Math.min(dt, 100); left > 0; left -= 8) { const s = Math.min(8, left), w = SWING; qx += (w*w*(bx - H.px) - .62*w*qx)*s; qy += (w*w*(by - H.py) - .62*w*qy)*s; H.px += qx*s; H.py += qy*s; }
          if (Math.abs(bx - H.px) + Math.abs(by - H.py) < 4e-4 && Math.abs(qx) + Math.abs(qy) < 6e-6) { H.px = bx; H.py = by; qx = qy = 0; } else busy = true;
        }
        if (name === 'play') return busy; if (H.held) return true;      // turned by hand it runs on a little; the lobby finds back by itself
        if (Math.abs(H.v) > 2e-5) { H.yaw += H.v*dt; H.v *= Math.exp(-dt/620); busy = true; } else H.v = 0;
        if (name === 'lobby' && t - freed > 3200 && (H.yaw || H.lean)) { H.yaw -= Math.round(H.yaw/(2*Math.PI))*2*Math.PI; const b = Math.exp(-dt/1500); H.yaw *= b; H.lean *= b; if (Math.abs(H.yaw) + Math.abs(H.lean) < .002) H.yaw = H.lean = 0; busy = true; }
        if (name === 'end' && rest && !still.matches && H.drift < .19) { H.drift += (.2 - H.drift)*(1 - Math.exp(-dt/5200)); busy = true; }      // slower and slower
        return busy;
      },
      kick(x, y) { if (still.matches) return; qx += x*SWING; qy += y*SWING; wake(); },      // a push, in radians it swings out
      shakes: t => t - no < 480,
      glow(t) { const a = t - no, k = a < 480 ? Math.exp(-a/150) : 0; return [H.x + 9*k*Math.sin(a/21), H.y, H.r, Math.max(H.a, k > .02 ? .9*k : 0)]; },      // the light: x y radius strength; where nothing can be done it shakes its head
      refuse() { if (still.matches) return; no = now(); wake(); },
      rest(dark) { Object.assign(H, { yaw: 0, lean: 0, v: 0, drift: 0, sx: 0, sy: 0, px: 0, py: 0, held: null }); to = qx = qy = 0; H.rubbing = false; if (dark) H.a = 0; },
    });
  }
  // the lamp is lit: first the picture out of the dark, then the pieces that shine by themselves, then the light above
  function dawn(w, night) { const q = (a, b) => { const x = Math.min(1, Math.max(0, (w - a)/(b - a))); return x*x*(3 - 2*x); }; return w >= 1 ? [1, 1, 1] : night ? [q(0, .16), q(0, .36), .05 + .95*q(.20, 1)] : [1, q(0, .5), .72 + .28*q(.05, .8)]; }

  // ---------- a win ----------
  // a bar for every win in a row comes up after the words, each a step higher in tone, and behind them what is new about this one
  function prize(t, p, name) {
    const e = document.createElement('span'), bars = document.createElement('i'), n = Math.min(p.run, 12), step = Math.min(110, 760/n), from = 950, calm = p.told || still.matches || document.hidden; p.told = true;
    e.className = 'prize' + (calm ? ' told' : ''); e.style.setProperty('--st', step + 'ms'); e.style.setProperty('--n', n); bars.className = 'pr-bars'; bars.setAttribute('aria-hidden', 'true'); e.append(bars);
    for (let i = 0; i < n; i++) { const u = document.createElement('u'); u.style.setProperty('--k', i); bars.append(u); if (!calm) setTimeout(() => { if (!e.isConnected) return; Fx.sound.play('turn' + Math.min(6, i)); if (i === n - 1) try { if (matchMedia('(pointer: coarse)').matches) navigator.vibrate?.(14); } catch { } }, from + i*step + 60); }
    for (const w of [p.run > 1 && `${p.run}연승`, p.best && '최고 기록', p.first && `${name}에게 첫 승`]) if (w) { const b = document.createElement('em'); b.textContent = w; e.append(b); }
    t.append(e);
  }

  const begin = () => { thumbs(); lobby(); sky(); matchMedia('(prefers-color-scheme: dark)').addEventListener('change', sky); }; if (document.readyState === 'loading') addEventListener('DOMContentLoaded', begin, { once: true }); else begin();
  // ---------- a game left in the middle floats, small, over the home page (home/index.html) ----------
  // float(id): keeps a picture of its board; float(id, false): this game does not float any more
  let last = { t: -1e9 };      // the game put aside last, and how its board looked on the screen
  function float(id, open = true) {
    try {
      const old = JSON.parse(localStorage.getItem('qqq-float') || 'null'); if (!open) { last = { t: -1e9 }; if (old?.id === id) { localStorage.removeItem('qqq-float'); localStorage.removeItem('qqq-held'); } return; }
      if (last.id === id && performance.now() - last.t < 900) return; last = { id, t: performance.now(), pic: seen() };      // leaving asks twice
      let img = ''; const w = document.querySelector('.board-wrap');
      if (w && document.body.classList.contains('scene')) window.StageScene?.cut(cv => {
        const r = w.getBoundingClientRect(), k = cv.width/innerWidth, m = r.width*.1, x0 = Math.max(0, Math.round((r.left - m)*k)), y0 = Math.max(0, Math.round((r.top - m)*k)), W = Math.min(cv.width, Math.round((r.right + m)*k)) - x0, H = Math.min(cv.height, Math.round((r.bottom + m)*k)) - y0;
        const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true }); c.width = W; c.height = H; x.drawImage(cv, x0, y0, W, H, 0, 0, W, H);
        const px = x.getImageData(0, 0, W, H), d = px.data; let a = W, b = H, e = 0, f = 0;
        for (let i = 0, q = 0; q < H; q++) for (let p = 0; p < W; p++, i += 4) if (d[i] > 250 && d[i + 1] < 5 && d[i + 2] > 250) d[i] = d[i + 1] = d[i + 2] = d[i + 3] = 0; else { if (p < a) a = p; if (p > e) e = p; if (q < b) b = q; if (q > f) f = q; }
        if (e <= a || f <= b) return; x.putImageData(px, 0, 0); const o = document.createElement('canvas'), y = o.getContext('2d'), z = 560/Math.max(e - a + 1, f - b + 1); o.width = Math.round((e - a + 1)*z); o.height = Math.round((f - b + 1)*z);
        y.imageSmoothingQuality = 'high'; y.drawImage(c, a, b, e - a + 1, f - b + 1, 0, 0, o.width, o.height); img = o.toDataURL('image/webp', .88);
      });
      localStorage.setItem('qqq-float', JSON.stringify({ id, img }));
      const p = last.pic; if (p) { const c = document.createElement('canvas'), z = Math.min(1, 820/p.c.width); c.width = Math.round(p.c.width*z); c.height = Math.round(p.c.height*z); c.getContext('2d').drawImage(p.c, 0, 0, c.width, c.height); localStorage.setItem('qqq-held', JSON.stringify({ id, at: p.at, box: p.box.map(Math.round), w: innerWidth, h: innerHeight, th: day(), img: c.toDataURL('image/webp', .86) })); } else localStorage.removeItem('qqq-held');
    } catch { }
  }
  // the board as it stands on the screen: its picture, and where it lies, in parts of the board's own box
  const wrap = () => document.querySelector('.board-wrap'), day = () => (document.documentElement.dataset.theme || '') + matchMedia('(prefers-color-scheme: dark)').matches;
  function seen() {
    const w = wrap(), cvs = [document.getElementById('scene-back'), document.getElementById('scene')].filter(Boolean); if (!w || !cvs.length || !document.body.classList.contains('scene')) return null;
    const r = w.getBoundingClientRect(), m = r.width*.08, x = Math.max(0, r.left - m), y = Math.max(0, r.top - m), W = Math.min(innerWidth, r.right + m) - x, H = Math.min(innerHeight, r.bottom + m) - y; if (W < 40 || H < 40) return null;
    window.StageScene?.behind(); const c = document.createElement('canvas'), g = c.getContext('2d'), k = cvs[cvs.length - 1].width/innerWidth; c.width = Math.round(W*k); c.height = Math.round(H*k);
    for (const v of cvs) { const q = v.width/innerWidth, p = v.height/innerHeight; g.drawImage(v, x*q, y*p, W*q, H*p, 0, 0, c.width, c.height); }
    // only the board itself comes along, not a square of the sea or the floor around it
    window.StageScene?.cut?.(cv => {
      const z = Math.min(1, 900/c.width), o = document.createElement('canvas'), q = o.getContext('2d', { willReadFrequently: true }), n = cv.width/innerWidth; o.width = Math.round(c.width*z); o.height = Math.round(c.height*z);
      q.imageSmoothingEnabled = false; q.drawImage(cv, x*n, y*n, W*n, H*n, 0, 0, o.width, o.height); const px = q.getImageData(0, 0, o.width, o.height), d = px.data; let left = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] > 250 && d[i + 1] < 5 && d[i + 2] > 250) d[i + 3] = 0; else { d[i + 3] = 255; left++; }
      if (left < d.length/4*.1) return; q.putImageData(px, 0, 0); g.globalCompositeOperation = 'destination-in'; g.drawImage(o, 0, 0, c.width, c.height); g.globalCompositeOperation = 'source-over';
    }, true);
    return { c, box: [x, y, W, H], at: [(x - r.left)/r.width, (y - r.top)/r.height, W/r.width, H/r.height] };
  }
  // ---------- on the way home the board shrinks into its place there; on the way back it grows out of it, and its last picture stands in until the scene is lit ----------
  const homely = u => { try { return new URL(u).pathname.replace(/index\.html$/, '') === new URL('../', location.href).pathname; } catch { return false; } }; let came = null;
  addEventListener('pageswap', e => {
    if (!e.viewTransition || !UI.park || still.matches || !homely(e.activation?.entry?.url)) return; last.t = -1e9; UI.park(); const p = last.pic; if (last.t < 0) return;      // nothing is being played
    if (!p) { wrap().style.viewTransitionName = 'held'; return; }
    const [x, y, w, h] = p.box; p.c.className = 'held'; p.c.style.cssText = `left: ${x}px; top: ${y}px; width: ${w}px; height: ${h}px; view-transition-name: held`; const veil = document.createElement('div'); veil.className = 'veil'; document.body.append(veil, p.c); Fx.flew?.(p.box);
  });
  addEventListener('pageshow', e => { if (!e.persisted) return; document.querySelectorAll('canvas.held, .veil').forEach(n => n.remove()); const w = wrap(); if (w) w.style.viewTransitionName = ''; });
  addEventListener('pagereveal', e => { const v = e.viewTransition; if (!v || !came || document.querySelector('#skel > .held') || !homely(window.navigation?.activation?.from?.url)) return; const el = came; el.style.viewTransitionName = 'held'; v.finished.catch(() => { }).then(() => { el.style.viewTransitionName = ''; }); });
  // the game put aside goes on (stage.js, quoridor.html: resume)
  function back(id) {
    const stands = () => { if (document.body.classList.contains('scene-wait')) return setTimeout(stands, 40); setTimeout(() => { if (window.Boot) window.Boot.back = false; }, 120); }; stands();
    const w = came = wrap(); let q = null; try { q = JSON.parse(localStorage.getItem('qqq-held') || 'null'); } catch { } if (!w || !document.body.classList.contains('scene-wait') || !q || q.id !== id || q.w !== innerWidth || Math.abs(q.h - innerHeight) > 90 || q.th !== day() || !/^data:image\/(webp|png);/.test(q.img)) return;
    const i = came = new Image(); i.className = 'held'; i.alt = ''; i.decoding = 'sync'; i.src = q.img; ['left', 'top', 'width', 'height'].forEach((k, n) => { i.style[k] = q.at[n]*100 + '%'; }); w.append(i);
    const look = () => { const c = document.body.classList; if (c.contains('scene-wait')) return setTimeout(look, 40); if (!c.contains('scene')) return i.remove(); setTimeout(() => { i.classList.add('gone'); setTimeout(() => i.remove(), 360); }, 520); }; setTimeout(look, 40);
  }

  // ---------- 게임 방법: a showing on the board itself, over and over until it is pressed away ----------
  // at: where the pointer begins, [x, y, z] of the board; px(at) -> its place on the screen; spot(where) -> [x, y, z]; move(at, held), press(on, at): what the pointer does; fit(): the window changed; closed(): it is over.
  // -> {f, place(), end(), go(run)}. f.say(words)  f.wait(ms)  f.to(where, ms)  f.tap(where, ms)  f.drag(from, to, ms, way)  f.hide(); run(f) plays it once
  const FILM = 'M9.2 9.3a2.9 2.9 0 1 1 4.3 2.5c-.9.5-1.5 1.1-1.5 2.1v.4M12 17.6h.01';
  // parts: [{html, name}], a row under the words, one for each f.part(k, async () => ...) of run (all of run is in parts then): a press goes on from there
  // A press anywhere goes on to the next words: what is left of these runs at once. The cross closes
  function film({ at, px, spot = v => v, move, press, fit, closed, parts = [] }) {
    const STOP = {}, JUMP = {}, waits = new Set(); let seek = -1, fast = false, said = 0; const calm = matchMedia('(prefers-reduced-motion: reduce)'), el = (tag, cls) => { const e = document.createElement(tag); e.className = cls; return e; }; let held = false, dead = false; const back = document.activeElement;
    const box = el('div', 'film' + (matchMedia('(pointer: coarse)').matches ? ' finger' : '')), dot = el('div', 'film-dot'), words = el('p', 'film-say'), x = el('button', 'film-x'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', '게임 방법'); words.setAttribute('aria-live', 'polite');
    dot.innerHTML = '<i></i><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 2.500v16.200l4.300-3.900 2.700 6.300 3.200-1.400-2.700-6.100 5.900-.4z"/></svg>'; x.type = 'button'; x.setAttribute('aria-label', '닫기'); x.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'; const more = el('i', 'film-more'); box.append(words, dot, x, more);
    const row = el('div', 'film-parts'), tabs = parts.map((p, k) => { const b = el('button', ''); b.type = 'button'; b.innerHTML = p.html; b.setAttribute('aria-label', p.name); b.title = p.name; b.onclick = e => { e.stopPropagation(); jump(k); }; row.append(b); return b; }); let part = -1; if (tabs.length) box.append(row);
    const next = () => { if (performance.now() - said < 300) return; fast = true; for (const q of waits) { clearTimeout(q.t); q.ok(); } waits.clear(); };
    const jump = k => { seek = k; fast = false; if (held) { held = false; dot.classList.remove('down'); } for (const q of waits) { clearTimeout(q.t); q.no(JUMP); } waits.clear(); };
    const wait = ms => new Promise((ok, no) => { if (seek >= 0) return no(JUMP); if (fast && !dead) return ok(); const q = { no, ok, t: setTimeout(() => { waits.delete(q); if (dead) no(STOP); else ok(); }, ms) }; waits.add(q); }), place = () => { const [u, v] = px(at); dot.style.transform = `translate(${u.toFixed(1)}px, ${v.toFixed(1)}px)`; };
    const glide = (to, ms, way) => new Promise((ok, no) => { const a = at, from = performance.now(), go = t => { if (dead) return no(STOP); if (seek >= 0) return no(JUMP); const u = fast ? 1 : Math.min(1, Math.max(0, (t - from)/ms)), e = u < .5 ? 4*u*u*u : 1 - Math.pow(2 - 2*u, 3)/2, q = way?.(e); at = q ? [q[0], q[1], q[2] || 0] : a.map((v, i) => v + ((to[i] || 0) - v)*e); place(); move?.(at, held); if (u < 1) requestAnimationFrame(go); else ok(); }; dot.classList.add('on'); requestAnimationFrame(go); });
    const push = on => { held = on; dot.classList.toggle('down', on); press?.(on, at); };
    const f = {
      async part(k, play) { if (seek >= 0 && seek !== k) return; seek = -1; part = k; tabs.forEach((b, i) => b.setAttribute('aria-current', String(i === k))); await play(); },
      wait, hide() { dot.classList.remove('on'); }, to: (k, ms = 750) => glide(spot(k), ms), async tap(k, ms) { await f.to(k, ms); push(true); await wait(150); push(false); },
      async drag(a, b, ms = 900, way) { await f.to(a, 700); push(true); await wait(220); await glide(spot(b), ms, way); await wait(200); push(false); },
      say(t) { t = t && window.I18n?.t ? I18n.t(t) : t; if (words.textContent === t) return; if (t) { fast = false; said = performance.now(); } words.textContent = t; if (t && !calm.matches) words.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.3,1)' }); },
    };
    const end = () => { if (dead) return; dead = true; removeEventListener('keydown', key, true); removeEventListener('resize', fit); box.remove(); document.body.classList.remove('filming', 'film-row'); closed(); back?.focus?.({ preventScroll: true }); };
    const key = e => { if (e.key === 'Tab') { e.preventDefault(); return; } e.stopPropagation(); if (tabs.length && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); return jump((Math.max(0, part) + (e.key === 'ArrowLeft' ? -1 : 1) + tabs.length) % tabs.length); } if (e.key === 'ArrowRight') { e.preventDefault(); return next(); } if (['Escape', 'Enter', ' '].includes(e.key)) { e.preventDefault(); if (!e.repeat) end(); } };
    addEventListener('keydown', key, true); addEventListener('resize', fit); box.onclick = next; x.onclick = e => { e.stopPropagation(); end(); }; document.body.append(box); document.body.classList.add('filming'); document.body.classList.toggle('film-row', tabs.length > 0); x.focus({ preventScroll: true });
    return { f, place, end, async go(run) { try { for (;;) { try { await run(f); seek = -1; f.say(''); f.hide(); } catch (e) { if (e !== JUMP) throw e; f.hide(); } } } catch (e) { if (e !== STOP) { console.error(e); end(); } } } };
  }
  // its button, the first of those in the header
  function filmButton(run) {
    const acts = document.querySelector('.hdr-acts'); if (!acts) return; const b = document.createElement('button'); b.type = 'button'; b.className = 'hbtn'; b.dataset.k = 'help'; b.title = '게임 방법'; b.setAttribute('aria-label', '게임 방법');
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${FILM}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>`; b.onclick = run; acts.prepend(b);
  }

  // The mark at the top leads home: it says so the first time on a device, and at every third return from a game to the lobby
  let homeLook = 0;
  function homeTip(after) {
    const KEY = 'qqq-home-told'; let n = 0; try { n = +localStorage.getItem(KEY) || 0; } catch { return; }
    if (n && !after) return; if (n && (n + 1)%3) { try { localStorage.setItem(KEY, n + 1); } catch { } return; }
    const body = document.body, logo = document.querySelector('.app > header > .logo'), t0 = performance.now(); clearTimeout(homeLook); if (!logo) return;
    const look = () => {      // once the lobby stands and nothing lies over it
      const free = body.classList.contains('setup') && !body.classList.contains('filming') && !document.hidden && ![...document.querySelectorAll('dialog[open], [role=dialog]')].some(e => e.checkVisibility());
      if (!free) { if (performance.now() - t0 < 30000) homeLook = setTimeout(look, 700); return; }
      try { localStorage.setItem(KEY, n + 1); } catch { } document.querySelector('.home-tip')?.remove();
      const e = document.createElement('span'); e.className = 'home-tip'; e.setAttribute('aria-hidden', 'true'); e.textContent = '누르면 홈으로'; logo.after(e); setTimeout(() => e.remove(), 3800);
    }; homeLook = setTimeout(look, after ? 900 : 1600);
  }
  const greet = () => document.body?.classList.contains('ready') ? homeTip(false) : setTimeout(greet, 300); setTimeout(greet, 300);

  // f runs once the page can be seen; true: it can already (or nobody is looking), so go ahead
  function shown(f) {
    const c = document.body.classList, t0 = performance.now(); if (!window.Fx || c.contains('ready') || document.hidden || document.prerendering) return true;
    let ran = false; const go = () => { if (!ran) { ran = true; f(); } }, look = () => { if (document.hidden || performance.now() - t0 > 3000) return go(); if (!c.contains('ready') || !performance.getEntriesByName('first-paint').length) return setTimeout(look, 16); requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(go, 40))); setTimeout(go, 400); };      // first-paint: a card that is still waking up shows nothing at all meanwhile
    look(); return false;
  }
  window.UI = { shown, homeTip, film, filmButton, float, back, park: null, phone, prefs, menu, newGame, dropGame, giveUp, undos, record, rgb, prize, hand, dawn };
})();
