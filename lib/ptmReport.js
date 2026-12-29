// "Create PTM report": builds a 3-page parent plan for one student from Lighthouse, in four steps
// that the browser runs one after another (each fits in one server request):
//   gather  → student, report list, school chapter plan, exams, past PTMs
//   read    → text of a report PDF, and the photos of questions with mistakes
//   write   → free Gemini writes the plan (JSON) from that material (Claude only when PTM_AI=claude)
//   publish → PDF in the UPRIO design, uploaded to the Google Drive folder
const path = require('path');
const { fetchIn } = require('./net');
const fs = require('fs');
const GM = require('./gemini');
const MO = require('./ptmMonths');
const NB = require('./ptmNotebook');
const pdfread = require('./pdfread');
const T = require('./ptmTemplate');
const PA = require('./ptmAuto');
const CH = require('./ptmChapters');
const SK = require('./ptmSkills');
const SP = require('./ptmSkillsPage');
const G = require('./google');

const BASE = 'https://backend.uprio.com/api/v2/';
const MODEL = 'claude-opus-5-5';
const gradeCache = new Map();
const GRADE_POOL = ['65a62b9fbd260fbc50701e1b', '65a62b9fbd260fbc50701e1c', '65a62b9fbd260fbc50701e1f', '65a62b9fbd260fbc50701e19', '65a62b9fbd260fbc50701e22', '65a62b9fbd260fbc50701e23', '65a62b9fbd260fbc50701e24', '65a62b9fbd260fbc50701e25', '65a62b9fbd260fbc50701e20', '65a62b9fbd260fbc50701e21'];
async function gradeOk(schoolId, gradeId, grade) {
  const cp = await lh(`school-planner/chapter-planning?schoolId=${schoolId}&gradeId=${gradeId}&subjectName=Maths&academicYear=2026-27`).catch(() => null);
  return !!cp && (cp.batches || []).some((b) => new RegExp('Class ' + Number(grade) + '(?!\\d)').test(b.batchName));
}
async function findGrade(schoolId, grade) {
  const k = schoolId + '|' + grade;
  if (gradeCache.has(k)) return gradeCache.get(k);
  for (const g of GRADE_POOL) if (await gradeOk(schoolId, g, grade)) { gradeCache.set(k, g); return g; }
  return null;
}
const GRADE_IDS = { 6: '65a62b9fbd260fbc50701e1b', 7: '65a62b9fbd260fbc50701e1c', 8: '65a62b9fbd260fbc50701e1f' };

function headers() {
  const h = { Accept: 'application/json' };
  if (process.env.LIGHTHOUSE_AUTH) h.Authorization = process.env.LIGHTHOUSE_AUTH;
  if (process.env.LIGHTHOUSE_COOKIE) h.Cookie = process.env.LIGHTHOUSE_COOKIE;
  return h;
}
async function lh(p) {
  const r = await fetchIn(60000, 'Lighthouse', BASE + p, { headers: headers() });
  if (r.status === 401 || r.status === 403) throw new Error('Lighthouse refused the login. Paste a fresh login in Settings.');
  if (!r.ok) throw new Error(`Lighthouse HTTP ${r.status} for ${p.split('?')[0]}`);
  const j = await r.json();
  return j.data ?? j;
}
const arr = (d) => (Array.isArray(d) ? d : (d && (d.docs || d.reports || d.items)) || []);
const day = (x) => (x ? String(x).slice(0, 10) : '');
const istDay = (x) => (x ? new Date(new Date(x).getTime() + 5.5 * 3600000).toISOString().slice(0, 10) : '');
const istToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

// ---------- 1. gather ----------
async function gather(studentId, latest, win) {
  win = ['30', '60', 'all'].includes(String(win)) ? String(win) : '30';
  const id = Number(studentId);
  if (!id) throw new Error('Enter a valid student ID.');
  const found = arr((await lh(`student-learning/search?q=${id}`)).students).find((s) => Number(s.studentId) === id);
  if (!found) throw new Error(`Student ${id} was not found in Lighthouse.`);
  // School and batch from the hub's latest pull (all TMs' students).
  let hub = null;
  for (const list of Object.values((latest && latest.students) || {})) {
    hub = (list || []).find((s) => Number(s.id) === id);
    if (hub) break;
  }
  const [monthly, mathEval, sciEval, examDocs, ptms, mathCh, sciCh] = await Promise.all([
    lh(`learning-process-tasks/monthly-updates/student/${id}`).catch(() => []),
    lh(`learning-process-tasks/evaluation-reports/student/${id}?subject=math`).catch(() => []),
    lh(`learning-process-tasks/evaluation-reports/student/${id}?subject=science`).catch(() => []),
    lh(`exam-paper-student-reports?studentId=${id}`).catch(() => null),
    lh(`parent-addon-sessions/tm-meetings?studentId=${id}`).catch(() => []),
    lh(`learning-process-tasks/chapter-reports/student/${id}?subject=math`).catch(() => []),
    lh(`learning-process-tasks/chapter-reports/student/${id}?subject=science`).catch(() => []),
  ]);
  const months = arr(monthly).filter((r) => r.pdfUrl && r.status === 'completed').sort((a, b) => String(b.reportMonth).localeCompare(String(a.reportMonth)));
  const m = months[0];
  const earlier = months.slice(1, win === '30' ? 1 : win === '60' ? 2 : 14);
  const since = win === 'all' ? '0000-00-00' : new Date(Date.now() - (win === '60' ? 75 : 45) * 86400000).toISOString().slice(0, 10);
  const perSubject = win === 'all' ? 4 : win === '60' ? 3 : 2;
  const pick = (list, subject) =>
    arr(list)
      .filter((r) => r.pdfUrl && r.status === 'completed' && day(r.evalDate || r.generatedAt) >= since)
      .sort((a, b) => String(b.evalDate || b.generatedAt).localeCompare(String(a.evalDate || a.generatedAt)))
      .slice(0, perSubject)
      .map((r) => ({ url: r.pdfUrl, subject, date: day(r.evalDate || r.generatedAt), chapters: r.chapterName || '' }));
  let evals = [...pick(mathEval, 'Maths'), ...pick(sciEval, 'Science')];

  // Chapter reports: this month and last month (30-day window), more for the longer windows
  const nowIst = new Date(Date.now() + 5.5 * 3600000);
  const prevStart = new Date(Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
  const chSince = win === 'all' ? '0000-00-00' : win === '60' ? new Date(Date.now() - 100 * 86400000).toISOString().slice(0, 10) : prevStart;
  let chapterReports = [...arr(mathCh), ...arr(sciCh)]
    .filter((r) => r.pdfUrl && r.status === 'completed' && day(r.lastClassDate || r.generatedAt) >= chSince)
    .sort((a, b) => String(b.lastClassDate || b.generatedAt).localeCompare(String(a.lastClassDate || a.generatedAt)))
    .slice(0, win === 'all' ? 60 : 8)
    .map((r) => ({ url: r.pdfUrl, subject: r.subject, name: r.chapterName, first: r.firstClassDate, last: r.lastClassDate || r.generatedAt, taught: r.taught, mastered: r.mastered, pct: r.masteryPct, improvement: r.improvementPct }));
  let examReports = arr(examDocs && examDocs.docs ? examDocs.docs : examDocs)
    .filter((d) => d && d.report && d.examName)
    .slice(0, 4)
    .map((d) => ({ subject: d.subjectName, exam: d.examName, date: day(d.examDate), taught: d.report.taughtPct, evaluated: d.report.evaluatedPct, chapters: d.syllabusChapters }));

  // School chapter plan for the student's own batch, and upcoming exams.
  const schoolId = hub && hub.schoolId;
  let gradeId = (arr(examDocs)[0] || {}).gradeId || GRADE_IDS[Number(found.gradeName)];
  // classes the table does not know (9, 10 ...) or a stale id: find the grade whose batches at this school say "Class N"
  if (schoolId && (!gradeId || !(await gradeOk(schoolId, gradeId, found.gradeName)))) gradeId = (await findGrade(schoolId, found.gradeName)) || gradeId;
  const batchNo = hub && (String(hub.batch || '').match(/Batch \d+/) || [])[0];
  const plan = [];
  const exams = [];
  const syllabus = {}; // the chapters of each subject's next exam (from the school planner)
  if (schoolId && gradeId) {
    const ex = await lh(`students/schools/${schoolId}/exam-schedules?academicYear=2026-27&gradeId=${gradeId}`).catch(() => null);
    const target = {}; // subject -> the earliest exam still to be written (today counts)
    for (const e of (ex && ex.examSchedules) || [])
      for (const s of e.subjects || []) {
        if (!['Maths', 'Science'].includes(s.subjectName) || istDay(s.examDate) < istToday()) continue;
        const d = istDay(s.examDate);
        if (!target[s.subjectName] || d < target[s.subjectName].date) target[s.subjectName] = { id: e.id, name: e.examName, date: d, confirmed: !!s.isSyllabusConfirmed };
      }
    for (const subj of ['Maths', 'Science']) {
      const cp = await lh(`school-planner/chapter-planning?schoolId=${schoolId}&gradeId=${gradeId}&subjectName=${subj}&academicYear=2026-27`).catch(() => null);
      if (!cp) continue;
      const B = (cp.batches || []).find((b) => batchNo && b.batchName.startsWith(batchNo + ' '));
      if (!B) continue;
      const mine = (cp.rows || []).map((r) => ({ r, b: (r.batches || []).find((x) => x.batchId === B.batchId) })).filter((x) => x.b);
      const tg = target[subj];
      const nextOf = (x) => (x.r.examMappings || []).find((e) => (tg ? e.examId === tg.id : e.kind === 'next'));
      let inExam = mine.filter((x) => nextOf(x));
      const official = inExam.filter((x) => x.r.confidence && x.r.confidence.level === 'confirmed');
      if (((tg && tg.confirmed) || (!tg && cp.exams && cp.exams.next && cp.exams.next.isSyllabusConfirmed)) && official.length) inExam = official;
      if (inExam.length) {
        const ex0 = nextOf(inExam[0]);
        syllabus[subj] = { exam: ex0.examName, date: istDay(ex0.examDate), status: '', chapters: [...new Map(inExam.map((x) => [String(x.r.chapterName).toLowerCase().trim(), { name: x.r.chapterName, status: x.b.status }])).values()] };
      }
      const rows = mine
        .filter((x) => x.b && x.b.status !== 'completed')
        .sort((a, b) => (a.b.queuePosition ?? 99) - (b.b.queuePosition ?? 99))
        .slice(0, 8);
      for (const { r, b } of rows)
        plan.push(`${subj}: ${r.chapterName} — ${b.status}${b.estimatedTeachCompletionOn ? `, expected done ${day(b.estimatedTeachCompletionOn)}` : ''}${(r.examMappings || []).filter((e) => e.kind !== 'over').map((e) => `, in ${e.examName} (${day(e.examDate)})`).join('')}`);
    }
    for (const e of (ex && ex.examSchedules) || [])
      for (const s of e.subjects || []) if (['Maths', 'Science'].includes(s.subjectName) && istDay(s.examDate) >= istToday()) {
        if (syllabus[s.subjectName] && syllabus[s.subjectName].exam === e.examName) syllabus[s.subjectName].status = s.dateStatus || '';
        exams.push(`${e.examName} · ${s.subjectName} · ${istDay(s.examDate)} (${s.dateStatus})`);
      }
  }
  // The exam's own chapters always get their latest reports, even when they are older than the 30-day window
  // (a Science chapter taught in September still matters for a late-November exam).
  const nm = (x) => String(x).toLowerCase().replace(/[^a-z0-9]/g, '');
  const subjOf = (s) => (String(s).toLowerCase().startsWith('sci') ? 'Science' : 'Maths');
  const inSyl = (sub, name) => {
    const l = syllabus[sub] && syllabus[sub].chapters;
    return !!l && l.some((c) => nm(c.name) === nm(name));
  };
  const hasSyl = Object.keys(syllabus).length > 0;
  // Since joining there can be dozens of chapters: only the exam's own chapters get their answer photos read
  if (win === 'all') chapterReports = chapterReports.map((x) => ({ ...x, noPhotos: hasSyl ? !inSyl(subjOf(x.subject), x.name) : true }));
  if (hasSyl) {
    // only the upcoming exam's coverage strip, not an old one
    examReports = examReports.filter((e) => syllabus[e.subject] && syllabus[e.subject].exam === e.exam);
    const have = new Set(chapterReports.map((c) => subjOf(c.subject) + nm(c.name)));
    const extra = [...arr(mathCh), ...arr(sciCh)]
      .filter((r) => r.pdfUrl && r.status === 'completed' && r.chapterName && inSyl(subjOf(r.subject), r.chapterName) && !have.has(subjOf(r.subject) + nm(r.chapterName)))
      .sort((a, b) => String(b.lastClassDate || b.generatedAt).localeCompare(String(a.lastClassDate || a.generatedAt)))
      .map((r) => ({ url: r.pdfUrl, subject: r.subject, name: r.chapterName, first: r.firstClassDate, last: r.lastClassDate || r.generatedAt, taught: r.taught, mastered: r.mastered, pct: r.masteryPct, improvement: r.improvementPct }));
    chapterReports = [...chapterReports, ...extra];
    // evaluations that covered an exam chapter (latest two per subject, beyond the date window)
    const haveEv = new Set(evals.map((e) => e.url));
    for (const [list, sub] of [[mathEval, 'Maths'], [sciEval, 'Science']]) {
      const more = arr(list)
        .filter((r) => r.pdfUrl && r.status === 'completed' && !haveEv.has(r.pdfUrl) && String(r.chapterName || '').split(/\s*,\s*/).some((n) => n && inSyl(sub, n)))
        .sort((a, b) => String(b.evalDate || b.generatedAt).localeCompare(String(a.evalDate || a.generatedAt)))
        .slice(0, Math.max(0, 3 - evals.filter((e) => e.subject === sub).length))
        .map((r) => ({ url: r.pdfUrl, subject: sub, date: day(r.evalDate || r.generatedAt), chapters: r.chapterName || '' }));
      evals = [...evals, ...more];
    }
  }
  const meetings = arr(ptms)
    .slice(-4)
    .map((p) => `${p.date} ${p.status}${p.meta && p.meta.agenda ? ` — agenda: ${p.meta.agenda}` : ''}`);
  return {
    student: { id, name: found.studentName, grade: String(found.gradeName || ''), school: found.schoolName || (hub && hub.school) || '', tm: found.tmName || '' },
    window: win,
    monthly: m ? { url: m.pdfUrl, month: m.reportMonth } : null,
    earlier: earlier.map((r) => ({ url: r.pdfUrl, month: r.reportMonth })),
    evals,
    chapterReports,
    examReports,
    plan,
    syllabus,
    exams,
    meetings,
  };
}

// ---------- 2. read ----------
// The student's own handwriting is a coloured photo; the plain question image has no colour and is mostly white.
// A coloured figure printed in the question (a number pyramid, a chart) is made of a few exact colours, so it is not a photo.
const ownWork = (p) => p.sat >= 10 && p.flat < 0.7 && p.lum < 245 && p.drawn < 0.3;
// The student's photo for the question on this page. A long question pushes it to the next page, which then has no heading of its own.
async function workPhoto(doc, pages, i, heading) {
  let figure; // the coloured figure printed in the question, when it has one
  for (const k of [i, i + 1]) {
    if (k >= pages.length || (k > i && pages[k].some((l) => heading.test(l)))) break;
    const all = (await pdfread.pagePhotos(doc, k + 1)).sort((a, b) => b.w * b.h - a.w * a.h);
    figure = figure || (all.find((p) => p.sat >= 10 && p.drawn >= 0.3) || {}).b64;
    const best = all.find(ownWork);
    if (best) return { ...best, figure };
  }
  return null;
}
const STATUS = /^(FULLY UNDERSTOOD|UNDERSTANDS CONCEPT, MISTAKE IN STEPS|MISTAKE IN STEPS|CONCEPT NOT CLEAR|COULD NOT SOLVE|COULD NOT ANSWER|NOT UNDERSTOOD|NOT ATTEMPTED|PARTIALLY UNDERSTOOD)$/;
const RANK = { 'UNDERSTANDS CONCEPT, MISTAKE IN STEPS': 0, 'MISTAKE IN STEPS': 0, 'PARTIALLY UNDERSTOOD': 1, 'CONCEPT NOT CLEAR': 2, 'NOT UNDERSTOOD': 2, 'COULD NOT SOLVE': 3, 'COULD NOT ANSWER': 3, 'NOT ATTEMPTED': 4 };
const tidy = (s) => s;
async function read(item, kind, tag) {
  const r = await fetch(item.url);
  if (!r.ok) throw new Error(`Could not download a report (HTTP ${r.status}).`);
  const doc = await pdfread.open(Buffer.from(await r.arrayBuffer()));
  const pages = await pdfread.pagesText(doc);
  if (kind === 'chapter') {
    const parsed = CH.parse(item, pages);
    const subj = item.subject === 'science' ? 'Science' : 'Maths';
    const cands = [];
    const norm = (x) => String(x).toLowerCase().replace(/[^a-z0-9]/g, '');
    const MAP = { 'UNDERSTOOD WITH MISTAKE IN STEPS': 'UNDERSTANDS CONCEPT, MISTAKE IN STEPS', 'UNDERSTANDS CONCEPT, MISTAKE IN STEPS': 'UNDERSTANDS CONCEPT, MISTAKE IN STEPS', 'CONCEPT NOT CLEAR': 'CONCEPT NOT CLEAR', 'COULD NOT SOLVE': 'COULD NOT SOLVE' };
    for (let i = 0; i < pages.length && cands.length < 4 && !item.noPhotos; i++) {
      const lines = pages[i];
      if (subj === 'Science') {
        // written answers: same layout as the evaluation reports
        const q = lines.findIndex((l) => /^Q\d+ · /.test(l));
        const st = lines.find((l) => STATUS.test(l));
        if (q < 0 || !st || st === 'FULLY UNDERSTOOD') continue;
        const si = lines.indexOf(st);
        const best = await workPhoto(doc, pages, i, /^Q\d+ · /);
        if (!best) continue;
        cands.push({ id: `${tag || 'C.'}${cands.length + 1}`, subject: 'Science', chapters: item.name, date: day(item.last), status: st, type: lines.slice(q, Math.max(q + 1, si - 1)).join(' ').replace(/^Q\d+ · /, ''), text: lines.slice(q, q + 90).join(' ').slice(0, 1400), photo: best.b64, figure: best.figure });
        continue;
      }
      // Maths: "Question Category k of N: <name>" pages with the student's own working
      const hi = lines.findIndex((l) => /^Question Category \d+ of \d+:/.test(l));
      const sl = lines.findIndex((l) => /^STATUS: /.test(l));
      if (hi < 0 || sl < 0) continue;
      const stRaw = lines[sl].replace(/^STATUS: /, '').trim().toUpperCase();
      if (/COMPLETELY UNDERSTOOD|FULLY UNDERSTOOD/.test(stRaw)) continue;
      const status = MAP[stRaw] || 'CONCEPT NOT CLEAR';
      const head = lines[hi].replace(/^Question Category \d+ of \d+: /, '');
      const cat = (parsed.cats || []).find((c) => norm(c.name).startsWith(norm(head).slice(0, 22)) || norm(head).startsWith(norm(c.name).slice(0, 22)));
      const ei = lines.findIndex((l) => /^CONCEPTUAL EVALUATION/.test(l));
      const gi = lines.findIndex((l) => /^Primary gap/i.test(l));
      const evalText = ei >= 0 ? lines.slice(ei + 1, gi > ei ? gi : ei + 6).join(' ').replace(/^(?:In)?correct Process Followed\s*/i, '').trim() : '';
      const gap = gi >= 0 ? lines[gi].replace(/^Primary gap:?\s*/i, '').trim() : '';
      // only real slips: the evaluator's note must describe a mistake (not just a correct method)
      if (!/mistake|error|incorrect|wrong|missed|miss(?:ing)?\b|fail|omit|forgot|did not|didn't|not (?:correctly|complete|apply|follow)|miscalc|instead of|slip|confus|unable/i.test(evalText + ' ' + gap) || (/^none/i.test(gap) && !/incorrect|wrong|missed|fail|error|mistake/i.test(evalText))) continue;
      const best = await workPhoto(doc, pages, i, /^Question Category \d+ of \d+:/);
      if (!best) continue;
      const k =(lines[hi].match(/Category (\d+) of/) || [])[1];
      const type = cat ? cat.name : head;
      cands.push({ id: `${tag || 'C.'}${cands.length + 1}`, subject: 'Maths', chapters: item.name, date: day(item.last), status, type, text: `Q${k} · ${type} ${status} AI-Powered ${evalText} ${gap ? 'Primary Gap: ' + gap + '.' : ''}`.slice(0, 1400), photo: best.b64, figure: best.figure });
    }
    const skills = subj === 'Science' ? { science: SK.scienceSkills(pages, (parsed.sci || {}).focus) } : { maths: SK.mathsSkills(pages, parsed.cats), events: SK.mathsEvents(pages) };
    return { chapter: { ...item, parsed, skills }, candidates: cands };
  }
  if (kind === 'monthly') return { text: tidy(pages.map((p, i) => `--- page ${i + 1}\n${p.join('\n')}`).join('\n')).slice(0, 70000) };
  const cands = [];
  for (let i = 0; i < pages.length; i++) {
    const lines = pages[i];
    const q = lines.findIndex((l) => /^Q\d+ · /.test(l));
    const st = lines.find((l) => STATUS.test(l));
    if (q < 0 || !st || st === 'FULLY UNDERSTOOD') continue;
    const si = lines.indexOf(st);
    cands.push({ page: i + 1, status: st, type: tidy(lines.slice(q, Math.max(q + 1, si - 1)).join(' ')).replace(/^Q\d+ · /, ''), text: tidy(lines.slice(q, q + 90).join(' ')).slice(0, 1400) });
  }
  cands.sort((a, b) => (RANK[a.status] ?? 5) - (RANK[b.status] ?? 5));
  const out = [];
  for (const c of cands.slice(0, 12)) {
    const best = await workPhoto(doc, pages, c.page - 1, /^Q\d+ · /);
    if (!best) continue;
    out.push({ id: `${tag}${out.length + 1}`, subject: item.subject, chapters: item.chapters || '', date: item.date, status: c.status, type: c.type, text: c.text, photo: best.b64, figure: best.figure });
    if (out.length >= 5) break;
  }
  return { candidates: out, evalSkills: item.subject === 'Maths' ? { date: item.date, skills: SK.evalSkills(pages) } : null };
}

// ---------- 3. write ----------
const S = (props, req = Object.keys(props)) => ({ type: 'object', properties: props, required: req, additionalProperties: false });
const str = { type: 'string' };
const strs = (n) => ({ type: 'array', items: str, minItems: n, maxItems: n });
const SCHEMA = S({
  hero: str,
  big: strs(2),
  talk: strs(4),
  stats: { type: 'array', minItems: 4, maxItems: 4, items: S({ value: str, label: str, level: { type: 'string', enum: ['ok', 'mid', 'warn'] }, tag: str }) },
  snapshot: { type: 'array', minItems: 3, maxItems: 5, items: S({ name: str, sub: str, score: { type: 'integer' }, level: { type: 'string', enum: ['ok', 'mid', 'warn'] }, tag: str, meaning: str }) },
  strengths: strs(3),
  workOn: strs(3),
  kinds: { type: 'array', items: S({ id: str, kind: { type: 'string', enum: Object.keys(NB.KINDS) } }) },
  mistakes: { type: 'array', minItems: 0, maxItems: 7, items: S({ photo: str, kind: { type: 'string', enum: Object.keys(NB.KINDS) }, title: str, question: str, wrote: str, what: str, steps: { type: 'array', items: str, minItems: 1, maxItems: 4 }, tip: str }) },
  presentation: { type: 'array', minItems: 3, maxItems: 3, items: S({ label: str, level: { type: 'string', enum: ['ok', 'mid', 'warn'] }, note: str }) },
  practice: { type: 'array', minItems: 0, maxItems: 5, items: S({ subject: { type: 'string', enum: ['Maths', 'Science'] }, q: str, a: str, calc: str }) },
  alsoNoticed: { type: 'array', items: str, minItems: 1, maxItems: 3 },
  writing: str,
  basics: strs(3),
  exam: str,
  goals: S(Object.fromEntries(['maths', 'science', 'basics', 'habits'].map((k) => [k, S({ points: { type: 'array', items: str, minItems: 2, maxItems: 3 }, target: str })]))),
  annual: str,
});

const SYSTEM = `You write a one-to-one PTM (parent-teacher meeting) plan for a UPRIO student, from the student's Lighthouse reports. A Tutor Manager reads it with the parents. It must be clear, warm, respectful to parents, and specific.

Rules:
- Use only facts and numbers present in the material. Never invent scores, dates or chapters. If something is missing, leave it out.
- Refer to the student by first name. Do not use he/she/him/her/his/hers; repeat the first name or rephrase.
- Start positive (real achievements), then the 2–3 things to improve. No week-by-week schedule.
- "Mistakes" is the most important part for the parents: the student's own handwriting, one mistake at a time, explained so that a parent who has forgotten the chapter can follow. Look at each photo yourself. Use only photos where you can read the work, the mistake is clearly visible and you agree it is a mistake. The evaluator's note can be wrong: solve the question yourself first, and explain the mistake you find, not the one in the note. If the working is actually correct, or the photo is unreadable, do not use it.
- Choose up to 5 Maths mistakes (candidate ids start with M) and up to 2 Science mistakes (ids start with S), best first. Prefer silly slips and missed steps over whole-method problems, different kinds over the same kind, and recent over old. Never use the same question twice.
- For each mistake:
  "photo" = the candidate id. "title" = what the question was about, 2–6 words.
  "question" = what was asked, with its numbers, in one short sentence (max 25 words).
  "wrote" = the exact line or words in the photo where it goes wrong, copied as written (max 15 words).
  "what" = what went wrong in that line and why it cost marks, 1–2 short sentences with the numbers.
  "steps" = the correct working from that point, 2–4 short lines, one step per line, in the student's own method, written as in a notebook with real maths signs (e.g. "75 − 36 = 39"). For Science: the key points a full-marks answer has, one per line. Work out every sum yourself, twice.
  "tip" = one small habit that prevents this mistake (max 14 words).
- kind (for each mistake, and in "kinds" for EVERY candidate id): "slip" = knew the method, one small calculation, copying, sign, unit or spelling error; "step" = stopped early or skipped a step; "part" = a part of the question not answered; "points" = right idea but key points or terms missing; "method" = the idea or method itself is not clear.
- presentation: 3 honest observations on the written work across all the photos, for example handwriting, showing the steps, units and final answer, key terms in Science. label 2–3 words; note max 16 words, saying what you see and what to do. Praise what is good.
- practice: 3 Maths and 1 Science short questions the parents can give at home, each on one of the mistakes above, answerable in 2–3 minutes and complete on its own (a parent reads only this line, so give every number and no letters from the notebook). "a" = the final answer. For Maths "calc" = the plain number expression that gives the answer, digits and + - * / ( ) only (e.g. "(75-36)/3"), and "a" must equal it; use whole-number answers. For Science calc is "" and "a" lists the points expected (max 20 words).
- Short sentences. Simple HTML only: <b> for emphasis, <em> inside goal aims, <br> in stat labels. No other tags.
- hero: 2–3 sentences. big: [a short headline number, a 2-line label using <br>]. talk: 4 discussion points for the meeting.
- stats: attendance, focus, participation, practice sheets (value like "74%" or "0 of 5"; label 2 lines with <br>; tag 1–2 words).
- snapshot: 3–5 rows of chapter or subject results, score 0–100.
- goals: for maths, science, basics and habits: points = 2–3 very short actions for this month (a few words each, e.g. “Finish “Light: Mirrors and Lenses””, “Daily 15-minute practice slot”), following the school chapter plan given; target = what success looks like by month-end, short, with the key part in <em>…</em> (e.g. “Light <em>70% → 85%+</em>”). exam: one line about a school exam this month, or "" if none. annual: e.g. "Annual Exams (about 8 March Maths, 12 March Science, to be confirmed)".
- If "Upcoming exam syllabus" is given, talk ONLY about those chapters (snapshot rows, strengths, work-on, goals). The mistakes, kinds, presentation and practice may come from any chapter, because the same slips cost marks in every exam.
- If the material includes a past PTM agenda with a parent concern, address that concern directly in hero or talk points.`;

// The report the website makes: every skill learnt and left, straight from the Lighthouse reports, no AI (lib/ptmSkills.js)
const skills = (ctx, monthlyText, candidates, month, chapters) => ({ plan: SK.build(ctx, monthlyText, candidates, chapters, month), usage: { auto: true } });

// The earlier AI-written plan
async function write(ctx, monthlyText, candidates, month, chapters) {
  const out = await writeCore({ ...ctx, chapterData: (chapters || []).map((c) => ({ subject: c.subject, name: c.name, pct: c.pct, last: c.last })), chapterSteps: ((NB.journey(chapters) || {}).steps || []).map((x) => `${x.name}: ${x.pcts.join('% → ')}%`) }, monthlyText, candidates, month);
  const cur = {};
  for (const sub of ['Maths', 'Science']) for (const r of (out.plan.detail && out.plan.detail.rows && out.plan.detail.rows[sub]) || []) if (r.pct != null) cur[r.name] = r.pct;
  const v = CH.view((chapters || []).map((c) => ({ ...c, parsed: c.parsed })), ctx.syllabus, cur, ctx.window === 'all');
  v.exams = ctx.examReports || [];
  out.plan.chapters = v.list.length || v.exams.length ? v : null;
  // the month page shows the same score for a chapter as the chapter tables: the latest one
  for (const r of (out.plan.months && out.plan.months.rows) || []) for (const c of r.chapters) {
    const now = v.list.find((x) => x.subject === c.subject && x.name === c.name);
    if (now && now.pct != null) c.pct = now.pct;
  }
  out.plan.pattern = NB.pattern(candidates, out.plan.kinds);
  out.plan.journey = NB.journey(chapters);
  return out;
}
async function writeCore(ctx, monthlyText, candidates, month) {
  // Free Gemini by default, to save Claude tokens. PTM_AI=claude (with an API key) goes back to Claude.
  // With neither key the plan is written from the reports directly, with no AI.
  const useClaude = process.env.PTM_AI === 'claude' && process.env.ANTHROPIC_API_KEY;
  if (!useClaude && !GM.key()) return PA.write(ctx, monthlyText, candidates, month);
  const Anthropic = require('@anthropic-ai/sdk'); // loaded only here: it is slow to load and rarely used
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 240000, maxRetries: 1 });
  const s = ctx.student;
  const auto = String(monthlyText || '').includes('=== EARLIER CYCLE ===') ? PA.write(ctx, monthlyText, candidates, month).plan : null;
  const span = auto && auto.months ? auto : null; // several months in one report
  const intro = `Student: ${s.name} · Grade ${s.grade} · ${s.school} · Tutor Manager: ${s.tm}
Plan month: ${month}
School chapter plan for the student's batch (next chapters):
${ctx.plan.join('\n') || '(not available)'}
Upcoming exam syllabus (only these chapters matter):
${Object.entries(ctx.syllabus || {}).map(([sub, v]) => `${sub} · ${v.exam} on ${v.date}${v.status ? ' (' + v.status + ')' : ''}: ${v.chapters.map((c) => c.name + ' [' + c.status + ']').join('; ')}`).join('\n') || '(not available)'}

Upcoming school exams (Maths/Science):
${ctx.exams.join('\n') || '(none listed)'}
Recent PTMs with this family:
${ctx.meetings.join('\n') || '(none)'}

Maths chapter reports, mastery at the first evaluation and after each improvement class (the last one is the latest, use it):
${ctx.chapterSteps.join('\n') || '(none)'}

${span ? `This report covers ${span.period}. MONTH BY MONTH (oldest first). Say the month whenever you use a figure of one month; the total is ${span.months.total.attended} of ${span.months.total.classes} classes attended (${span.months.total.pct}%):
${MO.lines(span.months)}

` : ''}MONTHLY LEARNING REPORT (text${span ? ', the latest two only' : ''}):
${(span ? String(monthlyText).split('=== EARLIER CYCLE ===').slice(0, 2).join('\n=== EARLIER CYCLE ===\n') : monthlyText) || '(not available)'}

CANDIDATE MISTAKES (evaluator notes; the photo of the student's work follows each):`;
  if (!useClaude) {
    try {
      return await writeGemini(intro, candidates, ctx, monthlyText);
    } catch (e) {
      // the free limit is used up on some days; a TM before a PTM still needs the report, so it is written straight from the reports
      console.log('[ptm-report] written without AI:', e.message);
      const out = PA.write(ctx, monthlyText, candidates, month);
      return { ...out, usage: { auto: true, reason: e.message } };
    }
  }
  const content = [{ type: 'text', text: intro }];
  for (const c of candidates) {
    content.push({ type: 'text', text: `\n[${c.id}] ${c.subject} evaluation ${c.date} · status: ${c.status}\n${c.text}` });
    if (c.photo) content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: c.photo } });
  }
  content.push({ type: 'text', text: 'Write the plan now as JSON matching the schema.' });
  const resp = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    // the instructions never change, so repeat reports within a few minutes read them from the cache at a fraction of the price
    system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
    messages: [{ role: 'user', content }],
  });
  if (resp.stop_reason === 'refusal') throw new Error('The AI declined to write this report. Please try again.');
  if (resp.stop_reason === 'max_tokens') throw new Error('The AI ran out of space writing the report. Please try again.');
  const text = resp.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  let plan;
  try {
    plan = JSON.parse(text);
  } catch {
    throw new Error('The AI returned an unreadable report. Please try again.');
  }
  return { plan: finish(plan, candidates, ctx, monthlyText), usage: resp.usage };
}
// Keep only mistakes that point at a real photo and whose sums are right (lib/ptmNotebook.js)
function finish(plan, candidates, ctx, monthlyText) {
  plan.mistakes = NB.pickMistakes(plan.mistakes, candidates, plan.kinds);
  plan.practice = NB.goodPractice(plan.practice);
  plan.detail = PA.detail(ctx, monthlyText);
  if (String(monthlyText || '').includes('=== EARLIER CYCLE ===')) {
    // totals over several months are added up here, never by the AI
    const a = PA.write(ctx, monthlyText, candidates).plan;
    Object.assign(plan, { stats: a.stats, period: a.period, months: a.months });
  }
  // a chapter with no test yet has no score; the AI writes 0 there, which a parent would read as "failed"
  const key = (x) => String(x).toLowerCase().replace(/[^a-z0-9]/g, '');
  const untested = Object.values((plan.detail && plan.detail.rows) || {}).flat().filter((r) => r.pct == null).map((r) => key(r.name));
  for (const x of plan.snapshot || []) if (!x.score && untested.some((n) => n.startsWith(key(x.name)) || key(x.name).startsWith(n))) x.score = null;
  return plan;
}
// A second reading by another model before a parent sees it: it solves every question itself. The evaluators' notes are sometimes
// wrong, and the writer tends to repeat them. Whatever does not agree is left out.
const CHECK = S({
  mistakes: { type: 'array', items: S({ photo: str, solution: str, studentWork: str, ok: { type: 'boolean' }, reason: str }) },
  practice: { type: 'array', items: S({ n: { type: 'integer' }, solution: str, ok: { type: 'boolean' } }) },
});
const CHECK_RULES = `You are a strict senior Maths and Science teacher. A report for parents explains mistakes from a student's notebook. Find any explanation that is wrong before it is sent. A wrong correction in front of a parent is far worse than one mistake less.
For each item: first solve the question yourself from the full question text, the figure and the photo, and write it in "solution". Then read the student's lines in the photo one by one and write in "studentWork" which line is the first wrong one. Only then compare with the explanation.
ok = true only if ALL of these hold: the restated question matches the original; the quoted words are really in the photo; the line called wrong really is wrong and is explained correctly; every line of the correct working is true and it ends in the right final answer. If anything is wrong, unclear or cannot be read, ok = false. The evaluator's notes can be wrong too: trust your own solution.
For each practice question: solve it. ok = true only if the question is complete and clear by itself and the answer is right.`;
async function checkMistakes(plan, candidates, writer) {
  const by = new Map(candidates.map((c) => [c.id, c]));
  plan.mistakes = (plan.mistakes || []).filter((m) => by.has(m.photo) && by.get(m.photo).photo && NB.sumsRight(m.steps || []));
  plan.practice = plan.practice || [];
  if (!plan.mistakes.length && !plan.practice.length) return;
  const img = (data) => ({ inlineData: { mimeType: 'image/jpeg', data } });
  const parts = [];
  for (const m of plan.mistakes) {
    const c = by.get(m.photo);
    parts.push(`\n[${m.photo}] Original question and evaluator's notes (some numbers may be missing or come at the end): ${c.text}`);
    if (c.figure) parts.push('Figure printed in the question:', img(c.figure));
    parts.push("The student's work:", img(c.photo), `Explanation to check: ${JSON.stringify({ question: m.question, wrote: m.wrote, what: m.what, correctWorking: m.steps })}`);
  }
  parts.push(`\nPractice questions to check: ${JSON.stringify(plan.practice.map((p, i) => ({ n: i + 1, question: p.q, answer: p.a })))}`, 'Answer with ONE JSON object matching this JSON schema, and nothing else:\n' + JSON.stringify(CHECK));
  let out;
  try {
    out = (await GM.askJson({ system: CHECK_RULES, parts, schema: CHECK, models: [...MODELS.filter((x) => x !== writer), writer], rounds: 2, wait: 3000, timeout: 55000, hedge: 8000, total: 60000 })).data || {};
  } catch (e) {
    throw new Error('The mistakes could not be checked because the free AI (Gemini) is busy. Please try again in a minute. ' + String(e.message).slice(0, 120));
  }
  const good = new Set((out.mistakes || []).filter((x) => x.ok === true).map((x) => x.photo));
  const fine = new Set((out.practice || []).filter((x) => x.ok === true).map((x) => x.n));
  plan.mistakes = plan.mistakes.filter((m) => good.has(m.photo));
  plan.practice = plan.practice.filter((p, i) => fine.has(i + 1));
}
// each free model has its own daily limit, so more of them means fewer "busy" days
const MODELS = ['gemini-4-helium', ...GM.STRONG, 'gemini-3.6-flash'];
// The same material and rules, written by free Gemini; the photos go with their notes
async function writeGemini(intro, candidates, ctx, monthlyText) {
  const parts = [intro];
  for (const c of candidates) {
    parts.push(`\n[${c.id}] ${c.subject} evaluation ${c.date} · status: ${c.status}\n${c.text}`);
    if (c.figure) parts.push('Figure printed in the question:', { inlineData: { mimeType: 'image/jpeg', data: c.figure } });
    const twin = c.photo && candidates.find((x) => x.photo === c.photo);
    if (twin && twin !== c) parts.push(`(same photo as ${twin.id})`);
    else if (c.photo) parts.push({ inlineData: { mimeType: 'image/jpeg', data: c.photo } }); // an empty photo makes Gemini refuse the whole request
  }
  parts.push('Write the plan now as ONE JSON object matching this JSON schema, and nothing else:\n' + JSON.stringify(SCHEMA));
  let res;
  try {
    res = await GM.askJson({ system: SYSTEM, parts, schema: SCHEMA, think: 'low', models: MODELS, rounds: 2, wait: 3000, timeout: 70000, hedge: 8000, total: 75000 });
  } catch (e) {
    // a refusal will not go away by waiting, so it must not be reported as "busy"
    throw new Error((e.stop ? 'The free AI (Gemini) could not read this report. ' : 'The free AI (Gemini) is busy right now. Please try again in a minute. ') + String(e.message).slice(0, 120));
  }
  const plan = res.data || {};
  const miss = (SCHEMA.required || []).filter((k) => plan[k] == null);
  if (miss.length) throw new Error('The AI left out part of the report (' + miss.slice(0, 4).join(', ') + '). Please try again.');
  await checkMistakes(plan, candidates, res.model);
  return { plan: finish(plan, candidates, ctx, monthlyText), usage: { model: res.model } };
}

// ---------- 4. publish ----------
// typed signs → the ones used in a notebook
const signs = (x) => String(x ?? '').replace(/\s*\*\s*/g, ' × ').replace(/(?<=[\w)]) - (?=[\w(])/g, ' − ');
const clean = (s) =>
  String(s ?? '')
    .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
    .replace(/&lt;(\/?)(b|em|small)&gt;/g, '<$1$2>')
    .replace(/&lt;br\s*\/?&gt;/g, '<br>');
function toStudent(ctx, plan, photos, month) {
  const s = ctx.student;
  const [mn, yr] = month.split(' ');
  const next = new Date(`${mn} 1, ${yr}`);
  next.setMonth(next.getMonth() + 1);
  return {
    id: s.id,
    name: clean(s.name),
    first: clean(String(s.name).split(' ')[0]),
    grade: clean(s.grade),
    school: clean(s.school),
    tm: clean(s.tm),
    month: clean(month),
    monthName: clean(mn),
    nextMonthName: next.toLocaleDateString('en-GB', { month: 'long' }),
    hero: clean(plan.hero),
    big: plan.big.map(clean),
    talk: plan.talk.map(clean),
    stats: plan.stats.map((x) => [clean(x.value), clean(x.label), x.level, clean(x.tag)]),
    snapshot: plan.snapshot.map((x) => [clean(x.name), clean(x.sub), x.score == null ? null : Math.max(0, Math.min(100, Number(x.score) || 0)), x.level, clean(x.tag), clean(x.meaning)]),
    strengths: plan.strengths.map(clean),
    workOn: plan.workOn.map(clean),
    mistakesIntro: clean(plan.mistakesIntro),
    subjects: plan.subjects ? { maths: clean(plan.subjects.maths), science: clean(plan.subjects.science) } : null,
    mistakes: plan.mistakes.filter((m) => photos[m.photo]).map((m) => {
      const { w, h } = NB.size(photos[m.photo]);
      const kind = NB.KINDS[m.kind];
      return { img: `data:image/jpeg;base64,${NB.brighten(photos[m.photo])}`, wide: w / h > 2.6, title: clean(m.title), question: clean(m.question), wrote: clean(m.wrote), what: clean(m.what), right: clean(m.right), steps: (m.steps || []).map((x) => clean(signs(x))), tip: clean(m.tip), tag: clean((kind && kind.name) || m.tag), easy: kind ? kind.easy : true, from: clean([m.chapter, m.date && new Date(m.date + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })].filter(Boolean).join(' · ')) };
    }),
    pattern: plan.pattern ? { ...plan.pattern, parts: plan.pattern.parts.filter((p) => NB.KINDS[p.kind]).map((p) => ({ ...NB.KINDS[p.kind], n: Number(p.n) || 0 })) } : null,
    journey: plan.journey ? { steps: plan.journey.steps.map((x) => ({ name: clean(x.name), pcts: x.pcts.map(Number) })), fixed: plan.journey.fixed.map((x) => clean(x.name)), open: plan.journey.open.map((x) => clean(x.name)) } : null,
    presentation: (plan.presentation || []).map((x) => ({ label: clean(x.label), level: ['ok', 'mid', 'warn'].includes(x.level) ? x.level : 'mid', note: clean(x.note) })),
    practice: (plan.practice || []).map((x) => ({ subject: clean(x.subject), q: clean(x.q), a: clean(x.a) })),
    alsoNoticed: plan.alsoNoticed.map(clean),
    writing: clean(plan.writing),
    basics: plan.basics.map(clean),
    exam: plan.exam ? clean(plan.exam) : null,
    goals: Object.fromEntries(Object.entries(plan.goals).map(([k, v]) => [k, [v.points.map(clean), clean(v.target)]])),
    annual: clean(plan.annual),
    period: clean(plan.period || ''),
    examLine: clean(plan.examLine || ''),
    detail: plan.detail || null,
    months: plan.months ? { ...plan.months, story: MO.story(plan.months), rows: plan.months.rows.map((r) => ({ ...r, name: clean(r.name), range: clean(r.range), chapters: (r.chapters || []).map((c) => ({ ...c, name: clean(c.name) })) })) } : null,
    chapters: plan.chapters || null,
    support: plan.support || null,
  };
}

// footer: text at the foot of every page (the page numbers come from the browser)
// html may be a list, longest first: the first one within SP.MAX_PAGES is kept (the last one if none is)
const pagesIn = (buf) => (buf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) || []).length;
async function pdf(html, footer) {
  const puppeteer = await import('puppeteer-core').then((m) => m.default || m);
  let browser;
  if (process.env.VERCEL) {
    const chromium = await import('@sparticuz/chromium').then((m) => m.default || m);
    browser = await puppeteer.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: true });
  } else {
    // On this PC: Chrome first (Edge tends to hand over to an already-open Edge window and exit).
    const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => fs.existsSync(p));
    if (!exe) throw new Error('No Chrome or Edge found to make the PDF.');
    const profile = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tmhub-pdf-'));
    browser = await puppeteer.launch({ executablePath: exe, headless: true, userDataDir: profile, args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions'] });
  }
  try {
    const list = [].concat(html);
    for (const [i, one] of list.entries()) {
      const page = await browser.newPage(); // a used page never goes quiet again
      await page.setContent(one, { waitUntil: 'networkidle0', timeout: 30000 });
      await page.evaluate(() => document.fonts.ready);
      if (!footer) await page.evaluate(T.fit);
      const out = Buffer.from(await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true, ...(footer ? { displayHeaderFooter: true, headerTemplate: SP.header, footerTemplate: footer } : {}) }));
      if (i === list.length - 1 || pagesIn(out) <= SP.MAX_PAGES) return out;
      await page.close();
    }
  } finally {
    await browser.close().catch(() => {});
  }
}

async function upload(buf, name, folderId) {
  const at = await G.accessToken();
  const boundary = 'tmhub' + Date.now();
  const meta = { name, mimeType: 'application/pdf', parents: [folderId] };
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`),
    buf,
    Buffer.from(`\r\n--${boundary}--`),
  ]);
  const r = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,webViewLink', {
    method: 'POST',
    headers: { Authorization: `Bearer ${at}`, 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = (j.error && j.error.message) || `HTTP ${r.status}`;
    if (r.status === 403 && /scope|insufficient/i.test(msg)) throw new Error('Google Drive access is not allowed yet. In Settings, connect Google again and allow Drive.');
    if (r.status === 404) throw new Error('The Drive folder was not found, or the connected Google account cannot open it.');
    throw new Error(`Google Drive refused the upload: ${msg}`);
  }
  return j;
}

async function publish(ctx, plan, photos, month, folderId) {
  const file = plan.skillsReport ? await pdf(SP.LEVELS.map((_, i) => SP.html(ctx, plan, photos, i)), SP.footer(ctx, plan)) : await pdf(T.html(toStudent(ctx, plan, photos, month)));
  const name = `${ctx.student.name} - ${month} PTM ${plan.skillsReport ? 'Report' : 'Plan'}.pdf`;
  const out = { name, bytes: file.length, pdf: file.toString('base64') };
  // Saving to Drive is a bonus when the owner's Google account is connected; the download always works.
  if (folderId && G.account()) {
    try {
      const up = await upload(file, name, folderId);
      out.link = up.webViewLink;
    } catch (e) {
      out.driveNote = e.message;
    }
  }
  return out;
}

module.exports = { gather, read, write, skills, publish, toStudent, pdf, MODEL };
