const test = require('node:test');
const assert = require('node:assert');
const D = require('../lib/replyDigest');

const row = (id, o) => ({ id, thread: 't' + id, name: 'Asha One', subject: 'Case ' + id, line: 'Asks <b>something</b>', at: '2026-12-26T10:00:00.000Z', mark: 'reply', mine: true, owners: [], ...o });

test('once a day from 7 PM, Sunday too, and not twice at the same moment', () => {
  const now = (time) => ({ time, date: '2026-12-27', day: 'Sun' });
  const ms = Date.parse('2026-12-27T13:35:00Z');
  assert.equal(D.due({}, now('18:59'), ms), false);
  assert.equal(D.due({}, now('19:00'), ms), true);
  assert.equal(D.due({}, now('22:00'), ms), false);
  assert.equal(D.due({ done: '2026-12-27' }, now('19:20'), ms), false);
  assert.equal(D.due({ done: '2026-12-26' }, now('19:20'), ms), true);
  assert.equal(D.due({ claim: '2026-12-27T13:33:00Z' }, now('19:05'), ms), false);
  assert.equal(D.due({ claim: '2026-12-27T13:20:00Z' }, now('19:05'), ms), true); // that one died
});

test('his own and others, the heaviest first, without mails that ask nothing', () => {
  const rows = [row('1'), row('2', { mark: 'urgent' }), row('3', { mark: 'info', mine: false }), row('4', { mine: false, owners: ['Aman C'], mark: 'approval' }), row('5', { mark: undefined }), row('6', { mark: undefined, mine: false, owners: ['X Y'] })];
  const s = D.split(rows);
  assert.deepStrictEqual([s.mine.map((r) => r.id), s.others.map((r) => r.id), s.unsorted], [['2', '1', '5'], ['4'], 2]);
  const m = D.buildMail({ rows }, { date: '2026-12-27', me: 'boss@uprio.com', app: 'https://hub.example', now: Date.parse('2026-12-27T11:00:00Z') });
  assert.equal(m.subject, 'Replies pending: 3 from you, 1 from others (27 Dec)');
  assert.match(m.html, /Has to reply: <span[^>]*><b>Aman C<\/b>/);
  assert.match(m.html, /waiting 1 day</);
  assert.match(m.html, /#all\/t4"/);
  assert.match(m.html, /Asks &lt;b&gt;something/);
  assert.doesNotMatch(m.html, /Case 3|Case 6/);
  assert.match(D.buildMail({ rows: [] }, { date: '2026-12-27', me: 'b@uprio.com', app: 'x' }).html, /Nothing is waiting for you/);
});

test('reading goes on until all is read and sorted, inside Gmail’s allowance', async () => {
  const rows = Array.from({ length: 50 }, (_, i) => row(String(i), { mark: undefined }));
  let looks = 0;
  const pauses = [];
  const asked = [];
  const inbox = {
    waiting: async () => ({ rows, left: looks++ ? 0 : 10, cost: 1600 }),
    mark: async (get, ids) => { asked.push(ids.length); return { cost: ids.length * 60, marks: Object.fromEntries(ids.map((id) => [id, { mark: 'reply', mine: true, owners: [] }])), error: '' }; },
  };
  const out = await D.gather(inbox, { me: 'b' }, () => null, { wait: async (ms) => pauses.push(ms), until: Date.now() + 1e6 });
  assert.deepStrictEqual([out.left, out.rows.every((r) => r.mark), asked, pauses.length], [0, true, [20, 20, 10], 1]);
  // no time for another pause: what is there is used
  const late = await D.gather({ waiting: async () => ({ rows: [row('1', { mark: undefined })], left: 90, cost: 3400 }), mark: async () => assert.fail() }, { me: 'b' }, () => null, { until: Date.now() });
  assert.deepStrictEqual([late.left, late.rows.length], [90, 1]);
});
