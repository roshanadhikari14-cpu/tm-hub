const test = require('node:test');
const assert = require('node:assert');
const Mail = require('../lib/paperMail');

// made-up people
const opts = { team: [{ name: 'Tm A', email: 'Tm.A@example.com' }], stm: 'stm@example.com', url: 'https://hub.example', sender: { name: 'Boss Person', title: 'STM' } };
const job = { student: 'Made <Up>', grade: '9', tm: 'Tm A', subject: 'Maths', test: 'Unit 1', report: { score: 7, max: 10, name: 'Report.pdf' } };

test('goes to the student’s TM with the STM in To and the report attached', () => {
  const m = Mail.build(job, Buffer.from('%PDF x'), opts);
  assert.deepStrictEqual([m.to, m.cc], [['tm.a@example.com', 'stm@example.com'], []]);
  assert.match(m.subject, /Made <Up> - Maths · Unit 1/);
  assert.match(m.html, /Made &lt;Up&gt;.*[\s\S]*7\/10/);
  assert.equal(m.attachments[0].filename, 'Report.pdf');
});
test('marks to verify are in the mail, and only when there are some', () => {
  assert.doesNotMatch(Mail.build(job, Buffer.from('%PDF x'), opts).html, /verify/i);
  const m = Mail.build({ ...job, report: { ...job.report, verify: ['Q4: 0 <or> 1.5'] } }, Buffer.from('%PDF x'), opts);
  assert.match(m.html, /Please verify the marks before sharing/);
  assert.match(m.html, /<li>Q4: 0 &lt;or&gt; 1\.5<\/li>/);
});
test('points for the parent come under the marks to verify, and only when there are some', () => {
  assert.doesNotMatch(Mail.build(job, Buffer.from('%PDF x'), opts).html, /discuss with the parent/);
  const m = Mail.build({ ...job, report: { ...job.report, verify: ['Q4'], parent: ['Focus: <sums>'] } }, Buffer.from('%PDF x'), opts);
  assert.match(m.html, /verify the marks[\s\S]*Points to discuss with the parent[\s\S]*<li>Focus: &lt;sums&gt;<\/li>/);
});
test('without a known TM it goes to the STM only; a very large report is linked, not attached', () => {
  const m = Mail.build({ ...job, tm: 'Someone else' }, Buffer.alloc(Mail.ATTACH_MAX + 1), opts);
  assert.deepStrictEqual([m.to, m.cc, m.attachments], ['stm@example.com', [], []]);
  assert.match(m.html, /too large to attach/);
  assert.equal(Mail.build({ ...job, tm: 'x' }, Buffer.from('x'), { ...opts, stm: '' }), null);
});
test('a member’s upload (no TM) goes to the member, with the STM in To', () => {
  const m = Mail.build({ ...job, tm: '', by: 'Sakshi.Kumari@example.com' }, Buffer.from('%PDF x'), opts);
  assert.deepStrictEqual([m.to, m.cc], [['sakshi.kumari@example.com', 'stm@example.com'], []]);
  assert.match(m.html, /Hi Sakshi,/);
});

test('a failed upload tells the TM to upload again, STM in To', () => {
  const m = Mail.buildFailed({ ...job, failKind: 'upload', note: 'scan.pdf is too big (20 MB at most).' }, opts);
  assert.deepStrictEqual(m.to, ['tm.a@example.com', 'stm@example.com']);
  assert.match(m.subject, /^Paper upload failed: Made <Up> - Maths · Unit 1/);
  assert.match(m.html, /did not go through/);
  assert.match(m.html, /too big \(20 MB at most\)/);
  assert.match(m.html, /Made &lt;Up&gt;/);
});

test('a failed analysis says it could not be done and why', () => {
  const m = Mail.buildFailed({ ...job, failKind: 'analysis', note: 'Answer pages missing.' }, opts);
  assert.match(m.subject, /^Paper analysis could not be done:/);
  assert.match(m.html, /could not be done/);
  assert.match(m.html, /Answer pages missing\./);
});
test('a paused team’s report goes to its senior TM and the main owner only, never to its TM', () => {
  const m = Mail.buildForStm(job, Buffer.from('%PDF x'), { owner: 'Second.Stm@example.com', main: 'stm@example.com', url: opts.url, sender: opts.sender });
  assert.deepStrictEqual([m.to, m.cc], [['second.stm@example.com', 'stm@example.com'], []]);
  assert.match(m.html, /Hi Second,/);
  assert.equal(Mail.buildForStm(job, Buffer.from('x'), { ...opts, main: 'stm@example.com' }), null);
});
