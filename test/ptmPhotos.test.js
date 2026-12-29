const test = require('node:test');
const assert = require('node:assert');
const GM = require('../lib/gemini');
const PR = require('../lib/ptmReport');

const ctx = { student: { id: 1, name: 'Asha Rao', grade: '8', school: 'S', tm: 'T' }, plan: [], syllabus: {}, exams: [], meetings: [], evals: [], examReports: [], chapterReports: [] };
const cand = (id, photo) => ({ id, subject: 'Maths', date: '2026-12-01', status: 'CONCEPT NOT CLEAR', text: 'note ' + id, photo });

test('a candidate without a photo never sends Gemini an empty image, and when Gemini cannot write the report it still comes, without AI', async (t) => {
  const { askJson, key } = GM;
  t.after(() => Object.assign(GM, { askJson, key }));
  GM.key = () => 'k';
  let parts;
  GM.askJson = async (o) => {
    parts = o.parts;
    throw Object.assign(new Error('Gemini refused the request.'), { stop: true });
  };
  const out = await PR.write(ctx, '', [cand('M1.1', 'AAAA'), cand('M1.2', '')], 'January 2027', []);
  assert.equal(out.usage.auto, true);
  assert.match(out.usage.reason, /could not read/);
  assert.ok(out.plan.hero && out.plan.goals);
  assert.deepEqual(parts.filter((p) => p.inlineData).map((p) => p.inlineData.data), ['AAAA']);
  assert.ok(parts.some((p) => typeof p === 'string' && p.includes('note M1.2')));
});

test('without AI: a right answer is never shown as a mistake, and a mistake says what was missing', () => {
  const sci = (id, text) => ({ ...cand(id, 'A' + id), subject: 'Science', status: 'PARTIALLY UNDERSTOOD', type: 'Mixtures', text });
  const right = sci('S1.1', 'Q1 · Mixtures PARTIALLY UNDERSTOOD Knowledge Accuracy Accurate AI-Powered The student correctly defines a pure substance and explains milk. BLOOM\'S ASSESSMENT x ANSWER QUALITY Marks: Aligned All points are covered. Structure: Structured');
  const short = sci('S1.2', 'Q2 · Mixtures PARTIALLY UNDERSTOOD Knowledge Accuracy Inaccurate AI-Powered The student correctly states that air shares properties with its gases. BLOOM\'S ASSESSMENT x ANSWER QUALITY Marks: Under-elaborated The response omits variable composition and physical separation. Structure: Structured');
  const { plan } = require('../lib/ptmAuto').write(ctx, '', [right, short], 'January 2027');
  assert.deepEqual(plan.mistakes.map((m) => m.photo), ['S1.2']);
  assert.match(plan.mistakes[0].what, /omits variable composition/);
});

test('the overall limit ends the wait when every model hangs', async () => {
  const fetchImpl = (u, { signal }) => new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason)));
  const at = Date.now();
  await assert.rejects(GM.askJson({ system: '', parts: ['x'], models: ['a', 'b'], rounds: 3, wait: 1, hedge: 20, total: 120, timeout: 60000, apiKey: 'k', fetchImpl }), /No free Gemini model/);
  assert.ok(Date.now() - at < 2000);
});
test('a busy model is asked again while a slow one thinks, one with no free limit left is not', async () => {
  const good = { ok: true, status: 200, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"a":1}' }] } }] }) };
  const no = (status) => ({ ok: false, status, json: async () => ({ error: { message: 'no' } }) });
  const asked = [];
  const fetchImpl = async (u, { signal }) => {
    const m = /models\/(\w+)/.exec(u)[1];
    asked.push(m);
    if (m === 'slow') return new Promise((_, stop) => signal.addEventListener('abort', () => stop(signal.reason)));
    if (m === 'used') return no(429);
    return asked.filter((x) => x === 'busy').length > 1 ? good : no(503);
  };
  const out = await GM.askJson({ system: '', parts: ['x'], models: ['used', 'busy', 'slow'], hedge: 10, again: 30, timeout: 3000, apiKey: 'k', fetchImpl });
  assert.equal(out.model, 'busy');
  assert.deepStrictEqual(asked, ['used', 'busy', 'slow', 'busy']);
});
test('no model has a free limit left: it says so at once', async () => {
  const at = Date.now();
  await assert.rejects(GM.askJson({ system: '', parts: ['x'], models: ['a', 'b'], rounds: 3, wait: 5000, apiKey: 'k', fetchImpl: async () => ({ ok: false, status: 429, json: async () => ({}) }) }), /429/);
  assert.ok(Date.now() - at < 1000);
});
