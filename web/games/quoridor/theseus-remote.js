// Theseus on the public site.  The engine and its network stay on the author's computer (tools/theseus-host.mjs), asked through ai-remote.js.
//   TheseusRemote.ready() -> true when the host answers      TheseusRemote.ask(moves, level) -> 'e4' / 'c3h'
(function () {
  const TOPIC = 'realtime:theseus-v1';
  const far = AiRemote({ topic: TOPIC, most: 60000, fits: m => /^[a-i][1-9][hv]?$/.test(m), signed: (event, id, q, m) => [event, id, q ? q.m : '', m || ''].join('|') });
  window.TheseusRemote = { ready: far.ready, ask: (moves, level) => far.ask({ m: moves.join(' '), l: level }) };
})();
