const test = require('node:test');
const assert = require('node:assert');
const R = require('../lib/taskReminders');

const at = (time, day = 'Mon', date = '2026-11-30') => ({ day, date, time });
const tasks = [
  { status: 'open', assignee: 'A', assigneeEmail: 'a@x', due: '2026-12-01' },
  { status: 'open', assignee: 'A', assigneeEmail: 'a@x', due: '2026-11-30' },
  { status: 'done', assignee: 'B', assigneeEmail: 'b@x', due: '2026-11-30' },
];

test('mails go only in the 3 PM and 7 PM slots, with room for a late trigger', () => {
  assert.equal(R.slotNow(at('15:00')), '2026-11-30 15:00');
  assert.equal(R.slotNow(at('16:59')), '2026-11-30 15:00');
  assert.equal(R.slotNow(at('19:00')), '2026-11-30 19:00');
  assert.equal(R.slotNow(at('20:30')), '2026-11-30 19:00');
  for (const t of ['10:00', '14:59', '17:00', '18:59', '21:00']) assert.equal(R.slotNow(at(t)), null, t);
});
test('nothing on Sunday', () => {
  assert.equal(R.slotNow(at('15:00', 'Sun')), null);
});
test('one mail per person per slot, listing all their open tasks', () => {
  const key = R.slotNow(at('15:00'));
  const first = R.due(tasks, {}, key);
  assert.deepStrictEqual(first.map((e) => [e.name, e.tasks.length]), [['A', 2]]);
  assert.equal(R.due(tasks, { A: key }, key).length, 0);
  assert.equal(R.due(tasks, { A: key }, R.slotNow(at('19:00'))).length, 1);
  assert.equal(R.due(tasks, {}, null).length, 0);
});
