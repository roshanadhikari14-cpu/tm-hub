// The Chrome extension puts its Gmail script into tabs that were open before it was loaded or updated.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const code = fs.readFileSync(path.join(__dirname, '../tools/autorefresh/background.js'), 'utf8');
test('only Gmail tabs without a working script get it, and one that refuses does not stop the others', async () => {
  const on = { addListener() {} };
  const put = [];
  const chrome = {
    alarms: { create() {}, onAlarm: on },
    runtime: { getManifest: () => ({ version: '9' }), onInstalled: on, onStartup: on, onMessage: on },
    storage: { local: { get: async () => ({}), set: async () => {} } },
    tabs: {
      query: async () => [{ id: 1, status: 'complete' }, { id: 2, status: 'complete' }, { id: 3, status: 'loading' }, { id: 4, status: 'complete', discarded: true }, { id: 5, status: 'complete' }],
      sendMessage: async (id) => { if (id === 1) return true; throw new Error('Receiving end does not exist.'); },
    },
    scripting: { executeScript: async (o) => { put.push([o.target.tabId, o.files[0]]); if (o.target.tabId === 2) throw new Error('no access'); } },
  };
  await new Function('chrome', 'self', 'importScripts', code + '\nreturn gmailTabs;')(chrome, {}, () => {})();
  assert.deepStrictEqual(put, [[2, 'gmail.js'], [5, 'gmail.js']]);
});
