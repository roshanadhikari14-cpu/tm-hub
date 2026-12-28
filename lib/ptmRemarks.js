// Post-PTM remarks for each meeting: the one written by the TM and the automatic one from the recording. Both are kept
// (owner, 28 Dec 2026): with a TM's remark in place, the automatic one sits beside it as `auto`. Saved in data/ptm-remarks.json (synced like the other data files).
const fs = require('fs');
const path = require('path');
const { dataDir } = require('./paths');

const FILE = () => path.join(dataDir(), 'ptm-remarks.json');
const AUTO = 'Auto (PTM recording)';
function load() {
  try {
    return JSON.parse(fs.readFileSync(FILE(), 'utf8'));
  } catch {
    return {};
  }
}
function set(id, text, by, extra = {}) {
  const db = load();
  const t = String(text || '').trim().slice(0, 2000);
  const old = db[id];
  const auto = old && (old.by === AUTO ? { text: old.text, at: old.at } : old.auto);
  if (t) db[id] = { text: t, by: by || '', at: new Date().toISOString(), ...extra, ...(auto ? { auto } : {}) };
  else if (auto) db[id] = { ...auto, by: AUTO, student: old.student, tm: old.tm }; // the TM's remark is taken out, the automatic one stays
  else delete db[id];
  return write(db, id);
}
// the automatic remark: never touches what the TM wrote
function setAuto(id, text, extra = {}) {
  const db = load();
  const auto = { text: String(text || '').trim().slice(0, 4000), at: new Date().toISOString() };
  if (!auto.text) return db[id] || null;
  const mine = own(db[id]);
  db[id] = mine ? { ...mine, auto } : { ...auto, by: AUTO, ...extra };
  return write(db, id);
}
// the remark a person wrote, or null
const own = (r) => (r && r.by !== AUTO ? r : null);
function write(db, id) {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(FILE(), JSON.stringify(db));
  return db[id] || null;
}
module.exports = { AUTO, load, set, setAuto, own };
