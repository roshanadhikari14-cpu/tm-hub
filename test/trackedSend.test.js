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
const realFetch = global.fetch;
global.fetch = async (u, o) => {
  if (!String(u).includes('/messages/send')) return new Response(JSON.stringify({ access_token: 't', expires_in: 3600 }), { status: 200 });
  raw.push(Buffer.from(JSON.parse(o.body).raw, 'base64url').toString());
  return new Response('{}', { status: 200 });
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
