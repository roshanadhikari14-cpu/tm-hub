/* Paper Analysis tab: upload a question paper and an answer sheet, and open the reports.
   Loaded before app.js; it uses app.js helpers only when the page is opened. */
const paState = { qp: [], ans: [], busy: false, jobs: [], part: 0, students: [] };
let paTimer = null;
const PA_STATUS = { waiting: ['amber', 'Waiting for the office PC'], working: ['', 'Being analysed'], ready: ['ok', 'Report ready'], failed: ['red', 'Could not analyse'] };
const PA_UPLOAD_FAILED = ['red', 'Upload failed'];
const paOpen = () => location.hash.startsWith('#/papers');
// members from other teams: their students are not in the hub, so they type the student's details
const paMember = () => Boolean(S.status && S.status.role === 'viewer');
const paWhen = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
const paSize = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

// the students whose name (every word typed) or ID matches; nothing for an empty box
function paMatches(q) {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return paState.students.filter((r) => words.every((w) => (r.name + ' ' + r.id).toLowerCase().includes(w))).slice(0, 30);
}
function paSearch() {
  const input = $('#paStudent');
  const list = $('#paSug');
  let hits = [];
  let at = 0;
  const close = () => {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
  };
  const mark = () => {
    $$('li[data-i]', list).forEach((li, i) => li.setAttribute('aria-selected', String(i === at)));
    const on = $('li[data-i="' + at + '"]', list);
    if (on) on.scrollIntoView({ block: 'nearest' });
  };
  const show = () => {
    // a student already picked is not searched again
    if (!input.value.trim() || /\(ID \d+\)$/.test(input.value)) return close();
    hits = paMatches(input.value);
    at = 0;
    const row = (r, i) => '<li role="option" data-i="' + i + '"><b>' + esc(r.name) + '</b><small>Class ' + esc(r.grade || '') + ' · ' + esc((r.tm || '').split(' ')[0]) + ' · ID ' + Number(r.id) + '</small></li>';
    const none = paState.students.length ? 'No student matches that.' : 'The student list is still loading…';
    list.innerHTML = hits.length ? hits.map(row).join('') : '<li class="pa-none">' + none + '</li>';
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    mark();
  };
  const pick = (i) => {
    const r = hits[i];
    if (!r) return;
    input.value = r.name + ' (ID ' + r.id + ')';
    close();
  };
  input.oninput = show;
  input.onfocus = show;
  input.onblur = close;
  input.onkeydown = (e) => {
    if (list.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      at = Math.max(0, Math.min(hits.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)));
      mark();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      pick(at);
    } else if (e.key === 'Escape') close();
  };
  // mousedown, so the choice is taken before the box loses focus
  list.onmousedown = (e) => {
    e.preventDefault();
    const li = e.target.closest('li[data-i]');
    if (li) pick(Number(li.dataset.i));
  };
}

function paFiles(kind) {
  const box = $(`#paList-${kind}`);
  if (!box) return;
  box.innerHTML = paState[kind].map((f, i) => `<li><span>${i + 1}. ${esc(f.name)}</span><small>${paSize(f.size)}</small><button type="button" data-kind="${kind}" data-i="${i}" aria-label="Remove ${esc(f.name)}">✕</button></li>`).join('');
}
function paAdd(kind, list) {
  for (const f of list) {
    if (!/\.(pdf|jpe?g|png)$/i.test(f.name)) toast(`${f.name}: use PDF, JPG or PNG`, 'err');
    else if (f.size > 20 * 1048576) toast(`${f.name} is over 20 MB`, 'err');
    else if (!paState[kind].some((x) => x.name === f.name && x.size === f.size)) paState[kind].push(f);
  }
  paFiles(kind);
}

async function paSend() {
  if (paState.busy) return;
  const member = paMember();
  const id = member ? '' : (($('#paStudent').value || '').match(/\(ID (\d+)\)/) || [])[1];
  if (member && !$('#paName').value.trim()) return toast("Write the student's name", 'err');
  if (member && !(Number($('#paGrade').value) >= 1 && Number($('#paGrade').value) <= 12)) return toast('Write the class, 1 to 12', 'err');
  if (!member && !id) return toast('Choose a student from the list', 'err');
  if (!$('#paTest').value.trim()) return toast('Write which test this is', 'err');
  if (!paState.qp.length) return toast('Add the question paper', 'err');
  if (!paState.ans.length) return toast('Add the answer sheet', 'err');
  const files = [...paState.qp.map((f) => ['qp', f]), ...paState.ans.map((f) => ['ans', f])];
  const btn = $('#paGo');
  paState.busy = true;
  btn.disabled = true;
  let job = null;
  try {
    job = await api('/api/papers', { body: { ...(member ? { studentName: $('#paName').value, grade: $('#paGrade').value, studentId: $('#paSid').value } : { studentId: Number(id) }), subject: $('#paSubject').value, test: $('#paTest').value, files: files.map(([kind, f]) => ({ kind, name: f.name, size: f.size })) } });
    const total = job.files.reduce((t, f) => t + f.parts, 0);
    let sent = 0;
    for (const [n, [, file]] of files.entries()) {
      for (let i = 0; i < job.files[n].parts; i++) {
        btn.innerHTML = `<span class="pa-spin"></span>Uploading ${Math.round((sent / total) * 100)}%`;
        btn.style.setProperty('--done', `${Math.round((sent / total) * 100)}%`);
        const res = await fetch(`/api/papers/${job.id}/file/${n}/part/${i}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: file.slice(i * job.partSize, (i + 1) * job.partSize) });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'The upload stopped. Please try again.');
        sent++;
      }
    }
    btn.innerHTML = '<span class="pa-spin"></span>Checking…';
    btn.style.setProperty('--done', '100%');
    await api(`/api/papers/${job.id}/submit`, { body: {} });
    paState.qp = [];
    paState.ans = [];
    paFiles('qp');
    paFiles('ans');
    if (member) ['#paName', '#paGrade', '#paSid'].forEach((k) => ($(k).value = ''));
    else $('#paStudent').value = '';
    $('#paTest').value = '';
    toast('Uploaded. The report will appear below once the office PC has made it.', 'ok');
    await paLoad();
  } catch (e) {
    toast(e.message, 'err');
    // the hub marks it "Upload failed" on the portal and mails the TM (STM in To)
    if (job) await fetch(`/api/papers/${job.id}/upload-failed`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: e.message }) }).catch(() => {});
    await paLoad().catch(() => {});
  } finally {
    paState.busy = false;
    btn.disabled = false;
    btn.textContent = 'Analyse';
    btn.style.removeProperty('--done');
  }
}

// the office PC looks for uploads every 5 minutes, 10 AM to 9 PM India time, Monday to Saturday
function paNextCheck(now = Date.now()) {
  const IST = 19800000;
  const STEP = 300000;
  const first = (Math.floor((now + IST) / STEP) + 1) * STEP; // its UTC fields read as India time
  const today = new Date(now + IST).getUTCDate();
  for (let i = 0; i < 864; i++) {
    const slot = new Date(first + i * STEP);
    const m = slot.getUTCHours() * 60 + slot.getUTCMinutes();
    if (slot.getUTCDay() === 0 || m < 600 || m > 1255) continue;
    const time = slot.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
    return slot.getUTCDate() === today ? time : slot.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' }) + ' ' + time;
  }
  return '';
}
function paProgress(status) {
  if (status !== 'waiting' && status !== 'working') return '';
  const text = status === 'working' ? 'Making the report. This page updates by itself.' : 'Waiting in line. The report is made on the office PC, usually within the same working day (Monday to Saturday). This page updates by itself.';
  return '<div class="pa-run ' + status + '" aria-hidden="true"><i></i></div><small class="pa-when">' + text + '</small>';
}

function paPaint() {
  const body = $('#paBody');
  if (!body) return;
  const owner = !S.status || !S.status.role || S.status.role === 'owner';
  const q = ($('#paQ').value || '').trim().toLowerCase();
  const rows = paState.jobs.filter((j) => !q || `${j.student} ${j.test} ${j.subject} ${j.tm}`.toLowerCase().includes(q));
  body.innerHTML = rows
    .map((j) => {
      const [cls, label] = j.failKind === 'upload' ? PA_UPLOAD_FAILED : PA_STATUS[j.status] || ['', j.status];
      const score = j.report ? ` <b>${j.report.score}/${j.report.max}</b>${j.report.estimated ? ' <small>estimated</small>' : ''}` : '';
      return `<tr><td><b>${esc(j.student)}</b><br><small>${j.grade ? 'Class ' + esc(j.grade) : ''}</small></td><td>${esc(j.subject)}<br><small>${esc(j.test)}</small></td>${owner ? `<td>${j.tm ? esc(j.tm.split(' ')[0]) : `<small>${esc(String(j.by || '').split('@')[0])}</small>`}</td>` : ''}
<td style="white-space:nowrap">${paWhen(j.at)}</td><td><span class="tag pa-st ${cls}">${j.status === 'waiting' || j.status === 'working' ? '<span class="pa-spin"></span>' : ''}${label}</span>${score}${paProgress(j.status)}${j.mail ? (j.mail.sent ? `<br><small class="pa-when">Mailed to ${esc(j.mail.to.map((e) => e.split('@')[0].split('.')[0]).join(', '))}</small>` : `<br><small class="pa-note">Mail not sent: ${esc(j.mail.error)}</small>`) : ''}${j.note ? `<br><small class="pa-note">${esc(j.note)}${j.failKind === 'upload' ? ' Please upload it again.' : ''}</small>` : ''}${j.failMail ? (j.failMail.sent ? `<br><small class="pa-when">Mailed to ${esc(j.failMail.to.map((e) => e.split('@')[0].split('.')[0]).join(', '))}</small>` : `<br><small class="pa-note">Mail not sent: ${esc(j.failMail.error)}</small>`) : ''}</td>
<td class="pa-acts">${j.status === 'ready' ? `<a class="btn btn-primary" href="/api/papers/${j.id}/report" target="_blank" rel="noopener">Open</a><a class="btn btn-ghost" href="/api/papers/${j.id}/report?dl=1">Download</a>` : ''}${j.status === 'failed' && j.failKind !== 'upload' ? `<button class="btn btn-ghost" data-retry="${j.id}">Try again</button>` : ''}<button class="btn btn-ghost" data-del="${j.id}" title="Delete" aria-label="Delete this analysis">✕</button></td></tr>`;
    })
    .join('') || `<tr><td colspan="${owner ? 6 : 5}" class="pa-empty">${q ? 'Nothing matches that search.' : 'No reports yet. Upload a question paper and answer sheet above.'}</td></tr>`;
}

async function paLoad() {
  const j = await api('/api/papers');
  paState.jobs = j.jobs;
  if (j.mails === false && $('#paMailed')) $('#paMailed').textContent = 'It then appears in the list below, ready to open or download';
  paPaint();
  clearTimeout(paTimer);
  if (j.jobs.some((x) => x.status === 'waiting' || x.status === 'working')) paTimer = setTimeout(() => paOpen() && paLoad().catch(() => {}), document.hidden ? 180000 : 60000);
}

function paDrop(kind, label, hint) {
  return `<div class="pa-drop" data-kind="${kind}"><b>${label}</b><small>${hint}</small><label class="btn btn-ghost">Choose files<input type="file" data-kind="${kind}" accept=".pdf,.jpg,.jpeg,.png" multiple hidden></label><ul id="paList-${kind}"></ul></div>`;
}

async function papersPage() {
  title('Paper Analysis', 'Upload a question paper and the answer sheet, get a report to explain to the parent');
  const owner = !S.status || !S.status.role || S.status.role === 'owner';
  const member = paMember();
  const who = member
    ? `<div class="pa-member"><label>Student name<input id="paName" maxlength="80" placeholder="e.g. Aarav Sharma"></label><label>Class<input id="paGrade" inputmode="numeric" maxlength="2" placeholder="8"></label><label>Lighthouse ID <small>(optional)</small><input id="paSid" inputmode="numeric" maxlength="8" placeholder="55814"></label></div>`
    : `<div class="pa-student"><label for="paStudent">Student</label><input id="paStudent" placeholder="Type a name and pick it" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="paSug" aria-autocomplete="list"><ul id="paSug" role="listbox" hidden></ul></div>`;
  view.innerHTML = `
<div class="card pa-new">
  <div class="pa-fields">
    ${who}
    <label>Subject<select id="paSubject" class="sel">${['Maths', 'Science', 'English', 'Social Science', 'Hindi'].map((s) => `<option>${s}</option>`).join('')}</select></label>
    <label>Test<input id="paTest" maxlength="80" placeholder="e.g. Unit Test III"></label>
  </div>
  <div class="pa-drops">${paDrop('qp', '1. Question paper', 'One PDF, or photos in page order')}${paDrop('ans', '2. Answer sheet', 'The checked sheet: one PDF, or photos in page order')}</div>
  <div class="pa-go"><button class="btn btn-primary" id="paGo">Analyse</button><p class="note">The report is made on the office PC after you upload, usually within the same working day (Monday to Saturday). <span id="paMailed">It is then mailed to ${member ? 'you, with Roshan in CC' : 'the TM and STM'}</span>, and the question paper and answer sheet are deleted. Please read a report before sharing it with a parent.</p></div>
</div>
<div class="toolbar"><div class="search"><input id="paQ" placeholder="Search reports by student or test…" autocomplete="off"></div></div>
<div class="card" style="padding:0"><div class="table-wrap"><table class="tbl"><thead><tr><th>Student</th><th>Test</th>${owner ? '<th>TM</th>' : ''}<th>Uploaded</th><th>Status</th><th></th></tr></thead><tbody id="paBody"><tr><td colspan="6" class="pa-empty"><span class="pa-spin big"></span>Loading reports…</td></tr></tbody></table></div></div>`;
  paFiles('qp');
  paFiles('ans');
  $('#paGo').onclick = paSend;
  $('#paQ').oninput = paPaint;
  $$('.pa-drop').forEach((box) => {
    const kind = box.dataset.kind;
    $('input[type=file]', box).onchange = (e) => {
      paAdd(kind, [...e.target.files]);
      e.target.value = '';
    };
    box.ondragover = (e) => {
      e.preventDefault();
      box.classList.add('over');
    };
    box.ondragleave = () => box.classList.remove('over');
    box.ondrop = (e) => {
      e.preventDefault();
      box.classList.remove('over');
      paAdd(kind, [...e.dataTransfer.files]);
    };
    box.onclick = (e) => {
      const x = e.target.closest('button[data-i]');
      if (!x) return;
      paState[kind].splice(Number(x.dataset.i), 1);
      paFiles(kind);
    };
  });
  $('#paBody').onclick = async (e) => {
    const del = e.target.closest('[data-del]');
    const retry = e.target.closest('[data-retry]');
    try {
      if (del) {
        if (!confirm('Delete this analysis and its report? This cannot be undone.')) return;
        const res = await fetch('/api/papers/' + del.dataset.del, { method: 'DELETE' });
        if (!res.ok) throw new Error('It could not be deleted.');
        await paLoad();
      } else if (retry) {
        await api(`/api/papers/${retry.dataset.retry}/retry`, { body: {} });
        await paLoad();
      }
    } catch (err) {
      toast(err.message, 'err');
    }
  };
  if (!member) paSearch();
  if (!member) cachedApi('/api/students-all', 600000)
    .then((j) => {
      paState.students = j.rows || [];
      const input = $('#paStudent');
      if (input && document.activeElement === input) input.oninput();
    })
    .catch((e) => toast('The student list could not load: ' + e.message, 'err'));
  try {
    await paLoad();
  } catch (e) {
    if ($('#paBody')) $('#paBody').innerHTML = `<tr><td colspan="6" class="pa-empty">${esc(e.message)}</td></tr>`;
  }
}
