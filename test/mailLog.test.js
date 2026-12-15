const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

// keep the test out of the real data folder
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mail-log-'));
require.cache[require.resolve('../lib/paths')] = { id: 'paths', filename: 'paths', loaded: true, exports: { DATA, CLOUD: false, MAIN: 'main', teamId: () => 'main', dataDir: () => DATA, inTeam: (id, fn) => fn() } };
const MailLog = require('../lib/mailLog');

test.after(() => fs.rmSync(DATA, { recursive: true, force: true }));

test('each mail is kept with who it went to, newest first', () => {
  MailLog.record({ to: 'a@example.com', subject: 'First' }, 'hub@example.com');
  MailLog.record({ to: ['b@example.com'], cc: 'c@example.com, d@example.com', subject: 'Second', html: '<p>body</p>' }, 'hub@example.com', 'Gmail refused');
  const [second, first] = MailLog.load();
  assert.deepStrictEqual([second.subject, second.to, second.cc, second.ok, second.error], ['Second', ['b@example.com'], ['c@example.com', 'd@example.com'], false, 'Gmail refused']);
  assert.deepStrictEqual([first.to, first.cc, first.ok, first.from], [['a@example.com'], [], true, 'hub@example.com']);
  assert.equal(JSON.stringify(second).includes('body'), false); // the mail itself is not kept
});
test('the daily run mails are left to the run’s own line, and the list stays short', () => {
  const before = MailLog.load().length;
  MailLog.record({ to: 'a@example.com', subject: 'Run', noLog: true }, 'hub@example.com');
  assert.equal(MailLog.load().length, before);
  for (let i = 0; i < MailLog.KEEP + 5; i++) MailLog.record({ to: 'a@example.com', subject: 'n' + i }, 'hub@example.com');
  assert.equal(MailLog.load().length, MailLog.KEEP);
});
