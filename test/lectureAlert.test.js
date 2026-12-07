const test = require('node:test');
const assert = require('node:assert');
const L = require('../lib/lectureAlert');

// made-up classes only
const doc = (o) => ({
  classType: 'regular_class',
  allIssueCategories: ['No Lecture Uploaded'],
  classId: 1,
  classDate: '2026-12-03T14:30:00.000Z',
  batchTimingFormatted: '8:00 PM',
  batchDetails: { name: 'Batch 1 | Class 10 | A School' },
  subjectName: 'Maths',
  tutorDetails: [{ fullName: 'Tutor One' }],
  tutorManagerDetails: [{ fullName: 'TM Two' }],
  ...o,
});
const at = (time, day = 'Thu', date = '2026-12-03') => ({ time, day, date });

test('only regular classes with no lecture uploaded are listed', () => {
  const rows = L.pick([
    doc({ classId: 1 }),
    doc({ classId: 2, classType: 'revision_class' }),
    doc({ classId: 3, allIssueCategories: ['Lecture Sequencing Issues'] }),
  ]);
  assert.equal(rows.length, 1);
  assert.deepStrictEqual(rows[0], { classId: 1, tm: 'TM Two', time: '8:00 PM', at: '2026-12-03T14:30:00.000Z', batch: 'Batch 1 | Class 10 | A School', subject: 'Maths', tutor: 'Tutor One', planners: [], batchId: undefined, grade: '' });
});
test('a catch-up class is shown under the batch it belongs to', () => {
  const rows = L.pick([doc({ classId: 5, batchDetails: { name: 'catchup' } }), doc({ classId: 6 })]);
  const names = L.linkedNames({
    docs: [{ id: 5, linkedBatches: [70] }, { id: 6, linkedBatches: [71] }],
    batches: [{ id: 70, name: 'Batch 70 | Class 7 | B School' }, { id: 71, name: 'Another' }],
  });
  const out = L.withBatches(rows, names);
  assert.deepStrictEqual(out.map((r) => [r.classId, r.batch]).sort(), [[5, 'Batch 70 | Class 7 | B School (catch-up)'], [6, 'Batch 1 | Class 10 | A School']]);
  // nothing known about its batch: left as Lighthouse names it
  assert.ok(L.withBatches(rows, new Map()).some((r) => r.batch === 'catchup'));
});
test('each class has its ID and its own Lecture Tracker link', () => {
  const m = L.buildMail(L.pick([doc({ classId: 123456 })]), '2026-12-03', { name: 'O' });
  assert.match(m.html, />123456</);
  const link = m.html.match(/href="([^"]*lecture-planner[^"]*)"/)[1];
  const u = new URL(link);
  assert.equal(u.pathname, '/classes/upcoming/lecture-planner');
  assert.deepStrictEqual(JSON.parse(u.searchParams.get('classes')), [{ label: 'Class 123456', value: '123456' }]);
});
test('each class links to the School Planner of its school and grade', () => {
  const one = L.buildMail(L.pick([doc({ gradeName: '9', schoolDetails: [{ id: 7, name: 'A School' }] })]), '2026-12-03', { name: 'O' });
  assert.match(one.html, /href="https:\/\/lighthouse\.uprio\.com\/school-planning\/v2\/7\?grade=9"[^>]*>School Planner</);
  const two = L.buildMail(L.pick([doc({ gradeName: '9', schoolDetails: [{ id: 7, name: 'A School' }, { id: 8, name: 'B School' }] })]), '2026-12-03', { name: 'O' });
  assert.match(two.html, />School Planner: A School</);
  assert.match(two.html, />School Planner: B School</);
});
test('a class with no school named takes it from its batch', () => {
  const rows = L.pick([doc({ batchId: 40, gradeName: '8' }), doc({ batchId: 41 })]);
  const out = L.withSchools(rows, new Map([[40, [12]]]));
  assert.deepStrictEqual(out.map((r) => r.planners.map((p) => p.link)), [['https://lighthouse.uprio.com/school-planning/v2/12?grade=8'], []]);
});
test('rows are ordered by tutor manager, then class time', () => {
  const rows = L.pick([
    doc({ tutorManagerDetails: [{ fullName: 'Zed' }] }),
    doc({ classDate: '2026-12-03T14:30:00.000Z', batchDetails: { name: 'late' } }),
    doc({ classDate: '2026-12-03T11:15:00.000Z', batchDetails: { name: 'early' } }),
  ]);
  assert.deepStrictEqual(rows.map((r) => r.tm + ' ' + r.batch).slice(0, 2), ['TM Two early', 'TM Two late']);
  assert.equal(rows[2].tm, 'Zed');
});
test('goes from 3 PM, Monday to Saturday, once a day', () => {
  assert.equal(L.due({}, at('14:59')), false);
  assert.equal(L.due({}, at('15:00')), true);
  assert.equal(L.due({}, at('17:59')), true); // a late trigger still sends
  assert.equal(L.due({}, at('18:00')), false);
  assert.equal(L.due({}, at('15:00', 'Sun')), false);
  assert.equal(L.due({ done: '2026-12-03' }, at('15:10')), false);
  assert.equal(L.due({ done: '2026-12-02' }, at('15:00')), true);
});
test('to the owner, all TMs in cc', () => {
  const team = [{ email: 'a@x.test' }, { email: 'Owner@x.test' }, { email: 'b@x.test' }];
  assert.deepStrictEqual(L.recipients('owner@x.test', team), { to: 'owner@x.test', cc: ['a@x.test', 'b@x.test'] });
});
test('the mail names each class and escapes what Lighthouse sends', () => {
  const m = L.buildMail(L.pick([doc({ batchDetails: { name: 'B <1>' } }), doc({ tutorDetails: [] })]), '2026-12-03', { name: 'Owner' });
  assert.equal(m.subject, 'Lecture not uploaded: 2 regular classes today (3 Dec)');
  assert.match(m.html, /B &lt;1&gt;/);
  assert.match(m.html, /No tutor shown/);
  assert.match(m.html, /TM Two/);
  assert.equal(L.buildMail(L.pick([doc({})]), '2026-12-03', { name: 'O' }).subject, 'Lecture not uploaded: 1 regular class today (3 Dec)');
});
