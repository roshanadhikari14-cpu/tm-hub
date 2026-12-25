/* Tutor mails (the owner's own page): pick the mail type and the dates, check who is on the list, edit the draft, send.
   Uses the helpers of app.js ($, api, esc, toast, confirmBox, title, view). Nothing here is kept in the browser. */
const tmState = { type: '', span: 'week', from: '', to: '', cutoff: '', q: '', tm: '', picked: new Set(), text: null, own: {}, show: '', only: false, data: null, group: false, sender: 'main', cc: '', bcc: '', tos: {}, files: [], tone: 'polite', ask: '' };
const TM_TYPES = { late: 'Late check-in mail', unplanned: 'Unplanned leave mail', custom: 'Custom message' };
const TM_SPANS = [['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'Last 7 days'], ['month', 'This month'], ['last', 'Last month'], ['own', 'Choose dates']];
const TM_FIELD = { name: 'Full name', first: 'First name', count: 'Number', count_days: 'Number of days', period: 'Dates chosen', details: 'Table of dates', cutoff: 'Late time', tm: 'Tutor manager', sender: 'Your name', title: 'Your title' };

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
  tmState.picked = new Set(tmState.type && tmState.type !== 'custom' ? tmList().filter((r) => !tmDone(r) && r.email).map((r) => r.id) : []);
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
    const text = tmState.text, own = tmState.own, tos = tmState.tos, picked = tmState.picked, before = JSON.stringify(d && d.rows);
    await tmLoad();
    if (JSON.stringify(tmState.data.rows) === before) Object.assign(tmState, { own, tos, picked }); // nothing new: keep the choices made meanwhile
    tmState.text = text;
    tmDraw();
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
  return data.rows.filter((r) => (!type || type === 'custom' || r[type].length) && (!tm || r.tm === tm) && (!s || `${r.name} ${r.id} ${r.email} ${r.tm} ${r.mobile}`.toLowerCase().includes(s)))
    .sort((a, b) => (type && type !== 'custom' ? tmDays(b) - tmDays(a) : 0) || a.name.localeCompare(b.name));
}
const tmDays = (r) => (tmState.type === 'unplanned' ? r.unplanned.reduce((n, l) => n + l.days, 0) : r.late.length);
const tmLateCell = (r) => (r.late.length ? r.late.map((l) => `<div>${tmDay(l.date)} <b>${tmClock(l.time)}</b> <small>${l.by} min late</small></div>`).join('') : '<small>None</small>');
const tmLeaveCell = (r) => (r.unplanned.length ? r.unplanned.map((l) => `<div>${tmDay(l.from)}${l.to !== l.from ? ' to ' + tmDay(l.to) : ''}${l.remarks ? ` <small>${esc(l.remarks)}</small>` : ''}</div>`).join('') : '<small>None</small>');

function tmDraw() {
  const s = tmState, d = s.data;
  const tms = [...new Set(d.rows.map((r) => r.tm).filter(Boolean))].sort();
  const saved = d.at ? new Date(d.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'not yet';
  view.innerHTML = `
    <div class="toolbar tmx-tools">
      <label>Show<select class="sel" id="tmType"><option value="">All tutors (no mail)</option>${Object.entries(TM_TYPES).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
      <label>Period<select class="sel" id="tmSpan">${TM_SPANS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
      <label>From<input type="date" id="tmFrom" value="${s.from}" max="${d.today}"></label>
      <label>To<input type="date" id="tmTo" value="${s.to}" max="${d.today}"></label>
      <label>Late after<input type="time" id="tmCut" value="${s.cutoff}"></label>
      <label>Tutor manager<select class="sel" id="tmTm"><option value="">All</option>${tms.map((t) => `<option ${t === s.tm ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
      <button class="btn btn-ghost" id="tmSync" type="button" ${tmBusy ? 'disabled' : ''}>${tmBusy ? 'Reading Lighthouse…' : 'Get latest'}</button>
    </div>
    <div class="toolbar"><div class="search"><input id="tmQ" placeholder="Search tutor, ID, mail or manager…" autocomplete="off" value="${esc(s.q)}"></div></div>
    <div class="tmx-pickbar" id="tmPickBar"></div>
    <p class="note tmx-sum" id="tmSum" data-saved="${esc(saved)}"></p>
    <div class="card" style="padding:0"><div class="table-wrap tmx-wrap"><table class="tbl"><thead id="tmHead"></thead><tbody id="tmBody"></tbody></table></div></div>
    <div id="tmDraft"></div><div id="tmSentList"></div>`;
  $('#tmType').value = s.type;
  $('#tmSpan').value = s.span;
  $('#tmType').onchange = (e) => { s.type = e.target.value; s.text = null; s.show = ''; tmPick(); tmPaint(); tmDraftCard(); };
  const reload = async () => {
    try {
      await tmLoad();
      tmDraw();
      if (!tmState.data.savedFrom || s.from < tmState.data.savedFrom) tmSync();
    } catch (e) {
      toast(e.message, 'err');
    }
  };
  $('#tmSpan').onchange = (e) => { s.span = e.target.value; if (s.span === 'own') return $('#tmFrom').focus(); tmSpan(s.span); reload(); };
  const dates = () => { s.span = 'own'; $('#tmSpan').value = 'own'; if (!$('#tmFrom').value || !$('#tmTo').value) return; s.from = $('#tmFrom').value; s.to = $('#tmTo').value; if (s.from <= s.to) reload(); else toast('The first date is after the last date.', 'err'); };
  $('#tmFrom').onchange = $('#tmTo').onchange = dates;
  $('#tmCut').onchange = async (e) => {
    if (!e.target.value) return;
    s.cutoff = e.target.value;
    api('/api/tutor-mails/settings', { body: { cutoff: s.cutoff } }).catch((x) => toast(x.message, 'err')); // kept for next time
    reload();
  };
  $('#tmTm').onchange = (e) => { s.tm = e.target.value; tmPick(); tmPaint(); tmDraftCard(); };
  $('#tmQ').oninput = (e) => { s.q = e.target.value; tmPaint(); };
  $('#tmPickBar').onclick = (e) => {
    const k = e.target.dataset.do;
    if (!k) return;
    if (k === 'none') s.picked.clear();
    else for (const r of tmList()) if (r.email) s.picked.add(r.id);
    tmPaint();
    tmShown();
  };
  $('#tmSync').onclick = () => tmSync(true);
  tmPaint();
  tmDraftCard();
  tmSentCard();
}
function tmPaint() {
  const s = tmState, d = s.data, l = tmList(), mail = !!s.type, late = !s.type || s.type === 'late', leave = !s.type || s.type === 'unplanned';
  const n = (k) => d.rows.filter((r) => r[k].length).length;
  $('#tmSum').textContent = `${d.rows.length} tutors. ${n('late')} checked in after ${tmClock(s.cutoff)}, ${n('unplanned')} took unplanned leave in these dates. Last read from Lighthouse: ${$('#tmSum').dataset.saved}.`;
  const can = l.filter((r) => r.email), all = can.length > 0 && can.every((r) => s.picked.has(r.id));
  tmPickBar();
  $('#tmHead').innerHTML = `<tr>${mail ? `<th><input type="checkbox" id="tmAll" aria-label="Choose all" ${all ? 'checked' : ''}></th>` : ''}<th>Tutor</th><th>Subject</th><th>Tutor manager</th>${mail ? '' : '<th>Latest check-in</th>'}${late ? '<th>Late check-ins</th>' : ''}${leave ? '<th>Unplanned leaves</th>' : ''}${mail ? '<th>Last mailed</th>' : ''}</tr>`;
  $('#tmBody').innerHTML = l.map((r) => {
    const last = mail && tmLast(r);
    return `<tr data-id="${esc(r.id)}">${mail ? `<td><input type="checkbox" data-pick aria-label="Choose ${esc(r.name)}" ${s.picked.has(r.id) ? 'checked' : ''} ${r.email ? '' : 'disabled'}></td>` : ''}
      <td><b>${esc(r.name)}</b><br><small>ID ${esc(r.id)}, ${esc(r.email || 'no mail address')}</small>${late ? `<br><button type="button" class="tmx-own" data-own>${r.own ? `Own check-in time: ${tmClock(r.own)}` : 'Set own check-in time'}</button>` : ''}</td><td>${esc(r.subject) || '<small>Not listed</small>'}${r.grade ? `<br><small>Class ${esc(r.grade)}</small>` : ''}</td><td>${esc(r.tm)}</td>
      ${mail ? '' : `<td>${r.last ? `${tmDay(r.last.date)}<br><small>${r.last.time ? tmClock(r.last.time) : r.last.status === 'not_checked_in' ? 'Not checked in' : 'Pending'}</small>` : '<small>None in these dates</small>'}</td>`}
      ${late ? `<td class="tmx-list">${tmLateCell(r)}</td>` : ''}${leave ? `<td class="tmx-list">${tmLeaveCell(r)}</td>` : ''}
      ${mail ? `<td>${last ? `${new Date(last.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}<br><small>${tmDone(r) ? 'These dates' : 'Other dates'}</small>` : '<small>Never</small>'}</td>` : ''}</tr>`;
  }).join('') || `<tr><td colspan="8" class="empty">${mail && s.type !== 'custom' ? `Nobody has ${s.type === 'late' ? 'a late check-in' : 'an unplanned leave'} in these dates.` : 'No tutor matches.'}</td></tr>`;
  if (mail) $('#tmAll').onchange = (e) => { for (const r of l) if (r.email) e.target.checked ? s.picked.add(r.id) : s.picked.delete(r.id); tmPaint(); tmShown(); };
  $('#tmBody').onclick = (e) => { if (e.target.matches('[data-own]')) tmOwnTime(tmRow(e.target.closest('tr').dataset.id)); };
  $('#tmBody').onchange = (e) => {
    if (!e.target.matches('[data-pick]')) return;
    const id = e.target.closest('tr').dataset.id;
    e.target.checked ? s.picked.add(id) : s.picked.delete(id);
    $('#tmAll').checked = l.filter((r) => r.email).every((r) => s.picked.has(r.id));
    tmPickBar();
    tmShown();
  };
}
function tmPickBar() {
  const s = tmState, l = tmList().filter((r) => r.email);
  $('#tmPickBar').innerHTML = !s.type || !l.length ? '' : `<button class="btn btn-ghost" type="button" data-do="all" ${l.every((r) => s.picked.has(r.id)) ? 'disabled' : ''}>Select all (${l.length})</button><button class="btn btn-ghost" type="button" data-do="none" ${s.picked.size ? '' : 'disabled'}>Clear all</button><b>${s.picked.size} selected</b>`;
}
// a tutor with an agreed later check-in is late only after that time
async function tmOwnTime(r) {
  const p = confirmBox(`${r.name}: own check-in time`, `<p>Use this when a later check-in was agreed. This tutor then counts as late only after this time. Clear it to go back to ${tmClock(tmState.cutoff)}.</p><input type="time" id="tmOwn" class="tmx-time" value="${r.own}" aria-label="Own check-in time">`, 'Save');
  const input = $('#tmOwn');
  if (!(await p) || input.value === r.own) return;
  try {
    await api('/api/tutor-mails/settings', { body: { id: r.id, ownTime: input.value } });
    const picked = new Set(tmState.picked), own = tmState.own, tos = tmState.tos;
    await tmLoad();
    tmState.own = own;
    tmState.tos = tos;
    tmState.picked = new Set([...picked].filter((id) => tmList().some((x) => x.id === id)));
    tmDraw();
  } catch (e) {
    toast(e.message, 'err');
  }
}
// ---------- the draft ----------
const TM_TONES = [['polite', 'Polite (standard)'], ['firm', 'Firm'], ['short', 'Short']];
const TM_MAX = 2.5 * 1024 * 1024;
const tmSize = (n) => (n < 1024 * 1024 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1024 / 1024).toFixed(1) + ' MB');
const tmStd = () => ({ ...tmState.data.settings.texts[tmKey()] });
const tmChosen = () => tmList().concat(tmState.data.rows).filter((r, i, a) => tmState.picked.has(r.id) && a.indexOf(r) === i); // in the order of the table
const tmFrom = () => tmState.data.senders.find((x) => x.id === tmState.sender) || tmState.data.senders[0];

function tmDraftCard() {
  const s = tmState, box = $('#tmDraft');
  if (!s.type) return (box.innerHTML = '<p class="note">To write a mail, choose Late check-in mail, Unplanned leave mail or Custom message under Show.</p>');
  if (!tmList().length) return (box.innerHTML = '');
  if (!s.text) s.text = tmStd();
  if (!tmFrom().ok) s.sender = (s.data.senders.find((x) => x.ok) || s.data.senders[0]).id;
  const fields = s.data.fields[tmKey()], custom = s.type === 'custom', saved = s.data.settings.custom.includes(tmKey());
  box.innerHTML = `<div class="card tmx-draft">
    <div class="form"><h3>Write the mail</h3>
      <div class="tmx-two">
        <label>From<select class="sel" id="tmSender">${s.data.senders.map((x) => `<option value="${esc(x.id)}" ${x.ok ? '' : 'disabled'} ${x.id === s.sender ? 'selected' : ''}>${esc(x.name)}${x.ok ? '' : ` (${esc(x.why)})`}</option>`).join('')}</select></label>
        <label>Send as<select class="sel" id="tmGroup"><option value="">One by one (tutor in To)</option><option value="1" ${s.group ? 'selected' : ''}>One group mail (tutors in BCC)</option></select></label>
      </div>
      <div class="tmx-two">
        <label>CC<input type="text" id="tmCcMore" placeholder="Add addresses, separated by commas" value="${esc(s.cc)}" autocomplete="off"></label>
        <label>BCC<input type="text" id="tmBccMore" placeholder="Add addresses, separated by commas" value="${esc(s.bcc)}" autocomplete="off"></label>
      </div>
      <label class="toggle"><input type="checkbox" id="tmCc" ${s.data.settings.ccTm ? 'checked' : ''}><span class="sw"></span>Tutor manager in CC</label>
      ${custom && !s.data.ai ? '' : `<div class="tmx-gen">
        ${custom ? '' : `<label>Draft style<select class="sel" id="tmTone">${TM_TONES.map(([k, l]) => `<option value="${k}" ${k === s.tone ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`}
        ${s.data.ai ? `<label>${custom ? 'Or tell what to write' : 'Ask for changes (optional)'}<input type="text" id="tmAskAi" maxlength="500" placeholder="${custom ? 'Example: meeting on Monday at 2 PM, all must join' : 'Example: ask them to reply by tomorrow'}" value="${esc(s.ask)}" autocomplete="off"></label>` : ''}
        <button class="btn btn-ghost" id="tmGen" type="button">Generate draft</button>
      </div>`}
      <p class="note" id="tmScope"></p>
      <label>Subject<input type="text" id="tmSubject" maxlength="200"></label>
      <div class="tmx-msg"><label for="tmText">Message (type or paste)</label><span><button type="button" class="tmx-fmt" id="tmBold" title="Bold the selected text"><b>Bold</b></button><button type="button" class="tmx-fmt" id="tmBullets" title="Make the selected lines a list">List</button></span></div>
      <textarea id="tmText" rows="15" maxlength="6000"></textarea>
      <div class="tmx-fields"><span class="note">Click to insert. Each tutor's own detail comes in its place:</span>${fields.map((f) => `<button type="button" class="ptag" data-f="{${f}}">${TM_FIELD[f] || f}</button>`).join('')}</div>
      <p class="note">Words between ** and ** go out in bold. The preview shows it.</p>
      ${s.group ? '' : '<label class="toggle"><input type="checkbox" id="tmOnly"><span class="sw"></span>Change only the mail shown in the preview</label>'}
      <div class="tmx-files"><div class="tmx-acts"><button class="btn btn-ghost" id="tmAttach" type="button">Attach files</button><span class="note" id="tmFileNote"></span></div><input type="file" id="tmFile" multiple hidden><ul id="tmFiles"></ul></div>
      <div class="tmx-acts"><button class="btn btn-ghost" id="tmSave" type="button">Save as my template</button><button class="btn btn-ghost" id="tmReset" type="button">Use the standard text</button></div>${saved ? '<p class="note">This is your saved template, not the standard text.</p>' : ''}
    </div>
    <div class="tmx-prev"><div class="tmx-who"><h3>Preview</h3>${s.group ? '' : '<select class="sel" id="tmShow" aria-label="Tutor to preview"></select>'}</div>
      ${s.group ? '' : '<label class="tmx-to">To<input type="email" id="tmToAddr" autocomplete="off"></label>'}
      <div class="tmx-head" id="tmTo2"></div><iframe id="tmFrame" title="Mail preview" sandbox="allow-popups"></iframe>
      <div class="tmx-acts"><button class="btn btn-primary" id="tmReview" type="button"></button><button class="btn btn-ghost" id="tmTest" type="button">Send a test to me</button></div><p class="note">Nothing goes out until you confirm on the next screen.</p></div></div>`;
  const later = () => { clearTimeout(tmDraftCard.t); tmDraftCard.t = setTimeout(tmPreview, 350); };
  const edit = () => {
    const t = { subject: $('#tmSubject').value, body: $('#tmText').value };
    if (!s.group && s.only && s.show) s.own[s.show] = t;
    else s.text = t;
    later();
  };
  $('#tmSubject').oninput = $('#tmText').oninput = edit;
  $('#tmSender').onchange = (e) => { s.sender = e.target.value; tmPreview(); };
  $('#tmGroup').onchange = (e) => { s.group = !!e.target.value; s.text = null; s.own = {}; s.only = false; tmDraftCard(); };
  $('#tmCcMore').oninput = (e) => { s.cc = e.target.value; later(); };
  $('#tmBccMore').oninput = (e) => { s.bcc = e.target.value; later(); };
  $('#tmCc').onchange = (e) => { s.data.settings.ccTm = e.target.checked; tmPreview(); api('/api/tutor-mails/settings', { body: { ccTm: e.target.checked } }).catch((x) => toast(x.message, 'err')); };
  if ($('#tmTone')) $('#tmTone').onchange = (e) => (s.tone = e.target.value);
  if ($('#tmAskAi')) $('#tmAskAi').oninput = (e) => (s.ask = e.target.value);
  if ($('#tmGen')) $('#tmGen').onclick = tmGenerate;
  const insert = (t, a, b) => { const x = $('#tmText'); x.setRangeText(t, a, b, 'end'); x.focus(); edit(); };
  $$('.tmx-fields [data-f]').forEach((b) => (b.onclick = () => { const t = $('#tmText'); insert(b.dataset.f, t.selectionStart, t.selectionEnd); }));
  $('#tmBold').onclick = () => { const t = $('#tmText'), a = t.selectionStart, b = t.selectionEnd; insert('**' + (t.value.slice(a, b).trim() || 'bold text') + '**', a, b); };
  $('#tmBullets').onclick = () => {
    const t = $('#tmText'), a = t.value.lastIndexOf('\n', t.selectionStart - 1) + 1, b = t.selectionEnd;
    insert(t.value.slice(a, b).split('\n').map((l) => (!l.trim() || /^- /.test(l) ? l : '- ' + l)).join('\n') || '- ', a, b);
  };
  if (!s.group) {
    $('#tmOnly').onchange = (e) => { s.only = e.target.checked; if (s.only && s.show && !s.own[s.show]) s.own[s.show] = { ...s.text }; if (!s.only) delete s.own[s.show]; tmFill(); tmPreview(); };
    $('#tmShow').onchange = (e) => { s.show = e.target.value; tmFill(); tmPreview(); };
    $('#tmToAddr').oninput = (e) => { const v = e.target.value.trim(); if (v && v !== tmRow(s.show).email) s.tos[s.show] = v; else delete s.tos[s.show]; later(); };
  }
  $('#tmAttach').onclick = () => $('#tmFile').click();
  $('#tmFile').onchange = async (e) => { const list = [...e.target.files]; e.target.value = ''; await tmAddFiles(list); };
  const saveText = async (text, done) => {
    try {
      s.data.settings = await api('/api/tutor-mails/settings', { body: { type: tmKey(), text } });
      if (!text) { s.text = tmStd(); s.own = {}; tmDraftCard(); }
      toast(done, 'ok');
    } catch (e) {
      toast(e.message, 'err');
    }
  };
  $('#tmSave').onclick = () => saveText({ subject: $('#tmSubject').value, body: $('#tmText').value }, 'Saved as your template');
  $('#tmReset').onclick = async () => { if (await confirmBox('Use the standard text?', 'Your saved template and the changes in this draft will be replaced.', 'Use standard text')) saveText(null, 'Standard text is back'); };
  $('#tmTest').onclick = (e) => tmTest(e.target, s.show);
  $('#tmReview').onclick = tmReview;
  tmFilesList();
  tmShown();
}
async function tmGenerate() {
  const s = tmState, b = $('#tmGen'), now = !s.group && s.own[s.show] ? s.own[s.show] : s.text, known = [tmStd(), s.data.standard[tmKey()], s.made].filter(Boolean);
  if (!known.some((t) => t.subject === now.subject && t.body === now.body) && !(await confirmBox('Replace this draft?', 'The changes you typed in the subject and message will be lost.', 'Replace'))) return;
  b.disabled = true;
  b.textContent = 'Writing…';
  const key = tmKey();
  try {
    const t = await api('/api/tutor-mails/generate', { body: { type: s.type, group: s.group, tone: s.tone, ask: s.ask } });
    if (key !== tmKey() || !$('#tmText')) return;
    s.made = { ...t };
    if (!s.group && s.own[s.show]) s.own[s.show] = t;
    else s.text = t;
    tmFill();
    tmPreview();
  } catch (e) {
    toast(e.message, 'err');
  } finally {
    const x = $('#tmGen');
    if (x) (x.disabled = false), (x.textContent = 'Generate draft');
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
  if (!$('#tmReview')) return;
  const l = tmChosen(), n = l.length, sel = $('#tmShow');
  if (!l.some((r) => r.id === s.show)) s.show = n ? l[0].id : '';
  if (sel) {
    sel.innerHTML = l.map((r) => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('') || '<option value="">No tutor chosen</option>';
    sel.value = s.show;
  }
  $('#tmReview').textContent = !n ? 'Choose tutors to mail' : s.group ? `Review group mail to ${n}` : `Review ${n} mail${n === 1 ? '' : 's'}`;
  tmPickBar();
  $('#tmReview').disabled = !n || !tmFrom().ok;
  $('#tmTest').disabled = !n || !tmFrom().ok;
  tmFill();
  tmPreview();
}
function tmFill() {
  const s = tmState, own = !s.group && s.own[s.show];
  s.only = !!own;
  if ($('#tmOnly')) ($('#tmOnly').checked = s.only), ($('#tmOnly').disabled = !s.show);
  if ($('#tmToAddr')) ($('#tmToAddr').value = s.show ? s.tos[s.show] || tmRow(s.show).email : ''), ($('#tmToAddr').disabled = !s.show);
  const t = own || s.text;
  $('#tmSubject').value = t.subject;
  $('#tmText').value = t.body;
  $('#tmScope').textContent = s.group ? 'One mail goes to all chosen tutors. They cannot see each other, and nobody\'s own dates are in it.' : own ? `You are changing only ${tmRow(s.show).name}'s mail.` : 'Changes here apply to every chosen tutor. Each one gets their own mail.';
}
const tmHeadHtml = (m) => {
  const row = (k, v) => (v ? `<div><span>${k}</span><div class="tmx-val">${v}</div></div>` : '');
  const many = (l) => (l.length > 6 ? `<details><summary>${l.length} addresses</summary>${l.map(esc).join(', ')}</details>` : l.map(esc).join(', '));
  return row('From', esc(m.from)) + row('To', esc(m.to)) + row('CC', many(m.cc)) + row('BCC', many(m.bcc)) + row('Subject', `<b>${esc(m.subject)}</b>`) + row('Files', tmFileLinks().join(', '));
};
const tmAskPreview = (id) => api('/api/tutor-mails/preview', { body: tmBody(tmState.group ? { ids: tmChosen().map((r) => r.id) } : { id }) });
let tmAsk = 0;
async function tmPreview() {
  const s = tmState, me = ++tmAsk;
  if (!$('#tmFrame')) return;
  if (!s.show) { $('#tmFrame').srcdoc = ''; $('#tmTo2').textContent = ''; return; }
  try {
    const m = await tmAskPreview(s.show);
    if (me !== tmAsk || !$('#tmFrame')) return;
    $('#tmTo2').innerHTML = tmHeadHtml(m);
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
  const s = tmState, l = tmChosen(), n = l.length, again = l.filter(tmDone), bg = document.createElement('div');
  let i = s.group ? 0 : Math.max(0, l.findIndex((r) => r.id === s.show)), ask = 0, bad = false;
  bg.className = 'modal tmx-modal';
  bg.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="tmRvT"><div class="tmx-who"><h3 id="tmRvT">${s.group ? `Group mail to ${n} tutor${n === 1 ? '' : 's'}` : `Review ${n} mail${n === 1 ? '' : 's'}`}</h3>${s.group || n < 2 ? '' : '<div class="tmx-acts"><button class="btn btn-ghost" data-go="-1" type="button">Previous</button><span class="note" id="tmRvN"></span><button class="btn btn-ghost" data-go="1" type="button">Next</button></div>'}</div>
    ${again.length ? `<p class="tmx-warn"><b>Already mailed about these dates:</b> ${again.map((r) => esc(r.name)).join(', ')}. They will get it again.</p>` : ''}
    ${s.type === 'custom' && !s.group && n > 1 && !/\{(name|first)\}/.test(s.text.body) ? '<p class="tmx-warn">This message has no name field, so everyone gets the same words. To greet each tutor, go back and write Dear {name}.</p>' : ''}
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
    let sent = false;
    try {
      const out = await api('/api/tutor-mails/send', { body: tmBody({ ids: l.map((r) => r.id), again: again.length > 0, files: tmFilesOut() }) });
      const miss = out.results.filter((x) => !x.ok);
      sent = out.sent > 0;
      toast(`${s.group ? `Group mail sent to ${out.sent}` : `${out.sent} mail${out.sent === 1 ? '' : 's'} sent`}${miss.length ? `. Not sent: ${miss.map((x) => `${x.name} (${x.error})`).join(', ')}` : ''}`, miss.length ? 'err' : 'ok');
    } catch (e) {
      toast(e.message + ' Check Sent mails below before sending again.', 'err');
    }
    close();
    if (sent && s.type === 'custom') s.picked.clear();
    if (sent) { s.files.forEach((f) => URL.revokeObjectURL(f.url)); s.files = []; }
    await tmLoad().catch(() => {});
    if (location.hash.startsWith('#/tutormails')) tmDraw();
  };
  show();
  $('#tmRvX').focus();
}
function tmSentCard() {
  const l = tmState.data.sent.slice(0, 100);
  $('#tmSentList').innerHTML = !l.length ? '' : `<details class="card tmx-sent"><summary>Sent mails (${tmState.data.sent.length})</summary><div class="table-wrap"><table class="tbl"><thead><tr><th>Sent</th><th>Tutor</th><th>Mail</th><th>Subject</th></tr></thead><tbody>${l.map((x) => `<tr><td>${new Date(x.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</td><td><b>${esc(x.name || (tmRow(x.id) || {}).name || x.id)}</b><br><small>${esc(x.to || '')}</small></td><td>${{ late: 'Late check-in', unplanned: 'Unplanned leave' }[x.type] || 'Custom message'}${x.group ? '<br><small>Group mail</small>' : ''}${x.files ? `<br><small>${x.files} file${x.files === 1 ? '' : 's'}</small>` : ''}</td><td>${esc(x.subject)}</td></tr>`).join('')}</tbody></table></div></details>`;
}
