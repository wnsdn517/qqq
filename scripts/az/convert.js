// Converts the older JSONL self-play records (scripts/selfplay_js.js) to the
// binary format of selfplay.js, so generation 0 can be trained on them.
// Usage: node convert.js <in.jsonl> <out.bin> [every=1]
const fs = require('fs');
const readline = require('readline');
const C = require('./common.js');
const REC = C.INPUT + C.ACTIONS * 2 + 4;

(async () => {
  const [inp, out, every = '1'] = process.argv.slice(2);
  const R = C.loadEngine(), fd = fs.openSync(out, 'w');
  const rl = readline.createInterface({input: fs.createReadStream(inp), crlfDelay: Infinity});
  let i = 0, n = 0;
  for await (const line of rl){
    if(!line || (i++ % +every)) continue;
    const j = JSON.parse(line), st = j.state;
    const s = {pawns: st.pawns.map(p => ({r: p.r, c: p.c})), wallsLeft: st.walls_left.slice(),
      hWall: st.h_wall.map(r => r.map(Boolean)), vWall: st.v_wall.map(r => r.map(Boolean)), turn: st.turn};
    const buf = Buffer.alloc(REC);
    buf.set(C.encodeU8(R, s), 0);
    // Old policies are in real coordinates; re-index canonically.
    j.policy.forEach((p, a) => {
      if(!p) return;
      let mv;
      if(a < 81) mv = {type: 'step', pos: {r: (a / 9) | 0, c: a % 9}};
      else { const k = a - 81, o = k >= 64 ? 'V' : 'H', w = k % 64; mv = {type: 'wall', r: (w / 8) | 0, c: w % 8, o}; }
      buf.writeUInt16LE(Math.round(p * 65535), C.INPUT + C.actionOf(mv, s.turn) * 2);
    });
    buf.writeFloatLE(j.value, C.INPUT + C.ACTIONS * 2);
    fs.writeSync(fd, buf); n++;
    if(n % 20000 === 0) console.log(n);
  }
  fs.closeSync(fd);
  console.log('wrote', n, 'records to', out);
})();
