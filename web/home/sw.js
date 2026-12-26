// Every page and file is kept on the device and comes from there, at once and without the network. A new version (CACHE, raised with
// every change) is fetched in the background as one set and takes over when it is complete: the home page then loads itself again.
// On localhost the network always wins, so a change shows right away.
const CACHE = 'qqq-v321';
// Everything a game needs offline, precached on install. tools/sw-files.test.mjs checks that every
// file in web/ is listed here (add new pages, scripts and dictionaries).
const GAMES = 'abalone amazons ataxx backgammon baghchal blackjack blocks bloom bluff boxes breakthrough checkers chess clobber connect6 daifugo davinci dodgem domineering fourrow ginrummy go gomoku halma hearts hex holdem janggi konane letters liar liars loa mancala marble mastermind mirrors morris onecard pentago pente quarto quoridor reversi rings seabattle shards shogi stats-overview swordcards tablut tower shobu traits utictac yacht yinsh yut'.split(' ');
const ASSETS = 'boot.js ui.js odds.js abalone-ai.wasm.js amazons-ai.wasm.js amazons-net.js amazons-net.wasm.js fourrow-ai.wasm.js five-ai.wasm.js five-ai.js six-ai.wasm.js reversi-ai.wasm.js reversi-book.js reversi-ai-free.wasm.js ai-kit.js chat.js common.css ctable-ui.js ctable.js eval-kit.js fx.js help.js i18n.js icon.svg inapp.js lobby.js manifest.webmanifest mpoker.js ol-pop.js onecard-online.js online.js quoridor-ai.wasm.js quoridor-cnn.js quoridor-book.js records.js stats.js stage.js stage.css stage-scene.js rooms.js reversi-scene.js amazons-scene.js tower-scene.js tower-ai.wasm.js blocks-ai.wasm.js pentago-ai.wasm.js tablut-ai.wasm.js shobu-scene.js shobu-ai.wasm.js shogi-scene.js shogi-glyphs.js shogi-ai.wasm.js yinsh-scene.js yinsh-ai.wasm.js cry-glyphs.js cry-light.js abalone-scene.js janggi-scene.js stones-scene.js fourrow-scene.js men-scene.js ataxx-world.js breakthrough-world.js connect6-world.js pente-world.js go-world.js gomoku-world.js checkers-world.js tablut-world.js chess-scene.js hex-scene.js mancala-scene.js boxes-scene.js blocks-scene.js pentago-scene.js theseus-remote.js janggi-remote.js janggi-glyphs.js janggi.css quoridor-review.js quoridor-records.js quoridor-scene.js quoridor-sound.js quoridor.css tq-code.js game-info.js'.split(' ');
// dictionaries <name>.<lang>.json; ko is the source text, en the fallback of every other language (always cached);
// another language's set is cached when a page asks for it (i18n.js, message {lang})
const DICTS = 'connect6 abalone amazons ataxx backgammon baghchal blackjack blocks bloom bluff boxes breakthrough checkers chess clobber daifugo davinci dodgem domineering fourrow ginrummy go gomoku halma hearts hex holdem index janggi konane letters liar liars loa mancala marble mastermind mirrors morris onecard pentago pente quarto quoridor reversi rings seabattle shards shogi stats-overview swordcards tablut tower shobu traits utictac yacht yinsh yut'.split(' ');
const LANGS = ['en', 'ja', 'zh', 'es', 'fr', 'de', 'pt'];
const dictFiles = l => ['./' + l + '.json', ...DICTS.map(d => './' + d + '.' + l + '.json')];
const PAGES = ['./', ...GAMES.map(g => './' + g + '/'), './manifest.webmanifest', ...ASSETS.map(a => './' + a), ...dictFiles('en'), './chess.ko.json'];

self.addEventListener('install', e => {
  // a few at a time: on the first visit the game itself comes first
  const left = [...PAGES]; e.waitUntil(caches.open(CACHE).then(c => Promise.all(Array.from({ length: 8 }, async () => { for (let u; (u = left.shift());) await c.add(new Request(u, { cache: 'no-cache' })).catch(() => {}); }))));
  self.skipWaiting();
});
// a page in another language: keep that language's dictionaries too
self.addEventListener('message', e => {
  const l = e.data && e.data.lang;
  if (LANGS.includes(l)) e.waitUntil(caches.open(CACHE).then(c => Promise.all(dictFiles(l).map(u => c.match(u).then(m => m || c.add(u).catch(() => {}))))));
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
    const file = url.origin + url.pathname, load = () => fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }).then(res => save(file, res));
    if (location.hostname !== 'localhost') { e.respondWith(caches.open(CACHE).then(c => c.match(file)).then(m => m || load().catch(err => { if (req.mode === 'navigate') return caches.match('./').then(h => h || Promise.reject(err)); throw err; }))); return; }
    const net = load();
    const fallback = () => caches.match(req, { ignoreSearch: true }).then(m => m || (req.mode === 'navigate' ? caches.match('./') : undefined));
    e.respondWith(Promise.race([net, new Promise((_, rej) => setTimeout(rej, 4000))])
      .catch(() => fallback().then(m => m || net)));
  } else if (/^(fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.jsdelivr\.net)$/.test(url.hostname)) {
    // fonts and the P2P library: cache first, they never change
    e.respondWith(caches.match(req).then(m => m || fetch(req).then(res => save(req, res))));
  }
});
