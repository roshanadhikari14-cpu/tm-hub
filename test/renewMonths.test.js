const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

// keep the test out of the real data folder
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'renew-months-'));
require.cache[require.resolve('../lib/paths')] = { id: 'paths', filename: 'paths', loaded: true, exports: { DATA, CLOUD: false, MAIN: 'main', teamId: () => 'other', dataDir: () => DATA, inTeam: (id, fn) => fn() } };
const R = require('../lib/renewState');
test.after(() => fs.rmSync(DATA, { recursive: true, force: true }));

// made-up students only
const dec = { at: '2026-12-21T05:00:00Z', source: 'Vantage · Renewal Discussion · December 2026', rows: [{ id: '1', name: 'A', due: '2026-12-02', vstatus: 'Renewed' }, { id: '2', name: 'B', due: '2026-12-02', vstatus: 'Pending' }] };
const jan = { at: '2027-01-02T05:00:00Z', source: 'Vantage · Renewal Discussion · January 2027', rows: [{ id: '3', name: 'C', due: '2027-01-02', vstatus: 'Pending' }] };

test('each month is kept on its own and listed newest first', () => {
  assert.equal(R.monthKey(dec), '2026-12');
  assert.equal(R.monthName('2027-01'), 'January 2027');
  assert.equal(R.keepMonth(dec), '2026-12');
  fs.writeFileSync(path.join(DATA, 'renewal-list.json'), JSON.stringify(jan));
  R.keepMonth(jan);
  assert.deepStrictEqual(R.months().map((m) => m.key), ['2027-01', '2026-12']);
  // December stays exactly as it was, with its renewed marks
  const d = R.loadMonth('2026-12');
  assert.deepStrictEqual(d.rows.map((r) => r.id), ['1', '2']);
  assert.deepStrictEqual(R.marks(d), { 1: 'renewed', 2: 'pending' });
  assert.equal(R.loadMonth('../renewal-list'), null); // only real month names are read
});
