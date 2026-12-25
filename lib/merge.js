// Two servers changed the same saved JSON file: put both changes together.
// base: the copy both started from. mine: this server's copy. theirs: the copy now in the database.
// Where both changed the very same value, mine (the later save) wins.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const isObj = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
const own = (o, k) => isObj(o) && Object.prototype.hasOwnProperty.call(o, k);
const keyOf = (x) => (isObj(x) && x.id != null ? 'id:' + x.id : JSON.stringify(x));

function merge(base, mine, theirs) {
  if (same(mine, theirs) || same(theirs, base)) return mine;
  if (same(mine, base)) return theirs;
  if (isObj(mine) && isObj(theirs)) {
    const out = {};
    for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      const inBase = own(base, k);
      if (!own(mine, k)) {
        // removed here (and untouched there), or added there
        if (inBase && same(theirs[k], base[k])) continue;
        out[k] = theirs[k];
      } else if (!own(theirs, k)) {
        if (inBase && same(mine[k], base[k])) continue;
        out[k] = mine[k];
      } else out[k] = merge(inBase ? base[k] : undefined, mine[k], theirs[k]);
    }
    return out;
  }
  // lists of records (tasks, logs): kept record by record
  if (Array.isArray(mine) && Array.isArray(theirs) && [...mine, ...theirs].every(isObj)) {
    const index = (l) => new Map((Array.isArray(l) ? l : []).map((x) => [keyOf(x), x]));
    const b = index(base);
    const m = index(mine);
    const t = index(theirs);
    if (m.size !== mine.length || t.size !== theirs.length) return mine; // the same record twice: not safe to match up
    const out = [];
    for (const [k, x] of t) {
      if (m.has(k)) out.push(merge(b.get(k), m.get(k), x));
      else if (!b.has(k) || !same(b.get(k), x)) out.push(x);
    }
    const added = [...m].filter(([k, x]) => !t.has(k) && (!b.has(k) || !same(b.get(k), x))).map(([, x]) => x);
    // new records go to the end they were added at (logs are newest first)
    return mine.length && added.length && keyOf(added[0]) === keyOf(mine[0]) ? [...added, ...out] : [...out, ...added];
  }
  return mine;
}
module.exports = { merge };
