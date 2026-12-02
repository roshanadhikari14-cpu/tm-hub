const test = require('node:test');
const assert = require('node:assert');
const R = require('../lib/taskReminders');

const at = (time, day = 'Mon', date = '2026-11-30') => ({ day, date, time });
const task = (assignee, extra = {}) => ({ status: 'open', title: 'T', assignee, assigneeEmail: assignee + '@x', due: '2026-12-01', ...extra });
const tasks = [task('A'), task('A', { due: '2026-11-30' }), task('B', { status: 'done' })];
const names = (list) => list.map((e) => [e.name, e.tasks.length]);
const sentAt = (list) => Object.fromEntries(list.map((e) => [e.name, e.slot]));

test('without a choice, mails go only at 3 PM and 7 PM, with room for a late trigger', () => {
  assert.equal(R.slotOf(R.timesOf({}), at('15:00')), '2026-11-30 15:00');
  assert.equal(R.slotOf(R.timesOf({}), at('16:59')), '2026-11-30 15:00');
  assert.equal(R.slotOf(R.timesOf({}), at('20:30')), '2026-11-30 19:00');
  for (const t of ['10:00', '14:59', '17:00', '18:59', '21:00']) assert.equal(R.slotOf(R.timesOf({}), at(t)), null, t);
});
test('every hour, every two hours and chosen times', () => {
  assert.equal(R.timesOf({ mode: '1h' }).length, 11);
  assert.deepStrictEqual(R.timesOf({ mode: '2h' }), ['10:00', '12:00', '14:00', '16:00', '18:00', '20:00']);
  assert.deepStrictEqual(R.timesOf({ mode: 'custom', times: ['17:00', '11:00'] }), ['11:00', '17:00']);
  assert.deepStrictEqual(R.timesOf({ mode: 'off' }), []);
});
test('a choice is checked before it is saved', () => {
  assert.deepStrictEqual(R.cleanPlan({ mode: 'custom', times: ['17:00', '17:00', '03:00', 'x'] }), { mode: 'custom', times: ['17:00'] });
  assert.deepStrictEqual(R.cleanPlan({ mode: '1h', times: ['17:00'] }), { mode: '1h', times: [] });
  assert.throws(() => R.cleanPlan({ mode: 'custom', times: [] }), /at least one time/);
  assert.throws(() => R.cleanPlan({ mode: 'sometimes' }), /reminder option/);
});
test('nothing on Sunday', () => {
  assert.equal(R.due(tasks, {}, at('15:00', 'Sun'), {}).length, 0);
});
test('one mail per person per time, listing all their open tasks', () => {
  const first = R.due(tasks, {}, at('15:05'), {});
  assert.deepStrictEqual(names(first), [['A', 2]]);
  assert.equal(R.due(tasks, sentAt(first), at('15:20'), {}).length, 0);
  assert.equal(R.due(tasks, sentAt(first), at('19:00'), {}).length, 1);
});
test('a task with its own timing follows it, others follow the team setting', () => {
  const list = [task('A'), task('A', { title: 'hourly', remind: { mode: '1h', times: [] } })];
  const eleven = R.due(list, {}, at('11:00'), {});
  assert.deepStrictEqual(eleven[0].tasks.map((t) => t.title), ['hourly']);
  const three = R.due(list, sentAt(eleven), at('15:00'), {});
  assert.deepStrictEqual(names(three), [['A', 2]]);
  const four = R.due(list, sentAt(three), at('16:00'), {});
  assert.deepStrictEqual(four[0].tasks.map((t) => t.title), ['hourly']);
});
test('a task with reminders switched off is left out', () => {
  assert.equal(R.due([task('A', { remind: { mode: 'off', times: [] } })], {}, at('15:00'), { mode: '1h' }).length, 0);
});
