const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const W = require('../tools/papers/watch');

test('does not start while a run is busy or just after a failure', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-watch-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const lock = path.join(dir, 'lock');
  const pause = path.join(dir, 'pause');
  assert.equal(W.busy(lock, pause), false);
  fs.writeFileSync(lock, '1');
  assert.equal(W.busy(lock, pause), true);
  const old = new Date(Date.now() - 2 * 3600000);
  fs.utimesSync(lock, old, old); // a run that died long ago
  assert.equal(W.busy(lock, pause), false);
  fs.writeFileSync(pause, 'x');
  assert.equal(W.busy(lock, pause), true);
});

test('the unattended run stays locked down and uses the worker from the work folder', () => {
  const a = W.CLAUDE_ARGS;
  assert.ok(a.includes('--restricted') && a.includes('--strict-mcp-config'));
  assert.equal(a[a.indexOf('--permission-mode') + 1], 'dontAsk');
  assert.ok(!a.some((x) => /bypass|dangerously/i.test(x)));
  assert.ok(W.prompt().includes('node ../tm-hub/tools/papers/worker.js next'));
  assert.ok(!W.prompt().includes('node tools/papers/worker.js'));
});
