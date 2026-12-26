// The first script of a game page, in <head>, before anything is drawn: day or night, where the title of the lobby will stand,
// a skeleton of the page and the offline copy (sw.js). fx.js sets the page up and then shows it (body.ready, see quoridor.css).
(() => {
  'use strict';
  const root = document.documentElement, get = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const theme = get('qqq-q-theme') || 'dark'; if (theme !== 'auto') root.dataset.theme = theme;
  // on a phone the table gets what the card leaves: as much as last time on a screen like this one (fitLobby of records.js measures it)
  const at = location.pathname.split('/').filter(Boolean).pop() + ' ' + innerWidth + 'x' + innerHeight;
  let seen = {}; try { seen = JSON.parse(get('qqq-hero') || '{}'); } catch { } if (seen[at]) root.style.setProperty('--hero', seen[at] + 'px'); else if (innerWidth < 900) root.classList.add('first');
  window.Boot = { hero(px) { if (seen[at] === px) return; delete seen[at]; seen[at] = px; const ks = Object.keys(seen); for (const k of ks.slice(0, Math.max(0, ks.length - 60))) delete seen[k]; try { localStorage.setItem('qqq-hero', JSON.stringify(seen)); } catch { } } };
  addEventListener('pagereveal', e => { if (e.viewTransition && matchMedia('(prefers-reduced-motion: reduce)').matches) e.viewTransition.skipTransition(); });
  // Nothing waits for the page to be put together: as soon as there is a body it shows where the board and the card will stand, or, where a game
  // goes on, the last picture of its board (ui.js). fx.js calls Boot.done() when the card is there; the board's shape stays until the scene is lit
  const id = at.split(' ')[0].replace(/\.html$/, ''), json = k => { try { return JSON.parse(get(k) || 'null'); } catch { return null; } }; let skel = null;
  const inGame = /^#./.test(location.hash) || /[?&]room=/.test(location.search), goesOn = !inGame && !/[?&](with|level|first)=/.test(location.search) && json('qqq-float')?.id === id;
  // back: a game goes on. The board only grows out of the small one of the home page: no camera flight, no pieces set down (stage-scene.js); until it stands
  // there (UI.back), or the player chooses something in the lobby after all
  window.Boot.back = goesOn; if (goesOn) for (const t of ['pointerdown', 'keydown']) addEventListener(t, () => { if (document.body?.classList.contains('setup')) window.Boot.back = false; }, true);
  addEventListener('pagereveal', e => { const v = e.viewTransition, i = skel?.querySelector('.held'); if (!v || !i) return; i.style.viewTransitionName = 'held'; window.Fx?.fly?.(v, i); v.finished.catch(() => { }).then(() => { i.style.viewTransitionName = ''; }); });
  function sketch() {
    const s = skel = document.createElement('div'), q = goesOn ? json('qqq-held') : null; s.id = 'skel'; s.setAttribute('aria-hidden', 'true');
    if (inGame || goesOn) {
      s.className = 'game-on'; const day = (root.dataset.theme || '') + matchMedia('(prefers-color-scheme: dark)').matches;
      if (q && q.id === id && q.box && q.w === innerWidth && Math.abs(q.h - innerHeight) <= 90 && q.th === day && /^data:image\/(webp|png);/.test(q.img)) { const i = new Image(); i.className = 'held'; i.alt = ''; i.decoding = 'sync'; i.src = q.img; ['left', 'top', 'width', 'height'].forEach((k, n) => { i.style[k] = q.box[n] + 'px'; }); s.append(i); }
      // a game that takes its time says so: a light runs along under the board
      const b = s.querySelector('.held'), w = document.createElement('i'); w.className = 'sk-wait'; if (b) { w.style.left = q.box[0] + q.box[2]/2 + 'px'; w.style.top = Math.min(innerHeight - 40, q.box[1] + q.box[3] + 6) + 'px'; } s.append(w);
    } else s.innerHTML = '<i class="sk-board"></i><div class="sk-card"><i class="sk-tabs"></i><svg class="sk-foes" viewBox="0 0 300 98"><circle cx="50" cy="49" r="23"/><circle cx="150" cy="49" r="23"/><circle cx="250" cy="49" r="23"/></svg><i class="sk-info"></i><i class="sk-row"></i><i class="sk-go"></i></div>';
    root.classList.add('skel'); document.body.prepend(s); setTimeout(window.Boot.done, 15000);
  }
  window.Boot.done = () => {
    const s = skel; if (!s || s.classList.contains('set')) return; s.classList.add('set'); const c = document.body.classList, t0 = performance.now();
    const look = () => { if (c.contains('scene-wait') && c.contains('setup') && performance.now() - t0 < 12000) return setTimeout(look, 50); s.classList.add('lit'); setTimeout(() => { s.remove(); root.classList.remove('skel'); }, 520); }; look();
  };
  if (document.body) sketch(); else { const o = new MutationObserver(() => { if (document.body) { o.disconnect(); sketch(); } }); o.observe(root, { childList: true }); }
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) addEventListener('load', () => navigator.serviceWorker.register('../sw.js', { scope: '../' }).catch(() => { }));
})();
