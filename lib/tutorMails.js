// Tutor mails (the owner's own page): late check-ins and unplanned leaves of the team's tutors for any dates.
// Both come from Lighthouse (Attendance & Leave > Tutor Checkin and Tutor Leaves). Once a day, from 5 PM, they are
// saved as files (one per month, synced to the database), so the page opens from the saved copy at once.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { dataDir } = require('./paths');

const BASE = 'https://backend.uprio.com/api/v2/';
const AT = '17:00'; // check-in ends about 4:30 PM, so everyone's time is in by then
const KEEP_FRESH = 7; // days read again on every save: Lighthouse entries are corrected afterwards
const FIRST = 60; // days read the first time
const MAX_RANGE = 92;
const DIR = () => path.join(dataDir(), 'tutor-days');
const MONTH = (m) => path.join(DIR(), m + '.json');
const META = () => path.join(DIR(), 'meta.json');
const SETTINGS = () => path.join(dataDir(), 'tutor-mails.json');

const read = (f, fb) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return fb;
  }
};
const write = (f, v) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(v));
};

// ---------- dates (India) ----------
const ist = (iso) => new Date(new Date(iso).getTime() + 5.5 * 3600000).toISOString();
const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && !isNaN(Date.parse(d));
function range(from, to, today) {
  if (!isDay(from) || !isDay(to)) throw new Error('Choose both dates.');
  if (to > today) to = today;
  if (from > to) throw new Error('The first date is after the last date.');
  if (daysBetween(from, to) >= MAX_RANGE) throw new Error(`Choose at most ${MAX_RANGE} days.`);
  return { from, to };
}
function cutoffOf(t) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(t || ''))) throw new Error('The late time should look like 15:55.');
  return t;
}

// ---------- reading Lighthouse ----------
function headers() {
  const h = { Accept: 'application/json' };
  if (process.env.LIGHTHOUSE_AUTH) h.Authorization = process.env.LIGHTHOUSE_AUTH;
  if (process.env.LIGHTHOUSE_COOKIE) h.Cookie = process.env.LIGHTHOUSE_COOKIE;
  return h;
}
const BUSY = [429, 502, 503, 504];
async function get(p, tries = 3) {
  const r = await fetch(BASE + p, { headers: headers(), signal: AbortSignal.timeout(25000) });
  if (BUSY.includes(r.status) && tries > 1) {
    await new Promise((ok) => setTimeout(ok, (4 - tries) * 1500));
    return get(p, tries - 1);
  }
  if (BUSY.includes(r.status)) throw new Error('Lighthouse is busy right now. Please try again in a minute.');
  if (r.status === 401) throw new Error('Lighthouse refused the saved login. Paste a fresh one in Settings.');
  if (!r.ok) throw new Error(`Lighthouse answered ${r.status}`);
  return r.json();
}
// run fn over a list, two at a time (more at once and Lighthouse answers "busy")
async function inPairs(list, fn) {
  const out = [];
  for (let i = 0; i < list.length; i += 2) out.push(...(await Promise.all(list.slice(i, i + 2).map(fn))));
  return out;
}
// the days from..to cut into weeks: Lighthouse answers one week in a fraction of a second, two months in many
function weeks(from, to) {
  const out = [];
  for (let a = from; a <= to; a = addDays(a, 7)) out.push([a, addDays(a, 6) < to ? addDays(a, 6) : to]);
  return out;
}
// every page of a list
async function pages(url) {
  const first = await get(url(1));
  const total = Math.min(Number(first.totalPages) || 1, 60);
  const rest = await inPairs(Array.from({ length: total - 1 }, (_, i) => i + 2), (p) => get(url(p)));
  return [first, ...rest].flatMap((j) => j.docs || []);
}
const nameOf = (p) => (p ? p.fullName || [p.firstName, p.lastName].filter(Boolean).join(' ') : '');
function slimCheckin(d) {
  const t = d.tutorDetails || {};
  const m = d.managerDetails || {};
  return {
    date: ist(d.date).slice(0, 10),
    row: { id: t.id, name: nameOf(t), email: t.email || '', tm: nameOf(m), tmEmail: m.email || '', status: d.checkInStatus || '', time: d.checkInTime ? ist(d.checkInTime).slice(11, 16) : '' },
  };
}
const slimLeave = (x) => ({ id: x.id, tutorId: x.tutorId, name: x.tutorName || '', email: x.tutorEmail || '', tm: x.tutorManagerName || '', from: ist(x.fromDate).slice(0, 10), to: ist(x.toDate).slice(0, 10), remarks: x.remarks || '' });

const meta = () => read(META(), { at: null, from: null, day: null, leaves: [] });
// one save at a time in this server
let running = null;
function sync(today, opts = {}) {
  if (!running) running = doSync(today, opts).finally(() => (running = null));
  return running;
}
// opts.from: an earlier first day somebody asked for. opts.daily: marks today's 5 PM save as done.
async function doSync(today, { from, daily } = {}) {
  const old = meta();
  let start = old.from ? addDays(today, -KEEP_FRESH) : addDays(today, -FIRST);
  // days missed since the last save (the hub or Lighthouse was down) are read too
  if (old.at && ist(old.at).slice(0, 10) < start) start = ist(old.at).slice(0, 10);
  if (from && from < (old.from || start)) start = from;
  const q = (k, v) => `${encodeURIComponent(`filter[date][${k}]`)}=${encodeURIComponent(new Date(v).toISOString())}`;
  const between = ([a, b]) => `${q('$gte', a + 'T00:00:00+05:30')}&${q('$lte', b + 'T23:59:59.999+05:30')}`;
  const checkins = (await inPairs(weeks(start, today), (w) => pages((p) => `user-check-in?page=${p}&pageSize=100&${between(w)}`))).flat();
  const leaves = await pages((p) => `tutor-leaves?page=${p}&pageSize=100`);
  if (!leaves.length && old.leaves.length) throw new Error('Lighthouse returned no leaves, so the saved copy was kept.');
  const byDay = {};
  for (const d of checkins) {
    const { date, row } = slimCheckin(d);
    if (row.id) (byDay[date] = byDay[date] || []).push(row);
  }
  // a day Lighthouse returned nothing for keeps its saved copy
  const months = {};
  for (const day of Object.keys(byDay)) (months[day.slice(0, 7)] = months[day.slice(0, 7)] || []).push(day);
  for (const [m, days] of Object.entries(months)) {
    const file = read(MONTH(m), {});
    for (const d of days) file[d] = byDay[d];
    write(MONTH(m), file);
  }
  const next = {
    at: new Date().toISOString(),
    from: old.from && old.from < start ? old.from : start,
    day: daily ? today : old.day,
    leaves: leaves.filter((x) => x.leaveType === 'unplanned' && x.tutorId).map(slimLeave),
  };
  write(META(), next);
  return { days: Object.keys(byDay).length, checkins: checkins.length, unplanned: next.leaves.length };
}
// the saved copy for some dates
function load(from, to) {
  const m = meta();
  const days = {};
  for (let k = from.slice(0, 7); k <= to.slice(0, 7); k = addDays(k + '-28', 7).slice(0, 7)) {
    for (const [d, rows] of Object.entries(read(MONTH(k), {}))) if (d >= from && d <= to) days[d] = rows;
  }
  return { at: m.at, from: m.from, days, leaves: m.leaves };
}
const due = (now, doneDay) => now.time >= AT && doneDay !== now.date;

// ---------- one row per tutor ----------
// list: tutors to show even when they have nothing in these dates (the Vantage tutor list)
// times: tutors whose agreed check-in time is not the usual one, { tutorId: 'HH:MM' }
function build(store, { from, to, cutoff, list = [], times = {} }) {
  const by = new Map();
  const row = (id, o) => {
    const k = String(id);
    if (!by.has(k)) by.set(k, { id: k, name: '', email: '', tm: '', tmEmail: '', subject: '', grade: '', mobile: '', type: '', late: [], unplanned: [], checkins: 0, last: null });
    const r = by.get(k);
    for (const f of ['name', 'email', 'tm', 'tmEmail', 'subject', 'grade', 'mobile', 'type']) if (!r[f] && o[f]) r[f] = o[f];
    return r;
  };
  // Lighthouse's own details first, then what only the tutor list has
  for (const day of Object.keys(store.days).sort().reverse()) {
    if (day < from || day > to) continue;
    for (const c of store.days[day]) {
      const r = row(c.id, c);
      if (!r.last) r.last = { date: day, time: c.time, status: c.status };
      if (c.status !== 'checked_in' || !c.time) continue;
      r.checkins++;
      const by_ = mins(c.time) - mins(times[r.id] || cutoff);
      if (by_ > 0) r.late.unshift({ date: day, time: c.time, by: by_ });
    }
  }
  for (const l of store.leaves) {
    if (l.to < from || l.from > to) continue;
    const a = l.from < from ? from : l.from;
    const b = l.to > to ? to : l.to;
    row(l.tutorId, l).unplanned.push({ from: a, to: b, days: daysBetween(a, b) + 1, remarks: l.remarks });
  }
  for (const t of list) row(t.id, t);
  for (const r of by.values()) r.own = times[r.id] || '';
  for (const r of by.values()) r.unplanned.sort((a, b) => a.from.localeCompare(b.from));
  return [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// ---------- the mail ----------
const SIGN = '\n\nRegards,\n{sender}\n{title}';
const ENTRY = '**If any entry is wrong**\nReply to this mail and we will correct it.';
const LATE_WHY = '**Why this matters**\nClasses are confirmed from your check-in. A late check-in can mean your class is moved to another tutor, and the students lose continuity.';
// what Roshan asks for: word a day before, a backup in time, and the leave can still be cancelled
const leaveAsk = (tm) => `**Please inform us one day before**
- If you feel unwell, or think you may need leave, inform ${tm} and apply for it **at least one day before**.
- This gives us time to arrange a backup for your classes.
- If you feel better, you can **cancel the leave on the same day**.`;
const LEAVE_AVOID = '**Please try to avoid unplanned leave.** Your classes have to be moved to another tutor at short notice, and the students are affected. In a real emergency, inform us as early as you can.';
const STANDARD = {
  late: {
    subject: 'Late check-in: please check in by {cutoff}',
    body: `Dear {name},

Our records show that you checked in after **{cutoff}** on **{count_days}** ({period}).

**Your late check-ins**

{details}

**What we need from you**
- Check in by **{cutoff}** on every working day.
- If something is stopping you from checking in on time, speak to your Tutor Manager, {tm}.

${LATE_WHY}

${ENTRY}${SIGN}`,
  },
  unplanned: {
    subject: 'Unplanned leave: please inform us one day before',
    body: `Dear {name},

Our records show **{count_days}** of unplanned leave in your name ({period}).

**Your unplanned leave**

{details}

${leaveAsk('your Tutor Manager, {tm},')}

${LEAVE_AVOID}

${ENTRY}${SIGN}`,
  },
  // the owner's own words, to any tutors he picks
  custom: { subject: 'Message from {sender}', body: `Dear {name},\n\n[Type or paste your message here]${SIGN}` },
};
const BLANK = '[Type or paste your message here]';
// one mail to many tutors in BCC: nobody's name, dates or count can be in it
STANDARD.group_late = {
  subject: 'Reminder: please check in by {cutoff}',
  body: `Dear all,

You are receiving this mail because our records show a late check-in in your name ({period}).

**What we need from you**
- Check in by **{cutoff}** on every working day.
- If something is stopping you from checking in on time, speak to your Tutor Manager.

${LATE_WHY}${SIGN}`,
};
STANDARD.group_unplanned = {
  subject: 'Reminder: please inform us one day before a leave',
  body: `Dear all,

You are receiving this mail because our records show unplanned leave in your name ({period}).

${leaveAsk('your Tutor Manager')}

${LEAVE_AVOID}${SIGN}`,
};
STANDARD.group_custom = { subject: 'Message from {sender}', body: `Dear all,\n\n${BLANK}${SIGN}` };
// ready drafts for the Generate button, besides the standard (polite) one
const TONES = {
  late: {
    firm: { subject: 'Action needed: check in by {cutoff}', body: `Dear {name},\n\nYou checked in after **{cutoff}** on **{count_days}** ({period}).\n\n{details}\n\n**This needs to stop.** Classes are confirmed from check-in, and a late one puts your students' class at risk.\n\n**From the next working day**\n- Check in by **{cutoff}**, every day.\n- Reply to this mail with the reason for these delays.\n- Speak to {tm} if you need help.${SIGN}` },
    short: { subject: 'Late check-in: {period}', body: `Dear {name},\n\nYou checked in after **{cutoff}** on **{count_days}**:\n\n{details}\n\n**Please check in by {cutoff} on every working day.** If any entry is wrong, reply here.${SIGN}` },
  },
  unplanned: {
    firm: { subject: 'Action needed: unplanned leave', body: `Dear {name},\n\nYou took **{count_days}** of unplanned leave ({period}).\n\n{details}\n\n**This needs to be avoided.** Each unplanned leave moves your classes to another tutor at short notice.\n\n**From now on**\n- If you feel unwell, inform {tm} and apply **at least one day before**, so that we have a backup.\n- If you feel better, **cancel the leave on the same day**.\n- Reply to this mail with the reason for the leave above.${SIGN}` },
    short: { subject: 'Unplanned leave: {period}', body: `Dear {name},\n\nThis unplanned leave is recorded in your name:\n\n{details}\n\n**Please inform {tm} one day before** if you feel unwell, so that we have a backup. If you feel better, you can cancel the leave on the same day. Please try to avoid unplanned leave.${SIGN}` },
  },
  group_late: {
    firm: { subject: 'Action needed: check in by {cutoff}', body: `Dear all,\n\nYou are receiving this mail because you checked in late at least once ({period}).\n\n**From the next working day, check in by {cutoff}, every day.** Classes are confirmed from check-in, and a late one puts your students' class at risk.\n\nSpeak to your Tutor Manager if you need help.${SIGN}` },
    short: { subject: 'Reminder: check in by {cutoff}', body: `Dear all,\n\n**Please check in by {cutoff} on every working day.**${SIGN}` },
  },
  group_unplanned: {
    firm: { subject: 'Action needed: avoid unplanned leave', body: `Dear all,\n\nYou are receiving this mail because you took unplanned leave ({period}).\n\n**From now on**\n- If you feel unwell, inform your Tutor Manager and apply **at least one day before**, so that we have a backup.\n- If you feel better, **cancel the leave on the same day**.\n- Avoid unplanned leave.${SIGN}` },
    short: { subject: 'Reminder: inform us one day before a leave', body: `Dear all,\n\n**Please inform your Tutor Manager one day before** if you feel unwell, so that we have a backup. If you feel better, you can cancel the leave on the same day. Please try to avoid unplanned leave.${SIGN}` },
  },
};
const TYPES = ['late', 'unplanned', 'custom'];
const GROUP_FIELDS = ['period', 'cutoff', 'sender', 'title'];
const FIELDS = ['name', 'first', 'count', 'count_days', 'period', 'details', 'cutoff', 'tm', 'sender', 'title'];
// the fields a text may use, by its kind: 'late', 'group_late', ...
const fieldsFor = (key) => (key === 'custom' ? ['name', 'first', 'tm', 'cutoff', 'sender', 'title'] : key === 'group_custom' ? ['cutoff', 'sender', 'title'] : String(key).startsWith('group_') ? GROUP_FIELDS : FIELDS);
const unknown = (s, fields = FIELDS) => [...new Set((String(s).match(/\{[a-z_]+\}/gi) || []).filter((x) => !fields.includes(x.slice(1, -1))))];
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (d, o) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', ...o });
const clock = (t) => `${((mins(t) / 60 + 11) % 12 | 0) + 1}:${t.slice(3, 5)} ${mins(t) >= 720 ? 'PM' : 'AM'}`;
const long = (n) => (n < 60 ? `${n} min` : `${Math.floor(n / 60)} h${n % 60 ? ` ${n % 60} min` : ''}`);
const period = (a, b) => (a === b ? fmt(a, { year: 'numeric' }) : `${fmt(a, a.slice(0, 4) === b.slice(0, 4) ? {} : { year: 'numeric' })} to ${fmt(b, { year: 'numeric' })}`);

function details(type, row) {
  const th = (t) => `<th style="padding:8px 14px;text-align:left;background:#f4f8fc;border:1px solid #e3e9f1">${t}</th>`;
  const td = (t) => `<td style="padding:8px 14px;border:1px solid #e3e9f1">${esc(t)}</td>`;
  const day = (d) => fmt(d, { weekday: 'short', year: 'numeric' });
  const table = (heads, rows) => `<table style="border-collapse:collapse;margin:4px 0 14px"><thead><tr>${heads.map(th).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map(td).join('')}</tr>`).join('')}</tbody></table>`;
  if (type === 'late') return table(['Date', 'Check-in time', 'Late by'], row.late.map((l) => [day(l.date), clock(l.time), long(l.by)]));
  return table(['Leave date', 'Days'], row.unplanned.map((l) => [l.from === l.to ? day(l.from) : `${day(l.from)} to ${day(l.to)}`, l.days]));
}
// the text of one paragraph: **bold**, "- " lists and links, everything else as typed
function rich(text) {
  const inline = (s) => s.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)]/g, (u) => `<a href="${u}">${u}</a>`);
  let out = '';
  let list = false;
  let open = false;
  for (const line of esc(text).split('\n')) {
    const item = /^\s*- /.test(line);
    if (item && !list) out += (open ? '</p>' : '') + '<ul style="margin:0 0 14px;padding-left:22px">';
    if (!item && list) out += '</ul>';
    if (item) (out += `<li>${inline(line.replace(/^\s*- /, ''))}</li>`), (open = false);
    else (out += (open ? '<br>' : '<p style="margin:0 0 14px">') + inline(line)), (open = true);
    list = item;
  }
  return out + (list ? '</ul>' : open ? '</p>' : '');
}
// row: the tutor, or nothing for a group mail
function mail({ type, row, from, to, cutoff, subject, body, sender }) {
  const v = { period: period(from, to), cutoff: clock((row && row.own) || cutoff), sender: sender.name, title: sender.title || '' };
  if (row) {
    const n = type === 'late' ? row.late.length : row.unplanned.reduce((s, l) => s + l.days, 0);
    Object.assign(v, { name: row.name, first: row.name.split(/\s+/)[0], count: n, count_days: `${n} day${n === 1 ? '' : 's'}`, tm: row.tm || 'your manager' });
  }
  const fill = (s) => s.replace(/\{([a-z_]+)\}/g, (m, k) => (k in v ? String(v[k]) : m));
  const html = String(body).replace(/\r/g, '').split(/\n{2,}/).map((p) => p.split('{details}').map((x) => (x.trim() ? rich(fill(x.trim())) : '')).join(row ? details(type, row) : '')).join('');
  return { subject: fill(String(subject)).replace(/\s+/g, ' ').trim(), html: `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;line-height:1.55;color:#0f1b2d;max-width:640px">${html}</div>` };
}

// a draft written by the model: blank lines, the table of dates and the sign-off are put in here, so they are never missing
function fromParagraphs(list, table) {
  const out = (Array.isArray(list) ? list : []).map((p) => String(p).trim()).filter((p) => p && !/^(regards|best|thanks|thank you|sincerely|warm regards)[,\s]*$/i.test(p) && !/\{(sender|title)\}/.test(p));
  if (!out.length) throw new Error('The draft came back empty. Try again.');
  if (table && !out.some((p) => p.includes('{details}'))) out.splice(Math.min(2, out.length), 0, '{details}');
  return out.reduce((s, p, i) => s + (i ? (/^- /.test(p) && /^- /.test(out[i - 1]) ? '\n' : '\n\n') : '') + p, '') + SIGN;
}

// ---------- addresses and files typed on the page ----------
const ADDRESS = /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[a-z]{2,}$/i;
function addresses(v, what) {
  const list = [...new Set((Array.isArray(v) ? v : String(v || '').split(/[\s,;]+/)).map((x) => String(x).trim().toLowerCase()).filter(Boolean))];
  const bad = list.filter((x) => !ADDRESS.test(x));
  if (bad.length) throw new Error(`${what}: ${bad.join(', ')} is not a mail address.`);
  if (list.length > 50) throw new Error(`${what}: at most 50 addresses.`);
  return list;
}
const MAX_FILES = 2.5 * 1024 * 1024; // Vercel takes 4.5 MB a request, and files grow by a third on the way
const BLOCKED = /\.(exe|bat|cmd|com|js|jse|vbs|vbe|ps1|msi|scr|jar|apk|dll|lnk|iso|reg|hta|cpl|sys)$/i; // Gmail refuses these
function files(list) {
  const out = (Array.isArray(list) ? list : []).map((f) => ({ filename: String((f && f.name) || '').replace(/[\\/\r\n"]/g, '_').slice(0, 150), contentType: /^[\w.+-]+\/[\w.+-]+$/.test(String(f && f.type)) ? f.type : 'application/octet-stream', content: Buffer.from(String((f && f.data) || ''), 'base64') }));
  if (out.length > 10) throw new Error('Attach at most 10 files.');
  for (const f of out) {
    if (!f.filename || !f.content.length) throw new Error(`${f.filename || 'A file'} is empty.`);
    if (BLOCKED.test(f.filename)) throw new Error(`Gmail does not accept ${f.filename}.`);
  }
  if (out.reduce((n, f) => n + f.content.length, 0) > MAX_FILES) throw new Error('The attachments are over 2.5 MB in all.');
  return out;
}
// what this mail is about, to know whether the same dates were already mailed
// (a custom message has no dates: its own words stand for them)
const datesOf = (type, row, text) => (type === 'custom' ? ['msg:' + crypto.createHash('sha1').update(text.subject + '\n' + text.body).digest('hex').slice(0, 16)] : type === 'late' ? row.late.map((l) => l.date) : row.unplanned.map((l) => (l.from === l.to ? l.from : `${l.from}/${l.to}`)));

// ---------- saved texts and what was sent ----------
// late after this time. A time saved before it became 3:55 PM (25 Dec 2026) has no cutoffSet and is not used.
const CUTOFF = '15:55';
function settings() {
  const s = read(SETTINGS(), {});
  return { times: s.times || {}, cutoff: (s.cutoffSet && s.cutoff) || CUTOFF, ccTm: s.ccTm !== false, texts: { ...STANDARD, ...(s.texts || {}) }, custom: Object.keys(s.texts || {}), sent: s.sent || [] };
}
function saveSettings(change) {
  const s = read(SETTINGS(), {});
  write(SETTINGS(), { ...s, ...change, ...(change.cutoff ? { cutoffSet: true } : {}) });
}
function saveText(type, text) {
  const texts = { ...(read(SETTINGS(), {}).texts || {}) };
  if (text) texts[type] = text;
  else delete texts[type];
  saveSettings({ texts });
}
const recordSent = (entry) => saveSettings({ sent: [entry, ...(read(SETTINGS(), {}).sent || [])].slice(0, 2000) });

module.exports = { fieldsFor, BLANK, fromParagraphs, TYPES, TONES, GROUP_FIELDS, addresses, files,  weeks, sync, load, meta, due, build, mail, range, cutoffOf, slimCheckin, unknown, datesOf, settings, saveSettings, saveText, recordSent, STANDARD, FIELDS, AT };
