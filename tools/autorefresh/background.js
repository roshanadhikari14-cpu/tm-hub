// TM Hub Auto Refresh: runs the same Vantage scripts the Claude task used to run, from plain code.
// Mon-Sat, renewals at 10:20, 16:20 and 19:20 IST and the tutor list once at 17:00 (or later if Chrome was closed then),
// and everything on "Run now". Tutor check-ins and leaves do not need this: the hub reads them from Lighthouse itself.
importScripts('config.js'); // self.TMHUB_KEY, written by build.js from tools/vantage/.key (never committed)
chrome.storage.local.set({ bg: chrome.runtime.getManifest().version }); // tells the popup which code is really running

const JOBS = [
  { name: 'Renewals', url: 'https://vantage.uprio.com/dashboards/renewals-engagement', file: 'scrape.js', slots: ['10:20', '16:20', '19:20'] },
  { name: 'Tutors', url: 'https://vantage.uprio.com/tutor-portal', file: 'tutors.js', slots: ['17:00'] },
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// India time parts, whatever the PC's own time zone is
function ist(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, wd: p.weekday, min: Number(p.hour) * 60 + Number(p.minute) };
}
const toMin = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
// a job's slot due now: its latest slot already passed today
function dueSlot(job, now = ist()) {
  if (now.wd === 'Sun') return null;
  const past = job.slots.filter((s) => toMin(s) <= now.min);
  return past.length ? past[past.length - 1] : null;
}

async function waitLoaded(tabId, ms = 45000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const t = await chrome.tabs.get(tabId);
    if (t.status === 'complete') return t;
    await sleep(500);
  }
  return chrome.tabs.get(tabId);
}

// Right after the laptop wakes up the internet is often not back yet, and Chrome then shows its own error page instead
// of Vantage. The page is loaded again after a wait; a script cannot run on an error page, which is how it is noticed.
async function pageOpens(tabId, waits = [10000, 20000, 40000]) {
  for (let i = 0; ; i++) {
    try {
      await chrome.scripting.executeScript({ target: { tabId }, func: () => 1 });
      return true;
    } catch (e) {
      if (!/error page/i.test(e.message)) throw e;
      if (i >= waits.length) return false;
    }
    await sleep(waits[i]);
    await chrome.tabs.reload(tabId);
    await sleep(1000);
    await waitLoaded(tabId);
    await sleep(4000);
  }
}

async function runJob(job, windowId) {
  const tab = await chrome.tabs.create({ windowId, url: job.url, active: true });
  try {
    let t = await waitLoaded(tab.id);
    await sleep(5000); // the page draws its table after load
    if (!(await pageOpens(tab.id))) return { ok: false, msg: 'Vantage did not open. Check the internet connection.' };
    t = await chrome.tabs.get(tab.id);
    if (/\/login|accounts\.google/.test(t.url || '')) return { ok: false, stop: true, msg: 'Vantage is signed out. Sign in once in Chrome.' };
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', func: (k) => { window.__TMHUB_KEY = k; }, args: [self.TMHUB_KEY] });
    let res = null;
    for (let i = 0; i < 2; i++) {
      const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', files: [job.file] });
      res = String((r && r.result) || 'ERROR: no answer');
      if (!/^ERROR/.test(res) || /WRONG TEAM/.test(res)) break;
      await sleep(10000);
    }
    return { ok: !/^ERROR/.test(res), stop: /WRONG TEAM/.test(res), msg: res };
  } catch (e) {
    return { ok: false, msg: 'ERROR: ' + e.message };
  } finally {
    chrome.tabs.remove(tab.id).catch(() => {});
  }
}

let busy = false;
const TRIES = 4; // a failed job is tried again every five minutes, this many times in all for one slot
async function runAll(why, jobs = JOBS, final = () => true) {
  if (busy) return;
  busy = true;
  const at = new Date().toISOString();
  const out = [];
  // a small window of its own, so the user's tabs are not disturbed
  const win = await chrome.windows.create({ url: 'about:blank', focused: false, state: 'normal', width: 900, height: 700, left: 0, top: 0 });
  try {
    for (const job of jobs) out.push({ job: job.name, ...(await runJob(job, win.id)) });
  } finally {
    chrome.windows.remove(win.id).catch(() => {});
    busy = false;
  }
  // every job keeps its own last result, so a good run of one never hides a failure of the other
  const { results = {} } = await chrome.storage.local.get('results');
  for (const x of out) results[x.job] = { at, why, ok: x.ok, msg: x.msg };
  await chrome.storage.local.set({ results });
  const ok = Object.values(results).every((x) => x.ok);
  chrome.action.setBadgeText({ text: ok ? '' : '!' });
  chrome.action.setBadgeBackgroundColor({ color: '#c0392b' });
  const tell = out.filter((x) => !x.ok && final(x)); // nothing is said while it will still be tried again
  if (tell.length) chrome.notifications.create({ type: 'basic', iconUrl: 'icon.png', title: 'TM Hub refresh failed', message: tell.map((x) => `${x.job}: ${x.msg}`).join('\n').slice(0, 250) });
  return out;
}

async function tick() {
  const now = ist();
  if (busy) return; // the next tick, five minutes later, picks up what is due
  const { slots = {} } = await chrome.storage.local.get('slots'); // job name -> { key: its latest slot, tries, done }
  const key = (job) => `${now.day} ${dueSlot(job, now)}`;
  const jobs = JOBS.filter((job) => {
    const s = slots[job.name];
    return dueSlot(job, now) && !(s && s.key === key(job) && (s.done || s.tries >= TRIES));
  });
  if (!jobs.length) return;
  for (const job of jobs) {
    const s = slots[job.name];
    slots[job.name] = { key: key(job), tries: s && s.key === key(job) ? s.tries + 1 : 1, done: false };
  }
  await chrome.storage.local.set({ slots }); // counted before the run, so a run that is cut off cannot repeat for ever
  const out = await runAll('scheduled ' + jobs.map((job) => dueSlot(job, now)).join(', '), jobs, (x) => x.stop || slots[x.job].tries >= TRIES);
  for (const x of out || []) if (x.ok || x.stop) slots[x.job].done = true;
  await chrome.storage.local.set({ slots });
}

// For gmail.js: tells the hub about a mail he is sending from Gmail, and which marked mails he looks at himself.
async function hub(body) {
  const r = await fetch('https://tm-task-mailer.vercel.app/api/cron/gmail-track', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ key: self.TMHUB_KEY, ...body }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'HTTP ' + r.status), { no: r.status < 500 });
  return j;
}
async function gmail(m) {
  if (m.gmail === 'who') {
    const { owner } = await chrome.storage.local.get('owner');
    if (owner && Date.now() - owner.at < 86400000) return owner.mail;
    const { mail } = await hub({ who: true });
    await chrome.storage.local.set({ owner: { mail, at: Date.now() } });
    return mail;
  }
  if (m.gmail === 'mine') return hub({ mine: m.ids });
  if (m.gmail === 'skip') return chrome.storage.local.set({ gmail: { at: new Date().toISOString(), skip: m.why } });
  let error = '';
  for (const wait of [0, 4000, 15000]) {
    await sleep(wait);
    try {
      await hub({ id: m.id, from: m.from, to: m.to, subject: m.subject });
      error = '';
      break;
    } catch (e) {
      error = e.message;
      if (e.no) break;
    }
  }
  await chrome.storage.local.set({ gmail: { at: new Date().toISOString(), error } });
}

// Chrome puts gmail.js only into pages opened after the extension was loaded or updated. A Gmail tab from before that has no
// script, or a cut-off one, and its mails went out unmarked. So every open Gmail tab is asked, and gets it when silent.
async function gmailTabs() {
  for (const t of await chrome.tabs.query({ url: 'https://mail.google.com/*' }).catch(() => [])) {
    if (t.discarded || t.status !== 'complete') continue;
    const alive = await chrome.tabs.sendMessage(t.id, 'gmail?').catch(() => false);
    if (!alive) await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['gmail.js'] }).catch(() => {});
  }
}
const begin = () => { chrome.alarms.create('tick', { periodInMinutes: 5 }); gmailTabs(); tick(); };
chrome.runtime.onInstalled.addListener(begin);
chrome.runtime.onStartup.addListener(begin);
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'tick') { gmailTabs(); tick(); } });
chrome.runtime.onMessage.addListener((m, _s, reply) => {
  if (m === 'run') runAll('run now').then(reply);
  else if (m && m.gmail) gmail(m).then(reply, () => reply(null));
  else return false;
  return true;
});
