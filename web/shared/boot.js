// The first script of a game page, in <head>, before anything is drawn: day or night, where the title of the lobby will stand,
// and the offline copy (sw.js). fx.js sets the page up and then shows it (body.ready, see quoridor.css).
(() => {
  'use strict';
  const root = document.documentElement, get = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const theme = get('qqq-q-theme') || 'dark'; if (theme !== 'auto') root.dataset.theme = theme;
  // on a phone the table gets what the card leaves: as much as last time on a screen like this one (fitLobby of records.js measures it)
  const at = location.pathname.split('/').filter(Boolean).pop() + ' ' + innerWidth + 'x' + innerHeight;
  let seen = {}; try { seen = JSON.parse(get('qqq-hero') || '{}'); } catch { } if (seen[at]) root.style.setProperty('--hero', seen[at] + 'px'); else if (innerWidth < 900) root.classList.add('first');
  window.Boot = { hero(px) { if (seen[at] === px) return; delete seen[at]; seen[at] = px; const ks = Object.keys(seen); for (const k of ks.slice(0, Math.max(0, ks.length - 60))) delete seen[k]; try { localStorage.setItem('qqq-hero', JSON.stringify(seen)); } catch { } } };
  addEventListener('pagereveal', e => { if (e.viewTransition && matchMedia('(prefers-reduced-motion: reduce)').matches) e.viewTransition.skipTransition(); });
  // the files lie on this device (sw.js): the page shows once it is put together, not piece by piece
  if (navigator.serviceWorker?.controller) { const l = document.createElement('link'); l.rel = 'expect'; l.setAttribute('href', '#put-together'); l.setAttribute('blocking', 'render'); document.head.append(l); }
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) addEventListener('load', () => navigator.serviceWorker.register('../sw.js', { scope: '../' }).catch(() => { }));
})();
