// Shared micro-interactions: tap ripples, the 3D card spotlight on the home
// grid, and the confetti celebration when a game is won.
//
//   Fx.celebrate()  confetti burst (also runs automatically after a winning record)
//
// Everything here is optional polish: with prefers-reduced-motion, or without
// canvas, the page simply keeps working.
(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  const still = () => reduce.matches;

  // ---------- one dialog for everything (rules, records, mode, confirmations) ----------
  // Centered card on wide screens, bottom sheet on phones. Content nodes are
  // moved in (not copied), so the page's own code keeps updating them.
  const ICON = {
    help: '<path d="M9.2 9.3a2.9 2.9 0 1 1 4.3 2.5c-.9.5-1.5 1.1-1.5 2.1v.4M12 17.6h.01" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/>',
    records: '<path d="M12 7.5V12l3 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M3.6 12a8.4 8.4 0 1 0 2.5-6M3.5 4.5v4h4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    mode: '<path d="M4 7h11M4 17h7M18 4l3 3-3 3M14 14l3 3-3 3M21 7h-3M21 17h-4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
    close: '<path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    eye: '<path d="M2.8 12S6.300 5.800 12 5.800 21.200 12 21.200 12 17.700 18.200 12 18.200 2.800 12 2.800 12z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><circle cx="12" cy="12" r="3" fill="currentColor"/>',
    eyeoff: '<path d="M2.8 12S6.300 5.800 12 5.800 21.200 12 21.200 12 17.700 18.200 12 18.200 2.800 12 2.800 12z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" opacity=".55"/><path d="M4.500 4.500l15 15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    snd: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    mute: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M16 9.5l5 5M21 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  };
  // 힌트 보기, one choice for all games: where a piece may go, a row that threatens. Kept with the other settings of the table (UI.prefs)
  const Hints = {
    get on() { try { return (JSON.parse(localStorage.getItem('qqq-q-prefs') || '{}') || {}).hint !== 0; } catch { return true; } },
    set(v) { try { localStorage.setItem('qqq-q-prefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('qqq-q-prefs') || '{}'), hint: v ? 1 : 0 })); } catch { } this.paint(); },
    paint() { document.documentElement.classList.toggle('no-hint', !this.on); },
  };
  Hints.paint();
  const svg = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;
  // A sheet from below follows the finger down; let go low enough, or with a flick, it goes: close(). when(): may it be pulled now?
  // bg: what darkens the page behind it. What can still be scrolled up inside the sheet is scrolled first
  function pull(card, { when, bg, close }) {
    let from = null, y = 0, v = 0, at = 0;
    const put = (to, how) => { card.style.transition = how; card.style.transform = to ? `translateY(${to}px)` : ''; if (bg) { bg.style.transition = how; bg.style.opacity = to ? String(Math.max(0, 1 - to/card.offsetHeight)) : ''; } };
    card.addEventListener('touchstart', e => {
      from = null; if (e.touches.length > 1 || !when()) return;
      for (let q = e.target; q && q !== card.parentElement; q = q.parentElement) if (q.scrollTop > 0 || q.matches('input[type=range]')) return;
      from = [e.touches[0].clientX, e.touches[0].clientY]; y = v = 0; at = e.timeStamp;
    }, { passive: true });
    card.addEventListener('touchmove', e => {
      if (!from) return; const dx = e.touches[0].clientX - from[0], dy = e.touches[0].clientY - from[1]; if (!y && (Math.abs(dx) > Math.max(8, dy) || dy < -8)) { from = null; return; }
      const to = Math.max(0, dy - 6), dt = Math.max(1, e.timeStamp - at); v = v*.5 + (to - y)/dt*.5; y = to; at = e.timeStamp; if (y) put(y, 'none');
    }, { passive: true });
    const end = e => {
      if (!from) return; from = null; if (!y) return; const go = e.type === 'touchend' && (v > .5 || y > Math.min(150, card.offsetHeight*.33));
      if (go && !still()) { put(card.offsetHeight + 20, 'transform .2s cubic-bezier(.3,.2,.7,1), opacity .2s'); setTimeout(() => { put(0, 'none'); close(); void card.offsetWidth; put(0, ''); }, 190); } else { if (go) close(); put(0, ''); }
    };
    for (const t of ['touchend', 'touchcancel']) card.addEventListener(t, end);
  }
  let openCount = 0;
  function makeDialog(title, opts) {
    opts = opts || {};
    const d = document.createElement('div');
    d.className = 'dlg' + (opts.cls ? ' ' + opts.cls : ''); d.hidden = true;
    d.innerHTML = `<div class="dlg-bg"></div>
      <div class="dlg-card" role="${opts.alert ? 'alertdialog' : 'dialog'}" aria-modal="true">
        <div class="dlg-head"><h2></h2><button type="button" class="dlg-x" aria-label="닫기">${svg('close')}</button></div>
        <div class="dlg-body"></div>
        <div class="dlg-foot" hidden></div>
      </div>`;
    d.querySelector('h2').textContent = title;
    document.body.appendChild(d);
    // it comes up under the finger that called it: a second press on the way must not answer it
    let opened = 0; d.addEventListener('click', e => { if (e.detail && performance.now() - opened < 480) { e.preventDefault(); e.stopPropagation(); } }, true);
    let back = null, leaving = 0;      // what had the focus before; the way out: hidden for the page at once, seen going for a moment (.off)
    const api = {
      el: d, body: d.querySelector('.dlg-body'), foot: d.querySelector('.dlg-foot'),
      isOpen: () => !d.hidden && d.classList.contains('on'),
      open() {
        if (!d.hidden) return;
        clearTimeout(leaving); d.classList.remove('off'); back = document.activeElement;
        d.hidden = false; openCount++; opened = performance.now();
        document.body.classList.add('dlg-open');
        requestAnimationFrame(() => d.classList.add('on'));
        setTimeout(() => (d.querySelector('.dlg-foot .btn.primary') || d.querySelector('.dlg-x')).focus({ preventScroll: true }), 40);
        api.onopen?.();
      },
      close() {
        if (d.hidden) return;
        if (d.contains(document.activeElement)) back?.isConnected ? back.focus({ preventScroll: true }) : document.activeElement.blur();
        if (!still()) d.classList.add('off');
        d.classList.remove('on');
        d.hidden = true; openCount = Math.max(0, openCount - 1);
        if (!openCount) document.body.classList.remove('dlg-open');
        leaving = setTimeout(() => { d.classList.remove('off'); if (opts.once) d.remove(); }, 260);
        api.onclose?.();
      },
      actions(list) {
        api.foot.textContent = '';
        api.foot.hidden = !list.length;
        for (const a of list) {
          const b = document.createElement('button');
          b.type = 'button'; b.className = 'btn' + (a.primary ? ' primary' : '');
          b.textContent = a.label;
          b.addEventListener('click', () => { a.run?.(); if (a.keep !== true) api.close(); });
          api.foot.appendChild(b);
        }
      },
    };
    d.querySelector('.dlg-bg').addEventListener('click', () => api.close());
    d.querySelector('.dlg-x').addEventListener('click', () => api.close());
    const phone = matchMedia('(max-width: 560px)'); pull(d.querySelector('.dlg-card'), { when: () => phone.matches && !d.hidden, bg: d.querySelector('.dlg-bg'), close: () => d.querySelector('.dlg-x').click() });
    return api;
  }
  addEventListener('keydown', e => {
    if (e.key !== 'Escape' && e.key !== 'Tab') return;
    const open = [...document.querySelectorAll('.dlg:not([hidden])')].pop(); if (!open) return;
    if (e.key === 'Escape') { e.preventDefault(); open.querySelector('.dlg-x').click(); return; }
    const list = [...open.querySelectorAll('button, a[href], input, select, textarea, [tabindex]')].filter(x => !x.disabled && x.tabIndex >= 0 && x.offsetParent), end = e.shiftKey ? list[0] : list[list.length - 1];      // the tab key stays inside
    if (list.length && (document.activeElement === end || !open.contains(document.activeElement))) { e.preventDefault(); (e.shiftKey ? list[list.length - 1] : list[0]).focus(); }
  });
  function ask(o) {
    const d = makeDialog(o.title, { alert: true, cls: 'dlg-small', once: true });
    if (o.body) { const p = document.createElement('p'); p.className = 'dlg-text'; p.textContent = o.body; d.body.appendChild(p); }
    d.actions([{ label: o.cancel || '취소', run: o.onCancel }, { label: o.ok || '확인', primary: true, run: o.confirm }]);
    d.open();
    return d;
  }

  // ---------- game page shell ----------
  // Every game page has the same skeleton (header .tabs, .game with seat bars,
  // board and status, .rail with controls / moves / records / help). This
  // rearranges it once at load:
  //   header:  title on the left, 게임 방법 and 기록 on the right (popups)
  //   setup:   the mode picker sits on top of the settings card
  //   playing: one toolbar under the board (무르기, 새 게임, 힌트, 돌리기, 모드)
  const MODE_DESC = { tabAi: 'AI와 대전', tabLocal: '한 기기로 번갈아 두기', tabOnline: '방을 만들거나 코드로 참가' };
  // ---------- sound + haptics ----------
  // Tiny synthesized cues (no audio files): a soft wooden tap per move, a short
  // chord for the result. Off switch in the header, remembered per device.
  const Sound = (() => {
    let ac = null, on = true, voices = null;
    try { on = localStorage.getItem('qqq-sound') !== '0'; } catch {}
    const device = () => { if (!ac) { const A = window.AudioContext || window.webkitAudioContext; if (A) ac = new A({ latencyHint: 'balanced' }); } return ac; };
    const ctx = () => { if (device() && ac.state === 'suspended') ac.resume(); return ac; };
    // opening the sound device takes up to 0.5 s, and everything waits for it: done as soon as the page stands (boot), while only what the browser moves by itself moves, not inside the first tap
    const open = () => { const a = on && !document.hidden && document.getElementById('board') && device(); if (a) { chain(a); warm?.(a, bus); } }; let warm = null;
    for (const t of ['pointermove', 'pointerdown']) addEventListener(t, open, { passive: true, once: true });
    // master chain: compressor (no clipping when cues stack) + a short, quiet room for body
    let bus = null, noise = null;
    function chain(a) {
      if (bus) return bus;
      const comp = a.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.15;
      const out = a.createGain(); out.gain.value = 0.9; comp.connect(out).connect(a.destination);
      const len = Math.floor(a.sampleRate * 0.28), ir = a.createBuffer(1, len, a.sampleRate), d = ir.getChannelData(0);
      for (let i = 0; i < len; i++) { const k = 1 - i / len; d[i] = (Math.random() * 2 - 1) * k * k * k; }
      const conv = a.createConvolver(); conv.buffer = ir;
      const wet = a.createGain(); wet.gain.value = 0.16; conv.connect(wet).connect(comp);
      const dry = a.createGain(); dry.connect(comp); dry.connect(conv);
      const nl = Math.floor(a.sampleRate * 0.5); noise = a.createBuffer(1, nl, a.sampleRate);
      const nd = noise.getChannelData(0); for (let i = 0; i < nl; i++) nd[i] = Math.random() * 2 - 1;
      return (bus = dry);
    }
    // one voice: oscillator with a fast attack and exponential decay, optional pitch glide and lowpass
    function tone(a, t, f, dur, vol, type = 'sine', f2 = 0, lp = 0) {
      const o = a.createOscillator(), g = a.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      let n = o; if (lp) { const l = a.createBiquadFilter(); l.type = 'lowpass'; l.frequency.value = lp; o.connect(l); n = l; }
      n.connect(g).connect(chain(a)); o.start(t); o.stop(t + dur + 0.02);
    }
    // filtered noise burst (the "knock" of a piece landing, the air of a swoosh)
    function puff(a, t, dur, vol, f, q, f2 = 0, type = 'bandpass') {
      const src = a.createBufferSource(), flt = a.createBiquadFilter(), g = a.createGain();
      src.buffer = noise || (chain(a), noise); flt.type = type; flt.frequency.setValueAtTime(f, t); flt.Q.value = q;
      if (f2) flt.frequency.exponentialRampToValueAtTime(f2, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(flt).connect(g).connect(chain(a)); src.start(t, Math.random() * 0.3); src.stop(t + dur + 0.02);
    }
    // a struck bell: fundamental plus two inharmonic partials that die faster
    function bell(a, t, f, dur, vol) {
      tone(a, t, f, dur, vol, 'sine');
      tone(a, t, f * 2.76, dur * 0.45, vol * 0.28, 'sine');
      tone(a, t, f * 5.4, dur * 0.2, vol * 0.1, 'sine');
    }
    const buzz = ms => { if (navigator.vibrate && matchMedia('(pointer: coarse)').matches) navigator.vibrate(ms); };
    function play(kind) {
      if (!on || document.hidden) return;
      const a = ctx(); if (!a) return;
      const t = a.currentTime + Math.min(.06, Math.max(.012, (a.baseLatency || 0) + .006)), r = 0.94 + Math.random() * 0.12;
      // t: later than the piece of sound the device is working on; one that starts late begins in the middle of its attack, and cracks
      // a page can bring its own sounds: voices[kind](context, start time, where to connect)
      if (voices && voices[kind]) { voices[kind](a, t, chain(a)); if (kind === 'win') setTimeout(buzz, 1000 * (voices.late?.() || 0), [20, 40, 20]); return; }
      if (kind === 'move') {          // a piece set down: a short click and a dull floor, without a note that falls
        tone(a, t, 118 * r, 0.05, 0.22);
        puff(a, t, 0.045, 0.4, 1000 * r, 0.7, 320, 'lowpass');
        puff(a, t, 0.014, 0.2, 4600, 0.8, 0, 'highpass');
        buzz(8);
      } else if (kind === 'capture') {
        tone(a, t, 150, 0.16, 0.34, 'sine', 80);
        puff(a, t, 0.08, 0.3, 1100, 1);
        puff(a, t + 0.05, 0.05, 0.16, 2400, 1);
        buzz(14);
      } else if (kind === 'start') {  // a short rising swoosh that ends in a soft chime
        puff(a, t, 0.3, 0.12, 300, 0.9, 2600);
        bell(a, t + 0.26, 784, 0.7, 0.1);
        bell(a, t + 0.34, 1175, 0.6, 0.07);
      } else if (kind === 'win') {
        [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => bell(a, t + i * 0.085, f, 0.9, 0.11));
        bell(a, t + 0.5, 1568, 1.1, 0.06);
        tone(a, t + 0.43, 261.6, 1.1, 0.08, 'sine');
        buzz([20, 40, 20]);
      } else if (kind === 'loss') {   // soft, low, falling: sympathetic, not harsh
        tone(a, t, 311, 0.7, 0.13, 'triangle', 0, 900);
        tone(a, t + 0.22, 247, 0.9, 0.13, 'triangle', 0, 800);
        tone(a, t + 0.22, 123.5, 1, 0.09, 'sine');
      } else if (kind === 'draw') {
        bell(a, t, 587, 0.7, 0.09); bell(a, t + 0.18, 587, 0.8, 0.08);
      }
    }
    return {
      get on() { return on; },
      set(v) { on = v; try { localStorage.setItem('qqq-sound', v ? '1' : '0'); } catch {} },
      play, open,
      set voices(v) { voices = v; },
      set warm(f) { warm = f; if (bus) f(ac, bus); },      // something to make ready as soon as the device is open: the echo of the hall
    };
  })();

  // one more move in the move list = a move was played (re-renders keep the count, undo lowers it); lists with both
  // sides on one line grow a row only every second move, so the moves are counted, not the rows
  function hookMoves() {
    const list = document.querySelector('.moves-list');
    if (!list) return;
    const count = () => list.querySelectorAll('button[data-n]').length || list.children.length;
    let n = count();
    new MutationObserver(() => {
      const m = count();
      if (m === n + 1 && !document.body.classList.contains('setup')) {
        Sound.play('move');
      }
      n = m;
    }).observe(list, { childList: true });
  }

  // keep the phone screen awake while a game is on (the AI may think, the opponent may be online)
  let wake = null;
  async function syncWake() {
    const want = !document.hidden && !document.body.classList.contains('setup') && !!document.querySelector('.moves-list li');
    try {
      if (want && !wake && navigator.wakeLock) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); }
      else if (!want && wake) { const w = wake; wake = null; await w.release(); }
    } catch { wake = null; }
  }
  function hookWake() {
    if (!navigator.wakeLock || !document.querySelector('.moves-list')) return;
    document.addEventListener('visibilitychange', syncWake);
    new MutationObserver(syncWake).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    new MutationObserver(syncWake).observe(document.querySelector('.moves-list'), { childList: true });
  }

  // the board assembles: when a game starts its pieces settle onto the board one after another,
  // top-left to bottom-right (only pieces: small shapes, not the grid or the board itself)
  function assemble() {
    const b = document.getElementById('board');
    if (!b || still() || !b.animate) return;
    const box = b.getBoundingClientRect(); if (!box.width) return;
    const items = [];
    for (const el of b.children) {
      const r = el.getBoundingClientRect(), f = r.width / box.width;
      if (f < 0.035 || f > 0.2 || r.height / box.height > 0.2) continue;
      items.push([el, (r.top - box.top) / box.height + 0.35 * (r.left - box.left) / box.width]);
    }
    if (!items.length || items.length > 220) return;
    const span = Math.min(420, 120 + items.length * 6);
    for (const [el, k] of items) el.animate(
      [{ opacity: 0, transform: 'translateY(-7px)' }, { opacity: 1, transform: 'none' }],
      { duration: 300, delay: 60 + k / 1.35 * span, easing: 'cubic-bezier(.23,1,.32,1)', fill: 'backwards' });
  }
  function hookAssemble() {
    let wasSetup = document.body.classList.contains('setup');
    new MutationObserver(() => {
      const now = document.body.classList.contains('setup');
      if (wasSetup && !now) { if (!document.body.classList.contains('scene') && !window.Boot?.back) setTimeout(() => requestAnimationFrame(assemble), 30); Sound.play('start'); }   // after the game's first render
      wasSetup = now;
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }
  // home cards: on hover the icon's pieces lift one after another, like a hand passing over them
  function hookIcons() {
    if (!fine.matches) return;
    document.addEventListener('pointerover', e => {
      const card = e.target instanceof Element && e.target.closest('a.card');
      if (!card || card.contains(e.relatedTarget) || still()) return;
      const pcs = [...card.querySelectorAll('svg circle, svg rect:not(:first-child)')].filter(x => x.getBoundingClientRect().width < 20);
      pcs.forEach((el, i) => el.animate(
        [{ transform: 'none' }, { transform: 'translateY(-1.6px)' }, { transform: 'none' }],
        { duration: 340, delay: i * 35, easing: 'cubic-bezier(.77,0,.175,1)' }));
    });
  }

  // the game's facts from its home card (web/game-info.js, generated by tools/gen-game-info.mjs): one line and tags,
  // under the title on the settings screen only (the play screen keeps the board)
  function gameInfo(header) {
    const gid = (location.pathname.split('/').filter(Boolean).pop() || '').replace(/\.html$/, '');
    const put = () => {
      const gi = window.GameInfo && window.GameInfo[gid];
      if (!gi || header.nextElementSibling?.classList.contains('ginfo')) return;
      const T = s => (window.I18n ? I18n.t(s) : s);
      const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      const box = document.createElement('div');
      box.className = 'ginfo';
      box.innerHTML = `<p>${esc(T(gi.desc))}</p><div class="ginfo-tags">${gi.tags.map(t => `<span>${esc(T(t))}</span>`).join('')}</div>`;
      header.after(box);
    };
    if (window.GameInfo) return put();
    const s = document.createElement('script');
    (window.I18N_NEED ||= []).push('games'); s.src = new URL('game-info.js', FX_SRC).href;
    s.onload = put; s.onerror = () => {};
    document.head.appendChild(s);
  }

  function shell() {
    // remember which games were opened lately (the home page lists them first)
    try {
      const id = location.pathname.split('/').filter(Boolean).pop()?.replace(/\.html$/, '');
      if (id && document.getElementById('board')) {
        const a = JSON.parse(localStorage.getItem('qqq-last-games') || '[]').filter(x => x !== id);
        a.unshift(id); localStorage.setItem('qqq-last-games', JSON.stringify(a.slice(0, 8)));
      }
    } catch {}
    if (!window.UI) hookMoves();      // the lit tables say themselves what falls (stage.js)
    hookWake(); hookAssemble(); hookIcons();
    const app = document.querySelector('.app'), header = app?.querySelector(':scope > header');
    const game = app?.querySelector(':scope > .game'), rail = app?.querySelector(':scope > .rail');
    if (!header || !game || !rail || !document.getElementById('board')) return;
    document.body.classList.add('shell');
    gameInfo(header);
    const tabs = header.querySelector('.tabs');

    // header buttons
    const acts = document.createElement('div');
    acts.className = 'hdr-acts';
    const hbtn = (k, label) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'hbtn'; b.dataset.k = k; b.title = label; b.setAttribute('aria-label', label);
      b.innerHTML = svg(k) + `<span>${label}</span>`;
      acts.appendChild(b);
      return b;
    };

    // rules: the page's <details class="help"> moves into a dialog; its open
    // state follows the dialog (quoridor's step-by-step guide listens to it)
    const help = rail.querySelector('details.help');
    if (help) {
      const dh = makeDialog('게임 방법', { cls: 'dlg-help' });
      dh.body.appendChild(help);
      dh.onopen = () => { if (!help.open) help.open = true; };
      dh.onclose = () => { if (help.open) help.open = false; };
      help.addEventListener('toggle', () => { if (help.open) dh.open(); else dh.close(); });
      if (help.open) dh.open();
      hbtn('help', '게임 방법').addEventListener('click', () => dh.open());
    }
    // records: the page keeps rendering into #recList
    const recs = rail.querySelector('.panel.records');
    if (recs) {
      const dr = makeDialog('기록', { cls: 'dlg-records' });
      dr.body.appendChild(recs);
      // opening a saved game: close the list so the replay is what you see
      dr.body.addEventListener('click', e => { const l = e.target.closest('a[href*="#replay="]'); if (l && !e.defaultPrevented) setTimeout(() => dr.close(), 0); });
      hbtn('records', '기록').addEventListener('click', () => dr.open());
      dr.onopen = () => document.dispatchEvent(new CustomEvent('records:open')); Fx.records = dr;
    }
    const sb0 = hbtn(Sound.on ? 'snd' : 'mute', '소리');
    const paint = () => { sb0.querySelector('svg').outerHTML = svg(Sound.on ? 'snd' : 'mute'); sb0.setAttribute('aria-pressed', String(Sound.on)); sb0.title = Sound.on ? '소리 끄기' : '소리 켜기'; };
    sb0.addEventListener('click', () => { Sound.set(!Sound.on); paint(); if (Sound.on) Sound.play('move'); });
    paint();
    // the pages without 환경 설정 switch their hints here
    if (document.body.dataset.hints !== undefined) {
      const h = hbtn('eye', '힌트'), show = () => { h.querySelector('svg').outerHTML = svg(Hints.on ? 'eye' : 'eyeoff'); h.setAttribute('aria-pressed', String(Hints.on)); h.title = Hints.on ? '힌트 끄기' : '힌트 켜기'; };
      h.addEventListener('click', () => { Hints.set(!Hints.on); show(); }); show();
    }
    header.appendChild(acts);

    // mode: in setup a segmented picker on top of the settings card; while
    // playing the toolbar's 모드 button opens the same choice in a dialog
    let dm = null;
    if (tabs) {
      const pick = document.createElement('section');
      pick.className = 'panel mode-pick';
      pick.appendChild(tabs);
      rail.prepend(pick);
      dm = makeDialog('모드 바꾸기', { cls: 'dlg-small' });
      dm.onopen = () => {
        dm.body.textContent = '';
        const list = document.createElement('div'); list.className = 'mode-list';
        for (const t of tabs.querySelectorAll('button')) {
          const c = document.createElement('button');
          c.type = 'button'; c.className = 'mode-card';
          c.setAttribute('aria-pressed', String(t.getAttribute('aria-selected') === 'true'));
          c.innerHTML = '<span class="mode-ic"></span><span class="mode-txt"><b></b><i></i></span>';
          c.querySelector('.mode-ic').style.setProperty('--ico', getComputedStyle(t).getPropertyValue('--ico'));
          c.querySelector('b').textContent = t.textContent.trim();
          c.querySelector('i').textContent = MODE_DESC[t.id] || '';
          c.addEventListener('click', () => { dm.close(); if (t.getAttribute('aria-selected') !== 'true') t.click(); });
          list.appendChild(c);
        }
        dm.body.appendChild(list);
      };
    }

    // toolbar under the board
    const bar = document.createElement('div');
    bar.className = 'toolbar';
    for (const id of ['undoBtn', 'newBtn', 'hintBtn', 'rotateBtn']) {
      const b = document.getElementById(id);
      if (!b) continue;
      b.classList.remove('grow'); b.classList.add('tb');
      if (id === 'rotateBtn') b.textContent = '돌리기';
      bar.appendChild(b);
    }
    if (dm) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn tb tb-mode'; b.textContent = '모드';
      b.addEventListener('click', () => dm.open());
      bar.appendChild(b);
    }
    game.appendChild(bar);

    // a settings card with nothing to set (two players on one device) has
    // no reason to wait for 시작: start right away
    const start = document.getElementById('startBtn');
    if (start) {
      let pend = 0;
      const autoStart = () => {
        clearTimeout(pend);
        pend = setTimeout(() => {
          if (!document.body.classList.contains('setup') || start.hidden || !start.offsetParent) return;
          const opts = [...rail.querySelectorAll('.panel.controls button, .panel.controls input, .panel.controls select')]
            .filter(el => el !== start && el.id !== 'linkBtn' && el.offsetParent);
          if (!opts.length) start.click();
        }, 60);
      };
      new MutationObserver(autoStart).observe(document.body, { attributes: true, attributeFilter: ['class'] });
      if (tabs) new MutationObserver(autoStart).observe(tabs, { attributes: true, subtree: true, attributeFilter: ['aria-selected'] });
      autoStart();
    }
    for (const r of rail.querySelectorAll('.panel.controls .row.play-only')) if (!r.children.length) r.remove();

    // "진행 중인 판을 버리고 새로 시작할까요?" is asked in the status line by
    // every game: show it as the same dialog, wired to the page's own buttons
    const st = document.getElementById('statusText'), sb = document.getElementById('statusBtns');
    // the page may be translated in place (i18n.js): accept the question in either language
    const isNewQ = t => /새로 시작할까요\?$/.test(t) || (!!window.I18n && I18n.lang !== 'ko' && t === I18n.t('진행 중인 판을 버리고 새로 시작할까요?'));
    if (st && sb) {
      // The status card sits right under the board, never over it: as a
      // floating card it hid the bottom row of the board (and the result
      // card the middle), which is exactly where you look in a replay.
      // Its slot keeps its height while empty, so nothing jumps.
      const bw = game.querySelector('.board-wrap');
      if (bw) { bw.after(st.parentElement); st.parentElement.classList.add('dock'); }
      replayBar(st.parentElement, sb);
      let cur = null;
      const sync = () => {
        const q = isNewQ(st.textContent.trim());
        st.parentElement.classList.toggle('mirrored', q);
        if (q && !cur) {
          const btns = [...sb.querySelectorAll('button')];
          if (btns.length < 2) return;
          cur = ask({
            title: '새 게임을 시작할까요?', body: '진행 중인 판은 사라져요.',
            cancel: btns[0].textContent, ok: btns[btns.length - 1].textContent,
            onCancel: () => btns[0].click(), confirm: () => btns[btns.length - 1].click(),
          });
          cur.onclose = () => { if (cur && isNewQ(st.textContent.trim())) btns[0].click(); cur = null; };
        } else if (!q && cur) { const c = cur; cur = null; c.onclose = null; c.close(); }
      };
      // The status line only shows when it offers something to press (a
      // result, a wall to confirm, a record being viewed). The turn line is
      // left to the turn glow and seat bars, the room state to the online
      // card; any other one-off message pops up as a short toast.
      // turn and thinking lines never pop up: the seat bars show them (see seatTidy). Checked in Korean and
      // in the page's current language, so English "Opponent's turn" is caught too.
      const TURN_KO = ['상대 차례', '내 차례', 'AI 차례', '둘 차례', '생각 중'];
      const TURN = t => /^\S+ 차례( · .*)?$/.test(t) || /( to move|'s turn|Your turn|Thinking)( · .*)?$/i.test(t)
        || TURN_KO.some(k => t === k || (window.I18n && I18n.t(k) === t));
      const PASS = /패스|\bpass(es|ed)?\b/i;
      let said = '', toastEl = null, toastT = 0;
      const toast = text => {
        if (!toastEl) {
          toastEl = document.createElement('div');
          toastEl.className = 'fx-toast'; toastEl.setAttribute('role', 'status');
          (game.querySelector('.board-wrap') || game).appendChild(toastEl);
        }
        toastEl.textContent = text;
        toastEl.classList.remove('on'); void toastEl.offsetWidth; toastEl.classList.add('on');
        clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('on'), 2600);
      };
      // the seat bar carries the turn: its state line only says "생각 중" (the AI is thinking) and is empty otherwise
      const THINK = t => /생각 중|Thinking/i.test(t) || (!!window.I18n && I18n.t('생각 중') === t);
      const seatTidy = () => {
        for (const s of document.querySelectorAll('.seat-bar .state')) {
          const t = s.textContent.trim();
          if (t && TURN(t) && !THINK(t)) s.textContent = '';
        }
      };
      if (!window.UI) new MutationObserver(seatTidy).observe(document.body, { childList: true, subtree: true, characterData: true });
      // a pass: the player's seat bar gets a short stamp (PASS) instead of a line of text
      const passed = t => {
        let best = null, len = 0;
        for (const b of document.querySelectorAll('.seat-bar')) {
          const nm = b.querySelector('.name');
          if (!nm) continue;
          const n = [...nm.childNodes].filter(x => !(x.classList && x.classList.contains('sub'))).map(x => x.textContent).join('').trim();
          if (n && t.includes(n) && n.length > len) { best = b; len = n.length; }
        }
        if (!best) return;
        best.dataset.pass = (window.I18n && I18n.t('패스')) || '패스';
        best.classList.remove('passed'); void best.offsetWidth; best.classList.add('passed');
        clearTimeout(best._pt); best._pt = setTimeout(() => best.classList.remove('passed'), 1900);
      };
      const quiet = () => {
        const t = st.textContent.trim(), btn = !!sb.querySelector('button');
        st.parentElement.classList.toggle('quiet', !btn);
        if (!btn && t && t !== said && !TURN(t) && t !== (window.Online?.status || '') && !document.body.classList.contains('setup')) {
          if (PASS.test(t)) passed(t); else toast(t);
        }
        said = btn ? '' : t;
      };
      new MutationObserver(() => { sync(); quiet(); }).observe(st, { childList: true, characterData: true, subtree: true });
      new MutationObserver(quiet).observe(sb, { childList: true });
      quiet();
    }

  }
  // ---------- who moves first (two on one device) ----------
  // A page names its two first-mover choices on <body data-first="흑|백">. In 둘이서 mode the setup card gets a
  // "먼저 두기" row with 랜덤 (a short roulette lands on one of the two). The choice is kept per game and the page
  // reads it with Fx.firstPick() (0 = the first name, 1 = the second). 새 게임 during a game asks again in a dialog.
  function firstPicker() {
    const names = (document.body.dataset.first || '').split('|').map(x => x.trim()).filter(Boolean);
    if (names.length !== 2) return;
    const gid = (location.pathname.split('/').filter(Boolean).pop() || '').replace(/\.html$/, '');
    const KEY = 'qqq-first-' + gid;
    const get = () => { try { return localStorage.getItem(KEY) === '1' ? 1 : 0; } catch { return 0; } };
    const put = v => { try { localStorage.setItem(KEY, String(v)); } catch {} };
    const isLocal = () => document.getElementById('tabLocal')?.getAttribute('aria-selected') === 'true';
    // roulette: the two choices take turns lighting up, slowing down, and land on a random one
    const roll = (seg, done) => {
      const bs = [...seg.children];
      if (still() || !bs.length) { done(Math.random() < 0.5 ? 0 : 1); return; }
      const pick = Math.random() < 0.5 ? 0 : 1;
      let n = 0;
      const tick = () => {
        bs.forEach((b, i) => b.classList.toggle('spin', i === n % 2));
        n++;
        if (n < 12 + pick) setTimeout(tick, 50 + n * n * 0.9);
        else { bs.forEach(b => b.classList.remove('spin')); done(pick); }
      };
      tick();
    };
    const row = (extra) => {
      const r = document.createElement('div');
      r.className = 'row first-pick' + (extra || '');
      r.innerHTML = '<span class="lbl">먼저 두기</span><div class="seg" role="group" aria-label="먼저 두기"></div>';
      const seg = r.querySelector('.seg');
      const paint = () => [...seg.children].forEach((b, i) => b.setAttribute('aria-pressed', String(i === get())));
      names.forEach((n, i) => {
        const b = document.createElement('button'); b.type = 'button'; b.dataset.v = String(i); b.textContent = n + ' 먼저';
        b.onclick = () => { put(i); paint(); };
        seg.append(b);
      });
      const rb = document.createElement('button'); rb.type = 'button'; rb.className = 'btn first-rnd'; rb.textContent = '랜덤';
      rb.onclick = () => { if (rb.disabled) return; rb.disabled = true; roll(seg, v => { put(v); paint(); rb.disabled = false; }); };
      r.append(rb);
      r._paint = paint; paint();
      return r;
    };
    // in the setup card (the start button stays in charge; no more skipping 시작)
    const ctl = document.querySelector('.panel.controls');
    const start = document.getElementById('startBtn');
    if (ctl && start) {
      const r = row(' setup-only');
      ctl.insertBefore(r, start);
      const show = () => { r.hidden = !isLocal(); if (!r.hidden) r._paint(); };
      show();
      document.querySelectorAll('.tabs button').forEach(b => new MutationObserver(show).observe(b, { attributes: true, attributeFilter: ['aria-selected'] }));
    } else if (ctl) {
      // pages without a setup card (the game starts on 둘이서): the row sits at the top of the controls and
      // applies from the next 새 게임
      const r = row('');
      ctl.insertBefore(r, ctl.firstElementChild);
      const show = () => { r.hidden = !isLocal(); if (!r.hidden) r._paint(); };
      show();
      document.querySelectorAll('.tabs button').forEach(b => new MutationObserver(show).observe(b, { attributes: true, attributeFilter: ['aria-selected'] }));
    }
    // 새 게임 while a two-player game runs: the choice is asked again (keeps the setting, offers a change)
    document.addEventListener('click', e => {
      const nb = e.target instanceof Element && e.target.closest('#newBtn');
      if (!nb || fpBypass || !isLocal() || document.body.classList.contains('setup') || !document.querySelector('.moves-list li')) return;
      e.stopImmediatePropagation(); e.preventDefault();
      const d = makeDialog('새 게임', { cls: 'dlg-small' });
      const r = row('');
      d.body.appendChild(r);
      d.actions([{ label: '취소' }, { label: '새 게임', primary: true, run: () => { fpBypass = true; nb.click(); fpBypass = false; } }]);
      d.open();
    }, true);
  }
  let fpBypass = false;

  // ---------- replay transport ----------
  // Shown in the status card while a past position is on the board (the
  // status then reads "… n / m"): first, back, play/pause, forward, last and
  // a scrubber. Drives the page through MoveList.nav (records.js), the same
  // path as tapping a move in the list, so every game gets it.
  function replayBar(box, btns) {
    const bar = document.createElement('div');
    bar.className = 'replay-bar'; bar.hidden = true;
    const pp = document.createElement('button');
    pp.type = 'button'; pp.className = 'rb-play'; pp.setAttribute('aria-label', '재생'); pp.title = '재생 / 정지';
    const range = document.createElement('input');
    range.type = 'range'; range.min = '0'; range.className = 'rb-range'; range.setAttribute('aria-label', '수 위치');
    bar.append(pp, range);
    box.insertBefore(bar, btns);
    let viewing = false, timer = 0;
    const nav = () => window.MoveList && MoveList.nav;
    const go = n => { const v = nav(); if (v) v.go(Math.max(0, Math.min(v.total, n))); };
    // one move forward now, whatever the previous move's animation is doing; false at the last move
    const stepNext = () => {
      const v = nav();
      if (!viewing || !v) return false;
      const cur = v.cur ?? v.total;
      if (cur >= v.total) return false;
      go(cur + 1); return true;
    };
    const stopPlay = () => { clearInterval(timer); timer = 0; bar.classList.remove('playing'); pp.setAttribute('aria-label', '재생'); };
    const startPlay = () => {
      const v = nav();
      if (!viewing || !v) return;
      if ((v.cur ?? v.total) >= v.total) go(0);
      bar.classList.add('playing'); pp.setAttribute('aria-label', '정지');
      timer = setInterval(() => { if (!stepNext()) stopPlay(); }, 900);
    };
    pp.addEventListener('click', () => (timer ? stopPlay() : startPlay()));
    range.oninput = () => { stopPlay(); range.style.setProperty('--pct', (100 * range.value / (+range.max || 1)) + '%'); go(+range.value); };
    // a tap on the board plays the next move at once (the move's animation is not waited for)
    const wrap = document.querySelector('.board-wrap');
    if (wrap) wrap.addEventListener('click', e => {
      const v = nav();
      if (!viewing || !v) return;
      if ((v.cur ?? v.total) >= v.total) return;
      e.stopPropagation(); e.preventDefault();
      stopPlay();
      stepNext();
    }, true);
    const update = () => {
      const v = nav(), t = (document.getElementById('statusText')?.textContent || '');
      viewing = !!v && /\d+\s*\/\s*\d+/.test(t) && !document.body.classList.contains('setup');
      bar.hidden = !viewing;
      box.classList.toggle('replaying', viewing);
      if (!viewing) { stopPlay(); return; }
      range.max = String(v.total); range.value = String(v.cur ?? v.total);
      range.style.setProperty('--pct', (v.total ? 100 * (v.cur ?? v.total) / v.total : 100) + '%');
    };
    document.addEventListener('movelist:render', () => setTimeout(update, 0));
    new MutationObserver(update).observe(document.getElementById('statusText'), { childList: true, characterData: true, subtree: true });
    new MutationObserver(update).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    update();
  }
  function homeLang() {
    if (document.body.classList.contains('shell') || document.querySelector('.lang-btn')) return;
    const h = document.querySelector('header'); if (!h || !window.I18n) return;
    const lb = document.createElement('button');
    lb.type = 'button'; lb.className = 'hbtn lang-btn home-lang'; lb.dataset.noI18n = '';
    lb.textContent = I18n.short(); lb.title = I18n.names[I18n.lang]; lb.setAttribute('aria-label', 'Language');
    I18n.picker(lb);
    h.appendChild(lb);
  }
  // The board flies between a game and the home page. flew(box): where it takes off, said by the page that is left; fly(transition, el): the page that comes
  // moves it by its transform alone, at the size of the larger of the two. So it goes on, and comes to stand rightly, while scripts keep a slow computer busy
  function flew(box) { try { sessionStorage.setItem('qqq-fly', JSON.stringify(box)); } catch { } }
  function fly(v, el) {
    let f = null; try { f = JSON.parse(sessionStorage.getItem('qqq-fly')); sessionStorage.removeItem('qqq-fly'); } catch { }
    if (!v || !el || !f || f.length !== 4 || !f.every(Number.isFinite) || still()) return;
    const r = el.getBoundingClientRect(), t = [r.left, r.top, r.width, r.height]; if (t[2] < 8 || f[2] < 8) return;
    const [, , W, H] = t[2]*t[3] > f[2]*f[3] ? t : f, way = ([x, y, w, h]) => { const s = Math.min(w/W, h/H); return `translate(${x + (w - W*s)/2}px, ${y + (h - H*s)/2}px) scale(${s})`; };
    const st = document.createElement('style'); st.textContent = `@keyframes heldFly { from { transform: ${way(f)}; } to { transform: ${way(t)}; } }
::view-transition-group(held) { width: ${W}px !important; height: ${H}px !important; transform-origin: 0 0 !important; animation-name: heldFly !important; animation-fill-mode: both !important; }`;
    document.head.append(st); v.finished.catch(() => { }).then(() => st.remove());
  }
  const FX_SRC = (document.currentScript && document.currentScript.src) || location.href;
  // run once the page has come to rest: loaded, its lit table on and the lamp up. For what is no part of the game itself
  function calm(run) {
    const look = n => document.body.classList.contains('scene-wait') && n < 60 ? setTimeout(look, 300, n + 1) : setTimeout(() => window.requestIdleCallback ? requestIdleCallback(run, { timeout: 3000 }) : run(), 2200);
    if (document.readyState === 'complete') look(0); else addEventListener('load', () => look(0), { once: true });
  }
  // the shared online pop-up on every game page (online.js shares the same load promise, and brings it itself where it only shows with somebody online)
  function popAll() {
    if (window.UI || !document.querySelector('#board, .game, .app')) return;
    if (!window.__olPopP) window.__olPopP = window.OlPop ? Promise.resolve(window.OlPop) : new Promise(ok => {
      const s = document.createElement('script'); s.src = new URL('ol-pop.js', FX_SRC).href;
      s.onload = () => ok(window.OlPop || null); s.onerror = () => ok(null); document.head.appendChild(s);
    });
    window.__olPopP.then(P => { if (P) P.mount(); });
  }
  const boot = () => { shell(); firstPicker(); homeLang(); setTimeout(popAll, 300); requestAnimationFrame(() => { document.body.classList.add('ready'); window.Boot?.done?.(); requestAnimationFrame(() => setTimeout(Sound.open, 0)); }); };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();

  // ---------- ?with=ai | local | online: the home page's window has asked already ----------
  // stage.js reads it itself; every other page has its tab pressed as soon as that is there (online.js adds one)
  { const q = new URLSearchParams(location.search), id = { ai: 'tabAi', local: 'tabLocal', online: 'tabOnline' }[q.get('with')], word = { ai: /^AI 대전$/, local: /^(둘이서|여럿이서)$/, online: /^온라인$/ }[q.get('with')], till = performance.now() + 5000;
    const press = () => {
      const b = document.getElementById(id) || [...document.querySelectorAll('.tabs [role="tab"]')].find(t => word.test((t.dataset.ko || t.textContent).trim()));
      if (!b || !document.body.classList.contains('ready')) return performance.now() < till && setTimeout(press, 50);
      if (b.getAttribute('aria-selected') !== 'true') b.click();
      if (![...q.keys()].some(k => k === 'level' || k === 'first')) { q.delete('with'); history.replaceState(history.state, '', location.pathname + (q.size ? '?' + q : '') + location.hash); }
    }; if (id) press(); }

  // ---------- mode switch gate ----------
  // Entering or leaving an online room throws away the current board before
  // the page's own mode handler runs. Ask first (the games already ask for
  // AI <-> local themselves, so those are left alone).
  let fxBypass = false;
  document.addEventListener('click', e => {
    const next = e.target instanceof Element && e.target.closest('.tabs button');
    if (!next || fxBypass) return;
    const cur = document.querySelector('.tabs button[aria-selected="true"]');
    if (!cur || cur === next) return;
    const curOnline = cur.id === 'tabOnline', nextOnline = next.id === 'tabOnline';
    if (curOnline === nextOnline) return;               // AI <-> local: the page's own askNew handles it
    if (window.Setup?.on() || !document.querySelector('.moves-list li')) return;   // nothing is running
    e.preventDefault(); e.stopPropagation();
    ask({
      title: curOnline ? '온라인 방에서 나갈까요?' : '온라인으로 바꿀까요?',
      body: curOnline ? '지금 두던 판과 방에서 나가요.' : '지금 두던 판은 사라지고 새 방을 준비해요.',
      cancel: '그대로 두기', ok: curOnline ? '나가기' : '온라인',
      confirm() {
        fxBypass = true;
        next.click();
        fxBypass = false;
      },
    });
  }, true);

  // ---------- confetti ----------
  let canvas = null, ctx = null, parts = [], raf = 0, last = 0;

  function fit() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(innerWidth * dpr);
    canvas.height = Math.round(innerHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  // paper that drifts down: low terminal speed, side-to-side flutter, a flat card turning in 3D
  // (width follows the cosine of its spin), so it reads as paper rather than sparks
  function spawn(n) {
    const w = innerWidth, css = getComputedStyle(document.documentElement);
    const own = (v, or) => window.UI ? `rgb(${UI.rgb(`var(${v})`).map(x => Math.round(x*255)).join()})` : css.getPropertyValue(v).trim() || or, pal = [own('--p1', '#5b93ff'), own('--p2', '#ffad70'), '#e6e9ef', '#9fb6dc'];
    for (let i = 0; i < n; i++) {
      parts.push({
        x: Math.random() * w, y: -20 - Math.random() * innerHeight * 0.55,
        vy: 70 + Math.random() * 60, sway: 18 + Math.random() * 26, ph: Math.random() * 6.28, fq: 1.6 + Math.random() * 1.6,
        w: 6 + Math.random() * 5, h: 9 + Math.random() * 6,
        spin: Math.random() * 6.28, vs: (Math.random() < 0.5 ? -1 : 1) * (3 + Math.random() * 5), tilt: (Math.random() - 0.5) * 1.2,
        color: pal[(Math.random() * pal.length) | 0], t: 0,
      });
    }
  }
  function tick(t) {
    raf = 0;
    if (!parts.length) { stop(); return; }
    const dt = last ? Math.min(0.05, (t - last) / 1000) : 1 / 60;
    last = t;
    const H = innerHeight;
    // the window can change size (or zoom) mid-celebration: refit, and clear the whole canvas in its own pixels.
    // Clearing innerWidth x innerHeight left the rest of a canvas sized for a wider window uncleared, so every
    // piece falling there left its fluttering path behind
    const dpr = Math.min(2, devicePixelRatio || 1);
    if (canvas.width !== Math.round(innerWidth * dpr) || canvas.height !== Math.round(H * dpr)) fit();
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.restore();
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.t += dt; p.y += p.vy * dt; p.spin += p.vs * dt;
      if (p.y > H + 30) { parts.splice(i, 1); continue; }
      const x = p.x + Math.sin(p.ph + p.t * p.fq) * p.sway, c = Math.cos(p.spin);
      ctx.globalAlpha = Math.min(1, p.t * 3, (H + 30 - p.y) / 160) * (0.75 + 0.25 * Math.abs(c));
      ctx.fillStyle = p.color;
      ctx.save(); ctx.translate(x, p.y); ctx.rotate(p.tilt + Math.sin(p.ph + p.t * p.fq) * 0.5); ctx.scale(c, 1);
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    raf = requestAnimationFrame(tick);
  }
  function stop() {
    cancelAnimationFrame(raf); raf = 0; last = 0;
    if (canvas) { canvas.remove(); canvas = null; ctx = null; }
    parts = [];
  }
  function celebrate() {
    if (still() || document.body.classList.contains('scene')) return;      // on the lit table the winner's light is the celebration
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.className = 'fx-confetti';
      canvas.setAttribute('aria-hidden', 'true');
      document.body.appendChild(canvas);
      ctx = canvas.getContext('2d');
      if (!ctx) { stop(); return; }
    }
    fit();
    spawn(innerWidth < 600 ? 42 : 70);
    last = 0;
    if (!raf) raf = requestAnimationFrame(tick);
  }

  // A won game is recorded through Records.save: celebrate once the board shows the result.
  function hookRecords() {
    const R = window.Records;
    if (!R || typeof R.save !== 'function' || R.save.__fx) return false;
    const save = R.save;
    R.save = function (rec) {
      const out = save.apply(this, arguments);
      if (out && /^(win|p1|p2)$/.test(String(out.result))) setTimeout(celebrate, 150);
      if (out) setTimeout(() => Sound.play(/^(win|p1|p2)$/.test(String(out.result)) ? 'win' : out.result === 'loss' ? 'loss' : 'draw'), 120);
      return out;
    };
    R.save.__fx = true;
    return true;
  }
  if (!hookRecords()) addEventListener('load', hookRecords, { once: true });
  addEventListener('pagehide', stop);

  window.Fx = { hints: Hints, celebrate, ask, dialog: makeDialog, pull, calm, flew, fly, sound: Sound, firstPick: () => { try { return localStorage.getItem('qqq-first-' + ((location.pathname.split('/').filter(Boolean).pop() || '').replace(/\.html$/, ''))) === '1' ? 1 : 0; } catch { return 0; } } };
})();

// win-rate line under each difficulty: when a game sets it (Stats.levelLine), it eases in instead of just appearing
(function () {
  const show = () => {
    const el = document.getElementById('levelStat');
    if (!el || !window.MutationObserver) return;
    new MutationObserver(() => {
      el.classList.remove('lvl-in'); void el.offsetWidth; el.classList.add('lvl-in');
    }).observe(el, { childList: true, characterData: true, subtree: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show); else show();
})();

// The small picture on a button does what the button does, on every game page: 무르기 goes back, 돌리기 turns, a new game starts afresh.
// A picture is the button's ::before (the toolbar) or its svg; parts of an svg may move one by one. Every other line picture is drawn anew, stroke after stroke.
(() => {
  const still = matchMedia('(prefers-reduced-motion: reduce)'), OUT = 'cubic-bezier(.2,.85,.25,1)', to = (...frames) => [...frames, { transform: 'none' }];
  const wide = (el, frames, ms, wait = 0) => { if (!el) return; el.style.transformBox = 'view-box'; el.style.transformOrigin = '50% 50%'; el.animate(frames, { duration: ms, delay: wait, easing: OUT }); };
  const lines = svg => { let n = 0; for (const e of svg.querySelectorAll('path, circle, rect, line, polyline')) {
    if (getComputedStyle(e).stroke === 'none') { wide(e, to({ transform: 'scale(.8)' }, { transform: 'scale(1.1)', offset: .55 }), 380); continue; }
    if (e.hasAttribute('stroke-dasharray')) continue; e.setAttribute('pathLength', '1');
    e.animate([{ strokeDasharray: '1 1', strokeDashoffset: 1 }, { strokeDasharray: '1 1', strokeDashoffset: 0 }], { duration: 420, delay: n++*80, easing: 'cubic-bezier(.5,0,.2,1)', fill: 'backwards' });
  } svg.animate(to({ transform: 'scale(.86)' }, { transform: 'scale(1.1)', offset: .55 }), { duration: 460, easing: OUT }); };
  const PICS = [
    ['.tb.give, .tb.ol-resign', to({ transform: 'none' }, { transform: 'rotate(12deg) skewY(-8deg)', offset: .3 }, { transform: 'rotate(-5deg) skewY(4deg)', offset: .65 }), 560],
    ['#undoBtn', to({ transform: 'none' }, { transform: 'translateX(-6px) rotate(-24deg)', offset: .35 }, { transform: 'translateX(1px) rotate(3deg)', offset: .75 }), 460],
    ['#newBtn', to({ transform: 'rotate(-180deg) scale(.7)' }, { transform: 'rotate(8deg) scale(1.08)', offset: .7 }), 540],
    ['#rotateBtn', to({ transform: 'rotate(-180deg)' }, { transform: 'rotate(9deg)', offset: .75 }), 560],
    ['#hintBtn', to({ transform: 'none' }, { transform: 'scale(1.28)', offset: .3 }, { transform: 'scale(.95)', offset: .65 }), 480],
    ['#logBtn', to({ transform: 'none' }, { transform: 'translateY(-5px)', offset: .35 }, { transform: 'translateY(1px)', offset: .75 }), 420],
    ['.tb-mode', to({ transform: 'rotate(-90deg) scale(.8)' }, { transform: 'rotate(5deg) scale(1.05)', offset: .7 }), 460],
    ['.vw-keys [data-k=first], .vw-keys [data-k=prev]', to({ transform: 'none' }, { transform: 'translateX(-4px)', offset: .35 }), 300],
    ['.vw-keys [data-k=next], .vw-keys [data-k=last]', to({ transform: 'none' }, { transform: 'translateX(4px)', offset: .35 }), 300],
    ['.vw-keys [data-k=play]', to({ transform: 'scale(.7)' }, { transform: 'scale(1.12)', offset: .6 }), 340],
    ['.wall-ov [data-a=rot]', to({ transform: 'rotate(-180deg)' }, { transform: 'rotate(8deg)', offset: .75 }), 420],
    ['.hbtn[data-k=help]', s => { const [mark, ring] = s.children; wide(mark, to({ transform: 'none' }, { transform: 'translateY(-3px) rotate(-10deg)', offset: .35 }, { transform: 'translateY(.5px) rotate(4deg)', offset: .7 }), 520); wide(ring, to({ transform: 'none' }, { transform: 'scale(1.1)', offset: .3 }), 420); }],
    ['.hbtn[data-k=records]', s => { const [hand, ring] = s.children; wide(hand, to({ transform: 'rotate(-360deg)' }), 720); wide(ring, to({ transform: 'none' }, { transform: 'rotate(-28deg)', offset: .4 }), 620); }],
    ['.hbtn[data-k=gear]', to({ transform: 'rotate(-120deg)' }, { transform: 'rotate(6deg)', offset: .75 }), 600],
    ['.hbtn[data-k=snd], .hbtn[data-k=mute]', s => { const [horn, air] = s.children; wide(horn, to({ transform: 'none' }, { transform: 'scale(.88)', offset: .3 }), 300); wide(air, [{ opacity: 0, transform: 'translateX(-3px)' }, { opacity: 1, transform: 'none' }], 360, 60); }],
  ];
  document.addEventListener('click', e => {
    const b = e.target.closest?.('button, a.ibtn, summary'); if (!b || still.matches || !b.animate) return; const q = PICS.find(p => b.matches(p[0])), s = b.querySelector('svg'); if (!q) { if (s?.getAttribute('viewBox') === '0 0 24 24') lines(s); return; }
    if (typeof q[1] === 'function') { if (s) q[1](s); return; }
    const how = { duration: q[2], easing: OUT }; if (b.matches('.tb')) b.animate(q[1], { ...how, pseudoElement: '::before' }); else s?.animate(q[1], how);
  });
})();
