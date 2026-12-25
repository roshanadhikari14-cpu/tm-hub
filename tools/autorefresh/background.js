// TM Hub Auto Refresh: runs the same Vantage scripts the Claude task used to run, from plain code.
// Mon-Sat, renewals at 10:20, 16:20 and 19:20 IST and the tutor list once at 17:00 (or later if Chrome was closed then),
// and everything on "Run now". Tutor check-ins and leaves do not need this: the hub reads them from Lighthouse itself.
importScripts('config.js'); // self.TMHUB_KEY, written by build.js from tools/vantage/.key (never committed)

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

async function runJob(job, windowId) {
  const tab = await chrome.tabs.create({ windowId, url: job.url, active: true });
  try {
    let t = await waitLoaded(tab.id);
    await sleep(5000); // the page draws its table after load
    t = await chrome.tabs.get(tab.id);
    if (/\/login|accounts\.google/.test(t.url || '')) return { ok: false, msg: 'Vantage is signed out. Sign in once in Chrome.' };
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', func: (k) => { window.__TMHUB_KEY = k; }, args: [self.TMHUB_KEY] });
    let res = null;
    for (let i = 0; i < 2; i++) {
      const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', files: [job.file] });
      res = String((r && r.result) || 'ERROR: no answer');
      if (!/^ERROR/.test(res) || /WRONG TEAM/.test(res)) break;
      await sleep(10000);
    }
    return { ok: !/^ERROR/.test(res), msg: res };
  } catch (e) {
    return { ok: false, msg: 'ERROR: ' + e.message };
  } finally {
    chrome.tabs.remove(tab.id).catch(() => {});
  }
}

let busy = false;
async function runAll(why, jobs = JOBS) {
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
  const ok = out.every((x) => x.ok);
  await chrome.storage.local.set({ last: { at, why, ok, out } });
  chrome.action.setBadgeText({ text: ok ? '' : '!' });
  chrome.action.setBadgeBackgroundColor({ color: '#c0392b' });
  if (!ok) chrome.notifications.create({ type: 'basic', iconUrl: 'icon.png', title: 'TM Hub refresh failed', message: out.filter((x) => !x.ok).map((x) => `${x.job}: ${x.msg}`).join('\n').slice(0, 250) });
  return out;
}

async function tick() {
  const now = ist();
  if (busy) return; // the next tick, five minutes later, picks up what is due
  const { ran = {} } = await chrome.storage.local.get('ran'); // job name -> the last slot it ran for
  const key = (job) => `${now.day} ${dueSlot(job, now)}`;
  const jobs = JOBS.filter((job) => dueSlot(job, now) && ran[job.name] !== key(job));
  if (!jobs.length) return;
  for (const job of jobs) ran[job.name] = key(job);
  await chrome.storage.local.set({ ran });
  await runAll('scheduled ' + jobs.map((job) => dueSlot(job, now)).join(', '), jobs);
}

chrome.runtime.onInstalled.addListener(() => chrome.alarms.create('tick', { periodInMinutes: 5 }));
chrome.runtime.onStartup.addListener(() => { chrome.alarms.create('tick', { periodInMinutes: 5 }); tick(); });
chrome.alarms.onAlarm.addListener((a) => a.name === 'tick' && tick());
chrome.runtime.onMessage.addListener((m, _s, reply) => {
  if (m === 'run') runAll('run now').then(reply);
  return true;
});
