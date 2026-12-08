// Chat for the public lobby and for online game rooms.
//
// Model (DOM-free, used by tools/test-chat.mjs):
//   createModel()                    keeps the last 50 messages and the send/receive rate limits
//   model.draft({text,name,from,id,now})  check a line the user typed; builds a message, stores nothing
//   model.commit(msg)                store a message after it was really sent
//   model.receive(raw, now)          accept a message from the network (string or object), or null
//   model.list() / model.version / model.clear()
// Message: { id, n: name, x: text, t: sender time (ms), s: sender key, mine }
//
// Everything from the network is data. Text is plain text (< and > are removed,
// control characters become spaces, 200 characters at most) and is written with
// textContent. Chat never changes game state.
//
// Panel (browser only): QChat.mount(container, { model, title, placeholder, open, getName, from, canSend, send })
//   canSend() returns '' or the reason sending is not possible now.
//   send(msg) returns true when the line went out on the wire.
(function (root) {
  'use strict';
  const CAP = 50, MAX_TEXT = 200, MAX_NAME = 12, GAP_MS = 1000, FUTURE_MS = 60000;
  const CTRL = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g;
  const ID_RE = /^[A-Za-z0-9._:-]{1,64}$/;
  const cut = (s, n) => Array.from(s).slice(0, n).join('');
  const plain = v => String(v == null ? '' : v).replace(/<[^>]*>/g, '').replace(/[<>]/g, '').replace(CTRL, ' ').replace(/\s+/g, ' ').trim();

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
    if (!x) return null;
    const t = Number(d.t);
    return {
      id: d.id,
      n: sanitizeName(typeof d.n === 'string' ? d.n : ''),
      x,
      t: Number.isFinite(t) && t > 0 && t <= now + FUTURE_MS ? t : now,
      s: typeof d.s === 'string' ? cut(d.s, 40) : '',
      mine: false,
    };
  }

  function createModel(opts) {
    const cap = (opts && opts.cap) || CAP;
    const gap = opts && opts.gapMs != null ? opts.gapMs : GAP_MS;
    let list = [], ids = new Set(), version = 0, lastSent = -Infinity, tag = '';
    const lastFrom = new Map();   // sender key -> time of its last accepted message
    // persistence: { key, store: 'local' | 'session', ttl } keeps the lines across reloads (this browser only)
    const per = opts && opts.persist || null;
    const store = () => { try { return per.store === 'session' ? sessionStorage : localStorage; } catch { return null; } };
    function save() {
      if (!per) return; const st = store(); if (!st) return;
      try { st.setItem(per.key, JSON.stringify({ tag, list })); } catch { }
    }
    function load(wantTag) {
      list = []; ids = new Set(); const st = per && store(); if (!st) return;
      try {
        const d = JSON.parse(st.getItem(per.key) || 'null'); if (!d || !Array.isArray(d.list) || (d.tag || '') !== wantTag) return;
        const now = Date.now();
        for (const r of d.list) { const m = normalize(r, now); if (m && now - m.t < per.ttl && !ids.has(m.id)) { m.mine = !!r.mine; list.push(m); ids.add(m.id); } }
        list = list.slice(-cap);
      } catch { }
    }
    function add(m) {
      list.push(m); ids.add(m.id);
      while (list.length > cap) ids.delete(list.shift().id);
      version++; save();
      return m;
    }
    load('');
    return {
      get version() { return version; },
      list() { return list.slice(); },
      draft({ text, name, from, id, now }) {
        const x = sanitizeText(text);
        if (!x) return { ok: false, reason: 'empty' };
        if (now - lastSent < gap) return { ok: false, reason: 'rate', wait: gap - (now - lastSent) };
        return { ok: true, msg: { id, n: sanitizeName(name), x, t: now, s: from || '' } };
      },
      commit(msg) {
        if (ids.has(msg.id)) return null;
        lastSent = msg.t;
        return add(Object.assign({}, msg, { mine: true }));
      },
      receive(raw, now) {
        const m = normalize(raw, now == null ? Date.now() : now);
        if (!m || ids.has(m.id)) return null;
        // one line per sender per gap: a flooding peer cannot push out the history
        const last = lastFrom.get(m.s);
        if (last !== undefined && Math.abs(m.t - last) < gap) return null;
        if (lastFrom.size > 200) lastFrom.clear();
        lastFrom.set(m.s, m.t);
        return add(m);
      },
      clear() { list = []; ids = new Set(); lastFrom.clear(); version++; save(); },
      // a room chat belongs to one room: switching to another code starts empty, coming back to the same code keeps its lines
      bind(t) { t = String(t || ''); if (t === tag) return; tag = t; load(t); version++; },
      // history lines from the broker (older than what we saw live): no rate limit, kept in time order
      restore(raw, now) {
        now = now == null ? Date.now() : now;
        const m = normalize(raw, now);
        if (!m || ids.has(m.id) || (per && now - m.t > per.ttl)) return null;
        list.push(m); ids.add(m.id); list.sort((a, b) => a.t - b.t);
        while (list.length > cap) ids.delete(list.shift().id);
        version++; save(); return m;
      },
    };
  }

  const CSS = `
.qchat{display:flex;flex-direction:column;width:100%;min-width:0;box-sizing:border-box;border:1px solid var(--line,#d0d7e2);border-radius:12px;background:var(--surface,#fff);color:var(--ink,#1b2330);font-size:14px}
.qchat *{box-sizing:border-box}
.qchat-head{display:flex;align-items:center;gap:8px;width:100%;min-height:44px;padding:0 12px;border:0;background:transparent;color:inherit;font:inherit;font-weight:700;text-align:left;cursor:pointer}
.qchat-title{flex:1;min-width:0}
.qchat-count{min-width:20px;height:20px;padding:0 6px;border-radius:10px;background:var(--p1,#2563eb);color:#fff;font-size:11px;line-height:20px;text-align:center}
.qchat-count[hidden]{display:none}
.qchat-chev{width:18px;height:18px;flex:none;transition:transform .2s}
.qchat[data-open="1"] .qchat-chev{transform:rotate(180deg)}
.qchat-body{display:flex;flex-direction:column;gap:8px;padding:0 10px 10px}
.qchat-body[hidden]{display:none}
.qchat-list{list-style:none;margin:0;padding:8px;min-height:96px;max-height:220px;overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:6px;border-radius:10px;background:var(--surface-2,#f1f4f9)}
.qchat-msg{margin:0;font-size:13px;line-height:1.4;overflow-wrap:anywhere;word-break:break-word}
.qchat-msg b{font-weight:800;margin-right:5px}
.qchat-msg.cont{margin-top:-4px}
.qchat-msg a{display:inline-block;margin-top:2px;padding:3px 10px;border-radius:999px;background:var(--p1,#2563eb);color:#fff;font-weight:800;font-size:12.5px;text-decoration:none}
.qchat-msg.mine b{color:var(--p1,#2563eb)}
.qchat-msg time{margin-left:6px;color:var(--dim,#667085);font-size:11px;font-variant-numeric:tabular-nums;white-space:nowrap}
.qchat-empty{color:var(--dim,#667085);font-size:12.5px;text-align:center;margin:auto}
.qchat-form{display:flex;gap:6px;margin:0}
.qchat-form input{flex:1;min-width:0;min-height:44px;padding:0 12px;border-radius:10px;border:1px solid var(--line,#d0d7e2);background:var(--surface-2,#f1f4f9);color:inherit;font:inherit;font-size:16px}
.qchat-send{min-width:68px;min-height:44px;padding:0 12px;border-radius:10px;border:1px solid var(--line,#d0d7e2);background:var(--surface,#fff);color:var(--p1,#2563eb);font:inherit;font-weight:700;cursor:pointer}
.qchat-note{min-height:0;font-size:12px;color:var(--p2,#c2410c);text-align:center}
.qchat-note:empty{display:none}
/* typing: the panel fills the visible area above the on-screen keyboard, input at the bottom */
.qchat.kb{position:fixed;left:0;right:0;bottom:0;top:auto;width:100%;max-height:60dvh;z-index:1000;border-radius:12px 12px 0 0;box-shadow:0 -6px 24px rgba(0,0,0,.18)}
.qchat.kb .qchat-list{max-height:none}`;

  // same-site links in a line become tappable (room invites); anything else stays plain text
  function fill(el, x) {
    if (typeof location === 'undefined') { el.textContent = x; return; }
    for (const part of x.split(/(https?:\/\/[^\s]+)/)) {
      let u = null;
      if (/^https?:\/\//.test(part)) { try { u = new URL(part); } catch { u = null; } }
      if (u && u.origin === location.origin) {
        const a = document.createElement('a');
        const room = u.searchParams.get('room');
        a.href = u.href; a.textContent = room ? '▶ 방 입장 · ' + room.toUpperCase() : u.pathname;
        el.appendChild(a);
      } else if (part) el.appendChild(document.createTextNode(part));
    }
  }
  let styled = false, seq = 0;
  function hhmm(t) {
    const d = new Date(t);
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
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
        <ol class="qchat-list" role="log" aria-live="polite"></ol>
        <form class="qchat-form" autocomplete="off">
          <input type="text" maxlength="${MAX_TEXT}" enterkeyhint="send" spellcheck="false" aria-label="메시지">
          <button type="submit" class="qchat-send">보내기</button>
        </form>
        <div class="qchat-note" role="status"></div>
      </div>`;
    const head = el.querySelector('.qchat-head'), body = el.querySelector('.qchat-body');
    const listEl = el.querySelector('.qchat-list'), form = el.querySelector('.qchat-form');
    const input = form.querySelector('input'), note = el.querySelector('.qchat-note'), count = el.querySelector('.qchat-count');
    el.querySelector('.qchat-title').textContent = o.title || '채팅';
    input.placeholder = o.placeholder || '메시지 입력';
    let open = false, unread = 0, shown = model.version;

    // keyboard: the visual viewport shrinks when the on-screen keyboard opens, so the panel follows it
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    // the keyboard counts as shown once the visible height drops; when it closes again the panel goes back to its popup size
    let kbUp = false;
    const leave = () => { kbUp = false; el.classList.remove('kb'); el.style.bottom = ''; };
    const fit = () => {
      if (!el.classList.contains('kb')) return;
      const h = vv ? vv.height : innerHeight;
      if (vv && h < innerHeight * 0.8) kbUp = true;
      if (kbUp && vv && h >= innerHeight * 0.95) { leave(); input.blur(); return; }
      // lift the panel above the keyboard; it keeps its own size instead of covering the screen
      el.style.bottom = (vv ? Math.max(0, innerHeight - vv.height - vv.offsetTop) : 0) + 'px';
      listEl.scrollTop = listEl.scrollHeight;
    };
    input.addEventListener('focus', () => { kbUp = false; el.classList.add('kb'); fit(); });
    input.addEventListener('blur', () => setTimeout(() => {
      if (!el.contains(document.activeElement)) leave();
    }, 150));
    if (vv) { vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); }
    function updateCount() {
      count.hidden = !unread || open;
      count.textContent = unread > 9 ? '9+' : String(unread);
    }
    function render(scrollDown) {
      const items = model.list();
      const frag = document.createDocumentFragment();
      if (!items.length) {
        const li = document.createElement('li'); li.className = 'qchat-empty'; li.textContent = '아직 메시지가 없어요';
        frag.appendChild(li);
      }
      // a run = the same sender within the same minute: name above its first line, time under its last line, lines tucked together
      const same = (x, y) => !!x && !!y && (x.mine ? y.mine : !y.mine && x.s === y.s && x.n === y.n) && hhmm(x.t) === hhmm(y.t);
      items.forEach((m, i) => {
        const prev = items[i - 1], next = items[i + 1];
        const cont = same(prev, m), last = !same(m, next);
        const li = document.createElement('li');
        li.className = 'qchat-msg' + (m.mine ? ' mine' : '') + (cont ? ' cont' : '');
        const text = document.createElement('span'); fill(text, m.x);
        const parts = [];
        if (!cont) { const name = document.createElement('b'); name.textContent = m.n; parts.push(name); }
        parts.push(text);
        if (last) { const time = document.createElement('time'); time.textContent = hhmm(m.t); parts.push(time); }
        li.append(...parts);
        frag.appendChild(li);
      });
      listEl.replaceChildren(frag);
      if (scrollDown) listEl.scrollTop = listEl.scrollHeight;
    }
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
      if (!open) unread = Math.min(unread + Math.max(0, model.version - shown), 99);
      shown = model.version;
      render(open);
      updateCount();
    }
    head.addEventListener('click', () => setOpen(!open));
    form.addEventListener('submit', e => {
      e.preventDefault();
      if (!sanitizeText(input.value)) { note.textContent = ''; return; }
      const reason = o.canSend ? o.canSend() : '';
      if (reason) { note.textContent = reason; return; }
      const d = model.draft({
        text: input.value, name: o.getName ? o.getName() : '', from: o.from ? o.from() : '',
        id: Math.random().toString(36).slice(2, 10) + Date.now().toString(36), now: Date.now(),
      });
      if (!d.ok) { note.textContent = '1초에 한 번만 보낼 수 있어요'; return; }
      if (!o.send(d.msg)) { note.textContent = '보내지 못했어요 · 다시 시도해 주세요'; return; }
      model.commit(d.msg);
      shown = model.version;
      input.value = ''; note.textContent = '';
      render(true);
    });

    container.replaceChildren(el);
    setOpen(!!o.open);
    return {
      el, model,
      refresh,
      setOpen,
      clear() { model.clear(); shown = model.version; unread = 0; render(false); updateCount(); },
    };
  }

  const api = { CAP, MAX_TEXT, MAX_NAME, GAP_MS, sanitizeText, sanitizeName, normalize, createModel, mount };
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  root.QChat = api;
})(typeof window !== 'undefined' ? window : globalThis);
