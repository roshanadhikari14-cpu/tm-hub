const test = require('node:test');
const assert = require('node:assert');
const { due } = require('../lib/autoRefresh');

const nowMs = Date.parse('2026-12-05T15:00:00+05:30');
const at = (time, day = 'Sat') => ({ time, day });
const ago = (min) => new Date(nowMs - min * 60000).toISOString();

test('data older than 25 minutes is refreshed, newer data is left alone', () => {
  assert.equal(due(at('15:00'), ago(26), nowMs), true);
  assert.equal(due(at('15:00'), ago(24), nowMs), false);
  assert.equal(due(at('15:00'), null, nowMs), true);
});
test('only from 11 AM to 8 PM, Monday to Saturday', () => {
  assert.equal(due(at('10:59'), ago(60), nowMs), false);
  assert.equal(due(at('11:00'), ago(60), nowMs), true);
  assert.equal(due(at('20:10'), ago(60), nowMs), true);
  assert.equal(due(at('20:11'), ago(60), nowMs), false);
  assert.equal(due(at('15:00', 'Sun'), ago(60), nowMs), false);
});
