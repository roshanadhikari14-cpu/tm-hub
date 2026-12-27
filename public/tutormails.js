/* Tutor mails (the owner's own page), in three steps: choose the tutors, write the mail, check and send.
   Uses the helpers of app.js ($, api, esc, toast, confirmBox, title, view). Nothing here is kept in the browser. */
const tmState = { type: 'late', span: 'week', from: '', to: '', cutoff: '', q: '', tm: '', picked: new Set(), text: null, own: {}, show: '', only: false, data: null, group: false, sender: 'main', cc: '', bcc: '', tos: {}, files: [], tone: '', ask: '', step: 'pick', min: 1, touched: false, result: null };
const TM_TABS = [['late', 'Late check-in'], ['unplanned', 'Unplanned leave'], ['custom', 'Custom message'], ['', 'All tutors']];
const TM_BLANK = '[Type or paste your message here]';
const TM_SPANS = [['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'Last 7 days'], ['month', 'This month'], ['last', 'Last month'], ['own', 'Choose dates']];
const TM_FIELD = { name: 'Full name', first: 'First name', count: 'Number', count_days: 'Number of days', period: 'Period', details: 'Table of dates', cutoff: 'Check-in time', tm: 'Tutor manager', sender: 'Your name', title: 'Your title' };

const tmAdd = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const tmDay = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const tmClock = (t) => { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`; };
function tmSpan(span) {
  const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  const first = today.slice(0, 8) + '01';
  const end = tmAdd(first, -1);
  const r = { today: [today, today], yesterday: [tmAdd(today, -1), tmAdd(today, -1)], week: [tmAdd(today, -6), today], month: [first, today], last: [end.slice(0, 8) + '01', end] }[span];
  if (r) [tmState.from, tmState.to] = r;
}
const tmRow = (id) => tmState.data.rows.find((r) => r.id === id);
// the same rule as the server: every date was already in an earlier mail of this type
const tmDates = (r) => (tmState.type === 'custom' ? [] : tmState.type === 'late' ? r.late.map((l) => l.date) : r.unplanned.map((l) => (l.from === l.to ? l.from : `${l.from}/${l.to}`)));
const tmLast = (r) => tmState.data.sent.find((s) => s.type === tmState.type && s.id === r.id);
const tmDone = (r) => { const d = tmDates(r); return d.length > 0 && tmState.data.sent.some((s) => s.type === tmState.type && s.id === r.id && d.every((x) => s.dates.includes(x))); };
const tmBody = (more) => { const s = tmState; return { type: s.type, from: s.from, to: s.to, cutoff: s.cutoff, ccTm: s.data.settings.ccTm, text: s.text, own: s.group ? {} : s.own, tos: s.tos, cc: s.cc, bcc: s.bcc, group: s.group, sender: s.sender, ...more }; };
const tmKey = () => (tmState.group ? 'group_' : '') + tmState.type;

async function tutorMails() {
  title('Tutor mails', 'Late check-ins and unplanned leaves. Only you can see this page');
  if (!tmState.from) tmSpan(tmState.span);
  if (!tmState.data) view.innerHTML = loader({ text: 'Loading tutors' });
  try {
    await tmLoad();
  } catch (e) {
    view.innerHTML = `<div class="card"><h3>Tutor mails could not open</h3><p class="note">${esc(e.message)}</p></div>`;
    return;
  }
  tmDraw();
  const d = tmState.data;
  // never saved, older dates than saved, or today's times still coming in: read Lighthouse behind the page
  const old = !d.at || Date.now() - Date.parse(d.at) > 15 * 60000;
  if (!d.savedFrom || tmState.from < d.savedFrom || (tmState.to === d.today && old)) tmSync();
}
async function tmLoad() {
  const q = new URLSearchParams({ from: tmState.from, to: tmState.to });
  if (tmState.cutoff) q.set('cutoff', tmState.cutoff);
  const d = await api('/api/tutor-mails?' + q);
  Object.assign(tmState, { data: d, from: d.from, to: d.to, cutoff: d.cutoff });
  tmPick();
}
// everyone on the list who was not yet mailed about these dates is ticked
function tmPick() {
  // a custom message has no list of its own: nobody is ticked at first, and the ticks stay when the dates or the manager change
  if (tmState.type === 'custom' && tmState.pickedFor === 'custom') return;
  tmState.pickedFor = tmState.type;
  tmState.own = {};
  tmState.tos = {};
  tmState.only = false;
  tmState.touched = false;
  tmState.picked = new Set(tmState.type && tmState.type !== 'custom' ? tmList().filter((r) => !tmDone(r) && r.email).map((r) => r.id) : []);
}
// load again without losing who was ticked and what was typed for them
async function tmReload() {
  const { own, tos, picked, touched } = tmState;
  await tmLoad();
  const ok = (id) => { const r = tmRow(id); return r && r.email && (tmState.type === 'custom' || (tmState.type && r[tmState.type].length)); };
  Object.assign(tmState, { own, tos, touched, picked: new Set([...picked].filter(ok)) });
}
let tmBusy = false;
async function tmSync(asked) {
  if (tmBusy) return;
  tmBusy = true;
  const b = $('#tmSync');
  if (b) (b.disabled = true), (b.textContent = 'Reading Lighthouse…');
  try {
    const d = tmState.data;
    await api('/api/tutor-mails/sync', { body: d && d.savedFrom && tmState.from < d.savedFrom ? { from: tmState.from } : {} });
    if (!location.hash.startsWith('#/tutormails')) return;
    // choices already made stay; an untouched list takes in whoever is new
    await (tmState.touched || tmState.step === 'write' ? tmReload() : tmLoad());
    if (tmState.step === 'write') tmShown(); // the mail being written stays as it is
    else tmDraw();
    if (asked) toast('Latest check-ins and leaves loaded', 'ok');
  } catch (e) {
    toast(e.message, 'err');
  } finally {
    tmBusy = false;
    const x = $('#tmSync');
    if (x) (x.disabled = false), (x.textContent = 'Get latest');
  }
}
function tmList() {
  const { data, type, q, tm } = tmState;
  const s = q.trim().toLowerCase();
  return data.rows.filter((r) => (!type || type === 'custom' || tmDays(r) >= tmState.min) && (!tm || r.tm === tm) && (!s || `${r.name} ${r.id} ${r.email} ${r.tm} ${r.mobile}`.toLowerCase().includes(s)))
    .sort((a, b) => (type && type !== 'custom' ? tmDays(b) - tmDays(a) : 0) || a.name.localeCompare(b.name));
}
const tmDays = (r) => (tmState.type === 'unplanned' ? r.unplanned.reduce((n, l) => n + l.days, 0) : r.late.length);
const tmSome = (l, one) => l.slice(-6).map(one).join('') + (l.length > 6 ? `<small>and ${l.length - 6} earlier</small>` : '');
const tmLateCell = (r) => (r.late.length ? `<div class="tmx-days">${tmSome(r.late, (l) => `<span class="${l.by >= 10 ? 'far' : ''}" title="${tmDay(l.date)}, ${l.by} min late">${tmDay(l.date).replace(/^\w+,? /, '')} <b>${tmClock(l.time)}</b></span>`)}</div>` : '<small>None</small>');
const tmLeaveCell = (r) => (r.unplanned.length ? `<div class="tmx-days">${tmSome(r.unplanned, (l) => `<span>${tmDay(l.from)}${l.to !== l.from ? ' to ' + tmDay(l.to) : ''}${l.remarks ? ` <small>${esc(l.remarks)}</small>` : ''}</span>`)}</div>` : '<small>None</small>');
const tmCount = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function tmDraw() {
  const s = tmState, d = s.data;
  if (!s.type || !s.picked.size) s.step = 'pick';
  const n = (k) => d.rows.filter((r) => r[k].length).length;
  view.innerHTML = `
    <div class="tmx-tabs" role="group" aria-label="What to mail about">${TM_TABS.map(([k, l]) => `<button type="button" data-type="${k}" aria-pressed="${k === s.type}">${l}${k === 'custom' ? '' : `<span>${k ? n(k) : d.rows.length}</span>`}</button>`).join('')}</div>
    ${s.type ? `<ol class="tmx-steps" id="tmSteps"><li><button type="button" data-step="pick">Choose tutors</button></li><li><button type="button" data-step="write">Write the mail</button></li><li><button type="button" data-step="send">Check and send</button></li></ol>` : ''}
    <div id="tmResult"></div>
    <div id="tmMain"></div>
    ${s.type ? '<div class="tmx-bar" id="tmBar"></div>' : ''}`;
  $$('.tmx-tabs button').forEach((b) => (b.onclick = async () => {
    if (b.dataset.type === s.type) return;
    if (s.step === 'write' && tmEdited() && !(await confirmBox('Leave this mail?', 'What you changed in the mail will be lost.', 'Leave'))) return;
    Object.assign(s, { type: b.dataset.type, text: null, tone: '', ask: '', show: '', min: 1, step: 'pick', result: null });
    tmPick();
    tmDraw();
  }));
  if (s.type) $('#tmSteps').onclick = (e) => { const b = e.target.closest('[data-step]'); if (b) tmGo(b.dataset.step); };
  tmResultCard();
  s.step === 'write' ? tmDraftCard() : tmPickCard();
  tmBar();
}
function tmGo(step) {
  if (step === 'send') return tmReview();
  if (step === tmState.step) return;
  tmState.step = step;
  tmDraw();
  window.scrollTo({ top: 0, behavior: 'instant' });
}
// what happened to the last sending, until it is closed or the next mail is started
function tmResultCard() {
  const x = tmState.result;
  $('#tmResult').innerHTML = !x ? '' : `<div class="tmx-result ${x.bad.length ? 'bad' : ''}" role="status"><div><b>${esc(x.text)}</b>${x.bad.length ? `<ul>${x.bad.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}</div><button type="button" class="tmx-fmt">Close</button></div>`;
  if (x) $('#tmResult button').onclick = () => { tmState.result = null; tmResultCard(); };
}
// the bar that stays at the bottom: how many are chosen, and the one next thing to do
function tmBar() {
  const s = tmState, n = s.picked.size, write = s.step === 'write';
  if (!s.type || !$('#tmBar')) return;
  $$('#tmSteps button').forEach((b) => { const k = b.dataset.step; k === s.step ? b.setAttribute('aria-current', 'step') : b.removeAttribute('aria-current'); b.disabled = k === 'write' ? !n : k === 'send' ? !n || !write : false; });
  $('#tmBar').innerHTML = write
    ? `<button class="btn btn-ghost" id="tmBack" type="button">Back to tutors</button><span class="tmx-gap"></span><button class="btn btn-ghost" id="tmTest" type="button">Send a test to me</button><button class="btn btn-primary" id="tmReview" type="button">${s.group ? 'Check group mail' : `Check ${tmCount(n, 'mail')}`}</button>`
    : `<b>${n ? `${tmCount(n, 'tutor')} chosen` : 'No tutor chosen yet'}</b><span class="tmx-gap"></span><button class="btn btn-primary" id="tmNext" type="button" ${n ? '' : 'disabled'}>Next: write the mail</button>`;
  if (!write) return ($('#tmNext').onclick = () => tmGo('write'));
  $('#tmBack').onclick = () => tmGo('pick');
  $('#tmTest').onclick = (e) => tmTest(e.target, s.show);
  $('#tmReview').onclick = tmReview;
  $('#tmTest').disabled = $('#tmReview').disabled = !n || !tmFrom().ok;
}
// ---------- step 1: the tutors ----------
function tmPickCard() {
  const s = tmState, d = s.data, own = s.span === 'own', dated = s.type !== 'custom';
  const tms = [...new Set(d.rows.map((r) => r.tm).filter(Boolean))].sort();
  $('#tmMain').innerHTML = `
    <div class="toolbar tmx-tools">
      <label class="tmx-find">Search<input type="search" id="tmQ" placeholder="Name, ID or mail" autocomplete="off" value="${esc(s.q)}"></label>
      ${dated ? `<label>Period<select class="sel" id="tmSpan">${TM_SPANS.map(([k, l]) => `<option value="${k}" ${k === s.span ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label ${own ? '' : 'hidden'}>From<input type="date" id="tmFrom" value="${s.from}" max="${d.today}"></label>
      <label ${own ? '' : 'hidden'}>To<input type="date" id="tmTo" value="${s.to}" max="${d.today}"></label>` : ''}
      <label>Tutor manager<select class="sel" id="tmTm"><option value="">All</option>${tms.map((t) => `<option ${t === s.tm ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
      ${s.type === 'late' || s.type === 'unplanned' ? `<label>${s.type === 'late' ? 'Late on' : 'Leave of'}<select class="sel" id="tmMin">${[1, 2, 3, 4, 5].map((n) => `<option value="${n}" ${n === s.min ? 'selected' : ''}>${n === 1 ? 'Any day' : n + ' days or more'}</option>`).join('')}</select></label>` : ''}
      ${s.type === 'late' || !s.type ? `<label>Late after<input type="time" id="tmCut" value="${s.cutoff}"></label>` : ''}
      ${dated ? `<button class="btn btn-ghost" id="tmSync" type="button" title="Read the latest check-ins and leaves from Lighthouse" ${tmBusy ? 'disabled' : ''}>${tmBusy ? 'Reading Lighthouse…' : 'Get latest'}</button>` : ''}
    </div>
    <div class="tmx-line"><p class="note" id="tmSum"></p><div class="tmx-pickbar" id="tmPickBar"></div></div>
    <div class="card" style="padding:0"><div class="table-wrap tmx-wrap"><table class="tbl"><thead id="tmHead"></thead><tbody id="tmBody"></tbody></table></div></div>
    <div id="tmSentList"></div>`;
  const reload = async () => {
    try {
      await tmLoad();
      tmDraw();
      if (!s.data.savedFrom || s.from < s.data.savedFrom) tmSync();
    } catch (e) {
      toast(e.message, 'err');
    }
  };
  if (dated) {
    $('#tmSpan').onchange = (e) => { s.span = e.target.value; if (s.span === 'own') { tmPickCard(); return $('#tmFrom').focus(); } tmSpan(s.span); reload(); };
    $('#tmFrom').onchange = $('#tmTo').onchange = () => { if (!$('#tmFrom').value || !$('#tmTo').value) return; s.from = $('#tmFrom').value; s.to = $('#tmTo').value; if (s.from <= s.to) reload(); else toast('The first date is after the last date.', 'err'); };
    $('#tmSync').onclick = () => tmSync(true);
  }
  if ($('#tmCut')) $('#tmCut').onchange = async (e) => {
    if (!e.target.value) return;
    s.cutoff = e.target.value;
    api('/api/tutor-mails/settings', { body: { cutoff: s.cutoff } }).catch((x) => toast(x.message, 'err')); // kept for next time
    reload();
  };
  if ($('#tmMin')) $('#tmMin').onchange = (e) => { s.min = Number(e.target.value); tmPick(); tmPaint(); };
  $('#tmTm').onchange = (e) => { s.tm = e.target.value; tmPick(); tmPaint(); };
  $('#tmQ').oninput = (e) => { s.q = e.target.value; tmPaint(); };
  $('#tmPickBar').onclick = (e) => {
    const k = e.target.dataset.do;
    if (!k) return;
    s.touched = true;
    if (k === 'none') s.picked.clear();
    else for (const r of tmList()) if (r.email) s.picked.add(r.id);
    tmPaint();
  };
  tmPaint();
  tmSentCard();
}
function tmPaint() {
  const s = tmState, d = s.data, l = tmList(), mail = !!s.type, dated = s.type === 'late' || s.type === 'unplanned';
  const saved = d.at ? new Date(d.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'not yet';
  const dates = s.from === s.to ? tmDay(s.from) : `${tmDay(s.from)} to ${tmDay(s.to)}`;
  $('#tmSum').textContent = s.type === 'custom' ? 'Tick the tutors who should get your message.' : `${s.type === 'late' ? `${tmCount(l.length, 'tutor')} checked in after ${tmClock(s.cutoff)}` : s.type ? `${tmCount(l.length, 'tutor')} took unplanned leave` : tmCount(l.length, 'tutor')}, ${dates}. Read from Lighthouse: ${saved}.`;
  $('#tmHead').innerHTML = !mail
    ? '<tr><th>Tutor</th><th>Subject</th><th>Tutor manager</th><th>Latest check-in</th><th>Late check-ins</th><th>Unplanned leaves</th></tr>'
    : `<tr><th><input type="checkbox" id="tmAll" aria-label="Choose all"></th><th>Tutor</th><th>Tutor manager</th>${dated ? `<th>Days</th><th>${s.type === 'late' ? 'Late check-ins' : 'Unplanned leaves'}</th>` : '<th>Subject</th>'}<th>Last mailed</th></tr>`;
  const subject = (r) => `<td>${esc(r.subject) || '<small>Not listed</small>'}${r.grade ? ` <small>Class ${esc(r.grade)}</small>` : ''}</td>`;
  const own = (r) => `<button type="button" class="tmx-own" data-own>${r.own ? `Own time: ${tmClock(r.own)}` : 'Set own time'}</button>`;
  $('#tmBody').innerHTML = l.map((r) => {
    if (!mail) return `<tr data-id="${esc(r.id)}"><td><b>${esc(r.name)}</b><br><small>${esc(r.id)}, ${esc(r.email || 'no mail address')}</small><br>${own(r)}</td>${subject(r)}<td>${esc(r.tm)}</td><td>${r.last ? `${tmDay(r.last.date)}<br><small>${r.last.time ? tmClock(r.last.time) : r.last.status === 'not_checked_in' ? 'Not checked in' : 'Pending'}</small>` : '<small>None in these dates</small>'}</td><td class="tmx-list">${tmLateCell(r)}</td><td class="tmx-list">${tmLeaveCell(r)}</td></tr>`;
    const last = tmLast(r);
    return `<tr data-id="${esc(r.id)}" class="tmx-row ${s.picked.has(r.id) ? 'on' : ''}"><td><input type="checkbox" data-pick aria-label="Choose ${esc(r.name)}" ${s.picked.has(r.id) ? 'checked' : ''} ${r.email ? '' : 'disabled'}></td>
      <td class="tmx-name"><b>${esc(r.name)}</b><br><small>${r.email ? `ID ${esc(r.id)}` : 'No mail address'}</small>${s.type === 'late' ? ' ' + own(r) : ''}</td><td>${esc(r.tm)}</td>
      ${dated ? `<td><b>${tmDays(r)}</b></td><td class="tmx-list">${s.type === 'late' ? tmLateCell(r) : tmLeaveCell(r)}</td>` : subject(r)}
      <td>${last ? `${new Date(last.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}${dated ? `<br><small>${tmDone(r) ? 'For these dates' : 'For other dates'}</small>` : ''}` : '<small>Never</small>'}</td></tr>`;
  }).join('') || `<tr><td colspan="8" class="empty">${dated && !s.q ? `Nobody has ${s.type === 'late' ? 'a late check-in' : 'an unplanned leave'} in these dates. Choose a longer period to see more.` : 'No tutor matches.'}</td></tr>`;
  const set = (id, on) => { s.touched = true; on ? s.picked.add(id) : s.picked.delete(id); };
  if (mail) $('#tmAll').onchange = (e) => { for (const r of l) if (r.email) set(r.id, e.target.checked); tmPaint(); };
  // the whole row ticks, not only the small box
  $('#tmBody').onclick = (e) => {
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    if (e.target.matches('[data-own]')) return tmOwnTime(tmRow(tr.dataset.id));
    const box = $('[data-pick]', tr);
    if (!box || box.disabled || String(window.getSelection())) return;
    if (e.target !== box) box.checked = !box.checked;
    set(tr.dataset.id, box.checked);
    tr.classList.toggle('on', box.checked);
    tmPickBar();
  };
  tmPickBar();
}
function tmPickBar() {
  const s = tmState, l = tmList().filter((r) => r.email), all = l.length > 0 && l.every((r) => s.picked.has(r.id));
  if ($('#tmAll')) { $('#tmAll').checked = all; $('#tmAll').indeterminate = !all && l.some((r) => s.picked.has(r.id)); }
  if ($('#tmPickBar')) $('#tmPickBar').innerHTML = !s.type || !l.length ? '' : `<button class="tmx-fmt" type="button" data-do="all" ${all ? 'disabled' : ''}>Select all (${l.length})</button><button class="tmx-fmt" type="button" data-do="none" ${s.picked.size ? '' : 'disabled'}>Clear all</button>`;
  tmBar();
}
// a tutor with an agreed later check-in is late only after that time
async function tmOwnTime(r) {
  const p = confirmBox(`${r.name}: own check-in time`, `<p>Use this when a later check-in was agreed. This tutor then counts as late only after this time. Clear it to go back to ${tmClock(tmState.cutoff)}.</p><input type="time" id="tmOwn" class="tmx-time" value="${r.own}" aria-label="Own check-in time">`, 'Save');
  const input = $('#tmOwn');
  if (!(await p) || input.value === r.own) return;
  try {
    await api('/api/tutor-mails/settings', { body: { id: r.id, ownTime: input.value } });
    await tmReload();
    tmDraw();
  } catch (e) {
    toast(e.message, 'err');
  }
}
// ---------- step 2: the mail ----------
const TM_TONES = [['polite', 'Polite'], ['firm', 'Firm'], ['short', 'Short']];
const TM_MAX = 2.5 * 1024 * 1024;
const tmSize = (n) => (n < 1024 * 1024 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1024 / 1024).toFixed(1) + ' MB');
const tmStd = () => ({ ...tmState.data.settings.texts[tmKey()] });
const tmChosen = () => tmList().concat(tmState.data.rows).filter((r, i, a) => tmState.picked.has(r.id) && a.indexOf(r) === i); // in the order of the table
const tmFrom = () => tmState.data.senders.find((x) => x.id === tmState.sender) || tmState.data.senders[0];

// The message is typed like in Gmail. It is kept as plain text (**bold**, "- " lists, {fields}); these two turn one into the other.
const tmChip = (f) => `<span class="tmx-chip" contenteditable="false" data-f="${f}">${TM_FIELD[f]}</span>\u200b`; // the hidden character gives the cursor a place after it
const tmInline = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\{([a-z_]+)\}/g, (m, f) => (TM_FIELD[f] ? tmChip(f) : m));
function tmToHtml(text) {
  let out = '', list = false;
  for (const line of String(text).split('\n')) {
    const item = /^\s*- /.test(line);
    if (item !== list) out += item ? '<ul>' : '</ul>';
    list = item;
    out += item ? `<li>${tmInline(line.replace(/^\s*- /, '')) || '<br>'}</li>` : `<div>${tmInline(line) || '<br>'}</div>`;
  }
  return out + (list ? '</ul>' : '');
}
function tmToText(el) {
  const lines = [];
  let cur = null;
  const start = (mark = '') => lines.push((cur = { mark, runs: [] }));
  const add = (t, b) => { if (!cur) start(); const last = cur.runs[cur.runs.length - 1]; if (last && last.b === b) last.t += t; else cur.runs.push({ t, b }); };
  const walk = (n, b) => {
    if (n.nodeType === 3) return n.data.replace(/\u200b/g, '').replace(/\u00a0/g, ' ').split('\n').forEach((t, i) => { if (i) cur ? (cur = null) : (start(), (cur = null)); if (t) add(t, b); });
    if (n.nodeType !== 1) return;
    if (n.dataset.f) return add(`{${n.dataset.f}}`, b);
    if (n.tagName === 'BR') { if (!cur) start(); cur = null; return; }
    const w = n.style.fontWeight, bold = /^(B|STRONG)$/.test(n.tagName) || (w ? w === 'bold' || Number(w) >= 600 : b);
    const item = n.tagName === 'LI', block = item || /^(DIV|P|UL|OL|H[1-6]|BLOCKQUOTE)$/.test(n.tagName), before = lines.length;
    if (item) start('- ');
    else if (block && !(cur && !cur.runs.length)) cur = null;
    n.childNodes.forEach((c) => walk(c, bold));
    if (block) { if (lines.length === before && !/^[UO]L$/.test(n.tagName)) start(); cur = null; }
  };
  el.childNodes.forEach((c) => walk(c, false));
  return lines.map((l) => l.mark + l.runs.map(({ t, b }) => (b && t.trim() ? t.replace(/^(\s*)([\s\S]*?)(\s*)$/, '$1**$2**$3') : t)).join('')).join('\n').trimEnd();
}
const tmNow = () => (!tmState.group && tmState.own[tmState.show]) || tmState.text;
// typed changes that no button can bring back
const tmEdited = () => { const s = tmState, now = s.text && tmNow(); return Boolean(now) && ![tmStd(), s.data.standard[tmKey()], s.made].some((t) => t && t.subject === now.subject && t.body === now.body); };
const tmOptions = () => { const s = tmState, more = (v) => String(v).split('@').length - 1; return [`From ${tmFrom().name}`, s.group ? 'one group mail in BCC' : 'one mail to each tutor', s.data.settings.ccTm ? 'tutor manager in CC' : '', more(s.cc) ? `${more(s.cc)} more in CC` : '', more(s.bcc) ? `${more(s.bcc)} more in BCC` : ''].filter(Boolean).join(', '); };

// mail addresses offered under a CC or BCC box: arrow keys and Enter, or a click; several can be added one after another
const tmMatches = (q, taken, known) => {
  const people = known ? known.filter((p) => q || !p.tutor) : [...tmState.data.contacts, ...(q ? tmState.data.rows.filter((r) => r.email).map((r) => ({ name: r.name, email: r.email, tutor: true })) : [])];
  const hit = (p) => p.name.toLowerCase().split(/[\s(]+/).some((w) => w.startsWith(q)) || p.name.toLowerCase().includes(q) || p.email.toLowerCase().startsWith(q);
  return people.filter((p) => !taken.includes(p.email.toLowerCase()) && (!q || hit(p))).slice(0, 8);
};
// known: the people to offer, for a box on another page
function tmSuggest(input, known) {
  const box = document.createElement('div'), list = document.createElement('ul');
  box.className = 'tmx-sug';
  list.id = input.id + 'List';
  list.hidden = true;
  list.setAttribute('role', 'listbox');
  input.replaceWith(box);
  box.append(input, list);
  for (const [k, v] of [['role', 'combobox'], ['aria-autocomplete', 'list'], ['aria-controls', list.id], ['aria-expanded', 'false']]) input.setAttribute(k, v);
  let found = [], at = 0;
  const parts = () => input.value.split(/[,;]/);
  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
  const mark = () => {
    [...list.children].forEach((li, i) => li.setAttribute('aria-selected', i === at));
    if (list.children[at]) { input.setAttribute('aria-activedescendant', list.children[at].id); list.children[at].scrollIntoView({ block: 'nearest' }); }
  };
  const open = () => {
    const all = parts(), q = all.pop().trim().toLowerCase();
    found = tmMatches(q, all.map((x) => x.trim().toLowerCase()), known && known());
    if (!found.length || found.some((p) => p.email === q)) return close();
    at = q ? 0 : -1; // nothing is chosen until something is typed or an arrow is pressed
    list.innerHTML = found.map((p, i) => `<li role="option" id="${list.id}${i}" data-i="${i}"><b>${esc(p.name)}</b><span>${esc(p.email)}${p.tutor ? ' · tutor' : ''}</span></li>`).join('');
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    mark();
  };
  const take = (p) => {
    input.value = [...parts().slice(0, -1).map((x) => x.trim()).filter(Boolean), p.email].join(', ') + ', ';
    input.dispatchEvent(new Event('input'));
    close();
    input.focus();
  };
  input.addEventListener('input', open);
  input.addEventListener('focus', open);
  input.addEventListener('click', () => list.hidden && open());
  const leave = () => { if (!list.hidden) { close(); if (!known) tmPreview(); } };
  input.addEventListener('blur', leave);
  input.addEventListener('keydown', (e) => {
    if (list.hidden) { if (e.key === 'ArrowDown') { e.preventDefault(); open(); } return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = e.key === 'ArrowDown' ? (at + 1) % found.length : (at < 1 ? found.length : at) - 1; mark(); }
    else if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey && parts().pop().trim())) { e.preventDefault(); if (found[at]) take(found[at]); else close(); }
    else if (e.key === 'Escape') { e.stopPropagation(); leave(); }
  });
  list.onmousedown = (e) => { e.preventDefault(); const li = e.target.closest('li'); if (li) take(found[li.dataset.i]); };
}

function tmDraftCard() {
  const s = tmState, custom = s.type === 'custom', saved = s.data.settings.custom.includes(tmKey());
  if (!s.text) s.text = tmStd();
  if (!s.tone) s.tone = saved ? 'mine' : 'polite';
  if (!tmFrom().ok) s.sender = (s.data.senders.find((x) => x.ok) || s.data.senders[0]).id;
  const fields = s.data.fields[tmKey()], tones = [...(saved ? [['mine', 'My template']] : []), ...(custom ? (saved ? [['polite', 'Blank']] : []) : TM_TONES)];
  $('#tmMain').innerHTML = `<div class="card tmx-draft">
    <div class="form">
      ${tones.length ? `<div class="tmx-tone" role="group" aria-label="Style of the mail">${tones.map(([k, l]) => `<button type="button" data-tone="${k}" aria-pressed="${k === s.tone}">${l}</button>`).join('')}</div>` : ''}
      ${s.data.ai ? `<div class="tmx-ask"><label>${custom ? 'Let AI write it' : 'Ask AI for a change'}<input type="text" id="tmAskAi" maxlength="500" placeholder="${custom ? 'Example: meeting on Monday at 2 PM, all must join' : 'Example: ask them to reply by tomorrow'}" value="${esc(s.ask)}" autocomplete="off"></label><button class="btn btn-ghost" id="tmGen" type="button">Write</button></div>` : ''}
      <div class="tmx-copy">
        <label for="tmCcMore">CC</label><input type="text" inputmode="email" id="tmCcMore" placeholder="Type a name or a mail address" value="${esc(s.cc)}" autocomplete="off">
        <label for="tmBccMore">BCC</label><input type="text" inputmode="email" id="tmBccMore" placeholder="Type a name or a mail address" value="${esc(s.bcc)}" autocomplete="off">
        <label class="toggle"><input type="checkbox" id="tmCc" ${s.data.settings.ccTm ? 'checked' : ''}><span class="sw"></span>Also CC the tutor manager</label>
        <p class="note" id="tmCopyNote" hidden></p>
      </div>
      <div class="tmx-field"><span id="tmSubL">Subject</span><div class="tmx-edit one" id="tmSubject" contenteditable="true" role="textbox" aria-labelledby="tmSubL"></div></div>
      <div class="tmx-field"><div class="tmx-msg"><span id="tmMsgL">Message</span><span><button type="button" class="tmx-fmt" id="tmBold"><b>Bold</b></button><button type="button" class="tmx-fmt" id="tmBullets">List</button></span></div>
      <div class="tmx-edit" id="tmText" contenteditable="true" role="textbox" aria-multiline="true" aria-labelledby="tmMsgL"></div></div>
      <div class="tmx-fields"><span class="note">Add each tutor's own:</span>${fields.filter((f) => !['sender', 'title', 'count'].includes(f)).map((f) => `<button type="button" class="tmx-chip" data-f="${f}">${TM_FIELD[f]}</button>`).join('')}</div>
      <p class="note" id="tmScope"></p>
      ${s.group ? '' : '<label class="toggle"><input type="checkbox" id="tmOnly"><span class="sw"></span><span id="tmOnlyL"></span></label>'}
      <div class="tmx-files"><div class="tmx-acts"><button class="btn btn-ghost" id="tmAttach" type="button">Attach files</button><span class="note" id="tmFileNote"></span></div><input type="file" id="tmFile" multiple hidden><ul id="tmFiles"></ul></div>
      <details class="tmx-opt" ${s.optOpen ? 'open' : ''}><summary><b>Sending options</b><span id="tmOpt"></span></summary><div class="tmx-optin">
        <div class="tmx-two">
          <label>From<select class="sel" id="tmSender">${s.data.senders.map((x) => `<option value="${esc(x.id)}" ${x.ok ? '' : 'disabled'} ${x.id === s.sender ? 'selected' : ''}>${esc(x.name)}${x.ok ? '' : ` (${esc(x.why)})`}</option>`).join('')}</select></label>
          <label>Send as<select class="sel" id="tmGroup"><option value="">One mail to each tutor</option><option value="1" ${s.group ? 'selected' : ''}>One group mail (tutors in BCC)</option></select></label>
        </div>
        </div></details>
      <div class="tmx-acts"><button class="tmx-link" id="tmSave" type="button">Save as my template</button>${saved ? '<button class="tmx-link" id="tmReset" type="button">Delete my template</button>' : ''}</div>
    </div>
    <div class="tmx-prev"><div class="tmx-who"><h3>Preview</h3>${s.group ? '' : '<div class="tmx-nav"><button type="button" class="tmx-fmt" data-turn="-1" aria-label="Previous tutor">‹</button><select class="sel" id="tmShow" aria-label="Tutor to preview"></select><button type="button" class="tmx-fmt" data-turn="1" aria-label="Next tutor">›</button></div>'}</div>
      ${s.group ? '' : '<label class="tmx-to">To<input type="email" id="tmToAddr" autocomplete="off"></label>'}
      <div class="tmx-head" id="tmTo2"></div><iframe id="tmFrame" title="Mail preview" sandbox="allow-popups"></iframe></div></div>`;
  // with one mail to each tutor, whoever is copied gets every one of them
  const copyNote = () => {
    const n = tmChosen().length, on = !s.group && n > 1 && Boolean(s.cc.trim() || s.bcc.trim());
    $('#tmCopyNote').hidden = !on;
    $('#tmCopyNote').textContent = on ? `The people you add here get ${n} mails, one for each tutor. For a single mail, choose "One group mail" in Sending options.` : '';
  };
  const later = () => { clearTimeout(tmDraftCard.t); tmDraftCard.t = setTimeout(tmPreview, 350); $('#tmOpt').textContent = tmOptions(); copyNote(); };
  const sub = $('#tmSubject'), msg = $('#tmText');
  const edit = () => {
    const t = { subject: tmToText(sub).replace(/\*\*/g, '').replace(/\s+/g, ' ').trim(), body: tmToText(msg) };
    if (!s.group && s.only && s.show) s.own[s.show] = t;
    else s.text = t;
    later();
  };
  sub.oninput = msg.oninput = edit;
  sub.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); msg.focus(); } };
  // put words or a field at the cursor (Chrome's own insertHTML moves a field at the end of a line to a new line)
  const put = (html) => {
    const at = window.getSelection(), range = at.getRangeAt(0), piece = range.createContextualFragment(html), last = piece.lastChild;
    range.deleteContents();
    range.insertNode(piece);
    range.setStartAfter(last);
    range.collapse(true);
    at.removeAllRanges();
    at.addRange(range);
    edit();
  };
  // pasted text comes in without the colours and fonts of where it was copied; lists and fields are kept
  const paste = (one) => (e) => {
    e.preventDefault();
    const t = e.clipboardData.getData('text/plain').replace(/\r/g, '').replace(/^[ \t]*[•●▪*][ \t]+/gm, '- ').replace(/^\n+|\n+$/g, '');
    if (!t) return;
    if (one || !t.includes('\n')) put(tmInline(t.replace(/\s*\n\s*/g, ' ')));
    else document.execCommand('insertHTML', false, tmToHtml(t));
  };
  sub.onpaste = paste(true);
  msg.onpaste = paste(false);
  // copied or cut text keeps its fields, so a line can be moved within the message
  sub.oncopy = msg.oncopy = sub.oncut = msg.oncut = (e) => {
    const at = window.getSelection(), box = document.createElement('div');
    if (at.isCollapsed) return;
    box.append(at.getRangeAt(0).cloneContents());
    e.clipboardData.setData('text/plain', tmToText(box));
    e.preventDefault();
    if (e.type === 'cut') document.execCommand('delete');
  };
  // a click into the empty custom message selects its placeholder, so typing or pasting replaces it
  msg.onclick = () => {
    const line = [...msg.children].find((x) => x.textContent === TM_BLANK);
    if (line && window.getSelection().isCollapsed) window.getSelection().selectAllChildren(line);
  };
  // a button works where the cursor is, and at the end of the message when it is nowhere
  const tool = (b, run) => { b.onmousedown = (e) => e.preventDefault(); b.onclick = () => {
    const at = window.getSelection(), here = at.rangeCount && [sub, msg].find((x) => x.contains(at.anchorNode));
    if (!here) { msg.focus(); at.selectAllChildren(msg.lastElementChild || msg); at.collapseToEnd(); }
    run(here || msg);
  }; };
  tool($('#tmBold'), (x) => x === msg && document.execCommand('bold'));
  tool($('#tmBullets'), (x) => x === msg && document.execCommand('insertUnorderedList'));
  $$('.tmx-fields [data-f]').forEach((b) => tool(b, (x) => (b.dataset.f === 'details' && x === sub ? toast('The table of dates can only be in the message.', 'err') : put(tmChip(b.dataset.f)))));
  $$('.tmx-tone button').forEach((b) => (b.onclick = () => tmTone(b.dataset.tone)));
  if ($('#tmAskAi')) {
    $('#tmAskAi').oninput = (e) => (s.ask = e.target.value);
    $('#tmAskAi').onkeydown = (e) => { if (e.key === 'Enter') tmGenerate(); };
    $('#tmGen').onclick = tmGenerate;
  }
  $('.tmx-opt').ontoggle = (e) => (s.optOpen = e.target.open);
  $('#tmSender').onchange = (e) => { s.sender = e.target.value; later(); tmBar(); };
  $('#tmGroup').onchange = async (e) => {
    const group = !!e.target.value;
    if (tmEdited() && !(await confirmBox('Change how it is sent?', 'A group mail has its own text, so what you changed in this mail will be lost.', 'Change'))) return (e.target.value = s.group ? '1' : '');
    Object.assign(s, { group, text: null, own: {}, only: false, tone: '' });
    tmDraftCard();
    tmBar();
  };
  $('#tmCcMore').oninput = (e) => { s.cc = e.target.value; later(); };
  $('#tmBccMore').oninput = (e) => { s.bcc = e.target.value; later(); };
  tmSuggest($('#tmCcMore'));
  tmSuggest($('#tmBccMore'));
  $('#tmCc').onchange = (e) => { s.data.settings.ccTm = e.target.checked; later(); api('/api/tutor-mails/settings', { body: { ccTm: e.target.checked } }).catch((x) => toast(x.message, 'err')); };
  if (!s.group) {
    const to = (id) => { s.show = id; $('#tmShow').value = id; tmFill(); tmPreview(); };
    $('#tmOnly').onchange = (e) => { s.only = e.target.checked; if (s.only && s.show && !s.own[s.show]) s.own[s.show] = { ...s.text }; if (!s.only) delete s.own[s.show]; tmFill(); tmPreview(); };
    $('#tmShow').onchange = (e) => to(e.target.value);
    $$('[data-turn]').forEach((b) => (b.onclick = () => { const l = tmChosen(), i = l.findIndex((r) => r.id === s.show) + Number(b.dataset.turn); if (l[i]) to(l[i].id); }));
    $('#tmToAddr').oninput = (e) => { const v = e.target.value.trim(); if (v && v !== tmRow(s.show).email) s.tos[s.show] = v; else delete s.tos[s.show]; later(); };
  }
  $('#tmAttach').onclick = () => $('#tmFile').click();
  $('#tmFile').onchange = async (e) => { const list = [...e.target.files]; e.target.value = ''; await tmAddFiles(list); };
  const saveText = async (text, done) => {
    try {
      s.data.settings = await api('/api/tutor-mails/settings', { body: { type: tmKey(), text } });
      s.tone = text ? 'mine' : 'polite';
      if (!text) { s.text = tmStd(); s.own = {}; }
      tmDraftCard();
      toast(done, 'ok');
    } catch (e) {
      toast(e.message, 'err');
    }
  };
  $('#tmSave').onclick = () => saveText({ ...tmNow() }, 'Saved. This mail type now opens with your template.');
  if ($('#tmReset')) $('#tmReset').onclick = async () => { if (await confirmBox('Delete your template?', 'The standard text comes back in its place.', 'Delete')) saveText(null, 'Standard text is back'); };
  $('#tmOpt').textContent = tmOptions();
  copyNote();
  tmFilesList();
  tmShown();
}
const tmPut = (t) => { const s = tmState; s.made = { ...t }; if (!s.group && s.own[s.show]) s.own[s.show] = { ...t }; else s.text = { ...t }; tmFill(); tmPreview(); };
const tmMayReplace = async () => !tmEdited() || (await confirmBox('Replace this mail?', 'The changes you typed will be lost.', 'Replace'));
async function tmTone(tone) {
  const s = tmState, key = tmKey();
  if (!(await tmMayReplace())) return;
  try {
    const t = tone === 'mine' ? tmStd() : tone === 'polite' ? s.data.standard[key] : await api('/api/tutor-mails/generate', { body: { type: s.type, group: s.group, tone } });
    if (key !== tmKey() || !$('#tmText')) return;
    s.tone = tone;
    $$('.tmx-tone button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tone === tone));
    tmPut(t);
  } catch (e) {
    toast(e.message, 'err');
  }
}
async function tmGenerate() {
  const s = tmState, b = $('#tmGen'), key = tmKey();
  if (b.disabled) return;
  if (!s.ask.trim()) { toast('Write what you want in the mail first.', 'err'); return $('#tmAskAi').focus(); }
  if (!(await tmMayReplace())) return;
  b.disabled = true;
  b.textContent = 'Writing…';
  try {
    const t = await api('/api/tutor-mails/generate', { body: { type: s.type, group: s.group, tone: s.tone, ask: s.ask } });
    if (key === tmKey() && $('#tmText')) tmPut(t);
  } catch (e) {
    toast(e.message, 'err');
  } finally {
    const x = $('#tmGen');
    if (x) (x.disabled = false), (x.textContent = 'Write');
  }
}
async function tmAddFiles(list) {
  const s = tmState;
  for (const f of list) {
    if (s.files.some((x) => x.name === f.name && x.size === f.size)) continue;
    if (s.files.reduce((n, x) => n + x.size, 0) + f.size > TM_MAX) { toast(`${f.name} does not fit. All files together can be 2.5 MB.`, 'err'); continue; }
    const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => no(r.error); r.readAsDataURL(f); }).catch(() => '');
    if (!data) { toast(`${f.name} could not be read.`, 'err'); continue; }
    s.files.push({ name: f.name, type: f.type, size: f.size, data, url: URL.createObjectURL(f) });
  }
  tmFilesList();
}
const tmFileLinks = () => tmState.files.map((f) => `<a href="${f.url}" target="_blank" rel="noopener">${esc(f.name)}</a> <small>${tmSize(f.size)}</small>`);
function tmFilesList() {
  const s = tmState;
  if (!$('#tmFiles')) return;
  $('#tmFiles').innerHTML = tmFileLinks().map((l, i) => `<li><span>${l}</span><button type="button" data-rm="${i}">Remove</button></li>`).join('');
  $('#tmFileNote').textContent = s.files.length ? `${tmSize(s.files.reduce((n, f) => n + f.size, 0))} of 2.5 MB. Goes with every mail.` : 'Up to 2.5 MB in all.';
  $$('#tmFiles [data-rm]').forEach((b) => (b.onclick = () => { URL.revokeObjectURL(s.files.splice(Number(b.dataset.rm), 1)[0].url); tmFilesList(); }));
}
// the tutors that can be previewed are the chosen ones
function tmShown() {
  const s = tmState;
  if (!$('#tmFrame')) return;
  const l = tmChosen(), n = l.length, sel = $('#tmShow');
  if (!l.some((r) => r.id === s.show)) s.show = n ? l[0].id : '';
  if (sel) {
    sel.innerHTML = l.map((r) => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('') || '<option value="">No tutor chosen</option>';
    sel.value = s.show;
  }
  tmBar();
  tmFill();
  tmPreview();
}
function tmFill() {
  const s = tmState, own = !s.group && s.own[s.show];
  s.only = !!own;
  if ($('#tmOnly')) ($('#tmOnly').checked = s.only), ($('#tmOnly').disabled = !s.show);
  if ($('#tmToAddr')) ($('#tmToAddr').value = s.show ? s.tos[s.show] || tmRow(s.show).email : ''), ($('#tmToAddr').disabled = !s.show);
  const t = own || s.text, who = s.show ? tmRow(s.show).name : 'this tutor';
  $('#tmSubject').innerHTML = tmInline(t.subject);
  $('#tmText').innerHTML = tmToHtml(t.body);
  if ($('#tmOnlyL')) $('#tmOnlyL').textContent = `Change only ${who}'s mail`;
  const l = tmChosen(), i = l.findIndex((r) => r.id === s.show);
  $$('[data-turn]').forEach((b) => (b.disabled = !l[i + Number(b.dataset.turn)]));
  $('#tmScope').textContent = s.group ? 'One mail goes to all chosen tutors. They cannot see each other, and nobody\'s own dates are in it.' : own ? `You are changing only ${who}'s mail.` : `Your changes go to ${n1(l.length)}, each with their own details.`;
}
const n1 = (n) => (n === 1 ? 'the chosen tutor' : `all ${n} chosen tutors`);
const tmHeadHtml = (m, toShown) => {
  const row = (k, v) => (v ? `<div><span>${k}</span><div class="tmx-val">${v}</div></div>` : '');
  const many = (l) => (l.length > 6 ? `<details><summary>${l.length} addresses</summary>${l.map(esc).join(', ')}</details>` : l.map(esc).join(', '));
  return row('From', esc(m.from)) + row('To', toShown ? '' : esc(m.to)) + row('CC', many(m.cc)) + row('BCC', many(m.bcc)) + row('Subject', `<b>${esc(m.subject)}</b>`) + row('Files', tmFileLinks().join(', '));
};
const tmAskPreview = (id) => api('/api/tutor-mails/preview', { body: tmBody(tmState.group ? { ids: tmChosen().map((r) => r.id) } : { id }) });
let tmAsk = 0;
async function tmPreview() {
  const s = tmState, me = ++tmAsk;
  if (!$('#tmFrame') || $('.tmx-sug ul:not([hidden])')) return; // a name is still being typed: the preview follows when the list closes
  if (!s.show) { $('#tmFrame').srcdoc = ''; $('#tmTo2').textContent = ''; return; }
  try {
    const m = await tmAskPreview(s.show);
    if (me !== tmAsk || !$('#tmFrame')) return;
    $('#tmTo2').innerHTML = tmHeadHtml(m, !s.group); // one by one, the To box above shows it
    $('#tmFrame').srcdoc = m.html;
  } catch (e) {
    if (me === tmAsk && $('#tmTo2')) { $('#tmTo2').innerHTML = `<p class="tmx-err">${esc(e.message)}</p>`; $('#tmFrame').srcdoc = ''; }
  }
}
const tmFilesOut = () => tmState.files.map(({ name, type, data }) => ({ name, type, data }));
async function tmTest(b, id) {
  const label = b.textContent;
  b.disabled = true;
  b.textContent = 'Sending test…';
  try {
    const out = await api('/api/tutor-mails/test', { body: tmBody({ id, ids: tmChosen().map((r) => r.id), files: tmFilesOut() }) });
    toast(`Test sent to ${out.to}`, 'ok');
  } catch (e) {
    toast(e.message, 'err');
  }
  b.disabled = false;
  b.textContent = label;
}
// The last look: every mail exactly as it will go, one after another. Only the button here sends.
function tmReview() {
  if (tmState.group ? false : Object.values(tmState.own).concat(tmState.text).some((t) => t.body.includes(TM_BLANK)) || tmState.text.body.includes(TM_BLANK)) return toast('Write your message first.', 'err');
  const s = tmState, l = tmChosen(), n = l.length, again = l.filter(tmDone), bg = document.createElement('div');
  let i = s.group ? 0 : Math.max(0, l.findIndex((r) => r.id === s.show)), ask = 0, bad = false;
  bg.className = 'modal tmx-modal';
  bg.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="tmRvT"><div class="tmx-who"><h3 id="tmRvT">${s.group ? `Group mail to ${n} tutor${n === 1 ? '' : 's'}` : `Check ${tmCount(n, 'mail')}`}</h3>${s.group || n < 2 ? '' : '<div class="tmx-acts"><button class="btn btn-ghost" data-go="-1" type="button">Previous</button><span class="note" id="tmRvN"></span><button class="btn btn-ghost" data-go="1" type="button">Next</button></div>'}</div>
    ${again.length ? `<p class="tmx-warn"><b>Already mailed about these dates:</b> ${again.map((r) => esc(r.name)).join(', ')}. They will get it again.</p>` : ''}
    ${s.type === 'custom' && !s.group && n > 1 && !/\{(name|first)\}/.test(s.text.body) ? '<p class="tmx-warn">This message has no name field, so everyone gets the same words. To greet each tutor, go back and add Full name after Dear.</p>' : ''}
    <div class="tmx-head" id="tmRvH"></div><iframe id="tmRvF" title="The mail as it will go" sandbox="allow-popups"></iframe>
    <div class="actions"><button class="btn btn-ghost" id="tmRvX" type="button">Back to editing</button><button class="btn btn-ghost" id="tmRvT2" type="button">Send a test to me</button><button class="btn btn-primary" id="tmRvS" type="button">${s.group ? 'Send group mail' : `Send ${n} mail${n === 1 ? '' : 's'} now`}</button></div></div>`;
  document.body.append(bg);
  const close = () => { bg.remove(); document.removeEventListener('keydown', key); };
  const key = (e) => { if (e.key === 'Escape' && !$('#tmRvS').dataset.busy) close(); };
  document.addEventListener('keydown', key);
  const show = async () => {
    const me = ++ask;
    if ($('#tmRvN')) $('#tmRvN').textContent = `${i + 1} of ${n}`;
    $$('[data-go]', bg).forEach((b) => (b.disabled = i + Number(b.dataset.go) < 0 || i + Number(b.dataset.go) >= n));
    try {
      const m = await tmAskPreview(l[i].id);
      if (me !== ask) return;
      bad = false;
      $('#tmRvH').innerHTML = tmHeadHtml(m);
      $('#tmRvF').srcdoc = m.html;
    } catch (e) {
      if (me !== ask) return;
      bad = true;
      $('#tmRvH').innerHTML = `<p class="tmx-err">${esc(e.message)}</p>`;
      $('#tmRvF').srcdoc = '';
    }
    if (!$('#tmRvS').dataset.busy) $('#tmRvS').disabled = bad;
  };
  $$('[data-go]', bg).forEach((b) => (b.onclick = () => { i += Number(b.dataset.go); show(); }));
  $('#tmRvX').onclick = close;
  $('#tmRvT2').onclick = (e) => tmTest(e.target, l[i].id);
  $('#tmRvS').onclick = async () => {
    const b = $('#tmRvS');
    b.dataset.busy = '1';
    $$('button', bg).forEach((x) => (x.disabled = true));
    b.textContent = 'Sending…';
    const res = { text: '', bad: [] };
    let sent = false;
    try {
      const out = await api('/api/tutor-mails/send', { body: tmBody({ ids: l.map((r) => r.id), again: again.length > 0, files: tmFilesOut() }) });
      const miss = out.results.filter((x) => !x.ok);
      sent = out.sent > 0;
      res.text = `${s.group ? `Group mail sent to ${tmCount(out.sent, 'tutor')}` : `${tmCount(out.sent, 'mail')} sent`}.${miss.length ? ` ${miss.length} not sent:` : ''}`;
      res.bad = miss.map((x) => `${x.name}: ${x.error}`);
    } catch (e) {
      res.text = 'The sending stopped. Look at Sent mails below before you send again.';
      res.bad = [e.message];
    }
    close();
    if (sent && s.type === 'custom') s.picked.clear();
    if (sent) { s.files.forEach((f) => URL.revokeObjectURL(f.url)); s.files = []; }
    s.step = 'pick';
    s.result = res;
    await (sent ? tmLoad() : tmReload()).catch(() => {});
    if (!location.hash.startsWith('#/tutormails')) return;
    tmDraw();
    window.scrollTo({ top: 0, behavior: 'instant' });
  };
  show();
  $('#tmRvX').focus();
}
function tmSentCard() {
  const l = tmState.data.sent.slice(0, 100);
  $('#tmSentList').innerHTML = !l.length ? '' : `<details class="card tmx-sent"><summary>Sent mails (${tmState.data.sent.length})</summary><div class="table-wrap"><table class="tbl"><thead><tr><th>Sent</th><th>Tutor</th><th>Mail</th><th>Subject</th></tr></thead><tbody>${l.map((x) => `<tr><td>${new Date(x.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</td><td><b>${esc(x.name || (tmRow(x.id) || {}).name || x.id)}</b><br><small>${esc(x.to || '')}</small></td><td>${{ late: 'Late check-in', unplanned: 'Unplanned leave' }[x.type] || 'Custom message'}${x.group ? '<br><small>Group mail</small>' : ''}${x.files ? `<br><small>${x.files} file${x.files === 1 ? '' : 's'}</small>` : ''}</td><td>${esc(x.subject)}</td></tr>`).join('')}</tbody></table></div></details>`;
}
