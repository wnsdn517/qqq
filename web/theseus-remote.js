// Theseus on the public site.  The engine and its network stay on the author's computer (tools/theseus-host.mjs): the page sends
// the moves played so far over the site's Supabase realtime channel and gets back one move, nothing else.
//   TheseusRemote.ready() -> true when the host answers      TheseusRemote.ask(moves, level) -> 'e4' / 'c3h'
// That computer can be off, or go off during a game.  ask() rejects with 'offline' (no host, or no connection) within
// about 9 seconds instead of waiting the full minute, or with 'busy' when the host turns the request away.
// Every answer is signed by the host; the page has only the public key, so nobody else on the channel can answer in its place.
(function () {
  const URL_ = 'wss://tdbdfnkenqjdenjcvjrw.supabase.co/realtime/v1/websocket?vsn=1.0.0&apikey=sb_publishable_wr__WzeFMkA9bduKSbVSlw_TF4-72S-';
  const TOPIC = 'realtime:theseus-v1', PUBLIC_KEY = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEc8GUQwAuN/yU2km8xULfM+p9q/FOI4iLPLcFiEvuvFjdj5IO9WMzTRT6UzNoZ84Gk54WJ8p6wWFiPm00utTy9Q==';
  const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
  const me = hex(8), wait = new Map();
  let ws = null, joined = null, ref = 0, beat = 0, key = null;
  const bytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const pub = () => key ||= crypto.subtle.importKey('spki', bytes(PUBLIC_KEY), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  const genuine = async (text, sig) => { try { return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, await pub(), bytes(sig), new TextEncoder().encode(text)); } catch { return false; } };
  const put = o => ws.send(JSON.stringify({ ...o, topic: o.topic || TOPIC, ref: String(++ref) }));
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
        const p = m.payload?.payload || {}, w = wait.get(p.id);
        if (!w || typeof p.s !== 'string' || !(await genuine([m.payload.event, p.id, w.moves, p.m || ''].join('|'), p.s)) || !wait.delete(p.id)) return;
        clearTimeout(w.t);
        if (m.payload.event === 'move' && /^[a-i][1-9][hv]?$/.test(p.m)) w.res(p.m); else if (m.payload.event === 'here') w.res(true); else w.rej(new Error('busy'));
      };
      ws.onclose = ws.onerror = () => { if (ws === mine) { clearTimeout(late); drop('no connection'); } };
    });
  }
  async function call(event, moves, extra, ms) {
    await connect();
    const id = hex(12);
    return new Promise((res, rej) => {
      wait.set(id, { res, rej, moves, t: setTimeout(() => { wait.delete(id); rej(new Error('no answer')); }, ms) });
      put({ event: 'broadcast', payload: { type: 'broadcast', event, payload: { id, c: me, ...extra } } });
    });
  }
  // the host answers a hello at once, also while it thinks.  No answer: the socket may be the dead part, so the next call opens a new one
  const ready = (ms = 5000) => call('hello', '', {}, ms).then(() => true, () => { if (!wait.size) try { ws?.close(); } catch {} return false; });
  async function ask(moves, level) {
    const m = moves.join(' ');
    let over = false;
    const move = call('ask', m, { m, l: level }, 60000).finally(() => { over = true; });
    const lost = (async () => {
      for (let missed = 0; missed < 2;) {
        if (!missed) await new Promise(r => setTimeout(r, 2500));
        if (over) return new Promise(() => {});
        missed = await call('hello', '', {}, 3000).then(() => 0, () => missed + 1);
      }
      throw new Error('offline');
    })();
    return Promise.race([move, lost]).catch(e => { throw new Error(e.message === 'busy' ? 'busy' : 'offline'); });
  }
  window.TheseusRemote = { ready, ask };
})();
