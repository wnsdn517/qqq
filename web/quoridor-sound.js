// The sounds of the Quoridor page, made on the spot (no audio files): a stone hall. Walls grind up out of the floor and
// land with weight, pawns ring like glass and climb the scale as they near their goal, so the race can be heard.
//   QSound.voices(info)   the kinds fx.js plays on this page (Fx.sound.voices); info() -> {near: 0..8 steps left, mine: bool} of the last move
(() => {
  'use strict';
  let hall = null, noise = null;
  // everything goes through one long, quiet echo
  function room(a, out) {
    if (hall && hall.context === a) return hall;
    const len = Math.floor(a.sampleRate * 1.5), ir = a.createBuffer(2, len, a.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let low = 0; for (let i = 0; i < len; i++) { const k = i / len; low += (Math.random() * 2 - 1 - low) * (0.55 - 0.42 * k); d[i] = low * Math.pow(1 - k, 2.6) * (i < 400 ? i / 400 : 1); } }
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
  function voices(info) {
    const on = play => (a, t, out) => play(a, room(a, out), t);
    return {
      move: () => {},                                          // the page says itself what moved (pawn / wall)
      pawn: on((a, b, t) => { const m = info(), f = SCALE[Math.max(0, Math.min(8, m.near))] * (m.mine ? 1 : 0.5); glass(a, b, t, f, m.mine ? 0.34 : 0.4, 0.75); rub(a, b, t, { f: 1300, vol: 0.16, len: 0.035, q: 0.7 }); tone(a, b, t, 150, { to: 90, vol: 0.2, len: 0.09 }); }),
      wall: on((a, b, t) => {
        rub(a, b, t, { f: 230, to: 620, up: 0.05, len: 0.2, vol: 0.2, q: 1.1 });                        // stone sliding up
        const h = t + 0.16; tone(a, b, h, 96, { to: 46, vol: 0.4, len: 0.36 }); tone(a, b, h, 212, { to: 118, vol: 0.16, len: 0.13, type: 'triangle' });
        rub(a, b, h, { type: 'lowpass', f: 900, to: 240, vol: 0.26, len: 0.13 }); rub(a, b, h, { type: 'highpass', f: 3200, vol: 0.05, len: 0.03 });
        for (let i = 0; i < 4; i++) rub(a, b, h + 0.07 + i * 0.045 + Math.random() * 0.04, { f: 1800 + Math.random() * 2200, vol: 0.022 - i * 0.004, len: 0.02, q: 3 });   // grit falling
      }),
      start: on((a, b, t) => { rub(a, b, t, { f: 140, to: 1100, up: 0.95, len: 0.5, vol: 0.09, q: 0.6 }); tone(a, b, t, 55, { up: 0.9, vol: 0.2, len: 0.8 }); [261.63, 392, 587.33].forEach((f, i) => glass(a, b, t + 1.12 + i * 0.09, f, 0.09, 1.5)); }),
      win: on((a, b, t) => { [130.81, 196, 261.63].forEach(f => tone(a, b, t, f, { type: 'triangle', cut: 900, up: 0.25, vol: 0.09, len: 2.2 })); [523.25, 659.25, 783.99, 987.77, 1174.66, 1567.98].forEach((f, i) => glass(a, b, t + 0.08 + i * 0.11, f, 0.16, 1.5)); }),
      loss: on((a, b, t) => { tone(a, b, t, 220, { to: 110, type: 'triangle', cut: 700, up: 0.05, vol: 0.14, len: 1.3 }); tone(a, b, t + 0.05, 55, { up: 0.1, vol: 0.24, len: 1.6 }); rub(a, b, t, { type: 'lowpass', f: 1400, to: 120, up: 0.04, len: 1.1, vol: 0.09 }); glass(a, b, t + 0.35, 311.13, 0.05, 1.4); }),
      draw: on((a, b, t) => { glass(a, b, t, 392, 0.2, 1); glass(a, b, t + 0.2, 392, 0.16, 1.2); }),
      bad: on((a, b, t) => { for (const d of [0, 0.09]) { tone(a, b, t + d, 118, { to: 82, vol: 0.34, len: 0.08, type: 'triangle' }); rub(a, b, t + d, { type: 'lowpass', f: 520, vol: 0.2, len: 0.05 }); } }),
      pick: on((a, b, t) => { tone(a, b, t, 660, { vol: 0.11, len: 0.09 }); rub(a, b, t, { f: 2600, vol: 0.02, len: 0.02 }); }),
      hint: on((a, b, t) => { glass(a, b, t, 880, 0.12, 0.9); glass(a, b, t + 0.1, 1318.5, 0.12, 1.1); }),
      back: on((a, b, t) => { rub(a, b, t, { f: 900, to: 260, up: 0.02, len: 0.16, vol: 0.24 }); tone(a, b, t, 180, { to: 110, vol: 0.24, len: 0.12 }); }),
    };
  }
  window.QSound = { voices };
})();
