const test = require('node:test');
const assert = require('node:assert');
const { noAnswer } = require('../lib/noAnswer');
const { buildMap, trueContact } = require('../lib/lastCalls');

// made-up people only
const no = (summary, seconds = 28) => noAnswer({ summary, seconds });
test('voicemail and other machines are not an answered call', () => {
  assert.ok(no('The call was initiated by UPRIO and forwarded directly to voicemail. No conversation took place between the customer and the representative.'));
  assert.ok(no('The call was forwarded to voicemail as the intended recipient was unavailable. The system prompted the caller to leave a message.', 146));
  assert.ok(no('The call begins with an automated message stating that the intended recipient is unavailable. The representative, TM One, acknowledges this message.'));
  assert.ok(no('The call is interrupted by an automated message stating that the person called is currently on another call. The conversation does not progress beyond this.', 20));
  assert.ok(no('TM One repeatedly asks if they are audible. The customer does not respond during the provided transcript segment.', 31));
  assert.ok(no(null, 12)); // too short, and nothing was said
});
test('a real talk stays, however short', () => {
  assert.ok(!no('TM One from UPRIO called Parent One. Parent One was currently unavailable and requested to speak tomorrow.'));
  assert.ok(!no('The call begins with an automated message that the recipient is unavailable. The customer, Parent One, then attempts to explain a technical issue.', 32));
  assert.ok(!no('The call was initially forwarded to voicemail. The customer, Parent One, called to request an extension for the class.', 54));
  assert.ok(!no('Greetings were exchanged and the class time was confirmed.', 9));
  assert.ok(!no('', 90)); // long, only the summary is missing
});
test('the last answered call is shown, and null when there was only voicemail', () => {
  const c = (s, a, extra) => ({ s, a, sec: 28, inc: false, tm: 'TM One', ...extra });
  const map = buildMap({ '2026-12-01': [c(1, '2026-12-01T10:00:00Z')], '2026-12-02': [c(1, '2026-12-02T10:00:00Z', { no: 1 }), c(2, '2026-12-02T11:00:00Z', { no: 1 })] });
  assert.equal(map[1].at, '2026-12-01T10:00:00Z');
  assert.strictEqual(map[2], null);
  assert.strictEqual(map[3], undefined);
});
test('the last contact of Lighthouse is put right only when nobody answered it', () => {
  const call = { at: '2026-12-01T10:00:00Z' };
  const vm = ['2026-12-05T10:00:00.000Z'];
  assert.deepStrictEqual(trueContact({ lastContact: '2026-12-05T10:00:00Z', contacts30: 3 }, call, vm), { lastContact: call.at, contacts30: 2 });
  assert.equal(trueContact({ lastContact: '2026-12-05T10:00:00Z' }, null, vm).lastContact, null);
  assert.equal(trueContact({ lastContact: '2026-12-06T10:00:00Z' }, call, vm).lastContact, '2026-12-06T10:00:00Z'); // a PTM after it
  assert.equal(trueContact({ lastContact: '2026-11-20T10:00:00Z' }, call).lastContact, call.at); // a call since the last refresh
  assert.equal(trueContact({ lastContact: null }, undefined).lastContact, null);
});
