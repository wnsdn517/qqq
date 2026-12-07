import { createRequire } from 'node:module';
const R = createRequire(import.meta.url);
const mk = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
globalThis.localStorage = mk(); globalThis.sessionStorage = mk();
const Chat = R('../web/chat.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const now = Date.now();
// lobby: survives a "reload" (new model), keeps own-line flag, drops expired lines
let a = Chat.createModel({ persist: { key: 'k', store: 'local', ttl: 3600e3 } });
const d = a.draft({ text: '안녕', name: '나', from: 's1', id: 'm1', now }); a.commit(d.msg);
a.receive({ id: 'm2', n: '남', x: 'hello', t: now, s: 's2' }, now);
let b = Chat.createModel({ persist: { key: 'k', store: 'local', ttl: 3600e3 } });
ok(b.list().length === 2 && b.list()[0].mine === true && b.list()[1].x === 'hello', 'lines survive a reload');
localStorage.setItem('k', JSON.stringify({ tag: '', list: [{ id: 'old', n: 'x', x: 'old', t: now - 7200e3, s: '' }] }));
ok(Chat.createModel({ persist: { key: 'k', store: 'local', ttl: 3600e3 } }).list().length === 0, 'expired lines are dropped');
// history from the broker: ordered, deduped, not rate limited
const h = Chat.createModel({ persist: { key: 'h', store: 'local', ttl: 3600e3 } });
h.receive({ id: 'live', n: 'a', x: 'live', t: now, s: 'z' }, now);
ok(h.restore({ id: 'h1', n: 'b', x: 'earlier', t: now - 5000, s: 'y' }, now) && h.restore({ id: 'h2', n: 'b', x: 'earliest', t: now - 9000, s: 'y' }, now), 'history accepted');
ok(!h.restore({ id: 'h1', n: 'b', x: 'earlier', t: now - 5000, s: 'y' }, now), 'duplicate history ignored');
ok(h.list().map(m => m.id).join() === 'h2,h1,live', 'history is placed in time order: ' + h.list().map(m => m.id).join());
ok(!h.restore({ id: 'x', n: 'b', x: 'ancient', t: now - 99999e3, s: '' }, now), 'too old history ignored');
// room chat: bound to a room code
const r = Chat.createModel({ persist: { key: 'room', store: 'session', ttl: 3 * 3600e3 } });
r.bind('reversi:ABCD'); r.commit(r.draft({ text: 'gg', name: 'n', from: '', id: 'r1', now }).msg);
const r2 = Chat.createModel({ persist: { key: 'room', store: 'session', ttl: 3 * 3600e3 } });
ok(r2.list().length === 0, 'unbound room chat starts empty'); r2.bind('reversi:ABCD'); ok(r2.list().length === 1, 'same room: lines come back');
r2.bind('reversi:ZZZZ'); ok(r2.list().length === 0, 'other room: empty');
// hostile stored data
localStorage.setItem('bad', '{not json'); ok(Chat.createModel({ persist: { key: 'bad', store: 'local', ttl: 1e9 } }).list().length === 0, 'corrupt storage ignored');
localStorage.setItem('xss', JSON.stringify({ tag: '', list: [{ id: 'z', n: '<b>n</b>', x: '<img src=x onerror=1>hi', t: now, s: '' }] }));
const xs = Chat.createModel({ persist: { key: 'xss', store: 'local', ttl: 1e9 } }).list()[0];
ok(xs && !/[<>]/.test(xs.x + xs.n), 'stored text is sanitised again on load');
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
