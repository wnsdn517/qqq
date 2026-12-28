// A QR code for a short address (84 bytes at most): version 5, error correction M, mask 0. QR.svg(text) -> the picture as an <svg> string.
window.QR = (() => {
  'use strict';
  const N = 37, DATA = 43, EC = 24, EXP = [], LOG = [];
  for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
  const mul = (a, b) => a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0;
  let gen = [1]; for (let i = 0; i < EC; i++) { const g = Array(gen.length + 1).fill(0); gen.forEach((c, k) => { g[k] ^= c; g[k + 1] ^= mul(c, EXP[i]); }); gen = g; }
  const check = d => { const r = [...d, ...Array(EC).fill(0)]; for (let i = 0; i < d.length; i++) { const f = r[i]; if (f) gen.forEach((g, k) => { r[i + k] ^= mul(g, f); }); } return r.slice(d.length); };
  function cells(text) {
    const b = [...new TextEncoder().encode(text)]; if (b.length > DATA*2 - 2) return null;
    const bits = []; const put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push(v >> i & 1); };
    put(4, 4); put(b.length, 8); for (const x of b) put(x, 8); put(0, Math.min(4, DATA*16 - bits.length)); while (bits.length % 8) bits.push(0);
    const d = []; for (let i = 0; i < bits.length; i += 8) d.push(parseInt(bits.slice(i, i + 8).join(''), 2)); for (let p = 0; d.length < DATA*2; p ^= 1) d.push(p ? 0x11 : 0xec);
    const one = [d.slice(0, DATA), d.slice(DATA)], ec = one.map(check), all = []; for (let i = 0; i < DATA; i++) all.push(one[0][i], one[1][i]); for (let i = 0; i < EC; i++) all.push(ec[0][i], ec[1][i]);
    const m = Array.from({ length: N }, () => Array(N).fill(null)), set = (r, c, v) => { if (r >= 0 && c >= 0 && r < N && c < N) m[r][c] = v ? 1 : 0; };
    for (const [y, x] of [[0, 0], [0, N - 7], [N - 7, 0]]) for (let r = -1; r < 8; r++) for (let c = -1; c < 8; c++) { const q = Math.max(Math.abs(r - 3), Math.abs(c - 3)); set(y + r, x + c, q !== 2 && q < 4); }
    for (let i = 8; i < N - 8; i++) { m[6][i] = 1 - i % 2; m[i][6] = 1 - i % 2; }
    for (let r = -2; r < 3; r++) for (let c = -2; c < 3; c++) set(30 + r, 30 + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
    // how it is to be read: level M, mask 0
    const f = '101010000010010', a = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
    a.forEach(([r, c], i) => set(r, c, f[i] === '1')); for (let i = 0; i < 7; i++) set(N - 1 - i, 8, f[i] === '1'); for (let i = 7; i < 15; i++) set(8, N - 15 + i, f[i] === '1'); set(N - 8, 8, 1);
    let k = 0, up = true;
    for (let c = N - 1; c > 0; c -= 2) { if (c === 6) c--; for (let i = 0; i < N; i++) { const r = up ? N - 1 - i : i; for (const x of [c, c - 1]) if (m[r][x] === null) { const v = k < all.length*8 ? all[k >> 3] >> 7 - (k & 7) & 1 : 0; k++; m[r][x] = v ^ ((r + x) % 2 ? 0 : 1); } } up = !up; }
    return m;
  }
  return { cells, svg(text) { const m = cells(text); if (!m) return ''; let d = ''; m.forEach((row, y) => row.forEach((v, x) => { if (v) d += `M${x + 3} ${y + 3}h1v1h-1z`; })); return `<svg viewBox="0 0 ${N + 6} ${N + 6}" shape-rendering="crispEdges" aria-hidden="true"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#0b0d12"/></svg>`; } };
})();
