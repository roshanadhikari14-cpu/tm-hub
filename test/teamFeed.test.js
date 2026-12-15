// One hub, several teams: each team's files in its own folder, and a team filled from a senior TM's Chrome.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { DATA, inTeam, dataDir, teamId } = require('../lib/paths');
const L = require('../lib/lighthouse');

test('each team has its own data folder; the main team keeps the old one', async () => {
  assert.equal(dataDir(), DATA);
  assert.equal(teamId(), 'main');
  await inTeam('dibya', async () => {
    await new Promise((r) => setTimeout(r, 5)); // still the same team after waiting
    assert.equal(teamId(), 'dibya');
    assert.equal(dataDir(), path.join(DATA, 'teams', 'dibya'));
  });
  assert.equal(inTeam('../evil', () => dataDir()), DATA); // odd names fall back to the main team
});

test('a Chrome-fed team asks for what it lacks, round by round, until its data is complete', async (t) => {
  const id = 'feedtest';
  t.after(() => fs.rmSync(path.join(DATA, 'teams', id), { recursive: true, force: true }));
  const team = [{ name: 'Made Up', lighthouseName: 'Made Up', email: 'm@example.com', tmId: 1 }];
  await inTeam(id, async () => {
    const answers = {};
    let rounds = 0;
    let A = null;
    for (; rounds < 12; rounds++) {
      L.feedBegin(answers);
      A = await L.fetchAll(team).catch(() => null);
      const missing = L.feedEnd();
      if (!missing.length) break;
      for (const p of missing) answers[p] = p.startsWith('student-learning?') ? { data: { students: [] } } : { data: {} };
    }
    assert.ok(rounds > 0 && rounds < 12, `finished in ${rounds} rounds`);
    assert.ok(A && A.date, 'data was built');
    assert.ok(Object.keys(answers).some((p) => p.startsWith('student-learning?tmId=1')), 'asked for the TM’s students');
    assert.ok(fs.existsSync(path.join(DATA, 'teams', id, 'latest.json')), 'saved in the team’s own folder');
  });
  assert.equal(teamId(), 'main');
});
