// Lets the public site play Theseus without giving the network away: this program runs next to the engine, connects OUT to the
// site's Supabase realtime channel (no port is opened, the address of this computer is not shown) and answers a list of moves with one
// move.  No value, no probabilities, no names, no error text ever leave.  Page side: web/theseus-remote.js
//
//   THESEUS_NET=path/to/net.onnx THESEUS_EXE=path/to/theseus-serve node tools/theseus-host.mjs          run
//   node tools/theseus-host.mjs --public-key        make the signing key if there is none, print its public half
//
// The private key lives in ~/.theseus-host/key.pem, outside the repository.
import os from 'node:os';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import { homedir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';

const DIR = path.join(homedir(), '.theseus-host'), KEY = path.join(DIR, 'key.pem');
if (!existsSync(KEY)) {
  mkdirSync(DIR, { recursive: true });
  writeFileSync(KEY, generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
}
const priv = createPrivateKey(readFileSync(KEY));
if (process.argv.includes('--public-key')) { console.log(createPublicKey(priv).export({ type: 'spki', format: 'der' }).toString('base64')); process.exit(0); }
const signed = text => sign('sha256', Buffer.from(text), { key: priv, dsaEncoding: 'ieee-p1363' }).toString('base64');

const { THESEUS_EXE: EXE, THESEUS_NET: NET } = process.env;
if (!EXE || !NET || !existsSync(EXE) || !existsSync(NET)) { console.error('set THESEUS_EXE and THESEUS_NET'); process.exit(2); }

// limits: enough for people playing, far too little to copy the engine by asking it millions of positions
export const LIMITS = { queue: 6, perClient: 1, gapMs: 300, clientPer10min: 250, perDay: 6000 };
const VISITS = { easy: 100, normal: 400, hard: 2400 };
export const cleanAsk = p => p && typeof p === 'object' && /^[0-9a-f]{24}$/.test(p.id) && /^[0-9a-f]{16}$/.test(p.c) && Object.hasOwn(VISITS, p.l)
  && typeof p.m === 'string' && p.m.length <= 900 && /^(?:[a-i][1-9][hv]?(?: [a-i][1-9][hv]?)*)?$/.test(p.m);

let eng = null, waiter = null;
function engine() {
  const e = eng = spawn(EXE, [NET], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  try { os.setPriority(e.pid, os.constants.priority.PRIORITY_ABOVE_NORMAL); } catch {}   // someone is waiting for the move: ahead of background jobs
  createInterface({ input: e.stdout }).on('line', l => { if (eng === e && waiter && l !== 'ready') { const w = waiter; waiter = null; w(l); } });
  e.on('exit', () => { if (eng === e) { eng = null; waiter?.(''); waiter = null; } });
}
const think = (moves, visits) => new Promise(res => {
  if (!eng) engine();
  const t = setTimeout(() => { const old = eng; eng = null; waiter = null; old?.kill(); res(null); }, 50000);
  waiter = l => { clearTimeout(t); res(/^bestmove ([a-i][1-9][hv]?)(?: |$)/.exec(l)?.[1] ?? null); };   // the move only
  eng.stdin.write(`s ${visits} | ${moves}\n`);
});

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

const PAGE = readFileSync(new URL('../web/theseus-remote.js', import.meta.url), 'utf8');
const URL_ = /'(wss:[^']+)'/.exec(PAGE)[1], TOPIC = /TOPIC = '([^']+)'/.exec(PAGE)[1];
let ws, ref = 0;
const put = o => { if (ws?.readyState === 1) ws.send(JSON.stringify({ topic: TOPIC, ...o, ref: String(++ref) })); };
const say = (event, id, moves, m) => put({ event: 'broadcast', payload: { type: 'broadcast', event, payload: { id, ...(m ? { m } : {}), s: signed([event, id, moves, m || ''].join('|')) } } });
async function work() {
  if (busy) return;
  busy = true;
  for (let q; (q = queue.shift());) {
    const m = await think(q.m, VISITS[q.l]);
    clients.get(q.c) && clients.get(q.c).open--;
    if (m) { served++; say('move', q.id, q.m, m); }   // an impossible position gets no answer at all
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
    if (m.payload?.event === 'hello' && /^[0-9a-f]{24}$/.test(p?.id)) return say('here', p.id, '');
    if (m.payload?.event !== 'ask' || !cleanAsk(p)) return;
    if (!allowed(p.c)) return say('busy', p.id, p.m);
    queue.push(p); work();
  };
  ws.onclose = () => { clearInterval(beat); setTimeout(connect, 5000); };
  ws.onerror = () => {};
}
engine();
connect();
setInterval(() => console.log(new Date().toTimeString().slice(0, 5), 'moves served', served, 'today', today), 600000).unref?.();
