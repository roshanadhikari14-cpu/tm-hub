const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const { dataDir, inTeam } = require('../lib/paths');
const R = require('../lib/ptmRemarks');
const TEAM = 'test-remarks'; // a made-up team's own folder, so the real remarks are never touched
const inTest = (fn) => () => inTeam(TEAM, fn);
test.after(() => fs.rmSync(dataDir(TEAM), { recursive: true, force: true }));

test('the TM remark and the automatic one are both kept, whichever comes first', inTest(() => {
  R.set('a', 'by hand', 'Preety', { tm: 'Preety' });
  assert.equal(R.setAuto('a', 'x'.repeat(3500)).auto.text.length, 3500); // a full report's action plan is not cut off
  R.setAuto('a', 'auto 2');
  R.setAuto('b', 'auto b', { tm: 'Dhiraj' });
  assert.equal(R.own(R.load().b), null);
  R.set('b', 'hand b', 'Dhiraj', { tm: 'Dhiraj' });
  R.set('b', 'hand b2', 'Dhiraj', { tm: 'Dhiraj' });
  const db = R.load();
  assert.deepStrictEqual([db.a.text, db.a.by, db.a.auto.text], ['by hand', 'Preety', 'auto 2']);
  assert.deepStrictEqual([db.b.text, db.b.auto.text], ['hand b2', 'auto b']);
}));

test('taking out the TM remark leaves the automatic one', inTest(() => {
  R.set('b', '', 'Dhiraj');
  const b = R.load().b;
  assert.deepStrictEqual([b.text, b.by, b.auto], ['auto b', R.AUTO, undefined]);
  R.set('c', 'x', 'P');
  assert.equal(R.set('c', '', 'P'), null);
}));
