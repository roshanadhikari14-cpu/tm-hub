const test = require('node:test');
const assert = require('node:assert');
const NB = require('../lib/ptmNotebook');
const GM = require('../lib/gemini');
const PR = require('../lib/ptmReport');

test('sums are worked out again: a wrong one is caught, letters and words are left alone', () => {
  assert.ok(Math.abs(NB.value('6000 × (1 + 10/100)²') - 7260) < 0.01);
  assert.equal(NB.value('Rs. 30,000 ÷ 2'), 15000);
  assert.equal(NB.value('3x + 5'), null);
  assert.equal(NB.sumsRight(['75 − 36 = 39', 'y = 39 − 19 = 20', 'Gain = 507']), true);
  assert.equal(NB.sumsRight(['75 − 36 = 40']), false);
  assert.equal(NB.sumsRight(['22/7 ≈ 3.14']), true);
});

test('practice: the answer must equal its sum; at most 3 Maths and 1 Science', () => {
  const m = (a, calc) => ({ subject: 'Maths', q: 'q', a, calc });
  const s = { subject: 'Science', q: 'q', a: 'points', calc: '' };
  const out = NB.goodPractice([s, m('13', '39/3'), m('12', '39/3'), m('5', 'x+1'), m('Rs 1,200', '600*2'), m('4', '2+2'), m('6', '3+3'), s]);
  assert.deepEqual(out.map((x) => x.a), ['13', 'Rs 1,200', '4', 'points']);
});

const cand = (id, photo, status = 'MISTAKE IN STEPS') => ({ id, subject: id[0] === 'M' ? 'Maths' : 'Science', chapters: 'C', date: '2026-12-01', status, text: 'note ' + id, photo });
const mk = (photo, kind, steps = ['1 + 1 = 2']) => ({ photo, kind, title: 't', question: 'q', wrote: 'w', what: 'x', steps, tip: 'y' });

test('mistakes: Maths first, slips first, one per photo, none without a photo or with a wrong sum', () => {
  const c = [cand('M1.1', 'a'), cand('Mc1.1', 'a'), cand('M1.2', 'b'), cand('M1.3', ''), cand('M1.4', 'd'), cand('S1.1', 'e')];
  const out = NB.pickMistakes([mk('S1.1', 'points'), mk('M1.1', 'method'), mk('M1.2', 'slip'), mk('Mc1.1', 'step'), mk('M1.3', 'slip'), mk('M1.4', 'slip', ['2 + 2 = 5']), mk('X', 'slip')], c);
  assert.deepEqual(out.map((m) => m.photo), ['M1.2', 'Mc1.1', 'S1.1']);
  assert.equal(NB.pattern(c, []).total, 5);
});

test('a mistake the second model does not agree with never reaches the report', async (t) => {
  const { askJson, key } = GM;
  t.after(() => Object.assign(GM, { askJson, key }));
  GM.key = () => 'k';
  const ctx = { student: { id: 1, name: 'Asha Rao', grade: '8', school: 'S', tm: 'T' }, plan: [], syllabus: {}, exams: [], meetings: [], evals: [], examReports: [], chapterReports: [] };
  const base = new Proxy({ mistakes: [mk('M1.1', 'slip'), mk('M1.2', 'slip')], kinds: [], practice: [{ subject: 'Maths', q: 'q1', a: '4', calc: '2+2' }, { subject: 'Maths', q: 'q2', a: '6', calc: '3+3' }] }, { get: (o, k) => (k in o ? o[k] : typeof k === 'string' ? [] : undefined) });
  const calls = [];
  GM.askJson = async (o) => {
    calls.push(o);
    if (calls.length === 1) return { data: base, model: GM.STRONG[0] };
    return { data: { mistakes: [{ photo: 'M1.1', ok: false }, { photo: 'M1.2', ok: true }], practice: [{ n: 1, ok: true }, { n: 2, ok: false }] }, model: 'x' };
  };
  const { plan } = await PR.write(ctx, '', [cand('M1.1', 'a'), cand('M1.2', 'b')], 'January 2027', []);
  assert.deepEqual(plan.mistakes.map((m) => m.photo), ['M1.2']);
  assert.deepEqual(plan.practice.map((p) => p.q), ['q1']);
  assert.notEqual(calls[1].models[0], GM.STRONG[0]); // another model checks
});

test('a slow model does not hold the report up: the next one is asked and the first good answer wins', async () => {
  const ok = (v) => ({ ok: true, status: 200, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(v) }] } }] }) });
  let dropped = false;
  const fetchImpl = (u, { signal }) => (u.includes('slow') ? new Promise((_, no) => signal.addEventListener('abort', () => ((dropped = true), no(signal.reason)))) : Promise.resolve(ok({ a: 1 })));
  const t = Date.now();
  const out = await GM.askJson({ system: '', parts: ['x'], models: ['slow', 'fast'], hedge: 30, timeout: 5000, apiKey: 'k', fetchImpl });
  assert.equal(out.model, 'fast');
  assert.ok(Date.now() - t < 1000 && dropped);
});
