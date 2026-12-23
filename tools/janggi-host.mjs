// Lets the public 장기 page play Fairy-Stockfish (GPL-3.0, https://github.com/fairy-stockfish/Fairy-Stockfish) running on this
// computer, the way tools/theseus-host.mjs serves Theseus: it connects OUT to the site's Supabase realtime channel (no port is
// opened, the address of this computer is not shown) and answers a game with one move.  Page side: web/janggi-remote.js
//
//   FAIRY_EXE=path/to/fairy-stockfish-largeboard.exe node tools/janggi-host.mjs
//
// The page sends its setup, the moves so far and its own legal moves; the engine chooses among those (searchmoves), so the page's
// rules (pass only with no legal move, 빅장 무승부 or 금지) hold at the root whatever the engine's variant says.
// Answers are signed with the key of tools/theseus-host.mjs (~/.theseus-host/key.pem, outside the repository).
import os from 'node:os';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createPrivateKey, sign } from 'node:crypto';
import { homedir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

// ---- the position: the page's setup digits -> FEN (Fairy-Stockfish janggi: 초 = white, uppercase, rank 1 at the bottom) ----
const ARRS = ['nbnb', 'bnbn', 'nbbn', 'bnnb'];   // 마상마상 상마상마 마상상마 상마마상, each side's own left to right (마 n, 상 b)
export function startFen(cho, han) {
  const back = (a, up) => { const p = ARRS[a]; const r = `r${p[0]}${p[1]}a1a${p[2]}${p[3]}r`; return up ? r.toUpperCase() : r; };
  // 한 looks from the other side: its own left is the board's right, so its row reads reversed
  const hanRow = back(han, false).split('').reverse().join('');
  return `${hanRow}/4k4/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/4K4/${back(cho, true)} w - - 0 1`;
}
const SQ = '[a-i](?:10|[1-9])', MOVE = `${SQ}${SQ}`;
const LIST = new RegExp(`^(?:${MOVE}(?: ${MOVE})*)?$`), ONE = new RegExp(`^${MOVE}$`);
export const cleanAsk = p => p && typeof p === 'object' && /^[0-9a-f]{24}$/.test(p.id) && /^[0-9a-f]{16}$/.test(p.c)
  && typeof p.s === 'string' && /^[0-3][0-3][db]$/.test(p.s)
  && typeof p.m === 'string' && p.m.length <= 1400 && LIST.test(p.m)
  && typeof p.g === 'string' && p.g.length > 0 && p.g.length <= 1000 && LIST.test(p.g);
// what the signature covers: the page checks it against what it sent
export const signedText = (event, id, p, m) => ['janggi', event, id, p ? `${p.s}/${p.m}/${p.g}` : '', m || ''].join('|');

// limits: enough for people playing, not a free analysis service
export const LIMITS = { queue: 6, perClient: 1, gapMs: 300, clientPer10min: 250, perDay: 6000 };
const THINK_MS = 2000;

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();

function main() {
  const KEY = path.join(homedir(), '.theseus-host', 'key.pem');
  if (!existsSync(KEY)) { console.error('no key: run  node tools/theseus-host.mjs --public-key  once'); process.exit(2); }
  const priv = createPrivateKey(readFileSync(KEY));
  const signed = text => sign('sha256', Buffer.from(text), { key: priv, dsaEncoding: 'ieee-p1363' }).toString('base64');
  const EXE = process.env.FAIRY_EXE;
  if (!EXE || !existsSync(EXE)) { console.error('set FAIRY_EXE'); process.exit(2); }

  let eng = null, onLine = null, variant = '';
  const send = t => eng.stdin.write(t + '\n');
  function engine() {
    const e = eng = spawn(EXE, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    try { os.setPriority(e.pid, os.constants.priority.PRIORITY_ABOVE_NORMAL); } catch {}
    variant = '';
    createInterface({ input: e.stdout }).on('line', l => { if (eng === e) onLine?.(l); });
    e.on('exit', () => { if (eng === e) { eng = null; onLine?.(null); } });
    const threads = Math.max(1, Math.min(4, os.cpus().length - 1));
    send('uci'); send(`setoption name Threads value ${threads}`); send('setoption name Hash value 128');
  }
  const until = (test, ms) => new Promise(res => {
    const t = setTimeout(() => { onLine = null; const old = eng; eng = null; old?.kill(); res(null); }, ms);
    onLine = l => { if (l === null) { clearTimeout(t); onLine = null; res(null); return; } const r = test(l); if (r !== undefined) { clearTimeout(t); onLine = null; res(r); } };
  });
  async function think(p) {
    if (!eng) engine();
    // 빅장 무승부: janggicasual (빅장 ends the game in a draw); 빅장 금지: janggimodern.  Both use the janggi network.
    const v = p.s[2] === 'd' ? 'janggicasual' : 'janggimodern';
    if (v !== variant) { send(`setoption name UCI_Variant value ${v}`); send('ucinewgame'); variant = v; }
    send('isready');
    if (!(await until(l => l === 'readyok' || undefined, 10000))) return null;
    send(`position fen ${startFen(+p.s[0], +p.s[1])}${p.m ? ' moves ' + p.m : ''}`);
    send(`go movetime ${THINK_MS} searchmoves ${p.g}`);
    const best = await until(l => l.startsWith('bestmove ') ? l.split(' ')[1] : undefined, THINK_MS + 15000);
    return best && ONE.test(best) && p.g.split(' ').includes(best) ? best : null;   // the move only, and one the page allows
  }

  const queue = [], clients = new Map();
  let busy = false, day = '', today = 0, served = 0;
  function allowed(c) {
    const now = Date.now(), d = new Date().toISOString().slice(0, 10);
    if (d !== day) { day = d; today = 0; clients.clear(); }
    const x = clients.get(c) || { open: 0, last: 0, times: [] };
    x.times = x.times.filter(t => now - t < 600000);
    if (today >= LIMITS.perDay || queue.length >= LIMITS.queue || x.open >= LIMITS.perClient || now - x.last < LIMITS.gapMs || x.times.length >= LIMITS.clientPer10min) return false;
    x.open++; x.last = now; x.times.push(now); today++; clients.set(c, x);
    return true;
  }

  const PAGE = readFileSync(new URL('../web/janggi-remote.js', import.meta.url), 'utf8');
  const URL_ = /'(wss:[^']+)'/.exec(PAGE)[1], TOPIC = /TOPIC = '([^']+)'/.exec(PAGE)[1];
  let ws, ref = 0;
  const put = o => { if (ws?.readyState === 1) ws.send(JSON.stringify({ topic: TOPIC, ...o, ref: String(++ref) })); };
  const say = (event, id, p, m) => put({ event: 'broadcast', payload: { type: 'broadcast', event, payload: { id, ...(m ? { m } : {}), s: signed(signedText(event, id, p, m)) } } });
  async function work() {
    if (busy) return;
    busy = true;
    for (let q; (q = queue.shift());) {
      const m = await think(q);
      clients.get(q.c) && clients.get(q.c).open--;
      if (m) { served++; say('move', q.id, q, m); }   // an impossible position gets no answer at all
    }
    busy = false;
  }
  function connect() {
    ws = new WebSocket(URL_);
    let beat;
    ws.onopen = () => { put({ event: 'phx_join', payload: { config: { broadcast: { self: false }, private: false } } }); beat = setInterval(() => put({ topic: 'phoenix', event: 'heartbeat', payload: {} }), 25000); };
    ws.onmessage = e => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.event === 'phx_reply' && m.topic === TOPIC && m.payload?.status === 'ok') return console.log(new Date().toTimeString().slice(0, 5), 'connected');
      if (m.event !== 'broadcast') return;
      const p = m.payload?.payload;
      if (m.payload?.event === 'hello' && /^[0-9a-f]{24}$/.test(p?.id)) return say('here', p.id, null);
      if (m.payload?.event !== 'ask' || !cleanAsk(p)) return;
      if (!allowed(p.c)) return say('busy', p.id, p);
      queue.push(p); work();
    };
    ws.onclose = () => { clearInterval(beat); setTimeout(connect, 5000); };
    ws.onerror = () => {};
  }
  engine();
  connect();
  setInterval(() => console.log(new Date().toTimeString().slice(0, 5), 'moves served', served, 'today', today), 600000).unref?.();
}
