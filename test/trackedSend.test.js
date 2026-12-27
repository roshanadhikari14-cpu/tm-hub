const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

// the hub's real Gmail sending code, with made-up people and a stand-in for Google
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tracked-send-'));
require.cache[require.resolve('../lib/paths')] = { id: 'paths', filename: 'paths', loaded: true, exports: { DATA, CLOUD: false, MAIN: 'main', teamId: () => 'main', dataDir: () => DATA, inTeam: (id, fn) => fn(), teamPaused: () => false } };
Object.assign(process.env, { GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'made-up' });
const G = require('../lib/google');
const MailTrack = require('../lib/mailTrack');
const MailLog = require('../lib/mailLog');
const raw = [];
const calls = []; // everything asked of Gmail besides sending
let broken = false;
let inbox = null; // what came in, for the replies test
const realFetch = global.fetch;
global.fetch = async (u, o) => {
  const m = /\/users\/me\/messages(.*)$/.exec(String(u));
  if (m && m[1] !== '/send') {
    if (broken) return new Response(JSON.stringify({ error: { message: 'no' } }), { status: 500 });
    if (inbox && !o.body && m[1].startsWith('?')) { calls.push([m[1]]); return new Response(JSON.stringify({ messages: inbox.map((x) => ({ id: x.id, threadId: x.th })) })); }
    const hit = inbox && !o.body && inbox.find((x) => m[1].startsWith('/' + x.id + '?'));
    if (hit) { calls.push([m[1]]); return new Response(JSON.stringify({ internalDate: String(hit.at), payload: { headers: Object.entries(hit.h).map(([name, value]) => ({ name, value })) } })); }
    const body = o.body ? JSON.parse(o.body) : null;
    calls.push([m[1], body && body.raw ? { ...body, raw: Buffer.from(body.raw, 'base64url').toString().replace(/=\r?\n/g, '') } : body]);
    return new Response(JSON.stringify(o.body ? { id: 'copy1' } : { payload: { headers: [{ name: 'Message-ID', value: '<one@mail>' }] } }), { status: 200 });
  }
  if (!m) return new Response(JSON.stringify({ access_token: 't', expires_in: 3600 }), { status: 200 });
  raw.push(Buffer.from(JSON.parse(o.body).raw, 'base64url').toString());
  return new Response(JSON.stringify({ id: 'sent' + raw.length, threadId: 'th' + raw.length }), { status: 200 });
};
test.after(() => {
  global.fetch = realFetch;
  fs.rmSync(DATA, { recursive: true, force: true });
});

test('the hub mailbox sends a marked copy to the TM and a plain one to the sender; a TM’s own mailbox is not tracked', async () => {
  fs.writeFileSync(path.join(DATA, 'google.json'), JSON.stringify({ email: 'boss@uprio.com', refresh_token: 'r' }));
  G.saveTm('tm@uprio.com', 'Tm One', 'r2');
  MailTrack.configure({ url: 'https://hub.example', people: () => new Map([['tm@uprio.com', { name: 'Tm One', who: 'tm' }]]) });
  await G.send({ fromName: 'Boss', to: ['tm@uprio.com', 'boss@uprio.com'], subject: 'Paper analysis ready: X', html: '<p>Hello</p>', attachments: [{ filename: 'r.pdf', content: Buffer.from('%PDF x'), contentType: 'application/pdf' }] });
  assert.equal(raw.length, 2);
  assert.match(raw[0], /^To: tm@uprio\.com\r?$/m);
  assert.match(raw[0].replace(/=\r?\n/g, ''), /hub\.example\/api\/m\/o\/\w{28}\.gif/);
  assert.match(raw[1], /^To: boss@uprio\.com\r?$/m);
  assert.doesNotMatch(raw[1].replace(/=\r?\n/g, ''), /api\/m\//);
  for (const m of raw) assert.match(m, /filename=r\.pdf/);
  assert.deepStrictEqual(MailLog.load().map((l) => l.to), [['tm@uprio.com', 'boss@uprio.com']]); // still one line in Recent runs
  await G.sendAs('tm@uprio.com', { to: 'tm@uprio.com', subject: 'S', html: '<p>x</p>' });
  assert.equal(raw.length, 3);
  assert.doesNotMatch(raw[2], /api\/m\//);
});

test('with the extra permission, Sent keeps a copy without the marker and only the marked one goes to Trash', async () => {
  assert.deepStrictEqual(calls, []); // without it, nothing in the mailbox was touched
  G.saveSender('boss@uprio.com', 'Boss', 'r', true);
  raw.length = 0;
  await G.send({ fromName: 'Boss', to: ['tm@uprio.com', 'boss@uprio.com'], subject: 'Hello', html: '<p>Hi</p>' });
  assert.equal(raw.length, 2);
  assert.equal(calls.length, 3); // the plain copy is left alone
  assert.match(calls[0][0], /^\/sent1\?format=metadata/);
  const [path1, copy] = calls[1];
  assert.equal(path1, '?internalDateSource=dateHeader');
  assert.deepStrictEqual([copy.labelIds, copy.threadId], [['SENT'], 'th1']);
  assert.match(copy.raw, /^To: tm@uprio\.com\r?$/m);
  assert.match(copy.raw, /^In-Reply-To: <one@mail>\r?$/m);
  assert.match(copy.raw, /<p>Hi<\/p>/);
  assert.doesNotMatch(copy.raw, /api\/m\//);
  assert.equal(calls[2][0], '/sent1/trash');
  // Gmail failing afterwards never makes a sent mail look failed, and nothing is trashed
  broken = true;
  calls.length = 0;
  await G.send({ fromName: 'Boss', to: 'tm@uprio.com', subject: 'Again', html: '<p>x</p>' });
  assert.deepStrictEqual(calls, []);
  assert.equal(MailLog.load()[0].ok, true);
});

test('replies and returned mails are found in the hub’s own conversations only', async () => {
  broken = false;
  fs.rmSync(path.join(DATA, 'mail-track'), { recursive: true, force: true });
  raw.length = 0;
  for (const subject of ['Replied', 'Bounced', 'Away', 'Delayed', 'Quiet']) await G.send({ fromName: 'Boss', to: 'tm@uprio.com', subject, html: '<p>x</p>' });
  const at = Date.now() + 1000;
  const tm = 'Tm One <TM@uprio.com>';
  inbox = [
    { id: 'm9', th: 'private', at, h: { From: 'someone@example.com', Subject: 'Not the hub’s business' } },
    { id: 'm1', th: 'th1', at, h: { From: tm, Subject: 'Re: Replied' } },
    { id: 'm2', th: 'th2', at, h: { From: 'Mail Delivery Subsystem <mailer-daemon@googlemail.com>', Subject: 'Delivery Status Notification (Failure)', 'X-Failed-Recipients': 'tm@uprio.com' } },
    { id: 'm3', th: 'th3', at, h: { From: tm, Subject: 'Re: Away', 'Auto-Submitted': 'auto-replied' } },
    { id: 'm4', th: 'th4', at, h: { From: 'mailer-daemon@googlemail.com', Subject: 'Delivery Status Notification (Delay)' } },
    { id: 'm5', th: 'th5', at, h: { From: 'other@uprio.com', Subject: 'Re: Quiet' } },
  ];
  calls.length = 0;
  assert.equal(await MailTrack.findReplies(G.answers), true);
  const day = MailTrack.dayOf(Date.now());
  const got = Object.fromEntries(MailTrack.rows(day, day).rows.map((r) => [r.subject, [Boolean(r.reply), Boolean(r.bounce)]]));
  assert.deepStrictEqual(got, { Replied: [true, false], Bounced: [false, true], Away: [false, false], Delayed: [false, false], Quiet: [false, false] });
  assert.ok(!calls.some(([p]) => p.includes('m9'))); // a mail outside the hub's conversations is never looked at
  assert.ok(calls.every(([p]) => !/format=full|format=raw/.test(p) && (p.startsWith('?') || /fields=internalDate,payload\/headers/.test(p))));
  calls.length = 0;
  assert.equal(await MailTrack.findReplies(G.answers), false); // not again within a minute
  assert.deepStrictEqual(calls, []);
  // Gmail down: the check fails, and is made again next time from the same point
  broken = true;
  await assert.rejects(MailTrack.findReplies(G.answers, Date.now() + 120000));
  broken = false;
  assert.equal(await MailTrack.findReplies(G.answers, Date.now() + 120000), true);
});
