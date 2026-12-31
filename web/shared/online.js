// Shared online play for the board games (2 players, direct WebRTC via PeerJS).
//
// A game page calls Online.mount(adapter) once:
//   adapter = {
//     id:        'reversi'                     // room namespace
//     colors:    [first, second]               // the two side values used by the game
//     colorName: c => '흑'                      // label for a side
//     enter(myColor)  // switch the page into online mode with me playing myColor and start a fresh game
//     mine()          // optional: the colour the page plays now, compared with the room's (align)
//     leave()         // optional: back to the normal (AI) mode
//     load(moves)     // reset to the start and replay these moves without animation
//     play(move)      // apply one move (returns true if legal)
//     moves()         // the moves played so far
//     notice(text)    // optional: show a short notice
//     turn()          // colour to move, or null when the game is over (drives the host's turn clock)
//   }
// and calls Online.sent(move) right after the local player's move was played.
// The host plays the first colour in the first game; colours swap every rematch.
//
// Wire protocol (JSON, short keys, only sent when needed):
//   {t:'sync', gid, moves, [q], [force]}  full move list: on every (re)connect, on mismatch, or when q asks for an answer
//   {t:'move', gid, n, m}                 one move; n = its index in the move list
//   {t:'rematch'}                         this side wants a new game
//   {t:'p', [q]}                          heartbeat (q = please answer)
//   {t:'full'}                            host refused a second guest
//   {t:'undo', gid, n}                    please take the game back to its first n moves
//   {t:'undo-r', gid, n, ok}              answer to an undo request
//   {t:'resign', gid}                     this side resigns the current game
//   {t:'bye'}                             this side left the room on purpose (not a reload)
//   {t:'chat', m}                         room chat line m = {id, n, x, t} (display only, never game state)
//   {t:'clock', gid, who, left}           host: side to move ('h' | 'g', 0 = none) and ms left on its turn clock
//   {t:'timeout', gid, who}               host: the side to move ran out of time and forfeited the game
//   {t:'resume-ask', gid}                 loser of a clock timeout asks the winner to continue the game
//   {t:'resume-r', gid, ok}               winner's answer: true = continue, false = settle the result, 'hold' = save the game to continue later
//   {t:'kick'}                            host: this guest timed out 3 times in this room session and is removed from the room
//   {t:'seats', n, seat, [started]}       multi-seat rooms only (adapter.seats > 2): seat count, this guest's seat, game running
//   {t:'kick', [m]}                       also: the message m is shown instead of the default
// Multi-seat rooms (3-4 seats): the host keeps one link per guest seat and relays guest moves to the other guests
// (star). The host starts the game (olStart); seats without a human play AI through adapter.aiPlay(colour, done).
// A move that cannot be sent stays in the page's move list and goes out with the full sync on reconnect.
(function () {
  (window.I18N_NEED ||= []).push('online');      // its texts (i18n.js)
  const SELF_SRC = (document.currentScript && document.currentScript.src) || location.href;
  // the file is run only if it is the known one. ?cors: another address than the copy without this check that a device may have kept
  const PEERJS_URL = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js?cors', PEERJS_SRI = 'sha384-nlUQ8ZqCbvStErob+biJNzSgltf6urV3VGqhfIfzhmg9RXmpeRm76ELw0pYnKlTR';
  const PREFIX = 'qqq-g1-';
  const TOK = 'qqq-ol-k';
  const ICE = [
    // two STUN servers answer fast enough; more only lengthen candidate gathering
    { urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' },
    // PeerJS's default relay, kept as a fallback for networks where direct UDP fails
    { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' },
  ];
  // no iceCandidatePoolSize: with candidates gathered ahead, Chrome's first link often stood at ICE "connected" without ever opening (20-35 s until the next try)
  const OPTS = { config: { iceServers: ICE } };
  // DEAD_MS is long on purpose: Chrome throttles a hidden tab's timers to ~1/min, so the other side's pings can arrive that slowly.
  // Real network loss is detected by ICE (data channel closes) regardless of timers.
  const BEAT_MS = 5000, BEAT_WAIT_MS = 4000, DEAD_MS = 90000, DIAL_MAX_MS = 30000, OPEN_MAX_MS = 6000, BUSY_MS = 20000, PROBE_MS = 8000;
  const ACK_MS = 1500, ACK2_MS = 2500;   // a sent move unanswered for 1.5 s gets a probe; 2.5 s more of silence drops the link
  const MAX_TRIES = 60, MISS_MS = 500, MISS_MAX = 600;   // generic failures: backoff up to 3 s; "host not there yet": fixed 1 s
  const TXT = { connecting: '연결 중…', waiting: '상대를 기다리는 중 · 들어오면 바로 시작해요', seats: '사람을 기다리는 중 · 모이면 게임 시작을 누르세요', host: '방장이 시작하기를 기다리는 중', connected: '연결됨', reconnecting: '재연결 중…', full: '이미 두 명이 들어간 방이에요', failed: '연결하지 못했어요' };
  const TXT_DROP = '상대 연결이 끊겼어요 · 다시 연결하는 중', TXT_GONE = '상대 연결이 끊겼어요 · 2분 안에 안 오면 내 승리', TXT_ME = '내 인터넷이 끊겼어요 · 2분 안에 안 돌아오면 져요';
  const $ = id => document.getElementById(id);
  // translated UI text (Korean when no dictionary is loaded)
  const T = s => (window.I18n && I18n.t ? I18n.t(s) : s);
  let A = null, peer = null, conn = null, code = '', host = false, gid = 0, closed = true, epoch = 0;
  let st = 'idle', statusText = '', hint = '', refused = false, failed = false, attempts = 0;
  let alone = false;                // the other side left after the end: the board stays, nothing is connected any more
  let opened = false;               // this room's code was registered by this tab before: a refusal is only the old registration dying
  let lastSeen = 0, lastRecon = 0, misses = 0, wantRematch = false, theyRematch = false, share = false;
  let beatTimer = 0, retryTimer = 0, dialTimer = 0, probeTimer = 0, dialAt = 0;
  let isPublic = true, lobbyLoaded = null;
  // Spectators: extra links to the host that only receive the move list (never trusted, never send moves).
  let spec = false;                 // this tab is watching someone else's room
  const specs = new Set();          // host: the open spectator links
  let specSig = '', specTimer = 0;
  let chatUi = null, chatLoaded = null;   // room chat panel (chat.js), cleared when the room is left
  // Who moves first (holds colors[0]) in the first game of the room. Colours
  // swap on every rematch, so this alternates by itself after that.
  let firstPref = 'host', firstSide = 0;
  // The room is held for the first guest that joins (their tab token): a dropped
  // or reloading guest gets the seat back, nobody else can take it.
  let pairTok = '', wasPaired = false;
  // Multi-seat rooms (seatsN > 2). seatsN: seats of this room (host: from adapter.seats; guest: from the host).
  // host: mconns[seat] = guest link, seatTok[seat] = that guest's tab token, aiSeats = seats played by AI.
  let seatsN = 2, multi = false, mySeat = 0, started = false, aiBusy = false;
  let seatTok = [];
  // A seat of a running game belongs to its guest until he leaves: when the link breaks it is kept (GRACE_MS without a move, then the computer plays on for him),
  // and only the holder of the secret handed over on the first link gets it back. ids: token -> { key, keyed, tmo } of every guest of the room. goneAt[seat]: since when it is empty.
  const GRACE_MS = 25000;
  let ids = new Map(), goneAt = [];
  // guest: seen = the game as this page knew it before a reload, relinked = the first list after a new link is still to come, linkAt = when the link opened
  let seen = null, relinked = false, linkAt = 0;
  const aiSeats = new Set();
  const mconns = [];
  // the host's "link" in a multi-seat room: open while any guest is open, sends to all guests
  const seatHub = { ok: true, get open() { return mconns.some(c => c && c.open); }, send(o) { for (const c of mconns) if (c && c.open) { try { c.send(o); } catch { } } }, close() { } };
  // who made each move of the current game ('m' = me, 't' = them); used to pick the undo point
  let who = [];
  let undoAsk = -1, undoDlg = null, undoT = 0, undone = null, resignedGid = -1, resignedBy = '', resignedWhy = '';
  // undo requests that were refused or timed out, per game and move count: that move is not asked again
  const undoNo = new Set();
  const undoKey = n => gid + ':' + n;
  const undoSay = (title, body) => { if (window.Fx?.ask) window.Fx.ask({ title, body, cancel: '닫기', ok: '확인' }); else A.notice?.(title); };
  // Room session of this tab: a reload rejoins the same room as the same side.
  const SKEY = 'qqq-ol-room', SESSION_MS = 3 * 3600e3, HELD_KEY = 'qqq-ol-held', HELD_MS = 14 * 86400e3;
  function saveSession() {
    if (!code || closed || !A || spec || alone) return;
    try {
      sessionStorage.setItem(SKEY, JSON.stringify({ g: A.id, code, host, gid, first: firstSide, pair: pairTok, paired: wasPaired,
        pub: isPublic, moves: A.moves(), undos: window.Records?.undos, who, res: resignedGid === gid ? resignedBy : '', why: resignedWhy, over: isOver(), t: Date.now(), seats: seatsN, started, ...(multi && host ? { seatTok, ids: [...ids] } : {}), seen,
        clk: clk ? { key: clkKey, left: Math.max(0, clk.end - Date.now()) } : clkSaved, turn: { key: turn.key, at: turn.at },
        key, keyed, tok, synced, away: { gid: away.gid, them: away.them, me: away.me, done: away.done } }));
    } catch { }
  }
  function clearSession() { try { sessionStorage.removeItem(SKEY); } catch { } }
  function loadSession() {
    try {
      const v = JSON.parse(sessionStorage.getItem(SKEY) || 'null');
      if (v && v.g === A.id && /^[A-Z0-9]{4}$/.test(v.code) && Date.now() - v.t < SESSION_MS) return v;
    } catch { }
    return null;
  }

  // connection set-up starts before the player asks for it: the CDN and the signalling server are connected to,
  // and the PeerJS file is fetched at low priority, so creating or joining a room does not wait for them
  function warmUp() {
    try {
      for (const [rel, href, as] of [['preconnect', 'https://cdn.jsdelivr.net'], ['preconnect', 'https://0.peerjs.com'], ['prefetch', PEERJS_URL, 'script']]) {
        const l = document.createElement('link'); l.rel = rel; l.href = href; if (as) l.as = as; l.crossOrigin = ''; document.head.appendChild(l);
      }
    } catch { }
  }
  // the pop-up with its chat, and the way to other people. Pages that show nothing of them before somebody turns to 온라인 (ui.js) get them then
  let extra = null;
  const extras = () => extra ||= (warmUp(), loadPop().then(P => { if (P) { P.mount(); render(); } return loadChatLib(); }).then(setupChat));
  let peerLib = null;
  // link.js: the line itself, browser to browser or, where that fails, through the site's server. It works without PeerJS too, so a failure of that one is none
  function loadPeer() {
    const put = (src, sri) => new Promise((ok, bad) => { const s = document.createElement('script'); if (sri) { s.crossOrigin = 'anonymous'; s.integrity = sri; } s.src = src; s.onload = ok; s.onerror = () => bad(new Error('peerjs')); document.head.appendChild(s); });
    return peerLib ||= Promise.all([window.LinkPeer || put(new URL('link.js', SELF_SRC).href), window.Peer || put(PEERJS_URL, PEERJS_SRI).catch(() => 0)]).catch(e => { peerLib = null; throw e; });
  }
  const rnd = (n = 16) => fairHex(crypto.getRandomValues(new Uint8Array(n)));
  const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b & 31]).join('');
  const hostId = c => PREFIX + A.id + '-' + c;
  // firstSide 0 = the host holds colors[0] in game 1, 1 = the guest does.
  // multi-seat: the colour a seat plays in game gid (rotates each game, host's seat 0 starts with colour 0)
  const colourOf = s => (s + Math.max(gid, 1) - 1) % seatsN;
  const seatOf = c => { for (let s = 0; s < seatsN; s++) if (colourOf(s) === c) return s; return -1; };
  const myColor = () => multi ? A.colors[colourOf(mySeat)] : A.colors[((host ? 0 : 1) ^ firstSide ^ (gid & 1)) & 1];
  const resolveFirst = () => {
    firstSide = (firstPref === 'guest' ? 1 : firstPref === 'random' ? (Math.random() < 0.5 ? 0 : 1) : 0) ^ (gid & 1);
  };
  // The only place that seats this page. Who plays what is worked out from the room (firstSide, gid), which the host alone decides, and never kept beside it:
  // align() compares the side the page really plays (adapter.mine) with it after every message and twice a second, and seats the page again where they
  // differ. Without it both sides once waited for the other one to begin: the rule of the room had come before the word who begins.
  let sits = null;      // the colour the page was given for the board; null: on the setup card
  function sit(lobby, c = myColor()) { sits = lobby ? null : c; A.enter(c, lobby); }
  function align() {
    if (closed || !code || spec || sits === null || (A.mine?.() ?? sits) === myColor()) return;
    const ms = A.moves(); sit(); if (ms.length) A.load(ms); render();
  }
  // both sides say which colour they play (me): the same one twice cannot be. Before the first move the host's word holds
  const clash = d => !multi && !spec && d.gid === gid && Number.isInteger(d.me) && d.me === A.colors.indexOf(myColor()) && !played();
  // who moves first in the current game (colours swap every rematch)
  const firstLabel = () => { const hostFirst = ((firstSide ^ (gid & 1)) & 1) === 0; return hostFirst === host ? '나' : '상대'; };
  // The public directory is optional: load it after the game page is interactive,
  // and keep online play working even when the broker or CDN is unreachable.
  function loadLobby() {
    if (window.Lobby) return Promise.resolve(window.Lobby);
    if (lobbyLoaded) return lobbyLoaded;
    lobbyLoaded = new Promise(ok => {
      const s = document.createElement('script');
      s.src = new URL('../lobby.js', location.href).href;
      s.onload = () => ok(window.Lobby || null);
      s.onerror = () => ok(null);
      document.head.appendChild(s);
    });
    return lobbyLoaded;
  }
  // Room chat: only the two players of this direct link can see it (no spectators exist in this protocol).
  function loadChatLib() {
    if (window.QChat) return Promise.resolve(window.QChat);
    if (chatLoaded) return chatLoaded;
    chatLoaded = new Promise(ok => {
      const s = document.createElement('script');
      s.src = new URL('chat.js', SELF_SRC).href;
      s.onload = () => ok(window.QChat || null);
      s.onerror = () => ok(null);
      document.head.appendChild(s);
    });
    return chatLoaded;
  }
  // the shared pop-up (ol-pop.js) hosts the room chat; without it the chat sits in the room panel as before
  let popLoaded = null;
  function loadPop() {
    if (window.OlPop) return Promise.resolve(window.OlPop);
    if (window.__olPopP) return window.__olPopP;
    if (popLoaded) return popLoaded;
    popLoaded = window.__olPopP = new Promise(ok => {
      const s = document.createElement('script');
      s.src = new URL('ol-pop.js', SELF_SRC).href;
      s.onload = () => ok(window.OlPop || null);
      s.onerror = () => ok(null);
      document.head.appendChild(s);
    });
    return popLoaded;
  }
  function setupChat(C) {
    if (!C || chatUi) return;
    const model = C.createModel({ persist: { key: 'qqq-chat-room', store: 'session', ttl: 3 * 3600e3 } });
    const o = {
      model, title: '대화', placeholder: matchMedia('(pointer: coarse)').matches ? '상대에게 메시지' : '상대에게 메시지 · Enter', open: false,
      getName: () => (window.Lobby && window.Lobby.nickname) || '',
      from: () => '',
      canSend: () => (up() ? '' : '상대가 연결되면 보낼 수 있어요'),
      send: m => tx({ t: 'chat', m }),
      typing: () => tx({ t: 'typing' }),   // tiny message: older clients ignore unknown types
    };
    const pop = window.OlPop && window.OlPop.roomChat(o);
    if (pop) { chatUi = pop; const h = $('olChat'); if (h) h.hidden = true; }
    else chatUi = C.mount($('olChat'), o);
  }
  // id of this tab in this room, so a reloaded guest can take its own old seat back (another one in every room: a host cannot use it elsewhere)
  let tok = '';
  function token() { const at = TOK + ':' + A.id + ':' + code; if (!tok) { try { tok = sessionStorage.getItem(at) || ''; } catch { } } if (!tok) { tok = rnd(); try { sessionStorage.setItem(at, tok); } catch { } } return tok; }
  function sameStart(a, b) { const n = Math.min(a.length, b.length); for (let i = 0; i < n; i++) if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) return false; return true; }
  // the link stands, and the one at the other end has shown who it is (vet)
  const up = () => !!conn?.open && conn.ok !== false;
  // send on the current link; a failed send drops the link (the move is resent by sync on reconnect)
  function tx(o) {
    if (!up()) return false;
    try { conn.send(o); return true; } catch { dropLink(); return false; }
  }

  // ---------- UI ----------
  let panel, tab;
  function ui() {
    const tabs = document.querySelector('.tabs');
    tab = document.createElement('button');
    tab.setAttribute('role', 'tab'); tab.id = 'tabOnline'; tab.setAttribute('aria-selected', 'false'); tab.textContent = '온라인';
    tabs.appendChild(tab);
    // during a running online game the other tabs cannot leave the room: only 기권 ends it
    for (const b of tabs.querySelectorAll('button')) if (b !== tab) b.addEventListener('click', e => {
      if (inGame()) { e.stopImmediatePropagation(); e.preventDefault(); A.notice?.(NO_LEAVE); return; }
      if (!closed) stop();
    }, true);
    tab.onclick = () => { if (closed) open(); };
    panel = document.createElement('div');
    panel.className = 'online-panel panel'; panel.hidden = true;
    panel.innerHTML = `
      <div id="olIdle">
        <div class="ol-create">
          <button class="btn primary grow" id="olCreate"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>방 만들기</button>
          <label class="ol-pub" title="공개 방으로 목록에 표시">
            <input type="checkbox" id="olPublic" checked>
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3.8 12h16.4M12 3.5c2.4 2.4 3.6 5.3 3.6 8.5s-1.2 6.1-3.6 8.5c-2.4-2.4-3.6-5.3-3.6-8.5S9.6 5.9 12 3.5Z" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>
            <span>공개</span>
          </label>
        </div>
        <div class="ol-join">
          <input id="olCode" maxlength="4" placeholder="방 코드" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="방 코드">
          <button class="btn" id="olJoin" aria-label="참가" title="참가"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13m-5-5 5 5-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg><span>참가</span></button>
        </div>
        <div class="ol-first" id="olFirst">
          <span class="ol-fl"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 21V4M6 4h11l-2.4 4.5L17 13H6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>선공</span>
          <div class="ol-fseg" role="group" aria-label="선공 선택">
            <button type="button" data-f="host" aria-pressed="true">나</button>
            <button type="button" data-f="guest" aria-pressed="false">상대</button>
            <button type="button" data-f="random" aria-pressed="false">랜덤</button>
          </div>
        </div>
        <div class="ol-rooms" id="olRooms"></div>
      </div>
      <div id="olRoom" hidden>
        <div class="ol-code" id="olCodeShow" aria-label="방 코드"></div>
        <div class="ol-first" id="olFirstRoom">
          <span class="ol-fl"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 21V4M6 4h11l-2.4 4.5L17 13H6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>선공</span>
          <div class="ol-fseg" role="group" aria-label="선공 선택">
            <button type="button" data-f="host" aria-pressed="true">나</button>
            <button type="button" data-f="guest" aria-pressed="false">상대</button>
            <button type="button" data-f="random" aria-pressed="false">랜덤</button>
          </div>
        </div>
        <button class="btn primary" id="olStart" hidden>게임 시작</button>
        <div class="ol-first-now" id="olFirstNow" hidden></div>
        <div class="ol-room-actions">
          <span class="ol-vis" id="olVis"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3.8 12h16.4M12 3.5c2.4 2.4 3.6 5.3 3.6 8.5s-1.2 6.1-3.6 8.5c-2.4-2.4-3.6-5.3-3.6-8.5S9.6 5.9 12 3.5Z" fill="none" stroke="currentColor" stroke-width="1.6"/></svg><span>공개</span></span>
          <button class="btn grow" id="olCopy">링크 복사</button>
          <button class="btn" id="olShare" title="로비 채팅에 방 초대를 올려요">채팅에 공유</button>
          <button class="btn icon" id="olLeave" aria-label="나가기" title="나가기"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>
        </div>
        <div id="olChat"></div>
      </div>
      <div class="ol-state" id="olState"><i class="ol-dot" id="olDot" hidden></i><span id="olMsg" role="status"></span></div>`;
    const sty = document.createElement('style');
    sty.textContent = `body.ol-spec .game{pointer-events:none !important}
      body.ol-spec #undoBtn,body.ol-spec #newBtn,body.ol-spec #olFirstRoom{display:none !important}
      .online-panel{display:flex;flex-direction:column;gap:10px;padding:var(--s-4) 2px var(--s-2);border:0;border-top:1px solid var(--line);border-radius:0;background:none}
      .online-panel [hidden]{display:none !important}
      .online-panel #olIdle,.online-panel #olRoom{display:flex;flex-direction:column;gap:6px}
      .online-panel .ol-create{display:flex;gap:8px;align-items:stretch}
      .online-panel #olCreate{gap:7px;min-width:0}
      .online-panel #olCreate svg,.online-panel .ol-join .btn svg,.online-panel .ol-pub svg,.online-panel .ol-vis svg,.online-panel #olLeave svg{width:17px;height:17px;flex:none}
      .online-panel .ol-pub{display:flex;align-items:center;gap:5px;flex:none;min-height:44px;padding:0 11px;border-radius:11px;border:1px solid var(--line);
        background:var(--surface-2);color:var(--dim);font-size:12.5px;font-weight:700;cursor:pointer;user-select:none}
      .online-panel .ol-pub input{position:absolute;opacity:0;pointer-events:none}
      .online-panel .ol-pub:has(input:checked){color:var(--p1);border-color:color-mix(in srgb,var(--p1) 40%,var(--line));background:var(--p1-soft)}
      .online-panel .ol-join{display:flex;gap:8px;align-items:stretch}
      .online-panel .ol-join input{flex:1;min-width:0;min-height:44px;border-radius:0;border:0;border-bottom:1px solid var(--line);background:none;color:var(--ink);
        font:inherit;font-weight:800;font-size:17px;letter-spacing:.24em;text-align:center;text-transform:uppercase;padding:0 8px}
      .online-panel .ol-join .btn{min-width:76px;gap:5px;padding:0 12px}
      .online-panel .ol-join .btn svg{width:16px;height:16px}
      .online-panel .ol-first{display:flex;align-items:center;gap:8px}
      .online-panel .ol-first[hidden]{display:none!important}
      .online-panel .ol-fl{display:inline-flex;align-items:center;gap:4px;flex:none;color:var(--dim);font-size:12px;font-weight:700}
      .online-panel .ol-fl svg{width:15px;height:15px}
      .online-panel .ol-fseg{display:flex;flex:1;background:var(--surface-2);border-radius:10px;padding:2px;gap:2px}
      .online-panel .ol-fseg button{flex:1;min-height:34px;border:0;border-radius:8px;background:transparent;color:var(--dim);font:inherit;font-size:12.5px;font-weight:700;cursor:pointer}
      .online-panel .ol-fseg button[aria-pressed="true"]{background:var(--surface);color:var(--p1);box-shadow:var(--shadow)}
      .online-panel .ol-first-now{display:flex;align-items:center;justify-content:center;gap:6px;min-height:26px;border-radius:8px;background:var(--p1-soft);color:var(--p1);font-size:12px;font-weight:700}
      .online-panel .ol-first-now[hidden]{display:none!important}
      .online-panel .ol-rooms:empty{display:none}
      .online-panel .ol-code{font-weight:800;font-size:24px;line-height:1;letter-spacing:.3em;text-align:center;padding:9px 0 9px .3em;border-radius:12px;background:var(--surface-2);font-variant-numeric:tabular-nums;text-indent:.3em}
      .online-panel .ol-room-actions{display:flex;gap:6px;align-items:center}
      .online-panel .ol-room-actions .btn{min-height:36px;padding:0 12px;font-size:13px;border-radius:10px}
      .online-panel #olRoom .ol-room-actions .btn.grow{flex:1}
      .online-panel .ol-vis{display:inline-flex;align-items:center;gap:5px;color:var(--p1);font-size:12px;font-weight:700;flex:none}
      .online-panel .ol-vis[hidden]{display:none!important}
      .online-panel .ol-state{display:flex;align-items:center;justify-content:center;gap:8px;min-height:20px;font-size:12.5px;font-weight:600;color:var(--dim);text-align:center}
      .online-panel .ol-state.bad{color:var(--p2)}
      .online-panel .btn.icon{width:44px;padding:0}
      .ol-clock{position:absolute;inset:0;border-radius:inherit;pointer-events:none;z-index:1}
      .ol-clock>u{position:absolute;inset:0;border-radius:inherit;overflow:hidden;text-decoration:none}
      .ol-clock>u::before{content:'';position:absolute;left:0;right:0;bottom:0;height:4px;background:color-mix(in srgb,var(--line) 55%,transparent)}
      .ol-clock>u>i{position:absolute;left:0;bottom:0;display:block;height:4px;width:100%;background:linear-gradient(90deg,color-mix(in srgb,var(--c,var(--p1)) 55%,#fff),var(--c,var(--p1)));box-shadow:0 0 10px 0 color-mix(in srgb,var(--c,var(--p1)) 60%,transparent);transition:width .25s linear}
      
      .ol-clock.low>u>i{background:linear-gradient(90deg,#fb7185,#ef4444);box-shadow:0 0 12px 0 rgba(239,68,68,.75)}
      .ol-clock>b{position:absolute;right:14px;top:-12px;padding:2px 9px;border-radius:999px;background:color-mix(in srgb,var(--c,var(--p1)) 85%,#000);font-size:12px;line-height:16px;font-weight:800;color:#fff;font-variant-numeric:tabular-nums;white-space:nowrap;box-shadow:0 1px 4px rgb(0 0 0 / .35)}
      .ol-clock.low>b{background:#ef4444}
      .ol-urgent{position:fixed;inset:0;pointer-events:none;z-index:9998;opacity:0;transition:opacity .5s ease;overflow:hidden}
      .ol-urgent:not([data-lv="0"]){opacity:1}
      .ol-urgent-glow{position:absolute;inset:0;--olAng:0deg;background:radial-gradient(ellipse 80% 74% at 50% 50%,transparent 50%,rgba(239,68,68,.32) 80%,rgba(239,68,68,.62) 100%);-webkit-mask-image:conic-gradient(from var(--olAng),#000,rgba(0,0,0,.4) 25%,#000 50%,rgba(0,0,0,.4) 75%,#000);mask-image:conic-gradient(from var(--olAng),#000,rgba(0,0,0,.4) 25%,#000 50%,rgba(0,0,0,.4) 75%,#000);animation:olSpin 7s linear infinite}
      @property --olAng{syntax:'<angle>';inherits:false;initial-value:0deg}
      @keyframes olSpin{to{--olAng:360deg}}
      .ol-urgent-rim{position:absolute;inset:0;box-shadow:inset 0 0 0 3px rgba(239,68,68,.8),inset 0 0 22px 4px rgba(239,68,68,.45)}
      .ol-urgent[data-lv="1"] .ol-urgent-glow{opacity:.55}
      .ol-urgent[data-lv="1"] .ol-urgent-rim{opacity:.6}
      .ol-urgent[data-lv="2"] .ol-urgent-glow{opacity:.8;animation-duration:4s}
      .ol-urgent[data-lv="3"] .ol-urgent-glow{opacity:1;animation-duration:2.2s}
      @media (prefers-reduced-motion: reduce){.ol-urgent-glow{animation:none}}
      .ol-dot{width:8px;height:8px;border-radius:50%;background:var(--dim);flex:none}
      .ol-dot.waiting{background:var(--p1)}
      .ol-dot.connected{background:var(--ok);box-shadow:0 0 0 3px color-mix(in srgb,var(--ok) 18%,transparent)}
      .ol-dot.connecting,.ol-dot.reconnecting{background:light-dark(#d97706,#f5a524);animation:olPulse 1.2s ease-in-out infinite alternate}
      .ol-dot.full,.ol-dot.failed{background:var(--p2)}
      @keyframes olPulse{from{opacity:.3}to{opacity:1}}
      .online-panel .ol-code{position:relative;border-radius:14px}
      .online-panel.is-waiting .ol-code{animation:olWait 2.4s ease-in-out infinite}
      .online-panel.is-waiting .ol-dot.waiting{animation:olPulse 1s ease-in-out infinite alternate}
      @keyframes olWait{0%,100%{box-shadow:0 0 0 0 color-mix(in srgb,var(--p1) 0%,transparent);color:var(--ink)}50%{box-shadow:0 0 0 6px color-mix(in srgb,var(--p1) 14%,transparent);color:var(--p1)}}
      @media (prefers-reduced-motion: reduce){.online-panel.is-waiting .ol-code{animation:none}}`;
    document.head.appendChild(sty);
    const slot = $('onlineSlot');
    // the panel needs its own slot: .controls itself is hidden while an online room is being set up (common.css)
    if (slot) slot.appendChild(panel); else document.querySelector('.controls').after(panel);
    $('olCreate').onclick = () => start(true, newCode());
    $('olJoin').onclick = join;
    $('olCode').oninput = e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4); };
    $('olCode').onkeydown = e => { if (e.key === 'Enter') join(); };
    // Pasting an invite link (…?room=ABCD) joins that room at once.
    $('olCode').onpaste = e => {
      const t = (e.clipboardData?.getData('text') || '').trim();
      const m = t.match(/[?&#]room=([A-Z0-9]{4})/i) || t.match(/^([A-Z0-9]{4})$/i);
      if (!m) return;
      e.preventDefault();
      $('olCode').value = m[1].toUpperCase();
      join();
    };
    for (const row of [$('olFirst'), $('olFirstRoom')]) {
      if (!row) continue;
      row.onclick = e => {
        const b = e.target.closest('button[data-f]');
        if (!b) return;
        firstPref = b.dataset.f;
        try { localStorage.setItem('qqq-online-first', firstPref); } catch { }
        if (host && code && !up() && !wasPaired) {   // still choosing: apply now
          resolveFirst();
          if (!A.moves().length) sit(true);
        }
        render();
      };
    }
    $('olCopy').onclick = copy;
    $('olShare').onclick = shareToChat;
    $('olLeave').onclick = leaveRoom;
    // home from a finished game: the room is given up, so the page does not go back into it later
    document.querySelector('.logo')?.addEventListener('click', () => { if (code && !closed && isOver()) { tx({ t: 'bye' }); clearSession(); code = ''; } });
    $('olStart').onclick = startMulti;
    $('olPublic').onchange = () => { try { localStorage.setItem('qqq-online-public', $('olPublic').checked ? '1' : '0'); } catch { } };
    try { const p = localStorage.getItem('qqq-online-public'); if (p === '0') $('olPublic').checked = false; } catch { }
    try { const f = localStorage.getItem('qqq-online-first'); if (f === 'guest' || f === 'random' || f === 'host') firstPref = f; } catch { }
  }
  function join() {
    const c = $('olCode').value;
    if (/^[A-Z0-9]{4}$/.test(c)) start(false, c);
    else { statusText = '방 코드 4자리를 입력하세요'; render(); $('olCode').focus(); }
  }
  // post a room invite (game, code, link) to the lobby chat
  function shareToChat() {
    const b = $('olShare'), L = window.Lobby;
    const url = location.origin + location.pathname + '?room=' + code;
    const name = (L && L.names && L.names[A.id]) || document.title;
    const err = L && L.sendText ? L.sendText(`${name} 한 판 하실 분! ${url}`)      /* shown as a card: Lobby.invite */ : '로비에 연결되지 않았어요';
    const label = '채팅에 공유';
    b.textContent = err ? err : '공유됨'; setTimeout(() => { b.textContent = label; }, 1800);
    if (!err && window.OlPop) window.OlPop.open('chat');
    return !err;
  }
  async function copy() {
    const b = $('olCopy'), url = location.origin + location.pathname + '?room=' + code;
    const label = () => { b.textContent = share ? '공유' : '링크 복사'; };
    try {
      if (share) { await navigator.share({ title: document.title, url }); return; }
      await navigator.clipboard.writeText(url);
      b.textContent = '복사됨'; setTimeout(label, 1500);
    } catch (e) {
      if (e?.name === 'AbortError') return;
      b.textContent = '복사 안 됨'; setTimeout(label, 1500);
    }
  }
  function render() {
    if (!panel) return;
    const inRoom = !!code;
    share = !!navigator.share && matchMedia('(pointer: coarse)').matches;
    $('olIdle').hidden = inRoom; $('olRoom').hidden = !inRoom;
    $('olCodeShow').textContent = code;
    $('olCopy').textContent = share ? '공유' : '링크 복사';
    $('olDot').hidden = !inRoom; $('olDot').className = 'ol-dot ' + st;
    panel.classList.toggle('is-waiting', inRoom && st === 'waiting');
    if (chatUi && chatUi.model && chatUi.model.bind) chatUi.model.bind(inRoom ? A.id + ':' + code : '');
    // invite buttons only while the room waits for an opponent (not during or after a game)
    const invite = inRoom && st === 'waiting' && !(A.moves && A.moves().length);
    // the state the pop-up shows for the room: the same reconnecting case as the status line below
    const roomSt = wasPaired && st !== 'connected' && st !== 'failed' && st !== 'full' ? 'reconnecting' : st;
    if (window.OlPop) window.OlPop.setRoom(inRoom ? { code, connected: up(), state: roomSt, status: statusText, copy, shareChat: shareToChat, invite } : null);
    $('olState').className = 'ol-state' + (st === 'failed' || st === 'full' ? ' bad' : '');
    $('olMsg').textContent = statusText;
    const vis = $('olVis');
    if (vis) { vis.hidden = !inRoom || !host; vis.classList.toggle('private', !isPublic); vis.querySelector('span').textContent = isPublic ? '공개' : '비공개'; }
    for (const row of [$('olFirst'), $('olFirstRoom')]) {
      if (!row) continue;
      for (const b of row.querySelectorAll('button[data-f]')) b.setAttribute('aria-pressed', String(b.dataset.f === firstPref));
    }
    const fr = $('olFirstRoom');
    if (fr) fr.hidden = !inRoom || !host || up() || wasPaired;
    const lv = $('olLeave');
    if (lv) lv.hidden = inGame();
    const go = $('olStart');
    if (go) go.hidden = !(inRoom && host && multi && !started && seatHub.open);
    const fn = $('olFirstNow');
    if (fn) {
      const show = inRoom && up();
      fn.hidden = !show;
      if (show) fn.textContent = T('선공') + ' ' + T(firstLabel());
    }
  }
  // recompute the connection state from the link/peer objects and show it
  function refresh() {
    if (!code) return;
    if (refused) st = 'full';
    else if (failed) st = 'failed';
    else if (up()) st = 'connected';
    else if (host && peer?.open) st = 'waiting';
    else st = attempts ? 'reconnecting' : 'connecting';
    // a game waits for its link: say which of the two is gone, and what comes of it
    statusText = st !== 'connected' && st !== 'failed' && running() ? (lineUp() ? TXT_GONE : TXT_ME) : hint || (spec && st === 'connected' ? '관전 중' : wasPaired && st !== 'connected' && st !== 'failed' && st !== 'full' ? TXT_DROP : multi && host && !started && (st === 'waiting' || st === 'connected') ? TXT.seats : multi && !host && !started && st === 'connected' ? TXT.host : TXT[st]);
    // A public room is listed only while it can accept a guest: never again once someone took the seat.
    if (host && window.Lobby) window.Lobby.setRoomBusy(!!pairTok || !(!failed && !refused && peer?.open && !up()));
    render();
  }
  // quick: going straight into a room (reload or invite link); skip the lobby
  // setup, whose view transition would land after the game was restored
  function open(quick) {
    extras(); loadPeer().catch(() => { }); closed = false; tab.setAttribute('aria-selected', 'true');
    document.body.classList.add('online-mode');
    for (const b of document.querySelectorAll('.tabs button')) if (b !== tab) b.setAttribute('aria-selected', 'false');
    panel.hidden = false; gid = 0; cheat = -1; restored = false;
    if (!quick) sit(true, A.colors[0]);
    loadLobby().then(L => {
      if (!L || closed) return;
      L.mount($('olRooms'), {
        game: A.id, compact: true, limit: 5, empty: '공개 방이 없어요',
        onJoin: (c, w) => start(false, c, null, !!w),
      });
    });
    render();
  }
  function stop() {
    if (code) tx({ t: 'bye' });
    clearSession();
    teardown(); closed = true; statusText = ''; st = 'idle';
    document.body.classList.remove('online-mode');
    clearClock();
    // Keep the lobby presence alive: the person is still on the game page.
    panel.hidden = true; tab.setAttribute('aria-selected', 'false');
    if (location.search.includes('room=')) history.replaceState(null, '', location.pathname);
  }
  // 나가기: drop the room and show the lobby again (the panel stays open)
  function leave(msg) {
    closePending(true);
    clearSession();
    teardown(); st = 'idle'; statusText = msg || '';
    sit(true, A.colors[0]);   // back to the online setup card, not a dead board
    if (location.search.includes('room=')) history.replaceState(null, '', location.pathname);
    render();
  }
  // 방 나가기: from the end of a game, a waiting room or a broken link, never out of a running game (기권 ends that)
  function leaveRoom() {
    if (closed || !code) return;
    if (inGame()) { A.notice?.(NO_LEAVE); return; }
    // the link is down in the middle of a game: a win only for the one who has waited long enough, and whose own line is gone gives the game up;
    // leaving before that leaves it without a result
    if (running()) { if (away.done) forfeitWin(); else if (!lineUp()) markResigned('m', 'forfeit'); }
    tx({ t: 'bye' }); leave('');
  }
  // the other side left once the game was over: its end stays on the board until this side leaves too
  function stayAlone(msg) {
    closePending(false); clearSession(); shut(); hint = msg; alone = failed = true; refresh();
    A.notice?.(msg);
  }
  function fail(msg) { failed = true; statusText = msg; st = 'failed'; render(); }

  // ---------- connection ----------
  // Drops every timer, link and peer of the current room; stale callbacks see conn/peer changed and ignore themselves.
  function shut() {
    epoch++; hideAsk();
    clearInterval(beatTimer); clearTimeout(retryTimer); clearTimeout(dialTimer); clearTimeout(probeTimer); clearTimeout(ackTimer);
    const c = conn, p = peer;
    if (window.Lobby) window.Lobby.leaveRoom();
    conn = null; peer = null;
    // a last message (bye) still has to go out
    setTimeout(() => { try { c?.close(); } catch {} try { p?.destroy(); } catch {} }, c?.open ? 300 : 0);
    for (const x of cands) { try { x.close(); } catch { } } cands.clear();
  }
  function teardown() {
    shut(); chatUi?.clear(); alone = opened = false;
    code = ''; host = false; gid = 0; cheat = -1; restored = false;
    refused = failed = false; attempts = 0; misses = 0; hint = ''; wantRematch = theyRematch = false;
    pairTok = ''; wasPaired = false; who = []; undoAsk = -1; undone = null; resignedGid = -1; resignedBy = '';
    key = tok = ''; keyed = synced = handBack = false; ahead = 0; away = newAway();
    clearClock();
    if (undoDlg) { try { undoDlg.close(); } catch { } undoDlg = null; }
    document.body.classList.remove('ol-over', 'ol-spec');
    spec = false; specSig = ''; clearInterval(specTimer);
    for (const sc of specs) { try { sc.close(); } catch { } }
    specs.clear();
    for (const s of mconns) if (s) setTimeout(() => { try { s.close(); } catch { } }, 300);
    mconns.length = 0; seatTok = []; ids = new Map(); goneAt = []; seen = null; relinked = false; aiSeats.clear(); aiBusy = false; started = false; multi = false; seatsN = 2; mySeat = 0;
  }
  // ses: a saved session of this tab (reload): same side, same game, same moves
  async function start(asHost, c, ses, watch) {
    extras(); teardown();
    host = asHost; code = c;
    // multi-seat room: the host fixes the seat count now (a saved room keeps its own count)
    seatsN = asHost ? (ses && ses.seats > 2 ? ses.seats : seatNow()) : 2;
    multi = asHost && seatsN > 2; started = multi && !!(ses && ses.started);
    if (watch && !asHost) { spec = true; ses = null; document.body.classList.add('ol-spec'); }
    // a guest of a room for three or four that reloads: the host hands over the whole game again, and it is held against what this page had seen (trust)
    if (ses && !asHost && ses.seats > 2) { seen = Array.isArray(ses.moves) && ses.moves.length > (A.head || 0) ? { gid: ses.gid | 0, moves: ses.moves } : ses.seen || null; ses = { ...ses, moves: [], gid: 0, paired: false, synced: false, res: '', turn: null, clk: null }; }
    // the host reloads: the seats stay with their guests
    if (started) { seatTok = Array.isArray(ses.seatTok) ? ses.seatTok.map(k => k || '') : []; ids = new Map(Array.isArray(ses.ids) ? ses.ids : []); for (let s = 1; s < seatsN; s++) { aiSeats.add(s); goneAt[s] = seatTok[s] ? Date.now() : 0; } }
    document.body.classList.add('online-mode');
    if (ses) { firstSide = ses.first ? 1 : 0; gid = ses.gid | 0; pairTok = ses.pair || ''; wasPaired = !!ses.paired; isPublic = ses.pub !== false;
      if (/^[0-9a-f]{64}$/.test(ses.key)) { key = ses.key; keyed = !!ses.keyed; } if (!asHost && typeof ses.tok === 'string') tok = ses.tok; synced = !!ses.synced || (ses.moves?.length || 0) > (A.head || 0); handBack = !!ses.moves?.length;
      // the time this page was gone is my own absence
      const w = ses.away?.gid === gid ? ses.away : {}; away = { ...newAway(), them: +w.them || 0, me: (+w.me || 0) + Math.max(0, Date.now() - ses.t || 0), done: !!w.done }; }
    else { if (asHost) resolveFirst(); else firstSide = 0; isPublic = asHost ? $('olPublic')?.checked !== false : true; }
    st = 'connecting'; statusText = wasPaired ? '다시 연결하는 중…' : TXT.connecting; render();
    const e = epoch;
    try { await loadPeer(); } catch { if (e === epoch) fail('인터넷 연결을 확인하세요'); return; }
    if (e !== epoch) return;
    // a new room waits on the setup card until the other player is in
    if (spec) A.enter(A.colors[0]);
    else sit(!wasPaired && !(ses && Array.isArray(ses.moves) && ses.moves.length));
    if (ses && Array.isArray(ses.moves) && ses.moves.length) {
      try { if (window.Records) Records.undos = Records.undosOf(ses); A.load(ses.moves); who = Array.isArray(ses.who) ? ses.who.slice(0, ses.moves.length) : []; restored = true; } catch { }
    }
    if (ses && ses.res) markResigned(ses.res, ses.why || '', true);
    if (ses && ses.clk && typeof ses.clk.key === 'string' && ses.clk.left >= 0) clkSaved = { key: ses.clk.key, left: Math.min(TURN_MS, ses.clk.left | 0) };
    turn = ses && ses.turn && ses.moves?.length ? { key: String(ses.turn.key), at: +ses.turn.at || 0, open: 0, seen: 0 } : { key: '', at: 0, open: 0, seen: 0 };
    saveSession();
    if (asHost) {
      loadLobby().then(L => {
        if (!L || e !== epoch) return;
        L.setRoom({ code, game: A.id, public: isPublic, watch: true });
        L.setRoomBusy(!(peer?.open && !up()));
      });
    }
    build();
    clearInterval(beatTimer); beatTimer = setInterval(beat, BEAT_MS);
    clearInterval(specTimer); if (asHost) specTimer = setInterval(specTick, 700);
  }
  function build() {
    if (typeof window.LinkPeer !== 'function') return;   // a wake-up can arrive while PeerJS is still loading; start() builds once it is in
    const p = new window.LinkPeer(host ? hostId(code) : undefined, OPTS);
    peer = p;
    p.on('open', () => { if (p !== peer) return; hint = ''; opened = true; if (!host) link(); refresh(); });
    p.on('connection', c => { if (p !== peer) { try { c.close(); } catch {} return; } accept(c); });
    p.on('disconnected', () => { if (p === peer) { refresh(); retryIn(); } });
    p.on('error', e => { if (p === peer) onPeerError(e); });
  }
  function onPeerError(e) {
    switch (e.type) {
      case 'unavailable-id':    // our room code is still registered somewhere: host retries a few times
        if (host && (opened || wasPaired || restored || gid > 0) && attempts < 30) { hint = '방을 다시 여는 중…'; retryIn(); }
        else if (host && attempts < 5) { hint = '이미 쓰는 코드예요 · 다시 시도 중'; retryIn(); }
        else leave('이미 쓰는 코드예요 · 다른 코드로 만들어 주세요');
        return;
      case 'peer-unavailable':  // no host registered under this code (yet): guest keeps trying
        if (conn && !conn.open) { const c = conn; conn = null; try { c.close(); } catch {} }
        hint = wasPaired ? TXT_DROP : '방을 찾을 수 없어요 · 다시 시도 중';
        missRetry(); return;
      case 'invalid-id': case 'invalid-key': case 'disabled-key': case 'ssl-unavailable': case 'browser-incompatible': case 'webrtc':
        failed = true; hint = '이 기기에서는 온라인 연결을 쓸 수 없어요'; refresh(); return;
      default:                  // network, server-error, socket-error, socket-closed, ...
        retryIn();
    }
  }
  // Host only: a guest connection. A busy room refuses newcomers, except a reloaded guest (same token) or a seat that went silent.
  function accept(c) {
    if (c.metadata && c.metadata.spec) return addSpec(c);
    if (host && multi) return acceptSeat(c);
    const old = conn;
    const same = old && old.metadata?.k && old.metadata.k === c.metadata?.k;
    const other = !!pairTok && c.metadata?.k !== pairTok;
    const busy = other || (old?.open && !same && Date.now() - lastSeen < BUSY_MS);
    if (busy) { c.on('open', () => { try { c.send({ t: 'full' }); } catch {} setTimeout(() => { try { c.close(); } catch {} }, 300); }); return; }
    // the seat is taken: the link that stands is kept until the newcomer has proved to be the one it belongs to
    if (needProof()) { if (cands.size >= 4) { try { c.close(); } catch { } return; } cands.add(c); wire(c); return; }
    if (old) { conn = null; try { old.close(); } catch {} }
    conn = c; wire(c);
  }
  // ---------- multi-seat rooms (seatsN > 2) ----------
  function seatNow() { const v = typeof A.seats === 'function' ? A.seats() : A.seats; return Math.max(2, Math.min(4, (v | 0) || 2)); }
  // host: a guest asks for a seat. Who has been here before shows that he holds the secret of his token and gets his own seat back, also from a link that has not
  // been noticed as dead yet; a newcomer gets a seat that belongs to nobody.
  function acceptSeat(c) {
    const k = c.metadata?.k || '', id = k && ids.get(k), known = !!(id && id.keyed && crypto.subtle);
    let idx = -1;
    c.on('open', () => { if (known) { c.nonce = rnd(); try { c.send({ t: 'who', n: c.nonce }); } catch { } setTimeout(() => { if (idx < 0) try { c.close(); } catch { } }, VET_MS); } else take(); });
    c.on('data', async d => {
      if (!d || typeof d !== 'object' || tooMuch(c, d)) return;
      if (d.t === 'who') {
        if (c.told || typeof d.n !== 'string' || !/^[0-9a-f]{32}$/.test(d.n)) return;
        c.told = true; let p = ''; try { if (id?.key) p = await proof(c, 'h', d.n, id.key); } catch { }
        try { c.send({ t: 'me', p }); } catch { }
      } else if (d.t === 'me') {
        if (!c.nonce || idx >= 0) return;
        let p = null; try { p = await proof(c, 'g', c.nonce, id.key); } catch { }
        if (idx < 0 && p && d.p === p) take(); else if (idx < 0) try { c.close(); } catch { }
      } else if (d.t === 'key-ok') { const me = ids.get(k); if (idx >= 0 && me) { me.keyed = true; saveSession(); } }
      else if (idx >= 0 && mconns[idx] === c) onSeatData(idx, d);
    });
    const gone = () => { if (idx >= 0 && mconns[idx] === c) dropSeat(idx, ''); };
    c.on('close', gone); c.on('error', gone);
    function take() {
      if (closed || !multi || !host) return;
      idx = k ? seatTok.indexOf(k) : -1;
      for (let s = 1; idx < 1 && s < seatsN; s++) if (!mconns[s]?.open && !seatTok[s]) idx = s;
      if (idx < 1) { idx = -1; try { c.send({ t: 'full' }); } catch { } setTimeout(() => { try { c.close(); } catch { } }, 300); return; }
      const old = mconns[idx], away = goneAt[idx] ? Date.now() - goneAt[idx] : 0;
      mconns[idx] = c; if (old) try { old.close(); } catch { }
      seatTok[idx] = k; aiSeats.delete(idx); goneAt[idx] = 0; conn = seatHub; lastSeen = Date.now();
      if (k && !ids.has(k)) { if (ids.size > 40) ids.delete(ids.keys().next().value); ids.set(k, { key: rnd(32), keyed: false, tmo: 0 }); }
      const me = ids.get(k);
      try { if (me && !me.keyed && crypto.subtle) c.send({ t: 'key', k: me.key }); c.send({ t: 'seats', n: seatsN, seat: idx, started: started ? 1 : 0 }); c.send({ t: 'sync', gid, moves: A.moves(), first: 0 }); } catch { }
      // the turn goes on where it stood; the time away counts
      if (clk) clkSaved = { key: clkKey, left: Math.max(0, clk.end - Date.now()) }; else if (clkSaved) clkSaved.left = Math.max(0, clkSaved.left - away);
      clk = null; clkKey = ''; saveSession(); refresh(); timerTick(); aiTick();
    }
  }
  // host: the seat is empty. In a running game it is kept for its guest unless he left or was removed (free); the computer plays on for him
  function dropSeat(idx, msg, tell, free = tell) {
    const c = mconns[idx]; if (!c) return;
    mconns[idx] = null;
    if (tell) { try { c.send({ t: 'kick', m: msg, ...(tell === 'time' ? { tmo: 1 } : {}) }); } catch { } }
    if (free || !started) { seatTok[idx] = ''; goneAt[idx] = 0; } else { goneAt[idx] = Date.now(); msg ||= '상대와 연결이 끊겼어요'; }
    if (clk && clk.who === 's' + idx) { clkSaved = { key: clkKey, left: Math.max(0, clk.end - Date.now()) }; clk = null; clkKey = ''; }
    setTimeout(() => { try { c.close(); } catch { } }, 300);
    if (started) aiSeats.add(idx);
    if (msg) A.notice?.(msg);
    saveSession(); refresh(); syncButtons(); aiTick();
  }
  // host: a message from one guest seat
  function onSeatData(idx, d) {
    if (d.t === 'p') { if (d.q) { try { mconns[idx].send({ t: 'p' }); } catch { } } return; }
    if (d.t === 'move') return onSeatMove(idx, d);
    if (d.t === 'rl') { if (d.gid === gid && typeof d.k === 'string') A.onRelay?.(d.k, d.d); return; }
    if (d.t === 'chat') { onData(d); relaySeat(idx, d); return; }
    if (d.t === 'sync') { if (d.q) { try { mconns[idx].send({ t: 'sync', gid, moves: A.moves(), first: 0 }); } catch { } } return; }
    if (d.t === 'bye') return dropSeat(idx, '상대가 방을 나갔어요', false, true);
    if (d.t === 'rematch') { A.notice?.('새 게임을 원하는 사람이 있어요 · 새 게임을 누르면 시작'); return; }
  }
  // host: relay to every open guest seat except the sender
  function relaySeat(from, o) { for (let s = 1; s < seatsN; s++) if (s !== from && mconns[s]?.open) { try { mconns[s].send(o); } catch { } } }
  // host: a guest move. It must be the next move of the game and must be made by that guest's colour; else the guest is removed.
  function onSeatMove(idx, d) {
    if (d.gid !== gid || cheat === gid || !started || aiBusy) return;      // aiBusy: his time is up, the computer is making this move
    const ms = A.moves();
    if (d.n === ms.length) {
      let s = null; try { s = A.sides(ms.concat([d.m])); } catch { s = null; }
      if (!Array.isArray(s) || s.length !== ms.length + 1 || s[ms.length] !== colourOf(idx)) return dropSeat(idx, '규칙에 맞지 않는 수를 보내서 상대를 내보냈어요', true);
      if (A.play(d.m)) { who[ms.length] = 't'; relaySeat(idx, { t: 'move', gid, n: ms.length, m: d.m }); saveSession(); syncButtons(); aiTick(); return; }
    }
    try { mconns[idx].send({ t: 'sync', gid, moves: ms, q: 1 }); } catch { }
  }
  // guest: the host's seat assignment; the room waits on the setup card until the game is started
  function onSeats(d) {
    // only in a game for more than two, and never out of a game of two that is running
    if (host || !A.seats || !Number.isInteger(d.n) || !Number.isInteger(d.seat) || d.n < 3 || d.n > 4 || d.seat < 1 || d.seat >= d.n || !multi && played()) return;
    seatsN = d.n | 0; mySeat = d.seat | 0; multi = true;
    started = !!d.started;
    if (!started) sit(true);   // not started yet: the setup card (the sync brings the board when the game starts)
    render();
  }
  // a move of this tab (or of an AI seat) is played: send it to the other side
  function sendMove(m) { const n = A.moves().length - 1; who[n] = 'm'; if (tx({ t: 'move', gid, n, m })) watchAck(); saveSession(); syncButtons(); timerTick(); specTick(); aiTick(); }
  // A data channel can stall without closing (phone switching networks, a NAT rebinding): ICE only gives up after ~30 s,
  // and the move would sit in the dead link until then. The other side answers every move (new clients) or a probe (any
  // client), so silence after a move means the link is dead: drop it, reconnect, and the sync on reconnect delivers the move.
  let ackTimer = 0;
  // A side that sets up its board (or a slow phone) answers late although nothing is wrong. The browser itself keeps checking
  // the path (ICE), page busy or not: while that says connected the silence is given BUSY_WAIT_MS before the link counts as dead.
  // The way through the server mends itself (link.js: what was lost is sent again), so it is given the same time.
  const BUSY_WAIT_MS = 15000;
  function dropSilent(c, since) {
    if (conn !== c || !c?.open || lastSeen >= since || document.hidden) return;
    const ice = c.peerConnection?.iceConnectionState;
    if ((ice === 'connected' || ice === 'completed' || c.way === 'relay') && Date.now() - since < BUSY_WAIT_MS) { setTimeout(() => dropSilent(c, since), 1000); return; }
    dropLink();
  }
  function watchAck() {
    if (multi) return;
    const t = Date.now(), c = conn;
    clearTimeout(ackTimer);
    ackTimer = setTimeout(() => {
      if (conn !== c || !c?.open || lastSeen >= t) return;
      tx({ t: 'p', q: 1, ...myPlace() });
      ackTimer = setTimeout(() => dropSilent(c, t), ACK2_MS);
    }, ACK_MS);
  }
  // host: the game starts (seats without a human are played by the AI)
  function startMulti() {
    if (!host || !multi || started || closed || !code) return;
    started = true; closePending(false); gid++; who = []; undoAsk = -1; resignedGid = -1; resignedBy = '';
    document.body.classList.remove('ol-over');
    for (let s = 1; s < seatsN; s++) if (!mconns[s]?.open) { aiSeats.add(s); seatTok[s] = ''; }
    sit();
    for (let s = 1; s < seatsN; s++) if (mconns[s]?.open) { try { mconns[s].send({ t: 'seats', n: seatsN, seat: s, started: 1 }); } catch { } }
    tx({ t: 'sync', gid, moves: A.moves(), first: 0 });
    saveSession(); refresh(); syncButtons(); aiTick();
  }
  // host: when the side to move is an AI seat, the AI plays it (adapter.aiPlay plays the move on the page), then the move is sent
  function aiTick() {
    if (!multi || !host || !started || aiBusy || closed || !code || typeof A.aiPlay !== 'function') return;
    let t = null; try { t = A.turn(); } catch { return; }
    if (t === null || t === undefined) return;
    const s = seatOf(t);
    if (s < 1 || !aiSeats.has(s) || goneAt[s] && Date.now() - goneAt[s] < GRACE_MS) return;
    aiBusy = true; const g = gid;
    A.aiPlay(t, m => { aiBusy = false; if (g !== gid || closed) return; if (!(typeof m === 'number' && m >= 0)) return; if (aiSeats.has(s)) sendMove(m); else sendFor(m, 2); });
  }
  // host: a move the computer made for a person. to: 1 his time was up, 2 he came back while it was being made
  function sendFor(m, to) { const n = A.moves().length - 1; who[n] = 't'; tx({ t: 'move', gid, n, m, to }); saveSession(); syncButtons(); timerTick(); specTick(); aiTick(); }
  // host, three or four seats: nobody loses the game for the others by his clock. The computer makes that one move; who lets it happen TMO_MAX times gives up his seat
  function seatTimeout(w) {
    const s = w === 'h' ? 0 : +w.slice(1), g = gid, t = A.turn(), again = () => { clkKey = ''; tx({ t: 'sync', gid, moves: A.moves(), q: 1 }); };
    clk = null; view = null; if (aiBusy || typeof A.aiPlay !== 'function') return;
    aiBusy = true;
    A.aiPlay(t, m => {
      aiBusy = false; if (g !== gid || closed) return;
      if (!(typeof m === 'number' && m >= 0)) return again();
      A.notice?.(TXT_FOR); const id = s && ids.get(seatTok[s]); sendFor(m, 1);
      if (id && ++id.tmo >= TMO_MAX && mconns[s]) dropSeat(s, '시간 초과가 3번 쌓여 상대를 방에서 내보냈어요', 'time');
    });
  }
  const TXT_FOR = '시간이 다 돼서 컴퓨터가 대신 뒀어요', TXT_BACK = '자리를 비운 사이 컴퓨터가 대신 뒀어요';

  // Guest only: dial the host (one attempt at a time; the dial timer covers a hung attempt).
  function link() {
    if (host || closed || !code || refused || failed || !peer?.open) return;
    if (conn) {
      if (conn.open || Date.now() - dialAt < DIAL_MAX_MS) return;
      const stale = conn; conn = null; try { stale.close(); } catch {}   // a dial that never resolved: start over
    }
    const c = peer.connect(hostId(code), { reliable: true, serialization: 'json', metadata: spec ? { spec: true } : { k: token() } });
    conn = c; dialAt = Date.now(); wire(c);
    armDial(c);
  }
  // a dial gives up only when ICE has stopped progressing (or after DIAL_MAX_MS): a slow relay path is not restarted from scratch
  function armDial(c) {
    clearTimeout(dialTimer);
    dialTimer = setTimeout(() => {
      if (conn !== c || c.open) return; if (c.relaying) return armDial(c);      // the way through the server is being tried
      const ice = c.peerConnection?.iceConnectionState;      // connected: the path stands, only the channel on it is still opening
      const mute = c.peerConnection?.signalingState === 'have-local-offer';      // no answer at all: the call may have gone to the page the host has just reloaded, so it is made again soon
      if (Date.now() - dialAt < (mute ? Math.min(DIAL_MAX_MS, 5000 + 3000*attempts) : ice === 'new' || ice === 'checking' ? DIAL_MAX_MS : ice === 'connected' || ice === 'completed' ? OPEN_MAX_MS : 0)) return armDial(c);
      conn = null; try { c.close(); } catch {} onLost();
    }, 1000);
  }
  // ---------- who is on the link ----------
  // The room code, the token and the addresses pass through the signalling server, so anybody could take a place that is free for a moment. The first
  // link of a room therefore hands a secret over (host to guest, over the encrypted channel itself), and every later one has to show that it knows it:
  // an HMAC over a fresh number, the role and the fingerprints of both ends of this very channel, so it cannot be passed on by someone in the middle.
  // A side without the secret (an older page) is let in only as long as none was handed over.
  let key = '', keyed = false;      // keyed (host): the guest has said that it holds the secret
  const cands = new Set(), VET_MS = 8000;      // cands (host): links that still have to prove themselves, beside the one that stands
  const needProof = () => !!key && !spec && (!host || keyed && !multi) && !!crypto.subtle;      // three or four seats: see acceptSeat
  const prints = c => { if (c.bind) return c.bind; const f = d => /a=fingerprint:(\S+ \S+)/i.exec(d?.sdp || '')?.[1].toLowerCase() || '', p = c.peerConnection; return [f(p?.localDescription), f(p?.remoteDescription)].sort().join('|'); };
  async function proof(c, role, n, key0 = key) {
    const k = await crypto.subtle.importKey('raw', fairBytes(key0), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return fairHex(new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(['qqq', A.id, code, role, n, prints(c)].join('/')))));
  }
  function vetted(c) {
    clearTimeout(c.vetT);
    if (cands.delete(c)) { const old = conn; conn = c; try { old?.close(); } catch { } }
    if (conn !== c) return;
    c.ok = true; ready(c);
    for (const d of c.box.splice(0)) if (conn === c) onData(d);
  }
  function vet(c) {
    if (!needProof()) return vetted(c);
    c.nonce = rnd(); try { c.send({ t: 'who', n: c.nonce }); } catch { }
    c.vetT = setTimeout(() => refuse(c), VET_MS);
  }
  function refuse(c) {
    clearTimeout(c.vetT); cands.delete(c);
    const mine = conn === c; if (mine) conn = null;
    try { c.close(); } catch { }
    if (mine) { hint = TXT_DROP; if (host) refresh(); else missRetry(); }
  }
  async function vetMsg(c, d) {
    if (d.t === 'who') {
      if (c.told || typeof d.n !== 'string' || !/^[0-9a-f]{32}$/.test(d.n)) return;
      c.told = true; let p = ''; try { if (key) p = await proof(c, host ? 'h' : 'g', d.n); } catch { }
      try { c.send({ t: 'me', p }); } catch { }
      return;
    }
    if (!c.nonce || c.ok) return;
    let p = null; try { p = await proof(c, host ? 'g' : 'h', c.nonce); } catch { }
    if (c.ok) return;
    if (p && d.p === p) vetted(c); else refuse(c);
  }
  // Nobody sends this much in 10 s: what comes on top is not read, and a link that keeps pouring is cut. A whole move list costs more, it is played through.
  function tooMuch(c, d) {
    const now = Date.now(); if (!(now - c.from < 10000)) { c.from = now; c.sum = 0; }
    c.sum += d?.t === 'sync' ? 25 : 1; if (c.sum > 20000) { try { c.close(); } catch { } }
    return c.sum > 1000;
  }
  function wire(c) {
    c.box = []; c.ok = false;
    const live = () => conn === c || cands.has(c);
    c.on('open', () => {
      if (!live()) return;
      if (conn === c) { clearTimeout(dialTimer); lastSeen = Date.now(); }
      if (spec) { c.ok = true; attempts = 0; misses = 0; hint = ''; refresh(); return; }   // the host sends the position by itself
      vet(c);
    });
    c.on('data', d => {
      if (!live() || !d || typeof d !== 'object' || tooMuch(c, d)) return;
      if (d.t === 'who' || d.t === 'me') { vetMsg(c, d); return; }
      if (!c.ok) { if (c.box.length < 40) c.box.push(d); return; }
      lastSeen = Date.now(); onData(d);
    });
    // ICE reports 'disconnected' within seconds of a path dying but 'failed' only ~30 s later: probe at once and
    // drop the link if nothing answers, so the reconnect starts now instead of after the ICE timeout
    try {
      c.peerConnection?.addEventListener('iceconnectionstatechange', () => {
        if (conn !== c || multi || c.peerConnection.iceConnectionState !== 'disconnected') return;
        const t = Date.now(); tx({ t: 'p', q: 1, ...myPlace() });
        setTimeout(() => { if (conn === c && lastSeen < t && c.peerConnection?.iceConnectionState !== 'connected' && c.peerConnection?.iceConnectionState !== 'completed') dropLink(); }, ACK2_MS);
      });
    } catch {}
    c.on('close', () => { cands.delete(c); if (conn === c) { conn = null; onLost(); } });
    c.on('error', () => { cands.delete(c); if (conn === c) { conn = null; try { c.close(); } catch {} onLost(); } });
  }
  // the link stands and the other side is the right one: tell it where this side is
  function ready(c) {
    attempts = 0; misses = 0; hint = ''; lastSeen = Date.now(); if (askLost) hideAsk();
    relinked = true; linkAt = Date.now();
    away.asked = away.done = false; away.them = Math.min(away.them, AWAY_MS*3/4);      // back: some time is left for another break
    if (host && !pairTok && c.metadata?.k) pairTok = c.metadata.k;
    wasPaired = true; saveSession();
    if (document.body.classList.contains('setup') && (!multi || started)) sit();   // the other player is in: to the board
    refresh();
    if (host && !multi && !keyed && crypto.subtle) { key ||= rnd(32); saveSession(); tx({ t: 'key', k: key }); }
    tx(syncMsg());
    // guest: tell the host how much time was left when the link broke, so a host that lost its clock (reload) does not restart it
    if (!host && frozen) { if (frozen.gid === gid && frozen.n === A.moves().length) tx({ t: 'clock-r', gid, who: frozen.who, n: frozen.n, left: frozen.left | 0 }); frozen = null; }
    // the host tells the new guest whose clock is running; a turn goes on where it stood, also when a new link takes over from one that was still open
    if (host) {
      if (clk) clkSaved = { key: clkKey, left: Math.max(0, clk.end - Date.now()) };
      clk = null; clkKey = ''; timerTick();
      if (resignedGid === gid && resignedWhy === 'timeout' && !multi) tx({ t: 'timeout', gid, who: resignedBy === 'm' ? 'h' : 'g' });      // it may have got lost with the link
    }
  }
  // the whole game as this side has it; res: I have lost it in the meantime (the message about it may have got lost with the link)
  const myPlace = () => multi || sits === null ? {} : { gid, me: A.colors.indexOf(myColor()) };
  const syncMsg = more => ({ t: 'sync', gid, moves: A.moves(), first: firstSide, ...myPlace(), ...(resignedGid === gid && resignedBy === 'm' ? { res: resignedWhy || 'resign' } : {}), ...more });

  // ---------- the other side is gone in the middle of a game ----------
  // Both sides count, over the whole game and not per break, so that cutting the line buys nobody time to think. them: the other one was missing although my
  // own line was up (this page ran, the site and the signalling server answered). me: this page was gone or its line was down. After AWAY_MS the one who
  // waited may take the win or go on waiting; the one who was away that long himself never gets one: if nobody waits for him any more, he has lost.
  const AWAY_MS = 120000, AWAY_SLACK = 45000;
  const newAway = () => ({ gid, them: 0, me: 0, at: 0, asked: false, done: false });
  let away = newAway(), line = { ok: true, at: 0, busy: false };
  const played = () => Math.max(0, A.moves().length - (A.head || 0));      // without the room's settings that head the list
  const running = () => !!A?.moves && !!code && !closed && !spec && !multi && !alone && wasPaired && !up() && !isOver() && played() > 0;
  const lineUp = () => navigator.onLine !== false && line.ok && !!peer?.open && !peer.disconnected;
  function checkLine() {
    const now = Date.now(); if (line.busy || now - line.at < 8000) return;
    line.busy = true; line.at = now;
    const stop = new AbortController(), t = setTimeout(() => stop.abort(), 6000);
    fetch(SELF_SRC, { method: 'HEAD', cache: 'no-store', signal: stop.signal }).then(() => true, () => false).then(ok => { clearTimeout(t); line.busy = false; line.ok = ok; if (running()) refresh(); });
  }
  function awayTick() {
    const now = Date.now(), dt = away.at ? now - away.at : 0; if (away.gid !== gid) away = newAway();
    if (!running()) { away.at = 0; return; }
    away.at = now; checkLine();
    if (dt > 90000 || navigator.onLine === false || !line.ok) { away.me += dt; if (away.me >= AWAY_MS) away.them = 0; }      // a page that stood still, or no line
    else if (dt < 5000 && lineUp()) away.them += dt;      // a hidden tab's timers run late: such time counts for nobody
    if (away.me >= AWAY_MS) {      // I was the one who was away: whoever still waits for me is found at once
      if (away.them >= AWAY_SLACK) { markResigned('m', 'forfeit'); stayAlone('오래 자리를 비워서 졌어요 · 패배'); }
      return;
    }
    if (away.them < AWAY_MS || away.asked) return;
    away.asked = away.done = true; saveSession();
    bigAsk('상대가 2분 동안 돌아오지 않았어요', { icon: ICO.done, head: '승리로 끝내기', small: '이 판을 내 승리로 남겨요', run: () => { if (running() && forfeitWin()) stayAlone('상대가 돌아오지 않았어요 · 승리'); } },
      { icon: ICO.wait, head: '더 기다리기', small: '돌아오면 이어서 둬요', run() { away.them = 0; away.asked = false; } });
    askLost = true;
  }
  function dropLink() { const c = conn; if (!c) return; conn = null; try { c.close(); } catch {} onLost(); }
  function onLost() {
    if (!code) return;
    // guest: stop the countdown on the host's turn clock where it stands; the link coming back reports it (clock-r)
    if (!host && view && view.gid === gid) { frozen = { gid, who: view.who, n: A.moves().length, left: Math.max(0, view.end - Date.now()) }; view = null; }
    if (away.gid !== gid) away = newAway();
    if (!away.at) { away.at = lastSeen || Date.now(); line.at = 0; }
    if (!host && !refused) retryIn(); else refresh();
  }
  // schedule the next resume with backoff (1 s, 2 s, then 3 s); gives up after MAX_TRIES
  function retryIn() {
    clearTimeout(retryTimer);
    if (attempts >= MAX_TRIES) { failed = true; refresh(); return; }
    retryTimer = setTimeout(resume, Math.min(3000, 500 * 2 ** attempts++));
    refresh();
  }
  // the host has not registered its code yet: retry on a short fixed delay, not the backoff
  function missRetry() {
    clearTimeout(retryTimer);
    if (++misses > MISS_MAX) { failed = true; refresh(); return; }
    retryTimer = setTimeout(resume, MISS_MS);
    refresh();
  }
  // bring peer and link back to a usable state; idempotent
  function resume() {
    if (closed || !code || alone) return;
    if (!peer || peer.destroyed) { build(); refresh(); return; }
    if (peer.disconnected) {
      if (Date.now() - lastRecon > 3000) { lastRecon = Date.now(); try { peer.reconnect(); } catch {} }
      retryIn(); return;
    }
    if (peer.open) link();
    refresh();
  }
  // A hidden tab's timers and message handling run late, so silence while hidden says nothing about the link.
  function beat() {
    if (!up()) return;
    if (document.hidden || (multi && host)) {
      tx({ t: 'p' });
      if (!document.hidden && Date.now() - lastSeen > DEAD_MS) dropLink();
      return;
    }
    // Visible tab: ask for an answer. The other side answers from its message handler, which runs even in a
    // hidden tab (only its timers are throttled), so silence means the link is dead: drop it and reconnect.
    const c = conn, t = Date.now();
    tx({ t: 'p', q: 1, ...myPlace() });
    setTimeout(() => dropSilent(c, t), BEAT_WAIT_MS);
  }
  // back in the foreground / network back: probe a link that may have died while suspended
  function wake() {
    if (closed || !code || alone) return;
    if (up()) {
      const t = Date.now();
      tx({ t: 'p', q: 1, ...myPlace() });
      clearTimeout(probeTimer);
      probeTimer = setTimeout(() => { if (!document.hidden && up() && lastSeen < t && !(multi && host)) dropLink(); }, PROBE_MS);
    } else { attempts = 0; misses = 0; failed = false; }
    resume();
  }

  // ---------- game messages ----------
  function onData(d) { try { return take(d); } finally { align(); } }
  function take(d) {
    if (spec) return onSpecData(d);
    if (d.t === 'p') { if (d.q) tx({ t: 'p' }); if (clash(d)) tx(syncMsg({ q: 1 })); return; }
    if (d.t === 'full') { if (host || played()) dropLink(); else { refused = true; refresh(); } return; }
    if (d.t === 'key') { if (!host && /^[0-9a-f]{64}$/.test(d.k)) { key ||= d.k; if (key === d.k) { saveSession(); tx({ t: 'key-ok' }); } } return; }
    if (d.t === 'key-ok') { if (host && key && !multi) { keyed = true; saveSession(); } return; }
    if (d.t === 'seats') return onSeats(d);
    if (d.t === 'chat') {
      const got = chatUi && chatUi.model.receive(d.m, Date.now());
      if (got) {
        chatUi.refresh();
        if (window.OlPop && !got.e) window.OlPop.incoming(got);
      }
      return;
    }
    if (d.t === 'typing') { chatUi?.typing?.(); return; }   // the other side is typing a line (chat only, no game state)
    if (d.t === 'sync') return onSync(d);
    if (d.t === 'move') return onMove(d);
    if (d.t === 'rematch') { const again = theyRematch; theyRematch = true; if (again && !wantRematch) return; if (wantRematch) rematch(); else { A.notice?.('상대가 새 게임을 원해요 · 새 게임을 누르면 시작'); if (isOver()) askRematch(); } return; }
    if (d.t === 'undo') return onUndo(d);
    if (d.t === 'undo-r') return onUndoReply(d);
    if (d.t === 'resign') { if (d.gid === gid && !isOver()) { markResigned('t', 'resign'); A.notice?.('상대가 기권했어요 · 승리'); saveSession(); } return; }
    if (d.t === 'bye') { forfeitWin(); if (isOver() && !multi) stayAlone('상대가 방을 나갔어요'); else leave('상대가 방을 나갔어요'); return; }
    if (d.t === 'clock') return onClock(d);
    if (d.t === 'clock-r') return onClockR(d);
    if (d.t === 'timeout') return onTimeout(d);
    if (d.t === 'resume-ask') return onResumeAsk(d);
    if (d.t === 'resume-r') { if (d.gid === gid && pendingTO) onResumeReply(d.ok); return; }
    if (d.t === 'kick') {
      if (host) return;
      const text = d.tmo ? KICK_MSG : d.m || !isOver() ? '방장이 나를 방에서 내보냈어요' : KICK_MSG;
      if (forfeitWin()) stayAlone('방장이 나를 내보냈어요 · 승리'); else leave(text);      // out of a game that was not over: the host has given it up
      return;
    }
    if (d.t === 'rl') { if (d.gid === gid && typeof d.k === 'string') A.onRelay?.(d.k, d.d); return; }
  }

  // ---------- undo (both sides agree) and resign ----------
  // a draw has no winner's bar, and a record being looked at hides it: the game's own turn() says it as well (null: nobody moves any more)
  const isOver = () => {
    if (resignedGid === gid || document.querySelector('.seat-bar.won')) return true;
    if (!A.turn || !A.moves) return false;
    try { return A.moves().length > 0 && A.turn() == null; } catch { return false; }
  };
  // the game ends here: by = 'm' (this side lost) or 't' (this side won); the result is saved once, from this side's view
  function markResigned(by, why, quiet) {
    const first = resignedGid !== gid;
    resignedGid = gid; resignedBy = by; resignedWhy = why || ''; document.body.classList.add('ol-over');
    if (first && !quiet) saveResult(by, why);
    syncButtons();
  }
  function saveResult(by, why) {
    if (multi || !A.moves) return;
    const ms = A.moves();
    // A.record: how the page itself keeps a game, where the list here has more in it than moves (the room's rule first)
    if (ms.length) { try { const own = A.record?.(); if (own && !own.moves.length) return; window.Records?.save({ game: A.id, mode: 'online', you: myColor(), result: by === 't' ? 'win' : 'loss', reason: why || 'online', moveCount: (own || { moves: ms }).moves.length, moves: ms.slice(), durationSec: 0, ...own }); } catch { } }
  }
  // take back my last move (and their reply, if any): the game goes back to before my last move
  function undoPoint() {
    const ms = A.moves();
    let s = null; try { s = A.sides ? A.sides(ms) : null; } catch { s = null; }
    const me = myColor();
    for (let i = ms.length - 1; i >= 0; i--) {
      if (Array.isArray(s) ? s[i] === me : who[i] === 'm') return i;
    }
    return -1;
  }
  function applyUndo(n) {
    const ms = A.moves();
    if (n < 0 || n >= ms.length) return false;
    window.Records?.cut(n); A.load(ms.slice(0, n)); who = who.slice(0, n); restored = true;
    saveSession(); syncButtons();
    return true;
  }
  function requestUndo() {
    if (!up() || isOver()) return;
    const n = undoPoint();
    if (n < 0) { A.notice?.('물릴 내 수가 없어요'); return; }
    if (undoNo.has(undoKey(n))) { undoSay('이 수는 무르기를 이미 거절당했어요', '이 수에 대해서는 다시 요청할 수 없어요.'); return; }
    undoAsk = n;
    tx({ t: 'undo', gid, n });
    A.notice?.('무르기를 요청했어요 · 상대의 답을 기다리는 중');
    // no answer in time counts as a refusal (the requester is told, the move is not asked again)
    clearTimeout(undoT);
    const g = gid;
    undoT = setTimeout(() => {
      if (undoAsk !== n || g !== gid) return;
      undoAsk = -1; undoNo.add(undoKey(n));
      undoSay('무르기가 시간 안에 답을 받지 못했어요', '상대가 응답하지 않아 무르기가 취소됐어요. 이 수는 다시 요청할 수 없어요.');
      syncButtons();
    }, 30000);
    syncButtons();
  }
  function onUndo(d) {
    if (d.gid !== gid || !Number.isInteger(d.n) || d.n < 0 || d.n >= A.moves().length || d.n < (A.head || 0) || isOver() || undoDlg || undoNo.has('t' + undoKey(d.n))) { tx({ t: 'undo-r', gid: d.gid, n: d.n, ok: false }); return; }
    const all = A.moves(), back = all.length - d.n;
    let late = 0;
    const answer = ok => {
      clearTimeout(late); undoDlg = null;
      if (d.gid !== gid || A.moves().length !== all.length || isOver()) ok = false;      // not the position that was asked about any more
      if (ok) { undone = { gid, n: d.n, list: all }; applyUndo(d.n); A.notice?.('무르기를 받아줬어요'); } else undoNo.add('t' + undoKey(d.n));
      tx({ t: 'undo-r', gid: d.gid, n: d.n, ok: !!ok });
    };
    if (window.Fx?.ask) {
      undoDlg = window.Fx.ask({ title: '상대가 무르기를 요청했어요', body: `수락하면 마지막 ${back}수가 취소돼요.`, cancel: '거절', ok: '수락',
        confirm: () => answer(true), onCancel: () => answer(false) });
      const dlg = undoDlg, end = dlg.onclose; dlg.onclose = () => { end?.(); if (undoDlg) answer(false); };
      late = setTimeout(() => { if (undoDlg === dlg) { answer(false); try { dlg.close(); } catch { } } }, 25000);      // the one who asked gives up after 30 s: a yes later than that would leave two different boards
    } else answer(confirm('상대가 무르기를 요청했어요. 수락할까요?'));
  }
  function onUndoReply(d) {
    if (d.gid !== gid || undoAsk < 0 || d.n !== undoAsk) return;
    undoAsk = -1; clearTimeout(undoT);
    if (d.ok) { applyUndo(d.n); A.notice?.('상대가 무르기를 받아줬어요'); }
    else { undoNo.add(undoKey(d.n)); undoSay('상대가 무르기를 거절했어요', '이 수는 다시 요청할 수 없어요.'); }
    syncButtons();
  }
  // The other side left or dropped out of a game in progress: the side still here wins, and the game is saved as that win.
  function forfeitWin(why = 'forfeit') {
    if (!code || multi || isOver() || !A.moves) return false;
    if (!played()) return false;
    markResigned('t', why);
    saveSession();
    return true;
  }
  function resign() {
    if (isOver()) return;
    markResigned('m', 'resign');
    tx({ t: 'resign', gid });
    A.notice?.('기권했어요 · 패배');
    saveSession();
  }
  // online: 무르기 asks the other side, 새 게임 becomes 기권 while a game is running
  function syncButtons() {
    const ub = $('undoBtn'), nb = $('newBtn');
    const on = !closed && !!code;
    if (nb) {
      const res = inGame();
      const label = res ? '기권' : '새 게임';
      if (nb.textContent !== label) nb.textContent = label;
      nb.classList.toggle('ol-resign', res);
    }
    if (ub && on) {
      const n = up() && !multi && !isOver() && undoAsk < 0 ? undoPoint() : -1;
      const can = n >= 0 && !undoNo.has(undoKey(n));
      if (ub.disabled === can) ub.disabled = !can;
      ub.title = n >= 0 && undoNo.has(undoKey(n)) ? '이 수는 무르기를 거절당했어요' : '무르기';
    }
    const lv = $('olLeave');
    if (lv) lv.hidden = inGame();
  }
  function hookButtons() {
    const ub = $('undoBtn'), nb = $('newBtn');
    // document capture phase: runs before the page's own listeners on the buttons
    document.addEventListener('click', e => {
      if (closed || !code || !(e.target instanceof Element)) return;
      if (ub && e.target.closest('#undoBtn')) { e.stopImmediatePropagation(); e.preventDefault(); requestUndo(); return; }
      if (nb && e.target.closest('#newBtn') && nb.classList.contains('ol-resign')) {
        e.stopImmediatePropagation(); e.preventDefault();
        if (window.Fx?.ask) window.Fx.ask({ title: '기권할까요?', body: '이 판은 상대의 승리로 끝나요.', cancel: '계속 두기', ok: '기권', confirm: resign });
        else if (confirm('기권할까요?')) resign();
      }
    }, true);
    if (ub) {
      // the page disables 무르기 in online mode on every render: keep our state
      new MutationObserver(() => { if (!closed && code) syncButtons(); }).observe(ub, { attributes: true, attributeFilter: ['disabled'] });
    }
    setInterval(() => { if (!closed && code) { align(); syncButtons(); turnNotice(); } }, 500);
  }
  // the turn is shown as one pill in the online sheet (OlPop.setTurn), never as lines in the chat history
  let turnMine = false;
  function turnNotice() {
    let mine = false;
    if (A.turn && inGame()) {
      try { const t = A.turn(); if (t !== null && t !== undefined) mine = multi ? seatOf(t) === mySeat : t === myColor(); } catch { }
    }
    if (mine !== turnMine) { turnMine = mine; try { window.OlPop?.setTurn?.(mine); } catch { } }
  }
  // ---------- fair play ----------
  // Every list or move from the other side is replayed with this page's own engine before it is used (adapter.sides),
  // so a modified client cannot play illegal moves, move out of turn, take back its own moves or make moves for us.
  // Results are always computed locally from the replayed board, never taken from the other side.
  const MAX_MOVES = 3000;
  let restored = false;   // the first sync after (re)loading the page may hand back our own earlier moves
  // A rule-breaking list or move is never accepted, and whoever sends one in a running game has lost it: otherwise it would be the way out of a lost
  // game. Honest clients never trigger this (sides() replays the real rules).
  function foul(why) {
    if (cheat === gid) return;
    cheat = gid;
    const what = why === '수' ? '수를' : '기록을';
    if (!multi && forfeitWin('foul')) { if (host) tx({ t: 'kick' }); stayAlone(`상대가 규칙에 맞지 않는 ${what} 보냈어요 · 승리`); return; }
    if (host) return kick(`규칙에 맞지 않는 ${what} 보내서 상대를 내보냈어요`);
    leave(`방장이 규칙에 맞지 않는 ${what} 보내서 방을 나왔어요`);
  }
  let cheat = -1;   // gid of a game voided by a foul: its further moves are ignored
  // 'ok', or why the list is refused. base = our own trusted moves of this game.
  function check(list, base, allowMine) {
    if (!Array.isArray(list) || list.length > MAX_MOVES) return '기록';
    for (let i = base.length; i < list.length; i++) { const w = JSON.stringify(list[i]) || ''; if (w.length > 400 || /[<>]/.test(w)) return '수'; }   // no move looks like this, and nothing of it may reach the page
    if (!A.sides) return 'ok';   // page without the check: trust as before
    let s; try { s = A.sides(list); } catch { s = null; }
    if (!Array.isArray(s) || s.length !== list.length) return '수';
    const me = myColor();
    for (let i = 0; i < list.length; i++) {
      if (i < base.length) { if (JSON.stringify(base[i]) !== JSON.stringify(list[i])) return '기록'; }   // played moves never change
      else if (s[i] === me && !allowMine && i >= (A.head || 0)) return '수';   // only we make our moves
    }
    return 'ok';
  }
  // guest, three or four seats: the list that comes with a new link. While I was away the computer may have played for me, so my own moves may stand there; what I have
  // seen of the others stays as it was. Only a move of mine that did not arrive may be missing, or another one stand in its place.
  function trust(base, list) {
    let i = 0; while (i < base.length && i < list.length && JSON.stringify(base[i]) === JSON.stringify(list[i])) i++;
    if (i < base.length) { let s = null; try { s = A.sides ? A.sides(base) : null; } catch { } if (A.sides && s?.[i] !== myColor() || i === list.length && base.length > i + 1) return '기록'; }
    return check(list, base.slice(0, i), true);
  }
  let synced = false, handBack = false;   // synced: this room's first sync was taken; handBack: a saved game came with this page: if it could not be laid out, the other side may hand me my own moves
  function onSync(d) {
    if (!Number.isInteger(d.gid) || d.gid < 0 || d.gid > 1e6 || !Array.isArray(d.moves)) return;
    let mine = A.moves(); const theirs = d.moves, first = !host && (multi || !synced && !played());
    // who begins, and which game of the room this is, comes from the host once: later it would turn the sides round
    if (first && (d.first === 0 || d.first === 1) && d.first !== firstSide) {
      firstSide = d.first;
      if (d.gid <= gid) align();      // the host's choice changes which colour we play (a newer game seats us below)
      render();
    } else if (clash(d) && d.moves.length <= (A.head || 0)) { if (host) { tx(syncMsg()); return; } firstSide = d.first ? 1 : 0; align(); }
    mine = A.moves();
    const fresh = !restored && !mine.length && (multi || handBack);
    // a new game needs both sides; one that is running cannot be swept off the board
    if (d.gid > gid && !first && !(isOver() && wantRematch && d.gid === gid + 1)) {
      if (isOver()) { ahead = d.gid; if (!theyRematch) { theyRematch = true; askRematch(); } }
      else if (played()) foul('기록');
      return;
    }
    synced = true;
    if (d.gid > gid) {
      hideAsk(); wantRematch = theyRematch = false; gid = d.gid; who = []; undoAsk = -1; undone = null; document.body.classList.remove('ol-over');
      sit();   // gid first: our colour depends on it
      render();
      const r = multi && relinked ? trust(seen?.gid === gid ? seen.moves : [], theirs) : check(theirs, [], fresh); relinked = false; seen = null;
      if (r !== 'ok') { foul(r); return; }
      A.load(theirs); restored = true;
    } else if (d.gid === gid && cheat !== gid && multi && relinked) {
      relinked = false; const base = seen?.gid === gid && !mine.length ? seen.moves : mine, n = theirs.length, r = trust(base, theirs); seen = null;
      if (r !== 'ok') return foul(r);
      if (n < mine.length) tx({ t: 'move', gid, n, m: mine[n] });      // my last move had not arrived
      else if (n > mine.length || !sameStart(mine, theirs)) { let s = null; try { s = A.sides?.(theirs); } catch { } const his = s && base.length && theirs.some((m, k) => s[k] === myColor() && JSON.stringify(m) !== JSON.stringify(base[k])); A.load(theirs); if (his) A.notice?.(TXT_BACK); }
      restored = true;
    } else if (d.gid === gid && cheat !== gid) {
      if (sameStart(mine, theirs)) {
        if (theirs.length > mine.length) {
          // I said yes to an undo and the answer got lost with the link: for the other side nothing was taken back
          const same = undone && undone.gid === gid && undone.n === mine.length && JSON.stringify(undone.list) === JSON.stringify(theirs); undone = null;
          const r = same ? 'ok' : check(theirs, mine, fresh);
          if (r !== 'ok') return foul(r);
          if (same) window.Records?.undos.pop();
          A.load(theirs);
        }
        restored = true;
      } else if (fresh) {
        const r = check(theirs, [], true);
        if (r !== 'ok') return foul(r);
        A.load(theirs); restored = true;
      } else if (!d.force) tx(syncMsg({ force: true }));   // our played moves are the reference; theirs must match
      else foul('기록');   // they insist on a history that rewrites moves already played
    }
    if (d.gid === gid && d.res && played() && !isOver() && !multi) {
      markResigned('t', d.res === 'timeout' ? 'timeout' : 'resign');
      A.notice?.(d.res === 'timeout' ? '상대가 시간 초과로 졌어요 · 승리' : '상대가 기권했어요 · 승리');
    }
    if (d.q) tx(syncMsg());
    saveSession(); syncButtons();
  }
  function onMove(d) {
    tx({ t: 'p' });   // receipt: tells the sender its link is alive (see watchAck)
    if (d.gid !== gid || cheat === gid) return;
    const ms = A.moves();
    if (multi && d.to && (d.n === ms.length || d.n === ms.length - 1)) {      // the computer moved for somebody; d.n of a move I have just made: it came too late
      const base = ms.slice(0, d.n), list = base.concat([d.m]), r = check(list, base, true); if (r !== 'ok') return foul(r);
      const mine = !A.sides || A.sides(list)[d.n] === myColor(), took = turn.at && turn.key === gid + ':' + d.n + ':' + myWho() ? Date.now() - turn.at : turn.last;
      if (JSON.stringify(ms[d.n]) === JSON.stringify(d.m)) return;
      if (!mine && d.n < ms.length) return foul('기록');
      // my time cannot be up when by my own count the turn was far shorter
      if (mine && (d.to === 1 ? took < TURN_MS - EARLY_MS : Date.now() - linkAt > 15000)) { cheat = gid; leave('방장이 시간을 속여서 방을 나왔어요'); return; }
      if (d.n < ms.length) A.load(list); else A.play(d.m);
      who[d.n] = 't'; if (mine) A.notice?.(d.to === 1 ? TXT_FOR : TXT_BACK); saveSession(); syncButtons(); timerTick(); return;
    }
    if (d.n === ms.length) {
      const r = check(ms.concat([d.m]), ms, false);
      if (r !== 'ok') return foul(r);
      if (A.play(d.m)) { who[ms.length] = 't'; saveSession(); syncButtons(); timerTick(); specTick(); return; }
    }
    tx(syncMsg({ q: 1 }));    // missing or diverged: ask for / send the full list
  }
  let ahead = 0;      // the other side has begun a new game already (its gid) and waits for my yes
  function rematch() {
    const q = ahead ? { q: 1 } : {};
    hideAsk(); gid = Math.max(gid + 1, ahead); ahead = 0; wantRematch = theyRematch = false; who = []; undoAsk = -1; undone = null;
    document.body.classList.remove('ol-over');
    sit();
    if (multi && host) for (let s = 1; s < seatsN; s++) if (!mconns[s]?.open) { seatTok[s] = ''; goneAt[s] = 0; aiSeats.add(s); }      // a new game: nobody's seat is kept any longer
    saveSession();
    tx({ t: 'sync', gid, moves: multi ? A.moves() : [], first: firstSide, ...myPlace(), ...q });
    render();
    aiTick();   // multi-seat: the AI seats start the new game (no-op in 2-seat rooms)
  }

  // ---------- the questions about a new game: always the same big card (ui.js), a plain dialog on pages without it ----------
  const ICO = { again: '<path d="M4.5 12a7.5 7.5 0 1 1 2.3 5.4"/><path d="M4 20v-4.5h4.5"/>', done: '<path d="M5 12.500l4.500 4.500L19 7.500"/>', wait: '<circle cx="12" cy="12" r="8"/><path d="M12 7.500V12l3 2"/>', out: '<path d="M10 4.500H6.500a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H10M14.500 8l4 4-4 4M18 12H9.500"/>' };
  let askDlg = null, askLost = false;      // askLost: the question is about a link that is down
  function hideAsk() { const d = askDlg; askDlg = null; askLost = false; try { d?.close(); } catch { } }
  function bigAsk(title, first, second, text) {
    hideAsk();
    if (window.UI?.menu) askDlg = window.UI.menu(title, [{ blue: true, ...first }, second], text);
    else if (window.Fx?.ask) askDlg = window.Fx.ask({ title: T(title), body: T(first.small), cancel: T(second.head), ok: T(first.head), confirm: first.run, onCancel: second.run });
  }
  const OUT = { icon: ICO.out, head: '방 나가기', small: '온라인 첫 화면으로 가요', run: () => leaveRoom() };
  const askRematch = () => bigAsk('상대가 한 판 더 하자고 해요', { icon: ICO.again, head: '새 게임', small: '바로 시작해요', run: () => requestRematch() }, OUT);
  // the page's 새 게임 button in online mode
  function requestRematch() {
    if (multi && host) { if (!started) startMulti(); else rematch(); return; }
    if (alone) return leaveRoom();
    if (!up()) {
      const mine = !lineUp(), out = running() && !away.done ? { ...OUT, small: mine ? '지금 나가면 져요' : '지금 나가면 승패 없이 끝나요' } : OUT;
      bigAsk(mine ? '내 인터넷이 끊겼어요' : '상대와 연결이 끊겼어요', { icon: ICO.wait, head: '기다리기', small: '다시 연결되면 이어서 해요', run() { } }, out); askLost = true;
      return;
    }
    if (inGame()) return;
    wantRematch = true; tx({ t: 'rematch' });
    if (theyRematch) return rematch();
    A.notice?.('새 게임 요청을 보냈어요 · 상대가 수락하면 시작');
    bigAsk('새 게임을 요청했어요', { icon: ICO.wait, head: '기다리기', small: '상대가 수락하면 바로 시작해요', run() { } }, OUT);
  }

  // ---------- spectators ----------
  const specMsg = () => ({ t: 'sp', gid, moves: A.moves(), first: firstSide, over: isOver(), paired: up() });
  let specWait = 0;      // asked for a place, not in yet
  function addSpec(c) {
    if (specs.size + specWait >= 12) { c.on('open', () => { try { c.send({ t: 'full' }); } catch { } setTimeout(() => { try { c.close(); } catch { } }, 300); }); return; }
    let late = 0; const seated = () => { if (late) { clearTimeout(late); late = 0; specWait--; } };
    specWait++; late = setTimeout(() => { seated(); try { c.close(); } catch { } }, 30000);
    c.on('open', () => { if (!late) return; seated(); specs.add(c); try { c.send(specMsg()); } catch { } });
    c.on('data', d => { if (!tooMuch(c, d) && d && d.t === 'p') { try { c.send({ t: 'p' }); } catch { } } });   // keeps their link alive; nothing else they send is read
    const gone = () => { seated(); specs.delete(c); };
    c.on('close', gone); c.on('error', gone);
  }
  // host: push the position to the spectators whenever it changed
  function specTick() {
    if (!specs.size || !A) return;
    const sig = gid + ':' + A.moves().length + ':' + (isOver() ? 1 : 0) + ':' + (up() ? 1 : 0);
    if (sig === specSig) return;
    specSig = sig;
    const msg = specMsg();
    for (const sc of specs) { try { sc.send(msg); } catch { } }
  }
  // spectator: show what the host says (display only)
  function onSpecData(d) {
    if (d.t === 'full') { refused = true; hint = '관전 인원이 가득 찼어요'; refresh(); return; }
    if (d.t !== 'sp' || !Array.isArray(d.moves) || d.moves.length > MAX_MOVES || !Number.isInteger(d.gid) || d.gid < 0 || /[<>]/.test(JSON.stringify(d.moves))) return;
    const mine = A.moves(), more = d.moves.length - mine.length;
    if (d.gid !== gid || more < 0 || !sameStart(mine, d.moves)) { gid = d.gid; A.enter(A.colors[0]); A.load(d.moves); }
    else if (more === 1) { if (!A.play(d.moves[mine.length])) { A.enter(A.colors[0]); A.load(d.moves); } }
    else if (more > 1) A.load(d.moves);
    A.notice?.(d.over ? '대국이 끝났어요' : d.paired ? '관전 중' : '상대가 다시 연결하는 중');
  }

  // ---------- turn clock ----------
  // The host decides. When a turn starts it gets TURN_MS; when that runs out the side to move forfeits
  // (no game has an automatic move, so there is no auto-play). A guest that times out TMO_MAX times in one
  // room session is removed from the room. Clients only show the countdown from the host's {t:'clock'} messages.
  // Needs adapter.turn(); without it the clock is not shown and nothing is enforced.
  const TURN_MS = 90000, TMO_MAX = 3;   // counted per room session: a forfeit ends its game, so one game can hold only one
  const NO_LEAVE = '게임 중에는 방을 나갈 수 없어요 · 기권으로 끝내 주세요';
  const KICK_MSG = '시간 초과가 3번 쌓여 방에서 나갔어요';
  let clk = null, clkKey = '', view = null, tmo = { h: 0, g: 0 }, clockBar = null;
  let clkSaved = null;   // { key, left }: time left on a turn whose clock was stopped (link lost, page reloaded); a link coming back continues it instead of restarting at TURN_MS
  // a room game is running: connected, not over, and past the setup card
  const inGame = () => !spec && !!code && !closed && up() && !isOver() && !document.body.classList.contains('setup');
  // 'h' or 'g': the side to move (host or guest); null when over or unknown
  function turnWho() {
    if (!A.turn || !up() || isOver()) return null;
    let t; try { t = A.turn(); } catch { return null; }
    if (t === null || t === undefined) return null;
    // three or four seats: 's1' … 's3' for the guests; the computer's seats have no clock (only the host knows which they are)
    if (multi) { const s = seatOf(t); return s === 0 ? 'h' : s < 0 || host && aiSeats.has(s) ? null : 's' + s; }
    return (t === myColor()) === host ? 'h' : 'g';
  }
  const myWho = () => host ? 'h' : multi ? 's' + mySeat : 'g';
  // Guest: its own count of the running turn, so that the host cannot call its time early nor stand still for ever. at: when the turn
  // began here (0: not seen), open: how long the link has been up in it, last: how long my turn before this one took. The slack is for a slow link, and for a host in a hidden tab,
  // whose timers run once a minute.
  const EARLY_MS = 15000, LATE_MS = 75000;
  let turn = { key: '', at: 0, open: 0, seen: 0 };
  function watchTurn() {
    if (host || spec || closed || !code || !up()) { turn.seen = 0; return; }
    const who = turnWho(), key = who ? gid + ':' + A.moves().length + ':' + who : '', now = Date.now();
    if (key !== turn.key) { turn = { key, at: now, open: 0, seen: now, last: turn.at && turn.key.endsWith(':' + myWho()) ? now - turn.at : undefined }; return; }
    if (who) { turn.open += Math.min(2000, turn.seen ? now - turn.seen : 0); turn.seen = now; }
    if (who === 'h' && !multi && turn.open > TURN_MS + LATE_MS) { endTimeout('t'); A.notice?.('상대가 시간 초과로 졌어요 · 승리'); saveSession(); syncButtons(); }
  }
  // the loser's side as markResigned names it on this page ('m' = me)
  const loserBy = who => (who === (host ? 'h' : 'g') ? 'm' : 't');
  function clearClock() { clk = null; clkKey = ''; view = null; tmo = { h: 0, g: 0 }; }
  function timerTick() {
    watchTurn(); awayTick();
    if (!host || closed || !code) return;
    if (multi) aiTick();      // a seat kept for somebody: his time to come back may be over
    if (!up()) { if (clk) clkSaved = { key: clkKey, left: Math.max(0, clk.end - Date.now()) }; clearClock(); return; }
    const who = turnWho();
    const key = who ? gid + ':' + A.moves().length + ':' + who : '';
    if (key !== clkKey) {
      clkKey = key;
      const left = who ? (clkSaved && clkSaved.key === key ? clkSaved.left : TURN_MS) : 0;
      if (who || !multi) clkSaved = null;
      clk = who ? { gid, who, end: Date.now() + left } : null;
      view = clk ? { gid, who, end: clk.end } : null;
      tx({ t: 'clock', gid, who: who || 0, left });
    }
    if (clk && Date.now() >= clk.end + (multi && clk.who !== 'h' ? 3000 : 0)) (multi ? seatTimeout : timeout)(clk.who);      // a guest's last move may still be on its way
  }
  // host: the side to move ran out of time
  function timeout(who) {
    clk = null; clkKey = ''; view = null;
    tmo[who]++;
    endTimeout(loserBy(who));
    tx({ t: 'timeout', gid, who });
    A.notice?.(who === 'h' ? '시간 초과 · 패배' : '상대가 시간 초과로 졌어요 · 승리');
    if (who === 'g' && tmo.g >= TMO_MAX && !multi) return kick();
    saveSession(); syncButtons();
  }
  // A clock timeout ends the game but is saved only once it is final: the loser may ask the winner to continue.
  // pendingTO = { gid, by } (by as markResigned names it on this page)
  let pendingTO = null, resumeDlg = null;
  function endTimeout(by) {
    markResigned(by, 'timeout', true);
    pendingTO = { gid, by, asked: false };
    if (by === 'm') askResume();
  }
  // the loser asks the winner to continue from the timed-out turn; if not, the game can be saved to continue later
  function askResume() {
    if (!up() || !window.Fx?.ask) { closePending(true); return; }
    const save = () => {
      const d = window.Fx.ask({ title: '이어저장할까요?', body: '결과를 정하지 않고 판을 저장해요. 나중에 같은 방에서 이어할 수 있어요.', cancel: '넘어가기', ok: '저장',
        confirm: () => { if (resumeDlg === d) resumeDlg = null; holdGame(); },
        onCancel: () => { if (resumeDlg === d) resumeDlg = null; closePending(true); } });
      resumeDlg = d;
      const endD = d.onclose; d.onclose = () => { endD?.(); if (resumeDlg === d) { resumeDlg = null; closePending(true); } };
    };
    const ask = window.Fx.ask({ title: '시간 초과로 졌어요', body: '상대가 허락하면 이 판을 이어서 둘 수 있어요.', cancel: '다음', ok: '이어하기 요청',
      confirm: () => { if (resumeDlg === ask) resumeDlg = null; if (pendingTO) { pendingTO.asked = true; tx({ t: 'resume-ask', gid }); A.notice?.('이어하기를 요청했어요 · 상대의 답을 기다리는 중'); } },
      onCancel: () => { if (resumeDlg === ask) resumeDlg = null; save(); } });
    resumeDlg = ask;
    const endA = ask.onclose; ask.onclose = () => { endA?.(); if (resumeDlg === ask) { resumeDlg = null; closePending(true); } };
  }
  // save the unfinished game without a result (both sides hold their own copy and leave the room quietly)
  function holdGame(quiet) {
    const p = pendingTO; pendingTO = null;
    if (!p || p.gid !== gid) return;
    try {
      localStorage.setItem(HELD_KEY, JSON.stringify({ g: A.id, code, host, gid, first: firstSide, pair: pairTok, paired: wasPaired, pub: isPublic,
        moves: A.moves(), undos: window.Records?.undos, who, seats: seatsN, started, t: Date.now(), key, keyed, tok, synced }));
    } catch { }
    if (!quiet) tx({ t: 'resume-r', gid, ok: 'hold' });
    leave('이어저장했어요 · 나중에 이어할 수 있어요');
  }
  // online page open: offer the saved game (both players press 이어하기 to rejoin the same room)
  function offerHeld(h) {
    if (!window.Fx?.ask) return;
    window.Fx.ask({ title: '이어저장된 게임이 있어요', body: `방 ${h.code} · ${h.moves.length}수. 상대도 이어하기를 누르면 이어서 둬요.`, cancel: '나중에', ok: '이어하기',
      confirm: () => {
        try { localStorage.removeItem(HELD_KEY); } catch { }
        const ses = Object.assign({}, h, { t: Date.now() });
        try { sessionStorage.setItem(SKEY, JSON.stringify(ses)); } catch { }
        open(true); start(!!h.host, h.code, ses);
      } });
  }
  // the answer to my request to go on. Only what I asked for counts: a loser cannot make the game go on, nor rub the result out, without the winner
  function onResumeReply(ok) {
    const lost = pendingTO.by === 'm';
    if (ok === true) { if (lost && pendingTO.asked) resumeGame(); return; }
    if (ok !== 'hold') { closePending(false); return; }
    if (lost || pendingTO.held) return;
    pendingTO.held = true;
    const g = gid, no = () => { if (pendingTO?.gid === g) stayAlone('상대가 방을 나갔어요'); };
    if (!window.Fx?.ask) return no();
    const d = resumeDlg = window.Fx.ask({ title: '상대가 이어저장을 원해요', body: '수락하면 결과를 정하지 않고 판을 저장해요. 거절하면 내 승리로 끝나요.', cancel: '거절', ok: '수락',
      confirm: () => { if (resumeDlg === d) resumeDlg = null; holdGame(true); }, onCancel: () => { if (resumeDlg === d) resumeDlg = null; no(); } });
    const end = d.onclose; d.onclose = () => { end?.(); if (resumeDlg === d) { resumeDlg = null; no(); } };
  }
  // the winner gets the request
  function onResumeAsk(d) {
    if (d.gid !== gid || !pendingTO || pendingTO.by !== 't') { tx({ t: 'resume-r', gid: d.gid, ok: false }); return; }
    if (pendingTO.asked) return;      // one question
    pendingTO.asked = true;
    const answer = ok => {
      resumeDlg = null;
      if (ok && pendingTO && pendingTO.gid === gid) { tx({ t: 'resume-r', gid, ok: true }); resumeGame(); }
      else closePending(true);
    };
    if (window.Fx?.ask) {
      resumeDlg = window.Fx.ask({ title: '상대가 이어하기를 요청했어요', body: '수락하면 시간 초과된 턴부터 판이 이어져요.', cancel: '거절', ok: '수락',
        confirm: () => answer(true), onCancel: () => answer(false) });
      const end = resumeDlg.onclose; resumeDlg.onclose = () => { end?.(); if (resumeDlg) answer(false); };
    } else answer(confirm('상대가 이어하기를 요청했어요. 수락할까요?'));
  }
  // the game goes on: the turn clock restarts for the side to move (host sends a fresh clock on its next tick)
  function resumeGame() {
    pendingTO = null; resignedGid = -1; resignedBy = ''; clk = null; clkKey = ''; view = null; turn = { key: '', at: 0, open: 0, seen: 0 };
    document.body.classList.remove('ol-over');
    saveSession(); syncButtons(); timerTick();
    A.notice?.('이어서 둬요');
  }
  // the timeout is final: save the result, and tell the other side unless it already knows
  function closePending(tell) {
    const p = pendingTO; pendingTO = null;
    if (!p) return;
    if (tell && up() && p.gid === gid) tx({ t: 'resume-r', gid, ok: false });
    if (p.gid === gid) saveResult(p.by, 'timeout');
  }
  // host: remove the guest and reopen the room; the next guest starts a fresh game
  function kick(msg) {
    const c = conn;
    tx({ t: 'kick' });
    conn = null; pairTok = ''; wasPaired = false; key = ''; keyed = false;
    setTimeout(() => { try { c?.close(); } catch { } }, 300);
    closePending(false);
    gid++; resolveFirst(); wantRematch = theyRematch = false; who = []; undoAsk = -1; resignedGid = -1; resignedBy = '';
    document.body.classList.remove('ol-over');
    sit(true);
    clearClock();
    A.notice?.(msg || '시간 초과가 3번 쌓여 상대를 방에서 내보냈어요');
    refresh(); saveSession(); syncButtons();
  }
  let frozen = null;   // guest: { gid, who, n, left } the host's clock as it stood when the link broke
  // host: the guest reports the time left on the running turn. Only a report about the guest's own turn counts (a guest
  // could otherwise shorten the host's time), and it can only lower what the host holds, never raise it.
  function onClockR(d) {
    if (!host || multi || d.gid !== gid || d.who !== 'g' || d.n !== A.moves().length) return;
    const left = Math.max(0, Math.min(TURN_MS, Number(d.left) || 0)), key = gid + ':' + d.n + ':g';
    if (clk && clkKey === key) {
      const mine = clk.end - Date.now();
      if (left < mine) { clk.end = Date.now() + left; view = { gid, who: 'g', end: clk.end }; tx({ t: 'clock', gid, who: 'g', left }); }
    } else if (!clkSaved || clkSaved.key !== key || left < clkSaved.left) clkSaved = { key, left };
  }
  // guest: host's clock (who = 0 clears it)
  function onClock(d) {
    if (host || d.gid !== gid) return;
    view = d.who ? { gid, who: d.who, end: Date.now() + (d.left | 0) } : null;
  }
  // guest: the host reports a timeout forfeit
  function onTimeout(d) {
    if (host || multi || d.gid !== gid || isOver()) return;
    // my time is up, although by my own count the turn (or the one I have just ended) was far shorter: not true
    const took = turn.key === gid + ':' + A.moves().length + ':g' && turn.at ? Date.now() - turn.at : turn.last;
    if (d.who === 'g' && !multi && took < TURN_MS - EARLY_MS) { cheat = gid; if (forfeitWin()) stayAlone('방장이 시간을 속였어요 · 승리'); else leave('방장이 시간을 속여서 방을 나왔어요'); return; }
    endTimeout(loserBy(d.who));
    A.notice?.(d.who === 'g' ? '시간 초과로 졌어요 · 패배' : '상대가 시간 초과로 졌어요 · 승리');
    saveSession(); syncButtons();
  }
  // draws the countdown bar inside the seat bar of the side to move (games mark it with .seat-bar.active)
  // Urgency is shown in three steps (under 15 s, 8 s, 4 s): a red edge that always touches the screen border,
  // a heartbeat that gets faster, and a shaking, larger number. Nothing here moves the red away from the border.
  let urgentEl = null;
  function urgentLayer() {
    if (!urgentEl) {
      urgentEl = document.createElement('div'); urgentEl.className = 'ol-urgent'; urgentEl.dataset.lv = '0';
      urgentEl.innerHTML = '<div class="ol-urgent-glow"></div><div class="ol-urgent-rim"></div>';
      document.body.appendChild(urgentEl);
    }
    return urgentEl;
  }
  const fmtLeft = ms => ms < 10000 ? (ms / 1000).toFixed(1) : ms < 60000 ? String(Math.ceil(ms / 1000)) : Math.floor(Math.ceil(ms / 1000) / 60) + ':' + String(Math.ceil(ms / 1000) % 60).padStart(2, '0');
  let lastBuzz = -1;
  function paintClock() {
    const v = view && view.gid === gid && inGame() ? view : null;
    const seat = v ? document.querySelector('.seat-bar.active') : null;
    if (!seat) { clockBar?.remove(); clockBar = null; if (urgentEl) urgentEl.dataset.lv = '0'; lastBuzz = -1; return; }
    if (clockBar && clockBar.parentNode !== seat) { clockBar.remove(); clockBar = null; }   // the game redrew its seat bar
    if (!clockBar) {
      clockBar = document.createElement('div'); clockBar.className = 'ol-clock';
      clockBar.innerHTML = '<u><i></i></u><b></b>';
      if (getComputedStyle(seat).position === 'static') seat.style.position = 'relative';
      seat.appendChild(clockBar);
    }
    const left = Math.max(0, v.end - Date.now());
    clockBar.querySelector('i').style.width = (left / TURN_MS * 100).toFixed(1) + '%';
    clockBar.lastChild.textContent = fmtLeft(left);
    const lv = left < 5000 ? 3 : left < 10000 ? 2 : left < 20000 ? 1 : 0;
    clockBar.classList.toggle('low', lv > 0);
    clockBar.dataset.lv = String(lv);
    urgentLayer().dataset.lv = String(lv);
    // a short buzz on a phone once a second in the last 5 s (only when this side is the one to move)
    const sec = Math.ceil(left / 1000);
    if (lv > 0 && left < 5000 && sec !== lastBuzz) { lastBuzz = sec; if (v.who === (host ? 'h' : 'g')) try { navigator.vibrate?.(25); } catch { } }
  }

  // ---------- commit-reveal for hidden information (pure; no DOM) ----------
  // Host, at deal: seed = fairSeed().seed (secret, 32 bytes), salt (16 bytes); publish commit = fairCommit(seed, salt).
  // Host deals with OneCardGame(fairRng(seed)) (any engine that takes a rand() works the same way).
  // At reveal (game end or when a hand is shown): send seed + salt; the guest checks fairVerify(commit, seed, salt)
  // and replays the deal with fairRng(seed). A wrong or changed seed fails verification.
  /* BEGIN FAIR */
  const FAIR_HEX = /^[0-9a-f]+$/;
  const SEED_HEX = 64, SALT_HEX = 32, COMMIT_HEX = 64;   // 32-byte seed, 16-byte salt, sha256 digest
  const fairBytes = h => { const b = new Uint8Array(h.length / 2); for (let i = 0; i < b.length; i++) b[i] = parseInt(h.substr(i * 2, 2), 16); return b; };
  const fairHex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  const fairOk = (h, n) => typeof h === 'string' && h.length === n && FAIR_HEX.test(h);
  function fairSeed() {
    const s = new Uint8Array(32), t = new Uint8Array(16);
    crypto.getRandomValues(s); crypto.getRandomValues(t);
    return { seed: fairHex(s), salt: fairHex(t) };
  }
  async function fairCommit(seed, salt) {
    if (!fairOk(seed, SEED_HEX) || !fairOk(salt, SALT_HEX)) throw new Error('fair: bad seed or salt');
    const a = fairBytes(seed), b = fairBytes(salt), m = new Uint8Array(a.length + b.length);
    m.set(a); m.set(b, a.length);
    return fairHex(new Uint8Array(await crypto.subtle.digest('SHA-256', m)));
  }
  async function fairVerify(commit, seed, salt) {
    if (!fairOk(commit, COMMIT_HEX)) return false;
    try { return (await fairCommit(seed, salt)) === commit; } catch { return false; }
  }
  // xoshiro128** seeded from the 32-byte seed: the same seed gives the same sequence on every client, values in [0, 1)
  function fairRng(seed) {
    if (!fairOk(seed, SEED_HEX)) throw new Error('fair: bad seed');
    const b = fairBytes(seed), s = new Uint32Array(4);
    for (let i = 0; i < 32; i++) s[i & 3] = Math.imul(s[i & 3] ^ b[i], 0x01000193) + i + 1;
    if (!(s[0] | s[1] | s[2] | s[3])) s[0] = 1;
    const rotl = (x, k) => (x << k) | (x >>> (32 - k));
    const next = () => {
      const r = Math.imul(rotl(Math.imul(s[1], 5), 7), 9) >>> 0;
      const t = s[1] << 9;
      s[2] ^= s[0]; s[3] ^= s[1]; s[1] ^= s[2]; s[0] ^= s[3]; s[2] ^= t; s[3] = rotl(s[3], 11);
      return r / 4294967296;
    };
    for (let i = 0; i < 16; i++) next();   // warm-up: every seed byte reaches every state word before the first deal
    return next;
  }
  const FAIR = { seed: fairSeed, commit: fairCommit, verify: fairVerify, rng: fairRng };
  /* END FAIR */

  window.Online = {
    fair: FAIR,
    mount(adapter) {
      A = adapter; ui(); render(); hookButtons();
      if (!window.UI) extras();
      // Count this tab as online even when it is playing the AI, without delaying the board.
      (window.Fx?.calm || (f => setTimeout(f, 700)))(() => loadLobby().then(L => { if (L) L.auto(A.id); }));
      document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
      addEventListener('online', () => { attempts = 0; failed = false; if (code && !closed) try { peer?.renew?.(); } catch { } wake(); });
      addEventListener('offline', () => dropLink());
      let ses = loadSession(); const r = new URLSearchParams(location.search).get('room');
      // a finished game is not gone back into, only a reload stays with it
      if (ses?.over && performance.getEntriesByType?.('navigation')[0]?.type !== 'reload') { clearSession(); ses = null; }
      let held = null; try { held = JSON.parse(localStorage.getItem(HELD_KEY) || 'null'); } catch { }
      if (held && (held.g !== A.id || Date.now() - held.t > HELD_MS)) held = null;
      if (held && !ses && !r) setTimeout(() => { if (!code) offerHeld(held); }, 900);
      if (ses) { open(true); start(!!ses.host, ses.code, ses); }
      else if (r && /^[A-Z0-9]{4}$/i.test(r)) { open(true); start(false, r.toUpperCase(), null, new URLSearchParams(location.search).get('watch') === '1'); }
      // keep the session fresh (it expires after a few hours without use)
      setInterval(saveSession, 30000);
      addEventListener('pagehide', () => { closePending(true); saveSession(); });      // a result still open when the page goes is final
      setInterval(timerTick, 1000);
      setInterval(paintClock, 200);
    },
    // page-defined side channel (e.g. the commit-reveal deal handshake): k = short key, d = JSON data; peer gets adapter.onRelay(k, d)
    relay(k, d) { if (up()) tx({ t: 'rl', gid, k, d }); return up(); },
    get host() { return !!host; },
    get watchers() { return specs.size; },
    get watching() { return spec; },
    get gid() { return gid; },
    get active() { return !closed; },
    get alone() { return alone; },      // the game is over and the other side has left
    leave: leaveRoom,
    get connected() { return up() || (multi && host && started); },
    get status() { return statusText; },
    sent(m) { sendMove(m); },   // not connected: kept in the move list, sent by sync on reconnect
    get seatCount() { return seatsN; },
    get multi() { return multi; },
    get inRoom() { return !!code && !closed; },
    requestRematch,
  };
})();
