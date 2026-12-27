// 7 PM mail, every day (IST), to the owner only: the mails of the last two weeks that still wait for a reply, first his
// own, then those somebody else has to answer (lib/inbox.js decides whose turn it is). Mails that ask nothing are left out.
const fs = require('fs');
const path = require('path');
const { dataDir } = require('./paths');

const FILE = () => path.join(dataDir(), 'reply-digest.json');
const AT = '19:00';
const UNTIL = '22:00'; // a trigger can arrive late; after this it is not sent that day
const CLAIM = 6 * 60000; // reading and sorting takes up to a few minutes: a second trigger keeps off meanwhile

function load() {
  try {
    return JSON.parse(fs.readFileSync(FILE(), 'utf8'));
  } catch {
    return {};
  }
}
function save(s) {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(FILE(), JSON.stringify(s));
}
const due = (state, now, ms = Date.now()) => now.time >= AT && now.time < UNTIL && state.done !== now.date && !(state.claim && ms - Date.parse(state.claim) < CLAIM);

// Reads what waits and sorts what is not sorted yet. Gmail allows 6000 units a minute, shared with the hub's own mails.
const MINUTE = 3400;
async function gather(inbox, box, who, { save: keep = async () => {}, wait = (ms) => new Promise((r) => setTimeout(r, ms)), until = Date.now() + 200000 } = {}) {
  let spent = 0;
  // false when there is no time left for another minute's pause
  const room = async (cost) => {
    if (spent + cost <= MINUTE) return true;
    if (Date.now() + 61000 > until) return false;
    await wait(61000);
    spent = 0;
    return true;
  };
  let got = await inbox.waiting(box.get, box.me, who);
  spent += got.cost || 0;
  for (let i = 0; i < 4 && got.left && (await room(40 * Math.min(40, got.left) + 20)); i++) {
    got = await inbox.waiting(box.get, box.me, who);
    spent += got.cost || 0;
  }
  const rows = got.rows;
  for (let i = 0; i < 8; i++) {
    const ids = rows.filter((r) => !r.mark).map((r) => r.id).slice(0, 20);
    if (!ids.length || !(await room(ids.length * 60))) break;
    const j = await inbox.mark(box.get, ids, box.me, undefined, keep);
    spent += j.cost || 0;
    for (const r of rows) if (j.marks[r.id]) Object.assign(r, j.marks[r.id]);
    if (j.error || !Object.keys(j.marks).length) break;
  }
  return { rows, left: got.left || 0 };
}

const MARKS = { urgent: ['Urgent', '#b42318', '#fde8e6'], approval: ['Approval pending', '#8a5a00', '#fcf0d4'], important: ['Important', '#a21caf', '#fae7fb'], reply: ['Reply needed', '#2b2f8a', '#e8eafb'], '': ['Not sorted yet', '#5b6773', '#eef1f5'] };
const RANK = Object.keys(MARKS);
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const when = (iso) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const dayText = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const waits = (iso, now) => {
  const h = Math.max(0, (now - Date.parse(iso)) / 3600000);
  const [n, what] = h < 24 ? [Math.max(1, Math.round(h)), 'hour'] : [Math.floor(h / 24), 'day'];
  return `waiting ${n} ${what}${n === 1 ? '' : 's'}`;
};

// a mail that could not be sorted is shown only when it was written to him
function split(rows) {
  const order = (a, b) => RANK.indexOf(a.mark || '') - RANK.indexOf(b.mark || '') || a.at.localeCompare(b.at);
  const ask = rows.filter((r) => r.mark !== 'info');
  return { mine: ask.filter((r) => r.mine).sort(order), others: ask.filter((r) => !r.mine && r.mark).sort(order), unsorted: rows.filter((r) => !r.mark).length };
}

function buildMail({ rows, left = 0 }, { date, me, app, now = Date.now() }) {
  const { mine, others, unsorted } = split(rows);
  const card = (r) => {
    const [label, colour, tint] = MARKS[r.mark || ''];
    const names = (r.owners || []).join(', ');
    const turn = r.mine ? `<b style="color:#2b2f8a">You</b>${names ? ` with ${esc(names)}` : ''}` : `<b>${esc(names || 'Nobody is named')}</b>`;
    return `<tr><td style="padding:14px 16px;border-top:1px solid #e3e7f0"><span style="display:inline-block;padding:2px 9px;border-radius:6px;background:${tint};color:${colour};font-size:12px;font-weight:600">${label}</span> <span style="color:#5b6773;font-size:12.5px">${esc(when(r.at))}, ${waits(r.at, now)}</span>
<div style="margin:7px 0 3px;font-size:15px"><a href="https://mail.google.com/mail/?${esc(new URLSearchParams({ authuser: me }))}#all/${encodeURIComponent(r.thread)}" style="color:#0f1b2d;font-weight:600;text-decoration:none">${esc(r.subject)}</a></div>${r.line ? `<div style="margin-bottom:5px">${esc(r.line)}</div>` : ''}
<div style="font-size:13px;color:#5b6773">From ${esc(r.name)} &nbsp;·&nbsp; Has to reply: <span style="color:#0f1b2d">${turn}</span></div></td></tr>`;
  };
  const part = (title, list, none, colour) => `<table role="presentation" width="100%" style="border-collapse:separate;border-spacing:0;margin:0 0 22px;border:1px solid #e3e7f0;border-radius:12px;overflow:hidden"><tr><td style="padding:12px 16px;background:${colour};color:#fff;font-size:15px;font-weight:600">${title} (${list.length})</td></tr>${list.map(card).join('') || `<tr><td style="padding:14px 16px;color:#5b6773">${none}</td></tr>`}</table>`;
  const notes = [unsorted ? `${unsorted} ${unsorted === 1 ? 'mail' : 'mails'} could not be sorted today; those written to you are in the first list.` : '', left ? `${left} conversations could not be read in time.` : ''].filter(Boolean);
  return {
    subject: `Replies pending: ${mine.length} from you, ${others.length} from others (${dayText(date)})`,
    html: `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;line-height:1.5;color:#0f1b2d;max-width:680px">${part('Waiting for your reply', mine, 'Nothing is waiting for you.', '#2b2f8a')}${part('Waiting for someone else', others, 'Nothing is waiting for anyone else.', '#0f766e')}
${notes.length ? `<p style="color:#8a5a00">${notes.join(' ')}</p>` : ''}<p style="margin:0 0 18px"><a href="${esc(app)}/#/mailtracker" style="display:inline-block;background:#2b2f8a;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">Open Mail tracker</a></p>
<p style="color:#5b6773;font-size:12.5px">Mails from colleagues and tutors in your inbox, last 14 days. Reports, thanks, announcements and mails from admin are left out. The one-line summaries and whose turn it is are worked out by Gemini, so open the mail before acting. Sent to you only, every day at 7 PM.</p></div>`,
  };
}
module.exports = { load, save, due, gather, split, buildMail, waits };
