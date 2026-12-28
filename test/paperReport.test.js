const test = require('node:test');
const assert = require('node:assert');
const R = require('../lib/paperReport');

// made-up paper
const q = (o) => ({
  no: '1', title: 'Area of a sector', topic: 'Mensuration', got: 0, max: 1, losses: [{ kind: 'concept', marks: 1, what: 'Formula not known.' }],
  question: ['Find the area of the sector. [1]', '(A) lr/2 <x>'], mistake: 'Stopped early.', better: 'Multiply by r².', solution: ['Area = {lr|2}', 'ANS: (D)'], answer: [{ page: 'ans-01', box: [0, 0, 1, 0.5] }], ...o,
});
const analysis = (o) => ({
  test: 'Unit Test', subject: 'Maths', maxMarks: 6, marksFrom: 'teacher', summary: 'Did well.', strengths: ['Graphs'], workOn: ['Proofs'],
  questions: [q(), q({ no: '2', topic: 'Graphs', got: 5, max: 5, losses: [], title: 'Graph' })],
  topics: [{ name: 'Mensuration', advice: 'Practise sectors.' }, { name: 'Graphs', advice: 'Keep it up.' }],
  practice: [{ topic: 'Mensuration', question: 'Find the area.', answer: '12' }], checks: [], verify: [], ...o,
});
const pages = ['qp-01', 'ans-01'];

test('a complete analysis passes', () => {
  assert.deepStrictEqual(R.validate(analysis(), pages), []);
});
test('arithmetic and references are checked', () => {
  const bad = R.validate(analysis({ maxMarks: 10 }), pages);
  assert.match(bad.join(), /add up to 6, not 10/);
  assert.match(R.validate(analysis({ questions: [q({ got: 2 })], maxMarks: 1 }), pages).join(), /more marks than the maximum/);
  assert.match(R.validate(analysis({ questions: [q({ answer: [{ page: 'ans-09', box: [0, 0, 1, 1] }] })], maxMarks: 1 }), pages).join(), /ans-09/);
  assert.match(R.validate(analysis({ questions: [q({ answer: [{ page: 'ans-01', box: [0, 0.6, 1, 0.5] }] })], maxMarks: 1 }), pages).join(), /box/);
  assert.match(R.validate({ questions: [] }, pages).join(), /summary/);
});
test('totals, topics and kinds of mistake are worked out from the questions', () => {
  const s = R.stats(analysis());
  assert.deepStrictEqual([s.got, s.max, s.lost, s.percent], [5, 6, 1, 83]);
  assert.deepStrictEqual(s.topics.map((t) => [t.name, t.got, t.max, t.priority]), [['Mensuration', 0, 1, 'Priority 1'], ['Graphs', 5, 5, 'Maintain']]);
  assert.deepStrictEqual(s.kinds.map((k) => [k.kind, k.lost, k.items.map((i) => i.q)]), [['concept', 1, ['Q1']], ['silly', 0, []], ['calculation', 0, []]]);
});
test('every lost mark is put under one of the three kinds', () => {
  const one = (o) => R.validate(analysis({ questions: [q(o)], maxMarks: 1 }), pages).join();
  assert.match(one({ losses: [] }), /losses/);
  assert.match(one({ losses: [{ kind: 'careless', marks: 1, what: 'x' }] }), /concept, silly or calculation/);
  assert.match(one({ losses: [{ kind: 'silly', marks: 0.5, what: 'x' }] }), /add up to 0.5, but 1/);
  assert.match(one({ losses: [{ kind: 'silly', marks: 1, what: '' }] }), /what/);
  // a slip that cost no marks can still be noted
  assert.equal(one({ got: 1, losses: [{ kind: 'calculation', marks: 0, what: 'Rounded early.' }] }), '');
});
test('solution lines: fractions and final answers', () => {
  assert.match(R.solutionLine('Area = {lr|2} <x>'), /class="f"><span>lr<\/span><span>2<\/span>.*&lt;x&gt;/);
  assert.match(R.solutionLine('ANS: 12 cm'), /class="ans">12 cm</);
  assert.match(R.solutionLine('# Method 2'), /class="h">Method 2</);
});
test('the chosen option is written first, above the reason', () => {
  const solved = (solution) => R.html(analysis({ questions: [q({ solution })], maxMarks: 1 }), { student: 'S' }, {}, 'd').split('class="fit">')[1];
  const at = (html, text) => html.indexOf(text);
  const choice = solved(['Because of this.', 'ANS: (b) 30 cm']);
  assert.ok(at(choice, '(b) 30 cm') < at(choice, 'Because of this.'));
  // a worked-out result stays at the end of the working
  const sum = solved(['Add the sides.', 'ANS: 12 cm']);
  assert.ok(at(sum, 'Add the sides.') < at(sum, '12 cm'));
});
test('each question is printed with its wording', () => {
  assert.match(R.validate(analysis({ questions: [q({ question: [] })], maxMarks: 1 }), pages).join(), /"question"/);
  const html = R.html(analysis(), { student: 'S' }, {}, 'd');
  assert.match(html, /Find the area of the sector\. \[1\]/);
  assert.match(html, /\(A\) lr\/2 &lt;x&gt;/);
});
test('the model solution is numbered as an answer, not a question', () => {
  const html = R.html(analysis(), { student: 'S' }, {}, 'd');
  assert.match(html, /<span class="no">Ans 1\.<\/span>/);
  assert.doesNotMatch(html, /<span class="no">Q/);
});
test('unclear marks are boxed on the first page', () => {
  assert.match(R.validate(analysis({ verify: undefined }), pages).join(), /"verify"/);
  assert.doesNotMatch(R.html(analysis(), { student: 'S' }, {}, 'd'), /Please verify/);
  const html = R.html(analysis({ verify: ['Q4: the sheet shows 0 <but> the paper shows 1.5.'] }), { student: 'S' }, {}, 'd');
  assert.match(html, /Please verify the marks before sharing/);
  assert.match(html, /Q4: the sheet shows 0 &lt;but&gt;/);
});
test('a long list of mistakes runs on to more pages instead of off the first', () => {
  const many = Array.from({ length: 40 }, (_, i) => q({ no: String(i + 1) }));
  const html = R.html(analysis({ questions: many, maxMarks: 40 }), { student: 'S' }, {}, 'd');
  const sheets = html.split('<section').filter((p) => p.includes('>Mistake analysis<'));
  assert.ok(sheets.length > 1);
  for (const p of sheets) assert.ok((p.match(/Formula not known\./g) || []).length <= 34); // about what a page holds
  assert.equal(sheets.join('').match(/Formula not known\./g).length, 40); // none lost on the way
  assert.match(sheets[1], /Conceptual gaps \(continued\)/);
  // a short list stays on one page
  assert.equal(R.html(analysis(), { student: 'S' }, {}, 'd').split('>Mistake analysis<').length, 2);
});
test('figures: only plain drawing shapes are accepted', () => {
  const ok = '<svg viewBox="0 0 100 90"><path d="M0 0L10 10"/><text x="1" y="2">A</text></svg>';
  assert.equal(R.safeFigure(ok), ok);
  assert.equal(R.safeFigure('<svg viewBox="0 0 1 1"><script>x</script></svg>'), '');
  assert.equal(R.safeFigure('<svg viewBox="0 0 1 1" onload="x()"></svg>'), '');
  assert.equal(R.safeFigure('<svg viewBox="0 0 1 1"><image href="http://x"/></svg>'), '');
  assert.equal(R.safeFigure('<svg viewBox="0 0 1 1"><path d="M0 0" style="x:url(http://a)"/></svg>'), '');
});
test('the report names the student, shows the score and escapes text', () => {
  const html = R.html(analysis({ summary: 'A <b> summary' }), { student: 'Sample Student', grade: '9', school: 'A School' }, { 'ans-01#0,0,1,0.5': 'data:image/jpeg;base64,AA' }, '3 Dec 2026');
  assert.match(html, /Sample Student/);
  assert.match(html, />5\/6</);
  assert.match(html, /A &lt;b&gt; summary/);
  assert.match(html, /data:image\/jpeg;base64,AA/);
  for (const label of [/Conceptual gaps/, /Silly mistakes/, /Calculation mistakes/, /Formula not known\./]) assert.match(html, label);
  assert.doesNotMatch(html, /undefined|NaN/);
  assert.match(R.html(analysis({ marksFrom: 'estimated' }), { student: 'S' }, {}, 'd'), /estimated/i);
});

test('numbered parts sit in the red margin too, sums do not', () => {
  const h = R.solutionHtml(['# 1.', '3 × (+13) = +39; 2 × (-9) = -18', '2. 91 - 1 = 90', 'ANS: 3) Yes', '(4) Total', '(2) × 4 = 8', '1.5 + 2 = 3.5', '7 + 10 = 17 coins']);
  assert.match(h, /<span class="mk">1\.<\/span>3 × \(\+13\)/);
  assert.match(h, /<span class="mk">2\.<\/span>91 - 1 = 90/);
  assert.match(h, /<span class="mk">3\)<\/span><span class="ans">Yes<\/span>/);
  assert.match(h, /<span class="mk">\(4\)<\/span>Total/);
  for (const sum of ['(2) × 4 = 8', '1.5 + 2 = 3.5', '7 + 10 = 17 coins']) assert.ok(h.includes(`<div class="l">${sum}</div>`), sum);
});
test('part and option labels sit in the red margin', () => {
  const h = R.solutionHtml(['# (i)', 'Pattern: 3, 5, 7', 'ANS: (b) -4 - (-2)', '(a) -4 - 2 = -6', '(-2) × 4 = -8', '(ii) n = 20']);
  assert.match(h, /<span class="mk">\(i\)<\/span>Pattern: 3, 5, 7/);
  assert.match(h, /<span class="mk">\(b\)<\/span><span class="ans">-4 - \(-2\)<\/span>/);
  assert.match(h, /<span class="mk">\(a\)<\/span>-4 - 2 = -6/);
  assert.match(h, /<div class="l">\(-2\) × 4 = -8<\/div>/);
  assert.match(h, /<span class="mk">\(ii\)<\/span>n = 20/);
  assert.doesNotMatch(h, /<span class="h"><\/span>/);
});
