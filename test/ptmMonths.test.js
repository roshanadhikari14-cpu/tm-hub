const test = require('node:test');
const assert = require('node:assert');
const MO = require('../lib/ptmMonths');
const cyc = (cycle, reportMonth, attended, classes, more) => ({ cycle, reportMonth, attended, classes, punct: 80, focus: 89.6, part: 8, words: 400, sheetsIn: 0, sheetsOf: 5, ...more });
const all = [cyc('1 Sept – 1 Oct', '2026-09', 12, 33), cyc('30 Sept – 30 Oct', '2026-10', 17, 27), cyc('30 Oct – 29 Nov', '2026-11', 17, 25), cyc('23 Nov – 23 Dec', '2026-12', 14, 28, { part: 9 })];

test('each report becomes its own month, with totals added up', () => {
  const m = MO.months(all, [{ subject: 'math', name: 'Decimals', pct: 29, last: '2026-09-25T13:30:00.000Z' }, { subject: 'science', name: 'Magnets', pct: null, last: '2026-12-15T13:30:00.000Z' }]);
  assert.deepEqual(m.rows.map((r) => [r.name, r.pct]), [['September', 36], ['October', 63], ['November', 68], ['December', 50]]);
  assert.deepEqual([m.total.attended, m.total.classes, m.total.pct], [60, 113, 53]);
  assert.equal(m.rows[0].chapters[0].name, 'Decimals');
  assert.equal(m.rows[3].chapters[0].subject, 'Science');
  assert.deepEqual(m.overlap, { a: 'November', b: 'December' });
  assert.match(MO.story(m).join(' '), /highest in <b>November \(68%\)<\/b> and lowest in <b>September \(36%\)/);
  assert.match(MO.lines(m), /September \(1 Sept – 1 Oct\): attended 12 of 33 classes \(36%\)/);
});
test('a range over New Year keeps its order, and one report alone gives no month page', () => {
  const r = MO.range('23 Dec – 22 Jan', '2027-01');
  assert.equal(new Date(r.from).toISOString().slice(0, 10), '2026-12-23');
  assert.equal(new Date(r.to).toISOString().slice(0, 10), '2027-01-22');
  assert.equal(MO.months([all[0]], []), null);
});
