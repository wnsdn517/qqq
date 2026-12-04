// Shared online play for the board games (2 players, direct WebRTC via PeerJS).
//
// A game page calls Online.mount(adapter) once:
//   adapter = {
//     id:        'reversi'                     // room namespace
//     colors:    [first, second]               // the two side values used by the game
//     colorName: c => '흑'                      // label for a side
//     enter(myColor)  // switch the page into online mode with me playing myColor and start a fresh game
//     leave()         // back to the normal (AI) mode
//     load(moves)     // reset to the start and replay these moves without animation
//     play(move)      // apply one move (returns true if legal)
//     moves()         // the moves played so far
//   }
// and calls Online.sent(move) right after the local player's move was played.
// The host plays the first colour in the first game; colours swap every rematch.
(function () {
  const PEERJS_URL = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js';
  const PREFIX = 'qqq-g1-';
  const $ = id => document.getElementById(id);
  let A = null, peer = null, conn = null, code = '', host = false, gid = 0, closed = true;
  let wantRematch = false, theyRematch = false, lastSeen = 0, beat = 0, retryTimer = 0, statusText = '';

  function loadPeer() {
    if (window.Peer) return Promise.resolve();
    return new Promise((ok, bad) => { const s = document.createElement('script'); s.src = PEERJS_URL; s.onload = ok; s.onerror = () => bad(new Error('peerjs')); document.head.appendChild(s); });
  }
  const newCode = () => Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
  const hostId = c => PREFIX + A.id + '-' + c;
  const myColor = () => A.colors[(host ? 0 : 1) ^ (gid & 1)];

  // ---------- UI ----------
  let panel, tab;
  function ui() {
    const tabs = document.querySelector('.tabs');
    tab = document.createElement('button');
    tab.setAttribute('role', 'tab'); tab.id = 'tabOnline'; tab.setAttribute('aria-selected', 'false'); tab.textContent = '온라인';
    tabs.appendChild(tab);
    for (const b of tabs.querySelectorAll('button')) if (b !== tab) b.addEventListener('click', () => { if (!closed) stop(); }, true);
    tab.onclick = () => { if (closed) open(); };
    panel = document.createElement('div');
    panel.className = 'online-panel'; panel.hidden = true;
    panel.innerHTML = `
      <div class="row" id="olIdle"><button class="btn grow primary" id="olCreate">방 만들기</button>
        <input id="olCode" maxlength="4" placeholder="코드" autocomplete="off" spellcheck="false" aria-label="방 코드">
        <button class="btn" id="olJoin">참가</button></div>
      <div class="row" id="olRoom" hidden><span class="ol-code" id="olCodeShow"></span><span class="ol-msg" id="olMsg"></span>
        <button class="btn" id="olCopy">링크 복사</button></div>`;
    const st = document.createElement('style');
    st.textContent = `.online-panel{display:flex;flex-direction:column;gap:8px}
      .online-panel input{flex:none;width:84px;min-height:44px;border-radius:11px;border:1px solid var(--line);background:var(--surface);color:var(--ink);
        font:inherit;font-weight:800;letter-spacing:.18em;text-align:center;text-transform:uppercase}
      .ol-code{font-weight:800;letter-spacing:.18em;font-size:18px;padding:6px 10px;border-radius:9px;background:var(--surface-2)}
      .ol-msg{flex:1;font-size:13px;color:var(--dim);font-weight:600}`;
    document.head.appendChild(st);
    document.querySelector('.controls').prepend(panel);
    $('olCreate').onclick = () => start(true, newCode());
    $('olJoin').onclick = () => { const c = $('olCode').value.trim().toUpperCase(); if (/^[A-Z0-9]{4}$/.test(c)) start(false, c); else $('olCode').focus(); };
    $('olCode').onkeydown = e => { if (e.key === 'Enter') $('olJoin').click(); };
    $('olCopy').onclick = async () => {
      const url = location.origin + location.pathname + '?room=' + code;
      try { if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: document.title, url }); else { await navigator.clipboard.writeText(url); $('olCopy').textContent = '복사됨'; setTimeout(() => $('olCopy').textContent = '링크 복사', 1500); } } catch {}
    };
  }
  function show(msg) { statusText = msg; if ($('olMsg')) $('olMsg').textContent = msg; }
  function open() {
    closed = false; tab.setAttribute('aria-selected', 'true');
    for (const b of document.querySelectorAll('.tabs button')) if (b !== tab) b.setAttribute('aria-selected', 'false');
    panel.hidden = false; $('olIdle').hidden = false; $('olRoom').hidden = true;
    gid = 0; A.enter(A.colors[0], true);
  }
  function stop() {
    closed = true; clearInterval(beat); clearTimeout(retryTimer);
    try { conn?.close(); } catch {} try { peer?.destroy(); } catch {}
    peer = conn = null; code = ''; panel.hidden = true; tab.setAttribute('aria-selected', 'false');
    if (location.search.includes('room=')) history.replaceState(null, '', location.pathname);
  }

  // ---------- connection ----------
  async function start(asHost, c) {
    host = asHost; code = c; gid = 0; wantRematch = theyRematch = false;
    $('olIdle').hidden = true; $('olRoom').hidden = false; $('olCodeShow').textContent = c;
    show('연결 준비 중…');
    try { await loadPeer(); } catch { show('인터넷 연결을 확인하세요'); return; }
    if (closed) return;
    A.enter(myColor());
    host ? listen() : dial();
    clearInterval(beat);
    beat = setInterval(() => {
      if (closed) return;
      if (conn?.open) { conn.send({ t: 'ping' }); if (Date.now() - lastSeen > 8000) { try { conn.close(); } catch {} lost(); } }
    }, 2000);
  }
  function listen() {
    const p = new Peer(hostId(code)); peer = p;
    p.on('open', () => show('상대를 기다리는 중 · 코드나 링크를 보내세요'));
    p.on('connection', c => {
      if (conn?.open) { c.on('open', () => { c.send({ t: 'full' }); setTimeout(() => c.close(), 300); }); return; }
      wire(c);
    });
    p.on('disconnected', () => { if (!closed) p.reconnect(); });
    p.on('error', e => {
      if (e.type === 'unavailable-id') { show('이미 쓰는 코드예요 · 새로 만들어 주세요'); $('olIdle').hidden = false; }
      else if (!conn?.open) show('연결 오류 · 다시 시도해 주세요');
    });
  }
  function dial() {
    const p = peer && !peer.destroyed ? peer : (peer = new Peer());
    const go = () => { const c = p.connect(hostId(code), { reliable: true, serialization: 'json' }); wire(c); };
    if (p.open) go(); else p.once('open', go);
    p.on('error', e => {
      if (closed) return;
      if (e.type === 'peer-unavailable') { show('방을 찾을 수 없어요 · 다시 시도 중'); clearTimeout(retryTimer); retryTimer = setTimeout(() => { if (!conn?.open && !closed) go(); }, 3000); }
    });
  }
  function wire(c) {
    c.on('open', () => {
      conn = c; lastSeen = Date.now();
      show('상대 연결됨');
      c.send({ t: 'sync', gid, moves: A.moves() });
    });
    c.on('data', d => { lastSeen = Date.now(); if (d && typeof d === 'object') onData(d); });
    c.on('close', () => { if (conn === c) lost(); });
    c.on('error', () => { if (conn === c) lost(); });
  }
  function lost() {
    conn = null; if (closed) return;
    show(host ? '상대 연결 끊김 · 다시 들어오길 기다리는 중' : '연결 끊김 · 다시 연결 중');
    if (!host) { clearTimeout(retryTimer); retryTimer = setTimeout(() => { if (!closed && !conn) dial(); }, 1500); }
  }
  function sameStart(a, b) { const n = Math.min(a.length, b.length); for (let i = 0; i < n; i++) if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) return false; return true; }
  function onData(d) {
    if (d.t === 'full') { show('이미 두 명이 들어간 방이에요'); return; }
    if (d.t === 'sync') {
      const mine = A.moves(), theirs = Array.isArray(d.moves) ? d.moves : [];
      if (d.gid > gid || (d.gid === gid && theirs.length > mine.length && sameStart(mine, theirs))) {
        if (d.gid !== gid) { gid = d.gid; A.enter(myColor()); }
        A.load(theirs);
      } else if (d.gid === gid && !sameStart(mine, theirs)) {
        if (host) conn.send({ t: 'sync', gid, moves: mine, force: true });    // host's board is the reference
        else A.load(theirs);
      }
      if (d.force) A.load(theirs);
      show('상대 연결됨');
      return;
    }
    if (d.t === 'move') {
      const ms = A.moves();
      if (d.gid !== gid) return;
      if (d.n === ms.length) { if (!A.play(d.m)) conn?.send({ t: 'sync', gid, moves: ms }); }
      else if (d.n > ms.length) conn?.send({ t: 'sync', gid, moves: ms });
      return;
    }
    if (d.t === 'rematch') { theyRematch = true; if (wantRematch) rematch(); else A.notice?.('상대가 새 게임을 원해요 · 새 게임을 누르면 시작'); return; }
  }
  function rematch() {
    gid++; wantRematch = theyRematch = false;
    A.enter(myColor());
    conn?.send({ t: 'sync', gid, moves: [] });
  }

  window.Online = {
    mount(adapter) {
      A = adapter; ui();
      const r = new URLSearchParams(location.search).get('room');
      if (r && /^[A-Z0-9]{4}$/i.test(r)) { open(); start(false, r.toUpperCase()); }
    },
    get active() { return !closed; },
    get connected() { return !!conn?.open; },
    get status() { return statusText; },
    sent(m) { const n = A.moves().length - 1; conn?.open && conn.send({ t: 'move', gid, n, m }); },
    // the page's 새 게임 button in online mode
    requestRematch() {
      if (!conn?.open) { A.enter(myColor()); return; }
      wantRematch = true; conn.send({ t: 'rematch' });
      if (theyRematch) rematch(); else A.notice?.('새 게임 요청을 보냈어요 · 상대가 수락하면 시작');
    },
  };
})();
