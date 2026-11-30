// Shared 도움말 panel for every game page. A page calls GameHelp.mount once with its own data;
// the tabs, the tap-to-advance walkthrough, the hint and the styling all live here, so a fix here reaches every game.
//
//   GameHelp.mount({
//     details:  <details class="panel help"> element (its <summary> is kept)
//     title:    cover heading, e.g. '쿼리도 · 게임 방법'
//     main:     cover summary text (the main content, shown before the walkthrough starts)
//     controls: [{ k: '말 이동', v: ': 칸을 탭하면 …' }]   // 조작방법 list: bold label + text
//     extra:    optional HTML (static figures) shown above the walkthrough, or a <template> element
//     steps:    [{ t: '목표', x: '설명', f: [{ c: 'frame caption', ...gameData }] }]
//     view:     svg viewBox for the walkthrough stage, e.g. '0 0 284 284'
//     draw(svg, frame, prevFrame)   game-specific: draws one frame into the cleared svg;
//                                   prevFrame is the previous frame in the same step (or null) for animations
//   })
//
// Every page needs the shared strings in en.json (조작방법, 게임방법, 화면을 터치하면 설명을 시작해요, 터치하여 다음으로).
(() => {
  const T = k => (window.I18n ? window.I18n.t(k) : k);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const CSS = `
.help-tabs { display: flex; gap: 6px; margin: 8px 0 10px; }
.help-tabs .btn { flex: 1; }
.help-ctl ul { margin: 0; padding-left: 18px; line-height: 1.7; font-size: 14px; color: var(--ink); }
.help-ctl li { margin: 0 0 6px; }
.gh-stage { cursor: pointer; }
.gh-stage svg { width: min(100%, 300px, 42vh); height: auto; display: block; margin: 0 auto; }
.gh-stage-wrap { display: grid; gap: 12px; padding: 4px 0 2px; }
.gh-top { text-align: center; font-weight: 700; color: var(--dim); font-variant-numeric: tabular-nums; font-size: 13px; }
.gh-text h3 { margin: 0; font-size: var(--fs-md, 16px); font-weight: 800; color: var(--ink); }
.gh-text p { margin: 4px 0 0; color: var(--dim); font-size: 13.5px; line-height: 1.6; }
.gh-text .gh-cap { color: var(--ink); font-weight: 700; min-height: 1.4em; margin-top: 6px; }
.gh-dots { display: flex; gap: 6px; justify-content: center; }
.gh-dots i { width: 7px; height: 7px; border-radius: 9px; background: var(--line); transition: width .2s, background .2s; }
.gh-dots i.on { width: 20px; background: var(--ink); }
.gh-hint { margin: 4px 0 0; text-align: center; color: var(--dim); font-size: 13px; animation: ghHint 1.6s ease-in-out infinite; }
.gh-hint[hidden] { display: none; }
@keyframes ghHint { 50% { opacity: .35; } }
@media (prefers-reduced-motion: reduce) { .gh-hint { animation: none; } }`;

  function injectCss() {
    if (document.getElementById('gameHelpCss')) return;
    const s = document.createElement('style'); s.id = 'gameHelpCss'; s.textContent = CSS; document.head.appendChild(s);
  }

  function mount(o) {
    injectCss();
    const details = o.details;
    const summary = details.querySelector('summary');
    const extraHtml = o.extra ? (o.extra instanceof HTMLTemplateElement ? o.extra.innerHTML : o.extra) : '';
    const ctl = (o.controls || []).map(c => `<li><b>${esc(T(c.k))}</b>${esc(T(c.v))}</li>`).join('');
    details.insertAdjacentHTML('beforeend', `
      <div class="help-tabs" role="tablist">
        <button type="button" class="btn" role="tab" data-gh="ctl" aria-selected="true">${esc(T('조작방법'))}</button>
        <button type="button" class="btn" role="tab" data-gh="rule" aria-selected="false">${esc(T('게임방법'))}</button>
      </div>
      <div class="help-ctl" data-gh-panel="ctl"><ul>${ctl}</ul></div>
      <div data-gh-panel="rule" hidden>
        ${extraHtml}
        <div class="gh-stage-wrap">
          <div class="gh-top"><span data-gh="step"></span></div>
          <div class="gh-stage"><svg viewBox="${esc(o.view)}" aria-hidden="true" data-gh="svg"></svg></div>
          <div class="gh-text"><h3 data-gh="title"></h3><p data-gh="text"></p><p class="gh-cap" data-gh="cap"></p></div>
          <div class="gh-dots" data-gh="dots"></div>
          <p class="gh-hint" data-gh="hint" hidden></p>
        </div>
      </div>`);
    const q = s => details.querySelector(s);
    const svg = q('[data-gh="svg"]'), dots = q('[data-gh="dots"]'), hint = q('[data-gh="hint"]');
    const steps = o.steps;
    steps.forEach(() => dots.appendChild(document.createElement('i')));
    const SVGNS = 'http://www.w3.org/2000/svg';
    let step = 0, frame = 0, cover = true, hintT = null;

    const frameData = () => steps[step].f[frame];
    function draw(prev) {
      svg.textContent = '';
      o.draw(svg, frameData(), prev, SVGNS);
    }
    function paint() {
      const st = steps[step];
      q('[data-gh="step"]').textContent = cover ? '' : `${step + 1} / ${steps.length}`;
      q('[data-gh="title"]').textContent = cover ? T(o.title) : T(st.t);
      q('[data-gh="text"]').textContent = cover ? T(o.main) : T(st.x);
      q('[data-gh="cap"]').textContent = cover ? '' : T(frameData().c || '');
      [...dots.children].forEach((d, i) => d.classList.toggle('on', !cover && i === step));
      hint.textContent = T(cover ? '화면을 터치하면 설명을 시작해요' : '터치하여 다음으로');
      hint.hidden = true; clearTimeout(hintT);
      hintT = setTimeout(() => { hint.hidden = false; }, 2500);   // the hint appears only after a pause
    }
    function restart() { cover = true; step = 0; frame = 0; draw(null); paint(); }
    // one tap: next frame of this step, then the next step, then back to the summary
    function advance() {
      // prev is the previous frame of the same step only; a step change starts fresh (no glide from the last step)
      const prev = (cover || frame === steps[step].f.length - 1) ? null : frameData();
      if (cover) { cover = false; step = 0; frame = 0; }
      else if (frame < steps[step].f.length - 1) frame++;
      else if (step < steps.length - 1) { step++; frame = 0; }
      else { restart(); return; }
      draw(prev);
      paint();
    }
    function tab(ctl) {
      details.querySelector('[data-gh-panel="ctl"]').hidden = !ctl;
      details.querySelector('[data-gh-panel="rule"]').hidden = ctl;
      details.querySelectorAll('[data-gh]').forEach(b => {
        if (b.tagName !== 'BUTTON') return;
        const on = (b.dataset.gh === 'ctl') === ctl;
        b.classList.toggle('primary', on); b.setAttribute('aria-selected', String(on));
      });
      if (!ctl) restart(); else clearTimeout(hintT);
    }
    details.querySelector('[data-gh="ctl"]').addEventListener('click', () => tab(true));
    details.querySelector('[data-gh="rule"]').addEventListener('click', () => tab(false));
    svg.addEventListener('click', advance);
    // the walkthrough runs only while the 도움말 panel is open; it opens on 조작방법
    details.addEventListener('toggle', () => {
      if (details.open) { tab(true); return; }
      clearTimeout(hintT);
      try { localStorage.setItem('qqq-howto-seen', '1'); } catch (e) {}
    });
    let seen = false; try { seen = !!localStorage.getItem('qqq-howto-seen'); } catch (e) {}
    return { details, firstVisit: !seen, summary };
  }

  window.GameHelp = { mount };
})();
