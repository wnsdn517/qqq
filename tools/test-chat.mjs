// Node tests for the chat message model (web/chat.js):  node tools/test-chat.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const Chat = require(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'chat.js'));
const NOW = 1_700_000_000_000;

// cap: only the last 50 lines are kept
{
  const m = Chat.createModel();
  for (let i = 0; i < 60; i++) {
    assert.ok(m.receive({ id: 'a' + i, n: 'x', x: 'line ' + i, t: NOW + i * 2000, s: 'p' + i }, NOW + i * 2000));
  }
  const list = m.list();
  assert.equal(list.length, 50);
  assert.equal(list[0].x, 'line 10');
  assert.equal(list[49].x, 'line 59');
  // a dropped id can come back as a fresh message
  assert.ok(m.receive({ id: 'a0', n: 'x', x: 'again', t: NOW + 200000, s: 'z' }, NOW + 200000));
}

// sanitising: plain text only, no markup, no control characters, bounded length
{
  assert.equal(Chat.sanitizeText('<img src=x onerror=alert(1)>hi'), 'hi');
  assert.equal(Chat.sanitizeText('<b>bold</b> <script>x</script>'), 'bold x');
  assert.ok(!/[<>]/.test(Chat.sanitizeText('a < b > c')));
  assert.equal(Chat.sanitizeText('a\u0000b\u001bc‮d'), 'a b c d');
  assert.equal(Chat.sanitizeText('  one \n\t two   '), 'one two');
  assert.equal(Chat.sanitizeText('   \n '), '');
  assert.equal(Chat.sanitizeText('가'.repeat(300)).length, Chat.MAX_TEXT);
  assert.equal(Chat.sanitizeName('  '), '익명');
  assert.equal(Chat.sanitizeName('<i>abcdefghijklmnop</i>').length, Chat.MAX_NAME);
  assert.equal(Chat.sanitizeName(undefined), '익명');
  // markup-only input is not a message at all
  const m = Chat.createModel();
  assert.equal(m.draft({ text: '<b></b>  ', name: 'a', from: 's', id: 'q1', now: NOW }).reason, 'empty');
  assert.equal(m.draft({ text: '<b>ok</b>', name: 'a', from: 's', id: 'q1', now: NOW }).msg.x, 'ok');
}

// sender rate limit: one line per second, nothing stored until commit
{
  const m = Chat.createModel();
  const d1 = m.draft({ text: 'hi', name: 'me', from: 's', id: 'd1', now: NOW });
  assert.equal(d1.ok, true);
  assert.equal(m.version, 0);
  m.commit(d1.msg);
  assert.equal(m.version, 1);
  const d2 = m.draft({ text: 'again', name: 'me', from: 's', id: 'd2', now: NOW + 400 });
  assert.equal(d2.ok, false);
  assert.equal(d2.reason, 'rate');
  assert.equal(d2.wait, 600);
  assert.equal(m.draft({ text: 'again', name: 'me', from: 's', id: 'd2', now: NOW + 1000 }).ok, true);
  assert.equal(m.draft({ text: '   ', name: 'me', from: 's', id: 'd3', now: NOW + 5000 }).reason, 'empty');
  // a line that was never sent does not use up the slot
  const m2 = Chat.createModel();
  assert.equal(m2.draft({ text: 'x', name: 'me', from: 's', id: 'e1', now: NOW }).ok, true);
  assert.equal(m2.draft({ text: 'y', name: 'me', from: 's', id: 'e2', now: NOW + 10 }).ok, true);
}

// receiving: malformed input, duplicates, per-sender rate, own echo
{
  const m = Chat.createModel();
  assert.equal(m.receive('not json', NOW), null);
  assert.equal(m.receive('[1,2]', NOW), null);
  assert.equal(m.receive({ id: 'bad id!', x: 'hi' }, NOW), null);
  assert.equal(m.receive({ id: 'k1', x: { html: 1 } }, NOW), null);
  assert.equal(m.receive({ id: 'k2', x: '<b></b>' }, NOW), null);
  const ok = m.receive(JSON.stringify({ id: 'r1', n: '<u>나</u>', x: 'hello', t: NOW, s: 'peer' }), NOW);
  assert.equal(ok.n, '나');
  assert.equal(ok.x, 'hello');
  assert.equal(ok.mine, false);
  assert.equal(m.receive({ id: 'r1', x: 'dup', t: NOW + 5000, s: 'other' }, NOW + 5000), null);
  // same sender within one second: dropped; another sender: kept
  assert.equal(m.receive({ id: 'r2', x: 'too fast', t: NOW + 300, s: 'peer' }, NOW + 300), null);
  assert.ok(m.receive({ id: 'r3', x: 'other one', t: NOW + 300, s: 'third' }, NOW + 300));
  assert.ok(m.receive({ id: 'r4', x: 'later', t: NOW + 1500, s: 'peer' }, NOW + 1500));
  // a sent line echoed back by the network is not shown twice
  const d = m.draft({ text: 'mine', name: 'me', from: 'me-sid', id: 'echo1', now: NOW + 9000 });
  m.commit(d.msg);
  assert.equal(m.receive(JSON.stringify(d.msg), NOW + 9000), null);
  assert.equal(m.list().filter(x => x.x === 'mine').length, 1);
  assert.equal(m.list().find(x => x.x === 'mine').mine, true);
  // timestamps far in the future fall back to arrival time
  const f = m.receive({ id: 'r5', x: 'future', t: NOW + 10 * 86400000, s: 'fut' }, NOW);
  assert.equal(f.t, NOW);
  // clear empties the list
  m.clear();
  assert.equal(m.list().length, 0);
}

console.log('test-chat: all passed');
