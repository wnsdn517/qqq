// Public lobby: who is online, and which public rooms are waiting.
//
// The site is static (GitHub Pages), so there is no server to keep a directory.
// This module uses a public MQTT-over-WebSocket broker as a small, keyless
// presence/directory bus. It is best effort: if the broker is unreachable,
// online play still works with the room-code / invite-link flow.
//
//   Lobby.mount(el, { game, limit, compact, onJoin, empty })  render a lobby box
//   Lobby.auto(game)                                         publish presence only
//   Lobby.setRoom({ code, game, public })                    list a host room
//   Lobby.setRoomBusy(true|false)                            hide/show it while a guest is in
//   Lobby.setRoomPublic(true|false)                          change the public toggle
//   Lobby.leaveRoom()                                        remove the room from the list
//   Lobby.stop()                                             disconnect and clear presence
//
// Presence and rooms are retained MQTT messages. Each message carries a
// timestamp, so stale entries (a closed tab, a crashed browser) disappear from
// the UI even if the broker never received a clean disconnect.
(function () {
  'use strict';
  (window.I18N_NEED ||= []).push('online');      // its texts (i18n.js)

  const SELF_SRC = (document.currentScript && document.currentScript.src) || location.href;
  const CHAT_URL = new URL('chat.js', SELF_SRC).href;
  const BROKER = 'wss://broker.emqx.io:8084/mqtt';
  const MQTT_URL = 'https://cdn.jsdelivr.net/npm/mqtt@5.10.4/dist/mqtt.min.js?cors', MQTT_SRI = 'sha384-Bi12oAdYr14AFkifhhBlMiJVpDvueq9uEXPV1B+vtGzvngGIdSIi/k4kDG+YDnyY';   // run only if it is the known file
  // One namespace per site, so a local test or a fork does not mix with production.
  const NS = 'qqq/lobby/v2/' + (location.host || 'local') + '/';
  const T_PRESENCE = NS + 'presence/';
  const T_ROOM = NS + 'room/';
  const T_HELLO = NS + 'hello';
  const T_CHAT = NS + 'chat';   // lobby chat line, live
  const T_CHATH = NS + 'chath/';   // the last lines, a ring of retained slots: people who join later (or reload) still see them
  const CHAT_SLOTS = 30, CHAT_TTL = 12 * 3600e3;
  const BYE_GRACE = 10000, TTL_PRESENCE = 80000, TTL_ROOM = 130000, BEAT_MS = 20000, PRUNE_MS = 10000;
  const NICK_KEY = 'qqq-lobby-nick', SID_KEY = 'qqq-lobby-sid', WHO_KEY = 'qqq-lobby-who', ROOM_KEY = 'qqq-lobby-room';

  const GAME_NAMES = {
    quoridor: '쿼리도', amazons: '아마존', hex: '헥스', connect6: '육목',
    reversi: '리버시', gomoku: '오목', loa: '라인스 오브 액션', tablut: '타블룻',
    breakthrough: '브레이크스루', ataxx: '아택스', boxes: '도트 앤 박스', mancala: '만칼라',
    morris: '모리스', checkers: '체커', konane: '코나네', domineering: '도미니어링', clobber: '클로버', fourrow: '커넥트 4', liars: '라이어스 다이스', yacht: '요트 다이스', bluff: '블러프',
    hearts: '하트', marble: '구슬 뽑기',daifugo: '대부호', onecard: '원카드', blackjack: '블랙잭', holdem: '포커', gostop: '화투', uno: '우노', robo77: '로보 77', dobble: '도블', halligalli: '할리갈리', rummikub: '루미큐브', splendor: '스플렌더', liar: '라이어 게임', yut: '윷놀이', seabattle: '배틀쉽', janggi: '장기', backgammon: '백개먼', shards: '조각 영토', mirrors: '레이저 체스', traits: '큐윅클', blocks: '블로커스', quarto: '퀴아토', rings: '오트리오', bloom: '스컬', letters: '러브 레터', swordcards: '오니타마', davinci: '다빈치 코드', tower: '산토리니', shobu: '쇼부', shogi: '쇼기', yinsh: '인쉬', 
  };
  const GAME_COLORS = {
    quoridor: '#f6c453', amazons: '#ff5d7a', hex: '#5b93ff', connect6: '#d9a85b',
    reversi: '#2f9e6b', gomoku: '#d9a85b', loa: '#ff5d7a', tablut: '#5b93ff',
    breakthrough: '#8b9bb4', ataxx: '#c084fc', boxes: '#5b93ff', mancala: '#e9c46a',
    morris: '#c9a06a', checkers: '#d7b98e', konane: '#e07a5f', domineering: '#e11d48', clobber: '#8fa86b', fourrow: '#2bb3a6', liars: '#b08cf0', yacht: '#9b7bd4', bluff: '#c2566b',
    hearts: '#1f6b52', daifugo: '#d97706', onecard: '#c2410c', blackjack: '#1d6b4f', holdem: '#4f7fd1', gostop: '#d9404a', uno: '#e2384a', robo77: '#e4483f', dobble: '#2f6fe0', halligalli: '#17a866', rummikub: '#1f9d62', splendor: '#7a55e8', liar: '#2a9d8f', yut: '#a0522d', seabattle: '#4a9fd6', janggi: '#c98f3a', backgammon: '#9a3412', shards: '#6d4fc2', mirrors: '#0f3d4a', traits: '#3b5b2a', blocks: '#2f6fd6', quarto: '#e8a838', rings: '#0f766e', bloom: '#9d174d', letters: '#7c3aed', swordcards: '#b45309', davinci: '#324a6e', tower: '#2563eb', shobu: '#475569', shogi: '#b7791f', yinsh: '#4c51a3', 
  };
  const ADJ = ['빠른', '차분한', '용감한', '영리한', '조용한', '반짝이는', '느긋한', '단단한', '수줍은', '날랜', '엉뚱한', '든든한', '푸른', '붉은', '노란', '하얀', '검은', '졸린', '배고픈', '신나는', '당당한', '고요한', '명랑한', '꼼꼼한', '대담한', '새침한', '포근한', '쌩쌩한', '느린', '진지한', '장난꾸러기', '떠도는', '숨은', '웃는', '춤추는', '달리는', '잠든', '깜찍한', '듬직한', '날쌘'];
  const NOUN = ['말', '돌', '벽', '별', '숲', '강', '새', '달', '여우', '고래', '토끼', '호랑이', '다람쥐', '펭귄', '부엉이', '수달', '고양이', '너구리', '사슴', '두루미', '해달', '곰', '늑대', '거북', '나비', '파도', '구름', '바람', '노을', '도토리', '감자', '고구마', '밤하늘', '여행자', '탐험가', '기사', '마법사', '도깨비', '용', '유령'];
  const SVG = {
    globe: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3.8 12h16.4M12 3.5c2.4 2.4 3.6 5.3 3.6 8.5s-1.2 6.1-3.6 8.5c-2.4-2.4-3.6-5.3-3.6-8.5S9.6 5.9 12 3.5Z" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
    pencil: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 16-.8 3.8L8 19l10-10-3-3L5 16Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="m14 7 3 3" stroke="currentColor" stroke-width="1.8"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13m-5-5 5 5-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  // translated UI text (Korean when no dictionary is loaded)
  const tr = s => (window.I18n && I18n.t ? I18n.t(s) : s);
  const LIST_MAX = 500;   // anybody can write to the lobby: more people or rooms than this are not taken in
  const NAME_MAX = 16;   // nicknames: same limit as chat.js MAX_NAME and ol-pop.js
  const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max || NAME_MAX);
  const rnd = () => Math.random().toString(36).slice(2, 8);
  const parse = raw => { try { const v = JSON.parse(raw); return v && typeof v === 'object' ? v : null; } catch { return null; } };
  const colorFor = s => {
    let h = 0; for (const ch of String(s)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
    return `hsl(${h % 360} 58% 52%)`;
  };
  const first = s => Array.from(clean(s, 2) || '?')[0] || '?';
  // auto-made names are shown in the chosen language (see I18n.nick); the stored name stays the key
  const nickOf = n => (window.I18n && I18n.nick ? I18n.nick(n) : n);
  const isGame = g => Object.prototype.hasOwnProperty.call(GAME_NAMES, g);

  // Who somebody is belongs to the browser, not to the page: the id and the name are kept in a cookie and in the storage, and either brings the other back
  const HOME = new URL('./', SELF_SRC).pathname;
  function kept(k) {
    let v = ''; try { v = localStorage.getItem(k) || ''; } catch { }
    if (!v) try { const m = document.cookie.split('; ').find(c => c.startsWith(k + '=')); v = m ? decodeURIComponent(m.slice(k.length + 1)) : ''; } catch { }
    return v;
  }
  function keep(k, v) {
    try { localStorage.setItem(k, v); } catch { }
    try { document.cookie = `${k}=${encodeURIComponent(v)}; path=${HOME}; max-age=34560000; samesite=lax${location.protocol === 'https:' ? '; secure' : ''}`; } catch { }
  }
  let sid = kept(SID_KEY);
  if (!/^[a-z0-9]{8,24}$/.test(sid)) sid = rnd() + rnd() + Date.now().toString(36).slice(-4);
  keep(SID_KEY, sid);

  // an automatic name in the page language that fits NAME_MAX (some translated word pairs are long): draw again
  function freshNick(num) {
    let s = '';
    for (let i = 0; i < 60; i++) { s = I18n.autoNick(num); if (s.length <= NAME_MAX) break; }
    return s;
  }
  let nick = '';
  nick = clean(kept(NICK_KEY), NAME_MAX); if (nick) keep(NICK_KEY, nick);
  if (!nick) {
    const num = String(10 + Math.floor(Math.random() * 90)), ko = ADJ[Math.floor(Math.random() * ADJ.length)] + NOUN[Math.floor(Math.random() * NOUN.length)] + num;
    nick = ko; keep(NICK_KEY, nick);
    // once the dictionaries load, an automatic name is written in the page's language instead (and stored as is)
    if (window.I18n && I18n.ready) I18n.ready.then(() => { if (nick === ko) keep(NICK_KEY, nick = freshNick(num)); });
  }

  let client = null, mqttLoading = null, started = false, connected = false, failed = false;
  let chatModel = null, chatUi = null, chatLoading = null;
  const popUis = [];   // chat panels mounted by Lobby.chatMount (the shared pop-up)
  let mounted = null, contextGame = '', room = null;
  let beatTimer = 0, pruneTimer = 0, reconnectTimer = 0, renderTimer = 0, helloAt = 0;
  let lastHelloReply = 0;
  const people = new Map();   // id -> { n, g, r, t, u }
  // Devices that are joined (records.js, Sync) are one person: the server gives the player a public sign (u), and each device says it along with its name.
  // It only decides how the list is drawn; whose a line is, the server says
  let who = kept(WHO_KEY); if (!/^[0-9a-f]{16}$/.test(who)) who = '';
  const mate = id => { const p = who && people.get(id); return !!p && p.u === who; };
  function folk() {
    const out = [], by = new Map(), rank = p => (p.r ? 2 : 0) + (p.g ? 1 : 0);
    for (const p of people.values()) { if (!p || who && p.u === who) continue; const i = p.u ? by.get(p.u) : undefined; if (i === undefined) { if (p.u) by.set(p.u, out.length); out.push(p); } else if (rank(p) > rank(out[i])) out[i] = p; }
    return out;
  }
  const listeners = new Set(), chatListeners = new Set();
  const rooms = new Map();    // code -> { c, g, n, t }

  // a nickname someone else uses (case and spaces ignored): of those here and the owner of the site this page knows it, of all others the server (supabase/names.sql)
  const nickKey = s => String(s || '').replace(/\s+/g, '').toLowerCase();
  function nickTaken(v) {
    const k = nickKey(v);
    for (const p of people.values()) if (p && nickKey(p.n) === k && !(who && p.u === who)) return true;
    return !!chatModel && chatModel.list().some(m => m.a && !m.mine && nickKey(m.n) === k);
  }
  // returns '' when saved, or the reason it was refused
  const TAKEN = '다른 사람이 쓰는 이름이에요', HELD_KEY = 'qqq-lobby-held';
  // later: called with the reason when the server refuses it, which takes a moment
  function saveNick(v, later) {
    const next = clean(v, NAME_MAX);
    if (!next) return tr('닉네임을 입력하세요');
    if (nickKey(next) !== nickKey(nick)) {
      if (nickTaken(next)) return tr(TAKEN);
      if (window.Cloud && Cloud.name) { Cloud.name(next).then(ok => { if (ok === false) { if (later) later(tr(TAKEN)); return; } setNick(next); if (ok) hold(); }); return ''; }
    }
    setNick(next); return '';
  }
  function setNick(n) { nick = clean(n, NAME_MAX) || nick; keep(NICK_KEY, nick); renamed(sid); publishPresence(); publishRoom(); renderAll(); }
  const heldAs = () => { try { return nickKey(nick) + '/' + (Sync.read().in || ''); } catch { return ''; } }, hold = () => keep(HELD_KEY, heldAs());
  // the name I came with is made mine once; when somebody else had it first, mine gets a number
  function holdNick() {
    const was = nick; if (!window.Cloud || !Cloud.name || !who || kept(HELD_KEY) === heldAs()) return;
    Cloud.name(was, true).then(ok => {
      if (nick !== was || ok == null) return; if (ok) { hold(); return; }
      setNick(was.slice(0, NAME_MAX - 2) + String(10 + Math.floor(Math.random()*90))); if (window.OlPop && OlPop.say) OlPop.say(nick, tr('다른 사람이 먼저 쓰던 이름이라 숫자를 붙였어요'));
    });
  }
  function loadMqtt() {
    if (window.mqtt) return Promise.resolve();
    if (mqttLoading) return mqttLoading;
    mqttLoading = new Promise((ok, bad) => {
      const s = document.createElement('script');
      s.crossOrigin = 'anonymous'; s.integrity = MQTT_SRI; s.src = MQTT_URL; s.onload = ok; s.onerror = () => bad(new Error('mqtt'));
      document.head.appendChild(s);
    });
    return mqttLoading;
  }
  function loadChat() {
    if (window.QChat) return Promise.resolve();
    if (chatLoading) return chatLoading;
    chatLoading = new Promise((ok, bad) => {
      const s = document.createElement('script');
      s.src = CHAT_URL; s.onload = ok; s.onerror = () => bad(new Error('chat'));
      document.head.appendChild(s);
    });
    return chatLoading;
  }
  // The chat model lives for the whole page; the panel can be redrawn on every mount.
  function initChat() {
    if (!chatModel && window.QChat) chatModel = window.QChat.createModel({ cap: 2000, persist: { key: 'qqq-chat-lobby', store: 'local', ttl: Infinity, keep: 100 } });
  }
  // @name in a line: [from, to, me], the longest name wins; spaces and case do not matter, and a Korean ending may follow (@철수야)
  function marks(text) {
    const x = String(text || ''), out = [], mine = nickKey(nick);
    if (!x.includes('@')) return out;
    const keys = [...new Set([mine, ...[...people.values()].map(p => nickKey(p.n)), ...(chatModel ? chatModel.list().map(m => nickKey(m.n)) : [])])].filter(Boolean).sort((a, b) => b.length - a.length);
    for (let i = x.indexOf('@'); i >= 0; i = x.indexOf('@', i + 1)) {
      if (i && /[a-z0-9]/i.test(x[i - 1])) continue;      // an address, not a call
      for (const k of keys) {
        let j = i + 1, n = 0;
        while (j < x.length && n < k.length) { if (n && /\s/.test(x[j])) { j++; continue; } if (x[j].toLowerCase() !== k[n]) break; j++; n++; }
        if (n < k.length || (/[a-z0-9]$/.test(k) && /[a-z0-9]/i.test(x[j] || ''))) continue;
        out.push([i, j, k === mine]); i = j - 1; break;
      }
    }
    return out;
  }
  // who goes by which name now: those here, then those who wrote (their last line), then the name as it was written
  let nameV = -1, wrote = new Map();
  function nameOf(id) {
    if (id === sid) return nick; const p = people.get(id); if (p && p.n) return p.n;
    if (chatModel && nameV !== chatModel.version) { nameV = chatModel.version; wrote = new Map(chatModel.list().map(m => [m.s, m.n])); } return wrote.get(id) || '';
  }
  // whom a line calls, by their key and not only by the name: [from, to, key]. Two of the same name are both called (the name is theirs both); the line follows the one who spoke last
  function whom(text) {
    return marks(text).map(([i, j]) => {
      const k = nickKey(text.slice(i + 1, j)); nameOf(''); const ids = new Set([...people].filter(p => nickKey(p[1].n) === k).map(p => p[0])); if (nickKey(nick) === k) ids.add(sid);
      if (!ids.size) for (const [id, n] of wrote) if (nickKey(n) === k && !people.has(id)) ids.add(id);
      const last = [...ids].filter(id => wrote.has(id)).pop() || [...ids][0]; return last ? [i, j, last] : null;
    }).filter(Boolean).slice(0, 5);
  }
  const told = m => { let x = m.x; for (const [i, j, id] of (m.w || []).slice().sort((a, b) => b[0] - a[0])) { const n = nameOf(id); if (n) x = x.slice(0, i) + '@' + n + x.slice(j); } return x; };
  // somebody goes by another name now: the lines that call them say so
  function renamed(id) { if (!chatModel || !chatModel.list().some(m => m.w && m.w.some(k => k[2] === id))) return; chatModel.touch(); if (chatUi) chatUi.refresh(); for (const u of popUis) u.refresh(); }
  // an invitation to a room: the line holds its address -> {g, code, href, name, icon(), words, replay}: words = what else was written; replay: no room but a finished game, what is told of it
  function invite(text) {
    const m = /https?:\/\/\S+/.exec(String(text || '')); if (!m) return null;
    let u; try { u = new URL(m[0]); } catch { return null; }
    const g = u.pathname.split('/').filter(Boolean).pop() || '', code = (u.searchParams.get('room') || '').toUpperCase();
    if (u.origin !== location.origin || !isGame(g)) return null; const words = clean(text.replace(m[0], ' '), 200);
    if (/^#s=[A-Za-z0-9]{4,16}$/.test(u.hash)) return { g, code: '', href: u.origin + u.pathname + u.hash, name: tr(GAME_NAMES[g]), icon: () => icon(g), words: '', replay: words.split(' · ').map(tr).join(' · ') || tr('다시 보기') };      // a finished game (RecordList.toChat)
    if (!/^[A-Z0-9]{4}$/.test(code)) return null;
    return { g, code, href: u.href, name: tr(GAME_NAMES[g]), icon: () => icon(g), words: /한 판 하실 분!?$/.test(words) ? '' : words };
  }
  // the picture of a game where this page has it (the shelf at home, the logo of the game itself), else its first letter on its colour
  function icon(g) {
    const i = document.createElement('i'), s = document.querySelector('a.card svg.icon-' + g) || (location.pathname.split('/').filter(Boolean).pop() === g && document.querySelector('a.logo svg')); i.className = 'game-ic';
    if (s) { const c = s.cloneNode(true); c.removeAttribute('style'); i.append(c); } else { i.textContent = first(tr(GAME_NAMES[g] || g)); i.style.background = GAME_COLORS[g] || ''; }
    return i;
  }
  // somebody answers a line of mine; called: my name is in it, or it is such an answer
  const answers = m => !!(m && m.r && !m.mine && m.s !== sid && chatModel && chatModel.list().some(o => o.mine && o.id === m.r.i));
  const called = m => !!m && !m.mine && !m.d && m.s !== sid && (answers(m) || marks(told(m)).some(k => k[2]));
  // somebody calls me: shown on every page, also where the pop-up is not there yet (a game with the AI)
  function calls(m) {
    if (!called(m)) return;
    const P = window.OlPop ? Promise.resolve(window.OlPop) : window.__olPopP ||= new Promise(ok => {
      const s = document.createElement('script'); s.src = new URL('ol-pop.js', SELF_SRC).href;
      s.onload = () => ok(window.OlPop || null); s.onerror = () => ok(null); document.head.appendChild(s);
    });
    P.then(p => { if (p) { p.mount(); p.call(m); } });
  }
  function mountChat() {
    const box = mounted && (mounted.opts.chatHost || mounted.el.querySelector('[data-lobby-chat]'));
    if (!box || !chatModel || !window.QChat || box.childElementCount) return;
    chatUi = window.QChat.mount(box, {
      model: chatModel, title: '로비 채팅', placeholder: '메시지 입력', open: !!mounted.opts.chatHost,
      getName: () => nick, from: () => sid,
      canSend: () => (client && client.connected ? '' : '로비에 연결되면 보낼 수 있어요'),
      send: publishChat, older,
    });
  }
  // The chat is kept on the server: whoever comes gets the last lines from there, and those before when scrolling up. The broker brings the new ones at once
  const claimed = new Set();      // lines that are or may be from my other device, until the server has said so
  const many = () => { try { const s = Sync.read(); return !!s.k && s.devices > 1; } catch { return false; } };
  function claim(m) {
    if (!m || m.mine) return; const p = people.get(m.s), yes = mate(m.s); if (!yes && (p && p.u || !many())) return;      // of somebody who has not said who they are: it may be my other device, so the server is asked
    claimed.add(m.id); if (yes) { chatModel.claim(m.id, true); m.mine = true; } clearTimeout(asked); asked = setTimeout(() => { asked = 0; pull(); }, yes ? 2500 : 900);
  }
  let asked = 0, pulling = false, again = false, pulled = -1e9;
  async function pull() {
    initChat(); if (pulling) { again = true; return; } if (!chatModel || !window.Cloud || !Cloud.lines) return; pulling = true; pulled = Date.now();
    // joined with other devices or parted from them since: whose the lines are is read anew
    const group = (() => { try { const s = Sync.read(); return (s.in || '') + '/' + (s.devices || 1); } catch { return ''; } })(), same = group === kept(WHO_KEY + '-in'), known = same ? chatModel.at : 0, checks = [...claimed];
    try {
      const d = await Cloud.lines(Math.max(0, known - 30)), now = Date.now(), got = chatModel.take(d.lines || [], now, d.full, d.last, d.mine, !same), there = new Set((d.lines || []).map(l => l.id));
      // a line on its way to the server is waited for a minute
      for (const id of checks) { const m = chatModel.list().find(l => l.id === id); if (!there.has(id) && m && now - m.t < 60000) { if (!asked) asked = setTimeout(() => { asked = 0; pull(); }, 5000); continue; } claimed.delete(id); if (!(d.mine || []).includes(id)) chatModel.claim(id, false); } if (!same) keep(WHO_KEY + '-in', group);
      const u = /^[0-9a-f]{16}$/.test(d.who) ? d.who : ''; if (u !== who) { who = u; keep(WHO_KEY, who); publishPresence(); } holdNick();
      if (chatUi) chatUi.refresh(); for (const u of popUis) u.refresh(); scheduleRender();
      if (known) for (const m of got) if (!m.e && now - m.t < CHAT_TTL) calls(m);      // said to me while I was away
    } catch { } pulling = false; if (again) { again = false; pull(); }
  }
  // false: there is nothing before
  async function older() {
    if (!window.Cloud || !Cloud.lines) return false; const first = chatModel.list().find(m => m.s !== 'sys'); if (!first) return false;
    const d = await Cloud.lines(0, first.t), got = chatModel.take(d.lines || [], Date.now(), false, 0, d.mine); setTimeout(() => { if (chatUi) chatUi.refresh(); for (const u of popUis) u.refresh(); }); return got.length > 0;
  }
  // to the server; where only its word counts, the others are told to look it up there
  function tell(msg) { if (window.Cloud && Cloud.say) Cloud.say(msg).then(look => { if (look !== true) return; pull(); if (client && client.connected) client.publish(T_CHAT, JSON.stringify(Object.assign({ v: 1, a: 1 }, msg)), { qos: 0, retain: false }); }); }
  function publishChat(msg) {
    if (!client || !client.connected) return false;
    if (msg.e && !msg.k) { tell(msg); return true; }      // a line of my other device: only the server can change it
    try {
      const body = JSON.stringify(Object.assign({ v: 1 }, msg)); scheduleRender();
      client.publish(T_CHAT, body, { qos: 0, retain: false });
      let h = 0; for (const ch of String(msg.id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
      client.publish(T_CHATH + (h % CHAT_SLOTS), body, { qos: 0, retain: true }); tell(msg);
      return true;
    }
    catch { return false; }
  }
  // The broker does not keep lines for those who come later, so somebody who is here says the last ones again: one is enough, and who has the most is first
  let handing = 0;
  // who is first: among many a few draw a short time and nearly all a long one, so that the others hear it before their turn comes
  const lot = () => { const n = people.size; if (n < 4) return Math.random()*400; const l = Math.log(n) + 1; return Math.min(5000, 1200 + n*40)*Math.log(1 + Math.random()*(Math.exp(l) - 1))/l; };
  function handOver() {
    const now = Date.now(), list = chatModel ? chatModel.list().filter(m => m.s !== 'sys' && now - m.t < CHAT_TTL).slice(-20) : [];
    if (!list.length || handing) return;
    handing = setTimeout(() => {
      handing = 0; if (!client || !client.connected) return;
      list.forEach((m, i) => { try { client.publish(T_CHATH + i, JSON.stringify({ v: 1, id: m.id, n: m.n, x: m.x, t: m.t, s: m.s, k: m.k, r: m.r, w: m.w, e: m.e, d: m.d }), { qos: 0, retain: false }); } catch { } });
    }, 200 + (20 - list.length)*60 + lot());
  }
  // One browser is here once: the page that is used holds the connection, and the others of the same browser let go of theirs. Going back to one of them takes it over again
  const wire = 'BroadcastChannel' in window ? new BroadcastChannel(NS + 'one') : null, page = rnd() + rnd(); let away = false, asking = 0, held = -1e9;
  function letGo() {
    if (!started) return; away = true; clearTimeout(reconnectTimer); clearInterval(beatTimer); clearTimeout(answering); answering = 0; clearInterval(pruneTimer); clearTimeout(handing); handing = 0;
    beatTimer = setInterval(publishRoom, BEAT_MS);      // a room that is open here still stands in the list
    const c = client; client = null; connected = false; failed = false; if (c) try { c.end(); } catch { } renderAll();
  }
  function takeOver() {
    if (!away || !started) return; away = false; clearInterval(beatTimer);
    const n = clean(kept(NICK_KEY), NAME_MAX); if (n) nick = n; if (chatModel) { chatModel.reload(); if (chatUi) chatUi.refresh(); for (const u of popUis) u.refresh(); }
    connect();
  }
  if (wire) {
    wire.onmessage = e => {
      const d = e.data || {}; if (d.from === page) return;
      if (d.take) {
        clearTimeout(asking); asking = 0; if (!away) letGo();
        if (document.hasFocus() && Date.now() - held > 15000) { held = Date.now(); setTimeout(() => { if (document.hasFocus()) takeOver(); }, 700); }      // two opened at the same moment: the one in front
      }
      else if (d.ask) { if (started && !away && client) wire.postMessage({ from: page, take: 1 }); }
      else if (d.free) { if (away && !document.hidden) takeOver(); }
      else if (d.put && !away && client && client.connected && String(d.put[0]).startsWith(T_ROOM)) try { client.publish(d.put[0], d.put[1], { qos: 0, retain: true }); } catch { }
    };
    addEventListener('focus', takeOver); addEventListener('pointerdown', takeOver, true);
  }
  // what is said about a room goes out over the page that holds the connection
  function tellRoom(topic, body) {
    if (away && wire) { wire.postMessage({ from: page, put: [topic, body] }); return; }
    if (client && client.connected) try { client.publish(topic, body, { qos: 0, retain: true }); } catch { }
  }
  function publishPresence(bye) {
    if (!client || !client.connected) return;
    const msg = { v: 2, n: nick, g: contextGame || '', r: room ? room.code : '', t: Date.now() }; if (who) msg.u = who;
    if (bye) msg.bye = 1;   // leaving this page: others keep the person for a few seconds, the next page (same sid) replaces it
    try { client.publish(T_PRESENCE + sid, JSON.stringify(msg), { qos: 0, retain: true }); } catch { }
  }
  function clearTopic(topic) {
    if (topic.startsWith(T_ROOM)) return tellRoom(topic, '');
    if (!client || !client.connected) return;
    try { client.publish(topic, '', { qos: 0, retain: true }); } catch { }
  }
  // A reloaded tab still remembers the room it listed. Clear that retained
  // entry once, unless we are still hosting the same room (a reconnect).
  function clearStaleRoom() {
    let old = '';
    try { old = sessionStorage.getItem(ROOM_KEY) || ''; } catch { }
    if (!old || (room && room.code === old)) return;
    clearTopic(T_ROOM + old);
    try { sessionStorage.removeItem(ROOM_KEY); } catch { }
  }
  function publishRoom() {
    if (!room || !room.public || (room.busy && !room.watch)) return;
    const msg = { v: 2, g: room.game, n: nick, t: Date.now() };
    if (room.busy) msg.w = 1;   // a game is running in it: others may watch
    tellRoom(T_ROOM + room.code, JSON.stringify(msg));
  }
  // A newly opened tab asks everyone to announce themselves once. Retained
  // messages are not guaranteed on a public broker, and waiting for the next
  // heartbeat would leave the lobby empty for up to 20 s.
  // With many people here nobody may shout at once: each says who it is at its own moment, spread over a time that grows with their number,
  // and that stands for its next beat too. So a page gets some 15 to 30 short messages a second, whether 100 or 500 are here and however often they change pages
  const FEW = 20, spread = () => people.size <= FEW ? 0 : Math.min(25000, people.size*80);
  let answering = 0;
  function beat() {
    clearTimeout(beatTimer); clearTimeout(answering); answering = 0;
    publishPresence(); publishRoom();
    beatTimer = setTimeout(beat, people.size <= FEW ? BEAT_MS : 25000 + Math.random()*8000);
  }
  function answer() { if (answering) return; const s = spread(); if (!s) return beat(); answering = setTimeout(beat, s*(.5 + Math.random()*.5)); }
  function sayHello() {
    if (!client || !client.connected) return;
    const now = Date.now();
    if (now - helloAt < 5000) return;
    helloAt = now;
    try { client.publish(T_HELLO, JSON.stringify({ v: 2, id: sid, t: now }), { qos: 0, retain: false }); } catch { }
  }
  function scheduleReconnect() {
    clearTimeout(reconnectTimer);
    if (!started) return;
    reconnectTimer = setTimeout(connect, 4500);
  }
  function connect() {
    if (!started || away || !window.mqtt || (client && (client.connected || client.reconnecting))) return;
    clearTimeout(reconnectTimer);
    // a page opened in the background asks first: the one that is being looked at keeps the connection
    if (wire && document.hidden && !asking && !client) { asking = setTimeout(() => { connect(); asking = 0; }, 400); wire.postMessage({ from: page, ask: 1 }); return; }
    if (wire) wire.postMessage({ from: page, take: 1 });
    const c = window.mqtt.connect(BROKER, {
      // The presence topic key (sid) is the same in every page of this browser, so
      // the broker id needs its own suffix or two pages would kick each other off
      // the broker in a loop: which of them stays is settled over `wire`.
      clientId: 'qqq-' + sid + '-' + rnd(),
      clean: true,
      connectTimeout: 8000,
      reconnectPeriod: 0,
      keepalive: 30,
      will: { topic: T_PRESENCE + sid, payload: '', qos: 0, retain: true },
    });
    client = c;
    c.on('connect', () => {
      if (client !== c) return;
      connected = true; failed = false;
      c.subscribe([T_PRESENCE + '+', T_ROOM + '+', T_HELLO, T_CHAT, T_CHATH + '+'], { qos: 0 }, () => {
        if (client !== c) return;
        clearStaleRoom();
        joined = Date.now(); publishPresence(); publishRoom(); sayHello(); pull();
      });
      clearTimeout(beatTimer); beatTimer = setTimeout(beat, BEAT_MS);
      clearInterval(pruneTimer); pruneTimer = setInterval(() => { prune(); scheduleRender(); }, PRUNE_MS);
      renderAll();
    });
    c.on('message', (topic, payload, packet) => onMessage(topic, payload, packet));
    c.on('close', () => {
      if (client !== c) return;
      connected = false; renderAll(); scheduleReconnect();
    });
    c.on('error', () => {
      if (client !== c) return;
      if (!connected) failed = true;
      connected = false; renderAll();
      try { c.end(true); } catch { }
      scheduleReconnect();
    });
  }
  async function ensure() {
    if (started) return;
    started = true;
    try {
      await Promise.all([loadMqtt(), loadChat().catch(() => { })]);
      initChat(); mountChat(); pull();
      if (!document.hidden) away = false;      // the page opened last is the one that is used
      if (started) connect();
    }
    catch { failed = true; renderAll(); }
  }
  let joined = 0;      // since when the lines come here
  function said(m) {
    if (m.mine) return;      // from my other device
    if (mounted && mounted.opts.onChat) mounted.opts.onChat();
    for (const cb of chatListeners) { try { cb(m); } catch { } }
    calls(m);
  }
  function onMessage(topic, payload, packet) {
    const raw = payload && payload.toString ? payload.toString() : '';
    if (topic.startsWith(T_CHATH)) {                      // history from the broker: no toast, no unread count, unless it calls me (said while I was between two pages)
      initChat();
      clearTimeout(handing); handing = 0;      // somebody else hands them over
      const sent = parse(raw), old = chatModel && sent && Date.now() - sent.t < CHAT_TTL && chatModel.restore(raw, Date.now());
      if (old) { if (!old.e) claim(old); if (chatUi) chatUi.refresh(); for (const u of popUis) u.refresh(); scheduleRender();
        // every line is sent two ways and this one may be the quicker: then it is new all the same, and not one of those handed over
        const now = Date.now(), fresh = !(packet && packet.retain) && joined && now - old.t < 120000 && (now - joined > 5000 || old.t > joined);
        if (!old.e) { if (fresh) said(old); else calls(old); } }
      return;
    }
    if (topic === T_CHAT) {
      if (raw.includes('"a":1') && (parse(raw) || {}).a === 1 && !asked) asked = setTimeout(() => { asked = 0; pull(); }, 200 + Math.random()*Math.min(4000, people.size*40));      // said to be the owner's: only the server's word counts
      const got = chatModel && chatModel.receive(raw, Date.now());
      if (got) {
        if (!got.e) claim(got);
        if (chatUi) chatUi.refresh();
        for (const u of popUis) u.refresh();
        if (got.e) { scheduleRender(); return; }      // changed or taken back: nothing new was said
        said(got);
      }
      return;
    }
    if (topic === T_HELLO) {
      const d = parse(raw);
      if (!d || d.id === sid) return;
      const now = Date.now();
      if (now - lastHelloReply < 1500) return;   // several tabs opening at once: one reply is enough
      lastHelloReply = now;
      answer(); handOver();
      return;
    }
    if (topic.startsWith(T_PRESENCE)) {
      const id = topic.slice(T_PRESENCE.length);
      if (!id) return;
      if (!raw) { if (people.delete(id)) scheduleRender(); return; }
      if (id === sid) return;
      const d = parse(raw);
      if (!d || d.v !== 2) return;
      const g = isGame(d.g) ? d.g : '';
      if (!people.has(id) && people.size >= LIST_MAX) return;
      const t = Math.min(Date.now(), d.bye ? (Number(d.t) || 0) - TTL_PRESENCE + BYE_GRACE : (Number(d.t) || Date.now()));   // a leaving page expires after the grace time
      const was = nameOf(id); people.set(id, { n: clean(d.n, NAME_MAX), g, r: clean(d.r, 4), t, u: /^[0-9a-f]{16}$/.test(d.u) ? d.u : '' }); if (was !== nameOf(id)) renamed(id);
      scheduleRender();
      return;
    }
    if (topic.startsWith(T_ROOM)) {
      const code = topic.slice(T_ROOM.length).toUpperCase();
      if (!/^[A-Z0-9]{4}$/.test(code)) return;
      if (!raw) { if (rooms.delete(code)) scheduleRender(); return; }
      if (room && code === room.code) return;
      const d = parse(raw);
      if (!d || d.v !== 2 || !isGame(d.g)) return;
      if (!rooms.has(code) && rooms.size >= LIST_MAX) return;
      rooms.set(code, { c: code, g: d.g, n: clean(d.n, NAME_MAX), t: Math.min(Date.now(), Number(d.t) || Date.now()), w: d.w ? 1 : 0 });
      scheduleRender();
    }
  }
  function prune(now) {
    now = now || Date.now();
    for (const [id, p] of people) if (now - p.t > TTL_PRESENCE) people.delete(id);
    for (const [code, r] of rooms) if (now - r.t > TTL_ROOM) rooms.delete(code);
  }
  function scheduleRender() {
    if ((!mounted && !listeners.size) || renderTimer) return;
    renderTimer = setTimeout(() => { renderTimer = 0; renderAll(); }, people.size <= FEW ? 60 : 400);
  }

  function skeleton(el, opts) {
    el.classList.add('lobby');
    if (opts.compact) el.classList.add('lobby-compact');
    el.innerHTML = `
      <div class="lobby-head">
        <span class="lobby-live" title="${esc(tr('접속 상태'))}"><i class="live-dot"></i><b data-lobby-count>0</b><span>${esc(tr('명 온라인'))}</span></span>
        ${opts.compact ? '' : '<div class="lobby-people" data-lobby-people></div>'}
        ${opts.compact ? '' : `<label class="lobby-nick" title="${esc(tr('닉네임 변경'))}">${SVG.pencil}<input data-lobby-nick maxlength="${NAME_MAX}" spellcheck="false" autocomplete="off" aria-label="${esc(tr('닉네임'))}" value="${esc(nick)}"></label>`}
      </div>
      <div class="lobby-rooms" data-lobby-rooms aria-live="polite"></div>
      ${opts.compact || opts.chatHost ? '' : '<div class="lobby-chat" data-lobby-chat></div>'}`;
    const input = el.querySelector('[data-lobby-nick]');
    if (input) {
      const label = input.closest('.lobby-nick');
      input.addEventListener('change', () => {
        const tell = err => { label.classList.toggle('bad', !!err);
        label.title = err || tr('닉네임 변경');
        if (err) { label.dataset.err = err; setTimeout(() => { label.classList.remove('bad'); delete label.dataset.err; label.title = tr('닉네임 변경'); }, 2600); }
        input.value = nick; };
        tell(saveNick(input.value, tell));
      });
      input.addEventListener('blur', () => { if (!input.value.trim()) input.value = nick; });
    }
  }
  function snapshot() {
    prune();
    const now = Date.now();
    return {
      connected, failed, away, me: nick, count: connected ? folk().length + 1 : 0,
      people: folk().filter(p => p && p.n).map(p => ({ n: p.n, g: p.g, gname: GAME_NAMES[p.g] || '', r: p.r })),
      rooms: [...rooms.values()].filter(r => now - r.t < TTL_ROOM).sort((a, b) => b.t - a.t).slice(0, 20)
        .map(r => ({ c: r.c, g: r.g, n: r.n, w: r.w ? 1 : 0, name: GAME_NAMES[r.g] || r.g, color: GAME_COLORS[r.g] || '' })),
    };
  }
  function renderAll() {
    for (const cb of listeners) { try { cb(); } catch { } }
    if (!mounted) return;
    const { el, opts } = mounted;
    prune();
    const now = Date.now();
    const live = el.querySelector('[data-lobby-count]');
    if (live) {
      const next = connected ? String(folk().length + 1) : '—';
      if (live.textContent !== next) {
        live.textContent = next;
        live.classList.remove('bump'); void live.offsetWidth; live.classList.add('bump');
      }
    }
    el.classList.toggle('off', !connected);
    if (failed && !connected) el.classList.add('bad');
    else el.classList.remove('bad');

    if (!opts.compact) {
      const box = el.querySelector('[data-lobby-people]');
      if (box) {
        const all = [{ n: nick }, ...folk()].filter(p => p && p.n);
        // Rebuild only when the people themselves change, so the pop-in
        // animation plays for arrivals instead of on every heartbeat.
        const SHOW = 10;
        const key = all.length + '' + all.slice(0, SHOW).map(p => p.n).join('');
        if (box.dataset.sig !== key) {
          box.dataset.sig = key;
          box.innerHTML = all.slice(0, SHOW).map((p, i) => `<span class="lobby-who" title="${esc(nickOf(p.n))}"><i class="lobby-avatar" style="--c:${colorFor(p.n)}">${esc(first(nickOf(p.n)))}</i>${esc(nickOf(p.n))}${i === 0 ? `<em>${esc(tr('나'))}</em>` : ''}</span>`).join('') +
            (all.length > SHOW ? `<span class="lobby-more">${esc(tr('외 ' + (all.length - SHOW) + '명'))}</span>` : '');
        }
      }
    }

    const list = el.querySelector('[data-lobby-rooms]');
    if (!list) return;
    const open = [...rooms.values()]
      .filter(r => now - r.t < TTL_ROOM && (!opts.game || r.g === opts.game))
      .sort((a, b) => b.t - a.t)
      .slice(0, opts.limit || 6);
    const key = (connected ? '1' : '0') + (failed ? '1' : '0') + '\u0001' + open.map(r => r.c + r.g + r.n + (r.w ? 'w' : '')).join('\u0001');
    if (list.dataset.sig === key) return;
    list.dataset.sig = key;
    if (!open.length) {
      const msg = !connected
        ? tr(failed ? '로비 연결 안 됨' : '로비 연결 중…')
        : tr(opts.empty || '공개 방이 없어요');
      list.innerHTML = `<div class="lobby-empty">${SVG.globe}<span>${esc(msg)}</span></div>`;
      return;
    }
    list.innerHTML = open.map(r => {
      const name = tr(GAME_NAMES[r.g] || r.g);
      const inner = `<span class="room-game" style="--gc:${GAME_COLORS[r.g] || 'var(--p1)'}">${esc(first(name))}</span>
        <span class="room-main"><b>${esc(name)}</b><small>${esc(nickOf(r.n) || tr('익명'))}${r.w ? ' · ' + esc(tr('관전 가능')) : ''}</small></span>
        <span class="room-code">${r.c}</span>${SVG.arrow}`;
      if (opts.onJoin) return `<button type="button" class="lobby-room" data-code="${r.c}" data-w="${r.w ? 1 : 0}">${inner}</button>`;
      const href = opts.href ? opts.href(r) : './' + r.g + '/?room=' + r.c + (r.w ? '&watch=1' : '');
      return `<a class="lobby-room" href="${esc(href)}">${inner}</a>`;
    }).join('');
    if (opts.onJoin) list.querySelectorAll('[data-code]').forEach(b => {
      b.addEventListener('click', () => opts.onJoin(b.dataset.code, b.dataset.w === '1'));
    });
  }

  const Lobby = {
    mount(el, options) {
      if (!el) return;
      const opts = Object.assign({ game: '', limit: 6, compact: false }, options);
      if (mounted && mounted.el !== el) mounted.el.classList.remove('lobby', 'lobby-compact', 'off', 'bad');
      mounted = { el, opts };
      contextGame = opts.game || '';
      skeleton(el, opts);
      initChat(); mountChat();
      ensure();
      renderAll();
    },
    auto(game) {
      if (mounted) return;
      contextGame = isGame(game) ? game : '';
      ensure();
    },
    open(game) { prune(); return [...rooms.values()].filter(r => r.g === game && !r.w && Date.now() - r.t < TTL_ROOM).sort((a, b) => a.t - b.t); },      // the public rooms of a game that wait, the oldest first
    setRoom(info) {
      if (!info || !/^[A-Z0-9]{4}$/i.test(info.code || '')) return;
      const code = info.code.toUpperCase();
      if (room && room.code !== code) clearTopic(T_ROOM + room.code);
      room = { code, game: isGame(info.game) ? info.game : contextGame, public: info.public !== false, busy: !!info.busy, watch: !!info.watch };
      try { sessionStorage.setItem(ROOM_KEY, code); } catch { }
      if (room.game) contextGame = room.game;
      publishPresence(); publishRoom(); scheduleRender();
    },
    setRoomBusy(busy) {
      if (!room) return;
      busy = !!busy;
      if (room.busy === busy) return;
      room.busy = busy;
      if (busy && !room.watch) clearTopic(T_ROOM + room.code); else publishRoom();
      scheduleRender();
    },
    setRoomPublic(pub) {
      if (!room) return;
      pub = !!pub;
      if (room.public === pub) return;
      room.public = pub;
      if (pub) publishRoom(); else clearTopic(T_ROOM + room.code);
      scheduleRender();
    },
    leaveRoom() {
      if (!room) return;
      clearTopic(T_ROOM + room.code);
      room = null; publishPresence(); scheduleRender();
    },
    setGame(game) {
      contextGame = isGame(game) ? game : '';
      publishPresence();
    },
    stop() {
      started = false; connected = false; failed = false; away = false;
      clearInterval(beatTimer); clearInterval(pruneTimer);
      clearTimeout(reconnectTimer); clearTimeout(renderTimer);
      if (client) {
        if (room) clearTopic(T_ROOM + room.code);
        clearTopic(T_PRESENCE + sid);
        try { client.end(true); } catch { }
      }
      client = null; mounted = null; room = null; contextGame = '';
      people.clear(); rooms.clear();
    },
    // shared pop-up API: data without markup
    snapshot,
    onChange(cb) { listeners.add(cb); return () => listeners.delete(cb); },
    onChat(cb) { chatListeners.add(cb); return () => chatListeners.delete(cb); },
    rename: saveNick,
    adopt: setNick,      // my name on my other device (Sync)
    // post a line to the lobby chat (room invites); returns '' when sent or the reason it was not
    sendText(text) {
      initChat();
      if (!chatModel) return tr('채팅을 불러오지 못했어요');
      if (!client || !client.connected) return tr('로비에 연결되면 보낼 수 있어요');
      const d = chatModel.draft({ text, name: nick, from: sid, id: Math.random().toString(36).slice(2, 10) + Date.now().toString(36), now: Date.now(), whom });
      if (!d.ok) return tr(d.reason === 'rate' ? '잠시 후에 다시 보내 주세요' : '보낼 내용이 없어요');
      if (!publishChat(d.msg)) return tr('보내지 못했어요');
      chatModel.commit(d.msg);
      for (const u of popUis) u.refresh();
      if (chatUi) chatUi.refresh();
      return '';
    },
    start() { ensure(); },
    called, answers, invite, icon, now: told,
    async chatMount(host) {
      try { await loadChat(); } catch { return null; }
      initChat();
      if (!chatModel || !window.QChat || !host) return null;
      const ui = window.QChat.mount(host, {
        model: chatModel, title: '로비 채팅', placeholder: '메시지 입력', open: true,
        getName: () => nick, from: () => sid,
        canSend: () => (client && client.connected ? '' : '로비에 연결되면 보낼 수 있어요'),
        send: publishChat, older, marks, whom, now: told, invite,
        // whom one would call comes first: who spoke last, then who is at the same game, then the others by name
        people: () => {
          const said = new Map(); if (chatModel) chatModel.list().forEach((m, i) => said.set(m.n, i + 1));
          const all = new Map(); for (const p of people.values()) if (p.n && nickKey(p.n) !== nickKey(nick)) all.set(p.n, Math.max(all.get(p.n) || 0, said.get(p.n) || 0, contextGame && p.g === contextGame ? .5 : 0));
          return [...all].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(p => p[0]);
        },
      });
      popUis.push(ui);
      return ui;
    },
    get online() { return connected; },
    get nickname() { return nick; },
    names: GAME_NAMES,
  };

  // Best effort cleanup on navigation/close. A will message covers a crash too.
  addEventListener('pagehide', () => {
    if (room) clearTopic(T_ROOM + room.code);
    if (!client) return;
    publishPresence(true);                      // not cleared: moving to another game page must not make the person vanish for others
    started = false;
    try { client.end(); } catch { }             // graceful end flushes the message above
    client = null; if (wire) wire.postMessage({ from: page, free: 1 });
  });
  addEventListener('pageshow', e => { if (e.persisted) { started = away = false; ensure(); } });
  addEventListener('visibilitychange', () => {
    if (document.hidden || !started) return;
    if (away) { takeOver(); return; }
    if (!client || !client.connected) { scheduleReconnect(); return; }
    publishPresence(); publishRoom(); if (Date.now() - pulled > 30000) pull();
  });
  addEventListener('online', () => { if (started && (!client || !client.connected)) scheduleReconnect(); });

  Lobby.colors = GAME_COLORS;
  window.Lobby = Lobby;
})();
