// Two servers, one database: no edit may be lost, and a failed save is tried again.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { merge } = require('../lib/merge');

const db = { 'tmhub:files': {}, 'tmhub:meta': {} };
let down = false;
global.fetch = async (_, o) => {
  if (down) return { ok: false, status: 500 };
  const out = JSON.parse(o.body).map(([cmd, t, k, v]) => {
    if (cmd === 'HGETALL') return Object.entries(db[t]).flat();
    if (cmd === 'HGET') return db[t][k] || null;
    if (cmd === 'HSET') db[t][k] = v;
    else delete db[t][k];
    return 1;
  });
  return { ok: true, json: async () => out.map((result) => ({ result })) };
};
function server() {
  const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-'));
  for (const f of ['persist', 'paths', 'neon', 'oracle']) delete require.cache[require.resolve('../lib/' + f)];
  const fake = (f, exports) => (require.cache[require.resolve('../lib/' + f)] = { exports, loaded: true, id: f });
  fake('paths', { DATA });
  fake('neon', { findUrl: () => '' });
  fake('oracle', { config: () => null });
  process.env.KV_REST_API_URL = 'http://db';
  process.env.KV_REST_API_TOKEN = 't';
  const p = require('../lib/persist');
  const f = path.join(DATA, 'x.json');
  return { ...p, read: () => JSON.parse(fs.readFileSync(f, 'utf8')), write: (v) => fs.writeFileSync(f, JSON.stringify(v)), drop: () => fs.rmSync(f) };
}

test('edits made on two servers at once are both kept', async () => {
  const a = server();
  const b = server();
  a.write({ tasks: [{ id: 1, t: 'one' }], on: true });
  await a.push();
  await b.pull();
  a.write({ tasks: [{ id: 2, t: 'two' }, { id: 1, t: 'one' }], on: true });
  b.write({ tasks: [{ id: 1, t: 'one, changed' }], on: false });
  await a.push();
  await b.push();
  await a.pull();
  assert.deepStrictEqual(a.read(), b.read());
  assert.deepStrictEqual(a.read(), { tasks: [{ id: 2, t: 'two' }, { id: 1, t: 'one, changed' }], on: false });
});
test('a failed save is reported, kept and saved by the next request', async () => {
  const a = server();
  const b = server();
  await a.pull();
  await b.pull();
  a.write({ kept: 1 });
  down = true;
  await assert.rejects(a.push());
  down = false;
  b.write({ ...b.read(), other: 2 });
  await b.push();
  await a.pull(); // must not overwrite the edit still waiting here
  assert.equal(a.read().kept, 1);
  await a.push();
  await b.pull();
  assert.equal(b.read().kept, 1);
  assert.equal(b.read().other, 2);
});
test('a removed file is removed everywhere', async () => {
  const a = server();
  const b = server();
  await a.pull();
  await b.pull();
  a.drop();
  await a.push();
  await b.pull();
  assert.throws(() => b.read());
});
test('merge: removals, logs and clashes', () => {
  assert.deepStrictEqual(merge({ a: 1, b: 2 }, { b: 2 }, { a: 1, b: 2, c: 3 }), { b: 2, c: 3 });
  assert.deepStrictEqual(merge({ a: 1 }, { a: 2 }, { a: 3 }), { a: 2 });
  assert.deepStrictEqual(merge([{ at: 1 }], [{ at: 2 }, { at: 1 }], [{ at: 3 }, { at: 1 }]), [{ at: 2 }, { at: 3 }, { at: 1 }]);
  assert.deepStrictEqual(merge([{ id: 1 }, { id: 2 }], [{ id: 2 }], [{ id: 1 }, { id: 2 }, { id: 3 }]), [{ id: 2 }, { id: 3 }]);
});
