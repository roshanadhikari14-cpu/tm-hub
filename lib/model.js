// Turns the raw Lighthouse data into per-TM task lists, daily progress
// One student, one day: the key used to count a student once however many PTMs they had that day.
const ptmKey = (p) => `${p.date}|${String(p.studentId || p.student || '').toLowerCase().trim()}`;

// against the 11 AM baseline, statuses, hints and a performance score.
const { dur } = require('./duration');
const fs = require('fs');
const path = require('path');

const { dataDir } = require('./paths');
const DAY_DIR = () => path.join(dataDir(), 'days');
const HISTORY = () => path.join(dataDir(), 'history.json');

const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
// India is always 5 h 30 min ahead of UTC. These two run thousands of times per page, so nothing is set up again each time.
const istDay = (d) => {
  const t = new Date(d).getTime();
  return Number.isNaN(t) ? 'Invalid Date' : new Date(t + 19800000).toISOString().slice(0, 10);
};
const dayDiff = (a, b) => Math.round((new Date(`${a}T00:00:00Z`) - new Date(`${b}T00:00:00Z`)) / 86400000);
const DAY_FMT = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });
const fmtDay = (d) => {
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? 'Invalid Date' : DAY_FMT.format(t);
};
const pct = (a, b) => (b ? Math.round((100 * a) / b) : null);
const clamp = (n, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, n));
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

// Same booking tiers Roshan already uses for the daily call plan.
const tierPct = (n) => (n <= 10 ? 90 : n <= 25 ? 80 : 70);
const need = (n) => Math.ceil((n * tierPct(n)) / 100);

const TASKS = [
  { key: 'onboarding', label: 'Onboarding tasks', short: 'Onboarding', icon: '🚀', kind: 'list', weight: 5, cols: ['Student', 'Task', 'Due', 'Status'] },
  { key: 'negfb', label: 'Negative feedback', short: 'Neg. feedback', icon: '💬', kind: 'list', weight: 5, cols: ['Student', 'Class', 'Rating', 'Status'] },
  { key: 'concerns', label: 'Concerns & requests', short: 'Concerns', icon: '⚠️', kind: 'list', weight: 5, cols: ['Student', 'Type', 'Category', 'Age', 'Status'] },
  { key: 'nc15', label: 'NC-15 (no parent connect)', short: 'NC-15', icon: '📵', kind: 'list', weight: 6.5, cols: ['Student', 'Last connect', 'Days since'] },
  { key: 'talk', label: 'Talk time', short: 'Talk time', icon: '📞', kind: 'talk', weight: 40, cols: [] },
  { key: 'ic2', label: 'IC2 bookings', short: 'IC2 bookings', icon: '📈', kind: 'booking', src: 'lift', weight: 6.5, cols: ['Student', 'Grade', 'Chapter', 'Waiting since'] },
  { key: 'eval', label: 'Eval bookings', short: 'Eval bookings', icon: '📝', kind: 'booking', src: 'evalCatchup', weight: 6.5, cols: ['Student', 'Grade', 'Chapter', 'Waiting since'] },
  { key: 'chapters', label: 'Chapter planning missing', short: 'Chapters missing', icon: '📚', kind: 'list', weight: 6.5, cols: ['Batch', 'Subject', 'Missing', 'Days pending'] },
  { key: 'approvals', label: 'Pending approvals', short: 'Approvals', icon: '✅', kind: 'list', weight: 6.5, cols: ['Batch', 'Subject', 'Chapter', 'Pending', 'Status'] },
];

// Lighthouse pages: the student in Tutoring CRM, and the task itself where Lighthouse has a page for it.
const CRM = 'https://lighthouse.uprio.com/tutoring-crm';
const stuLink = (id) => (id ? `${CRM}/students/view/${encodeURIComponent(id)}` : '');
const taskLink = (sid, taskId) => (sid && taskId ? `${CRM}/task/student/${encodeURIComponent(sid)}?taskId=${encodeURIComponent(taskId)}` : '');
const schoolLink = (schoolId, grade) => (schoolId ? `https://lighthouse.uprio.com/school-planning/v2/${encodeURIComponent(schoolId)}${grade ? `?grade=${encodeURIComponent(grade)}` : ''}` : '');
const TASK_PAGE = { onboarding: `${CRM}/task`, negfb: `${CRM}/task`, ic2: `${CRM}/revision-lift`, chapters: `${CRM}/management-review`, approvals: `${CRM}/management-review` };
const taskPage = (key) => TASK_PAGE[key] || `${CRM}/tm-performance`;

const lhName = (m) => m.lighthouseName || m.name;
const firstName = (m) => m.name.split(' ')[0];

// ---------- Open items right now, per TM ----------

function openItems(A, m) {
  const tm = norm(lhName(m));
  const mine = (r) => norm(r.tmName) === tm;
  const managed = (d) => (d.tutorManagers || []).some((t) => norm(t.name) === tm);
  const today = A.date;
  const due = new Set((A.tickets.today || []).map((r) => r.feedbackId));
  const overdue = new Set((A.tickets.overdue || []).map((r) => r.feedbackId));
  const seen = new Set();
  const uniq = (id) => (seen.has(id) ? false : (seen.add(id), true));

  const onboarding = (A.onboarding || [])
    .filter((r) => mine(r) && r.taskStatus !== 'Completed' && uniq('o' + r.taskId))
    .map((r) => {
      const late = r.dueDate ? dayDiff(today, istDay(r.dueDate)) : 0;
      return {
        id: String(r.taskId),
        link: stuLink(r.studentId),
        taskLink: taskLink(r.studentId, r.taskId),
        flag: late > 0,
        sort: -late,
        cells: [r.studentName, r.taskName, r.dueDate ? fmtDay(r.dueDate) : '—', late > 0 ? `Overdue ${late}d` : late === 0 ? 'Due today' : 'Upcoming'],
      };
    });

  const negfb = (A.pcf || [])
    .filter((r) => mine(r) && r.taskStatus !== 'Completed' && uniq('n' + r.taskId))
    .map((r) => ({
      id: String(r.taskId),
      link: stuLink(r.studentId),
      taskLink: taskLink(r.studentId, r.taskId),
      flag: Number(r.feedbackRating) <= 2,
      sort: Number(r.feedbackRating) || 9,
      cells: [r.studentName, r.className || '—', r.feedbackRating ? `${r.feedbackRating}★` : '—', r.taskStatus || 'Pending'],
    }));

  const concerns = (A.tickets.all || [])
    .filter((r) => mine(r) && r.resolved !== 'Yes' && uniq('c' + r.feedbackId))
    .map((r) => {
      // Still open from last week = past its due date.
      const state = overdue.has(r.feedbackId) || r.carried ? 'Overdue' : due.has(r.feedbackId) ? 'Due today' : 'Open';
      return {
        id: r.feedbackId,
        link: stuLink(r.studentId),
        taskLink: r.studentId ? `${stuLink(r.studentId)}?activeTab=concernsAndRequests&focusFeedback=${encodeURIComponent(r.feedbackId)}` : '',
        flag: state === 'Overdue' || (r.ageDays || 0) >= 3,
        sort: state === 'Overdue' ? -100 - (r.ageDays || 0) : -(r.ageDays || 0),
        cells: [r.studentName, r.feedbackType, r.category || '—', `${r.ageDays ?? 0}d`, state],
      };
    });

  // NC-15: one row per student, longest silence first.
  const nc15 = (A.nc15 || [])
    .filter((r) => mine(r) && uniq('k' + r.studentId))
    .map((r) => {
      const d = r.daysSinceContact;
      return {
        id: String(r.studentId),
        link: stuLink(r.studentId),
        flag: d == null || d >= 25,
        sort: -(d == null ? 999 : d),
        cells: [r.studentName, r.lastContactDate ? fmtDay(r.lastContactDate) : 'Never', d == null ? '—' : `${d}d`],
      };
    });

  const booking = (list) =>
    list
      .filter((r) => mine(r) && !r.bookedAt && !r.subscriptionLapsed)
      .map((r) => {
        const age = r.createdAt ? dayDiff(today, istDay(r.createdAt)) : 0;
        return {
          id: String(r.taskId),
          link: stuLink(r.studentId),
          flag: age >= 5,
          sort: -age,
          cells: [r.studentName, r.grade ? `Class ${r.grade}` : '—', r.chapterName || '—', r.createdAt ? `${fmtDay(r.createdAt)} (${age}d)` : '—'],
        };
      });

  const chapters = (A.missingChapters || [])
    .filter((d) => managed(d))
    .map((d) => ({
      id: d.key,
      link: schoolLink(d.schoolId, d.gradeName),
      flag: (d.daysPending || 0) >= 2 || d.missingField === 'ongoing',
      sort: -(d.daysPending || 0),
      cells: [d.batchName, d.subjectName, d.missingField === 'ongoing' ? 'Ongoing chapter' : 'Next chapter', `${d.daysPending ?? 0}d`],
    }));

  const approvals = (A.health || [])
    .filter((d) => managed(d) && d.pendingApprovals > 0)
    .map((d) => {
      const ch = [d.ongoing, d.next].find((c) => c && c.approvalStatus === 'pending') || d.next || d.ongoing;
      return {
        id: d.key,
        link: schoolLink(d.schoolId, d.gradeName),
        flag: d.pendingApprovalsOverTwoDays > 0,
        sort: -(d.pendingApprovalsOverTwoDays || 0),
        cells: [d.batchName, d.subjectName, (ch && ch.chapterName) || '—', String(d.pendingApprovals), d.pendingApprovalsOverTwoDays > 0 ? 'Over 2 days' : 'New'],
      };
    });

  const byFlag = (a, b) => b.flag - a.flag || a.sort - b.sort;
  return {
    onboarding: onboarding.sort(byFlag),
    negfb: negfb.sort(byFlag),
    concerns: concerns.sort(byFlag),
    nc15: nc15.sort(byFlag),
    ic2: booking(A.liftList || []).sort(byFlag),
    eval: booking(A.evalList || []).sort(byFlag),
    chapters: chapters.sort(byFlag),
    approvals: approvals.sort(byFlag),
  };
}

// The students behind the work report's "Booked" number for one TM; null when that list was not read.
const fmtWhen = (iso) => (iso ? new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }) : '—');
// the students behind a booking task's "At 10 AM" number (the work report's to-book list), booked since or not
function toBookItems(list, m, today) {
  if (!Array.isArray(list)) return null;
  const tm = norm(lhName(m));
  return list
    .filter((r) => norm(r.tmName) === tm)
    .map((r) => ({
      id: String(r.taskId),
      link: stuLink(r.studentId),
      closed: Boolean(r.bookedAt),
      cells: [r.studentName, r.grade ? `Class ${r.grade}` : '—', r.chapterName || '—', r.createdAt ? `${fmtDay(r.createdAt)} (${dayDiff(today, istDay(r.createdAt))}d)` : '—'],
    }));
}
function bookedItems(list, m, now = Date.now()) {
  if (!Array.isArray(list)) return null;
  const tm = norm(lhName(m));
  return list
    .filter((r) => norm(r.tmName) === tm)
    .sort((a, b) => String(b.bookedAt || '').localeCompare(String(a.bookedAt || '')))
    .map((r) => ({
      id: String(r.taskId || r.studentId),
      link: stuLink(r.studentId),
      cells: [r.studentName, r.grade ? `Class ${r.grade}` : '—', r.chapterName || '—', fmtWhen(r.bookedAt), fmtWhen(r.classAt), r.tutorName || '—', r.attendance || (r.classAt && Date.parse(r.classAt) > now ? 'Upcoming' : 'Booked')],
    }));
}

// ---------- Daily baseline (taken at the 10 AM refresh) ----------

const dayFile = (date) => path.join(DAY_DIR(), `${date}.json`);
const loadDay = (date) => readJson(dayFile(date), { date, baselineAt: null, tms: {} });

// A light copy of each list item (cells and links), kept with the day's baseline
const LIST_KEYS = () => TASKS.filter((t) => t.kind === 'list').map((t) => t.key);
const snapItem = (x) => ({ cells: x.cells, link: x.link || '', taskLink: x.taskLink || '' });
function snapOf(open) {
  return Object.fromEntries(LIST_KEYS().map((k) => [k, Object.fromEntries((open[k] || []).map((x) => [x.id, snapItem(x)]))]));
}
function addSnap(base, open) {
  if (!base.snap) base.snap = {};
  let added = false;
  for (const k of LIST_KEYS()) {
    const s = (base.snap[k] = base.snap[k] || {});
    for (const x of open[k] || []) if (!s[x.id]) (s[x.id] = snapItem(x)), (added = true);
  }
  return added;
}
// The items on the 10 AM list that are no longer open
function closedItems(base, key, ids, lhStudents) {
  const s = (base && base.snap && base.snap[key]) || {};
  const byId = new Map((lhStudents || []).map((st) => [String(st.id), st]));
  return ids.map((id) => {
    if (s[id]) return { id, ...s[id] };
    // closed before its details were kept: NC-15 ids are student ids, so the name can still be found
    const st = key === 'nc15' ? byId.get(String(id)) : null;
    return { id, link: key === 'nc15' ? stuLink(id) : '', taskLink: '', cells: [st ? st.name : `Item ${id}`, ...Array(Math.max(0, (TASKS.find((t) => t.key === key).cols.length || 1) - 1)).fill('—')] };
  });
}

function ensureBaseline(A, team, reset = false) {
  const day = loadDay(A.date);
  let changed = false;
  let moved = false;
  for (const m of team) {
    // A TM whose name was corrected keeps the baseline saved under the old spelling.
    if (m.oldName && day.tms[m.oldName]) {
      if (!day.tms[m.name]) day.tms[m.name] = day.tms[m.oldName];
      delete day.tms[m.oldName];
      moved = true;
    }
    const open = openItems(A, m);
    if (day.tms[m.name] && !reset) {
      // remember every item seen today, so a closed one can still be listed by name
      if (addSnap(day.tms[m.name], open)) moved = true; // saved, but the baseline time stays
      continue;
    }
    const w = A.workDay[lhName(m)] || {};
    day.tms[m.name] = {
      snap: snapOf(open),
      ids: Object.fromEntries(Object.entries(open).map(([k, v]) => [k, v.map((x) => x.id)])),
      toBook: {
        ic2: Number((w.lift && (w.lift.toBookMorning || w.lift.toBook)) || 0),
        eval: Number((w.evalCatchup && (w.evalCatchup.toBookMorning || w.evalCatchup.toBook)) || 0),
      },
    };
    changed = true;
  }
  if (changed) day.baselineAt = A.fetchedAt;
  if (changed || moved) writeJson(dayFile(A.date), day);
  return day;
}

// ---------- One TM's day ----------

// Onboarding as Lighthouse's TM Performance counts it: this week's tasks, and what is still open from last week.
// The board's "At 10 AM" and "Closed today" are about today only, so this is what lets the two be compared.
function onboardingWeek(records, name) {
  const seen = new Set();
  const w = { due: 0, done: 0, open: 0, carried: 0 };
  for (const r of records || []) {
    if (norm(r.tmName) !== norm(name) || seen.has(String(r.taskId))) continue;
    seen.add(String(r.taskId));
    const done = r.taskStatus === 'Completed';
    if (r.carried) w.carried += done ? 0 : 1;
    else {
      w.due += 1;
      w[done ? 'done' : 'open'] += 1;
    }
  }
  return w;
}

// A TM's talk time exactly as Lighthouse's work report counts it: calls plus the PTM time in that report
function talkOf(now, before) {
  const min = (s) => Math.round((s || 0) / 60);
  const p = now || {};
  const prev = before || {};
  return {
    minutes: min(p.talkSeconds),
    callMinutes: min(p.callTalkSeconds),
    ptm: p.ptmMeetings || 0,
    ptmMinutes: min(p.ptmSeconds),
    yesterday: min(prev.talkSeconds),
    yesterdayPtm: prev.ptmMeetings || 0,
    yesterdayPtmMinutes: min(prev.ptmSeconds),
  };
}

function tmDay(A, m, cfg, slot) {
  const lh = lhName(m);
  const open = openItems(A, m);
  const day = loadDay(A.date);
  const base = day.tms[m.name];
  const w = A.workDay[lh] || {};
  const out = {};

  for (const t of TASKS) {
    if (t.kind === 'list') {
      const now = open[t.key];
      // A baseline taken before a task existed has no list for it: start from now.
      const baseIds = base && base.ids[t.key] ? base.ids[t.key] : now.map((x) => x.id);
      const still = new Set(now.map((x) => x.id));
      const closedIds = baseIds.filter((id) => !still.has(id));
      const closed = closedIds.length;
      const fresh = now.filter((x) => !baseIds.includes(x.id)).length;
      const closedList = closedItems(base, t.key, closedIds, A.students && A.students[lh]);
      out[t.key] = { morning: baseIds.length, pending: now.length, closed, fresh, target: baseIds.length, done: closed, items: now, flagged: now.filter((x) => x.flag).length, closedList, morningIds: baseIds };
      if (t.key === 'onboarding') out.onboarding.week = onboardingWeek(A.onboarding, lh);
      if (t.key === 'nc15') {
        // Target: NC-15 at or under 5% of the TM's students, so connect the rest (oldest first).
        const students = ((A.students && A.students[lh]) || []).length || w.students || 0;
        const allowed = Math.floor(students * 0.05);
        Object.assign(out.nc15, { students, allowed, target: Math.max(baseIds.length - allowed, 0), share: (A.ncShare && A.ncShare[lh]) || null });
      }
    } else if (t.kind === 'booking') {
      const s = w[t.src] || {};
      const toBookLive = Number(s.toBookMorning || s.toBook || 0);
      const morning = base && base.toBook[t.key] ? base.toBook[t.key] : toBookLive;
      const booked = Number(s.toBookBooked || 0);
      const target = need(morning);
      const items = open[t.key];
      out[t.key] = { morning, pending: Math.max(morning - booked, 0), closed: booked, fresh: 0, target, done: booked, items, flagged: items.filter((x) => x.flag).length, backlog: s.backlog, waiting: s.waiting, bookedList: bookedItems(t.key === 'ic2' ? A.liftBooked : A.evalBooked, m), morningList: toBookItems(t.key === 'ic2' ? A.liftList : A.evalList, m, A.date) };
    } else {
      const p = w.parents || {};
      const prev = (A.workPrevDay[lh] || {}).parents || {};
      // Talk time is the work report's own figure (calls plus PTMs), so it agrees with Lighthouse
      const talk = talkOf(p, prev);
      const mins = talk.minutes;
      out.talk = {
        morning: 0,
        pending: Math.max(cfg.talkTargetMin - mins, 0),
        closed: mins,
        target: cfg.talkTargetMin,
        done: mins,
        ...talk,
        connected: p.parentsConnected || 0,
        dialled: p.dialled || 0,
        uniqueDialled: p.uniqueDialled == null ? null : p.uniqueDialled,
        calls: p.connectedCalls || 0,
        items: [],
        flagged: 0,
      };
    }
    if (t.kind === 'talk') Object.assign(out.talk, liveTalk(out.talk.done, out.talk.target, A.date));
    out[t.key].status = statusOf(t, out[t.key], slot);
    out[t.key].hints = hintsFor(t, out[t.key], slot, m);
  }
  return out;
}

// Day-to-day talk time: how far along the TM should be right now. The working day for calls runs 11 AM to 8 PM IST,
// so the expected share grows evenly across it. A past day is judged against the whole target.
function liveTalk(done, target, date) {
  const now = new Date();
  const today = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const hm = now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour12: false, hour: '2-digit', minute: '2-digit' }).split(':').map(Number);
  const h = hm[0] + hm[1] / 60;
  const sunday = new Date(`${date}T12:00:00Z`).getUTCDay() === 0; // no calls are expected on Sundays
  const share = sunday ? 0 : date === today ? Math.min(Math.max((h - 11) / 9, 0), 1) : 1;
  const expected = Math.round((target || 0) * share);
  let liveStatus;
  if (done >= target) liveStatus = 'clear';
  else if (!expected) liveStatus = 'ok';
  else liveStatus = done >= expected ? 'ok' : done >= expected * 0.7 ? 'watch' : 'critical';
  const left = Math.max(target - done, 0);
  const liveHint =
    liveStatus === 'clear' ? `${dur(done)} today, target of ${dur(target)} reached.`
    : share >= 1 ? `${dur(done)} of ${dur(target)}. ${dur(left)} short for the day.`
    : share === 0 ? `${dur(done)} so far. The call window opens at 11 AM; about ${dur(target)} is expected by 8 PM.`
    : `${dur(done)} so far. About ${dur(expected)} is expected by now (target ${dur(target)} by 8 PM), ${done >= expected ? 'so on pace' : dur(expected - done) + ' behind'}.`;
  return { liveStatus, expected, liveHint };
}

// clear | ok | watch | critical, depending on the time of day.
function statusOf(t, s, slot) {
  if (t.kind === 'talk') {
    const r = s.done / (s.target || 1);
    // the calling day starts at 11 AM, so the 11 AM view shows today's time without marking anyone behind yet
    if (slot === 'morning') return r >= 1 ? 'clear' : 'ok';
    if (r >= 1) return 'clear';
    const exp = slot === 'progress' ? 0.55 : 1;
    return r >= exp ? 'ok' : r >= exp * 0.6 ? 'watch' : 'critical';
  }
  if (t.kind === 'booking') {
    if (!s.morning) return 'clear';
    const r = s.done / (s.target || 1);
    if (slot === 'morning') return s.flagged > 0 ? 'watch' : 'ok';
    if (r >= 1) return 'clear';
    const exp = slot === 'progress' ? 0.6 : 1;
    return r >= exp ? 'ok' : r >= exp * 0.5 ? 'watch' : 'critical';
  }
  if (!s.pending) return 'clear';
  if (t.key === 'nc15') {
    if (s.pending <= s.allowed) return 'ok';
    if (slot === 'morning') return s.flagged > 0 ? 'critical' : 'watch';
    const r = s.target ? s.done / s.target : 1;
    const exp = slot === 'progress' ? 0.6 : 1;
    return r >= exp ? 'ok' : slot === 'closure' || r < exp * 0.5 ? 'critical' : 'watch';
  }
  if (s.flagged > 0 && t.key !== 'negfb') return 'critical';
  if (slot === 'morning') return s.pending >= 5 ? 'watch' : 'ok';
  const r = s.target ? s.done / s.target : 0;
  const exp = slot === 'progress' ? 0.6 : 1;
  return r >= exp ? 'ok' : slot === 'closure' || r < exp * 0.5 ? 'critical' : 'watch';
}

// Practical next steps, chosen from the task's status and its oldest items.
function hintsFor(t, s, slot, m) {
  const h = [];
  const top = (s.items || [])[0];
  const late = (s.items || []).filter((x) => x.flag).length;
  switch (t.key) {
    case 'onboarding':
      if (!s.pending) return ['All onboarding tasks closed. Use the time for a welcome call to the newest parents.'];
      if (late) h.push(`${late} task${late > 1 ? 's are' : ' is'} past due. Close these first: a delayed onboarding call is the #1 reason new parents feel ignored.`);
      if (top) h.push(`Start with ${top.cells[0]} (${top.cells[1]}).`);
      h.push('Batch the First Class Calls before 1 PM; parents pick up best late morning. Log the outcome in Lighthouse straight after the call.');
      break;
    case 'negfb':
      if (!s.pending) return ['No open negative-feedback tasks. Keep it that way: call any parent whose child rated a class 2★ or below the same day.'];
      h.push('Call the parent within 24 hours: acknowledge, ask what went wrong, and agree one concrete fix (tutor change, extra class, catch-up).');
      if (s.items.some((x) => x.flag)) h.push('1–2★ ratings first. Loop in the tutor before you call so you can share what will change.');
      break;
    case 'concerns':
      if (!s.pending) return ['No open concerns. Great: a quick “all sorted?” message to last week’s complainants builds trust.'];
      if (late) h.push(`${late} concern${late > 1 ? 's are' : ' is'} overdue or 3+ days old. Resolve or escalate to Roshan today; don’t let them age further.`);
      h.push('Reply to the parent first (even if the fix takes time), then close the ticket with a clear resolution note.');
      break;
    case 'nc15': {
      if (!s.pending) return ['No NC-15 students. Every parent has heard from you in the last 15 days.'];
      h.push(`${s.pending} parent${s.pending > 1 ? 's have' : ' has'} not been connected for 15+ days. Longest silence first.`);
      if (top) h.push(`Start with ${top.cells[0]} (${top.cells[1] === 'Never' ? 'never connected' : `last connect ${top.cells[1]}`}).`);
      h.push('If the parent doesn’t pick up, send a WhatsApp update on the child’s progress and ask for a time to call. Log the connect in Lighthouse.');
      break;
    }
    case 'talk':
      if (slot === 'morning') {
        h.push(`${dur(s.done)} of talk time so far today.`);
        h.push('Spread the calls through the day from 11 AM. Monthly discussions and NC-15 parents are good long, useful calls.');
      } else if (s.done < s.target) {
        h.push(`${dur(s.done)} so far today. ${slot === 'progress' ? 'Use the 5–8 PM window, when most parents are home.' : 'Start tomorrow’s first hour with parent calls.'}`);
        if (s.dialled && s.calls / s.dialled < 0.5) h.push(`Only ${s.calls} of ${s.dialled} dials connected. Try WhatsApp first, then call at the time the parent suggests.`);
      } else h.push(`${dur(s.done)} today. Spend extra calls on parents you haven’t spoken to in 15+ days.`);
      break;
    case 'ic2':
    case 'eval': {
      const what = t.key === 'ic2' ? 'IC2 (LIFT) classes' : 'eval catch-ups';
      if (!s.morning) return [`Nothing to book for ${what} today.`];
      if (s.done >= s.morning) return [`All ${s.morning} booked. Nothing carries to tomorrow.`];
      h.push(`${s.done} of ${s.morning} ${what} booked, ${s.morning - s.done} still to book.`);
      if (s.flagged) h.push(`${s.flagged} student${s.flagged > 1 ? 's have' : ' has'} been waiting 5+ days. Book them first.`);
      h.push('Offer two specific slots on the call instead of asking “when are you free?”: it doubles the booking rate.');
      break;
    }
    case 'chapters':
      if (!s.pending) return ['Every batch has its chapters planned. Check next week’s planned chapters still match the school schedule.'];
      h.push('Fill the missing “ongoing” chapters first: a batch with no ongoing chapter can’t schedule lectures.');
      if (late) h.push(`${late} batch${late > 1 ? 'es have' : ' has'} been missing for 2+ days. Confirm with the school/tutor today and plan it.`);
      break;
    case 'approvals':
      if (!s.pending) return ['No approvals waiting on you.'];
      h.push('Review the chapter plan and approve or send back with a note. Each pending approval blocks the tutor’s plan.');
      if (late) h.push(`${late} approval${late > 1 ? 's have' : ' has'} waited over 2 days. Clear ${late > 1 ? 'them' : 'it'} first.`);
      break;
  }
  return h;
}

// ---------- Performance card ----------

// Score weights (total 100). Talk time carries 40%.
// The rest is split between the pending tasks (chapters, approvals, NC-15, IC2, Eval, PTMs booked count equally),
// onboarding, negative feedback and concerns, and TM process done.
const SCORE = [
  { key: 'talk', icon: '📞', short: 'Talk time', weight: 40 },
  { key: 'onboarding', icon: '🚀', short: 'Onboarding', weight: 5 },
  { key: 'negfb', icon: '💬', short: 'Neg. feedback', weight: 5 },
  { key: 'concerns', icon: '⚠️', short: 'Concerns', weight: 5 },
  { key: 'chapters', icon: '📚', short: 'Chapters missing', weight: 6.5 },
  { key: 'approvals', icon: '✅', short: 'Pending approvals', weight: 6.5 },
  { key: 'nc15', icon: '📵', short: 'NC-15', weight: 6.5 },
  { key: 'ic2', icon: '📈', short: 'IC2 bookings', weight: 6.5 },
  { key: 'eval', icon: '📝', short: 'Eval bookings', weight: 6.5 },
  { key: 'ptm', icon: '👪', short: 'PTMs booked', weight: 6.5 },
];
const PTM_FULL = 1; // PTMs booked for today or tomorrow for full marks (scored per day)

const NO_BATCHES = { value: null, label: 'Not counted: no batches in Lighthouse' };

function performance(A, m, cfg, today) {
  const lh = lhName(m);
  const tm = norm(lh);
  const mine = (r) => norm(r.tmName) === tm;
  const wk = A.workWeek[lh] || {};
  const owners = A.chapterOwners[lh] || {};
  // Lighthouse lists batches for other TMs but none for this one: chapters and approvals cannot be judged, so they are
  // left out of the score. An empty list (it did not load) says nothing about one TM and changes no score.
  const noBatches = Object.keys(A.chapterOwners).length > 0 && !owners.batches;
  const onb = (A.onboarding || []).filter(mine);
  const pcf = (A.pcf || []).filter(mine);
  const tickets = (A.tickets.all || []).filter(mine);
  const share = (s) => (s ? (s.booked || s.toBook ? pct(s.booked || 0, (s.booked || 0) + (s.toBook || 0)) : 100) : null);
  // Weekly work figures run up to the last working day (A.prevDate).
  const weekday = (new Date(`${A.prevDate || A.date}T00:00:00Z`).getUTCDay() + 6) % 7; // Mon = 0
  const workDays = Math.max(1, Math.min(6, weekday + 1));
  const weekTalk = Math.round(((wk.parents && wk.parents.talkSeconds) || 0) / 60);
  const pendingApprovals = (A.health || []).filter((d) => d.pendingApprovals > 0 && (d.tutorManagers || []).some((t) => norm(t.name) === tm)).length;

  const metrics = {
    onboarding: { value: onb.length ? pct(onb.filter((r) => r.taskStatus === 'Completed').length, onb.length) : 100, label: `${onb.filter((r) => r.taskStatus === 'Completed').length}/${onb.length} done (2 wks)` },
    negfb: { value: pcf.length ? pct(pcf.filter((r) => r.taskStatus === 'Completed').length, pcf.length) : 100, label: `${pcf.filter((r) => r.taskStatus === 'Completed').length}/${pcf.length} closed (2 wks)` },
    // Concerns & requests (tickets) for this TM: raised in the last 2 weeks plus any still open.
    // Open ones not yet due count as upcoming and get half credit; overdue ones cost 10 points each.
    concerns: (() => {
      const ids = new Set();
      const all = [...tickets, ...(A.tickets.today || []).filter(mine), ...(A.tickets.overdue || []).filter(mine)].filter((r) => !ids.has(r.feedbackId) && ids.add(r.feedbackId));
      const resolved = all.filter((r) => r.resolved === 'Yes').length;
      const overdue = (A.tickets.overdue || []).filter(mine).length;
      const dueToday = (A.tickets.today || []).filter(mine).length;
      const upcoming = Math.max(all.length - resolved - overdue - dueToday, 0);
      const value = all.length ? clamp(Math.round((100 * (resolved + upcoming * 0.5)) / all.length - overdue * 10)) : 100;
      return { value, label: `${resolved}/${all.length} resolved · ${overdue} overdue · ${dueToday} due today · ${upcoming} upcoming` };
    })(),
    // Scored per day: PTMs booked for today or tomorrow (the next working day; Sunday is skipped).
    ptm: (() => {
      if (!A.ptm) return { value: null, label: 'No PTM data yet' };
      let tomorrow = new Date(`${A.date}T00:00:00Z`);
      tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
      if (tomorrow.getUTCDay() === 0) tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
      tomorrow = tomorrow.toISOString().slice(0, 10);
      const mineP = A.ptm.filter((p) => norm(p.host) === tm && p.status !== 'cancelled');
      const uq = (list) => [...new Map(list.map((p) => [ptmKey(p), p])).values()];
      const t = uq(mineP.filter((p) => p.date === A.date));
      const n = uq(mineP.filter((p) => p.date === tomorrow)).length;
      const doneKeys = new Set(mineP.filter((p) => p.date === A.date && p.status === 'completed').map(ptmKey));
      const done = doneKeys.size;
      return {
        value: clamp(Math.round((100 * (t.length + n)) / PTM_FULL)),
        label: `${t.length} today${done ? ` (${done} done)` : ''} · ${n} tomorrow`,
      };
    })(),
    // "TM process completion" from Lighthouse's Student Learning Progress (since last exam): evals that needed a
    // LIFT or catch-up and got it. Average of Maths and Science.
    tmprocess: (() => {
      const pr = A.process || {};
      const get = (subj) => {
        const o = pr[subj] || {};
        const k = Object.keys(o).find((n) => norm(n) === tm);
        return k === undefined ? null : o[k];
      };
      const mth = get('Maths');
      const sci = get('Science');
      const have = [mth, sci].filter((x) => x != null);
      if (!have.length) return { value: null, label: 'Refresh to load' };
      return { value: Math.round(have.reduce((n, x) => n + x, 0) / have.length), label: `Maths ${mth ?? '—'}% · Science ${sci ?? '—'}%`, maths: mth, science: sci };
    })(),
    nc15: (() => {
      const n = (A.nc15 || []).filter(mine).length;
      const total = ((A.students && A.students[lh]) || []).length || (A.workDay[lh] || {}).students || 0;
      const share = total ? (100 * n) / total : 0;
      // Full marks at 5% or less, then 10 points off for every extra percent.
      return { value: clamp(Math.round(100 - Math.max(share - 5, 0) * 10)), label: `${n} of ${total} students (${Math.round(share)}%)` };
    })(),
    talk: { value: clamp(pct(weekTalk, workDays * cfg.talkTargetMin) || 0), label: `${Math.round(weekTalk / workDays)} min/day avg` },
    ic2: { value: share(wk.lift) ?? 100, label: `${(wk.lift && wk.lift.booked) || 0} booked, ${(wk.lift && wk.lift.toBook) || 0} waiting` },
    eval: { value: share(wk.evalCatchup) ?? 100, label: `${(wk.evalCatchup && wk.evalCatchup.booked) || 0} booked, ${(wk.evalCatchup && wk.evalCatchup.toBook) || 0} waiting` },
    chapters: noBatches ? { ...NO_BATCHES } : { value: clamp(100 - (owners.missing || 0) * 8), label: `${owners.missing || 0} missing of ${owners.batches || 0} batches` },
    approvals: noBatches ? { ...NO_BATCHES } : { value: clamp(100 - pendingApprovals * 25), label: `${pendingApprovals} pending` },
  };
  let sum = 0;
  let wsum = 0;
  for (const t of SCORE) {
    if (!metrics[t.key] || metrics[t.key].value === null) continue;
    sum += metrics[t.key].value * t.weight;
    wsum += t.weight;
  }
  const score = wsum ? Math.round(sum / wsum) : 0;
  const grade = score >= 85 ? 'Star performer' : score >= 70 ? 'On track' : score >= 50 ? 'Needs a push' : 'At risk';

  const studs = (A.students && A.students[lh]) || [];
  const avg = (k) => {
    const v = studs.map((s) => s[k]).filter((x) => typeof x === 'number');
    return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null;
  };
  const w = A.workDay[lh] || {};
  return {
    score,
    grade,
    metrics,
    students: studs.length || w.students || 0,
    avgGreen: avg('greenPct'),
    avgImprovement: avg('improvementPct'),
    // Lighthouse's own TM Performance list, the only source for NC-15 (Roshan, 29 Dec); never worked out here
    noContact15: new Set((A.nc15 || []).filter(mine).map((r) => String(r.studentId))).size,
    batches: owners.batches || 0,
    noBatches,
  };
}

// ---------- Daily score: today's tasks done so far ----------
// The leaderboard ranks on today only. Each task is scored on what was closed since the morning list
// (or booked today) against the day's target; talk time against what is expected by this hour.
// PTMs booked stay as they are (already per day). TM process done is not daily, so it is shown elsewhere, not scored.
function dayScore(tasks, perf) {
  const metrics = { ...perf.metrics };
  for (const t of TASKS) {
    const d = tasks[t.key];
    if (perf.noBatches && (t.key === 'chapters' || t.key === 'approvals')) continue; // stays "not counted"
    if (t.kind === 'talk') {
      const exp = d.expected || 0;
      metrics.talk = exp
        ? { value: clamp(pct(d.done, exp) || 0), label: `${d.done} min today · ${exp} min expected by now` }
        : { value: null, label: `${d.done} min so far · calls count from 11 AM` };
      continue;
    }
    const target = Number(d.target) || 0;
    const done = Number(d.done) || 0;
    metrics[t.key] = target
      ? { value: clamp(pct(Math.min(done, target), target)), label: `${done}/${target} done today` }
      : { value: 100, label: done ? `${done} done today · nothing left from the morning` : 'Nothing due today' };
  }
  let sum = 0;
  let wsum = 0;
  for (const t of SCORE) {
    const m = metrics[t.key];
    if (!m || m.value === null) continue;
    sum += m.value * t.weight;
    wsum += t.weight;
  }
  const score = wsum ? Math.round(sum / wsum) : 0;
  const grade = score >= 85 ? 'Star performer' : score >= 70 ? 'On track' : score >= 50 ? 'Needs a push' : 'At risk';
  return { ...perf, score, grade, metrics, daily: true };
}

// ---------- History (one row per TM per day, updated on every refresh) ----------

function recordHistory(date, rows) {
  const h = readJson(HISTORY(), {});
  h[date] = Object.fromEntries(rows.map((r) => [r.name, { score: r.perf.score, pending: Object.fromEntries(TASKS.map((t) => [t.key, r.tasks[t.key].pending])), done: Object.fromEntries(TASKS.map((t) => [t.key, r.tasks[t.key].done])) }]));
  const keep = Object.keys(h).sort().slice(-60);
  writeJson(HISTORY(), Object.fromEntries(keep.map((k) => [k, h[k]])));
}
const loadHistory = () => readJson(HISTORY(), {});

function slotNow(cfg) {
  const t = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false });
  if (t >= cfg.slots.closure) return 'closure';
  if (t >= cfg.slots.progress) return 'progress';
  return 'morning';
}

function weekView(date) {
  const now = new Date();
  const today = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const hour = Number(now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour12: false, hour: '2-digit' }));
  return new Date(`${date}T12:00:00Z`).getUTCDay() === 0 || (date === today && hour < 12);
}

function build(A, team, cfg, slot) {
  const rows = team.map((m) => {
    const tasks = tmDay(A, m, cfg, slot);
    const week = performance(A, m, cfg, A.date);
    // The day score needs part of the working day to be fair: on Sundays and before 12 PM it shows this week's score instead.
    const perf = weekView(A.date) ? { ...week, daily: false } : dayScore(tasks, week);
    const concerns = TASKS.filter((t) => tasks[t.key].status === 'critical').map((t) => t.short);
    return { name: m.name, first: firstName(m), email: m.email, photo: m.photo, lighthouseName: lhName(m), tasks, perf, concerns };
  });
  return { date: A.date, slot, fetchedAt: A.fetchedAt, errors: A.errors, rows, weekScore: weekView(A.date) };
}

module.exports = { onboardingWeek, bookedItems, toBookItems,
  talkOf,
  SCORE, TASKS, taskPage, stuLink, build, ensureBaseline, snapOf, addSnap, closedItems, loadDay, recordHistory, loadHistory, slotNow, lhName, firstName, fmtDay };
