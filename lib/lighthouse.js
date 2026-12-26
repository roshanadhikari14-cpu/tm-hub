// Pulls everything the hub needs from Lighthouse (read-only GETs) and saves
const { fetchIn } = require('./net');
// one combined file: data/latest.json.
const fs = require('fs');
const path = require('path');

const BASE = 'https://backend.uprio.com/api/v2/';
const { dataDir } = require('./paths');
const LATEST = () => path.join(dataDir(), 'latest.json');
const RENEWALS = () => path.join(dataDir(), 'renewals.json');

// The hub can give another team its own Lighthouse login: a string to use, false for "this team has none"
// (then nothing is read with the main team's login), or null for the main team's login from the environment.
let authOf = () => null;
let onRefused = () => {};
const useAuth = (fn, refused) => {
  authOf = fn;
  if (refused) onRefused = refused;
};
function headers() {
  const h = { Accept: 'application/json' };
  const own = authOf();
  if (own === false) {
    const e = new Error('This team has no Lighthouse login saved.');
    e.auth = true;
    throw e;
  }
  if (own) {
    h.Authorization = /^bearer\s/i.test(own) ? own : `Bearer ${own}`;
    return h;
  }
  if (process.env.LIGHTHOUSE_AUTH) h.Authorization = process.env.LIGHTHOUSE_AUTH;
  if (process.env.LIGHTHOUSE_COOKIE) h.Cookie = process.env.LIGHTHOUSE_COOKIE;
  return h;
}

// Chrome feed: a team whose data the hub cannot read itself (another senior TM's Lighthouse login) is filled from
// answers fetched in that senior TM's Chrome. While a feed is open for the current team, get() answers from those
// saved answers and notes every path it still needs; the browser fetches those and sends them in the next round.
const { teamId } = require('./paths');
const feeds = new Map(); // team -> { answers, missing: Set }
function feedBegin(answers) {
  feeds.set(teamId(), { answers: answers || {}, missing: new Set() });
}
function feedEnd() {
  const f = feeds.get(teamId());
  feeds.delete(teamId());
  return f ? [...f.missing] : [];
}
function fromFeed(f, p) {
  if (Object.prototype.hasOwnProperty.call(f.answers, p)) {
    const v = f.answers[p];
    if (v && typeof v === 'object' && v.__status) throw new Error(`HTTP ${v.__status} for ${p.split('?')[0]}`);
    return v;
  }
  f.missing.add(p);
  const e = new Error('Waiting for the Chrome feed.');
  e.miss = true;
  throw e;
}

// For a team the hub cannot read itself, the answers its senior TM's Chrome sent last time (set by the hub).
let snapshotOf = () => null;
const useSnapshot = (fn) => (snapshotOf = fn);
const PTM_HISTORY = /^parent-addon-sessions\/tm-meetings\/team\/history\?from=([\d-]+)&to=([\d-]+)$/;
function fromSnapshot(s, p) {
  const a = s.answers || {};
  if (Object.prototype.hasOwnProperty.call(a, p)) return fromFeed({ answers: a, missing: new Set() }, p);
  // PTM history is saved for a wide range; ptmMeetings keeps only the dates it was asked for
  const h = p.match(PTM_HISTORY);
  if (h) {
    const wide = Object.keys(a).map((k) => [k, k.match(PTM_HISTORY)]).filter(([, m]) => m && m[1] <= h[1]).sort((x, y) => (x[1][1] < y[1][1] ? -1 : 1))[0];
    if (wide) return a[wide[0]];
  }
  throw new Error(`Not in ${s.who || 'the senior TM'}'s Chrome data yet: it is read every 30 minutes, 10 AM to 8 PM.`);
}
async function get(p, tries = 2) {
  const f = feeds.get(teamId());
  if (f) return fromFeed(f, p);
  const snap = snapshotOf();
  if (snap) return fromSnapshot(snap, p);
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetchIn(60000, 'Lighthouse', BASE + p, { headers: headers() });
      if (res.status === 401) onRefused();
      if (res.status === 401 || res.status === 403) {
        const e = new Error(`Lighthouse refused the login (HTTP ${res.status}). Paste a fresh login in Settings.`);
        e.auth = true;
        throw e;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${p.split('?')[0]}`);
      return await res.json();
    } catch (e) {
      if (e.auth) throw e;
      lastErr = e;
    }
  }
  throw lastErr;
}

const istDate = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
function weekOf(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  const mon = addDays(iso, -((d.getUTCDay() + 6) % 7));
  return { start: mon, end: addDays(mon, 6) };
}

async function workList(metric, date) {
  const items = [];
  for (let page = 1; page < 20; page++) {
    const j = await get(`tm-work-report/details?period=day&date=${date}&metric=${metric}&page=${page}&pageSize=500`);
    items.push(...((j.data && j.data.items) || []));
    if (page >= ((j.data && j.data.pages) || 1)) break;
  }
  return items;
}

// This week plus last week, so tasks still open from last week are kept.
// The current week's copy of a record wins.
async function drill(section, metric, today, weeks = 2) {
  const out = new Map();
  const read = (i) => {
    const w = weekOf(addDays(today, -7 * i));
    return get(`reports/tm-performance/drilldown?startDate=${w.start}&endDate=${w.end}&section=${section}&metric=${metric}&windowStart=${addDays(today, -19)}&windowEnd=${today}`);
  };
  const answers = await Promise.all(Array.from({ length: weeks }, (_, i) => read(i)));
  for (const [i, j] of answers.entries()) {
    for (const r of (j.data && j.data.records) || []) {
      const id = r.taskId || r.feedbackId || `${r.studentId}:${r.tmName}`;
      if (!out.has(id)) out.set(id, i ? { ...r, carried: true } : r);
    }
  }
  return [...out.values()];
}

// Last working day (Mon-Sat) before the given date.
function prevWorkDay(iso) {
  let d = addDays(iso, -1);
  if (new Date(`${d}T00:00:00Z`).getUTCDay() === 0) d = addDays(d, -1);
  return d;
}

// The chapter-planning API caps each page at 25 rows, so read every page.
async function allPages(route) {
  const docs = [];
  const first = await get(`${route}?limit=100&page=1`);
  docs.push(...(first.docs || []));
  const pages = Math.min(first.totalPages || 1, 40);
  const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => get(`${route}?limit=100&page=${i + 2}`)));
  for (const j of rest) docs.push(...(j.docs || []));
  return docs;
}

// Keeps only what the profile page shows, so the saved file stays small.
function slimStudent(s) {
  return {
    id: s.studentId,
    name: s.studentName,
    grade: s.gradeName,
    school: s.schoolName,
    schoolId: s.schoolId,
    batch: s.batchName,
    level: s.mathLevel,
    oneOnOne: s.oneOnOne,
    lapsed: Boolean(s.subscriptionLapsed),
    notStarted: s.notStarted,
    joinedAt: s.joinedAt,
    nextExam: s.nextExam || null,
    greenPct: s.greenPct,
    processPct: s.processPct,
    improvementPct: s.improvementPct,
    evalCount: s.evalCount,
    liftLoad: s.liftLoad,
    catchupMissPct: s.evalCatchupMiss ? s.evalCatchupMiss.pct : null,
    lastContact: s.contact ? s.contact.lastAt : null,
    contacts30: s.contact ? s.contact.last30 : null,
  };
}

// Month-to-date attendance per student. The board gives one status per day
// plus the class types held that day, so "regular" counts the days that had a
// Regular class and whether the student was present that day.
async function attendance(tmId, from, to) {
  const out = new Map();
  for (let page = 1; page < 20; page++) {
    const j = await get(`attendance-board?page=${page}&pageSize=100&from=${from}&to=${to}&filter%5BtutorManagerId%5D%5B0%5D=${tmId}`);
    for (const d of j.docs || []) {
      const reg = (d.grid || []).filter((g) => g.classTypes && g.classTypes.split(' + ').includes('Regular') && (g.status === 'present' || g.status === 'absent'));
      out.set(d.studentId, {
        regHeld: reg.length,
        regAttended: reg.filter((g) => g.status === 'present').length,
        allHeld: d.attendance ? d.attendance.held : null,
        allAttended: d.attendance ? d.attendance.attended : null,
        streak: d.streakDays || 0,
        lastAttended: d.lastAttendedDate || null,
        onHoliday: Boolean(d.onHolidayToday),
      });
    }
    if (page >= (j.totalPages || 1)) break;
  }
  return out;
}

// "TM process completion" per TM: evals that needed a LIFT or catch-up and got it (Student Learning Progress).
function procPct(ov) {
  const out = {};
  for (const s of (ov && ov.data && ov.data.stms) || []) for (const t of s.tms || []) if (t.summary && typeof t.summary.processPct === 'number') out[t.tmName] = t.summary.processPct;
  return out;
}

// NC-15 as a share of each TM's students comes from a report that takes Lighthouse 15 seconds. Only the number of
// students is needed from it, which hardly changes in a day, so it is read again after SHARE_MS; in between, the
// counts come from the fresh NC-15 list. null when the report has to be read.
const SHARE_MS = 3 * 3600000;
function shareFrom(prior, nc15, today, nowMs = Date.now()) {
  const old = prior.ncShare;
  if (!nc15 || !old || !Object.keys(old).length || prior.date !== today || !(nowMs - Date.parse(prior.ncShareAt) < SHARE_MS)) return null;
  const out = {};
  for (const [name, x] of Object.entries(old)) out[name] = { count: name === '__all' ? nc15.length : nc15.filter((r) => r.tmName === name).length, den: x.den };
  return out;
}

async function fetchAll(team) {
  const today = istDate();
  const monthStart = `${today.slice(0, 8)}01`;
  const yesterday = prevWorkDay(today);
  const errors = [];
  const safe = async (label, fn, fallback) => {
    try {
      return await fn();
    } catch (e) {
      if (e.auth) throw e;
      errors.push(`${label}: ${e.message}`);
      return fallback;
    }
  };

  // Student lists ("All Students" tab) and this month's attendance, one pair of requests per TM. They are asked for
  // together with the lists below, using the TM ids of the last refresh, because one after another took 13 seconds.
  const prior = loadLatest() || {};
  const readTm = (m, tmId) =>
    Promise.all([
      safe(`Students of ${m.name}`, () => get(`student-learning?tmId=${tmId}`), null),
      safe(`Attendance of ${m.name}`, () => attendance(tmId, monthStart, today), null),
    ]);
  const shareDue = !shareFrom(prior, [], today);
  const early = new Map(); // Lighthouse name -> { tmId, run }
  for (const m of team) {
    const lh = m.lighthouseName || m.name;
    const tmId = (prior.workDay && prior.workDay[lh] && prior.workDay[lh].tmId) || (prior.chapterOwners && prior.chapterOwners[lh] && prior.chapterOwners[lh].tmId) || m.tmId;
    if (!tmId) continue;
    const run = readTm(m, tmId);
    run.catch(() => {}); // a refused login is reported where the answer is used
    early.set(lh, { tmId, run });
  }

  const [day, prevDay, week, evalList, liftList, evalBooked, liftBooked, missing, owners, health, onboarding, pcf, tickets, ticketsToday, ticketsOverdue, nc15List, ptm, procMaths, procScience, ncPerf, dialledList] =
    await Promise.all([
      safe('Work report (today)', () => get(`tm-work-report/overview?period=day&date=${today}`), null),
      safe('Work report (yesterday)', () => get(`tm-work-report/overview?period=day&date=${yesterday}`), null),
      // Completed days only: the week up to the last working day.
      safe('Work report (week)', () => get(`tm-work-report/overview?period=week&date=${yesterday}`), null),
      safe('Eval to-book list', () => workList('eval.toBookMorning', today), []),
      safe('IC2 to-book list', () => workList('lift.toBookMorning', today), []),
      // the students behind the report's "Booked" column (null, not empty, when it could not be read)
      safe('Eval booked list', () => workList('eval.booked', today), null),
      safe('IC2 booked list', () => workList('lift.booked', today), null),
      safe('Missing chapters', () => allPages('chapter-planning-health/missing-chapters'), []),
      safe('Chapter owners', () => get('chapter-planning-health/owners'), null),
      safe('Pending approvals', () => allPages('chapter-planning-health/health'), []),
      safe('Onboarding tasks', () => drill('onboarding', 'onbTasksDue', today), []),
      safe('Negative feedback tasks', () => drill('postClassFeedback', 'pcfTasksDue', today), []),
      safe('Concerns', () => drill('concerns', 'totalRequestsConcerns', today), []),
      safe('Concerns due today', () => drill('concerns', 'dueToday', today, 1), []),
      safe('Concerns overdue', () => drill('concerns', 'dueTillYesterday', today, 1), []),
      // Students whose parent has not been connected for 15+ days.
      safe('NC-15', () => drill('nc15', 'nc15Count', today, 1), null),
      safe('PTMs', () => ptmMeetings(addDays(today, -13), addDays(today, 2)), null),
      safe('TM process (Maths)', () => get('student-learning/overview?subject=Maths&period=last_exam'), null),
      safe('TM process (Science)', () => get('student-learning/overview?subject=Science&period=last_exam'), null),
      // NC-15 as a share of each TM's students (the TM Performance report's "NC15 %")
      safe('NC-15 share', () => {
        if (!shareDue) return null;
        const w = weekOf(today);
        return get(`reports/tm-performance?startDate=${w.start}&endDate=${w.end}&windowStart=${addDays(today, -19)}&windowEnd=${today}`);
      }, null),
      // every parent dial of today (connected or not), to count the different students each TM tried
      safe('Dialled calls', () => workList('parents.dialled', today), null),
    ]);

  const nc15 = nc15List || [];
  let ncShare = {};
  let ncShareAt = new Date().toISOString();
  if (!shareDue) {
    ncShareAt = prior.ncShareAt;
    ncShare = shareFrom(prior, nc15List, today) || prior.ncShare; // the list did not come: keep the last share
  } else {
    const d = ncPerf && ncPerf.data;
    const sm = (d && d.overall && d.overall.currentWeek && d.overall.currentWeek.summary) || null;
    if (sm && sm.nc15Denominator != null) ncShare.__all = { count: sm.nc15Count, den: sm.nc15Denominator };
    for (const s of (d && d.bySrTm) || []) for (const t of s.byTm || []) {
      const x = t.currentWeek && t.currentWeek.summary;
      if (x && x.nc15Denominator != null) ncShare[t.tmName] = { count: x.nc15Count, den: x.nc15Denominator };
    }
  }

  // Nothing came back at all (no internet, Lighthouse down): keep the data we already have.
  if (!day && !week && errors.length >= 10) throw new Error('Lighthouse could not be reached. The last saved data is still shown.');

  const tmSummaries = (ov) => {
    const out = {};
    for (const s of (ov && ov.data && ov.data.stms) || []) for (const t of s.tms || []) out[t.tmName] = { tmId: t.tmId, ...t.summary };
    return out;
  };
  const workDay = tmSummaries(day);
  // Unique students dialled today, per TM (several dials to one parent count once)
  if (dialledList) {
    const seen = {};
    for (const x of dialledList) if (x.tmName && x.studentId) (seen[x.tmName] = seen[x.tmName] || new Set()).add(String(x.studentId));
    for (const [name, w] of Object.entries(workDay)) if (w.parents) w.parents.uniqueDialled = seen[name] ? seen[name].size : 0;
  }
  const workWeek = tmSummaries(week);

  const chapterOwners = {};
  for (const s of (owners && owners.data && owners.data.stms) || []) for (const t of s.tms || []) chapterOwners[t.tmName] = { tmId: t.tmId, ...t.summary };

  const students = {};
  const lists = await Promise.all(
    team.map((m) => {
      const lh = m.lighthouseName || m.name;
      const tmId = (workDay[lh] && workDay[lh].tmId) || (chapterOwners[lh] && chapterOwners[lh].tmId) || m.tmId;
      if (!tmId) return null;
      const e = early.get(lh);
      return e && String(e.tmId) === String(tmId) ? e.run : readTm(m, tmId); // asked again only when the id changed
    })
  );
  for (const [i, m] of team.entries()) {
    if (!lists[i]) continue;
    const lh = m.lighthouseName || m.name;
    const [j, att] = lists[i];
    if (j && j.data && j.data.students) students[lh] = j.data.students.map(slimStudent);
    if (att && students[lh]) for (const st of students[lh]) st.att = att.get(st.id) || null;
    // Lighthouse did not answer: keep the list from the last good refresh
    if (!students[lh] && prior.students && prior.students[lh]) students[lh] = prior.students[lh];
  }

  // Next renewal date: Lighthouse only gives it one student at a time, so keep what we
  // learn and re-ask only for new students, passed dates, or answers older than a week.
  {
    let known = {};
    try {
      known = JSON.parse(fs.readFileSync(RENEWALS(), 'utf8'));
    } catch {}
    const all = Object.values(students).flat();
    const now = Date.now();
    const stale = (k) => !k || now - k.at > 7 * 864e5 || (k.date && new Date(k.date).getTime() < now && now - k.at > 6 * 36e5);
    const todo = [...new Set(all.map((s) => s.id))].filter((id) => stale(known[id]));
    const stopAt = now + (process.env.VERCEL ? 12000 : 90000);
    let failed = 0;
    const worker = async () => {
      while (todo.length && Date.now() < stopAt && failed < 15) {
        const id = todo.shift();
        try {
          const j = await get(`subscriptions/${id}`, 1);
          const rec = (j && j.data && j.data.subscriptionRec) || {};
          // Lighthouse shows the day after "valid till" as the due date.
          known[id] = { at: Date.now(), date: rec.validTill ? new Date(new Date(rec.validTill).getTime() + 1).toISOString() : null, auto: Boolean(rec.renew) };
        } catch (e) {
          if (e.miss) continue; // the Chrome feed fetches it in the next round
          if (e.auth) known[id] = { at: Date.now(), date: null };
          failed++;
        }
      }
    };
    await Promise.all(Array.from({ length: 8 }, worker));
    if (failed >= 15) errors.push('Renewal dates: Lighthouse did not answer for some students.');
    const ids = new Set(all.map((s) => String(s.id)));
    for (const k of Object.keys(known)) if (!ids.has(k)) delete known[k];
    try {
      fs.mkdirSync(dataDir(), { recursive: true });
      fs.writeFileSync(RENEWALS(), JSON.stringify(known));
    } catch {}
    for (const s of all) s.renewal = (known[s.id] && known[s.id].date) || null;
  }

  // Student passcodes (Lighthouse's "View Passcodes" answer), kept per student and re-read once a week, so the
  // students pages can show them at once. Saved apart from the day's data; the hub decides who may see which.
  {
    const file = passcodeFile();
    let known = {};
    try {
      known = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {}
    const ids = [...new Set(Object.values(students).flat().map((s) => String(s.id)))];
    const now = Date.now();
    const todo = ids.filter((id) => !known[id] || now - known[id].at > 7 * 864e5);
    const stopAt = now + (process.env.VERCEL ? 15000 : 90000);
    let failed = 0;
    const worker = async () => {
      while (todo.length && Date.now() < stopAt && failed < 15) {
        const id = todo.shift();
        try {
          const j = await get(`students/${Number(id)}/send-passcode`, 1);
          known[id] = { code: String(((j && j.data) || {}).passcode || ''), at: Date.now() };
        } catch (e) {
          if (e.miss) continue; // the Chrome feed fetches it in the next round
          failed++;
        }
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    const keep = new Set(ids);
    for (const k of Object.keys(known)) if (!keep.has(k)) delete known[k];
    try {
      fs.mkdirSync(dataDir(), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(known));
    } catch {}
  }

  const data = {
    fetchedAt: new Date().toISOString(),
    date: today,
    prevDate: yesterday,
    monthStart,
    errors,
    workDay,
    workPrevDay: tmSummaries(prevDay),
    workWeek,
    evalList,
    liftList,
    evalBooked,
    liftBooked,
    missingChapters: missing,
    chapterOwners,
    health,
    onboarding,
    pcf,
    tickets: { all: tickets, today: ticketsToday, overdue: ticketsOverdue },
    nc15,
    ncShare,
    ncShareAt,
    ptm,
    process: { Maths: procPct(procMaths), Science: procPct(procScience) },
    students,
  };
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(LATEST(), JSON.stringify(data));
  return data;
}

const passcodeFile = () => path.join(dataDir(), 'passcodes.json');
// { studentId: passcode } as saved by the last refresh
function loadPasscodes() {
  try {
    const k = JSON.parse(fs.readFileSync(passcodeFile(), 'utf8'));
    return Object.fromEntries(Object.entries(k).filter(([, v]) => v && v.code).map(([id, v]) => [id, v.code]));
  } catch {
    return {};
  }
}

function loadLatest() {
  try {
    return JSON.parse(fs.readFileSync(LATEST(), 'utf8'));
  } catch {
    return null;
  }
}

// Parent-teacher meetings (PTMs) the team hosts, from Lighthouse's Parent Meetings page.
// History stops at today, so today's meetings still to come are added from the team list.
async function ptmMeetings(from, to) {
  const [hist, upcoming] = await Promise.all([
    get(`parent-addon-sessions/tm-meetings/team/history?from=${from}&to=${to}`),
    get('parent-addon-sessions/tm-meetings/team').catch(() => null),
  ]);
  const byId = new Map();
  for (const m of [...(((hist || {}).data || {}).meetings || []), ...(((upcoming || {}).data) || [])]) {
    if (!m || !m.sessionId || (m.date && (m.date < from || m.date > to))) continue;
    byId.set(m.sessionId, {
      id: m.sessionId,
      slotId: m.slotId || '',
      host: m.hostName || '',
      hostId: m.hostId,
      studentId: m.studentId,
      student: m.studentName || `Student #${m.studentId}`,
      date: m.date,
      slot: m.slotTime,
      start: m.meetingStartTime,
      end: m.meetingEndTime,
      status: m.status,
      parentJoined: m.parentJoined,
      parentMinutes: m.attendedSeconds == null ? null : Math.round(m.attendedSeconds / 60),
      recording: Boolean(m.hasRecording),
      agenda: m.agenda || '',
      with: (m.attendees || []).map((a) => a.name).filter(Boolean),
    });
  }
  return [...byId.values()].sort((a, b) => String(a.start).localeCompare(String(b.start)));
}

// Recordings of one finished PTM, as short-lived signed links (for the owner's PC only).
async function ptmRecordings(slotId) {
  const j = await get(`parent-addon-sessions/${encodeURIComponent(slotId)}/recording`);
  const recs = ((j && j.data) || {}).recordings || [];
  const out = [];
  for (const r of recs) {
    if (!r.ready || r.isArchived) return { ready: false, links: [] };
    const p = await get(`parent-addon-sessions/${encodeURIComponent(slotId)}/recording/play?url=${encodeURIComponent(r.url)}`);
    const url = p && p.data && p.data.url;
    if (url) out.push(url);
  }
  return { ready: out.length > 0, links: out };
}

// One student's passcode (it logs the student into the student app and the coach platform). This is the call Lighthouse's own
// "View Passcodes" dialog makes when it opens, and the dialog reads data.passcode from the answer. Asked one student at a time.
async function studentPasscode(studentId) {
  const j = await get(`students/${Number(studentId)}/send-passcode`, 1);
  return String(((j && j.data) || {}).passcode || '');
}

// Every PTM ever booked for one student (any TM), with the parent's name.
async function studentPtms(studentId) {
  const j = await get(`parent-addon-sessions/tm-meetings?studentId=${Number(studentId)}`);
  return ((j && j.data) || []).map((m) => ({
    id: m.id,
    host: m.hostName || '',
    date: m.date,
    start: m.meetingStartTime,
    end: m.meetingEndTime,
    status: m.status,
    parent: m.guardianName || '',
    agenda: (m.meta && m.meta.agenda) || '',
    bookedFrom: (m.meta && m.meta.bookedFrom) || '',
    bookedAt: m.createdAt || null,
    cancelReason: (m.meta && (m.meta.cancelReason || m.meta.cancellationReason)) || '',
  }));
}

// The day's classes with a lecture planning issue (Command Center → Lecture Planning)
async function lectureIssues(date) {
  const at = (t) => encodeURIComponent(`${date}T${t}+05:30`);
  const q = `filter%5BclassDate%5D%5B%24gte%5D=${at('00:00:00.000')}&filter%5BclassDate%5D%5B%24lte%5D=${at('23:59:59.999')}`;
  const docs = [];
  for (let page = 1; page <= 20; page++) {
    const j = await get(`lecture-scheduling-validation?pageSize=100&page=${page}&${q}`);
    if (!Array.isArray(j.docs)) throw new Error('Lighthouse sent no lecture planning list.');
    docs.push(...j.docs);
    if (page >= (j.totalPages || 1)) break;
  }
  return docs;
}

// The day's classes by ID as the Lecture Tracker reads them, with the batches each is linked to
async function trackerClasses(date, ids) {
  const at = (t) => encodeURIComponent(`${date}T${t}+05:30`);
  const q = [...ids.map((id, i) => `filter%5Bid%5D%5B${i}%5D=${Number(id)}`), `filter%5BmeetingStartTime%5D%5B%24gte%5D=${at('00:00:00.000')}`, `filter%5BmeetingStartTime%5D%5B%24lte%5D=${at('23:59:59.999')}`].join('&');
  const docs = [];
  const batches = [];
  for (let page = 1; page <= 10; page++) {
    const j = await get(`classes/lecture-planner?pageSize=100&page=${page}&${q}`);
    if (!Array.isArray(j.docs)) throw new Error('Lighthouse sent no class list.');
    docs.push(...j.docs);
    batches.push(...(j.batches || []));
    if (!j.hasNextPage) break;
  }
  return { docs, batches };
}

// The schools of each batch, from the batch's own record. A batch that cannot be read is left out.
async function batchSchools(ids) {
  const out = new Map();
  await Promise.all(
    [...new Set(ids.filter(Boolean))].map(async (id) => {
      try {
        const j = await get(`batches/${Number(id)}`);
        const b = j.data || j;
        out.set(id, b.schoolIds || []);
      } catch (e) {
        console.log(`[batch ${id}] school: ${e.message}`);
      }
    })
  );
  return out;
}

module.exports = {
  useAuth,
  useSnapshot,
  loadPasscodes,
  slimStudent,
  feedBegin,
  feedEnd, studentPasscode, batchSchools, fetchAll, shareFrom, loadLatest, istDate, addDays, ptmMeetings, ptmRecordings, studentPtms, lectureIssues, trackerClasses };
