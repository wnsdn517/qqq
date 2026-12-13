// Local bridge from the Quoridor page to engines that cannot run in a browser (localhost only):
//   node tools/engine-bridge.mjs            (port 8790, BRIDGE_PORT to change)
// GET  /engines                     -> [{id, name, levels}] of the engines found on this machine
// POST /warm {engine}               -> {ok} once the engine is loaded (Sugiyama's takes 1-3 min the first time)
// POST /move {engine, moves, ms, level} -> {move}   moves and move: engine notation (e2, e5h / e5v), the page
//   converts; level easy | normal | hard sets the engine's own strength (LEVELS below)
// Engines (paths as in tools/quoridor-arena.mjs):
//   sugi      Kanta Sugiyama's AlphaZero-style AI (../ext/sugiyama, uci_engine.py, SUGI_PY, SUGI_NODES default 1000)
//   titanium  titanium v19 (../ext/titanium-bin/titanium-v19.exe, TITANIUM), thinks ms per move
//   sigma     SigmaQuoridor (SIGMA=repo dir with sigma_engine.py's files, SIGMA_PY), SIGMA_SIMS default 400
// Each engine is one process, requests to it are queued; Sugi keeps its game and is only sent the new moves.
import http from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, appendFileSync, readFileSync, writeFileSync } from 'node:fs';

const PORT = +(process.env.BRIDGE_PORT || 8790);
const here = p => new URL(p, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const SUGI = process.env.SUGI || here('../../ext/sugiyama/');
const SUGI_PY = process.env.SUGI_PY || SUGI + '.venv/Scripts/python.exe';
const TITANIUM = process.env.TITANIUM || here('../../ext/titanium-bin/titanium-v19.exe');
const SIGMA = process.env.SIGMA || here('../../ext/sigma/');
const SIGMA_PY = process.env.SIGMA_PY || SIGMA + '.venv/Scripts/python.exe';

function lines(p, onLine) {
  let buf = '';
  p.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) onLine(l); } });
}
// one engine process; ask(text, prefix) writes text and resolves with the first word after the line that starts with prefix
function proc(cmd, args, opts) {
  let p = null, waiter = null, chain = Promise.resolve();
  const start = () => {
    p = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'ignore'], ...opts });
    lines(p, l => { if (waiter && l.startsWith(waiter[0])) { const w = waiter[1]; waiter = null; w(l.split(/\s+/)[1] ?? ''); } });
    p.on('exit', () => { p = null; if (waiter) { waiter[2](new Error('engine exited')); waiter = null; } });
  };
  const ask = (text, prefix, ms = 120000) => (chain = chain.catch(() => {}).then(() => new Promise((res, rej) => {
    if (!p) start();
    const t = setTimeout(() => { waiter = null; rej(new Error('engine timeout')); }, ms);
    waiter = [prefix, v => { clearTimeout(t); res(v); }, e => { clearTimeout(t); rej(e); }];
    p.stdin.write(text);
  })));
  return { ask, alive: () => !!p };
}

// each engine's strength per level: Sugi search nodes, Titanium seconds a move, Sigma simulations
// (qrun: quoridor.run's own levels). level 'custom' takes the page's value instead (clamped to a sane range)
const LEVELS = { sugi: { easy: 200, normal: 1000, hard: 4000 }, titanium: { easy: 0.5, normal: 2, hard: 6 }, sigma: { easy: 100, normal: 400, hard: 1600 },
  qrun: { easy: 'short', normal: 'normal', hard: 'deep' } };
const RANGE = { sugi: [50, 50000], titanium: [0.1, 60], sigma: [1, 20000] };
const lv = (id, level, value) => {
  if (level === 'custom' && value !== undefined) {
    if (id === 'qrun') return ['short', 'normal', 'deep'].includes(value) ? value : 'deep';
    const [lo, hi] = RANGE[id], v = +value;
    if (Number.isFinite(v)) return Math.min(hi, Math.max(lo, v));
  }
  return LEVELS[id][level] ?? LEVELS[id].normal;
};
const engines = {};
if (existsSync(SUGI_PY) && existsSync(SUGI + 'uci_engine.py')) {
  const e = proc(SUGI_PY, ['-u', 'uci_engine.py'], { cwd: SUGI, env: { ...process.env, TF_CPP_MIN_LOG_LEVEL: '3' } });
  let sent = null, started = null;
  const ready = () => started ||= e.ask(`uci\nsetoption name search_nodes value ${process.env.SUGI_NODES || 1000}\nnewgame\n`, 'info ready', 300000).then(() => { sent = []; }, err => { started = null; throw err; });
  engines.sugi = { name: '스기야마', warm: ready, move: async (moves, ms, level, value) => {
    await ready();
    const same = sent.length <= moves.length && sent.every((m, i) => m === moves[i]);
    if (!same) { await e.ask('newgame\n', 'info ready', 300000); sent = []; }
    const news = moves.slice(sent.length); sent = moves.slice();
    return e.ask(`setoption name search_nodes value ${Math.round(lv('sugi', level, value))}\n` + (news.length ? `makemove ${news.join(' ')}\n` : '') + 'go\n', 'bestmove', 600000);
  } };
}
if (existsSync(TITANIUM)) {
  const e = proc(TITANIUM, ['session', '--engine', 'titanium-v17', '--threads', '1'], { env: { ...process.env, TITANIUM_PONDERING: '0' } });
  engines.titanium = { name: 'Titanium', warm: () => e.ask('position\ngo 0.1\n', 'bestmove'),
    move: (moves, ms, level, value) => e.ask(`position ${moves.join(' ')}\ngo ${lv('titanium', level, value).toFixed(3)}\n`, 'bestmove', 60000) };
}
if (existsSync(SIGMA + 'sigma_engine.py') && existsSync(SIGMA + 'docs/models_9x9/best.onnx')) {
  const e = proc(SIGMA_PY, ['-u', SIGMA + 'sigma_engine.py'], { cwd: SIGMA, env: { ...process.env, SIGMA } });
  engines.sigma = { name: 'SigmaQuoridor', warm: () => e.ask('sims 1\nposition\ngo 1\n', 'bestmove', 300000),
    move: (moves, ms, level, value) => e.ask(`sims ${Math.round(lv('sigma', level, value))}\nposition ${moves.join(' ')}\ngo 1\n`, 'bestmove', 600000) };
}

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'cache-control': 'no-store' };
// quoridor.run's AI (its public game API; the same requests its page makes). It only plays games from the start:
// the page's moves are sent to one server game as they come and its AI's replies are returned. The server keeps
// 2 games at once. Its rows run the other way: api r = 8 - our r for cells, 7 - our r for wall slots.
{
  const BASE = 'https://quoridor.run', C = 'abcdefghi';
  // every server call, to .local-backup/qrun-bridge.log (time, path, body, answer or error)
  const qlog = line => { try { appendFileSync(new URL('../.local-backup/qrun-bridge.log', import.meta.url), new Date().toISOString() + ' ' + line + '\n'); } catch {} };
  // the site keeps a player's games under its visitor cookie qv, handed out by its home page (not by the API). The
  // bridge gets its own once, like a browser's first visit, and keeps it in .local-backup/qrun-qv.txt (env QRUN_QV
  // or that file set by hand: use that qv instead)
  const QVF = new URL('../.local-backup/qrun-qv.txt', import.meta.url);
  let qv = process.env.QRUN_QV || (existsSync(QVF) ? readFileSync(QVF, 'utf8').trim().replace(/^qv=/, '') : '');
  const getQv = async () => {
    if (qv) return;
    try {
      const res = await fetch(BASE + '/', { headers: { 'user-agent': 'Mozilla/5.0' } });
      const m = /(?:^|[;,]\s*)qv=([0-9a-f]+)/.exec(res.headers.get('set-cookie') || '');
      if (m) { qv = m[1]; writeFileSync(QVF, qv + '\n'); qlog('qv from the home page'); }
    } catch {}
  };
  const api = async (path, body) => {
    await getQv();
    qlog('-> ' + path + ' ' + JSON.stringify(body));
    const res = await fetch(BASE + path, { method: 'POST', body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', origin: BASE, referer: BASE + '/', ...(qv ? { cookie: 'qv=' + qv } : {}) } });
    const set = /(?:^|[;,]\s*)qv=([0-9a-f]+)/.exec(res.headers.get('set-cookie') || '');
    if (set && !qv) { qv = set[1]; try { writeFileSync(QVF, qv + '\n'); } catch {} }
    const j = await res.json().catch(() => ({ error: 'bad response' }));
    qlog('<- ' + res.status + ' ' + (res.ok ? `id ${j.id} events ${JSON.stringify(j.events || [])} winner ${j.winner}` : JSON.stringify(j)));
    if (!res.ok) throw new Error(j.error || 'HTTP ' + res.status);
    return j;
  };
  const fromEv = ev => ev.kind === 'wall' ? C[ev.c] + (8 - ev.r) + (ev.vertical ? 'v' : 'h') : C[ev.to[1]] + (9 - ev.to[0]);
  let g = null, busy = Promise.resolve();   // g: {id, st, line, level, client, at}; one request at a time
  // the server keeps one game per place: a new one ends the game in progress. A page (client: its tab id) may replace
  // its own game, but not another tab's or device's while that one is still being played (moved in the last 10 min)
  const live = () => g && g.st && g.st.winner == null && !g.st.draw && Date.now() - g.at < 600000;
  const prefix = (a, b) => a.length <= b.length && a.every((m, i) => m === b[i]);
  async function play(moves, level, client) {
    qlog(`page ${client || '?'} asks: ${moves.length} moves [${moves.join(' ')}] level ${level}; bridge game ${g ? `${g.id} line [${g.line.join(' ')}] level ${g.level} tab ${g.client}` : 'none'}`);
    if (!(g && g.level === level && (prefix(g.line, moves) ? moves.length - g.line.length <= 1 : g.line.length === moves.length + 1 && prefix(moves, g.line)))) {
      // a new server game: the AI moves first when the page asks with no moves, second after the person's first move
      if (moves.length > 1) throw new Error('쿼리도 런은 처음부터 둔 판에서만 둘 수 있어요');
      if (live() && client && g.client && g.client !== client) throw new Error('다른 탭이나 기기에서 쿼리도 런 판이 진행 중이에요 (서버는 한 곳에 한 판만 둬요) · 그 판이 끝나거나 10분 지나면 둘 수 있어요');
      const st = await api('/api/new', { side: moves.length ? 0 : 1, level });
      g = { id: st.id, st, line: (st.events || []).map(fromEv), level, client, at: Date.now() };
    }
    if (moves.length === g.line.length + 1) {   // the person's move, then the server AI's reply
      const t = moves[moves.length - 1], r = +t[1] - 1, c = C.indexOf(t[0]);
      const action = t.length === 3 ? 8 + (7 - r) * 8 + c + (t[2] === 'v' ? 64 : 0) : g.st.moves?.find(x => x.to[0] === 8 - r && x.to[1] === c)?.action;
      if (action === undefined) throw new Error('server rejects ' + t);
      try { g.st = await api('/api/move', { id: g.id, action }); }
      catch (e) { g = null; throw new Error('quoridor.run이 이 판을 끝냈어요: ' + e.message); }   // e.g. a new game started elsewhere
      g.at = Date.now();
      g.line.push(t, ...(g.st.events || []).slice(1).map(fromEv));
    }
    if (g.line.length <= moves.length) throw new Error('no reply from quoridor.run');
    return g.line[moves.length];
  }
  engines.qrun = { name: '쿼리도 런', warm: async () => {},
    move: (moves, ms, level, value, client) => (busy = busy.catch(() => {}).then(() => play(moves, lv('qrun', level, value), client))) };
}

http.createServer((q, r) => {
  const send = (code, obj) => { r.writeHead(code, { 'content-type': 'application/json', ...cors }); r.end(JSON.stringify(obj)); };
  if (q.method === 'OPTIONS') { r.writeHead(204, cors); r.end(); return; }
  if (q.url === '/engines') return send(200, Object.entries(engines).map(([id, e]) => ({ id, name: e.name, levels: LEVELS[id] })));
  if (q.url === '/warm' && q.method === 'POST') {
    let body = ''; q.on('data', d => { body += d; if (body.length > 1e4) q.destroy(); });
    q.on('end', async () => { try { const e = engines[JSON.parse(body).engine]; if (!e) return send(404, { error: 'unknown engine' }); await e.warm(); send(200, { ok: true }); } catch (err) { send(500, { error: String(err.message || err) }); } });
    return;
  }
  if (q.url === '/move' && q.method === 'POST') {
    let body = ''; q.on('data', d => { body += d; if (body.length > 1e5) q.destroy(); });
    q.on('end', async () => {
      try {
        const { engine, moves, ms, level, value, client } = JSON.parse(body);
        const e = engines[engine]; if (!e) return send(404, { error: 'unknown engine ' + engine });
        if (!Array.isArray(moves) || !moves.every(m => /^[a-i][1-9][hv]?$/.test(m))) return send(400, { error: 'bad moves' });
        const move = await e.move(moves, +ms || 3000, level, value, client);
        send(200, { move });
      } catch (err) { send(500, { error: String(err.message || err) }); }
    });
    return;
  }
  send(404, { error: 'not found' });
}).listen(PORT, '127.0.0.1', () => console.log(`engine bridge on http://127.0.0.1:${PORT}: ${Object.keys(engines).join(', ') || 'no engines found'}`));
