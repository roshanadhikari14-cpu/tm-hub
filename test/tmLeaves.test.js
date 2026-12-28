const test = require('node:test');
const assert = require('node:assert');
const L = require('../lib/tmLeaves');

// made-up people only
const day = (date, o) => ({ date, attendance: 'present', officeInTime: 'on_time', officeInTimeValue: '10:55 am', halfParts: [], leaves: [], lopDays: 0, ...o });
const req = (id, date, o) => ({ id, userId: 1, employeeName: 'TM One', date, leaveType: 'casual', dayPart: 'full', reason: 'x', status: 'approved', createdAt: '2026-11-01 09:00', ...o });
const board = (days, o) => ({ reportees: [{ userId: 1, name: 'TM One', role: 'TUTOR_MANAGER', leaveBalance: { casual: 3, earned: 2 }, days, ...o }, { userId: 9, name: 'The Boss', role: 'SENIOR_TUTOR_MANAGER', days }], holidays: [{ date: '2026-12-25', name: 'Christmas', isOptional: false }] });
const make = (days, past = [], waiting = [], o) => L.assemble([board(days, o)], past, waiting, L.monthsTo('2026-12-27'), '2026-12-27');
const sum = (store, key = '3m') => L.summary(store, { ...L.period(key, '2026-12-27'), today: '2026-12-27' });

test('punch times are read, words are not', () => {
  assert.equal(L.clock('11:09 am'), '11:09');
  assert.equal(L.clock('02:45 pm'), '14:45');
  assert.equal(L.clock('12:14 pm'), '12:14');
  assert.equal(L.clock('wfh'), '');
});
test('leave and work from home are not counted as on time, though Lighthouse says so', () => {
  assert.equal(L.slimDay(day('2026-12-01', { officeInTimeValue: 'leave' })).s, 'leave');
  assert.deepStrictEqual(L.slimDay(day('2026-12-01', { officeInTimeValue: 'wfh', leaves: [{ leaveType: 'wfh', dayPart: 'full' }] })), { d: '2026-12-01', s: 'wfh', wfh: 1 });
  assert.equal(L.slimDay(day('2026-12-01', { officeInTimeValue: 'optional_holiday' })).s, 'optional');
  assert.equal(L.slimDay(day('2026-12-01', { officeInTimeValue: undefined })).s, 'present');
});
test('a day of half leave and half work from home counts half each, once', () => {
  const both = [{ leaveType: 'wfh', dayPart: 'second_half' }, { leaveType: 'casual', dayPart: 'first_half' }];
  assert.deepStrictEqual(L.slimDay(day('2026-12-22', { officeInTimeValue: 'leave', leaves: both, halfParts: both })), { d: '2026-12-22', s: 'leave', leave: 0.5, wfh: 0.5 });
});
test('a day that Lighthouse has nothing for is not a working day', () => {
  assert.equal(L.slimDay({ date: '2026-12-25', attendance: null }).s, 'none');
  assert.equal(sum(make([day('2026-12-25', { attendance: null, officeInTimeValue: null }), day('2026-12-26')])).people[0].total.working, 1);
});
test('periods: three months are this one and the two before it', () => {
  assert.deepStrictEqual(L.monthsTo('2027-01-05'), ['2026-10', '2026-11', '2026-12', '2027-01']);
  assert.deepStrictEqual(L.period('3m', '2026-12-27'), { key: '3m', from: '2026-10-01', to: '2026-12-27' });
  assert.deepStrictEqual(L.period('2026-11', '2026-12-27'), { key: '2026-11', from: '2026-11-01', to: '2026-11-30' });
  assert.equal(L.period('nonsense', '2026-12-27').key, '3m');
});
test('the counts, the on-time share and the senior TM left out', () => {
  const s = sum(make([day('2026-11-02'), day('2026-11-03'), day('2026-11-04', { officeInTime: 'late', officeInTimeValue: '11:20 am' }), day('2026-09-30', { attendance: 'absent' })]));
  assert.equal(s.people.length, 1);
  assert.equal(s.people[0].total.rate, 67);
  assert.equal(s.people[0].total.absent, 0); // September is outside the three months
  assert.equal(s.people[0].level, '');
});
test('often late, absent without a request and late notice are flagged', () => {
  const late = [2, 3, 4, 5, 7].map((n) => day(`2026-12-0${n}`, { officeInTime: 'late', officeInTimeValue: '11:20 am' }));
  const s = sum(make([...late, day('2026-12-08', { attendance: 'absent', officeInTime: null, officeInTimeValue: null })], [req('a', '2026-12-10', { createdAt: '2026-12-10 08:00' }), req('b', '2026-12-11', { createdAt: '2026-12-12 08:00' }), req('c', '2026-12-15')]));
  const f = s.people[0].flags;
  assert.equal(s.people[0].level, 'red');
  assert.deepStrictEqual(f.map((x) => x.text), ['Marked absent on 1 day with no leave request (8 Dec)', 'Late 5 times in December', 'Asked for leave on the same day or later 2 times']);
});
test('an approved request turns an absent day into leave, a waiting one stops the "no request" flag', () => {
  const gone = [day('2026-12-08', { attendance: 'absent', officeInTimeValue: null }), day('2026-12-09', { attendance: 'absent', officeInTimeValue: null })];
  const p = sum(make(gone, [req('a', '2026-12-08')], [req('b', '2026-12-09')])).people[0];
  assert.deepStrictEqual([p.total.leave, p.total.absent, p.flags.length], [1, 1, 0]);
});
test('nobody is absent today before the day is over', () => {
  assert.equal(sum(make([day('2026-12-27', { attendance: 'absent', officeInTimeValue: null })])).people[0].total.absent, 0);
});
test('a waiting request is shown whatever the period, approved ones from today on are "away"', () => {
  const s = sum(make([day('2026-11-02')], [req('a', '2026-12-30'), req('b', '2026-12-31', { status: 'rejected' })], [req('p', '2027-01-04', { status: undefined, leaveType: 'wfh' })]), '2026-11');
  assert.deepStrictEqual(s.pending.map((r) => [r.id, r.status, r.type]), [['p', 'pending', 'wfh']]);
  assert.deepStrictEqual(s.away.map((r) => r.id), ['a']);
});
test('a nearly finished leave balance is flagged', () => {
  assert.match(sum(make([day('2026-12-02')], [], [], { leaveBalance: { casual: 0, earned: 0.75 } })).people[0].flags[0].text, /0.75 days of leave left/);
});
test('today and the newest answered requests come with every period', () => {
  const s = sum(make([day('2026-11-02'), day('2026-12-27', { officeInTime: 'late', officeInTimeValue: '11:20 am' })], [req('old', '2026-12-30', { createdAt: '2026-12-01 09:00' }), req('new', '2026-12-05', { createdAt: '2026-12-05 09:00' })], [req('p', '2027-01-04', { status: undefined })]), '2026-11');
  assert.deepStrictEqual([s.now.length, s.now[0].day.s, s.now[0].day.t], [1, 'late', '11:20']);
  assert.deepStrictEqual(s.latest.map((r) => r.id), ['new', 'old']); // the waiting one is in "pending"
});
