// A report saved through one server must open, and stay listed, when another server's copy of the list is old.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-'));
const paths = require('../lib/paths');
paths.DATA = dir;
paths.dataDir = () => dir;
const persist = require('../lib/persist');
const PR = require('../lib/ptmReport');
// the server's own timers must not run or keep the test open
const every = global.setInterval;
global.setInterval = () => ({ unref() {} });
const app = require('../server');
global.setInterval = every;

const index = path.join(dir, 'reports', 'index.json');
const save = (list) => {
  fs.mkdirSync(path.dirname(index), { recursive: true });
  fs.writeFileSync(index, JSON.stringify(list));
};
let base, server;
test.before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((ok) => server.once('listening', ok));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => {
  server.close();
  server.closeAllConnections();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a report this server has not heard of yet is looked up in the database before "not found"', async () => {
  save({});
  let pulls = 0;
  persist.pull = async () => {
    pulls++;
    save({ 7: [{ id: '7-1', name: 'A.pdf' }] });
    fs.writeFileSync(path.join(dir, 'reports', '7-1.pdf'), '%PDF-1');
  };
  const r = await fetch(base + '/api/reports/file/7-1');
  assert.equal(r.status, 200);
  assert.equal(await r.text(), '%PDF-1');
  await (await fetch(base + '/api/reports/file/7-1')).text();
  assert.equal(pulls, 1); // a known report needs no extra trip
  assert.equal((await fetch(base + '/api/reports/file/9-9')).status, 404);
});

test('saving a report keeps the ones others saved while its PDF was being made', async () => {
  save({});
  persist.pull = async () => save({ 7: [{ id: '7-1', name: 'A.pdf' }] });
  PR.publish = async () => ({ name: 'B.pdf', pdf: Buffer.from('%PDF-2').toString('base64'), bytes: 6 });
  const r = await fetch(base + '/api/ptm-report/publish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ctx: { student: { id: 8 } }, plan: {}, month: 'January 2027', drive: false }) });
  assert.ok((await r.json()).saved);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(index, 'utf8'))), ['7', '8']);
});
