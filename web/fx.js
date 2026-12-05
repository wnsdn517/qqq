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

  // ---------- tap ripple ----------
  addEventListener('pointerdown', e => {
    if (still() || !(e.target instanceof Element)) return;
    const el = e.target.closest('.btn, .tabs button, .seg button, .lobby-room, .card');
    if (!el || el.disabled) return;
    const r = el.getBoundingClientRect();
    const d = Math.max(r.width, r.height) * 1.9;
    const s = document.createElement('span');
    s.className = 'fx-ripple';
    s.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
    el.appendChild(s);
    s.addEventListener('animationend', () => s.remove(), { once: true });
    setTimeout(() => s.remove(), 900);
  }, { passive: true });

  // ---------- home cards: pointer spotlight + subtle 3D tilt ----------
  if (fine.matches) {
    addEventListener('pointermove', e => {
      if (still() || !(e.target instanceof Element)) return;
      const card = e.target.closest('.card');
      if (!card) return;
      const r = card.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
      card.style.setProperty('--mx', (px * 100).toFixed(1) + '%');
      card.style.setProperty('--my', (py * 100).toFixed(1) + '%');
      card.style.setProperty('--rx', ((0.5 - py) * 7).toFixed(2) + 'deg');
      card.style.setProperty('--ry', ((px - 0.5) * 9).toFixed(2) + 'deg');
      card.classList.add('tilting');
    }, { passive: true });
    addEventListener('pointerout', e => {
      if (!(e.target instanceof Element)) return;
      const card = e.target.closest('.card');
      if (!card || card.contains(e.relatedTarget)) return;
      card.classList.remove('tilting');
      card.style.removeProperty('--rx');
      card.style.removeProperty('--ry');
    }, { passive: true });
  }

  // ---------- one dialog for everything (rules, records, mode, confirmations) ----------
  // Centered card on wide screens, bottom sheet on phones. Content nodes are
  // moved in (not copied), so the page's own code keeps updating them.
  const ICON = {
    help: '<path d="M9.2 9.3a2.9 2.9 0 1 1 4.3 2.5c-.9.5-1.5 1.1-1.5 2.1v.4M12 17.6h.01" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/>',
    records: '<path d="M12 7.5V12l3 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M3.6 12a8.4 8.4 0 1 0 2.5-6M3.5 4.5v4h4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    mode: '<path d="M4 7h11M4 17h7M18 4l3 3-3 3M14 14l3 3-3 3M21 7h-3M21 17h-4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
    close: '<path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    snd: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    mute: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M16 9.5l5 5M21 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  };
  const svg = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;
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
    const api = {
      el: d, body: d.querySelector('.dlg-body'), foot: d.querySelector('.dlg-foot'),
      isOpen: () => !d.hidden && d.classList.contains('on'),
      open() {
        if (!d.hidden) return;
        d.hidden = false; openCount++;
        document.body.classList.add('dlg-open');
        requestAnimationFrame(() => d.classList.add('on'));
        setTimeout(() => (d.querySelector('.dlg-foot .btn.primary') || d.querySelector('.dlg-x')).focus({ preventScroll: true }), 40);
        api.onopen?.();
      },
      close() {
        if (d.hidden) return;
        d.classList.remove('on');
        d.hidden = true; openCount = Math.max(0, openCount - 1);
        if (!openCount) document.body.classList.remove('dlg-open');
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
    return api;
  }
  addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const open = [...document.querySelectorAll('.dlg:not([hidden])')].pop();
    if (open) { e.preventDefault(); open.querySelector('.dlg-x').click(); }
  });
  function ask(o) {
    const d = makeDialog(o.title, { alert: true, cls: 'dlg-small' });
    if (o.body) { const p = document.createElement('p'); p.className = 'dlg-text'; p.textContent = o.body; d.body.appendChild(p); }
    d.onclose = () => setTimeout(() => d.el.remove(), 0);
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
    let ac = null, on = true;
    try { on = localStorage.getItem('qqq-sound') !== '0'; } catch {}
    const ctx = () => {
      if (!ac) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return null; ac = new A(); }
      if (ac.state === 'suspended') ac.resume();
      return ac;
    };
    addEventListener('pointerdown', () => { if (on) ctx(); }, { passive: true, once: true });
    function tone(a, t, f, dur, vol, type = 'sine', f2 = 0) {
      const o = a.createOscillator(), g = a.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
    }
    function play(kind) {
      if (!on || document.hidden) return;
      const a = ctx(); if (!a) return;
      const t = a.currentTime + 0.005;
      if (kind === 'move') {
        const f = 520 + Math.random() * 90;
        tone(a, t, f, 0.09, 0.16, 'triangle', f * 0.55);
        tone(a, t, f * 2.7, 0.035, 0.05, 'sine');
        if (navigator.vibrate && matchMedia('(pointer: coarse)').matches) navigator.vibrate(8);
      } else if (kind === 'win') {
        [523, 659, 784, 1047].forEach((f, i) => tone(a, t + i * 0.09, f, 0.32, 0.12, 'triangle'));
        if (navigator.vibrate) navigator.vibrate([20, 40, 20]);
      } else if (kind === 'loss') {
        [392, 330, 262].forEach((f, i) => tone(a, t + i * 0.13, f, 0.36, 0.1, 'sine'));
      } else if (kind === 'draw') {
        [440, 440].forEach((f, i) => tone(a, t + i * 0.14, f, 0.22, 0.09, 'sine'));
      }
    }
    return {
      get on() { return on; },
      set(v) { on = v; try { localStorage.setItem('qqq-sound', v ? '1' : '0'); } catch {} },
      play,
    };
  })();

  // a new row in the move list = a move was played (re-renders keep the count, undo lowers it)
  function hookMoves() {
    const list = document.querySelector('.moves-list');
    if (!list) return;
    let n = list.children.length;
    new MutationObserver(() => {
      const m = list.children.length;
      if (m === n + 1 && !document.body.classList.contains('setup')) {
        Sound.play('move');
        const b = document.getElementById('board');
        if (b && !still()) { b.classList.remove('fx-tap'); void b.getBoundingClientRect(); b.classList.add('fx-tap'); }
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

  // pointer light over the board (mouse only)
  function hookLight() {
    const bw = document.querySelector('.board-wrap');
    if (!bw || !fine.matches) return;
    bw.addEventListener('pointermove', e => {
      if (still()) return;
      const r = bw.getBoundingClientRect();
      bw.style.setProperty('--lx', ((e.clientX - r.left) / r.width * 100).toFixed(1) + '%');
      bw.style.setProperty('--ly', ((e.clientY - r.top) / r.height * 100).toFixed(1) + '%');
      bw.classList.add('lit');
    }, { passive: true });
    bw.addEventListener('pointerleave', () => bw.classList.remove('lit'), { passive: true });
  }

  function shell() {
    hookMoves(); hookWake(); hookLight();
    const app = document.querySelector('.app'), header = app?.querySelector(':scope > header');
    const game = app?.querySelector(':scope > .game'), rail = app?.querySelector(':scope > .rail');
    if (!header || !game || !rail || !document.getElementById('board')) return;
    document.body.classList.add('shell');
    const tabs = header.querySelector('.tabs');

    // header buttons
    const acts = document.createElement('div');
    acts.className = 'hdr-acts';
    const hbtn = (k, label) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'hbtn'; b.title = label; b.setAttribute('aria-label', label);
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
      hbtn('records', '기록').addEventListener('click', () => dr.open());
    }
    const sb0 = hbtn(Sound.on ? 'snd' : 'mute', '소리');
    const paint = () => { sb0.querySelector('svg').outerHTML = svg(Sound.on ? 'snd' : 'mute'); sb0.setAttribute('aria-pressed', String(Sound.on)); sb0.title = Sound.on ? '소리 끄기' : '소리 켜기'; };
    sb0.addEventListener('click', () => { Sound.set(!Sound.on); paint(); if (Sound.on) Sound.play('move'); });
    paint();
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
            .filter(el => el !== start && el.offsetParent);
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
    if (st && sb) {
      // the status floats over the board as a card instead of sitting under it
      const bw = game.querySelector('.board-wrap');
      if (bw) { bw.appendChild(st.parentElement); st.parentElement.classList.add('float'); }
      let cur = null;
      const sync = () => {
        const q = /새로 시작할까요\?$/.test(st.textContent.trim());
        st.parentElement.classList.toggle('mirrored', q);
        if (q && !cur) {
          const btns = [...sb.querySelectorAll('button')];
          if (btns.length < 2) return;
          cur = ask({
            title: '새 게임을 시작할까요?', body: '진행 중인 판은 사라져요.',
            cancel: btns[0].textContent, ok: btns[btns.length - 1].textContent,
            onCancel: () => btns[0].click(), confirm: () => btns[btns.length - 1].click(),
          });
          const end = cur.onclose; cur.onclose = () => { end?.(); if (cur && /새로 시작할까요\?$/.test(st.textContent.trim())) btns[0].click(); cur = null; };
        } else if (!q && cur) { const c = cur; cur = null; c.onclose = () => setTimeout(() => c.el.remove(), 0); c.close(); }
      };
      // The status line only shows when it offers something to press (a
      // result, a wall to confirm, a record being viewed). The turn line is
      // left to the turn glow and seat bars, the room state to the online
      // card; any other one-off message pops up as a short toast.
      const TURN = /^\S+ 차례( · .*)?$/;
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
      const quiet = () => {
        const t = st.textContent.trim(), btn = !!sb.querySelector('button');
        st.parentElement.classList.toggle('quiet', !btn);
        if (!btn && t && t !== said && !TURN.test(t) && t !== (window.Online?.status || '') && !document.body.classList.contains('setup')) toast(t);
        said = btn ? '' : t;
      };
      new MutationObserver(() => { sync(); quiet(); }).observe(st, { childList: true, characterData: true, subtree: true });
      new MutationObserver(quiet).observe(sb, { childList: true });
      quiet();
    }

    // turn glow: a soft wash of the side to move's color on that player's side
    const bars = [...game.querySelectorAll('.seat-bar')];
    if (bars.length === 2) {
      const glow = document.createElement('div');
      glow.className = 'turn-glow'; glow.setAttribute('aria-hidden', 'true');
      glow.innerHTML = '<i class="tg-top"></i><i class="tg-bot"></i>';
      document.body.prepend(glow);
      const [top, bot] = bars, [gt, gb] = glow.children;
      const upd = () => {
        const set = (g, b) => {
          const on = b.classList.contains('active') && !document.body.classList.contains('setup');
          if (on) g.style.setProperty('--tc', getComputedStyle(b).getPropertyValue('--c').trim() || 'var(--p1)');
          g.classList.toggle('on', on);
        };
        const was = gt.classList.contains('on') ? 't' : gb.classList.contains('on') ? 'b' : '';
        set(gt, top); set(gb, bot);
        const now = gt.classList.contains('on') ? 't' : gb.classList.contains('on') ? 'b' : '';
        if (now && now !== was) {
          const g = now === 't' ? gt : gb;
          g.classList.remove('flash'); void g.offsetWidth; g.classList.add('flash');
        }
      };
      const mo = new MutationObserver(upd);
      for (const b of bars) mo.observe(b, { attributes: true, attributeFilter: ['class'] });
      mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
      upd();
    }
  }
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', shell, { once: true });
  else shell();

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
        // quoridor asks once more inside the board after leaving online: we already answered.
        setTimeout(() => {
          if (window.Setup?.on()) return;
          const b = document.querySelector('#statusBtns .btn.primary');
          if (b) b.click();
        }, 80);
      },
    });
  }, true);

  // ---------- confetti ----------
  const COLORS = ['#5b93ff', '#ff5d7a', '#4ade80', '#f6c453', '#c084fc', '#ffffff'];
  let canvas = null, ctx = null, parts = [], raf = 0, last = 0;

  function fit() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(innerWidth * dpr);
    canvas.height = Math.round(innerHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function spawn(x, y, n, spread, angle, power) {
    for (let i = 0; i < n; i++) {
      const a = angle + (Math.random() - 0.5) * spread;
      const v = power * (0.55 + Math.random() * 0.75);
      parts.push({
        x, y,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        w: 4 + Math.random() * 6, h: 3 + Math.random() * 5,
        rot: Math.random() * Math.PI * 2, vr: (Math.random() - 0.5) * 12,
        color: COLORS[(Math.random() * COLORS.length) | 0],
        life: 1.15 + Math.random() * 1.15,
        max: 2.3, round: Math.random() < 0.22,
      });
    }
  }
  function tick(t) {
    raf = 0;
    if (!parts.length) { stop(); return; }
    const dt = last ? Math.min(0.05, (t - last) / 1000) : 1 / 60;
    last = t;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life -= dt;
      if (p.life <= 0 || p.y > innerHeight + 60) { parts.splice(i, 1); continue; }
      p.vy += 1500 * dt;
      p.vx *= 0.995;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.rot += p.vr * dt;
      ctx.globalAlpha = Math.min(1, p.life / 0.45);
      ctx.fillStyle = p.color;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      if (p.round) { ctx.beginPath(); ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2); ctx.fill(); }
      else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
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
    if (still()) return;
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.className = 'fx-confetti';
      canvas.setAttribute('aria-hidden', 'true');
      document.body.appendChild(canvas);
      ctx = canvas.getContext('2d');
      if (!ctx) { stop(); return; }
    }
    fit();
    const w = innerWidth, h = innerHeight;
    spawn(w * 0.5, h * 0.6, 80, Math.PI * 1.05, -Math.PI / 2, 620);       // centre burst
    spawn(-10, h * 0.78, 38, 0.55, -Math.PI / 3.1, 680);                  // left cannon
    spawn(w + 10, h * 0.78, 38, 0.55, -Math.PI + Math.PI / 3.1, 680);     // right cannon
    last = 0;
    if (!raf) raf = requestAnimationFrame(tick);
    document.body.classList.add('fx-win');
    setTimeout(() => document.body.classList.remove('fx-win'), 2200);
    for (const cls of ['fx-flash', 'fx-ring']) {
      const e = document.createElement('i');
      e.className = cls;
      document.body.appendChild(e);
      setTimeout(() => e.remove(), 1400);
    }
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

  window.Fx = { celebrate, ask, dialog: makeDialog, sound: Sound };
})();
