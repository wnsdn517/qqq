// Online pop-up shared by the home page and every game page: a small pill (live count / opponent state) that opens a
// bottom sheet with chat, public rooms, who is online, and - inside a game room - the opponent.
//   OlPop.mount()                  once per page (home and games)
//   OlPop.setRoom(info | null)     online.js: {code, connected, status} while a game room is joined
//   OlPop.roomChat(opts)           online.js: mounts the room chat (QChat opts: model, send, canSend, getName) into the sheet; returns its ui
//   OlPop.incoming(msg)            online.js: a room chat line arrived (pops up a toast when the sheet is closed)
// Lobby data comes from lobby.js (Lobby.snapshot / onChange / chatMount / onChat), the chat widget from chat.js.
(function () {
  'use strict';
  if (window.OlPop) return;
  const SELF = (document.currentScript && document.currentScript.src) || location.href;
  const url = f => new URL(f, SELF).href;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const load = src => new Promise(ok => { const s = document.createElement('script'); s.src = url(src); s.onload = () => ok(true); s.onerror = () => ok(false); document.head.appendChild(s); });
  // translated UI text (Korean when no dictionary is loaded); static markup is translated by i18n.js itself
  const T = s => (window.I18n && I18n.t ? I18n.t(s) : s);
  const NAME_MAX = 16;   // nicknames: same limit as chat.js MAX_NAME and lobby.js

  const CSS = `
.op-pill{position:fixed;right:max(14px,env(safe-area-inset-right));bottom:max(14px,env(safe-area-inset-bottom));z-index:60;display:inline-flex;align-items:center;gap:7px;height:34px;padding:0 11px;border-radius:999px;border:1px solid var(--line);background:var(--surface);color:inherit;font:inherit;font-weight:800;font-size:13px;cursor:pointer;box-shadow:0 12px 28px -12px rgb(0 0 0 / .6);transition:transform .2s cubic-bezier(.2,.8,.2,1),border-color .2s}
@media (hover:hover){.op-pill:hover{transform:translateY(-3px);border-color:var(--p1)}}
.op-pill:active{transform:scale(.96)}
.op-pill:focus-visible,.op-tabs button:focus-visible,.op-x:focus-visible{outline:2px solid var(--p1);outline-offset:2px}
.op-pill[aria-expanded="true"]{display:none}
.op-dot{width:8px;height:8px;border-radius:50%;background:var(--dim);flex:none}
.op-label{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}   /* icon-sized pill: the dot and the live count carry the state, the word stays for screen readers */
.op-dot.on{background:#22c55e;box-shadow:0 0 0 3px color-mix(in srgb,#22c55e 22%,transparent)}
.op-dot.wait{background:#f5a524;animation:opBlink 1.1s ease-in-out infinite alternate}
@keyframes opBlink{from{opacity:.35}to{opacity:1}}
.op-badge{min-width:18px;height:18px;padding:0 5px;border-radius:999px;background:#ef4444;color:#fff;font-size:10.5px;font-weight:800;display:grid;place-items:center}
.op-badge[hidden]{display:none}
.op-toast{position:fixed;left:max(12px,env(safe-area-inset-left));top:max(10px,env(safe-area-inset-top));z-index:61;max-width:min(300px,calc(100vw - 150px));padding:10px 34px 10px 14px;border-radius:18px 18px 18px 4px;border:1px solid var(--line);background:var(--surface);color:inherit;box-shadow:0 18px 40px -14px rgb(0 0 0 / .7);font-size:13.5px;line-height:1.35;cursor:pointer;animation:opToast .28s cubic-bezier(.2,.8,.2,1)}
/* where the toast sits is measured in toast(): the first spot that covers no control wins (top-left by default) */
.op-toast[data-pos=bl]{left:max(12px,env(safe-area-inset-left));top:auto;bottom:max(14px,env(safe-area-inset-bottom));max-width:min(300px,calc(100vw - 28px))}
.op-toast[data-pos=br]{left:auto;right:max(14px,env(safe-area-inset-right));top:auto;bottom:calc(max(14px,env(safe-area-inset-bottom)) + 48px);max-width:min(300px,calc(100vw - 28px))}
.op-toast[data-pos=tr]{left:auto;right:max(12px,env(safe-area-inset-right));max-width:min(300px,calc(100vw - 150px))}
.op-toast-x{position:absolute;top:6px;right:6px;width:26px;height:26px;padding:0;border:0;border-radius:50%;background:none;color:var(--dim);display:grid;place-items:center;cursor:pointer}
.op-toast-x svg{width:14px;height:14px}
.op-toast b{display:block;font-size:11.5px;color:var(--dim);margin-bottom:2px}
.op-toast span{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.op-toast[hidden]{display:none}
@keyframes opToast{from{opacity:0;transform:translateY(-10px) scale(.96)}}
.op-sheet{position:fixed;right:max(14px,env(safe-area-inset-right));bottom:max(14px,env(safe-area-inset-bottom));z-index:70;width:min(360px,calc(100vw - 24px));height:min(520px,70svh);display:flex;flex-direction:column;border-radius:24px;border:1px solid var(--line);background:var(--bg);color:var(--ink,inherit);box-shadow:0 30px 70px -20px rgb(0 0 0 / .65);overflow:hidden;animation:opSheet .28s cubic-bezier(.2,.8,.2,1)}
.op-sheet[hidden]{display:none}
@keyframes opSheet{from{opacity:0;transform:translateY(40px) scale(.96)}}
.op-head{display:flex;align-items:center;gap:10px;padding:14px 12px 8px 18px}
.op-head b{font-size:17px;letter-spacing:-.02em}
.op-live{display:inline-flex;align-items:center;gap:7px;margin-right:auto;padding:4px 10px;border-radius:999px;background:color-mix(in srgb,#22c55e 14%,transparent);color:#4ade80;font-size:12px;font-weight:800}
.op-live.off{background:rgb(127 127 127 / .16);color:var(--dim)}
.op-live.wait{background:color-mix(in srgb,#f5a524 16%,transparent);color:#f5a524}
.op-x{width:38px;height:38px;border-radius:12px;border:1px solid var(--line);background:var(--surface);color:inherit;display:grid;place-items:center;cursor:pointer;padding:0}
.op-tabs{display:flex;gap:4px;margin:0 14px 10px;padding:4px;border-radius:14px;background:var(--surface)}
.op-tabs button{flex:1;height:36px;border:0;border-radius:10px;background:none;color:var(--dim);font:inherit;font-size:13.5px;font-weight:800;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:5px}
.op-tabs button[aria-selected="true"]{background:var(--surface-2);color:inherit}
.op-scope{display:flex;align-items:center;gap:7px;margin:0 14px 8px;padding:7px 11px;border-radius:12px;font-size:12.5px;font-weight:700;line-height:1.3;border:1px solid transparent}
.op-scope[hidden]{display:none}
.op-scope svg{width:15px;height:15px;flex:none}
.op-scope[data-k="room"]{background:color-mix(in srgb,var(--p1) 14%,transparent);border-color:color-mix(in srgb,var(--p1) 40%,transparent);color:var(--p1)}
.op-scope[data-k="chat"]{background:color-mix(in srgb,#d97706 14%,transparent);border-color:color-mix(in srgb,#d97706 40%,transparent);color:light-dark(#b45309,#fbbf24)}
/* while a game room is open there are two chats: the lobby one wears an amber accent so the two never look alike */
.op-sheet[data-dual="1"][data-scope="chat"] .op-chat .qchat-msg.mine span,.op-sheet[data-dual="1"][data-scope="chat"] .op-chat .qchat-send{background:#d97706}
.op-sheet[data-dual="1"][data-scope="chat"] .op-chat .qchat-form input:focus{border-color:#d97706}
.op-turn{display:flex;align-items:center;gap:8px;margin:0 14px 8px;padding:6px 11px;border-radius:999px;background:var(--surface);border:1px solid var(--line);font-size:12.5px;font-weight:800}
.op-turn[hidden]{display:none}
.op-turn i{width:8px;height:8px;border-radius:50%;background:#22c55e;box-shadow:0 0 0 3px color-mix(in srgb,#22c55e 25%,transparent)}
.op-tabs em{font-style:normal;font-size:11px;padding:1px 6px;border-radius:999px;background:rgb(127 127 127 / .2)}
.op-tabs em:empty{display:none}
.op-tabs i{width:7px;height:7px;border-radius:50%;background:#ef4444}
.op-body{flex:1;min-height:0;display:flex;flex-direction:column;padding:0 14px 14px}
.op-pane{flex:1;min-height:0;display:none;flex-direction:column;gap:10px;overflow-y:auto}
.op-pane.on{display:flex}
.op-chat{flex:1;min-height:0;display:flex;flex-direction:column}
.op-chat .qchat{flex:1;display:flex;flex-direction:column;min-height:0;border:0;border-radius:0;background:none}
.op-chat .qchat-head{display:none}
.op-chat .qchat-body{flex:1;display:flex;flex-direction:column;min-height:0;padding:0;gap:10px}
.op-chat .qchat-body[hidden]{display:none}
.op-chat .qchat-list{flex:1;max-height:none;min-height:0;padding:4px 2px;background:none;gap:10px;border-radius:0}
.op-chat .qchat-msg{display:flex;flex-direction:column;align-items:flex-start;max-width:84%;font-size:14px}
.op-chat .qchat-msg b{font-size:11.5px;margin:0 0 3px 6px;color:var(--dim);font-weight:700}
.op-chat .qchat-msg span{padding:8px 13px;border-radius:16px 16px 16px 5px;background:var(--surface-2);line-height:1.4}
.op-chat .qchat-msg time{margin:3px 6px 0;font-size:10.5px;opacity:.8}
.op-chat .qchat-msg.cont{margin-top:-8px}
.op-chat .qchat-msg.cont span{border-radius:5px 16px 16px 5px}
.op-chat .qchat-msg.mine.cont span{border-radius:16px 5px 5px 16px}
.op-chat .qchat-msg:has(+ .qchat-msg.cont) time{display:none}
.op-chat .qchat-msg.mine{align-self:flex-end;align-items:flex-end}
.op-chat .qchat-msg.mine b{display:none}
.op-chat .qchat-msg.mine span{background:var(--p1);color:#fff;border-radius:16px 16px 5px 16px}
.op-chat .qchat-form{gap:8px}
.op-chat .qchat-form input{min-height:46px;border-radius:999px;padding:0 18px;background:var(--surface);border:1px solid var(--line)}
.op-chat .qchat-form input:focus{outline:0;border-color:var(--p1)}
.op-chat .qchat-send{width:40px;min-width:40px;height:40px;min-height:40px;padding:0;border-radius:12px;border:0;background:var(--p1);color:#fff}
.op-chat .qchat-send svg{width:16px;height:16px}
.op-chat .qchat-view{flex:1;min-height:0;display:flex;flex-direction:column;position:relative}
.op-chat .qchat-msg.pending span{opacity:.75}
.op-chat .qchat-typing{padding:0 6px;font-size:12px}
.op-chat .qchat-quick{padding:0 2px}
.op-chat .qchat-chip{background:var(--surface);border-color:var(--line);font-size:13px;min-height:32px}
.op-opp{display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:16px;background:var(--surface);flex:none}
.op-av{width:40px;height:40px;border-radius:50%;display:grid;place-items:center;color:#fff;font-weight:800;font-size:16px;flex:none;background:var(--dim)}
.op-opp b{display:block;font-size:15px}
.op-opp small{color:var(--dim);font-size:12.5px;font-weight:600}
.op-opp .op-code{margin-left:auto;font-weight:800;letter-spacing:.2em;font-size:15px;color:var(--dim)}
.op-room{display:flex;align-items:center;gap:12px;padding:10px 12px;border-radius:16px;background:var(--surface);color:inherit;text-decoration:none}
.op-room .g{width:36px;height:36px;border-radius:11px;display:grid;place-items:center;color:#fff;font-weight:800;flex:none;background:var(--gc,var(--p1))}
.op-room b{display:block;font-size:14px}.op-room small{color:var(--dim);font-size:12px}
.op-room .c{margin-left:auto;font-weight:800;letter-spacing:.2em;color:var(--dim)}
.op-inv{display:flex;gap:8px;flex:none}
.op-inv button{flex:1;height:42px;border-radius:12px;border:1px solid var(--line);background:var(--surface);color:inherit;font:inherit;font-weight:800;font-size:13.5px;cursor:pointer}
.op-inv button:first-child{background:var(--p1);border-color:transparent;color:#fff}
.op-chat .qchat-msg a{color:inherit}
.op-empty{margin:auto;color:var(--dim);font-size:13px;text-align:center;padding:30px 0}
.op-who{display:flex;align-items:center;gap:10px;padding:8px 12px;border-radius:14px;background:var(--surface)}
.op-who .op-av{width:30px;height:30px;font-size:13px}
.op-who span{font-weight:700;font-size:14px;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.op-who em{font-style:normal;font-size:11px;font-weight:800;color:var(--p1)}
.op-who small{color:var(--dim);font-size:11.5px}
.op-pencil{flex:none;width:30px;height:30px;border-radius:50%;border:0;background:transparent;color:var(--dim);display:grid;place-items:center;cursor:pointer}
.op-pencil:hover{background:var(--surface-2);color:inherit}
.op-edit{flex:1;min-width:0;height:32px;border-radius:10px;border:1.5px solid var(--p1);background:var(--surface);color:inherit;font:inherit;font-size:14px;font-weight:700;padding:0 10px}
.op-nick input{flex:1;min-width:0;height:42px;border-radius:12px;border:1px solid var(--line);background:var(--surface);color:inherit;font:inherit;font-size:15px;padding:0 14px}
.op-nick button{height:42px;padding:0 16px;border-radius:12px;border:0;background:var(--p1);color:#fff;font:inherit;font-weight:800;cursor:pointer}
.op-nick-msg{min-height:0;color:var(--p2,#ef4444);font-size:12px;flex:none}
.op-nick-msg:empty{display:none}
@media (max-width:640px){.op-sheet{left:0;right:0;bottom:0;width:100%;height:82svh;border-radius:24px 24px 0 0}}
@media (prefers-reduced-motion:reduce){.op-sheet,.op-toast{animation:none}}`;

  let editing = false;
  let built = false, el = {}, lobby = null, mounted = false;
  const S = { open: false, tab: 'chat', room: null, turnMine: false, unread: { chat: 0, room: 0 }, lobbyUi: null, roomUi: null, toastTimer: 0, snap: null };
  const XICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  const hue = s => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.codePointAt(0)) >>> 0; return `hsl(${h % 360} 58% 52%)`; };
  const first = s => Array.from(String(s || '?').trim())[0] || '?';
  // auto-made names are shown in the chosen language (see I18n.nick); the stored name stays the key
  const nickOf = n => (window.I18n && I18n.nick ? I18n.nick(n) : n);

  function build() {
    if (built) return; built = true;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    const wrap = document.createElement('div');
    wrap.innerHTML = `
      <button type="button" class="op-pill" aria-expanded="false" aria-controls="opSheet"><i class="op-dot"></i><b class="op-label">온라인</b><span class="op-badge" hidden></span></button>
      <div class="op-toast" role="status" hidden></div>
      <aside class="op-sheet" id="opSheet" hidden aria-label="온라인">
        <div class="op-head"><b>온라인</b><span class="op-live off"><i class="op-dot"></i><span class="op-count">연결 중</span></span><button type="button" class="op-x" aria-label="닫기">${XICON}</button></div>
        <div class="op-tabs" role="tablist"></div>
        <div class="op-scope" hidden></div>
        <div class="op-turn" role="status" hidden><i></i><span>내 차례예요</span></div>
        <div class="op-body">
          <div class="op-pane" data-pane="chat"><div class="op-chat" data-host="lobby"></div></div>
          <div class="op-pane" data-pane="room"><div class="op-opp"></div><div class="op-inv" hidden><button type="button" data-a="copy">링크 복사</button><button type="button" data-a="chat">채팅에 공유</button></div><div class="op-chat" data-host="room"></div></div>
          <div class="op-pane" data-pane="rooms"></div>
          <div class="op-pane" data-pane="people"><div class="op-nick-msg"></div><div class="op-list"></div></div>
        </div>
      </aside>`;
    for (const n of [...wrap.children]) document.body.appendChild(n);
    el.pill = document.querySelector('.op-pill'); el.toast = document.querySelector('.op-toast'); el.sheet = document.getElementById('opSheet');
    el.tabs = el.sheet.querySelector('.op-tabs'); el.count = el.sheet.querySelector('.op-count'); el.live = el.sheet.querySelector('.op-live');
    el.badge = el.pill.querySelector('.op-badge'); el.label = el.pill.querySelector('.op-label'); el.dot = el.pill.querySelector('.op-dot');
    el.panes = Object.fromEntries([...el.sheet.querySelectorAll('.op-pane')].map(p => [p.dataset.pane, p]));
    el.scope = el.sheet.querySelector('.op-scope'); el.turn = el.sheet.querySelector('.op-turn'); el.opp = el.sheet.querySelector('.op-opp'); el.inv = el.sheet.querySelector('.op-inv');
    el.inv.onclick = e => { const b = e.target.closest('button[data-a]'); if (!b || !S.room) return; if (b.dataset.a === 'copy') S.room.copy && S.room.copy(); else S.room.shareChat && S.room.shareChat(); }; el.list = el.sheet.querySelector('.op-list'); el.nick = el.sheet.querySelector('.op-nick input'); el.nickMsg = el.sheet.querySelector('.op-nick-msg');
    el.pill.onclick = () => open(true);
    el.sheet.querySelector('.op-x').onclick = () => open(false);
    el.toast.onclick = e => {
      if (e.target.closest('.op-toast-x')) { hideToast(); return; }   // the × only closes it
      const t = el.toast.dataset.tab || 'chat'; hideToast(); setTab(t); open(true);
    };
    el.tabs.onclick = e => { const b = e.target.closest('button[data-t]'); if (b) setTab(b.dataset.t); };
    addEventListener('keydown', e => { if (e.key === 'Escape' && S.open) open(false); });
    // my own row carries a pencil: tap it to edit the name in place
    el.list.addEventListener('click', e => {
      const pb = e.target.closest('.op-pencil'); if (!pb || editing) return;
      const row = pb.closest('.op-who'), span = row.querySelector('span');
      editing = true;
      const inp = document.createElement('input');
      inp.className = 'op-edit'; inp.maxLength = NAME_MAX; inp.value = (lobby && lobby.nickname) || ''; inp.spellcheck = false; inp.autocomplete = 'off'; inp.setAttribute('aria-label', T('닉네임'));
      span.replaceWith(inp); pb.hidden = true; inp.focus(); inp.select();
      const done = ok => {
        if (!editing) return;
        const v = inp.value.trim();
        const err = ok && v && lobby && lobby.rename ? lobby.rename(v) : '';
        el.nickMsg.textContent = err || '';
        if (err) { inp.focus(); return; }
        editing = false; paint();
      };
      inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); done(true); } else if (ev.key === 'Escape') { el.nickMsg.textContent = ''; editing = false; paint(); } });
      inp.addEventListener('blur', () => setTimeout(() => { if (editing) done(true); }, 120));
    });
  }

  const tabList = () => S.room
    ? [['room', T('상대 채팅')], ['chat', T('전체 채팅')], ['people', T('접속자')]]
    : [['chat', T('전체 채팅')], ['rooms', T('공개 방')], ['people', T('접속자')]];
  const LOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
  const GLOBE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18"/></svg>';
  // which chat is on screen: only inside a game room are there two, so only then does the bar say who can read it
  function drawScope() {
    const dual = !!S.room;
    el.sheet.dataset.dual = dual ? '1' : '0'; el.sheet.dataset.scope = S.tab;
    if (!dual || (S.tab !== 'room' && S.tab !== 'chat')) { el.scope.hidden = true; return; }
    el.scope.hidden = false; el.scope.dataset.k = S.tab;
    el.scope.innerHTML = (S.tab === 'room' ? LOCK : GLOBE) + '<span>' + esc(S.tab === 'room' ? T('상대와 나만 보는 대화') : T('접속한 모두에게 보이는 채팅')) + '</span>';
  }
  function drawTurn() { el.turn.hidden = !(S.turnMine && S.room); }
  function drawTabs() {
    const list = tabList();
    if (!list.some(t => t[0] === S.tab)) S.tab = list[0][0];
    const snap = S.snap || {};
    el.tabs.innerHTML = list.map(([k, t]) => {
      const n = k === 'rooms' ? (snap.rooms || []).length : k === 'people' ? (snap.count || '') : '';
      const dot = (k === 'chat' && S.unread.chat && !(S.open && S.tab === k)) || (k === 'room' && S.unread.room && !(S.open && S.tab === k));
      return `<button type="button" role="tab" data-t="${k}" aria-selected="${k === S.tab}">${t}${n ? `<em>${n}</em>` : ''}${dot ? '<i></i>' : ''}</button>`;
    }).join('');
    for (const [k, p] of Object.entries(el.panes)) p.classList.toggle('on', k === S.tab);
    drawScope(); drawTurn();
  }
  function setTab(t) {
    S.tab = t; if (t === 'chat') S.unread.chat = 0; if (t === 'room') S.unread.room = 0;
    drawTabs(); badge();
    if (t === 'chat') S.lobbyUi && S.lobbyUi.setOpen(true);
    if (t === 'room') S.roomUi && S.roomUi.setOpen(true);
    if (t === 'people') paint();
    if (S.open && (t === 'chat' || t === 'room')) setTimeout(() => el.panes[t].querySelector('.qchat-form input')?.focus({ preventScroll: true }), 30);
  }
  function open(v) {
    S.open = !!v; el.sheet.hidden = !S.open; el.pill.setAttribute('aria-expanded', String(S.open));
    if (S.open) { hideToast(); setTab(S.tab); }
    badge();
  }
  function badge() {
    const n = (S.unread.chat || 0) + (S.unread.room || 0);
    el.badge.hidden = !n || S.open; el.badge.textContent = n > 9 ? '9+' : n;
    drawTabs();
  }
  // the first candidate spot whose box covers no visible control (links, buttons, fields, the pill) is used
  // a wide screen (PC) tries right above the chat pill first: its top-left is far from the board, at the screen's
  // edge, and easy to miss; a phone keeps top-left first
  const SPOTS = ['tl', 'bl', 'br', 'tr'], SPOTS_WIDE = ['br', 'tr', 'bl', 'tl'];
  function placeToast() {
    // measured without the entrance animation (its first frame is shifted and scaled), with a 4 px margin
    el.toast.style.animation = 'none';
    for (const p of (innerWidth >= 900 ? SPOTS_WIDE : SPOTS)) {
      el.toast.dataset.pos = p;
      const q0 = el.toast.getBoundingClientRect(), r = { left: q0.left - 4, right: q0.right + 4, top: q0.top - 4, bottom: q0.bottom + 4 };
      const hit = [...document.querySelectorAll('a,button,input,select,textarea,[role=button],[role=tab],summary')].some(n => {
        if (n.closest('.op-toast') || n.closest('.op-sheet[hidden]') || n.closest('[hidden]')) return false;
        const q = n.getBoundingClientRect(), cs = getComputedStyle(n);
        if (!q.width || !q.height || cs.visibility === 'hidden' || cs.display === 'none') return false;
        return !(q.right <= r.left || q.left >= r.right || q.bottom <= r.top || q.top >= r.bottom);
      });
      if (!hit) { el.toast.style.animation = ''; return; }
    }
    el.toast.dataset.pos = innerWidth >= 900 ? 'br' : 'tl';
    el.toast.style.animation = '';
  }
  function hideToast() { clearTimeout(S.toastTimer); el.toast.hidden = true; }
  function toast(name, text, tab) {
    el.toast.innerHTML = `<b>${esc(name)}</b><span>${esc(text)}</span><button type="button" class="op-toast-x" aria-label="${esc(T('닫기'))}">${XICON}</button>`;
    el.toast.dataset.tab = tab; el.toast.hidden = false;
    placeToast();
    el.toast.style.animation = 'none'; void el.toast.offsetWidth; el.toast.style.animation = '';
    clearTimeout(S.toastTimer); S.toastTimer = setTimeout(hideToast, 4200);
  }
  function incoming(kind, m) {
    if (!m || m.mine) return;
    const showing = S.open && S.tab === kind;
    if (!showing) { S.unread[kind]++; badge(); }
    if (!S.open) toast((kind === 'room' ? T('상대 채팅') + ' · ' : S.room ? T('전체 채팅') + ' · ' : '') + (m.n === '익명' ? T('익명') : nickOf(m.n)), m.x, kind);
  }

  // one source for the room's connection state: the header, the pill and the opponent card all read it
  // (room.state comes from online.js: connecting | waiting | connected | reconnecting | full | failed)
  function roomState(room) {
    if (room.connected) return { cls: 'on', text: T('상대 연결됨') };
    if (room.state === 'reconnecting') return { cls: 'wait', text: T('재연결 중') };
    if (room.state === 'waiting') return { cls: 'wait', text: T('상대 대기 중') };
    if (room.state === 'full' || room.state === 'failed') return { cls: 'off', text: T('연결 안 됨') };
    return { cls: 'wait', text: T('연결 중') };
  }
  function paint() {
    const snap = S.snap =lobby && lobby.snapshot ? lobby.snapshot() : { connected: false, count: 0, people: [], rooms: [], me: '' };
    const room = S.room, rs = room ? roomState(room) : null;
    // pill + header: inside a room they show the room's state, otherwise the lobby's
    el.live.classList.toggle('off', rs ? rs.cls === 'off' : !snap.connected);
    el.live.classList.toggle('wait', !!rs && rs.cls === 'wait');
    el.count.textContent = rs ? rs.text : snap.connected ? T(snap.count + '명 접속 중') : T(snap.failed ? '연결 안 됨' : '연결 중');
    if (rs) {
      el.dot.className = 'op-dot' + (rs.cls === 'off' ? '' : ' ' + rs.cls);
      el.label.textContent = rs.text;
    } else {
      el.dot.className = 'op-dot' + (snap.connected ? ' on' : '');
      el.label.textContent = snap.connected && snap.count ? T('온라인') + ' ' + snap.count : T('온라인');
    }
    drawTabs();
    // opponent card: the same state text as the header
    if (room) {
      const opp = (snap.people || []).find(p => p.r && p.r === room.code);
      const name = opp ? opp.n : '';
      el.opp.innerHTML = `<i class="op-av" style="background:${name ? hue(name) : 'var(--dim)'}">${name ? esc(first(nickOf(name))) : '?'}</i><div><b>${name ? esc(nickOf(name)) : esc(T('상대'))}</b><small>${esc(rs.text)}</small></div><span class="op-code">${esc(room.code || '')}</span>`;
    }
    if (el.inv) el.inv.hidden = !(room && room.invite && room.copy);
    // rooms
    const rooms = snap.rooms || [];
    el.panes.rooms.innerHTML = rooms.length ? rooms.map(r => `<a class="op-room" href="${esc(new URL(r.g + '/?room=' + r.c + (r.w ? '&watch=1' : ''), SELF).href)}" style="--gc:${esc(r.color || '')}"><i class="g">${esc(first(T(r.name)))}</i><div><b>${esc(T(r.name))}</b><small>${esc(r.n || T('익명'))}${r.w ? ' · ' + esc(T('관전 가능')) : ''}</small></div><span class="c">${esc(r.c)}</span></a>`).join('')
      : `<div class="op-empty">${snap.connected ? esc(T('지금 열린 공개 방이 없어요')) + '<br>' + esc(T('게임에서 방을 만들면 여기에 보여요')) : esc(T('로비에 연결하는 중…'))}</div>`;
    // people
    const all = [{ n: snap.me, me: true, g: '' }, ...(snap.people || [])].filter(p => p.n);
    if (!editing) el.list.innerHTML = all.map(p => `<div class="op-who"><i class="op-av" style="background:${hue(p.n)}">${esc(first(nickOf(p.n)))}</i><span>${esc(nickOf(p.n))}</span>${p.me ? `<em>${esc(T('나'))}</em><button type="button" class="op-pencil" aria-label="${esc(T('이름 변경'))}" title="${esc(T('이름 변경'))}"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="m5 16-.8 3.8L8 19l10-10-3-3L5 16Z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="m14 7 3 3" stroke="currentColor" stroke-width="1.9"/></svg></button>` : (p.gname ? `<small>${esc(T(p.gname))}</small>` : '')}</div>`).join('') || `<div class="op-empty">${esc(T('연결 중…'))}</div>`;
  }

  async function mount() {
    if (mounted) return; mounted = true;
    build(); drawTabs(); badge();
    if (!window.Lobby) await load('lobby.js');
    lobby = window.Lobby;
    if (!lobby) return;
    lobby.onChange && lobby.onChange(paint);
    lobby.start && lobby.start();
    paint();
    if (!window.QChat) await load('chat.js');
    if (lobby.chatMount) {
      S.lobbyUi = await lobby.chatMount(el.panes.chat.querySelector('[data-host=lobby]'));
      lobby.onChat && lobby.onChat(m => incoming('chat', m));
      if (S.open && S.tab === 'chat') S.lobbyUi && S.lobbyUi.setOpen(true);
    }
  }

  window.OlPop = {
    mount,
    setRoom(info) {
      build();
      const had = !!S.room;
      S.room = info ? Object.assign({}, info) : null;
      if (S.room && !had) { S.tab = 'room'; }
      if (!S.room && had) { S.tab = 'chat'; S.unread.room = 0; }
      paint(); badge();
    },
    roomChat(opts) {
      build();
      if (!window.QChat) return null;
      S.roomUi = window.QChat.mount(el.panes.room.querySelector('[data-host=room]'), Object.assign({ open: true, title: '대화', placeholder: '상대에게 메시지' }, opts));
      return S.roomUi;
    },
    incoming(m) { build(); incoming('room', m); },
    // online.js: whether it is this side's turn (one pill in the sheet; nothing is added to the chat)
    setTurn(v) { build(); S.turnMine = !!v; drawTurn(); },
    open(tab) { build(); if (tab) S.tab = tab; open(true); },
  };
})();
