// Offline support: every page is cached the first time it loads and served
// from the cache when the network is gone. Online, the network always wins
// (so new versions show up right away); a slow network falls back after 4 s.
const CACHE = 'qqq-v172';
const PAGES = ['./', ...'chess go pente utictac pig mastermind ginrummy abalone dodgem pentago halma baghchal quoridor reversi gomoku amazons hex connect6 ataxx boxes loa mancala tablut breakthrough morris checkers konane domineering clobber fourrow marble liars yacht bluff hearts daifugo onecard oldmaid sevens blackjack holdem liar yut seabattle janggi backgammon shards quarto mirrors rings bloom letters swordcards davinci tower traits blocks'.split(' ').map(g => './' + g + '/'), './manifest.webmanifest', './icon.svg', './help.js', './inapp.js', './online.js', './ol-pop.js', './mpoker.js', './ctable.js', './ctable-ui.js', './onecard-online.js', './chat.js', './lobby.js', './fx.js', './common.css', './records.js', './quoridor-ai.wasm.js', './i18n.js', './en.json', './hearts.en.json', './daifugo.en.json', './onecard.en.json', './oldmaid.en.json', './sevens.en.json', './blackjack.en.json', './holdem.en.json', './liar.en.json', './yut.en.json', './seabattle.en.json', './janggi.en.json', './backgammon.en.json', './shards.en.json', './mirrors.en.json', './traits.en.json', './blocks.en.json', './rings.en.json', './bloom.en.json', './letters.en.json', './swordcards.en.json', './davinci.en.json', './tower.en.json', './quarto.en.json', './chess-pieces/dgra-sheet.svg'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(PAGES.map(u => c.add(u).catch(() => {})))));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

function save(req, res) { if (res && (res.ok || res.type === 'opaque')) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(req, cp)); } return res; }

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    // no-cache: always ask the server (a cheap 304 when nothing changed), never a stale HTTP-cache copy
    // saved without the query, so ?room= links do not pile up copies of the same page
    const net = fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }).then(res => save(url.origin + url.pathname, res));
    const fallback = () => caches.match(req, { ignoreSearch: true }).then(m => m || (req.mode === 'navigate' ? caches.match('./') : undefined));
    e.respondWith(Promise.race([net, new Promise((_, rej) => setTimeout(rej, 4000))])
      .catch(() => fallback().then(m => m || net)));
  } else if (/^(fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.jsdelivr\.net)$/.test(url.hostname)) {
    // fonts and the P2P library: cache first, they never change
    e.respondWith(caches.match(req).then(m => m || fetch(req).then(res => save(req, res))));
  }
});
