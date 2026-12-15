// One codebase, one hub per team: several owners, and who counts as what.
const test = require('node:test');
const assert = require('node:assert/strict');
const Access = require('../lib/access');

const team = [{ name: 'Barnali Debnath', email: 'barnali@example.com' }];

test('a hub can have more than one owner, the first being the team admin', () => {
  const owner = ['dibya@example.com', 'roshan@example.com'];
  assert.equal(Access.roleOf('dibya@example.com', { owner, team }).role, 'owner');
  assert.equal(Access.roleOf('ROSHAN@example.com', { owner, team }).role, 'owner');
  assert.equal(Access.roleOf('barnali@example.com', { owner, team }).role, 'tm');
});

test('a single owner written as text still works', () => {
  assert.equal(Access.roleOf('roshan@example.com', { owner: 'roshan@example.com', team }).role, 'owner');
});

test('someone who is nobody on this hub gets no role, so one team cannot open the other\'s hub', () => {
  const r = Access.roleOf('dibya@example.com', { owner: ['roshan@example.com'], team });
  assert.equal(r.role, null);
});

test('an empty owner setting makes nobody an owner', () => {
  assert.equal(Access.roleOf('anyone@example.com', { owner: [], team }).role, null);
  assert.equal(Access.roleOf('', { owner: '', team }).role, null);
});
