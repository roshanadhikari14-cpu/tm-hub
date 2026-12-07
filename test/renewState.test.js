const test = require('node:test');
const assert = require('node:assert');
const R = require('../lib/renewState');

// made-up students only
const list = {
  source: 'Vantage · Renewal Discussion · December 2026',
  rows: [
    { id: '1', name: 'A', due: '2026-12-02', lastPay: '2026-12-01' },
    { id: '2', name: 'B', due: '2026-12-02', lastPay: '2026-11-23' },
    { id: '3', name: 'C', due: '2026-12-02', lastPay: '' },
    { id: '4', name: 'D', due: '2026-12-02', lastPay: '2026-12-02' },
  ],
};

test('paid on or after the 1st of the due month is renewed, as Vantage counts it', () => {
  assert.deepStrictEqual(R.marks(list), { 1: 'renewed', 2: 'pending', 3: 'pending', 4: 'renewed' });
});
test("Vantage's own status wins, so a renewal date extension counts as renewed", () => {
  const d = { source: list.source, rows: [
    { id: '1', due: '2026-12-02', lastPay: '2026-11-04', vstatus: 'Renewed', via: 'Next Renewal Date Change' },
    { id: '2', due: '2026-12-02', lastPay: '2026-12-03', vstatus: 'Offboarded' },
    { id: '3', due: '2026-12-02', lastPay: '2026-12-03' },
  ] };
  assert.deepStrictEqual(R.marks(d), { 1: 'renewed', 2: 'pending', 3: 'renewed' });
});
test('the month shown on the list is used when a row has no due date', () => {
  const d = { source: list.source, rows: [{ id: '1', lastPay: '2026-12-01' }] };
  assert.deepStrictEqual(R.marks(d), { 1: 'renewed' });
  assert.equal(R.cycleName(d), 'December 2026');
});
test('nobody is labelled when the month cannot be told', () => {
  assert.deepStrictEqual(R.marks({ rows: [{ id: '1', lastPay: '2026-12-01' }] }), {});
  assert.deepStrictEqual(R.marks(null), {});
});
test('wording, and nothing for a student who is not due this month', () => {
  const m = R.marks(list);
  assert.equal(R.label(m['1']), 'Renewed');
  assert.equal(R.label(m['2']), 'Yet to renew');
  assert.equal(R.label(m['99']), '');
  assert.match(R.mailTag(m, '2'), />Yet to renew</);
  assert.equal(R.mailTag(m, '99'), '');
});
