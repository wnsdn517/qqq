// Room dialog for multi-seat online tables (card / dice games with 3+ seats; empty seats are played by the AI of the host's browser).
//   CTableUI.attach({ id, name, min, max, makeGame(hooks) -> game def for CTable, opts() -> rule options for this room, onStop(why) })
//   CTableUI.open()    shows the dialog (create a room / join with a code); a ?room=CODE in the URL joins at once
//   CTableUI.table     the running CTable.Table or null
// The page's own game flow starts through game.create(env) once the host presses 시작.
(function () {
  'use strict';
  const SELF = (document.currentScript && document.currentScript.src) || location.href;
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  let cfg = null, dlg = null, T = null, net = null, view = 'idle', msg = '', count = 4, code = '';
  const newCode = () => Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
  const nick = () => (window.Lobby && window.Lobby.nickname) || '손님';
  const link = c => { const u = new URL(location.href); u.search = '?room=' + c; u.hash = ''; return u.href; };

  const CSS = `.ct-dlg{border:1px solid var(--line,#2b3140);border-radius:16px;background:var(--surface,#161a22);color:var(--text,#e8ebf2);padding:0;width:min(420px,calc(100vw - 24px));max-height:calc(100dvh - 32px)}
  .ct-dlg::backdrop{background:rgba(0,0,0,.5)}
  .ct-in{display:flex;flex-direction:column;gap:12px;padding:16px}
  .ct-h{display:flex;align-items:center;justify-content:space-between;font-weight:800;font-size:16px}
  .ct-h button{all:unset;cursor:pointer;padding:6px 10px;color:var(--dim,#8a93a6)}
  .ct-row{display:flex;gap:8px;align-items:center}
  .ct-row .grow{flex:1}
  .ct-in input{min-width:0;flex:1;padding:10px 12px;border-radius:10px;border:1px solid var(--line,#2b3140);background:transparent;color:inherit;font:inherit;text-transform:uppercase;letter-spacing:.2em;text-align:center}
  .ct-step{display:flex;align-items:center;gap:10px} .ct-step>span:first-child{white-space:nowrap}
  .ct-step b{min-width:2ch;text-align:center;font-variant-numeric:tabular-nums}
  .ct-step button{width:34px;height:34px;border-radius:10px}
  .ct-code{font-size:34px;font-weight:800;letter-spacing:.22em;text-align:center;font-variant-numeric:tabular-nums}
  .ct-seats{display:grid;gap:6px;margin:0;padding:0;list-style:none}
  .ct-seats li{display:flex;align-items:center;gap:8px;padding:8px 10px;border:1px solid var(--line,#2b3140);border-radius:10px}
  .ct-seats .nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .ct-seats .tag{font-size:12px;color:var(--dim,#8a93a6)}
  .ct-seats .open .nm{color:var(--dim,#8a93a6)}
  .ct-seats button{padding:4px 9px;border-radius:8px;font-size:12.5px}
  .ct-note{font-size:12.5px;color:var(--dim,#8a93a6);line-height:1.5}
  .ct-msg{font-size:13px;min-height:1.2em}`;

  function build() {
    if (dlg) return;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    if (cfg.container) { dlg = cfg.container; return; }             // inline panel in the page (same place as the other games' online panel)
    dlg = document.createElement('dialog'); dlg.className = 'ct-dlg'; document.body.appendChild(dlg);
    dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  }
  function render() {
    if (!dlg) return;
    const r = T && T.room;
    let h = `<div class="ct-in">` + (cfg.container ? '' : `<div class="ct-h"><span>온라인 · ${esc(cfg.name)}</span><button type="button" data-a="close" aria-label="닫기">✕</button></div>`);
    if (view === 'idle' || !r) {
      h += `<div class="ct-step"><span>자리</span><button class="btn" data-a="dec" aria-label="줄이기">−</button><b>${count}</b><button class="btn" data-a="inc" aria-label="늘리기">+</button><span class="ct-note">빈 자리는 AI가 앉아요</span></div>
        <div class="ct-row"><button class="btn primary grow" data-a="create">방 만들기</button></div>
        <div class="ct-row"><input id="ctCode" maxlength="4" placeholder="방 코드" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="방 코드" value="${esc(code)}"><button class="btn" data-a="join">참가</button></div>`;
    } else {
      const host = T.isHost;
      h += `<div class="ct-code" aria-label="방 코드">${esc(code)}</div><ul class="ct-seats">`;
      r.seats.forEach((s, i) => {
        const me = i === T.me;
        const tag = s.k === 'human' ? (me ? '나' : '사람') : s.k === 'ai' ? 'AI' : '빈자리';
        h += `<li class="${s.k === 'open' ? 'open' : ''}"><span class="nm">${s.k === 'open' ? '기다리는 중…' : esc(s.name)}</span><span class="tag">${tag}</span>`;
        if (host && i > 0 && r.phase === 'lobby') {
          if (s.k === 'human') h += `<button class="btn" data-a="kick" data-i="${i}">내보내기</button>`;
          else h += `<button class="btn" data-a="${s.k === 'ai' ? 'open' : 'ai'}" data-i="${i}">${s.k === 'ai' ? '사람 기다리기' : 'AI로 채우기'}</button>`;
        }
        h += '</li>';
      });
      h += `</ul>`;
      if (host) h += `<div class="ct-row"><span>자리</span><div class="ct-step"><button class="btn" data-a="dec" aria-label="줄이기">−</button><b>${r.n}</b><button class="btn" data-a="inc" aria-label="늘리기">+</button></div></div>`;
      if (r.phase === 'lobby') h += `<div class="ct-row"><button class="btn grow" data-a="copy">링크 복사</button><button class="btn" data-a="share">채팅에 공유</button></div>`;
      h += r.phase === 'play' ? `<div class="ct-note" role="status">카드를 공정하게 섞는 중이에요. 사람 수가 많거나 폰이면 몇 초~십수 초 걸려요.</div>` : host ? `<div class="ct-row"><button class="btn primary grow" data-a="start">시작</button></div>` : `<div class="ct-note">방장이 시작하면 바로 시작해요.</div>`;
      if (r.seats.some(s => s.k === 'ai')) h += `<div class="ct-note">AI 자리의 패는 방장의 브라우저에서 계산돼요. 사람들의 패는 서로 볼 수 없게 암호화돼 있어요.</div>`;
      h += `<div class="ct-row"><button class="btn grow" data-a="leave">나가기</button></div>`;
    }
    h += `<div class="ct-msg" role="status">${esc(msg)}</div></div>`;
    dlg.innerHTML = h;
    const inp = $('#ctCode', dlg); if (inp) inp.oninput = () => { code = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); };
  }
  async function create() {
    msg = '방을 여는 중…'; render();
    try {
      for (let i = 0; i < 6 && !net; i++) {
        const c = newCode();
        try { net = await CTable.PeerNet.host(cfg.id, c); code = c; } catch (e) { if (!/taken/.test(e.message)) throw e; }
      }
      if (!net) throw new Error('code');
      T = CTable.host(cfg.makeGame(hooks()), net, { n: count, name: nick(), opts: cfg.opts ? cfg.opts() : {} });
      wire(); view = 'room'; msg = ''; render();
      if (window.Lobby) window.Lobby.setRoom({ code, game: cfg.id, public: true });
    } catch { msg = '방을 만들지 못했어요. 잠시 뒤 다시 해보세요.'; net = null; render(); }
  }
  async function join(c) {
    c = (c || code).toUpperCase(); if (!/^[A-Z0-9]{4}$/.test(c)) { msg = '코드 4자리를 입력하세요.'; return render(); }
    code = c; msg = '연결하는 중…'; render();
    try {
      net = await CTable.PeerNet.join(cfg.id, c, why => { msg = why === 'nohost' ? '그 방을 찾지 못했어요.' : '연결하지 못했어요.'; leave(true); });
      T = CTable.join(cfg.makeGame(hooks()), net, { name: nick() });
      wire(); view = 'room'; render();
    } catch { msg = '연결하지 못했어요.'; render(); }
  }
  const hooks = () => cfg.hooks || {};
  function wire() {
    T.onRoom(r => { if (r && r.phase === 'play') { if (!cfg.container && dlg.open) dlg.close(); if (cfg.onStarted) cfg.onStarted(); } render(); });
    T.onStop = why => {
      const m = { 'host-lost': '방장과 연결이 끊겼어요.', kick: '방에서 내보내졌어요.', full: '방이 가득 찼어요.', busy: '이미 시작된 방이에요.', 'seat-left': '누군가 나가서 게임이 끝났어요.', bye: '방이 닫혔어요.' }[why];
      if (m) msg = m;
      if (cfg.onStop) cfg.onStop(why);
      cleanup(); if (m) { build(); render(); if (cfg.container) { if (cfg.onMessage) cfg.onMessage(); } else if (!dlg.open) dlg.showModal(); }
    };
    T.onCheat = (tag, seat, why) => { if (cfg.onCheat) cfg.onCheat(seat, why); };
  }
  function cleanup() { if (window.Lobby && T && T.isHost) window.Lobby.leaveRoom(); T = null; net = null; view = 'idle'; render(); }
  function leave(keepMsg) { if (T) T.leave(); else if (net) { net.close(); net = null; } T = null; net = null; view = 'idle'; if (!keepMsg) msg = ''; if (window.Lobby) window.Lobby.leaveRoom(); render(); }
  function click(e) {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const a = b.dataset.a, i = +b.dataset.i;
    if (a === 'close') { if (cfg.container) { if (cfg.onClose) cfg.onClose(); } else dlg.close(); }
    else if (a === 'create') create();
    else if (a === 'join') join();
    else if (a === 'inc' || a === 'dec') {
      const d = a === 'inc' ? 1 : -1;
      if (T && T.isHost) T.setCount(T.room.n + d); else { count = Math.max(cfg.min, Math.min(cfg.max, count + d)); render(); }
    } else if (a === 'ai' || a === 'open') T.setSeat(i, a);
    else if (a === 'kick') T.kick(i);
    else if (a === 'start') { if (T.start()) { if (!cfg.container) dlg.close(); if (cfg.onStarted) cfg.onStarted(); } }
    else if (a === 'leave') leave();
    else if (a === 'copy') { (navigator.clipboard ? navigator.clipboard.writeText(link(code)) : Promise.reject()).then(() => { msg = '링크를 복사했어요.'; render(); }, () => { msg = link(code); render(); }); }
    else if (a === 'share') { if (window.Lobby && window.Lobby.sendText) { { const r = T && T.room, humans = r ? r.seats.filter(s => s.k === 'human').length : 1, tot = r ? r.n : count, nm = (window.Lobby.names && window.Lobby.names[cfg.id]) || cfg.name; const err = window.Lobby.sendText(`🎮 ${nm} ${humans}/${tot}명 · 같이 하실 분! ${link(code)}`); msg = err || '채팅에 올렸어요.'; } } else msg = '채팅을 쓸 수 없어요.'; render(); }
  }
  const api = {
    attach(c) {
      cfg = c; build(); dlg.addEventListener('click', click);
      const r = new URLSearchParams(location.search).get('room');
      if (r && /^[A-Z0-9]{4}$/i.test(r)) { code = r.toUpperCase(); view = 'idle'; setTimeout(() => { api.open(); join(code); }, 600); }
    },
    open() { build(); render(); if (!cfg.container && !dlg.open) dlg.showModal(); },
    get table() { return T; },
    leave,
  };
  window.CTableUI = api;
})();
