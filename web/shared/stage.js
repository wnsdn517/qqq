/* The page around a board, as on the Quoridor page: a lobby where the game plays by itself, one opponent to pick, the bare
   board, the outlook, the player for past positions and the records as pictures. Used by reversi, amazons, abalone and janggi.
     Stage.page({title, label, logo})   writes the page (first thing in <body>, before fx.js rearranges it)
     Stage.worker(source, wasm)         an engine in a worker of its own: ask(limit, fn, ...args) -> promise, ponder(...), stop()
     Stage.mount(G)                     G: the game (see reversi.html). Seats are 0 and 1 and seat 0 always moves first; a position
                                        is a plain object {turn, over: null | 0 | 1 | 2 (draw), ...} that is never changed; a move is a
                                        number or a string. The player's own side sits at the bottom and has the first of the game's two colours;
                                        hues [mine, the other's]: what they are called (they are set by data-look, see quoridor.css).
       a game may also have (janggi.html): names [seat 0, seat 1]: sides with a name and a colour of their own, whoever plays them;
       from(record) -> what start() takes, codes(record), keep(position) -> more to save; gate(level) -> promise: may it start?;
       why(position): how it ended; room {head(position), read(entry)}: the first entry of an online list, the host's settings;
       steps: one side may move several times in a row (connect6), which is no pass; place: pieces are only ever set down, none travels;
       keys [{id, label(position), on(position), run(), show(position)?}]: more buttons beside 무르기; vague: the judge is too rough
       to call a move a mistake, so there is no review; long: a move takes a wide line in the record; was {old: new}: levels that once had another name; solved: a sure judgement is the truth and may say `left`, the moves until the end
       (minus: seat 1 wins), so only a move that changes the result is a mistake; above: another art of the same game, seen from straight above (위에서 보기 in the settings).
       took(position, seat) -> {is, html}: the pieces this side has taken, beside its name (each child with data-k, its kind); the last one taken in the game is ringed
       takes(position, move, next) -> [{at: [x, y], w, k, html, turned}]: the pieces this move takes, which fly there. Stage.spoils makes both for boards of men
       fair: [4 weights]: after an online game, how much the moves look like an engine's (see likeness)
       note(move, position, next) -> {pic, t, cap, way, tag}: how the move reads in the list, with small pictures
       tally(position, seat) -> {n, title}: the number beside a name; state, tell: a line under it, tell in full ink for what this side must not miss
       Stage.field(name, options, get, set, tell, key) adds a choice to the lobby; key: its name in a link
     A link may set the lobby (the button beside 시작 makes one): ?with=ai | local | online, level=easy | normal | hard | max, first=1 | 2 (which of the two
     buttons of 선공) and the keys of the game's own choices, e.g. konane/?with=ai&level=hard&size=10 */
(() => {
  'use strict';
  (window.I18N_NEED ||= []).push('board');      // its texts (i18n.js)
  const T = x => window.I18n && I18n.t ? I18n.t(x) : x;
  const ME = document.currentScript?.src || location.href;
  const ic = (d, w = 2) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const LOG = '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><rect x="4.8" y="3.5" width="14.4" height="17" rx="3.2" fill="currentColor" fill-opacity=".18"/><path d="M8.7 8.3h6.6M8.7 12h6.6M8.7 15.7h3.6"/></g></svg>';
  const COPY = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/></svg>';
  const SEND = '<path d="M9.5 14.5l5-5M8 11l-2.300 2.300a3.530 3.530 0 0 0 5 5L13 16M16 13l2.300-2.300a3.530 3.530 0 0 0-5-5L11 8"/>';
  // G.house (house.js): what else can be played, with the computer too (house-ai.js). Its position is made by G.start(house.begin()), the record keeps `house` and the names `hr` (G.keep); G.blind(state): no judge knows this game, G.artOf(state): the table it needs
  const FIELDS = [];      // the choices with a key: {key, box, options, get, set}
  const LV = { easy: '쉬움', normal: '보통', hard: '강함', max: '최강' };

  // first, rows, more, pages, tools: markup of a game's own in the lobby (before the opponents, after them, after 시작, beside the first page, under 무르기)
  // above, below: around the board, in the place of the two seats; end: last in the rail; local [name, title] of the second tab; judge false: a game without chances (these for Blokus, which two to four play)
  function page({ title, label, logo, first = '', rows = '', more = '', pages = '', tools = '', above, below, end = '', local = ['둘이서', '한 기기로 친구와 번갈아 두기'], judge = true }) {
    const seat = (id, cls) => `<div class="seat-bar ${cls}" id="bar${id}"><span class="chip" aria-hidden="true"><i class="cd"><i></i></i><i class="cd"><i></i></i><i class="cd"><i></i></i></span>
      <div class="who"><span class="name"><span id="name${id}"></span><span class="sub" id="sub${id}" hidden></span></span><span class="state" id="state${id}" aria-live="polite"></span></div><div class="took" id="took${id}"></div>
      <button type="button" class="seat-ai" id="ai${id}" hidden title="이쪽을 AI에게 맡기기">AI에게</button><div class="count walls" id="cnt${id}"></div></div>`;
    const key = (k, name, tip, d) => `<button type="button" data-k="${k}"${k === 'play' ? ' class="play"' : ''} aria-label="${name}"${tip ? ` title="${tip}"` : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg></button>`;
    document.currentScript.insertAdjacentHTML('beforebegin', `<div id="lobbyFree" aria-hidden="true"></div>
<div class="app">
  <header><a class="logo" href="../" title="홈 · 모든 게임" aria-label="홈으로">${logo}</a><h1>${title}</h1><b class="rule-tag" id="ruleTag" hidden></b>
    <div class="tabs" role="tablist"><button role="tab" id="tabAi" aria-selected="true">AI 대전</button><button role="tab" id="tabLocal" aria-selected="false" title="${local[1]}">${local[0]}</button></div></header>
  <div class="game">${above ?? seat('Top', 'opp')}<div class="board-wrap"><svg id="board" viewBox="0 0 524 524" role="img" aria-label="${label}"></svg></div>${below ?? seat('Bot', 'you')}
    <div class="status" id="status" role="status"><span id="statusText"></span><button type="button" class="res-log" id="resLog" title="기보" aria-label="기보">${LOG}</button><span id="statusBtns" class="row"></span></div></div>
  <aside class="rail">
    <section class="panel controls">
      <div class="row play-only"><button class="btn grow" id="undoBtn">무르기</button><button class="btn grow" id="newBtn">새 게임</button></div>
      <div class="prep setup-only" id="prep"><div class="prep-page" id="prepMain">${first}
        <div class="field" id="engineRow"><div class="field-h"><span class="lbl">상대</span></div><div class="foes" id="foes" role="radiogroup" aria-label="상대 AI"></div><div class="foe-info" id="foeInfo"></div></div>${rows}
        <button type="button" class="prep-sum" id="prepSum" aria-expanded="false" hidden></button>
        <div class="field" id="colorRow"><div class="field-h"><span class="lbl">선공</span></div><div class="seg" id="colorSeg"><button type="button" data-v="0"></button><button type="button" data-v="1"></button></div></div>
        ${more}<p class="setup-note" id="setupNote" hidden></p>
        <div class="start-row" id="startRow"><button type="button" class="btn primary big" id="startBtn">시작</button><button type="button" class="btn big" id="linkBtn" title="이 설정으로 링크 보내기" aria-label="이 설정으로 링크 보내기">${ic(SEND)}</button></div></div>${pages}</div>${tools}
    </section>
    ${judge ? `<section class="panel eval play-only" id="evalPanel" aria-label="형세 분석과 승률" hidden>
      <div class="panel-head"><h3>형세</h3><span class="moves-count" id="evalSrc"></span><span class="verdict" id="winVerdict"></span></div>
      <div class="odds" id="odds" role="img"><canvas id="oddsCv"></canvas><i class="od-a" id="winL"></i><i class="od-b" id="winR"></i><b class="od-n a" id="winLab1"></b><b class="od-n b" id="winLab2"></b></div>
      <svg class="wingraph" id="winGraph" viewBox="0 0 300 64" preserveAspectRatio="none" role="img" aria-label="수마다 승률 변화 (누르면 그 수로)"></svg></section>` : ''}
    <div id="onlineSlot"></div>
    <section class="panel moves" aria-label="수 기록">
      <div class="moves-head"><h3>수 기록</h3><span class="moves-count" id="moveCount"></span><button type="button" class="moves-copy" id="copyMoves" disabled title="기보 복사">${COPY}<span>복사</span></button></div>
      <div class="moves-sum" id="moveSum" hidden><span></span><b></b><b></b></div>
      <div class="alike" id="alike" hidden><p><b>AI와 같은 수</b><small id="alikeN"></small></p><p class="al-row"><span>나</span><i></i><b></b></p><p class="al-row"><span>상대</span><i></i><b></b></p><p class="al-say" id="alikeSay"></p></div><ol class="moves-list" id="moveList"></ol></section>
    <section class="panel viewer" id="viewer" aria-label="기록 보기" hidden>
      <div class="vw-now"><b id="vwMove"></b><span class="vw-mark" id="vwMark"></span><span class="vw-n" id="vwN"></span><button type="button" class="vw-x vw-log" id="vwLog" title="기보" aria-label="기보">${LOG}</button><button type="button" class="vw-x" id="vwCopy" title="기보 복사" aria-label="기보 복사">${COPY}</button><button type="button" class="vw-x" id="vwX">${ic('<path d="M7 7l10 10M17 7 7 17"/>', 2.2)}</button></div>
      <svg class="wingraph vw-graph" id="vwGraph" viewBox="0 0 300 64" preserveAspectRatio="none" aria-hidden="true"></svg><input type="range" class="vw-range" id="vwRange" min="0" aria-label="수 위치">
      <div class="vw-keys" id="vwKeys">${key('first', '처음', '처음 (Home)', '<path d="M7 6v12M18 6.5 10.5 12l7.5 5.5z"/>')}${key('prev', '이전 수', '이전 수 (←)', '<path d="M15 5.5 8.5 12l6.5 6.5"/>')}${key('play', '재생', '', '<path class="go" d="M8.5 5.5v13L19 12z"/><path class="stop" d="M8.5 6v12M15.5 6v12"/>')}${key('next', '다음 수', '다음 수 (→)', '<path d="M9 5.5 15.5 12 9 18.5"/>')}${key('last', '마지막', '마지막 (End)', '<path d="M17 6v12M6 6.5l7.5 5.5L6 17.5z"/>')}</div>
      <div class="vw-tour" id="vwTour" hidden><p class="tr-line played"><span>둔 수</span><i></i><b id="trTo"></b></p><p class="tr-line better"><span>더 좋은 수</span><i></i><b id="trFrom"></b></p>
        <div class="vw-acts"><button type="button" class="btn" id="trPrev">이전</button><button type="button" class="btn primary" id="trNext">다음 장면</button></div></div>
      <div class="vw-acts" id="vwActs"><button type="button" class="btn" id="vwReview">돌아보기</button><button type="button" class="btn" id="vwGo">여기서 이어 두기</button></div>
      <div class="vw-acts vw-pick" id="vwPick" hidden><button type="button" class="btn" data-k="0"></button><button type="button" class="btn" data-k="1"></button><button type="button" class="btn" data-k="2">둘이서</button></div>
    </section>
    <section class="panel records" aria-label="이 게임의 기록"><div id="recList"></div></section>${end}
  </aside>
</div><div class="sheet-bg" id="sheetBg"></div>`);
  }

  // one more choice in the lobby: options [[value, name]]; tell() -> a line about the one picked
  function field(name, options, get, set, tell, key) {
    const box = document.createElement('div'), seg = document.createElement('div'), paint = () => { for (const b of seg.children) b.setAttribute('aria-pressed', b.dataset.v === String(get())); if (tell) told.textContent = tell(); }, told = document.createElement('p');
    box.className = 'field extra'; box.innerHTML = '<div class="field-h"><span class="lbl"></span></div>'; box.querySelector('.lbl').textContent = name; seg.className = 'seg'; box.append(seg); if (tell) { told.className = 'field-told'; box.append(told); }
    for (const [v, t] of options) { const b = document.createElement('button'); b.type = 'button'; b.dataset.v = v; b.textContent = t; b.onclick = () => { set(v); paint(); Stage.redo?.(); }; seg.append(b); }
    paint(); document.getElementById('setupNote').before(box); if (key) FIELDS.push({ key, box, get, set(v) { if (options.some(q => String(q[0]) === v)) { set(v); paint(); } } });
  }

  // ---------- an engine in a worker of its own ----------
  // source: a function that makes the engine. A worker that does not answer within `limit` ms is replaced and the answer is null
  function worker(source, wasm) {
    const src = 'const E=(' + source + ')();let job=null;'
      + 'function slice(){const j=job;if(!j)return;if(Date.now()>j.until){job=null;return;}const r=E[j.fn](...j.args);if(!job)return;'
      + 'if(!r||r.exact||r.wld||r.move<0||!r.depth||r.depth>=j.stop){job=null;return;}setTimeout(slice,0);}'
      + 'onmessage=e=>{const d=e.data;if(d.wasm){E.useWasm(d.wasm);return;}if(d.stop){job=null;return;}'
      + 'if(d.ponder){job={...d.ponder,until:Date.now()+d.ponder.ms};setTimeout(slice,0);return;}job=null;postMessage({id:d.id,r:E[d.fn](...d.args)});};';
    let w = null, mod = null, seq = 0; const wait = new Map();
    const fail = () => { try { w?.terminate(); } catch { } w = null; for (const q of wait.values()) { clearTimeout(q.t); q.ok(null); } wait.clear(); };
    const open = () => {
      try { w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' }))); } catch { w = null; return; }
      w.onmessage = e => { const q = wait.get(e.data.id); if (q) { wait.delete(e.data.id); clearTimeout(q.t); q.ok(e.data.r); } };
      w.onerror = fail; if (mod) w.postMessage({ wasm: mod });
    };
    if (wasm) wasm.then(m => { mod = m; if (m && w) w.postMessage({ wasm: m }); });
    return {
      get wasm() { return !!mod; },
      ask(limit, fn, ...args) { if (!w) open(); if (!w) return Promise.resolve(null); const id = ++seq; return new Promise(ok => { wait.set(id, { ok, t: setTimeout(fail, limit) }); w.postMessage({ id, fn, args }); }); },
      ponder(ms, stop, fn, ...args) { if (!w) open(); if (w) w.postMessage({ ponder: { ms, stop, fn, args } }); },
      stop() { if (w) w.postMessage({ stop: true }); },
    };
  }

  // ---------- sounds: the hall of the Quoridor page, with other things falling in it ----------
  function voices(delay) {
    const { on, tone, rub, glass } = QSound.kit;
    const any = f => f*(.965 + Math.random()*.07);      // no two stones sound quite alike
    return {
      ...QSound.after(QSound.voices(() => ({ near: 4, mine: true })), delay),
      // a stone set down: a short hard click and a dull floor under it. No note that falls: in the echo of the hall that was a temple block
      put: on((a, b, t) => { const k = any(1); rub(a, b, t, { type: 'highpass', f: 4600*k, vol: .2, len: .012, up: .001 }); for (const [f, vol, len] of [[2380, .07, .024], [3710, .05, .018], [5530, .03, .012]]) tone(a, b, t, f*k, { up: .001, vol, len }); rub(a, b, t, { type: 'lowpass', f: 1100*k, to: 320, vol: .5, len: .045 }); tone(a, b, t, 118*k, { vol: .26, len: .05 }); rub(a, b, t + .021*k, { f: 3300, vol: .06, len: .01, up: .001 }); }, { takes: 4 }),
      // a marble: the click of glass on stone, rolling, and the long way down
      hit: on((a, b, t) => { const f = any(2150); tone(a, b, t, f, { vol: .16, len: .05 }); tone(a, b, t, f*1.619, { vol: .07, len: .03 }); rub(a, b, t, { f: 3600, vol: .16, len: .02, q: .9 }); tone(a, b, t, 150, { vol: .2, len: .05 }); }, { takes: 3 }),
      roll: on((a, b, t) => { rub(a, b, t, { f: 700, to: 340, up: .03, len: .12, vol: .45, q: 1.4 }); }),
      fall: on((a, b, t) => { tone(a, b, t, 760, { to: 130, up: .02, vol: .12, len: .5 }); tone(a, b, t + .36, 62, { to: 40, vol: .42, len: .5 }); rub(a, b, t + .36, { type: 'lowpass', f: 700, to: 140, vol: .26, len: .2 }); }),
      // over the rim and into water: a short way down, the slap, the gulp of air behind it, spray and the last drops
      slip: on((a, b, t) => { tone(a, b, t, 620, { to: 210, up: .02, vol: .07, len: .26 }); rub(a, b, t, { f: 900, to: 420, up: .02, vol: .10, len: .12, q: 1.2 }); }),
      splash: on((a, b, t) => {
        const k = any(1); rub(a, b, t, { type: 'lowpass', f: 1500*k, to: 220, vol: .62, len: .17, up: .002 }); tone(a, b, t, 176*k, { to: 54, up: .003, vol: .44, len: .26 }); rub(a, b, t + .01, { f: 1500*k, to: 3400, up: .03, vol: .20, len: .42, q: .6 });
        tone(a, b, t + .085, 215*k, { to: 560*k, up: .012, vol: .20, len: .11 }); tone(a, b, t + .175, 300*k, { to: 760*k, up: .010, vol: .10, len: .08 });
        for (const [d, f, vol] of [[.40, 980, .045], [.53, 1320, .032], [.70, 1120, .022]]) tone(a, b, t + d*k, f*any(1), { to: f*1.7, up: .003, vol, len: .045 });
      }, { takes: 3 }),
      tray: on((a, b, t) => { tone(a, b, t, 1500, { vol: .06, len: .06 }); tone(a, b, t + .07, 1350, { vol: .03, len: .05 }); }),
      // a wooden piece snapped down on a thick hollow board; one that turns over on its way
      koma: on((a, b, t) => { const k = any(1); rub(a, b, t, { type: 'highpass', f: 3900*k, vol: .24, len: .010, up: .001 }); for (const [f, vol, len] of [[1240, .15, .034], [1930, .09, .024], [3080, .05, .015]]) tone(a, b, t, f*k, { up: .001, vol, len }); rub(a, b, t, { type: 'lowpass', f: 900*k, to: 300, vol: .5, len: .05 }); tone(a, b, t, 172*k, { vol: .28, len: .09 }); }, { takes: 4 }),
      promote: on((a, b, t) => { glass(a, b, t + .01, 440, .08, .7); glass(a, b, t + .07, 659.26, .08, .9); glass(a, b, t + .13, 987.77, .05, 1); rub(a, b, t, { f: 1800, to: 4600, up: .08, vol: .05, len: .22, q: .8 }); }),
      // a clockwork: a plate let go of its catch, the ratchet that runs while it turns, and the plate that falls back into its well; the clock itself
      unlatch: on((a, b, t) => { rub(a, b, t, { type: 'highpass', f: 3400, vol: .13, len: .012, up: .001 }); tone(a, b, t, 1240, { to: 1720, up: .002, vol: .06, len: .05 }); tone(a, b, t + .02, 310, { vol: .07, len: .05 }); rub(a, b, t + .02, { f: 900, to: 2200, up: .06, vol: .05, len: .08, q: 1.2 }); }),
      gear: on((a, b, t) => { for (let i = 0; i < 6; i++) { const at = t + .035 + .40*Math.pow(i/5.6, .82)*any(1), f = 2300 - i*130; rub(a, b, at, { type: 'highpass', f: 3900, vol: .10, len: .007, up: .001 }); tone(a, b, at, f, { up: .001, vol: .055, len: .022 }); tone(a, b, at, f*.37, { up: .001, vol: .05, len: .03 }); } rub(a, b, t, { f: 520, to: 760, up: .16, vol: .10, len: .26, q: 1.6 }); }, { takes: 3 }),
      seat: on((a, b, t) => { const k = any(1); rub(a, b, t, { type: 'lowpass', f: 1000, to: 160, vol: .62, len: .10 }); tone(a, b, t, 112*k, { to: 62, vol: .46, len: .24 }); for (const [f, vol, len] of [[418, .13, .34], [688, .085, .26], [1130, .055, .18], [2210, .03, .09]]) tone(a, b, t, f*k, { up: .001, vol, len }); rub(a, b, t, { type: 'highpass', f: 3000, vol: .13, len: .012, up: .001 }); rub(a, b, t + .05, { f: 2600, vol: .035, len: .06, q: 2 }); }, { takes: 4 }),
      ...Object.fromEntries([['tick', 1], ['tock', .78]].map(([k, q]) => [k, on((a, b, t) => { rub(a, b, t, { type: 'highpass', f: 3200*q, vol: .07, len: .008, up: .001 }); tone(a, b, t, 1480*q, { up: .001, vol: .07, len: .035 }); tone(a, b, t, 560*q, { up: .001, vol: .10, len: .07 }); tone(a, b, t, 190*q, { vol: .10, len: .08 }); })])),
      // check: one deep beat and the crackle of the ember; its answer: cold water on it; mate: two beats and the floor under them
      check: on((a, b, t) => { tone(a, b, t, 104, { to: 46, vol: .5, len: .42 }); rub(a, b, t, { type: 'lowpass', f: 620, to: 120, vol: .34, len: .2 }); rub(a, b, t + .03, { f: 5200, to: 2400, up: .05, vol: .06, len: .5, q: .7 }); for (const d of [.09, .17, .22, .34, .47]) rub(a, b, t + d*any(1), { type: 'highpass', f: 4200, vol: .05, len: .012, up: .001 }); }),
      parry: on((a, b, t) => { rub(a, b, t, { type: 'highpass', f: 2600, to: 5200, up: .02, vol: .09, len: .5 }); tone(a, b, t, 150, { to: 82, vol: .26, len: .2 }); glass(a, b, t + .02, 587.33, .09, .7); glass(a, b, t + .09, 880, .06, .8); }),
      mate: on((a, b, t) => { for (const [d, v] of [[0, .5], [.24, .58]]) { tone(a, b, t + d, 88, { to: 38, vol: v, len: .6 }); rub(a, b, t + d, { type: 'lowpass', f: 700, to: 90, vol: .4, len: .26 }); } rub(a, b, t + .26, { f: 4600, to: 1400, up: .06, vol: .07, len: .9, q: .7 }); }),
      // a metal ring set down on lacquer; five discs that rise and go out; the ring that is won, coming to rest beside the board
      halo: on((a, b, t) => { const k = any(1); rub(a, b, t, { type: 'highpass', f: 4200*k, vol: .11, len: .010, up: .001 }); for (const [f, vol, len] of [[1860, .055, .30], [2790, .035, .20], [4470, .016, .12]]) tone(a, b, t, f*k, { up: .002, vol, len }); rub(a, b, t, { type: 'lowpass', f: 1000, to: 300, vol: .42, len: .045 }); tone(a, b, t, 138*k, { vol: .22, len: .07 }); }, { takes: 4 }),
      // a stone snapped down on a thick board of wood: a short click, and the hollow under it answers
      goban: on((a, b, t) => { const k = any(1); rub(a, b, t, { type: 'highpass', f: 4200*k, vol: .20, len: .010, up: .001 }); for (const [f, vol, len] of [[2050, .10, .022], [3240, .05, .014], [610, .11, .06]]) tone(a, b, t, f*k, { up: .001, vol, len }); rub(a, b, t, { type: 'lowpass', f: 820*k, to: 200, vol: .56, len: .07 }); tone(a, b, t, 164*k, { vol: .30, len: .15 }); tone(a, b, t, 92*k, { vol: .24, len: .20 }); }, { takes: 5 }),
      // a drop that falls into a shallow well
      drop: on((a, b, t) => { const k = any(1); tone(a, b, t, 520*k, { to: 980*k, up: .004, vol: .13, len: .07 }); tone(a, b, t + .035, 760*k, { to: 1240*k, up: .004, vol: .05, len: .06 }); rub(a, b, t, { type: 'lowpass', f: 700*k, to: 240, vol: .40, len: .05 }); tone(a, b, t, 120*k, { vol: .20, len: .06 }); }, { takes: 5 }),
      // thick glass set down on glass
      pane: on((a, b, t) => { const k = any(1); rub(a, b, t, { type: 'highpass', f: 5000*k, vol: .12, len: .008, up: .001 }); for (const [f, vol, len] of [[1420, .085, .13], [2310, .045, .09], [3890, .018, .05]]) tone(a, b, t, f*k, { up: .001, vol, len }); rub(a, b, t, { type: 'lowpass', f: 900*k, to: 280, vol: .42, len: .045 }); tone(a, b, t, 126*k, { vol: .22, len: .06 }); }, { takes: 4 }),
      // ice that breaks over deep water; a pebble set down in shallow water
      ice: on((a, b, t) => { const k = any(1); rub(a, b, t, { type: 'highpass', f: 3000*k, vol: .26, len: .02, up: .001 }); for (const [d, f, vol] of [[0, 2300, .10], [.035, 1750, .08], [.08, 2700, .05]]) { rub(a, b, t + d*k, { f: f*k, vol: vol*1.6, len: .022, up: .001, q: 1.2 }); tone(a, b, t + d*k, f*.62*k, { to: f*.40, up: .001, vol: vol*.5, len: .05 }); } rub(a, b, t, { type: 'lowpass', f: 620, to: 130, vol: .5, len: .16 }); tone(a, b, t + .05, 240*k, { to: 96, up: .01, vol: .16, len: .16 }); }, { takes: 4 }),
      pebble: on((a, b, t) => { const k = any(1); for (const [f, vol, len] of [[1650, .10, .026], [2540, .05, .018]]) tone(a, b, t, f*k, { up: .001, vol, len }); rub(a, b, t, { type: 'lowpass', f: 900*k, to: 260, vol: .46, len: .05 }); tone(a, b, t, 132*k, { vol: .24, len: .06 }); tone(a, b, t + .03, 420*k, { to: 760*k, up: .008, vol: .045, len: .07 }); }, { takes: 4 }),
      // hot iron on an anvil; a carved bone set down in snow on planks
      anvil: on((a, b, t) => { const k = any(1); rub(a, b, t, { type: 'highpass', f: 3600*k, vol: .16, len: .012, up: .001 }); for (const [f, vol, len] of [[1180, .075, .34], [1905, .055, .24], [3120, .030, .15], [4730, .014, .08]]) tone(a, b, t, f*k, { up: .001, vol, len }); rub(a, b, t, { type: 'lowpass', f: 760, to: 180, vol: .5, len: .07 }); tone(a, b, t, 92*k, { vol: .32, len: .10 }); }, { takes: 4 }),
      bone: on((a, b, t) => { const k = any(1); for (const [f, vol, len] of [[820, .13, .038], [1370, .07, .024]]) tone(a, b, t, f*k, { up: .001, vol, len }); rub(a, b, t, { type: 'lowpass', f: 700*k, to: 220, vol: .46, len: .06 }); tone(a, b, t, 128*k, { vol: .26, len: .09 }); rub(a, b, t + .015, { f: 5200, to: 3000, up: .02, vol: .05, len: .10, q: .6 }); }, { takes: 4 }),
      five: on((a, b, t) => { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => glass(a, b, t + i*.055, f, .10, 1.1)); tone(a, b, t, 98, { up: .05, vol: .26, len: .7 }); }),
      rise: on((a, b, t) => { rub(a, b, t, { f: 380, to: 3600, up: .42, len: .3, vol: .10, q: .8 }); [392, 493.88, 587.33, 783.99, 987.77].forEach((f, i) => glass(a, b, t + .05 + i*.055, f, .055, .8)); }),
      won: on((a, b, t) => { for (const [f, vol, len] of [[930, .09, .9], [1395, .06, .7], [2350, .03, .4]]) tone(a, b, t, f, { up: .002, vol, len }); tone(a, b, t, 70, { to: 48, vol: .42, len: .5 }); glass(a, b, t + .04, 587.33, .09, 1.2); glass(a, b, t + .12, 880, .07, 1.4); }),
      // an orb rushes off, light gathers, the arrow leaves, a stone breaks through the floor
      orb: on((a, b, t) => { rub(a, b, t, { f: 500, to: 2600, up: .09, len: .13, vol: .1, q: .8 }); glass(a, b, t + .15, 392, .2, .6); }),
      load: on((a, b, t) => { tone(a, b, t, 240, { to: 980, up: .19, vol: .07, len: .05, type: 'triangle', cut: 1800 }); }),
      shot: on((a, b, t) => { rub(a, b, t, { f: 4200, to: 900, vol: .2, len: .12, q: .7 }); tone(a, b, t, 1320, { to: 330, vol: .1, len: .12 }); }),
      stone: on((a, b, t) => { tone(a, b, t, 96, { to: 44, vol: .5, len: .34 }); rub(a, b, t, { type: 'lowpass', f: 900, to: 180, vol: .3, len: .16 }); rub(a, b, t + .02, { f: 2600, vol: .06, len: .05, q: 1 }); }),
      // a figure sets foot, a storey comes down on the last one, a dome closes it
      step: on((a, b, t) => { const k = any(1); rub(a, b, t, { type: 'lowpass', f: 900*k, to: 300, vol: .7, len: .045 }); rub(a, b, t, { f: 2800*k, vol: .05, len: .014, up: .001 }); }, { takes: 3 }),
      ...Object.fromEntries([['block', 0], ['dome', 1]].map(([k, dome]) => [k, on((a, b, t) => { tone(a, b, t, 128, { to: 52, vol: .46, len: .26 }); rub(a, b, t, { type: 'lowpass', f: 1100, to: 200, vol: .28, len: .13 }); rub(a, b, t + .015, { f: 3000, vol: .07, len: .04, q: 1 }); if (dome) { glass(a, b, t + .05, 392, .10, .9); glass(a, b, t + .13, 587.33, .07, .8); } })])),
    };
  }

  // ---------- what each side has taken, on a board of men ----------
  // men(position) -> for each cell -1 | seat + 2*kind; start: that of the first position; at(cell) -> its middle; w: how wide a man is; signs: a picture for each kind (100 x 100); bare: no disc under it; one: all kinds count as one
  function spoils({ men, start, at, w, signs = [], bare, one }) {
    const count = (b, seat) => { const n = []; for (const v of b) if (v >= 0 && v % 2 === seat) { const k = one ? 0 : v >> 1; n[k] = (n[k] || 0) + 1; } return n; }, full = [0, 1].map(c => count(start, c));
    const html = k => bare ? `<svg viewBox="0 0 100 100" aria-hidden="true"><path class="spoil" fill-rule="evenodd" d="${signs[k]}"/></svg>` : `<svg viewBox="-17 -17 34 34" aria-hidden="true"><circle class="spoil" r="14.500"/>${signs[k] ? `<path class="spoil-sign" fill-rule="evenodd" d="${signs[k]}" transform="scale(.19) translate(-50 -50)"/>` : ''}</svg>`;
    return {
      took(s, seat) {
        const now = count(men(s), 1 - seat), lost = Array.from(full[1 - seat], (n, k) => (n || 0) - (now[k] || 0)); for (let k = 1; k < lost.length; k++) if (lost[k] < 0) { lost[0] += lost[k]; lost[k] = 0; }      // a man that became more was not taken
        const got = lost.map((n, k) => [k, n]).filter(q => q[1] > 0).reverse(); return { is: got.map(([k, n]) => k + ':' + n).join(' '), html: got.map(([k, n]) => `<span data-k="m${k}">${html(k)}${n > 1 ? `<b>${n}</b>` : ''}</span>`).join('') };
      },
      takes(s, m, q) { const a = men(s), b = men(q), foe = 1 - s.turn, got = []; a.forEach((v, c) => { if (v >= 0 && v % 2 === foe && (b[c] < 0 || b[c] % 2 !== foe)) { const k = one ? 0 : v >> 1; got.push({ at: at(c), w, k: 'm' + k, html: html(k), turned: false }); } }); return got; },
    };
  }

  // ---------- parts of a board page that do not ask how its game flows: mount below is made of them, and so is the Quoridor page, whose game is its own ----------
  const $ = id => document.getElementById(id), still = matchMedia('(prefers-reduced-motion: reduce)');
  const setLine = (e, t) => { if (e.textContent !== t) e.textContent = t; };
  const clock = ms => { if (ms == null) return ''; const x = Math.round(ms/1000); return ms < 9950 ? Math.max(.1, ms/1000).toFixed(1) + '초' : x < 60 ? x + '초' : Math.floor(x/60) + ':' + String(x % 60).padStart(2, '0'); };
  const spentOn = ms => ms == null || ms < 1000 ? '' : ms < 59500 ? Math.round(ms/1000) + '초' : clock(ms);      // a move made at once needs no time beside it
  const eloAfter = (e, foe, score) => ({ r: Math.max(100, Math.round(e.r + Records.step(e.n)*(score - 1/(1 + 10 ** ((foe - e.r)/400))))), n: e.n + 1 });      // a rating { r, n } after one more game
  const eloLine = (from, to) => `Elo\u00a0${from}\u00a0→\u00a0${to}\u00a0(${to < from ? '' : '+'}${to - from})`;
  const leads = (p, name) => { const lead = Math.abs(p - .5), who = name(p > .5 ? 0 : 1); return lead < .08 ? '팽팽함' : lead < .2 ? `${who} 조금 유리` : lead < .38 ? `${who} 유리` : `${who} 크게 유리`; };
  // the end of a game in a room: another one, or out of the room
  const roomBtns = away => [['나가기', () => Online.leave(), away], ...(away ? [] : [['새 게임', () => Online.requestRematch(), true]])];

  // the last move is played out before anything is said about it: until then the rows around the board step back, and the table's time runs slower
  function finish(scene, again) {
    let till = 0; return { on: () => performance.now() < till, start(rest) { if (!rest) return; till = performance.now() + rest; scene.slow(.5, 850); scene.hush(.4, 200); setTimeout(() => { if (performance.now() < till - 4) return; till = 0; scene.hush(0); again(); }, rest + 8); } };
  }

  // the line under the board: say({ text, btns: [[label, run, primary]], end: the game is over, res: win | loss | end, prize: [Records.prize, whose] }).
  // A plain message is small, and a tap takes it away until there is another
  function statusLine() {
    const box = $('status'), t = $('statusText'), b = $('statusBtns'); let key = '', stay = '';
    box.addEventListener('click', e => { if (e.target.closest('button') || !box.classList.contains('plain')) return; stay = t.textContent; box.classList.add('gone'); });
    return ({ text, btns = [], end = false, res = '', prize }) => {
      const plain = !btns.length && !end; box.classList.toggle('result', end); box.classList.toggle('plain', plain); if (!plain || stay !== text) stay = ''; box.classList.toggle('gone', plain && stay === text); box.dataset.res = end ? res : '';
      if (!end) { delete t.dataset.t; setLine(t, text); }
      else if (t.dataset.t !== text) {
        const [head, ...rest] = text.split(' · '), h = document.createElement('b'), sm = document.createElement('small'), l = text.includes('→') ? rest.filter(x => !/^\d+수$/.test(x)) : rest, long = x => /요$/.test(x); t.dataset.t = text; h.textContent = head;      // a sentence has a line of its own
        sm.textContent = l.filter(x => !long(x)).join(' · '); for (const x of l.filter(long)) { const e = document.createElement('span'); e.textContent = x; sm.append(e); } t.replaceChildren(h, ' ', sm); if (prize?.[0]) UI.prize(t, ...prize);
      }
      const k = btns.map(x => x[0]).join('|'); if (k !== key) { key = k; b.textContent = ''; for (const [label, fn, primary] of btns) { const e = document.createElement('button'); e.className = 'btn' + (primary ? ' primary' : ''); e.textContent = label; e.onclick = fn; b.append(e); } }
    };
  }

  // through every point, never past it (monotone cubic): y, one every dx
  function smooth(y, dx) {
    const n = y.length - 1, d = [], m = [], f = x => x.toFixed(2); for (let i = 0; i < n; i++) d.push(y[i + 1] - y[i]);
    for (let i = 0; i <= n; i++) m.push(i === 0 ? d[0] || 0 : i === n ? d[n - 1] : d[i - 1]*d[i] <= 0 ? 0 : 2*d[i - 1]*d[i]/(d[i - 1] + d[i]));
    let s = `M0,${f(y[0])}`; for (let i = 0; i < n; i++) s += `C${f((i + 1/3)*dx)},${f(y[i] + m[i]/3)} ${f((i + 2/3)*dx)},${f(y[i + 1] - m[i + 1]/3)} ${f((i + 1)*dx)},${f(y[i + 1])}`; return s;
  }
  // the curve of the chances, in the outlook and (on a phone) in the player of past positions; bad: the numbers of the moves that were mistakes: draw({ v: the chance of seat 0 after each move or null, at, p, label(p) }) glides to its new values, a press or a drag on it goes to that move
  function curve(seek) {
    const all = [$('winGraph'), $('vwGraph')].filter(Boolean); let drawn = null, goal = null, glide = 0, glideAt = 0, down = false, last = -1;
    function paint() {
      const dx = 300/Math.max(1, drawn.n), end = (drawn.v.length - 1)*dx, d = drawn.v.length > 1 ? smooth(drawn.v.map(q => 2 + (1 - q)*60), dx) : '', x = (goal.at*dx).toFixed(1);
      for (const g of all) {
        if (!g.firstChild) g.innerHTML = '<line class="mid" x1="0" y1="32" x2="300" y2="32"/><path class="area"/><path class="ln"/><path class="bad"/><line class="now" y1="0" y2="64"/><path class="here"/>';
        const [, area, ln, bad, at, here] = g.children; ln.setAttribute('d', d); area.setAttribute('d', d && d + `L${end.toFixed(2)},64L0,64Z`); for (const e of [at, here]) e.setAttribute('visibility', goal.n ? 'visible' : 'hidden'); at.setAttribute('x1', x); at.setAttribute('x2', x);
        const dot = i => { const q = drawn.v[Math.min(drawn.v.length - 1, i)]; return `M${(i*dx).toFixed(1)},${(2 + (1 - q)*60).toFixed(1)}h.01`; }; bad.setAttribute('d', (goal.bad || []).map(i => dot(i + 1)).join('')); here.setAttribute('d', dot(goal.at));
      }
      goal.label(drawn.p);
    }
    function step(t) {
      const k = 1 - Math.exp(-Math.min(100, Math.max(1, t - glideAt))/90); glideAt = t; if (!drawn || drawn.v.length !== goal.v.length) drawn = { v: goal.v.slice(), n: goal.n, p: goal.p };
      let far = Math.abs(goal.n - drawn.n)/Math.max(1, goal.n) + Math.abs(goal.p - drawn.p); drawn.n += (goal.n - drawn.n)*k; drawn.p += (goal.p - drawn.p)*k;
      drawn.v.forEach((x, i) => { const d = goal.v[i] - x; far = Math.max(far, Math.abs(d)); drawn.v[i] = x + d*k; });
      if (far < .002) { drawn = { v: goal.v.slice(), n: goal.n, p: goal.p }; glide = 0; } else glide = requestAnimationFrame(step); paint();
    }
    const to = e => { const g = e.currentTarget, n = +g.dataset.n || 0; if (!n) return; const r = g.getBoundingClientRect(), i = Math.max(0, Math.min(n, Math.round((e.clientX - r.left)/r.width*n))); if (i !== last) { last = i; seek(i); } };
    for (const g of all) { g.addEventListener('pointerdown', e => { if (e.button) return; down = true; last = -1; g.setPointerCapture(e.pointerId); to(e); e.preventDefault(); }); g.addEventListener('pointermove', e => { if (down) to(e); }); for (const t of ['pointerup', 'pointercancel']) g.addEventListener(t, () => { down = false; }); }
    return {
      fresh() { drawn = null; },
      draw({ v, at, p, label, bad }) {
        const n = v.length - 1; let last = v.find(x => x !== null) ?? .5; for (let i = 0; i <= n; i++) last = v[i] = v[i] ?? last;      // a move not judged yet holds the last value
        for (const g of all) g.dataset.n = n; goal = { v, n, at, p, label, bad }; if (!drawn || Math.abs(n - drawn.v.length + 1) > 2) drawn = { v: v.slice(), n, p };
        while (drawn.v.length > n + 1) drawn.v.pop(); while (drawn.v.length < n + 1) drawn.v.push(drawn.v[drawn.v.length - 1]);
        if (document.hidden || still.matches) { drawn = { v: v.slice(), n, p }; cancelAnimationFrame(glide); glide = 0; return paint(); }
        if (!glide) { glideAt = performance.now(); glide = requestAnimationFrame(step); }
      },
    };
  }

  // the player of past positions: its slider, its keys, the arrows and the space bar, and Z, N ... for the buttons of the page.
  // o: { at() -> { n, of, view: a past position is shown, own: of the game that is still on }, show(n), draw(), keys: { KeyZ: button }, pace, off() -> no arrows now, tour() -> null or step(±1) }
  function player(o) {
    let timer = 0; const setup = () => document.body.classList.contains('setup');
    const stop = () => { clearInterval(timer); timer = 0; }, end = a => a.of - (a.own ? 1 : 0), go = n => { stop(); o.show(n); };
    function play() { stop(); if (o.at().n >= o.at().of) o.show(0); timer = setInterval(() => { const a = o.at(); if (!a.view || a.n >= end(a)) { stop(); o.draw(); } else o.show(a.n + 1); }, o.pace || 900); o.draw(); }
    const flip = () => { if (timer) { stop(); o.draw(); } else play(); };
    $('vwRange').oninput = e => go(+e.target.value);
    $('vwKeys').onclick = e => { const k = e.target.closest('button')?.dataset.k, a = o.at(); if (!k || !a.view) return; if (k === 'play') return flip(); go(k === 'first' ? 0 : k === 'prev' ? a.n - 1 : k === 'next' ? a.n + 1 : a.of); };
    $('board').parentElement.addEventListener('click', () => { if (timer && o.at().view) { stop(); o.draw(); } });
    addEventListener('keydown', e => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.target.closest?.('input, textarea, select, [contenteditable]') || document.body.classList.contains('dlg-open')) return;
      const b = !setup() && o.keys[e.code]; if (b) { if (!e.repeat && b.offsetParent && !b.disabled && getComputedStyle(b).visibility === 'visible') { e.preventDefault(); b.click(); } return; }
      const a = o.at(), tour = o.tour(); if (e.key === ' ' && a.view && !tour && !e.target.closest?.('button, a')) { e.preventDefault(); flip(); return; }
      if (setup() || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return; const n = e.key === 'ArrowLeft' ? a.n - 1 : e.key === 'ArrowRight' ? a.n + 1 : e.key === 'Home' ? 0 : a.of;
      if (tour) { if (e.key.startsWith('Arrow')) { e.preventDefault(); tour(e.key === 'ArrowRight' ? 1 : -1); } return; } if (n < 0 || n > a.of || n === a.n) return; e.preventDefault(); go(n);
    });
    return {
      stop, get on() { return !!timer; },
      draw(n, N) {
        const r = $('vwRange'); r.max = N; r.value = n; r.style.setProperty('--pct', (N ? 100*n/N : 100) + '%');
        for (const b of $('vwKeys').children) { const k = b.dataset.k; b.disabled = k === 'first' || k === 'prev' ? n === 0 : k === 'next' || k === 'last' ? n === N : !N; if (k === 'play') { b.classList.toggle('on', !!timer); b.setAttribute('aria-label', timer ? '정지' : '재생'); } }
      },
    };
  }
  const closeWord = t => { const x = $('vwX'); x.title = t; x.setAttribute('aria-label', t); };
  // one scene of 돌아보기: the move played and the better one, with what each was worth. m: { i, before, after }
  const pct = x => Math.round(100*Math.max(.01, Math.min(.99, x))) + '%';
  function scene(m, k, of, color, name) {
    const [a, b] = $('vwTour').children; setLine($('vwMove'), `${m.i + 1}수`); $('vwMove').style.setProperty('--c', color); setLine($('vwN'), `${k + 1} / ${of}`); setLine($('vwMark'), name); $('vwMark').className = 'vw-mark';
    a.style.setProperty('--m', color); a.style.setProperty('--q', pct(m.after)); b.style.setProperty('--q', pct(m.before)); setLine($('trTo'), pct(m.after)); setLine($('trFrom'), pct(m.before)); $('trPrev').disabled = !k; setLine($('trNext'), k === of - 1 ? '요약으로' : '다음 장면');
  }

  // what a side has left or holds, beside its name: q { n, of: so many in all, text, title }; quiet: no motion
  function tallyOf(cnt, q, quiet) {
    const sig = q.n + '/' + (q.of || 0); cnt.title = q.title; cnt.setAttribute('aria-label', q.title); if (cnt.dataset.n === sig) return;
    const was = +(cnt.dataset.n || '').split('/')[0]; cnt.dataset.n = sig; cnt.innerHTML = (q.of ? '<span class="pips">' + Array.from({ length: q.of }, (_, i) => i < q.n ? '<i class="on"></i>' : i === q.n && was === q.n + 1 ? '<i class="spent"></i>' : '<i></i>').join('') + '</span>' : '') + `<b>${q.text ?? q.n}</b>`;
    if (was !== q.n && !still.matches && !quiet) cnt.lastChild.animate([{ transform: `translateY(${q.n > was ? 6 : -6}px)`, opacity: .2 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.16,1,.3,1)' });
  }
  // how long each side has thought in all, over its column: two times { name, ms, color }; none: no moves yet
  function sums(two) {
    const sum = $('moveSum'); sum.hidden = !two; if (two) two.forEach((q, c) => { const e = sum.children[c + 1]; if (!e.firstChild) e.append(document.createElement('span'), document.createElement('small')); setLine(e.firstChild, q.name); setLine(e.lastChild, clock(q.ms)); e.style.setProperty('--c', q.color); });
  }
  // the text goes to the clipboard, and the button says so: a message over the board would not show beside a result
  async function copyText(text, by) {
    let ok = false; try { await navigator.clipboard.writeText(text); ok = true; } catch { const ta = document.createElement('textarea'); ta.value = text; ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0'; document.body.append(ta); ta.select(); try { ok = document.execCommand('copy'); } catch { } ta.remove(); }
    if (!ok || !by) return ok; const s = by.querySelector('span') || (by.childElementCount ? null : by); clearTimeout(by._t); if (!by.classList.contains('done')) by._was = s?.textContent; by.classList.add('done'); if (s) s.textContent = '복사됨'; by._t = setTimeout(() => { by.classList.remove('done'); if (s) s.textContent = by._was; }, 1600); return true;
  }
  // the button beside 시작: a link that opens the lobby as it stands
  async function sendLink(url) {
    const b = $('linkBtn'); if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title: document.title, url }); return; } catch (e) { if (e?.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(url); } catch { return void prompt(T('링크 복사'), url); }
    const was = b.innerHTML; if (b.classList.contains('done')) return; b.classList.add('done'); b.innerHTML = ic('<path d="M5 12.500l4.500 4.500L19 7.500"/>', 2.4); b.setAttribute('aria-label', T('링크를 복사했어요')); setTimeout(() => { b.classList.remove('done'); b.innerHTML = was; b.setAttribute('aria-label', T('이 설정으로 링크 보내기')); }, 1600);
  }
  // the opponents side by side, and what is said of the one picked. o: { foes: { level: { sign, about | power, good, bad } } or a function giving such, where who can be played changes; besides name, tint, letter
  // (for want of a sign), more (one line below), off (not to be had now); elo(key) -> a number or null, pick(key) }; gives draw(key). box, info: another place than the lobby's own
  function foeRow({ foes, elo = () => null, pick, box = $('foes'), info = $('foeInfo') }) {
    let KEYS = [], now = null, sig = null; const notes = {}, says = {};
    const el = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; }, nameOf = (f, k) => f.name || LV[k];
    function build(all) {
      const had = box.contains(document.activeElement); box.textContent = ''; if (info) info.textContent = '';
      for (const k of KEYS) {
        const f = all[k], b = el('button', '', 'foe'), i = el('i'); b.type = 'button'; b.dataset.v = k; b.setAttribute('role', 'radio'); if (f.tint) b.style.setProperty('--ico', f.tint); if (f.off) b.classList.add('off');
        if (f.sign) i.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${f.sign}</svg>`; else i.textContent = f.letter || '?'; b.append(i, el('span', f.short || nameOf(f, k))); b.onclick = () => pick(k); box.append(b);
        if (!info) continue; const one = says[k] = el('div'), p = (cls, ...kids) => { const e = el('p', '', cls); e.append(...kids); one.append(e); }, note = notes[k] = el('small'); info.append(one);
        if (!f.power) { p('top', el('b', nameOf(f, k)), note); if (f.about) p('', el('em', f.about)); continue; }
        const bar = el('i', '', 'power'); bar.style.setProperty('--n', f.power); bar.setAttribute('role', 'img'); bar.setAttribute('aria-label', `세기 5단계 중 ${f.power}`);
        p('top', el('b', nameOf(f, k)), note, bar); p('good', el('span', '강점'), ' ', el('em', f.good)); p('bad', el('span', '약점'), ' ', el('em', f.bad)); if (f.more) p('', f.more);
      }
      return had;
    }
    box.onkeydown = e => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); pick(KEYS[(KEYS.indexOf(now) + d + KEYS.length) % KEYS.length]); };
    return key => {
      const all = typeof foes === 'function' ? foes() : foes, s = Object.keys(all).map(k => k + (all[k].off ? '-' : '') + (all[k].tint || '')).join('|'); let had = false, moved = now !== key; now = key; if (s !== sig) { sig = s; KEYS = Object.keys(all); had = build(all); moved = true; }
      KEYS.forEach((k, i) => { const b = box.children[i], on = k === key; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; if (info) { says[k].classList.toggle('on', on); const n = on || typeof foes !== 'function' ? elo(k) : null; setLine(notes[k], n == null ? '' : 'Elo ' + n); } if (on && (had || box.contains(document.activeElement))) b.focus({ preventScroll: true }); });
      const on = box.children[KEYS.indexOf(key)]; if (moved && on && box.scrollWidth > box.clientWidth) box.scrollTo({ left: on.offsetLeft - (box.clientWidth - on.offsetWidth)/2, behavior: still.matches ? 'auto' : 'smooth' });
    };
  }
  // where a game has choices of its own, they and the first move stand in one line that opens them: most people just begin
  function foldRows() {
    const main = $('prepMain'), b = $('prepSum'), first = $('colorRow'); let may = false;
    const draw = (on = may) => {
      may = on; const more = main.querySelector(':scope > .prep-more:not([hidden])'), rows = [first, ...main.querySelectorAll(':scope > .field.extra')].filter(x => !x.hidden), show = on && rows.length + !!more > 1; main.classList.toggle('brief', show); b.hidden = !show; if (!show) return;
      const say = rows.map(x => [x === first ? '' : x.querySelector('.lbl').textContent, x.querySelector('[aria-pressed="true"]')?.textContent || '']), more1 = main.querySelector(':scope > .hr-link.on .hr-now'); if (more1) for (const x of more1.children) say.push(['', x.textContent]); const key = JSON.stringify(say); if (b.dataset.is === key) return; b.dataset.is = key;
      b.replaceChildren(...say.map(([l, v]) => { const s = document.createElement('span'); for (const [tag, t] of [['small', l], ['b', v]]) if (t) { const e = document.createElement(tag); e.textContent = t; s.append(e); } return s; }));
    };
    b.onclick = () => b.setAttribute('aria-expanded', main.classList.toggle('open')); main.addEventListener('click', () => draw()); return draw;
  }

  // The opponent who goes along with the player, for every game that knows its levels' Elo (G.elo): EDGE over them, they win about one game in three.
  // ladder([[elo, how it plays], ...], weakest first) -> { near(elo): the closest there is, kit(elo): how that one plays }. Two neighbours that differ in one number have everything between them too
  const EDGE = 120, AUTO = { sign: '<circle cx="12" cy="12" r="6.500"/><circle cx="12" cy="12" r="2.600" fill="currentColor"/>', about: '나보다 조금 강한 상대가 나와요. 이기면 더 강해지고, 지면 약해져요' };
  function ladder(steps) {
    const one = (a, b) => { const k = Object.keys(a), d = k.filter(x => a[x] !== b[x]); return k.length === Object.keys(b).length && d.length === 1 && a[d[0]] > 0 && b[d[0]] > 0 ? d[0] : ''; };
    const at = e => { const i = steps.findIndex(s => s[0] >= e); if (i < 0) return [steps.at(-1), steps.at(-1)]; return [steps[Math.max(0, i - 1)], steps[i]]; };
    const near = e => { const [a, b] = at(e); return e <= a[0] ? a[0] : e >= b[0] ? b[0] : one(a[1], b[1]) ? Math.round(e) : e - a[0] < b[0] - e ? a[0] : b[0]; };
    return { near, kit(e) { e = near(e); const [a, b] = at(e), k = one(a[1], b[1]); if (e <= a[0]) return a[1]; if (e >= b[0] || !k) return b[1]; return { ...a[1], [k]: Math.round(a[1][k]*(b[1][k]/a[1][k]) ** ((e - a[0])/(b[0] - a[0]))) }; } };
  }

  // the records in their window: drawn when it opens, and the place in the list is kept while a game out of it is looked at
  function recordBook(id, gal) {
    let from = null; const scroll = () => [$('recList').querySelector('.rb-main'), $('recList').closest('.dlg-body')];
    const draw = () => { if (window.Fx?.records && !Fx.records.el.hidden) { gal($('recList'), Records.past(id), r => { Records.remove(id, r.id); draw(); }); const more = Records.more(id, () => { const at = scroll().map(x => x?.scrollTop || 0); draw(); scroll().forEach((x, i) => { if (x) x.scrollTop = at[i]; }); }), list = $('recList').querySelector('.rb-games'); if (more && list) list.after(more); } };
    document.addEventListener('records:open', draw); $('recList').addEventListener('click', e => { if (e.target.closest('a[href*="#replay="]')) from = scroll().map(x => x?.scrollTop || 0); });
    return { draw, forget() { from = null; }, back(rec) { const at = rec && from; from = null; return () => { if (at) { Fx.records.open(); scroll().forEach((x, i) => { if (x) x.scrollTop = at[i]; }); } }; } };      // back(is it a record): call what it gives once the record is closed
  }
  // a game left in the middle is kept when the page goes away
  const parking = park => { UI.park = park; addEventListener('pagehide', park); document.addEventListener('visibilitychange', () => { if (document.hidden) park(); }); };

  // ---------- the records: every game as the picture of its end ----------
  // A game whose opponents are several AIs, each with levels of its own (Quoridor), gives besides: who(rec) -> a key of foes, foes[k] { name, tint, icon }, grades { level: name },
  // counts(rec): is it one of the player's own results against an AI; watch: AIs among themselves have a place of their own; board(rec), defs: its own picture; note, reason
  function gallery(G, names, open) {
    const KEYS = Object.keys(G.foes);
    const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter(k => k != null)); return e; };
    const HOUSE = ['하우스룰', '<path d="M4.500 11.500 12 5l7.500 6.500M6.800 10v8.800h10.400V10"/>'], KIND = { house: HOUSE, many: ['3~4인', '<circle cx="12" cy="6" r="2.800"/><circle cx="6" cy="15.500" r="2.800"/><circle cx="18" cy="15.500" r="2.800"/>'], all: ['전체', '<path d="M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z"/>'], local: ['둘이서', '<circle cx="8.500" cy="12" r="3.800"/><circle cx="16.500" cy="12" r="3.800"/>'], online: ['온라인', '<circle cx="12" cy="12" r="7.500"/><path d="M4.500 12h15M12 4.500c4.500 4.500 4.500 10.500 0 15M12 4.500c-4.500 4.500-4.500 10.500 0 15"/>'], ...(G.watch ? { watch: ['AI끼리', '<rect x="4" y="7" width="16" height="11" rx="3"/><path d="M12 7V4M9 11.500v2M15 11.500v2"/>'] } : {}) };
    const isFoe = k => KEYS.includes(k), nameOf = k => G.foes[k]?.name || LV[k], apart = r => G.watch && r.watch;
    const icon = p => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`, levelOf = r => { const l = Records.levelOf(r); return G.was?.[l] || l; }, kindOf = r => apart(r) ? 'watch' : r.house ? Records.manyOnly(r) ? 'many' : 'house' : r.mode !== 'ai' ? r.mode : G.who ? G.who(r) : levelOf(r);
    const count = rs => ({ w: rs.filter(r => r.result === 'win').length, l: rs.filter(r => r.result === 'loss').length, d: rs.filter(r => r.result === 'draw').length }), wl = c => `${c.w}승 ${c.l}패` + (c.d ? ` ${c.d}무` : '');
    const day = d => { const t = new Date(d), z = x => new Date(x).setHours(0, 0, 0, 0), n = Math.round((z(Date.now()) - z(t))/864e5); return n === 0 ? '오늘' : n === 1 ? '어제' : `${t.getMonth() + 1}월 ${t.getDate()}일`; };
    const S = 116, glow = p => `<radialGradient id="rb-${p}"><stop class="${p}" offset="0" stop-opacity=".42"/><stop class="${p}" offset=".5" stop-opacity=".12"/><stop class="${p}" offset="1" stop-opacity="0"/></radialGradient>`;
    let pick = 'all', all = null; const own = rs => rs.filter(r => !r.shared && !apart(r)); for (const k in G.kinds) KIND[k][0] = G.kinds[k];
    function picture(rec) {
      if (G.board) return G.board(rec);
      const g = open(rec), s = g.line.at[g.line.at.length - 1], home = g.mode === 'local' ? g.blue : g.mySeat, w = s.over, lit = (w === 0 || w === 1) && (w === home || g.mode === 'local'), p = G.picture(s, home, S), [x, y] = p.at?.(w) || [S/2, S/2];
      return `<svg class="rb-board st-pic" viewBox="0 0 ${S} ${S}" aria-hidden="true">${p.under}${lit ? `<circle class="rb-light" cx="${x}" cy="${y}" r="${S*.7}" fill="url(#rb-${(G.names ? w === 0 : w === home) ? 'p1' : 'p2'})"/>` : ''}${p.over}</svg>`;
    }
    function hero(recs) {
      const box = el('div', 'rb-hero'), many = recs.length, played = own(recs).length; recs = own(recs).filter(r => pick === 'house' || pick === 'many' || !r.house); const c = count(recs);
      if (G.grades && isFoe(pick)) {      // one line for each of its levels
        const mine = recs.filter(G.counts), c = count(mine), lv = el('div', 'rb-lvs'); box.append(el('p', 'rb-big', el('b', null, nameOf(pick)), el('span', null, c.w + c.l ? wl(c) : '둔 적 없음')), lv);
        for (const k in G.grades) { const c = count(mine.filter(r => r.level === k)), e = all && all.find?.(x => x.model === pick && x.level === k), n = e ? e.w + e.l : 0, it = el('div', 'rb-lv' + (c.w ? ' won' : ''), el('b', null, G.grades[k]), el('span', null, c.w + c.l ? wl(c) : '–'), n < 10 ? null : el('small', null, `모두 ${Math.round(e.w/n*100)}%`)); if (c.w) it.style.setProperty('--q', c.w/(c.w + c.l)*100 + '%'); lv.append(it); }
        if (!all) Cloud.models(G.id).then(v => { all = v || []; if (box.isConnected) box.replaceWith(hero(recs)); });
        return box;
      }
      if (isFoe(pick)) {
        const e = all && all[pick], n = e ? e.w + e.l : 0;
        box.append(el('p', 'rb-big', el('b', null, nameOf(pick)), el('span', null, c.w + c.l + c.d ? wl(c) : '둔 적 없음')));
        if (n >= 10) box.append(el('p', 'st-all', `모두 ${Math.round(e.w/n*100)}%`));
        if (!all) Cloud.stats().then(v => { all = v && v[G.id] || {}; if (box.isConnected) box.replaceWith(hero(recs)); });
        return box;
      }
      { const e = pick === 'all' && G.rated?.(); box.append(el('p', 'rb-big', el('b', null, `${G.watch ? many : played}판`), c.w + c.l ? el('span', 'rb-wl', el('span', null, wl(c)), e ? el('span', 'rb-elo', `Elo ${e.r}${e.n < Records.SETTLED ? '?' : ''}`) : null) : null)); }
      const last = recs.filter(r => r.result === 'win' || r.result === 'loss').slice(0, 16).reverse();
      if (last.length > 1) {
        const k = count(last), row = el('div', 'rb-form'); row.setAttribute('role', 'img'); row.setAttribute('aria-label', `${k.w}승 ${k.l}패`);
        for (const r of last) row.append(el('i', r.result));
        box.append(el('div', 'rb-last', row, el('small', null, `최근 ${last.length}판 중 ${k.w}승`)));
      }
      return box;
    }

    function card(r, del) {
      const k = kindOf(r), title = r.mode !== 'ai' ? (KIND[r.house ? r.mode : k] || [''])[0] : G.who && nameOf(G.who(r)) || 'AI', lv = r.mode === 'ai' && (G.grades ? G.grades[r.level] || r.level === 'custom' && '직접' : LV[levelOf(r)]), blue = r.blue ? 1 : 0, res = G.outcome?.(r) || ({ win: '승리', loss: '패배', draw: '무승부', p1: names[blue] + ' 승', p2: names[1 - blue] + ' 승' })[r.result] || '';
      const a = el('a', 'rb-game ' + (!apart(r) && { win: 'won', loss: 'lost' }[r.result] || '')), name = el('b', null, el('span', null, title)); a.href = '#replay=' + r.id; a.innerHTML = picture(r); if (lv) name.append(' ', el('span', 'lv', T(lv) + (r.foe ? ' ' + r.foe : '')));
      a.append(name, el('small', null, el('span', 'res', res), ' ', el('span', null, `${r.moveCount ?? (r.moves || []).length}수`), ' ', el('span', null, day(r.date)), Records.tags(r, G.reason)));
      const b = el('button', 'rb-more'); b.type = 'button'; b.setAttribute('aria-label', '더 보기'); b.innerHTML = icon('<path d="M6 12h.01M12 12h.01M18 12h.01"/>'); b.onclick = () => UI.record(title, r, () => del(r)); return el('li', null, a, b);
    }
    const seen = window.IntersectionObserver && new IntersectionObserver(es => { let n = 0; for (const e of es) if (e.isIntersecting) { e.target.style.setProperty('--d', n++*60 + 'ms'); e.target.classList.add('in'); seen.unobserve(e.target); } }, { threshold: .15 });
    return function render(box, recs, del) {
      const again = k => { const x = box.querySelector('.rb-foes')?.scrollLeft; render(box, recs, del); const row = box.querySelector('.rb-foes'); if (!row) return; row.scrollLeft = x; row.querySelector(`[data-k="${k}"]`)?.focus({ preventScroll: true }); };
      box.className = 'rb'; box.textContent = ''; box.insertAdjacentHTML('beforeend', `<svg class="rb-defs" aria-hidden="true"><defs>${glow('p1')}${glow('p2')}${G.defs || ''}</defs></svg>`);
      if (!recs.length) { const e = el('div', 'rb-none'); e.innerHTML = picture({ mode: 'local', moves: [] }); e.append(el('b', null, '아직 둔 판이 없어요'), el('small', null, '한 판을 끝내면 그 모습이 여기에 남아요')); box.append(e); return; }
      if (!isFoe(pick) && pick !== 'all' && !recs.some(r => kindOf(r) === pick)) pick = 'all';
      const mine = pick === 'all' ? recs : recs.filter(r => kindOf(r) === pick), list = el('ul', 'rb-games'), row = el('div', 'foes rb-foes'); row.setAttribute('role', 'radiogroup'); row.setAttribute('aria-label', '상대');
      for (const k of ['all', ...KEYS, ...['local', 'online', 'many', 'house', 'watch'].filter(k => recs.some(r => kindOf(r) === k))]) {
        const b = el('button', 'foe'), i = el('i'); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(k === pick)); b.dataset.k = k;
        i.innerHTML = KIND[k] ? icon(KIND[k][1]) : G.foes[k].icon || icon(G.foes[k].sign); b.append(i, el('span', null, KIND[k] ? KIND[k][0] : nameOf(k))); if (G.foes[k]?.tint) b.style.setProperty('--ico', G.foes[k].tint);
        if (G.grades && !KIND[k]) { const p = el('em', 'rb-pips'); for (const l in G.grades) p.append(el('u', recs.some(r => r.result === 'win' && r.level === l && kindOf(r) === k && G.counts(r)) ? 'on' : '')); b.append(p); }      // which levels were beaten
        b.onclick = () => { pick = k; again(k); }; row.append(b);
      }
      box.append(el('div', 'rb-side', hero(mine), row));
      for (const r of mine) { const li = card(r, del); list.append(li); if (seen) seen.observe(li); else li.classList.add('in'); }
      box.append(el('div', 'rb-main', mine.length ? list : el('p', 'rb-empty', '아직 이 상대와 둔 판이 없어요'), el('p', 'rb-note', typeof G.note === 'string' ? G.note : '끝난 판의 결과는 IP 주소와 함께 서버에 저장돼요')));
    };
  }

  // ---------- the game ----------
  function mount(G) {
    if (G.elo) { LV.auto = '자동'; G.foes = { auto: AUTO, ...G.foes }; }
    if (G.levels) Object.assign(LV, G.levels);      // a game may call a level by another name (chess)
    const svg = $('board'), wrap = svg.parentElement, small = matchMedia('(max-width: 899px)');
    const part = cls => { const e = document.createElementNS('http://www.w3.org/2000/svg', 'g'); e.setAttribute('class', cls); svg.append(e); return e; }, layer = part('flat'), coord = part('coord'), says = part('says');
    const store = { get(k, d) { try { return localStorage.getItem(G.store + k) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(G.store + k, v); } catch { } } };
    const PREF = { outlook: 1, live: 0, coord: 1, above: 0, above2: 1, hint: 1 }; try { Object.assign(PREF, JSON.parse(localStorage.getItem('qqq-q-prefs') || '{}')); } catch { }
    // two at one device: a board that leans towards one of them is unfair to the other, so it is seen from straight above unless they want it otherwise (above2)
    const slanted = G.art, two = () => (live || view ? cur().g.mode : mode) === 'local', artNow = () => G.above && PREF[two() ? 'above2' : 'above'] ? G.above : slanted, leans = () => StageScene.leans;
    function look() { const a = !setup() && G.artOf?.(now()) || artNow(); if (film || a === G.art) return; G.art = a; StageScene.use(a); }
    const names = G.names || G.hues, ga = w => w + ((w.charCodeAt(w.length - 1) - 0xAC00) % 28 ? '이' : '가'), KEYS = Object.keys(G.foes), emptyLine = first => ({ codes: [], at: [G.start(first ?? G.house?.begin())] }), blind = () => !!G.blind?.(tip(cur().g)), odd = g => !!G.house && !!G.keep(tip(g)).house;      // odd: under house rules, which count in no Elo
    let level = store.get('level', 'normal'); level = G.was?.[level] || level; if (!G.foes[level]) level = 'normal';
    let mode = store.get('mode', 'ai') === 'local' ? 'local' : 'ai', aiFirst = String(store.get('color', G.colors[0])) === String(G.colors[1]), localBlue = 0;      // localBlue: the seat blue takes when two play
    // what a link asks for; it is only for this visit, so the player's own opponent and side stay as they were
    const linked = (() => {
      const q = new URLSearchParams(location.search), w = q.get('with'), l = q.get('level'), f = q.get('first'), keys = ['with', 'level', 'first', ...(G.house ? ['house'] : []), ...FIELDS.map(x => x.key)]; if (q.has('room') || !keys.some(k => q.has(k))) return null;
      if (w === 'ai' || w === 'local') mode = w; else if (l && w !== 'online') mode = 'ai'; if (Object.hasOwn(G.foes, l || '')) level = l; if (f === '1' || f === '2') { if (mode === 'local') localBlue = f - 1; else aiFirst = f === '2'; }
      if (G.house && q.has('house')) G.house.read(q.get('house')); for (const x of FIELDS) if (q.has(x.key)) x.set(q.get(x.key)); return { online: w === 'online', drop() { for (const k of keys) q.delete(k); const s = q.toString(); history.replaceState(null, '', location.pathname + (s ? '?' + s : '') + location.hash); } };
    })();
    function linkOf() {
      const q = new URLSearchParams({ with: mode }); if (mode === 'ai') q.set('level', level); if (!$('colorRow').hidden) q.set('first', (mode === 'local' ? localBlue : aiFirst) ? 2 : 1);
      if (G.house?.on) q.set('house', G.house.code); else for (const x of FIELDS) q.set(x.key, x.get()); return location.origin + location.pathname + '?' + q;
    }
    // a game: who sits where, the line of moves and positions, the time of each move (ms)
    const make = o => ({ mode, level, mySeat: mode === 'ai' && aiFirst ? 1 : 0, blue: mode === 'local' ? localBlue : 0, line: emptyLine(), times: [], t0: Date.now(), practice: false, saved: false, rec: null, ...o });
    let game = make(), live = false, view = null, tour = null;      // view: {g: a game or a saved one, n: after how many moves}; tour: {list, k, back}
    let turnAt = Date.now(), spent = null, thinking = false, tok = 0, loading = false, toast = '', toastT = 0, notice = '', agreed = null, touch = false, endAt = 0, laid = false;
    const setup = () => document.body.classList.contains('setup'), onlineOn = () => !!window.Online?.connected;
    const tip = g => g.line.at[g.line.at.length - 1], cur = () => view || { g: game, n: game.line.codes.length }, now = () => { const c = cur(); return c.g.line.at[c.n]; };
    const homeOf = g => g.mode === 'local' ? g.blue : g.mySeat, side = (g, seat) => G.names ? seat : seat === homeOf(g) ? 0 : 1, colorOf = (g, seat) => side(g, seat) ? 'var(--p2)' : 'var(--p1)';
    const nameOf = (g, seat) => g.mode === 'local' ? names[side(g, seat)] : seat === g.mySeat ? g.rec?.shared ? names[side(g, seat)] : '나' : g.mode === 'ai' ? 'AI' : g.rec?.shared ? names[side(g, seat)] : '상대';
    const over = (g = game) => tip(g).over !== null, flipped = () => !film && !!G.turns && homeOf(cur().g) === 1;
    const myTurn = () => live && !view && !over() && !setup() && (game.mode === 'local' || tip(game).turn === game.mySeat) && (game.mode !== 'online' || onlineOn() && (!G.room || agreed));
    const aiTurn = () => live && !view && !over() && !setup() && game.mode === 'ai' && tip(game).turn !== game.mySeat;
    const sound = k => { try { Fx.sound.play(k); } catch { } }, buzz = p => { if (touch && navigator.vibrate) try { navigator.vibrate(p); } catch { } };

    // ---------- playing ----------
    // a move is felt when its piece comes down (stage-scene.js says when); a flat board has no such moment
    let film = null;      // the showing of how it is played (G.film)
    let knock = 0, heavy = 0; const felt = () => { if (knock) { buzz(knock); knock = 0; } if (heavy > .3) sound(heavy > .65 ? 'deep1' : 'deep0'); heavy = 0; };
    // how much a move takes, from 0 to 1: what the counts beside the two names shift by; G.big: [an ordinary move, a very big one]
    const weigh = (s, t) => { if (!G.big) return 0; const n = q => G.tally(q, s.turn).n - G.tally(q, 1 - s.turn).n, [a, b] = G.big; return Math.max(0, Math.min(1, (Math.abs(n(t) - n(s)) - a)/(b - a))); };
    const settle = () => G.settle + (live && over() && G.longer?.(tip(game)) || 0);      // longer: an end that takes more time to play out
    const last = finish(StageScene, () => refresh()), ended = () => live && !view && !setup() && over(), closing = () => ended() && last.on(), finale = () => last.start(still.matches || document.hidden ? 0 : StageScene.on ? Math.max(0, settle() - 180) : 420);
    // the one way a move enters the game: the player's, the AI's, one from the other side
    function play(code) {
      if (!live || view || over() || (setup() && !loading)) return false;
      const g = game, s = tip(g), t = G.next(s, code); if (!t) return false;
      g.line.codes.push(code); g.line.at.push(t); g.times.push(loading ? null : spent ?? Math.max(0, Date.now() - turnAt)); spent = null; turnAt = Date.now(); notice = ''; if (!film) hand.clear(); if (g.mode === 'ai' && !loading && !film && !g.practice) Records.going(G.id, { you: G.colors[g.mySeat], moves: g.line.codes, times: g.times, t0: g.t0 });
      if (loading) return true;
      heavy = weigh(s, t); StageScene.weight(heavy); knock = t.over !== null ? 30 : (g.mode !== 'local' && s.turn !== g.mySeat ? 18 : 8) + Math.round(18*heavy); if (StageScene.on && !still.matches) setTimeout(felt, t.over !== null ? 1500 : 900); else felt();
      if (t.over !== null) { finale(); save(); }
      else if (t.cry && !(G.art.cries && StageScene.on && !still.matches)) say(t.cry);      // 장군! Where the scene can, it is written into the board (cry-light.js)
      if (!StageScene.on) sound(G.knock);
      const got = still.matches ? [] : G.takes?.(s, code, t) || []; if (got.length) { allOff(); const key = s.turn === homeOf(g) ? 'Bot' : 'Top'; flights = got.map(q => ({ ...q, key, hue: hue(g, 1 - s.turn) })); for (const q of flights) air.add(key + q.k); late = setTimeout(allOff, StageScene.on ? 1100 + 300*got.length : 30); }
      refresh(); think();
      return true;
    }
    // a taken piece flies from the board to its place beside the name of who took it. air: the kinds on their way
    const air = new Set(), hue = (g, seat) => side(g, seat) ? 'var(--men2, var(--sc-p2, var(--p2)))' : 'var(--men1, var(--sc-p1, var(--p1)))'; let flights = [], late = 0;
    const allOff = () => { clearTimeout(late); while (flights.length) takeOff(...flights[0].at); };
    function takeOff(px, py) {      // the one that stood nearest to there
      if (!flights.length) return false; const far = q => Math.hypot(q.at[0] - px, q.at[1] - py), q = flights.reduce((a, b) => far(b) < far(a) ? b : a); flights.splice(flights.indexOf(q), 1); const slot = () => [...$('took' + q.key).children].find(e => e.dataset.k === q.k), to = slot()?.firstElementChild?.getBoundingClientRect(), r = wrap.querySelector('#board').getBoundingClientRect(), f = r.width/524;
      const land = () => { air.delete(q.key + q.k); const e = slot(); if (!e) return; e.classList.remove('coming'); if (!still.matches) e.animate([{ transform: 'scale(1.35)' }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.9,.3,1)' }); };
      if (!to || !to.width || document.hidden) { land(); return false; }
      const [x, y] = StageScene.on ? StageScene.spot(...q.at, 12) : q.at.map(v => flipped() ? -v : v), a = [r.left + r.width/2 + x*f, r.top + r.height/2 + y*f], b = [to.left + to.width/2, to.top + to.height/2], w = q.w*f*1.1, end = to.width/w, turn = q.turned !== flipped() ? 180 : 0, e = document.createElement('div');
      e.className = 'flown'; e.style.setProperty('--m', q.hue); e.innerHTML = q.html; e.style.width = e.style.height = w + 'px'; document.body.append(e);
      const pose = (u, lift, s, d) => `translate(${(a[0] + (b[0] - a[0])*u - w/2).toFixed(1)}px, ${(a[1] + (b[1] - a[1])*u - w/2 - lift).toFixed(1)}px) rotate(${d}deg) scale(${s.toFixed(3)})`;
      e.animate([{ transform: pose(0, 0, q.html.includes('spoil" f') ? .5 : 1, turn), opacity: q.html.includes('spoil" f') ? 0 : 1, easing: 'cubic-bezier(.2,.7,.4,1)' }, { transform: pose(.06, 12, 1.22, turn*.85), offset: .3, easing: 'cubic-bezier(.5,0,.25,1)' }, { transform: pose(1, 0, end, 0) }], { duration: 680, fill: 'both' }).finished.catch(() => { }).then(() => { e.remove(); land(); sound('tray'); });
      return true;
    }
    const passedAt = (L, n) => !G.steps && n > 0 && L.at[n].over === null && L.at[n].turn === L.at[n - 1].turn;      // the other side had to pass before this position
    function halt() { tok++; thinking = false; G.stop(); StageScene.hush(0); }
    function think() {
      if (!aiTurn()) { if (live && !view && !over() && !setup() && game.mode === 'ai' && !document.hidden) G.ponder?.(tip(game), game.level, eloFor(game)); return; }
      const my = ++tok, s = tip(game), t0 = Date.now(), L = game.line, least = passedAt(L, L.codes.length) ? Math.max(G.calm, 1150) : G.steps && L.codes.length && L.at[L.codes.length - 1].turn === s.turn ? 420 : L.codes.length ? G.calm : 1500; thinking = true; bars();
      setTimeout(() => { if (my === tok && thinking) StageScene.hush(.85); }, least + 200);      // it takes its time: the lamp goes down
      G.ask(s, game.level, eloFor(game)).then(code => {
        const took = Date.now() - t0;
        setTimeout(() => {
          // a short hold before a move that ends the game or takes much: the lamp goes down, then it falls
          const t = code == null || still.matches || !StageScene.on || document.hidden ? null : G.next(s, code), hold = !t ? 0 : t.over !== null ? 420 : weigh(s, t) > .6 ? 200 : 0;
          const go = () => { if (my !== tok || !aiTurn()) return; thinking = false; StageScene.hush(0); spent = took; if (code == null || !play(code)) { spent = took; play(G.any(s)); } };
          if (my !== tok || !hold) go(); else { StageScene.hush(.85, 130); setTimeout(go, hold); }
        }, Math.max(0, least - took));
      });
    }
    // Elo against the AI (G.elo), as in Quoridor: whole games without an undo count. G.elo { of: { level: Elo }, was: the same for games kept without the Elo of their
    // opponent, since: older ones do not count, their levels were others, near(elo) -> the Elo of the opponent there is closest to it (ladder) }
    // It begins with what the games in the list say (Records.estimate), and goes along in the records, so another device of the same player has it too
    const RKEY = 'qqq-elo-' + G.id, foeAt = (lv, r) => lv === 'auto' ? G.elo.near(r + EDGE) : G.elo.of[lv];
    const moved = (e, foe, result) => ({ ...eloAfter(e, foe, result === 'win' ? 1 : result === 'draw' ? .5 : 0), v: 2 });
    let kept = null; const rating = () => kept ||= count();      // kept: until a game is saved or the lobby is shown again
    document.addEventListener('records:sync', () => { kept = null; });
    window.I18n?.ready?.then(() => bars());      // the names over the board are put together here: again when the language has arrived
    function count() {
      let e = null; try { e = JSON.parse(localStorage.getItem(RKEY) || 'null'); } catch { } const rs = Records.list(G.id).filter(r => r.mode === 'ai' && !r.shared && !r.watch && !r.house);
      const sum = { win: 1, draw: .5, loss: 0 };
      if (!Number.isFinite(e?.r) || e.v !== 2) { const old = rs.map(r => [r.foe || G.elo.was[Records.levelOf(r)], sum[r.result], r]).filter(([f, s, r]) => f && s !== undefined && !(G.elo.since > r.date) && !r.undos?.length && !r.helped && (r.moves || []).length >= 4); e = { r: Records.estimate(old), n: old.length, at: rs[0]?.date || '', v: 2 }; }
      const last = rs.find(r => r.elo?.v === 2); return last && String(last.date) > String(e.at || '') ? { r: last.elo.r, n: last.elo.n || 0, at: last.date, v: 2 } : e;
    }
    if (G.elo) G.rated = rating; const foeOf = g => odd(g) ? 0 : g.foe ||= g.rec ? g.rec.foe : foeAt(g.level, rating().r), eloFor = g => G.elo && (odd(g) ? foeAt(g.level, rating().r) : foeOf(g));
    function save() {
      const g = game, w = tip(g).over; if (g.practice || g.saved) return; g.saved = true;
      const result = w === 2 ? 'draw' : g.mode === 'local' ? (w === 0 ? 'p1' : 'p2') : w === g.mySeat ? 'win' : 'loss';
      const E = G.elo && g.mode === 'ai' && !g.again && !odd(g), was = E && rating(), now = E && !Records.undos.length && g.line.codes.length >= 4 ? moved(was, foeOf(g), result) : null; g.elo = E ? [was.r, now?.r] : null;
      const r = Records.save({ game: G.id, mode: g.mode, level: g.mode === 'ai' ? g.level : null, ...(G.elo && g.mode === 'ai' && !odd(g) ? { foe: foeOf(g) } : null), ...(now ? { elo: now } : null), you: g.mode === 'local' ? null : G.colors[g.mySeat], ...(g.mode === 'local' && g.blue ? { blue: 1 } : {}), result, reason: tip(g).reason === 'resign' ? 'resign' : G.why ? tip(g).reason : w === 2 ? 'draw' : G.reason, ...G.keep?.(tip(g)),
        moveCount: g.line.codes.length, moves: g.line.codes.slice(), durationSec: Math.round((Date.now() - g.t0)/1000), times: g.times.map(x => x == null ? null : Math.round(x/100)) });      // times in tenths of a second
      kept = null; if (now) try { localStorage.setItem(RKEY, JSON.stringify({ ...now, at: r?.date || new Date().toISOString() })); } catch { }
      if (r) { g.prize = g.again ? null : Records.prize(r); if (g.mode === 'ai') window.Stats?.record(G.id, g.level, result); renderRecords(); }
    }
    // a game that is left in the middle (the back key, the home button, a closed page) waits, and goes on when the page opens again. waits: one from before is still kept
    let waits = false;
    function park() {
      if (mode === 'online' || waits) return; const g = game, n = g.line.codes.length; if (!live || !n || over()) { try { localStorage.removeItem(G.store + 'open'); } catch { } UI.float(G.id, false); return; }
      store.set('open', JSON.stringify({ mode: g.mode, level: g.level, foe: g.foe, you: g.mode === 'local' ? null : G.colors[g.mySeat], ...(g.mode === 'local' && g.blue ? { blue: 1 } : {}), ...G.keep?.(tip(g)), undos: Records.undos, begun: { turn: g.line.at[0].turn, free: g.line.at[0].free }, moves: g.line.codes, times: g.times.map(x => x == null ? null : Math.round(x/100)), sec: Math.round((Date.now() - g.t0)/1000), practice: g.practice, again: !!g.again })); UI.float(G.id);
    }
    function resume() {
      let r = null; try { r = JSON.parse(store.get('open', 'null')); } catch { } if (!r || !Array.isArray(r.moves) || !r.moves.length) return false;
      let g = null; try { g = openRec(r); const b = r.begun; if (b && !G.keep) g.line = lineOf(r.moves, b.free === undefined ? b.turn || undefined : { first: b.turn, free: b.free }); } catch { }      // who began and by which rule: a record leaves that to be worked out, a game in the middle cannot
      if (!g || g.line.codes.length !== r.moves.length || over(g) || g.mode === 'ai' && !G.foes[g.level]) return false;
      const go = () => { if (!setup() || live || mode === 'online') return; mode = g.mode; if (mode === 'ai') level = g.level; Setup.leave(); begin({ ...g, rec: null, level, foe: r.foe, t0: Date.now() - (r.sec || 0)*1000, practice: !!r.practice, again: !!r.again, undos: Records.undosOf(r) }); controls(); refresh(); UI.back(G.id); say('두던 판을 이어서 해요'); think(); };
      if (g.mode === 'ai') G.gate?.(g.level); go();      // the opponent is called, but the board does not wait for it: ask() has an answer of its own until it is there
      return true;
    }
    function begin(o) { film?.end(); waits = false; linked?.drop(); halt(); view = tour = null; stopReplay(); const { undos = [], ...g } = o || {}; Records.undos = undos; game = make(g); live = true; notice = toast = ''; spent = null; turnAt = Date.now() + (StageScene.on && !still.matches ? 1300 : 0); hand.clear(); rotate(true); }
    function startNew() {
      note(''); if (mode === 'online') return; const go = () => { StageScene.hush(.5, 90); Setup.leave(() => { begin(); refresh(); think(); }); }, at = level;
      if (mode === 'ai' && G.gate?.(level)) gate().then(ok => { if (ok && setup() && !view && mode === 'ai' && level === at) go(); }); else go();
    }
    // an opponent that is not always there: asked when it is picked and before a game with it starts
    function gate() { const at = level, w = G.gate?.(level); if (!w) { note(''); return Promise.resolve(true); } note(LV[at] + '을 부르는 중…'); return w.then(ok => { if (level === at && setup()) note(ok ? '' : LV[at] + '은 지금 쉬고 있어요. 다른 상대를 고르거나 나중에 다시 와 주세요'); return ok; }); }
    function toSetup() { halt(); view = tour = null; stopReplay(); live = false; game = make(); note(''); toast = notice = ''; hand.clear(); Setup.enter(() => { controls(); rotate(true); refresh(); }); }
    function setMode(m) {
      if (m === mode) return; const go = () => { mode = m; store.set('mode', m); toSetup(); };
      if (live && !setup() && game.line.codes.length && !over() && mode !== 'online') UI.dropGame(go); else go();
    }
    const note = t => { const n = $('setupNote'); n.textContent = t || ''; n.hidden = !t; };
    function say(t) { toast = t; clearTimeout(toastT); if (t) toastT = setTimeout(() => { toast = ''; status(); }, 2600); status(); }
    function undo() {
      if (!view && myTurn() && hand.back?.()) { sound('back'); return board(); }      // a move only half made
      if (mode === 'online' || view) return;      // looking back never changes the game
      const g = game, L = g.line; if (!L.codes.length || !UI.undos($('undoBtn'), g.mode === 'ai')) return; halt();
      let n = L.codes.length - 1; if (g.mode === 'ai') { while (n > 0 && L.at[n].turn !== g.mySeat) n--; }
      Records.cut(n); L.codes.length = n; L.at.length = n + 1; g.times.length = Math.min(g.times.length, n); if (over() === false) { if (g.saved) g.again = true; g.saved = false; } hand.clear(); turnAt = Date.now(); sound('back'); refresh(); think();
    }
    // 기권: the player, or the side to move of two at one board, gives the game up. The last position then says who won
    const running = () => live && !setup() && mode !== 'online' && !view?.g.rec && game.line.codes.length > 0 && !over(), loser = () => game.mode === 'ai' ? game.mySeat : tip(game).turn;
    const giveUp = (L, w, reason = 'resign') => { L.at[L.at.length - 1] = { ...L.at[L.at.length - 1], over: w, reason }; };
    function resign() { if (!running()) return; view = tour = null; stopReplay(); halt(); hand.clear(); toast = notice = ''; giveUp(game.line, 1 - loser()); save(); refresh(); }
    // the AI takes over one side of a game two were playing
    function takeOver(seat) { if (game.mode !== 'local' || over() || view || blind()) return; mode = 'ai'; Object.assign(game, { mode, level, mySeat: 1 - seat, practice: true, foe: 0 }); controls(); rotate(); refresh(); think(); }

    // ---------- past positions: the move list, the arrow keys, saved records ----------
    const lineOf = (codes, first) => { const L = emptyLine(first); for (const c of codes) { const t = G.next(tip({ line: L }), c); if (!t) break; L.codes.push(c); L.at.push(t); } return L; };
    // a saved game with its own seats. In older records of two players the other side may have begun, and nothing says so
    function openRec(r) {
      if (G.room && r.moves?.[0] && typeof r.moves[0] === 'object') r = { ...G.room.read(r.moves[0]), ...r, moves: r.moves.slice(1) };      // given up online before 2026-12-30: the room's rule stood among the moves
      const codes = G.codes ? G.codes(r) : r.moves || []; let L = lineOf(codes, G.from?.(r)); if (!G.from && L.codes.length < codes.length && r.mode === 'local') { const M = lineOf(codes, 1); if (M.codes.length > L.codes.length) L = M; }
      if (Records.quit(r.reason) && codes.length && L.codes.length === codes.length && tip({ line: L }).over === null) { const me = Math.max(0, G.colors.indexOf(r.you)); giveUp(L, r.result === 'p1' ? 0 : r.result === 'p2' ? 1 : r.result === 'win' ? me : 1 - me, r.reason); }
      return { mode: r.mode === 'ai' || r.mode === 'online' ? r.mode : 'local', level: G.was?.[Records.levelOf(r)] || Records.levelOf(r), mySeat: r.you == null ? 0 : Math.max(0, G.colors.indexOf(r.you)), blue: r.blue ? 1 : 0, line: L, times: (r.times || []).map(x => x == null ? null : x*100), rec: r };
    }
    // positions following each other faster than a piece can travel (the slider, the curve, a key held down): the pieces run after them
    let stepAt = -1e9, fast = false;
    function showAt(n) {
      const at = performance.now(); fast = at - stepAt < 420; stepAt = at;
      if (!view) { if (!live || n >= game.line.codes.length) return; view = { g: game, n: game.line.codes.length }; }
      n = Math.max(0, Math.min(n, view.g.line.codes.length)); if (!view.g.rec && n === view.g.line.codes.length) return leave();
      view.n = n; halt(); hand.clear(); refresh(); fast = false;
    }
    function openReplay(r) { halt(); tour = null; stopReplay(); const g = openRec(r); Setup.leave(); view = { g, n: g.line.codes.length }; hand.clear(); rotate(); refresh(); }
    function leave() {
      stopReplay(); tour = null; if (!view) return; const was = view; view = null;
      if (was.g.rec && /^#replay=/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
      if (!live) return toSetup(); rotate(); refresh(); think();
    }
    const book = recordBook(G.id, gallery(G, names, openRec)), renderRecords = book.draw;
    function closeReplay() { const back = book.back(view?.g.rec); leave(); back(); }
    // go on from the position shown: practice, kept nowhere. seat: the one the person plays, or 2 for two people
    function playOn(seat) {
      const { g, n } = view, two = seat === 2; book.forget(); if (g.rec) history.replaceState(null, '', location.pathname + location.search);
      mode = two ? 'local' : 'ai'; const L = { codes: g.line.codes.slice(0, n), at: g.line.at.slice(0, n + 1) }; Setup.leave();
      begin({ mode, level: LV[g.level] ? g.level : level, mySeat: two ? 0 : seat, blue: homeOf(g), line: L, times: g.times.slice(0, n), practice: true }); controls(); refresh(); think();
    }
    const replay = player({ at: () => ({ n: cur().n, of: cur().g.line.codes.length, view: !!view, own: !cur().g.rec }), show: n => { tour = null; showAt(n); }, draw: () => refresh(), pace: G.pace, keys: { KeyZ: $('undoBtn'), KeyN: $('newBtn') }, tour: () => tour && (d => { if (d > 0 || tour.k) tourGo(tour.k + d); }) }), stopReplay = replay.stop;
    function fromHash() {
      const m = /^#replay=([A-Za-z0-9_-]+)$/.exec(location.hash); if (!m) return false;
      const r = Records.find(G.id, m[1]); if (r && Array.isArray(r.moves)) { openReplay(r); return true; }
      if (setup()) note('저장된 기록을 찾을 수 없어요'); else say('저장된 기록을 찾을 수 없어요'); return true;
    }

    // ---------- 형세: every position of the line judged by the same short search, in a worker of its own ----------
    // What is shown after a move is the mean, in log-odds, of that position and the one before: a search leans a little by whose turn it is
    const raw = new Map(), chance = x => 1/(1 + Math.exp(-x)); let job = null, fails = 0, done = false;      // raw: {n: 1 a glance, 2 a look, 3 settled; x: log-odds that seat 0 wins; best}
    const rawAt = s => !s ? null : s.over !== null ? { n: 3, x: s.over === 2 ? 0 : s.over === 0 ? 9 : -9, sure: true } : raw.get(G.key(s)) || null;
    function shownAt(L, i) { const b = rawAt(L.at[i]); if (!b) return null; const a = i && !b.sure ? rawAt(L.at[i - 1]) : null; return chance(a && !a.sure ? (a.x + b.x)/2 : b.x); }
    // the position after the move the judge would rather have seen
    function other(L, i) { const a = rawAt(L.at[i]); return !a || a.n < 2 || a.best == null || a.best === L.codes[i] ? null : a.alt ||= G.next(L.at[i], a.best); }
    // move i for its mover: before = with the better move, after = with the one played, both judged alike; null while unknown
    function swingAt(L, i) {
      const a = rawAt(L.at[i]), b = rawAt(L.at[i + 1]); if (!a || !b || a.n < 2 || b.n < 2) return null;
      const k = L.at[i].turn === 0 ? 1 : -1, after = chance(k*b.x); if (G.solved && a.sure && b.sure && Math.sign(a.x) === Math.sign(b.x)) return { before: after, after }; const o = other(L, i); if (!o) return { before: after, after }; const c = rawAt(o); return c && c.n >= 2 ? { before: Math.max(after, chance(k*c.x)), after } : null;
    }
    const NAG = { '?!': '아쉬운 수', '?': '실수', '??': '큰 실수' }, nagOf = (L, i) => { if (G.vague || blind()) return ''; const d = swingAt(L, i), by = d ? d.before - d.after : 0; return by >= .25 ? '??' : by >= .15 ? '?' : by >= .09 ? '?!' : ''; };
    function nextJob() {      // the position on the board first, then the whole line at a glance, then all of it with care, then the better moves
      const { g, n } = cur(), L = g.line, has = i => rawAt(L.at[i])?.n || 0;
      for (const [i, k] of [[n, 1], [n - 1, 1], [n, 2], [n - 1, 2]]) if (i >= 0 && has(i) < k) return [L.at[i], k];
      for (const k of [1, 2]) for (let i = L.at.length - 1; i >= 0; i--) if (has(i) < k) return [L.at[i], k];
      for (let i = L.codes.length - 1; i >= 0; i--) { const o = other(L, i); if (o && (rawAt(o)?.n || 0) < 2) return [o, 2]; }
      return null;
    }
    function pump() {
      if (job || document.hidden || fails > 3 || setup() || blind()) return; const j = nextJob(); done = !j; if (!j) return;
      const [p, k] = j; job = p;
      G.judge(p, k).then(r => { job = null; if (!r) { fails++; return pump(); } fails = 0; if (raw.size > 3000) raw.clear(); raw.set(G.key(p), { n: r.sure ? 3 : k, x: Math.max(-9, Math.min(9, r.x)), sure: !!r.sure, best: r.best, left: r.left }); queueEval(); pump(); });
    }
    // 형세: off while a game is played unless asked for (PREF.live); a finished game has it
    const showOut = () => !blind() && !!(PREF.live || view && PREF.outlook && (view.g.rec || over()));
    const markOf = (g, i) => showOut() || PREF.outlook && over(g) ? nagOf(g.line, i) : '';
    let queued = false; const queueEval = () => { if (queued) return; queued = true; setTimeout(() => { queued = false; outlook(); }, 0); };
    const Tube = Odds({ box: $('odds'), cv: $('oddsCv'), left: $('winL'), right: $('winR'), still }); let tubeKey = null, markSig = '';
    function outlook() {
      const { g, n } = cur(), L = g.line; if (!setup() && (showOut() || view || over() || G.fair && roomOver(game))) pump(); if (closing()) return; alike();
      let i = n; while (i > 0 && shownAt(L, i) === null) i--;
      if (i < n - 2 && showOut() && !setup() && tubeKey === [g.t0, g.rec?.id, homeOf(g)].join('|')) { if (view) viewer(); return; }      // not judged yet: the bar waits rather than show what the start was worth
      const p = i < n - 2 ? null : showOut() && !setup() ? shownAt(L, i) : null; StageScene.lead(p === null ? null : homeOf(g) ? 1 - p : p);
      $('evalPanel').hidden = p === null; $('odds').hidden = !showOut(); $('viewer').classList.toggle('curved', p !== null); $('odds').classList.toggle('wait', p === null); if (p === null) { if (view) viewer(); return; }
      for (const e of [$('evalPanel'), $('odds'), $('winGraph'), $('viewer')]) { e.style.setProperty('--s0', colorOf(g, 0)); e.style.setProperty('--s1', colorOf(g, 1)); }
      const end = L.at[n].over !== null, label = q => { const a = end ? Math.round(100*q) : Math.max(1, Math.min(99, Math.round(100*q))); setLine($('winLab1'), a + '%'); setLine($('winLab2'), 100 - a + '%'); };
      const key = [g.t0, g.rec?.id, homeOf(g)].join('|'); Tube.to(p, key !== tubeKey, homeOf(g) + (document.documentElement.dataset.theme || ''), end || !!view || setup()); if (key !== tubeKey) graph.fresh(); tubeKey = key;
      const who = nameOf(g, p > .5 ? 0 : 1), n0 = Math.round(100*p); $('odds').setAttribute('aria-label', `${T(nameOf(g, 0))} ${n0}%, ${T(nameOf(g, 1))} ${100 - n0}%`);
      const sure = G.solved && i === n && rawAt(L.at[n]); setLine($('winVerdict'), end ? '대국 종료' : sure && sure.sure ? sure.left ? `${who} ${Math.abs(sure.left)}수 뒤 이김` : '비기는 판' : leads(p, c => nameOf(g, c)));
      setLine($('evalSrc'), view && !done ? '분석 중' : ''); graph.draw({ v: L.at.map((_, i) => shownAt(L, i)), at: n, p, label, bad: L.codes.map((_, i) => i).filter(i => /^\?/.test(markOf(g, i)) && markOf(g, i) !== '?!') });
      const sig = L.codes.map((_, i) => markOf(g, i)).join(); if (sig !== markSig) { markSig = sig; moves(); } if (view) viewer();
    }
    // Online, once a game is over: how often each side played the very move the judge wanted, and whether the other side's moves look like an
    // engine's. G.fair: log-odds, engine against person, of a move that is the judge's own, as good, a little worse, bad (gomoku.html).
    // One game says little, so the games of a room are taken together
    const met = new Map(); let foeAlike = false;      // t0 -> [mine, the other's]
    function likeness(g) {      // open positions only: where all is decided anybody finds the move. null while the judge is at work
      const L = g.line, out = [0, 1].map(() => ({ n: 0, same: 0, w: 0 })); if (!L.codes.length) return out;
      for (let i = 5; i < L.codes.length; i++) {
        const a = rawAt(L.at[i]); if (a?.sure) continue; const d = swingAt(L, i); if (!d) return null; if (d.before <= .1 || d.before >= .93) continue;
        const by = d.before - d.after, same = a.best === L.codes[i], o = out[L.at[i].turn === g.mySeat ? 0 : 1]; o.n++; o.same += same; o.w += G.fair[same ? 0 : by < .03 ? 1 : by < .09 ? 2 : 3];
      }
      return out;
    }
    const roomOver = g => g.mode === 'online' && g === game && document.body.classList.contains('ol-over');
    const foeSays = () => game.twin ? TWIN : foeAlike ? '상대 수가 AI와 아주 비슷해요' : '', TWIN = '상대가 이 판을 AI와 똑같이 뒀어요';
    function alike() {
      const { g } = cur(), box = $('alike'), on = g.mode === 'online' && !setup() && (!!g.rec || over(g) || roomOver(g)); foeAlike = false;
      // the same game against an AI at the same time (records.js): asked once, right after the game
      if (on && !g.rec && g.twin === undefined) { g.twin = 0; Records.twin(G.id, { lines: [g.line.codes], you: G.colors[g.mySeat], first: g.line.at[0].turn === g.mySeat, foe: g.line.codes.map((_, i) => g.line.at[i].turn !== g.mySeat), times: g.times, t0: g.t0 }, n => { g.twin = n; renderRecords(); if (g === game) refresh(); }); }
      if (g.rec) g.twin = g.rec.twin; box.hidden = !on || !G.fair && !g.twin; box.classList.toggle('sure', !!g.twin); if (box.hidden) return; if (g.twin) return setLine($('alikeSay'), TWIN);
      const one = likeness(g); if (one && !g.rec) met.set(g.t0, one); const list = g.rec ? one ? [one] : [] : [...met.values()], [me, foe] = [0, 1].map(k => list.reduce((s, x) => ({ n: s.n + x[k].n, same: s.same + x[k].same, w: s.w + x[k].w }), { n: 0, same: 0, w: 0 }));
      [me, foe].forEach((s, k) => { const row = box.children[k + 1], p = s.n ? Math.round(100*s.same/s.n) : 0; row.style.setProperty('--q', p + '%'); row.style.setProperty('--c', colorOf(g, k ? 1 - g.mySeat : g.mySeat)); setLine(row.lastChild, s.n ? p + '%' : '–'); });
      foeAlike = !!one && foe.n >= 8 && foe.w > 4; setLine($('alikeN'), !g.rec && met.size > 1 ? `이 방에서 둔 ${met.size}판` : '');
      setLine($('alikeSay'), !one ? '분석 중' : foe.n < 8 ? '수가 적어서 아직 알 수 없어요' : foeAlike ? '상대 수가 AI와 아주 비슷해요' : foe.w > 2 ? '상대 수가 AI와 조금 비슷해요' : '상대가 AI를 쓴 것 같지 않아요');
    }
    const graph = curve(i => { tour = null; stopReplay(); showAt(i); });

    // ---------- what the page shows ----------
    // a pass, once the stones have settled: the light of the turn runs to the side that cannot move, finds nothing to do there, and comes back
    let passKey = '';
    function passRun(rest, mover) {
      if (still.matches) return; const at = 260, go = (e, kf, delay, duration, pseudoElement) => { try { e.animate(kf, { delay, duration, fill: 'backwards', easing: 'cubic-bezier(.3,.7,.3,1)', pseudoElement }); } catch { } };
      go($('bar' + mover), [{ transform: 'none', opacity: 1 }, { transform: 'scaleX(0)', opacity: 1, offset: .2 }, { transform: 'scaleX(0)', opacity: 0, offset: .7 }, { transform: 'none', opacity: 1 }], at, 880, '::after');
      go($('bar' + rest), [{ transform: 'scaleX(0)', opacity: 1 }, { transform: 'none', opacity: 1, offset: .4 }, { transform: 'none', opacity: 1, offset: .6 }, { transform: 'scaleX(0)', opacity: 1 }], at + 100, 620, '::after');
      go($('bar' + rest).querySelector('.chip'), [{ opacity: 0, transform: 'scale(.4)' }, { opacity: 1, transform: 'none' }], at + 400, 320, '::before'); for (const e of $('bar' + rest).querySelectorAll('.cd')) go(e, [{ transform: 'none' }, { transform: 'scale(0)' }], at + 300, 220);
      const word = (key, delay) => go($('state' + key), [{ opacity: 0, transform: 'translateX(-6px)' }, { opacity: 1, transform: 'none' }], delay, 320); word(rest, at + 260); word(mover, at + 620);
    }
    function bars() {
      const { g, n } = cur(), s = now(), rest = passedAt(g.line, n) ? 1 - s.turn : -1, home = homeOf(g), w = closing() ? null : s.over, playing = !view && live && s.over === null;
      for (const [key, c] of [['Top', 1 - home], ['Bot', home]]) {
        const act = s.over === null && s.turn === c && !(playing && g.mode === 'online' && document.body.classList.contains('ol-over')), mine = g.mode === 'local' || c === g.mySeat, busy = playing && act && (mine ? g.mode !== 'online' || onlineOn() : g.mode === 'ai' ? thinking : onlineOn()), bar = $('bar' + key); bar.style.setProperty('--c', colorOf(g, c));
        const cls = `seat-bar ${c === home ? 'you' : 'opp'}${act ? ' active' : ''}${w === c ? ' won' : ''}${w === 1 - c ? ' lost' : ''}${playing && g.mode === 'online' && !mine && !onlineOn() ? ' away' : ''}${busy ? ' thinking' : ''}${w === null && c === rest ? ' rest' : ''}`; if (bar.className !== cls) bar.className = cls;
        setLine($('name' + key), nameOf(g, c)); const sub = $('sub' + key); sub.hidden = g.mode !== 'ai' || mine && (!G.elo || odd(g));
        if (G.elo && g.mode === 'ai' && !odd(g)) { const e = !mine ? null : g.rec ? g.rec.elo : rating(), f = mine ? 0 : foeOf(g); setLine(sub, mine ? e ? e.r + (e.n < Records.SETTLED ? '?' : '') : '' : T(LV[g.level] || '') + (f ? ' ' + f : '')); sub.title = mine ? 'Elo' : ''; } else if (!sub.hidden) setLine(sub, LV[g.level] || '');
        const ai = $('ai' + key); ai.hidden = g.mode !== 'local' || !playing || setup() || blind(); ai.onclick = () => takeOver(c);
        if (G.took) { const t = $('took' + key), now = G.took(s, c), old = t.dataset.is || ''; let j = n - 1, just = ''; while (j >= 0 && !(just = G.takes(g.line.at[j], g.line.codes[j], g.line.at[j + 1])[0]?.k)) j--; if (j >= 0 && g.line.at[j].turn !== c) just = ''; t.style.setProperty('--m', hue(g, 1 - c)); for (const e of t.children) e.classList.toggle('just', e.dataset.k === just); if (now.is !== old) { t.dataset.is = now.is; t.innerHTML = now.html; t.setAttribute('aria-label', now.is); for (const e of t.children) { e.classList.toggle('coming', air.has(key + e.dataset.k)); e.classList.toggle('just', e.dataset.k === just); } } }      // what this side has taken
        const q = G.tally(s, c), st = $('state' + key), again = rest === 1 - c && playing && mine, tell = w === null && c !== rest && !again && q.tell || '';
        setLine(st, w !== null ? '' : c === rest ? '패스 · 둘 곳이 없어요' : again ? '한 번 더 두세요' : tell || q.state || ''); st.classList.toggle('told', w === null && (c === rest || again || !!tell));      // a pass is told where the turn is told, and stays until the next move
        if ((st.dataset.tell || '') !== tell) { st.dataset.tell = tell; if (tell && playing && !still.matches) st.animate([{ opacity: 0, transform: 'translateX(-6px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.3,.7,.3,1)' }); }
        tallyOf($('cnt' + key), q, setup());
      }
      const pk = playing && !setup() && rest >= 0 ? g.t0 + '/' + n : ''; if (pk !== passKey) { passKey = pk; if (pk) passRun(rest === home ? 'Bot' : 'Top', rest === home ? 'Top' : 'Bot'); }
    }
    const result = (g, s) => { const w = s.over; return [w === 2 ? '무승부' : g.mode === 'local' ? `${names[side(g, w)]} 승리` : w === g.mySeat ? '이겼어요!' : g.mode === 'ai' ? 'AI 승리' : '패배', ...(Records.quit(s.reason) ? [Records.endOf({ reason: s.reason, result: w === g.mySeat ? 'win' : 'loss' })] : [G.why?.(s), G.score?.(s, homeOf(g))]), `${g.line.codes.length}수`, g.practice && '이어 둔 판은 저장하지 않아요'].filter(Boolean).join(' · '); };
    const line = statusLine();
    function status() {
      const btns = [], wait = closing(), end = ended() && !wait, away = !!window.Online?.alone, gone = mode === 'online' && (onlineOn() || away) && document.body.classList.contains('ol-over') && !end && !wait && !view; let text = '';
      document.body.classList.toggle('closing', wait); document.body.classList.toggle('recording', !!view?.g.rec); document.body.classList.toggle('viewing', !!view); viewer();
      if (view) { text = `기록 보기 · ${view.n} / ${view.g.line.codes.length}`; btns.push(['닫기', closeReplay]); }
      else if (end) { text = result(game, tip(game)) + (game.elo && mode === 'ai' ? game.elo[1] ? ' · ' + eloLine(...game.elo) : Records.undos.length ? ' · Elo 미반영' : '' : '') + (mode === 'online' && notice ? ' · ' + notice : '') + (foeSays() && ' · ' + foeSays()); btns.push(...(G.vague || blind() ? [['기록 보기', () => showAt(game.line.codes.length - 1)]] : [['돌아보기', review]]), ...(mode === 'online' ? roomBtns(away) : [['새 게임', askNew, true]])); }
      else if (gone) { text = (notice || '게임이 끝났어요') + (foeSays() && ' · ' + foeSays()); btns.push(...roomBtns(away)); }
      else if (mode === 'online' && !onlineOn()) text = window.Online?.status || '방을 만들거나 코드로 참가하세요';
      else if (!wait) text = toast || notice;
      line({ text, btns, end: end || gone, res: gone || game.mode === 'local' || tip(game).over === 2 ? 'end' : tip(game).over === game.mySeat ? 'win' : 'loss', prize: end && [game.prize, 'AI ' + LV[game.level]] });
      const title = mode === 'online' && myTurn() ? '내 차례 · ' + G.title : G.title; if (document.title !== title) document.title = title;
    }
    function viewer() {
      const box = $('viewer'); box.hidden = !view; if (!view) { $('vwPick').hidden = true; $('vwActs').hidden = false; return; }
      const { g, n } = view, L = g.line, N = L.codes.length, m = tour && tour.list[tour.k]; $('vwTour').hidden = !m; box.classList.toggle('touring', !!m); closeWord(m || g.rec ? '닫기' : '지금 판으로');
      if (m) return scene(m, tour.k, tour.list.length, colorOf(g, L.at[m.i].turn), nameOf(g, L.at[m.i].turn));
      const d = n && showOut() ? swingAt(L, n - 1) : null, nag = d ? nagOf(L, n - 1) : ''; setLine($('vwMove'), n ? G.text(L.codes[n - 1], L.at[n - 1]) : '시작'); setLine($('vwN'), `${n} / ${N}`); $('vwMove').style.setProperty('--c', n ? colorOf(g, L.at[n - 1].turn) : 'var(--dim)');
      setLine($('vwMark'), !nag ? small.matches && G.solved && showOut() && rawAt(L.at[n])?.sure ? $('winVerdict').textContent : '' : G.solved && rawAt(L.at[n])?.sure ? d.after < .4 ? d.before > .6 ? '이긴 판을 내줬어요' : '비길 판을 내줬어요' : '이긴 판을 놓쳤어요' : `${NAG[nag]} · ${pct(d.before)} → ${pct(d.after)}`); $('vwMark').className = 'vw-mark ' + (!nag ? '' : nag === '?!' ? 'odd' : 'bad');
      replay.draw(n, N);
      $('vwReview').hidden = !N || !!G.vague || blind(); $('vwGo').hidden = mode === 'online' || L.at[n].over !== null; if ($('vwGo').hidden && !$('vwPick').hidden) { $('vwPick').hidden = true; $('vwActs').hidden = false; }
      const [a, b] = $('vwPick').children; const h = G.names ? homeOf(g) : 0; setLine(a, '내가 ' + names[h]); setLine(b, '내가 ' + names[1 - h]);
    }
    // 돌아보기: first how the game went (review.js), then its moments one after another, each with the better move on the board
    const more = name => window.Review ? Promise.resolve() : new Promise((ok, no) => { const e = document.createElement('script'); e.src = new URL(name, ME).href; e.onload = ok; e.onerror = no; document.head.append(e); });
    function gone() {      // the game in view, as review.js wants it
      const { g } = cur(), L = g.line, N = L.codes.length; if (!N || setup()) return null; const t = k => g.times.slice(0, N).reduce((a, x, i) => a + (L.at[i].turn === k && x || 0), 0);
      return {
        names: [0, 1].map(c => T(nameOf(g, c)) + (g.mode === 'ai' && c !== g.mySeat && LV[g.level] ? ' ' + T(LV[g.level]) : '')), colors: [colorOf(g, 0), colorOf(g, 1)], home: homeOf(g), mine: g.mode === 'local' ? null : g.mySeat, winner: tip(g).over, count: N,
        done: fails > 3 ? 1 : (L.at.filter(s => (rawAt(s)?.n || 0) >= 2).length + L.codes.filter((_, i) => swingAt(L, i)).length)/(L.at.length + N), curve: L.at.map((_, i) => shownAt(L, i)), time: g.times.some(x => x != null) ? [t(0), t(1)] : null,
        moves: L.codes.map((c, i) => { const d = swingAt(L, i), b = rawAt(L.at[i])?.best; return { by: L.at[i].turn, label: G.text(c, L.at[i]), better: b == null ? '' : G.text(b, L.at[i]), before: d ? d.before : null, after: d ? d.after : null }; }), pic: i => moment(g, i),
      };
    }
    const review = () => { stopReplay(); outlook(); more('review.js').then(() => Review.open(gone, openTour), () => { }); };
    // a small board: the position before move i, with that move and the better one marked on it
    function moment(g, i) {
      const L = g.line, s = L.at[i], turn = flipped(), p = { ...G.scene(s, i ? L.at[i - 1] : null, i ? L.codes[i - 1] : null, { past: true, color: seat => side(g, seat) }), flip: turn, win: null, turn: side(g, s.turn), near: side(g, homeOf(g)), fast: true, made: i }; plain(p);
      const is = Object.getOwnPropertyDescriptor(StageScene, 'leans'); Object.defineProperty(StageScene, 'leans', { value: false, configurable: true }); let html, q; try { html = G.flat(p); q = [[L.codes[i], ''], [rawAt(s)?.best, 'good']].map(([c, cls]) => ({ ...G.say(c, s), cls })); } finally { Object.defineProperty(StageScene, 'leans', is); }
      const pts = q.flatMap(m => [...m.at.map(([x, y, w, h = w]) => [x, y, w/2 + 10, h/2 + 10]), ...(m.ways || []).flatMap(w => [[w[0], w[1], 30, 30], [w[2], w[3], 30, 30]])]), lo = [0, 1].map(k => Math.min(...pts.map(a => a[k] - a[k + 2]))), hi = [0, 1].map(k => Math.max(...pts.map(a => a[k] + a[k + 2]))), V = Math.min(524, Math.max(300, hi[0] - lo[0], hi[1] - lo[1])), at = [0, 1].map(k => Math.max(-262, Math.min(262 - V, (lo[k] + hi[k] - V)/2)));
      const [x, y] = turn ? at.map(v => -v - V) : at, marks = q.map(m => `<g class="rv-mark ${m.cls}">${(m.ways || []).map(([a, b, c, d]) => `<path d="M${a} ${b}L${c} ${d}"/>`).join('')}</g>` + m.at.map(([a, b, w, h = w]) => `<rect class="rv-mark box ${m.cls}" x="${a - w/2}" y="${b - h/2}" width="${w}" height="${h}" rx="${Math.min(16, w/3, h/3)}"/>`).join('')).join('');
      return `<svg viewBox="${x + 262} ${y + 262} ${V} ${V}" aria-hidden="true"><g${turn ? ' transform="rotate(180 262 262)"' : ''}><g class="flat">${html}</g><g transform="translate(262 262)">${marks}</g></g></svg>`;
    }
    function openTour(i) {      // from the moment at move i on
      if (!view) { if (!live) return; view = { g: game, n: game.line.codes.length }; } const list = Review.moments(gone()); if (list.length) { tour = { list, k: 0, back: view.n }; tourGo(Math.max(0, list.findIndex(m => m.i === i))); }
    }
    function tourGo(k, close) {
      if (!tour) return; if (!close && k >= 0 && k < tour.list.length) { tour.k = k; view.n = tour.list[k].i; halt(); return refresh(); }
      const n = tour.back; tour = null; if (!view.g.rec && n === view.g.line.codes.length) leave(); else { view.n = n; refresh(); } if (!close) review();
    }
    // the last line of the list: who gave up or ran out of time, or an ending the game seldom has
    function ending(g) {
      const s = tip(g), w = s.over; if (w === null) return null; const out = Records.quit(s.reason), t = Records.endOf({ reason: out || G.why ? s.reason : '', result: w === g.mySeat ? 'win' : 'loss' }, G.reason);
      return t ? [t, out && s.reason !== 'forfeit' ? nameOf(g, 1 - w) : ''] : null;
    }
    function moves() {
      const { g, n } = cur(), L = g.line, N = L.codes.length; $('copyMoves').disabled = !N; setLine($('moveCount'), view ? `${n} / ${N}` : `${N}수`);
      $('moveList').classList.toggle('long', G.id === 'amazons' || !!G.long); MoveList.render($('moveList'), L.codes, (code, i) => { const nag = markOf(g, i); return { t: G.text(code, L.at[i]), ...G.note?.(code, L.at[i], L.at[i + 1]), nag, label: NAG[nag], time: spentOn(g.times[i]), side: L.at[i].turn ? 'w' : 'b' }; }, n, k => { tour = null; stopReplay(); showAt(k); }, g.rec ? Records.undosOf(g.rec) : Records.undos, ending(g));
      // how long each side has thought in all, over its column
      const known = g.times.some(x => x != null); sums(N && [0, 1].map(c => ({ name: nameOf(g, c), ms: known ? g.times.slice(0, N).reduce((a, x, i) => a + (L.at[i].turn === c && x || 0), 0) : null, color: colorOf(g, c) })));
    }
    async function copy(e) {
      const { g } = cur(), L = g.line, by = e.currentTarget, w = tip(g).over, who = [0, 1].map(c => T(nameOf(g, c)) + (g.mode === 'ai' && c !== g.mySeat && LV[g.level] ? ' ' + T(LV[g.level]) : ''));
      const out = [`${T(G.title)} · ${who.join(' vs ')}`, w === null ? '' : w === 2 ? T('무승부') : T(`${who[w]} 승리`), L.codes.map((c, i) => `${i + 1}. ${G.text(c, L.at[i])}`).join(' ')].filter(Boolean).join('\n');
      if (!await copyText(out, by)) say('복사하지 못했어요 · 브라우저 설정을 확인해 주세요');
    }

    // ---------- the board ----------
    const hand = G.hand({ play(code) { if (film) return film.play(code); if (!myTurn() || !play(code)) return false; if (mode === 'online') Online.sent(G.wire ? G.wire(code) : code); return true; }, get state() { return film ? film.state : tip(game); }, sound(k) { if (k === 'pick') took = true; sound(k); }, bad() { if (film) return console.error('film: refused'); sound('bad'); buzz([12, 40, 12]); StageScene.refuse(); } });
    function rotate(jump) { look(); const on = flipped() && !leans(); if (svg.classList.contains('rotated') === on) return; if (jump) svg.style.transition = 'none'; svg.classList.toggle('rotated', on); if (jump) { svg.getBoundingClientRect(); svg.style.transition = ''; } }
    // the letters and numbers lie along the near edge and the left one; at a slant they go where these edges show
    let coordKey = null;
    function letters() {
      const made = typeof G.coords === 'function' ? G.coords(setup() || film ? G.start(G.demoStart) : now()) : G.coords || '', key = (leans() ? flipped() + '/' + wrap.offsetWidth : '') + '|' + made.length; if (key === coordKey) return; coordKey = key; coord.innerHTML = made; if (key[0] === '|') return; const f = flipped() ? -1 : 1;
      for (const e of coord.children) { const x = e.getAttribute('x') - 262, y = e.getAttribute('y') - 262, [u, v] = e.dataset.in ? StageScene.spot(x, y) : y > 250 ? StageScene.spot(x, 256*f) : StageScene.spot(-256*f, y - 4); e.setAttribute('x', (262 + u).toFixed(1)); e.setAttribute('y', (266 + v).toFixed(1)); }
    }
    // a moment of the review: a name on both moves, and a line along the way of one that travels; the names keep off the moves and each other
    function sayMoves(s, m, best) {
      if (m == null) { if (says.firstChild) says.textContent = ''; return; }
      const k = flipped() && !leans() ? -1 : 1, list = [[m, '둔 수', side(cur().g, s.turn)], [best, '더 좋은 수', 'good']].filter(q => q[0] != null).map(([c, name, cls]) => ({ ...G.say(c, s), c, name, cls })).map(({ c, name, cls, ...q }) => ({ ...q, name: T(name) + (q.word ? ' · ' + T(q.word) : ''), cls: cls === 'good' ? cls : 'c' + cls })), taken = list.flatMap(q => [...q.at, ...(q.ways || []).flatMap(w => [.3, .55, .8].map(u => [w[0] + (w[2] - w[0])*u, w[1] + (w[3] - w[1])*u, 14]))]); let o = '';
      const over = (a, b) => Math.max(0, a[2]/2 + b[2]/2 - Math.abs(a[0] - b[0]))*Math.max(0, a[3]/2 + (b[3] ?? b[2])/2 - Math.abs(a[1] - b[1]));
      for (const q of list) {
        for (const [x1, y1, x2, y2, shot] of q.ways || []) { const d = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1)/d, uy = (y2 - y1)/d; o += shot ? `<path class="say-way shot ${q.cls}" d="M${x1 + ux*26} ${y1 + uy*26}L${x2 - ux*14} ${y2 - uy*14}"/><rect class="say-way end ${q.cls}" x="${x2 - 10}" y="${y2 - 10}" width="20" height="20" rx="4"/>` : `<path class="say-way ${q.cls}" d="M${x1 + ux*20} ${y1 + uy*20}L${x2} ${y2}M${x2 - ux*11 - uy*11} ${y2 - uy*11 + ux*11}L${x2} ${y2}L${x2 - ux*11 + uy*11} ${y2 - uy*11 - ux*11}"/>`; }
        const W = 22 + [...q.name].reduce((n, ch) => n + (/[ᄀ-ￜ]/.test(ch) ? 16 : ch === ' ' ? 5 : 9.5), 0), H = 30, fit = (v, z) => Math.max(z/2 - 258, Math.min(258 - z/2, v)); let best = null;
        for (const [x, y, w, h = w] of q.at) for (const [i, [a, b]] of [[0, -1], [0, 1], [1, 0], [-1, 0]].entries()) { const p = [fit(x + k*a*((w + W)/2 + 4), W), fit(y + k*b*((h + H)/2 + 4), H), W, H], bad = taken.reduce((n, t) => n + over(p, t), 0) + i; if (!best || bad < best.bad) best = { p, bad }; }
        const [x, y] = best.p; taken.push(best.p); o += `<g transform="translate(${x} ${y})${k < 0 ? ' rotate(180)' : ''}"><g class="say ${q.cls}"><rect x="${-W/2}" y="${-H/2}" width="${W}" height="${H}" rx="10"/><text text-anchor="middle" dominant-baseline="central" y="1">${q.name}</text></g></g>`;
      }
      const sig = o + cur().n; if (says._s === sig && says.firstChild) return; says._s = sig; says.setAttribute('transform', 'translate(262 262)'); says.innerHTML = o;
    }
    // the flat board (the lit table off) is drawn anew each time: each piece starts where its like stood on the screen and glides over; a new one grows in, a turned one flips
    let men = [], shown = '';
    function flat(p) {
      const html = G.flat(p); if (layer.firstChild && html === shown && men[0]?.el.isConnected) return; shown = html;
      const calm = still.matches || document.hidden, was = men.map(m => { const q = !calm && m.anim?.playState === 'running' ? new DOMMatrix(getComputedStyle(m.el).transform) : { e: 0, f: 0 }; return { ...m, sx: m.x + q.e, sy: m.y + q.f }; }), first = !layer.firstChild;
      layer.innerHTML = html;
      men = [...layer.querySelectorAll('circle.pc:not(.ghost), rect.rock, [data-p]')].map(el => { if (el.dataset.p) { const [k, x, y] = el.dataset.p.split(','); return { el, k, x: +x, y: +y }; } const a = n => +el.getAttribute(n); return el.tagName === 'rect' ? { el, k: 'rock', x: a('x') + a('width')/2, y: a('y') + a('height')/2 } : { el, k: el.classList.contains('c1') ? '1' : '0', x: a('cx'), y: a('cy') }; });
      if (calm || first) return;
      const set = G.place || G.id === 'reversi', near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), pair = new Map(), left = new Set(was); for (const m of men) for (const o of left) if (o.k === m.k && near(o, m) < 1) { pair.set(m, o); left.delete(o); break; }
      for (const m of men) if (!pair.has(m) && m.k !== 'rock' && ![...left].some(o => o.k !== m.k && near(o, m) < 1 && set)) { let best = null; for (const o of left) if (o.k === m.k && (!best || near(o, m) < near(best, m))) best = o; if (best && !set) { pair.set(m, best); left.delete(best); } }
      for (const m of men) {
        const o = pair.get(m), dx = o ? o.sx - m.x : 0, dy = o ? o.sy - m.y : 0, more = m.el.nextElementSibling, all = more && /^(rim|pick)/.test(more.getAttribute('class') || '') ? [m.el, more] : [m.el];
        const go = (from, dur, at = 0) => { m.run = { from, dur, grow: !from.transform.startsWith('translate') }; for (const el of all) { if (m.run.grow) { el.style.transformBox = 'fill-box'; el.style.transformOrigin = 'center'; } const an = el.animate([from, { transform: 'none' }], { duration: dur, easing: 'cubic-bezier(.2,.8,.3,1)' }); an.currentTime = at; if (el === m.el) m.anim = an; } };
        if (o?.run && near(o, m) < 1 && o.anim.playState === 'running') { go(o.run.from, o.run.dur, o.anim.currentTime || 0); continue; }      // drawn again on its way (a hover, a mark): it goes on from where it was
        if (o && Math.hypot(dx, dy) < .5) continue; if (p.drag && o && Math.hypot(m.x - p.drag.x - 262, m.y - p.drag.y - 262) < 1) continue;
        const turned = !o && [...left].some(q => near(q, m) < 1), from = o ? { transform: `translate(${dx}px, ${dy}px)` } : turned ? { transform: 'scaleX(.05)' } : { transform: 'scale(.5)', opacity: 0 };
        go(from, o ? 220 : 180);
      }
    }
    // 힌트 보기 off: the board tells nothing but what is there (the men, the last move, a check, the one in the hand). king: ways are those of a check, not a hint; rows of numbers are to be chosen from
    function plain(p) {
      for (const k of ['dots', 'marks', 'hits', 'arms', 'able', 'will', 'ban', 'can']) if (p[k]) p[k] = [];
      if (p.ways && !('king' in p)) { p.ways = []; p.end = -1; } if (typeof p.rows?.[0] === 'object') p.rows = []; if (Array.isArray(p.alarm)) p.alarm = []; if (p.beams && p.win === null) p.beams = [];
      if (p.danger) p.danger = null; if (p.only) p.only = false; if (p.lit) p.lit = p.lit.map(() => 1); p.plain = true;
    }
    let pose = null;      // the lobby's position when the scene is off
    function board() {
      if (film) return film.draw();
      if (setup()) { letters(); says.textContent = ''; if (StageScene.on || !pose) layer.innerHTML = ''; else flat(pose); return; }
      const { g, n } = cur(), s = now(), L = g.line, m = tour && tour.list[tour.k], ui = { ...(myTurn() ? hand.ui() : {}), can: myTurn(), past: !!view, color: seat => side(g, seat), better: m ? rawAt(L.at[m.i])?.best : null, played: m ? L.codes[m.i] : null };
      const p = { ...G.scene(s, n ? L.at[n - 1] : null, n ? L.codes[n - 1] : null, ui), flip: flipped(), win: s.over === null ? null : s.over === 2 ? -1 : side(g, s.over), turn: side(g, s.turn), near: side(g, homeOf(g)), mine: myTurn(), settle: settle(), fast, made: n, across: g.mode === 'local' && !!G.facing };
      if (!PREF.hint && ui.better == null) plain(p);
      if (Records.quit(s.reason)) Object.assign(p, { win: null, quit: side(g, 1 - s.over), turn: side(g, s.over), sweep: false });      // given up: no feast on the board, the light goes to the other side and the men of this one go dark
      StageScene.sync(p); letters(); sayMoves(s, ui.played, ui.better); wrap.classList.toggle('over', s.over !== null && !closing()); if (StageScene.on) { if (layer.firstChild) layer.textContent = ''; } else flat(p);
      const rule = G.rule?.(s); $('ruleTag').hidden = !rule; if (rule) setLine($('ruleTag'), rule);      // the rule of the game on the board, not the one picked in the lobby
      for (const q of G.keys || []) { const b = $(q.id); if (b) { setLine(b, q.label(s)); b.hidden = !!q.show && !q.show(s); b.disabled = !(myTurn() && q.on(s)); } }
      const half = myTurn() && !!hand.half?.(); const none = !UI.undos($('undoBtn'), mode !== 'online' && game.mode === 'ai'); $('undoBtn').disabled = !half && (none || mode === 'online' || !game.line.codes.length || !!view?.g.rec); $('undoBtn').title = none ? '이 판의 무르기를 다 썼어요' : ''; if (myTurn()) { const q = G.tally(s, s.turn); setLine($(s.turn === homeOf(g) ? 'stateBot' : 'stateTop'), passedAt(game.line, game.line.codes.length) ? '한 번 더 두세요' : PREF.hint && hand.hint?.(n) || q.tell || q.state || ''); }
    }
    // ---------- how it is played: a short showing on the board itself, over and over until it is pressed away ----------
    // G.film: {at(k) -> [x, y, z] the middle of a cell, async run(f)}. The pointer works the page's own hand, so all it shows is what the player will see. Seat 0 is the near side.
    //   f.set(state)  f.after(start, codes) -> a state  f.say(words)  f.wait(ms)  f.foe(code) a move of the other side
    //   f.from(k): the demo game (or film.codes from film.start) after k moves; f.me(words, rest): its next move by the pointer, words: one for each place it presses (taps(code, state) -> places); f.foe(): its next move by the other side
    //   f.way(state, words, code, {look, rest, stay, force}): a position of its own (null: the one that stands), its piece is pressed and all its ways stay lit for a while, then the move; words: one for each place it presses,
    //     stay: only so many presses and no move; force: the last place is not pressed, the move is just made (where a press would ask something)
    //   f.part(k, async () => ...): the part under G.film.parts()[k], a row to jump by
    //   f.to(where, ms)  f.tap(where, ms)  f.drag(from, to, ms, way)  where: a cell or [x, y, z]; way(0 .. 1) -> [x, y]: along what the drag runs
    // The game underneath goes on standing as it was
    function showFilm() {
      if (film) return; const t0 = Date.now(); let s = null, prev = null, n = null, made = 1000, i = 0; const codes = G.film.codes || G.demo, first = () => G.film.start ? G.film.start() : G.start(G.demoStart), mine = () => s && s.over === null && s.turn === 0, finger = at => ({ x: at[0], y: at[1], touch: false });
      stopReplay(); hand.leave(); hand.clear();
      const show = UI.film({
        parts: G.film.parts?.(),
        at: [130, 300, 0], spot: k => Array.isArray(k) ? [k[0], k[1], k[2] || 0] : G.film.at(k, s), px(at) { const [u, v] = leans() ? StageScene.spot(...at) : at, r = svg.getBoundingClientRect(), k = r.width/524; return [r.left + r.width/2 + u*k, r.top + r.height/2 + v*k]; },
        move(at, held) { if (mine() && hand.move(finger(at), held) !== false) draw(); }, press(on, at) { if (mine()) { hand[on ? 'down' : 'up'](finger(at)); draw(); } }, fit() { StageScene.refit(); draw(); },
        closed() { film = null; hand.clear(); layer.textContent = ''; if (mode !== 'online') turnAt += Math.max(0, Date.now() - Math.max(t0, turnAt)); rotate(true); refresh(); StageScene.refit(); },
      }), { f } = show;
      function draw() {
        if (!s) return; const over = s.over, p = { ...G.scene(s, prev, n, { ...(mine() ? hand.ui() : {}), color: c => c, can: mine() }), flip: false, win: over === null ? null : over === 2 ? -1 : over, turn: s.turn, near: 0, mine: mine(), settle: G.settle + (over !== null && G.longer?.(s) || 0), fast: false, made };
        StageScene.sync(p); letters(); says.textContent = ''; if (StageScene.on) { if (layer.firstChild) layer.textContent = ''; } else flat(p); show.place();
      }
      const play = code => { const t = G.next(s, code); if (!t) { console.error('film: no such move', code); return false; } prev = s; s = t; n = code; made++; hand.clear(); draw(); return true; };
      Object.assign(f, {
        async set(q) { for (let k = 0; StageScene.active && !StageScene.on && k < 150; k++) await f.wait(100); s = q; prev = n = null; made += 10; hand.clear(); draw(); const far = StageScene.on && StageScene.at !== 'play'; if (far) StageScene.view('play'); StageScene.refit(); f.hide(); await f.wait(far && !still.matches ? 1350 : 700); },      // the camera comes down to the board first
        async way(q, words, code, { look = 1500, rest = 1100, stay = 0, force = false } = {}) {
          const t = [words].flat(); f.say(t[0] || ''); if (q) await f.set(q); const l = G.film.taps(code, s), was = s, n = stay || l.length;
          for (let j = 0; j < n; j++) { if (j && t[j]) f.say(t[j]); if (force && j === l.length - 1) { await f.to(l[j], 850); await f.wait(250); play(code); } else await f.tap(l[j], 800); if (j < l.length - 1) await f.wait(look); }
          if (!stay && s === was) console.error('film: not played', code); f.hide(); await f.wait(rest);
        },
        after: (from, codes) => codes.reduce((q, m) => G.next(q, m), from), done: () => f.after(first(), codes), async from(k) { i = k; await f.set(f.after(first(), codes.slice(0, k))); }, foe: async (code = codes[i++], rest = 1500) => { f.hide(); play(code); await f.wait(rest); },
        async me(words = [], rest = 1700) { const code = codes[i++], was = s, l = G.film.taps(code, s), t = [words].flat(); for (let j = 0; j < l.length; j++) { if (t[j]) { f.say(t[j]); if (j) await f.wait(500); } if (l[j].drag) await f.drag(...l[j].drag); else await f.tap(l[j], j ? 700 : 850); if (j < l.length - 1) await f.wait(420); } if (s === was) console.error('film: not played', code); await f.wait(260); f.hide(); await f.wait(rest); },
      });
      film = { draw, end: show.end, play, get state() { return s; } }; rotate(true); show.go(f => G.film.run(f));
    }
    // a finished game tilts back once its last move has come to rest; a tap lays it flat to study
    function sceneView() {
      if (film) return;
      const end = ended(); if (!end) { endAt = 0; laid = false; } else if (!endAt) { endAt = performance.now() + settle(); setTimeout(sceneView, settle() + 50); }
      const to = setup() ? 'lobby' : end && !Records.quit(tip(game).reason) && !laid && performance.now() >= endAt ? 'end' : 'play'; if (StageScene.at !== to) StageScene.view(to); else StageScene.refit();
    }
    // while a game runs, the button for a new one is the one to give up with, as online (online.js sets it there)
    function endButton() { const b = $('newBtn'), on = running(); if (b.classList.contains('ol-resign')) return; setLine(b, on ? '기권' : '새 게임'); b.classList.toggle('give', on); }
    function refresh() { endButton(); bars(); status(); board(); sceneView(); moves(); queueEval(); }
    const point = e => { const r = svg.getBoundingClientRect(), k = 524/r.width, f = flipped() ? -1 : 1; return { x: (e.clientX - r.left - r.width/2)*k*f, y: (e.clientY - r.top - r.height/2)*k*f, touch: e.pointerType !== 'mouse', ...(StageScene.on && G.art.pick ? G.art.pick(...StageScene.ray(e.clientX, e.clientY)) : {}) }; };
    let took = false, off = false;      // took: the finger has a piece; off: it rubs over the pieces (StageScene.rubbing), and what it began is no move any more
    svg.addEventListener('pointerdown', e => { touch = e.pointerType !== 'mouse'; StageScene.grip = off = took = false; if (e.button) return; try { svg.setPointerCapture(e.pointerId); } catch { } if (!myTurn()) return; hand.down(point(e)); StageScene.grip = took && !!G.art.loose?.carry; board(); });
    svg.addEventListener('pointermove', e => { if (StageScene.rubbing) { if (!off && myTurn()) { hand.leave(); board(); } off = true; return; } if (myTurn() && (e.buttons || e.pointerType === 'mouse') && hand.move(point(e), !!e.buttons) !== false) board(); });
    svg.addEventListener('pointerup', e => { if (e.button || !myTurn()) return; if (off || StageScene.rubbing) { off = false; hand.leave(); } else hand.up(point(e)); board(); });
    for (const t of ['pointercancel', 'pointerleave']) svg.addEventListener(t, () => { if (myTurn()) { hand.leave(); board(); } });

    // ---------- the lobby ----------
    const brief = foldRows();
    let drawFoe = null;
    function controls() {
      kept = null;
      $('tabAi').setAttribute('aria-selected', mode === 'ai'); $('tabLocal').setAttribute('aria-selected', mode === 'local'); $('engineRow').hidden = mode !== 'ai'; $('startRow').hidden = mode === 'online'; $('colorRow').hidden = mode === 'online' || !!G.names && mode === 'local'; for (const e of document.querySelectorAll('.field.extra')) e.hidden = mode === 'online' || mode === 'local' && !!G.house?.on;
      // where the host's settings hold for the room, they stand with the other choice of a room, who begins
      if (G.house) { const h = G.house.row, idle = mode === 'online' && $('olIdle'); if (idle ? h.parentNode !== idle : h.parentNode !== $('prepMain')) idle ? idle.append(h) : $('colorRow').after(h); G.house.onchange ||= () => { controls(); if (!live) game = make(); }; }
      if (G.room) for (const x of FIELDS) { x.box.hidden = !!G.house?.on; const at = mode === 'online' && $('olIdle'); if (at) { if (x.box.parentNode !== at) at.insertBefore(x.box, $('olFirst')); } else if (x.box.parentNode !== $('prepMain')) $('setupNote').before(x.box); }
      const seg = $('colorSeg').children; if (G.names) { setLine(document.querySelector('#colorRow .lbl'), '내 편'); setLine(seg[0], names[0] + ' (먼저)'); setLine(seg[1], names[1] + ' (나중)'); } else { setLine(seg[0], mode === 'local' ? ga(names[0]) + ' 먼저' : '내가 먼저'); setLine(seg[1], mode === 'local' ? ga(names[1]) + ' 먼저' : 'AI가 먼저'); } for (const b of seg) b.setAttribute('aria-pressed', (+b.dataset.v === 1) === (mode === 'local' ? localBlue === 1 : aiFirst));
      drawFoe ||= foeRow({ foes: G.foes, elo: k => G.house?.on ? null : G.foes[k].about ? foeAt(k, rating().r) : G.foes[k].elo || G.elo?.of?.[k], pick: pickLevel });
      brief(mode !== 'online'); drawFoe(level);
    }
    function pickLevel(k) { level = k; store.set('level', k); if (!live) game.level = k; controls(); gate(); }
    const askNew = () => running() ? UI.giveUp(resign, game.mode === 'local' && names[side(game, 1 - loser())]) : UI.newGame({ foe: mode === 'ai' && `AI ${T(LV[level])}`, again() { begin(); controls(); refresh(); sound('start'); think(); }, other: toSetup });
    $('colorSeg').onclick = e => { const v = e.target.dataset?.v; if (v === undefined) return; if (mode === 'local') localBlue = +v; else { aiFirst = v === '1'; store.set('color', G.colors[+v]); } if (!live) game = make(); controls(); };
    $('tabAi').onclick = () => setMode('ai'); $('tabLocal').onclick = () => setMode('local'); $('startBtn').onclick = startNew; $('linkBtn').onclick = () => sendLink(linkOf()); $('undoBtn').onclick = undo; $('newBtn').onclick = () => mode === 'online' ? Online.requestRematch() : askNew();
    $('copyMoves').onclick = $('vwCopy').onclick = copy; $('vwX').onclick = () => tour ? tourGo(-1, true) : closeReplay(); $('trPrev').onclick = () => tourGo(tour.k - 1); $('trNext').onclick = () => tourGo(tour.k + 1); $('vwReview').onclick = review;
    $('vwGo').onclick = () => { if (blind()) return playOn(2); stopReplay(); $('vwActs').hidden = true; $('vwPick').hidden = false; refresh(); };
    $('vwPick').onclick = e => { const k = e.target.closest('[data-k]')?.dataset.k; if (k === undefined || !view) return; const home = homeOf(view.g); playOn(k === '2' ? 2 : k === '0' ? home : 1 - home); };
    parking(park);
    addEventListener('hashchange', () => { if (!fromHash() && view?.g.rec) closeReplay(); });
    { let hid = 0; document.addEventListener('visibilitychange', () => { if (document.hidden) { hid = Date.now(); G.stop(); return; } if (hid && mode !== 'online') turnAt += Date.now() - Math.max(hid, turnAt); hid = 0; queueEval(); if (!aiTurn()) think(); }); }      // a hidden tab stops the clock

    // ---------- phones and settings (ui.js), the sounds ----------
    function prefs() {
      for (const q of G.keys || []) { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn tb'; b.id = q.id; b.onclick = () => { if (myTurn()) { q.run(); board(); } }; $('undoBtn').after(b); }
      UI.phone({ verdict: G.solved, refit: () => StageScene.refit() });
      const own = k => k === 'outlook' ? 'live' : k === 'above' && two() ? 'above2' : k, set = (k, v) => { PREF[own(k)] = v ? 1 : 0; try { localStorage.setItem('qqq-q-prefs', JSON.stringify(PREF)); } catch { } document.body.classList.toggle('no-coord', !PREF.coord); if (k === 'above') rotate(true); refresh(); };
      UI.prefs({ scene: StageScene, draw() { rotate(true); refresh(); }, recolor: Tube.recolor, pref: k => !!PREF[own(k)], set, coords: !!G.coords, above: !!G.above })?.gear();
      if (G.film) UI.filmButton(showFilm);
      // the sounds come from the scene, when things land; the result waits for the last of them
      Fx.sound.voices = voices(() => still.matches || !StageScene.on ? 0 : settle()/1000 - .2); let heard = 0;
      StageScene.onland = (k, i) => {
        const t = performance.now(); if (StageScene.at === 'lobby' || (k === 'roll' && t - heard < 60)) return; if (k === 'roll') heard = t; if (!/^(roll|orb|load|shot|tray)$/.test(k) && !film) felt(); if (k === 'splash' && !film) buzz(14);
        QSound.at(StageScene.from, () => sound(k === 'turn' ? k + Math.max(0, Math.min(6, Math.round(i || 1) - 1)) : k));
      };
      StageScene.ontake = (x, y) => !film && takeOff(x, y);      // the scene says when it is struck
      let rubbed = 0; StageScene.onbrush = () => { const t = performance.now(); if (t - rubbed < 110) return; rubbed = t; sound('roll'); };      // pieces scattered by a hard rub; no buzz: it feels as if the board shook
      StageScene.ontap = x => { touch = true; buzz(6); QSound.at(x, () => sound('step')); };      // the table before a game answers a tap
    }

    // ---------- start ----------
    document.body.classList.toggle('no-coord', !PREF.coord);
    G.art = artNow(); StageScene.mount({ board: wrap, tint: () => ({ p1: 'var(--sc-p1, var(--p1))', p2: 'var(--sc-p2, var(--p2))', bg: 'var(--bg)' }), lost: () => { rotate(true); refresh(); }, art: G.art });
    { const L = lineOf(G.demo, G.demoStart), ui = { color: c => c }; const D = L.at.map((s, i) => ({ ...G.scene(s, i ? L.at[i - 1] : null, i ? L.codes[i - 1] : null, ui), win: s.over === null ? null : s.over === 2 ? -1 : s.over, turn: s.turn, near: 0, flip: false })), from = G.demoFrom || 0; StageScene.demo(D, from); pose = D[from + Math.round((D.length - from)*.4)]; }
    wrap.addEventListener('click', e => { if (!StageScene.on || !live || view || !over() || e.target.closest('button') || performance.now() < endAt + 200) return; laid = !laid; sceneView(); });
    if (document.readyState === 'loading') addEventListener('DOMContentLoaded', prefs, { once: true }); else prefs();
    controls(); refresh();
    // a room with settings: the host's stand first in the list; a guest without them asks for them
    const roomEntry = () => G.room.head(agreed), list = () => { const L = game.line.codes.map(c => G.wire ? G.wire(c) : c); return !G.room ? L : !agreed || (!L.length && !onlineOn()) ? [] : [roomEntry(), ...L]; };
    const tellRoom = () => { if (onlineOn() && agreed) Online.relay('setup', roomEntry()); }; let asked = 0;
    function askRoom() { if (!G.room || !live || agreed || !onlineOn() || Online.host || Date.now() - asked < 2000) return; asked = Date.now(); Online.relay('setup?', 1); }
    Online.mount({
      id: G.id, head: G.room ? 1 : 0, colors: G.colors, mine: () => mode === 'online' ? G.colors[game.mySeat] : null, colorName: c => names[G.colors.indexOf(c)], turn: () => { const s = tip(game); return s.over !== null ? null : G.colors[s.turn]; }, sides: G.sides,
      enter(c, lobby) { mode = 'online'; agreed = null; if (lobby) { met.clear(); return toSetup(); } begin({ mode, mySeat: G.colors.indexOf(c) }); if (G.room && Online.host) { agreed = tip(game); tellRoom(); } Setup.leave(() => { controls(); refresh(); }); },
      onRelay(k, d) {
        if (!G.room) return; if (k === 'setup?' && Online.host) return tellRoom();
        const s = k === 'setup' && !Online.host && !agreed && !game.line.codes.length && G.room.read(d); if (s) { agreed = G.start(s); begin({ mode, mySeat: game.mySeat, line: emptyLine(s) }); refresh(); }
      },
      load(ms) {
        const seat = game.mySeat, was = game, kept = c => { let k = 0; while (k < c.length && c[k] === was.line.codes[k]) k++; return was.times.slice(0, k); };
        const s = G.room && Array.isArray(ms) && G.room.read(ms[0]); if (G.room) { agreed = s ? G.start(s) : null; ms = s ? ms.slice(1) : []; }
        begin({ mode, mySeat: seat, t0: was.t0, undos: Records.undos, ...(s ? { line: emptyLine(s) } : {}) }); loading = true; try { for (const m of ms) if (!play(G.unwire ? G.unwire(m) : m)) break; } finally { loading = false; }
        const t = kept(game.line.codes); game.times = game.line.codes.map((_, i) => t[i] ?? null); game.saved = over(); refresh();      // a synced list is never saved again
      },
      play: m => { if (view) leave(); return play(G.unwire ? G.unwire(m) : m); },
      record: () => ({ ...G.keep?.(tip(game)), moves: game.line.codes.slice(), durationSec: Math.round((Date.now() - game.t0)/1000), times: game.times.map(x => x == null ? null : Math.round(x/100)) }),
      moves: () => list(), notice(t) { notice = t; refresh(); },
    });
    let held = false; if (fromHash() || linked || /[?&]room=/.test(location.search)) waits = true; else held = resume(); if (linked?.online && $('tabOnline')?.getAttribute('aria-selected') === 'false') $('tabOnline').click(); if (setup() && !held && mode === 'ai' && G.gate?.(level)) gate(); let was = false; setInterval(() => { if (mode === 'online') askRoom(); if (mode !== 'online' || view) return; if (onlineOn() !== was) { was = onlineOn(); refresh(); } else status(); }, 700);
    // G.news { at, title, text, picture }: something changed at that time. A window tells it once in the lobby, to those who played against the AI before
    if (G.news && setup()) try {
      const key = 'qqq-news-' + G.id, seen = () => { try { localStorage.setItem(key, G.news.at); } catch {} };
      if (localStorage.getItem(key) !== G.news.at) {
        if (!Records.list(G.id).some(r => r.mode === 'ai' && !r.watch && r.date < G.news.at)) seen();
        else setTimeout(() => { if (!setup()) return; const d = Fx.dialog(G.news.title, { cls: 'dlg-small dlg-news', once: true }), p = document.createElement('p'), pic = document.createElement('div'); p.className = 'dlg-text'; p.textContent = G.news.text; d.body.append(p); pic.className = 'news-pic'; pic.innerHTML = G.news.picture; d.el.querySelector('.dlg-card').prepend(pic); d.actions([{ label: '확인', primary: true }]); d.onclose = seen; d.open(); }, 700);
      }
    } catch {}
    Stage.say = say; Stage.redo = () => { if (!live) { game = make(); refresh(); } };
    Stage.draw = refresh; Stage.now = { get game() { return game; }, get home() { return film ? 0 : homeOf(cur().g); }, get view() { return view; }, get done() { return done; }, any: chance => G.any(tip(game), chance), play, showAt, swingAt };      // for the checks
  }
  window.Stage = { ladder, spoils, gallery, page, field, worker, mount, voices, parts: { AUTO, EDGE, still, setLine, eloAfter, sendLink, clock, spentOn, eloLine, leads, roomBtns, finish, statusLine, smooth, curve, player, closeWord, scene, tallyOf, sums, copyText, recordBook, foeRow, foldRows, parking } };
})();
