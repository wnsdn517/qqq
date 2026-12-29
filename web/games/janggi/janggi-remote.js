// 최강 on the 장기 page: Fairy-Stockfish on its author's computer (tools/janggi-host.mjs), asked through ai-remote.js.
//   JanggiRemote.ready() -> true when the host answers      JanggiRemote.ask(setup, moves, legal) -> 'e7e6'
// setup: '<초 차림 0-3><한 차림 0-3><d 빅장 무승부 | b 금지>'; moves and legal: arrays of 'a1a2' (a pass is the king to its own square).
(function () {
  const TOPIC = 'realtime:janggi-fairy-v1';
  const far = AiRemote({ topic: TOPIC, most: 40000, fits: (m, q) => q.g.split(' ').includes(m),
    signed: (event, id, q, m) => ['janggi', event, id, q ? `${q.s}/${q.m}/${q.g}` : '', m || ''].join('|') });      // as in tools/janggi-host.mjs signedText
  window.JanggiRemote = { ready: far.ready, ask: (setup, moves, legal) => far.ask({ s: setup, m: moves.join(' '), g: legal.join(' ') }) };
})();
