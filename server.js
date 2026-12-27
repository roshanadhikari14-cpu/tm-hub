// TM Hub: live task board, TM profiles and the three daily emails
// (11 AM targets, 5 PM progress, 8 PM closure), Monday to Saturday.
const path = require('path');
const crypto = require('crypto');
const fs = require('fs');
const ENV_FILE = path.join(__dirname, '..', '.env');
require('dotenv').config({ path: ENV_FILE });
require('dotenv').config({ path: path.join(__dirname, '.env') });
const express = require('express');
const Net = require('./lib/net');
const { useAuth, useSnapshot, fetchAll, feedBegin, feedEnd, slimStudent, loadPasscodes, loadLatest, istDate, addDays, ptmMeetings, ptmRecordings, studentPasscode, studentPtms, lectureIssues, trackerClasses, batchSchools } = require('./lib/lighthouse');
const M = require('./lib/model');
const { tmEmail, teamEmail, SLOT } = require('./lib/emails');
const G = require('./lib/google');
const auth = require('./lib/auth');
const persist = require('./lib/persist');
const Remarks = require('./lib/ptmRemarks');
const PRem = require('./lib/ptmReminders');
const TutorLeaves = require('./lib/tutorLeaves');
const TutorHealth = require('./lib/tutorHealth');
const TutorMails = require('./lib/tutorMails');
const Gemini = require('./lib/gemini');
const AiText = require('./lib/aiText');
const DiskCache = require('./lib/diskCache');
const ManualPtm = require('./lib/manualPtm');
const TeamTasks = require('./lib/teamTasks');
const TaskRem = require('./lib/taskReminders');
const LectureAlert = require('./lib/lectureAlert');
const ReplyDigest = require('./lib/replyDigest');
const AutoRefresh = require('./lib/autoRefresh');
const MailLog = require('./lib/mailLog');
const MailTrack = require('./lib/mailTrack');
const Inbox = require('./lib/inbox');
const { parseTask, findStudents } = require('./lib/taskParse');
const AutoTasks = require('./lib/autoTasks');
const StudentPending = require('./lib/studentPending');
const { restoreRemarks } = require('./lib/recover');
const LastCalls = require('./lib/lastCalls');
const Parents = require('./lib/parents');
const Access = require('./lib/access');
const Renew = require('./lib/renewState');
const { otherTeam } = require('./lib/teamGuard');
const { DATA, CLOUD, MAIN, teamId, dataDir, inTeam, teamPaused } = require('./lib/paths');

const ROOT = __dirname;
const CONFIG = () => path.join(dataDir(), 'config.json');
const PORT = Number(process.env.HUB_PORT) || 3100;
const SLOTS = ['morning', 'progress', 'closure'];

const readJson = (f, fb) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return fb;
  }
};
const writeJson = (f, v) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(v, null, 2));
};
// One hub, several teams (teams.json): the owner's own team ("main") and, for example, Dibya's. Every request runs
// as one team (lib/paths.js); that team's TMs, data folder, owner and sender come from its entry here.
const TEAMS = () => {
  const list = readJson(path.join(ROOT, 'teams.json'), []);
  return Array.isArray(list) && list.some((t) => t.id === MAIN) ? list : [{ id: MAIN, name: process.env.HUB_NAME || "Roshan's team" }, ...(Array.isArray(list) ? list : [])];
};
const teamCfg = (id = teamId()) => TEAMS().find((t) => t.id === id) || TEAMS().find((t) => t.id === MAIN);
// a team whose Lighthouse data comes from its senior TM's Chrome on the owner's PC, not from the hub's own login
// Another team's own Lighthouse login, pasted by its senior TM in Settings and kept in that team's data (never in
// the main team's settings). While it works, that team's Refresh reads Lighthouse live; once Lighthouse refuses
// it, the team goes back to its Chrome data until a fresh login is pasted.
const TEAM_AUTH = () => path.join(dataDir(), 'lighthouse-auth.json');
const teamAuth = () => (teamId() === MAIN ? null : readJson(TEAM_AUTH(), null));
const liveAuth = () => {
  const a = teamAuth();
  return a && a.auth && !a.refused && !(a.until && Date.parse(a.until) < Date.now()) ? a.auth : null;
};
const fedByChrome = () => teamCfg().feed === 'browser' && !liveAuth();
const teamFile = (cfg) => path.join(ROOT, (cfg.id === MAIN ? process.env.TEAM_FILE : cfg.teamFile) || 'team.json');
const team = () => readJson(teamFile(teamCfg()), []);

const istNow = () => {
  const d = new Date();
  return {
    date: istDate(d),
    time: d.toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }),
    day: d.toLocaleDateString('en-US', { timeZone: 'Asia/Kolkata', weekday: 'short' }),
  };
};
const mins = (hhmm) => {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + m;
};

// ---------- Config ----------

const DEFAULTS = {
  enabled: true,
  talkTargetMin: 90,
  maskPhones: false,
  slots: { morning: '11:00', progress: '17:00', closure: '20:00' },
  sendIndividual: true,
  sendTeam: true,
  last: { morning: null, progress: null, closure: null, baseline: null },
  log: [],
  // Google Drive folder "Student Report Doc" where PTM reports are saved.
  reportFolder: '1l42P9y5HovlOAsa0wh1JvrjMO4GiMY9W',
};
function loadConfig() {
  const c = readJson(CONFIG(), null);
  if (!c) {
    // First start: slots already past today count as done, so nothing goes
    // out the moment the hub is first opened.
    const now = istNow();
    const fresh = JSON.parse(JSON.stringify(DEFAULTS));
    for (const s of SLOTS) if (mins(now.time) >= mins(fresh.slots[s])) fresh.last[s] = now.date;
    writeJson(CONFIG(), fresh);
    return fresh;
  }
  return { ...DEFAULTS, ...c, slots: { ...DEFAULTS.slots, ...c.slots }, last: { ...DEFAULTS.last, ...c.last } };
}
const saveConfig = (c) => writeJson(CONFIG(), c);

// On Vercel there is no .env file to write, so settings saved from the
// Settings page go into the data folder (and from there to the database).
const CLOUD_ENV = path.join(DATA, 'env.json');
const CLOUD_KEYS = ['ANTHROPIC_API_KEY', 'LIGHTHOUSE_AUTH', 'LIGHTHOUSE_COOKIE', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'FROM_NAME', 'FROM_EMAIL'];
function loadCloudEnv() {
  const e = readJson(CLOUD_ENV, {});
  for (const k of CLOUD_KEYS)
    if (e[k] !== undefined && process.env[k] !== e[k]) {
      process.env[k] = e[k];
      transporter = null;
    }
}
function saveEnv(key, value) {
  process.env[key] = value;
  if (CLOUD) return writeJson(CLOUD_ENV, { ...readJson(CLOUD_ENV, {}), [key]: value });
  let env = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, 'utf8') : '';
  const line = `${key}=${value}`;
  const re = new RegExp(`^${key}=.*$`, 'm');
  env = re.test(env) ? env.replace(re, () => line) : `${env.trimEnd()}\n${line}\n`;
  fs.writeFileSync(ENV_FILE, env);
}

// ---------- Data ----------

const refreshing = new Map(); // team -> the refresh running for it
const refreshErrors = new Map();
async function refresh() {
  const id = teamId();
  if (fedByChrome()) {
    // nothing to fetch here: the data arrives from the senior TM's Chrome (POST /api/cron/feed)
    const A = loadLatest();
    if (!A || A.date !== istNow().date) {
      const e = new Error(`Today's data for ${teamCfg().name} has not arrived from Chrome yet.`);
      refreshErrors.set(id, e.message);
      throw e;
    }
    return A;
  }
  if (refreshing.has(id)) return refreshing.get(id);
  const run = (async () => {
    try {
      const A = await fetchAll(team());
      refreshErrors.delete(id);
      const cfg = loadConfig();
      M.recordHistory(A.date, M.build(A, team(), cfg, M.slotNow(cfg)).rows);
      return A;
    } catch (e) {
      if (e.auth && id !== MAIN && teamCfg().feed === 'browser') {
        const A = loadLatest();
        refreshErrors.set(id, `Lighthouse refused the saved login, so this shows the data from Chrome (every 30 minutes). Paste a fresh login in Settings.`);
        if (A && A.date === istNow().date) return A;
      }
      refreshErrors.set(id, e.message);
      throw e;
    } finally {
      refreshing.delete(id);
    }
  })();
  refreshing.set(id, run);
  return run;
}

// Before today's first data arrives, the latest data is from an earlier day. Today's own counts (talk time, calls,
// IC2 and eval bookings) then start at zero instead of showing that day's; open lists carry over as they were.
function forToday(A) {
  const d = istNow().date;
  if (!A || A.date === d) return A;
  const fresh = (x) => (x ? { ...x, toBookBooked: 0 } : x);
  const workDay = {};
  for (const [k, w] of Object.entries(A.workDay || {})) workDay[k] = { ...w, parents: {}, lift: fresh(w.lift), evalCatchup: fresh(w.evalCatchup) };
  return { ...A, date: d, workDay, workPrevDay: A.workDay || {}, liftBooked: [], evalBooked: [], carriedFrom: A.date };
}
function board(slot) {
  const A = forToday(loadLatest());
  if (!A) return null;
  const cfg = loadConfig();
  // The baseline is the first data seen today (normally the 11 AM run).
  if (A.date === istNow().date && !A.carriedFrom) M.ensureBaseline(A, team());
  const b = M.build(A, team(), cfg, SLOTS.includes(slot) ? slot : M.slotNow(cfg));
  if (A.carriedFrom) b.carriedFrom = A.carriedFrom;
  return b;
}

// ---------- Email ----------

const sender = () => {
  const t = teamCfg();
  if (t.id !== MAIN) return { name: t.fromName || t.stm || t.name, title: t.fromTitle || 'Senior Tutor Manager · UPRIO' };
  return { name: process.env.FROM_NAME || 'Roshan Adhikari', title: process.env.FROM_TITLE || 'Senior Tutor Manager · UPRIO' };
};
const smtpConfigured = () =>
  Boolean(process.env.SMTP_USER && process.env.SMTP_PASS) && !/your\.name/i.test(process.env.SMTP_USER) && !/^x+$/i.test(process.env.SMTP_PASS);
// Google sign-in wins when present; the App Password is the fallback.
const emailConfigured = () => Boolean(G.account()) || (teamId() === MAIN && smtpConfigured());
// With another mail server (Postal, a relay) the login name is not an address, so FROM_EMAIL names the sender.
const senderAddr = () => (G.account() ? G.account().email : teamId() === MAIN ? process.env.FROM_EMAIL || process.env.SMTP_USER : '');
const smtpHost = () => process.env.SMTP_HOST || 'smtp.gmail.com';
const smtpPort = () => Number(process.env.SMTP_PORT) || 465;
let transporter = null;
function mailer() {
  if (!smtpConfigured()) throw new Error('Email is not set up. Sign in with Google in Settings.');
  if (!transporter) {
    transporter = require('nodemailer').createTransport({ host: smtpHost(), port: smtpPort(), secure: smtpPort() === 465, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } });
    const plain = transporter.sendMail.bind(transporter);
    transporter.sendMail = async (m) => {
      if (teamPaused()) throw new Error('This team is paused: no mails are sent.');
      try {
        const out = await MailTrack.send(m, senderAddr(), plain);
        MailLog.record(m, senderAddr());
        return out;
      } catch (e) {
        MailLog.record(m, senderAddr(), e.message);
        throw e;
      }
    };
  }
  return transporter;
}

// Sends one slot: a mail to each TM, and the team board to everyone (TMs in CC).
async function sendSlot(slot, { test = false, testTo = '', names = null, includeTeam = true, includeIndividual = true, skip = [], onSent = async () => {} } = {}) {
  const b = board(slot);
  if (!b) throw new Error('No Lighthouse data yet. Click Refresh first.');
  // a test may go to another of the team's owners (a super admin), never to anyone else
  const testAddr = test && testTo && ownerEmails().includes(String(testTo).toLowerCase()) ? String(testTo).toLowerCase() : '';
  const me = testAddr || senderAddr();
  const viaGoogle = Boolean(G.account());
  const smtp = viaGoogle ? null : mailer();
  const tx = { sendMail: (m) => (viaGoogle ? G.send({ fromName: sender().name, ...m }) : smtp.sendMail({ from: `"${sender().name}" <${me}>`, ...m })) };
  const extraCc = (process.env.CC || '').split(',').map((s) => s.trim()).filter(Boolean);
  const results = [];
  if (includeIndividual) {
    for (const row of b.rows) {
      if ((names && !names.includes(row.name)) || skip.includes(row.name)) continue;
      const mail = tmEmail(row, b, slot, sender());
      const to = test ? me : row.email;
      try {
        await tx.sendMail({ noLog: true, to, cc: !test && extraCc.length ? extraCc : undefined, subject: (test ? `[TEST for ${row.first}] ` : '') + mail.subject, html: mail.html });
        results.push({ who: row.name, to, emails: [to, ...(test ? [] : extraCc)], ok: true });
        await onSent(row.name);
      } catch (e) {
        results.push({ who: row.name, to, ok: false, error: mailErr(e) });
      }
    }
  }
  if (includeTeam && !skip.includes('Team board')) {
    const mail = teamEmail(b, slot, sender());
    const tmEmails = b.rows.map((r) => r.email);
    try {
      await tx.sendMail({
        noLog: true,
        to: me,
        cc: test ? undefined : [...tmEmails, ...extraCc],
        subject: (test ? '[TEST] ' : '') + mail.subject,
        html: mail.html,
      });
      results.push({ who: 'Team board', to: test ? me : `you + CC ${tmEmails.length} TMs`, emails: test ? [me] : [me, ...tmEmails, ...extraCc], ok: true });
      await onSent('Team board');
    } catch (e) {
      results.push({ who: 'Team board', ok: false, error: mailErr(e) });
    }
  }
  return results;
}

// every address a run reached, for the Recent runs list
const sentTo = (results) => [...new Set(results.filter((r) => r.ok).flatMap((r) => r.emails || []))].filter(Boolean);

// ---------- Scheduler ----------

let running = false;
// 10 AM: pull Lighthouse and fix the day's starting list. Everything later in the day
// (11 AM, 5 PM, 8 PM) is counted against this.
const BASELINE_AT = '10:00';
async function takeBaseline() {
  await refresh();
  const A = loadLatest();
  const today = istNow().date;
  if (!A || A.date !== today) throw new Error('Lighthouse data is not from today.');
  M.ensureBaseline(A, team(), true);
  const c = loadConfig();
  c.last.baseline = today;
  saveConfig(c);
}

// An automatic run writes down that it has started, and each mail as it goes. A second trigger then leaves it alone,
// and a run that was cut off is finished later without mailing anyone twice.
const CLAIM_MS = 6 * 60000;
async function claimSlot(slot) {
  await persist.pull();
  const today = istNow().date;
  const c = loadConfig();
  const old = (c.sending || {})[slot];
  if (c.last[slot] === today) return { skipped: 'Already sent today.' };
  if (old && old.date === today && Date.now() - Date.parse(old.at) < CLAIM_MS) return { skipped: 'Being sent right now.' };
  const claim = { date: today, at: '', done: old && old.date === today ? old.done : [] };
  const save = async () => {
    claim.at = new Date().toISOString();
    const now = loadConfig();
    saveConfig({ ...now, sending: { ...now.sending, [slot]: claim } });
    await persist.push();
  };
  await save(); // no mail goes out unless this is saved
  return { claim, sent: (who) => (claim.done.push(who), save().catch((e) => console.log(`[persist] ${e.message}`))) };
}

async function runSlot(slot, manual = false) {
  if (running) throw new Error('A run is already in progress.');
  running = true;
  const entry = { at: new Date().toISOString(), slot, manual };
  let mine = null;
  try {
    try {
      await refresh();
    } catch (e) {
      const late = mins(istNow().time) - mins(DEFAULTS.slots[slot]);
      if (!manual && late < 25) {
        entry.retry = true;
        throw new Error(`Lighthouse could not be refreshed, will try again shortly: ${e.message}`);
      }
      // A Chrome-fed team has no older data worth sending: a day without the feed sends nothing.
      if (fedByChrome()) throw e;
      // Still failing after 25 minutes: send with the last saved data, and say so in the log.
      entry.warning = `Lighthouse refresh failed, used saved data: ${e.message}`;
    }
    const A = loadLatest();
    // The starting list is normally fixed at 10 AM. If that run was missed, fix it now.
    if (slot === 'morning' && A && A.date === istNow().date) M.ensureBaseline(A, team(), !manual && loadConfig().last.baseline !== istNow().date);
    const cfg = loadConfig();
    if (!manual) {
      const got = await claimSlot(slot);
      if (got.skipped) {
        entry.skipped = got.skipped;
        entry.retry = true; // nothing happened, so nothing to list
        return { results: [], entry };
      }
      mine = got;
    }
    const results = await sendSlot(slot, { includeIndividual: cfg.sendIndividual, includeTeam: cfg.sendTeam, ...(mine ? { skip: [...mine.claim.done], onSent: mine.sent } : {}) });
    entry.sent = results.filter((r) => r.ok).length;
    entry.to = sentTo(results);
    entry.failed = results.filter((r) => !r.ok).map((r) => `${r.who}: ${r.error}`);
    entry.ok = entry.failed.length === 0;
    return { results, entry };
  } catch (e) {
    entry.ok = false;
    entry.error = e.message;
    throw e;
  } finally {
    const c = loadConfig();
    if (mine) {
      if (mine.claim.done.length) c.last[slot] = mine.claim.date;
      c.sending = { ...c.sending };
      delete c.sending[slot];
    }
    if (!entry.retry) c.log = [entry, ...(c.log || [])].slice(0, 60);
    saveConfig(c);
    running = false;
    if (mine) await persist.push().catch((e) => console.log(`[persist] ${e.message}`));
  }
}

// On Vercel the timing comes from scheduled jobs instead (see /api/cron).
// Mails go out from the hosted site. A copy running on a PC (no Google sign-in, an old App Password) must not send the
// slot mails too, or it fails and retries every minute (or double-sends); set LOCAL_SCHEDULER=1 to run them from a PC.
if (!CLOUD && process.env.LOCAL_SCHEDULER === '1') setInterval(() => {
  const c = loadConfig();
  const now = istNow();
  if (!c.enabled || running || now.day === 'Sun') return;
  const t = mins(now.time);
  if (c.last.baseline !== now.date && t >= mins(BASELINE_AT) && t < mins(BASELINE_AT) + 55) {
    running = true;
    takeBaseline()
      .catch((e) => console.log(`[schedule] 10 AM refresh failed: ${e.message}`))
      .finally(() => (running = false));
    return;
  }
  for (const s of SLOTS) {
    const at = mins(c.slots[s]);
    // Runs once a day, within 90 minutes of its time (a late start never sends stale mail).
    if (c.last[s] !== now.date && t >= at && t < at + 90) {
      runSlot(s).catch((e) => console.log(`[schedule] ${s} failed: ${e.message}`));
      return;
    }
  }
}, 30 * 1000);

// Keeps the dashboard fresh during the working day.
if (!CLOUD) setInterval(() => {
  const now = istNow();
  const t = mins(now.time);
  if (now.day !== 'Sun' && t >= 9 * 60 && t <= 21 * 60 && !running) refresh().catch(() => {});
}, 20 * 60 * 1000);

// ---------- Routes ----------

Net.catchAsync(require('express/lib/router/layer'));
const app = express();
app.use(express.json({ limit: '6mb' }));

// ---------- Login gate and cloud storage ----------
// On the internet every data route needs a Google login; on your own PC it does not.
const GATED = CLOUD || Boolean(process.env.REQUIRE_LOGIN);
// OWNER_EMAIL may list several people (first = the team's own admin, whose mailbox sends the mails).
const mainOwners = () => (process.env.OWNER_EMAIL || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
// another team's own senior TM comes first (their mailbox sends that team's mails); the main owners can manage it too
const ownerEmails = () => {
  const t = teamCfg();
  if (t.id === MAIN) return mainOwners();
  return [...new Set([String(t.owner || '').trim().toLowerCase(), ...mainOwners()].filter(Boolean))];
};
const ownerEmail = () => ownerEmails()[0] || '';
// Super admins can move between the team hubs listed in HUB_PEERS ("Who's watching?").
const superAdmins = () => {
  const list = (process.env.SUPER_ADMINS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  return list.length ? list : mainOwners();
};
const hubPeers = () => {
  // the teams in this hub (switching sets a cookie), then any other hubs listed in HUB_PEERS
  const own = TEAMS().map((t) => ({ name: t.name, url: `/api/team/${t.id}`, team: t.stm || '', id: t.id, photo: t.photo || '' }));
  try {
    const list = JSON.parse(process.env.HUB_PEERS || '[]');
    return own.concat((Array.isArray(list) ? list : []).filter((p) => p && p.name && /^https:\/\//.test(String(p.url || ''))).map((p) => ({ name: String(p.name), url: String(p.url), team: String(p.team || '') })));
  } catch {
    return own;
  }
};
// Which team a request belongs to: a super admin's chosen team (cookie), else the team whose senior TM or TM signed in.
const TEAM_COOKIE = 'hub_team';
const cookieTeam = (req) => {
  const m = String(req.headers.cookie || '').match(/(?:^|;\s*)hub_team=([a-z0-9-]{1,24})/);
  return m && TEAMS().some((t) => t.id === m[1]) ? m[1] : '';
};
function teamOfRequest(req) {
  if (!GATED) return cookieTeam(req) || MAIN;
  const e = String(auth.user(req) || '').toLowerCase();
  if (!e) return MAIN;
  if (superAdmins().includes(e)) return cookieTeam(req) || MAIN;
  for (const t of TEAMS()) {
    if (t.id === MAIN) continue;
    if (String(t.owner || '').toLowerCase() === e) return t.id;
    if (readJson(teamFile(t), []).some((m) => String(m.email || '').toLowerCase() === e)) return t.id;
  }
  return MAIN;
}
const extraAllowed = () => (process.env.ALLOWED_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const accessOf = (email) => Access.roleOf(email, { owner: ownerEmails(), team: team(), extra: extraAllowed() });
const mayLogin = (email) => G.allowed(email) && accessOf(email).role !== null;
const isOwner = (req) => !GATED || Boolean(req.user && ownerEmails().includes(req.user));
let lastPull = 0;
let pulling = null;
// everything after this runs as the request's team
app.use((req, res, next) => inTeam(teamOfRequest(req), next));
// a super admin switches team; the hub then shows that team's dashboard
app.get('/api/team/:id', (req, res) => {
  const e = String(auth.user(req) || '').toLowerCase();
  if (GATED && !superAdmins().includes(e)) return res.redirect('/');
  const id = TEAMS().some((t) => t.id === req.params.id) ? req.params.id : MAIN;
  res.setHeader('Set-Cookie', `${TEAM_COOKIE}=${id}; Path=/; Max-Age=31536000; SameSite=Lax${CLOUD ? '; Secure' : ''}`);
  res.redirect('/?from=who#/dashboard');
});
app.use(async (req, res, next) => {
  if (!req.path.startsWith('/api/') && !req.path.startsWith('/auth/')) return next();
  res.setHeader('Cache-Control', 'no-store');
  if (persist.enabled) {
    try {
      // Reads reuse a check made in the last 10 seconds; anything that changes data always checks first.
      const t0 = Date.now();
      let checked = false;
      const must = req.method !== 'GET' || req.path.startsWith('/api/cron/') || Date.now() - lastPull > 60000;
      if (must || Date.now() - lastPull > 10000) {
        // Changes and cron jobs always wait for the latest data. A plain read on a warm server answers from what it
        // has (checked within the last minute) and brings itself up to date behind the reply, saving a database trip.
        if (!pulling) pulling = persist.pull().then(() => (lastPull = Date.now())).finally(() => (pulling = null));
        const reading = req.method === 'GET' && req.path.startsWith('/api/') && !req.path.startsWith('/api/cron/');
        if (must && reading) checked = await Net.checkOrCopy(pulling, { age: Date.now() - lastPull });
        else if (must) {
          await pulling;
          checked = true;
        } else pulling.catch(() => {});
      }
      // Timing for speed checks: where the server runs and how long the database check took.
      res.setHeader('Server-Timing', `db;dur=${checked ? Date.now() - t0 : 0};desc="${checked ? 'checked' : 'reused'}", fn;desc="${process.env.VERCEL_REGION || 'local'}"`);
      loadCloudEnv();
    } catch (e) {
      return res.status(503).json({ error: e.message });
    }
    // Save whatever this request changed before the reply goes out.
    const end = res.end;
    res.end = function (...a) {
      persist
        .push()
        .catch(() => new Promise((r) => setTimeout(r, 400)).then(() => persist.push())) // one more try
        .then(
          () => end.apply(res, a),
          (e) => {
            console.log(`[persist] ${e.message}`);
            if (req.method === 'GET' || res.headersSent || res.statusCode >= 400) return end.apply(res, a);
            // never say "done" about a change the database did not take
            const body = JSON.stringify({ error: 'This could not be saved because the database did not answer. Open the page again and check before you repeat it.' });
            res.statusCode = 503;
            res.removeHeader('ETag');
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Content-Length', Buffer.byteLength(body));
            end.call(res, body);
          }
        );
      return res;
    };
  }
  const u = auth.user(req);
  req.user = u && mayLogin(u) ? u : null;
  const acc = req.user ? accessOf(req.user) : { role: null, tm: '' };
  req.role = GATED ? acc.role : 'owner';
  req.myTm = acc.tm || '';
  // /api/m/ is loaded by mail apps, which cannot sign in: it answers a blank picture or a hub link, never any data
  if (GATED && req.path.startsWith('/api/') && !req.path.startsWith('/api/cron/') && !req.path.startsWith('/api/m/') && !req.user)
    return res.status(401).json({ error: 'Please sign in.', login: true, clientReady: G.clientReady(), domain: G.DOMAIN });
  next();
});
// Sending mail and changing settings is for the owner only.
app.use(['/api/send', '/api/config', '/api/ai-key', '/api/login', '/api/email-settings', '/api/google-client', '/api/google-signout', '/api/access', '/api/preview', '/api/subjects', '/api/ptm-reminders', '/api/drive-check', '/api/email-check', '/api/mail-log'], (req, res, next) =>
  isOwner(req) ? next() : res.status(403).json({ error: `Only ${ownerEmail() || 'the owner'} can do this.` })
);
// A TM sees only their own students' parents; approved viewers see the student list but no parent contacts.
app.use('/api/parents', (req, res, next) => {
  if (req.role === 'owner') return next();
  if (req.role === 'tm') {
    req.query = { ...req.query, tm: req.myTm };
    return next();
  }
  res.status(403).json({ error: 'Not allowed.' });
});
// Parent names and numbers for everyone allowed to see the student (numbers shortened when hiding is on);
// parent mail IDs only for a super admin (the owner-only CSV and the laptop backup keep them too).
const noMail = (list) => (list || []).map(({ email, ...rest }) => rest);
// parent numbers go to everyone who may see the student (TMs need them to log in to the student portal);
// parent mail IDs go only to a super admin
const isSuper = (req) => Boolean(req && req.user && superAdmins().includes(req.user));
const parentsFor = (role, list, req) => {
  const shown = loadConfig().maskPhones ? Parents.maskList(list) : list;
  return isSuper(req) ? shown : noMail(shown);
};
// The students + parents CSV holds every family's contact details: the owner only.
app.use(['/api/students.csv'], (req, res, next) => (req.role === 'owner' ? next() : res.status(403).json({ error: 'Only the owner can download this.' })));
app.use('/api/ptm-report', (req, res, next) => (req.role === 'viewer' ? res.status(403).json({ error: 'Not allowed.' }) : next()));
app.use(express.static(path.join(ROOT, 'public')));

// Names of the people who sign in (from their Google profile), so the greeting can use the right one
const USER_NAMES = path.join(DATA, 'user-names.json');
const rememberName = (email, name) => {
  if (!email || !name) return;
  try {
    const m = JSON.parse(fs.readFileSync(USER_NAMES, 'utf8'));
    if (m[email] === name) return;
    m[email] = name;
    fs.writeFileSync(USER_NAMES, JSON.stringify(m));
  } catch {
    try {
      fs.mkdirSync(DATA, { recursive: true });
      fs.writeFileSync(USER_NAMES, JSON.stringify({ [email]: name }));
    } catch {}
  }
};
// A TM is greeted by their TM name; others by their Google name, else a name made from the mail address
const userName = (req) => {
  if (!req || !req.user) return '';
  if (req.role === 'tm' && req.myTm) return req.myTm;
  try {
    const n = JSON.parse(fs.readFileSync(USER_NAMES, 'utf8'))[req.user];
    if (n) return n;
  } catch {}
  const first = String(req.user).split('@')[0].split(/[._0-9-]+/)[0];
  return first ? first[0].toUpperCase() + first.slice(1) : '';
};
// Changes with every update of the site, so open tabs know to reload themselves
const VERSION =
  process.env.VERCEL_GIT_COMMIT_SHA ||
  (() => {
    try {
      const h = crypto.createHash('md5');
      for (const f of ['index.html', 'app.js', 'app.css', 'premium.js', 'premium.css', 'unslop.css']) h.update(fs.readFileSync(path.join(ROOT, 'public', f)));
      return h.digest('hex');
    } catch {
      return '';
    }
  })();
const status = (req) => {
  const A = loadLatest();
  const c = loadConfig();
  return {
    now: istNow(),
    gated: GATED,
    cloud: CLOUD,
    storage: !CLOUD || persist.enabled,
    user: req ? req.user : null,
    userName: userName(req),
    version: VERSION,
    owner: req ? isOwner(req) : true,
    tutorMails: req ? tutorMailsOK(req) : false,
    mailTracker: req ? tutorMailsOK(req) : false,
    papers: req ? papersOK(req) : false,
    hubName: teamCfg().id === MAIN ? process.env.HUB_NAME || teamCfg().name : teamCfg().name,
    team: teamId(),
    fedByChrome: fedByChrome(),
    superAdmin: Boolean(req && req.user && superAdmins().includes(req.user)),
    peers: req && req.user && superAdmins().includes(req.user) ? hubPeers() : [],
    role: req ? req.role || 'owner' : 'owner',
    myTm: req ? req.myTm || '' : '',
    pendingAccess: req && isOwner(req) ? Access.list().pending.length : 0,
    lighthouse: teamId() === MAIN ? Boolean(process.env.LIGHTHOUSE_AUTH || process.env.LIGHTHOUSE_COOKIE) : Boolean(liveAuth()),
    lighthouseRefused: teamId() !== MAIN && Boolean((teamAuth() || {}).refused),
    lighthouseUntil: teamId() !== MAIN ? (teamAuth() || {}).until || null : mainLhUntil(),
    ai: Boolean(process.env.ANTHROPIC_API_KEY),
    reportFolder: loadConfig().reportFolder,
    email: emailConfigured(),
    sender: senderAddr() || null,
    smtp: { host: smtpHost(), port: smtpPort(), user: process.env.SMTP_USER || '', fromEmail: process.env.FROM_EMAIL || '', ready: smtpConfigured() },
    google: { clientReady: G.clientReady(), email: G.account() ? G.account().email : null, domain: G.DOMAIN },
    fromName: sender().name,
    dataAt: A ? A.fetchedAt : null,
    dataDate: A ? A.date : null,
    refreshError: refreshErrors.get(teamId()) || null,
    refreshing: refreshing.has(teamId()),
    running,
    config: { enabled: c.enabled, talkTargetMin: c.talkTargetMin, slots: c.slots, sendIndividual: c.sendIndividual, sendTeam: c.sendTeam, last: c.last, maskPhones: Boolean(c.maskPhones) },
    log: (c.log || []).slice(0, 20).map((l) => (!req || isOwner(req) ? l : { ...l, to: undefined })),
  };
};

app.get('/api/status', (req, res) => res.json(status(req)));

// ---------- Greetings: a few seconds each TM records in their own voice ----------
const VOICES = path.join(DATA, 'voices');
const VOICE_TYPES = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3' };
const slug = (name) => String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-');
// kind '' is the short greeting; kind 'sample' is the longer recording a TM shares so the
// hub can read their numbers in their own voice. A sample is kept only with their consent.
const voiceFile = (name, kind = '') => {
  for (const ext of Object.values(VOICE_TYPES)) {
    const f = path.join(VOICES, `${slug(name)}${kind ? `.${kind}` : ''}.${ext}`);
    if (fs.existsSync(f)) return { f, ext };
  }
  return null;
};
// Only the TM can record their own greeting. On a PC copy without sign-in, anyone at that PC can.
const consentFile = (name) => path.join(VOICES, `${slug(name)}.consent.json`);
const kindOf = (req) => (req.query.kind === 'sample' ? 'sample' : '');
const isSelf = (req, m) => !GATED || (req.user && req.user === String(m.email || '').toLowerCase());

app.get('/api/voice', (req, res) => {
  const out = {};
  for (const m of team()) {
    const v = voiceFile(m.name);
    out[m.name] = { has: Boolean(v), v: v ? Math.round(fs.statSync(v.f).mtimeMs) : 0, mine: Boolean(isSelf(req, m) && GATED), canRecord: Boolean(isSelf(req, m)), canRemove: Boolean(isSelf(req, m) || isOwner(req)), sample: Boolean(voiceFile(m.name, 'sample')), consentAt: (readJson(consentFile(m.name), null) || {}).at || null };
  }
  res.json({ voices: out });
});
app.get('/api/voice/:name', (req, res) => {
  const kind = kindOf(req);
  const who = team().find((x) => x.name === req.params.name);
  // A voice sample is for the TM and the owner only.
  if (kind && !(who && (isSelf(req, who) || isOwner(req)))) return res.status(403).json({ error: 'Not allowed.' });
  const v = voiceFile(req.params.name, kind);
  if (!v) return res.status(404).json({ error: 'Nothing recorded.' });
  res.set('Cache-Control', 'private, max-age=0, must-revalidate');
  res.type(Object.keys(VOICE_TYPES).find((k) => VOICE_TYPES[k] === v.ext)).send(fs.readFileSync(v.f));
});
app.post('/api/voice/:name', (req, res) => {
  const m = team().find((x) => x.name === req.params.name);
  if (!m) return res.status(404).json({ error: 'Unknown TM.' });
  if (!isSelf(req, m)) return res.status(403).json({ error: `Only ${m.name} can record this greeting, signed in as ${m.email}.` });
  const ext = VOICE_TYPES[String((req.body || {}).type || '').split(';')[0]];
  if (!ext) return res.status(400).json({ error: 'This browser recorded a sound format the hub does not accept.' });
  const buf = Buffer.from(String(req.body.data || ''), 'base64');
  if (buf.length < 800) return res.status(400).json({ error: 'The recording is empty. Check the microphone and try again.' });
  const kind = kindOf(req);
  if (kind && req.body.consent !== true) return res.status(400).json({ error: 'Tick the agreement box first.' });
  if (buf.length > (kind ? 1500 : 400) * 1024) return res.status(400).json({ error: 'The recording is too long.' });
  fs.mkdirSync(VOICES, { recursive: true });
  let old;
  while ((old = voiceFile(m.name, kind))) fs.rmSync(old.f, { force: true });
  fs.writeFileSync(path.join(VOICES, `${slug(m.name)}${kind ? `.${kind}` : ''}.${ext}`), buf);
  // Keep a record of who agreed, when, and to what.
  if (kind) writeJson(consentFile(m.name), { by: req.user || 'this PC (no sign-in)', at: new Date().toISOString(), agreed: 'My recorded sample may be used to create a copy of my voice that reads out my own task numbers inside the TM Hub. I can withdraw at any time, which deletes the sample.' });
  res.json({ ok: true });
});
app.delete('/api/voice/:name', (req, res) => {
  const m = team().find((x) => x.name === req.params.name);
  if (!m) return res.status(404).json({ error: 'Unknown TM.' });
  if (!isSelf(req, m) && !isOwner(req)) return res.status(403).json({ error: 'Only the TM or the owner can remove this.' });
  const kind = kindOf(req);
  let old;
  while ((old = voiceFile(m.name, kind))) fs.rmSync(old.f, { force: true });
  if (kind) fs.rmSync(consentFile(m.name), { force: true });
  res.json({ ok: true });
});

app.get('/api/board', async (req, res) => {
  if (CLOUD) {
    // No background timer on Vercel: load today's data the first time someone opens the hub.
    const A = loadLatest();
    if (!fedByChrome() && (!A || A.date !== istNow().date) && (process.env.LIGHTHOUSE_AUTH || process.env.LIGHTHOUSE_COOKIE)) await refresh().catch(() => {});
  }
  const b = board(req.query.slot);
  res.json({ status: status(req), tasks: M.TASKS, score: M.SCORE, board: Access.scrubBoard(b, req.role || 'owner', req.myTm) });
});

// PTMs: today's schedule and each TM's meetings this month (and the last 30 days).
const ptmCache = { at: 0, key: '', data: null };
const ptmRanges = new Map();
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
app.get('/api/ptm', async (req, res) => {
  const today = istDate();
  const back = addDays(today, -29);
  const monthStart = `${today.slice(0, 8)}01`;
  // Default: this month or the last 30 days (whichever is longer), plus two weeks ahead.
  let from = monthStart < back ? monthStart : back;
  let to = addDays(today, 14);
  const custom = isDay(req.query.from) || isDay(req.query.to);
  if (isDay(req.query.from)) from = req.query.from;
  if (isDay(req.query.to)) to = req.query.to;
  if (to < from) [from, to] = [to, from];
  if (from < addDays(today, -179)) from = addDays(today, -179);
  if (to > addDays(today, 30)) to = addDays(today, 30);
  const key = `${from}|${to}`;
  let hit = custom ? ptmRanges.get(key) : ptmCache.key === key ? ptmCache : null;
  // The usual view never waits on Lighthouse when a copy exists: a fresh server answers from the last saved copy,
  // and a copy older than 3 minutes is answered at once while a new one loads behind it.
  if (!custom && !req.query.fresh) {
    if (!hit) {
      const saved = DiskCache.get('ptm-main');
      if (saved && saved.data && saved.data.key === key) hit = Object.assign(ptmCache, { at: saved.at, key, data: saved.data.list });
    }
    if (hit && Date.now() - hit.at >= 3 * 60 * 1000 && !ptmCache.busy) {
      ptmCache.busy = true;
      ptmMeetings(from, to)
        .then((list) => {
          Object.assign(ptmCache, { at: Date.now(), key, data: list });
          DiskCache.put('ptm-main', { key, list });
        })
        .catch(() => {})
        .finally(() => (ptmCache.busy = false));
    }
  }
  let data;
  try {
    if (hit && !req.query.fresh && (!custom || Date.now() - hit.at < 3 * 60 * 1000)) data = hit;
    else {
      data = { at: Date.now(), key, data: await ptmMeetings(from, to) };
      if (custom) {
        ptmRanges.set(key, data);
        if (ptmRanges.size > 12) ptmRanges.delete(ptmRanges.keys().next().value);
      } else {
        Object.assign(ptmCache, data);
        DiskCache.put('ptm-main', { key, list: data.data });
      }
    }
  } catch (e) {
    return res.status(502).json({ error: `Could not load PTMs from Lighthouse: ${e.message}` });
  }
  if (req.role === 'viewer') return res.status(403).json({ error: 'Not allowed.' });
  const remarks = Remarks.load();
  const repIdx = repIndex();
  const tms = team().map((m) => ({ name: m.name, lh: m.lighthouseName || m.name, old: m.oldName || '' }));
  const tmOf = (host) => {
    const t = tms.find((x) => [x.name, x.lh, x.old].some((n) => n && n.toLowerCase() === String(host).toLowerCase()));
    return t ? t.name : host;
  };
  res.json({
    today,
    from,
    to,
    monthStart,
    fetchedAt: new Date(data.at).toISOString(),
    team: tms.map((t) => t.name).filter((n) => req.role !== 'tm' || n === req.myTm),
    meetings: ManualPtm.overlay(data.data, from, to).map((m) => ({ ...m, tm: tmOf(m.host), remark: remarks[m.id] || null, reports: (repIdx[String(m.studentId)] || []).map((r) => ({ id: r.id, month: r.month, at: r.at })) })).filter((m) => req.role !== 'tm' || m.tm === req.myTm),
  });
});
// Rough notes made into a clean remark by Gemini. It only comes back to the box: the TM reads it and saves it.
app.post('/api/ptm-remark/polish', async (req, res) => {
  if (req.role !== 'owner' && req.role !== 'tm') return res.status(403).json({ error: 'Not allowed.' });
  try {
    res.json({ text: await AiText.polish(req.body && req.body.text) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});
// A TM writes remarks on their own PTMs after the meeting; the owner can write on any.
app.post('/api/ptm-remark', (req, res) => {
  if (req.role !== 'owner' && req.role !== 'tm') return res.status(403).json({ error: 'Not allowed.' });
  const id = String((req.body && req.body.id) || '');
  const text = String((req.body && req.body.text) || '');
  if (!id) return res.status(400).json({ error: 'Missing meeting.' });
  const pools = [ptmCache, ...ptmRanges.values()];
  let m = ManualPtm.load().added.find((x) => x.id === id) || null;
  for (const p of pools) if (!m && p && Array.isArray(p.data)) m = p.data.find((x) => String(x.id) === id);
  if (!m) return res.status(404).json({ error: 'Meeting not found. Reload the page and try again.' });
  const tms = team().map((x) => ({ name: x.name, lh: x.lighthouseName || x.name, old: x.oldName || '' }));
  const hit = tms.find((x) => [x.name, x.lh, x.old].some((n) => n && n.toLowerCase() === String(m.host).toLowerCase()));
  const tmName = hit ? hit.name : m.host;
  if (req.role === 'tm' && tmName !== req.myTm) return res.status(403).json({ error: 'You can only write remarks on your own PTMs.' });
  const who = (req.user && (req.user.name || req.user.email)) || tmName;
  res.json({ remark: Remarks.set(id, text, who, { student: m.student, tm: tmName }) });
});

// Record by hand a PTM that was held outside Lighthouse (Google Meet). The owner can do this for any student,
// a TM only for their own students and meetings.
app.post('/api/ptm-manual', async (req, res) => {
  if (req.role !== 'owner' && req.role !== 'tm') return res.status(403).json({ error: 'Not allowed.' });
  const b = req.body || {};
  const tms = team();
  const nameOf = (host) => {
    const t = tms.find((x) => [x.name, x.lighthouseName, x.oldName].some((n) => n && n.toLowerCase() === String(host).toLowerCase()));
    return t ? t.name : host;
  };
  const who = req.user || 'owner';
  const own = (tm) => req.role === 'owner' || tm === req.myTm;
  try {
    const today = istDate();
    if (b.action === 'add') {
      const A = loadLatest();
      let found = null;
      for (const m of tms) {
        const x = ((A && A.students && A.students[M.lhName(m)]) || []).find((y) => String(y.id) === String(b.studentId));
        if (x) found = { student: x.name, tm: m.name };
      }
      if (!found) return res.status(404).json({ error: 'Student not found. Pick one from the list.' });
      if (!own(found.tm)) return res.status(403).json({ error: 'You can only add PTMs of your own students.' });
      const rec = ManualPtm.add({ studentId: b.studentId, student: found.student, tm: found.tm, date: b.date, time: b.time, minutes: b.minutes, note: b.note, by: who }, today);
      return res.json({ ok: true, id: rec.id });
    }
    const id = String(b.id || '');
    if (!id) return res.status(400).json({ error: 'Missing meeting.' });
    let m = ManualPtm.load().added.find((x) => x.id === id);
    if (!m) for (const p of [ptmCache, ...ptmRanges.values()]) if (!m && p && Array.isArray(p.data)) m = p.data.find((x) => String(x.id) === id);
    if (!m) {
      const all = await ptmMeetings(addDays(today, -60), addDays(today, 14));
      m = all.find((x) => String(x.id) === id);
    }
    if (!m) return res.status(404).json({ error: 'Meeting not found. Reload the page and try again.' });
    if (!own(nameOf(m.host))) return res.status(403).json({ error: 'You can only change your own PTMs.' });
    if (b.action === 'mark') {
      if (new Date(m.start) > new Date()) return res.status(400).json({ error: 'This PTM has not started yet.' });
      ManualPtm.mark(id, b.minutes, who);
      return res.json({ ok: true });
    }
    if (b.action === 'undo') return res.json({ ok: ManualPtm.remove(id) });
    res.status(400).json({ error: 'Unknown action.' });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---------- Task tracker: tasks assigned within the team ----------
const trackerPeople = () => {
  const list = team().map((m) => ({ name: m.name, email: String(m.email || '').toLowerCase(), photo: m.photo || '' }));
  const owner = ownerEmail() || senderAddr() || '';
  if (!list.some((p) => p.name === sender().name)) list.unshift({ name: sender().name, email: owner, photo: teamCfg().photo || '' });
  return list;
};
const trackerMe = (req) => (req.role === 'owner' ? { name: sender().name, email: ownerEmail() || String(senderAddr() || '') } : { name: req.myTm, email: req.user || '' });
// a TM sees the tasks given to them and the ones they gave; the owner sees all
const trackerSees = (req, t) => req.role === 'owner' || t.assignee === req.myTm || t.createdByEmail === req.user;
const escHtml = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
async function sendTaskMail(t, url) {
  if (!t.assigneeEmail) return 'No mail address is known for ' + t.assignee + '.';
  const due = new Date(t.due + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) + (t.dueTime ? ', ' + TaskRem.clockText(t.dueTime) : '');
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#0f1b2d;max-width:600px;line-height:1.55"><p>Hi ${escHtml(t.assignee.split(' ')[0])},</p><p><b>${escHtml(t.createdBy)}</b> has assigned you a task.</p><table style="border-collapse:collapse;width:100%;border:1px solid #e3e9f1"><tr><td style="padding:8px 12px;background:#f4f8fc;width:110px">Task</td><td style="padding:8px 12px"><b>${escHtml(t.title)}</b></td></tr>${t.details ? `<tr><td style="padding:8px 12px;background:#f4f8fc">Details</td><td style="padding:8px 12px">${escHtml(t.details).replace(/\n/g, '<br>')}</td></tr>` : ''}<tr><td style="padding:8px 12px;background:#f4f8fc">Due date</td><td style="padding:8px 12px">${due}</td></tr></table><p style="margin:18px 0"><a href="${url}/#/tracker" style="background:#2b2f8f;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">${t.auto ? 'Open the task' : 'Open the task and mark it complete'}</a></p><p>${t.auto ? 'No need to mark it complete: it closes by itself once cleared in Lighthouse.' : 'Please add your remarks when you mark it complete.'}</p><p>Regards,<br><b>${escHtml(t.createdBy)}</b></p></div>`;
  const marks = Renew.marks();
  const list = t.auto
    ? `<p style="margin:14px 0 6px"><b>Pending when assigned</b></p><ul style="margin:0 0 10px;padding-left:18px">${t.auto.items.slice(0, 20).map((x) => `<li>${x.link ? `<a href="${escHtml(x.link)}">${escHtml(x.name)}</a>` : escHtml(x.name)}${Renew.mailTag(marks, Renew.linkId(x.link))}${x.note ? ` <span style="color:#7a8799">${escHtml(x.note)}</span>` : ''}</li>`).join('')}</ul>${t.auto.items.length > 20 ? `<p>and ${t.auto.items.length - 20} more in the hub.</p>` : ''}<p style="color:#5b6773">The task completes itself once Lighthouse shows all of these cleared.</p>`
    : '';
  const who = (t.students || []).length ? `<p style="margin:14px 0 6px"><b>Student${t.students.length > 1 ? 's' : ''}</b></p><ul style="margin:0 0 10px;padding-left:18px">${t.students.map((x) => `<li><a href="${escHtml(M.stuLink(x.id))}">${escHtml(x.name)}</a>${Renew.mailTag(marks, x.id)} <span style="color:#7a8799">ID ${x.id}${x.grade ? ' · Class ' + escHtml(x.grade) : ''}${x.school ? ' · ' + escHtml(x.school) : ''}</span></li>`).join('')}</ul>` : '';
  const msg = { to: t.assigneeEmail, subject: `New task: ${t.title} (due ${due})`, html: html.replace('<p style="margin:18px 0">', () => who + list + '<p style="margin:18px 0">') };
  try {
    // from the assigner's own mailbox when they connected one, otherwise from the hub's mailbox
    if (t.createdByEmail && G.tmAccount(t.createdByEmail)) await G.sendAs(t.createdByEmail, msg);
    else await mailTo(msg.to, msg.subject, msg.html);
    return 'sent';
  } catch (e) {
    return 'The mail could not be sent: ' + mailErr(e);
  }
}
// students a person may attach to a task: the owner any, a TM only their own
function trackerStudents(req) {
  const A = loadLatest();
  const out = [];
  const seen = new Set();
  for (const m of team()) {
    if (req.role !== 'owner' && m.name !== req.myTm) continue;
    for (const s of (A && A.students && A.students[M.lhName(m)]) || [])
      if (!seen.has(s.id) && seen.add(s.id)) out.push({ id: Number(s.id), name: String(s.name || '').replace(/\s+/g, ' ').trim(), grade: String(s.grade || ''), school: s.school || '', tm: m.name });
  }
  return out;
}
const clock = () => ({ today: istDate(), now: istNow().time.slice(0, 5) });
// Preview only: nothing is created here
app.post('/api/tracker/parse', (req, res) => {
  if (req.role !== 'owner' && req.role !== 'tm') return res.status(403).json({ error: 'Not allowed.' });
  const me = trackerMe(req);
  const people = trackerPeople().map((p) => {
    const m = team().find((x) => x.name === p.name) || {};
    return { name: p.name, owner: p.name === sender().name, aliases: [...new Set([p.name.split(' ')[0], m.lighthouseName, m.oldName].filter(Boolean))] };
  });
  try {
    res.json(parseTask(String((req.body && req.body.text) || ''), { ...clock(), people, students: trackerStudents(req), me: me.name, role: req.role }));
  } catch (e) {
    console.log('[task-parse]', e.message);
    res.status(500).json({ error: 'Could not read that. Fill the form by hand.' });
  }
});
// What the task popup shows: the students it is about, their Tutoring CRM pages and what is still unresolved
app.get('/api/tracker/task/:id', async (req, res) => {
  if (req.role !== 'owner' && req.role !== 'tm') return res.status(403).json({ error: 'Not allowed.' });
  const task = TeamTasks.load().find((x) => x.id === req.params.id);
  if (!task || !trackerSees(req, task)) return res.status(404).json({ error: 'Task not found. Reload the page.' });
  const A = loadLatest() || {};
  let list = (task.students || []).map((s) => ({ ...s, matched: 'attached' }));
  // older or hand-written tasks have no student attached: look for a name in the task text among the assignee's students
  if (!list.length && !task.auto) {
    const mine = trackerStudents(req);
    const theirs = mine.filter((s) => s.tm === task.assignee);
    const people = trackerPeople().map((p) => ({ name: p.name, aliases: [p.name.split(' ')[0]] }));
    const found = findStudents(task.title + '. ' + (task.details || ''), theirs.length ? theirs : mine, people, [task.assignee]);
    list = found.flatMap((g) => g.matches.map((m) => ({ id: m.id, name: m.name, grade: m.grade, school: m.school, tm: m.tm, matched: g.matches.length > 1 ? 'possible' : 'text' }))).slice(0, 6);
  }
  // the hub's own lists, read from today's board: negative feedback, NC-15 and classes still to be booked
  const rows = ((A.date && board('progress')) || {}).rows || [];
  const localFor = (crm) => {
    const out = { negfb: [], nc15: [], booking: [] };
    for (const row of rows)
      for (const [key, into, title] of [['negfb', 'negfb', 'Negative feedback'], ['nc15', 'nc15', 'Parent not connected'], ['ic2', 'booking', 'Improvement class to be booked'], ['eval', 'booking', 'Evaluation to be booked']])
        for (const it of (row.tasks[key] && row.tasks[key].items) || [])
          if (it.link === crm)
            out[into].push({ title, meta: (it.cells || []).slice(1).filter((c) => c !== '' && c != null).join(' · '), late: Boolean(it.flag), lateText: it.flag ? 'overdue' : '', link: it.taskLink || it.link });
    return out;
  };
  const today = istDate();
  const students = await Promise.all(
    list.slice(0, 4).map(async (s) => {
      const crm = M.stuLink(s.id);
      // a TM never gets the details of another TM's student
      if (!studentAllowed(req, s.id)) return { ...s, crm, restricted: true, groups: [] };
      const p = await StudentPending.pendingFor(s.id, today, localFor(crm));
      return { ...s, crm, restricted: false, groups: p.groups, error: p.error };
    })
  );
  res.json({ id: task.id, students, more: Math.max(0, list.length - 4), dataAt: A.fetchedAt || null });
});

app.get('/api/tracker', async (req, res) => {
  if (req.role !== 'owner' && req.role !== 'tm') return res.status(403).json({ error: 'Not allowed.' });
  const me = trackerMe(req);
  try {
    syncAutoTasks();
    // the page asks for completion mails itself; one still waiting after two minutes is sent here
    await mailAutoDone(baseUrl(req), 2 * 60 * 1000);
  } catch (e) {
    console.log('[auto-tasks]', e.message);
  }
  const rem = TaskRem.load();
  // pending counts per TM; a TM gets only their own
  const counts = {};
  try {
    const b = loadLatest() && board('progress');
    for (const row of (b && b.rows) || []) if (req.role === 'owner' || row.name === me.name) counts[row.name] = Object.fromEntries(AutoTasks.CATEGORIES.map((c) => [c.key, AutoTasks.snapshot(row, c.key).length]));
  } catch {}
  res.json({ mailsDue: TeamTasks.load().some((t) => t.needsDoneMail), now: clock().now, students: trackerStudents(req), categories: AutoTasks.CATEGORIES.map(({ key, label }) => ({ key, label })), counts, reminders: { enabled: rem.enabled, mode: rem.mode || 'twice', times: rem.times || [], lastRun: rem.lastRun || null }, today: istDate(), me: me.name, myEmail: me.email, role: req.role, people: trackerPeople().map((p) => ({ name: p.name, photo: p.photo })), tasks: TeamTasks.load().filter((t) => trackerSees(req, t)) });
});
app.post('/api/tracker', async (req, res) => {
  if (req.role !== 'owner' && req.role !== 'tm') return res.status(403).json({ error: 'Not allowed.' });
  const b = req.body || {};
  const me = trackerMe(req);
  try {
    if (b.action === 'create') {
      // one task per person, so each completes their own; every name is checked before anything is saved
      const names = [...new Set(Array.isArray(b.assignees) ? b.assignees : [b.assignee])].filter(Boolean);
      const people = names.map((n) => trackerPeople().find((p) => p.name === n));
      if (!people.length || people.some((p) => !p)) return res.status(400).json({ error: 'Choose a person from the team.' });
      const dueTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(b.dueTime || '') ? b.dueTime : '';
      if (b.dueTime && !dueTime) return res.status(400).json({ error: 'The time is not valid.' });
      if (dueTime && b.due === istDate() && dueTime < clock().now) return res.status(400).json({ error: 'That time has already passed today.' });
      const known = trackerStudents(req);
      const wanted = [...new Set((Array.isArray(b.students) ? b.students : []).map(Number).filter(Boolean))];
      const students = wanted.map((id) => known.find((s) => s.id === id));
      if (students.some((s) => !s)) return res.status(403).json({ error: req.role === 'owner' ? 'A selected student was not found.' : 'You can attach only your own students.' });
      const fields = (who) => ({ title: b.title, details: b.details, assignee: who.name, assigneeEmail: who.email, due: b.due, dueTime, students, priority: b.priority, by: me.name, byEmail: me.email });
      const skipped = [];
      let made;
      if (b.category) {
        const cat = AutoTasks.byKey(b.category);
        if (!cat) return res.status(400).json({ error: 'Unknown task type.' });
        // these carry student names, so a TM can set them only for themselves
        if (req.role !== 'owner' && people.some((p) => p.name !== req.myTm)) return res.status(403).json({ error: 'You can create predefined tasks only for yourself.' });
        // a full Lighthouse reload takes long: use the data already here unless it is old or this list failed in it
        let A = loadLatest();
        if (!A || Date.now() - new Date(A.fetchedAt).getTime() > 20 * 60 * 1000 || AutoTasks.unreliable(cat.key, A.errors)) {
          await refresh().catch(() => {});
          A = loadLatest();
        }
        if (!A || AutoTasks.unreliable(cat.key, A.errors)) return res.status(502).json({ error: 'Lighthouse did not answer for this list. Try again in a minute.' });
        const rows = board('progress').rows;
        const ready = [];
        for (const who of people) {
          const items = AutoTasks.snapshot(rows.find((r) => r.name === who.name), cat.key);
          if (items.length) ready.push([who, items]);
          else skipped.push(who.name.split(' ')[0]);
        }
        if (!ready.length) return res.status(400).json({ error: `Nothing is pending under ${cat.label} for ${skipped.join(', ')}.` });
        made = ready.map(([who, items]) => [who, TeamTasks.create({ ...fields(who), title: `${cat.label}: clear ${items.length} pending`, auto: { key: cat.key, label: cat.label, items, left: items.map((x) => x.id), checkedAt: null } }, istDate())]);
      } else made = people.map((who) => [who, TeamTasks.create(fields(who), istDate())]);
      // no mail to yourself
      const toMail = made.filter(([who]) => who.name !== me.name).map(([, t]) => t.id);
      for (const id of toMail) TeamTasks.update(id, (x) => (x.mail = 'sending'));
      return res.json({ ok: true, count: made.length, skipped, toMail });
    }
    if (b.action === 'mail') {
      // the task mails for what was just created, all at the same time; each is sent only once
      const wanted = new Set(Array.isArray(b.ids) ? b.ids.map(String) : []);
      const list = TeamTasks.load().filter((x) => wanted.has(x.id) && x.mail === 'sending' && (req.role === 'owner' || x.createdByEmail === me.email));
      for (const x of list) TeamTasks.update(x.id, (y) => (y.mail = 'queued'));
      const results = await Promise.all(list.map(async (x) => [x, await sendTaskMail(x, baseUrl(req))]));
      for (const [x, mail] of results) TeamTasks.update(x.id, (y) => (y.mail = mail));
      const failed = results.filter(([, m]) => m !== 'sent').map(([x, m]) => x.assignee + ': ' + m);
      return res.json({ ok: true, mailed: results.length - failed.length, failed });
    }
    // sends whatever completion mails are waiting (the page calls this after the board has already moved on)
    if (b.action === 'donemail') return res.json({ ok: true, ...(await mailAutoDone(baseUrl(req))) });
    const t = TeamTasks.load().find((x) => x.id === b.id);
    if (!t || !trackerSees(req, t)) return res.status(404).json({ error: 'Task not found. Reload the page.' });
    const mine = req.role === 'owner' || t.createdByEmail === me.email;
    if (b.action === 'done') {
      if (!TeamTasks.mayComplete(t, { role: req.role, name: me.name, email: me.email }))
        return res.status(403).json({ error: t.auto ? 'This task closes by itself once Lighthouse shows it cleared.' : 'Only the person it is assigned to can complete it.' });
      TeamTasks.complete(t.id, b.comment, me.name);
      TeamTasks.update(t.id, (x) => Object.assign(x, { needsDoneMail: true, doneMail: 'sending' }));
      return res.json({ ok: true });
    } else if (b.action === 'remark') {
      // anyone who can see the task may add a note
      TeamTasks.remark(t.id, b.text, me.name);
    } else if (b.action === 'edit') {
      if (!mine) return res.status(403).json({ error: 'Only the person who assigned it can change it.' });
      // checked before anything is saved; no plan means the task follows the team setting
      const plan = b.remind && b.remind.mode !== 'default' ? TaskRem.cleanPlan(b.remind, true) : null;
      TeamTasks.edit(t.id, b);
      if (b.remind) TeamTasks.update(t.id, (x) => (x.remind = plan));
    } else if (b.action === 'nudge') {
      if (!mine) return res.status(403).json({ error: 'Only the person who assigned it can do this.' });
      if (t.status !== 'open') return res.status(400).json({ error: 'This task is already completed.' });
      if (!t.assigneeEmail) return res.status(400).json({ error: 'No mail address is known for ' + t.assignee + '.' });
      const m = TaskRem.buildMail({ name: t.assignee, tasks: [t] }, istDate(), sender(), baseUrl(req), clock().now);
      try {
        await mailTo(t.assigneeEmail, m.subject, m.html);
      } catch (e) {
        return res.json({ ok: true, mail: 'The reminder could not be sent: ' + mailErr(e) });
      }
      return res.json({ ok: true, mail: 'sent' });
    } else if (b.action === 'reopen' || b.action === 'delete' || b.action === 'remind') {
      if (!mine) return res.status(403).json({ error: 'Only the person who assigned it can do this.' });
      if (b.action === 'reopen') TeamTasks.reopen(t.id);
      else if (b.action === 'delete') TeamTasks.remove(t.id);
      else {
        const mail = await sendTaskMail(t, baseUrl(req));
        TeamTasks.update(t.id, (x) => (x.mail = mail));
        return res.json({ ok: true, mail });
      }
    } else return res.status(400).json({ error: 'Unknown action.' });
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// One student, for the PTM detail panel: hub profile, open tasks and all their PTMs.
app.get('/api/ptm/student/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ error: 'Unknown student.' });
  const A = loadLatest() || {};
  let student = null;
  let tmLh = '';
  for (const [lh, list] of Object.entries(A.students || {})) {
    const s = (list || []).find((x) => Number(x.id) === id);
    if (s) {
      student = s;
      tmLh = lh;
      break;
    }
  }
  const tmName = (team().find((m) => (m.lighthouseName || m.name) === tmLh) || {}).name || tmLh;
  if (req.role !== 'owner' && !(req.role === 'tm' && student && tmName === req.myTm)) return res.status(403).json({ error: 'You can only open your own students.' });
  // Open tasks on this student today, from the same board the mails use.
  const tasks = [];
  const b = board();
  const link = M.stuLink(id);
  for (const r of (b && b.rows) || [])
    for (const t of M.TASKS) {
      const s = r.tasks[t.key];
      for (const it of (s && s.items) || []) if (it.link === link) tasks.push({ task: t.label, icon: t.icon, cols: t.cols, cells: it.cells, flag: Boolean(it.flag), link: it.taskLink || it.link, tm: r.name });
    }
  let ptms = [];
  let error = '';
  try {
    ptms = await studentPtms(id);
  } catch (e) {
    error = e.message;
  }
  // Parent time is only in the team history; add it where we have it.
  const seen = new Map([...ptmRanges.values(), ptmCache].flatMap((r) => (r && r.data) || []).map((m) => [m.id, m]));
  ptms = ptms
    .map((m) => {
      const h = seen.get(m.id);
      return { ...m, parentMinutes: h ? h.parentMinutes : null, parentJoined: h ? h.parentJoined : null, with: h ? h.with : [], recording: h ? h.recording : false };
    })
    .sort((a, b) => String(b.start).localeCompare(String(a.start)));
  let parents = [];
  try {
    parents = parentsFor(req.role, (await Parents.ensure([id]))[id] || [], req);
  } catch (e) {
    error = error || e.message;
  }
  res.json({ id, tm: tmName, student, tasks, ptms, parents, error, crm: link });
});

// A student's passcode, only when asked for that one student (the All students page has a Show button).
// The owner may open any; a TM only the students on their own list; viewers none.
// the students whose passcodes this person may see: the owner all of the team's, a TM their own, others none
function passcodeIds(req) {
  const A = loadLatest() || {};
  if (req.role === 'owner') return new Set(Object.values(A.students || {}).flat().map((s) => Number(s.id)));
  if (req.role !== 'tm' || !req.myTm) return new Set();
  const tmLh = (team().find((m) => m.name === req.myTm) || {}).lighthouseName || req.myTm;
  return new Set(((A.students || {})[tmLh] || []).map((s) => Number(s.id)));
}
// Every passcode this person may see, as saved by the last refresh (the pages show them without a click)
app.get('/api/passcodes', (req, res) => {
  const ids = passcodeIds(req);
  if (!ids.size) return res.json({ codes: {} });
  const all = loadPasscodes();
  res.json({ codes: Object.fromEntries(Object.entries(all).filter(([id]) => ids.has(Number(id)))) });
});
app.get('/api/student-passcode/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ error: 'Unknown student.' });
  if (!passcodeIds(req).has(id)) return res.status(403).json({ error: 'You can only see passcodes of your own students.' });
  const saved = loadPasscodes()[id];
  if (saved) return res.json({ passcode: saved });
  try {
    res.json({ passcode: await studentPasscode(id) });
  } catch (e) {
    console.log('[passcode] could not read one passcode:', e.message.split(':')[0]);
    res.status(502).json({ error: 'Lighthouse did not give the passcode. ' + e.message });
  }
});

// The recording of one PTM. Lighthouse's links expire quickly, so a fresh one is asked for each time it is clicked.
// The owner may open any; a TM only the meetings they hosted; viewers none.
app.get('/api/ptm/recording/:id', async (req, res) => {
  const id = String(req.params.id || '');
  const m = [...ptmRanges.values(), ptmCache].flatMap((r) => (r && r.data) || []).find((x) => String(x.id) === id);
  if (!m || !m.slotId) return res.status(404).json({ error: 'No recording was found for this meeting.' });
  const host = tmOfHost(m.host);
  if (req.role !== 'owner' && !(req.role === 'tm' && host && host.name === req.myTm)) return res.status(403).json({ error: 'You can only open recordings of your own meetings.' });
  try {
    const r = await ptmRecordings(m.slotId);
    if (!r.ready) return res.status(409).json({ error: 'The recording is not ready yet. Try again in a few minutes.' });
    res.json({ links: r.links });
  } catch (e) {
    console.log('[ptm-recording]', e.message);
    res.status(502).json({ error: 'Lighthouse did not give the recording link. ' + e.message });
  }
});

// ---------- Create PTM report (4 steps, run one after another by the browser) ----------
const PR = require('./lib/ptmReport');
const reportStep = (fn) => async (req, res) => {
  try {
    res.json(await fn(req.body || {}));
  } catch (e) {
    console.log('[ptm-report]', e.message);
    res.status(500).json({ error: e.message });
  }
};
app.post('/api/ptm-report/gather', reportStep((b) => PR.gather(b.studentId, loadLatest(), b.window)));
app.post('/api/ptm-report/read', reportStep((b) => PR.read(b.item, b.kind, b.tag)));
app.post('/api/ptm-report/write', reportStep((b) => PR.write(b.ctx, b.monthlyText, b.candidates || [], b.month, b.chapters || [])));
const REPORTS_DIR = () => path.join(dataDir(), 'reports');
const repIndex = () => readJson(path.join(REPORTS_DIR(), 'index.json'), {});
const studentAllowed = (req, studentId) => {
  if (req.role === 'owner') return true;
  if (req.role !== 'tm') return false;
  const A = loadLatest() || {};
  const m = team().find((x) => x.name === req.myTm);
  return Boolean(m && ((A.students && A.students[M.lhName(m)]) || []).some((s) => Number(s.id) === Number(studentId)));
};
app.post('/api/ptm-report/publish', async (req, res) => {
  try {
    const b = req.body || {};
    const out = await PR.publish(b.ctx, b.plan, b.photos || {}, b.month, b.drive === false ? null : b.folder || loadConfig().reportFolder);
    // keep a copy in the platform, newest first, five per student
    const sid = String((b.ctx && b.ctx.student && b.ctx.student.id) || '');
    if (sid && out.pdf) {
      // the PDF took a while: take in reports other TMs saved meanwhile, or writing the list back would drop them
      await persist.pull().catch((e) => console.log(`[persist] ${e.message}`));
      fs.mkdirSync(REPORTS_DIR(), { recursive: true });
      const idx = repIndex();
      const id = `${sid}-${Date.now()}`;
      fs.writeFileSync(path.join(REPORTS_DIR(), id + '.pdf'), Buffer.from(out.pdf, 'base64'));
      const list = [{ id, name: out.name, month: b.month, window: (b.ctx && b.ctx.window) || '30', at: new Date().toISOString(), by: req.user || 'this PC', bytes: out.bytes }, ...(idx[sid] || [])];
      for (const old of list.slice(5)) await persist.forget('reports/' + old.id + '.pdf').catch(() => {});
      idx[sid] = list.slice(0, 5);
      writeJson(path.join(REPORTS_DIR(), 'index.json'), idx);
      out.saved = { id, url: '/api/reports/file/' + id };
    }
    res.json(out);
  } catch (e) {
    console.log('[ptm-report]', e.message);
    res.status(500).json({ error: e.message });
  }
});
app.get('/api/reports/file/:id', async (req, res) => {
  const id = String(req.params.id).replace(/[^0-9-]/g, '');
  const sid = id.split('-')[0];
  const find = () => (repIndex()[sid] || []).find((r) => r.id === id);
  let rec = find();
  if (!rec) {
    // saved a moment ago through another server: this one's list can be up to a minute old
    try {
      await persist.pull();
    } catch (e) {
      return res.status(503).json({ error: e.message });
    }
    rec = find();
  }
  if (!rec || !studentAllowed(req, sid)) return res.status(404).json({ error: 'Report not found.' });
  const f = path.join(REPORTS_DIR(), id + '.pdf');
  try {
    await persist.ensure('reports/' + id + '.pdf'); // report PDFs are downloaded only when opened
  } catch (e) {
    return res.status(503).json({ error: e.message });
  }
  if (!fs.existsSync(f)) return res.status(404).json({ error: 'Report not found.' });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${req.query.dl ? 'attachment' : 'inline'}; filename="${rec.name.replace(/[^\w .-]/g, '')}"`);
  res.send(fs.readFileSync(f));
});

// Paper Analysis: uploads from the TMs, reports made on the owner's PC (lib/paperRoutes.js)
// Who has the Paper Analysis tab: the main team (its owners and TMs), another team's senior TM but not that team's TMs,
// and the approved people named in teams.json ("papers").
const papersOK = (req) =>
  req.role === 'owner' ||
  (req.role === 'tm' && teamId() === MAIN) ||
  (req.role === 'viewer' && (teamCfg().papers || []).some((e) => String(e).toLowerCase() === String(req.user || '').toLowerCase()));
const PaperMail = require('./lib/paperMail');
require('./lib/paperRoutes')(app, {
  allowed: papersOK,
  teams: () => TEAMS().map((t) => t.id),
  mailsOff: () => teamPaused(),
  studentAllowed,
  findStudent: (id) => {
    const A = loadLatest() || {};
    for (const m of team()) {
      const s = ((A.students && A.students[M.lhName(m)]) || []).find((x) => Number(x.id) === Number(id));
      if (s) return { id: Number(s.id), name: s.name, grade: s.grade, school: s.school, tm: m.name };
    }
    return null;
  },
  pcKeyOk: (key) => {
    try {
      return Boolean(key) && keyHash(key) === JSON.parse(fs.readFileSync(RENEWAL_KEY_FILE, 'utf8')).hash;
    } catch {
      return false;
    }
  },
  ownerName: () => ownerEmail() || 'this PC',
  // the finished report goes to the student's TM, with the STM (owner) in To as well
  notify: async (job, pdf) => {
    if (teamPaused()) {
      // Roshan's one exception to the pause (26 Dec 2026): to that team's senior TM and the owner, from the main team's mailbox
      const owner = teamCfg().owner;
      return inTeam(MAIN, async () => {
        const m = PaperMail.buildForStm(job, pdf, { owner, main: ownerEmail() || senderAddr(), url: APP_URL(), sender: sender() });
        if (!m) throw new Error('No mail address to send to.');
        await sendCc(m);
        return [].concat(m.to);
      });
    }
    const m = PaperMail.build(job, pdf, { team: team(), stm: ownerEmail() || senderAddr(), url: APP_URL(), sender: sender() });
    if (!m) throw new Error('No mail address to send to.');
    await sendCc(m);
    return [].concat(m.to, m.cc);
  },
  // a paper that could not be analysed: the TM is told what to fix (the STM in To as well)
  notifyFailed: async (job) => {
    const m = PaperMail.buildFailed(job, { team: team(), stm: ownerEmail() || senderAddr(), url: APP_URL(), sender: sender() });
    if (!m) throw new Error('No mail address to send to.');
    await sendCc(m);
    return [].concat(m.to, m.cc);
  },
});

// Automatic PTM reports (lib/ptmNotes.js): the owner's PC asks for finished PTMs with a recording, transcribes them,
// and sends back the report; the hub saves it as the remark and mails it to the meeting's TM from the owner's mailbox.
const PtmNotes = require('./lib/ptmNotes');
const pcKey = (key) => {
  try {
    return Boolean(key) && keyHash(key) === JSON.parse(fs.readFileSync(RENEWAL_KEY_FILE, 'utf8')).hash;
  } catch {
    return false;
  }
};
const tmOfHost = (host) => team().find((x) => [x.name, x.lighthouseName, x.oldName].some((n) => n && n.toLowerCase() === String(host || '').toLowerCase())) || null;
async function ptmNoteMeetings() {
  const today = istNow().date;
  return (await ptmMeetings(PtmNotes.FROM > addDays(today, -7) ? PtmNotes.FROM : addDays(today, -7), today)).filter((m) => tmOfHost(m.host));
}
// Chrome feed for a team the hub cannot read itself (tools/feed/feed.js runs in that senior TM's Lighthouse tab).
// Each round the browser sends Lighthouse answers; the hub builds the team's data from them and answers with the
// paths it still needs. When nothing is missing, the data is saved like a normal refresh.
const FEED_ORIGIN = 'https://lighthouse.uprio.com';
// the raw Lighthouse fields slimStudent reads (kept under their own names, as it runs again when the data is built)
const STUDENT_KEYS = [...new Set([...slimStudent.toString().matchAll(/\bs\.(\w+)/g)].map((m) => m[1]))];
const rawStudent = (st) => Object.fromEntries(STUDENT_KEYS.filter((k) => st && st[k] !== undefined).map((k) => [k, st[k]]));
const feedRel = () => path.relative(DATA, path.join(dataDir(), 'feed-cache.json')).split(path.sep).join('/');
// What the Chrome feed saved for the team's PTMs and lecture check, so the PTM tab, the PTM remark reminders and
// the 3 PM lecture mail work for that team between feeds (lib/lighthouse.js answers from it, never with another login).
const SNAP_FILE = () => path.join(dataDir(), 'feed-snapshot.json');
const snapCache = new Map();
useAuth(
  () => (teamId() === MAIN ? null : liveAuth() || false),
  () => {
    const a = teamAuth();
    if (a && a.auth && !a.refused) writeJson(TEAM_AUTH(), { ...a, refused: new Date().toISOString() });
  }
);
useSnapshot(() => {
  if (!fedByChrome()) return null;
  const f = SNAP_FILE();
  let t = 0;
  try {
    t = fs.statSync(f).mtimeMs;
  } catch {
    return { answers: {}, who: teamCfg().stm };
  }
  const c = snapCache.get(f);
  if (c && c.t === t) return c.v;
  const v = { ...readJson(f, { answers: {} }), who: teamCfg().stm };
  snapCache.set(f, { t, v });
  return v;
});
// the Lighthouse reads, besides the dashboard, that a Chrome-fed team needs: 45 days of PTMs and today's lecture check
async function feedExtras() {
  const d = istDate();
  await Promise.allSettled([ptmMeetings(addDays(d, -45), d), lectureMail()]);
  // fresh recording links (they last 30 minutes) for the PTMs waiting for a report, only once her mailbox is connected
  if (G.account()) {
    const jobs = await ptmNoteMeetings().then((list) => PtmNotes.queue(list, PtmNotes.load())).catch(() => []);
    await Promise.allSettled(jobs.slice(0, 4).map((m) => ptmRecordings(m.slotId)));
  }
}
const SNAP_SKIP = /^(student-learning\?|students\/\d+\/send-passcode)/;
// A short-lived upload code for one team, so a browser script never holds the hub key: team.expiry.signature,
// signed with the stored key hash. Made on this PC with the key; checked here without any saved state.
const uploadSig = (team, exp) => {
  const h = JSON.parse(fs.readFileSync(RENEWAL_KEY_FILE, 'utf8')).hash;
  return require('crypto').createHmac('sha256', h).update(team + '.' + exp).digest('hex');
};
const uploadOk = (tok, team) => {
  try {
    const [t, exp, sig] = String(tok || '').split('.');
    if (t !== team || !(Number(exp) > Date.now())) return false;
    const want = uploadSig(t, exp);
    return sig.length === want.length && require('crypto').timingSafeEqual(Buffer.from(sig), Buffer.from(want));
  } catch {
    return false;
  }
};
app.post('/api/cron/upload-code', express.text({ type: '*/*', limit: '10kb' }), (req, res) => {
  let b;
  try {
    b = JSON.parse(typeof req.body === 'string' ? req.body : '{}');
  } catch {
    return res.status(400).json({ error: 'Send JSON.' });
  }
  if (!pcKey(b.key)) return res.status(403).json({ error: 'Wrong key.' });
  const team = String(b.team || '');
  if (!TEAMS().some((t) => t.id === team)) return res.status(400).json({ error: 'Unknown team.' });
  const exp = Date.now() + 20 * 60 * 1000;
  res.json({ code: team + '.' + exp + '.' + uploadSig(team, exp), until: new Date(exp).toISOString() });
});
app.options('/api/cron/tutor-health-push', (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', FEED_ORIGIN);
  res.setHeader('Access-Control-Allow-Methods', 'POST');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.sendStatus(204);
});
app.post('/api/cron/tutor-health-push', express.text({ type: '*/*', limit: '4mb' }), (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', FEED_ORIGIN);
  let b, raw;
  try {
    b = JSON.parse(typeof req.body === 'string' ? req.body : '');
    raw = JSON.parse(require('zlib').gunzipSync(Buffer.from(String(b.gz || ''), 'base64')).toString('utf8'));
  } catch {
    return res.status(400).json({ error: 'Send {team, code, gz} as text.' });
  }
  const team = String(b.team || '');
  if (team === MAIN) return res.status(400).json({ error: 'The main team reads tutor health live.' });
  if (!TEAMS().some((t) => t.id === team)) return res.status(400).json({ error: 'Unknown team.' });
  if (!uploadOk(b.code, team) && !pcKey(b.key)) return res.status(403).json({ error: 'Wrong or expired upload code.' });
  const docs = Array.isArray(raw.summary) ? raw.summary.filter((d) => d && d.tutorId) : [];
  if (!docs.length) return res.status(400).json({ error: 'No tutors in the upload.' });
  const details = {};
  for (const [id, d] of Object.entries(raw.details || {})) if (d && d.tutorId) details[String(id)] = TutorHealth.detailFrom(d, (raw.remarks || {})[id]);
  const out = { at: new Date().toISOString(), by: String(b.who || ''), overview: raw.overview || null, rows: docs.map(TutorHealth.slim), details };
  inTeam(team, () => {
    fs.mkdirSync(dataDir(), { recursive: true });
    fs.writeFileSync(HEALTH_FILE(), JSON.stringify(out));
  });
  res.json({ ok: true, team, tutors: out.rows.length, details: Object.keys(details).length });
});
app.options('/api/cron/feed', (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', FEED_ORIGIN);
  res.setHeader('Access-Control-Allow-Methods', 'POST');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.sendStatus(204);
});
app.post('/api/cron/feed', express.text({ type: '*/*', limit: '4mb' }), async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', FEED_ORIGIN);
  let b;
  try {
    b = JSON.parse(typeof req.body === 'string' ? req.body : '');
  } catch {
    return res.status(400).json({ error: 'Send JSON as text.' });
  }
  if (!pcKey(b.key)) return res.status(403).json({ error: 'Wrong key.' });
  // big answers arrive gzipped (base64), so a TM's 5 MB student list fits in one upload
  if (b.gz) {
    try {
      b.answers = JSON.parse(require('zlib').gunzipSync(Buffer.from(String(b.gz), 'base64')).toString('utf8'));
    } catch {
      return res.status(400).json({ error: 'The packed answers could not be read.' });
    }
  }
  const cfg = TEAMS().find((t) => t.id === b.team && t.feed === 'browser');
  if (!cfg) return res.status(400).json({ error: 'No such Chrome-fed team.' });
  // the senior TM's own login must be the one sending (never another team's Lighthouse window)
  if (cfg.owner && String(b.who || '').toLowerCase() !== String(cfg.owner).toLowerCase()) return res.status(409).json({ error: `This Chrome window is not signed in as ${cfg.owner}.` });
  try {
    const out = await inTeam(cfg.id, async () => {
      const rel = feedRel();
      const file = path.join(DATA, rel);
      if (!b.start) await persist.ensure(rel);
      const answers = b.start ? {} : readJson(file, {});
      for (const [k, v] of Object.entries(b.answers || {})) {
        if (typeof k !== 'string' || k.length >= 600) continue;
        // keep only what the hub uses of each student (the raw list is several MB per TM)
        // a read that failed on the network is asked for again in the next round
        if (v && v.__status === 599) {
          delete answers[k];
          continue;
        }
        if (/^student-learning\?tmId=/.test(k) && v && v.data && Array.isArray(v.data.students)) answers[k] = { data: { students: v.data.students.map(rawStudent) } };
        else answers[k] = v;
      }
      writeJson(file, answers);
      if (b.more) return { ok: true, held: Object.keys(answers).length };
      const before = fs.existsSync(path.join(dataDir(), 'latest.json')) ? fs.readFileSync(path.join(dataDir(), 'latest.json')) : null;
      feedBegin(answers);
      let A = null;
      let err = null;
      try {
        A = await fetchAll(team());
      } catch (e) {
        err = e;
      }
      await feedExtras();
      const missing = feedEnd();
      if (missing.length || !A) {
        // not complete yet: keep the last full data
        if (before) fs.writeFileSync(path.join(dataDir(), 'latest.json'), before);
        if (!missing.length) throw err || new Error('The data could not be built.');
        return { ok: true, missing };
      }
      refreshErrors.delete(cfg.id);
      const c = loadConfig();
      M.recordHistory(A.date, M.build(A, team(), c, M.slotNow(c)).rows);
      if (A.date === istNow().date) M.ensureBaseline(A, team());
      writeJson(SNAP_FILE(), { at: new Date().toISOString(), answers: Object.fromEntries(Object.entries(answers).filter(([k]) => !SNAP_SKIP.test(k))) });
      await persist.forget(rel);
      return { ok: true, done: true, build: 'extras', at: A.fetchedAt, students: Object.values(A.students || {}).reduce((n, l) => n + l.length, 0), errors: A.errors };
    });
    res.json(out);
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

function ptmSchoolOf(id) {
  const A = loadLatest() || {};
  for (const t of team()) {
    const s = ((A.students && A.students[M.lhName(t)]) || []).find((x) => Number(x.id) === Number(id));
    if (s) return s.school || '';
  }
  return '';
}
app.post('/api/cron/ptm-notes', express.text({ type: 'text/plain', limit: '1mb' }), async (req, res) => {
  let b;
  try {
    b = JSON.parse(typeof req.body === 'string' ? req.body : '');
  } catch {
    return res.status(400).json({ error: 'Send JSON as text.' });
  }
  if (!pcKey(b.key)) return res.status(403).json({ error: 'Wrong key.' });
  // each team's PTMs in its own data, mailed from its own mailbox ("main" when no team is named)
  const pt = TEAMS().find((t) => t.id === (b.team || MAIN));
  if (!pt) return res.status(400).json({ error: 'No such team.' });
  if (pt.id !== MAIN && b.action === 'list' && !inTeam(pt.id, () => G.account())) return res.json({ jobs: [], note: `${pt.owner || 'The senior TM'} has not connected the mailbox yet.` });
  return inTeam(pt.id, () => ptmNotesAction(b, res));
});
async function ptmNotesAction(b, res) {
  try {
    if (b.action === 'list') {
      const jobs = PtmNotes.queue(await ptmNoteMeetings(), PtmNotes.load());
      // invitees are not listed: Lighthouse keeps no join record for them, so whether the STM joined is read from the transcript
      return res.json({ jobs: jobs.map((m) => ({ id: m.id, studentId: m.studentId, student: m.student, school: ptmSchoolOf(m.studentId), tm: tmOfHost(m.host).name, date: m.date, slot: m.slot, minutes: m.parentMinutes, agenda: m.agenda })) });
    }
    // read-only: one day's PTMs with what happened to each report (for checking what was never mailed)
    if (b.action === 'day') {
      const day = /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : istNow().date;
      const db = PtmNotes.load();
      const rem = Remarks.load();
      const list = (await ptmNoteMeetings()).filter((m) => String(m.date) === day);
      return res.json({ day, meetings: list.map((m) => { const n = db[m.id] || {}; return { id: m.id, studentId: m.studentId, student: m.student, school: ptmSchoolOf(m.studentId), tm: tmOfHost(m.host).name, date: m.date, slot: m.slot, minutes: m.parentMinutes, agenda: m.agenda, status: m.status, recording: Boolean(m.recording), parentJoined: Boolean(m.parentJoined), note: n.status || '', tries: n.tries || 0, error: n.error || '', mail: n.mail || null, remarkBy: (rem[m.id] && rem[m.id].by) || '' }; }) });
    }
    const m = (await ptmNoteMeetings()).find((x) => x.id === String(b.id || ''));
    if (!m) return res.status(404).json({ error: 'No such PTM.' });
    if (b.action === 'recordings') {
      if (fedByChrome()) {
        const at = Date.parse(readJson(SNAP_FILE(), {}).at || 0) || 0;
        const wait = (why) => res.status(409).json({ error: why + ' The next Chrome refresh (every 30 minutes) fetches it.' });
        if (Date.now() - at > 25 * 60000) return wait('The recording link is older than 25 minutes.');
        let r;
        try {
          r = await ptmRecordings(m.slotId);
        } catch {
          return wait('The recording link is not in the Chrome data yet.');
        }
        if (!r.ready) return res.status(409).json({ error: 'The recording is not ready yet.' });
        return res.json({ links: r.links });
      }
      const r = await ptmRecordings(m.slotId);
      if (!r.ready) return res.status(409).json({ error: 'The recording is not ready yet.' });
      return res.json({ links: r.links });
    }
    const note = PtmNotes.load()[m.id];
    if (b.action === 'info') {
      return res.json({ id: m.id, studentId: m.studentId, student: m.student, school: ptmSchoolOf(m.studentId), tm: tmOfHost(m.host).name, date: m.date, slot: m.slot, minutes: m.parentMinutes, agenda: m.agenda });
    }
    // a corrected report for a PTM already done: mailed again to the TM with the STM in CC; the remark is replaced
    // only while it is still the automatic one. Each correction (its "fix" id) is sent once.
    if (b.action === 'resend') {
      if (!note || note.status !== 'done') return res.status(409).json({ error: 'Only a finished PTM report can be corrected.' });
      const fix = String(b.fix || '').slice(0, 40);
      if (!fix) return res.status(400).json({ error: 'Give the correction an id.' });
      const prev = (note.resent || []).find((x) => x.fix === fix);
      if (prev) return res.json({ ok: true, mail: prev.mail, again: true });
      const remark = String(b.remark || '').trim().slice(0, 2000);
      const text = String(b.text || '').trim().slice(0, 12000);
      if (!remark || !text) return res.status(400).json({ error: 'The report is empty.' });
      const tm = tmOfHost(m.host);
      const cur = Remarks.load()[m.id];
      const auto = !cur || cur.by === 'Auto (PTM recording)';
      if (auto) Remarks.set(m.id, remark, 'Auto (PTM recording)', { student: m.student, tm: tm.name });
      PtmNotes.update(m.id, (n) => Object.assign(n, { resent: [...(n.resent || []), { fix, at: new Date().toISOString(), mail: { sent: false, error: 'sending' } }] }));
      await persist.push(); // recorded before sending, so a repeated call can never send it twice
      let mail;
      try {
        const check = (Array.isArray(b.check) ? b.check : []).map((c) => String(c).slice(0, 200)).slice(0, 3);
        const stm = String(ownerEmail() || senderAddr() || '').trim().toLowerCase();
        const msg = PtmNotes.mail({ tm, student: m.student, studentId: m.studentId, date: m.date, subject: String(b.subject || '').slice(0, 200), text, check, sender: sender(), corrected: true });
        if (!msg.to) throw new Error('The TM has no mail address in the team list.');
        if (stm && stm !== msg.to) msg.to = [msg.to, stm]; // the owner is in To as well (owner's ask, 18 Dec)
        await sendCc(msg);
        mail = { sent: true, to: msg.to, cc: msg.cc, at: new Date().toISOString() };
      } catch (e) {
        mail = { sent: false, error: String(e.message || e).slice(0, 200) };
      }
      PtmNotes.update(m.id, (n) => Object.assign(n, { resent: (n.resent || []).map((x) => (x.fix === fix ? { ...x, mail } : x)) }));
      return res.json({ ok: true, mail, remarkReplaced: auto });
    }
    if (b.action === 'done') {
      if (note && note.status === 'done') return res.json({ ok: true, mail: note.mail || null }); // sent again after a lost reply
      const remark = String(b.remark || '').trim().slice(0, 2000);
      const text = String(b.text || '').trim().slice(0, 12000);
      const subject = String(b.subject || '').trim().slice(0, 200) || `PTM Discussion & Action Plan: ${m.student}, ${m.date}`;
      if (!remark || !text) return res.status(400).json({ error: 'The report is empty.' });
      const tm = tmOfHost(m.host);
      // a remark the TM wrote by hand is kept; the automatic one only fills an empty slot
      const had = Remarks.load()[m.id];
      if (!had) Remarks.set(m.id, remark, 'Auto (PTM recording)', { student: m.student, tm: tm.name });
      PtmNotes.update(m.id, (n) => Object.assign(n, { status: 'done', at: new Date().toISOString(), student: m.student, tm: tm.name }));
      await persist.push(); // saved as done before sending, so a repeated call can never send it twice
      let mail;
      try {
        const check = (Array.isArray(b.check) ? b.check : []).map((c) => String(c).slice(0, 200)).slice(0, 3);
        const msg = PtmNotes.mail({ tm, student: m.student, studentId: m.studentId, date: m.date, subject, text, check, sender: sender() });
        if (!msg.to) throw new Error('The TM has no mail address in the team list.');
        // the owner (STM) is in To with the TM
        const stm = String(ownerEmail() || senderAddr() || '').trim().toLowerCase();
        if (stm && stm !== msg.to) msg.to = [msg.to, stm];
        await sendCc(msg);
        mail = { sent: true, to: msg.to, at: new Date().toISOString() };
      } catch (e) {
        mail = { sent: false, error: String(e.message || e).slice(0, 200) };
      }
      PtmNotes.update(m.id, (n) => Object.assign(n, { mail, remarkKept: Boolean(had) }));
      return res.json({ ok: true, mail, remarkKept: Boolean(had) });
    }
    if (b.action === 'fail') {
      const n = PtmNotes.update(m.id, (x) => Object.assign(x, { tries: (x.tries || 0) + 1, note: String(b.note || '').slice(0, 300), at: new Date().toISOString() }));
      return res.json({ ok: true, tries: n.tries, givenUp: n.tries >= PtmNotes.MAX_TRIES });
    }
    res.status(400).json({ error: 'Unknown action.' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}

// Renewals: the Vantage "Renewal Discussion" list (snapshot). A TM sees only their own students.
const RENEWALS_FILE = () => path.join(dataDir(), 'renewal-list.json');
const loadRenewals = Renew.load;
// A Vantage push says which team it is for ("main" when it does not); the rows' senior TM must match that team.
const pushTeam = (b) => TEAMS().find((t) => t.id === (b.team || MAIN)) || null;
const pushStm = (cfg) => (cfg.id === MAIN ? process.env.RENEWALS_STM || 'Roshan' : String(cfg.stm || cfg.name).split(' ')[0]);
// the list's TM names, as the hub spells them
function renewalTm() {
  const tms = team();
  return (n) => {
    const x = tms.find((m) => [m.name, m.lighthouseName, m.oldName].some((v) => v && v.toLowerCase() === String(n).toLowerCase()));
    return x ? x.name : n;
  };
}
// Who has renewed, so the pages can say it beside every student name. A TM gets only their own students.
app.get('/api/renewal-status', (req, res) => {
  if (req.role !== 'owner' && req.role !== 'tm') return res.status(403).json({ error: 'Not allowed.' });
  const d = loadRenewals();
  const marks = Renew.marks(d);
  if (req.role === 'tm') {
    const tmOf = renewalTm();
    for (const r of (d && d.rows) || []) if (tmOf(r.tm) !== req.myTm) delete marks[String(r.id)];
  }
  res.json({ cycle: Renew.cycleName(d), at: d ? d.at : null, marks });
});
// PTMs of the last 30 days (same window as All students), one summary per student: done / parent no-show / not marked / scheduled / none.
async function renewalPtms() {
  const today = istDate();
  const from = addDays(today, -29);
  const key = `ren|${from}|${today}`;
  let hit = ptmRanges.get(key);
  const loadIt = async () => {
    const h = { at: Date.now(), key, data: await ptmMeetings(from, today) };
    DiskCache.put('ptm-renewals30', h.data);
    ptmRanges.set(key, h);
    if (ptmRanges.size > 12) ptmRanges.delete(ptmRanges.keys().next().value);
    return h;
  };
  if (!hit) {
    const saved = DiskCache.get('ptm-renewals30'); // a fresh server answers from the last copy
    if (saved) ptmRanges.set(key, (hit = { at: saved.at, key, data: saved.data }));
  }
  if (!hit) hit = await loadIt();
  else if (Date.now() - hit.at > 3 * 60 * 1000 && !hit.busy) {
    hit.busy = true; // the saved list is used at once; a fresh one is ready for the next view
    loadIt().catch(() => (hit.busy = false));
  }
  const remarks = Remarks.load();
  const stateOf = (m) => {
    if (m.status !== 'scheduled') return m.status;
    const now = Date.now();
    return new Date(m.start) > now ? 'upcoming' : new Date(m.end) > now ? 'live' : 'unmarked';
  };
  const rank = ['completed', 'no_show', 'unmarked', 'live', 'upcoming', 'cancelled'];
  const by = new Map();
  for (const m of ManualPtm.overlay(hit.data, from, today)) {
    const l = by.get(String(m.studentId)) || [];
    l.push(m);
    by.set(String(m.studentId), l);
  }
  const out = new Map();
  for (const [sid, list] of by) {
    const ordered = list.slice().sort((a, b) => rank.indexOf(stateOf(a)) - rank.indexOf(stateOf(b)) || String(b.start).localeCompare(String(a.start)));
    const rep = ordered[0];
    const withRemark = list.find((m) => remarks[m.id]);
    out.set(sid, {
      id: rep.id,
      state: stateOf(rep),
      status: rep.status,
      start: rep.start,
      end: rep.end,
      date: rep.date,
      count: list.length,
      minutes: list.filter((m) => m.status === 'completed').reduce((s, m) => s + (m.parentMinutes || 0), 0),
      remark: remarks[rep.id] || (withRemark ? remarks[withRemark.id] : null) || null,
    });
  }
  return { map: out, from, to: today };
}
app.get('/api/renewals', async (req, res) => {
  if (req.role !== 'owner' && req.role !== 'tm') return res.status(403).json({ error: 'Not allowed.' });
  const cur = loadRenewals();
  if (!cur) return res.status(404).json({ error: 'No renewal data loaded yet.' });
  // the current month's list is kept as its own copy too, so it stays when the next month's list arrives
  const curKey = Renew.monthKey(cur);
  if (curKey && !Renew.loadMonth(curKey)) Renew.keepMonth(cur);
  const want = String(req.query.month || '');
  const d = want && want !== curKey ? Renew.loadMonth(want) : cur;
  if (!d) return res.status(404).json({ error: 'No renewal list for that month.' });
  const month = Renew.monthKey(d);
  let ptm = null;
  let ptmError = '';
  try {
    ptm = await renewalPtms();
  } catch (e) {
    ptmError = e.message;
  }
  const tmOf = renewalTm();
  const marks = Renew.marks(d);
  // last connected parent call with its length; older ones fall back to Lighthouse's "last contact" time (no length)
  const calls = LastCalls.instant();
  const contact = {};
  const A = loadLatest();
  for (const list of Object.values((A && A.students) || {})) for (const x of list || []) if (x.lastContact) contact[String(x.id)] = x.lastContact;
  const callOf = (id) => {
    const c = calls && calls[id];
    if (c) return { at: c.at, seconds: c.seconds, incoming: c.incoming, src: 'call' };
    return contact[String(id)] ? { at: contact[String(id)], seconds: null, incoming: null, src: 'contact' } : null;
  };
  let rows = d.rows.map((r) => ({ ...r, tm: tmOf(r.tm), renew: marks[String(r.id)] || '', lastCall: callOf(r.id), ptm: ptm ? (ptm.map.get(String(r.id)) || null) : undefined }));
  if (req.role === 'tm') rows = rows.filter((r) => r.tm === req.myTm);
  res.json({ at: d.at, source: d.source, month, monthName: Renew.monthName(month), current: month === curKey, months: Renew.months(cur), due: (rows[0] || {}).due || '', team: [...new Set(rows.map((r) => r.tm))].sort(), ptmFrom: ptm && ptm.from, ptmTo: ptm && ptm.to, ptmError, rows });
});
// The daily 11 AM refresh: a signed-in browser reads Vantage and pushes the rows here with a private key
// (Vantage only opens for a signed-in person, so the server cannot fetch it itself).
const RENEWAL_KEY_FILE = path.join(DATA, 'renewal-key.json');
const keyHash = (k) => crypto.createHash('sha256').update(String(k)).digest('hex');
app.post('/api/renewals/key', (req, res) => {
  if (req.role !== 'owner') return res.status(403).json({ error: 'Only the owner can make the refresh key.' });
  const key = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(RENEWAL_KEY_FILE, JSON.stringify({ hash: keyHash(key), at: new Date().toISOString() }));
  res.json({ key });
});
// Under /api/cron so it needs no login; the key is the login.
app.post('/api/cron/renewals-push', express.text({ type: '*/*', limit: '8mb' }), (req, res) => {
  let saved;
  try {
    saved = JSON.parse(fs.readFileSync(RENEWAL_KEY_FILE, 'utf8'));
  } catch {
    return res.status(403).json({ error: 'No refresh key has been made yet.' });
  }
  let b;
  try {
    b = JSON.parse(typeof req.body === 'string' ? req.body : '{}');
  } catch {
    return res.status(400).json({ error: 'Send JSON.' });
  }
  if (!b.key || keyHash(b.key) !== saved.hash) return res.status(403).json({ error: 'Wrong key.' });
  const rows = Array.isArray(b.rows) ? b.rows : [];
  if (!rows.length || !rows.every((r) => r && r.id && r.name)) return res.status(400).json({ error: 'No usable rows.' });
  const cfg = pushTeam(b);
  if (!cfg) return res.status(400).json({ error: 'No such team.' });
  const wrongTeam = otherTeam(rows, pushStm(cfg));
  if (wrongTeam) return res.status(409).json({ error: wrongTeam });
  inTeam(cfg.id, () => saveRenewalPush(b, rows, res));
});
function saveRenewalPush(b, rows, res) {
  const prev = loadRenewals();
  const next = { at: new Date().toISOString(), source: b.source || 'Vantage · Renewal Discussion', rows };
  const newMonth = Renew.monthKey(next) !== Renew.monthKey(prev);
  const before = prev && prev.rows ? prev.rows.length : 0;
  // a much shorter list of the same month looks like a bad read; a new month's list may be any size
  if (before && !newMonth && rows.length < before * 0.7) return res.status(409).json({ error: `Only ${rows.length} rows against ${before} before. Kept the old list.` });
  if (prev && newMonth) Renew.keepMonth(prev); // last month is frozen as it was
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(RENEWALS_FILE(), JSON.stringify(next));
  Renew.keepMonth(next);
  res.json({ ok: true, count: rows.length, team: teamId(), month: Renew.monthKey(next) });
}
// Everything the owner would want to look up if the hub is down, for the daily copy on the owner's laptop
// (tools/backup/backup.js). Same private key as the Vantage push; POST only, so the key is never in an address.
app.post('/api/cron/backup', express.text({ type: '*/*', limit: '10kb' }), async (req, res) => {
  let saved, b;
  try {
    saved = JSON.parse(fs.readFileSync(RENEWAL_KEY_FILE, 'utf8'));
    b = JSON.parse(typeof req.body === 'string' ? req.body : '{}');
  } catch {
    return res.status(403).json({ error: 'No key.' });
  }
  if (!b.key || keyHash(b.key) !== saved.hash) return res.status(403).json({ error: 'Wrong key.' });
  // one team per call ("main" when none is named), each from its own data
  const bt = TEAMS().find((t) => t.id === (b.team || MAIN));
  if (!bt) return res.status(400).json({ error: 'No such team.' });
  return inTeam(bt.id, async () => {
  const errors = [];
  const safe = async (name, fn, fallback) => {
    try {
      return await Promise.race([fn(), new Promise((_, no) => setTimeout(() => no(new Error('took too long')), 25000))]);
    } catch (e) {
      errors.push(name + ': ' + e.message);
      return fallback;
    }
  };
  let A = loadLatest();
  if (!fedByChrome() && (!A || A.date !== istNow().date) && (process.env.LIGHTHOUSE_AUTH || process.env.LIGHTHOUSE_COOKIE)) {
    await safe('refresh', () => refresh(), null);
    A = loadLatest();
  }
  const students = [];
  for (const m of team()) for (const x of (A && A.students && A.students[M.lhName(m)]) || []) students.push({ ...x, tm: m.name });
  const today = istDate();
  const [parents, leaves, meetings] = await Promise.all([
    safe('parents', () => Parents.ensure(students.map((x) => x.id)), {}),
    safe('leaves', () => TutorLeaves.load(true), { leaves: [] }),
    safe('ptms', () => ptmMeetings(addDays(today, -30), addDays(today, 14)), []),
  ]);
  const recovery = await safe('old remarks', () => restoreRemarks(), { state: 'not checked' });
  const remarks = Remarks.load();
  const board_ = await safe('tasks', async () => board('progress'), null);
  const renewals = loadRenewals();
  const marks = Renew.marks(renewals);
  res.json({
    at: new Date().toISOString(),
    date: today,
    dataAt: A ? A.fetchedAt : null,
    errors,
    recovery,
    students,
    parents,
    renewals: renewals && { ...renewals, rows: renewals.rows.map((r) => ({ ...r, renewed: Renew.label(marks[String(r.id)]) })) },
    tutors: loadTutors(),
    leaves: leaves.leaves,
    ptms: ManualPtm.overlay(meetings, addDays(today, -30), addDays(today, 14)).map((m) => ({ ...m, remark: remarks[m.id] || null })),
    remarks,
    tasks: M.TASKS,
    board: board_,
    access: Access.list(),
    team: bt.id,
    teamName: bt.name,
    teamTasks: TeamTasks.load(),
  });
  });
});

// Owner: load a newer export of the same list (rows in the same shape).
app.post('/api/renewals/import', (req, res) => {
  if (req.role !== 'owner') return res.status(403).json({ error: 'Only the owner can load renewal data.' });
  const b = req.body || {};
  if (!Array.isArray(b.rows) || !b.rows.length || !b.rows.every((r) => r && r.id && r.name)) return res.status(400).json({ error: 'Send {rows:[{id,name,...}]}.' });
  const prev = loadRenewals();
  const next = { at: new Date().toISOString(), source: b.source || 'Uploaded', rows: b.rows };
  if (prev && Renew.monthKey(next) !== Renew.monthKey(prev)) Renew.keepMonth(prev); // last month is frozen as it was
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(RENEWALS_FILE(), JSON.stringify(next));
  Renew.keepMonth(next);
  res.json({ ok: true, count: b.rows.length, month: Renew.monthKey(next) });
});

// Tutor Management: the Vantage "Tutor Master Dashboard" list. Owner and TMs can read it (no student data in it); only the owner loads it.
const TUTORS_SEED = path.join(ROOT, 'seed', 'tutors.json');
const TUTORS_FILE = () => path.join(dataDir(), 'tutors.json');
function loadTutors() {
  for (const p of teamId() === MAIN ? [TUTORS_FILE(), TUTORS_SEED] : [TUTORS_FILE()]) {
    try {
      return JSON.parse(fs.readFileSync(p, 'utf8'));
    } catch {}
  }
  return null;
}
const goodTutors = (rows) => Array.isArray(rows) && rows.length > 0 && rows.every((r) => r && r.id && r.name);
app.get('/api/tutors', (req, res) => {
  if (!['owner', 'tm', 'viewer'].includes(req.role)) return res.status(403).json({ error: 'Not allowed.' });
  // every team sees the whole tutor list (the main team's copy has all senior TMs' tutors); a team's own copy is the fallback
  const d = (teamId() !== MAIN && inTeam(MAIN, loadTutors)) || loadTutors();
  if (!d) return res.status(404).json({ error: 'No tutor data loaded yet.' });
  res.json(d);
});
// Tutor leaves: live from Lighthouse (leaves that have not ended yet, newest start first)
app.get('/api/tutor-leaves', async (req, res) => {
  if (!['owner', 'tm', 'viewer'].includes(req.role)) return res.status(403).json({ error: 'Not allowed.' });
  try {
    res.json(await TutorLeaves.load(!!req.query.fresh));
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});
// Tutor Health and feedback: live from Lighthouse with the hub's own sign-in, so it is Roshan's team only.
// The owner sees every tutor; a TM sees only the tutors they manage; viewers do not see it.
const healthNorm = (v) => String(v || '').trim().toLowerCase();
const healthMine = (req) => {
  if (req.role === 'owner') return () => true;
  const me = team().find((m) => m.name === req.myTm) || {};
  const names = [req.myTm, me.lighthouseName, me.oldName].map(healthNorm).filter(Boolean);
  return (r) => names.includes(healthNorm(r.tm));
};
// Lighthouse names some TMs differently (Dhiraj Kumar): the hub shows its own name
const healthTm = (r) => {
  const m = team().find((x) => [x.name, x.lighthouseName, x.oldName].map(healthNorm).includes(healthNorm(r.tm)));
  return m ? { ...r, tm: m.name } : r;
};
const healthGate = (req, res) => {
  if (!['owner', 'tm'].includes(req.role)) return res.status(403).json({ error: 'Not allowed.' }), false;
  return true;
};
// Another team's tutor health comes from its senior TM's own Lighthouse tab (tools/feed/health.js) and is kept as a file.
const HEALTH_FILE = () => path.join(dataDir(), 'tutor-health.json');
app.get('/api/tutor-health', async (req, res) => {
  if (!healthGate(req, res)) return;
  try {
    const d = teamId() === MAIN ? await TutorHealth.list(!!req.query.fresh) : readJson(HEALTH_FILE(), null);
    if (!d) return res.status(404).json({ error: 'No tutor health has been loaded for this team yet. It comes from the senior TM\'s own Lighthouse.' });
    const mine = healthMine(req);
    const name = (id) => (TEAMS().find((t) => t.id === id) || {}).name || id;
    let rows = d.rows.filter(mine).map(healthTm).map((r) => ({ ...r, team: name(teamId()) }));
    const teams = [{ name: name(teamId()), at: d.at, count: rows.length }];
    // the owner's own team view also lists the other teams' saved copies, each tutor marked with its team
    if (req.role === 'owner' && teamId() === MAIN) {
      for (const t of TEAMS().filter((x) => x.id !== MAIN)) {
        const o = inTeam(t.id, () => readJson(HEALTH_FILE(), null));
        if (!o || !Array.isArray(o.rows)) continue;
        rows = rows.concat(o.rows.map((r) => ({ ...r, team: t.name })));
        teams.push({ name: t.name, at: o.at, count: o.rows.length });
      }
    }
    res.json({ ...d, overview: req.role === 'owner' ? d.overview : null, rows, teams });
  } catch (e) {
    res.status(502).json({ error: `Could not load tutor health from Lighthouse: ${e.message}` });
  }
});
// Three lines from this tutor's reviews, written by Gemini and kept until a review or remark changes. The main team only.
const SUMMARIES = () => path.join(dataDir(), 'tutor-summaries.json');
const summaryRuns = new Map();
app.get('/api/tutor-health/:id/summary', async (req, res) => {
  if (!healthGate(req, res)) return;
  const id = String(req.params.id || '');
  if (!/^\d{1,9}$/.test(id)) return res.status(400).json({ error: 'Bad tutor id.' });
  if (teamId() !== MAIN || !Gemini.key()) return res.json({ summary: null });
  try {
    const d = await TutorHealth.detail(id);
    if (!healthMine(req)(d)) return res.status(403).json({ error: 'This tutor is not in your team.' });
    const text = AiText.material(d);
    if (!text) return res.json({ summary: null });
    const key = AiText.keyOf(text);
    const hit = readJson(SUMMARIES(), {})[id];
    if (hit && hit.key === key) return res.json({ summary: hit.summary });
    const run = id + key;
    if (!summaryRuns.has(run)) summaryRuns.set(run, AiText.summary(text).finally(() => summaryRuns.delete(run)));
    const summary = await summaryRuns.get(run);
    writeJson(SUMMARIES(), { ...readJson(SUMMARIES(), {}), [id]: { key, at: new Date().toISOString(), summary } });
    res.json({ summary });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});
app.get('/api/tutor-health/:id', async (req, res) => {
  if (!healthGate(req, res)) return;
  const id = String(req.params.id || '');
  if (!/^\d{1,9}$/.test(id)) return res.status(400).json({ error: 'Bad tutor id.' });
  try {
    let d = null;
    // a tutor from another team's saved copy (the owner sees those on the main page too)
    if (teamId() !== MAIN) d = ((readJson(HEALTH_FILE(), null) || {}).details || {})[id];
    else if (req.role === 'owner') for (const t of TEAMS().filter((x) => x.id !== MAIN)) d = d || ((inTeam(t.id, () => readJson(HEALTH_FILE(), null)) || {}).details || {})[id] || null;
    if (!d && teamId() === MAIN) d = await TutorHealth.detail(id);
    if (!d) return res.status(404).json({ error: 'This tutor has no saved health record.' });
    if (!healthMine(req)(d)) return res.status(403).json({ error: 'This tutor is not in your team.' });
    res.json(healthTm(d));
  } catch (e) {
    res.status(502).json({ error: `Could not load this tutor from Lighthouse: ${e.message}` });
  }
});
// Tutor mails: late check-ins and unplanned leaves (lib/tutorMails.js). Only the main team's own senior TM, the first
// address in OWNER_EMAIL, can open or send them: no TM, no viewer and no other owner or super admin.
function tutorMailsOK(req) {
  return teamId() === MAIN && (!GATED || Boolean(req.user && req.user === mainOwners()[0]));
}
app.use('/api/tutor-mails', (req, res, next) => (tutorMailsOK(req) ? next() : res.status(403).json({ error: 'Not allowed.' })));
const tmailRange = (q) => ({ ...TutorMails.range(String(q.from || ''), String(q.to || ''), istNow().date), cutoff: TutorMails.cutoffOf(q.cutoff || TutorMails.settings().cutoff) });
function tmailRows(r) {
  const stm = pushStm(teamCfg()).toLowerCase();
  const list = ((loadTutors() || {}).rows || []).filter((t) => String(t.stm || '').toLowerCase().includes(stm));
  const saved = TutorMails.load(r.from, r.to);
  const rows = TutorMails.build(saved, { ...r, list, times: TutorMails.settings().times }).map(healthTm).map((x) => ({ ...x, tmEmail: x.tmEmail || (team().find((m) => m.name === x.tm) || {}).email || '' }));
  return { saved, rows };
}
app.get('/api/tutor-mails', (req, res) => {
  try {
    const r = tmailRange(req.query);
    const { saved, rows } = tmailRows(r);
    const { sent, ...set } = TutorMails.settings();
    res.json({ ...r, today: istNow().date, at: saved.at, savedFrom: saved.from, rows, settings: set, contacts: TutorMails.contacts(team()), standard: TutorMails.STANDARD, fields: Object.fromEntries(Object.keys(TutorMails.STANDARD).map((k) => [k, TutorMails.fieldsFor(k)])), sent: sent.slice(0, 500), senders: tmailSenders(), ai: Boolean(Gemini.key()) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});
// reads Lighthouse now; "from" also fetches older days that were never saved
app.post('/api/tutor-mails/sync', async (req, res) => {
  try {
    const today = istNow().date;
    const from = req.body && req.body.from ? TutorMails.range(String(req.body.from), today, today).from : undefined;
    res.json({ ok: true, ...(await TutorMails.sync(today, { from })) });
  } catch (e) {
    res.status(502).json({ error: `Could not read Lighthouse: ${e.message}` });
  }
});
app.post('/api/tutor-mails/settings', (req, res) => {
  const b = req.body || {};
  try {
    if (b.cutoff !== undefined) TutorMails.saveSettings({ cutoff: TutorMails.cutoffOf(b.cutoff) });
    if (b.ownTime !== undefined) {
      const id = String(b.id || '');
      if (!/^\d{1,9}$/.test(id)) throw new Error('Choose the tutor.');
      const times = { ...TutorMails.settings().times };
      if (b.ownTime) times[id] = TutorMails.cutoffOf(b.ownTime);
      else delete times[id];
      TutorMails.saveSettings({ times });
    }
    if (b.ccTm !== undefined) TutorMails.saveSettings({ ccTm: Boolean(b.ccTm) });
    if (b.text !== undefined) {
      if (!TutorMails.STANDARD[b.type]) throw new Error('Choose the mail type.');
      TutorMails.saveText(b.type, b.text === null ? null : tmailText(b.text, b.type));
    }
    const { sent, ...set } = TutorMails.settings();
    res.json(set);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});
// key: the kind of text, 'late', 'group_late', ...
function tmailText(t, key) {
  const group = key.startsWith('group_');
  const subject = String((t && t.subject) || '').trim();
  const body = String((t && t.body) || '').trim();
  if (!subject || !body) throw new Error('The subject and the message cannot be empty.');
  if (subject.length > 200 || body.length > 6000) throw new Error('The message is too long.');
  const bad = TutorMails.unknown(subject + ' ' + body, TutorMails.fieldsFor(key));
  if (bad.length) throw new Error(group && !TutorMails.unknown(bad.join(' ')).length ? `${bad.join(', ')} cannot be in a group mail, because one text goes to everyone.` : `Unknown field: ${bad.join(', ')}. Use only the fields listed under the message.`);
  return { subject, body };
}
// Who a mail can go from: each team's own senior TM. Another one works only when that mailbox is connected and the team is not paused.
const tmailSenders = () => TEAMS().map((t) => inTeam(t.id, () => {
  const why = teamPaused() ? 'paused' : emailConfigured() ? '' : 'mailbox not connected';
  return { id: t.id, name: sender().name, email: senderAddr() || t.owner || '', ok: !why, why };
}));
function tmailFrom(b) {
  const s = tmailSenders().find((x) => x.id === String(b.sender || MAIN));
  if (!s) throw new Error('Choose who the mail is from.');
  if (!s.ok) throw new Error(`Mails cannot go from ${s.name}: ${s.why}.`);
  return s;
}
// The mails exactly as they would go; sends nothing. One by one: each tutor in To, with their own dates.
// Group: one mail to the sender, every tutor in BCC, so nobody sees who else got it.
function tmailBuild(b, ids) {
  if (!TutorMails.TYPES.includes(b.type)) throw new Error('Choose the mail type.');
  const r = tmailRange(b);
  const { rows } = tmailRows(r);
  const from = tmailFrom(b);
  const key = (b.group ? 'group_' : '') + b.type;
  const textOf = (id) => tmailText((!b.group && (b.own || {})[id]) || b.text, key);
  const who = inTeam(from.id, sender);
  const chosen = [...new Set((Array.isArray(ids) ? ids : []).map(String))].map((id) => {
    const row = rows.find((x) => x.id === id);
    if (!row || (b.type !== 'custom' && !row[b.type].length)) throw new Error('A chosen tutor has nothing to mail about in these dates.');
    const to = TutorMails.addresses((b.tos || {})[id] || row.email, row.name);
    if (to.length !== 1) throw new Error(`${row.name}: ${to.length ? 'use one mail address' : 'no mail address'}.`);
    return { row, to: to[0], dates: TutorMails.datesOf(b.type, row, textOf(id)) };
  });
  if (!chosen.length) throw new Error('Choose at least one tutor.');
  const cc = TutorMails.addresses(b.cc, 'CC');
  const bcc = TutorMails.addresses(b.bcc, 'BCC');
  const tms = (list) => (b.ccTm ? list.map((x) => String(x.row.tmEmail || '').toLowerCase()).filter(Boolean) : []);
  const uniq = (l, not = []) => [...new Set(l)].filter((x) => !not.includes(x));
  if (b.group) {
    const all = uniq([...cc, ...tms(chosen)]);
    return { from, mails: [{ tutors: chosen, to: from.email, cc: all, bcc: uniq([...chosen.map((x) => x.to), ...bcc], all), ...TutorMails.mail({ type: b.type, ...r, ...textOf(), sender: who }) }] };
  }
  return {
    from,
    mails: chosen.map((x) => {
      const copy = uniq([...cc, ...tms([x])], [x.to]);
      return { tutors: [x], to: x.to, cc: copy, bcc: uniq(bcc, [x.to, ...copy]), ...TutorMails.mail({ type: b.type, row: x.row, ...r, ...textOf(x.row.id), sender: who }) };
    }),
  };
}
app.post('/api/tutor-mails/preview', (req, res) => {
  try {
    const b = req.body || {};
    const { from, mails } = tmailBuild(b, b.group ? b.ids : [b.id]);
    const { tutors, ...m } = mails[0];
    res.json({ from: `${from.name} <${from.email}>`, ...m });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});
// A new draft in the chosen tone. With an instruction, Gemini writes it; it is given only the fields, never a name or a date.
app.post('/api/tutor-mails/generate', async (req, res) => {
  const b = req.body || {};
  const key = (b.group ? 'group_' : '') + b.type;
  try {
    const std = TutorMails.STANDARD[key];
    if (!std || !TutorMails.TYPES.includes(b.type)) throw new Error('Choose the mail type.');
    const custom = b.type === 'custom';
    const ready = (TutorMails.TONES[key] || {})[b.tone] || std;
    const ask = String(b.ask || '').trim().slice(0, 500);
    if (!ask && custom) throw new Error('Write what the mail should say, then generate.');
    if (!ask) return res.json(ready);
    if (!Gemini.key()) throw new Error('Writing from an instruction needs a Gemini key on this server. Clear the instruction to use a ready draft.');
    // {cutoff} is the daily check-in time: offered for a custom mail only when the instruction is about check-in, or it
    // ends up in place of a meeting's time
    const fields = TutorMails.fieldsFor(key).filter((f) => f !== 'cutoff' || !custom || /check|log.?in/i.test(ask));
    const { data } = await Gemini.askJson({
      system: `You write short, clear work mails from a senior tutor manager to tutors, in plain Indian English. Answer JSON {"subject","paragraphs"}: the greeting is the first paragraph, each paragraph is its own string, and each list item is its own string starting with "- ". **bold** is allowed. No sign-off: it is added after. Use these fields in curly braces for facts and no others: ${fields.map((f) => `{${f}}`).join(' ')}. ${b.group ? 'It goes to many tutors at once: no names, dates or counts of one tutor.' : custom ? 'Greet with Dear {name},' : 'One paragraph is exactly {details}: it becomes the table of dates.'} ${fields.includes('cutoff') ? '{cutoff} is only the daily check-in time, never the time of anything else. ' : ''}Copy every time, date, day, place and link from the instruction exactly as given. The instruction may be in Hindi or Hinglish; the mail is in English. Never invent facts, reasons, agendas, penalties or policies the instruction does not give.`,
      models: Gemini.EASY,
      parts: [custom ? `Write the mail for this: ${ask}` : `Starting draft:\nSubject: ${ready.subject}\n\n${ready.body}\n\nChange it as asked: ${ask}`],
      schema: { type: 'object', properties: { subject: { type: 'string' }, paragraphs: { type: 'array', items: { type: 'string' } } }, required: ['subject', 'paragraphs'] },
      rounds: 1, timeout: 25000, hedge: 6000, total: 45000, think: 'low',
    });
    res.json(tmailText({ subject: data.subject, body: TutorMails.fromParagraphs(TutorMails.onlyFields(data.paragraphs, fields), !b.group && !custom) }, key));
  } catch (e) {
    res.status(400).json({ error: /No free Gemini model/.test(e.message) ? 'Gemini is busy. Try again, or clear the instruction to use a ready draft.' : e.message });
  }
});
// one mail to the sender only, to see it in a real inbox
app.post('/api/tutor-mails/test', async (req, res) => {
  try {
    const b = req.body || {};
    const attachments = TutorMails.files(b.files);
    const { from, mails } = tmailBuild(b, b.group ? b.ids : [b.id]);
    await inTeam(from.id, () => sendCc({ to: from.email, subject: '[TEST] ' + mails[0].subject, html: mails[0].html, attachments, noLog: true }));
    res.json({ ok: true, to: from.email });
  } catch (e) {
    res.status(400).json({ error: mailErr(e) });
  }
});
let tmailSending = false;
app.post('/api/tutor-mails/send', async (req, res) => {
  if (tmailSending) return res.status(409).json({ error: 'Mails are already being sent. Please wait.' });
  tmailSending = true;
  const results = [];
  try {
    const b = req.body || {};
    const attachments = TutorMails.files(b.files);
    // every mail is built before the first one goes, so a mistake in a text or an address stops all of them
    const { from, mails } = tmailBuild(b, b.ids);
    if (JSON.stringify([b.text, b.group ? {} : b.own]).includes(TutorMails.BLANK)) throw new Error('Write your message first.');
    const before = TutorMails.settings().sent;
    // the same dates again only when the owner said so
    const already = (x) => !b.again && before.some((s) => s.type === b.type && s.id === x.row.id && x.dates.every((d) => s.dates.includes(d)));
    for (const m of mails) {
      const outs = m.tutors.map((x) => ({ x, out: { id: x.row.id, name: x.row.name } }));
      results.push(...outs.map((o) => o.out));
      const go = outs.filter((o) => !already(o.x) || ((o.out.error = b.type === 'custom' ? 'This same message was already sent.' : 'Already mailed about these dates.'), false));
      if (!go.length) continue;
      const skipped = outs.filter((o) => o.out.error).map((o) => o.x.to);
      try {
        // noLog: the owner's general mail list is not where these belong; they are kept in this page's own list
        await inTeam(from.id, () => sendCc({ to: m.to, cc: m.cc, bcc: m.bcc.filter((a) => !skipped.includes(a)), subject: m.subject, html: m.html, attachments, noLog: true }));
        for (const { x, out } of go) {
          out.ok = true;
          TutorMails.recordSent({ at: new Date().toISOString(), type: b.type, id: x.row.id, name: x.row.name, to: x.to, from: from.email, group: Boolean(b.group), files: attachments.length, dates: x.dates, subject: m.subject });
        }
        await persist.push().catch((e) => console.log('[tutor mails] ' + e.message)); // so a cut-off run never mails anyone twice
      } catch (e) {
        for (const { out } of go) if (!out.ok) out.error = mailErr(e);
      }
    }
    res.json({ sent: results.filter((x) => x.ok).length, results });
  } catch (e) {
    res.status(400).json({ error: e.message, results });
  } finally {
    tmailSending = false;
  }
});
// The daily save, once from 5 PM. Called by its own cron and by the frequent dashboard refresh. Answers no names.
async function tutorDaySave() {
  const now = istNow();
  if (!TutorMails.due(now, TutorMails.meta().day)) return { saved: false };
  await TutorMails.sync(now.date, { daily: true });
  return { saved: true };
}
app.get('/api/cron/tutor-day', async (req, res) => {
  try {
    res.json({ ok: true, ...(await inTeam(MAIN, tutorDaySave)) });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});
app.post('/api/tutors/import', (req, res) => {
  if (req.role !== 'owner') return res.status(403).json({ error: 'Only the owner can load tutor data.' });
  const b = req.body || {};
  if (!goodTutors(b.rows)) return res.status(400).json({ error: 'Send {rows:[{id,name,...}]}.' });
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(TUTORS_FILE(), JSON.stringify({ at: new Date().toISOString(), source: b.source || 'Uploaded', rows: b.rows }));
  res.json({ ok: true, count: b.rows.length });
});
// Twice a week a signed-in browser reads the Vantage dashboard and pushes it here with the same private key as the renewals.
app.post('/api/cron/tutors-push', express.text({ type: '*/*', limit: '8mb' }), (req, res) => {
  let saved;
  try {
    saved = JSON.parse(fs.readFileSync(RENEWAL_KEY_FILE, 'utf8'));
  } catch {
    return res.status(403).json({ error: 'No refresh key has been made yet.' });
  }
  let b;
  try {
    b = JSON.parse(typeof req.body === 'string' ? req.body : '{}');
  } catch {
    return res.status(400).json({ error: 'Send JSON.' });
  }
  if (!b.key || keyHash(b.key) !== saved.hash) return res.status(403).json({ error: 'Wrong key.' });
  if (!goodTutors(b.rows)) return res.status(400).json({ error: 'No usable rows.' });
  // Vantage exports every senior TM's tutors: the main team keeps the whole list, any other team its own tutors
  const others = TEAMS().filter((t) => t.id !== MAIN).map((t) => {
    const want = pushStm(t).toLowerCase();
    const rows = b.rows.filter((r) => String(r.stm || '').toLowerCase().includes(want));
    return rows.length ? inTeam(t.id, () => saveTutorPush({ ...b, rows }, null)) : null;
  });
  inTeam(MAIN, () => saveTutorPush(b, res, others.filter(Boolean)));
});
// saves one team's tutors; with no res it only answers what happened (for the other teams' copies)
function saveTutorPush(b, res, others) {
  const prev = loadTutors();
  const before = prev && prev.rows ? prev.rows.length : 0;
  if (before && b.rows.length < before * 0.7) {
    const error = `Only ${b.rows.length} rows against ${before} before. Kept the old list.`;
    return res ? res.status(409).json({ error }) : { team: teamId(), error };
  }
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(TUTORS_FILE(), JSON.stringify({ at: new Date().toISOString(), source: b.source || 'Vantage · Tutor Master Dashboard', rows: b.rows }));
  if (!res) return { team: teamId(), count: b.rows.length };
  res.json({ ok: true, count: b.rows.length, team: teamId(), teams: others || [] });
}

// Last connected parent calls, read live (the pages draw first and fill this in a moment later)
app.get('/api/last-calls', async (req, res) => {
  if (req.role !== 'owner' && req.role !== 'tm') return res.status(403).json({ error: 'Not allowed.' });
  try {
    const all = await LastCalls.lastCalls();
    let out = all;
    if (req.role === 'tm') {
      const A = loadLatest();
      const mine = new Set();
      for (const m of team()) if (m.name === req.myTm) for (const x of (A && A.students && A.students[M.lhName(m)]) || []) mine.add(String(x.id));
      out = {};
      for (const k of Object.keys(all)) if (mine.has(k)) out[k] = all[k];
    }
    const map = {};
    for (const k of Object.keys(out)) map[k] = { at: out[k].at, seconds: out[k].seconds, incoming: out[k].incoming, long: out[k].long };
    res.json({ map });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});
// All students the person may see, with this month's PTMs (done, last 30 days) and their report history.
let ptm30 = { at: 0, data: null };
app.get('/api/students-all', async (req, res) => {
  if (!['owner', 'tm', 'viewer'].includes(req.role)) return res.status(403).json({ error: 'Not allowed.' });
  const A = loadLatest();
  if (!A) return res.status(404).json({ error: 'No data yet. Click Refresh.' });
  const today = istDate();
  let err = '';
  try {
    const load30 = async () => {
      ptm30 = { at: Date.now(), data: await ptmMeetings(addDays(today, -29), today) };
      DiskCache.put('ptm-30', ptm30.data);
    };
    if (!ptm30.data) {
      const saved = DiskCache.get('ptm-30');
      if (saved) ptm30 = { at: saved.at, data: saved.data };
    }
    if (!ptm30.data) await load30();
    else if (Date.now() - ptm30.at > 3 * 60 * 1000 && !ptm30.busy) {
      ptm30.busy = true;
      load30().catch(() => (ptm30.busy = false)); // stale list is shown at once, the fresh one is ready for the next view
    }
  } catch (e) {
    err = e.message;
  }
  const tms = team();
  const tmOf = (host) => {
    const t = tms.find((x) => [x.name, x.lighthouseName, x.oldName].some((n) => n && n.toLowerCase() === String(host).toLowerCase()));
    return t ? t.name : host;
  };
  const byStudent = new Map();
  for (const m of ManualPtm.overlay(ptm30.data || [], addDays(today, -29), today).filter((x) => x.status === 'completed')) {
    const l = byStudent.get(Number(m.studentId)) || [];
    l.push({ date: m.date, minutes: m.parentMinutes, tm: tmOf(m.host) });
    byStudent.set(Number(m.studentId), l);
  }
  // last connected parent call with its length (older ones fall back to Lighthouse's "last contact" time, no length)
  const calls = LastCalls.instant();
  const callOf = (s) => {
    const c = calls && calls[s.id];
    if (c) return { at: c.at, seconds: c.seconds, incoming: c.incoming, long: c.long };
    return s.lastContact ? { at: s.lastContact, seconds: null, incoming: null } : null;
  };
  const idx = repIndex();
  const rows = [];
  for (const m of tms) {
    if (req.role === 'tm' && m.name !== req.myTm) continue;
    for (const s of (A.students && A.students[M.lhName(m)]) || []) {
      const a = s.att || {};
      rows.push({
        id: s.id, name: s.name, grade: s.grade, school: s.school, schoolId: s.schoolId, batch: s.batch, level: s.level, oneOnOne: s.oneOnOne, lapsed: s.lapsed,
        joinedAt: s.joinedAt, renewal: s.renewal, greenPct: s.greenPct, processPct: s.processPct, improvementPct: s.improvementPct,
        lastContact: s.lastContact, lastCall: callOf(s), attPct: a.regHeld ? Math.round((100 * a.regAttended) / a.regHeld) : null, streak: a.streak || 0,
        tm: m.name,
        ptms: (byStudent.get(Number(s.id)) || []).sort((x, y) => String(y.date).localeCompare(String(x.date))),
        reports: (idx[String(s.id)] || []).map((r) => ({ id: r.id, month: r.month, at: r.at, window: r.window })),
      });
    }
  }
  res.json({ rows, from: addDays(today, -29), to: today, error: err, role: req.role, superAdmin: isSuper(req) });
});

// A student's saved reports (history).
app.get('/api/reports/student/:id', (req, res) => {
  if (!studentAllowed(req, req.params.id)) return res.status(403).json({ error: 'Not allowed.' });
  res.json({ reports: (repIndex()[String(req.params.id)] || []).map((r) => ({ id: r.id, name: r.name, month: r.month, at: r.at, window: r.window, by: r.by })) });
});
// Read-only check that Google Drive is reachable and the reports folder can be opened.
app.get('/api/drive-check', async (req, res) => {
  try {
    const at = await G.accessToken();
    const id = loadConfig().reportFolder;
    const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=name,capabilities(canAddChildren)&supportsAllDrives=true`, { headers: { Authorization: `Bearer ${at}` } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return res.status(r.status).json({ error: (j.error && j.error.message) || `HTTP ${r.status}` });
    res.json({ ok: true, folder: j.name, canAdd: Boolean(j.capabilities && j.capabilities.canAddChildren) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});
// The Claude API key for report writing (pasted by the owner in Settings), and the Drive folder.
app.post('/api/ai-key', (req, res) => {
  const key = String((req.body || {}).key || '').trim();
  const folder = String((req.body || {}).folder || '').trim();
  if (key) {
    if (!/^sk-ant-/.test(key)) return res.status(400).json({ error: 'That does not look like an Anthropic API key (it starts with sk-ant-).' });
    saveEnv('ANTHROPIC_API_KEY', key);
  }
  if (folder) {
    const id = (folder.match(/folders\/([\w-]{10,})/) || [])[1] || (/^[\w-]{10,}$/.test(folder) ? folder : '');
    if (!id) return res.status(400).json({ error: 'Paste the Google Drive folder link.' });
    saveConfig({ ...loadConfig(), reportFolder: id });
  }
  res.json({ ok: true, ai: Boolean(process.env.ANTHROPIC_API_KEY), reportFolder: loadConfig().reportFolder });
});

app.get('/api/tm/:name', (req, res) => {
  if (req.role !== 'owner' && !(req.role === 'tm' && req.params.name === req.myTm)) return res.status(403).json({ error: 'You can only open your own profile.' });
  const b = board(req.query.slot);
  if (!b) return res.status(404).json({ error: 'No data yet. Click Refresh.' });
  const row = b.rows.find((r) => r.name === req.params.name);
  if (!row) return res.status(404).json({ error: 'Unknown TM' });
  const A = loadLatest();
  const hist = M.loadHistory();
  // Days saved before a name correction are under the old spelling.
  const old = (team().find((m) => m.name === row.name) || {}).oldName;
  const history = Object.keys(hist)
    .sort()
    .map((d) => ({ date: d, ...(hist[d][row.name] || hist[d][old] || {}) }))
    .filter((h) => h.score !== undefined);
  res.json({ tasks: M.TASKS, row, slot: b.slot, monthStart: A.monthStart || null, dataDate: A.date, students: (A.students && A.students[row.lighthouseName]) || [], history, team: b.rows.map((r) => ({ name: req.role === 'owner' || r.name === req.myTm ? r.name : 'Team member', score: r.perf.score })) });
});

// Voice pack: short clips of the owner's own voice (names, numbers, phrases) that the hover read-out stitches together.
const PACK = path.join(DATA, 'voicepack');
const PACK_SEED = path.join(ROOT, 'voicepack-seed'); // clips shipped with the app (the owner's cloned voice); recordings in PACK win
const packKey = (k) => (/^[a-z0-9-]{1,40}$/.test(String(k)) ? String(k) : null);
app.get('/api/voicepack', (req, res) => {
  const out = {};
  try {
    for (const dir of [PACK_SEED, PACK]) for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) if (f.endsWith('.wav')) out[f.slice(0, -4)] = Math.round(fs.statSync(path.join(dir, f)).mtimeMs);
  } catch {}
  res.json({ keys: out, owner: isOwner(req) });
});
app.get('/api/voicepack/:key', (req, res) => {
  const k = packKey(req.params.key);
  const f = k && [path.join(PACK, k + '.wav'), path.join(PACK_SEED, k + '.wav')].find((x) => fs.existsSync(x));
  if (!f) return res.status(404).end();
  res.setHeader('Content-Type', 'audio/wav');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.send(fs.readFileSync(f));
});
app.post('/api/voicepack/:key', express.raw({ type: '*/*', limit: '3mb' }), (req, res) => {
  if (!isOwner(req)) return res.status(403).json({ error: 'Only the owner can record the voice pack.' });
  const k = packKey(req.params.key);
  if (!k || !Buffer.isBuffer(req.body) || req.body.length < 200 || req.body.slice(0, 4).toString() !== 'RIFF') return res.status(400).json({ error: 'That is not a valid recording.' });
  fs.mkdirSync(PACK, { recursive: true });
  fs.writeFileSync(path.join(PACK, k + '.wav'), req.body);
  res.json({ ok: true });
});
app.delete('/api/voicepack', (req, res) => {
  if (!isOwner(req)) return res.status(403).json({ error: 'Only the owner can do this.' });
  try {
    for (const f of fs.readdirSync(PACK)) fs.unlinkSync(path.join(PACK, f));
  } catch {}
  res.json({ ok: true });
});

// Parent / guardian names and numbers for one TM's students (?tm=Name).
app.get('/api/parents', async (req, res) => {
  try {
    const A = loadLatest() || {};
    // no ?tm= means the whole team (a TM always gets their own, set above)
    const who = req.query.tm === undefined ? team() : team().filter((x) => x.name === req.query.tm);
    if (!who.length) return res.status(400).json({ error: 'Unknown TM.' });
    const ids = who.flatMap((m) => ((A.students && A.students[M.lhName(m)]) || []).map((s) => s.id));
    const p = await Parents.ensure(ids);
    res.json({ parents: Object.fromEntries(Object.entries(p).map(([k, v]) => [k, parentsFor(req.role, v, req)])) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Student data as CSV: one TM (?tm=Name) or the whole team.
app.get('/api/students.csv', async (req, res) => {
  const A = loadLatest();
  if (!A) return res.status(404).send('No data yet. Click Refresh.');
  const q = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const day = (d) => (d ? istDate(new Date(d)) : '');
  const pct = (a, b) => (b ? Math.round((100 * a) / b) : '');
  const showParents = req.role === 'owner';
  const isTm = req.role === 'tm';
  const head = ['TM', 'Student ID', 'Student', 'Renewed / yet to renew', ...(showParents ? ['Parent 1 name', 'Parent 1 relation', 'Parent 1 phone', 'Parent 1 email', 'Parent 2 name', 'Parent 2 relation', 'Parent 2 phone', 'Parent 2 email'] : ['Parent 1 name', 'Parent 1 relation']), 'Class', 'School', 'Batch', '1:1', 'Subscription lapsed', 'Joined', 'Regular classes held (month)', 'Regular classes attended (month)', 'Regular attendance %', 'All classes held (month)', 'All classes attended (month)', 'Absent streak (class days)', 'Last attended', 'On holiday today', 'Green %', 'Improvement %', 'IC2 load', 'Last parent contact', 'Last long call (4:30 min+) or PTM, 18 days', 'Call or PTM', 'Its length (min:sec)', 'Parent contacts (30d)', 'Next renewal date'];
  const lines = [head.map(q).join(',')];
  const wanted = team().filter((m) => !req.query.tm || req.query.tm === m.name);
  let P = {};
  try {
    P = await Parents.ensure(wanted.flatMap((m) => ((A.students && A.students[M.lhName(m)]) || []).map((s) => s.id)));
  } catch (e) {
    console.log('[parents]', e.message);
  }
  const hide = showParents && loadConfig().maskPhones;
  const par = (s, i) => {
    const raw = (P[s.id] || [])[i] || {};
    const g = hide ? { ...raw, phone: Parents.maskPhone(raw.phone) } : raw;
    return showParents ? [g.name || '', g.relation || '', g.phone || '', g.email || ''] : [g.name || '', g.relation || ''];
  };
  const marks = Renew.marks();
  const calls = LastCalls.instant();
  // done PTMs of the last 30 days count as well: the saved copy if there is one
  const today = istDate();
  let meetings = ptm30.data || (DiskCache.get('ptm-30') || {}).data;
  try {
    meetings = meetings || (await ptmMeetings(addDays(today, -29), today));
  } catch (e) {
    console.log('[students.csv ptm]', e.message);
  }
  const done = new Map();
  for (const x of ManualPtm.overlay(meetings || [], addDays(today, -29), today).filter((x) => x.status === 'completed')) {
    done.set(Number(x.studentId), [...(done.get(Number(x.studentId)) || []), { date: x.date, minutes: x.parentMinutes }]);
  }
  const longCall = (id) => {
    const l = LastCalls.longTalk(calls[id] && calls[id].long, done.get(Number(id)));
    return l && day(l.at) > addDays(today, -18) ? [day(l.at), l.ptm ? 'PTM' : 'Call', `${Math.floor(l.seconds / 60)}:${String(l.seconds % 60).padStart(2, '0')}`] : ['', '', ''];
  };
  for (const m of team()) {
    if (req.query.tm && req.query.tm !== m.name) continue;
    for (const s of (A.students && A.students[M.lhName(m)]) || []) {
      const a = s.att || {};
      lines.push(
        [m.name, s.id, s.name, Renew.label(marks[String(s.id)]), ...par(s, 0), ...(showParents ? par(s, 1) : []), s.grade, s.school, s.batch, s.oneOnOne ? 'Yes' : 'No', s.lapsed ? 'Yes' : 'No', day(s.joinedAt), a.regHeld ?? '', a.regAttended ?? '', a.regHeld ? pct(a.regAttended, a.regHeld) : '', a.allHeld ?? '', a.allAttended ?? '', a.streak ?? '', day(a.lastAttended), a.onHoliday ? 'Yes' : 'No', s.greenPct ?? '', s.improvementPct ?? '', s.liftLoad ?? '', day(s.lastContact), ...longCall(s.id), s.contacts30 ?? '', day(s.renewal)]
          .map(q)
          .join(',')
      );
    }
  }
  const name = `students-${(req.query.tm || 'all-TMs').replace(/[^a-z0-9]+/gi, '-')}-${A.date}.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.send('﻿' + lines.join('\r\n'));
});

app.post('/api/refresh', async (req, res) => {
  try {
    TutorLeaves.bust();
    LastCalls.bust();
    setTimeout(() => { try { syncAutoTasks(); mailAutoDone().catch(() => {}); } catch {} }, 0);
    ptmRanges.clear();
    Object.assign(ptmCache, { at: 0, key: '', data: null });
    ptm30.at = 0; // keep the old list on screen-time, a fresh one loads in the background
    const A = await refresh();
    res.json({ ok: true, errors: A.errors, at: A.fetchedAt });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

app.get('/api/preview', (req, res) => {
  const slot = SLOTS.includes(req.query.slot) ? req.query.slot : 'morning';
  const b = board(slot);
  if (!b) return res.status(404).send('No data yet. Click Refresh.');
  if (req.query.who === 'team') return res.type('html').send(teamEmail(b, slot, sender()).html);
  const row = b.rows.find((r) => r.name === req.query.who) || b.rows[0];
  const m = tmEmail(row, b, slot, sender());
  res.type('html').send(m.html);
});

app.get('/api/subjects', (req, res) => {
  const slot = SLOTS.includes(req.query.slot) ? req.query.slot : 'morning';
  const b = board(slot);
  if (!b) return res.json({ items: [] });
  res.json({
    items: [
      ...b.rows.map((r) => ({ who: r.name, to: r.email, subject: tmEmail(r, b, slot, sender()).subject })),
      { who: 'team', to: `${senderAddr() || 'you'} · CC all TMs`, subject: teamEmail(b, slot, sender()).subject },
    ],
  });
});

app.post('/api/send', async (req, res) => {
  const b = req.body || {};
  const slot = SLOTS.includes(b.slot) ? b.slot : 'morning';
  if (running) return res.status(409).json({ error: 'A scheduled run is in progress. Try again in a minute.' });
  try {
    await refresh();
  } catch (e) {
    return res.status(502).json({ error: `Lighthouse could not be refreshed, so no mail was sent. ${e.message}` });
  }
  try {
    const results = await sendSlot(slot, {
      test: Boolean(b.test),
      testTo: req.role === 'owner' && b.test ? String(b.testTo || '') : '',
      names: Array.isArray(b.names) ? b.names : null,
      includeTeam: b.team !== false,
      includeIndividual: b.individual !== false,
    });
    const c = loadConfig();
    const full = !b.test && !Array.isArray(b.names) && b.team !== false && b.individual !== false;
    if (full && results.some((r) => r.ok) && mins(istNow().time) >= mins(DEFAULTS.slots[slot]) - 30) c.last[slot] = istNow().date;
    c.log = [{ at: new Date().toISOString(), slot, manual: true, test: Boolean(b.test), sent: results.filter((r) => r.ok).length, to: sentTo(results), failed: results.filter((r) => !r.ok).map((r) => `${r.who}: ${r.error}`), ok: results.every((r) => r.ok) }, ...(c.log || [])].slice(0, 60);
    saveConfig(c);
    res.json({ results });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---------- Mail tracker (lib/mailTrack.js) ----------
// whose copies are tracked: this team's TMs and the tutors, never a parent
MailTrack.configure({
  save: () => persist.push(),
  get url() {
    return APP_URL().replace(/\/+$/, '');
  },
  people: () =>
    inTeam(MAIN, () => {
      const out = new Map();
      for (const t of (loadTutors() || {}).rows || []) if (t.email) out.set(String(t.email).trim().toLowerCase(), { name: t.name, who: 'tutor' });
      for (const t of team()) if (t.email) out.set(String(t.email).trim().toLowerCase(), { name: t.name, who: 'tm' });
      for (const o of mainOwners()) out.delete(o);
      return out;
    }),
});
async function trackSeen(req, what) {
  const id = req.params.id;
  if (!MailTrack.validId(id) || req.method !== 'GET') return; // HEAD: a link checker, not a person
  try {
    // this server may not have the mail yet: another one sent it
    // (at most one look at the database every 3 seconds, so made-up ids cannot keep it busy)
    if (!MailTrack.find(id) && persist.enabled) {
      const wait = 3000 - (Date.now() - lastPull);
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      if (!MailTrack.find(id) && Date.now() - lastPull >= 3000) {
        if (!pulling) pulling = persist.pull().then(() => (lastPull = Date.now())).finally(() => (pulling = null));
        await pulling;
      }
    }
    MailTrack.seen(id, what, Date.now(), { ua: String(req.headers['user-agent'] || ''), ip: String(req.headers['x-real-ip'] || ''), net: req.headers['x-vercel-ip-as-number'] });
  } catch (e) {
    console.log('[mail tracker] ' + e.message);
  }
}
app.get('/api/m/o/:id.gif', async (req, res) => {
  await trackSeen(req, 'open');
  res.setHeader('Content-Type', 'image/gif');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.end(MailTrack.GIF);
});
app.get('/api/m/c/:id', async (req, res) => {
  const e = MailTrack.find(req.params.id);
  // someone else, signed in to the hub (the sender, from the Sent folder), is not the person the mail was for
  if (!(req.user && e && req.user !== e.to)) await trackSeen(req, 'click');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.redirect(302, MailTrack.target(req.query.to, APP_URL().replace(/\/+$/, '')));
});
// ---------- Job-tool mail opens (linkedin/mailtrack.py) ----------
// The job-search tool's mails carry /api/m/j/<id>.gif. Only the time and the kind of mail app are kept; the id is
// random, so only the tool that made it can ask for its opens.
const JOB_ID = /^\d{8}[a-f0-9]{20}$/;
const jobLocal = new Map(); // when no database is connected (on this PC)
app.get('/api/m/j/:id.gif', async (req, res) => {
  const id = req.params.id;
  if (JOB_ID.test(id) && req.method === 'GET') {
    try {
      const hit = { at: new Date().toISOString(), ...MailTrack.sourceOf({ ua: String(req.headers['user-agent'] || ''), ip: String(req.headers['x-real-ip'] || ''), net: req.headers['x-vercel-ip-as-number'] }) };
      if (persist.enabled) await persist.jobRow(id, hit);
      else jobLocal.set(id, [...(jobLocal.get(id) || []), hit].slice(-30));
    } catch (e) {
      console.log('[job mail opens] ' + e.message);
    }
  }
  res.setHeader('Content-Type', 'image/gif');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.end(MailTrack.GIF);
});
app.get('/api/m/j-opens', async (req, res) => {
  const ids = String(req.query.ids || '').split(',').filter((x) => JOB_ID.test(x)).slice(0, 80);
  res.setHeader('Cache-Control', 'no-store');
  try {
    const rows = persist.enabled ? await persist.jobRows(ids) : ids.map((id) => (jobLocal.has(id) ? JSON.stringify(jobLocal.get(id)) : null));
    const opens = {};
    ids.forEach((id, i) => {
      if (!rows[i]) return;
      try { opens[id] = JSON.parse(rows[i]); } catch {}
    });
    res.json({ opens });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});
// The owner's own mails, read when he clicks and kept nowhere: what was answered to a mail of the hub, the mails from
// colleagues he has not answered, and one of those with its summary.
const ownMail = (work) => async (req, res) => {
  if (!tutorMailsOK(req)) return res.status(403).json({ error: 'Not allowed.' });
  try {
    const box = await G.reader();
    if (!box) return res.status(409).json({ error: 'The hub may not read your Gmail yet. Press “Allow in Google” on the Mail tracker page.' });
    const out = await work(req, box);
    if (!out) return res.status(404).json({ error: 'This mail is not there any more.' });
    res.json({ ...out, me: box.me });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
};
// who somebody is: a TM or tutor of the hub's own lists
const whoIs = () => {
  const people = MailTrack.people();
  return (a, whole) => (whole ? people.get(a) : (people.get(a) || {}).who);
};
// the photos the hub already has, by mail address: TMs from the team list, tutors from Lighthouse's Tutor Health
app.get('/api/mail-faces', async (req, res) => {
  if (!tutorMailsOK(req)) return res.status(403).json({ error: 'Not allowed.' });
  const faces = {};
  const add = (email, url) => { const a = String(email || '').trim().toLowerCase(); if (a && url) faces[a] = url; };
  try {
    const health = (await TutorHealth.list()).rows.filter((r) => /^https:\/\//.test(r.photo || ''));
    const byId = new Map(health.map((r) => [String(r.id), r.photo]));
    for (const t of (loadTutors() || {}).rows || []) add(t.email, byId.get(String(t.id)));
    for (const r of health) add(r.email, r.photo);
  } catch (e) {
    console.log('[mail faces] ' + e.message); // the TMs' photos still come
  }
  for (const m of team()) if (m.photo) add(m.email, '/photos/' + encodeURIComponent(m.photo));
  res.json({ faces });
});
app.get('/api/mail-inbox', ownMail(async (req, box) => {
  const out = await Inbox.waiting(box.get, box.me, whoIs());
  await persist.push();
  return out;
}));
app.post('/api/mail-inbox/close', async (req, res) => {
  if (!tutorMailsOK(req)) return res.status(403).json({ error: 'Not allowed.' });
  const b = req.body || {};
  const out = Inbox.close(b.thread, b.id, b.closed === true);
  if (!out) return res.status(400).json({ error: 'Which mail?' });
  res.json(out);
});
app.post('/api/mail-inbox/marks', ownMail((req, box) => Inbox.mark(box.get, Array.isArray(req.body && req.body.ids) ? req.body.ids : [], box.me, undefined, () => persist.push())));
app.get('/api/mail-written', ownMail(async (req, box) => {
  const days = Math.min(30, Math.max(1, Number(req.query.days) || 14));
  // the hub's own mails leave from the same address: known by subject and minute
  const sent = MailTrack.rows(MailTrack.dayOf(Date.now() - (days + 1) * 86400000), istNow().date, { log: MailLog.load(), runs: loadConfig().log || [], tutors: TutorMails.settings().sent || [] }).rows;
  const at = new Map();
  for (const r of [...sent, ...MailLog.load()]) at.set(r.subject, [...(at.get(r.subject) || []), Date.parse(r.at)]);
  const out = await Inbox.written(box.get, box.me, days, whoIs(), (subject, when) => (at.get(subject) || []).some((t) => Math.abs(t - Date.parse(when)) < 10 * 60000));
  await persist.push();
  MailTrack.withLooks(out.rows);
  return out;
}));
// a whole conversation. copy: the hub's own tracked copy it began with
app.get('/api/mail-talk', ownMail(async (req, box) => {
  const e = req.query.copy ? MailTrack.find(req.query.copy) : null;
  return Inbox.talk(box.get, e ? e.thread : req.query.thread, box.me, { who: whoIs(), to: e ? e.to : '' });
}));
app.post('/api/mail-inbox/:id/summary', ownMail(async (req, box) => {
  const mail = await Inbox.mail(box.get, req.params.id, box.me);
  return mail && Inbox.summary(mail);
}));
// From the Chrome extension (tools/autorefresh/gmail.js): a mail he is sending from Gmail, or mails he is looking at himself.
app.post('/api/cron/gmail-track', express.text({ type: 'text/plain', limit: '40kb' }), async (req, res) => {
  let b = {};
  try {
    b = JSON.parse(req.body);
  } catch {}
  if (!pcKey(b.key)) return res.status(403).json({ error: 'Wrong key.' });
  try {
    if (b.who) return res.json({ mail: (G.account() || {}).email || '' });
    if (Array.isArray(b.mine)) {
      if (MailTrack.mineNow(b.mine.map(String))) await persist.push();
      return res.json({ ok: true });
    }
    // somebody else's mailbox in the same Chrome is none of the hub's business
    if (String(b.from || '').toLowerCase() !== String((G.account() || {}).email || '-').toLowerCase()) return res.status(400).json({ error: 'Not the connected mailbox.' });
    MailTrack.addGmail(b);
    await persist.push();
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});
// "Write a mail" on the Mail tracker page: every colleague and tutor gets their own tracked copy. Works on a phone too.
let mailWriting = false;
app.get('/api/mail-write', (req, res) => {
  if (!tutorMailsOK(req)) return res.status(403).json({ error: 'Not allowed.' });
  const known = TutorMails.contacts(team());
  const tutors = ((loadTutors() || {}).rows || []).filter((t) => t.email).map((t) => ({ name: t.name, email: String(t.email).trim().toLowerCase(), tutor: true }));
  res.json({ from: senderAddr(), people: [...known, ...tutors.filter((t) => !known.some((k) => k.email === t.email))] });
});
app.post('/api/mail-write', async (req, res) => {
  if (!tutorMailsOK(req)) return res.status(403).json({ error: 'Not allowed.' });
  if (mailWriting) return res.status(409).json({ error: 'A mail is already being sent. Please wait.' });
  mailWriting = true;
  try {
    const b = req.body || {};
    const [to, cc, bcc] = [TutorMails.addresses(b.to, 'To'), TutorMails.addresses(b.cc, 'CC'), TutorMails.addresses(b.bcc, 'BCC')];
    const all = new Set([...to, ...cc, ...bcc]);
    if (!all.size) throw new Error('Add at least one person.');
    if (all.size > 60) throw new Error('At most 60 people in one mail.');
    const subject = String(b.subject || '').replace(/\s+/g, ' ').trim();
    const body = String(b.body || '').trim();
    if (!subject || !body) throw new Error('Write a subject and a message.');
    if (subject.length > 200 || body.length > 10000) throw new Error('The message is too long.');
    const attachments = TutorMails.files(b.files);
    const who = sender();
    const para = (p) => {
      const rich = (t) => escHtml(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)]/g, (u) => `<a href="${u}">${u}</a>`);
      const lines = p.split('\n');
      return lines.every((l) => /^\s*[-•]\s+/.test(l)) ? `<ul style="margin:0 0 14px;padding-left:22px">${lines.map((l) => `<li>${rich(l.replace(/^\s*[-•]\s+/, ''))}</li>`).join('')}</ul>` : `<p style="margin:0 0 14px">${lines.map(rich).join('<br>')}</p>`;
    };
    const html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#111a2e;line-height:1.6">${body.replace(/\r/g, '').split(/\n{2,}/).map(para).join('')}<p style="margin:0">${escHtml(who.name)}${who.title ? '<br>' + escHtml(who.title) : ''}</p></div>`;
    await sendCc({ to: to.length ? to : senderAddr(), cc: cc.length ? cc : undefined, bcc: bcc.length ? bcc : undefined, subject, html, attachments });
    await persist.push();
    const people = MailTrack.people();
    res.json({ ok: true, sent: all.size, tracked: [...all].filter((a) => people.has(a)).length });
  } catch (e) {
    res.status(400).json({ error: mailErr(e) });
  } finally {
    mailWriting = false;
  }
});
app.post('/api/mail-tracker/not-them', (req, res) => {
  if (!tutorMailsOK(req)) return res.status(403).json({ error: 'Not allowed.' });
  if (!MailTrack.notThem((req.body || {}).id)) return res.status(404).json({ error: 'This mail is not in the list any more.' });
  res.json({ ok: true });
});
app.get('/api/mail-tracker', async (req, res) => {
  if (!tutorMailsOK(req)) return res.status(403).json({ error: 'Not allowed.' });
  let replyError = '';
  // the list opens without the newest replies when Gmail does not answer
  await MailTrack.findReplies(G.answers).catch((e) => {
    replyError = e.message;
    console.log('[mail replies] ' + e.message);
  });
  const today = istNow().date;
  const day = (v, or) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : or);
  const to = day(req.query.to, today);
  const from = day(req.query.from, MailTrack.dayOf(Date.now() - 6 * 86400000));
  res.json({ today, from, to, replyError, sentSafe: Boolean((G.account() || {}).tidy), safeFrom: (G.account() || {}).tidy ? G.account().at : '', canConnect: Boolean(GATED && G.account()), ...MailTrack.rows(from, to, { log: MailLog.load(), runs: loadConfig().log || [], tutors: TutorMails.settings().sent || [] }) });
});

// From the owner's PC only (its private key): one fixed sample mail to a TM of this team, and how the samples are doing.
const SAMPLE_SUBJECT = 'Test mail from the Lighthouse hub';
app.post('/api/cron/mail-sample', express.text({ type: 'text/plain', limit: '4kb' }), async (req, res) => {
  let b = {};
  try {
    b = JSON.parse(req.body);
    if (!b.key || keyHash(b.key) !== JSON.parse(fs.readFileSync(RENEWAL_KEY_FILE, 'utf8')).hash) throw new Error('key');
  } catch {
    return res.status(403).json({ error: 'Wrong key.' });
  }
  await inTeam(MAIN, async () => {
    try {
      if (b.to || b.test) {
        // b.test: one of the owner's own addresses
        const mine = String(b.test || '').trim().toLowerCase();
        if (b.test && !/^[^\s@<>,;]+@[^\s@<>,;]+\.[a-z]+$/.test(mine)) return res.status(400).json({ error: 'That is not one address.' });
        const tm = mine ? { name: sender().name, email: mine } : team().find((t) => t.name === b.to);
        if (!tm) return res.status(404).json({ error: 'No such TM.' });
        const html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#111a2e;line-height:1.6"><p>Hi ${escHtml(tm.name.split(' ')[0])},</p><p>This is a test mail from the Lighthouse hub, to check that its mails are working properly.</p><p>Please open the hub once from here: <a href="${escHtml(APP_URL())}/#/dashboard">Open Lighthouse</a>.</p>${mine ? '<p>Then reply to this mail with "ok", and look at the Mail tracker page.</p>' : '<p>Nothing else is needed.</p>'}<p>${escHtml(sender().name)}<br>${escHtml(sender().title)}</p></div>`;
        await sendCc({ to: tm.email, subject: SAMPLE_SUBJECT, html, ...(mine ? { testFor: { to: mine, name: tm.name + ' (test)' } } : {}) });
      }
      const day = istNow().date;
      let replies = 'ok';
      if (b.replies) replies = await MailTrack.findReplies(G.answers).catch((e) => e.message);
      res.json({ replies, sent: { ...G.tidyState(), steps: readJson(SENT_STEPS, []) }, samples: MailTrack.rows(day, day).rows.filter((r) => r.subject === SAMPLE_SUBJECT).map(({ name, at, ok, error, first, last, n, click, reply, bounce, looks, thread }) => ({ name, at, ok, error, first, last, n, click, reply, bounce, looks, thread: Boolean(thread) })) });
    } catch (e) {
      res.status(502).json({ error: mailErr(e) });
    }
  });
});

app.get('/api/mail-log', (req, res) => res.json({ mails: MailLog.load().slice(0, 40) }));

app.post('/api/config', (req, res) => {
  const c = loadConfig();
  const b = req.body || {};
  const hhmm = (v) => /^\d{2}:\d{2}$/.test(v);
  if (typeof b.enabled === 'boolean') c.enabled = b.enabled;
  if (typeof b.sendIndividual === 'boolean') c.sendIndividual = b.sendIndividual;
  if (typeof b.sendTeam === 'boolean') c.sendTeam = b.sendTeam;
  if (Number(b.talkTargetMin) > 0) c.talkTargetMin = Math.round(Number(b.talkTargetMin));
  if (b.slots) for (const s of SLOTS) if (hhmm(b.slots[s])) c.slots[s] = b.slots[s];
  if (typeof b.maskPhones === 'boolean') c.maskPhones = b.maskPhones;
  saveConfig(c);
  res.json(status(req));
});

app.post('/api/login', (req, res) => {
  let v = String((req.body && req.body.auth) || '').trim().replace(/^authorization:\s*/i, '');
  if (!v) return res.status(400).json({ error: 'Paste the Authorization value first.' });
  if (!/^bearer\s/i.test(v) && !v.includes('=')) v = `Bearer ${v}`;
  // another team keeps its own login in its own data; it never replaces the main team's
  if (teamId() !== MAIN) {
    if (!/^bearer\s+\S{20,}$/i.test(v)) return res.status(400).json({ error: 'Paste the authorization value (it starts with Bearer).' });
    // only the senior TM's own login: a login of anyone else would show their team's data here
    let who = {};
    try {
      who = JSON.parse(Buffer.from(v.replace(/^bearer\s+/i, '').split('.')[1], 'base64url').toString('utf8'));
    } catch {}
    const owner = String(teamCfg().owner || '').toLowerCase();
    if (!owner || String(who.email || '').toLowerCase() !== owner) return res.status(400).json({ error: `This is not ${teamCfg().stm || owner}'s Lighthouse login. Paste the login from ${owner}'s own Lighthouse.` });
    if (who.exp && who.exp * 1000 < Date.now()) return res.status(400).json({ error: 'This Lighthouse login has already expired. Copy a fresh one.' });
    writeJson(TEAM_AUTH(), { auth: v, at: new Date().toISOString(), by: req.user || '', until: who.exp ? new Date(who.exp * 1000).toISOString() : null });
    refreshErrors.delete(teamId());
    return res.json({ ok: true });
  }
  saveEnv(/^bearer\s/i.test(v) ? 'LIGHTHOUSE_AUTH' : 'LIGHTHOUSE_COOKIE', v);
  res.json({ ok: true });
});

app.post('/api/email-settings', (req, res) => {
  const { user, pass, fromName, host, port, fromEmail } = req.body || {};
  if (host !== undefined) saveEnv('SMTP_HOST', String(host).trim().replace(/[^a-z0-9.-]/gi, ''));
  if (port !== undefined && Number(port) > 0) saveEnv('SMTP_PORT', String(Math.round(Number(port))));
  if (fromEmail !== undefined) {
    const f = String(fromEmail).trim().toLowerCase();
    if (f && !f.endsWith(`@${G.DOMAIN}`)) return res.status(400).json({ error: `The sender address must be an @${G.DOMAIN} address.` });
    saveEnv('FROM_EMAIL', f);
  }
  if (user) saveEnv('SMTP_USER', String(user).trim());
  if (pass) saveEnv('SMTP_PASS', String(pass).replace(/\s+/g, ''));
  if (fromName) saveEnv('FROM_NAME', String(fromName).trim());
  transporter = null;
  res.json({ ok: true });
});

// ---------- Sign in with Google ----------
const baseUrl = (req) => (process.env.APP_URL || (CLOUD ? `https://${req.headers['x-forwarded-host'] || req.headers.host}` : `http://localhost:${PORT}`)).replace(/\/$/, '');
const redirectUri = (req) => `${baseUrl(req)}/auth/google/callback`;
const page = (ok, msg, back = '/#/settings') => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>TM Hub</title><body style="font-family:Segoe UI,Arial,sans-serif;background:#f2f6f6;display:grid;place-items:center;height:100vh;margin:0"><div style="background:#fff;padding:32px 36px;border-radius:16px;max-width:460px;text-align:center;box-shadow:0 10px 30px rgba(0,0,0,.08)"><div style="font-size:40px">${ok ? '✅' : '⚠️'}</div><p style="font-size:16px;color:#1d2b2c;line-height:1.5">${String(msg).replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]))}</p><a href="${back}" style="color:#0d5c63;font-weight:600">Back to the hub</a></div>${ok ? `<script>setTimeout(()=>location.href="${back}",1500)</script>` : ''}</body>`;

function startGoogle(req, res, mode) {
  try {
    const { url, nonce } = G.authUrl(redirectUri(req), mode);
    auth.setCookie(req, res, 'tmhub_oauth', nonce, 600);
    res.redirect(url);
  } catch (e) {
    res.status(400).send(page(false, e.message, '/'));
  }
}
// ---------- Access requests ----------
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// the confirmation a person gets when access is approved
const accessMail = (url) => `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:520px;color:#1d2b2c;line-height:1.55"><h2 style="margin:0 0 10px">You now have access to Lighthouse V2</h2><p>Hi, your access to <b>Lighthouse V2</b> has been approved.</p><p>Open the website and sign in with your UPRIO Google account:</p><p><a href="${url}" style="background:#2b2f8f;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">Open Lighthouse V2</a></p><p style="font-size:13px;color:#555">${url}</p></div>`;
async function mailTo(to, subject, html) {
  const me = senderAddr();
  if (G.account()) return G.send({ fromName: sender().name, to, subject, html });
  if (me && smtpConfigured()) return mailer().sendMail({ from: `"${sender().name}" <${me}>`, to, subject, html });
  throw new Error('No mailbox is connected to send from.');
}
async function accessRequestPage(req, who) {
  const st = accessOf(who.email).status;
  if (st === 'denied') return page(false, `Access for ${who.email} was not approved. Please contact ${ownerEmail() || 'the owner'}.`, '/');
  const isNew = Access.request(who.email, who.name);
  if (isNew && ownerEmail()) {
    const tok = (action) => auth.sign({ a: action, e: who.email, exp: Date.now() + 14 * 86400000 });
    const link = (action) => `${baseUrl(req)}/auth/decide?a=${action}&t=${encodeURIComponent(tok(action))}`;
    const html = `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:520px"><h2 style="margin:0 0 8px">Access request: Lighthouse V2</h2><p><b>${esc(who.name || who.email)}</b> (${esc(who.email)}) signed in and is asking for access.</p><p>Approved people see the overall team numbers only. TMs in your team list see their own tasks and students.</p><p><a href="${link('approve')}" style="background:#2b2f8f;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">Review and approve</a> &nbsp; <a href="${link('deny')}" style="color:#b83223">Review and deny</a></p><p style="color:#777;font-size:12px">You can also approve or remove people any time in Settings → Access.</p></div>`;
    try {
      await mailTo(ownerEmail(), `Access request: ${who.name || who.email}`, html);
    } catch (e) {
      console.log('[access] could not mail the owner:', e.message);
    }
  }
  return page(true, `Thanks ${esc(who.name || '')}. Your request for access was sent to ${esc(ownerEmail() || 'the owner')}. You will be able to sign in once it is approved.`, '/');
}
const decidePage = (inner) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Lighthouse V2</title><body style="font-family:Segoe UI,Arial,sans-serif;background:#f6f3ec;display:grid;place-items:center;min-height:100vh;margin:0"><div style="background:#fff;padding:32px 36px;border-radius:16px;max-width:460px;text-align:center;box-shadow:0 10px 30px rgba(0,0,0,.08)">${inner}</div>`;
app.get('/auth/decide', (req, res) => {
  const p = auth.verify(String(req.query.t || ''));
  if (!p || !p.e) return res.status(400).send(decidePage('<p>This link has expired or is not valid. Open Settings → Access in the hub instead.</p>'));
  const act = req.query.a === 'deny' ? 'deny' : 'approve';
  res.send(decidePage(`<h2 style="margin-top:0">${act === 'approve' ? 'Approve' : 'Deny'} access?</h2><p><b>${esc(p.e)}</b></p><form method="post" action="/auth/decide"><input type="hidden" name="t" value="${esc(req.query.t)}"><input type="hidden" name="a" value="${act}"><button style="background:${act === 'approve' ? '#2b2f8f' : '#b83223'};color:#fff;border:0;padding:11px 26px;border-radius:9px;font-size:15px;font-weight:600;cursor:pointer">${act === 'approve' ? 'Yes, approve' : 'Yes, deny'}</button></form>`));
});
app.post('/auth/decide', express.urlencoded({ extended: false }), async (req, res) => {
  const p = auth.verify(String((req.body || {}).t || ''));
  if (!p || !p.e) return res.status(400).send(decidePage('<p>This link has expired or is not valid.</p>'));
  const act = (req.body || {}).a === 'deny' ? 'deny' : 'approve';
  Access.decide(p.e, act, ownerEmail());
  if (act === 'approve') mailTo(p.e, 'You now have access to Lighthouse V2', accessMail(baseUrl(req))).catch(() => {});
  res.send(decidePage(`<div style="font-size:40px">${act === 'approve' ? '✅' : '🚫'}</div><p>${esc(p.e)} was ${act === 'approve' ? 'approved' : 'denied'}.</p>`));
});
// Settings → Access (owner only; see the guard near the top)
app.get('/api/access', (req, res) => res.json(Access.list()));
app.post('/api/access/decide', async (req, res) => {
  const b = req.body || {};
  const email = String(b.email || '').trim().toLowerCase();
  if (!G.allowed(email)) return res.status(400).json({ error: `Use an @${G.DOMAIN} address.` });
  if (!['approve', 'deny', 'remove'].includes(b.action)) return res.status(400).json({ error: 'Unknown action.' });
  Access.decide(email, b.action, req.user || 'owner');
  let mail = '';
  if (b.action === 'approve') {
    try {
      await mailTo(email, 'You now have access to Lighthouse V2', accessMail(baseUrl(req)));
      mail = 'sent';
    } catch (e) {
      mail = 'Access was given, but the confirmation mail could not be sent: ' + e.message;
    }
  }
  res.json({ ...Access.list(), mail });
});

// Log in to the hub.
app.get('/auth/login', (req, res) => startGoogle(req, res, 'login'));
// A TM connects their own mailbox (send permission only).
app.get('/auth/mailbox', (req, res) => startGoogle(req, res, 'tm'));
// Connect the mailbox the hub sends from (also asks for permission to send).
app.get('/auth/google', (req, res) => startGoogle(req, res, 'send'));
// the Mail tracker page: the same mailbox, plus permission to swap its Sent copies (lib/google.js, tidySent)
app.get('/auth/mail-tracker', (req, res) => {
  if (!tutorMailsOK(req)) return res.redirect('/');
  sentStep('asked Google');
  startGoogle(req, res, 'sent');
});
// how far the last try at that permission came (never a code or a token), so a failed one can be explained
const SENT_STEPS = path.join(DATA, 'sent-permission.json');
function sentStep(step) {
  try {
    const old = readJson(SENT_STEPS, []);
    fs.writeFileSync(SENT_STEPS, JSON.stringify([...(Array.isArray(old) ? old : []), { at: new Date().toISOString(), step: String(step).slice(0, 200) }].slice(-12)));
  } catch (e) {
    console.log('[sent permission] ' + e.message);
  }
}
app.get('/auth/logout', (req, res) => {
  auth.signOut(req, res);
  res.redirect('/');
});
app.get('/auth/google/callback', async (req, res) => {
  const forSent = (auth.verify(String(req.query.state || '')) || {}).m === 'sent';
  if (forSent) sentStep(req.query.error ? 'Google said: ' + req.query.error : 'back from Google');
  if (req.query.error) return res.status(400).send(page(false, req.query.error === 'access_denied' ? 'Sign-in was cancelled.' : `Google said: ${req.query.error}`, '/'));
  try {
    const who = await G.finish(String(req.query.code || ''), String(req.query.state || ''), redirectUri(req), auth.cookies(req).tmhub_oauth);
    auth.setCookie(req, res, 'tmhub_oauth', '', 0);
    if (!G.allowed(who.email)) throw new Error(`${who.email} is not an @${G.DOMAIN} account.`);
    if (GATED && !mayLogin(who.email)) return res.status(403).send(await accessRequestPage(req, who));
    if (GATED) auth.signIn(req, res, who.email);
    rememberName(who.email, who.name);
    if (who.mode === 'tm') {
      const isTm = team().some((t) => String(t.email).toLowerCase() === who.email) || who.email === ownerEmail();
      if (!isTm) throw new Error(`${who.email} is not on the TM list, so a mailbox can't be connected for it.`);
      if (!who.canSend) throw new Error('Permission to send email was not ticked on the Google screen. Try again and allow it.');
      if (!who.refreshToken) throw new Error('Google did not return a long-term connection. Try again.');
      G.saveTm(who.email, who.name, who.refreshToken);
      return res.send(page(true, `Connected ${who.email}. Mails can now be sent from your own address when a rule asks for it. You can disconnect any time from the sidebar.`));
    }
    if (who.mode !== 'send' && who.mode !== 'sent') return res.redirect('/');
    if (GATED && who.email !== ownerEmail()) throw new Error(`Only ${ownerEmail() || 'the owner'} can connect the mailbox. You signed in as ${who.email}.`);
    if (!who.canSend) throw new Error('Permission to send email was not ticked on the Google screen. Try again and allow it.');
    if (!who.refreshToken) throw new Error('Google did not return a long-term connection. Try again.');
    G.saveSender(who.email, who.name, who.refreshToken, who.canTidy);
    if (forSent) sentStep(who.canTidy ? 'saved, permission given' : 'saved, but the new permission was not ticked');
    if (who.mode === 'sent' && !who.canTidy) return res.send(page(false, `Connected ${who.email}, but the new Gmail permission was not ticked, so opening your Sent folder can still count. Try again from the Mail tracker page and tick it.`, '/#/mailtracker'));
    res.send(page(true, who.canTidy ? `Connected ${who.email}. From the next mail, your Sent folder no longer counts as an open.` : `Connected ${who.email}. The hub will send mail from this address.`, who.mode === 'sent' ? '/#/mailtracker' : undefined));
  } catch (e) {
    if (forSent) sentStep('stopped: ' + e.message);
    res.status(400).send(page(false, e.message, '/'));
  }
});

// ---------- Each TM's own mailbox ----------
app.get('/api/my-mailbox', (req, res) => {
  if (req.role !== 'owner' && req.role !== 'tm') return res.status(403).json({ error: 'Not allowed.' });
  const me = req.user || ownerEmail();
  res.json({ email: me, connected: req.role === 'owner' ? Boolean(G.account()) : Boolean(G.tmAccount(me)) });
});
app.post('/api/my-mailbox/disconnect', (req, res) => {
  if (req.role !== 'tm') return res.status(403).json({ error: 'Only a TM can disconnect their own mailbox here.' });
  G.removeTm(req.user);
  res.json({ ok: true });
});
// Owner: who has connected
app.get('/api/mailboxes', (req, res) => {
  if (req.role !== 'owner') return res.status(403).json({ error: 'Only the owner can see this.' });
  const on = new Map(G.listTm().map((a) => [a.email, a.at]));
  res.json({ hub: G.account() ? G.account().email : null, tms: team().map((t) => ({ name: t.name, email: t.email, connected: on.has(String(t.email).toLowerCase()), at: on.get(String(t.email).toLowerCase()) || null })) });
});

// ---------- PTM remark reminders (rule 1) ----------
// A TM who conducted a PTM (Done) and has not written the remark 1 hour after it ended gets a warning mail from the
// owner's mailbox, again about every 30 minutes until it is in. 11 AM to 8 PM IST, Monday to Saturday.
const APP_URL = () => process.env.APP_URL || 'https://tm-task-mailer.vercel.app';
async function sendOneMail({ to, subject, html }) {
  if (G.account()) return G.send({ fromName: sender().name, to, subject, html });
  return mailer().sendMail({ from: `"${sender().name}" <${senderAddr()}>`, to, subject, html });
}
async function pendingRemarks() {
  const today = istDate();
  const from = addDays(today, -PRem.LOOKBACK_DAYS);
  const meetings = ManualPtm.overlay(await ptmMeetings(from, today), from, today);
  return PRem.pending(meetings, Remarks.load(), team(), Date.now());
}
async function runPtmReminders({ test = false, force = false, only = null } = {}) {
  const st = PRem.load();
  const now = istNow();
  const inWindow = now.day !== PRem.WINDOW.skipDay && mins(now.time) >= mins(PRem.WINDOW.from) && mins(now.time) <= mins(PRem.WINDOW.to);
  if (!test && !force) {
    if (!st.enabled) return { skipped: 'Reminders are switched off.' };
    if (!inWindow) return { skipped: 'Outside 11 AM to 8 PM, Monday to Saturday.' };
  }
  let list = await pendingRemarks();
  if (test && !list.length) {
    const t = team()[0];
    list = [{ tm: t, items: [{ student: 'Sample Student', studentId: '00000', start: new Date(Date.now() - 2 * 3600000).toISOString(), end: new Date(Date.now() - 3600000).toISOString(), minutes: 20 }] }];
  }
  if (only && only.length) list = list.filter((e) => only.includes(e.tm.name));
  const sent = [];
  const failed = [];
  for (const e of list) {
    const lastMs = st.last[e.tm.name] ? Date.parse(st.last[e.tm.name]) : 0;
    if (!test && !force && Date.now() - lastMs < PRem.SPACING_MIN * 60000) continue;
    const mail = PRem.buildMail(e, sender(), APP_URL() + '/#/ptm');
    try {
      await sendOneMail({ to: test ? senderAddr() : e.tm.email, subject: (test ? `[TEST for ${e.tm.name.split(' ')[0]}] ` : '') + mail.subject, html: mail.html });
      if (!test) st.last[e.tm.name] = new Date().toISOString();
      sent.push({ tm: e.tm.name, pending: e.items.length });
    } catch (err) {
      failed.push({ tm: e.tm.name, error: mailErr(err) });
    }
  }
  if (!test) {
    // a TM with nothing pending starts fresh: the next PTM is reminded as soon as its hour is up
    for (const k of Object.keys(st.last)) if (!list.some((e) => e.tm.name === k)) delete st.last[k];
    if (sent.length || failed.length) st.log = [{ at: new Date().toISOString(), sent, failed }, ...st.log].slice(0, 40);
  }
  PRem.save(st);
  return { ok: !failed.length, sent, failed, pending: list.map((e) => ({ tm: e.tm.name, count: e.items.length })) };
}
app.get('/api/ptm-reminders', async (req, res) => {
  const st = PRem.load();
  let list = [];
  let error = '';
  try {
    list = await pendingRemarks();
  } catch (e) {
    error = e.message;
  }
  res.json({
    enabled: st.enabled,
    onlySupported: true,
    rule: 'Reminder 1 hour after a PTM is done without a remark, then about every 30 minutes, 11 AM to 8 PM IST, Monday to Saturday.',
    pending: list.map((e) => ({ tm: e.tm.name, email: e.tm.email, items: e.items.map((i) => ({ student: i.student, studentId: i.studentId, start: i.start })), lastReminder: st.last[e.tm.name] || null })),
    log: st.log.slice(0, 10),
    error,
  });
});
app.post('/api/ptm-reminders/config', (req, res) => {
  const st = PRem.load();
  st.enabled = !!(req.body && req.body.enabled);
  PRem.save(st);
  res.json({ ok: true, enabled: st.enabled });
});
// One real round now, whatever the time or day (the normal schedule then carries on from the next window).
app.post('/api/ptm-reminders/send-now', async (req, res) => {
  try {
    const only = Array.isArray(req.body && req.body.only) ? req.body.only.map(String) : null;
    res.json(await runPtmReminders({ force: true, only }));
  } catch (e) {
    res.status(500).json({ error: mailErr(e) });
  }
});
app.post('/api/ptm-reminders/test', async (req, res) => {
  try {
    res.json(await runPtmReminders({ test: true }));
  } catch (e) {
    res.status(500).json({ error: mailErr(e) });
  }
});

// ---------- Scheduled jobs (Vercel Cron) ----------
// vercel.json calls these Monday to Saturday at 11:00, 17:00 and 20:00 IST.
async function sendDoneMail(t, url) {
  const owner = ownerEmail() || String(senderAddr() || '');
  if (!owner) return 'No address is set for you.';
  const cc = [...new Set([t.assigneeEmail, t.createdByEmail].map((e) => String(e || '').toLowerCase()).filter((e) => e && e !== owner.toLowerCase()))];
  const when = new Date(t.doneAt).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
  const past = Math.round((Date.parse(istDate(new Date(t.doneAt)) + 'T00:00:00Z') - Date.parse(t.due + 'T00:00:00Z')) / 86400000);
  const row = (k, v) => `<tr><td style="padding:8px 12px;background:#f4f8fc;width:130px">${k}</td><td style="padding:8px 12px">${v}</td></tr>`;
  const marks = Renew.marks();
  const students = (t.students || []).map((x) => `<a href="${escHtml(M.stuLink(x.id))}">${escHtml(x.name)}</a>${Renew.mailTag(marks, x.id)} <span style="color:#7a8799">ID ${x.id}</span>`).join('<br>');
  const notes = (t.remarks || []).map((x) => `<li><b>${escHtml(x.text)}</b> <span style="color:#7a8799">${escHtml(x.by)}</span></li>`).join('');
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#0f1b2d;max-width:620px;line-height:1.55"><p style="background:#ecfdf3;border-left:4px solid #16a34a;padding:10px 14px;margin:0 0 14px"><b>Task completed</b></p>
<table style="border-collapse:collapse;width:100%;border:1px solid #e3e9f1">${row('Task', '<b>' + escHtml(t.title) + '</b>')}${row('Assigned to', escHtml(t.assignee))}${row('Assigned by', escHtml(t.createdBy))}${students ? row('Student', students) : ''}${row('Completed', escHtml(when) + ' by ' + escHtml(t.doneBy) + (past > 0 ? ` <b style="color:#b42318">(${past} day${past === 1 ? '' : 's'} past due)</b>` : ''))}${row('Remarks', '<b>' + escHtml(t.comment).replace(/\n/g, '<br>') + '</b>')}</table>
${notes ? `<p style="margin:14px 0 4px">Notes on the task</p><ul style="margin:0;padding-left:18px">${notes}</ul>` : ''}<p style="margin:18px 0"><a href="${url}/#/tracker" style="background:#2b2f8f;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">Open the task tracker</a></p></div>`;
  const msg = { to: owner, cc: cc.length ? cc : undefined, subject: `Completed: ${t.title} (${t.assignee})`, html };
  try {
    if (G.account()) await G.send({ fromName: sender().name, ...msg });
    else await mailer().sendMail({ from: `"${sender().name}" <${senderAddr()}>`, ...msg });
    return 'sent';
  } catch (e) {
    return 'The completion mail could not be sent: ' + mailErr(e);
  }
}

// Predefined tasks follow the live Lighthouse lists: remember what is still pending, and finish the task when nothing is
async function mailAutoDone(url = APP_URL(), waitingMs = 0) {
  // a task reopened before its mail left is not mailed
  const list = TeamTasks.load().filter((x) => x.needsDoneMail && x.status === 'done' && Date.now() - Date.parse(x.doneAt) >= waitingMs);
  if (!list.length) return { sent: 0, failed: [] };
  // cleared and saved first, so a second pass or another server cannot send the same mail
  for (const t of list) TeamTasks.update(t.id, (x) => (x.needsDoneMail = false));
  await persist.push();
  const results = await Promise.all(list.map(async (t) => [t, await sendDoneMail(t, url)]));
  for (const [t, mail] of results) TeamTasks.update(t.id, (x) => (x.doneMail = mail));
  const failed = results.filter(([, m]) => m !== 'sent').map(([, m]) => m);
  return { sent: results.length - failed.length, failed };
}
function syncAutoTasks() {
  const open = TeamTasks.load().filter((t) => t.auto && t.status === 'open');
  if (!open.length) return;
  const A = loadLatest();
  const b = A && board('progress');
  if (!b) return;
  for (const t of open) {
    const left = AutoTasks.stillPending(t, b.rows.find((r) => r.name === t.assignee), A);
    if (!left) continue;
    if (left.join() === (t.auto.left || []).join() && t.auto.checkedAt) {
      if (left.length) continue;
    }
    TeamTasks.update(t.id, (x) => {
      x.auto.left = left;
      x.auto.checkedAt = A.fetchedAt;
      if (!left.length)
        Object.assign(x, { needsDoneMail: true, status: 'done', doneAt: new Date().toISOString(), doneBy: 'Automatic', comment: `Completed automatically: all ${x.auto.items.length} item${x.auto.items.length === 1 ? '' : 's'} cleared in Lighthouse.` });
    });
  }
}

// Pending-task mails (at the chosen times, Monday to Saturday). Called by hourly Vercel crons and other pings; the hub decides
// who is due. The calls in between only close the Lighthouse tasks that are finished.
async function runTaskReminders() {
  const st = TaskRem.load();
  if (!st.enabled) return { skipped: 'Task reminder mails are switched off.' };
  const waiting = () => TaskRem.due(TeamTasks.load(), st.last, istNow(), { mode: st.mode, times: st.times });
  if (!waiting().length && !TaskRem.inWindow(istNow())) return { skipped: 'Outside 10 AM to 8 PM, Monday to Saturday.' };
  // finished work should not be chased: look at fresh Lighthouse lists first
  if (TeamTasks.load().some((t) => t.auto && t.status === 'open')) {
    const A = loadLatest();
    if (!A || Date.now() - new Date(A.fetchedAt).getTime() > 20 * 60 * 1000) await refresh().catch(() => {});
    syncAutoTasks();
  }
  await mailAutoDone();
  const list = waiting();
  if (!list.length) return { sent: 0 };
  // note the slot first, so a second trigger arriving meanwhile does not mail the same person again
  for (const e of list) st.last[e.name] = e.slot;
  TaskRem.save(st);
  const errors = [];
  let sent = 0;
  for (const e of list) {
    const m = TaskRem.buildMail(e, istDate(), sender(), APP_URL(), istNow().time.slice(0, 5));
    try {
      await mailTo(e.email, m.subject, m.html);
      sent++;
    } catch (err) {
      delete st.last[e.name]; // try again at the next trigger
      errors.push(e.name + ': ' + mailErr(err));
    }
  }
  st.lastRun = { at: new Date().toISOString(), sent, errors };
  TaskRem.save(st);
  return { sent, errors };
}
// Runs a scheduled job for every team, each in its own data; another team's job needs that team's own mailbox.
async function everyTeam(job) {
  const out = {};
  for (const t of TEAMS()) {
    // a paused team (teams.json "paused": true) gets no mails, reminders or refreshes until it is switched back on
    if (t.paused) {
      out[t.id] = { skipped: 'This team is paused.' };
      continue;
    }
    out[t.id] = await inTeam(t.id, async () => {
      if (t.id !== MAIN && !G.account()) return { skipped: `${t.owner || 'The senior TM'} has not connected the mailbox yet.` };
      return job();
    }).catch((e) => ({ error: mailErr(e) }));
  }
  return out;
}
app.get('/api/cron/task-reminders', async (req, res) => {
  const out = await everyTeam(async () => {
    const r = await runTaskReminders();
    // the PTM remark reminders use the same triggers (they stay silent while switched off)
    await runPtmReminders().catch(() => {});
    return r;
  });
  const main = out[MAIN] || {};
  if (main.error) return res.status(500).json({ error: main.error, teams: out });
  res.json({ ok: true, sent: main.sent || 0, note: main.skipped || '', teams: out });
});
app.post('/api/tracker/reminders', (req, res) => {
  if (req.role !== 'owner') return res.status(403).json({ error: 'Only the owner can change this.' });
  const st = TaskRem.load();
  const b = req.body || {};
  try {
    if (b.mode !== undefined) Object.assign(st, TaskRem.cleanPlan(b));
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
  if (b.enabled !== undefined) st.enabled = Boolean(b.enabled);
  TaskRem.save(st);
  res.json({ enabled: st.enabled, mode: st.mode || 'twice', times: st.times || [] });
});

// 3 PM "no lecture uploaded" mail, Monday to Saturday: to the owner, TMs in CC (see lib/lectureAlert.js)
async function lectureMail() {
  const date = istDate();
  let rows = LectureAlert.pick(await lectureIssues(date));
  const catchups = rows.filter((r) => LectureAlert.isCatchup(r.batch)).map((r) => r.classId);
  // the mail still goes with "catchup" as the name if the batch cannot be looked up
  if (catchups.length) {
    try {
      rows = LectureAlert.withBatches(rows, LectureAlert.linkedNames(await trackerClasses(date, catchups)));
    } catch (e) {
      console.log('[lecture alert] batch names: ' + e.message);
    }
  }
  rows = LectureAlert.withSchools(rows, await batchSchools(rows.filter((r) => !r.planners.length).map((r) => r.batchId)));
  const who = LectureAlert.recipients(ownerEmail() || senderAddr(), team());
  return { date, rows, ...who, ...(rows.length ? LectureAlert.buildMail(rows, date, sender()) : {}) };
}
async function sendCc({ to, cc, bcc, subject, html, attachments, noLog, testFor }) {
  if (G.account()) return G.send({ fromName: sender().name, to, cc, bcc, subject, html, attachments, noLog, testFor });
  return mailer().sendMail({ from: `"${sender().name}" <${senderAddr()}>`, to, cc, bcc, subject, html, attachments, noLog });
}
async function runLectureAlert() {
  const now = istNow();
  const st = LectureAlert.load();
  if (!LectureAlert.due(st, now)) return { skipped: 'Not due now.' };
  let mail;
  try {
    mail = await lectureMail();
  } catch (e) {
    // not marked done, so a later trigger tries again; the owner hears about it once
    if (st.warned !== now.date) {
      LectureAlert.save({ ...st, warned: now.date });
      await mailTo(ownerEmail() || senderAddr(), 'Lecture check could not run today', `<p>The 3 PM "no lecture uploaded" check could not read Lighthouse: ${escHtml(e.message)}</p><p>The hub will try again a few times this afternoon.</p>`).catch(() => {});
    }
    throw e;
  }
  // marked and saved before sending, so a second trigger cannot send the same mail
  LectureAlert.save({ ...st, done: now.date, count: mail.rows.length, at: new Date().toISOString() });
  await persist.push();
  if (!mail.rows.length) return { sent: 0, classes: 0 };
  try {
    await sendCc(mail);
  } catch (e) {
    LectureAlert.save({ ...st, error: mailErr(e) });
    throw e;
  }
  return { sent: 1, classes: mail.rows.length };
}
app.get('/api/cron/lecture-alert', async (req, res) => {
  const out = await everyTeam(runLectureAlert);
  const main = out[MAIN] || {};
  if (main.error) return res.status(500).json({ error: main.error, teams: out });
  res.json({ ok: true, ...main, teams: out });
});
// Owner: what the mail would say right now. Sends nothing.
app.get('/api/lecture-alert', async (req, res) => {
  if (req.role !== 'owner') return res.status(403).json({ error: 'Only the owner can see this.' });
  try {
    const { rows, to, cc, subject, html } = await lectureMail();
    res.json({ classes: rows.length, to, cc, subject: subject || '', html: html || '', last: LectureAlert.load() });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 7 PM mail to the owner alone: which mails still wait for a reply, his own and others' (see lib/replyDigest.js)
async function replyDigestMail(box) {
  const got = await ReplyDigest.gather(Inbox, box, whoIs(), { save: () => persist.push() });
  return ReplyDigest.buildMail(got, { date: istDate(), me: box.me, app: APP_URL() });
}
async function runReplyDigest() {
  const now = istNow();
  const st = ReplyDigest.load();
  if (!ReplyDigest.due(st, now)) return { skipped: 'Not due now.' };
  const box = await G.reader();
  if (!box) return { skipped: 'The hub may not read the mailbox.' };
  ReplyDigest.save({ ...st, claim: new Date().toISOString() });
  await persist.push();
  try {
    const mail = await replyDigestMail(box);
    // marked and saved before sending, so a second trigger cannot send the same mail
    ReplyDigest.save({ done: now.date, at: new Date().toISOString() });
    await persist.push();
    await G.send({ fromName: sender().name, to: box.me, ...mail, noLog: true });
    return { sent: 1 };
  } catch (e) {
    // the next trigger tries again
    ReplyDigest.save({ ...st, claim: '', error: mailErr(e) });
    throw e;
  }
}
app.get('/api/cron/reply-digest', async (req, res) => {
  try {
    res.json({ ok: true, ...(await inTeam(MAIN, runReplyDigest)) });
  } catch (e) {
    res.status(500).json({ error: mailErr(e) });
  }
});
// what the mail would say right now; sends nothing
app.get('/api/reply-digest', ownMail(async (req, box) => ({ ...(await replyDigestMail(box)), last: ReplyDigest.load() })));

// Called every few minutes; reads Lighthouse only when the dashboard is due (see lib/autoRefresh.js). Answers no data.
app.get('/api/cron/refresh', async (req, res) => {
  await inTeam(MAIN, tutorDaySave).catch((e) => console.log('[tutor day] ' + e.message));
  const seen = loadLatest();
  if (!AutoRefresh.due(istNow(), seen && seen.fetchedAt)) return res.json({ ok: true, refreshed: false, at: seen ? seen.fetchedAt : null });
  try {
    const A = await refresh();
    try {
      syncAutoTasks();
    } catch (e) {
      console.log(`[refresh] tasks not updated: ${e.message}`);
    }
    res.json({ ok: true, refreshed: true, at: A.fetchedAt });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

// When the main team's saved Lighthouse login (a Bearer token) stops working, from the token itself
function mainLhUntil() {
  try {
    const t = String(process.env.LIGHTHOUSE_AUTH || '').replace(/^bearer\s+/i, '');
    const exp = JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString('utf8')).exp;
    return exp ? new Date(exp * 1000).toISOString() : null;
  } catch {
    return null;
  }
}
// Once a day (with the 10 AM refresh): mail the owner when the login ends within 3 days, or has ended
async function lhLoginWarning() {
  const until = mainLhUntil();
  if (!until) return null;
  const days = (Date.parse(until) - Date.now()) / 86400000;
  if (days > 3) return null;
  if (loadConfig().last.lhWarn === istNow().date) return null;
  const when = new Date(until).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const head = days <= 0 ? `Your Lighthouse login in the TM Hub ended on ${when}.` : `Your Lighthouse login in the TM Hub ends on ${when} (in ${Math.max(1, Math.round(days))} day${Math.round(days) > 1 ? 's' : ''}).`;
  await mailTo(ownerEmail() || senderAddr(), days <= 0 ? 'Action needed: Lighthouse login ended' : 'Lighthouse login ends soon', `<p>${head}</p><p>Until a fresh login is saved, the 11 AM, 5 PM and 8 PM mails cannot read new data. Open the hub → Settings → Lighthouse login and paste a fresh one.</p>`);
  // noted only once the mail has gone, so the next morning run tries again after a failure
  const c = loadConfig();
  c.last.lhWarn = istNow().date;
  saveConfig(c);
  return until;
}

app.get('/api/cron/:slot', async (req, res) => {
  const slot = req.params.slot;
  // With CRON_SECRET set, only Vercel's own scheduler gets in. Without it the
  // time window below still means a stray call can only start the mail that
  // was due at that time anyway, and only once a day.
  if (process.env.CRON_SECRET && req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).json({ error: 'Not allowed.' });
  if (slot === 'ptm-remarks') {
    const out = await everyTeam(() => runPtmReminders());
    const main = out[MAIN] || {};
    if (main.error) return res.status(500).json({ error: main.error, teams: out });
    return res.json({ ...main, teams: out });
  }
  // every team in turn, each in its own data and with its own mailbox
  const out = {};
  for (const t of TEAMS()) out[t.id] = t.paused ? { skipped: 'This team is paused.' } : await inTeam(t.id, () => cronSlot(slot)).catch((e) => ({ error: e.message }));
  if (slot === 'baseline') await inTeam(MAIN, () => lhLoginWarning()).catch((e) => console.log(`[login warning] ${e.message}`));
  const main = out[MAIN] || {};
  res.status(main.error ? 500 : 200).json({ ...main, teams: out });
});
async function cronSlot(slot) {
  const c = loadConfig();
  const now = istNow();
  if (slot === 'baseline') {
    const t = mins(now.time) - mins(BASELINE_AT);
    if (t < -5 || t > 55) return { skipped: 'Not the time for the 10 AM refresh.' };
    if (now.day === 'Sun') return { skipped: 'Sunday.' };
    if (c.last.baseline === now.date) return { skipped: 'Already done today.' };
    await takeBaseline();
    return { ok: true };
  }
  if (!SLOTS.includes(slot)) return { error: 'Unknown slot.' };
  const late = mins(now.time) - mins(DEFAULTS.slots[slot]);
  if (late < -5 || late > 180) return { skipped: 'Not the time for this mail.' };
  if (!c.enabled) return { skipped: 'Automatic sending is switched off.' };
  if (now.day === 'Sun') return { skipped: 'Sunday.' };
  if (c.last[slot] === now.date) return { skipped: 'Already sent today.' };
  // a team mails only from its own mailbox
  if (teamId() !== MAIN && !G.account()) return { skipped: `${teamCfg().owner || 'The senior TM'} has not connected the mailbox yet.` };
  const { entry } = await runSlot(slot);
  if (entry.skipped) return { skipped: entry.skipped };
  return { ok: entry.ok, sent: entry.sent, failed: entry.failed };
}

app.post('/api/google-client', (req, res) => {
  const id = String((req.body && req.body.id) || '').trim();
  const secret = String((req.body && req.body.secret) || '').trim();
  if (CLOUD) return res.status(400).json({ error: 'On Vercel the Google client is set in the project’s Environment Variables, not here.' });
  if (!/.apps.googleusercontent.com$/.test(id)) return res.status(400).json({ error: 'The client ID should end with .apps.googleusercontent.com' });
  if (!secret && !process.env.GOOGLE_CLIENT_SECRET) return res.status(400).json({ error: 'Paste the client secret too.' });
  saveEnv('GOOGLE_CLIENT_ID', id);
  if (secret) saveEnv('GOOGLE_CLIENT_SECRET', secret);
  res.json({ ok: true });
});
app.post('/api/google-signout', (req, res) => {
  G.signOut();
  res.json({ ok: true });
});

app.post('/api/email-check', async (req, res) => {
  try {
    if (G.account()) await G.accessToken();
    else await mailer().verify();
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: /535|BadCredentials|Username and Password/i.test(e.message) ? 'Google rejected the App Password. Create a new one at myaccount.google.com/apppasswords and save it here.' : e.message });
  }
});

app.use(Net.onError);
module.exports = app;

// A forgotten background error is written to the log; it must not stop the server for everyone else.
if (CLOUD || require.main === module) process.on('unhandledRejection', (e) => console.log(`[error] ${(e && e.stack) || e}`));

// On Vercel the app is loaded by api/index.js; only a direct start listens on a port.
if (require.main === module) app.listen(PORT, '127.0.0.1', () => {
  console.log(`TM Hub running at http://localhost:${PORT}`);
  if (process.env.OPEN_BROWSER) require('child_process').exec(`start "" http://localhost:${PORT}`);
  // Load fresh data on start if what we have is from an earlier day.
  const A = loadLatest();
  if (!A || A.date !== istNow().date) refresh().catch((e) => console.log(`[refresh] ${e.message}`));
});

// Plain-language version of the common Gmail login failure.
function mailErr(e) {
  const m = String((e && e.message) || e);
  if (/535|BadCredentials|Invalid login/i.test(m)) return smtpHost() === 'smtp.gmail.com' ? 'Gmail rejected the saved App Password. Use "Sign in with Google" in Settings instead.' : `The mail server ${smtpHost()} rejected the login. Check the username and password in Settings.`;
  return m;
}
