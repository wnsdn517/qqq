// Chat for the public lobby and for online game rooms.
//
// Model (DOM-free, used by tools/test-chat.mjs):
//   createModel()                    keeps the last 50 messages and the send/receive rate limits
//   model.draft({text,name,from,id,now})  check a line the user typed; builds a message, stores nothing
//   model.commit(msg)                store a message after it was really sent
//   model.receive(raw, now)          accept a message from the network (string or object), or null
//   model.list() / model.version / model.clear()
//   model.can(id, now) / model.change({id, text, now}) / model.apply(msg)   a line of one's own, within EDIT_MS: text null takes it back
// Message: { id, n: name, x: text, t: sender time (ms), s: sender key, mine, r: {i, n, x} what it answers, e: when it was changed, d: 1 taken back, k: lock,
//            w: [[from, to, sender key]] who is called where: the name shown there is the one they go by now }
//
// Anybody can write to the public lobby, so a changed line has to prove that it comes from whoever wrote the first one: k is the end of a chain
// of hashes whose beginning (the seed) never leaves this browser. Each change shows the link before the last; only the writer knows it, everybody
// can check it. A change is the whole line again with a new k, so programs of before take it for a line they have and leave it alone.
//
// Everything from the network is data. Text is plain text (< and > are removed,
// control characters become spaces, 200 characters at most) and is written with
// textContent. Chat never changes game state.
//
// Panel (browser only): QChat.mount(container, { model, title, placeholder, open, getName, from, canSend, send,
//                                                typing })
//   canSend() returns '' or the reason sending is not possible now.
//   send(msg) returns true when the line went out on the wire.
//   A line sent faster than the model's gap waits in the panel's queue (shown dimmed) and goes out when the gap has passed.
//   typing() is called (at most every 3 s) while this side types; ui.typing() shows the other side's "typing" line.
//   people() (names online) adds an @ button and, while @… is typed, the names to choose from; marks(text) says which parts
//   of a line call somebody: [from, to, me]; invite(text) an invitation to a room in it, drawn as a card. ui.at(name) starts a line to that person.
//   UI strings go through I18n.t (the page's dictionaries); Korean is the source text.
(function (root) {
  'use strict';
  (window.I18N_NEED ||= []).push('online');      // its texts (i18n.js)
  const CAP = 50, MAX_TEXT = 200, MAX_NAME = 16, GAP_MS = 1000, FUTURE_MS = 60000;
  const QUEUE_MAX = 5, SAME_RUN_MS = 5 * 60000, TYPING_SEND_MS = 3000, TYPING_SHOW_MS = 4000;
  const CTRL = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g;
  const ID_RE = /^[A-Za-z0-9._:-]{1,64}$/;
  const EDIT_MS = 5 * 60000, LINKS = 8, KEY_RE = /^[0-9a-f]{32}$/;
  // SHA-256 of a short ASCII string, the first 32 hex digits (at once: crypto.subtle would make every line wait)
  const K = [], H0 = []; { const frac = v => ((v - Math.floor(v)) * 4294967296) >>> 0; for (let n = 2; K.length < 64; n++) { let p = true; for (let i = 2; i * i <= n; i++) if (n % i === 0) { p = false; break; } if (p) { if (H0.length < 8) H0.push(frac(Math.sqrt(n))); K.push(frac(Math.cbrt(n))); } } }
  function hash(s) {
    const w = new Uint32Array(64), h = H0.slice(), len = s.length, rot = (x, n) => (x >>> n) | (x << (32 - n));      // up to 55 characters: one block
    for (let i = 0; i < len; i++) w[i >> 2] |= s.charCodeAt(i) << (24 - (i & 3) * 8); w[len >> 2] |= 128 << (24 - (len & 3) * 8); w[15] = len * 8;
    for (let i = 16; i < 64; i++) { const a = w[i - 15], b = w[i - 2]; w[i] = w[i - 16] + (rot(a, 7) ^ rot(a, 18) ^ (a >>> 3)) + w[i - 7] + (rot(b, 17) ^ rot(b, 19) ^ (b >>> 10)); }
    let [a, b, c, d, e, f, g, z] = h;
    for (let i = 0; i < 64; i++) { const x = (z + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0, y = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0; z = g; g = f; f = e; e = (d + x) | 0; d = c; c = b; b = a; a = (x + y) | 0; }
    return [a, b, c, d].map((v, i) => ((v + h[i]) >>> 0).toString(16).padStart(8, '0')).join('');
  }
  const chain = (seed, n) => { let k = seed; while (n-- > 0) k = hash(k); return k; };
  const follows = (k, old) => { for (let i = 0; i < LINKS; i++) { k = hash(k); if (k === old) return true; } return false; };
  const seedOf = () => { const c = root.crypto; if (!c || !c.getRandomValues) return ''; return Array.from(c.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join(''); };
  const cut = (s, n) => Array.from(s).slice(0, n).join('');
  const plain = v => String(v == null ? '' : v).replace(/<[^>]*>/g, '').replace(/[<>]/g, '').replace(CTRL, ' ').replace(/\s+/g, ' ').trim();
  // translated UI text (Korean when no dictionary is loaded)
  const tr = s => { try { return root.I18n && root.I18n.t ? root.I18n.t(s) : s; } catch { return s; } };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const reduce = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  function sanitizeText(v) { return cut(plain(v), MAX_TEXT); }
  function sanitizeName(v) { return cut(plain(v), MAX_NAME) || '익명'; }

  // Parses one network message. Returns null for anything that is not a well-formed chat line.
  function normalize(raw, now) {
    let d = raw;
    if (typeof raw === 'string') { try { d = JSON.parse(raw); } catch { return null; } }
    if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
    if (typeof d.id !== 'string' || !ID_RE.test(d.id)) return null;
    if (typeof d.x !== 'string') return null;
    const x = sanitizeText(d.x);
    const gone = d.d === 1; if (!x && !gone) return null;
    const t = Number(d.t), e = Number(d.e), r = d.r && typeof d.r === 'object' && typeof d.r.i === 'string' && ID_RE.test(d.r.i) ? { i: d.r.i, n: sanitizeName(d.r.n), x: cut(plain(d.r.x), 60) } : null, more = {};
    if (typeof d.k === 'string' && KEY_RE.test(d.k)) more.k = d.k; if (r) more.r = r;
    if (Array.isArray(d.w)) { const w = d.w.slice(0, 5).filter(k => Array.isArray(k) && Number.isInteger(k[0]) && Number.isInteger(k[1]) && k[0] >= 0 && k[1] > k[0] + 1 && k[1] <= x.length && x[k[0]] === '@' && typeof k[2] === 'string' && /^[a-z0-9]{8,24}$/.test(k[2])).map(k => k.slice(0, 3)); if (w.length) more.w = w; }
    if (d.e != null || gone) { if (!(e >= t && e - t <= EDIT_MS + 5000 && e <= now + FUTURE_MS)) return null; more.e = e; if (gone) more.d = 1; }
    return {
      id: d.id,
      n: sanitizeName(typeof d.n === 'string' ? d.n : ''),
      x: gone ? '' : x,
      t: Number.isFinite(t) && t > 0 && t <= now + FUTURE_MS ? t : now,
      s: typeof d.s === 'string' ? cut(d.s, 40) : '',
      mine: false,
      ...more,
    };
  }

  function createModel(opts) {
    const cap = (opts && opts.cap) || CAP;
    const gap = opts && opts.gapMs != null ? opts.gapMs : GAP_MS;
    let list = [], ids = new Set(), version = 0, count = 0, lastSent = -Infinity, tag = '';
    const seeds = new Map();      // id -> the beginning of the chain of a line of mine
    let own = new Set(), at = 0;  // ids of my lines, also of those no longer kept here; the number of the last change taken from the server
    const lastFrom = new Map();   // sender key -> time of its last accepted message
    // persistence: { key, store: 'local' | 'session', ttl } keeps the lines across reloads (this browser only)
    const per = opts && opts.persist || null;
    const store = () => { try { return per.store === 'session' ? sessionStorage : localStorage; } catch { return null; } };
    function save() {
      if (!per) return; const st = store(); if (!st) return;
      try { st.setItem(per.key, JSON.stringify({ tag, at, own: [...own].slice(-500), list: list.slice(-(per.keep || cap)).map(m => seeds.has(m.id) ? { ...m, q: seeds.get(m.id) } : m) })); } catch { }
    }
    function load(wantTag) {
      list = []; ids = new Set(); own = new Set(); at = 0; const st = per && store(); if (!st) return;
      try {
        const d = JSON.parse(st.getItem(per.key) || 'null'); if (!d || !Array.isArray(d.list) || (d.tag || '') !== wantTag) return;
        const now = Date.now(); at = Number(d.at) || 0; if (Array.isArray(d.own)) own = new Set(d.own.filter(i => typeof i === 'string'));
        for (const r of d.list) { const m = normalize(r, now); if (m && now - m.t < per.ttl && !ids.has(m.id)) { m.mine = !!r.mine; if (r.a === 1) m.a = 1; if (r.far === 1) m.far = 1; if (m.mine && KEY_RE.test(r.q)) seeds.set(m.id, r.q); list.push(m); ids.add(m.id); } }
        list = list.slice(-cap);
      } catch { }
    }
    const trim = () => { while (list.length > cap) { const o = list.shift(); ids.delete(o.id); seeds.delete(o.id); } };
    // a line that is here already, said anew by its writer
    function renew(m) {
      const i = list.findIndex(o => o.id === m.id), o = list[i]; if (!o || o.d || !m.e || !m.k || !o.k || !follows(m.k, o.k)) return null;
      const next = Object.assign({}, o, { x: m.x, k: m.k, e: m.e }); if (m.w) next.w = m.w; else delete next.w; if (m.d) next.d = 1; list[i] = next; version++; save(); return next;
    }
    function add(m) {
      list.push(m); ids.add(m.id); trim();
      count++; version++; save();
      return m;
    }
    load('');
    return {
      get version() { return version; }, get count() { return count; },      // count: lines that came, without the changes
      list() { return list.slice(); },
      touch() { version++; },      // a name has changed: to be drawn anew
      draft({ text, name, from, id, now, re, whom }) {
        const x = sanitizeText(text);
        if (!x) return { ok: false, reason: 'empty' };
        if (now - lastSent < gap) return { ok: false, reason: 'rate', wait: gap - (now - lastSent) };
        const seed = seedOf(), msg = { id, n: sanitizeName(name), x, t: now, s: from || '' }; if (seed) { seeds.set(id, seed); msg.k = chain(seed, LINKS); } if (re) msg.r = re; const w = whom ? whom(x) : []; if (w.length) msg.w = w;
        return { ok: true, msg };
      },
      commit(msg) {
        if (ids.has(msg.id)) return null;
        lastSent = msg.t;
        own.add(msg.id); return add(Object.assign({}, msg, { mine: true }));
      },
      can(id, now) { const m = list.find(o => o.id === id); return !!m && m.mine && !m.d && (!!m.far || !!m.k && seeds.has(id) && m.k !== seeds.get(id)) && now - m.t < EDIT_MS; },
      change({ id, text, now, whom }) {
        if (!this.can(id, now)) return { ok: false, reason: 'late' };
        const m = list.find(o => o.id === id), x = text == null ? '' : sanitizeText(text); if (text != null && !x) return { ok: false, reason: 'empty' };
        const seed = seeds.get(id); let n = 0; if (!m.far) while (n < LINKS && chain(seed, n) !== m.k) n++;      // written on another device: only the server can let it pass, there is no k for it here
        const msg = { id, n: m.n, x, t: m.t, s: m.s, ...(m.far ? {} : { k: chain(seed, n - 1) }), e: Math.max(now, m.t) }; if (m.r) msg.r = m.r; if (text == null) msg.d = 1; const w = whom && x ? whom(x) : []; if (w.length) msg.w = w;
        return { ok: true, msg };
      },
      apply(msg) { const o = list.find(l => l.id === msg.id); if (!o || !o.far) return renew(msg); Object.assign(o, { x: msg.x, e: msg.e }); if (msg.w) o.w = msg.w; else delete o.w; if (msg.d) o.d = 1; version++; save(); return o; },
      receive(raw, now) {
        now = now == null ? Date.now() : now; const m = normalize(raw, now);
        if (!m) return null; if (ids.has(m.id)) { const o = list.find(q => q.id === m.id); return now - o.t < EDIT_MS + 60000 ? renew(m) : null; }
        if (m.e) return null;      // a change of a line that is not here
        // one line per sender per gap: a flooding peer cannot push out the history
        const last = lastFrom.get(m.s);
        if (last !== undefined && Math.abs(m.t - last) < gap) return null;
        if (lastFrom.size > 200) lastFrom.clear();
        lastFrom.set(m.s, m.t);
        return add(m);
      },
      get at() { return at; },
      // lines from the server, oldest first: they come in at their place and are not counted as new. whole: there are more between them and the older ones here, which go
      // theirs: which of them I wrote, on any of my devices (far: on another one)
      take(rows, now, whole, last, theirs) {
        const mine = new Set(theirs || []);
        const got = [], came = rows.map(r => { const m = normalize(r, now); if (m && r.a === 1) m.a = 1; return m; }).filter(Boolean); let moved = false;      // a: the owner of the site, never taken from the broker
        if (whole && came.length) { const n = list.length; list = list.filter(m => m.t >= came[0].t); moved = list.length !== n; ids = new Set(list.map(m => m.id)); }
        for (const m of came) {
          const here = own.has(m.id), far = !here && mine.has(m.id);
          if (ids.has(m.id)) {      // what the server says of a line counts, also a change made on another device
            const o = list.find(l => l.id === m.id); if (m.a && !o.a) { o.a = 1; moved = true; }
            if (far !== !!o.far && !here) { o.mine = far; if (far) o.far = 1; else delete o.far; moved = true; }
            if (m.e && m.e > (o.e || 0)) { Object.assign(o, { x: m.x, e: m.e, k: m.k || o.k }); if (m.w) o.w = m.w; else delete o.w; if (m.d) o.d = 1; moved = true; } continue;
          }
          m.mine = here || far; if (far) m.far = 1; list.push(m); ids.add(m.id); got.push(m);
        }
        if (last > at) at = last; if (got.length) list.sort((a, b) => a.t - b.t); if (got.length || moved) version++; save(); return got;
      },
      // it came from another device of mine, or not after all
      claim(id, yes) { const o = list.find(l => l.id === id); if (!o || own.has(id) || !!o.far === yes) return; o.mine = yes; if (yes) o.far = 1; else delete o.far; version++; save(); },
      clear() { list = []; ids = new Set(); seeds.clear(); lastFrom.clear(); version++; save(); },
      // a room chat belongs to one room: switching to another code starts empty, coming back to the same code keeps its lines
      // another page of this browser has written since: its lines are taken
      reload() { if (!per) return; list = []; ids = new Set(); seeds.clear(); load(tag); version++; },
      bind(t) { t = String(t || ''); if (t === tag) return; tag = t; load(t); version++; },
      // history lines from the broker (older than what we saw live): no rate limit, kept in time order
      restore(raw, now) {
        now = now == null ? Date.now() : now;
        const m = normalize(raw, now);
        if (!m || (per && now - m.t > per.ttl)) return null; if (ids.has(m.id)) return renew(m);
        list.push(m); ids.add(m.id); list.sort((a, b) => a.t - b.t); trim();
        count++; version++; save(); return m;
      },
    };
  }

  const CSS = `
.qchat{display:flex;flex-direction:column;width:100%;min-width:0;box-sizing:border-box;border:0;border-radius:16px;background:var(--surface,#fff);color:var(--ink,#1b2330);font-size:14px;box-shadow:0 1px 2px rgba(15,23,42,.06),0 8px 24px -6px rgba(15,23,42,.14)}
.qchat *{box-sizing:border-box}
.qchat-head{display:flex;align-items:center;gap:8px;width:100%;min-height:44px;padding:0 12px;border:0;background:transparent;color:inherit;font:inherit;font-weight:700;text-align:left;cursor:pointer}
.qchat-title{flex:1;min-width:0}
.qchat-count{min-width:20px;height:20px;padding:0 6px;border-radius:10px;background:var(--p1,#2563eb);color:#fff;font-size:11px;line-height:20px;text-align:center}
.qchat-count[hidden]{display:none}
.qchat-chev{width:18px;height:18px;flex:none;transition:transform .2s}
.qchat[data-open="1"] .qchat-chev{transform:rotate(180deg)}
.qchat-body{display:flex;flex-direction:column;gap:8px;padding:0 10px 10px}
.qchat-body[hidden]{display:none}
.qchat-view{position:relative;display:flex;flex-direction:column;min-height:0}
.qchat-list{list-style:none;margin:0;padding:8px;min-height:96px;max-height:220px;overflow:hidden auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:6px;border-radius:10px;background:var(--surface-2,#f1f4f9)}
.qchat-msg{margin:0;font-size:13px;line-height:1.4;overflow-wrap:anywhere;word-break:break-word}
.qchat-msg b{font-weight:800;margin-right:5px}
.qchat-msg.cont{margin-top:-4px}
.qchat-msg a{display:inline-block;margin-top:2px;padding:3px 10px;border-radius:999px;background:var(--p1,#2563eb);color:#fff;font-weight:800;font-size:12.5px;text-decoration:none}
.qchat-msg.mine b{color:var(--p1,#2563eb)}
.qchat-msg.system{align-self:center;max-width:94%;padding:5px 10px;border-radius:999px;background:color-mix(in srgb,var(--dim,#667085) 12%,transparent);color:var(--dim,#667085);font-size:11.5px;text-align:center}
.qchat-msg.system b{display:none}
.qchat-msg.pending{opacity:.5;transition:opacity .2s}
.qchat-msg time{margin-left:6px;color:var(--dim,#667085);font-size:11px;font-variant-numeric:tabular-nums;white-space:nowrap}
.qchat-msg.pending time{font-style:italic}
.qchat-own{display:inline-block;margin-left:5px;padding:1px 7px;border-radius:999px;background:color-mix(in srgb,var(--qc,var(--p1,#2563eb)) 26%,transparent);color:color-mix(in srgb,var(--qc,var(--p1,#2563eb)) 45%,var(--ink,#1b2330));font-size:10.5px;font-style:normal;font-weight:750;line-height:16px;vertical-align:1px}
.qchat-day{align-self:center;margin:10px 0 2px;color:var(--dim,#667085);font-size:11.5px;font-weight:600;list-style:none}
.qchat-empty{color:var(--dim,#667085);font-size:12.5px;text-align:center;margin:auto}
.qchat-jump{position:absolute;right:6px;bottom:8px;display:grid;place-items:center;width:40px;height:40px;padding:0;border:0;border-radius:50%;background:var(--surface,#fff);color:var(--ink,#1b2330);box-shadow:0 0 0 1px var(--line,#d0d7e2),0 6px 18px -4px rgba(0,0,0,.45);cursor:pointer;animation:qchatRise .18s ease-out}
.qchat-jump svg{width:20px;height:20px}
.qchat-jump i{position:absolute;right:-4px;top:-5px;min-width:20px;height:20px;padding:0 5px;border-radius:10px;background:var(--qc,var(--p1,#2563eb));color:var(--qon,#fff);font-size:11.5px;font-style:normal;font-weight:800;line-height:20px;text-align:center}
.qchat-jump[hidden]{display:none}
@keyframes qchatRise{from{opacity:0;transform:translateY(6px)}}
.qchat-typing{display:flex;align-items:center;gap:3px;font-size:12px;color:var(--dim,#667085)}
.qchat-typing[hidden]{display:none}
.qchat-typing i{width:5px;height:5px;border-radius:50%;background:currentColor;opacity:.3;animation:qchatDot 1.2s ease-in-out infinite}
.qchat-typing i:nth-child(2){animation-delay:.15s}
.qchat-typing i:nth-child(3){animation-delay:.3s}
.qchat-typing span{margin-left:5px}
@keyframes qchatDot{0%,60%,100%{opacity:.3}30%{opacity:1}}
.qchat-msg{position:relative}
.qchat{--hl:light-dark(rgb(255 214 0 / .5),rgb(255 221 87 / .3))}
.qchat-msg strong{color:color-mix(in srgb,var(--qc,var(--p1,#2563eb)) 62%,var(--ink,#1b2330));font-weight:700}
.qchat-msg.mine strong{color:inherit;font-weight:800}
/* somebody calls me: my name as if a highlighter had gone over it, the rest of the line stays quiet */
.qchat-msg.me :is(strong,.qchat-re u){margin:0 -2px;padding:0 3px;border-radius:3px 6px 4px 7px;background:linear-gradient(transparent 10%,var(--hl) 10% 92%,transparent 92%);color:inherit;-webkit-box-decoration-break:clone;box-decoration-break:clone}
.qchat-msg em{margin-left:6px;font-size:11px;font-style:normal;opacity:.65;white-space:nowrap}
.qchat-msg.gone>span{background:none!important;color:var(--dim,#667085)!important;box-shadow:inset 0 0 0 1px var(--line,#d0d7e2)}
.qchat-re{display:flex;align-items:center;gap:6px;max-width:100%;min-height:28px;margin:0 0 3px;padding:2px 8px;border:0;background:none;color:var(--dim,#667085);font:inherit;font-size:12.5px;text-align:left;cursor:pointer}
.qchat-re svg{flex:none;width:14px;height:14px}.qchat-re u{flex:none;max-width:45%;overflow:hidden;text-overflow:ellipsis;text-decoration:none;font-weight:750;white-space:nowrap}.qchat-re q{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;quotes:none}
/* what can be done with a line: signs on the bare ground beside it, each drawn stroke by stroke as it comes */
.qchat-acts{position:absolute;display:flex;color:var(--dim,#667085)}.qchat-acts::before{content:'';position:absolute;inset:-8px -6px}
.qchat-acts button{position:relative;display:grid;place-items:center;width:34px;height:34px;padding:0;border:0;background:none;color:inherit;font:inherit;font-size:13px;font-weight:750;white-space:nowrap;cursor:pointer;transition:color .15s,transform .2s cubic-bezier(.2,.9,.3,1)}
.qchat-acts svg{width:20px;height:20px}.qchat-acts button:active{transform:scale(.82)}@media (hover:hover){.qchat-acts button:hover{color:var(--ink,#1b2330)}}
.qchat-acts button.sure{width:auto;padding:0 8px;color:#e5484d!important}
.qchat-draw path{stroke-dasharray:1 1.2;stroke-dashoffset:1.1;animation:qchatDraw .42s cubic-bezier(.4,0,.2,1) var(--d,0s) forwards}.qchat-draw path+path{animation-delay:calc(var(--d,0s) + .16s)}@keyframes qchatDraw{to{stroke-dashoffset:0}}
.qchat-msg{touch-action:pan-y}.qchat-swipe{position:absolute;display:grid;place-items:center;width:40px;height:40px;color:var(--dim,#667085);font-style:normal;pointer-events:none;transition:color .12s}.qchat-swipe svg{width:25px;height:25px}.qchat-swipe path{stroke-dasharray:1 1.2}.qchat-swipe.on{color:var(--qc,var(--p1,#2563eb))}
.qchat-msg.flash>span{animation:qchatFlash 1.1s ease-out}@keyframes qchatFlash{0%,45%{box-shadow:inset 0 0 0 99px color-mix(in srgb,var(--ink,#1b2330) 13%,transparent)}100%{box-shadow:inset 0 0 0 99px transparent}}
.qchat-msg .qchat-inv{display:grid;grid-template-columns:auto minmax(0,1fr);gap:12px;align-items:center;width:236px;max-width:100%;margin:0;padding:12px;border-radius:18px;background:var(--surface-2,#f1f4f9);color:var(--ink,#1b2330);font-weight:400;text-align:left;text-decoration:none;box-sizing:border-box}
.qchat-inv .game-ic{display:grid;place-items:center;width:46px;height:46px;border-radius:13px;overflow:hidden;color:#fff;font-size:20px;font-style:normal;font-weight:800;background:var(--dim,#667085)}
.qchat-inv .game-ic svg{display:block;width:100%;height:100%}
.qi-name{font-size:16px;font-weight:800;letter-spacing:-.02em;line-height:1.25}
.qi-say{margin-top:2px;font-size:12.5px;line-height:1.3;color:var(--dim,#667085);word-break:keep-all}
.qi-go{grid-column:1/-1;display:grid;place-items:center;min-height:40px;border-radius:12px;background:var(--p1,#2563eb);color:var(--bg,#fff);font-size:14.5px;font-weight:750;transition:transform .12s}
.qchat-inv:active .qi-go{transform:scale(.97)}
.qchat-msg[data-at] b{cursor:pointer}
.qchat-foot{display:contents}
.qchat-form{position:relative;margin:0;border-radius:23px;background:var(--surface-2,#f1f4f9);box-shadow:inset 0 0 0 1px var(--line,#d0d7e2)}
.qchat-row{display:flex;align-items:flex-end;padding:4px}
.qchat-row textarea{position:relative;display:block;width:100%;box-sizing:border-box;margin:0;height:38px;max-height:108px;padding:8px 6px 8px 14px;border:0;outline:0;background:none;color:inherit;font:inherit;font-size:16px;line-height:22px;resize:none;overflow-y:auto;scrollbar-width:none}
.qchat .qchat-row textarea:is(:focus,:focus-visible){outline:0;border:0;box-shadow:none}
.qchat .qchat-row textarea{appearance:none;border-radius:19px;-webkit-tap-highlight-color:transparent}
.qchat-row textarea::placeholder{color:var(--dim,#667085);opacity:1;white-space:nowrap}
.qchat-at+.qchat-field>*{padding-left:2px}
.qchat-field{position:relative;display:grid;flex:1;min-width:0}
/* the rest of the word that is being typed, faint behind it: a tap on it, Tab or the right arrow puts it in */
.qchat-ghost{position:absolute;z-index:1;inset:0;padding:8px 6px 8px 14px;overflow:hidden;font-size:16px;line-height:22px;white-space:pre-wrap;overflow-wrap:break-word;color:transparent;pointer-events:none}
.qchat-ghost b{color:var(--dim,#667085);font-weight:inherit;opacity:.75;pointer-events:auto;cursor:pointer}.qchat-ghost b::after{content:'\\21E5';display:inline-block;margin-left:8px;padding:0 6px;border-radius:6px;background:color-mix(in srgb,currentColor 20%,transparent);font-size:12px;line-height:18px;vertical-align:1px}@media (pointer:coarse){.qchat-ghost b::after{display:none}}
.qchat-at,.qchat-send{flex:none;display:grid;place-items:center;width:38px;height:38px;padding:0;border:0;border-radius:50%;background:none;color:var(--dim,#667085);font:inherit;font-size:19px;font-weight:650;line-height:1;cursor:pointer;transition:background .15s,color .15s,transform .12s}
.qchat-at:active,.qchat-send:active{transform:scale(.9)}.qchat-send{overflow:hidden}.qchat-send svg{width:20px;height:20px}
.qchat-form.can .qchat-send{background:var(--qc,var(--p1,#2563eb));color:var(--qon,#fff)}
@supports (color:oklch(from red l c h)){.qchat{--qon:oklch(from var(--qc,var(--p1,#2563eb)) clamp(0,(.78 - l)*1000,1) 0 0)}}
.qchat-bar{display:flex;align-items:center;gap:9px;padding:8px 6px 3px 14px;font-size:13px}.qchat-bar[hidden]{display:none}
.qchat-bar svg{flex:none;width:17px;height:17px;color:var(--qc,var(--p1,#2563eb))}.qchat-bar div{flex:1;min-width:0;line-height:1.35}.qchat-bar b,.qchat-bar p{display:block;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.qchat-bar p{color:var(--dim,#667085)}
.qchat-bar button{flex:none;display:grid;place-items:center;width:38px;height:38px;padding:0;border:0;border-radius:50%;background:none;color:var(--dim,#667085);cursor:pointer}.qchat-bar button svg{color:inherit}
.qchat-who{display:flex;flex-direction:column;max-height:152px;padding:6px 6px 0;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none}.qchat-who[hidden]{display:none}
.qchat-who button{flex:none;display:flex;align-items:center;gap:9px;height:36px;padding:0 9px;border:0;border-radius:18px;background:none;color:var(--dim,#667085);font:inherit;font-size:14.5px;text-align:left;cursor:pointer;transition:background .12s,color .12s}@media (pointer:coarse){.qchat-who button{height:42px}}
.qchat-who button i{flex:none;width:9px;height:9px;border-radius:50%}
.qchat-who button[aria-selected=true]{background:color-mix(in srgb,currentColor 9%,transparent);color:var(--ink,#1b2330);font-weight:700}
.qchat-note{min-height:0;font-size:12px;color:var(--p2,#c2410c);text-align:center}
.qchat-note:empty{display:none}
@media (prefers-reduced-motion:reduce){.qchat-jump,.qchat-typing i,.qchat-msg.flash>span{animation:none}.qchat-draw path{animation:none;stroke-dashoffset:0}.qchat-msg.pending{transition:none}}`;

  // same-site links in a line become tappable (room invites); anything else stays plain text
  function names(el, x, marks) {
    let p = 0;
    for (const [i, j] of marks ? marks(x) : []) {
      el.appendChild(document.createTextNode(x.slice(p, i)));
      const s = document.createElement('strong'); s.textContent = x.slice(i, j); el.appendChild(s); p = j;
    }
    if (p < x.length) el.appendChild(document.createTextNode(x.slice(p)));
  }
  function fill(el, x, marks) {
    if (typeof location === 'undefined') { el.textContent = x; return; }
    for (const part of x.split(/(https?:\/\/[^\s]+)/)) {
      let u = null;
      if (/^https?:\/\//.test(part)) { try { u = new URL(part); } catch { u = null; } }
      if (u && u.origin === location.origin) {
        const a = document.createElement('a');
        const room = u.searchParams.get('room');
        a.href = u.href; a.textContent = room ? '▶ ' + tr('방 입장') + ' · ' + room.toUpperCase() : u.pathname;
        el.appendChild(a);
      } else if (part) names(el, part, marks);
    }
  }
  const svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const QUICK = ['안녕하세요', '안녕히 계세요', '잘 부탁해요', '잘 뒀어요', '좋은 수예요', '한 판 더 해요', '잠시만요', '수고하셨어요', '고마워요', '축하해요'];      // offered while they are typed
  const ICON = { re: svg('<path d="M9.500 6 4 11.500 9.500 17"/><path d="M4.500 11.500H14a6 6 0 0 1 6 6V19"/>'), pen: svg('<path d="m4.500 19.500 1-4.500L16 4.500 19.500 8 9 18.500z"/><path d="m13.500 7 3.500 3.500"/>'), bin: svg('<path d="M4.500 7h15M9.500 7V4.500h5V7M6.500 7l1 12.500h9l1-12.500M10.500 11v5M13.500 11v5"/>'), x: svg('<path d="M7 7l10 10M17 7 7 17"/>'), down: svg('<path d="m6 9.500 6 6 6-6"/>'), send: svg('<path d="M12 19V5.500M6 11.500l6-6 6 6"/>') };
  for (const k in ICON) ICON[k] = ICON[k].replaceAll('<path ', '<path pathLength="1" ');
  let styled = false, seq = 0;
  // over the first line of a day: today, yesterday, or its date, in the language of the page
  function dayOf(t) {
    const d = new Date(t), n = new Date(), lang = document.documentElement.lang || 'ko', back = Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
    try { return back === 0 || back === 1 ? new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(-back, 'day') : new Intl.DateTimeFormat(lang, { month: 'long', day: 'numeric', ...(d.getFullYear() === n.getFullYear() ? {} : { year: 'numeric' }) }).format(d); } catch { return d.toLocaleDateString(); }
  }
  function hhmm(t) {
    const d = new Date(t);
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  // Korean as it is typed, key by key: 핫 is on the way to 하세, 안ㄴ to 안녕. What is being written is compared so, or it would seem wrong at every other key
  const JAMO = [' ㄱ ㄲ ㄴ ㄷ ㄸ ㄹ ㅁ ㅂ ㅃ ㅅ ㅆ ㅇ ㅈ ㅉ ㅊ ㅋ ㅌ ㅍ ㅎ', ' ㅏ ㅐ ㅑ ㅒ ㅓ ㅔ ㅕ ㅖ ㅗ ㅗㅏ ㅗㅐ ㅗㅣ ㅛ ㅜ ㅜㅓ ㅜㅔ ㅜㅣ ㅠ ㅡ ㅡㅣ ㅣ', '  ㄱ ㄲ ㄱㅅ ㄴ ㄴㅈ ㄴㅎ ㄷ ㄹ ㄹㄱ ㄹㅁ ㄹㅂ ㄹㅅ ㄹㅌ ㄹㅍ ㄹㅎ ㅁ ㅂ ㅂㅅ ㅅ ㅆ ㅇ ㅈ ㅊ ㅋ ㅌ ㅍ ㅎ'].map(r => r.slice(1).split(' '));
  const PAIR = { ㄳ: 'ㄱㅅ', ㄵ: 'ㄴㅈ', ㄶ: 'ㄴㅎ', ㄺ: 'ㄹㄱ', ㄻ: 'ㄹㅁ', ㄼ: 'ㄹㅂ', ㄽ: 'ㄹㅅ', ㄾ: 'ㄹㅌ', ㄿ: 'ㄹㅍ', ㅀ: 'ㄹㅎ', ㅄ: 'ㅂㅅ', ㅘ: 'ㅗㅏ', ㅙ: 'ㅗㅐ', ㅚ: 'ㅗㅣ', ㅝ: 'ㅜㅓ', ㅞ: 'ㅜㅔ', ㅟ: 'ㅜㅣ', ㅢ: 'ㅡㅣ' };
  const keysOf = x => Array.from(String(x).toLowerCase(), ch => { const n = ch.charCodeAt(0) - 0xAC00; return n >= 0 && n < 11172 ? JAMO[0][n/588 | 0] + JAMO[1][(n%588)/28 | 0] + JAMO[2][n%28] : PAIR[ch] || ch; }).join('');
  const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  function mount(container, o) {
    if (typeof document === 'undefined' || !container) return null;
    if (!styled) { const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st); styled = true; }
    const model = o.model || createModel();
    const uid = 'qchat' + (++seq);
    const el = document.createElement('section');
    el.className = 'qchat'; el.dataset.open = '0';
    el.innerHTML = `
      <button type="button" class="qchat-head" aria-expanded="false" aria-controls="${uid}-body">
        <span class="qchat-title"></span><span class="qchat-count" hidden></span>
        <svg class="qchat-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
      <div class="qchat-body" id="${uid}-body" hidden>
        <div class="qchat-view">
          <ol class="qchat-list" role="log" aria-live="polite"></ol>
          <button type="button" class="qchat-jump" hidden></button>
        </div>
        <div class="qchat-foot"><div class="qchat-typing" hidden><i></i><i></i><i></i><span></span></div>
        <form class="qchat-form" autocomplete="off">
          ${o.people ? `<div class="qchat-who" id="${uid}-who" role="listbox" aria-label="${esc(tr('사람 부르기'))}" hidden></div>` : ''}
          <div class="qchat-bar" hidden><i></i><div><b></b><p></p></div><button type="button" aria-label="${esc(tr('취소'))}">${ICON.x}</button></div>
          <div class="qchat-row">
            ${o.people ? `<button type="button" class="qchat-at" aria-label="${esc(tr('사람 부르기'))}" title="${esc(tr('사람 부르기'))}">@</button>` : ''}
            <div class="qchat-field"><div class="qchat-ghost" aria-hidden="true" hidden></div><textarea rows="1" maxlength="${MAX_TEXT}" enterkeyhint="send" spellcheck="false" autocomplete="off" autocorrect="off" aria-label="${esc(tr('메시지'))}"></textarea></div>
            <button type="submit" class="qchat-send" aria-label="${esc(tr('보내기'))}" title="${esc(tr('보내기'))}">${ICON.send}</button>
          </div>
        </form>
        <div class="qchat-note" role="status"></div></div>
      </div>`;
    const head = el.querySelector('.qchat-head'), body = el.querySelector('.qchat-body');
    const listEl = el.querySelector('.qchat-list'), form = el.querySelector('.qchat-form');
    const input = form.querySelector('textarea'), note = el.querySelector('.qchat-note'), count = el.querySelector('.qchat-count');
    const jump = el.querySelector('.qchat-jump'), typingEl = el.querySelector('.qchat-typing');
    const whoEl = el.querySelector('.qchat-who'), atBtn = el.querySelector('.qchat-at'), bar = el.querySelector('.qchat-bar'), acts = document.createElement('div'), ghost = el.querySelector('.qchat-ghost'); acts.className = 'qchat-acts qchat-draw';
    let task = null, picked = '';      // task: {kind: 're' | 'pen', id, n, x, was}: the line being answered or changed; picked: the line whose buttons are shown
    el.querySelector('.qchat-title').textContent = tr(o.title || '채팅');
    input.placeholder = tr(o.placeholder || '메시지 입력');
    jump.setAttribute('aria-label', tr('최신 메시지로 이동'));
    typingEl.querySelector('span').textContent = tr('상대가 입력 중…');
    let open = false, unread = 0, shown = model.version, seen = model.count;
    let pinned = true;      // the list is scrolled to its newest line
    let newCount = 0;       // lines from the other side that arrived while scrolled up
    let lastId = '';        // newest line already drawn (to count what arrived since)
    const queue = [];       // typed lines waiting for the send gap: { id, text, name, from, t, fails }
    let flushTimer = 0, lastTyping = 0, typingTimer = 0;

    // keyboard: the panel stays in the page flow; when the field gets focus, bring the form into view
    // (the browser moves the view with the keyboard, so the input rises and falls with it)
    input.addEventListener('focus', () => setTimeout(() => form.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 250));
    // tapping send must not steal focus from the field, otherwise the keyboard closes on every send
    form.querySelector('.qchat-send').addEventListener('mousedown', e => e.preventDefault());
    function updateCount() {
      count.hidden = !unread || open;
      count.textContent = unread > 9 ? '9+' : String(unread);
    }
    function setNote(text) { note.textContent = text ? tr(text) : ''; }
    // the field grows with its text and the list gives way: keep a list that was at its newest line there
    const footEl = el.querySelector('.qchat-foot');
    // where the field stands over the list, the list leaves room for it below its last line
    function room() { const h = footEl.offsetHeight; if (h) body.style.setProperty('--foot', h + 'px'); if (pinned && open) listEl.scrollTop = listEl.scrollHeight; }
    if (typeof ResizeObserver === 'function') new ResizeObserver(room).observe(footEl);
    function fit() {
      const was = pinned, has = !!sanitizeText(input.value); form.classList.toggle('can', has);
      input.style.height = 'auto'; input.style.height = Math.max(38, Math.min(108, input.scrollHeight)) + 'px';
      room(); if (was && open) listEl.scrollTop = listEl.scrollHeight;
    }
    function updateJump() {
      jump.hidden = !(open && !pinned && model.list().length);
      jump.innerHTML = ICON.down + (newCount ? `<i>${newCount > 99 ? '99+' : newCount}</i>` : ''); jump.setAttribute('aria-label', newCount ? tr(newCount + '개 새 메시지') : tr('최신 메시지로 이동'));
    }
    function hideTyping() { clearTimeout(typingTimer); typingTimer = 0; typingEl.hidden = true; }
    // the lines that stay glide to where they belong, a new one comes in: ours rises out of the field, the others' unfold from their corner
    const EASE = 'cubic-bezier(.2,.9,.25,1)', moving = () => open && !reduce() && !document.hidden && listEl.clientHeight > 0;
    const spots = () => new Map([...listEl.children].filter(l => l.dataset.k).map(l => [l.dataset.k, [l.getBoundingClientRect().top, l.dataset.v]]));
    function glide(was) {
      if (!was || !moving()) return; const box = listEl.getBoundingClientRect(), rows = [...listEl.children].filter(l => l.dataset.k), fresh = rows.filter(l => !was.has(l.dataset.k)), news = was.size && fresh.length <= 3 || rows.length === 1 && !was.size ? fresh : [];
      for (const [l, y] of rows.map(l => [l, l.getBoundingClientRect().top])) {
        const old = was.get(l.dataset.k), mine = l.classList.contains('mine'); if (y > box.bottom + 200 || y < box.top - 300) continue;
        if (old) { const d = old[0] - y; if (Math.abs(d) > 1 && Math.abs(d) < 400) l.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 340, easing: EASE }); if (old[1] !== l.dataset.v) l.querySelector(':scope>span')?.animate([{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: EASE }); }
        else if (news.includes(l)) { l.style.transformOrigin = mine ? '100% 100%' : '0 100%'; l.animate([{ opacity: 0, transform: mine ? 'translateY(54px) scale(.8)' : 'translateY(16px) scale(.72)' }, { opacity: 1, offset: .45 }, { opacity: 1, transform: 'none' }], { duration: mine ? 400 : 440, easing: mine ? EASE : 'cubic-bezier(.2,1.35,.4,1)' }); }
      }
    }
    const told = m => o.now ? o.now(m) : m.x;      // the line with the names as they are now
    const days = new Map();
    let mark = null;      // where the lines stood before the field gave its text away
    function render(force) {
      const before = mark || (moving() ? spots() : null); mark = null;
      const real = model.list();
      const wasPinned = pinned, top = listEl.scrollTop;
      // lines from the other side that were not on screen before this draw
      const at = lastId ? real.findIndex(m => m.id === lastId) : -1;
      const arrived = at < 0 ? 0 : real.slice(at + 1).filter(m => !m.mine).length;
      const rows = real.concat(queue.map(q => ({ id: q.id, n: q.name, x: q.text, t: q.t, s: q.from, r: q.re, mine: true, pending: true })));
      const frag = [], kept = new Map([...listEl.children].map(l => [l.dataset.k, l]));
      if (!rows.length) {
        const li = document.createElement('li'); li.className = 'qchat-empty'; li.textContent = tr('아직 메시지가 없어요');
        frag.push(li);
      }
      const turns = (x, y) => new Date(x.t).toDateString() !== new Date(y.t).toDateString(), dated = rows.length && turns(rows[0], { t: Date.now() });
      // a run = consecutive lines of one sender (close in time): the name sits above its first line, the time under its last
      const same = (x, y) => !!x && !!y && (x.mine ? y.mine : !y.mine && x.s === y.s && x.n === y.n) && x.a === y.a && Math.abs(x.t - y.t) < SAME_RUN_MS && !turns(x, y);
      rows.forEach((m, i) => {
        const prev = rows[i - 1], next = rows[i + 1];
        const cont = same(prev, m), last = !same(m, next);
        if (dated && m.s !== 'sys' && (!prev || turns(prev, m))) { const key = new Date(m.t).toDateString(), old = days.get(key), b = old || document.createElement('li'), say = dayOf(m.t); if (!old) { b.className = 'qchat-day'; days.set(key, b); } if (b.textContent !== say) b.textContent = say; frag.push(b); }
        const li = document.createElement('li');
        const sys = m.s === 'sys';   // local lines (turn notice): their stored text is Korean, shown in the page language
        li.className = 'qchat-msg' + (m.mine ? ' mine' : '') + (sys ? ' system' : '') + (cont ? ' cont' : '') + (m.pending ? ' pending' : '');
        if (m.d) li.classList.add('gone'); if (!sys && !m.pending && !m.d) li.dataset.id = m.id;
        if (o.marks && !m.mine && !sys && o.marks(told(m)).some(k => k[2])) li.classList.add('me');
        if (o.people && !m.mine && !sys && m.n !== '익명') li.dataset.at = m.n;
        li.dataset.k = m.id; li.dataset.v = (m.d ? 1 : 0) + '/' + (m.e || 0); const text = document.createElement('span'); if (m.d) text.textContent = tr('지운 메시지예요'); else fill(text, sys ? tr(m.x) : told(m), sys ? null : o.marks);
        if (m.e && !m.d) { const em = document.createElement('em'); em.textContent = tr('수정됨'); text.append(em); }
        // an invitation: which game it is and one button; the address itself says nothing to anybody
        const inv = o.invite && !sys ? o.invite(m.x) : null, over = inv && !inv.replay && Date.now() - m.t > 3 * 3600e3; let card = null;      // over: the room of an old invitation is gone
        if (inv) {
          const box = (cls, s) => { const d = document.createElement('div'); d.className = cls; d.textContent = s; return d; }, t = document.createElement('div');
          card = document.createElement(over || m.mine && !inv.replay ? 'div' : 'a'); card.className = 'qchat-inv'; if (card.tagName === 'A') { card.href = inv.href; card.draggable = false; } if (inv.replay) card.dataset.replay = '';
          t.append(box('qi-name', inv.name), box('qi-say', inv.replay || tr(over ? '지난 초대예요' : m.mine ? '초대를 올렸어요' : '한 판 할 사람을 찾아요'))); card.append(inv.icon(), t); if (!over && !m.mine || inv.replay) card.append(box('qi-go', tr(inv.replay ? '다시 보기' : '방 입장')));
          if (inv.words) { text.textContent = ''; names(text, inv.words, o.marks); }
        }
        const parts = [];
        if (!cont) { const name = document.createElement('b'); name.textContent = sys || m.n === '익명' ? tr(m.n) : m.n; if (m.a) { const a = document.createElement('i'); a.className = 'qchat-own'; a.textContent = tr('관리자'); name.append(a); name.className = 'own'; } parts.push(name); }
        if (m.r && !m.d) {      // what it answers: the line as it stands here, or as it was sent along
          const at = real.find(k => k.id === m.r.i), b = document.createElement('button'), u = document.createElement('u'), q = document.createElement('q'); b.type = 'button'; b.className = 'qchat-re'; b.dataset.to = m.r.i; b.innerHTML = ICON.re;
          u.textContent = tr(at ? at.n : m.r.n); q.textContent = at ? (at.d ? tr('지운 메시지예요') : told(at)) : m.r.x; b.append(u, q); parts.push(b); if (at && at.mine && !m.mine) li.classList.add('me');
        }
        if (!inv || inv.words) parts.push(text); if (card) parts.push(card);
        if (last) { const time = document.createElement('time'); time.textContent = m.pending ? tr('보내는 중') : hhmm(m.t); parts.push(time); }
        li.append(...parts);
        const sig = li.className + li.innerHTML + (li.dataset.id || ''), old = kept.get(m.id); if (old && old._sig === sig) { frag.push(old); return; }
        li._sig = sig; frag.push(li);
      });
      if (frag.length !== listEl.children.length || frag.some((n, i) => n !== listEl.children[i])) listEl.replaceChildren(...frag); offer(picked);
      if (real.length) lastId = real[real.length - 1].id;
      if (!open) { newCount = 0; updateJump(); return; }
      if (force || wasPinned) { listEl.scrollTop = listEl.scrollHeight; pinned = true; newCount = 0; }
      else { listEl.scrollTop = top; newCount += arrived; }
      updateJump(); glide(before);
    }
    listEl.addEventListener('scroll', () => {
      pinned = listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight < 24;
      if (pinned) newCount = 0;
      updateJump(); if (listEl.scrollTop < 240) back();
    }, { passive: true });
    // near the top the lines before come in, and what one is reading stays where it is
    let going = false, begun = false;
    async function back() {
      if (!o.older || going || begun || !open || pinned && listEl.scrollTop > 0) return; going = true;
      try { begun = !(await o.older()); } catch { setTimeout(() => { going = false; }, 4000); return; }
      const h = listEl.scrollHeight, y = listEl.scrollTop; if (model.version !== shown) { shown = model.version; mark = new Map(); pinned = false; render(false); listEl.scrollTop = y + listEl.scrollHeight - h; } going = false;
    }
    jump.addEventListener('click', () => {
      listEl.scrollTo({ top: listEl.scrollHeight, behavior: reduce() ? 'auto' : 'smooth' });
      pinned = true; newCount = 0; updateJump();
    });
    function setOpen(v) {
      open = !!v;
      body.hidden = !open;
      head.setAttribute('aria-expanded', String(open));
      el.dataset.open = open ? '1' : '0';
      if (open) { unread = 0; render(true); }
      updateCount();
    }
    function refresh() {
      if (model.version === shown) return;
      const came = model.count - seen; seen = model.count;
      if (!open) unread = Math.min(unread + Math.max(0, came), 99);
      shown = model.version; if (came) hideTyping(); if (task && task.kind === 'pen' && !model.can(task.id, Date.now())) aim(null);
      const last = model.list().slice(-1)[0];
      render(!!(came && last && last.mine));   // a line of ours always brings the newest into view
      updateCount();
    }

    // one line from the queue goes out once the send gap since the last line has passed
    function flush() {
      clearTimeout(flushTimer); flushTimer = 0;
      if (!queue.length) return;
      const item = queue[0];
      const reason = o.canSend ? o.canSend() : '';
      if (reason) { setNote(reason); flushTimer = setTimeout(flush, 500); return; }   // waits for the connection
      const d = model.draft({ text: item.text, name: item.name, from: item.from, id: item.id, now: Date.now(), re: item.re, whom: o.whom });
      if (d.reason === 'empty') { queue.shift(); render(false); return; }
      if (!d.ok) { flushTimer = setTimeout(flush,  Math.max(0, d.wait || GAP_MS)); return; }
      if (!o.send(d.msg)) {
        item.fails++;
        if (item.fails < 3) { flushTimer = setTimeout(flush, 800); return; }
        queue.shift(); render(false);
        if (!input.value) input.value = item.text;   // give the line back so it can be sent again
        setNote('보내지 못했어요 · 다시 시도해 주세요');
        flush();
        return;
      }
      queue.shift();
      model.commit(d.msg);
      shown = model.version; seen = model.count;
      setNote('');
      render(true);
      if (queue.length) flushTimer = setTimeout(flush, 0);
    }
    // a typed line: shown at once as pending, sent when the gap allows
    function say(text, re) {
      const x = sanitizeText(text);
      if (!x) return false;
      const reason = o.canSend ? o.canSend() : '';
      if (reason) { setNote(reason); return false; }
      if (queue.length >= QUEUE_MAX) { setNote('잠시만 기다려 주세요'); return false; }
      const item = { id: newId(), text: x, name: o.getName ? o.getName() : '', from: o.from ? o.from() : '', t: Date.now(), fails: 0, re };
      queue.push(item); if (queue.length === 1) flush();
      if (queue.includes(item)) render(true);
      return true;
    }
    function typing() {
      typingEl.hidden = false;
      clearTimeout(typingTimer);
      typingTimer = setTimeout(hideTyping, TYPING_SHOW_MS);
    }

    // brings a line into sight and lights it up
    function show(id) { const at = [...listEl.children].find(n => n.dataset.k === id); if (at) { const a = at.getBoundingClientRect(), l = listEl.getBoundingClientRect(); listEl.scrollBy({ top: a.top + a.height/2 - l.top - l.height/2, behavior: reduce() ? 'auto' : 'smooth' }); at.classList.remove('flash'); void at.offsetWidth; at.classList.add('flash'); } }
    // @: the names of who is here stand above the field while one is being typed; a tap (Tab, Enter) puts it in
    const squash = s => String(s).replace(/\s+/g, '').toLowerCase();
    let listed = '', hits = [], cur = 0, wantPick = false, pickedAt = -1e9;
    const typed = () => { const c = input.selectionStart ?? input.value.length, m = /(?:^|[^A-Za-z0-9])@([^@]{0,16})$/.exec(input.value.slice(0, c)); return m ? { from: c - m[1].length - 1, to: c, word: m[1] } : null; };
    const point = i => { cur = (i + hits.length) % hits.length; [...whoEl.children].forEach((b, k) => { b.setAttribute('aria-selected', k === cur); if (k === cur) { b.scrollIntoView({ block: 'nearest' }); input.setAttribute('aria-activedescendant', b.id); } }); };
    function seek() {
      if (!whoEl) return;
      const t = typed(), k = t && squash(t.word), was = hits[cur];
      hits = t ? o.people().filter(n => keysOf(squash(n)).startsWith(keysOf(k)) && !(squash(n) === k && /\s$/.test(t.word))).slice(0, 30) : [];
      if (hits.length === 1 && squash(hits[0]) === k) hits = [];      // it stands there whole
      // one name: the faint rest in the field is enough. More: the field opens upwards and shows them
      const show = hits.length > 1, turn = show === whoEl.hidden, before = turn && moving() ? spots() : null, tall = form.offsetHeight; whoEl.hidden = !show; input.removeAttribute('aria-activedescendant');
      const sig = show ? hits.join('\n') : ''; if (sig !== listed) { listed = sig;
        whoEl.replaceChildren(...(show ? hits : []).map((n, i) => { const b = document.createElement('button'), c = document.createElement('i'), name = document.createElement('span'); let h = 0; for (const ch of n) h = (h*31 + ch.codePointAt(0)) >>> 0; b.type = 'button'; b.id = uid + '-who' + i; b.tabIndex = -1; b.setAttribute('role', 'option'); c.style.background = `hsl(${h % 360} 58% 52%)`; name.textContent = n; b.append(c, name); b.onclick = () => put(n); b.onpointermove = e => { if (e.pointerType === 'mouse' && cur !== i) { point(i); hint(); } }; return b; })); }
      if (turn) { room(); if (before) unfold(tall, before, whoEl.children); }
      if (!hits.length) return;
      point(Math.max(0, hits.indexOf(was)));
    }
    // the rest of what is being typed: a name after @ (the marked one of the list), or a common phrase at the beginning of a line or after a call
    let tail = '', whole = null;      // whole: [where it begins, all of it]
    const rest = document.createTextNode(''), faint = document.createElement('b'); ghost.append(rest, faint);
    function hint() {
      const v = input.value, end = input.selectionStart === v.length && input.selectionEnd === v.length, t = typed(); tail = ''; whole = null;
      if (end && t && hits.length) { const n = hits[cur], k = squash(t.word).length; let i = 0, c = 0; while (i < n.length && c < k) { if (!/\s/.test(n[i])) c++; i++; } tail = n.slice(i); }
      else if (end && v && !(task && task.kind === 'pen')) {
        const m = o.marks ? o.marks(v) : [], from = m.length ? m[m.length - 1][1] : 0, at = from + /^\s*/.exec(v.slice(from))[0].length, x = v.slice(at), k = keysOf(x);
        const p = x.length > 1 && QUICK.map(tr).find(q => q.length > x.length && keysOf(q).startsWith(k)); if (p) { tail = p.slice(x.length); whole = [at, p]; }
      }
      if (v.length + tail.length > MAX_TEXT) tail = '';
      ghost.hidden = !tail; if (!tail) return; if (rest.data !== v) rest.data = v; if (faint.textContent !== tail) faint.textContent = tail; ghost.scrollTop = input.scrollTop;
    }
    // puts the rest in; a Korean letter still being put together is finished first
    let wantTail = false;
    function take() { if (!tail) return; if (hits.length && typed()) return put(hits[cur]); input.value = whole ? input.value.slice(0, whole[0]) + whole[1] : input.value + tail; input.focus({ preventScroll: true }); input.setSelectionRange(input.value.length, input.value.length); fit(); seek(); hint(); }
    ghost.addEventListener('mousedown', e => e.preventDefault()); ghost.addEventListener('click', take);
    input.addEventListener('keydown', e => {
      const k = e.code || e.key; if (!tail || e.shiftKey || hits.length || !(k === 'Tab' || k === 'ArrowRight' && input.selectionStart === input.value.length)) return;
      e.preventDefault(); if (e.isComposing) wantTail = true; else take();
    });
    input.addEventListener('compositionend', () => { if (wantTail) setTimeout(() => { wantTail = false; hint(); take(); }, 0); });
    for (const n of ['keyup', 'click', 'blur']) input.addEventListener(n, () => { if (n === 'blur') { ghost.hidden = true; tail = ''; } else hint(); });
    function put(name) {
      const t = typed() || { from: input.selectionStart ?? input.value.length, to: input.selectionStart ?? input.value.length }, v = input.value;
      const gap = t.from && !/\s$/.test(v.slice(0, t.from)) ? ' ' : '', say = gap + '@' + name + ' ';
      const rest = v.slice(t.to).replace(/^\s+/, '');
      if ((v.slice(0, t.from) + say + rest).length > MAX_TEXT) return; pickedAt = performance.now();
      input.value = v.slice(0, t.from) + say + rest;
      input.focus({ preventScroll: true }); const c = t.from + say.length; input.setSelectionRange(c, c);
      fit(); seek(); hint();
    }
    if (whoEl) {
      for (const n of [whoEl, atBtn]) n.addEventListener('mousedown', e => e.preventDefault());
      input.addEventListener('click', seek);
      // up and down go through the names, Enter, Tab or the right arrow puts the marked one in; a Korean letter still being put together is finished first
      input.addEventListener('keydown', e => {
        if (!hits.length || e.shiftKey) return; const k = e.code || e.key;
        if ((k === 'ArrowDown' || k === 'ArrowUp') && !whoEl.hidden) { e.preventDefault(); point(cur + (k === 'ArrowDown' ? 1 : -1)); return hint(); }
        if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); hits = []; whoEl.hidden = true; return hint(); }
        if (!((k === 'Enter' || k === 'NumpadEnter') && !whoEl.hidden || k === 'Tab' || (k === 'ArrowRight' && input.selectionStart === input.value.length))) return;
        e.preventDefault(); e.stopImmediatePropagation(); if (e.isComposing) wantPick = true; else put(hits[cur]);
      });
      input.addEventListener('compositionend', () => { if (wantPick) setTimeout(() => { wantPick = false; if (hits.length) put(hits[cur]); }, 0); });
      atBtn.addEventListener('click', () => {
        if (!o.people().length) { setNote('지금 부를 사람이 없어요'); return; }
        setNote(''); const only = o.people(); if (only.length === 1 && !typed()) return put(only[0]);
        if (!typed()) { const c = input.selectionStart ?? input.value.length, v = input.value, a = (c && !/\s$/.test(v.slice(0, c)) ? ' ' : '') + '@'; if (v.length + a.length > MAX_TEXT) return; input.value = v.slice(0, c) + a + v.slice(c); input.focus({ preventScroll: true }); input.setSelectionRange(c + a.length, c + a.length); fit(); }
        input.focus({ preventScroll: true }); seek(); hint();
      });
    }

    // ---------- answering, changing and taking back ----------
    function unfold(tall, was, rows) {
      const d = form.offsetHeight - tall; glide(was); if (d <= 0) return;
      form.animate([{ clipPath: `inset(${d}px 0 0 0 round 23px)` }, { clipPath: 'inset(0 0 0 0 round 23px)' }], { duration: 300, easing: EASE }); let k = 0;
      for (const n of rows) n.animate([{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], { duration: 300, delay: Math.min(k++, 4)*25, fill: 'backwards', easing: EASE });
    }
    function aim(t, text) {
      const was = moving() && !!t !== !!task ? spots() : null, tall = form.offsetHeight; task = t; bar.hidden = !t; form.classList.toggle('pen', !!t && t.kind === 'pen');
      if (t) { bar.querySelector('i').className = 'qchat-draw'; bar.querySelector('i').innerHTML = ICON[t.kind]; bar.querySelector('b').textContent = t.kind === 're' ? tr('답장') + ' · ' + tr(t.n) : tr('수정'); bar.querySelector('p').textContent = t.x; }
      if (text != null) input.value = text; fit(); seek(); hint(); if (was) unfold(tall, was, bar.children);
      if (t) { input.focus({ preventScroll: true }); input.setSelectionRange(input.value.length, input.value.length); }
    }
    const lineOf = id => model.list().find(m => m.id === id);
    const answer = m => aim({ kind: 're', id: m.id, n: m.n, x: m.x }, task && task.kind === 'pen' ? '' : null), rewrite = m => aim({ kind: 'pen', id: m.id, n: m.n, x: told(m) }, told(m));
    // sends the new state of a line of ours; text null: it is taken back
    function alter(id, text) {
      const reason = o.canSend ? o.canSend() : ''; if (reason) { setNote(reason); return false; }
      const d = model.change({ id, text, now: Date.now(), whom: o.whom }); if (!d.ok) { setNote('보낸 지 5분이 지나 바꿀 수 없어요'); return true; }
      if (!o.send(d.msg)) { setNote('보내지 못했어요 · 다시 시도해 주세요'); return false; }
      model.apply(d.msg); shown = model.version; setNote(''); render(false); return true;
    }
    // the buttons of one line float at its corner
    function offer(id) {
      const li = id && [...listEl.children].find(n => n.dataset.id === id), m = li && lineOf(id); picked = li && m ? id : ''; if (!picked) { acts.remove(); return; }
      if (acts.parentNode === li) return; const can = model.can(id, Date.now()), b = (k, word) => `<button type="button" data-do="${k}" aria-label="${esc(tr(word))}" title="${esc(tr(word))}">${ICON[k]}</button>`;
      acts.innerHTML = (m.mine ? '' : b('re', '답장')) + (can ? b('bin', '삭제') + (o.invite && o.invite(m.x) ? '' : b('pen', '수정')) : '') + (m.mine ? b('re', '답장') : ''); acts.style.minWidth = ''; li.append(acts);      // the answer stands next to the line
      [...acts.children].forEach((n, i, l) => n.style.setProperty('--d', (m.mine ? l.length - 1 - i : i)*.06 + 's'));
      const say = li.querySelector(':scope > span') || li.querySelector('.qchat-inv'); acts.style.top = say.offsetTop + (say.offsetHeight - 34)/2 + 'px'; acts.style.left = m.mine ? 'auto' : say.offsetLeft + say.offsetWidth + 6 + 'px'; acts.style.right = m.mine ? li.offsetWidth - say.offsetLeft + 6 + 'px' : 'auto';
    }
    acts.addEventListener('mousedown', e => e.preventDefault());
    acts.addEventListener('click', e => {
      const b = e.target.closest('button'), m = b && lineOf(picked); e.stopPropagation(); if (!m) return;
      if (b.dataset.do === 'bin' && !b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = tr('지울까요?'); acts.style.minWidth = acts.offsetWidth + 'px'; acts.replaceChildren(b); return; }      // the question stands where the finger or the mouse is
      acts.remove(); picked = ''; if (b.dataset.do === 're') answer(m); else if (b.dataset.do === 'pen') rewrite(m); else { if (task && task.id === m.id) aim(null, task.kind === 'pen' ? '' : null); alter(m.id, null); }
    });
    listEl.addEventListener('pointerover', e => { if (e.pointerType !== 'mouse') return; const li = e.target.closest('.qchat-msg'); offer(li ? li.dataset.id : ''); });
    listEl.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') offer(''); });
    // a finger draws the line aside: the sign of an answer is drawn on the ground it leaves, as far as it has gone; let go when it is whole, and the answer begins
    let touch = false, drag = null, slid = 0; const FAR = 58;
    const shift = (li, x) => { for (const n of li.children) if (n !== drag?.sign && n !== acts) n.style.transform = x ? `translateX(${x}px)` : ''; };
    listEl.addEventListener('pointerdown', e => { touch = e.pointerType !== 'mouse'; const li = e.target.closest('.qchat-msg'); drag = touch && e.isPrimary && li?.dataset.id ? { li, id: li.dataset.id, x: e.clientX, y: e.clientY } : null; });
    listEl.addEventListener('pointermove', e => {
      if (!drag || !e.isPrimary) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.sign) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { drag = null; return; } if (Math.abs(dx) < 9 || Math.abs(dx) < Math.abs(dy)*1.3) return;
        if (!drag.li.isConnected) { drag = null; return; } offer(''); const say = drag.li.querySelector(':scope > span') || drag.li.querySelector('.qchat-inv'), s = drag.sign = document.createElement('i'), left = dx > 0; drag.way = left ? 1 : -1; s.className = 'qchat-swipe'; s.innerHTML = ICON.re; s.style[left ? 'left' : 'right'] = (left ? say.offsetLeft : drag.li.offsetWidth - say.offsetLeft - say.offsetWidth) + 6 + 'px'; s.style.top = say.offsetTop + (say.offsetHeight - 40)/2 + 'px'; drag.li.prepend(s); try { listEl.setPointerCapture(e.pointerId); } catch { }
      }
      const go = Math.max(0, (dx*drag.way - 9)*.8), x = go < FAR ? go : FAR + (go - FAR)*.2, p = Math.min(1, go/FAR); shift(drag.li, x*drag.way);
      const [a, b] = drag.sign.querySelectorAll('path'); b.style.strokeDashoffset = 1.1*(1 - Math.min(1, p/.65)); a.style.strokeDashoffset = 1.1*(1 - Math.max(0, (p - .6)/.4));
      if (p === 1 !== !!drag.on) { drag.on = p === 1; drag.sign.classList.toggle('on', drag.on); if (drag.on) { if (navigator.vibrate) try { navigator.vibrate(8); } catch { } if (!reduce()) drag.sign.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.3)' }, { transform: 'scale(1)' }], { duration: 240, easing: 'ease-out' }); } }
    });
    const letGo = e => {
      const d = drag; if (!d || !d.sign) { drag = null; return; } slid = performance.now(); const from = d.li.lastElementChild.style.transform; shift(d.li, 0); drag = null;
      if (!reduce()) { for (const n of d.li.children) if (n !== d.sign) n.animate([{ transform: from }, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(.2,1.2,.4,1)' }); d.sign.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'forwards' }).finished.then(() => d.sign.remove(), () => { }); } else d.sign.remove();
      const m = d.on && e.type === 'pointerup' && lineOf(d.id); if (m) answer(m);
    };
    for (const n of ['pointerup', 'pointercancel']) listEl.addEventListener(n, letGo);
    listEl.addEventListener('click', e => {
      if (performance.now() - slid < 350) { e.preventDefault(); e.stopImmediatePropagation(); return; }      // the end of a drag is no tap
      const a = e.target.closest('a[data-replay]'); if (a && window.Online?.connected) { e.preventDefault(); window.open(a.href, '_blank', 'noopener'); }      // a running game stays where it is
    }, true);
    listEl.addEventListener('click', e => {
      const re = e.target.closest('.qchat-re'), b = e.target.closest('b'), li = e.target.closest('.qchat-msg');
      if (re) { show(re.dataset.to); return; }
      if (b && whoEl && li?.dataset.at) return put(li.dataset.at);
      if (touch && !e.target.closest('a')) offer(li && picked !== li.dataset.id ? li.dataset.id : '');
    });
    bar.querySelector('button').addEventListener('mousedown', e => e.preventDefault());
    bar.querySelector('button').addEventListener('click', () => aim(null, task && task.kind === 'pen' ? '' : null));
    input.addEventListener('keydown', e => {
      if (e.isComposing) return;
      if (e.key === 'Enter') { e.preventDefault(); if (!e.repeat) enter(); }
      else if (e.key === 'Escape' && task) { e.preventDefault(); e.stopPropagation(); aim(null, task.kind === 'pen' ? '' : null); }
      else if (e.key === 'ArrowUp' && !input.value && !task) { const m = model.list().filter(m => m.mine && !m.d).pop(); if (m && model.can(m.id, Date.now()) && !(o.invite && o.invite(m.x))) { e.preventDefault(); rewrite(m); } }
    });

    head.addEventListener('click', () => setOpen(!open));
    let composing = false, left = null;      // left: what was still being put together when the line went, some keyboards write it once more
    input.addEventListener('compositionstart', () => { composing = true; }); input.addEventListener('compositionend', () => { composing = false; });
    function send() {
      const text = input.value, x = sanitizeText(text), was = task; setNote(''); wantPick = wantTail = false;
      if (!x) return;
      if (was && was.kind === 'pen') { if (x === was.x || alter(was.id, x)) aim(null, ''); return; }
      left = composing ? { text, at: performance.now() } : null;
      mark = moving() ? spots() : null; input.value = ''; task = null; bar.hidden = true; form.classList.remove('pen'); fit(); seek(); hint();
      if (!say(x, was ? { i: was.id, n: was.n, x: cut(was.x, 60) } : undefined)) { mark = left = null; input.value = text; aim(was); hint(); return; }
      if (moving()) form.querySelector('.qchat-send svg').animate([{ transform: 'none' }, { transform: 'translateY(-26px)', opacity: 0, offset: .45 }, { transform: 'translateY(22px)', opacity: 0, offset: .46 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: 'ease-in-out' });
    }
    form.addEventListener('submit', e => { e.preventDefault(); send(); if (document.activeElement !== input) input.focus({ preventScroll: true }); });      // the keyboard stays up for the next line
    // Enter on a phone, and after a Korean letter, comes as a line break: it is taken before it gets into the field
    input.addEventListener('beforeinput', e => {
      if (e.inputType !== 'insertLineBreak' && e.inputType !== 'insertParagraph') return; e.preventDefault();
      if (!wantPick && !wantTail && performance.now() - pickedAt > 150) enter();
    });
    // Enter does one thing: with names on show it puts the marked one in, else it sends what stands there
    function enter() { if (!whoEl?.hidden && hits.length && typed()) put(hits[cur]); else send(); }
    input.addEventListener('input', e => {
      if (left) { const l = left; if (performance.now() - l.at > 400) left = null; else if (input.value && l.text.endsWith(input.value)) { input.value = ''; fit(); seek(); hint(); return; } }
      if (/\n/.test(input.value)) { const c = input.selectionStart; input.value = input.value.replace(/\s*\n\s*/g, ' '); input.setSelectionRange(Math.min(c, input.value.length), Math.min(c, input.value.length)); }      // pasted lines
      fit(); seek(); hint();
      // tell the other side we are typing: a tiny message that older clients ignore, at most one per 3 s
      if (!o.typing || !sanitizeText(input.value) || (o.canSend && o.canSend())) return;
      const now = Date.now();
      if (now - lastTyping >= TYPING_SEND_MS) { lastTyping = now; o.typing(); }
    });

    container.replaceChildren(el);
    setOpen(!!o.open);
    fit();
    return {
      el, model,
      refresh,
      setOpen,
      at: put, say, show,
      typing,
      clear() {
        model.clear(); shown = model.version; seen = model.count; unread = 0; aim(null);
        queue.length = 0; clearTimeout(flushTimer); flushTimer = 0; hideTyping();
        render(false); updateCount();
      },
    };
  }

  const api = { CAP, MAX_TEXT, MAX_NAME, GAP_MS, EDIT_MS, hash, keysOf, sanitizeText, sanitizeName, normalize, createModel, mount };
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  root.QChat = api;
})(typeof window !== 'undefined' ? window : globalThis);
