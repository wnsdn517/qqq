// Online pop-up shared by the home page and every game page: a small pill (live count / opponent state) that opens a
// bottom sheet with chat, public rooms, who is online, and - inside a game room - the opponent.
//   OlPop.mount({ home, bar })     once per page (home and games); home: new rooms are announced too, and nothing floats: bar = the place for the line with who is here
//   OlPop.call(msg)                lobby.js: a line of the public chat calls me (@name): shown wherever I am
//   OlPop.setRoom(info | null)     online.js: {code, connected, status} while a game room is joined
//   OlPop.roomChat(opts)           online.js: mounts the room chat (QChat opts: model, send, canSend, getName) into the sheet; returns its ui
//   OlPop.incoming(msg)            online.js: a room chat line arrived (pops up a toast when the sheet is closed)
// Lobby data comes from lobby.js (Lobby.snapshot / onChange / chatMount / onChat), the chat widget from chat.js.
(function () {
  'use strict';
  (window.I18N_NEED ||= []).push('online');      // its texts (i18n.js)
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
.op-sheet{position:fixed;right:max(14px,env(safe-area-inset-right));bottom:max(14px,env(safe-area-inset-bottom));z-index:70;width:min(360px,calc(100vw - 24px));height:min(520px,70svh);display:flex;flex-direction:column;border-radius:24px;border:1px solid var(--line);background:var(--bg);color:var(--ink,inherit);box-shadow:0 30px 70px -20px rgb(0 0 0 / .65);overflow:hidden;transform-origin:100% 100%;animation:opSheet .28s cubic-bezier(.2,.8,.2,1)}
.op-sheet[hidden]{display:none}
@keyframes opSheet{from{opacity:0;transform:translateY(40px) scale(.96)}}@keyframes opSheetUp{from{transform:translateY(100%)}}
.op-head{display:flex;align-items:center;gap:10px;padding:14px 12px 8px 18px}
.op-head b{flex:none;font-size:17px;letter-spacing:-.02em;white-space:nowrap}
.op-live{min-width:0;white-space:nowrap;display:inline-flex;align-items:center;gap:7px;margin-right:auto;padding:4px 10px;border-radius:999px;background:color-mix(in srgb,#22c55e 14%,transparent);color:#4ade80;font-size:12px;font-weight:800}
.op-live .op-dot{background:currentColor;box-shadow:none}.op-count{min-width:0;overflow:hidden;text-overflow:ellipsis}
.op-live.off{background:rgb(127 127 127 / .16);color:var(--dim)}
.op-live.wait{background:color-mix(in srgb,#f5a524 16%,transparent);color:#f5a524}
.op-x{flex:none;width:38px;height:38px;border-radius:12px;border:1px solid var(--line);background:var(--surface);color:inherit;display:grid;place-items:center;cursor:pointer;padding:0}
.op-tabs{display:flex;gap:4px;margin:0 14px 10px;padding:4px;border-radius:14px;background:var(--surface)}
.op-tabs button{flex:1 1 auto;min-width:0;padding:0 6px;white-space:nowrap;height:36px;border:0;border-radius:10px;background:none;color:var(--dim);font:inherit;font-size:13.5px;font-weight:800;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:5px}
.op-tabs button[aria-selected="true"]{background:var(--surface-2);color:inherit}
.op-sheet[data-dual="1"][data-scope="chat"] .op-chat .qchat{--qc:#d97706}
.op-tabs em{flex:none;font-style:normal;font-size:11px;padding:1px 6px;border-radius:999px;background:rgb(127 127 127 / .2)}
.op-tabs em:empty{display:none}
.op-tabs i{width:7px;height:7px;border-radius:50%;background:#ef4444}
.op-body{flex:1;min-height:0;display:flex;flex-direction:column;padding:0 14px}.op-pane:not(:has(.op-chat)){padding-bottom:14px}
.op-pane{flex:1;min-height:0;display:none;flex-direction:column;gap:10px;overflow-y:auto}
.op-pane.on{display:flex}
.op-chat{flex:1;min-height:0;display:flex;flex-direction:column}
.op-chat .qchat{box-shadow:none;flex:1;display:flex;flex-direction:column;min-height:0;border:0;border-radius:0;background:none}
.op-chat .qchat-head{display:none}
.op-chat .qchat-body{position:relative;flex:1;display:flex;flex-direction:column;min-height:0;padding:0;gap:10px}
.op-chat .qchat-body[hidden]{display:none}
.op-chat .qchat-list{flex:1;max-height:none;min-height:0;padding:4px 2px calc(var(--foot,46px) + 26px);-webkit-mask-image:linear-gradient(#000 calc(100% - var(--foot,46px) - 18px),transparent calc(100% - 22px));mask-image:linear-gradient(#000 calc(100% - var(--foot,46px) - 18px),transparent calc(100% - 22px));background:none;gap:10px;border-radius:0}
.op-chat .qchat-msg{display:flex;flex-direction:column;align-items:flex-start;max-width:calc(100% - 44px);font-size:14px}
.op-chat .qchat-msg b{font-size:11.5px;margin:0 0 3px 6px;color:var(--dim);font-weight:700}
.op-chat .qchat-msg span{padding:8px 13px;border-radius:16px 16px 16px 5px;background:var(--surface-2);line-height:1.4}
.op-chat .qchat-msg time{margin:3px 6px 0;font-size:10.5px;opacity:.8}
.op-chat .qchat-msg.cont{margin-top:-8px}
.op-chat .qchat-msg.cont span{border-radius:5px 16px 16px 5px}
.op-chat .qchat-msg.mine.cont span{border-radius:16px 5px 5px 16px}
.op-chat .qchat-msg:has(+ .qchat-msg.cont) time{display:none}
.op-chat .qchat-msg.mine{align-self:flex-end;align-items:flex-end;max-width:calc(100% - 110px)}.op-chat .qchat-msg.mine:has(.qchat-inv){max-width:calc(100% - 76px)}
.op-chat .qchat-msg.mine b{display:none}.op-chat .qchat-msg.mine b.own{display:block;margin-right:2px;font-size:0}
.op-chat .qchat-msg.mine span{background:var(--qc,var(--p1));color:var(--qon,#fff);border-radius:16px 16px 5px 16px}
.op-chat .qchat-view{flex:1;min-height:0;display:flex;flex-direction:column;position:relative}
.op-chat .qchat-msg.pending span{opacity:.75}
.op-chat .qchat-typing{padding:0 6px;font-size:12px}
/* the field floats over the lines, which fade away behind it: no band of its own */
.op-chat .qchat-foot{position:absolute;z-index:2;left:0;right:0;bottom:max(14px,env(safe-area-inset-bottom));display:flex;flex-direction:column;gap:7px;pointer-events:none}.op-chat .qchat-foot>*{pointer-events:auto}
.op-chat .qchat-form{background:color-mix(in srgb,var(--ink,#888) 7%,transparent);-webkit-backdrop-filter:blur(18px);backdrop-filter:blur(18px)}
.op-chat .qchat-list{scrollbar-width:none}.op-chat .qchat-list::-webkit-scrollbar{display:none}
.op-chat .qchat-jump{z-index:3;bottom:calc(var(--foot,46px) + 24px)}
.op-av{width:40px;height:40px;border-radius:50%;display:grid;place-items:center;color:#fff;font-weight:800;font-size:16px;flex:none;background:var(--dim)}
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
/* a game: a speech bubble among the buttons of the header, never over them */
.op-pill.op-btn{width:40px;height:auto;min-height:36px;align-self:stretch;border-radius:10px;border-color:var(--line-strong,var(--line));position:relative;right:auto;bottom:auto;z-index:auto;display:grid;place-items:center;gap:0;padding:0;box-shadow:none}
.op-pill.op-btn[aria-expanded="true"]{display:grid;color:var(--p1)}
.op-btn>svg{width:20px;height:20px}
/* the plain headers: with one button more all of them are the same size, and on a phone small enough to leave the title its room */
.hdr-acts.snug.snug>button,header:has(>.snug)>.lang-btn{box-sizing:border-box;width:40px;min-width:40px;height:40px;min-height:40px;padding:0;border-radius:12px}
header:has(>.snug)>h1{word-break:keep-all;overflow-wrap:break-word}
@media (max-width:560px){.hdr-acts.snug.snug{gap:4px}.hdr-acts.snug.snug>button,header:has(>.snug)>.lang-btn{width:36px;min-width:36px;height:36px;min-height:36px;border-radius:11px}header:has(>.snug>:nth-child(5))>h1{font-size:16px}}
.op-talk{overflow:visible}.op-talk path{fill:none;stroke:currentColor;stroke-width:1.9;stroke-linejoin:round}.op-talk circle{fill:currentColor;stroke:none;transform-box:fill-box;transform-origin:center}
.op-fab .op-talk path{fill:currentColor;stroke:none}.op-fab .op-talk circle{fill:#2f6bff}
.op-btn:has(.op-badge:not([hidden])) .op-dot{display:none}
.op-btn .op-dot{position:absolute;right:7px;top:7px;width:9px;height:9px;border:2px solid var(--bg);box-sizing:content-box;box-shadow:none;margin:-2px}
.op-btn .op-dot:not(.on,.wait){display:none}
.op-btn .op-badge{position:absolute;right:-4px;top:-4px;box-shadow:0 0 0 2px var(--bg)}
.op-pill.op-btn .op-badge:not([hidden]){display:grid;animation:opPop .34s cubic-bezier(.2,1.5,.4,1)}
@keyframes opPop{from{transform:scale(0)}}
/* what the other side says hangs from that button */
.op-toast[data-pos=btn]{left:auto;right:max(12px,env(safe-area-inset-right));max-width:min(280px,calc(100vw - 40px));border-radius:18px 5px 18px 18px;transform-origin:100% 0;animation-name:opSay}
@keyframes opSay{from{opacity:0;transform:scale(.7)}}
/* the home page: no button that floats, but a line of the page: who is here, and what was said last */
.op-pill.op-bar{position:relative;right:auto;bottom:auto;z-index:auto;display:flex;width:100%;height:52px;gap:12px;padding:0 14px 0 10px;border:0;border-radius:16px;background:var(--surface);box-shadow:none;font-weight:600;font-size:14.5px;text-align:left;transition:background .2s}
.op-pill.op-bar:active{transform:scale(.99)}
@media (hover:hover){.op-pill.op-bar:hover{transform:none;background:var(--surface-2)}}
.op-pill.op-bare{display:none}
.op-bar .op-dot,.op-bar .op-label{display:none}
.op-faces{display:flex;flex:none;padding-left:6px}
.op-faces .op-av{width:32px;height:32px;margin-left:-6px;font-style:normal;font-size:13.5px;box-shadow:0 0 0 2.5px var(--surface);transition:box-shadow .2s}
.op-faces .op-av.in{animation:opPop .34s cubic-bezier(.2,1.5,.4,1)}
.op-last{flex:1;min-width:0;height:22px;line-height:22px;overflow:hidden}
.op-last>div{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dim)}
.op-last b{margin-right:7px;color:var(--ink,inherit);font-weight:750}
.op-last.new>div{animation:opLine .42s cubic-bezier(.2,.8,.2,1)}
@keyframes opLine{from{transform:translateY(100%);opacity:0}}
.op-here{display:flex;align-items:center;gap:7px;flex:none;color:var(--dim);font-size:13.5px;font-weight:700;font-variant-numeric:tabular-nums}
.op-here::before{content:'';width:8px;height:8px;border-radius:50%;background:#22c55e}
.op-here:empty,.op-bar .op-badge:not([hidden])~.op-here{display:none}
.op-bar .op-badge{min-width:22px;height:22px;border-radius:11px;font-size:12px}
.op-bar .op-badge:not([hidden]){animation:opPop .34s cubic-bezier(.2,1.5,.4,1)}
/* what pops up hangs from that line, or from the top of the screen when it is out of sight */
.op-toast[data-pos=bar]{left:18px;right:18px;margin:0 auto;width:fit-content;min-width:min(260px,100%);max-width:420px;border-radius:18px}
/* a room to go into: the picture of its game beside the words */
.op-say:has(.game-ic){display:grid;grid-template-columns:auto minmax(0,1fr);column-gap:11px;align-items:center}.op-say .game-ic{grid-row:span 2}
/* the lines that came lately, the newest below */
.op-say{overflow:hidden}.op-say>:is(b,span){transition:opacity .25s}.op-say+.op-say:not(.same){margin-top:9px}.op-say+.op-say.same{margin-top:3px}.op-say.same>b{display:none}.op-say:has(~.op-say):not(.me)>:is(b,span){opacity:.6}
.game-ic{display:grid;place-items:center;flex:none;width:38px;height:38px;border-radius:11px;overflow:hidden;color:#fff;font-size:17px;font-style:normal;font-weight:800;background:var(--dim)}
.game-ic svg{display:block;width:100%;height:100%}
/* a phone: at home a round button at the thumb, and what is said comes out of it; in a game what is said stands under the board. A tap anywhere on it opens the chat */
@media (max-width:640px){
.op-pill.op-bar.op-fab{position:fixed;right:max(16px,env(safe-area-inset-right));bottom:max(18px,env(safe-area-inset-bottom));z-index:60;width:56px;height:56px;padding:0;gap:0;justify-content:center;border-radius:50%;background:#2f6bff;color:#fff;box-shadow:0 14px 30px -10px rgb(0 0 0 / .7);animation:opPop .36s cubic-bezier(.2,1.4,.4,1);-webkit-tap-highlight-color:transparent;touch-action:manipulation}
.op-pill.op-bar.op-fab[aria-expanded="true"]{display:none}.op-pill.op-bar.op-fab:active{transform:scale(.92)}
.op-fab>svg{width:31px;height:31px}.op-fab :is(.op-faces,.op-last,.op-here){display:none}.op-fab .op-badge{position:absolute;right:-2px;top:-2px;box-shadow:0 0 0 2.5px var(--bg)}
#lounge:not(:has(.op-pill)){display:none}
.op-toast[data-pos=low]{left:auto;right:12px;top:auto;max-width:min(320px,calc(100vw - 24px));padding:11px 15px;border-radius:20px 20px 6px 20px;transform-origin:100% 100%;animation-name:opSay;touch-action:manipulation}.op-toast[data-pos=low].fab{right:82px;max-width:calc(100vw - 98px)}
.op-toast-x{display:none}}
.op-bar:not(.op-fab)>svg{display:none}
/* somebody calls me */
.op-toast.me{border-color:color-mix(in srgb,var(--p1) 45%,var(--line));box-shadow:0 18px 40px -14px rgb(0 0 0 / .7)}
.op-say.me b{color:var(--p1)}
.op-list .op-who[data-at]{cursor:pointer}
/* in a room the head of the sheet is the other side: who it is, and how things stand */
.op-sheet[data-dual="1"] .op-head{padding:14px 14px 10px 16px;gap:12px}
.op-sheet[data-dual="1"] .op-head>:is(b,.op-live){display:none}
.op-sheet:not([data-dual="1"]) .op-face{display:none}
.op-face{display:flex;align-items:center;gap:11px;flex:1;min-width:0}
.op-face .op-av{width:38px;height:38px}
.op-face span{display:grid;min-width:0}
.op-face b{font-size:16.5px;letter-spacing:-.02em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.op-face small{display:flex;align-items:center;gap:6px;color:var(--dim);font-size:12.5px;font-weight:600}
.op-face small::before{content:'';width:7px;height:7px;border-radius:50%;background:var(--dim)}
.op-face small.on::before{background:#22c55e}.op-face small.wait::before{background:#f5a524}
.op-face small.turn{color:var(--p1);font-weight:750}.op-face small.turn::before{background:var(--p1)}
.op-sheet[data-dual="1"] .op-x{border:0}
.op-sheet[data-dual="1"] .op-tabs{margin:0 14px 8px;padding:3px;border-radius:12px}
.op-sheet[data-dual="1"] .op-tabs button{height:32px;border-radius:9px;font-size:13px}
.op-sheet[data-dual="1"] .op-chat .qchat-msg:not(.mine) b{display:none}
.op-sheet[data-dual="1"][data-scope="chat"] .op-chat .qchat-msg:not(.mine) b{display:block}
@media (max-width:640px){.op-sheet{left:0;right:0;bottom:0;width:100%;height:82svh;border-radius:24px 24px 0 0;animation-name:opSheetUp}.op-sheet[data-dual="1"]{height:min(560px,66svh)}
/* it can be pulled down like the other sheets; the page behind it keeps still */
.op-sheet::before{content:'';position:absolute;z-index:1;left:50%;top:6px;width:36px;height:4px;margin-left:-18px;border-radius:2px;background:var(--line-strong,var(--dim));opacity:.55;pointer-events:none}
body:has(>.op-sheet:not([hidden])){overflow:hidden}.op-pane,.op-chat .qchat-list{overscroll-behavior:contain}}
@media (prefers-reduced-motion:reduce){.op-sheet,.op-toast,.op-last.new>div,.op-faces .op-av.in{animation:none}}`;

  let editing = false;
  let built = false, el = {}, lobby = null, mounted = false;
  const S = { open: false, tab: 'chat', room: null, turnMine: false, unread: { chat: 0, room: 0 }, me: false, call: '', home: false, bar: null, rooms: new Set(), since: 0, lobbyUi: null, roomUi: null, toastTimer: 0, snap: null };
  const XICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  const hue = s => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.codePointAt(0)) >>> 0; return `hsl(${h % 360} 58% 52%)`; };
  const first = s => Array.from(String(s || '?').trim())[0] || '?';
  // auto-made names are shown in the chosen language (see I18n.nick); the stored name stays the key
  const nickOf = n => (window.I18n && I18n.nick ? I18n.nick(n) : n);

  // in a game the button stands with the others in the header; only a page without them keeps it in the corner
  const TALK = '<svg class="op-talk" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.600c5.100 0 9.200 3.400 9.200 7.800s-4.100 7.800-9.200 7.800c-1 0-2-.100-2.900-.400l-3.700 1.900c-.6.300-1.200-.200-1.100-.800l.500-3.100C3.500 15.400 2.800 13.500 2.800 11.400 2.800 7 6.900 3.600 12 3.600Z"/><circle cx="8" cy="11.400" r="1.250"/><circle cx="12" cy="11.400" r="1.250"/><circle cx="16" cy="11.400" r="1.250"/></svg>';
  let docked = false; const small = matchMedia('(max-width:640px)');
  function dock() {
    const acts = !docked && !S.home && document.querySelector('.hdr-acts'); if (!acts) return;
    docked = true;
    el.pill.classList.add('hbtn', 'op-btn'); el.pill.title = T('채팅');
    el.pill.insertAdjacentHTML('afterbegin', TALK);
    acts.prepend(el.pill); if (!window.UI) acts.classList.add('snug');
  }
  function build() {
    if (built) return; built = true;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    const wrap = document.createElement('div');
    wrap.innerHTML = `
      <button type="button" class="op-pill" aria-expanded="false" aria-controls="opSheet"><i class="op-dot"></i><b class="op-label">온라인</b><span class="op-badge" hidden></span></button>
      <div class="op-toast" role="status" hidden></div>
      <aside class="op-sheet" id="opSheet" hidden aria-label="온라인">
        <div class="op-head"><div class="op-face"></div><b>온라인</b><span class="op-live off"><i class="op-dot"></i><span class="op-count">연결 중</span></span><button type="button" class="op-x" aria-label="닫기">${XICON}</button></div>
        <div class="op-tabs" role="tablist"></div>
        <div class="op-body">
          <div class="op-pane" data-pane="chat"><div class="op-chat" data-host="lobby"></div></div>
          <div class="op-pane" data-pane="room"><div class="op-inv" hidden><button type="button" data-a="copy">링크 복사</button><button type="button" data-a="chat">채팅에 공유</button></div><div class="op-chat" data-host="room"></div></div>
          <div class="op-pane" data-pane="rooms"></div>
          <div class="op-pane" data-pane="people"><div class="op-nick-msg"></div><div class="op-list"></div></div>
        </div>
      </aside>`;
    for (const n of [...wrap.children]) document.body.appendChild(n);
    el.pill = document.querySelector('.op-pill'); el.toast = document.querySelector('.op-toast'); el.sheet = document.getElementById('opSheet');
    el.tabs = el.sheet.querySelector('.op-tabs'); el.count = el.sheet.querySelector('.op-count'); el.live = el.sheet.querySelector('.op-live');
    el.badge = el.pill.querySelector('.op-badge'); el.label = el.pill.querySelector('.op-label'); el.dot = el.pill.querySelector('.op-dot');
    el.panes = Object.fromEntries([...el.sheet.querySelectorAll('.op-pane')].map(p => [p.dataset.pane, p]));
    el.face = el.sheet.querySelector('.op-face'); el.inv = el.sheet.querySelector('.op-inv');
    el.inv.onclick = e => { const b = e.target.closest('button[data-a]'); if (!b || !S.room) return; if (b.dataset.a === 'copy') S.room.copy && S.room.copy(); else S.room.shareChat && S.room.shareChat(); }; el.list = el.sheet.querySelector('.op-list'); el.nick = el.sheet.querySelector('.op-nick input'); el.nickMsg = el.sheet.querySelector('.op-nick-msg');
    dock(); if (!docked && document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(dock));      // fx.js makes the header's buttons then
    if (S.bar) {
      el.pill.classList.add('op-bar'); el.pill.title = T('전체 채팅');
      el.pill.insertAdjacentHTML('afterbegin', '<span class="op-faces" aria-hidden="true"></span><span class="op-last"><div></div></span>'); el.pill.insertAdjacentHTML('beforeend', '<span class="op-here"></span>');
      el.faces = el.pill.querySelector('.op-faces'); el.last = el.pill.querySelector('.op-last'); el.here = el.pill.querySelector('.op-here'); el.pill.insertAdjacentHTML('afterbegin', TALK); const seat = () => { const low = small.matches; el.pill.classList.toggle('op-fab', low); (low ? document.body : S.bar).append(el.pill); if (S.snap) drawBar(S.snap); };
      small.addEventListener('change', seat); seat();
    } else if (S.home) el.pill.classList.add('op-bare');
    el.pill.onclick = () => open(!S.open || !docked);
    // on a phone the sheet stands on the keyboard, and a tap on the board puts it away
    const vv = window.visualViewport, stand = () => {
      const up = S.open && small.matches ? Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop)) : 0;
      el.sheet.style.bottom = up > 60 ? up + 'px' : ''; el.sheet.style.maxHeight = up > 60 ? Math.round(vv.height - 8) + 'px' : '';
    };
    if (vv) for (const t of ['resize', 'scroll']) vv.addEventListener(t, stand);
    document.addEventListener('pointerdown', e => { if (S.open && small.matches && docked && e.target instanceof Element && !e.target.closest('.op-sheet, .op-pill')) open(false); });
    el.sheet.querySelector('.op-x').onclick = () => open(false);
    el.toast.innerHTML = `<button type="button" class="op-toast-x" aria-label="${esc(T('닫기'))}">${XICON}</button>`;
    el.toast.onclick = e => {
      if (e.target.closest('.op-toast-x')) { hideToast(); return; }   // the × only closes it
      const row = e.target.closest('.op-say') || rows().pop(), t = row && row.dataset.tab || 'chat', to = row && row.dataset.href; hideToast();
      if (to) { location.href = to; return; }      // a new room: straight into it
      setTab(t); open(true);
    };
    el.tabs.onclick = e => { const b = e.target.closest('button[data-t]'); if (b) setTab(b.dataset.t); };
    addEventListener('keydown', e => { if (e.key === 'Escape' && S.open) open(false); });
    // my own row carries a pencil: tap it to edit the name in place
    el.list.addEventListener('click', e => {
      const one = e.target.closest('.op-who[data-at]'); if (one && S.lobbyUi) { setTab('chat'); S.lobbyUi.at(one.dataset.at); return; }      // a line to that person
      const pb = e.target.closest('.op-pencil'); if (!pb || editing) return;
      const row = pb.closest('.op-who'), span = row.querySelector('span');
      editing = true;
      const inp = document.createElement('input');
      inp.className = 'op-edit'; inp.maxLength = NAME_MAX; inp.value = (lobby && lobby.nickname) || ''; inp.spellcheck = false; inp.autocomplete = 'off'; inp.setAttribute('aria-label', T('닉네임'));
      span.replaceWith(inp); pb.hidden = true; inp.focus(); inp.select();
      const done = ok => {
        if (!editing) return;
        const v = inp.value.trim();
        const err = ok && v && lobby && lobby.rename ? lobby.rename(v, e => { el.nickMsg.textContent = e; }) : '';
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
  // which chat is on screen: inside a game room there are two, and the lobby's is drawn in amber then
  function drawScope() {
    el.sheet.dataset.dual = S.room ? '1' : '0'; el.sheet.dataset.scope = S.tab;
  }
  // the head in a room: the other side, and whose turn it is or how the link stands
  function drawFace() {
    if (!S.room) { el.face.textContent = ''; el.face.dataset.k = ''; return; }
    const rs = roomState(S.room), turn = S.turnMine && S.room.connected, opp = ((S.snap || {}).people || []).find(p => p.r && p.r === S.room.code), said = S.roomUi && S.roomUi.model.list().filter(m => !m.mine && m.s !== 'sys').pop(), name = opp ? opp.n : said && said.n !== '익명' ? said.n : '';
    const html = `<i class="op-av" style="background:${name ? hue(name) : 'var(--dim)'}">${name ? esc(first(nickOf(name))) : '?'}</i><span><b>${name ? esc(nickOf(name)) : esc(T('상대'))}</b><small class="${turn ? 'turn' : rs.cls}">${esc(turn ? T('내 차례예요') : rs.text)}</small></span>`;
    if (el.face.dataset.k !== html) { el.face.dataset.k = html; el.face.innerHTML = html; }
  }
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
    drawScope(); drawFace();
  }
  function setTab(t) {
    S.tab = t; if (t === 'chat') { S.unread.chat = 0; S.me = false; } if (t === 'room') S.unread.room = 0;
    drawTabs(); badge();
    if (t === 'chat') S.lobbyUi && S.lobbyUi.setOpen(true);
    if (t === 'chat' && S.open && S.seek && S.lobbyUi) { const id = S.seek; S.seek = ''; setTimeout(() => S.lobbyUi.show(id), 280); }      // much may have been said since somebody called me: there it is
    if (t === 'room') S.roomUi && S.roomUi.setOpen(true);
    if (t === 'people') paint();
    if (S.open && (t === 'chat' || t === 'room') && !matchMedia('(pointer: coarse)').matches) setTimeout(      // on a phone the keyboard waits for a tap
      () => el.panes[t].querySelector('.qchat-form textarea')?.focus({ preventScroll: true }), 30);
  }
  let pulls = false;      // fx.js comes after this file, so the finger is taught at the first opening
  // Closing, the sheet goes the way it came: down off a phone, back into its corner on a wide screen. For the page it is closed at once; done: it has gone already (pulled down)
  let leaving = 0, going = null;
  function leave(done) {
    if (el.sheet.contains(document.activeElement)) document.activeElement.blur();
    if (done || el.sheet.hidden || document.hidden || matchMedia('(prefers-reduced-motion:reduce)').matches) { el.sheet.hidden = true; return; }
    const low = matchMedia('(max-width:640px)').matches, ms = low ? 240 : 190; el.sheet.inert = true;
    going = el.sheet.animate(low ? [{ transform: 'none' }, { transform: 'translateY(100%)' }] : [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(28px) scale(.94)' }], { duration: ms, easing: 'cubic-bezier(.4,0,.8,.4)', fill: 'forwards' });
    leaving = setTimeout(() => { el.sheet.hidden = true; stay(); }, ms);
  }
  function stay() { clearTimeout(leaving); leaving = 0; el.sheet.inert = false; if (going) { going.cancel(); going = null; } }
  function open(v, done) {
    if (v) for (const c of Object.values(talk)) { c.at = []; c.quiet = false; }
    if (v) { stay(); el.sheet.hidden = false; } else if (!leaving) leave(done);
    S.open = !!v; el.pill.setAttribute('aria-expanded', String(S.open));
    if (S.open) {
      if (!pulls && window.Fx && Fx.pull) { pulls = true; const small = matchMedia('(max-width:640px)'); Fx.pull(el.sheet, { when: () => small.matches && S.open, close: () => open(false, true) }); }
      hideToast(); setTab(S.tab);
    }
    badge();
  }
  function badge() {
    const n = (S.unread.chat || 0) + (S.unread.room || 0);
    el.badge.hidden = !n || S.open; el.badge.textContent = n > 9 ? '9+' : n;
    el.pill.classList.toggle('me', S.me);      // a call not read yet keeps the button there in a game with the AI
    drawTabs();
  }
  // the first candidate spot whose box covers no visible control (links, buttons, fields, the pill) is used
  // a wide screen (PC) tries right above the chat pill first: its top-left is far from the board, at the screen's
  // edge, and easy to miss; a phone keeps top-left first
  const SPOTS = ['tl', 'bl', 'br', 'tr'], SPOTS_WIDE = ['br', 'tr', 'bl', 'tl'];
  const inSight = () => { if (!S.bar || small.matches) return 0; const r = el.pill.getBoundingClientRect(); return r.top >= 0 && r.bottom < innerHeight - 80 ? r.bottom : 0; };
  // the line of the home page: the faces of who is here, and the last thing said (or how many there are)
  function drawBar(snap) {
    if (!S.bar) return;
    const who = [...(snap.people || []).map(p => p.n), snap.me].filter(Boolean).slice(0, 4), was = el.faces.dataset.k ? el.faces.dataset.k.split('\n') : null, k = snap.connected ? who.join('\n') : '';
    if (el.faces.dataset.k !== k) { el.faces.dataset.k = k; el.faces.innerHTML = k ? who.map(n => `<i class="op-av${was && !was.includes(n) ? ' in' : ''}" style="background:${hue(n)}">${esc(first(nickOf(n)))}</i>`).join('') : ''; el.faces.hidden = !k; }
    const m = S.lobbyUi && S.lobbyUi.model.list().filter(m => m.s !== 'sys' && !m.d).pop(), inv = m && lobby.invite ? lobby.invite(m.x) : null;
    const say = !snap.connected ? `<b>${esc(T('전체 채팅'))}</b>${esc(T(snap.away ? '다른 창에서 사용 중' : snap.failed ? '연결 안 됨' : '연결 중'))}` : m ? `<b>${esc(m.n === '익명' ? T('익명') : nickOf(m.n))}</b>${esc(inv ? inv.name + ' · ' + (inv.replay || T('한 판 할 사람을 찾아요')) : lobby.now ? lobby.now(m) : m.x)}` : `<b>${esc(T('전체 채팅'))}</b>${esc(T(snap.count + '명 접속 중'))}`;
    if (el.last.dataset.k !== say) { const first = !el.last.dataset.k; el.last.dataset.k = say; el.last.firstChild.innerHTML = say; el.last.classList.remove('new'); if (!first) { void el.last.offsetWidth; el.last.classList.add('new'); } }
    el.here.textContent = snap.connected && m ? snap.count : '';
  }
  function placeToast() {
    el.toast.style.bottom = el.toast.style.top = ''; el.toast.classList.toggle('fab', !!S.bar);
    if (small.matches) {      // beside the round button, or over the row of buttons under the board
      const over = [...document.querySelectorAll('.game > .status.result, .toolbar')].map(n => [n, n.getBoundingClientRect()]).find(([n, r]) => r.height && r.top > innerHeight*.5 && r.top < innerHeight && getComputedStyle(n).visibility !== 'hidden');
      el.toast.dataset.pos = 'low'; el.toast.style.bottom = S.bar ? 'max(20px,env(safe-area-inset-bottom))' : over ? Math.round(innerHeight - over[1].top + 6) + 'px' : 'max(14px,env(safe-area-inset-bottom))'; return;
    }
    if (S.home) { el.toast.dataset.pos = 'bar'; const y = inSight(); el.toast.style.top = y ? Math.round(y + 8) + 'px' : ''; return; }
    if (el.pill.classList.contains('op-btn')) { el.toast.dataset.pos = 'btn'; el.toast.style.top = Math.round(el.pill.getBoundingClientRect().bottom + 8) + 'px'; return; }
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
  const rows = () => [...el.toast.querySelectorAll('.op-say:not(.gone)')], lively = () => !document.hidden && !matchMedia('(prefers-reduced-motion:reduce)').matches;
  function hideToast() { for (const r of el.toast.querySelectorAll('.op-say')) { clearTimeout(r._t); r.remove(); } el.toast.hidden = true; el.toast.classList.remove('me'); }
  function drop(r) {
    clearTimeout(r._t); if (r.classList.contains('gone')) return; r.classList.add('gone');
    const left = rows(); if (!left.length) { hideToast(); return; }
    left[0].classList.remove('same'); el.toast.classList.toggle('me', left.some(n => n.classList.contains('me')));
    if (lively()) r.animate([{ height: r.offsetHeight + 'px' }, { height: 0, margin: 0, opacity: 0 }], { duration: 200, easing: 'ease-in-out' }).onfinish = () => r.remove(); else r.remove();
  }
  // a line that comes while others still stand there joins them below; each goes when its own time is over
  function toast(name, text, tab, { me = false, href = '', g = '' } = {}) {
    const was = rows(), up = !el.toast.hidden && was.length, before = was[was.length - 1], r = document.createElement('div');
    r.className = 'op-say' + (me ? ' me' : '') + (up && !me && !g && before.dataset.n === name && !before.classList.contains('me') ? ' same' : ''); r.dataset.tab = tab; r.dataset.href = href; r.dataset.n = name;
    r.innerHTML = `<b>${esc(name)}</b><span>${esc(text)}</span>`;
    if (g && lobby && lobby.icon) r.prepend(lobby.icon(g));
    el.toast.append(r); el.toast.hidden = false;
    if (was.length > 2) drop(was.find(n => !n.classList.contains('me')) || was[0]);
    el.toast.classList.toggle('me', rows().some(n => n.classList.contains('me')));
    if (!up) { placeToast(); el.toast.style.animation = 'none'; void el.toast.offsetWidth; el.toast.style.animation = ''; }
    else if (lively()) r.animate([{ height: 0, opacity: 0 }, { height: r.offsetHeight + 'px', opacity: 1 }], { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' });
    const away = () => { r._t = setTimeout(() => drop(r), me ? 9000 : href ? 6500 : small.matches ? 5500 : 4200); };
    if (me && document.hidden) document.addEventListener('visibilitychange', away, { once: true }); else away();      // it waits for somebody to look
  }
  // much talk: after a few lines in half a minute only the number goes on, until nobody has said anything for a while or the chat was opened. A call always comes through
  const LOUD = { chat: 3, room: 5 }, talk = { chat: { at: [], last: 0, quiet: false }, room: { at: [], last: 0, quiet: false } };
  function loud(kind) {
    const c = talk[kind], now = Date.now(); if (now - c.last > 20000) { c.at = []; c.quiet = false; } c.last = now;
    c.at = c.at.filter(t => now - t < 30000); if (c.at.length >= LOUD[kind]) c.quiet = true; if (c.quiet) return false;
    c.at.push(now); return true;
  }
  // a call comes through always, but nobody can fill the screen with calls: two a minute from one person, four from all together, then only the number goes on
  let calls = [];
  function rings(m) {
    const now = Date.now(); calls = calls.filter(c => now - c.t < 60000);
    if (calls.length >= 4 || calls.filter(c => c.s === m.s).length >= 2) return false; calls.push({ t: now, s: m.s }); return true;
  }
  // the sign itself stirs at each line
  function stir() {
    if (!lively()) return;
    el.pill.querySelectorAll('.op-talk circle').forEach((n, i) => n.animate([{ transform: 'none' }, { transform: 'translateY(-3px)' }, { transform: 'none' }], { duration: 340, delay: i*90, easing: 'ease-in-out' }));
    if (!el.badge.hidden) el.badge.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.3)' }, { transform: 'scale(1)' }], { duration: 300, easing: 'ease-out' });
  }
  function incoming(kind, m, me) {
    if (!m || m.mine) return;
    me = !!me || (kind === 'chat' && !!lobby && !!lobby.called && lobby.called(m));
    if (me) { if (S.call === m.id) return; S.call = m.id; }      // it comes here by two ways
    const showing = S.open && S.tab === kind, who = m.n === '익명' ? T('익명') : nickOf(m.n);
    if (!showing) { S.unread[kind]++; if (me) { S.me = true; if (kind === 'chat') S.seek = m.id; } badge(); stir(); }
    if (S.bar && kind === 'chat') drawBar(S.snap || lobby.snapshot());
    const inv = kind === 'chat' && lobby && lobby.invite ? lobby.invite(m.x) : null; if (inv && inv.code) S.rooms.add(inv.code);
    if (S.open || me && !rings(m) || !me && !(S.bar && !inv && inSight()) && !loud(kind)) return;
    if (inv && !me) { toast(who, inv.name + ' · ' + (inv.replay || T('한 판 할 사람을 찾아요')), kind, { href: inv.href, g: inv.g }); return; }
    if (S.bar && !me && inSight()) return;      // the line itself says it
    toast(me ? who + ' · ' + T(lobby && lobby.answers && lobby.answers(m) ? '내 말에 답했어요' : '나를 불렀어요') : (kind === 'room' ? T('상대 채팅') + ' · ' : S.room ? T('전체 채팅') + ' · ' : '') + who, m.x, kind, { me });
  }
  const roomHref = r => new URL(r.g + '/?room=' + r.c + (r.w ? '&watch=1' : ''), SELF).href;
  // the home pages say when a room opens; those that were there before the page only stand in the list
  function newRooms(snap) {
    if (!S.home || !snap.connected) return;
    S.since ||= Date.now();
    for (const r of snap.rooms || []) {
      if (S.rooms.has(r.c)) continue;
      S.rooms.add(r.c);
      if (!r.w && !S.open && Date.now() - S.since > 4000) toast(T('새 공개 방'), T(r.name) + ' · ' + (nickOf(r.n) || T('익명')), 'rooms', { href: roomHref(r), g: r.g });
    }
  }

  // one source for the room's connection state: the head and the pill read it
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
    el.count.textContent = rs ? rs.text : snap.connected ? T(snap.count + '명 접속 중') : T(snap.away ? '다른 창에서 사용 중' : snap.failed ? '연결 안 됨' : '연결 중');
    if (rs) {
      el.dot.className = 'op-dot' + (rs.cls === 'off' ? '' : ' ' + rs.cls);
      el.label.textContent = rs.text;
    } else {
      el.dot.className = 'op-dot' + (snap.connected ? ' on' : '');
      el.label.textContent = snap.connected && snap.count ? T('온라인') + ' ' + snap.count : T('온라인');
    }
    drawBar(snap); newRooms(snap);
    drawTabs();
    if (el.inv) el.inv.hidden = !(room && room.invite && room.copy);
    // rooms
    const rooms = snap.rooms || [];
    const roomsHtml = rooms.length ? rooms.map(r => `<a class="op-room" href="${esc(roomHref(r))}" style="--gc:${esc(r.color || '')}"><i class="g" data-g="${esc(r.g)}"></i><div><b>${esc(T(r.name))}</b><small>${esc(r.n || T('익명'))}${r.w ? ' · ' + esc(T('관전 가능')) : ''}</small></div><span class="c">${esc(r.c)}</span></a>`).join('')
      : `<div class="op-empty">${snap.connected ? esc(T('지금 열린 공개 방이 없어요')) + '<br>' + esc(T('게임에서 방을 만들면 여기에 보여요')) : esc(T(snap.away ? '다른 창에서 사용 중' : '로비에 연결하는 중…'))}</div>`;
    if (el.panes.rooms.dataset.k !== roomsHtml) { el.panes.rooms.dataset.k = roomsHtml; el.panes.rooms.innerHTML = roomsHtml; for (const i of el.panes.rooms.querySelectorAll('i.g')) i.replaceWith(lobby.icon(i.dataset.g)); }
    // people
    const all = [{ n: snap.me, me: true, g: '' }, ...(snap.people || [])].filter(p => p.n);
    const MOST = 100;      // hundreds of rows made anew all the time would hold up the board
    if (!editing) el.list.innerHTML = all.slice(0, MOST).map(p => `<div class="op-who"${p.me ? '' : ` data-at="${esc(p.n)}" title="${esc(T('사람 부르기'))}"`}><i class="op-av" style="background:${hue(p.n)}">${esc(first(nickOf(p.n)))}</i><span>${esc(nickOf(p.n))}</span>${p.me ? `<em>${esc(T('나'))}</em><button type="button" class="op-pencil" aria-label="${esc(T('이름 변경'))}" title="${esc(T('이름 변경'))}"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="m5 16-.8 3.8L8 19l10-10-3-3L5 16Z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="m14 7 3 3" stroke="currentColor" stroke-width="1.9"/></svg></button>` : (p.gname ? `<small>${esc(T(p.gname))}</small>` : '')}</div>`).join('') + (all.length > MOST ? `<div class="op-empty">${esc(T('외 ' + (all.length - MOST) + '명'))}</div>` : '') || `<div class="op-empty">${esc(T('연결 중…'))}</div>`;
  }

  async function mount(o) {
    if (mounted) return; mounted = true; S.home = !!(o && o.home); S.bar = (o && o.bar) || null;
    build(); dock(); drawTabs(); badge();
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
    say(name, text) { build(); el.nickMsg.textContent = text; toast(name, text, 'people', { me: true }); },      // something about my name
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
      S.roomUi = window.QChat.mount(el.panes.room.querySelector('[data-host=room]'), Object.assign({ open: true, title: '대화', placeholder: '상대에게 메시지', invite: x => window.Lobby && Lobby.invite ? Lobby.invite(x) : null }, opts));
      return S.roomUi;
    },
    // puts a line into the chat of the room, or into the public one, and shows it there -> whether it went (RecordList.toChat)
    async post(text) {
      mount(); const room = () => S.room && S.room.connected && S.roomUi;
      for (let i = 0; i < 60; i++) {
        const ui = room() || (lobby && lobby.snapshot().connected && S.lobbyUi); if (ui) { this.open(ui === S.roomUi ? 'room' : 'chat'); await new Promise(ok => setTimeout(ok, 180)); return ui.say(text); }
        await new Promise(ok => setTimeout(ok, 150));
      }
      return false;
    },
    incoming(m) { build(); incoming('room', m); },
    call(m) { build(); incoming('chat', m, true); },
    // online.js: whether it is this side's turn (said in the head of the sheet; nothing is added to the chat)
    setTurn(v) { build(); S.turnMine = !!v; drawFace(); },
    open(tab) { build(); if (tab) S.tab = tab; open(true); },
  };
})();
