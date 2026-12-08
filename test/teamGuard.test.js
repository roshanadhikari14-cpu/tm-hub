const test = require('node:test');
const assert = require('node:assert');
const { otherTeam } = require('../lib/teamGuard');

// made-up rows only
const rows = (stm, n) => Array.from({ length: n }, (_, i) => ({ id: String(i), name: 'S' + i, stm }));

test('rows from the owner team pass', () => {
  assert.strictEqual(otherTeam(rows('Asha Rao', 10), 'Asha'), '');
});

test('rows from another senior TM are refused', () => {
  const msg = otherTeam(rows('Ravi K', 10), 'Asha');
  assert.match(msg, /Ravi K/);
});

test('a few rows from another team are allowed', () => {
  assert.strictEqual(otherTeam(rows('Asha Rao', 9).concat(rows('Ravi K', 1)), 'Asha'), '');
});

test('no check when no name is set or rows carry no STM', () => {
  assert.strictEqual(otherTeam(rows('Ravi K', 10), ''), '');
  assert.strictEqual(otherTeam(rows('', 10), 'Asha'), '');
});
