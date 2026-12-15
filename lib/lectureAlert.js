// 3 PM mail, Monday to Saturday (IST): today's regular classes that still have no lecture uploaded, as Lighthouse's
// Lecture Planning command center shows them. To the owner, every TM in CC. Nothing is sent when nothing is missing.
const fs = require('fs');
const path = require('path');
const { dataDir } = require('./paths');

const FILE = () => path.join(dataDir(), 'lecture-alert.json');
const AT = '15:00';
const UNTIL = '18:00'; // a trigger can arrive late; after this it is not sent that day
const ISSUE = 'No Lecture Uploaded';
const PAGE = 'https://lighthouse.uprio.com/command-center/lecture-planning';
const TRACKER = 'https://lighthouse.uprio.com/classes/upcoming/lecture-planner';
// the Lecture Tracker filtered to this one class, as its own "Classes" filter writes the address
const trackerLink = (id) => `${TRACKER}?classes=${encodeURIComponent(JSON.stringify([{ label: `Class ${id}`, value: String(id) }]))}`;
// the School Planner of the class's school, opened on its grade
const plannerLink = (schoolId, grade) => (schoolId ? `https://lighthouse.uprio.com/school-planning/v2/${encodeURIComponent(schoolId)}${grade ? `?grade=${encodeURIComponent(grade)}` : ''}` : '');
// Lighthouse names every catch-up batch just "catchup"; the batch it belongs to is a linked one
const isCatchup = (name) => /^catch[\s-]?up$/i.test(String(name).trim());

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

// done: the last day that was dealt with (mailed, or checked and nothing missing)
const due = (state, now) => now.day !== 'Sun' && now.time >= AT && now.time < UNTIL && state.done !== now.date;

const names = (list) => (list || []).map((p) => p.fullName).filter(Boolean).join(', ');
function pick(docs) {
  return docs
    .filter((d) => d.classType === 'regular_class' && (d.allIssueCategories || []).includes(ISSUE))
    .map((d) => ({
      classId: d.classId,
      tm: names(d.tutorManagerDetails),
      time: d.batchTimingFormatted || '',
      at: d.classDate || '',
      batch: (d.batchDetails && d.batchDetails.name) || `Class ${d.classId}`,
      subject: d.subjectName || '',
      tutor: names(d.tutorDetails),
      planners: (d.schoolDetails || []).filter((s) => s.id).map((s) => ({ school: s.name || '', link: plannerLink(s.id, d.gradeName) })),
      batchId: d.batchId,
      grade: d.gradeName || '',
    }))
    .sort((a, b) => a.tm.localeCompare(b.tm) || a.at.localeCompare(b.at) || a.batch.localeCompare(b.batch));
}

// from the Lecture Tracker's answer: class ID -> names of the batches the class is linked to
function linkedNames({ docs = [], batches = [] }) {
  const byId = new Map(batches.map((b) => [b.id, b.name]));
  return new Map(docs.map((d) => [d.id, (d.linkedBatches || []).map((id) => byId.get(id)).filter(Boolean).join(', ')]));
}
const withBatches = (rows, names) => rows.map((r) => (isCatchup(r.batch) && names.get(r.classId) ? { ...r, batch: `${names.get(r.classId)} (catch-up)` } : r));

// Lecture Planning names no school on a regular class; the batch record has it. schools: batch ID -> school IDs
const withSchools = (rows, schools) => rows.map((r) => (r.planners.length ? r : { ...r, planners: (schools.get(r.batchId) || []).map((id) => ({ school: '', link: plannerLink(id, r.grade) })) }));

function recipients(owner, team) {
  const to = String(owner || '').toLowerCase();
  return { to, cc: team.map((t) => String(t.email || '').toLowerCase()).filter((e) => e && e !== to) };
}

const esc = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dayText = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function buildMail(rows, date, sender) {
  const n = rows.length;
  const count = `${n} regular class${n === 1 ? '' : 'es'}`;
  const perTm = new Map();
  for (const r of rows) perTm.set(r.tm || 'No TM shown', (perTm.get(r.tm || 'No TM shown') || 0) + 1);
  const td = 'style="padding:8px 10px;border-top:1px solid #e3e9f1;vertical-align:top"';
  const a = 'style="color:#2b2f8f;font-weight:600"';
  // a class shared by several schools gets one planner link per school, named
  const planners = (list = []) => list.map((p, i) => `<br><a href="${esc(p.link)}" ${a}>School Planner${list.length > 1 ? (p.school ? `: ${esc(p.school)}` : ` ${i + 1}`) : ''}</a>`).join('');
  const body = rows
    .map((r) => `<tr><td ${td}><b>${esc(r.tm || 'No TM shown')}</b></td><td style="padding:8px 10px;border-top:1px solid #e3e9f1;white-space:nowrap;vertical-align:top">${esc(r.time)}</td><td ${td}>${esc(r.batch)}${planners(r.planners)}</td><td style="padding:8px 10px;border-top:1px solid #e3e9f1;white-space:nowrap;vertical-align:top">${esc(r.classId)}<br><a href="${esc(trackerLink(r.classId))}" style="color:#2b2f8f;font-weight:600">Lecture Tracker</a></td><td ${td}>${esc(r.subject)}</td><td ${td}>${esc(r.tutor || 'No tutor shown')}</td></tr>`)
    .join('');
  return {
    subject: `Lecture not uploaded: ${count} today (${dayText(date)})`,
    html: `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#0f1b2d;max-width:880px"><p>Hi team,</p><p><b>${count}</b> today (${dayText(date)}) still ${n === 1 ? 'has' : 'have'} <b style="color:#b42318">no lecture uploaded</b>. Please get ${n === 1 ? 'it' : 'them'} uploaded before class time.</p>
<p>${[...perTm].map(([tm, c]) => `${esc(tm)}: <b>${c}</b>`).join(' &nbsp;·&nbsp; ')}</p>
<table style="border-collapse:collapse;width:100%;border:1px solid #e3e9f1"><thead><tr style="background:#f4f8fc;text-align:left"><th style="padding:8px 10px">Tutor manager</th><th style="padding:8px 10px">Time</th><th style="padding:8px 10px">Batch</th><th style="padding:8px 10px">Class ID</th><th style="padding:8px 10px">Subject</th><th style="padding:8px 10px">Tutor</th></tr></thead><tbody>${body}</tbody></table>
<p style="margin:18px 0"><a href="${PAGE}" style="background:#2b2f8f;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">Open Lecture Planning</a></p><p style="color:#5b6773;font-size:12.5px">Checked on Lighthouse when this mail was sent. Sent Monday to Saturday at 3 PM.</p><p>Regards,<br><b>${esc(sender.name)}</b></p></div>`,
  };
}

module.exports = { load, save, due, pick, isCatchup, linkedNames, withBatches, trackerLink, plannerLink, withSchools, recipients, buildMail, AT, UNTIL };
