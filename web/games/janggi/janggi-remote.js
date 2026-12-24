// 최강 on the 장기 page: Fairy-Stockfish runs on its author's computer (tools/janggi-host.mjs).  The page sends its setup, the moves
// so far and its legal moves over the site's Supabase realtime channel and gets back one move, the way theseus-remote.js works.
//   JanggiRemote.ready() -> true when the host answers      JanggiRemote.ask(setup, moves, legal) -> 'e7e6'
// setup: '<초 차림 0-3><한 차림 0-3><d 빅장 무승부 | b 금지>'; moves and legal: arrays of 'a1a2' (a pass is the king to its own square).
// ask() rejects with 'offline' (no host, or no connection) within about 9 seconds, or with 'busy' when the host turns it away.
// Every answer is signed by the host; the page has only the public key, so nobody else on the channel can answer in its place.
(function () {
  const URL_ = 'wss://tdbdfnkenqjdenjcvjrw.supabase.co/realtime/v1/websocket?vsn=1.0.0&apikey=sb_publishable_wr__WzeFMkA9bduKSbVSlw_TF4-72S-';
  const TOPIC = 'realtime:janggi-fairy-v1', PUBLIC_KEY = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEc8GUQwAuN/yU2km8xULfM+p9q/FOI4iLPLcFiEvuvFjdj5IO9WMzTRT6UzNoZ84Gk54WJ8p6wWFiPm00utTy9Q==';
  const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
  const me = hex(8), wait = new Map();
  let ws = null, joined = null, ref = 0, beat = 0, key = null;
  const bytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const pub = () => key ||= crypto.subtle.importKey('spki', bytes(PUBLIC_KEY), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  const genuine = async (text, sig) => { try { return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, await pub(), bytes(sig), new TextEncoder().encode(text)); } catch { return false; } };
  const put = o => ws.send(JSON.stringify({ ...o, topic: o.topic || TOPIC, ref: String(++ref) }));
  // the text the host signs (tools/janggi-host.mjs signedText)
  const signedText = (event, id, q, m) => ['janggi', event, id, q ? `${q.s}/${q.m}/${q.g}` : '', m || ''].join('|');
  function connect() {
    if (joined) return joined;
    return joined = new Promise((res, rej) => {
      const drop = why => { clearInterval(beat); joined = null; ws = null; rej(new Error(why)); for (const [id, w] of wait) { wait.delete(id); w.rej(new Error(why)); } };
      try { ws = new WebSocket(URL_); } catch { return drop('no connection'); }
      const mine = ws, late = setTimeout(() => { try { mine.close(); } catch {} drop('no connection'); }, 10000);
      ws.onopen = () => { put({ event: 'phx_join', payload: { config: { broadcast: { self: false }, private: false } } }); beat = setInterval(() => put({ topic: 'phoenix', event: 'heartbeat', payload: {} }), 25000); };
      ws.onmessage = async e => {
        let m; try { m = JSON.parse(e.data); } catch { return; }
        if (m.event === 'phx_reply' && m.topic === TOPIC && m.payload?.status === 'ok') { clearTimeout(late); return res(); }
        if (m.event !== 'broadcast') return;
        const p = m.payload?.payload || {}, w = wait.get(p.id), ev = m.payload.event;
        if (!w || typeof p.s !== 'string' || !(await genuine(signedText(ev, p.id, ev === 'here' ? null : w.q, p.m), p.s)) || !wait.delete(p.id)) return;
        clearTimeout(w.t);
        if (ev === 'move' && w.q && w.q.g.split(' ').includes(p.m)) w.res(p.m); else if (ev === 'here') w.res(true); else w.rej(new Error('busy'));
      };
      ws.onclose = ws.onerror = () => { if (ws === mine) { clearTimeout(late); drop('no connection'); } };
    });
  }
  async function call(event, q, ms) {
    await connect();
    const id = hex(12);
    return new Promise((res, rej) => {
      wait.set(id, { res, rej, q, t: setTimeout(() => { wait.delete(id); rej(new Error('no answer')); }, ms) });
      put({ event: 'broadcast', payload: { type: 'broadcast', event, payload: { id, c: me, ...(q || {}) } } });
    });
  }
  // the host answers a hello at once, also while it thinks.  No answer: the socket may be the dead part, so the next call opens a new one
  const ready = (ms = 5000) => call('hello', null, ms).then(() => true, () => { if (!wait.size) try { ws?.close(); } catch {} return false; });
  async function ask(setup, moves, legal) {
    const q = { s: setup, m: moves.join(' '), g: legal.join(' ') };
    let over = false;
    const move = call('ask', q, 40000).finally(() => { over = true; });
    const lost = (async () => {
      for (let missed = 0; missed < 2;) {
        if (!missed) await new Promise(r => setTimeout(r, 2500));
        if (over) return new Promise(() => {});
        missed = await call('hello', null, 3000).then(() => 0, () => missed + 1);
      }
      throw new Error('offline');
    })();
    return Promise.race([move, lost]).catch(e => { throw new Error(e.message === 'busy' ? 'busy' : 'offline'); });
  }
  window.JanggiRemote = { ready, ask };
})();
