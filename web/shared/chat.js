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
// Panel (browser only): QChat.mount(container, { model, title, placeholder, open, getName, from, canSend, send,
//                                                quick, typing })
//   canSend() returns '' or the reason sending is not possible now.
//   send(msg) returns true when the line went out on the wire.
//   A line sent faster than the model's gap waits in the panel's queue (shown dimmed) and goes out when the gap has passed.
//   quick: true adds a row of short replies above the input (hidden while the input has text).
//   typing() is called (at most every 3 s) while this side types; ui.typing() shows the other side's "typing" line.
//   people() (names online) adds an @ button and, while @… is typed, the names to choose from; marks(text) says which parts
//   of a line call somebody: [from, to, me]; invite(text) an invitation to a room in it, drawn as a card. ui.at(name) starts a line to that person.
//   UI strings go through I18n.t (the page's dictionaries); Korean is the source text.
(function (root) {
  'use strict';
  const CAP = 50, MAX_TEXT = 200, MAX_NAME = 16, GAP_MS = 1000, FUTURE_MS = 60000;
  const QUEUE_MAX = 5, SAME_RUN_MS = 5 * 60000, TYPING_SEND_MS = 3000, TYPING_SHOW_MS = 4000;
  const QUICK = ['안녕하세요', '잘 부탁해요', '잘 뒀어요', 'GG', '잠시만요', '👍'];
  const CTRL = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g;
  const ID_RE = /^[A-Za-z0-9._:-]{1,64}$/;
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
.qchat-list{list-style:none;margin:0;padding:8px;min-height:96px;max-height:220px;overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:6px;border-radius:10px;background:var(--surface-2,#f1f4f9)}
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
.qchat-empty{color:var(--dim,#667085);font-size:12.5px;text-align:center;margin:auto}
.qchat-jump{position:absolute;left:50%;bottom:8px;transform:translateX(-50%);height:28px;padding:0 12px;border:0;border-radius:999px;background:var(--p1,#2563eb);color:#fff;font:inherit;font-size:12px;font-weight:800;white-space:nowrap;box-shadow:0 6px 16px -6px rgba(0,0,0,.45);cursor:pointer;animation:qchatRise .2s ease-out}
.qchat-jump[hidden]{display:none}
@keyframes qchatRise{from{opacity:0;transform:translate(-50%,6px)}}
.qchat-typing{display:flex;align-items:center;gap:3px;font-size:12px;color:var(--dim,#667085)}
.qchat-typing[hidden]{display:none}
.qchat-typing i{width:5px;height:5px;border-radius:50%;background:currentColor;opacity:.3;animation:qchatDot 1.2s ease-in-out infinite}
.qchat-typing i:nth-child(2){animation-delay:.15s}
.qchat-typing i:nth-child(3){animation-delay:.3s}
.qchat-typing span{margin-left:5px}
@keyframes qchatDot{0%,60%,100%{opacity:.3}30%{opacity:1}}
.qchat-quick{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;padding:0 1px}
.qchat-quick::-webkit-scrollbar{display:none}
.qchat-quick[hidden]{display:none}
.qchat-chip{flex:none;min-height:30px;padding:0 11px;border-radius:999px;border:1px solid var(--line,#d0d7e2);background:var(--surface,#fff);color:inherit;font:inherit;font-size:12.5px;font-weight:700;white-space:nowrap;cursor:pointer;transition:transform .12s}
.qchat-chip:active{transform:scale(.95)}
.qchat-at{flex:none;width:40px;min-height:40px;padding:0;border:0;border-radius:50%;background:none;color:var(--dim,#667085);font:inherit;font-size:20px;font-weight:700;line-height:1;cursor:pointer}
.qchat-at:active{transform:scale(.9)}
.qchat-msg strong{font-weight:800;color:var(--p1,#2563eb)}
.qchat-msg.mine strong{color:inherit}
.qchat-msg.me strong{padding:1px 5px;border-radius:6px;background:var(--p1,#2563eb);color:var(--bg,#fff)}
.qchat-msg .qchat-inv{display:grid;grid-template-columns:auto minmax(0,1fr);gap:12px;align-items:center;width:236px;max-width:100%;margin:0;padding:12px;border-radius:18px;background:var(--surface-2,#f1f4f9);color:var(--ink,#1b2330);font-weight:400;text-align:left;text-decoration:none;box-sizing:border-box}
.qchat-inv .game-ic{display:grid;place-items:center;width:46px;height:46px;border-radius:13px;overflow:hidden;color:#fff;font-size:20px;font-style:normal;font-weight:800;background:var(--dim,#667085)}
.qchat-inv .game-ic svg{display:block;width:100%;height:100%}
.qi-name{font-size:16px;font-weight:800;letter-spacing:-.02em;line-height:1.25}
.qi-say{margin-top:2px;font-size:12.5px;line-height:1.3;color:var(--dim,#667085);word-break:keep-all}
.qi-go{grid-column:1/-1;display:grid;place-items:center;min-height:40px;border-radius:12px;background:var(--p1,#2563eb);color:var(--bg,#fff);font-size:14.5px;font-weight:750;transition:transform .12s}
.qchat-inv:active .qi-go{transform:scale(.97)}
.qchat-msg[data-at] b{cursor:pointer}
.qchat-form{display:flex;gap:6px;margin:0}
.qchat-form input{flex:1;min-width:0;min-height:44px;padding:0 12px;border-radius:10px;border:1px solid var(--line,#d0d7e2);background:var(--surface-2,#f1f4f9);color:inherit;font:inherit;font-size:16px}
.qchat-send{flex:none;width:44px;min-height:44px;padding:0;display:grid;place-items:center;border-radius:12px;border:0;background:var(--p1,#2563eb);color:#fff;cursor:pointer}
.qchat-send:disabled{opacity:.45;cursor:default}
.qchat-send svg{width:18px;height:18px}
.qchat-note{min-height:0;font-size:12px;color:var(--p2,#c2410c);text-align:center}
.qchat-note:empty{display:none}
@media (prefers-reduced-motion:reduce){.qchat-jump,.qchat-typing i{animation:none}.qchat-msg.pending,.qchat-chip{transition:none}}`;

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
  let styled = false, seq = 0;
  function hhmm(t) {
    const d = new Date(t);
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  function mount(container, o) {
    if (typeof document === 'undefined' || !container) return null;
    if (!styled) { const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st); styled = true; }
    const model = o.model || createModel();
    const uid = 'qchat' + (++seq);
    const el = document.createElement('section');
    el.className = 'qchat'; el.dataset.open = '0';
    const chips = o.quick ? QUICK.map((q, i) => `<button type="button" class="qchat-chip" data-i="${i}">${esc(tr(q))}</button>`).join('') : '';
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
        <div class="qchat-typing" hidden><i></i><i></i><i></i><span></span></div>
        ${o.quick ? `<div class="qchat-quick" hidden>${chips}</div>` : ''}
        ${o.people ? '<div class="qchat-quick qchat-who" hidden></div>' : ''}
        <form class="qchat-form" autocomplete="off">
          ${o.people ? `<button type="button" class="qchat-at" aria-label="${esc(tr('사람 부르기'))}" title="${esc(tr('사람 부르기'))}">@</button>` : ''}
          <input type="text" maxlength="${MAX_TEXT}" enterkeyhint="send" spellcheck="false" aria-label="${esc(tr('메시지'))}">
          <button type="submit" class="qchat-send" aria-label="${esc(tr('보내기'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.4 20.4 21 12 3.4 3.6l-.1 6.6 12.5 1.8-12.5 1.9z" fill="currentColor"/></svg></button>
        </form>
        <div class="qchat-note" role="status"></div>
      </div>`;
    const head = el.querySelector('.qchat-head'), body = el.querySelector('.qchat-body');
    const listEl = el.querySelector('.qchat-list'), form = el.querySelector('.qchat-form');
    const input = form.querySelector('input'), note = el.querySelector('.qchat-note'), count = el.querySelector('.qchat-count');
    const jump = el.querySelector('.qchat-jump'), typingEl = el.querySelector('.qchat-typing'), quickEl = o.quick ? el.querySelector('.qchat-quick') : null;
    const whoEl = el.querySelector('.qchat-who'), atBtn = el.querySelector('.qchat-at');
    el.querySelector('.qchat-title').textContent = tr(o.title || '채팅');
    input.placeholder = tr(o.placeholder || '메시지 입력');
    jump.setAttribute('aria-label', tr('최신 메시지로 이동'));
    typingEl.querySelector('span').textContent = tr('상대가 입력 중…');
    let open = false, unread = 0, shown = model.version;
    let pinned = true;      // the list is scrolled to its newest line
    let newCount = 0;       // lines from the other side that arrived while scrolled up
    let lastId = '';        // newest line already drawn (to count what arrived since)
    const queue = [];       // typed lines waiting for the send gap: { id, text, name, from, t, fails }
    let flushTimer = 0, lastTyping = 0, typingTimer = 0;

    // keyboard: the panel stays in the page flow; when the field gets focus, bring the form into view
    // (the browser moves the view with the keyboard, so the input rises and falls with it)
    input.addEventListener('focus', () => setTimeout(() => form.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 250));
    // tapping send or a chip must not steal focus from the field, otherwise the keyboard closes on every send
    form.querySelector('.qchat-send').addEventListener('mousedown', e => e.preventDefault());
    if (quickEl) quickEl.addEventListener('mousedown', e => e.preventDefault());
    function updateCount() {
      count.hidden = !unread || open;
      count.textContent = unread > 9 ? '9+' : String(unread);
    }
    function setNote(text) { note.textContent = text ? tr(text) : ''; }
    // showing or hiding the chip row changes the list height: keep a list that was at its newest line there
    function syncChips() {
      if (!quickEl) return;
      const was = pinned;
      quickEl.hidden = !!sanitizeText(input.value);
      if (was && open) listEl.scrollTop = listEl.scrollHeight;
    }
    function updateJump() {
      jump.hidden = !(open && !pinned && model.list().length);
      jump.textContent = newCount ? tr(newCount + '개 새 메시지') + ' ↓' : '↓';
    }
    function hideTyping() { clearTimeout(typingTimer); typingTimer = 0; typingEl.hidden = true; }
    function render(force) {
      const real = model.list();
      const wasPinned = pinned, top = listEl.scrollTop;
      // lines from the other side that were not on screen before this draw
      const at = lastId ? real.findIndex(m => m.id === lastId) : -1;
      const arrived = at < 0 ? 0 : real.slice(at + 1).filter(m => !m.mine).length;
      const rows = real.concat(queue.map(q => ({ id: q.id, n: q.name, x: q.text, t: q.t, s: q.from, mine: true, pending: true })));
      const frag = document.createDocumentFragment();
      if (!rows.length) {
        const li = document.createElement('li'); li.className = 'qchat-empty'; li.textContent = tr('아직 메시지가 없어요');
        frag.appendChild(li);
      }
      // a run = consecutive lines of one sender (close in time): the name sits above its first line, the time under its last
      const same = (x, y) => !!x && !!y && (x.mine ? y.mine : !y.mine && x.s === y.s && x.n === y.n) && Math.abs(x.t - y.t) < SAME_RUN_MS;
      rows.forEach((m, i) => {
        const prev = rows[i - 1], next = rows[i + 1];
        const cont = same(prev, m), last = !same(m, next);
        const li = document.createElement('li');
        const sys = m.s === 'sys';   // local lines (turn notice): their stored text is Korean, shown in the page language
        li.className = 'qchat-msg' + (m.mine ? ' mine' : '') + (sys ? ' system' : '') + (cont ? ' cont' : '') + (m.pending ? ' pending' : '');
        if (o.marks && !m.mine && !sys && o.marks(m.x).some(k => k[2])) li.classList.add('me');
        if (o.people && !m.mine && !sys && m.n !== '익명') li.dataset.at = m.n;
        const text = document.createElement('span'); fill(text, sys ? tr(m.x) : m.x, sys ? null : o.marks);
        // an invitation: which game it is and one button; the address itself says nothing to anybody
        const inv = o.invite && !sys ? o.invite(m.x) : null; let card = null;
        if (inv) {
          const box = (cls, s) => { const d = document.createElement('div'); d.className = cls; d.textContent = s; return d; }, t = document.createElement('div');
          card = document.createElement(m.mine ? 'div' : 'a'); card.className = 'qchat-inv'; if (!m.mine) card.href = inv.href;
          t.append(box('qi-name', inv.name), box('qi-say', tr(m.mine ? '초대를 올렸어요' : '한 판 할 사람을 찾아요'))); card.append(inv.icon(), t); if (!m.mine) card.append(box('qi-go', tr('방 입장')));
          if (inv.words) { text.textContent = ''; names(text, inv.words, o.marks); }
        }
        const parts = [];
        if (!cont) { const name = document.createElement('b'); name.textContent = sys || m.n === '익명' ? tr(m.n) : m.n; parts.push(name); }
        if (!inv || inv.words) parts.push(text); if (card) parts.push(card);
        if (last) { const time = document.createElement('time'); time.textContent = m.pending ? tr('보내는 중') : hhmm(m.t); parts.push(time); }
        li.append(...parts);
        frag.appendChild(li);
      });
      listEl.replaceChildren(frag);
      if (real.length) lastId = real[real.length - 1].id;
      if (!open) { newCount = 0; updateJump(); return; }
      if (force || wasPinned) { listEl.scrollTop = listEl.scrollHeight; pinned = true; newCount = 0; }
      else { listEl.scrollTop = top; newCount += arrived; }
      updateJump();
    }
    listEl.addEventListener('scroll', () => {
      pinned = listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight < 24;
      if (pinned) newCount = 0;
      updateJump();
    }, { passive: true });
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
      if (!open) unread = Math.min(unread + Math.max(0, model.version - shown), 99);
      shown = model.version;
      hideTyping();
      const last = model.list().slice(-1)[0];
      render(!!(last && last.mine));   // a line of ours always brings the newest into view
      updateCount();
    }

    // one line from the queue goes out once the send gap since the last line has passed
    function flush() {
      clearTimeout(flushTimer); flushTimer = 0;
      if (!queue.length) return;
      const item = queue[0];
      const reason = o.canSend ? o.canSend() : '';
      if (reason) { setNote(reason); flushTimer = setTimeout(flush, 500); return; }   // waits for the connection
      const d = model.draft({ text: item.text, name: item.name, from: item.from, id: item.id, now: Date.now() });
      if (d.reason === 'empty') { queue.shift(); render(false); return; }
      if (!d.ok) { flushTimer = setTimeout(flush, Math.max(0, d.wait || GAP_MS)); return; }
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
      shown = model.version;
      setNote('');
      render(true);
      if (queue.length) flushTimer = setTimeout(flush, 0);
    }
    // a typed line or a quick reply: shown at once as pending, sent when the gap allows
    function say(text) {
      const x = sanitizeText(text);
      if (!x) return false;
      const reason = o.canSend ? o.canSend() : '';
      if (reason) { setNote(reason); return false; }
      if (queue.length >= QUEUE_MAX) { setNote('잠시만 기다려 주세요'); return false; }
      queue.push({
        id: newId(), text: x, name: o.getName ? o.getName() : '', from: o.from ? o.from() : '',
        t: Date.now(), fails: 0,
      });
      render(true);
      flush();
      return true;
    }
    function typing() {
      typingEl.hidden = false;
      clearTimeout(typingTimer);
      typingTimer = setTimeout(hideTyping, TYPING_SHOW_MS);
    }

    // @: the names of who is here stand above the field while one is being typed; a tap (Tab, Enter) puts it in
    const squash = s => String(s).replace(/\s+/g, '').toLowerCase();
    let hits = [];
    const typed = () => { const c = input.selectionStart ?? input.value.length, m = /(?:^|[^A-Za-z0-9])@([^@]{0,16})$/.exec(input.value.slice(0, c)); return m ? { from: c - m[1].length - 1, to: c, word: m[1] } : null; };
    function seek() {
      if (!whoEl) return;
      const t = typed(), k = t && squash(t.word);
      hits = t ? o.people().filter(n => squash(n).startsWith(k) && !(squash(n) === k && /\s$/.test(t.word))).slice(0, 30) : [];
      whoEl.hidden = !hits.length;
      whoEl.replaceChildren(...hits.map(n => { const b = document.createElement('button'); b.type = 'button'; b.className = 'qchat-chip'; b.textContent = '@' + n; b.onclick = () => put(n); return b; }));
      whoEl.scrollLeft = 0;
    }
    function put(name) {
      const t = typed() || { from: input.selectionStart ?? input.value.length, to: input.selectionStart ?? input.value.length }, v = input.value;
      const gap = t.from && !/\s$/.test(v.slice(0, t.from)) ? ' ' : '', say = gap + '@' + name + ' ';
      const rest = v.slice(t.to).replace(/^\s+/, '');
      if ((v.slice(0, t.from) + say + rest).length > MAX_TEXT) return;
      input.value = v.slice(0, t.from) + say + rest;
      input.focus({ preventScroll: true }); const c = t.from + say.length; input.setSelectionRange(c, c);
      syncChips(); seek();
    }
    if (whoEl) {
      for (const n of [whoEl, atBtn]) n.addEventListener('mousedown', e => e.preventDefault());
      input.addEventListener('click', seek);
      input.addEventListener('keydown', e => {
        if (whoEl.hidden || e.isComposing || !(e.key === 'Tab' || (e.key === 'Enter' && typed()?.word && squash(typed().word) !== squash(hits[0])))) return;
        e.preventDefault(); put(hits[0]);
      });
      atBtn.addEventListener('click', () => {
        if (!o.people().length) { setNote('지금 부를 사람이 없어요'); return; }
        setNote('');
        if (!typed()) { const c = input.selectionStart ?? input.value.length, v = input.value, a = (c && !/\s$/.test(v.slice(0, c)) ? ' ' : '') + '@'; if (v.length + a.length > MAX_TEXT) return; input.value = v.slice(0, c) + a + v.slice(c); input.focus({ preventScroll: true }); input.setSelectionRange(c + a.length, c + a.length); syncChips(); }
        input.focus({ preventScroll: true }); seek();
      });
      listEl.addEventListener('click', e => { const b = e.target.closest('b'), li = b && b.closest('[data-at]'); if (li) put(li.dataset.at); });
    }

    head.addEventListener('click', () => setOpen(!open));
    form.addEventListener('submit', e => {
      e.preventDefault();
      if (!sanitizeText(input.value)) { setNote(''); return; }
      if (say(input.value)) { input.value = ''; setNote(''); syncChips(); seek(); }
      input.focus({ preventScroll: true });   // keep the keyboard up for the next line
    });
    input.addEventListener('input', () => {
      syncChips(); seek();
      // tell the other side we are typing: a tiny message that older clients ignore, at most one per 3 s
      if (!o.typing || !sanitizeText(input.value) || (o.canSend && o.canSend())) return;
      const now = Date.now();
      if (now - lastTyping >= TYPING_SEND_MS) { lastTyping = now; o.typing(); }
    });
    if (quickEl) quickEl.addEventListener('click', e => {
      const b = e.target.closest('button[data-i]');
      if (b) say(QUICK[+b.dataset.i]);
    });

    container.replaceChildren(el);
    setOpen(!!o.open);
    syncChips();
    return {
      el, model,
      refresh,
      setOpen,
      at: put,
      typing,
      clear() {
        model.clear(); shown = model.version; unread = 0;
        queue.length = 0; clearTimeout(flushTimer); flushTimer = 0; hideTyping();
        render(false); updateCount();
      },
    };
  }

  const api = { CAP, MAX_TEXT, MAX_NAME, GAP_MS, QUICK, sanitizeText, sanitizeName, normalize, createModel, mount };
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  root.QChat = api;
})(typeof window !== 'undefined' ? window : globalThis);
