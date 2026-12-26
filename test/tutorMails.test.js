const test = require('node:test');
const assert = require('node:assert');
const T = require('../lib/tutorMails');

// made-up tutors only
const ci = (o) => ({ id: 1, name: 'Tutor One', email: 'one@example.com', tm: 'TM A', tmEmail: 'a@example.com', status: 'checked_in', time: '15:55', ...o });
const store = {
  days: {
    '2026-12-22': [ci({ time: '16:07' }), ci({ id: 2, name: 'Tutor Two', email: 'two@example.com', time: '16:00' })],
    '2026-12-23': [ci({ time: '16:30' }), ci({ id: 2, name: 'Tutor Two', email: 'two@example.com', status: 'not_checked_in', time: '' })],
    '2026-12-24': [ci({ time: '15:58' })],
  },
  leaves: [
    { id: 'L1', tutorId: 2, name: 'Tutor Two', email: 'two@example.com', tm: 'TM A', tmId: 1, from: '2026-12-23', to: '2026-12-24', remarks: 'Not well' },
    { id: 'L2', tutorId: 1, name: 'Tutor One', email: 'one@example.com', tm: 'TM A', tmId: 1, from: '2026-11-01', to: '2026-11-01', remarks: '' },
  ],
};

test('late means after the cut-off minute, never at it', () => {
  const r = T.build(store, { from: '2026-12-22', to: '2026-12-24', cutoff: '16:00' });
  const one = r.find((x) => x.id === '1');
  const two = r.find((x) => x.id === '2');
  assert.deepStrictEqual(one.late, [{ date: '2026-12-22', time: '16:07', by: 7 }, { date: '2026-12-23', time: '16:30', by: 30 }]);
  assert.deepStrictEqual(two.late, []);
});
test('a later cut-off leaves the smaller delays out', () => {
  const r = T.build(store, { from: '2026-12-22', to: '2026-12-24', cutoff: '16:10' });
  assert.equal(r.find((x) => x.id === '1').late.length, 1);
});
test('unplanned leaves are the ones touching the chosen dates, counted inside them', () => {
  const r = T.build(store, { from: '2026-12-24', to: '2026-12-24', cutoff: '16:00' });
  assert.deepStrictEqual(r.find((x) => x.id === '2').unplanned.map((l) => [l.from, l.to, l.days]), [['2026-12-24', '2026-12-24', 1]]);
  assert.deepStrictEqual(r.find((x) => x.id === '1').unplanned, []);
});
test('check-in rows become India dates and times', () => {
  const r = T.slimCheckin({ date: '2026-12-23T09:30:41.784Z', checkInTime: '2026-12-23T10:37:58.697Z', checkInStatus: 'checked_in', tutorDetails: { id: 9, fullName: 'Tutor Nine', email: 'n@example.com' }, managerDetails: { firstName: 'TM', lastName: 'B', email: 'b@example.com' } });
  assert.equal(r.date, '2026-12-23');
  assert.equal(r.row.time, '16:07');
  assert.equal(r.row.tm, 'TM B');
});
test('a mail fills its placeholders, escapes text and lists every date', () => {
  const row = T.build(store, { from: '2026-12-22', to: '2026-12-24', cutoff: '16:00' }).find((x) => x.id === '1');
  const m = T.mail({ type: 'late', row, from: '2026-12-22', to: '2026-12-24', cutoff: '16:00', subject: 'Late {count} {period}', body: 'Hi {first},\n\n<b>x</b>\n\n{details}\n\n{sender}', sender: { name: 'S & T', title: '' } });
  assert.equal(m.subject, 'Late 2 22 Dec to 24 Dec 2026');
  assert.match(m.html, /Hi Tutor,/);
  assert.match(m.html, /&lt;b&gt;x&lt;\/b&gt;/);
  assert.match(m.html, /4:07 PM/);
  assert.match(m.html, /30 min/);
  assert.match(m.html, /S &amp; T/);
  assert.doesNotMatch(m.html, /\{[a-z]+\}/);
});
test('the standard texts of both mails have no unknown placeholder', () => {
  for (const type of ['late', 'unplanned']) assert.deepStrictEqual(T.unknown(T.STANDARD[type].subject + T.STANDARD[type].body), []);
  assert.deepStrictEqual(T.unknown('Hi {frist} {name}'), ['{frist}']);
});
test('the leave reason is never put in the mail', () => {
  const row = T.build(store, { from: '2026-12-22', to: '2026-12-24', cutoff: '16:00' }).find((x) => x.id === '2');
  const m = T.mail({ type: 'unplanned', row, from: '2026-12-22', to: '2026-12-24', cutoff: '16:00', ...T.STANDARD.unplanned, sender: { name: 'S', title: '' } });
  assert.doesNotMatch(m.html, /Not well/);
});
test('saved once a day, from 5 PM', () => {
  assert.equal(T.due({ time: '16:59', date: '2026-12-24' }, null), false);
  assert.equal(T.due({ time: '17:00', date: '2026-12-24' }, '2026-12-23'), true);
  assert.equal(T.due({ time: '18:00', date: '2026-12-24' }, '2026-12-24'), false);
});
test('bad dates and cut-offs are refused', () => {
  assert.throws(() => T.range('2026-12-24', '2026-12-01', '2026-12-25'));
  assert.throws(() => T.range('2026-01-01', '2026-12-01', '2026-12-25'));
  assert.throws(() => T.range("x'", '2026-12-01', '2026-12-25'));
  assert.deepStrictEqual(T.range('2026-12-01', '2026-12-31', '2026-12-25'), { from: '2026-12-01', to: '2026-12-25' });
  assert.throws(() => T.cutoffOf('25:00'));
});
test('a long time is read one week at a time, with no day missed or doubled', () => {
  assert.deepStrictEqual(T.weeks('2026-12-01', '2026-12-16'), [['2026-12-01', '2026-12-07'], ['2026-12-08', '2026-12-14'], ['2026-12-15', '2026-12-16']]);
  assert.deepStrictEqual(T.weeks('2026-12-16', '2026-12-16'), [['2026-12-16', '2026-12-16']]);
});
test('a busy Lighthouse is asked again before giving up', async (t) => {
  let n = 0;
  t.mock.method(globalThis, 'fetch', async () => (++n === 1 ? { status: 503, ok: false } : { status: 401, ok: false }));
  await assert.rejects(T.sync('2026-12-25'), /refused the saved login/);
  assert.ok(n > 1);
});
test('a tutor with an agreed later time is late only after it, and the mail names that time', () => {
  const r = T.build(store, { from: '2026-12-22', to: '2026-12-24', cutoff: '16:00', times: { 1: '16:10' } }).find((x) => x.id === '1');
  assert.deepStrictEqual(r.late, [{ date: '2026-12-23', time: '16:30', by: 20 }]);
  assert.match(T.mail({ type: 'late', row: r, from: '2026-12-22', to: '2026-12-24', cutoff: '16:00', ...T.STANDARD.late, sender: { name: 'S', title: '' } }).html, /after <b>4:10 PM<\/b>/);
});
test('a group mail cannot carry one tutor\'s details, and every ready draft uses only allowed fields', () => {
  for (const [k, tones] of Object.entries({ ...T.TONES })) for (const t of [T.STANDARD[k], ...Object.values(tones)]) assert.deepStrictEqual(T.unknown(t.subject + t.body, T.fieldsFor(k)), [], k);
  assert.deepStrictEqual(T.unknown('{first} {period}', T.GROUP_FIELDS), ['{first}']);
  const m = T.mail({ type: 'late', from: '2026-12-22', to: '2026-12-24', cutoff: '16:00', ...T.STANDARD.group_late, sender: { name: 'S', title: 'X' } });
  assert.match(m.html, /by <b>4:00 PM<\/b>/);
});
test('bold, lists and links are drawn, and typed HTML stays text', () => {
  const m = T.mail({ type: 'late', from: '2026-12-22', to: '2026-12-24', cutoff: '16:00', subject: 'x', body: 'Do **this**:\n- one\n- two\nsee https://uprio.com/a?b=1&c=2.\n\n<img src=x>', sender: { name: 'S' } });
  assert.match(m.html, /<b>this<\/b>:<\/p><ul[^>]*><li[^>]*>one<\/li><li[^>]*>two<\/li><\/ul><p[^>]*>see <a href="https:\/\/uprio.com\/a\?b=1&amp;c=2">/);
  assert.match(m.html, /&lt;img/);
});
test('addresses and files are checked', () => {
  assert.deepStrictEqual(T.addresses('A@b.com, c@d.co; a@b.com', 'CC'), ['a@b.com', 'c@d.co']);
  assert.throws(() => T.addresses('nope', 'CC'), /CC: nope/);
  assert.equal(T.files([{ name: 'a/b.pdf', type: 'application/pdf', data: 'aGk=' }])[0].filename, 'a_b.pdf');
  assert.throws(() => T.files([{ name: 'a.exe', data: 'aGk=' }]), /Gmail/);
  assert.throws(() => T.files([{ name: 'a.pdf', data: Buffer.alloc(3e6).toString('base64') }]), /2.5 MB/);
});
test('a written draft always has its table, its lists and one sign-off', () => {
  assert.equal(T.fromParagraphs(['Hi {first},', 'You were late.', '- a', '- b', 'Regards,', '{sender}\n{title}'], true), 'Hi {first},\n\nYou were late.\n\n{details}\n\n- a\n- b\n\nRegards,\n{sender}\n{title}');
  assert.throws(() => T.fromParagraphs([], true), /empty/);
});
test('late means after 3:55 PM unless another time was saved since', () => {
  assert.equal(T.settings().cutoff, '15:55');
  const s = { days: { '2026-12-22': [ci({ time: '15:55' }), ci({ id: 2, name: 'Tutor Two', time: '15:56' })] }, leaves: [] };
  assert.deepStrictEqual(T.build(s, { from: '2026-12-22', to: '2026-12-22', cutoff: '15:55' }).map((r) => r.late.length), [0, 1]);
});
test('the leave mail asks for a day before, a backup and same-day cancelling', () => {
  for (const t of [T.STANDARD.unplanned, T.STANDARD.group_unplanned, ...Object.values(T.TONES.unplanned), ...Object.values(T.TONES.group_unplanned)]) {
    assert.match(t.body, /one day before/);
    assert.match(t.body, /backup/);
    assert.match(t.body, /same day/);
    assert.match(t.body, /avoid/i);
  }
});
test('a custom message fills each name and has no dates of its own', () => {
  const row = { id: '1', name: 'Tutor One', tm: 'TM', late: [], unplanned: [] };
  assert.match(T.mail({ type: 'custom', row, from: '2026-12-22', to: '2026-12-22', cutoff: '15:55', subject: 'x', body: 'Dear {name},\n\nHello', sender: { name: 'S' } }).html, /Dear Tutor One,/);
  assert.deepStrictEqual(T.unknown('{details} {name}', T.fieldsFor('custom')), ['{details}']);
  assert.notDeepStrictEqual(T.datesOf('custom', row, { subject: 'a', body: 'b' }), T.datesOf('custom', row, { subject: 'a', body: 'c' }));
});

test('no ready text says a class moves to another tutor, or asks to report a wrong entry', () => {
  for (const x of [...Object.values(T.STANDARD), ...Object.values(T.TONES).flatMap((o) => Object.values(o))]) assert.doesNotMatch(x.subject + x.body, /another tutor|[Ee]ntry is wrong|continuity|\bTM\b|[Ff]rom \{period\}/);
});

test('CC and BCC take plain addresses and what Gmail copies', () => {
  const { addresses } = require('../lib/tutorMails');
  assert.deepEqual(addresses('a@uprio.com, Asha Rao <B@uprio.com>; "Rao, Asha" <c@uprio.com> a@uprio.com', 'CC'), ['a@uprio.com', 'b@uprio.com', 'c@uprio.com']);
  assert.deepEqual(addresses('', 'CC'), []);
  assert.throws(() => addresses('Asha Rao, a@uprio.com', 'CC'), /CC: asha, rao is not a mail address/);
});

test('a line the AI made with an unknown field is left out', () => {
  const { onlyFields } = require('../lib/tutorMails');
  assert.deepEqual(onlyFields(['Dear {name},', 'Meeting link: {link}', 'Monday at 2 PM'], ['name', 'tm']), ['Dear {name},', 'Monday at 2 PM']);
  assert.deepEqual(onlyFields(undefined, []), []);
});
