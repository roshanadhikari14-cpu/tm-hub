const test = require('node:test');
const assert = require('node:assert');
const { onboardingWeek } = require('../lib/model');

// made-up tasks only
const task = (taskId, taskStatus, carried, tmName = 'TM One') => ({ taskId, taskStatus, carried, tmName });

test('onboarding is split into this week and what is left from last week', () => {
  const w = onboardingWeek(
    [task(1, 'Completed'), task(2, 'Completed'), task(3, 'Pending'), task(4, 'Pending', true), task(5, 'Completed', true), task(3, 'Pending', true), task(6, 'Pending', false, 'TM Two')],
    'tm one'
  );
  assert.deepStrictEqual(w, { due: 3, done: 2, open: 1, carried: 1 });
});
