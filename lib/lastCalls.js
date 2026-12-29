// The last connected call with each student's parent, and how long it lasted. A call that only reached voicemail is
// listed as connected by Lighthouse; it is left out here (lib/noAnswer.js).
const { fetchIn } = require('./net');
const { noAnswer } = require('./noAnswer');
// Lighthouse lists every connected parent call of a day (tm-work-report/details, metric parents.calls), so the last
// 30 days are read day by day. Finished days never change, so they are saved once (data/call-days.json).
const fs = require('fs');
const path = require('path');
const { dataDir } = require('./paths');
const { istDate, addDays } = require('./lighthouse');

const BASE = 'https://backend.uprio.com/api/v2/';
const FILE = () => path.join(dataDir(), 'call-days.json');
const KEEP_DAYS = 30;
const VERSION = 3; // of the saved days; a higher number has every day read again
const LONG_SECONDS = 4 * 60 + 30; // a call long enough to be a real conversation with the parent

function headers() {
  const h = { Accept: 'application/json' };
  if (process.env.LIGHTHOUSE_AUTH) h.Authorization = process.env.LIGHTHOUSE_AUTH;
  if (process.env.LIGHTHOUSE_COOKIE) h.Cookie = process.env.LIGHTHOUSE_COOKIE;
  return h;
}
const load = () => {
  try {
    const { _v, ...db } = JSON.parse(fs.readFileSync(FILE(), 'utf8'));
    return _v === VERSION ? db : {};
  } catch {
    return {};
  }
};
const save = (db) => {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(FILE(), JSON.stringify({ _v: VERSION, ...db }));
};

async function dayCalls(date) {
  const out = [];
  for (let page = 1; page < 10; page++) {
    const r = await fetchIn(60000, 'Lighthouse', `${BASE}tm-work-report/details?period=day&date=${date}&metric=parents.calls&page=${page}&pageSize=500`, { headers: headers() });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    const d = j.data || {};
    for (const x of d.items || []) if (x.connected && x.studentId) out.push({ s: x.studentId, a: x.at, sec: x.seconds || 0, inc: !!x.incoming, tm: x.tmName, ...(noAnswer(x) ? { no: 1 } : {}) });
    if (page >= (d.pages || 1)) break;
  }
  return out;
}

let mem = { at: 0, map: null };
async function lastCalls(days = KEEP_DAYS) {
  if (mem.map && Date.now() - mem.at < 3 * 60 * 1000) return mem.map;
  const today = istDate();
  const db = load();
  const want = [];
  for (let i = 0; i < days; i++) want.push(addDays(today, -i));
  // today is always read again; older days only when they are not saved yet
  const todo = want.filter((d) => d === today || d === addDays(today, -1) || !db[d]);
  const stopAt = Date.now() + (process.env.VERCEL ? 20000 : 90000);
  const queue = todo.slice();
  const worker = async () => {
    while (queue.length && Date.now() < stopAt) {
      const d = queue.shift();
      try {
        db[d] = await dayCalls(d);
      } catch (e) {
        if (!db[d]) db[d] = undefined;
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  // drop old days and days that failed
  for (const k of Object.keys(db)) if (!db[k] || k < addDays(today, -KEEP_DAYS)) delete db[k];
  save(db);
  const map = buildMap(db);
  mem = { at: Date.now(), map, missed: missedOf(db) };
  return map;
}
const bust = () => {
  mem.at = 0; // keep the old map: pages answer from it at once while a fresh one loads
};
function buildMap(db) {
  const map = {};
  const long = {};
  const missed = new Set();
  for (const d of Object.keys(db).sort()) for (const c of db[d] || []) {
    if (c.no) {
      missed.add(c.s);
      continue;
    }
    const cur = map[c.s];
    if (!cur || c.a > cur.at) map[c.s] = { at: c.a, seconds: c.sec, incoming: c.inc, tm: c.tm };
    if (c.sec >= LONG_SECONDS && (!long[c.s] || c.a > long[c.s].at)) long[c.s] = { at: c.a, seconds: c.sec };
  }
  for (const s of Object.keys(map)) map[s].long = long[s] || null;
  // only voicemail in these days: null, so that Lighthouse's own "last contact" (that voicemail) is not shown instead
  for (const s of missed) if (!map[s]) map[s] = null;
  return map;
}
// A done PTM where the parent stayed more than 4 minutes counts like a long call. Gives whichever is later:
// the long call, or { ptm, at, seconds } for the PTM (a PTM only has a day, so on the same day the call is kept).
const PTM_MINUTES = 4;
function longTalk(longCall, ptms) {
  let best = null;
  for (const p of ptms || []) if (p.minutes > PTM_MINUTES && (!best || p.date > best.date)) best = p;
  if (!best || (longCall && istDate(new Date(longCall.at)) >= best.date)) return longCall || null;
  return { ptm: true, at: `${best.date}T12:00:00+05:30`, seconds: Math.round(best.minutes * 60) };
}
// Lighthouse's own "last contact" of a student (a call, a PTM or a message) also counts calls nobody answered.
// call: what buildMap has for the student; missed: the times of the unanswered calls. Gives { lastContact, contacts30 }.
function trueContact({ lastContact, contacts30 }, call, missed = []) {
  const gone = missed.some((a) => Math.abs(new Date(a) - new Date(lastContact)) < 2000);
  let at = gone ? null : lastContact || null;
  if (call && (!at || new Date(call.at) > new Date(at))) at = call.at;
  return { lastContact: at, contacts30: contacts30 == null ? contacts30 : Math.max(0, contacts30 - missed.length) };
}
const missedOf = (db) => {
  const out = {};
  for (const list of Object.values(db)) for (const c of list || []) if (c.no) (out[c.s] = out[c.s] || []).push(c.a);
  return out;
};
// a student of the saved board with the contact put right
function withContact(s) {
  const map = instant();
  return { ...s, ...trueContact(s, map[s.id], (mem.missed || {})[s.id]) };
}
let running = null;
function refreshBg() {
  if (!running) running = lastCalls().catch(() => {}).finally(() => (running = null));
  return running;
}
// Never waits: the last known map (saved days are on disk) and a refresh in the background when it is old
function instant() {
  if (!mem.map) {
    const db = load();
    mem = { at: 0, map: buildMap(db), missed: missedOf(db) };
  }
  if (Date.now() - mem.at > 3 * 60 * 1000) refreshBg();
  return mem.map;
}
module.exports = { lastCalls, bust, instant, buildMap, longTalk, trueContact, withContact, LONG_SECONDS };
