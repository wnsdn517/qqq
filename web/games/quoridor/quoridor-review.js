// The record of a Quoridor game as compact text, for the copy button: QuoridorReview.text(game). How a game went is told by review.js.
//   game = { names: [1P, 2P], winner: 0 | 1 | null, first, count, url, done: 0..1 (how much is judged), code: ['e2', 'e3h'], curve: [1P win chance or null per position],
//            time: [total thinking time of the first mover, of the second] as text, or undefined }
(function () {
  const T = s => (window.I18n && I18n.t ? I18n.t(s) : s);
  // result, story, then five turns a line (walls as e3h 가로 / e3v 세로) and the link that opens the game again
  function text(g) {
    const turns = [], rows = []; for (let i = 0; i < g.code.length; i += 2) turns.push(`${i / 2 + 1}. ${g.code[i]}${g.code[i + 1] ? ' ' + g.code[i + 1] : ''}`);
    for (let i = 0; i < turns.length; i += 5) rows.push(turns.slice(i, i + 5).join('  '));
    return [[T('쿼리도'), `${g.names[g.first]} vs ${g.names[1 - g.first]}`, ...(g.winner === null ? [] : [T(`${g.names[g.winner]} 승리`)]), T(`${g.count}수`)].join(' · '), ...(g.time ? [T('생각 시간') + ' · ' + [0, 1].map(k => `${g.names[k ? 1 - g.first : g.first]} ${T(g.time[k])}`).join(' · ')] : []), ...(g.done === 1 ? [Review.story(g)] : []), '', ...rows, '', g.url].join('\n');
  }
  window.QuoridorReview = { text };
})();
