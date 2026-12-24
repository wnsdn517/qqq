// The sounds of the Quoridor page, made on the spot (no audio files): a stone hall. Walls are set down like
// heavy blocks, pawns ring like glass and climb the scale as they near their goal, so the race can be heard.
//   QSound.voices(info)   the kinds fx.js plays on this page (Fx.sound.voices); info() -> {near: 0..8 steps left, mine: bool} of the last move
//   QSound.at(x, play)    plays a sound from that side of the hall: -1 left .. 1 right
//   QSound.after(v, wait) those voices, with the sounds of a result wait() seconds later: the last move comes down first
(() => {
  'use strict';
  let hall = null, noise = null, side = 0;
  // everything goes through one long, quiet echo
  function room(a, out) {
    if (hall && hall.context === a) return hall;
    const len = Math.floor(a.sampleRate * 1.5), ir = a.createBuffer(2, len, a.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0, low = 0; i < len;) { const k = i / len, vol = Math.pow(1 - k, 2.6), dull = 0.55 - 0.42 * k; for (const end = Math.min(len, i + 50); i < end; i++) { low += (Math.random() * 2 - 1 - low) * dull; d[i] = low * (i < 400 ? vol * i / 400 : vol); } } }      // in small steps: it dies away slowly
    const conv = a.createConvolver(), wet = a.createGain(); conv.buffer = ir; wet.gain.value = 0.55; hall = a.createGain(); hall.connect(out); hall.connect(conv); conv.connect(wet).connect(out);
    const n = Math.floor(a.sampleRate); noise = a.createBuffer(1, n, a.sampleRate); const nd = noise.getChannelData(0); for (let i = 0; i < n; i++) nd[i] = Math.random() * 2 - 1;
    return hall;
  }
  const shape = (g, t, up, vol, down) => { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + up); g.gain.exponentialRampToValueAtTime(0.0001, t + up + down); };
  function tone(a, bus, t, f, o) {
    const s = a.createOscillator(), g = a.createGain(), up = o.up || 0.004; s.type = o.type || 'sine'; s.frequency.setValueAtTime(f, t); if (o.to) s.frequency.exponentialRampToValueAtTime(o.to, t + up + o.len * 0.7);
    shape(g, t, up, o.vol, o.len); let n = s; if (o.cut) { const l = a.createBiquadFilter(); l.type = 'lowpass'; l.frequency.value = o.cut; s.connect(l); n = l; }
    n.connect(g).connect(bus); s.start(t); s.stop(t + up + o.len + 0.03);
  }
  function rub(a, bus, t, o) {
    const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(), up = o.up || 0.003; s.buffer = noise; s.loop = true; f.type = o.type || 'bandpass'; f.Q.value = o.q || 0.8; f.frequency.setValueAtTime(o.f, t); if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + up + o.len);
    shape(g, t, up, o.vol, o.len); s.connect(f).connect(g).connect(bus); s.start(t, Math.random() * 0.5); s.stop(t + up + o.len + 0.03);
  }
  // a struck glass bar
  const glass = (a, bus, t, f, vol, len) => { tone(a, bus, t, f, { vol, len }); tone(a, bus, t, f * 2.005, { vol: vol * 0.32, len: len * 0.6 }); tone(a, bus, t, f * 3.93, { vol: vol * 0.16, len: len * 0.22 }); };
  // steps left (8 ... 0) -> a pentatonic scale going up
  const SCALE = [1046.5, 932.3, 783.99, 698.46, 622.25, 523.25, 466.16, 392, 349.23];
  // what a sound goes into: the hall, or for one with a place of its own that side of it
  function spot(a, out, dry) { const h = dry ? out : room(a, out); if (Math.abs(side) < .04 || !a.createStereoPanner) return h; const p = a.createStereoPanner(); p.pan.value = side*.6; p.connect(h); return p; }
  // Every sound is worked out beforehand, beside the page, and then only played: building its oscillators and filters at the moment a piece lands made the device stumble.
  // o.dry: without the echo of the hall; o.takes: how many versions of a sound that never falls quite alike; o.key: () -> what it depends on just now (made ready after its first use)
  const done = new Map(), todo = []; let count = 0, making = false;
  function make(a) {
    if (making || !todo.length || !noise || !window.OfflineAudioContext) return; making = true;
    const [name, play, m] = todo.shift(), rate = a.sampleRate, o = new OfflineAudioContext(1, Math.ceil(rate*3.6), rate), next = () => { making = false; (window.requestIdleCallback || setTimeout)(() => make(a)); };
    try { play(o, o.destination, .002, m); } catch { return next(); }
    o.startRendering().then(r => {
      const d = r.getChannelData(0); let n = d.length; while (n > 64 && Math.abs(d[n - 1]) < 2e-4) n -= 32; const b = a.createBuffer(1, n, rate); b.copyToChannel(d.subarray(0, n), 0); done.set(name, b);
    }).catch(() => { }).then(next);
  }
  const on = (play, o = {}) => {
    const me = ++count, takes = o.takes || 1; if (!o.key) for (let i = 0; i < takes; i++) todo.push([me + '/' + i, play]);
    return (a, t, out) => {
      const m = o.key?.(), name = me + '/' + (m ? JSON.stringify(m) : Math.floor(Math.random()*takes)), b = done.get(name), bus = spot(a, out, o.dry);
      if (!b) { if (m && !todo.some(q => q[0] === name)) todo.push([name, play, m]); play(a, bus, t, m); make(a); return; }
      const s = a.createBufferSource(); s.buffer = b; s.connect(bus); s.start(t);
    };
  };
  function voices(info) {
    return {
      move: () => {},                                          // the page says itself what moved (pawn / wall)
      pawn: on((a, b, t, m) => { const f = SCALE[Math.max(0, Math.min(8, m.near))] * (m.mine ? 1 : 0.5); glass(a, b, t, f, m.mine ? 0.34 : 0.4, 0.75); rub(a, b, t, { f: 1300, vol: 0.16, len: 0.035, q: 0.7 }); tone(a, b, t, 150, { to: 90, vol: 0.2, len: 0.09 }); }, { key: info }),
      wall: on((a, b, t) => {
        rub(a, b, t, { f: 5200, to: 1700, up: 0.22, len: 0.2, vol: 0.022, q: 1.4 }); tone(a, b, t + 0.05, 1864.7, { up: 0.16, vol: 0.016, len: 0.5 });   // glass, barely there
        const h = t + 0.385; tone(a, b, h, 82, { to: 49, vol: 0.34, len: 0.5 }); tone(a, b, h, 164, { to: 104, vol: 0.12, len: 0.16, type: 'triangle' });   // a heavy block set down with care
        rub(a, b, h, { type: 'lowpass', f: 620, to: 200, vol: 0.2, len: 0.12 }); rub(a, b, h, { f: 2300, vol: 0.03, len: 0.03, q: 1.2 });
        tone(a, b, h + 0.03, 587.33, { up: 0.02, vol: 0.028, len: 1.1 }); tone(a, b, h + 0.03, 880, { up: 0.03, vol: 0.016, len: 1.3 });                    // the hall answers
      }),
      start: on((a, b, t) => { rub(a, b, t, { f: 140, to: 1100, up: 0.95, len: 0.5, vol: 0.09, q: 0.6 }); tone(a, b, t, 55, { up: 0.9, vol: 0.2, len: 0.8 }); [261.63, 392, 587.33].forEach((f, i) => glass(a, b, t + 1.12 + i * 0.09, f, 0.09, 1.5)); }),
      win: on((a, b, t) => { [130.81, 196, 261.63].forEach(f => tone(a, b, t, f, { type: 'triangle', cut: 900, up: 0.25, vol: 0.09, len: 2.2 })); [523.25, 659.25, 783.99, 987.77, 1174.66, 1567.98].forEach((f, i) => glass(a, b, t + 0.08 + i * 0.11, f, 0.16, 1.5)); }),
      loss: on((a, b, t) => { tone(a, b, t, 220, { to: 110, type: 'triangle', cut: 700, up: 0.05, vol: 0.14, len: 1.3 }); tone(a, b, t + 0.05, 55, { up: 0.1, vol: 0.24, len: 1.6 }); rub(a, b, t, { type: 'lowpass', f: 1400, to: 120, up: 0.04, len: 1.1, vol: 0.09 }); glass(a, b, t + 0.35, 311.13, 0.05, 1.4); }),
      draw: on((a, b, t) => { glass(a, b, t, 392, 0.2, 1); glass(a, b, t + 0.2, 392, 0.16, 1.2); }),
      bad: on((a, b, t) => { for (const d of [0, 0.09]) { tone(a, b, t + d, 118, { to: 82, vol: 0.34, len: 0.08, type: 'triangle' }); rub(a, b, t + d, { type: 'lowpass', f: 520, vol: 0.2, len: 0.05 }); } }, { dry: true }),
      pick: on((a, b, t) => { tone(a, b, t, 660, { vol: 0.11, len: 0.09 }); rub(a, b, t, { f: 2600, vol: 0.02, len: 0.02 }); }),
      back: on((a, b, t) => { rub(a, b, t, { f: 900, to: 260, up: 0.02, len: 0.16, vol: 0.24 }); tone(a, b, t, 180, { to: 110, vol: 0.24, len: 0.12 }); }),
      // a ladder: one thing after another, each a step higher (stones turned, wins in a row)
      ...Object.fromEntries([523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66].map((f, i) => ['turn' + i, on((a, b, t) => { glass(a, b, t, f, .075, .32); rub(a, b, t + .12, { f: 2200, vol: .07, len: .02, q: 1 }); })])),
      // the floor under a move that takes much, and under one that takes very much; two heartbeats: the game tips over
      deep0: on((a, b, t) => { tone(a, b, t, 84, { to: 44, vol: .26, len: .34 }); }),
      deep1: on((a, b, t) => { tone(a, b, t, 74, { to: 36, vol: .46, len: .6 }); rub(a, b, t, { type: 'lowpass', f: 420, to: 90, vol: .16, len: .3 }); }),
      beat: on((a, b, t) => { for (const [d, v] of [[0, .34], [.21, .22]]) tone(a, b, t + d, 64, { to: 42, up: .012, vol: v, len: .2 }); }),
    };
  }
  const after = (v, wait) => { const late = k => (a, t, out) => v[k](a, t + wait(), out); return { ...v, late: wait, win: late('win'), loss: late('loss'), draw: late('draw') }; };
  window.QSound = { voices, after, at(x, play) { side = x; try { play(); } finally { side = 0; } }, kit: { on, tone, rub, glass } };   // kit: for the other pages with this hall (stage.js)
  if (window.Fx) Fx.sound.warm = (a, out) => { room(a, out); make(a); };      // the echo and the sounds are worked out before the first one is needed
})();
