// Every page and file is kept on the device and comes from there, at once and without the network. A new version is fetched in the
// background and takes over when it is complete: the home page then loads itself again. Only the files that have changed are fetched.
// The deploy (.github/workflows/pages.yml) writes the next line anew: HASH says what every file holds, CACHE is one name per state of
// the site. Without it (localhost) everything is fetched, and there the network always wins, so a change shows right away.
const CACHE = 'qqq-dev', HASH = {};
// Everything a game needs offline, precached on install. tools/sw-files.test.mjs checks that every
// file in web/ is listed here (add new pages, scripts and dictionaries).
const GAMES = 'splendor uno robo77 dobble halligalli rummikub abalone amazons ataxx backgammon baghchal blackjack blocks bloom bluff boxes breakthrough checkers chess clobber connect6 daifugo davinci dodgem domineering fourrow ginrummy go gomoku gostop halma hearts hex holdem janggi konane letters liar liars loa mancala marble mastermind mirrors morris onecard pentago pente quarto quoridor reversi rings seabattle shards shogi stats-overview swordcards tablut tower shobu traits utictac yacht yinsh yut'.split(' ');
const ASSETS = 'warm.js link.js card-ai.js card-ai.wasm.js cards-table.js cards-scene.js cards-page.js cards.css holdem-rules.js holdem-cards.js holdem-table.js gostop-rules.js gostop-cards.js gostop-table.js uno-rules.js uno-cards.js uno-table.js uno-ai.wasm.js robo77-rules.js robo77-cards.js robo77-table.js dobble-rules.js dobble-cards.js dobble-table.js dobble-pictures.webp dobble-pictures.txt halligalli-rules.js halligalli-cards.js halligalli-table.js halligalli-fruits.webp halligalli-fruits.txt rummikub-rules.js rummikub-cards.js rummikub-table.js rummikub-ai.wasm.js splendor-rules.js splendor-cards.js splendor-table.js splendor-ai.wasm.js davinci-rules.js davinci-cards.js davinci-table.js qr.js ai-remote.js boot.js ui.js odds.js abalone-ai.wasm.js amazons-ai.wasm.js amazons-net.js amazons-net.wasm.js fourrow-ai.wasm.js five-ai.wasm.js five-ai.js six-ai.wasm.js reversi-ai.wasm.js reversi-book.js reversi-house.js house.js house-ai.js house-ai.wasm.js quoridor-many.js quoridor-many-ai.wasm.js reversi-ai-free.wasm.js ai-kit.js chat.js common.css ctable-ui.js ctable.js eval-kit.js fx.js help.js i18n.js icon.svg inapp.js lobby.js manifest.webmanifest mpoker.js ol-pop.js onecard-online.js online.js quoridor-ai.wasm.js quoridor-cnn.js quoridor-book.js records.js stats.js review.js stage.js stage.css stage-scene.js rooms.js reversi-scene.js amazons-scene.js tower-scene.js tower-ai.wasm.js blocks-ai.wasm.js pentago-ai.wasm.js tablut-ai.wasm.js shobu-scene.js shobu-ai.wasm.js shogi-scene.js shogi-glyphs.js chess-ai.wasm.js shogi-ai.wasm.js yinsh-scene.js yinsh-ai.wasm.js cry-glyphs.js cry-light.js abalone-scene.js janggi-scene.js stones-scene.js fourrow-scene.js men-scene.js ataxx-world.js breakthrough-world.js connect6-world.js pente-world.js go-world.js gomoku-world.js checkers-world.js tablut-world.js chess-scene.js hex-scene.js mancala-scene.js boxes-scene.js blocks-scene.js pentago-scene.js theseus-remote.js janggi-remote.js janggi-glyphs.js janggi.css quoridor-review.js quoridor-records.js quoridor-house.js quoridor-scene.js quoridor-sound.js quoridor.css tq-code.js game-info.js'.split(' ');
// dictionaries <name>.<lang>.json; ko is the source text, en the fallback of every other language (always cached);
// another language's set is cached when a page asks for it (i18n.js, message {lang})
const DICTS = 'splendor uno robo77 dobble halligalli rummikub connect6 abalone amazons ataxx backgammon baghchal blackjack blocks bloom bluff boxes breakthrough checkers chess clobber daifugo davinci dodgem domineering fourrow ginrummy go gomoku gostop halma hearts hex holdem index janggi konane letters liar liars loa mancala marble mastermind mirrors morris onecard pentago pente quarto quoridor reversi rings seabattle shards shogi stats-overview swordcards tablut tower shobu traits utictac yacht yinsh yut'.split(' ');
const LANGS = ['en', 'ja', 'zh', 'es', 'fr', 'de', 'pt'];
const PARTS = ['online', 'board', 'records', 'games', 'cards'];      // the shared texts of i18n.js in parts
const dictFiles = l => ['./' + l + '.json', ...[...PARTS, ...DICTS].map(d => './' + d + '.' + l + '.json')];
const PAGES = ['./', ...GAMES.map(g => './' + g + '/'), './manifest.webmanifest', ...ASSETS.map(a => './' + a), ...dictFiles('en'), './chess.ko.json'];

// on mobile data, with data saving on or on a very slow line only what is opened is kept; the rest follows later, on another line
const thrifty = () => { const n = navigator.connection; return !!n && (n.saveData || n.type === 'cellular' || /2g/.test(n.effectiveType || '')); };
const HOME = ['./', ...'manifest.webmanifest common.css i18n.js records.js lobby.js ol-pop.js fx.js inapp.js'.split(' ').map(f => './' + f)];

const full = u => new URL(u, location.href).href.split(/[?#]/)[0];
const name = u => { const root = full('./'), f = full(u); return f.startsWith(root) ? f.slice(root.length) : null; };   // as in HASH: '', 'gomoku/', 'ui.js'
const sha = async body => [...new Uint8Array(await crypto.subtle.digest('SHA-256', body))].slice(0, 6).map(b => b.toString(16).padStart(2, '0')).join('');
// keeps a file if it is the one of this version; false: it is another one
async function put(c, u, res) {
  const body = await res.arrayBuffer(), h = HASH[name(u)];
  if (h && await sha(body) !== h) return false;
  await c.put(full(u), new Response(body, { headers: res.headers })); return true;
}
// the browser's own copy will do if it is right; if the server still hands out the old file, ask past it
async function get(c, u) {
  const h = HASH[name(u)], res = await fetch(full(u), { cache: h ? 'default' : 'no-cache' });
  if (!res.ok || await put(c, u, res) || !h) return;
  const again = await fetch(full(u) + '?v=' + h, { cache: 'no-store' }); if (again.ok) await put(c, u, again);
}
// fetches what is not there yet, a few at a time: on the first visit the game itself comes first
async function getAll(c, list) {
  const have = new Set((await c.keys()).map(r => r.url)), left = [...new Set(list.map(full))].filter(u => !have.has(u));
  await Promise.all(Array.from({ length: 8 }, async () => { for (let u; (u = left.shift());) await get(c, u).catch(() => {}); }));
}
// takes over from the version before whatever is still the same (and the fonts); returns what has changed
async function takeOver(c) {
  const changed = [];
  for (const k of await caches.keys()) {
    if (k === CACHE || !k.startsWith('qqq-')) continue;
    const old = await caches.open(k);
    for (const req of await old.keys()) {
      const n = name(req.url), res = await old.match(req); if (!res) continue;
      if (n === null) await c.put(req, res); else if (HASH[n] && !await put(c, req.url, res)) changed.push(req.url);
    }
  }
  return changed;
}
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(async c => getAll(c, [...await takeOver(c).catch(() => []), ...(thrifty() ? HOME : PAGES)])));
  self.skipWaiting();
});
// what was left out on mobile data, or because the line broke off
let filled = false;
const fill = async () => { if (filled || thrifty()) return; filled = true; await getAll(await caches.open(CACHE), PAGES); };
// from every page (i18n.js): the files it came with, which on a first visit did not pass through here, and its language
self.addEventListener('message', e => {
  const { lang, used } = e.data || {};
  const list = [...(Array.isArray(used) ? used.filter(u => HASH[name(u)]) : []), ...(LANGS.includes(lang) && !thrifty() ? dictFiles(lang) : [])];
  e.waitUntil(caches.open(CACHE).then(c => getAll(c, list)));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

function save(req, res) { if (res && (res.ok || res.type === 'opaque')) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(req, cp)); } return res; }
// a page that cannot be fetched: an old address (<name>.html) leads to the new one, a page that is not on the device back to the home page, which says so
const away = async (req, err) => {
  const id = (name(req.url) || '').replace(/(\/|\.html)$/, ''); if (req.mode !== 'navigate' || !id) throw err;
  if (req.url.split(/[?#]/)[0].endsWith('.html') && await caches.match(full('./' + id + '/'))) return Response.redirect(full('./' + id + '/') + new URL(req.url).search);
  if (await caches.match(full('./'))) return Response.redirect(full('./') + '?off=' + encodeURIComponent(id)); throw err;
};

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    // no-cache: always ask the server (a cheap 304 when nothing changed), never a stale HTTP-cache copy
    // saved without the query, so ?room= links do not pile up copies of the same page
    const file = full(req.url), load = () => fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }).then(res => { if (res.ok) { const cp = res.clone(), kept = caches.open(CACHE).then(c => put(c, file, cp)).catch(() => {}); try { e.waitUntil(kept); } catch { /* the page was answered long ago */ } } return res; });
    if (location.hostname !== 'localhost') {
      e.respondWith(caches.open(CACHE).then(c => c.match(file)).then(m => m || load().catch(err => away(req, err))));
      if (req.mode === 'navigate') e.waitUntil(fill().catch(() => {}));
      return;
    }
    const net = load();
    const fallback = () => caches.match(req, { ignoreSearch: true }).then(m => m || (req.mode === 'navigate' ? caches.match('./') : undefined));
    e.respondWith(Promise.race([net, new Promise((_, rej) => setTimeout(rej, 4000))])
      .catch(() => fallback().then(m => m || net)));
  } else if (/^(fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.jsdelivr\.net)$/.test(url.hostname)) {
    // fonts and the P2P library: cache first, they never change
    e.respondWith(caches.match(req).then(m => m || fetch(req).then(res => save(req, res))));
  }
});
