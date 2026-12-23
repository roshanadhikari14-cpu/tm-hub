const test = require('node:test');
const assert = require('node:assert');
const { shareFrom } = require('../lib/lighthouse');

const now = Date.parse('2026-12-23T12:00:00Z');
const prior = { date: '2026-12-23', ncShareAt: '2026-12-23T11:00:00Z', ncShare: { __all: { count: 9, den: 100 }, A: { count: 5, den: 60 }, B: { count: 4, den: 40 } } };
const list = [{ tmName: 'A' }, { tmName: 'A' }];

test('counts come from the fresh list, students from the last report', () => {
  assert.deepStrictEqual(shareFrom(prior, list, '2026-12-23', now), { __all: { count: 2, den: 100 }, A: { count: 2, den: 60 }, B: { count: 0, den: 40 } });
});
test('the report is read again on a new day, after three hours, or when it never came', () => {
  assert.equal(shareFrom(prior, list, '2026-12-24', now), null);
  assert.equal(shareFrom(prior, list, '2026-12-23', now + 3 * 3600000), null);
  assert.equal(shareFrom({ ...prior, ncShareAt: undefined }, list, '2026-12-23', now), null);
  assert.equal(shareFrom({ ...prior, ncShare: {} }, list, '2026-12-23', now), null);
  assert.equal(shareFrom(prior, null, '2026-12-23', now), null);
});
