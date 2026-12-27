/* Mail tracker (the owner's own page). Overview: what needs him now. Waiting for your reply: mails from the team and
   tutors he has not answered, marked by importance. Sent: the hub's mails (opened, replied) and his own from Gmail (replied). A click opens a side panel, so the list never moves.
   Uses the helpers of app.js ($, api, esc, title, view, loader, fmtTime). Nothing here is kept in the browser. */
const mk = { span: 'week', who: '', person: '', kind: '', state: '', q: '', by: 'mail', data: null, shown: 60, tab: 'home', src: '', gmail: null, gmailErr: '', inbox: null, inErr: '', inWho: '', inFor: 'needs', inQ: '', marking: false, markErr: '', panel: null, texts: new Map() };
const MK_WHY = { auto: 'automatic, not counted', soon: 'seconds after sending, not counted', you: 'you looked at it yourself, not counted' };
const MK_SPANS = [['today', 'Today', 0, 0], ['yesterday', 'Yesterday', 1, 1], ['week', 'Last 7 days', 6, 0], ['month', 'Last 30 days', 29, 0]];
const MK_STATES = { opened: ['Opened', 'clear'], waiting: ['Not opened', 'watch'], failed: ['Not delivered', 'critical'], none: ['Not tracked', 'mk-none'], replied: ['Replied', 'clear'], quiet: ['No reply yet', 'watch'] };
// how much a waiting mail matters, most first
const MK_MARKS = { urgent: ['Urgent', 'critical'], approval: ['Approval pending', 'watch'], important: ['Important', 'mk-imp'], reply: ['Reply needed', 'ok'], info: ['For information', 'mk-none'] };
const MK_RANK = Object.keys(MK_MARKS);
const MK_WHO = { tm: 'TM', tutor: 'Tutor', test: 'Test', team: 'Team' };

// px: a Gmail mail that carries the marker of the Chrome extension
const mkState = (r) => (r.gmail ? (r.reply ? 'replied' : r.first ? 'opened' : r.px ? 'waiting' : 'quiet') : r.untracked ? 'none' : r.reply ? 'opened' : !r.ok || (r.bounce && !r.first) ? 'failed' : r.first ? 'opened' : 'waiting');
const mkPill = (r) => { const [t, c] = r.reply ? ['Replied', 'clear'] : r.maybe ? ['Maybe opened', 'ok'] : MK_STATES[mkState(r)]; return `<span class="pill ${c}">${t}</span>`; };
// the whole time, to the second
const mkTime = (iso) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', second: '2-digit' });
const mkAgo = (min) => {
  let sec = Math.max(0, Math.round(min * 60));
  const out = [];
  for (const [n, t] of [[86400, 'day'], [3600, 'h'], [60, 'min'], [1, 'sec']]) {
    const x = Math.floor(sec / n);
    sec -= x * n;
    if (x) out.push(`${x} ${t}${t === 'day' && x > 1 ? 's' : ''}`);
  }
  return out.join(' ') || '0 sec';
};
const mkGap = (from, to) => mkAgo((Date.parse(to) - Date.parse(from)) / 60000);
const mkTook = (r) => (Date.parse(r.first) - Date.parse(r.at)) / 60000;
const mkMid = (list) => { const s = [...list].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const mkCount = (rows) => {
  const n = { opened: 0, waiting: 0, failed: 0, none: 0, clicked: 0, replied: 0, quiet: 0, hubReplied: 0 };
  for (const r of rows) { const s = mkState(r); n[s]++; if (r.gmail && !r.reply && s !== 'quiet') n.quiet++; if (r.click) n.clicked++; if (r.reply && !r.gmail) n.hubReplied++; }
  n.known = n.opened + n.waiting;
  return n;
};
const mkHas = (r, state) => !state || mkState(r) === state || (state === 'quiet' && r.gmail && !r.reply);
const mkPct = (n) => (n.known ? Math.round((n.opened / n.known) * 100) : null);

async function mailTracker() {
  title('Mail tracker', 'What needs your reply, and what became of the mails you sent. Only you can see this page');
  mkShow();
  // each part comes when it is ready; one that fails does not hold up the others. Gmail is read one step after another
  const part = (work, fail) => work.then(() => fail(''), (e) => fail(e.message)).then(mkShow);
  await Promise.all([
    part(mkLoad(), (e) => { mk.sentErr = e; }),
    mkGmailRead(),
  ]);
}
// Gmail lets one person read only so much a minute, and the hub's own mails need part of it. So a list comes in steps:
// the newest first, the rest as the minute allows. What was read is remembered, so the next visit is quick.
const MK_MINUTE = 3400;
let mkSpent = [];
try { mkSpent = JSON.parse(sessionStorage.mkSpent || '[]'); } catch {}
async function mkStep(ask, next, cost) {
  for (;;) {
    mkSpent = mkSpent.filter(([t]) => Date.now() - t < 60000);
    if (!mkSpent.length || mkSpent.reduce((a, [, c]) => a + c, 0) + cost <= MK_MINUTE) break;
    mk.pace = true;
    mkShow();
    await pause(Math.max(1000, 60500 - (Date.now() - mkSpent[0][0])));
    if (!mkOn()) throw Object.assign(new Error('left'), { left: true });
  }
  mk.pace = false;
  const j = await ask();
  mkSpent.push([Date.now(), j.busy ? MK_MINUTE : j.cost || cost]);
  try { sessionStorage.mkSpent = JSON.stringify(mkSpent); } catch {}
  next(j);
  return j;
}
async function mkGmailRead() {
  if (mk.reading) return;
  mk.reading = true;
  const list = async (load, fail) => {
    try {
      for (let i = 0, before = Infinity; i < 8; i++) {
        const j = await load(i ? 40 * Math.min(40, before) + 20 : 200);
        fail('');
        mkShow();
        if (!j.left || (j.left >= before && !j.busy)) break;
        before = j.left;
      }
    } catch (e) {
      if (e.left) throw e;
      fail(e.message);
      mkShow();
    }
  };
  try {
    await list((cost) => mkStep(() => api('/api/mail-inbox'), mkTake, cost), (e) => { mk.inErr = e; });
    if (mk.inbox) await mkMarks();
    await list(mkLoadGmail, (e) => { mk.gmailErr = e; });
    // he chose 30 days while the first two weeks were being read
    if (mk.span === 'month' && mk.gmail && mk.gmail.days < 30) await list(mkLoadGmail, (e) => { mk.gmailErr = e; });
  } catch (e) {
    if (!e.left) toast(e.message, 'err'); // he went to another page: the rest is read on the next visit
  }
  mk.reading = false;
  mk.pace = false;
}
const mkOn = () => location.hash.startsWith('#/mailtracker');
// redraws the open tab, and keeps the search box as it is while he types in it
function mkShow() {
  if (!mkOn()) return;
  const box = document.activeElement;
  const typing = box && ['mkQ', 'mkInQ'].includes(box.id) ? [box.id, box.selectionStart] : null;
  if (mk.tab === 'write') return mkWrite();
  if (mk.tab === 'home') mkHome();
  else if (mk.tab === 'inbox') mkInDraw();
  else if (mk.data) mkDraw();
  else view.innerHTML = mkTabs() + (mk.sentErr ? `<div class="card"><h3>The mails could not be loaded</h3><p class="note">${esc(mk.sentErr)}</p></div>` : loader({ text: 'Loading mails' }));
  if (typing && $('#' + typing[0])) { $('#' + typing[0]).focus(); $('#' + typing[0]).setSelectionRange(typing[1], typing[1]); }
}
const mkDay = (n) => new Date(Date.now() + 5.5 * 3600000 - n * 86400000).toISOString().slice(0, 10);
async function mkLoad() {
  mkFaces();
  const [, , back, till] = MK_SPANS.find((s) => s[0] === mk.span);
  const span = mk.span;
  const j = await api('/api/mail-tracker?' + new URLSearchParams({ from: mkDay(back), to: mkDay(till) }));
  if (span === mk.span) mk.data = j;
}
async function mkLoadGmail(cost = 200) {
  const days = mk.span === 'month' ? 30 : 14;
  return mkStep(() => api('/api/mail-written?days=' + days), (j) => { mk.gmail = j; }, cost);
}
// the hub's mails and his own from Gmail, for the chosen days
function mkRows() {
  const [, , back, till] = MK_SPANS.find((s) => s[0] === mk.span);
  const day = (iso) => new Date(Date.parse(iso) + 5.5 * 3600000).toISOString().slice(0, 10);
  const own = ((mk.gmail || {}).rows || []).filter((r) => day(r.at) >= mkDay(back) && day(r.at) <= mkDay(till));
  return [...(mk.src === 'gmail' ? [] : mk.data ? mk.data.rows : []), ...(mk.src === 'hub' ? [] : own)].sort((a, b) => b.at.localeCompare(a.at) || a.name.localeCompare(b.name));
}
// his turn, or somebody else's; mails that ask nothing belong to neither
const mkMyTurn = (r) => r.mine && r.mark !== 'info';
const mkTheirs = (r) => !r.mine && r.mark !== 'info';
const mkOwner = (r) => (r.mark === 'info' ? '' : [...(r.mine ? ['You'] : []), ...(r.owners || [])].join(', '));
const mkInNeeds = () => ((mk.inbox || {}).rows || []).filter(mkMyTurn);
const mkTabs = () => `<div class="mk-tabs" role="group" aria-label="Mails">${[['home', 'Overview'], ['inbox', `Waiting for your reply${mk.inbox ? ` (${mkInNeeds().length})` : ''}`], ['sent', 'Sent by you'], ['write', 'Write a mail']].map(([k, t]) => `<button type="button" data-mk-tab="${k}" aria-pressed="${mk.tab === k}">${t}</button>`).join('')}</div>`;

/* ---- importance of the waiting mails ---- */
// what he closed or opened again on this page counts at once, also against a list that was already on its way
const mkShut = new Map();
function mkTake(j) {
  const all = [...j.rows, ...(j.closed || [])];
  const was = new Set((j.closed || []).map((r) => r.id));
  const shut = (r) => (mkShut.has(r.id) ? mkShut.get(r.id) : was.has(r.id));
  mk.inbox = { ...j, rows: all.filter((r) => !shut(r)), closed: all.filter(shut) };
  mkSort();
}
async function mkSetClosed(b, closed) {
  const r = [...mk.inbox.rows, ...mk.inbox.closed].find((x) => x.id === mk.panel.inbox);
  if (!r) return;
  b.disabled = true;
  try {
    await api('/api/mail-inbox/close', { body: { thread: r.thread, id: r.id, closed } });
  } catch (e) {
    b.disabled = false;
    return toast(e.message, 'err');
  }
  mkShut.set(r.id, closed);
  mkTake(mk.inbox);
  mkClose();
  mkShow();
  toast(closed ? 'Closed. It comes back if a new mail arrives in it.' : 'Open again.');
}
function mkSort() {
  const rank = (r) => { const i = MK_RANK.indexOf(r.mark); return i < 0 ? 3 : i; };
  mk.inbox.rows.sort((a, b) => mkMyTurn(b) - mkMyTurn(a) || rank(a) - rank(b) || b.direct - a.direct || b.at.localeCompare(a.at));
}
async function mkMarks() {
  if (mk.marking) return;
  mk.marking = true;
  mk.markErr = '';
  try {
    for (let round = 0; round < 12; round++) {
      const ids = mk.inbox.rows.filter((r) => !r.mark).map((r) => r.id).slice(0, 20);
      if (!ids.length) break;
      mkShow();
      const j = await mkStep(() => api('/api/mail-inbox/marks', { body: { ids } }), (x) => {
        for (const r of mk.inbox.rows) if (x.marks[r.id]) Object.assign(r, x.marks[r.id]);
        mkSort();
      }, ids.length * 60);
      if (j.error || !Object.keys(j.marks).length) { mk.markErr = j.error || 'Some mails could not be sorted.'; break; }
    }
  } catch (e) {
    if (e.left) { mk.marking = false; throw e; }
    mk.markErr = e.message;
  }
  mk.marking = false;
  mkShow();
}
const mkMark = (r) => (r.mark ? `<span class="pill ${MK_MARKS[r.mark][1]}">${MK_MARKS[r.mark][0]}</span>` : `<span class="pill mk-none">${mk.marking ? 'Sorting' : 'Not sorted'}</span>`);
const mkMarkNote = () => {
  const more = ((mk.inbox || {}).left || 0) + ((mk.gmail || {}).left || 0);
  return mkMarkNote1() + (mk.reading && more ? `<p class="note mk-since" role="status">${more} more conversations are being read. Gmail allows only some every minute, so the first time takes a few minutes. You can use the page meanwhile.</p>` : '');
};
const mkMarkNote1 = () => {
  const left = mk.inbox ? mk.inbox.rows.filter((r) => !r.mark).length : 0;
  return mk.marking && left ? `<p class="note mk-since" role="status">Gemini is reading ${left} mails to mark what is urgent.</p>` : mk.markErr && left ? `<p class="note mk-since">${left} mails are not sorted yet: ${esc(mk.markErr)} <button type="button" class="mk-me mk-inline" data-mk-sort>Try again</button></p>` : '';
};
const mkInRow = (r) => `<li><button type="button" data-mk-in="${esc(r.id)}"${r.unread ? ' class="new"' : ''}><span class="who">${mkFace(r.from, r.name)}<span>${esc(r.name)}<small>${MK_WHO[r.who] || 'Team'}${r.direct ? '' : ', you in CC'}</small></span></span><span class="what"><b>${esc(r.subject)}</b><small>${esc(r.line || '')}</small>${mkOwner(r) ? `<small class="mk-turn${r.mine ? ' me' : ''}">${r.mine ? 'Your turn' : 'Waiting for'}${r.mine && !(r.owners || []).length ? '' : ` ${r.mine ? 'with ' : ''}${esc(r.owners.join(', '))}`}</small>` : ''}</span><span class="when">${mkMark(r)}<small>${esc(mkTime(r.at))}</small></span></button></li>`;

/* ---- overview ---- */
function mkHome() {
  const inb = mk.inbox && mk.inbox.rows;
  const own = mk.gmail && mk.gmail.rows;
  const count = (f) => (inb ? inb.filter(f).length : mk.inErr ? '?' : '…');
  const fig = (go, label, val, sub) => `<button type="button" class="card mk-fig" data-mk-go="${go}"><span>${label}</span><b>${val}</b><small>${sub}</small></button>`;
  const bad = (e) => `<p class="mk-empty">Could not be read: ${esc(e)}</p>`;
  const wait = '<p class="mk-empty" role="status">Reading your Gmail</p>';
  const n = mk.data ? mkCount(mk.data.rows) : null;
  // his own mails that nobody has answered, oldest first
  const byMail = new Map();
  for (const r of own || []) byMail.set(r.m, [...(byMail.get(r.m) || []), r]);
  const silent = [...byMail.values()].filter((l) => l.every((r) => !r.reply && !r.report)).reverse();
  const first = (inb || []).filter(mkMyTurn);
  const theirs = (inb || []).filter(mkTheirs);
  const people = new Map();
  for (const r of (mk.data || {}).rows || []) if (r.who === 'tm') people.set(r.to, [...(people.get(r.to) || []), r]);
  const tms = [...people.values()].map((l) => ({ l, n: mkCount(l) })).filter((x) => x.n.known).sort((a, b) => mkPct(a.n) - mkPct(b.n) || b.n.waiting - a.n.waiting);
  view.innerHTML = `${mkTabs()}
    <div class="mk-figs">
      ${fig('urgent', 'Urgent', count((r) => r.mine && r.mark === 'urgent'), 'needs you today or tomorrow')}
      ${fig('approval', 'Approval pending', count((r) => r.mine && r.mark === 'approval'), 'waiting for your yes or no')}
      ${fig('important', 'Important', count((r) => r.mine && r.mark === 'important'), 'complaints, exits, salary matters')}
      ${fig('tutor', 'From tutors', count((r) => r.who === 'tutor' && mkMyTurn(r)), 'not answered yet')}
      ${fig('quiet', 'No reply to you', own ? silent.length : mk.gmailErr ? '?' : '…', 'your Gmail mails, reports left out')}
      ${fig('opened', 'Hub mails opened', n ? (mkPct(n) === null ? '0%' : mkPct(n) + '%') : mk.sentErr ? '?' : '…', n ? `${n.opened} of ${n.known} tracked` : '')}
    </div>
    ${mkMarkNote()}
    <section class="card mk-card mk-part"><header><h3>Needs you first</h3><button type="button" class="mk-me" data-mk-go="needs">See all${inb ? ` (${mkInNeeds().length})` : ''}</button></header>
      ${!inb ? (mk.inErr ? bad(mk.inErr) : wait) : first.length ? `<ul class="mk-in">${first.slice(0, 8).map(mkInRow).join('')}</ul>` : '<p class="mk-empty">Nothing needs your reply.</p>'}${theirs.length ? `<p class="mk-other"><button type="button" class="mk-me" data-mk-go="others">${theirs.length} more ${theirs.length === 1 ? 'mail waits' : 'mails wait'} for someone else, you are only copied or not the one asked</button></p>` : ''}</section>
    <div class="mk-two">
      <section class="card mk-card mk-part"><header><h3>Nobody replied to you yet</h3><button type="button" class="mk-me" data-mk-go="quiet">See all</button></header>
        ${!own ? (mk.gmailErr ? bad(mk.gmailErr) : wait) : silent.length ? `<ul class="mk-mails">${silent.slice(0, 6).map((l) => `<li><button type="button" data-mk-mail="${esc(l[0].m)}"><span><b>${esc(l[0].subject)}</b><small>${l.length > 1 ? `${l.length} people` : esc(l[0].name)}, sent ${mkGap(l[0].at, new Date()).split(' ').slice(0, 2).join(' ')} ago</small></span></button></li>`).join('')}</ul>` : '<p class="mk-empty">Every mail you wrote has a reply.</p>'}</section>
      <section class="card mk-card mk-part"><header><h3>TMs and the hub’s mails</h3><button type="button" class="mk-me" data-mk-go="people">See all</button></header>
        ${!mk.data ? (mk.sentErr ? bad(mk.sentErr) : '<p class="mk-empty" role="status">Loading</p>') : tms.length ? `<ul class="mk-mails">${tms.slice(0, 6).map(({ l, n: c }) => `<li><button type="button" data-mk-person="${esc(l[0].to)}"><span><b>${esc(l[0].name)}</b><small>opened ${c.opened} of ${c.known}${c.hubReplied ? `, replied to ${c.hubReplied}` : ''}</small></span><span class="mk-rate"><i style="width:${mkPct(c)}%"></i></span></button></li>`).join('')}</ul>` : '<p class="mk-empty">No tracked mails to TMs in this period.</p>'}</section>
    </div>`;
}
function mkGo(to) {
  if (['urgent', 'approval', 'important', 'needs', 'others', 'tutor'].includes(to)) Object.assign(mk, { tab: 'inbox', inQ: '', inFor: to === 'tutor' ? 'needs' : to, inWho: to === 'tutor' ? 'tutor' : '' });
  else Object.assign(mk, { tab: 'sent', q: '', who: '', person: '', kind: '', by: to === 'people' ? 'person' : 'mail', src: to === 'quiet' ? 'gmail' : 'hub', state: to === 'people' ? '' : to });
  mkShow();
  scrollTo(0, 0);
}

// every filter except the status, so the figures on top stay the whole picture
function mkBase() {
  const q = mk.q.trim().toLowerCase();
  return mkRows().filter((r) => (!mk.who || (mk.who === 'tutor' ? r.who === 'tutor' : r.who !== 'tutor')) && (!mk.person || r.to === mk.person) && (!mk.kind || r.kind === mk.kind) && (!q || `${r.subject} ${r.name} ${r.to}`.toLowerCase().includes(q)));
}

function mkDraw() {
  const rows = mkRows();
  const people = [...new Map(rows.filter((r) => !mk.who || (r.who === 'tutor') === (mk.who === 'tutor')).map((r) => [r.to, r])).values()].sort((a, b) => a.who.localeCompare(b.who) || a.name.localeCompare(b.name));
  if (mk.person && !people.some((r) => r.to === mk.person)) mk.person = '';
  const kinds = [...new Set(rows.map((r) => r.kind))].sort();
  if (mk.kind && !kinds.includes(mk.kind)) mk.kind = '';
  const opt = (v, t, on) => `<option value="${esc(v)}" ${v === on ? 'selected' : ''}>${esc(t)}</option>`;
  const since = mk.data.since;
  view.innerHTML = `
    ${mkTabs()}
    <div class="mk-bar">
      <div class="mk-seg" role="group" aria-label="Period">${MK_SPANS.map(([k, t]) => `<button type="button" data-mk-span="${k}" aria-pressed="${mk.span === k}">${t}</button>`).join('')}</div>
      <div class="mk-seg" role="group" aria-label="Sent to">${[['', 'Everyone'], ['tm', 'Team'], ['tutor', 'Tutors']].map(([k, t]) => `<button type="button" data-mk-who="${k}" aria-pressed="${mk.who === k}">${t}</button>`).join('')}</div>
      <div class="mk-seg" role="group" aria-label="Sent from">${[['', 'All mails'], ['hub', 'From the hub'], ['gmail', 'From your Gmail']].map(([k, t]) => `<button type="button" data-mk-src="${k}" aria-pressed="${mk.src === k}">${t}</button>`).join('')}</div>
    </div>
    ${mk.src !== 'hub' && (mk.gmailErr || !mk.gmail) ? `<p class="note" role="status">${mk.gmailErr ? 'Your Gmail mails could not be read: ' + esc(mk.gmailErr) : 'Your Gmail mails are still loading'}</p>` : mk.src !== 'hub' ? mkMarkNote() : ''}
    ${mk.data.canConnect && !mk.data.sentSafe ? `<div class="card mk-ask"><div><b>Your Sent folder still counts</b><p>If you open someone’s copy from Sent, it shows as “Opened”. Allow one more Gmail permission and the hub will keep a copy without the marker in Sent and move the marked one to Trash.</p></div><a class="btn btn-primary" href="/auth/mail-tracker">Allow in Google</a></div>` : ''}
    ${mk.data.replyError ? '<p class="note">Gmail did not answer just now, so the newest replies may be missing. Press Refresh in a minute.</p>' : ''}
    <div class="mk-figs" id="mkFigs"></div>
    <p class="note mk-since">${mk.src === 'gmail' ? 'Replies are seen for all of these. Opens are seen for mails sent from Gmail in Chrome on your laptop with the TM Hub extension, not for mails from the Gmail app on the phone.' : since ? `Tracking started on ${esc(fmtTime(since))}. Mails sent before that are listed as “Not tracked”.` : 'Tracking starts with the next mail the hub sends. The mails below went out before that, so nobody can tell whether they were opened.'}</p>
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
      <li><b>Replied</b> is the surest sign. The hub looks for replies when you open this page, only in the conversations of its own mails of the last 14 days, and keeps only the time. The text of a reply is read from Gmail when you click the mail, and is not saved. Out-of-office answers do not count.</li>
      <li><b>Link clicked</b> is nearly as sure: a hub link in the mail was used.</li>
      <li>Your own copy never counts. ${mk.data.sentSafe ? 'Your Sent folder does not count either; only the marked copy in Trash does.' : 'Opening someone’s copy from your Sent folder does count: click the mail and press “Opened it yourself? Undo”.'}</li>
      <li><b>History</b> lists every look. Mail-security checks and Apple Mail’s automatic loading are shown there but never counted, for links as well.</li>
      <li>When someone replies, their reply can contain the marked mail. Opening that reply may add a look to a mail they had already opened.</li>
      <li>Mails you write in Gmail show <b>Replied</b> or <b>No reply yet</b> for people at @uprio.com and @upriotutor.com. Sent from Chrome on your laptop with the TM Hub extension, they also show <b>Opened</b>. The Gmail app on the phone cannot do that, so use “Write a mail” there. A mail that also goes to anyone outside, a parent for example, is never marked.</li></ul></details>`;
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
    (n.replied + n.quiet ? fig('replied', 'Replied', n.replied, 'to mails from your Gmail') + fig('quiet', 'No reply yet', n.quiet, 'to mails from your Gmail') : '') +
    (mk.src === 'gmail' && !n.known ? '' : fig('opened', 'Opened', n.opened, pct === null ? 'nothing tracked yet' : `${pct}% of tracked${base.some((r) => r.maybe) ? `, ${base.filter((r) => r.maybe).length} not sure` : ''}${n.hubReplied ? `, ${n.hubReplied} replied` : ''}${n.clicked ? `, ${n.clicked} clicked a link` : ''}`) +
    fig('waiting', 'Not opened', n.waiting, mid === null ? 'waiting for a first look' : `usual time to open: ${mkAgo(mid)}`)) +
    (n.failed ? fig('failed', 'Not delivered', n.failed, 'refused, or came back') : '') +
    (n.none ? fig('none', 'Not tracked', n.none, 'sent before tracking') : '');
  if (mk.state && !n[mk.state]) mk.state = '';
  $$('[data-mk-state]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mkState === mk.state));
  const rows = base.filter((r) => mkHas(r, mk.state));
  $('#mkList').innerHTML = !rows.length ? `<p class="mk-empty">${mkRows().length ? 'No mail matches these filters.' : 'No mails in this period.'}</p>` : mk.by === 'person' ? mkPeople(rows) : mkMails(rows, base);
}

function mkMails(rows, base) {
  const all = new Map();
  for (const r of base) all.set(r.m, [...(all.get(r.m) || []), r]);
  const mails = [...new Set(rows.map((r) => r.m))];
  const body = mails.slice(0, mk.shown).map((m) => {
    const list = all.get(m);
    const r = list[0];
    const n = mkCount(list);
    const names = list.length === 1 ? `${esc(r.name)}<small>${MK_WHO[r.who]}</small>` : `${list.length} people<small>${esc(list.slice(0, 5).map((x) => x.name.split(' ')[0]).join(', '))}${list.length > 5 ? ` and ${list.length - 5} more` : ''}</small>`;
    const pill = r.gmail && list.length > 1 ? `<span class="pill ${n.replied === list.length ? 'clear' : n.replied ? 'ok' : 'watch'}">${n.replied} of ${list.length} replied</span>` : list.length === 1 || !n.known ? mkPill(r) : `<span class="pill ${n.opened === n.known ? 'clear' : n.opened ? 'ok' : 'watch'}">${n.opened} of ${n.known} opened</span>`;
    const when = list.length === 1 ? mkWhen(r) : `${n.hubReplied ? `<small class="mk-back">${n.hubReplied} replied</small>` : ''}${r.shared ? `<small>${mkShared(r.shared)}</small>` : ''}${n.waiting && n.opened ? `<small>Waiting: ${esc(list.filter((x) => mkState(x) === 'waiting').map((x) => x.name.split(' ')[0]).join(', '))}</small>` : ''}`;
    return `<tr class="mk-row" data-mk-mail="${esc(m)}"><td class="mk-time">${esc(mkTime(r.at))}</td><td><button type="button" class="mk-name">${esc(r.subject)}</button><small>${esc(r.kind)}</small></td><td>${names}</td><td>${pill}</td><td>${when}</td></tr>`;
  }).join('');
  return `<div class="table-wrap"><table class="tbl mk-tbl"><thead><tr><th>Sent</th><th>Mail</th><th>To</th><th>Status</th><th>First opened or replied</th></tr></thead><tbody>${body}</tbody></table></div>${mails.length > mk.shown ? `<div class="mk-next"><button type="button" class="btn btn-ghost" data-mk-next>Show more (${mails.length - mk.shown} left)</button></div>` : ''}`;
}
// one Gmail mail to several people carries one marker: it says when, not who
const mkShared = (s) => (s.first ? `Opened by at least one of them, first ${esc(mkTime(s.first))}${s.n > 1 ? `, seen ${s.n} times in all` : ''}` : 'Not opened by anyone yet');
function mkWhen(r) {
  const look = r.first ? `${esc(mkTime(r.first))}<small>opened after ${mkAgo(mkTook(r))}${r.n > 1 ? `, seen ${r.n} times` : ''}</small>` : '';
  if (r.gmail) return r.reply ? `<small class="mk-back">Replied ${esc(mkTime(r.reply))}</small><small>after ${mkGap(r.at, r.reply)}</small>${look}` : look || `<small>Sent ${mkGap(r.at, new Date())} ago</small>`;
  if (r.untracked) return '';
  if (!r.ok) return `<small class="mk-bad">${esc(r.error || '')}</small>`;
  const back = r.reply ? `<small class="mk-back">Replied ${esc(mkTime(r.reply))}</small>` : '';
  if (r.bounce && !r.first && !r.reply) return `<small class="mk-bad">Came back undelivered, ${esc(mkTime(r.bounce))}</small>`;
  if (!r.first) return back || `<small>Sent ${mkGap(r.at, new Date())} ago</small>`;
  return `${esc(mkTime(r.first))}<small>after ${mkAgo(mkTook(r))}${r.n > 1 ? `, seen ${r.n} times` : ''}</small>${back}`;
}

/* ---- side panel: one mail, one person, or one mail waiting for a reply ---- */
function mkClose() {
  if (!mk.panel) return;
  const back = mk.panel.back;
  mk.panel = null;
  $$('.mk-panel, .mk-panel-bg').forEach((el) => el.remove());
  if (back && back.isConnected) back.focus({ preventScroll: true });
}
function mkOpen(p) {
  if (!mk.panel) {
    const bg = document.createElement('div');
    bg.className = 'drawer-bg mk-panel-bg';
    bg.onclick = mkClose;
    const el = document.createElement('aside');
    el.className = 'drawer mk-panel';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'Mail');
    document.body.append(bg, el);
    p.back = document.activeElement;
  } else p.back = mk.panel.back;
  mk.panel = p;
  mkPanel();
  $('.mk-panel').scrollTop = 0;
  const x = $('.mk-panel .drawer-x');
  if (x) x.focus({ preventScroll: true });
}
function mkPanel() {
  const p = mk.panel;
  const el = $('.mk-panel');
  if (!p || !el) return;
  const at = el.scrollTop;
  mkLook.list = [];
  const [head, body] = p.inbox ? mkInMail(p) : p.person ? mkOnePerson(p) : mkOneMail(p);
  el.innerHTML = `<div class="drawer-head"><button type="button" class="drawer-x" data-mk-close aria-label="Close">✕</button>${p.from ? '<button type="button" class="mk-backto" data-mk-back>Back</button>' : ''}${head}</div><div class="drawer-body">${body}</div>`;
  mkFrames(el);
  el.scrollTop = at;
}
/* a mail drawn like a mail: who, to whom, when, then its own layout in a closed frame where nothing can run */
const mkLook = { list: [], tall: new Map() };
const mkWhoIs = (l, me) => l.map((p) => (p.addr === me ? 'you' : esc(p.name))).join(', ');
// everybody in a conversation has a colour of their own: his is always the same, the others in the order they appear
const MK_MINE = ['#2b2f8a', '#e8eafb'];
const MK_COLOURS = [['#c2410c', '#ffeee3'], ['#0f766e', '#dff5f1'], ['#a21caf', '#fae7fb'], ['#1d6fb8', '#e2f0fc'], ['#a16207', '#fcf2d3'], ['#be123c', '#fde7ec'], ['#4d7c0f', '#edf6d8'], ['#6d28d9', '#efe8fe']];
const MK_ROLE = { you: 'You', tm: 'TM', tutor: 'Tutor', team: 'Team', test: 'Test' };
const mkInitials = (n) => esc((n.match(/[\p{L}\p{N}]+/gu) || ['?']).slice(0, 2).map((w) => w[0].toUpperCase()).join(''));
// the person's photo over their initials, which stay when there is none or it does not load
const mkFace = (a, name, cls = 'mk-dp') => { const url = (mk.faces || {})[String(a || '').toLowerCase()]; return `<span class="${cls}" aria-hidden="true">${mkInitials(name)}${url ? `<img src="${esc(url)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}</span>`; };
function mkFaces() {
  if (mk.faces) return;
  mk.faces = {};
  api('/api/mail-faces').then((j) => {
    mk.faces = j.faces;
    if (!mkOn()) return;
    if (mk.tab !== 'write') mkShow();
    if (mk.panel) mkPanel();
  }).catch(() => { mk.faces = null; });
}
function mkTalk(thread, copy) {
  if (!thread) return '<p class="note">This mail was sent before the hub kept its conversation, so its text cannot be shown here.</p>';
  const key = 't:' + thread;
  mkText(key, '/api/mail-talk?' + new URLSearchParams(copy ? { copy } : { thread }));
  const t = mk.texts.get(key);
  if (t.wait) return '<p class="note" role="status">Reading the conversation</p>';
  if (t.error) return `<p class="note">The conversation could not be read: ${esc(t.error)}</p><button type="button" class="mk-me" data-mk-again="${esc(key)}">Try again</button>`;
  const people = new Map();
  for (const m of t.mails) if (!people.has(m.from)) people.set(m.from, { name: m.from === t.me ? 'You' : m.name, n: 0, c: m.from === t.me ? MK_MINE : MK_COLOURS[[...people.keys()].filter((a) => a !== t.me).length % MK_COLOURS.length] });
  for (const m of t.mails) people.get(m.from).n++;
  const n = t.mails.length;
  const style = (c) => `style="--c:${c[0]};--t:${c[1]}"`;
  return `<section class="mk-talk"><header><h4>Conversation <span>${n + t.earlier} ${n + t.earlier === 1 ? 'mail' : 'mails'}</span></h4>${mkGmail(t.me, thread)}</header>
    <div class="mk-people">${[...people.values()].map((p) => `<span ${style(p.c)}><i></i>${esc(p.name)}${p.n > 1 ? ` <small>${p.n}</small>` : ''}</span>`).join('')}</div>
    ${t.earlier ? `<p class="note">${t.earlier} older mails are only in Gmail.</p>` : ''}
    <ol>${t.mails.map((m, i) => mkLetter(m, t.me, { c: people.get(m.from).c, before: t.mails[i - 1], open: n <= 4 || i === 0 || i >= n - 2, newest: n > 1 && i === n - 1 })).join('')}</ol></section>`;
}
function mkLetter(m, me, { c, before, open, newest }) {
  const to = m.toList || [], cc = m.ccList || [], own = m.from === me;
  const frame = (html, key) => { mkLook.list.push({ html, key: m.id + key }); return `<iframe class="mk-frame" data-mk-frame="${mkLook.list.length - 1}" title="Mail text" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer"></iframe>`; };
  const row = (label, l) => (l.length ? `<dt>${label}</dt><dd>${l.map((p) => `<span>${esc(p.name)} <i>${esc(p.addr)}</i></span>`).join('')}</dd>` : '');
  const role = own ? '' : MK_ROLE[m.who] || '';
  return `<li class="mk-letter${own ? ' own' : ''}" style="--c:${c[0]};--t:${c[1]}">${mkFace(m.from, m.name, 'mk-face')}
    <details class="mk-card"${open ? ' open' : ''}><summary>
      <span class="mk-from"><b>${own ? 'You' : esc(m.name)}</b>${role ? `<em>${role}</em>` : ''}${newest ? '<em class="new">Newest</em>' : ''}<small>${esc(m.text.replace(/\s+/g, ' ').slice(0, 140))}</small></span>
      <span class="mk-at"><time datetime="${esc(m.at)}">${esc(mkTime(m.at))}</time>${before ? `<small>${mkGap(before.at, m.at).split(' ').slice(0, 4).join(' ')} later</small>` : ''}</span></summary>
      <details class="mk-to"><summary>To ${mkWhoIs(to.slice(0, 3), me) || 'people in BCC'}${to.length > 3 ? ` and ${to.length - 3} more` : ''}${cc.length ? `<span>CC ${mkWhoIs(cc.slice(0, 3), me)}${cc.length > 3 ? ` and ${cc.length - 3} more` : ''}</span>` : ''}</summary>
        <dl>${row('From', [{ name: m.name, addr: m.from }])}${row('To', to)}${row('CC', cc)}<dt>Subject</dt><dd>${esc(m.subject)}</dd></dl></details>
      <div class="mk-paper">${m.html ? frame(m.html, '') : `<div class="mk-text">${esc(m.text)}</div>`}
        ${m.quoted ? `<details class="mk-old"><summary>Show the earlier mails</summary>${frame(m.quoted, 'q')}</details>` : ''}</div>
      ${m.files.length ? `<footer><b>${m.files.length} ${m.files.length === 1 ? 'attachment' : 'attachments'}</b>${m.files.map((f) => `<span>${esc(f)}</span>`).join('')}</footer>` : ''}</details></li>`;
}
function mkFrames(el) {
  el.querySelectorAll('[data-mk-frame]').forEach((f) => {
    const { html, key } = mkLook.list[f.dataset.mkFrame];
    const fit = () => {
      const d = f.contentDocument;
      if (!d || !d.body || !f.offsetWidth) return;
      const h = Math.ceil(d.body.getBoundingClientRect().height) + (d.documentElement.scrollWidth > f.clientWidth ? 18 : 2);
      mkLook.tall.set(key, h);
      f.style.height = h + 'px';
    };
    f.style.height = (mkLook.tall.get(key) || 120) + 'px'; // a redraw does not make the panel jump
    f.onload = () => {
      fit();
      f.contentDocument.querySelectorAll('img').forEach((i) => { if (!i.complete) i.onload = i.onerror = fit; });
    };
    for (let box = f.closest('details'); box; box = box.parentElement.closest('details')) box.addEventListener('toggle', fit);
    f.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; style-src 'unsafe-inline'"><base target="_blank"><style>html{overflow-x:auto;overflow-y:hidden}body{margin:0;display:flow-root;font:14.5px/1.6 'Segoe UI',Arial,sans-serif;color:#111a2e;overflow-wrap:anywhere}img{max-width:100%;height:auto}blockquote{margin:0 0 0 8px;padding-left:12px;border-left:2px solid #d5dbe8}table{max-width:100%}</style></head><body>${html}</body></html>`;
  });
}
// sent, opened, replied: three stops with their times, and the full history on request
function mkPath(x) {
  if (x.untracked) return '<p class="note">Sent before tracking started, so nobody can tell whether it was opened.</p>';
  const stop = (cls, label, time, sub) => `<li class="${cls}"><i aria-hidden="true"></i><b>${label}</b>${time ? `<time datetime="${esc(time)}">${esc(mkTime(time))}</time>` : ''}${sub ? `<small>${sub}</small>` : ''}</li>`;
  if (!x.ok) return `<ol class="mk-path">${stop('bad', 'Could not be sent', x.at, esc(x.error || ''))}</ol>`;
  const looks = Object.entries(x.looks || {}).sort((a, b) => a[0].localeCompare(b[0]));
  const seen = x.maybe ? ['maybe', 'Maybe opened', x.first, 'loaded together with another mail'] : x.first ? ['open', 'Opened', x.first, `after ${mkAgo(mkTook(x))}${x.n > 1 ? `, seen ${x.n} times` : ''}`] : x.shared ? [x.shared.first ? 'open' : '', x.shared.first ? 'Opened by someone' : 'Not opened yet', x.shared.first, x.shared.first ? 'one mail to several people' : ''] : x.gmail && !x.px ? ['', 'Opened?', '', 'cannot be seen for this mail'] : x.reply ? ['', 'Opened', '', 'pictures were not loaded'] : ['', 'Not opened yet', '', `${mkGap(x.at, new Date())} since sending`];
  const back = x.bounce && !x.reply ? stop('bad', 'Came back undelivered', x.bounce) : x.reply ? stop('done', 'Replied', x.reply, `after ${mkGap(x.at, x.reply)}`) : stop('', 'No reply yet', '');
  const own = !x.gmail && x.first && !x.reply && !(mk.data.safeFrom && x.at > mk.data.safeFrom);
  return `<ol class="mk-path">${stop('sent', 'Sent', x.at)}${stop(...seen)}${back}</ol>
    ${looks.length > 1 || looks.some(([, l]) => l.why) ? `<details class="mk-hist"><summary>Every look (${looks.length})</summary><ul class="mk-steps">${looks.map(([t, l]) => `<li${l.why ? ' class="off"' : ''}><span>${esc(mkTime(t))}</span><b>${l.what === 'click' ? 'Link clicked' : 'Opened'}${l.from ? ` (${esc(l.from)})` : ''}${l.why ? `, ${MK_WHY[l.why] || ''}` : ''}</b></li>`).join('')}</ul></details>` : ''}
    ${own ? `<button type="button" class="mk-me" data-mk-me="${esc(x.id)}" data-mk-name="${esc(x.name)}">Opened it yourself? Undo</button>` : ''}`;
}
function mkOneMail(p) {
  const list = [...((mk.data || {}).rows || []), ...((mk.gmail || {}).rows || [])].filter((r) => r.m === p.mail).sort((a, b) => Boolean(b.reply) - Boolean(a.reply) || Boolean(b.first) - Boolean(a.first));
  if (!list.length) return ['<h3>Mail</h3>', '<p class="note">This mail is not in the chosen period any more.</p>'];
  const r = list[0];
  const head = `<h3>${esc(r.subject)}</h3><div class="sub">${esc(r.kind)}, sent ${esc(mkTime(r.at))}</div>`;
  // a mail of the hub to several people is one conversation with each of them: he picks whose
  const x = (!r.gmail && list.find((y) => y.id === p.with)) || r;
  const pick = !r.gmail && list.length > 1 ? `<div class="mk-pick" role="group" aria-label="Person">${list.map((y) => `<button type="button" data-mk-with="${esc(y.id)}" aria-pressed="${y === x}"><i class="${mkState(y)}${y.reply ? ' replied' : ''}"></i>${esc(y.name)}</button>`).join('')}</div>` : '';
  const many = r.gmail && list.length > 1;
  const status = many
    ? `<section class="dsec mk-one"><header><div><b>${list.length} people</b><small>${r.shared ? mkShared(r.shared) : 'One mail to all of them'}</small></div><span class="pill ${list.some((y) => y.reply) ? 'clear' : 'watch'}">${list.filter((y) => y.reply).length} of ${list.length} replied</span></header>
        ${list.some((y) => y.reply) ? `<ul class="mk-steps">${list.filter((y) => y.reply).map((y) => `<li><span>${esc(mkTime(y.reply))}</span><b>${esc(y.name)} replied, after ${mkGap(y.at, y.reply)}</b></li>`).join('')}</ul>` : ''}${mkQuiet(list)}</section>`
    : `<section class="dsec mk-one"><header>${mkFace(x.to, x.name)}<div><b>${esc(x.name)}</b><small>${MK_WHO[x.who]}, ${esc(x.to)}</small></div>${mkPill(x)}</header>${mkPath(x)}</section>`;
  return [head, pick + status + (x.untracked || !x.ok ? '' : mkTalk(x.thread, x.gmail ? '' : x.id))];
}
// everyone who has not answered a mail to many
function mkQuiet(list) {
  const l = list.filter((x) => !x.reply);
  return l.length ? `<p class="mk-names"><b>No reply yet (${l.length})</b> ${esc(l.map((x) => x.name).join(', '))}</p>` : '';
}
const mkGmail = (me, thread) => `<a class="btn btn-ghost mk-gmail" target="_blank" rel="noopener" href="https://mail.google.com/mail/?${new URLSearchParams({ authuser: me })}#all/${encodeURIComponent(thread)}">Open in Gmail</a>`;
// read once while the page is open; kept in this page's memory only
async function mkText(key, url, opts) {
  if (mk.texts.has(key)) return;
  mk.texts.set(key, { wait: true });
  try {
    mk.texts.set(key, await api(url, opts));
  } catch (e) {
    mk.texts.set(key, { error: e.message });
  }
  mkPanel();
}
function mkOnePerson(p) {
  const list = [...((mk.data || {}).rows || []), ...((mk.gmail || {}).rows || [])].filter((r) => r.to === p.person).sort((a, b) => b.at.localeCompare(a.at));
  if (!list.length) return ['<h3>Person</h3>', '<p class="note">No mails to this person in the chosen period.</p>'];
  const n = mkCount(list);
  return [
    `<h3>${esc(list[0].name)}</h3><div class="sub">${MK_WHO[list[0].who]}, ${esc(p.person)}</div>`,
    `<section class="dsec"><p class="mk-sum">${n.known ? `Opened ${n.opened} of ${n.known} tracked mails${n.hubReplied ? `, replied to ${n.hubReplied}` : ''}.` : ''}${n.replied + n.quiet ? ` Replied to ${n.replied} of ${n.replied + n.quiet} mails from your Gmail.` : ''}</p>
      <ul class="mk-mails">${list.map((r) => `<li><button type="button" data-mk-mail="${esc(r.m)}"><span><b>${esc(r.subject)}</b><small>${esc(mkTime(r.at))}</small></span>${mkPill(r)}</button></li>`).join('')}</ul></section>`,
  ];
}

/* ---- mails from colleagues that wait for his reply ---- */
function mkInDraw() {
  if (!mk.inbox) {
    view.innerHTML = mkTabs() + (mk.inErr ? `<div class="card"><h3>Your mails could not be read</h3><p class="note">${esc(mk.inErr)}</p></div>` : loader({ text: 'Looking in your Gmail' }));
    return;
  }
  view.innerHTML = `${mkTabs()}
    <p class="note mk-since">Mails from @uprio.com and tutors in your inbox, last ${mk.inbox.days} days, that you have not replied to. “Your turn” and “Waiting for” go by the newest mail of the conversation: whom it names or asks, otherwise who is in To. Mails from admin, calendar invitations and automatic answers are left out. A mail with both lists comes to you every day at 7 PM.${mk.inbox.more ? ' Only the newest are shown.' : ''}</p>
    ${mk.inErr ? `<p class="note mk-since">The list could not be refreshed: ${esc(mk.inErr)}</p>` : ''}${mkMarkNote()}
    <div class="card mk-card"><div class="mk-tools">
      <div class="mk-seg" role="group" aria-label="From">${[['', 'Everyone'], ['team', 'Team'], ['tutor', 'Tutors']].map(([k, t]) => `<button type="button" data-mk-from="${k}" aria-pressed="${mk.inWho === k}">${t}</button>`).join('')}</div>
      <input id="mkInQ" type="search" placeholder="Search name or subject" aria-label="Search name or subject" value="${esc(mk.inQ)}"></div>
      <div class="mk-chips" role="group" aria-label="Show" id="mkInFor"></div>
      <div id="mkInList"></div></div>
    <p class="note mk-since">The marks and the one-line summaries are made by Gemini and can be wrong, so look through “For information” as well.</p>`;
  $('#mkInQ').oninput = (e) => { mk.inQ = e.target.value; mkInPaint(); };
  mkInPaint();
}
function mkInPaint() {
  const q = mk.inQ.trim().toLowerCase();
  const pass = (r) => (!mk.inWho || (r.who === 'tutor') === (mk.inWho === 'tutor')) && (!q || `${r.name} ${r.from} ${r.subject} ${r.line || ''}`.toLowerCase().includes(q));
  const all = mk.inbox.rows.filter(pass);
  const shut = mk.inbox.closed.filter(pass).sort((a, b) => b.at.localeCompare(a.at));
  if (mk.inFor === 'closed' && !shut.length) mk.inFor = 'needs';
  const has = { '': () => true, needs: mkMyTurn, others: mkTheirs, info: (r) => r.mark === 'info' };
  const f = (k) => has[k] || ((r) => r.mine && r.mark === k);
  $('#mkInFor').innerHTML = [['needs', 'Your turn'], ...MK_RANK.filter((k) => k !== 'info').map((k) => [k, MK_MARKS[k][0]]), ['others', 'Waiting for someone else'], ['info', MK_MARKS.info[0]], ['', 'All'], ...(shut.length ? [['closed', 'Closed by you']] : [])].map(([k, t]) => `<button type="button" data-mk-for="${k}" aria-pressed="${mk.inFor === k}">${t} <i>${k === 'closed' ? shut.length : all.filter(f(k)).length}</i></button>`).join('');
  const rows = mk.inFor === 'closed' ? shut : all.filter(f(mk.inFor));
  $('#mkInList').innerHTML = !rows.length ? `<p class="mk-empty">${mk.inbox.rows.length ? 'No mail here.' : 'Nothing is waiting for your reply.'}</p>` : `<ul class="mk-in">${rows.map(mkInRow).join('')}</ul>`;
}
// what is wanted, and from whom
function mkAsks(r, ask) {
  const who = mkOwner(r);
  if (!ask || !who) return `<p class="mk-asks">${esc(ask || 'Nothing is asked.')}</p>`;
  return `<dl class="mk-act"><dt>To do</dt><dd>${esc(ask)}</dd><dt>By</dt><dd><b>${esc(who)}</b>${r.mine ? '' : `<small>${r.direct ? 'You are in To, but the mail asks someone else.' : 'You are only in CC. Nothing is asked from you.'}</small>`}</dd></dl>`;
}
function mkInMail(p) {
  const shut = mk.inbox.closed.some((x) => x.id === p.inbox);
  const r = [...mk.inbox.rows, ...mk.inbox.closed].find((x) => x.id === p.inbox) || { name: '', subject: 'Mail', at: new Date(), thread: '' };
  const url = '/api/mail-inbox/' + encodeURIComponent(p.inbox);
  mkText('s:' + p.inbox, url + '/summary', { body: {} });
  const sum = mk.texts.get('s:' + p.inbox);
  const again = (k) => `<button type="button" class="mk-me" data-mk-again="${esc(k + p.inbox)}">Try again</button>`;
  return [
    `<h3>${esc(r.subject)}</h3><div class="sub">${esc(r.name)}, ${esc(mkTime(r.at))}</div>`,
    `<section class="dsec"><header class="mk-sumhead"><h4>Summary</h4>${r.mark ? mkMark(r) : ''}</header>${sum.wait ? '<p class="note">Making the summary</p>' : sum.error ? `<p class="note">${esc(sum.error)}</p>${again('s:')}` : `<ul class="mk-points">${sum.points.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>${mkAsks(r, sum.ask)}<p class="note">Written by Gemini. Check the mail below before acting on it.</p>`}
      ${r.thread ? `<div class="mk-shut"><button type="button" class="btn btn-ghost" data-mk-shut="${shut ? '' : '1'}">${shut ? 'Open again' : 'Mark as closed'}</button><span>${shut ? 'You closed this mail. It is in no list and not in the 7 PM mail.' : 'No reply needed? It leaves every list and the 7 PM mail.'}</span></div>` : ''}</section>${mkTalk(r.thread)}`,
  ];
}

function mkPeople(rows) {
  const by = new Map();
  for (const r of rows) by.set(r.to, [...(by.get(r.to) || []), r]);
  const list = [...by.values()].map((l) => ({ l, n: mkCount(l), mid: mkMid(l.filter((r) => r.first).map(mkTook)), last: l.map((r) => r.last || '').sort().pop() }));
  // the ones who open the least come first
  list.sort((a, b) => (mkPct(a.n) ?? 101) - (mkPct(b.n) ?? 101) || b.n.waiting - a.n.waiting || a.l[0].name.localeCompare(b.l[0].name));
  return `<div class="table-wrap"><table class="tbl mk-tbl"><thead><tr><th>Person</th><th class="num">Sent</th><th>Opened</th><th class="num">Not opened</th><th>Usual time to open</th><th>Last opened</th></tr></thead><tbody>${list.map(({ l, n, mid, last }) => {
    const pct = mkPct(n);
    return `<tr class="mk-row" data-mk-person="${esc(l[0].to)}"><td><div class="mk-with">${mkFace(l[0].to, l[0].name)}<div><button type="button" class="mk-name">${esc(l[0].name)}</button><small>${MK_WHO[l[0].who]}</small></div></div></td><td class="num">${l.length}</td><td>${pct === null ? mkPill(l.find((r) => mkState(r) === 'failed') || l[0]) : `<div class="mk-rate"><i style="width:${pct}%"></i></div><small>${n.opened} of ${n.known} (${pct}%)</small>`}</td><td class="num">${n.known ? n.waiting : ''}</td><td>${mid === null ? '' : mkAgo(mid)}</td><td>${last ? esc(mkTime(last)) : ''}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}

/* ---- write a mail: everyone gets their own tracked copy, from the laptop or the phone ---- */
const mkMail = { to: '', cc: '', bcc: '', subject: '', body: '', files: [], people: null, from: '', busy: false };
function mkWrite() {
  if ($('#mkWrite')) return void ($('.mk-tabs').outerHTML = mkTabs()); // what is being typed stays as it is
  const w = mkMail;
  const box = (k, label) => `<label for="mkW_${k}">${label}</label><input type="text" inputmode="email" id="mkW_${k}" data-w="${k}" autocomplete="off" placeholder="Type a name or a mail address" value="${esc(w[k])}">`;
  view.innerHTML = `${mkTabs()}<form class="card form mk-write" id="mkWrite">
    <div class="tmx-copy">${box('to', 'To')}${box('cc', 'CC')}${box('bcc', 'BCC')}</div>
    <label>Subject<input type="text" data-w="subject" maxlength="200" value="${esc(w.subject)}"></label>
    <label>Message<textarea data-w="body" rows="12" maxlength="10000">${esc(w.body)}</textarea></label>
    <p class="note">Your name and title are added at the end. **Two stars** around words make them bold, and lines that start with - become a list.</p>
    <div class="tmx-files"><button class="btn btn-ghost" type="button" id="mkWFile">Attach files</button> <span class="note">Up to 2.5 MB in all</span><input type="file" id="mkWPick" multiple hidden><ul id="mkWFiles"></ul></div>
    <div class="mk-send"><button class="btn btn-primary" id="mkWSend">${w.busy ? 'Sending' : 'Check and send'}</button><p class="note">Each person gets their own copy, so you see who opened it. The others are named in the mail; people in BCC are not.</p></div></form>`;
  $$('#mkWrite [data-w]').forEach((el) => (el.oninput = () => (w[el.dataset.w] = el.value)));
  ['to', 'cc', 'bcc'].forEach((k) => tmSuggest($('#mkW_' + k), () => w.people || []));
  if (!w.people) api('/api/mail-write').then((j) => Object.assign(w, j), (e) => toast('Names cannot be suggested: ' + e.message, 'err'));
  $('#mkWFile').onclick = () => $('#mkWPick').click();
  $('#mkWPick').onchange = async (e) => { await mkAttach([...e.target.files]); e.target.value = ''; };
  $('#mkWrite').onsubmit = (e) => { e.preventDefault(); mkSend(); };
  $('#mkWSend').disabled = w.busy;
  mkFilesDraw();
}
function mkFilesDraw() {
  if (!$('#mkWFiles')) return;
  $('#mkWFiles').innerHTML = mkMail.files.map((f, i) => `<li><span>${esc(f.name)} <small>${tmSize(f.size)}</small></span><button type="button" data-rm="${i}">Remove</button></li>`).join('');
  $$('#mkWFiles [data-rm]').forEach((b) => (b.onclick = () => { mkMail.files.splice(Number(b.dataset.rm), 1); mkFilesDraw(); }));
}
async function mkAttach(list) {
  for (const f of list) {
    if (mkMail.files.reduce((n, x) => n + x.size, 0) + f.size > TM_MAX) { toast(`${f.name} does not fit. All files together can be 2.5 MB.`, 'err'); continue; }
    const data = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => ok(''); r.readAsDataURL(f); });
    if (data) mkMail.files.push({ name: f.name, type: f.type, size: f.size, data });
    else toast(`${f.name} could not be read.`, 'err');
  }
  mkFilesDraw();
}
async function mkSend() {
  const w = mkMail;
  const all = [w.to, w.cc, w.bcc].map((v) => v.split(/[\s,;]+/).map((x) => x.replace(/[<>]/g, '').toLowerCase()).filter((x) => x.includes('@')));
  const people = [...new Set(all.flat())];
  if (!people.length) return toast('Add at least one person.', 'err');
  if (!w.subject.trim() || !w.body.trim()) return toast('Write a subject and a message.', 'err');
  const name = (a) => ((w.people || []).find((p) => p.email === a) || {}).name || a;
  const outside = people.filter((a) => !/@(uprio|upriotutor)\.com$/.test(a));
  const line = (label, l) => (l.length ? `<p><b>${label}</b> ${esc(l.map(name).join(', '))}</p>` : '');
  const text = `${line('To', all[0])}${line('CC', all[1])}${line('BCC', all[2])}<p><b>Subject</b> ${esc(w.subject)}</p>${w.files.length ? `<p><b>Attached</b> ${esc(w.files.map((f) => f.name).join(', '))}</p>` : ''}${outside.length ? `<p>Not tracked, because outside Uprio: ${esc(outside.join(', '))}</p>` : ''}${people.length > 21 ? '<p>Gmail allows about 21 copies a minute, so this takes a few minutes. Keep the page open.</p>' : ''}`;
  if (!(await confirmBox(`Send to ${people.length} ${people.length === 1 ? 'person' : 'people'}?`, text, 'Send'))) return;
  w.busy = true;
  const b = $('#mkWSend');
  if (b) (b.disabled = true), (b.textContent = 'Sending');
  try {
    const j = await api('/api/mail-write', { body: { to: w.to, cc: w.cc, bcc: w.bcc, subject: w.subject, body: w.body, files: w.files.map(({ name: n, type, data }) => ({ name: n, type, data })) } });
    Object.assign(w, { to: '', cc: '', bcc: '', subject: '', body: '', files: [] });
    toast(`Sent to ${j.sent}. ${j.tracked} tracked.`, 'ok');
    Object.assign(mk, { tab: 'sent', src: 'hub', state: '', q: '', who: '', person: '', kind: '' });
    await mkLoad().catch(() => {});
  } catch (e) {
    toast(e.message, 'err');
  }
  w.busy = false;
  if (mk.tab !== 'write') return mkShow();
  if ($('#mkWSend')) ($('#mkWSend').disabled = false), ($('#mkWSend').textContent = 'Check and send');
}

document.addEventListener('click', async (e) => {
  const b = e.target.closest && e.target.closest('[data-mk-span],[data-mk-who],[data-mk-by],[data-mk-state],[data-mk-mail],[data-mk-person],[data-mk-next],[data-mk-me],[data-mk-tab],[data-mk-for],[data-mk-in],[data-mk-close],[data-mk-back],[data-mk-again],[data-mk-go],[data-mk-src],[data-mk-from],[data-mk-with],[data-mk-shut],[data-mk-sort]');
  if (!b) return;
  const d = b.dataset;
  if ('mkClose' in d) return mkClose();
  if ('mkBack' in d) return mkOpen(mk.panel.from);
  if ('mkAgain' in d) { mk.texts.delete(d.mkAgain); return mkPanel(); }
  if ('mkGo' in d) return mkGo(d.mkGo);
  if ('mkSrc' in d) { mk.src = d.mkSrc; mk.state = ''; return mkDraw(); }
  if ('mkFrom' in d) { mk.inWho = d.mkFrom; return mkInDraw(); }
  if ('mkSort' in d) return mkMarks().catch(() => {});
  if ('mkShut' in d) return mkSetClosed(b, Boolean(d.mkShut));
  if ('mkWith' in d) { mk.panel.with = d.mkWith; return mkPanel(); }
  if ('mkIn' in d) return mkOpen({ inbox: d.mkIn });
  if ('mkFor' in d) { mk.inFor = d.mkFor; return mkInPaint(); }
  if ('mkMail' in d) return String(getSelection()) ? undefined : mkOpen({ mail: d.mkMail, from: mk.panel });
  if ('mkPerson' in d) return String(getSelection()) ? undefined : mkOpen({ person: d.mkPerson });
  if ('mkTab' in d) {
    mk.tab = d.mkTab;
    return mkShow();
  }
  if ('mkSpan' in d) {
    mk.span = d.mkSpan;
    mk.shown = 60;
    b.parentNode.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x === b));
    try {
      await mkLoad();
      if (mk.span === 'month') mkGmailRead();
    } catch (err) {
      return toast(err.message, 'err');
    }
    return mkShow();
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
    mkPanel();
    return mkShow();
  }
  if ('mkWho' in d) { mk.who = d.mkWho; return mkDraw(); }
  if ('mkBy' in d) { mk.by = d.mkBy; return mkDraw(); }
  if ('mkState' in d) mk.state = mk.state === d.mkState ? '' : d.mkState;
  if ('mkNext' in d) mk.shown += 60;
  mkPaint();
});
document.addEventListener('keydown', (e) => {
  if (!mk.panel) return;
  if (e.key === 'Escape') return mkClose();
  if (e.key !== 'Tab') return;
  // the keyboard stays inside the open panel
  const all = $$('.mk-panel button, .mk-panel a[href]');
  const end = e.shiftKey ? all[0] : all[all.length - 1];
  if (document.activeElement !== end && $('.mk-panel').contains(document.activeElement)) return;
  e.preventDefault();
  (e.shiftKey ? all[all.length - 1] : all[0]).focus();
});
window.addEventListener('hashchange', mkClose);
