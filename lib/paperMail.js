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
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#111a2e;line-height:1.6">
<p>Hi ${esc(tm ? tm.name.split(' ')[0] : uploader ? firstOf(uploader) : sender.name.split(' ')[0])},</p>
<p>The paper analysis report for <b>${esc(job.student)}</b>${job.grade ? ' (Class ' + esc(job.grade) + ')' : ''} is ready.</p>
<p>${esc(test)}<br>Score: <b>${esc(r.score)}/${esc(r.max)}</b>${r.estimated ? ' (estimated, the sheet was not marked)' : ''}</p>
<p>${fits ? 'The report is attached.' : 'The report is too large to attach.'} It is also in the hub: <a href="${esc(url)}/#/papers">Paper Analysis</a>.</p>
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

module.exports = { build, ATTACH_MAX };
