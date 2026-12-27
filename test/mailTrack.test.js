const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mail-track-'));
let team = 'main';
require.cache[require.resolve('../lib/paths')] = { id: 'paths', filename: 'paths', loaded: true, exports: { DATA, CLOUD: false, MAIN: 'main', teamId: () => team, dataDir: () => DATA, inTeam: (id, fn) => fn() } };
const T = require('../lib/mailTrack');
const url = 'https://hub.example';
// made-up people
const people = new Map([['a@example.com', { name: 'Tm A', who: 'tm' }], ['b@example.com', { name: 'Tm B', who: 'tm' }], ['t@example.com', { name: 'Tutor T', who: 'tutor' }]]);
T.configure({ url, people: () => people });
const BOSS = 'boss@example.com';
const today = T.dayOf(Date.now());
const mine = () => T.rows(today, today).rows;
const clear = () => fs.rmSync(path.join(DATA, 'mail-track'), { recursive: true, force: true });
test.after(() => fs.rmSync(DATA, { recursive: true, force: true }));

test('each TM gets their own marked copy; the sender’s copy has no mark', async () => {
  clear();
  const sent = [];
  await T.send({ to: [BOSS], cc: ['a@example.com', 'B@example.com'], subject: 'Team Task Board', html: `<p>Hi</p><a href="${url}/#/papers">x</a><a href="https://other.example/p">y</a>` }, BOSS, async (m) => sent.push(m));
  assert.deepStrictEqual(sent.map((m) => [m.to, m.cc]), [['a@example.com', undefined], ['B@example.com', undefined], [[BOSS], undefined]]);
  const ids = sent.slice(0, 2).map((m) => /\/api\/m\/o\/(\w+)\.gif/.exec(m.html)[1]);
  assert.notEqual(ids[0], ids[1]);
  assert.match(sent[0].html, new RegExp(`${url}/api/m/c/${ids[0]}\\?to=%2F%23%2Fpapers`));
  assert.match(sent[0].html, /href="https:\/\/other\.example\/p"/);
  assert.match(sent[0].html, /Also sent to: Tm B/);
  assert.doesNotMatch(sent[2].html, /\/api\/m\//);
  assert.deepStrictEqual(mine().map((r) => [r.name, r.kind, r.ok, r.first]), [['Tm A', 'Daily tasks', true, undefined], ['Tm B', 'Daily tasks', true, undefined]]);
});
test('a mail with no TM or tutor in it goes out exactly as written', async () => {
  clear();
  const msg = { to: 'parent@example.com', cc: 'x@example.com', subject: 'S', html: '<p>x</p>' };
  const sent = [];
  await T.send(msg, BOSS, async (m) => sent.push(m));
  assert.deepStrictEqual(sent, [msg]);
  assert.deepStrictEqual(mine(), []);
});
test('people in BCC get their own mail and are never named', async () => {
  clear();
  const sent = [];
  await T.send({ to: BOSS, cc: ['a@example.com'], bcc: ['t@example.com', 'z@example.com'], subject: 'Note', html: '<p>x</p>' }, BOSS, async (m) => sent.push(m));
  assert.deepStrictEqual(sent.map((m) => [m.to, m.bcc]), [['a@example.com', undefined], ['t@example.com', undefined], [[BOSS], ['z@example.com']]]);
  for (const m of sent) assert.doesNotMatch(m.html, /Tutor T|t@example|z@example/);
  assert.match(sent[1].html, /Also sent to: Tm A/);
});
test('another team’s mails are not tracked', async () => {
  team = 'other';
  const sent = [];
  await T.send({ to: 'a@example.com', subject: 'S', html: 'x' }, BOSS, async (m) => sent.push(m));
  team = 'main';
  assert.equal(sent[0].html, 'x');
});
test('one refused copy is tried again and then shown; the mail fails only when no copy went', async () => {
  clear();
  let tries = 0;
  await T.send({ to: ['a@example.com', 'b@example.com'], subject: 'S', html: 'x' }, BOSS, async (m) => {
    if (m.to === 'b@example.com') { tries++; throw new Error('refused'); }
  });
  assert.equal(tries, 2);
  assert.deepStrictEqual(mine().map((r) => [r.name, r.ok, r.error]), [['Tm A', true, undefined], ['Tm B', false, 'refused']]);
  clear();
  await assert.rejects(T.send({ to: ['a@example.com', 'b@example.com'], subject: 'S', html: 'x' }, BOSS, async () => { throw new Error('down'); }), /down/);
  assert.deepStrictEqual(mine(), []);
});
test('opening and clicking are noted; a scanner in the first seconds is not', async () => {
  clear();
  await T.send({ to: 'a@example.com', subject: 'S', html: 'x' }, BOSS, async () => {});
  const { id, at } = mine()[0];
  const t = Date.parse(at);
  assert.equal(T.seen(id, 'open', t + 3000), false);
  assert.equal(T.seen(id, 'open', t + 14000), false);
  assert.equal(T.seen(id, 'open', t + 60000), true);
  assert.equal(T.seen(id, 'open', t + 61000), false); // the same look
  assert.equal(T.seen(id, 'click', t + 62000), true);
  assert.equal(T.seen(id, 'open', t + 600000), true);
  const e = mine()[0];
  assert.deepStrictEqual([e.n, Date.parse(e.first) - t, Date.parse(e.last) - t, Date.parse(e.click) - t], [2, 60000, 600000, 62000]);
  // the sender had looked at it: back to not opened, and the next look counts again
  assert.equal(T.notThem(id), true);
  assert.deepStrictEqual([mine()[0].first, mine()[0].click, mine()[0].ok], [undefined, undefined, true]);
  assert.equal(T.seen(id, 'open', t + 700000), true);
  assert.equal(mine()[0].n, 1);
  assert.equal(T.notThem(id.slice(0, 8) + '0'.repeat(20)), false);
  assert.equal(T.seen('../../config', 'open'), false);
  assert.equal(T.seen(id.slice(0, 8) + '0'.repeat(20), 'open'), false);
});
test('a link leads only to the hub', () => {
  assert.equal(T.target('/#/papers', url), '/#/papers');
  for (const bad of ['https://evil.example/x', '//evil.example', '/\\evil.example', 'javascript:alert(1)']) assert.equal(T.target(bad, url), '/');
});
test('older mails are listed as not tracked', () => {
  clear();
  const at = new Date(Date.now() - 1000).toISOString();
  const { since, rows } = T.rows(today, T.dayOf(Date.now()), {
    log: [{ at, to: ['a@example.com'], cc: [BOSS], subject: 'Paper analysis ready: X', ok: true }],
    runs: [{ at, slot: 'morning', to: ['b@example.com', BOSS] }, { at, slot: 'morning', test: true, to: ['b@example.com'] }],
  });
  assert.equal(since, '');
  assert.deepStrictEqual(rows.map((r) => [r.name, r.kind, r.untracked]), [['Tm A', 'Paper analysis', true], ['Tm B', 'Daily tasks', true]]);
});

test('two mails loaded in the same moment are only "maybe" opened, until a second look or a click', async () => {
  clear();
  let html = [];
  const go = async (to) => { html = []; await T.send({ to, subject: 'S', html: '<p>x</p>' }, BOSS, async (m) => html.push(m.html)); return /o\/(\w+)\.gif/.exec(html[0])[1]; };
  const [one, two, other] = [await go('a@example.com'), await go('a@example.com'), await go('b@example.com')];
  const t = Date.now() + 40000;
  T.seen(one, 'open', t);
  T.seen(two, 'open', t + 469);
  T.seen(other, 'open', t + 100); // somebody else at the same moment says nothing
  const m = () => Object.fromEntries(mine().map((r) => [r.id, Boolean(r.maybe)]));
  assert.deepStrictEqual(m(), { [one]: true, [two]: true, [other]: false });
  T.seen(one, 'open', t + 120000);
  T.seen(two, 'click', t + 130000);
  assert.deepStrictEqual(m(), { [one]: false, [two]: false, [other]: false });
});

test('the list is saved right after a mail, and a copy Gmail did not answer for is never sent twice', async () => {
  clear();
  let saved = 0;
  T.configure({ url, people: () => people, save: async () => (saved += mine().length) });
  const tried = [];
  await T.send({ to: ['a@example.com', 'b@example.com'], subject: 'S', html: 'x' }, BOSS, async (m) => {
    tried.push(m.to);
    if (m.to === 'b@example.com') throw Object.assign(new Error('Gmail did not answer'), { timeout: true });
  });
  assert.deepStrictEqual(tried, ['a@example.com', 'b@example.com']);
  assert.equal(saved, 2);
  // a failed save never makes a sent mail look failed
  T.configure({ url, people: () => people, save: async () => { throw new Error('db'); } });
  await T.send({ to: 'a@example.com', subject: 'S', html: 'x' }, BOSS, async () => {});
  T.configure({ url, people: () => people });
});

test('a machine that loads the picture or tries the link never counts, but is in the history', async () => {
  const gmail = 'Mozilla/5.0 (Windows NT 5.1; rv:11.0) Gecko Firefox/11.0 (via ggpht.com GoogleImageProxy)';
  const kind = (h) => { const s = T.sourceOf(h); return [s.from, s.auto]; };
  assert.deepStrictEqual(kind({ ua: gmail, net: '15169' }), ['Gmail', false]);
  assert.deepStrictEqual(kind({ ua: 'Mozilla/5.0', ip: '17.58.0.1' }), ['Apple Mail', true]);
  assert.deepStrictEqual(kind({ ua: 'Mozilla/5.0 (X11; Linux)', net: '30031' }), ['Mail security check', true]);
  assert.deepStrictEqual(kind({ ua: 'python-requests/2.31' }), ['Mail security check', true]);
  assert.deepStrictEqual(kind({ ua: 'Mozilla/5.0 (Linux; Android 14) Mobile Safari', net: '55836' }), ['Phone browser', false]);
  clear();
  await T.send({ to: 'a@example.com', subject: 'S', html: 'x' }, BOSS, async () => {});
  const { id, at } = mine()[0];
  const t = Date.parse(at);
  assert.equal(T.seen(id, 'open', t + 3000, { ua: gmail }), false); // too soon
  assert.equal(T.seen(id, 'click', t + 40000, { ua: 'curl/8' }), false);
  assert.equal(T.seen(id, 'open', t + 41000, { ua: 'curl/8' }), false); // the same checker: not noted again
  assert.deepStrictEqual([mine()[0].first, mine()[0].click], [undefined, undefined]);
  assert.equal(T.seen(id, 'open', t + 90000, { ua: gmail }), true);
  assert.deepStrictEqual(Object.values(mine()[0].looks), [{ what: 'open', from: 'Gmail', why: 'soon' }, { what: 'click', from: 'Mail security check', why: 'auto' }, { what: 'open', from: 'Gmail' }]);
  assert.doesNotMatch(JSON.stringify(mine()[0]), /17\.58|Mozilla/); // no address, no app details
});

test('a test mail to the sender’s own other address is tracked, and only that address', async () => {
  clear();
  const sent = [];
  await T.send({ to: ['me@other.example', 'parent@other.example'], subject: 'S', html: 'x', testFor: { to: 'me@other.example', name: 'Me (test)' } }, BOSS, async (m) => sent.push([m.to, /\/api\/m\/o\//.test(m.html)]));
  assert.deepStrictEqual(sent, [['me@other.example', true], [['parent@other.example'], false]]);
  assert.deepStrictEqual(mine().map((r) => [r.name, r.who]), [['Me (test)', 'test']]);
});

test('a mail he wrote in Gmail: opens join his row, his own looks do not count', () => {
  clear();
  const t0 = Date.now();
  const id = T.dayOf(t0).replace(/-/g, '') + 'ab'.repeat(10);
  assert.throws(() => T.addGmail({ id, subject: 'Hi', to: ['mum@other.example'] }), /colleagues/);
  T.addGmail({ id, subject: 'Hi', to: ['Asha <asha@uprio.com>'] }, t0);
  assert.equal(T.rows(T.dayOf(t0), T.dayOf(t0)).rows.length, 0); // not in the hub's own list
  const row = () => T.withLooks([{ m: 'g:1', to: 'asha@uprio.com', subject: 'Hi', at: new Date(t0 + 3000).toISOString() }])[0];
  // his own browser: told before, and told after
  T.mineNow([id], t0 + 60000);
  assert.equal(T.seen(id, 'open', t0 + 62000), false);
  assert.equal(T.seen(id, 'open', t0 + 200000), true);
  T.mineNow([id], t0 + 204000);
  assert.equal(row().first, undefined);
  assert.equal(T.seen(id, 'open', t0 + 400000), true);
  assert.deepStrictEqual([row().n, Date.parse(row().first)], [1, t0 + 400000]);
  assert.equal(T.withLooks([{ m: 'g:1', to: 'asha@uprio.com', subject: 'Other', at: new Date(t0).toISOString() }])[0].px, undefined);
});

test('a mail to many pauses for Gmail’s limit, and loses nothing opened meanwhile', async () => {
  clear();
  const people = new Map(Array.from({ length: 45 }, (_, i) => ['t' + i + '@upriotutor.com', { name: 'T ' + i, who: 'tutor' }]));
  const pauses = [];
  T.configure({ url, people: () => people, pause: async (ms) => { pauses.push(ms); const f = path.join(DATA, 'mail-track', T.dayOf(Date.now()) + '.json'); const all = JSON.parse(fs.readFileSync(f)); Object.values(all)[0].first = 'kept'; fs.writeFileSync(f, JSON.stringify(all)); } });
  let n = 0;
  await T.send({ to: BOSS, bcc: [...people.keys()], subject: 'S', html: 'x' }, BOSS, async () => { n++; });
  assert.deepStrictEqual([n, pauses.length], [46, 2]);
  const l = T.rows(T.dayOf(Date.now()), T.dayOf(Date.now())).rows;
  assert.deepStrictEqual([l.length, new Set(l.map((r) => r.m)).size, l.filter((r) => r.first === 'kept').length], [45, 1, 1]);
});
