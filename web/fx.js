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

  // ---------- in-game mode switch (shared by every game page) ----------
  // A small icon button is added to the play control row; it opens a bottom
  // sheet with the page's own mode tabs, so each game keeps its logic and
  // still gets the same, reachable switch during play.
  const DESC = { tabAi: 'AI와 대전', tabLocal: '한 기기로 번갈아', tabOnline: '방 코드로 친구와' };
  function mountMode() {
    if (!document.getElementById('board') || !document.querySelector('.tabs')) return;
    const row = [...document.querySelectorAll('.rail .panel.controls .row.play-only')].pop();
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'btn icon fx-mode-btn';
    btn.title = '모드 바꾸기'; btn.setAttribute('aria-label', '모드 바꾸기');
    btn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M4 12h16M4 17h7M17 5v4M9 15v4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
    if (row) row.appendChild(btn); else { btn.classList.add('fx-mode-float'); document.body.appendChild(btn); }

    const sheet = document.createElement('div');
    sheet.className = 'fx-sheet'; sheet.id = 'fxSheet'; sheet.hidden = true;
    sheet.innerHTML = `
      <div class="fx-sheet-bg" data-close></div>
      <div class="fx-sheet-card" role="dialog" aria-modal="true" aria-labelledby="fxSheetTitle">
        <div class="fx-sheet-grab" aria-hidden="true"></div>
        <h2 id="fxSheetTitle">모드 바꾸기</h2>
        <div class="fx-sheet-tabs"></div>
        <div class="fx-sheet-actions">
          <button type="button" class="btn primary grow" data-new>새 게임</button>
          <button type="button" class="btn grow" data-close>닫기</button>
        </div>
      </div>`;
    document.body.appendChild(sheet);

    const list = sheet.querySelector('.fx-sheet-tabs');
    const open = () => {
      list.innerHTML = '';
      for (const t of document.querySelectorAll('.tabs button')) {
        const id = t.id || '';
        const card = document.createElement('button');
        card.type = 'button'; card.className = 'fx-mode-card';
        card.setAttribute('aria-pressed', String(t.getAttribute('aria-selected') === 'true'));
        card.innerHTML = `<span class="fx-mode-ic" style="--ico:${getComputedStyle(t).getPropertyValue('--ico')}"></span>` +
          `<span class="fx-mode-txt"><b>${t.textContent.trim()}</b><i>${DESC[id] || ''}</i></span>`;
        card.addEventListener('click', () => { close(); t.click(); });
        list.appendChild(card);
      }
      const nb = document.getElementById('newBtn');
      sheet.querySelector('[data-new]').hidden = !nb;
      sheet.hidden = false;
      requestAnimationFrame(() => sheet.classList.add('on'));
      document.body.classList.add('fx-sheet-open');
    };
    const close = () => {
      sheet.classList.remove('on');
      document.body.classList.remove('fx-sheet-open');
      setTimeout(() => { if (!sheet.classList.contains('on')) sheet.hidden = true; }, 220);
    };
    btn.addEventListener('click', open);
    for (const c of sheet.querySelectorAll('[data-close]')) c.addEventListener('click', close);
    sheet.querySelector('[data-new]').addEventListener('click', () => {
      close();
      document.getElementById('newBtn')?.click();
    });
    addEventListener('keydown', e => { if (e.key === 'Escape' && !sheet.hidden) close(); });
  }
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', mountMode, { once: true });
  else mountMode();

  // ---------- mode switch gate ----------
  // Entering or leaving an online room throws away the current board before
  // the page's own mode handler runs. Ask first (the games already ask for
  // AI <-> local themselves, so those are left alone).
  let fxBypass = false;
  function openAsk(o) {
    const sheet = document.createElement('div');
    sheet.className = 'fx-sheet';
    sheet.innerHTML = `
      <div class="fx-sheet-bg" data-cancel></div>
      <div class="fx-sheet-card fx-ask" role="alertdialog" aria-modal="true" aria-labelledby="fxAskTitle">
        <div class="fx-sheet-grab" aria-hidden="true"></div>
        <h2 id="fxAskTitle"></h2>
        <p class="fx-ask-body"></p>
        <div class="fx-sheet-actions">
          <button type="button" class="btn grow" data-cancel>그대로 두기</button>
          <button type="button" class="btn primary grow" data-ok>바꾸기</button>
        </div>
      </div>`;
    sheet.querySelector('h2').textContent = o.title;
    sheet.querySelector('.fx-ask-body').textContent = o.body;
    sheet.querySelector('[data-ok]').textContent = o.ok || '바꾸기';
    document.body.appendChild(sheet);
    document.body.classList.add('fx-sheet-open');
    requestAnimationFrame(() => sheet.classList.add('on'));
    const close = () => {
      sheet.classList.remove('on');
      document.body.classList.remove('fx-sheet-open');
      setTimeout(() => sheet.remove(), 220);
    };
    for (const c of sheet.querySelectorAll('[data-cancel]')) c.addEventListener('click', close);
    sheet.querySelector('[data-ok]').addEventListener('click', () => { close(); o.confirm?.(); });
    addEventListener('keydown', e => { if (e.key === 'Escape') close(); }, { once: true });
    setTimeout(() => sheet.querySelector('[data-ok]').focus(), 60);
  }
  document.addEventListener('click', e => {
    const next = e.target instanceof Element && e.target.closest('.tabs button');
    if (!next || fxBypass) return;
    const cur = document.querySelector('.tabs button[aria-selected="true"]');
    if (!cur || cur === next) return;
    const curOnline = cur.id === 'tabOnline', nextOnline = next.id === 'tabOnline';
    if (curOnline === nextOnline) return;               // AI <-> local: the page's own askNew handles it
    if (window.Setup?.on() || !document.querySelector('.moves-list li')) return;   // nothing is running
    e.preventDefault(); e.stopPropagation();
    openAsk({
      title: curOnline ? '온라인 방에서 나갈까요?' : '온라인으로 바꿀까요?',
      body: curOnline ? '지금 두던 판과 방에서 나가요.' : '지금 두던 판은 사라지고 새 방을 준비해요.',
      ok: curOnline ? '나가기' : '온라인',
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
      return out;
    };
    R.save.__fx = true;
    return true;
  }
  if (!hookRecords()) addEventListener('load', hookRecords, { once: true });
  addEventListener('pagehide', stop);

  window.Fx = { celebrate };
})();
