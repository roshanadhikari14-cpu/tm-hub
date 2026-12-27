const test = require('node:test');
const DATA = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'inbox-'));
require.cache[require.resolve('../lib/paths')] = { id: 'paths', filename: 'paths', loaded: true, exports: { DATA, dataDir: () => DATA } };
const assert = require('node:assert');
const Inbox = require('../lib/inbox');

// made-up people
const ME = 'boss@uprio.com';
const msg = (id, from, at, x = {}) => ({ id, threadId: 'aaaaaaaaaaaa', internalDate: String(at), labelIds: x.labels || ['INBOX'], snippet: x.snippet || 'Hello &amp; hi', payload: { headers: Object.entries({ From: from, To: ME, Subject: 'S', ...x.h }).map(([name, value]) => ({ name, value })), ...x.body } });
const row = (...m) => Inbox.row({ id: 'aaaaaaaaaaaa', messages: m }, ME);
const b64 = (s) => Buffer.from(s).toString('base64url');

test('only a colleague’s mail that has no answer is waiting', () => {
  const asha = 'Asha One <asha@uprio.com>';
  const r = row(msg('1', asha, 1000));
  assert.deepStrictEqual([r.name, r.from, r.direct], ['Asha One', 'asha@uprio.com', true]);
  assert.equal(row(msg('1', asha, 1), msg('2', `Boss <${ME}>`, 2, { labels: ['SENT'] })), null); // answered
  assert.equal(row(msg('1', asha, 1), msg('2', ME, 2, { labels: ['DRAFT'] })).id, '1'); // a draft is no answer
  assert.equal(row(msg('1', ME, 1, { labels: ['SENT'] }), msg('2', asha, 2)).id, '2'); // they wrote again
  assert.equal(row(msg('1', 'admin@uprio.com', 1)), null);
  assert.equal(row(msg('1', 'x@uprio.com.evil.example', 1)), null);
  assert.equal(row(msg('1', '"asha@uprio.com" <x@other.example>', 1)), null);
  assert.equal(row(msg('1', asha, 1, { h: { Subject: 'Invitation: Sync @ Mon' } })), null);
  assert.equal(row(msg('1', asha, 1), msg('2', asha, 2, { h: { 'Auto-Submitted': 'auto-replied' } })).id, '1');
  assert.equal(row(msg('1', asha, 1, { h: { To: 'other@uprio.com', Cc: ME } })).direct, false);
});

test('the text of a mail leaves out what is quoted below it', () => {
  const text = (t) => Inbox.words({ mimeType: 'multipart/alternative', parts: [{ mimeType: 'text/plain', body: { data: b64(t) } }] });
  assert.equal(text('ok\r\n\r\nOn Sun, 27 Dec 2026 at 4:49 PM Boss <\r\nboss@uprio.com> wrote:\r\n> Hi\r\n'), 'ok');
  assert.equal(text('> only a quote'), '> only a quote');
  const html = Inbox.words({ mimeType: 'text/html', body: { data: b64('<style>p{}</style><p>Fine &amp; done</p><ul><li>One</li></ul><div class="gmail_quote">old</div>') } });
  assert.equal(html, 'Fine & done\n\n- One');
});

test('a mail that is not from a colleague is never opened', async () => {
  const get = async () => msg('bbbbbbbbbbbb', 'bank@other.example', 1);
  assert.equal(await Inbox.mail(get, 'bbbbbbbbbbbb', ME), null);
  assert.equal(await Inbox.mail(() => assert.fail('asked'), '../profile', ME), null);
});

test('the list asks for headers only, and a conversation is read oldest first', async () => {
  const asked = [];
  const get = async (p) => {
    asked.push(p);
    return p.startsWith('threads?') ? { threads: [{ id: 'aaaaaaaaaaaa' }] } : { id: 'aaaaaaaaaaaa', messages: [msg('1', ME, 1), msg('2', 'asha@uprio.com', 2, { body: { mimeType: 'text/plain', body: { data: b64('ok') } } })] };
  };
  const l = await Inbox.waiting(get, ME);
  assert.equal(l.rows.length, 1);
  assert.ok(asked.slice(1).every((p) => /format=metadata/.test(p)));
  assert.deepStrictEqual((await Inbox.talk(get, 'aaaaaaaaaaaa', ME)).mails.map((m) => [m.who, m.text]), [['you', 'Hello & hi'], ['team', 'ok']]);
});

test('the summary hides phone numbers and addresses from Gemini', async () => {
  let sent = '';
  const ai = async (o) => { sent = o.parts[0]; return { data: { points: ['- Fee is 500'], ask: 'Approve it' } }; };
  assert.deepStrictEqual(await Inbox.summary({ subject: 'Fee', name: 'Asha', text: 'Fee 500, call 9876543210 or a@b.com' }, ai), { points: ['Fee is 500'], ask: 'Approve it' });
  assert.doesNotMatch(sent, /9876543210|a@b\.com/);
});

test('answering one person does not settle what another one wrote to him', () => {
  const now = Date.now();
  const r = row(msg('1', ME, now - 5000), msg('2', 'asha@upriotutor.com', now - 4000), msg('3', 'bina@upriotutor.com', now - 3000), msg('4', ME, now - 2000, { h: { To: 'bina@upriotutor.com' } }));
  assert.equal(r.id, '2');
  assert.equal(row(msg('1', 'asha@uprio.com', now - 3000), msg('2', ME, now - 2000, { h: { To: 'asha@uprio.com' } })), null);
  // in CC and he wrote afterwards: settled
  assert.equal(row(msg('1', 'asha@uprio.com', now - 3000, { h: { To: 'x@uprio.com', Cc: ME } }), msg('2', ME, now - 2000, { h: { To: 'x@uprio.com' } })), null);
});

test('his own Gmail mails: a row per person, the first reply, no parents, no hub mails', () => {
  const t = { id: 'aaaaaaaaaaaa', messages: [
    msg('1', ME, 1000, { h: { To: ME, Bcc: 'asha@upriotutor.com, bina@upriotutor.com, mum@other.example', Cc: 'chief@uprio.com' } }),
    msg('2', 'Asha One <asha@upriotutor.com>', 2000, { h: { 'Auto-Submitted': 'auto-replied' } }),
    msg('3', 'Asha One <asha@upriotutor.com>', 3000),
  ] };
  const l = Inbox.mine(t, ME, () => null, () => false);
  assert.deepStrictEqual(l.map((r) => [r.name, r.who, r.replyId]), [['Asha One', 'tutor', '3'], ['Bina', 'tutor', undefined]]);
  assert.deepStrictEqual(Inbox.mine(t, ME, () => null, () => true), []);
});

test('marks are asked once, checked, and kept without the text', async () => {
  const get = async (p) => msg(p.slice(9, 21), 'asha@uprio.com', Date.now(), { body: { mimeType: 'text/plain', body: { data: b64('Please approve leave, 9876543210') } } });
  let calls = 0;
  const ai = async (o) => { calls++; assert.doesNotMatch(o.parts[0], /9876543210/); return { data: { mails: [{ n: 1, mark: 'approval', line: 'Wants leave approved' }, { n: 2, mark: 'nonsense', line: 'x' }, { n: 9, mark: 'urgent', line: 'x' }] } }; };
  const ids = ['aaaaaaaaaaa1', 'aaaaaaaaaaa2', '../profile'];
  assert.deepStrictEqual((await Inbox.mark(get, ids, ME, ai)).marks, { aaaaaaaaaaa1: { mark: 'approval', line: 'Wants leave approved', mine: true, owners: [] } });
  await Inbox.mark(get, ['aaaaaaaaaaa1'], ME, ai);
  assert.equal(calls, 1);
  assert.match((await Inbox.mark(get, ['aaaaaaaaaaa3'], ME, async () => { throw new Error('x'); })).error, /busy/);
});

test('Gmail is read in steps, only for what changed, and a full minute is not an error', async () => {
  const ids = Array.from({ length: 50 }, (_, i) => 'c' + String(i).padStart(11, '0'));
  let reads = 0;
  let limit = Infinity;
  const get = async (p) => {
    if (p.startsWith('threads?')) assert.match(decodeURIComponent(p), /-from:me/); // his own mails would use up the list
    if (p.startsWith('threads?')) return { threads: ids.map((id) => ({ id, historyId: '7' })) };
    if (reads >= limit) throw new Error('Quota exceeded for quota metric');
    reads++;
    return { id: p.slice(8, 20), messages: [msg(p.slice(8, 20), 'asha@uprio.com', Date.now(), { snippet: 'secret words' })] };
  };
  const a = await Inbox.waiting(get, ME);
  assert.deepStrictEqual([a.rows.length, a.left, reads, a.cost], [40, 10, 40, 1610]);
  limit = 43;
  const b = await Inbox.waiting(get, ME);
  assert.deepStrictEqual([b.rows.length, b.left, b.busy], [43, 7, true]);
  limit = Infinity;
  const c = await Inbox.waiting(get, ME);
  assert.deepStrictEqual([c.rows.length, c.left, reads], [50, 0, 50]);
  await Inbox.waiting(get, ME);
  assert.equal(reads, 50);
});

test('an urgent mark is made again after two days, other marks stay', async () => {
  const f = require('path').join(DATA, 'mail-track', 'marks.json');
  const days = (n) => new Date(Date.now() - n * 86400000).toISOString();
  const k = (mark, on) => ({ mark, line: 'x', at: days(4), on, v: 5 });
  require('fs').writeFileSync(f, JSON.stringify({ c00000000000: k('urgent', days(3)), c00000000001: k('urgent', days(1)), c00000000002: k('reply', days(3)), c00000000003: { mark: 'reply', line: 'x', at: days(4) } }));
  const get = async (p) => (p.startsWith('threads?') ? { threads: [0, 1, 2, 3].map((i) => ({ id: 'c0000000000' + i, historyId: '7' })) } : assert.fail(p));
  assert.deepStrictEqual((await Inbox.waiting(get, ME)).rows.map((r) => [r.id.slice(-1), r.mark]).sort(), [['0', undefined], ['1', 'urgent'], ['2', 'reply'], ['3', undefined]]);
});

test('task notices of the hub and old mails are not his own mails, reports are marked', () => {
  const one = (Subject, at = 5000) => Inbox.mine({ id: 'aaaaaaaaaaaa', messages: [msg('1', ME, at, { h: { To: 'asha@uprio.com', Subject } })] }, ME, () => null, () => false, 4000);
  assert.deepStrictEqual(['New task: Call (due Fri)', 'Completed: Schedule PTM – A B', 'You now have access to Lighthouse V2'].map((s) => one(s).length), [0, 0, 0]);
  assert.equal(one('Notes', 3000).length, 0);
  assert.equal(one('Completed forms').length, 1);
  assert.equal(one('PTM Discussion & Action Plan: A B')[0].report, true);
  assert.equal(one('Notes')[0].report, undefined);
});

test('a mail keeps its layout, without scripts, markers and the older mails', async () => {
  const pic = Buffer.from('png').toString('base64url');
  const html = '<html><head><title>x</title><meta http-equiv="refresh" content="0"></head><body><script>bad()</script><p>Hi <b>all</b></p><table><tr><td>1</td></tr></table><img src="cid:p1"><img width="1" src="https://ci3.googleusercontent.com/x#https://hub/api/m/o/20261227aa.gif"><div class="gmail_quote gmail_quote_container">old mail</div></body></html>';
  const m = msg('1', 'Asha One <asha@uprio.com>', 5, { h: { To: `Boss <${ME}>, "Rao, B" <b@uprio.com>`, Cc: 'c.das@uprio.com' }, body: { mimeType: 'multipart/related', parts: [{ mimeType: 'text/html', body: { data: b64(html) } }, { mimeType: 'image/png', filename: 'p.png', headers: [{ name: 'Content-ID', value: '<p1>' }], body: { attachmentId: 'att', size: 3 } }] } });
  const get = async (p) => (/attachments/.test(p) ? { data: pic } : /^threads/.test(p) ? { messages: [m] } : m);
  const r = (await Inbox.talk(get, 'aaaaaaaaaaaa', ME)).mails[0];
  assert.match(r.html, /<b>all<\/b>.*<table>.*data:image\/png;base64,cG5n/);
  assert.doesNotMatch(r.html, /script|bad\(|meta|\/api\/m\/o\/|old mail/);
  assert.match(r.quoted, /old mail/);
  assert.deepStrictEqual([r.toList.map((x) => x.name), r.ccList], [['Boss', 'Rao, B'], [{ name: 'C Das', addr: 'c.das@uprio.com' }]]);
  assert.equal((await Inbox.mail(get, 'aaaaaaaaaaaa', ME)).html, undefined);
  // a conversation with nobody from the company stays closed, unless a tracked copy of the hub went there
  const own = (l) => async () => ({ messages: l });
  const mum = msg('2', ME, 5, { h: { To: 'mum@other.example' } });
  assert.equal(await Inbox.talk(own([mum]), 'aaaaaaaaaaaa', ME), null);
  assert.equal((await Inbox.talk(own([mum]), 'aaaaaaaaaaaa', ME, { to: 'mum@other.example' })).mails.length, 1);
  // the marked copy in Trash has its twin in Sent; the newest twelve are shown
  const two = [msg('1', ME, 1, { labels: ['TRASH'], h: { To: 'a@uprio.com' } }), ...Array.from({ length: 14 }, (_, i) => msg('m' + i, ME, 2 + i, { h: { To: 'a@uprio.com' } }))];
  const l = await Inbox.talk(own(two), 'aaaaaaaaaaaa', ME);
  assert.deepStrictEqual([l.mails.length, l.earlier, l.mails[11].id], [12, 2, 'm13']);
});

test('whose turn it is: named in the mail, otherwise in To, never him from CC alone', () => {
  const p = (name) => ({ name, addr: name === 'Boss Man' ? ME : name.split(' ')[0].toLowerCase() + '@uprio.com' });
  const m = (to, cc, text) => ({ toList: to.map(p), ccList: cc.map(p), text });
  const who = (x, act, mark = 'reply') => { const r = Inbox.actors(x, ME, act, mark); return [r.mine, r.owners.join()]; };
  assert.deepStrictEqual(who(m(['Aman C'], ['Adesh C', 'Boss Man'], 'Hi Sir, please cancel'), [1]), [false, 'Aman C']);
  assert.deepStrictEqual(who(m(['Aman C'], ['Boss Man'], 'Hi Sir, please cancel'), [2]), [false, 'Aman C']); // Gemini picked him without a reason
  assert.deepStrictEqual(who(m(['Aman C'], ['Boss Man'], 'Boss, please approve'), [2]), [true, '']);
  assert.deepStrictEqual(who(m(['Gaurav K'], ['Rahul S', 'Boss Man'], 'Hello Rahul, please share the book'), [2]), [false, 'Rahul S']);
  assert.deepStrictEqual(who(m(['Renuka N'], ['Ayush R', 'Anubhav S', 'Boss Man'], 'Anubhav and Ayush -please check this case'), []), [false, 'Ayush R,Anubhav S']);
  assert.deepStrictEqual(who(m(['Renuka N'], ['Ayush R', 'Boss Man'], 'Thanks Ayush, closing this'), [1]), [false, 'Renuka N']);
  assert.deepStrictEqual(who(m(['Boss Man'], ['Aman C'], '@Aman C please check'), [2]), [false, 'Aman C']);
  assert.deepStrictEqual(who(m(['Boss Man', 'Dibya K'], [], 'Please confirm'), [2]), [true, 'Dibya K']); // To both, nobody named
  assert.deepStrictEqual(who(m(['Boss Man'], [], 'Please confirm'), undefined), [true, '']);
  assert.deepStrictEqual(who(m(['Boss Man'], [], 'Thanks'), [1], 'info'), [false, '']);
});

test('a mail he closed leaves the list until a newer one arrives in it', async () => {
  const th = 'c105ed000001', now = Date.now();
  let mails = [msg('c105ed0000a1', 'asha@uprio.com', now - 5000)];
  const get = async (p) => (/^threads\?/.test(p) ? { threads: [{ id: th, historyId: String(mails.length) }] } : { id: th, messages: mails });
  const look = async () => { const j = await Inbox.waiting(get, ME); return [j.rows.length, j.closed.length]; };
  assert.deepStrictEqual(await look(), [1, 0]);
  assert.equal(Inbox.close('../x', 'c105ed0000a1', true), null);
  Inbox.close(th, 'c105ed0000a1', true);
  assert.deepStrictEqual(await look(), [0, 1]);
  Inbox.close(th, 'c105ed0000a1', false);
  assert.deepStrictEqual(await look(), [1, 0]);
  Inbox.close(th, 'c105ed0000a1', true);
  mails = [...mails, msg('c105ed0000a2', 'asha@uprio.com', now)];
  assert.deepStrictEqual(await look(), [1, 0]);
});
