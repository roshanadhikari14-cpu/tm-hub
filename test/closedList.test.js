const test = require('node:test');
const assert = require('node:assert');
const { snapOf, addSnap, closedItems } = require('../lib/model');

// made-up items in the shape openItems gives
const it = (id, name) => ({ id, link: `L${id}`, taskLink: '', flag: false, sort: 0, cells: [name, '1 Dec', '21d'] });

test('closed items keep the name and details from when they were open', () => {
  const base = { snap: snapOf({ nc15: [it('1', 'Made Up'), it('2', 'Other')] }) };
  const out = closedItems(base, 'nc15', ['2'], []);
  assert.deepStrictEqual(out, [{ id: '2', link: 'L2', taskLink: '', cells: ['Other', '1 Dec', '21d'] }]);
});

test('an item first seen after 10 AM is kept too', () => {
  const base = { snap: snapOf({ nc15: [it('1', 'Made Up')] }) };
  assert.equal(addSnap(base, { nc15: [it('1', 'Made Up'), it('3', 'Later')] }), true);
  assert.equal(addSnap(base, { nc15: [it('3', 'Later')] }), false);
  assert.equal(closedItems(base, 'nc15', ['3'], [])[0].cells[0], 'Later');
});

test('a baseline without details still names an NC-15 student from the student list', () => {
  const out = closedItems({ ids: {} }, 'nc15', ['9'], [{ id: 9, name: 'Found Name' }]);
  assert.equal(out[0].cells[0], 'Found Name');
  assert.match(out[0].link, /9$/);
  assert.equal(out[0].cells.length, 3);
});
