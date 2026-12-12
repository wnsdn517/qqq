// Local bridge from the Quoridor page to engines that cannot run in a browser (localhost only):
//   node tools/engine-bridge.mjs            (port 8790, BRIDGE_PORT to change)
// GET  /engines                     -> [{id, name}] of the engines found on this machine
// POST /move {engine, moves, ms}    -> {move}   moves and move: engine notation (e2, e5h / e5v), the page converts
// Engines (paths as in tools/quoridor-arena.mjs):
//   sugi      Kanta Sugiyama's AlphaZero-style AI (../ext/sugiyama, uci_engine.py, SUGI_PY, SUGI_NODES default 1000)
//   titanium  titanium v19 (../ext/titanium-bin/titanium-v19.exe, TITANIUM), thinks ms per move
//   sigma     SigmaQuoridor (SIGMA=repo dir with sigma_engine.py's files, SIGMA_PY), SIGMA_SIMS default 400
// Each engine is one process, requests to it are queued; Sugi keeps its game and is only sent the new moves.
import http from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

const PORT = +(process.env.BRIDGE_PORT || 8790);
const here = p => new URL(p, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const SUGI = process.env.SUGI || here('../../ext/sugiyama/');
const SUGI_PY = process.env.SUGI_PY || SUGI + '.venv/Scripts/python.exe';
const TITANIUM = process.env.TITANIUM || here('../../ext/titanium-bin/titanium-v19.exe');
const SIGMA = process.env.SIGMA || here('../../ext/sigma/');
const SIGMA_PY = process.env.SIGMA_PY || 'python';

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

const engines = {};
if (existsSync(SUGI_PY) && existsSync(SUGI + 'uci_engine.py')) {
  const e = proc(SUGI_PY, ['-u', 'uci_engine.py'], { cwd: SUGI, env: { ...process.env, TF_CPP_MIN_LOG_LEVEL: '3' } });
  let sent = null, started = false;
  engines.sugi = { name: '스기야마 AI', move: async (moves) => {
    if (!started) { await e.ask(`uci\nsetoption name search_nodes value ${process.env.SUGI_NODES || 1000}\nnewgame\n`, 'info ready', 300000); started = true; sent = []; }
    const same = sent.length <= moves.length && sent.every((m, i) => m === moves[i]);
    if (!same) { await e.ask('newgame\n', 'info ready', 300000); sent = []; }
    const news = moves.slice(sent.length); sent = moves.slice();
    return e.ask((news.length ? `makemove ${news.join(' ')}\n` : '') + 'go\n', 'bestmove');
  } };
}
if (existsSync(TITANIUM)) {
  const e = proc(TITANIUM, ['session', '--engine', 'titanium-v17', '--threads', '1'], { env: { ...process.env, TITANIUM_PONDERING: '0' } });
  engines.titanium = { name: 'Titanium', move: (moves, ms) => e.ask(`position ${moves.join(' ')}\ngo ${(Math.max(100, ms) / 1000).toFixed(3)}\n`, 'bestmove') };
}
if (existsSync(SIGMA + 'sigma_engine.py') && existsSync(SIGMA + 'docs/models_9x9/best.onnx')) {
  const e = proc(SIGMA_PY, ['-u', SIGMA + 'sigma_engine.py'], { cwd: SIGMA, env: { ...process.env, SIGMA } });
  engines.sigma = { name: 'SigmaQuoridor', move: moves => e.ask(`position ${moves.join(' ')}\ngo 1\n`, 'bestmove') };
}

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'cache-control': 'no-store' };
http.createServer((q, r) => {
  const send = (code, obj) => { r.writeHead(code, { 'content-type': 'application/json', ...cors }); r.end(JSON.stringify(obj)); };
  if (q.method === 'OPTIONS') { r.writeHead(204, cors); r.end(); return; }
  if (q.url === '/engines') return send(200, Object.entries(engines).map(([id, e]) => ({ id, name: e.name })));
  if (q.url === '/move' && q.method === 'POST') {
    let body = ''; q.on('data', d => { body += d; if (body.length > 1e5) q.destroy(); });
    q.on('end', async () => {
      try {
        const { engine, moves, ms } = JSON.parse(body);
        const e = engines[engine]; if (!e) return send(404, { error: 'unknown engine ' + engine });
        if (!Array.isArray(moves) || !moves.every(m => /^[a-i][1-9][hv]?$/.test(m))) return send(400, { error: 'bad moves' });
        const move = await e.move(moves, +ms || 3000);
        send(200, { move });
      } catch (err) { send(500, { error: String(err.message || err) }); }
    });
    return;
  }
  send(404, { error: 'not found' });
}).listen(PORT, '127.0.0.1', () => console.log(`engine bridge on http://127.0.0.1:${PORT}: ${Object.keys(engines).join(', ') || 'no engines found'}`));
