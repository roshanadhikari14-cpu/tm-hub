const test = require('node:test');
const assert = require('node:assert');
const N = require('../lib/ptmNotes');
const W = require('../tools/ptm/worker');

const base = { id: 'a1', slotId: 's1', status: 'completed', recording: true, parentJoined: true, date: '2026-12-12', end: '2026-12-12T13:00:00.000Z' };
const later = Date.parse('2026-12-12T14:00:00.000Z');

test('queue keeps only finished, recorded PTMs from the start date that are not done', () => {
  const ms = [base, { ...base, id: 'old', date: '2026-12-10' }, { ...base, id: 'noshow', parentJoined: false }, { ...base, id: 'norec', recording: false }, { ...base, id: 'done' }, { ...base, id: 'tired' }, { ...base, id: 'fresh', end: '2026-12-12T13:55:00.000Z' }];
  const db = { done: { status: 'done' }, tired: { tries: 3 } };
  assert.deepStrictEqual(N.queue(ms, db, later).map((m) => m.id), ['a1']);
});

test('mail goes to the TM and escapes the report', () => {
  const m = N.mail({ tm: { name: 'Renuka Naik', email: 'Renuka@x.com' }, student: 'A B', date: '2026-12-12', subject: 's', text: '<b>x</b>', check: ['marks'], sender: { name: 'Roshan' } });
  assert.strictEqual(m.to, 'renuka@x.com');
  assert.ok(m.html.includes('&lt;b&gt;x&lt;/b&gt;') && m.html.includes('marks'));
});

test('the mail carries the remark the TM wrote beside the automatic report', () => {
  const base = { tm: { name: 'Renuka Naik', email: 'r@x.com' }, student: 'A B', date: '2026-12-12', subject: 's', text: 'REPORT', sender: { name: 'Roshan' } };
  const h = N.mail({ ...base, remark: { text: 'Parent is <happy>', by: 'Renuka Naik' } }).html;
  assert.ok(h.includes('Remark written by Renuka Naik') && h.includes('Parent is &lt;happy&gt;') && h.indexOf('happy') < h.indexOf('REPORT'));
  assert.ok(N.mail(base).html.includes('Not written yet.'));
});

test('compose builds the report, remark and keeps at most 3 actions', () => {
  const r = W.compose({ student: 'Arnav Chauhan', date: '2026-12-11', slot: '19:35', tm: 'Renuka Naik', with: [] }, { points: ['p1', 'p2'], actions: [1, 2, 3, 4].map((i) => ({ action: 'a' + i, due: '15 Dec' })), check: [] });
  assert.ok(r.text.includes("Arnav's PTM held on 11 Dec (7:35 PM)"));
  assert.ok(r.text.includes('3. a3') && !r.text.includes('a4'));
  assert.ok(r.remark.startsWith('Auto from the PTM recording.'));
  assert.throws(() => W.compose({ student: 'x', date: '2026-12-11', tm: 't' }, { points: ['one'], actions: [] }));
});
