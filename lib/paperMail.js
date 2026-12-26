// The mail that goes out when a Paper Analysis report is ready: to the student's TM, with the STM (owner) in CC.
// A member from another team (no TM on the job) gets their own upload's report.
const ATTACH_MAX = 3 * 1024 * 1024; // bigger reports are linked, so the mail is not refused

const esc = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const lower = (v) => String(v || '').trim().toLowerCase();
// "sakshi.kumari@uprio.com" -> "Sakshi"
const firstOf = (email) => {
  const w = String(email).split('@')[0].split(/[._-]/)[0] || '';
  return w ? w[0].toUpperCase() + w.slice(1) : 'there';
};

// null when there is nobody to send to
function build(job, pdf, { team, stm, url, sender }) {
  const tm = team.find((t) => t.name === job.tm);
  const boss = lower(stm);
  const uploader = !tm && /@/.test(String(job.by || '')) ? lower(job.by) : '';
  const to = lower(tm && tm.email) || uploader || boss;
  if (!to) return null;
  const r = job.report;
  const fits = pdf.length <= ATTACH_MAX;
  const test = `${job.subject}${job.test ? ' · ' + job.test : ''}`;
  // doubts about the marks: for the team only, so they are here and not in the report the parents get
  const verify = (r.verify || []).length ? `<div style="background:#fff8ee;border:1px solid #fbe2bd;border-radius:8px;padding:10px 14px;color:#8a4b0a"><b>Please verify the marks before sharing</b> (internal, not in the report)<ul style="margin:6px 0 0;padding-left:18px">${r.verify.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>\n` : '';
  // what to say to the parent: a few short lines, in the mail only
  const parent = (r.parent || []).length ? `<div style="background:#eef6ff;border:1px solid #cfe3fb;border-radius:8px;padding:10px 14px;color:#143a66;margin-top:10px"><b>Points to discuss with the parent</b><ul style="margin:6px 0 0;padding-left:18px">${r.parent.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>\n` : '';
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#111a2e;line-height:1.6">
<p>Hi ${esc(tm ? tm.name.split(' ')[0] : uploader ? firstOf(uploader) : sender.name.split(' ')[0])},</p>
<p>The paper analysis report for <b>${esc(job.student)}</b>${job.grade ? ' (Class ' + esc(job.grade) + ')' : ''} is ready.</p>
<p>${esc(test)}<br>Score: <b>${esc(r.score)}/${esc(r.max)}</b>${r.estimated ? ' (estimated, the sheet was not marked)' : ''}</p>
${verify}${parent}<p>${fits ? 'The report is attached.' : 'The report is too large to attach.'} It is also in the hub: <a href="${esc(url)}/#/papers">Paper Analysis</a>.</p>
<p>Please read it before sharing it with the parent.</p>
<p>${esc(sender.name)}<br>${esc(sender.title)}</p></div>`;
  return {
    // the STM goes in To with the TM (not CC)
    to: boss && boss !== to ? [to, boss] : to,
    cc: [],
    subject: `Paper analysis ready: ${job.student} - ${test}`,
    html,
    attachments: fits ? [{ filename: r.name.replace(/[^\w .-]/g, ''), content: pdf, contentType: 'application/pdf' }] : [],
  };
}

// A paused team sends no mails, except this one: the report goes to its senior TM and the main owner, never to its TMs.
const buildForStm = (job, pdf, { owner, main, url, sender }) => (owner ? build({ ...job, tm: '', by: owner }, pdf, { team: [], stm: main, url, sender }) : null);

// When a paper could not be analysed (pages missing, unreadable, wrong paper): tells the TM what to fix and re-upload.
function buildFailed(job, { team, stm, url, sender }) {
  const tm = team.find((t) => t.name === job.tm);
  const boss = lower(stm);
  const uploader = !tm && /@/.test(String(job.by || '')) ? lower(job.by) : '';
  const to = lower(tm && tm.email) || uploader || boss;
  if (!to) return null;
  const upload = job.failKind === 'upload';
  const test = `${job.subject}${job.test ? ' · ' + job.test : ''}`;
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#111a2e;line-height:1.6">
<p>Hi ${esc(tm ? tm.name.split(' ')[0] : uploader ? firstOf(uploader) : sender.name.split(' ')[0])},</p>
<p>${upload ? 'The upload' : 'The paper analysis'} for <b>${esc(job.student)}</b>${job.grade ? ' (Class ' + esc(job.grade) + ')' : ''}, ${esc(test)}, <b>${upload ? 'did not go through' : 'could not be done'}</b>.</p>
<p style="background:#fff4e5;border-left:4px solid #e67e22;padding:10px 12px"><b>What to fix:</b> ${esc(job.note || 'It could not be analysed.')}</p>
<p>Please upload ${upload ? 'it' : 'the paper'} again in the hub with the full question paper and <b>every page of the answer sheet</b>, each page clear and upright (photos or PDF, up to 20 MB a file): <a href="${esc(url)}/#/papers">Paper Analysis</a>.</p>
<p>${esc(sender.name)}<br>${esc(sender.title)}</p></div>`;
  return { to: boss && boss !== to ? [to, boss] : to, cc: [], subject: `${upload ? 'Paper upload failed' : 'Paper analysis could not be done'}: ${job.student} - ${test}`, html, attachments: [] };
}

module.exports = { build, buildForStm, buildFailed, ATTACH_MAX };
