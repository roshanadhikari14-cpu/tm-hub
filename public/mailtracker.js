/* Mail tracker (the owner's own page): which mails to TMs and tutors were opened, by person and by mail.
   Uses the helpers of app.js ($, api, esc, title, view, loader, fmtTime). Nothing here is kept in the browser. */
const mk = { span: 'week', who: '', person: '', kind: '', state: '', q: '', by: 'mail', data: null, open: new Set(), log: new Set(), shown: 60 };
const MK_WHY = { auto: 'automatic, not counted', soon: 'seconds after sending, not counted', you: 'undone by you' };
const MK_SPANS = [['today', 'Today', 0, 0], ['yesterday', 'Yesterday', 1, 1], ['week', 'Last 7 days', 6, 0], ['month', 'Last 30 days', 29, 0]];
const MK_STATES = { opened: ['Opened', 'clear'], waiting: ['Not opened', 'watch'], failed: ['Not delivered', 'critical'], none: ['Not tracked', 'mk-none'] };
const MK_WHO = { tm: 'TM', tutor: 'Tutor', test: 'Test' };

const mkState = (r) => (r.untracked ? 'none' : r.reply ? 'opened' : !r.ok || (r.bounce && !r.first) ? 'failed' : r.first ? 'opened' : 'waiting');
const mkPill = (r) => { const [t, c] = r.reply ? ['Replied', 'clear'] : r.maybe ? ['Maybe opened', 'ok'] : MK_STATES[mkState(r)]; return `<span class="pill ${c}">${t}</span>`; };
const mkAgo = (min) => (min < 1 ? 'under a minute' : min < 60 ? `${Math.round(min)} min` : min < 1440 ? `${Math.round(min / 6) / 10} h` : `${Math.round(min / 144) / 10} days`);
const mkTook = (r) => (Date.parse(r.first) - Date.parse(r.at)) / 60000;
const mkMid = (list) => { const s = [...list].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const mkCount = (rows) => {
  const n = { opened: 0, waiting: 0, failed: 0, none: 0, clicked: 0, replied: 0 };
  for (const r of rows) { n[mkState(r)]++; if (r.click) n.clicked++; if (r.reply) n.replied++; }
  n.known = n.opened + n.waiting;
  return n;
};
const mkPct = (n) => (n.known ? Math.round((n.opened / n.known) * 100) : null);

async function mailTracker() {
  title('Mail tracker', 'Who opened the mails sent to your TMs and tutors. Only you can see this page');
  if (!mk.data) view.innerHTML = loader({ text: 'Loading mails' });
  try {
    await mkLoad();
  } catch (e) {
    view.innerHTML = `<div class="card"><h3>Mail tracker could not open</h3><p class="note">${esc(e.message)}</p></div>`;
    return;
  }
  mkDraw();
}
async function mkLoad() {
  const [, , back, till] = MK_SPANS.find((s) => s[0] === mk.span);
  const day = (n) => new Date(Date.now() + 5.5 * 3600000 - n * 86400000).toISOString().slice(0, 10);
  mk.data = await api('/api/mail-tracker?' + new URLSearchParams({ from: day(back), to: day(till) }));
}

// every filter except the status, so the figures on top stay the whole picture
function mkBase() {
  const q = mk.q.trim().toLowerCase();
  return mk.data.rows.filter((r) => (!mk.who || r.who === mk.who) && (!mk.person || r.to === mk.person) && (!mk.kind || r.kind === mk.kind) && (!q || `${r.subject} ${r.name} ${r.to}`.toLowerCase().includes(q)));
}

function mkDraw() {
  const rows = mk.data.rows;
  const people = [...new Map(rows.filter((r) => !mk.who || r.who === mk.who).map((r) => [r.to, r])).values()].sort((a, b) => a.who.localeCompare(b.who) || a.name.localeCompare(b.name));
  if (mk.person && !people.some((r) => r.to === mk.person)) mk.person = '';
  const kinds = [...new Set(rows.map((r) => r.kind))].sort();
  if (mk.kind && !kinds.includes(mk.kind)) mk.kind = '';
  const opt = (v, t, on) => `<option value="${esc(v)}" ${v === on ? 'selected' : ''}>${esc(t)}</option>`;
  const since = mk.data.since;
  view.innerHTML = `
    <div class="mk-bar">
      <div class="mk-seg" role="group" aria-label="Period">${MK_SPANS.map(([k, t]) => `<button type="button" data-mk-span="${k}" aria-pressed="${mk.span === k}">${t}</button>`).join('')}</div>
      <div class="mk-seg" role="group" aria-label="Sent to">${[['', 'Everyone'], ['tm', 'TMs'], ['tutor', 'Tutors']].map(([k, t]) => `<button type="button" data-mk-who="${k}" aria-pressed="${mk.who === k}">${t}</button>`).join('')}</div>
    </div>
    ${mk.data.canConnect && !mk.data.sentSafe ? `<div class="card mk-ask"><div><b>Your Sent folder still counts</b><p>If you open someone’s copy from Sent, it shows as “Opened”. Allow one more Gmail permission and the hub will keep a copy without the marker in Sent and move the marked one to Trash.</p></div><a class="btn btn-primary" href="/auth/mail-tracker">Allow in Google</a></div>` : ''}
    ${mk.data.replyError ? '<p class="note">Gmail did not answer just now, so the newest replies may be missing. Press Refresh in a minute.</p>' : ''}
    <div class="mk-figs" id="mkFigs"></div>
    <p class="note mk-since">${since ? `Tracking started on ${esc(fmtTime(since))}. Mails sent before that are listed as “Not tracked”.` : 'Tracking starts with the next mail the hub sends. The mails below went out before that, so nobody can tell whether they were opened.'}</p>
    <div class="card mk-card">
      <div class="mk-tools">
        <div class="mk-seg" role="group" aria-label="Show">${[['mail', 'By mail'], ['person', 'By person']].map(([k, t]) => `<button type="button" data-mk-by="${k}" aria-pressed="${mk.by === k}">${t}</button>`).join('')}</div>
        <input id="mkQ" type="search" placeholder="Search subject or name" aria-label="Search subject or name" value="${esc(mk.q)}">
        <select class="sel" id="mkPerson" aria-label="Person">${opt('', 'All people', mk.person)}${people.map((r) => opt(r.to, `${r.name} (${MK_WHO[r.who]})`, mk.person)).join('')}</select>
        <select class="sel" id="mkKind" aria-label="Type of mail">${opt('', 'All types', mk.kind)}${kinds.map((k) => opt(k, k, mk.kind)).join('')}</select>
      </div>
      <div id="mkList"></div>
    </div>
    <details class="card mk-help"><summary>How sure is “Opened”?</summary><ul>
      <li><b>Opened</b> means the mail was displayed with its pictures. It does not prove it was read to the end.</li>
      <li><b>Maybe opened</b> means two or more mails of the same person were loaded in the same moment. A mail app does that by itself, so it may not have been the person. It turns into “Opened” when the mail is looked at again or a link is clicked.</li>
      <li><b>Not opened</b> can be wrong when pictures are switched off, or when only the notification was read.</li>
      <li><b>Replied</b> is the surest sign. The hub looks for replies when you open this page, only in the conversations of its own mails of the last 14 days, and notes the time, never the text. Out-of-office answers do not count.</li>
      <li><b>Link clicked</b> is nearly as sure: a hub link in the mail was used.</li>
      <li>Your own copy never counts. ${mk.data.sentSafe ? 'Your Sent folder does not count either; only the marked copy in Trash does.' : 'Opening someone’s copy from your Sent folder does count: press “Opened it yourself? Undo”.'}</li>
      <li><b>History</b> lists every look. Mail-security checks and Apple Mail’s automatic loading are shown there but never counted, for links as well.</li>
      <li>When someone replies, their reply can contain the marked mail. Opening that reply may add a look to a mail they had already opened.</li>
      <li>Only mails sent by the hub are tracked, not the ones you write in Gmail. Parents are never tracked.</li></ul></details>`;
  $('#mkQ').oninput = (e) => { mk.q = e.target.value; mk.shown = 60; mkPaint(); };
  $('#mkPerson').onchange = (e) => { mk.person = e.target.value; mkPaint(); };
  $('#mkKind').onchange = (e) => { mk.kind = e.target.value; mkPaint(); };
  mkPaint();
}

function mkPaint() {
  const base = mkBase();
  const n = mkCount(base);
  const pct = mkPct(n);
  const mid = mkMid(base.filter((r) => r.first).map(mkTook));
  const fig = (key, label, val, sub) => `<button type="button" class="card mk-fig" data-mk-state="${key}" aria-pressed="${mk.state === key}"><span>${label}</span><b>${val}</b><small>${sub}</small></button>`;
  $('#mkFigs').innerHTML =
    fig('', 'Sent', base.length, `${new Set(base.map((r) => r.m)).size} mails, counted per person`) +
    fig('opened', 'Opened', n.opened, pct === null ? 'nothing tracked yet' : `${pct}% of tracked${base.some((r) => r.maybe) ? `, ${base.filter((r) => r.maybe).length} not sure` : ''}${n.replied ? `, ${n.replied} replied` : ''}${n.clicked ? `, ${n.clicked} clicked a link` : ''}`) +
    fig('waiting', 'Not opened', n.waiting, mid === null ? 'waiting for a first look' : `usual time to open: ${mkAgo(mid)}`) +
    (n.failed ? fig('failed', 'Not delivered', n.failed, 'refused, or came back') : '') +
    (n.none ? fig('none', 'Not tracked', n.none, 'sent before tracking') : '');
  if (mk.state && !n[mk.state]) mk.state = '';
  $$('[data-mk-state]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mkState === mk.state));
  const rows = base.filter((r) => !mk.state || mkState(r) === mk.state);
  $('#mkList').innerHTML = !rows.length ? `<p class="mk-empty">${mk.data.rows.length ? 'No mail matches these filters.' : 'No mails to TMs or tutors in this period.'}</p>` : mk.by === 'person' ? mkPeople(rows) : mkMails(rows, base);
}

function mkMails(rows, base) {
  const all = new Map();
  for (const r of base) all.set(r.m, [...(all.get(r.m) || []), r]);
  const mails = [...new Set(rows.map((r) => r.m))];
  const body = mails.slice(0, mk.shown).map((m) => {
    const list = all.get(m);
    const r = list[0];
    if (list.length === 1) return `<tr><td class="mk-time">${esc(fmtTime(r.at))}</td><td><b>${esc(r.subject)}</b><small>${esc(r.kind)}</small></td><td>${esc(r.name)}<small>${MK_WHO[r.who]}</small></td><td>${mkPill(r)}</td><td>${mkWhen(r)}</td></tr>`;
    const n = mkCount(list);
    const open = mk.open.has(m);
    const head = n.known ? `<span class="pill ${n.opened === n.known ? 'clear' : n.opened ? 'ok' : 'watch'}">${n.opened} of ${n.known} opened</span>` : mkPill(r);
    return `<tr class="mk-group"><td class="mk-time">${esc(fmtTime(r.at))}</td><td><b>${esc(r.subject)}</b><small>${esc(r.kind)}</small></td><td><button type="button" class="mk-more" data-mk-open="${esc(m)}" aria-expanded="${open}">${list.length} people</button></td><td>${head}</td><td>${n.waiting && n.opened ? `<small>Waiting: ${esc(list.filter((x) => mkState(x) === 'waiting').map((x) => x.name.split(' ')[0]).join(', '))}</small>` : ''}</td></tr>` +
      (open ? list.map((x) => `<tr class="mk-sub"><td></td><td></td><td>${esc(x.name)}<small>${MK_WHO[x.who]}</small></td><td>${mkPill(x)}</td><td>${mkWhen(x)}</td></tr>`).join('') : '');
  }).join('');
  return `<div class="table-wrap"><table class="tbl mk-tbl"><thead><tr><th>Sent</th><th>Mail</th><th>To</th><th>Status</th><th>First opened</th></tr></thead><tbody>${body}</tbody></table></div>${mails.length > mk.shown ? `<div class="mk-next"><button type="button" class="btn btn-ghost" data-mk-next>Show more (${mails.length - mk.shown} left)</button></div>` : ''}`;
}
function mkWhen(r) {
  if (r.untracked) return '';
  if (!r.ok) return `<small class="mk-bad">${esc(r.error || '')}</small>`;
  const back = r.reply ? `<small class="mk-back">Replied ${esc(fmtTime(r.reply))}</small>` : '';
  if (r.bounce && !r.first && !r.reply) return `<small class="mk-bad">Came back undelivered, ${esc(fmtTime(r.bounce))}</small>${mkLog(r)}`;
  if (!r.first && back) return back + mkLog(r);
  if (!r.first) return `<small>Sent ${mkAgo((Date.now() - Date.parse(r.at)) / 60000)} ago</small>${mkLog(r)}`;
  return `${esc(fmtTime(r.first))}<small>after ${mkAgo(mkTook(r))}${r.n > 1 ? `, seen ${r.n} times` : ''}${r.click ? ', link clicked' : ''}</small>${back}${mk.data.safeFrom && r.at > mk.data.safeFrom ? '' : `<button type="button" class="mk-me" data-mk-me="${esc(r.id)}" data-mk-name="${esc(r.name)}" title="Only if you opened this copy from your own Sent folder">Opened it yourself? Undo</button>`}${mkLog(r)}`;
}
// every time the mail was loaded or a link used, also the ones that did not count
function mkLog(r) {
  const looks = Object.entries(r.looks || {}).sort((a, b) => b[0].localeCompare(a[0]));
  if (!looks.length) return '';
  const open = mk.log.has(r.id);
  return `<button type="button" class="mk-me" data-mk-log="${esc(r.id)}" aria-expanded="${open}">${open ? 'Hide history' : 'History'}</button>` +
    (open ? `<ul class="mk-log">${looks.map(([t, l]) => `<li${l.why ? ' class="off"' : ''}>${esc(fmtTime(t))}: ${l.what === 'click' ? 'link clicked' : 'opened'}${l.from ? ` (${esc(l.from)})` : ''}${l.why ? `, ${MK_WHY[l.why] || ''}` : ''}</li>`).join('')}</ul>` : '');
}

function mkPeople(rows) {
  const by = new Map();
  for (const r of rows) by.set(r.to, [...(by.get(r.to) || []), r]);
  const list = [...by.values()].map((l) => ({ l, n: mkCount(l), mid: mkMid(l.filter((r) => r.first).map(mkTook)), last: l.map((r) => r.last || '').sort().pop() }));
  // the ones who open the least come first
  list.sort((a, b) => (mkPct(a.n) ?? 101) - (mkPct(b.n) ?? 101) || b.n.waiting - a.n.waiting || a.l[0].name.localeCompare(b.l[0].name));
  return `<div class="table-wrap"><table class="tbl mk-tbl"><thead><tr><th>Person</th><th class="num">Sent</th><th>Opened</th><th class="num">Not opened</th><th>Usual time to open</th><th>Last opened</th></tr></thead><tbody>${list.map(({ l, n, mid, last }) => {
    const pct = mkPct(n);
    return `<tr><td><button type="button" class="mk-more" data-mk-person="${esc(l[0].to)}">${esc(l[0].name)}</button><small>${MK_WHO[l[0].who]}</small></td><td class="num">${l.length}</td><td>${pct === null ? mkPill(l.find((r) => mkState(r) === 'failed') || l[0]) : `<div class="mk-rate"><i style="width:${pct}%"></i></div><small>${n.opened} of ${n.known} (${pct}%)</small>`}</td><td class="num">${n.known ? n.waiting : ''}</td><td>${mid === null ? '' : mkAgo(mid)}</td><td>${last ? esc(fmtTime(last)) : ''}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}

document.addEventListener('click', async (e) => {
  const b = e.target.closest && e.target.closest('[data-mk-span],[data-mk-who],[data-mk-by],[data-mk-state],[data-mk-open],[data-mk-person],[data-mk-next],[data-mk-me],[data-mk-log]');
  if (!b) return;
  const d = b.dataset;
  if ('mkSpan' in d) {
    mk.span = d.mkSpan;
    mk.shown = 60;
    return mailTracker();
  }
  if ('mkMe' in d) {
    if (!confirm(`Set this back to “Not opened”? Do this only if you opened the copy yourself. If ${d.mkName} opened it, press Cancel.`)) return;
    b.disabled = true;
    try {
      await api('/api/mail-tracker/not-them', { body: { id: d.mkMe } });
      await mkLoad();
      toast('Set back to Not opened.', 'ok');
    } catch (err) {
      toast(err.message, 'err');
    }
    return mkPaint();
  }
  if ('mkWho' in d) { mk.who = d.mkWho; return mkDraw(); }
  if ('mkBy' in d) { mk.by = d.mkBy; return mkDraw(); }
  if ('mkPerson' in d) { mk.person = d.mkPerson; mk.by = 'mail'; return mkDraw(); }
  if ('mkState' in d) mk.state = mk.state === d.mkState ? '' : d.mkState;
  if ('mkOpen' in d) mk.open.has(d.mkOpen) ? mk.open.delete(d.mkOpen) : mk.open.add(d.mkOpen);
  if ('mkLog' in d) mk.log.has(d.mkLog) ? mk.log.delete(d.mkLog) : mk.log.add(d.mkLog);
  if ('mkNext' in d) mk.shown += 60;
  mkPaint();
});
