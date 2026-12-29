// Reversi house rules as pure functions. Classic browser script, no DOM.
(function () {
  'use strict';
  // The 8 directions as [row step, column step]
  var DIRS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];

  // Read only own properties, so inherited or odd keys are ignored
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined; }

  // True for an integer from lo to hi
  function inRange(v, lo, hi) { return typeof v === 'number' && Math.floor(v) === v && v >= lo && v <= hi; }

  // Check the options; return a clean copy, or null for nonsense
  function clean(o) {
    if (o === undefined) o = {};
    if (o === null || typeof o !== 'object' || Array.isArray(o)) return null;
    var size = own(o, 'size'), cut = own(o, 'cut'), least = own(o, 'least');
    var hand = own(o, 'hand'), open = own(o, 'open');
    if (size === undefined) size = 8;
    if (cut === undefined) cut = false;
    if (least === undefined) least = false;
    if (hand === undefined) hand = 0;
    if (open === undefined) open = [];
    if (size !== 6 && size !== 8 && size !== 10) return null;
    if (typeof cut !== 'boolean' || typeof least !== 'boolean') return null;
    if (!inRange(hand, 0, 4) || !Array.isArray(open)) return null;
    for (var i = 0; i < open.length; i++) if (!inRange(open[i], 0, 63)) return null;
    // cut means a 10x10 board with no handicap
    if (cut) { size = 10; hand = 0; }
    // opening moves only work on the plain 8x8 start
    open = size === 8 && !cut && hand === 0 ? open.slice() : [];
    return { size: size, cut: cut, least: least, hand: hand, open: open };
  }

  // A cut 10x10 corner: the 3 squares next to each corner are missing
  function gone(n, r, c) {
    if (n !== 10) return false;
    var a = r < 5 ? r : 9 - r, b = c < 5 ? c : 9 - c;
    return a + b < 2;
  }

  // Seat 0 is black (+1), seat 1 is white (-1)
  function color(seat) { return seat === 0 ? 1 : -1; }

  // Squares that seat turns when it plays code (empty list if illegal)
  function flips(b, n, seat, code) {
    var me = color(seat), out = [];
    if (!(code >= 0 && code < n * n) || b[code] !== 0) return out;
    var r0 = Math.floor(code / n), c0 = code % n;
    for (var d = 0; d < 8; d++) {
      var dr = DIRS[d][0], dc = DIRS[d][1], r = r0 + dr, c = c0 + dc, run = [];
      // a run of enemy discs, stopped by a missing square or an empty one
      while (r >= 0 && r < n && c >= 0 && c < n && b[r * n + c] === -me) {
        run.push(r * n + c);
        r += dr; c += dc;
      }
      if (run.length && r >= 0 && r < n && c >= 0 && c < n && b[r * n + c] === me) out = out.concat(run);
    }
    return out;
  }

  function hasMove(b, n, seat) {
    for (var i = 0; i < n * n; i++) if (flips(b, n, seat, i).length) return true;
    return false;
  }

  function countB(b, seat) {
    var k = color(seat), c = 0;
    for (var i = 0; i < b.length; i++) if (b[i] === k) c++;
    return c;
  }

  function hasEmpty(b) {
    for (var i = 0; i < b.length; i++) if (b[i] === 0) return true;
    return false;
  }

  // Finish the game: count discs (least reverses the winner)
  function end(t, why) {
    var a = countB(t.b, 0), c = countB(t.b, 1);
    t.over = a === c ? 2 : ((a > c) !== t.least ? 0 : 1);
    t.reason = why;
    return t;
  }

  // New start state, with handicap corners and the open moves played
  function start(o) {
    var opt = clean(o);
    if (!opt) return null;
    var n = opt.size, m = n / 2, b = new Int8Array(n * n), i, j;
    for (i = 0; i < n; i++) for (j = 0; j < n; j++) b[i * n + j] = gone(n, i, j) ? 2 : 0;
    b[(m - 1) * n + m - 1] = -1; b[(m - 1) * n + m] = 1;
    b[m * n + m - 1] = 1; b[m * n + m] = -1;
    // handicap order: top-left, bottom-right, top-right, bottom-left
    var corners = [0, n * n - 1, n - 1, (n - 1) * n];
    for (i = 0; i < opt.hand; i++) b[corners[i]] = -1;
    var s = { n: n, b: b, turn: 0, over: null, least: opt.least, opt: opt, gave: -1, last: null, flipped: [], reason: '' };
    for (i = 0; i < opt.open.length; i++) {
      s = next(s, opt.open[i]);
      if (!s) return null;
    }
    return s;
  }

  // Sorted legal codes for the side to move
  function moves(s) {
    var out = [];
    if (!s || s.over !== null) return out;
    for (var i = 0; i < s.n * s.n; i++) if (flips(s.b, s.n, s.turn, i).length) out.push(i);
    return out;
  }

  // Play a move; returns a new state, or null if illegal
  function next(s, code) {
    if (!s || s.over !== null || !Number.isInteger(code)) return null;
    var n = s.n, fl = flips(s.b, n, s.turn, code);
    if (!fl.length) return null;
    var b = new Int8Array(s.b), me = color(s.turn), opp = 1 - s.turn, i;
    b[code] = me;
    for (i = 0; i < fl.length; i++) b[fl[i]] = me;
    var t = { n: n, b: b, turn: opp, over: null, least: s.least, opt: s.opt, gave: -1, last: code,
      flipped: fl.sort(function (x, y) { return x - y; }), reason: '' };
    // the other side has no discs left
    if (countB(b, opp) === 0) return end(t, 'wipe');
    if (hasMove(b, n, opp)) return t;
    // no pass move: the same side goes again
    t.gave = opp;
    t.turn = s.turn;
    if (hasMove(b, n, s.turn)) return t;
    return end(t, hasEmpty(b) ? 'none' : 'full');
  }

  // Disc count for seat 0 or 1
  function count(s, seat) { return s && (seat === 0 || seat === 1) ? countB(s.b, seat) : 0; }

  // Column letter and row number, e.g. 0 -> 'a1'
  function name(s, code) { return String.fromCharCode(97 + code % s.n) + (Math.floor(code / s.n) + 1); }

  // Random opening on 8x8: every ply legal, both sides keep discs and moves
  function randomOpening(rand, plies) {
    if (plies === undefined) plies = 8;
    if (!inRange(plies, 0, 60)) throw new TypeError('plies must be 0..60');
    for (var tries = 0; tries < 10000; tries++) {
      var s = start({}), out = [], ok = true;
      for (var i = 0; i < plies && ok; i++) {
        var ms = moves(s);
        s = ms.length ? next(s, ms[Math.min(ms.length - 1, Math.floor(rand() * ms.length))]) : null;
        ok = !!s && s.over === null && s.gave === -1 && count(s, 0) > 0 && count(s, 1) > 0 &&
          hasMove(s.b, s.n, 0) && hasMove(s.b, s.n, 1);
        if (ok) out.push(s.last);
      }
      if (ok) return out;
    }
    throw new Error('randomOpening: no opening found');
  }

  // Openings of eight moves after which the site's own engine sees neither side ahead by more than a disc (XOT): a character for a square, from '0'
  var BOOK = "\\MCJAZ[:JR[DM\\YBCRZBJQ:AU[Z]\\ceMU]\\[bDMECB\\MD]R[JBU[RZclJB\\RIU^@JR\\DCBA@U]\\[dEVMUMC[\\]FBJD=Z]IR<JD]\\E^UNCBJD=<UQJB:[ZI\\eCR[DMVFBJBU[ZMEVUMENB\\V^\\ME]C[dm\\[R]dMEYCR\\;Q[JIU[BEc^MZ\\ME=F]^d\\[RIJ]YCUMENF\\V^CR\\EUVND\\[R]UYQDCB\\;:[34CBU[RMD:\\MBZNU[GCDMB:[ZFCR[DQBM]UMC]FR\\EJBCD]Z\\IJD=<]ZRI\\MB[]ZcJU]JB\\RIDJDEB\\FC]CBA;:MU]CR\\UNe]MU]CVWMF:JBCRA:]HJR\\DCUYdUME]JFNBCBA[\\]dk\\[J]eMUCUMD;CB=^JDUZ\\ICMUMD]^_e<CDEBJ<3:CBU[c]MNU[JEc^VICD]BM[RU\\MD]CRYBU[JC:IBE\\]^[ZME=CR];JBZ[\\[beRcBCJRYD\\deICBJD<:]4JR]B[MC\\\\[BEbUDeJRYCDU]<JR]A[DIQJR\\UZD=cU]CV\\BA:CD]Z[JB:JDMR[AC<JR[DQc\\UU]\\[ZMVN\\[ZMC:FJ\\MFNBJE]JRZBU]\\MCD=<ERZBJDU^MC]VJD]IEMFVUME[JAbcJBCRZDA[\\[RIcdB]JB\\RI@ZbCDMBJ[<;\\MCJAZ[dCB\\]J[dmJDU^=ZVW\\ME=B[cdJB\\[RZYMCDU\\edMJUMD]\\RYQCR\\;QME]\\MD=CJAdCBU;JRQ]CD]Z<;afU[b]McRNU[RMEYbN\\]JdUDMNUMC]VOWJ\\MD=N[BVCR\\e[U^Z\\ME]CDUBU[bMDVJBJRZDEQHbJD]RCB<=CR]DQ[dPCBU[A;bcJDU\\cZCd\\MD[RCdYU[RIQ]cD\\]UMV[cdJB:[]CDMJR[d\\U]VJRZDMVU[JR]EQ\\MZU]JDeVEdCDEBR<5FCDMB:;3RUMCJD]AR\\[J]dmbB\\[BEJCD;U[bV^iNDUMD]C<V:CBJD<4ERCRZBQME=CD]RUBQ^\\]CR[dcD\\]C[eBZDJBU[\\RZ]JBUIHP:M\\[B]ZDeYCD]ZU;:\\\\[bEBeMUU[ZMED;Y\\[JCbAIcJD=Z]CMA\\]U[cECZU]JB\\RID\\[beRMEZ\\[ZcleJjUMC[ERQ;CB\\D;]ARCD=ZM<5VJB\\M:IFN\\[Z]JDMdUME]JB:=JDER<4\\B\\[ZMBJD]U[ZYclJ\\\\ME]UNWZJDEB<MN4JBCR]DIUU]JDER\\M\\[bMR]UZ\\]J[dCbA\\[JMUC<E\\]JRYA[DCB\\[JMZb\\MFZRYBd\\[JMUCEeJR[BIZ\\eJR\\DQdUICR[DIBEYJR]U[DVdJBURID;HJRYQ]AZU\\]^RJdeDJR\\U^EMd\\[Z]McbQ\\]C[d;Jm\\ME[JdNBJDMB;42ICRZDEbQ;CR]EQZMPCR\\eZbYJJB\\RCDI@UMEND<CB\\]^DE[<_\\MFd[RJCCR]E[JBUJD=Z[bcICDMF]J<5U[BCR]DVJDUI<[ZYJBCR[\\]UCR[DIBM]UMD[JE\\CJRYA]MBCCDU\\cZJVCBARZb\\;\\]JD<[c4CD=:B<]ACRYE[QMdJRZBCQXP\\MD]RJV[U[ZMEYb]\\[ZMDcF=U[BEbVMc\\[RYB]bUJBCR[\\YQCBJRQ;ZUCRZB\\]Q;CR[bYQIE\\MBJCd][\\[bMDeJCCBJRZ\\:;\\]J[dBZM\\[JMUCFVU]CDMB;<CBU[Z]cbCBJDU\\:NU[bEBJDVJR\\U[DIZU]e[ZVJY\\[bMBiN]\\ME]CDU=U[JMcRQbJRYAZBCQJR\\DCBIPU]\\[eNZM\\]U[eNRJUMC]FR[dCR\\eQJB;CR]EUVO:\\[Zcl]UkJBCRID;A\\[J]bDUNJDURC\\QY\\]J[edUnU]eMCm\\[JB:DCRE<UMD]N=;[CDMVU[EFCBJRZ<:D\\]U[dMNV\\MCZF:DUJB:D]Z\\I\\]U[BDMEUME[bcJACR[b\\U]M\\]U[cM^dCBJDMQ;\\JR]UZQ[DJR\\DCUEA\\MD[JIAZCDUB=[JQJDMV=RZBU]\\ME[JBCD=ZUBJVUME]\\NG^CBU[A;J@CD]:M\\=FU[RIJCQMJB\\ME]CdCR\\E[ZDd\\]^RJdUNCD=JA[RQU]\\[bDe^CD]ZM\\=:\\[ZMD]CJ";
  function balanced(rand) { var i = Math.floor(rand() * (BOOK.length / 8)) * 8; return BOOK.slice(i, i + 8).split('').map(function (c) { return c.charCodeAt(0) - 48; }); }

  var api = { balanced: balanced, BOOK: BOOK, clean: clean, start: start, moves: moves, next: next, count: count, name: name, randomOpening: randomOpening };
  (typeof self !== 'undefined' ? self : globalThis).ReversiHouse = api;
})();
