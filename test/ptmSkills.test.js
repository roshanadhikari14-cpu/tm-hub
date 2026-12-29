const test = require('node:test');
const assert = require('node:assert');
const K = require('../lib/ptmSkills');
const CH = require('../lib/ptmChapters');
const Page = require('../lib/ptmSkillsPage');
const PR = require('../lib/ptmReport');

// a made-up Maths chapter report, laid out as Lighthouse prints it
const maths = [
  ['M AT H E M AT I C S · C H A P T E R R E P O R T', 'C H A P T E R J O U R N E Y', '0%', '25%', '50%', '75%', '100%', '50%', 'Evaluation', '11 Dec', '26 Dec (Ab)', 'Improvement Class', '12 Dec (Ab)', 'M I S S E D S E S S I O N S', 'Across the chapter, Asha has mastered 2 of 4 question categories.', '2 more focused classes will help Asha.', 'UPRIO · Chapter Report Asha'],
  ['Q U E S T I O N CAT E G O R I E S — T I M E L I N E', 'Question Category', 'Evaluation', '11 Dec', 'Problems on Finding the Area of', 'Squares', 'CU', 'Word Problems on Simple Equations -', 'Legs and Heads', 'UMIS', 'UPRIO · Chapter Report Asha'],
  ['Question Category', 'Evaluation', '11 Dec', 'Problems on Drawing Nets CNC', 'Problems on Shadows CNS', 'Question Categories in this Chapter'],
  ['Question Category 1 of 4: Problems on Finding the Area of', 'Squares', 'Find the area of a square of side 4 cm.', 'STATUS: COMPLETELY UNDERSTOOD', 'STEPS', 'Square the side'],
  ['Question Category 2 of 4: Word Problems on Simple Equations -', 'Legs and Heads', 'STATUS: UNDERSTOOD WITH MISTAKE IN STEPS'],
  ['Question Category 3 of 4: Problems on Drawing Nets', 'Draw the net of a cube.', 'STATUS: CONCEPT NOT CLEAR', 'CONCEPTUAL EVALUATION', 'Incorrect Process Followed', 'The student drew five faces instead of six.', 'Primary gap: One face left out', 'STEPS', 'Count the faces', 'Draw each face so that', 'it touches the next', 'The student left one out.'],
  ['Question Category 3 of 4: Problems on Drawing Nets', 'Check that it folds'],
  ['Question Category 4 of 4: Problems on Shadows', 'STATUS: NOT ATTEMPTED'],
];
const monthly = ['--- page 1', '1 Where Asha stands today UPRIO reports, 28 Nov – 28 Dec', '--- page 2', 'S C I E N C E · C H A P T E R R E P O R T', 'Keeping Time with the Skies', 'Asha Rao · Grade 8 · 7 Dec to 18 Dec', 'ORAL TEST QUESTIONS KEY POINTS COVERED CLEAR ORDER WORDS SPOKEN', '7 Dec 6 70% 72% 375', '18 Dec 6 42% 47% 343', '2 Topics asked aloud latest result, and the first where a topic was asked again', 'Calendars', 'No answer provided', 'Not said', 'Moon and Its Different Phases', 'Used a good example · asked in 2 tests', 'Key points 58% on 7 Dec › 67% on 18 Dec', 'Partly › Partly', 'Artificial Satellites', 'Stated the orbit correctly', 'Understood', '1 more topic, also understood: Solar eclipse.', '3 Written answers', 'What the answers showed', 'Moon and Its Phases Missed the test', 'What Asha does well'].join('\n');
const read = () => {
  const item = { subject: 'math', name: 'Shapes', first: '2026-12-03T12:00:00Z', last: '2026-12-26T12:00:00Z', taught: 4, mastered: 2, pct: 50 };
  const parsed = CH.parse(item, maths);
  return { ...item, parsed, skills: { maths: K.mathsSkills(maths, parsed.cats), events: K.mathsEvents(maths) } };
};
const ctx = { student: { id: 1, name: 'Asha Rao', grade: '8', school: 'S', tm: 'T' }, window: '30', plan: [], exams: [], meetings: [], syllabus: { Maths: { exam: 'Annual exam', date: '2027-02-12', status: 'tentative', chapters: [{ name: 'Shapes', status: 'completed' }, { name: 'Algebra', status: 'next' }] } } };
const build = (cands = [], ch = [read()], today = '2026-12-29') => K.build(ctx, monthly, cands, ch, 'January 2027', today);

test('every skill of a chapter is named with its status, also across a page break, a "-" at a line end and a repeated heading', () => {
  const c = read();
  assert.deepEqual(c.skills.maths.map((s) => [s.name, s.status]), [['Problems on Finding the Area of Squares', 'ok'], ['Word Problems on Simple Equations - Legs and Heads', 'slip'], ['Problems on Drawing Nets', 'gap'], ['Problems on Shadows', 'untested']]);
  const net = c.skills.maths[2];
  assert.equal(net.question, 'Draw the net of a cube.');
  assert.equal(net.gap, 'One face left out');
  assert.deepEqual(net.steps.slice(0, 2), ['Count the faces', 'Draw each face so that it touches the next']);
  assert.ok(!net.steps.join().includes('student'));
});

test('the report counts learnt, needs work and not tested, and says which tests were missed', () => {
  const R = build();
  const m = R.chapters.find((c) => c.name === 'Shapes');
  assert.deepEqual([m.taught, m.learnt, m.gaps, m.untested, m.missed.length], [4, 2, 1, 1, 2]);
  const s = R.chapters.find((c) => c.subject === 'Science');
  // the same topic under two names counts once
  assert.deepEqual([s.taught, s.learnt, s.gaps], [4, 2, 2]);
  assert.deepEqual(s.events.map((e) => e.pct), [70, 42]);
  assert.deepEqual([R.totals.chapters, R.totals.taught, R.totals.learnt, R.totals.left], [2, 8, 4, 4]);
  assert.match(R.talk.map((t) => t.d).join(' '), /missed 1 test and 1 improvement class.*12 Dec, 26 Dec/);
  assert.deepEqual(R.exam[0].rows.map((r) => r.todo), ['Work on 1 skill, then test 1 more', 'To be taught']);
  assert.equal(R.plan.find((p) => p.chapter === 'Shapes').classes, 2);
});

test('a praised answer is not a mistake; a real one keeps its photo, note and steps', () => {
  const c = (id, type, note, extra = {}) => ({ id, subject: 'Maths', chapters: 'Shapes', date: '2026-12-11', status: 'CONCEPT NOT CLEAR', type, photo: 'here', text: `Q1 · ${type} CONCEPT NOT CLEAR AI-Powered ${note}`, ...extra });
  const good = c('S1', 'Pure Substances', '', { subject: 'Science', status: 'PARTIALLY UNDERSTOOD', text: 'Q9 · Pure Substances PARTIALLY UNDERSTOOD Knowledge Accuracy Accurate AI-Powered The student covers all parts of the question fully. BLOOM' });
  const R = build([good, c('M1', 'Problems on Drawing Nets', 'The student drew five faces (5^n) instead of six. Primary Gap: One face left out..')]);
  assert.deepEqual(R.mistakes.map((m) => m.photo), ['M1']);
  assert.match(R.mistakes[0].what, /\(5ⁿ\) instead of six/);
  assert.ok(!/\.\./.test(R.mistakes[0].what));
  const html = Page.html(ctx, R, { M1: 'AAAA' });
  assert.match(html, /data:image\/jpeg;base64,AAAA/);
  assert.match(html, /Legs and Heads/);
  assert.ok(!/undefined|NaN|\[object/.test(html));
});

test('a month without a new chapter shows the latest ones and says so', () => {
  const R = K.build(ctx, '', [], [read()], 'March 2027', '2027-03-01');
  assert.ok(R.older && R.chapters.length === 1);
  assert.match(Page.html(ctx, R), /No new chapter was taught/);
  assert.equal(K.build(ctx, '', [], [], 'March 2027').chapters.length, 0);
});

test('wrong multiple-choice answers come with the right one', () => {
  const p = [['MCQ Performance', 'Evaluation · 24 Nov', '1', 'Why do droplets form?', 'Answered: The glass leaks · Correct answer: Vapour', 'condenses', '\u0000 Wrong', '2', 'What is ice?', 'Answered: Solid water', '\u0000 Correct', '3', 'What cools a pot?', 'Answered: N/A · Correct answer: Evaporation', '\u0000 Wrong', 'UPRIO · x']];
  const w = K.scienceSkills(p).wrong;
  assert.deepEqual(w.map((x) => [x.question, x.wrote, x.right, x.date]), [['Why do droplets form?', 'The glass leaks', 'Vapour condenses', '24 Nov'], ['What cools a pot?', '', 'Evaporation', '24 Nov']]);
});

test('the website report asks no AI', () => {
  const GM = require('../lib/gemini');
  const { askJson } = GM;
  GM.askJson = () => assert.fail('AI was asked');
  try {
    const w = PR.skills(ctx, monthly, [], 'January 2027', [read()]);
    assert.ok(w.plan.skillsReport && w.plan.chapters.length);
  } finally {
    GM.askJson = askJson;
  }
});

test('the standard plan keeps its cards, and lists the silly mistakes by kind', () => {
  const cand = { id: 'M9', type: 'Word Problems on Simple Equations - Legs and Heads', subject: 'Maths', chapters: 'Shapes', date: '2026-12-11', status: 'UNDERSTANDS CONCEPT, MISTAKE IN STEPS', text: 'Q1 · Legs AI-Powered The student added 12 and 9 wrongly. Primary Gap: Arithmetic error in the last addition. Apply' };
  const concept = { ...cand, id: 'M8', type: 'Problems on Drawing Nets', status: 'CONCEPT NOT CLEAR' };
  const R = build([cand, concept]);
  assert.equal(R.silly.n, 1); // an unclear concept is not a silly mistake
  assert.equal(R.silly.rows[0].kind, 'Calculation slip');
  assert.equal(R.stats.length, 4);
  const html = Page.html(ctx, R);
  for (const x of ['Personal Learning Plan', 'Attendance', 'Focus in class', 'Participation', 'Practice sheets', 'Silly mistakes', 'Calculation slip', 'Support we need from home']) assert.ok(html.includes(x), x);
  assert.ok(!/undefined|NaN|\[object/.test(html));
});

test('formula code, remarks and lost numbers do not reach the page', () => {
  assert.equal(Page.tidy('area of 4950text{ m}⁽²⁾ here'), 'area of 4950 m² here');
  assert.equal(Page.stepOnly('Simplify to find the Required Area incorrectly added 1350 inside'), 'Simplify to find the Required Area');
  assert.equal(Page.whole('The diameter is approximately km and'), '');
  assert.equal(Page.whole('The radius is 21 m. Find the area.'), 'The radius is 21 m. Find the area.');
});

test('every shorter level shows no more than the one before', () => {
  const n = (k) => Page.LEVELS.map((l) => l[k]);
  for (const k of ['chapters', 'left', 'photos', 'also', 'mcqs']) assert.deepEqual(n(k), [...n(k)].sort((a, b) => b - a), k);
  assert.equal(Page.MAX_PAGES, 4);
});
