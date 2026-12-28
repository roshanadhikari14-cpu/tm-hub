// Automatic PTM reports. Every finished PTM (from FROM onward) that has a recording is turned into a report on the
// owner's PC: the recording is transcribed there, Claude writes discussion points and actions, and the PC sends the
// result back here. The hub then saves it as the meeting's remark and mails it to the meeting's TM from the owner's
// mailbox. data/ptm-notes.json remembers which meetings are done, so nothing is mailed twice.
const fs = require('fs');
const path = require('path');
const { dataDir } = require('./paths');

const FILE = () => path.join(dataDir(), 'ptm-notes.json');
const FROM = '2026-12-12'; // the day this was switched on; older PTMs were reported by hand
const MAX_TRIES = 3;
const SETTLE_MIN = 20; // the recording needs a little while after the meeting ends

function load() {
  try {
    return JSON.parse(fs.readFileSync(FILE(), 'utf8'));
  } catch {
    return {};
  }
}
function save(db) {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(FILE(), JSON.stringify(db));
}
function update(id, fn) {
  const db = load();
  db[id] = fn(db[id] || { tries: 0 }) || db[id];
  save(db);
  return db[id];
}

// meetings that still need a report
function queue(meetings, db, now = Date.now()) {
  return meetings.filter((m) => {
    const n = db[m.id];
    if (n && (n.status === 'done' || (n.tries || 0) >= MAX_TRIES)) return false;
    if (m.status !== 'completed' || !m.recording || !m.parentJoined || !m.slotId) return false;
    if (String(m.date) < FROM) return false;
    const end = Date.parse(m.end || m.start || '');
    return !end || now - end > SETTLE_MIN * 60000;
  });
}

const esc = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// the mail to the TM: a short note, then the report to copy and share
const CRM = 'https://lighthouse.uprio.com/tutoring-crm';
const crmLink = (id) => (id ? `${CRM}/students/view/${encodeURIComponent(id)}` : '');

// the report text as mail HTML: topics in bold, the student's name linked to their Tutoring CRM page
// (older reports had the link on its own "Tutoring CRM:" line, which is dropped)
function body(text, link) {
  let h = esc(String(text || '').replace(/^Tutoring CRM: .*(\r?\n)?/m, '')).replace(/\*\*([^*\n]{1,80})\*\*/g, '<b>$1</b>');
  if (link) h = h.replace(/^(Student: )(.+)$/m, (m, a, name) => `${a}<a href="${esc(link)}">${name}</a>`);
  return h;
}

function mail({ tm, student, studentId, date, subject, text, check = [], sender, corrected = false, remark = null }) {
  const link = crmLink(studentId);
  const first = String(tm.name || '').split(' ')[0] || 'there';
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#111a2e;line-height:1.6">
<p>Hi ${esc(first)},</p>
${corrected ? '<p><b>Corrected version:</b> this replaces the PTM report mailed earlier for this meeting. Please use this one.</p>' : ''}
<p>Below is the PTM report for <b>${esc(student)}</b> (${esc(date)}), made from the meeting recording. It is also saved as the automatic remark on the hub's PTM page. Please check it, then copy the text between the lines and share it with the team from your mail.</p>
${link ? `<p>Student ID ${esc(studentId)}: <a href="${esc(link)}">open in Tutoring CRM</a></p>` : ''}
${check.length ? `<p><b>Please check before sharing:</b></p><ul>${check.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}
<p style="margin-bottom:4px"><b>Remark written by ${remark ? esc(remark.by || tm.name) : 'the TM'}:</b></p>
<div style="white-space:pre-wrap;background:#f4f6fb;border-radius:8px;padding:9px 13px">${remark ? esc(remark.text) : 'Not written yet.'}</div>
<p style="margin:14px 0 4px"><b>Report made from the recording:</b></p>
<hr>
<div style="white-space:pre-wrap">${body(text, link)}</div>
<hr>
<p>Regards,<br>${esc(sender.name)}</p></div>`;
  return { to: String(tm.email || '').trim().toLowerCase(), cc: [], subject, html };
}

module.exports = { body, crmLink, FROM, MAX_TRIES, load, save, update, queue, mail };
