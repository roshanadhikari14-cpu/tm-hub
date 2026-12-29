// The PTM discussion report as a page (data: lib/ptmSkills.js). A4, flowing: a chapter or mistake never breaks across pages.
const T = require('./ptmTemplate');
const { logo } = T;
const NB = require('./ptmNotebook');
const esc = (x) => String(x == null ? '' : x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// the standard look comes from lib/ptmTemplate.js; here the pages flow, so a long chapter list simply takes another page
const css = `${T.css}
@page { size: A4; margin: 12mm 14mm 15mm; }
html, body { background: #fff; } body { font-size: 9.6pt; }
h2.sec { margin: 5.5mm 0 2.6mm; break-after: avoid; } h2.part { font-size: 17pt; font-weight: 800; } .pagehead { margin: 0 0 4mm; break-after: avoid; } .new { break-before: page; } .flow { margin: 6.5mm 0 2.6mm; } .p3 { break-inside: avoid; } .flow .logo { display: none; }
.stats, .hero, .talk, .two, .pat, .keep { break-inside: avoid; } tr { break-inside: avoid; } thead { display: table-header-group; }
.stats + .stats { margin-top: 3mm; } .stat.s2 { background: var(--soft); padding: 2.2mm 3.5mm; } .stat.s2 b { font-size: 12.5pt; }
.talk span b { display: inline; color: var(--ink); }
.sbar { display: flex; height: 2.4mm; width: 32mm; border-radius: 2mm; overflow: hidden; background: #dde4ee; margin-top: 1mm; } .sbar i { display: block; height: 100%; }
.key { display: flex; gap: 5mm; font-size: 8.2pt; color: var(--ink-2); margin: 1.6mm 0 0; } .key i { display: inline-block; width: 2.6mm; height: 2.6mm; border-radius: 0.8mm; margin-right: 1.4mm; }
.red { background: var(--red-bg); color: var(--red); }
table.subj td { vertical-align: top; } table.subj td small { display: block; color: var(--ink-3); font-size: 8pt; } table.subj { font-size: 9pt; }
.nb { margin-top: 3.2mm; break-inside: avoid; } .nb-now { grid-column: 1 / -1; color: #087443; font-weight: 600; font-size: 8.6pt; }
.nb-ok li { font-weight: 500; } .nb-h > div { flex: 1; } .nb-h small { display: block; margin-top: 0.4mm; }
.chl { font-size: 8.4pt; line-height: 1.35; } .chl em { font-style: normal; font-weight: 600; } .ln { margin: 2.4mm 0 0; font-size: 8.8pt; line-height: 1.4; }
.nb { margin-top: 2.6mm; } .nb-h { padding: 1.3mm 3mm; } .nb-h h5 { font-size: 9.6pt; } .nb-b { grid-template-columns: 66mm 1fr; gap: 3mm; padding: 2mm 3mm; font-size: 8.4pt; line-height: 1.35; } .nb-p img { max-height: 38mm; }
.nb-q { display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; } .nb-t > div { margin-bottom: 1.2mm; } .nb-bad, .nb-ok { padding: 1mm 2.2mm; } .nb.wide .nb-b { gap: 1.6mm; }
.nb.wide .nb-p img { width: auto; max-height: 24mm; } .nb.wide .nb-t { gap: 1.2mm 3mm; } table.subj td { padding-top: 1.3mm; padding-bottom: 1.3mm; }
.g { color: #087443; } .a { color: var(--amber); } .r { color: var(--red); } .u { color: var(--blue-d); }
.sup { border: 1px solid var(--line); border-radius: 2.6mm; padding: 0.9mm 2mm 0.9mm 7mm; position: relative; margin-bottom: 1mm; font-size: 8.5pt; line-height: 1.3; break-inside: avoid; } .sup::before { content: '✓'; position: absolute; left: 3mm; color: #087443; font-weight: 700; }
.note { font-size: 8.1pt; } table.p3 td { padding-top: 1.6mm; padding-bottom: 1.6mm; }   .sups h2.sec { margin: 3mm 0 2mm; } table.p3 li { margin: 0.4mm 0; } table.p3 th:first-child { width: 36mm; } table.p3 th:last-child { width: 52mm; }`;

const nice = (iso) => (iso ? `${Number(iso.slice(8, 10))} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(iso.slice(5, 7)) - 1]}` : '');
const dates = (c) => (c.first === c.last || !c.first ? nice(c.last) : `${nice(c.first)} to ${nice(c.last)}`);
const word = (c, k) => (c.subject === 'Science' ? (k === 1 ? 'topic' : 'topics') : k === 1 ? 'skill' : 'skills');
const LABEL = { part: ['a', 'Partly understood'], gap: ['r', 'Not clear yet'], untested: ['u', 'Not tested yet'], slip: ['a', 'small slips in steps'] };
const bar = (c) => (c.taught ? `<div class="sbar"><i style="width:${(100 * c.learnt) / c.taught}%;background:var(--green)"></i><i style="width:${(100 * c.gaps) / c.taught}%;background:#f0a23b"></i><i style="width:${(100 * c.untested) / c.taught}%;background:#c3cddb"></i></div>` : '');

// a parent meeting has time for 3 to 4 pages: each level shows a little less, and the first one that fits is used
const LEVELS = [
  { chapters: 12, left: 3, photos: 4, also: 6, mcqs: 3, tips: true },
  { chapters: 10, left: 2, photos: 3, also: 4, mcqs: 2, tips: true },
  { chapters: 10, left: 2, photos: 3, also: 4, mcqs: 1, tips: false },
  { chapters: 9, left: 1, photos: 2, also: 3, mcqs: 0, tips: false },
  { chapters: 7, left: 0, photos: 2, also: 2, mcqs: 0, tips: false },
];
const MAX_PAGES = 4;
const ORDER = ['gap', 'part', 'untested'];
function leftOf(c, n) {
  if (!n) return '';
  const left = c.skills.filter((s) => ORDER.includes(s.status)).sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
  if (!left.length) return '';
  const show = left.slice(0, n), more = left.length - n;
  return `<div class="chl">${ORDER.map((k) => [k, show.filter((x) => x.status === k)]).filter(([, l]) => l.length).map(([k, l]) => `<div><em class="${LABEL[k][0]}">${LABEL[k][1]}:</em> ${l.map((x) => esc(x.name)).join('; ')}</div>`).join('')}${more > 0 ? `<div class="u">and ${more} more</div>` : ''}</div>`;
}

const tagOf = (k) => (k === 'Concept to re-learn' ? 'red' : k === 'Key points missing' ? 'mid' : 'warn');
// solved: the working was worked out and checked again; otherwise it is the evaluator's own note from Lighthouse
// Lighthouse sometimes leaves bits of formula code, a remark inside a step, or a question whose numbers are lost
const tidy = (t) => String(t || '').replace(/\\?text\s*\{\s*([^{}]*?)\s*\}/g, ' $1').replace(/⁽([⁰¹²³⁴⁵⁶⁷⁸⁹]+)⁾/g, '$1').replace(/ {2,}/g, ' ').trim();
const stepOnly = (t) => tidy(t).replace(/\s*\b(?:incorrectly|but (?:the student|made|wrote)|leading to an incorrect)\b.*$/i, '').trim();
const whole = (q) => (/\b(?:is|are|of|approximately)\s+(?:km|cm|mm|m|kg|g|litres?)\b(?!\w)/i.test(q || '') ? '' : tidy(q));
function mistake(raw, photos) {
  const m = { ...raw, question: whole(raw.question), what: tidy(raw.what), steps: raw.steps.map(raw.solved ? tidy : stepOnly).filter(Boolean) };
  const p = photos[m.photo];
  const size = p ? NB.size(p) : { w: 1, h: 1 };
  const wide = size.w / size.h > 3;
  return `<div class="nb${wide || !p ? ' wide' : ''}"><div class="nb-h"><div><h5>${esc(m.title)}</h5><small>${m.subject}${m.chapter ? ' · ' + esc(m.chapter) : ''} · ${m.date}${m.old ? ' (earlier)' : ''}</small></div><span class="tag ${tagOf(m.kind)}">${esc(m.kind || 'Mistake')}</span></div>
  <div class="nb-b"><div>${m.question ? `<p class="nb-q"><b>Question:</b> ${esc(m.question)}</p>` : ''}${p ? `<div class="nb-p"><img src="data:image/jpeg;base64,${NB.brighten(p)}" alt=""></div>` : ''}</div>
  <div class="nb-t"><div class="nb-bad"><span class="nb-lb">${m.solved ? 'Where it slipped' : 'Where it slipped (evaluator’s note)'}</span>${esc(m.what)}</div>${m.steps.length ? `<div class="nb-ok"><span class="nb-lb">${m.solved ? 'The correct way' : 'Steps of the correct method'}</span><ol>${m.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol></div>` : ''}${m.now ? `<div class="nb-now">${esc(m.now)}</div>` : ''}</div></div></div>`;
}
const COLORS = { 'Left unfinished': '#f7c873', 'Sign slip': '#8a63d2', 'Calculation slip': '#f0a23b', 'Conversion slip': '#008cff', 'Substitution slip': '#00bfba', 'Small step slip': '#9fb0c6' };
function sillyBox(R, first, V, shown) {
  const L = R.silly;
  if (!L || !L.n) return `<p class="note">No silly mistake is recorded in this period.</p>`;
  // the ones shown with a photo below are not named twice
  const rest = L.rows.filter((r) => !shown.includes(r.title));
  return `<div class="pat"><p><b>${L.n} ${L.n === 1 ? 'answer' : 'answers'}</b> where ${esc(first)} knew the method, but one small step went wrong. These marks come back with checking.</p>
  <div class="pbar">${L.kinds.map((k) => `<i style="flex:${k.n};background:${COLORS[k.name]}"></i>`).join('')}</div><div class="pkey">${L.kinds.map((k) => `<span><i style="background:${COLORS[k.name]}"></i><b>${k.n} ${esc(k.name)}</b></span>`).join('')}</div></div>
  ${rest.length ? `<p class="ln"><b>${shown.length ? 'Also in' : 'Seen in'}:</b> ${rest.slice(0, V.also).map((r) => `${esc(r.title)} (${esc(r.kind.toLowerCase())})`).join('; ')}${rest.length > V.also ? `; ${rest.length - V.also} more` : ''}.</p>` : ''}
  ${V.tips ? `<p class="ln"><b>💡 How to stop them:</b> ${L.kinds.slice(0, 3).map((k) => esc(k.tip)).join(' ')}</p>` : ''}`;
}
const examCell = (r) => (r.taught ? `${r.learnt} of ${r.taught} learnt` : r.pct != null ? `Last score ${r.pct}%` : r.teaching === 'completed' ? 'Taught, no result yet' : r.teaching === 'ongoing' ? 'Being taught' : 'Not started');

const level = (c) => (!c.left ? ['ok', 'All clear'] : c.gaps ? (c.learnt / c.taught >= 0.75 ? ['mid', 'Nearly there'] : ['warn', 'Needs work']) : ['mid', 'Test pending']);
const says = (c) => (!c.left ? 'Quick revision before the exam' : [c.gaps ? `${c.gaps} ${c.gaps === 1 ? 'needs' : 'need'} more work` : '', c.untested ? `${c.untested} not tested yet` : ''].filter(Boolean).join(', '));

// since joining: one line a month
function months(R) {
  const m = R.months;
  if (!m || !m.rows || m.rows.length < 2) return '';
  const lv = (p, a, b) => (p == null ? '' : p >= a ? 'g' : p >= b ? '' : 'a');
  const v = (x, u = '') => (x == null ? '—' : x + u);
  return `<div class="keep"><h2 class="sec">Month by month <small>${m.total.attended} of ${m.total.classes} classes attended (${m.total.pct}%)</small></h2>
  <table class="mo-t"><thead><tr><th>Month</th><th>Classes attended</th><th>On time</th><th>Focus</th><th>Participation</th><th>Practice sheets</th></tr></thead><tbody>${m.rows.map((r) => `<tr><td><b>${esc(r.name)}</b></td><td class="${lv(r.pct, 85, 70)}">${r.attended} of ${r.classes} (${r.pct}%)</td><td>${v(r.onTime, '%')}</td><td>${v(r.focus, '%')}</td><td>${r.part == null ? '—' : r.part + '/10'}</td><td class="${r.sheetsOf ? lv((100 * r.sheetsIn) / r.sheetsOf, 85, 60) : ''}">${r.sheetsOf ? `${r.sheetsIn} of ${r.sheetsOf}` : '—'}</td></tr>`).join('')}</tbody></table></div>`;
}

function html(ctx, R, photos = {}, tight = 0) {
  const V = LEVELS[tight];
  const s = ctx.student, N = R.totals, C = R.care;
  const first = String(s.name).split(' ')[0];
  const name = String(s.name).replace(/ \.$/, '');
  const mon = String(R.month || '').split(' ')[0];
  const pct = N.taught ? Math.round((100 * N.learnt) / N.taught) : null;
  // since joining there are dozens of chapters: the ones with the most left come first, the rest are named in one line
  const all = R.chapters.length > V.chapters ? [...R.chapters].sort((a, b) => b.left - a.left) : R.chapters;
  const list = all.slice(0, V.chapters), others = all.slice(V.chapters);
  // small slips first: they are the quickest marks to win back
  const pics = [...R.mistakes].sort((a, b) => (tagOf(b.kind) === 'warn') - (tagOf(a.kind) === 'warn')).slice(0, V.photos);
  const inTable = (r) => R.chapters.some((c) => c.name === r.name);
  const exams = R.exam.map((e) => {
    const rest = e.rows.filter((r) => !inTable(r));
    return `<p class="ln"><b>${esc(e.subject)}: ${esc(e.name)}, ${e.date}${e.tentative ? ' (tentative)' : ''}.</b> ${rest.length ? `Also to prepare: ${rest.map((r) => `${esc(r.name)} (${examCell(r).toLowerCase()})`).join('; ')}.` : 'All its chapters are in the table above.'}</p>`;
  }).join('');
  let k = 0;
  const sec = (h, small = '') => `<h2 class="sec"><span class="n">${++k}</span>${h}${small ? ` <small>${small}</small>` : ''}</h2>`;
  const part = (eyebrow, h, flow) => `<div class="pagehead ${flow ? 'flow' : 'new'}"><div><div class="eyebrow">${eyebrow}</div><h2 class="part">${h}</h2></div><div class="logo">${logo}</div></div>`;
  const lead = R.older ? `No new chapter was taught in this period, so ${esc(first)}’s latest <b>${N.chapters} ${N.chapters === 1 ? 'chapter is' : 'chapters are'}</b> shown.` : `${R.window === 'all' ? 'Since joining' : `In the last ${R.window} days`}, ${esc(first)} was taught <b>${N.chapters} ${N.chapters === 1 ? 'chapter' : 'chapters'}</b> (${[N.maths ? `${N.maths} Maths` : '', N.science ? `${N.science} Science` : ''].filter(Boolean).join(', ')}).`;
  const small = [
    C.punct != null ? [`${C.punct}%`, R.window === 'all' ? 'Joined on time, last month' : 'Joined on time'] : null, [N.missed, 'Tests and improvement classes missed in these chapters'], [N.gaps, 'Skills that need more work'], [N.untested, 'Skills taught but not tested yet'],
  ].filter(Boolean);
  const bySub = (sub) => R.plan.filter((p) => p.subject === sub).slice(0, 2).map((p) => `<b>${esc(p.chapter)}:</b> ${esc(p.doing.join('; ').replace(/; ([A-Z])/g, (_, c) => '; ' + c.toLowerCase()))}`);
  const leftIn = (sub) => R.chapters.filter((c) => c.subject === sub && c.left).sort((a, b) => b.left - a.left).slice(0, 2).map((c) => `<b>${esc(c.name)}:</b> ${says(c)}`);
  const when = (sub) => { const e = R.exam.find((x) => x.subject === sub); return e ? `Ready for the <b>${esc(e.name)}</b>, ${e.date}${e.tentative ? ' (tentative)' : ''}` : 'All listed skills clear'; };
  const rows = ['Maths', 'Science'].filter((x) => R.chapters.some((c) => c.subject === x) || R.exam.some((e) => e.subject === x)).map((x) => [x === 'Maths' ? '📐' : '🔬', x, bySub(x).length ? bySub(x) : leftIn(x).length ? leftIn(x) : ['Short revision tests to keep every skill clear'], when(x)]);
  if (R.silly && R.silly.n) rows.push(['🔎', 'Silly mistakes', R.silly.kinds.slice(0, 2).map((x) => esc(x.tip)), '<b>Every answer checked once</b> before it is submitted']);
  rows.push(['📝', 'Habits', ['A fixed study time each day', C.sheetsOf ? 'Every practice sheet, on time' : 'Practice after each class', ...(N.missed ? ['Make up the missed tests and classes'] : [])], '<b>90%+ attendance</b><br><b>All practice sheets</b> on time']);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;600;700;800&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet"><style>${css}</style></head><body>
<div class="top"><div><div class="eyebrow">Personal Learning Plan · ${esc(R.month)}</div><h1>${esc(first)}’s <span class="hl">${esc(mon)}</span> Plan</h1><div class="who"><b>${esc(name)}</b> · Grade ${esc(s.grade)} · ${esc(s.school)}<br>Tutor Manager: <b>${esc(s.tm)}</b></div></div><div class="logo">${logo}</div></div>
<div class="hero"><p>${lead} <b>${N.learnt} of ${N.taught} skills</b> are learnt; <b>${N.left}</b> are left.${R.workOn.length ? ` Main areas to work on: ${R.workOn.slice(0, 3).map((x) => `<b>${esc(x)}</b>`).join(', ')}.` : ''}</p>${pct != null ? `<div class="big"><b${pct < 60 ? ' style="color:var(--amber)"' : ''}>${pct}%</b><span>Skills learnt<br>${N.learnt} of ${N.taught}</span></div>` : ''}</div>
${R.talk.length ? `<div class="talk"><h4>💬 What we will discuss today</h4>${R.talk.slice(0, 8).map((t, i) => `<div><b class="n">${i + 1}</b><span><b>${esc(t.t)}.</b> ${esc(t.d)}</span></div>`).join('')}</div>` : ''}
${sec(`Where ${esc(first)} stands today`, `UPRIO reports${R.statsPeriod ? ', ' + esc(R.statsPeriod) : ''}`)}
<div class="stats">${(R.stats || []).map((x) => `<div class="stat"><b>${x.value}</b><span>${x.label}</span><i class="${x.level}">${esc(x.tag)}</i></div>`).join('')}</div>
<div class="stats" style="grid-template-columns:repeat(${small.length},1fr)">${small.map(([b, l]) => `<div class="stat s2"><b>${b}</b><span>${l}</span></div>`).join('')}</div>
<div class="two" style="margin-top:4mm"><div class="box good"><h4>⭐ ${esc(first)}’s strengths</h4><ul>${(R.strengths.length ? R.strengths : ['The next tests will show the strong areas']).map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div><div class="box focus"><h4>🎯 What we will work on</h4><ul>${(R.workOn.length ? R.workOn : ['Keep every chapter fresh with short revision']).map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div></div>
${months(R)}
${R.chapters.length ? `${part(R.older ? 'The latest chapters' : R.window === 'all' ? 'Since joining' : `The last ${R.window} days`, 'Chapters taught, and what is left', true)}
<table class="subj"><thead><tr><th style="width:36%">Subject · Chapter</th><th style="width:38mm">Skills learnt</th><th>What is left</th></tr></thead><tbody>${list.map((c) => `<tr><td class="subj-name">${c.subject} · ${esc(c.name)}<small>${dates(c)}</small></td><td><b>${c.learnt} of ${c.taught}</b>${bar(c)}</td><td><span class="tag ${level(c)[0]}">${level(c)[1]}</span> ${says(c)}${leftOf(c, V.left)}</td></tr>`).join('')}</tbody></table>
<div class="key"><span><i style="background:var(--green)"></i>Learnt</span><span><i style="background:#f0a23b"></i>Needs work</span><span><i style="background:#c3cddb"></i>Not tested yet (taught, test still to come)</span></div>
${others.length ? `<p class="ln"><b>Other chapters:</b> ${others.map((c) => `${esc(c.name)} (${c.learnt} of ${c.taught})`).join('; ')}.</p>` : ''}${exams}` : exams}
${part(`From ${esc(first)}’s own notebook`, 'Silly mistakes and concept gaps', true)}
${sillyBox(R, first, V, pics.map((m) => m.title))}
${pics.length ? `${sec('The mistakes, up close')}${pics.map((m) => mistake(m, photos)).join('')}<p class="note">Photos are from ${esc(first)}’s UPRIO evaluations, made a little brighter. Red marks were added by our evaluators.</p>` : ''}
${R.mcqs.slice(0, V.mcqs).length ? `${sec('Science questions to look at again')}<table class="subj"><thead><tr><th style="width:46%">Question</th><th>${esc(first)} answered</th><th>Right answer</th></tr></thead><tbody>${R.mcqs.slice(0, V.mcqs).map((q) => `<tr><td>${esc(q.question)}<small>${esc(q.chapter)}${q.date ? ' · ' + q.date : ''}</small></td><td class="r">${q.wrote ? esc(q.wrote) : 'Left blank'}</td><td class="g">${esc(q.right)}</td></tr>`).join('')}</tbody></table>` : ''}
${part(`How ${esc(mon)} will work`, `Our ${esc(mon)} plan for ${esc(first)}`, true)}
<table class="p3"><thead><tr><th>Area</th><th>What we will do</th><th>Target by month-end</th></tr></thead><tbody>${rows.map(([ic, a, pts, t]) => `<tr><td class="p3-area"><span class="ic">${ic}</span><b>${a}</b></td><td><ul>${pts.map((x) => `<li>${x}</li>`).join('')}</ul></td><td class="p3-t" style="background:#f3fbf6;color:#0c5d36">${t}</td></tr>`).join('')}</tbody></table>
<div class="two sups"><div>${sec('Support we need from home')}${R.home.map((x) => `<div class="sup">${esc(x)}</div>`).join('')}</div><div>${sec('Support from UPRIO')}${R.ours.map((x) => `<div class="sup">${esc(x)}</div>`).join('')}</div></div>
</body></html>`;
}
// the coloured line at the top of every page
const header = '<div style="position:absolute;top:0;left:0;right:0;height:5px;background:linear-gradient(90deg,#008cff,#00bfba 60%,#00e500);-webkit-print-color-adjust:exact"></div>';
const footer = (ctx, R) => `<div style="width:100%;font-size:7px;color:#5d6b80;padding:0 12mm;display:flex;justify-content:space-between;font-family:Arial"><span>UPRIO · ${esc(ctx.student.name.replace(/ \.$/, ''))} · Personal Learning Plan · ${esc(R.month)}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`;
module.exports = { html, footer, header, LEVELS, MAX_PAGES, tidy, stepOnly, whole };
