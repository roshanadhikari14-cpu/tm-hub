const test = require('node:test');
const assert = require('node:assert');
const { build } = require('../lib/model');

const team = [{ name: 'Asha Rao', email: 'a@x.com' }, { name: 'Bela Das', email: 'b@x.com' }];
const cfg = { talkTargetMin: 90, slots: { progress: '17:00', closure: '20:00' } };
const board = (date, chapterOwners) => {
  const A = { date, prevDate: date, workDay: {}, workPrevDay: {}, workWeek: {}, evalList: [], liftList: [], missingChapters: [], chapterOwners, health: [], onboarding: [], pcf: [], tickets: { all: [], today: [], overdue: [] }, nc15: [], ptm: [], process: {}, students: {} };
  return build(A, team, cfg, 'progress').rows.map((r) => r.perf);
};
const listed = { 'Asha Rao': { tmId: 1, batches: 50, missing: 0 } };

// 27 Dec 2026 is a Sunday (week score), 23 Dec a past Wednesday (day score)
for (const [kind, date] of [['week', '2026-12-27'], ['day', '2026-12-23']]) {
  test(`${kind} score leaves out chapters and approvals when Lighthouse lists no batches for the TM`, () => {
    const [asha, bela] = board(date, listed);
    assert.equal(asha.metrics.chapters.value, 100);
    assert.equal(asha.metrics.approvals.value, 100);
    assert.equal(bela.noBatches, true);
    assert.equal(bela.metrics.chapters.value, null);
    assert.equal(bela.metrics.approvals.value, null);
    assert.ok(bela.score < asha.score, 'no free marks'); // all else is equal
  });

  test(`${kind} score is unchanged when the batch list did not load at all`, () => {
    const [asha, bela] = board(date, {});
    assert.equal(bela.noBatches, false);
    assert.equal(bela.metrics.chapters.value, 100);
    assert.equal(bela.score, asha.score);
  });
}
