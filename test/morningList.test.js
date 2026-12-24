// The numbers under "At 10 AM" and the list that opens from them must agree.
const test = require('node:test');
const assert = require('node:assert');
const Model = require('../lib/model');

test('the to-book list behind the 10 AM number keeps the ones booked since', () => {
  const row = (tmName, taskId, bookedAt) => ({ tmName, taskId, studentId: taskId, studentName: 'S' + taskId, grade: '8', chapterName: 'Fractions', createdAt: '2026-12-20T06:00:00.000Z', bookedAt });
  const list = Model.toBookItems([row('Asha Rao', 1, null), row('Asha Rao', 2, '2026-12-24T06:00:00.000Z'), row('Someone Else', 3, null)], { name: 'Asha Rao' }, '2026-12-24');
  assert.deepEqual(list.map((x) => [x.id, x.closed]), [['1', false], ['2', true]]);
  assert.match(list[0].cells[3], /\(4d\)$/);
  assert.equal(Model.toBookItems(undefined, { name: 'Asha Rao' }, '2026-12-24'), null);
});
