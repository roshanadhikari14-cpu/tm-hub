const test = require('node:test');
const assert = require('node:assert');
const { buildMap, longTalk, LONG_SECONDS } = require('../lib/lastCalls');

// made-up students only
const call = (a, sec, s = 1) => ({ s, a, sec, inc: false, tm: 'TM One' });

test('the last call and the last call of 4 min 30 sec or more are kept apart', () => {
  assert.equal(LONG_SECONDS, 270);
  const map = buildMap({
    '2026-12-01': [call('2026-12-01T10:00:00Z', 400), call('2026-12-01T11:00:00Z', 270, 2)],
    '2026-12-02': [call('2026-12-02T10:00:00Z', 269), call('2026-12-02T09:00:00Z', 30, 3)],
  });
  assert.deepStrictEqual([map[1].at, map[1].seconds], ['2026-12-02T10:00:00Z', 269]);
  assert.deepStrictEqual(map[1].long, { at: '2026-12-01T10:00:00Z', seconds: 400 });
  assert.deepStrictEqual(map[2].long, { at: '2026-12-01T11:00:00Z', seconds: 270 }); // exactly 4:30 counts
  assert.equal(map[3].long, null);
});
test('a PTM of more than 4 minutes counts like a long call', () => {
  const old = { at: '2026-12-01T10:00:00Z', seconds: 400 };
  const ptm = (date, minutes) => ({ date, minutes });
  assert.deepStrictEqual(longTalk(null, [ptm('2026-12-02', 27)]), { ptm: true, at: '2026-12-02T12:00:00+05:30', seconds: 1620 });
  assert.equal(longTalk(old, [ptm('2026-12-03', 5)]).seconds, 300); // the later PTM wins
  assert.equal(longTalk(old, [ptm('2026-11-20', 27)]), old); // the later call wins
  assert.equal(longTalk(old, [ptm('2026-12-01', 27)]), old); // same day: the call
  assert.equal(longTalk(null, [ptm('2026-12-02', 4), ptm('2026-12-03', null)]), null);
  assert.equal(longTalk(null, undefined), null);
});
test('of two long calls the later one is shown', () => {
  const map = buildMap({ '2026-12-01': [call('2026-12-01T12:00:00Z', 300), call('2026-12-01T09:00:00Z', 900)] });
  assert.equal(map[1].long.seconds, 300);
});
