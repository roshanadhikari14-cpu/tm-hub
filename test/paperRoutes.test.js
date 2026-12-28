const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

// keep the test out of the real data folder
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-routes-'));
require.cache[require.resolve('../lib/paths')] = { id: 'paths', filename: 'paths', loaded: true, exports: { DATA, CLOUD: false, MAIN: 'main', teamId: () => 'main', dataDir: () => DATA, inTeam: (id, fn) => fn() } };
const express = require('express');
const routes = require('../lib/paperRoutes');

const students = { 1: { id: 1, name: 'Made Up One', grade: '9', tm: 'Tm A' }, 2: { id: 2, name: 'Made Up Two', grade: '8', tm: 'Tm B' } };

test('upload, analyse and open a report; a TM never sees another TM’s student', async (t) => {
  const mails = [];
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.role = req.headers['x-role'] || 'owner';
    req.myTm = req.headers['x-tm'] || '';
    req.user = req.headers['x-user'] || '';
    next();
  });
  routes(app, {
    studentAllowed: (req, id) => req.role === 'owner' || students[id].tm === req.myTm,
    findStudent: (id) => students[id] || null,
    pcKeyOk: (key) => key === 'test-key',
    ownerName: () => 'Owner',
    notify: async (job, pdf) => {
      mails.push([job.id, job.status, pdf.toString()]);
      return ['tm.a@example.com', 'stm@example.com'];
    },
  });
  const server = app.listen(0);
  t.after(() => {
    server.close();
    fs.rmSync(DATA, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const tmA = { 'x-role': 'tm', 'x-tm': 'Tm A' };
  const tmB = { 'x-role': 'tm', 'x-tm': 'Tm B' };
  const call = (method, url, body, headers = {}) =>
    fetch(base + url, { method, headers: { ...(body && !Buffer.isBuffer(body) ? { 'Content-Type': 'application/json' } : {}), ...(Buffer.isBuffer(body) ? { 'Content-Type': 'application/octet-stream' } : {}), ...headers }, body: body && !Buffer.isBuffer(body) ? JSON.stringify(body) : body });
  const pc = (body, key = 'test-key') => fetch(base + '/api/cron/papers', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ key, ...body }) });

  const pdf = Buffer.from('%PDF-1.7 made up question paper');
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from('made up answer')]);
  const want = { studentId: 1, subject: 'Maths', test: 'Unit test', files: [{ kind: 'qp', name: 'q.pdf', size: pdf.length }, { kind: 'ans', name: 'a.jpg', size: jpg.length }] };

  assert.equal((await call('POST', '/api/papers', want, tmB)).status, 400); // not their student
  const { id } = await (await call('POST', '/api/papers', want, tmA)).json();
  assert.equal((await call('PUT', `/api/papers/${id}/file/0/part/0`, pdf, tmB)).status, 404);
  assert.equal((await call('PUT', `/api/papers/${id}/file/0/part/0`, pdf, tmA)).status, 200);
  assert.equal((await call('PUT', `/api/papers/${id}/file/1/part/0`, jpg, tmA)).status, 200);
  assert.equal((await call('POST', `/api/papers/${id}/submit`, {}, tmA)).status, 200);

  assert.equal((await pc({ action: 'list' }, 'wrong')).status, 403);
  assert.equal((await (await pc({ action: 'list' })).json()).jobs[0].id, id);
  assert.equal((await pc({ action: 'take', id })).status, 200);
  assert.equal(Buffer.from((await (await pc({ action: 'part', id, n: 0, i: 0 })).json()).data, 'base64').toString(), pdf.toString());
  const report = Buffer.from('%PDF-1.7 made up report');
  await pc({ action: 'report-part', id, i: 0, data: report.toString('base64') });
  const done = { action: 'done', id, parts: 1, bytes: report.length, name: 'Report.pdf', score: 7, max: 10 };
  assert.equal((await pc(done)).status, 200);
  assert.equal((await pc(done)).status, 200); // a repeat is accepted but mails nothing more
  assert.deepStrictEqual(mails, [[id, 'ready', report.toString()]]);

  assert.equal(fs.existsSync(path.join(DATA, 'papers', id, 'u0-0')), false); // uploads are not kept
  assert.equal(fs.existsSync(path.join(DATA, 'papers', id, 'u1-0')), false);
  assert.equal((await (await call('GET', '/api/papers', null, tmA)).json()).jobs[0].status, 'ready');
  assert.deepStrictEqual((await (await call('GET', '/api/papers', null, tmB)).json()).jobs, []);
  assert.deepStrictEqual((await (await call('GET', '/api/papers', null, { 'x-role': 'viewer', 'x-user': 'm1@example.com' })).json()).jobs, []); // members see only their own
  assert.equal((await call('GET', '/api/papers', null, { 'x-role': 'nobody' })).status, 403);
  assert.equal((await call('GET', `/api/papers/${id}/report`, null, { 'x-role': 'viewer', 'x-user': 'm1@example.com' })).status, 404);
  assert.equal((await call('GET', `/api/papers/${id}/report`, null, tmB)).status, 404);
  assert.equal(await (await call('GET', `/api/papers/${id}/report`, null, tmA)).text(), report.toString());
  // a corrected report takes the old one's place, and nobody is mailed again
  const fixed = Buffer.from('%PDF-1.7 made up corrected report');
  const swap = { action: 'replace', id, parts: 1, bytes: fixed.length, name: 'Corrected.pdf', score: 9, max: 10 };
  assert.equal((await pc(swap)).status, 400); // nothing uploaded yet: the old report stays
  assert.equal(await (await call('GET', `/api/papers/${id}/report`, null, tmA)).text(), report.toString());
  assert.equal((await pc({ action: 'replace-part', id, i: 0, data: fixed.toString('base64') })).status, 200);
  assert.equal((await pc(swap)).status, 200);
  assert.equal(await (await call('GET', `/api/papers/${id}/report`, null, tmA)).text(), fixed.toString());
  const [job] = (await (await call('GET', '/api/papers', null, tmA)).json()).jobs;
  assert.deepStrictEqual([job.status, job.report.score, job.report.name], ['ready', 9, 'Corrected.pdf']);
  assert.equal(mails.length, 1);
  assert.equal(fs.existsSync(path.join(DATA, 'papers', id, 'r-0')), false);
  // mailed once more, with points for the parent
  assert.equal((await pc({ action: 'remail', id, parent: ['One', 'Two', 'Three', 'Four', 'Five'] })).status, 200);
  assert.deepStrictEqual(mails.slice(1), [[id, 'ready', fixed.toString()]]);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(DATA, 'paper-jobs.json'), 'utf8')).find((j) => j.id === id).report.parent, ['One', 'Two', 'Three', 'Four']); // the old copy is removed
  // a change of layout alone keeps the notes for the TM and the parent
  assert.equal((await pc({ action: 'replace-part', id, i: 0, data: fixed.toString('base64') })).status, 200);
  assert.equal((await pc(swap)).status, 200);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(DATA, 'paper-jobs.json'), 'utf8')).find((j) => j.id === id).report.parent, ['One', 'Two', 'Three', 'Four']);
  assert.equal(mails.length, 2);
  assert.equal((await call('DELETE', `/api/papers/${id}`, null, tmA)).status, 200);
  assert.equal(fs.existsSync(path.join(DATA, 'papers', id, 'r2-0')), false);
  assert.deepStrictEqual((await (await call('GET', '/api/papers')).json()).jobs, []);
});

test('a member from another team types the student, and sees only their own uploads', async (t) => {
  fs.mkdirSync(DATA, { recursive: true });
  t.after(() => fs.rmSync(DATA, { recursive: true, force: true }));
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.role = req.headers['x-role'] || 'owner';
    req.myTm = '';
    req.user = req.headers['x-user'] || '';
    next();
  });
  routes(app, { studentAllowed: () => false, findStudent: () => null, pcKeyOk: () => false, ownerName: () => 'Owner', notify: async () => [] });
  const server = app.listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (body, user) => fetch(base + '/api/papers', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-role': 'viewer', 'x-user': user }, body: JSON.stringify(body) });
  const files = [{ kind: 'qp', name: 'q.pdf', size: 10 }, { kind: 'ans', name: 'a.pdf', size: 10 }];
  assert.equal((await post({ studentName: '', grade: '8', files }, 'm1@example.com')).status, 400);
  assert.equal((await post({ studentName: 'Made Up', grade: '15', files }, 'm1@example.com')).status, 400);
  const r = await post({ studentName: 'Made Up', grade: '8', studentId: 'ID 55814', subject: 'Science', test: 'UT', files }, 'M1@example.com');
  assert.equal(r.status, 200);
  const { id } = await r.json();
  const job = require('../lib/papers').load().find((j) => j.id === id);
  assert.deepStrictEqual([job.student, job.grade, job.studentId, job.tm, job.by], ['Made Up', '8', 55814, '', 'M1@example.com']);
  const put = (user) => fetch(`${base}/api/papers/${id}/file/0/part/0`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', 'x-role': 'viewer', 'x-user': user }, body: Buffer.from('%PDF-1.7 x') });
  assert.equal((await put('m2@example.com')).status, 404); // another member cannot touch it
  assert.equal((await put('m1@example.com')).status, 200);
});

test('every upload failure shows on the portal as "Upload failed" and mails the TM once', async (t) => {
  const failed = [];
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.role = req.headers['x-role'] || 'owner';
    req.myTm = req.headers['x-tm'] || '';
    req.user = '';
    next();
  });
  routes(app, {
    studentAllowed: (req, id) => req.role === 'owner' || students[id].tm === req.myTm,
    findStudent: (id) => students[id] || null,
    pcKeyOk: (key) => key === 'test-key',
    ownerName: () => 'Owner',
    notify: async () => [],
    notifyFailed: async (job) => {
      failed.push([job.student, job.failKind, job.note]);
      return ['tm.a@example.com', 'stm@example.com'];
    },
  });
  const server = app.listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const tmA = { 'x-role': 'tm', 'x-tm': 'Tm A' };
  const call = (method, url, body, headers = {}) =>
    fetch(base + url, { method, headers: { ...(body && !Buffer.isBuffer(body) ? { 'Content-Type': 'application/json' } : {}), ...(Buffer.isBuffer(body) ? { 'Content-Type': 'application/octet-stream' } : {}), ...headers }, body: body && !Buffer.isBuffer(body) ? JSON.stringify(body) : body });
  const pdf = Buffer.from('%PDF-1.7 made up');
  const list = async () => (await (await call('GET', '/api/papers', null, tmA)).json()).jobs;

  // 1. a file refused at the start (too big): a failed row, mailed once even if tried again
  const big = { studentId: 1, subject: 'Maths', test: 'Big test', files: [{ kind: 'qp', name: 'q.pdf', size: 50 * 1024 * 1024 }] };
  assert.equal((await call('POST', '/api/papers', big, tmA)).status, 400);
  assert.equal((await call('POST', '/api/papers', big, tmA)).status, 400);
  let jobs = await list();
  assert.equal(jobs.length, 1);
  assert.deepStrictEqual([jobs[0].status, jobs[0].failKind, jobs[0].failMail.sent], ['failed', 'upload', true]);
  assert.match(jobs[0].note, /too big/);

  // 2. the files arrive broken: submit marks it failed
  const want = { studentId: 1, subject: 'Maths', test: 'Broken', files: [{ kind: 'qp', name: 'q.pdf', size: pdf.length }, { kind: 'ans', name: 'a.jpg', size: 10 }] };
  const { id } = await (await call('POST', '/api/papers', want, tmA)).json();
  await call('PUT', `/api/papers/${id}/file/0/part/0`, pdf, tmA);
  assert.equal((await call('POST', `/api/papers/${id}/submit`, {}, tmA)).status, 400);
  jobs = await list();
  assert.equal(jobs.find((j) => j.id === id).failKind, 'upload');
  assert.equal((await call('POST', `/api/papers/${id}/retry`, {}, tmA)).status, 400); // must upload again

  // 3. the browser reports an upload that stopped part-way
  const r = await (await call('POST', '/api/papers', { ...want, test: 'Stopped' }, tmA)).json();
  assert.equal((await call('POST', `/api/papers/${r.id}/upload-failed`, { reason: 'The upload stopped. Please try again.' }, tmA)).status, 200);

  // 4. the PC could not analyse it
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from('made up')]);
  const g = await (await call('POST', '/api/papers', { ...want, test: 'Good', files: [{ kind: 'qp', name: 'q.pdf', size: pdf.length }, { kind: 'ans', name: 'a.jpg', size: jpg.length }] }, tmA)).json();
  await call('PUT', `/api/papers/${g.id}/file/0/part/0`, pdf, tmA);
  await call('PUT', `/api/papers/${g.id}/file/1/part/0`, jpg, tmA);
  assert.equal((await call('POST', `/api/papers/${g.id}/submit`, {}, tmA)).status, 200);
  const pc = (body) => fetch(base + '/api/cron/papers', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ key: 'test-key', ...body }) });
  await pc({ action: 'take', id: g.id });
  await pc({ action: 'fail', id: g.id, note: 'Answer pages missing.' });
  await pc({ action: 'fail', id: g.id, note: 'Answer pages missing.' }); // repeat mails nothing more
  jobs = await list();
  assert.equal(jobs.find((j) => j.id === g.id).failKind, 'analysis');

  assert.deepStrictEqual(failed.map((x) => x[1]), ['upload', 'upload', 'upload', 'analysis']);
});
