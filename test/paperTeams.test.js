const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { AsyncLocalStorage } = require('async_hooks');

// two teams, each with its own folder, away from the real data; the database is only written down
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-teams-'));
const store = new AsyncLocalStorage();
const teamId = () => store.getStore() || 'main';
const stub = (name, exports) => (require.cache[require.resolve(name)] = { id: name, filename: name, loaded: true, exports });
stub('../lib/paths', { DATA, CLOUD: false, MAIN: 'main', teamId, dataDir: () => (teamId() === 'main' ? DATA : path.join(DATA, 'teams', teamId())), inTeam: (id, fn) => store.run(id, fn) });
const db = [];
stub('../lib/persist', { ensure: async (rel) => db.push('get ' + rel), forget: async (rel) => (db.push('del ' + rel), fs.rmSync(path.join(DATA, rel), { force: true })), push: async () => {}, pull: async () => {} });
const express = require('express');
const routes = require('../lib/paperRoutes');

test('the PC gets another team’s paper, its files stay in that team, and a paused team mails only its finished reports', async (t) => {
  const mails = [];
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    Object.assign(req, { role: req.headers['x-role'] || 'owner', user: 'stm2@example.com', myTm: 'T' });
    store.run(req.headers['x-team'] || 'main', next);
  });
  routes(app, {
    studentAllowed: () => true, findStudent: () => ({ id: 5, name: 'Made Up', grade: '7', tm: 'T' }), pcKeyOk: (k) => k === 'k', ownerName: () => 'O',
    notify: async () => (mails.push('report from ' + teamId()), ['stm2@example.com']), notifyFailed: async () => (mails.push('failed'), []),
    allowed: (req) => req.role === 'owner' || teamId() === 'main', teams: () => ['main', 'two'], mailsOff: () => teamId() === 'two',
  });
  const server = app.listen(0);
  t.after(() => (server.close(), fs.rmSync(DATA, { recursive: true, force: true })));
  const base = `http://127.0.0.1:${server.address().port}`;
  const two = { 'x-team': 'two' };
  const call = (method, url, body, headers = {}) => fetch(base + url, { method, headers: { 'Content-Type': Buffer.isBuffer(body) ? 'application/octet-stream' : 'application/json', ...headers }, body: body ? (Buffer.isBuffer(body) ? body : JSON.stringify(body)) : undefined });
  const pc = async (b) => (await fetch(base + '/api/cron/papers', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ key: 'k', ...b }) })).json();
  const pdf = Buffer.from('%PDF-1.7 made up');

  assert.equal((await call('GET', '/api/papers', null, { ...two, 'x-role': 'tm' })).status, 403); // that team's TMs have no access
  const { id } = await (await call('POST', '/api/papers', { studentId: 5, subject: 'Maths', test: 'UT', files: [{ kind: 'qp', name: 'q.pdf', size: pdf.length }, { kind: 'ans', name: 'a.pdf', size: pdf.length }] }, two)).json();
  for (const n of [0, 1]) await call('PUT', `/api/papers/${id}/file/${n}/part/0`, pdf, two);
  assert.equal((await call('POST', `/api/papers/${id}/submit`, {}, two)).status, 200);
  assert.deepStrictEqual((await (await call('GET', '/api/papers')).json()).jobs, []); // not mixed into the main team

  assert.deepStrictEqual((await pc({ action: 'list' })).jobs.map((j) => j.id), [id]);
  await pc({ action: 'take', id });
  assert.equal(Buffer.from((await pc({ action: 'part', id, n: 0, i: 0 })).data, 'base64').toString(), pdf.toString());
  await pc({ action: 'report-part', id, i: 0, data: pdf.toString('base64') });
  await pc({ action: 'fail', id, note: 'Pages missing.' });
  assert.deepStrictEqual(mails, []);
  await call('POST', `/api/papers/${id}/retry`, {}, two);
  await pc({ action: 'take', id });
  const done = await pc({ action: 'done', id, parts: 1, bytes: pdf.length, name: 'R.pdf', score: 7, max: 10 });
  assert.deepStrictEqual([done.mail.sent, done.mail.to], [true, ['stm2@example.com']]);
  assert.equal(await (await call('GET', `/api/papers/${id}/report`, null, two)).text(), pdf.toString());
  assert.equal((await call('GET', `/api/papers/${id}/report`)).status, 404);
  assert.deepStrictEqual(mails, ['report from two']);
  assert.ok(db.length && db.every((x) => x.includes(` teams/two/papers/${id}/`)), db.join());
});
