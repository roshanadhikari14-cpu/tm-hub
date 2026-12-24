const test = require('node:test');
const assert = require('node:assert');
const GM = require('../lib/gemini');
const PR = require('../lib/ptmReport');

const ctx = { student: { id: 1, name: 'Asha Rao', grade: '8', school: 'S', tm: 'T' }, plan: [], syllabus: {}, exams: [], meetings: [], evals: [], examReports: [], chapterReports: [] };
const cand = (id, photo) => ({ id, subject: 'Maths', date: '2026-12-01', status: 'CONCEPT NOT CLEAR', text: 'note ' + id, photo });

test('a candidate without a photo never sends Gemini an empty image, and a refusal is not called busy', async (t) => {
  const { askJson, key } = GM;
  t.after(() => Object.assign(GM, { askJson, key }));
  GM.key = () => 'k';
  let parts;
  GM.askJson = async (o) => {
    parts = o.parts;
    throw Object.assign(new Error('Gemini refused the request.'), { stop: true });
  };
  await assert.rejects(PR.write(ctx, '', [cand('M1.1', 'AAAA'), cand('M1.2', '')], 'January 2027', []), (e) => /could not read/.test(e.message) && !/busy/.test(e.message));
  assert.deepEqual(parts.filter((p) => p.inlineData).map((p) => p.inlineData.data), ['AAAA']);
  assert.ok(parts.some((p) => typeof p === 'string' && p.includes('note M1.2')));
});
