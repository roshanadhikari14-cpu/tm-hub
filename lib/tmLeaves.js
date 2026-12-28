// TM leaves and check-ins (the owner's own page): the TMs' office punches, leave, work from home and requests.
// From Lighthouse (HR > Employee Attendance), read with the senior TM's login. Only GET requests: approving or
// rejecting is done in Lighthouse. One saved copy (data/tm-leaves.json) so the page opens at once.
const fs = require('fs');
const path = require('path');
const { dataDir } = require('./paths');
const { fetchIn } = require('./net');

const BASE = 'https://backend.uprio.com/api/v2/';
const FILE = () => path.join(dataDir(), 'tm-leaves.json');
const MONTHS = 4; // this month and the three before it
const RULES = { lateRed: 5, lateAmber: 3, leaveMonth: 2, shortNotice: 2, noon: '12:00', balance: 1 };

const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const lastDay = (m) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10);
// the newest n months, oldest first
function monthsTo(today, n = MONTHS) {
  const out = [today.slice(0, 7)];
  while (out.length < n) out.unshift(addDays(out[0] + '-01', -1).slice(0, 7));
  return out;
}
// "11:09 am" -> "11:09", "02:45 pm" -> "14:45"; anything else (leave, wfh) -> ''
function clock(v) {
  const m = /^\s*(\d{1,2}):(\d{2})\s*([ap])m\s*$/i.exec(String(v || ''));
  if (!m) return '';
  return String((Number(m[1]) % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0)).padStart(2, '0') + ':' + m[2];
}
// ---------- one day ----------
// s: ontime | late | present (marked by the manager, no punch) | half | absent | leave | wfh | optional | none
// leave, wfh: how much of the day (0, 0.5 or 1). Lighthouse itself counts leave and work from home as "on time".
function slimDay(x) {
  const v = String(x.officeInTimeValue || '');
  const time = clock(v);
  const parts = new Map(); // the same half can be named in both lists
  for (const p of [...(x.leaves || []), ...(x.halfParts || [])]) if (p && p.leaveType) parts.set(p.dayPart || 'full', p.leaveType);
  let leave = 0;
  let wfh = 0;
  let optional = v === 'optional_holiday';
  for (const [part, type] of parts) {
    const n = part === 'full' ? 1 : 0.5;
    if (type === 'wfh') wfh += n;
    else if (type === 'optional') optional = true;
    else leave += n;
  }
  if (!parts.size) {
    if (v === 'leave') leave = 1;
    else if (v === 'half_day_leave') leave = 0.5;
    else if (v === 'wfh') wfh = 1;
  }
  leave = Math.min(1, leave);
  wfh = Math.min(1 - leave, wfh);
  let s = 'none';
  if (time && x.attendance !== 'absent') s = x.attendance === 'half_day' ? 'half' : x.officeInTime === 'late' ? 'late' : 'ontime';
  else if (optional) s = 'optional';
  else if (leave >= 0.5 && leave >= wfh) s = 'leave';
  else if (wfh) s = 'wfh';
  else if (x.attendance === 'absent') s = 'absent';
  else if (x.attendance === 'half_day') s = 'half';
  else if (x.attendance === 'present') s = 'present';
  const out = { d: x.date, s };
  if (time) out.t = time;
  if (leave) out.leave = leave;
  if (wfh) out.wfh = wfh;
  if (x.lopDays) out.lop = x.lopDays;
  return out;
}
const slimRequest = (r, status) => ({
  id: String(r.id || r._id || ''), userId: Number(r.userId) || 0, name: r.employeeName || r.name || '', date: String(r.date || '').slice(0, 10),
  type: r.leaveType || '', part: r.dayPart || 'full', reason: String(r.reason || '').slice(0, 1200), status: status || r.status || '',
  asked: r.createdAt || '', by: r.reviewedByName || '', at: r.reviewedAt || '', note: r.reviewNote || '', cover: r.coverTmName || '', lop: r.lopDays || 0,
});

// ---------- reading Lighthouse ----------
const BUSY = [429, 502, 503, 504];
async function get(p, tries = 3) {
  const h = { Accept: 'application/json' };
  if (process.env.LIGHTHOUSE_AUTH) h.Authorization = process.env.LIGHTHOUSE_AUTH;
  if (process.env.LIGHTHOUSE_COOKIE) h.Cookie = process.env.LIGHTHOUSE_COOKIE;
  const r = await fetchIn(20000, 'Lighthouse', BASE + p, { headers: h });
  if (BUSY.includes(r.status) && tries > 1) {
    await new Promise((ok) => setTimeout(ok, (4 - tries) * 1200));
    return get(p, tries - 1);
  }
  if (r.status === 401) throw new Error('Lighthouse refused the saved login. Paste a fresh one in Settings.');
  if (!r.ok) throw new Error(`Lighthouse answered ${r.status}`);
  return (await r.json()).data || {};
}
async function history() {
  const page = (n) => get(`employee-leave/team-history?page=${n}&pageSize=100`);
  const first = await page(1);
  const all = [...(first.requests || [])];
  for (let n = 2; n <= Math.min(Number(first.totalPages) || 1, 10); n++) all.push(...((await page(n)).requests || []));
  return all;
}
function load() {
  try {
    return JSON.parse(fs.readFileSync(FILE(), 'utf8'));
  } catch {
    return null;
  }
}
let running = null;
function sync(today) {
  if (!running) running = doSync(today).finally(() => (running = null));
  return running;
}
async function doSync(today) {
  const months = monthsTo(today);
  const board = (m) => get(`employee-attendance/reportees?startDate=${m}-01&endDate=${lastDay(m) < today ? lastDay(m) : today}`);
  // two at a time: Lighthouse answers "busy" to more
  const [a, b] = await Promise.all([board(months[0]), board(months[1])]);
  const [c, d] = await Promise.all([board(months[2]), board(months[3])]);
  const [past, waiting] = await Promise.all([history(), get('employee-leave/pending')]);
  const store = assemble([a, b, c, d], past, waiting.requests || [], months, today);
  if (!store.people.length) throw new Error('Lighthouse returned no attendance, so the saved copy was kept.');
  fs.mkdirSync(path.dirname(FILE()), { recursive: true });
  fs.writeFileSync(FILE(), JSON.stringify(store));
  return store;
}
function assemble(boards, past, waiting, months, today) {
  const people = new Map();
  const holidays = {};
  for (const j of boards) {
    for (const h of j.holidays || []) holidays[h.date] = { name: h.name, optional: Boolean(h.isOptional) };
    for (const r of j.reportees || []) {
      if (r.role !== 'TUTOR_MANAGER') continue;
      const p = people.get(r.userId) || { days: [] };
      people.set(r.userId, { id: r.userId, name: r.name, balance: r.leaveBalance || null, days: [...p.days, ...(r.days || []).map(slimDay)] });
    }
  }
  const req = new Map();
  for (const r of past) req.set(String(r.id), slimRequest(r));
  for (const r of waiting) req.set(String(r.id), slimRequest(r, 'pending'));
  return { at: new Date().toISOString(), today, months, holidays, people: [...people.values()], requests: [...req.values()].sort((x, y) => y.date.localeCompare(x.date)) };
}

// ---------- the figures ----------
const mid = (list) => { const s = [...list].sort(); return s.length ? s[Math.floor((s.length - 1) / 2)] : ''; };
const days = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;
const list = (a) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}` : a[0] || '');
const monthName = (m) => new Date(m + '-15T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' });
const dayName = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
function count(ds) {
  const c = { working: 0, ontime: 0, late: 0, present: 0, half: 0, absent: 0, leave: 0, wfh: 0, optional: 0, lop: 0 };
  for (const x of ds) {
    if (x.s === 'none') continue;
    c.working++;
    if (['ontime', 'late', 'present', 'half', 'absent', 'optional'].includes(x.s)) c[x.s]++;
    c.leave += x.leave || 0;
    c.wfh += x.wfh || 0;
    c.lop += x.lop || 0;
  }
  const seen = c.ontime + c.late;
  c.rate = seen ? Math.round((c.ontime / seen) * 100) : null;
  return c;
}
// what needs his eye; every rule is written on the page
function concerns(p, byMonth, total, requests) {
  const out = [];
  const add = (level, text) => out.push({ level, text });
  const asked = new Set(requests.filter((r) => r.status === 'pending').map((r) => r.date));
  const gone = p.days.filter((x) => x.s === 'absent' && !asked.has(x.d)).map((x) => x.d);
  if (gone.length) add('red', `Marked absent on ${days(gone.length)} with no leave request (${gone.length > 1 ? `${dayName(gone[0])} to ${dayName(gone[gone.length - 1])}` : dayName(gone[0])})`);
  if (total.lop) add('red', `${days(total.lop)} of loss of pay`);
  const late = byMonth.filter((m) => m.late >= RULES.lateAmber);
  if (late.length) add(late.some((m) => m.late >= RULES.lateRed) ? 'red' : 'amber', `Late ${list(late.map((m) => `${m.late} times in ${monthName(m.month)}`))}`);
  const noon = p.days.filter((x) => x.s === 'late' && x.t >= RULES.noon).length;
  if (noon) add('amber', `Came after 12 noon on ${days(noon)}`);
  const off = byMonth.filter((m) => m.leave > RULES.leaveMonth);
  if (off.length) add('amber', `Took ${list(off.map((m) => `${days(m.leave)} of leave in ${monthName(m.month)}`))}`);
  const short = requests.filter((r) => r.status !== 'rejected' && r.status !== 'cancelled' && r.type !== 'optional' && r.type !== 'wfh' && r.asked && r.asked.slice(0, 10) >= r.date).length;
  if (short >= RULES.shortNotice) add('amber', `Asked for leave on the same day or later ${short} times`);
  return out;
}
// names: { userId: { name, photo } } of the hub's own team
function summary(store, { from, to, today, names = {} }) {
  const inside = (d) => d >= from && d <= to;
  const people = store.people.map((p) => {
    const ds = p.days
      .filter((x) => inside(x.d))
      // nobody is absent before the day is over
      .map((x) => (x.d === today && x.s === 'absent' ? { d: x.d, s: 'none' } : x))
      // an approved request explains a day that still reads "absent"
      .map((x) => {
        const ok = x.s === 'absent' && store.requests.find((r) => r.userId === p.id && r.date === x.d && r.status === 'approved' && r.part === 'full');
        return !ok ? x : ok.type === 'wfh' ? { ...x, s: 'wfh', wfh: 1 } : ok.type === 'optional' ? { ...x, s: 'optional' } : { ...x, s: 'leave', leave: 1 };
      });
    const months = store.months.filter((m) => m >= from.slice(0, 7) && m <= to.slice(0, 7)).map((m) => ({ month: m, ...count(ds.filter((x) => x.d.startsWith(m))) }));
    const total = count(ds);
    const requests = store.requests.filter((r) => r.userId === p.id && inside(r.date));
    const flags = concerns({ days: ds }, months, total, requests);
    const left = p.balance ? (Number(p.balance.casual) || 0) + (Number(p.balance.earned) || 0) : null;
    if (left != null && left < RULES.balance) flags.push({ level: 'amber', text: `Only ${days(Math.round(left * 100) / 100)} of leave left` });
    const n = names[p.id] || {};
    return { id: p.id, name: n.name || p.name, photo: n.photo || '', balance: p.balance, total, months, usual: mid(ds.filter((x) => x.t).map((x) => x.t)), days: ds, flags, level: flags.some((f) => f.level === 'red') ? 'red' : flags.length ? 'amber' : '' };
  });
  const sum = (k) => people.reduce((n, p) => n + p.total[k], 0);
  const team = Object.fromEntries(['working', 'ontime', 'late', 'absent', 'leave', 'wfh', 'optional', 'present', 'half'].map((k) => [k, sum(k)]));
  team.rate = team.ontime + team.late ? Math.round((team.ontime / (team.ontime + team.late)) * 100) : null;
  const named = (r) => ({ ...r, name: (names[r.userId] || {}).name || r.name });
  const live = store.requests.filter((r) => r.status === 'approved');
  return {
    from, to, today, at: store.at, months: store.months, rules: RULES, team, people,
    holidays: Object.fromEntries(Object.entries(store.holidays).filter(([d]) => inside(d))),
    pending: store.requests.filter((r) => r.status === 'pending').map(named).sort((a, b) => a.date.localeCompare(b.date)),
    away: live.filter((r) => r.date >= today).map(named).sort((a, b) => a.date.localeCompare(b.date)),
    requests: store.requests.filter((r) => inside(r.date)).map(named),
    // the top of the page, whatever period is chosen: today, and the newest requests already answered
    now: store.people.map((p) => {
      const x = p.days.find((y) => y.d === today) || null;
      const n = names[p.id] || {};
      return { id: p.id, name: n.name || p.name, photo: n.photo || '', day: x && x.s === 'absent' ? { d: x.d, s: 'none' } : x };
    }),
    holiday: (store.holidays[today] || {}).optional ? '' : (store.holidays[today] || {}).name || '',
    latest: store.requests.filter((r) => r.status !== 'pending').map(named).sort((a, b) => String(b.asked).localeCompare(String(a.asked)) || b.date.localeCompare(a.date)).slice(0, 8),
  };
}
// "3m" = this month and the two before it, or one month "2026-11"
function period(key, today) {
  const months = monthsTo(today);
  if (months.includes(key)) return { key, from: key + '-01', to: lastDay(key) < today ? lastDay(key) : today };
  return { key: '3m', from: months[1] + '-01', to: today };
}
module.exports = { sync, load, summary, period, slimDay, clock, monthsTo, assemble, RULES };
