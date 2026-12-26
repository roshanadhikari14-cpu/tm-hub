const test = require('node:test');
const assert = require('node:assert');
const A = require('../lib/aiText');
const says = (data) => async (o) => ((says.last = o), { data });

test('a cleaned remark keeps every number, or it is not used', async () => {
  const raw = 'mother bola maths me 21/30 aaya, 5 january tak chapter 4 khatam karna h';
  assert.equal(await A.polish(raw, says({ text: 'Mother said he got 21/30. Finish chapter 4 by 5 January.' })), 'Mother said he got 21/30. Finish chapter 4 by 5 January.');
  await assert.rejects(A.polish(raw, says({ text: 'He got 22/30. Finish chapter 4 by 5 January.' })), /changed a number/);
  await assert.rejects(A.polish(raw, says({ text: 'He got 21/30 in maths.' })), /changed a number/);
  await assert.rejects(A.polish('ok', says({ text: 'x' })), /few words/);
});
test('points that came on one line are put on their own lines', async () => {
  assert.equal(await A.polish('mother spoke, happy with class', says({ text: '- Spoke with the mother. - She is happy.' })), '- Spoke with the mother.\n- She is happy.');
});
test('phone numbers and mail addresses never go to Gemini', async () => {
  await assert.rejects(A.polish('father number 98765 43210 call him', says({ text: 'x' })), /phone number/);
  const m = A.material({ name: 'Asha Rao', reviews: [{ at: '2026-12-01', rating: 3, notes: 'Asha was late. Call +91 9876543210 or a@b.com', rubric: [], action: '' }], remarks: [] });
  assert.doesNotMatch(m, /Asha|98765|a@b/);
  assert.match(m, /the tutor was late/);
});
test('no written feedback, no summary; a new review makes a new one', () => {
  const r = (notes) => A.material({ name: 'X', reviews: [{ at: '2026-12-01', rating: 3, notes, rubric: [], action: '' }], remarks: [] });
  assert.equal(r(''), '');
  assert.notEqual(A.keyOf(r('good pace')), A.keyOf(r('slow pace')));
});
test('when Gemini fails the person gets a plain message', async () => {
  await assert.rejects(A.polish('long enough note', async () => { throw new Error('No free Gemini model answered. Last: 429'); }), /Gemini is busy/);
});
