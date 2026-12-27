/* Mail tracker (the owner's own page): which mails to TMs and tutors were opened, by person and by mail.
   A second tab lists colleagues' mails he has not answered. A click opens a side panel, so the list never moves.
   Uses the helpers of app.js ($, api, esc, title, view, loader, fmtTime). Nothing here is kept in the browser. */
const mk = { span: 'week', who: '', person: '', kind: '', state: '', q: '', by: 'mail', data: null, shown: 60, tab: 'sent', inbox: null, inFor: '', inQ: '', panel: null, texts: new Map() };
const MK_WHY = { auto: 'automatic, not counted', soon: 'seconds after sending, not counted', you: 'undone by you' };
const MK_SPANS = [['today', 'Today', 0, 0], ['yesterday', 'Yesterday', 1, 1], ['week', 'Last 7 days', 6, 0], ['month', 'Last 30 days', 29, 0]];
const MK_STATES = { opened: ['Opened', 'clear'], waiting: ['Not opened', 'watch'], failed: ['Not delivered', 'critical'], none: ['Not tracked', 'mk-none'] };
const MK_WHO = { tm: 'TM', tutor: 'Tutor', test: 'Test' };

const mkState = (r) => (r.untracked ? 'none' : r.reply ? 'opened' : !r.ok || (r.bounce && !r.first) ? 'failed' : r.first ? 'opened' : 'waiting');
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
  const n = { opened: 0, waiting: 0, failed: 0, none: 0, clicked: 0, replied: 0 };
  for (const r of rows) { n[mkState(r)]++; if (r.click) n.clicked++; if (r.reply) n.replied++; }
  n.known = n.opened + n.waiting;
  return n;
};
const mkPct = (n) => (n.known ? Math.round((n.opened / n.known) * 100) : null);

async function mailTracker() {
  title('Mail tracker', 'Who opened your mails, and which mails wait for your reply. Only you can see this page');
  if (mk.tab === 'inbox') return mkInbox();
  if (!mk.data) view.innerHTML = loader({ text: 'Loading mails' });
  try {
    await mkLoad();
  } catch (e) {
    view.innerHTML = `<div class="card"><h3>Mail tracker could not open</h3><p class="note">${esc(e.message)}</p></div>`;
    return;
  }
  if (mk.tab === 'sent') mkDraw();
}
async function mkLoad() {
  const [, , back, till] = MK_SPANS.find((s) => s[0] === mk.span);
  const day = (n) => new Date(Date.now() + 5.5 * 3600000 - n * 86400000).toISOString().slice(0, 10);
  mk.data = await api('/api/mail-tracker?' + new URLSearchParams({ from: day(back), to: day(till) }));
}

const mkTabs = () => `<div class="mk-tabs" role="group" aria-label="Mails">${[['sent', 'Sent by the hub'], ['inbox', `Waiting for your reply${mk.inbox ? ` (${mk.inbox.rows.length}${mk.inbox.more ? '+' : ''})` : ''}`]].map(([k, t]) => `<button type="button" data-mk-tab="${k}" aria-pressed="${mk.tab === k}">${t}</button>`).join('')}</div>`;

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
    ${mkTabs()}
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
      <li><b>Replied</b> is the surest sign. The hub looks for replies when you open this page, only in the conversations of its own mails of the last 14 days, and keeps only the time. The text of a reply is read from Gmail when you click the mail, and is not saved. Out-of-office answers do not count.</li>
      <li><b>Link clicked</b> is nearly as sure: a hub link in the mail was used.</li>
      <li>Your own copy never counts. ${mk.data.sentSafe ? 'Your Sent folder does not count either; only the marked copy in Trash does.' : 'Opening someone’s copy from your Sent folder does count: click the mail and press “Opened it yourself? Undo”.'}</li>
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
    const n = mkCount(list);
    const names = list.length === 1 ? `${esc(r.name)}<small>${MK_WHO[r.who]}</small>` : `${list.length} people<small>${esc(list.map((x) => x.name.split(' ')[0]).join(', '))}</small>`;
    const pill = list.length === 1 || !n.known ? mkPill(r) : `<span class="pill ${n.opened === n.known ? 'clear' : n.opened ? 'ok' : 'watch'}">${n.opened} of ${n.known} opened</span>`;
    const when = list.length === 1 ? mkWhen(r) : `${n.replied ? `<small class="mk-back">${n.replied} replied</small>` : ''}${n.waiting && n.opened ? `<small>Waiting: ${esc(list.filter((x) => mkState(x) === 'waiting').map((x) => x.name.split(' ')[0]).join(', '))}</small>` : ''}`;
    return `<tr class="mk-row" data-mk-mail="${esc(m)}"><td class="mk-time">${esc(mkTime(r.at))}</td><td><button type="button" class="mk-name">${esc(r.subject)}</button><small>${esc(r.kind)}</small></td><td>${names}</td><td>${pill}</td><td>${when}</td></tr>`;
  }).join('');
  return `<div class="table-wrap"><table class="tbl mk-tbl"><thead><tr><th>Sent</th><th>Mail</th><th>To</th><th>Status</th><th>First opened</th></tr></thead><tbody>${body}</tbody></table></div>${mails.length > mk.shown ? `<div class="mk-next"><button type="button" class="btn btn-ghost" data-mk-next>Show more (${mails.length - mk.shown} left)</button></div>` : ''}`;
}
function mkWhen(r) {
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
  const [head, body] = p.inbox ? mkInMail(p) : p.person ? mkOnePerson(p) : mkOneMail(p);
  el.innerHTML = `<div class="drawer-head"><button type="button" class="drawer-x" data-mk-close aria-label="Close">✕</button>${p.from ? '<button type="button" class="mk-backto" data-mk-back>Back</button>' : ''}${head}</div><div class="drawer-body">${body}</div>`;
  el.scrollTop = at;
}
function mkOneMail(p) {
  const list = mk.data.rows.filter((r) => r.m === p.mail);
  if (!list.length) return ['<h3>Mail</h3>', '<p class="note">This mail is not in the chosen period any more.</p>'];
  const r = list[0];
  for (const x of list) if (x.reply) mkText('r:' + x.id, '/api/mail-tracker/reply?id=' + encodeURIComponent(x.id));
  const step = (t, text, cls) => `<li${cls ? ` class="${cls}"` : ''}><span>${esc(mkTime(t))}</span><b>${text}</b></li>`;
  return [
    `<h3>${esc(r.subject)}</h3><div class="sub">${esc(r.kind)}, sent ${esc(mkTime(r.at))}</div>`,
    list.map((x) => {
      const looks = Object.entries(x.looks || {}).sort((a, b) => a[0].localeCompare(b[0]));
      const steps = [
        [x.at, x.ok ? 'Sent' : 'Could not be sent', x.ok ? '' : 'bad'],
        ...(looks.length ? looks.map(([t, l]) => [t, `${l.what === 'click' ? 'Link clicked' : 'Opened'}${l.from ? ` (${esc(l.from)})` : ''}${l.why ? `, ${MK_WHY[l.why] || ''}` : ''}`, l.why ? 'off' : '']) : x.first ? [[x.first, 'Opened', '']] : []),
        ...(x.reply ? [[x.reply, `Replied, ${mkGap(x.at, x.reply)} after it was sent`, 'good']] : []),
        ...(x.bounce ? [[x.bounce, 'Came back undelivered', 'bad']] : []),
      ].sort((a, b) => a[0].localeCompare(b[0]));
      const own = x.first && !x.reply && !(mk.data.safeFrom && x.at > mk.data.safeFrom);
      return `<section class="dsec mk-one"><header><div><b>${esc(x.name)}</b><small>${MK_WHO[x.who]}, ${esc(x.to)}</small></div>${mkPill(x)}</header>
        ${x.reply ? mkReply(x) : ''}
        ${x.untracked ? '<p class="note">Sent before tracking started, so nobody can tell whether it was opened.</p>' : `<ul class="mk-steps">${steps.map((a) => step(...a)).join('')}</ul>${!x.ok ? `<p class="mk-bad">${esc(x.error || '')}</p>` : x.first || x.reply || x.bounce ? '' : `<p class="note">Not opened yet, ${mkGap(x.at, new Date())} after sending.</p>`}`}
        ${own ? `<button type="button" class="mk-me" data-mk-me="${esc(x.id)}" data-mk-name="${esc(x.name)}">Opened it yourself? Undo</button>` : ''}</section>`;
    }).join(''),
  ];
}
function mkReply(x) {
  const t = mk.texts.get('r:' + x.id);
  if (!t || t.wait) return '<div class="mk-said"><p class="note">Reading the reply</p></div>';
  if (t.error) return `<div class="mk-said"><p class="note">The reply could not be read: ${esc(t.error)}</p><button type="button" class="mk-me" data-mk-again="r:${esc(x.id)}">Try again</button></div>`;
  return t.replies.map((m) => `<div class="mk-said"><small>Reply, ${esc(mkTime(m.at))}</small><div class="mk-text">${esc(m.text)}</div>${mkFiles(m)}</div>`).join('') + mkGmail(t.me, t.replies[0].thread);
}
const mkFiles = (m) => (m.files.length ? `<p class="note">Attached: ${esc(m.files.join(', '))}</p>` : '');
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
  const list = mkBase().filter((r) => r.to === p.person);
  if (!list.length) return ['<h3>Person</h3>', '<p class="note">No mails to this person in the chosen period.</p>'];
  const n = mkCount(list);
  return [
    `<h3>${esc(list[0].name)}</h3><div class="sub">${MK_WHO[list[0].who]}, ${esc(p.person)}</div>`,
    `<section class="dsec"><p class="mk-sum">${n.known ? `Opened ${n.opened} of ${n.known} tracked mails${n.replied ? `, replied to ${n.replied}` : ''}.` : 'No tracked mails in this period.'}</p>
      <ul class="mk-mails">${list.map((r) => `<li><button type="button" data-mk-mail="${esc(r.m)}"><span><b>${esc(r.subject)}</b><small>${esc(mkTime(r.at))}</small></span>${mkPill(r)}</button></li>`).join('')}</ul></section>`,
  ];
}

/* ---- mails from colleagues that wait for his reply ---- */
async function mkInbox() {
  if (!mk.inbox) view.innerHTML = mkTabs() + loader({ text: 'Looking in your Gmail' });
  try {
    mk.inbox = await api('/api/mail-inbox');
  } catch (e) {
    if (mk.tab === 'inbox' && !view.contains($('#mkInList'))) view.innerHTML = `${mkTabs()}<div class="card"><h3>Your mails could not be read</h3><p class="note">${esc(e.message)}</p></div>`;
    else toast(e.message, 'err');
    return;
  }
  if (mk.tab === 'inbox' && location.hash.startsWith('#/mailtracker')) mkInDraw();
}
function mkInDraw() {
  view.innerHTML = `${mkTabs()}
    <p class="note mk-since">Mails from @uprio.com colleagues in your inbox, last ${mk.inbox.days} days, where the newest mail is theirs and you have not replied. Mails from admin, calendar invitations and automatic answers are left out.${mk.inbox.more ? ' Only the newest are shown.' : ''}</p>
    <div class="card mk-card"><div class="mk-tools">
      <div class="mk-seg" role="group" aria-label="Show" id="mkInFor"></div>
      <input id="mkInQ" type="search" placeholder="Search name or subject" aria-label="Search name or subject" value="${esc(mk.inQ)}"></div>
      <div id="mkInList"></div></div>`;
  $('#mkInQ').oninput = (e) => { mk.inQ = e.target.value; mkInPaint(); };
  mkInPaint();
}
function mkInPaint() {
  const all = mk.inbox.rows;
  $('#mkInFor').innerHTML = [['', 'All', all.length], ['to', 'Sent to you', all.filter((r) => r.direct).length], ['cc', 'You in CC', all.filter((r) => !r.direct).length]].map(([k, t, n]) => `<button type="button" data-mk-for="${k}" aria-pressed="${mk.inFor === k}">${t} (${n})</button>`).join('');
  const q = mk.inQ.trim().toLowerCase();
  const rows = all.filter((r) => (!mk.inFor || r.direct === (mk.inFor === 'to')) && (!q || `${r.name} ${r.from} ${r.subject}`.toLowerCase().includes(q)));
  $('#mkInList').innerHTML = !rows.length ? `<p class="mk-empty">${all.length ? 'No mail matches.' : 'Nothing is waiting for your reply.'}</p>` : `<ul class="mk-in">${rows.map((r) => `<li><button type="button" data-mk-in="${esc(r.id)}"${r.unread ? ' class="new"' : ''}><span class="who">${esc(r.name)}${r.count > 1 ? ` <i>${r.count}</i>` : ''}</span><span class="what"><b>${esc(r.subject)}</b><small>${esc(r.snippet)}</small></span><span class="when">${esc(mkTime(r.at))}<small>${r.direct ? 'To you' : 'CC'}${r.unread ? ', unread' : ''}</small></span></button></li>`).join('')}</ul>`;
}
function mkInMail(p) {
  const r = mk.inbox.rows.find((x) => x.id === p.inbox) || { name: '', subject: 'Mail', at: new Date(), thread: '' };
  const url = '/api/mail-inbox/' + encodeURIComponent(p.inbox);
  mkText('m:' + p.inbox, url);
  mkText('s:' + p.inbox, url + '/summary', { body: {} });
  const m = mk.texts.get('m:' + p.inbox);
  const sum = mk.texts.get('s:' + p.inbox);
  const again = (k) => `<button type="button" class="mk-me" data-mk-again="${esc(k + p.inbox)}">Try again</button>`;
  return [
    `<h3>${esc(r.subject)}</h3><div class="sub">${esc(r.name)}, ${esc(mkTime(r.at))}</div>`,
    `<section class="dsec"><h4>Summary</h4>${sum.wait ? '<p class="note">Making the summary</p>' : sum.error ? `<p class="note">${esc(sum.error)}</p>${again('s:')}` : `<ul class="mk-points">${sum.points.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><p class="mk-asks"><b>${sum.ask ? 'Wants from you: ' : ''}</b>${esc(sum.ask || 'Nothing is asked from you.')}</p><p class="note">Written by Gemini. Check the mail below before acting on it.</p>`}${m.mail ? mkGmail(m.me, m.mail.thread) : ''}</section>
     <section class="dsec"><h4>Full mail</h4>${m.wait ? '<p class="note">Reading the mail</p>' : m.error ? `<p class="note">${esc(m.error)}</p>${again('m:')}` : `<div class="mk-text">${esc(m.mail.text)}</div>${mkFiles(m.mail)}`}</section>`,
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
    return `<tr class="mk-row" data-mk-person="${esc(l[0].to)}"><td><button type="button" class="mk-name">${esc(l[0].name)}</button><small>${MK_WHO[l[0].who]}</small></td><td class="num">${l.length}</td><td>${pct === null ? mkPill(l.find((r) => mkState(r) === 'failed') || l[0]) : `<div class="mk-rate"><i style="width:${pct}%"></i></div><small>${n.opened} of ${n.known} (${pct}%)</small>`}</td><td class="num">${n.known ? n.waiting : ''}</td><td>${mid === null ? '' : mkAgo(mid)}</td><td>${last ? esc(mkTime(last)) : ''}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}

document.addEventListener('click', async (e) => {
  const b = e.target.closest && e.target.closest('[data-mk-span],[data-mk-who],[data-mk-by],[data-mk-state],[data-mk-mail],[data-mk-person],[data-mk-next],[data-mk-me],[data-mk-tab],[data-mk-for],[data-mk-in],[data-mk-close],[data-mk-back],[data-mk-again]');
  if (!b) return;
  const d = b.dataset;
  if ('mkClose' in d) return mkClose();
  if ('mkBack' in d) return mkOpen(mk.panel.from);
  if ('mkAgain' in d) { mk.texts.delete(d.mkAgain); return mkPanel(); }
  if ('mkIn' in d) return mkOpen({ inbox: d.mkIn });
  if ('mkFor' in d) { mk.inFor = d.mkFor; return mkInPaint(); }
  if ('mkMail' in d) return String(getSelection()) ? undefined : mkOpen({ mail: d.mkMail, from: mk.panel });
  if ('mkPerson' in d) return String(getSelection()) ? undefined : mkOpen({ person: d.mkPerson });
  if ('mkTab' in d) {
    if (mk.tab === d.mkTab) return;
    mk.tab = d.mkTab;
    if (mk.tab === 'inbox' && mk.inbox) mkInDraw();
    if (mk.tab === 'sent' && mk.data) mkDraw();
    return mailTracker();
  }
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
    mkPanel();
    return mkPaint();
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
