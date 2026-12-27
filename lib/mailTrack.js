// Mail tracker: which of the hub's mails to the team's TMs and to tutors were opened.
// Each of them gets their own copy, with a picture (1 pixel) and hub links that carry that copy's id. When the mail
// app loads the picture, or a link is clicked, the time is noted. Everyone else (the sender above all, whose own
// reading must not count) gets a copy without them. The mail text is never kept: name, address, subject and times only.
// One file per day, data/mail-track/<date>.json, as { id: entry }, so two servers' changes merge entry by entry.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { MAIN, teamId, dataDir } = require('./paths');

const KEEP_DAYS = 60;
const TOO_SOON = 15 * 1000; // a mail scanner looks within seconds; a person does not
const SAME_LOOK = 60 * 1000; // mail apps often fetch a picture twice
const LOOKS = 20; // kept per mail, for its history
const MINE = 20 * 1000; // the sender's own browser said it showed the mail: a look this close to that is his
const A_MINUTE = 21; // copies sent before a pause: Gmail lets one person send only so much a minute
const MOST = 60; // more people than this get one common mail without tracking, as their own copies would take too long
const AT_ONCE = 2000; // nobody opens two mails this close together: the mail app loaded them by itself
const DIR = () => path.join(dataDir(MAIN), 'mail-track');
const ID = /^(\d{4})(\d{2})(\d{2})[a-f0-9]{20}$/;
const validId = (id) => ID.test(String(id || ''));
const dayOf = (ms) => new Date(ms + 5.5 * 3600000).toISOString().slice(0, 10); // India date
const dateOfId = (id) => String(id).replace(/^(\d{4})(\d{2})(\d{2}).*$/, '$1-$2-$3');

function read(day) {
  try {
    return JSON.parse(fs.readFileSync(path.join(DIR(), day + '.json'), 'utf8'));
  } catch {
    return {};
  }
}
function write(day, all) {
  fs.mkdirSync(DIR(), { recursive: true });
  fs.writeFileSync(path.join(DIR(), day + '.json'), JSON.stringify(all));
}
function days() {
  try {
    return fs.readdirSync(DIR()).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).map((f) => f.slice(0, 10)).sort();
  } catch {
    return [];
  }
}

const esc = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const list = (v) => (Array.isArray(v) ? v : String(v || '').split(',')).map((x) => String(x).trim()).filter(Boolean);
const addrOf = (v) => ((/<([^>]+)>/.exec(v) || [])[1] || v).trim().toLowerCase();

// what sort of mail it is, for the filter
function kindOf(subject, who) {
  const s = String(subject || '');
  if (/^(Today's Tasks|Progress Update|Day Closure|Team Task Board)/.test(s)) return 'Daily tasks';
  if (/^Paper /.test(s)) return 'Paper analysis';
  if (/PTM/.test(s) && !/^(New task|Completed|Reminder)/.test(s)) return 'PTM';
  if (/^(New task|Completed|Reminder|Task )/.test(s)) return 'Tasks and reminders';
  if (/^Lecture not uploaded/.test(s)) return 'Lecture not uploaded';
  return who === 'tutor' ? 'Tutor mail' : 'Other';
}

// people(): Map of address -> { name, who: 'tm' | 'tutor' }; url: the hub's own address
let setup = null;
const configure = (o) => (setup = o);

// the pixel goes first: Gmail cuts long mails at the end
function mark(html, id, url, also) {
  const pixel = id ? `<img src="${url}/api/m/o/${id}.gif" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0">` : '';
  const line = also.length ? `<p style="font-family:Segoe UI,Arial,sans-serif;font-size:12px;color:#7a8799;margin:0 0 10px">Also sent to: ${also.map(esc).join(', ')}</p>` : '';
  let body = String(html || '');
  if (id) {
    body = body.replace(/href="([^"]+)"/g, (all, href) => {
      const to = href.replace(/&amp;/g, '&');
      if (to !== url && !to.startsWith(url + '/')) return all; // only the hub's own links
      return `href="${url}/api/m/c/${id}?to=${encodeURIComponent(to.slice(url.length) || '/')}"`;
    });
  }
  const at = /<body[^>]*>/i.exec(body);
  return at ? body.slice(0, at.index + at[0].length) + pixel + line + body.slice(at.index + at[0].length) : pixel + line + body;
}

// one mail -> a copy for each tracked person, and one for everybody else
function split(msg, from, { people, url }) {
  const who = people();
  const seen = new Set();
  const once = (v) => list(v).filter((x) => !seen.has(addrOf(x)) && seen.add(addrOf(x)));
  const to = once(msg.to);
  const cc = once(msg.cc);
  const bcc = once(msg.bcc);
  // msg.testFor: { to, name } is a test mail to an address of the sender's own, tracked like a TM's
  const t = msg.testFor;
  const known = (x) => who.get(addrOf(x)) || (t && addrOf(x) === addrOf(t.to) ? { name: t.name, who: 'test' } : undefined);
  const tracked = [...to, ...cc, ...bcc].filter((x) => known(x) && addrOf(x) !== addrOf(from));
  if (!tracked.length || tracked.length > MOST) return [{ msg }];
  // people in BCC are never named to anyone
  const shown = [...to, ...cc].filter((x) => addrOf(x) !== addrOf(from));
  const alsoFor = (own) => shown.filter((x) => !own.includes(x)).map((x) => (known(x) ? known(x).name : addrOf(x)));
  const copies = tracked.map((x) => {
    const id = dayOf(Date.now()).replace(/-/g, '') + crypto.randomBytes(10).toString('hex');
    return { id, person: { ...known(x), to: addrOf(x) }, msg: { ...msg, to: x, cc: undefined, bcc: undefined, html: mark(msg.html, id, url, alsoFor([x])), clean: mark(msg.html, '', url, alsoFor([x])) } }; // clean: for the sender's Sent folder
  });
  const rest = (l) => l.filter((x) => !tracked.includes(x));
  const left = { to: rest(to), cc: rest(cc), bcc: rest(bcc) };
  if (!left.to.length) [left.to, left.cc] = left.cc.length ? [left.cc, []] : [left.to, left.cc];
  const own = [...left.to, ...left.cc];
  if (own.length || left.bcc.length) {
    copies.push({ msg: { ...msg, to: own.length ? left.to : from, cc: left.cc.length ? left.cc : undefined, bcc: left.bcc.length ? left.bcc : undefined, html: mark(msg.html, '', url, alsoFor(own)) } });
  }
  return copies;
}

// Sends through deliver(msg). A failed copy is tried once more; the mail as a whole fails only when no copy went,
// so a caller that tries again never mails the same person twice.
async function send(msg, from, deliver) {
  if (!setup || teamId() !== MAIN) return deliver(msg);
  const copies = split(msg, from, setup);
  if (copies.length === 1 && !copies[0].id) return deliver(copies[0].msg);
  const at = new Date();
  const go = async (c) => {
    c.went = new Date().toISOString();
    try {
      const sent = await deliver(c.msg);
      c.thread = sent && sent.threadId;
      c.ok = true;
    } catch (e) {
      c.error = e;
    }
  };
  const m = crypto.randomBytes(6).toString('hex');
  // written down at once: somebody may open the mail before the whole run ends
  const keep = async (l) => {
    try {
      record(l, msg.subject, at, m);
      if (setup.save) await setup.save();
    } catch (e) {
      console.log('[mail tracker] ' + e.message); // a mail that went out is never reported as failed because of the list
    }
  };
  for (let i = 0; i < copies.length; i += 3) {
    if (i && i % A_MINUTE === 0) {
      await keep(copies.slice(i - A_MINUTE, i));
      await (setup.pause || ((ms) => new Promise((r) => setTimeout(r, ms))))(61000);
    }
    await Promise.all(copies.slice(i, i + 3).map(go));
  }
  if (!copies.some((c) => c.ok)) throw copies[0].error;
  // after no answer in time the copy may well have gone: trying again could mail that person twice
  for (const c of copies) if (!c.ok && !c.error.timeout) await go(c);
  await keep(copies);
}

// at: when the mail as a whole went, the same for all its copies; went: when that one copy was handed over
function record(copies, subject, at, m) {
  const byDay = {};
  for (const c of copies) {
    if (!c.id) {
      if (!c.ok) console.log('[mail tracker] the untracked copy failed: ' + c.error.message);
      continue;
    }
    const e = { m, at: at.toISOString(), went: c.went, to: c.person.to, name: c.person.name, who: c.person.who, subject: String(subject || '').slice(0, 160), kind: kindOf(subject, c.person.who), ok: Boolean(c.ok) };
    if (c.thread) e.thread = c.thread;
    if (!c.ok) e.error = String(c.error.message || c.error).slice(0, 200);
    (byDay[dateOfId(c.id)] = byDay[dateOfId(c.id)] || {})[c.id] = e;
  }
  for (const [day, add] of Object.entries(byDay)) {
    const all = read(day);
    // what was noted meanwhile (somebody opened it already) stays
    for (const [id, e] of Object.entries(add)) all[id] = { ...all[id], ...e };
    write(day, all);
  }
  const oldest = dayOf(at.getTime() - KEEP_DAYS * 86400000);
  for (const d of days()) if (d < oldest) fs.rmSync(path.join(DIR(), d + '.json'), { force: true });
}

// Who asked for the picture or the link: a mail app a person is using, or a machine checking mails by itself. The
// rules for machines follow github.com/ridh21/mail-tracker (MIT licence, (c) its authors). Only the answer is kept, never the address.
const MACHINE = /bot\b|crawler|spider|scanner|preview|headless|python-requests|python-urllib|curl\/|wget|go-http-client|java\/|libwww|httpclient|barracuda|mimecast|proofpoint|symantec|forcepoint|trendmicro|cisco|ironport|safelinks|linkscanner|urldefense/i;
// networks of hosting and mail-security companies. Not Google or Microsoft: their mail apps fetch pictures for real readers.
const MACHINE_NETS = new Set([16509, 14618, 30031, 26211, 22843, 15324, 13448, 20860, 14061, 24940, 16276]);
function sourceOf({ ua, ip = '', net = 0 } = {}) {
  if (ua === undefined) return { from: '', auto: false };
  if (/GoogleImageProxy/i.test(ua)) return { from: 'Gmail', auto: false };
  if (/YahooMailProxy/i.test(ua)) return { from: 'Yahoo Mail', auto: false };
  if (MACHINE.test(ua) || MACHINE_NETS.has(Number(net))) return { from: 'Mail security check', auto: true };
  // Apple Mail fetches every picture when a mail arrives, opened or not
  if (Number(net) === 714 || String(ip).startsWith('17.') || ua.trim() === 'Mozilla/5.0') return { from: 'Apple Mail', auto: true };
  if (/Microsoft Outlook|ms-office|MSOffice|Outlook-iOS|Outlook-Android/i.test(ua)) return { from: 'Outlook', auto: false };
  return { from: /Android|iPhone|iPad|Mobile/i.test(ua) ? 'Phone browser' : ua ? 'Browser' : 'Unknown app', auto: false };
}

const find = (id) => (validId(id) ? read(dateOfId(id))[id] || null : null);
// what: 'open' (picture loaded) or 'click' (link used, which also means it was opened)
// hit: { ua, ip, net } of the request. Looks that do not count are kept in the mail's history with the reason.
function seen(id, what, now = Date.now(), hit = {}) {
  if (!validId(id)) return false;
  const day = dateOfId(id);
  const all = read(day);
  const e = all[id];
  if (!e) return false;
  const iso = new Date(now).toISOString();
  const { from, auto } = sourceOf(hit);
  const mine = e.mineAt && Math.abs(now - Date.parse(e.mineAt)) < MINE;
  const why = mine ? 'you' : auto ? 'auto' : what === 'open' && now - Date.parse(e.went || e.at) < TOO_SOON ? 'soon' : '';
  if (why) {
    // a checker that comes again and again is noted once a minute at most
    const before = Object.entries(e.looks || {}).some(([t, l]) => l.why === why && Math.abs(now - Date.parse(t)) < SAME_LOOK);
    if (!before && note(e, iso, { what, from, why })) write(day, all);
    return false;
  }
  if (what === 'click' && !e.click) e.click = iso;
  else if (e.last && now - Date.parse(e.last) < SAME_LOOK) return false;
  if (!e.last || now - Date.parse(e.last) >= SAME_LOOK) e.n = (e.n || 0) + 1;
  e.first = e.first || iso;
  e.last = iso;
  note(e, iso, { what, from });
  write(day, all);
  return true;
}

// looks are kept by their time, so two servers' notes merge
function note(e, iso, look) {
  e.looks = e.looks || {};
  if (Object.keys(e.looks).length >= LOOKS) return false;
  e.looks[iso] = look;
  return true;
}

// A mail he wrote in Gmail himself, marked by the Chrome extension (tools/autorefresh/gmail.js) as he pressed Send. One picture
// for the whole mail, so with several people nobody can say which of them looked. `gm` keeps it out of the hub's own list.
function addGmail({ id, subject, to }, now = Date.now()) {
  if (!validId(id) || Math.abs(Date.parse(dateOfId(id)) - Date.parse(dayOf(now))) > 86400000) throw new Error('Bad id.');
  const people = [...new Set(list(to).map(addrOf))].slice(0, 200);
  if (!people.length || people.some((a) => !/^[^\s@]+@(uprio|upriotutor)\.com$/.test(a))) throw new Error('Only colleagues and tutors are tracked.');
  const day = dateOfId(id);
  const all = read(day);
  if (all[id] && !all[id].gm) throw new Error('Bad id.');
  const iso = new Date(now).toISOString();
  all[id] = { ...all[id], gm: true, at: iso, went: iso, to: people, subject: String(subject || '').slice(0, 160) };
  write(day, all);
}
// his own browser shows these mails just now: looks around this moment are his, not theirs
function mineNow(ids, now = Date.now()) {
  let any = false;
  for (const id of [...new Set(ids)].slice(0, 50)) {
    if (!find(id)) continue;
    const day = dateOfId(id);
    const all = read(day);
    const e = all[id];
    e.mineAt = new Date(now).toISOString();
    let taken = 0;
    for (const [t, l] of Object.entries(e.looks || {})) if (!l.why && l.what === 'open' && Math.abs(now - Date.parse(t)) < MINE) { l.why = 'you'; taken++; }
    if (taken) {
      const left = Object.entries(e.looks).filter(([, l]) => !l.why).map(([t]) => t).sort();
      e.n = Math.max(left.length, (e.n || 0) - taken);
      if (left.length) [e.first, e.last] = [left[0], left[left.length - 1]];
      else for (const k of ['first', 'last', 'n']) delete e[k];
    }
    write(day, all);
    any = true;
  }
  return any;
}
// joins the pictures to his mails as Gmail lists them: same subject, within ten minutes, nearest first
function withLooks(rows) {
  const marks = [];
  for (const d of days()) for (const [id, e] of Object.entries(read(d))) if (e.gm) marks.push({ id, ...e });
  const byMail = new Map();
  for (const r of rows) byMail.set(r.m, [...(byMail.get(r.m) || []), r]);
  const used = new Set();
  for (const l of byMail.values()) {
    const gap = (e) => Math.abs(Date.parse(e.at) - Date.parse(l[0].at));
    const e = marks.filter((x) => !used.has(x.id) && x.subject === String(l[0].subject).slice(0, 160).replace(/^\(no subject\)$/, '') && gap(x) < 600000 && l.some((r) => x.to.includes(r.to))).sort((a, b) => gap(a) - gap(b))[0];
    if (!e) continue;
    used.add(e.id);
    const look = { px: e.id, first: e.first, last: e.last, n: e.n, looks: e.looks };
    // more than one person: the looks belong to the mail, not to a person
    for (const r of l) Object.assign(r, e.to.length === 1 ? look : { shared: look });
  }
  return rows;
}

// the sender looked at this copy, not the person it was for: back to "not opened", so the next look counts
function notThem(id) {
  if (!find(id)) return false;
  const day = dateOfId(id);
  const all = read(day);
  for (const k of ['first', 'last', 'n', 'click']) delete all[id][k];
  for (const l of Object.values(all[id].looks || {})) l.why = l.why || 'you';
  write(day, all);
  return true;
}

// Replies and returned mails. ask(threads, since) gives what came back in those conversations (lib/google.js, answers).
// Called when the page is opened: Gmail keeps everything, so nothing is lost in between.
const REPLY_DAYS = 14;
const CHECK = () => path.join(DIR(), 'checked.json');
const readChecked = () => {
  try {
    return JSON.parse(fs.readFileSync(CHECK(), 'utf8')).at || 0;
  } catch {
    return 0;
  }
};
async function findReplies(ask, now = Date.now()) {
  const last = readChecked();
  if (now - last < 60000) return false;
  const oldest = now - REPLY_DAYS * 86400000;
  const threads = new Map();
  for (const day of days()) if (day >= dayOf(oldest)) for (const [id, e] of Object.entries(read(day))) if (e.thread && e.ok) threads.set(e.thread, { id, day, to: e.to, at: Date.parse(e.at) });
  if (!threads.size) return false;
  const got = await ask(new Set(threads.keys()), Math.max(oldest, last - 10 * 60000));
  if (!got) return false;
  for (const m of got.list) {
    const t = threads.get(m.thread);
    if (!t || !(m.at >= t.at - 60000)) continue;
    const from = addrOf(m.from);
    const all = read(t.day); // read again: a look may have been noted meanwhile
    const e = all[t.id];
    if (!e) continue;
    const iso = new Date(m.at).toISOString();
    if (/^(mailer-daemon|postmaster)@/.test(from)) {
      // "delayed" only means the mail server is still trying
      if (e.bounce || /delay/i.test(m.subject) || !(m.failed || /fail|undeliver|returned/i.test(m.subject))) continue;
      e.bounce = iso;
    } else {
      // an out-of-office answer is no sign that anybody read it
      if (from !== e.to || m.auto || /^(automatic reply|auto(-| )?reply|out of (the )?office)/i.test(m.subject) || (e.reply && e.reply <= iso)) continue;
      e.reply = iso;
    }
    write(t.day, all);
  }
  // when there was more than fits in one go, the next check starts where this one ended
  const upto = got.all || !got.list.length ? now : Math.max(...got.list.map((m) => m.at));
  fs.writeFileSync(CHECK(), JSON.stringify({ at: upto }));
  return true;
}

// a click may only lead to a page of the hub itself
function target(to, url) {
  try {
    const t = new URL(String(to || '/'), url + '/');
    return t.origin === new URL(url).origin ? t.pathname + t.search + t.hash : '/';
  } catch {
    return '/';
  }
}

const RUN = { morning: "Today's Tasks (11 AM)", progress: 'Progress Update (5 PM)', closure: 'Day Closure (8 PM)' };
// Mails sent before the tracker existed, from the hub's older lists. Nothing can tell whether those were opened.
function older({ log = [], runs = [], tutors = [] }, people, before) {
  const out = [];
  const add = (m, at, subject, addrs, extra) => {
    if (!(at < before)) return;
    for (const a of new Set(addrs.map(addrOf))) {
      const p = people.get(a);
      if (p) out.push({ m, at, to: a, name: p.name, who: p.who, subject, kind: kindOf(subject, p.who), untracked: true, ...extra });
    }
  };
  for (const l of log) add('l' + l.at, l.at, l.subject, [...(l.to || []), ...(l.cc || [])], { ok: l.ok !== false });
  for (const r of runs) if (!r.test && RUN[r.slot]) add('r' + r.at, r.at, RUN[r.slot], r.to || [], { ok: true });
  for (const s of tutors) if (s.at < before) out.push({ m: 't' + s.at, at: s.at, to: addrOf(s.to), name: s.name, who: 'tutor', subject: s.subject || '', kind: 'Tutor mail', untracked: true, ok: true });
  return out;
}

// the page's rows for the India dates from..to, newest first
function rows(from, to, lists = {}) {
  const all = days();
  const first = all.length ? Object.values(read(all[0])).map((e) => e.at).sort()[0] : '';
  const since = first || new Date().toISOString();
  const now = all.filter((d) => d >= from && d <= to).flatMap((d) => Object.entries(read(d)).filter(([, e]) => !e.gm).map(([id, e]) => ({ id, ...e })));
  const old = setup ? older(lists, setup.people(), since).filter((e) => dayOf(Date.parse(e.at)) >= from && dayOf(Date.parse(e.at)) <= to) : [];
  return { since: first, rows: [...maybe(now), ...old].sort((a, b) => b.at.localeCompare(a.at) || a.name.localeCompare(b.name)) };
}

// Marks a look as "maybe" when another mail of the same person was first loaded at the same moment. A later look or a
// clicked link settles it.
function maybe(list) {
  const by = {};
  for (const r of list) if (r.first) (by[r.to] = by[r.to] || []).push(r);
  for (const l of Object.values(by))
    for (const r of l) if (!r.click && !r.reply && !(r.n > 1) && l.some((x) => x.m !== r.m && Math.abs(Date.parse(x.first) - Date.parse(r.first)) < AT_ONCE)) r.maybe = true;
  return list;
}

const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

module.exports = { people: () => (setup ? setup.people() : new Map()), configure, send, split, seen, addGmail, mineNow, withLooks, sourceOf, notThem, findReplies, find, rows, target, kindOf, validId, dateOfId, dayOf, GIF, KEEP_DAYS };
