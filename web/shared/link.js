// The line between two players, for every online game (online.js, ctable.js). It has the face of a PeerJS Peer and is used in its place:
//   const p = new LinkPeer(id | undefined, opts);   p.on('open' | 'connection' | 'disconnected' | 'error'), p.connect(id, { metadata }), p.reconnect(), p.destroy()
// Browser to browser is tried first. Where that does not come about (many phone networks, a signalling server that is down) the same messages go through the site's Supabase realtime channel. There
// everything is locked with a key only the two ends have (ECDH, AES-GCM), so neither the server nor anybody else who knows the room's code can read or change it.
(() => {
'use strict';
const HEAD = 3000, PATIENCE = 12000, FLUSH = 45, QUIET = 26000, PING = 8000, LINKS = 12;      // HEAD: the direct way has this long for itself; FLUSH: what is said within this time goes in one message (the server counts messages)
const enc = new TextEncoder(), dec = new TextDecoder(), b64 = b => { let s = ''; b = new Uint8Array(b); for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); }, raw = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const rnd = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join(''), ONLY = () => { try { return localStorage.getItem('qqq-link'); } catch { return ''; } };      // 'relay' or 'direct': only that way (for tests)
const events = o => { const l = {}; o.on = (k, f) => { (l[k] ||= []).push(f); return o; }; o.emit = (k, x) => { for (const f of l[k] || []) try { f(x); } catch (e) { console.error(e); } }; return o; };
let used = '';      // which way worked last: a line that breaks is mended the same way at once

// ---------- one channel of the server: whoever knows the id of the host can speak there ----------
function channel(id, { on, up, down }) {
  const C = { ok: false, shut: false }, S = window.Records?.server; let ws = null, ref = 0, heard = 0, beat = 0, tries = 0, t = 0; const topic = 'realtime:qqq-l-' + id;
  const put = o => { try { ws?.readyState === 1 && ws.send(JSON.stringify({ topic, ...o, ref: String(++ref) })); } catch { } };
  function open() {
    if (C.shut || !S) return; let me; try { me = ws = new WebSocket(`wss://${S.host}/realtime/v1/websocket?vsn=1.0.0&apikey=${S.key}`); } catch { return again(); }
    const late = setTimeout(() => { try { me.close(); } catch { } end(); }, 9000), end = () => { if (ws !== me) return; ws = null; clearTimeout(late); clearInterval(beat); const was = C.ok; C.ok = false; if (was) down?.(); again(); };
    me.onopen = () => { put({ event: 'phx_join', payload: { config: { broadcast: { self: false }, private: false } } }); heard = Date.now(); let last = heard; beat = setInterval(() => { const now = Date.now(); if (now - last < 40000 && now - heard > 40000) { try { me.close(); } catch { } return end(); } last = now; put({ topic: 'phoenix', event: 'heartbeat', payload: {} }); }, 15000); };      // the server answers each: a line that died without a word is noticed
    me.onmessage = e => { if (ws !== me) return; heard = Date.now(); let m; try { m = JSON.parse(e.data); } catch { return; } if (m.topic !== topic) return; if (m.event === 'phx_reply' && !C.ok && m.payload?.status === 'ok') { clearTimeout(late); C.ok = true; tries = 0; up?.(); } else if (m.event === 'phx_error' || m.event === 'phx_close') { try { me.close(); } catch { } end(); } else if (m.event === 'broadcast' && m.payload?.event === 'l' && m.payload.payload) on(m.payload.payload); };
    me.onclose = me.onerror = end;
  }
  const again = () => { if (C.shut) return; clearTimeout(t); t = setTimeout(open, Math.min(15000, 800*2 ** tries++)); };
  C.renew = () => { if (C.shut) return; const w = ws, was = C.ok; ws = null; clearInterval(beat); C.ok = false; try { w?.close(); } catch { } if (was) down?.(); tries = 0; clearTimeout(t); open(); };
  C.say = p => put({ event: 'broadcast', payload: { type: 'broadcast', event: 'l', payload: p } }); C.close = () => { C.shut = true; clearTimeout(t); clearInterval(beat); const w = ws; ws = null; setTimeout(() => { try { w?.close(); } catch { } }, 250); }; open(); return C;
}

// ---------- one line through it ----------
const pair = () => crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']), pubOf = async k => b64(await crypto.subtle.exportKey('raw', k.publicKey));
async function secret(k, theirs, both) { const p = await crypto.subtle.importKey('raw', raw(theirs), { name: 'ECDH', namedCurve: 'P-256' }, false, []), bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: p }, k.privateKey, 256), h = await crypto.subtle.digest('SHA-256', enc.encode(b64(bits) + both)); return crypto.subtle.importKey('raw', h, 'AES-GCM', false, ['encrypt', 'decrypt']); }
// side: 0 the guest, 1 the host. say(x) puts one message on the channel; on: { data, close }
// The channel promises nothing: a message may get lost, or the whole channel be away for a moment. So each is kept until the other end has it, one that is missing is asked for again, and the line only ends when nothing
// has been heard for QUIET
function relay(l, side, key, say, on) {
  const R = { open: true }, log = new Map(), box = new Map(); let out = [], n = 0, got = 0, want = 0, told = 0, last = 0, t = 0, ask = 0, tip = 0, again = 0, chain = Promise.resolve(), inn = Promise.resolve(), heard = Date.now();
  const iv = (s, i) => { const b = new Uint8Array(12); b[0] = s + 1; new DataView(b.buffer).setUint32(8, i); return b; };
  const flush = () => { t = 0; if (!out.length || !R.open) return; const real = out.some(([k, m]) => k !== 'ping' && typeof m?.q !== 'object'); if (got !== told) { told = got; out.push(['ack', got]); } const text = JSON.stringify(out.splice(0)), i = ++n; last = Date.now(); chain = chain.then(async () => { const x = b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv(side, i) }, key, enc.encode(text))); log.set(i, x); if (log.size > 500) log.delete(log.keys().next().value); say({ l, s: side, i, x }); }).catch(() => R.close()); if (real) { clearTimeout(tip); tip = setTimeout(() => { R.tip(); tip = setTimeout(R.tip, 1200); }, 500); } };
  R.send = (k, m) => { if (!R.open) return; out.push(m === undefined ? [k] : [k, m]); if (!t) t = setTimeout(flush, Math.max(0, last + FLUSH - Date.now())); };
  // so far I have spoken: whoever has less asks for the rest
  R.tip = () => { clearTimeout(tip); if (R.open && log.has(n)) say({ l, s: side, k: 'n', i: n }); };
  const miss = () => { if (ask || !R.open || got >= want) return; ask = setTimeout(() => { ask = 0; if (R.open && got < want) { if (!box.has(got + 1)) say({ l, s: side, k: 'na', i: got + 1 }); setTimeout(miss, 500); } }, 120); };
  R.ctl = p => { if (!R.open) return; if (p.k === 'n') { if (p.i > want && p.i < got + 5000) { want = p.i; miss(); } } else if (Date.now() - again > 150) { again = Date.now(); for (let i = p.i, k = 0; k < 40 && i <= n; i++, k++) if (log.has(i)) say({ l, s: side, i, x: log.get(i) }); } };
  R.take = p => { if (!R.open || p.i <= got || box.has(p.i)) return; if (box.size > 500) return R.close(); box.set(p.i, p.x); want = Math.max(want, p.i);
    inn = inn.then(async () => { while (R.open && box.has(got + 1)) { const i = got + 1; let a; try { a = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv(1 - side, i) }, key, raw(box.get(i))))); } catch { box.delete(i); break; }      // what cannot be opened is not from the other end
      box.delete(i); got = i; heard = Date.now(); for (const [k, m] of a) { if (k === 'bye') return R.close(true); if (k === 'ack') { for (const j of log.keys()) { if (j > m) break; log.delete(j); } } else if (k !== 'ping') try { on.data(k, m); } catch (e) { console.error(e); } } } miss(); }); };
  const beat = setInterval(() => { if (Date.now() - heard > QUIET) return R.close(); R.send('ping'); }, PING);
  R.close = quiet => { if (!R.open) return; if (!quiet) { out.push(['bye']); clearTimeout(t); flush(); } R.open = false; clearInterval(beat); clearTimeout(t); clearTimeout(tip); clearTimeout(ask); on.close(); }; return R;
}

function LinkPeer(id, opts) {
  const P = events({ id, destroyed: false }), only = ONLY(), Peer = only === 'relay' ? null : window.Peer, can = only !== 'direct' && !!(window.Records?.server && window.crypto?.subtle && window.WebSocket), conns = new Set(); let real = null, chan = null, told = false, mend = 0;
  const here = () => !P.destroyed, direct = () => !!real?.open && !real.disconnected, tell = () => { if (told || !here()) return; told = true; P.emit('open', id); };
  Object.defineProperties(P, { open: { get: () => here() && (direct() || (id ? !!chan?.ok : told)) }, disconnected: { get: () => !P.open } });
  // the direct way
  function dial() {
    if (!Peer) return; try { real = new Peer(id, opts); } catch { real = null; return; } const r = real;
    r.on('open', () => { if (r !== real) return; if (!P.id) P.id = r.id; tell(); }); r.on('connection', c => { if (r === real && here()) P.emit('connection', shell(c)); });
    r.on('disconnected', () => { if (r !== real || !here()) return; if (id ? chan?.ok : can) { clearTimeout(mend); mend = setTimeout(() => { try { here() && real?.disconnected && !real.destroyed && real.reconnect(); } catch { } }, 5000); } else P.emit('disconnected'); });
    r.on('error', e => { if (r !== real || !here()) return; if (e?.type === 'peer-unavailable') { const who = /peer (\S+)$/i.exec(e.message || '')?.[1], c = [...conns].find(c => c.to === who && !c.open && !c.dead) || [...conns].find(c => !c.open && !c.dead); if (c && can) { c.none = e; return c.other(); } return P.emit('error', e); }
      if (can && !/unavailable-id|invalid-id|invalid-key/.test(e?.type)) { if (!id) tell(); for (const c of conns) if (!c.open) c.other(); return; } P.emit('error', e); });
  }
  // one line as the games see it, whichever way it goes
  function shell(c, to) {
    const L = events({ open: false, dead: false, to, metadata: c?.metadata, none: null, relaying: false }); let way = c || null; conns.add(L);
    Object.defineProperty(L, 'peerConnection', { get: () => way?.peerConnection || null });
    const opened = (w, name) => { if (L.dead || L.open) return false; way = w; L.open = true; L.relaying = false; used = name; L.way = name; L.emit('open'); return true; }, shut = () => { if (L.dead) return; const was = L.open; if (was && !L.quiet && L.way === 'direct') used = 'relay'; /* the direct way has just broken: the next line does not wait for it */ L.dead = true; L.open = false; conns.delete(L); if (was || !L.quiet) L.emit('close'); };
    const hook = c => { c.on('open', () => { if (!opened(c, 'direct')) try { c.close(); } catch { } else L.drop?.(); }); c.on('data', d => way === c && L.emit('data', d)); c.on('close', () => { if (way === c && (L.open || !L.relaying)) shut(); }); c.on('error', e => { if (way === c && L.open) L.emit('error', e); else if (to && can) L.other(); else L.emit('error', e); }); };
    if (c) hook(c); L.direct = c => { way = c; hook(c); };
    L.send = m => { if (!L.open) return; if (L.way === 'relay') way.send('m', m); else way.send(m); }; L.close = () => { if (L.dead) return; L.quiet = true; const w = way; try { L.way === 'relay' ? w?.close() : w?.close(); } catch { } L.drop?.(); shut(); };
    L.relay = r => { const old = way; if (!opened(r, 'relay')) { r.close(); return false; } if (old && old !== r) try { old.close(); } catch { } return true; };
    L.other = () => { }; return L;
  }
  // ----- through the server -----
  const hosts = new Map();      // host: what is being agreed, and the lines that stand
  async function heard(p) {
    if (!here() || typeof p.l !== 'string' || !/^[0-9a-f]{24}$/.test(p.l)) return; const h = hosts.get(p.l);
    if (p.k === 'hi') { if (h) { if (h.yo && h.from === p.p) chan?.say(h.yo); return; } if (typeof p.p !== 'string' || p.p.length > 120) return; for (const [l, x] of hosts) if (!x.R && Date.now() - x.at > 15000) hosts.delete(l); if (hosts.size >= LINKS) return; const x = { at: Date.now(), R: null, box: [], from: p.p, yo: null }; hosts.set(p.l, x); const chan0 = chan;
      try { const k = await pair(), mine = await pubOf(k), key = await secret(k, p.p, p.p + mine); let L = null; x.R = relay(p.l, 1, key, m => chan0.say(m), { data(k, m) { if (k === 'meta' && !L) { L = shell(null); L.metadata = m || undefined; L.bind = p.p + mine; P.emit('connection', L); L.relay(x.R); x.R.send('ok'); } else if (k === 'm' && L) L.emit('data', m); }, close() { hosts.delete(p.l); L?.close(); } }); chan0.say(x.yo = { l: p.l, k: 'yo', s: 1, p: mine }); /* the guest knocks until it has heard this */ for (const m of x.box.splice(0)) x.R.take(m); } catch { hosts.delete(p.l); } return; }
    if (h?.R && p.s === 0 && Number.isInteger(p.i) && (p.k === 'n' || p.k === 'na')) return h.R.ctl(p); if (h && p.s === 0 && Number.isInteger(p.i) && typeof p.x === 'string') h.R ? h.R.take(p) : h.box.length < 20 && h.box.push(p);
  }
  function listen() { if (!can || !id || chan) return; chan = channel(id, { on: heard, up() { tell(); for (const h of hosts.values()) h.R?.tip(); }, down() { if (here() && !direct()) P.emit('disconnected'); } }); }
  // guest: knock at the host's channel
  function knock(L) {
    let ch = null, R = null, k = null, mine = '', t = 0, over = false; const l = rnd(), stop = () => { over = true; clearInterval(t); clearTimeout(late); setTimeout(() => ch?.close(), 300); }, late = setTimeout(() => { if (L.open) return; stop(); L.relaying = false; if (L.none) { L.dead = true; conns.delete(L); P.emit('error', L.none); } }, PATIENCE);
    if (L.none) setTimeout(() => { if (!L.open && !R && !over) { stop(); L.relaying = false; L.dead = true; conns.delete(L); P.emit('error', L.none); } }, 2600);      // the signalling server does not know the room, and here nobody answers either
    L.drop = stop; const ask = () => ch?.ok && mine && !R && ch.say({ l, k: 'hi', s: 0, p: mine });
    pair().then(async x => { k = x; mine = await pubOf(x); ask(); }); t = setInterval(ask, 1500);
    ch = channel(L.to, { up() { ask(); R?.tip?.(); }, async on(p) {
      if (p.l !== l || over && !R) return; if (p.k === 'yo' && !R && typeof p.p === 'string') { const theirs = p.p; const box = []; R = { take: m => box.push(m), close() { } }; const key = await secret(k, theirs, mine + theirs), r = relay(l, 0, key, m => ch.say(m), { data(q, m) { if (q === 'ok') { clearInterval(t); clearTimeout(late); L.bind = mine + theirs; L.relay(r); } else if (q === 'm') L.emit('data', m); }, close() { L.close(); setTimeout(() => ch.close(), 300); } }); R = r; r.send('meta', L.metadata || null); for (const m of box) r.take(m); return; }
      if (p.s === 1 && Number.isInteger(p.i)) typeof p.x === 'string' ? R?.take(p) : (p.k === 'n' || p.k === 'na') && R?.ctl?.(p); } });
  }
  P.connect = (to, o = {}) => {
    const L = shell(null, to); L.metadata = o.metadata; let went = false; const go = () => { if (went || L.open || L.dead || !can || !here()) return; went = true; L.relaying = true; knock(L); }; L.other = go;
    if (direct()) try { const c = real.connect(to, o); if (c) L.direct(c); } catch { } if (can) setTimeout(go, !direct() ? 0 : used === 'relay' ? 900 : HEAD); return L;
  };
  // the net was gone and is back: what stood before is dead, though nobody may have said so yet
  P.renew = () => { if (!here()) return; try { if (real && !real.destroyed) { if (!real.disconnected) real.disconnect(); real.reconnect(); } } catch { } chan?.renew(); };
  P.reconnect = () => { if (real && !real.destroyed && real.disconnected) real.reconnect(); }; P.destroy = () => { if (P.destroyed) return; for (const L of [...conns]) L.close(); P.destroyed = true; clearTimeout(mend); try { real?.destroy(); } catch { } chan?.close(); };
  setTimeout(() => { if (!here()) return; dial(); if (id) setTimeout(listen, real ? 1200 : 0); else if (can) setTimeout(tell, real ? 3500 : 0); }, 0); return P;
}
window.LinkPeer = LinkPeer;
})();
