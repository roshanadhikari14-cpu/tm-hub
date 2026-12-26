// The Vantage extension, run against a pretend Chrome whose internet can be off for a while.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const code = fs.readFileSync(path.join(__dirname, '../tools/autorefresh/background.js'), 'utf8');

function start(iso, answer) {
  const w = { store: {}, notes: [], runs: 0, reloads: 0, badge: '', now: Date.parse(iso) };
  const on = { addListener() {} };
  const chrome = {
    alarms: { create() {}, onAlarm: on },
    runtime: { getManifest: () => ({ version: '9' }), onInstalled: on, onStartup: on, onMessage: on },
    storage: { local: { get: async (k) => structuredClone({ [k]: w.store[k] }), set: async (o) => void Object.assign(w.store, structuredClone(o)) } },
    windows: { create: async () => ({ id: 1 }), remove: async () => {} },
    tabs: { create: async (o) => ((w.url = o.url), { id: 1 }), get: async () => ({ status: 'complete', url: w.url }), reload: async () => void w.reloads++, remove: async () => {} },
    action: { setBadgeText: (o) => (w.badge = o.text), setBadgeBackgroundColor() {} },
    notifications: { create: (o) => w.notes.push(o.message) },
    scripting: {
      executeScript: async (o) => {
        const a = answer(w, w.url);
        if (a === 'offline') throw new Error('Frame with ID 0 is showing error page');
        if (o.files) w.runs++;
        return [{ result: a }];
      },
    },
  };
  class Clock extends Date { constructor(...a) { super(...(a.length ? a : [w.now])); } static now() { return w.now; } }
  w.api = new Function('chrome', 'self', 'importScripts', 'setTimeout', 'Date', code + '\nreturn { tick, runAll };')(chrome, {}, () => {}, (f, ms) => { w.now += ms; setImmediate(f); }, Clock);
  return w;
}

test('internet back after a few seconds: the page is loaded again and the run succeeds', async () => {
  const w = start('2026-12-25T10:25:00+05:30', (x) => (x.reloads < 2 ? 'offline' : 'SENT 311'));
  await w.api.tick();
  assert.equal(w.store.results.Renewals.ok, true);
  assert.equal(w.runs, 1);
  await w.api.tick();
  assert.equal(w.runs, 1); // done for this slot
  assert.deepEqual(w.notes, []);
});

test('still offline: tried again at the next ticks, one message at the end, then left alone', async () => {
  const w = start('2026-12-25T10:25:00+05:30', () => 'offline');
  for (let i = 0; i < 7; i++) { await w.api.tick(); w.now += 300000; }
  assert.equal(w.store.slots.Renewals.tries, 4);
  assert.equal(w.notes.length, 1);
  assert.match(w.store.results.Renewals.msg, /internet/);
});

test('a failed slot is made good later, and only the job that failed runs again', async () => {
  let up = false;
  const w = start('2026-12-25T19:25:00+05:30', (x, url) => (!up && /renewals/.test(url) ? 'offline' : 'SENT'));
  await w.api.tick();
  assert.equal(w.store.results.Tutors.ok, true);
  assert.equal(w.store.results.Renewals.ok, false);
  assert.equal(w.badge, '!');
  up = true;
  await w.api.tick();
  assert.equal(w.runs, 2);
  assert.equal(w.store.results.Renewals.ok, true);
  assert.equal(w.badge, '');
});

test('nothing runs on a Sunday', async () => {
  const w = start('2026-12-27T12:00:00+05:30', () => 'SENT');
  await w.api.tick();
  assert.equal(w.runs, 0);
});

test('the popup reloads the extension when older code is running, but not over and over', async () => {
  const popup = fs.readFileSync(path.join(__dirname, '../tools/autorefresh/popup.js'), 'utf8');
  const open = async (store) => {
    let reloads = 0;
    const el = {};
    const chrome = {
      runtime: { reload: () => reloads++ },
      storage: { local: { get: async (k) => Object.fromEntries([k].flat().filter((x) => x in store).map((x) => [x, store[x]])), set: async (o) => void Object.assign(store, o) } },
    };
    new Function('chrome', 'document', 'fetch', popup)(chrome, { getElementById: () => el }, async () => ({ json: async () => ({ version: '1.3' }) }));
    await new Promise((r) => setTimeout(r, 20));
    return reloads;
  };
  const old = {};
  assert.equal(await open(old), 1);
  assert.equal(await open(old), 0);
  assert.equal(await open({ bg: '1.3' }), 0);
});
