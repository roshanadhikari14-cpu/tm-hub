const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const express = require('express');
const Net = require('../lib/net');

const listen = (app) => new Promise((r) => { const s = http.createServer(app).listen(0, '127.0.0.1', () => r(s)); });
const at = (s, p) => `http://127.0.0.1:${s.address().port}${p}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('a service that never answers is given up on, with a plain message', async () => {
  const s = await listen(() => {});
  await assert.rejects(Net.fetchIn(80, 'Lighthouse', at(s, '/')), /Lighthouse did not answer/);
  s.closeAllConnections();
  s.close();
});

test('an error inside an async route gets an answer and the server stays up', async () => {
  Net.catchAsync(require('express/lib/router/layer'));
  const app = express();
  app.use(express.json({ limit: '1kb' }));
  app.get('/bad', async () => { await wait(1); throw new Error('secret detail'); });
  app.get('/ok', async (req, res) => res.json({ ok: true }));
  app.post('/body', (req, res) => res.json({ ok: true }));
  app.use(Net.onError);
  const s = await listen(app);
  const bad = await fetch(at(s, '/bad'));
  assert.equal(bad.status, 500);
  assert.doesNotMatch(await bad.text(), /secret/);
  assert.equal((await fetch(at(s, '/ok'))).status, 200);
  const post = (body) => fetch(at(s, '/body'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  assert.equal((await post('{bad')).status, 400);
  assert.equal((await post(JSON.stringify({ a: 'x'.repeat(3000) }))).status, 413);
  s.closeAllConnections();
  s.close();
});

test('a read uses the copy here only when it is recent and the database is slow or down', async () => {
  const down = () => wait(5).then(() => { throw new Error('down'); });
  assert.equal(await Net.checkOrCopy(wait(5), { age: 1000 }), true);
  assert.equal(await Net.checkOrCopy(down(), { age: 1000 }), false);
  assert.equal(await Net.checkOrCopy(wait(200), { age: 1000, wait: 20 }), false);
  await assert.rejects(Net.checkOrCopy(down(), { age: 3600000 }), /down/); // too old to show: say so instead
});

test('Oracle: a failed read is asked once more, a failed write is not', async () => {
  const real = global.fetch;
  let calls = 0;
  const good = () => new Response(JSON.stringify({ items: [{ resultSet: { items: [{ rel: 'a', v: 'h' }] } }] }));
  const db = require('../lib/oracle').client({ url: 'http://db', user: 'ADMIN', pass: 'x' });
  try {
    global.fetch = async () => (++calls === 1 ? Promise.reject(new TypeError('fetch failed')) : good());
    assert.deepEqual(await db([['HGETALL', 'x:meta']]), [['a', 'h']]);
    global.fetch = async () => { calls++; throw new TypeError('fetch failed'); };
    calls = 0;
    await assert.rejects(db([['HSET', 'x:meta', 'a', 'h']]), /could not be reached/);
    assert.equal(calls, 1);
  } finally {
    global.fetch = real;
  }
});

test('the quick date helpers give the same days as before', () => {
  const src = require('fs').readFileSync(require.resolve('../lib/model'), 'utf8');
  const [, code] = src.match(/(const istDay = [\s\S]*?)const pct/);
  const { istDay, fmtDay } = new Function(code + 'return { istDay, fmtDay };')();
  for (let i = 0; i < 3000; i++) {
    const d = new Date(Date.UTC(2024, 0, 1) + i * 31547000);
    assert.equal(istDay(d), d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }));
    assert.equal(fmtDay(d.toISOString()), d.toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' }));
  }
  assert.equal(istDay('x'), 'Invalid Date');
  assert.equal(fmtDay('x'), 'Invalid Date');
});
