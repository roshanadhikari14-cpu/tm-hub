const test = require('node:test');
const assert = require('node:assert');
const { bookedItems } = require('../lib/model');

// made-up records in the shape of the work report's booked list
const rec = (o) => ({ tmName: 'Tm One', studentId: 7, studentName: 'Made Up', grade: '9', chapterName: 'Circles', taskId: 't1', bookedAt: '2026-12-05T05:43:00.000Z', classAt: '2026-12-07T14:30:00.000Z', tutorName: 'Tutor X', attendance: null, ...o });
const now = Date.parse('2026-12-05T12:00:00+05:30');

test('only the TM’s own bookings, newest first, with India times', () => {
  const list = [rec({}), rec({ tmName: 'Tm Two' }), rec({ studentName: 'Later', bookedAt: '2026-12-05T06:30:00.000Z' })];
  const out = bookedItems(list, { name: 'Tm One' }, now);
  assert.deepStrictEqual(out.map((x) => x.cells[0]), ['Later', 'Made Up']);
  assert.deepStrictEqual(out[1].cells.slice(1, 3), ['Class 9', 'Circles']);
  assert.match(out[1].cells[3], /5 Dec.*11:13/);
  assert.match(out[1].cells[4], /7 Dec.*8:00/);
  assert.deepStrictEqual(out[1].cells.slice(5), ['Tutor X', 'Upcoming']);
  assert.match(out[1].link, /7$/);
});

test('a class already held or marked is not called upcoming', () => {
  assert.equal(bookedItems([rec({ classAt: '2026-12-04T10:00:00.000Z' })], { name: 'Tm One' }, now)[0].cells[6], 'Booked');
  assert.equal(bookedItems([rec({ attendance: 'present' })], { name: 'Tm One' }, now)[0].cells[6], 'present');
});

test('a list that was not read is not shown as zero bookings', () => {
  assert.equal(bookedItems(undefined, { name: 'Tm One' }, now), null);
});
