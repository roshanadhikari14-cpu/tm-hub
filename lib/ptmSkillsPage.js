// The PTM discussion report as a page (data: lib/ptmSkills.js). A4, flowing: a chapter or mistake never breaks across pages.
const T = require('./ptmTemplate');
const { logo } = T;
const NB = require('./ptmNotebook');
const esc = (x) => String(x == null ? '' : x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// the standard look comes from lib/ptmTemplate.js; here the pages flow, so a long chapter list simply takes another page
const css = `${T.css}
@page { size: A4; margin: 12mm 14mm 15mm; }
html, body { background: #fff; } body { font-size: 9.6pt; }
h2.sec { margin: 5.5mm 0 2.6mm; break-after: avoid; } h2.part { font-size: 17pt; font-weight: 800; } .pagehead { margin: 0 0 4mm; break-after: avoid; } .new { break-before: page; } .flow { margin-top: 9mm; } .flow .logo { display: none; }
.stats, .hero, .talk, .two, .pat, .keep { break-inside: avoid; } tr { break-inside: avoid; } thead { display: table-header-group; }
.stats + .stats { margin-top: 3mm; } .stat.s2 { background: var(--soft); padding: 2.2mm 3.5mm; } .stat.s2 b { font-size: 12.5pt; }
.talk span b { display: inline; color: var(--ink); }
.sbar { display: flex; height: 2.4mm; width: 32mm; border-radius: 2mm; overflow: hidden; background: #dde4ee; margin-top: 1mm; } .sbar i { display: block; height: 100%; }
.key { display: flex; gap: 5mm; font-size: 8.2pt; color: var(--ink-2); margin: 1.6mm 0 0; } .key i { display: inline-block; width: 2.6mm; height: 2.6mm; border-radius: 0.8mm; margin-right: 1.4mm; }
.red { background: var(--red-bg); color: var(--red); }
table.subj td { vertical-align: top; } table.subj td small { display: block; color: var(--ink-3); font-size: 8pt; } table.subj { font-size: 9pt; }
.nb { margin-top: 3.2mm; break-inside: avoid; } .nb-now { grid-column: 1 / -1; color: #087443; font-weight: 600; font-size: 8.6pt; }
.nb-ok li { font-weight: 500; } .nb-h > div { flex: 1; } .nb-h small { display: block; margin-top: 0.4mm; }
.nb.wide .nb-p img { width: auto; max-height: 36mm; }
.ch { border: 1px solid var(--line); border-radius: 3mm; margin-bottom: 3.2mm; break-inside: avoid; } .ch.long { break-inside: auto; }
.ch header { display: flex; justify-content: space-between; gap: 4mm; background: var(--soft); border-radius: 3mm 3mm 0 0; padding: 2.2mm 3.6mm; break-after: avoid; }
.ch h3 { font-size: 10.6pt; font-weight: 800; line-height: 1.25; } .ch header span { color: var(--ink-2); font-size: 8.3pt; }
.ch .sc { text-align: right; white-space: nowrap; font-weight: 700; } .ch .sc small { display: block; font-weight: 400; color: var(--ink-2); font-size: 8.2pt; }
.hap { padding: 2mm 3.6mm 0; font-size: 8.4pt; display: flex; flex-wrap: wrap; gap: 1.2mm; } .hap span { border: 1px solid var(--line); border-radius: 1.4mm; padding: 0.4mm 1.8mm; } .hap .miss { border-color: #f0c0b9; color: var(--red); background: var(--red-bg); }
.sk { display: grid; grid-template-columns: 1fr 1fr; gap: 5mm; padding: 2.4mm 3.6mm 3mm; } .sk.one, .sk.long { grid-template-columns: 1fr; gap: 2.4mm; } .sk.one ul, .sk.long ul { columns: 2; column-gap: 6mm; }
.sk h4 { font-size: 8.8pt; margin-bottom: 1mm; } .sk ul { list-style: none; margin: 0; padding: 0; }
.sk li { padding-left: 4mm; position: relative; margin: 0.9mm 0; font-size: 8.7pt; line-height: 1.35; break-inside: avoid; } .sk li::before { position: absolute; left: 0; font-weight: 700; }
.yes li::before { content: '✓'; color: #087443; } .no li::before { content: '○'; color: var(--amber); }
.sk li em { font-style: normal; font-size: 8pt; white-space: nowrap; } .sk li small { display: block; color: var(--ink-2); font-size: 8.1pt; }
.g { color: #087443; } .a { color: var(--amber); } .r { color: var(--red); } .u { color: var(--blue-d); }
.sup { border: 1px solid var(--line); border-radius: 2.6mm; padding: 0.9mm 2mm 0.9mm 7mm; position: relative; margin-bottom: 1mm; font-size: 8.5pt; line-height: 1.3; break-inside: avoid; } .sup::before { content: '✓'; position: absolute; left: 3mm; color: #087443; font-weight: 700; }
.note { font-size: 8.1pt; } table.p3 td { padding-top: 1.6mm; padding-bottom: 1.6mm; }   .sups h2.sec { margin: 3mm 0 2mm; } table.p3 li { margin: 0.4mm 0; } table.p3 th:first-child { width: 36mm; } table.p3 th:last-child { width: 52mm; }`;

const nice = (iso) => (iso ? `${Number(iso.slice(8, 10))} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(iso.slice(5, 7)) - 1]}` : '');
const dates = (c) => (c.first === c.last || !c.first ? nice(c.last) : `${nice(c.first)} to ${nice(c.last)}`);
const word = (c, k) => (c.subject === 'Science' ? (k === 1 ? 'topic' : 'topics') : k === 1 ? 'skill' : 'skills');
const LABEL = { part: ['a', 'Partly understood'], gap: ['r', 'Not clear yet'], untested: ['u', 'Not tested yet'], slip: ['a', 'small slips in steps'] };
const bar = (c) => (c.taught ? `<div class="sbar"><i style="width:${(100 * c.learnt) / c.taught}%;background:var(--green)"></i><i style="width:${(100 * c.gaps) / c.taught}%;background:#f0a23b"></i><i style="width:${(100 * c.untested) / c.taught}%;background:#c3cddb"></i></div>` : '');

function chapter(c, R) {
  const ok = c.skills.filter((s) => s.status === 'ok' || s.status === 'slip');
  const left = c.skills.filter((s) => ['gap', 'part', 'untested'].includes(s.status)).sort((a, b) => ['gap', 'part', 'untested'].indexOf(a.status) - ['gap', 'part', 'untested'].indexOf(b.status));
  // a long history is cut to its latest steps
  const ev = c.events.slice(-8);
  const okList = ok.map((s) => `<li>${esc(s.name)}${s.status === 'slip' ? ` <em class="a">(${LABEL.slip[1]})</em>` : ''}</li>`).join('') + (c.unnamed ? `<li>${c.unnamed} ${ok.length ? 'more ' : ''}${word(c, c.unnamed)} understood</li>` : '');
  const leftList = left.map((s) => {
    const why = s.note || (s.status === 'gap' ? s.gap || '' : '');
    return `<li>${esc(s.name)} <em class="${LABEL[s.status][0]}">${LABEL[s.status][1]}</em>${why ? `<small>${esc(why)}</small>` : ''}</li>`;
  }).join('');
  const plain = !c.skills.length ? `<li>${c.learnt === c.taught ? `All ${c.taught}` : `${c.learnt} of ${c.taught}`} question types mastered</li>` : '';
  return `<article class="ch${c.taught > 11 ? ' long' : ''}"><header><div><h3>${esc(c.name)}</h3><span>${c.subject} · ${dates(c)}</span></div><div class="sc ${c.left ? 'a' : 'g'}">${c.learnt} of ${c.taught} ${word(c, c.taught)} learnt<small>${c.left ? `${c.left} left` : 'nothing left'}</small></div></header>
  ${ev.length ? `<div class="hap">${ev.map((e) => `<span${e.missed ? ' class="miss"' : ''}>${e.date} · ${esc(e.kind)}${e.missed ? ' missed' : e.pct != null ? ` ${e.pct}%` : ''}</span>`).join('')}${c.mcq ? `<span>MCQs ${c.mcq.right} of ${c.mcq.of} right</span>` : ''}</div>` : c.mcq ? `<div class="hap"><span>MCQs ${c.mcq.right} of ${c.mcq.of} right</span></div>` : ''}
  <div class="sk${!leftList || !(okList || plain) ? ' one' : ok.length > 8 ? ' long' : ''}">${okList || plain ? `<div class="yes"><h4 class="g">Learnt</h4><ul>${okList || plain}</ul></div>` : ''}${leftList ? `<div class="no"><h4 class="a">Left</h4><ul>${leftList}</ul></div>` : ''}</div></article>`;
}

const tagOf = (k) => (k === 'Concept to re-learn' ? 'red' : k === 'Key points missing' ? 'mid' : 'warn');
// solved: the working was worked out and checked again; otherwise it is the evaluator's own note from Lighthouse
function mistake(m, photos) {
  const p = photos[m.photo];
  const size = p ? NB.size(p) : { w: 1, h: 1 };
  const wide = size.w / size.h > 2.2;
  return `<div class="nb${wide || !p ? ' wide' : ''}"><div class="nb-h"><div><h5>${esc(m.title)}</h5><small>${m.subject}${m.chapter ? ' · ' + esc(m.chapter) : ''} · ${m.date}${m.old ? ' (earlier)' : ''}</small></div><span class="tag ${tagOf(m.kind)}">${esc(m.kind || 'Mistake')}</span></div>
  <div class="nb-b"><div>${m.question ? `<p class="nb-q"><b>Question:</b> ${esc(m.question)}</p>` : ''}${p ? `<div class="nb-p"><img src="data:image/jpeg;base64,${NB.brighten(p)}" alt=""></div>` : ''}</div>
  <div class="nb-t"><div class="nb-bad"><span class="nb-lb">${m.solved ? 'Where it slipped' : 'Where it slipped (evaluator’s note)'}</span>${esc(m.what)}</div>${m.steps.length ? `<div class="nb-ok"><span class="nb-lb">${m.solved ? 'The correct way' : 'Steps of the correct method'}</span><ol>${m.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol></div>` : ''}${m.now ? `<div class="nb-now">${esc(m.now)}</div>` : ''}</div></div></div>`;
}
const COLORS = { 'Left unfinished': '#f7c873', 'Sign slip': '#8a63d2', 'Calculation slip': '#f0a23b', 'Conversion slip': '#008cff', 'Substitution slip': '#00bfba', 'Small step slip': '#9fb0c6' };
function sillyBox(R, first) {
  const L = R.silly;
  if (!L || !L.n) return `<p class="note">No silly mistake is recorded in this period.</p>`;
  const known = L.rows.filter((r) => r.said), vague = L.rows.filter((r) => !r.said);
  const more = known.length - 10;
  return `<div class="pat"><p><b>${L.n} ${L.n === 1 ? 'answer' : 'answers'}</b> where ${esc(first)} knew the method, but one small step went wrong. These marks come back with checking; the chapter does not need to be taught again.</p>
  <div class="pbar">${L.kinds.map((k) => `<i style="flex:${k.n};background:${COLORS[k.name]}"></i>`).join('')}</div><div class="pkey">${L.kinds.map((k) => `<span><i style="background:${COLORS[k.name]}"></i><b>${k.n} ${esc(k.name)}</b></span>`).join('')}</div></div>
  ${known.length ? `<table class="subj" style="margin-top:3mm"><thead><tr><th style="width:36%">Question type</th><th>What slipped</th><th style="width:31mm">Kind</th></tr></thead><tbody>${known.slice(0, 10).map((r) => `<tr><td class="subj-name">${esc(r.title)}<small>${r.subject} · ${esc(r.chapter)}${r.date ? ' · ' + r.date : ''}</small></td><td>${esc(r.what)}${r.fixed ? '<small class="g">Asked again later: now fully right</small>' : ''}</td><td><span class="tag warn">${esc(r.kind)}</span></td></tr>`).join('')}</tbody></table>${more > 0 ? `<p class="note">And ${more} more of the same kinds.</p>` : ''}` : ''}
  ${vague.length ? `<p style="margin:3mm 0 0;font-size:9pt"><b>Small step slips were ${known.length ? 'also ' : ''}marked in:</b> ${vague.slice(0, 8).map((r) => esc(r.title)).join('; ')}${vague.length > 8 ? ` and ${vague.length - 8} more` : ''}.</p>` : ''}
  <div class="box focus keep" style="margin-top:3mm"><h4>💡 How to stop them</h4><ul>${L.kinds.slice(0, 4).map((k) => `<li><b>${esc(k.name)}:</b> ${esc(k.tip)}</li>`).join('')}</ul></div>`;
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
  <table class="mo-t"><thead><tr><th>Month</th><th>Classes attended</th><th>On time</th><th>Focus</th><th>Participation</th><th>Practice sheets</th></tr></thead><tbody>${m.rows.map((r) => `<tr><td><b>${esc(r.name)}</b><small>${esc(r.range)}</small></td><td class="${lv(r.pct, 85, 70)}">${r.attended} of ${r.classes} (${r.pct}%)</td><td>${v(r.onTime, '%')}</td><td>${v(r.focus, '%')}</td><td>${r.part == null ? '—' : r.part + '/10'}</td><td class="${r.sheetsOf ? lv((100 * r.sheetsIn) / r.sheetsOf, 85, 60) : ''}">${r.sheetsOf ? `${r.sheetsIn} of ${r.sheetsOf}` : '—'}</td></tr>`).join('')}</tbody></table></div>`;
}

function html(ctx, R, photos = {}) {
  const s = ctx.student, N = R.totals, C = R.care;
  const first = String(s.name).split(' ')[0];
  const name = String(s.name).replace(/ \.$/, '');
  const mon = String(R.month || '').split(' ')[0];
  const pct = N.taught ? Math.round((100 * N.learnt) / N.taught) : null;
  // since joining there are dozens of chapters: only the ones with something left are opened up
  const open = R.window === 'all' ? R.chapters.filter((c) => c.left) : R.chapters;
  let k = 0;
  const sec = (h, small = '') => `<h2 class="sec"><span class="n">${++k}</span>${h}${small ? ` <small>${small}</small>` : ''}</h2>`;
  const part = (eyebrow, h, flow) => `<div class="pagehead ${flow ? 'flow' : 'new'}"><div><div class="eyebrow">${eyebrow}</div><h2 class="part">${h}</h2></div><div class="logo">${logo}</div></div>`;
  const lead = R.older ? `No new chapter was taught in this period, so ${esc(first)}’s latest <b>${N.chapters} ${N.chapters === 1 ? 'chapter is' : 'chapters are'}</b> shown.` : `${R.window === 'all' ? 'Since joining' : `In the last ${R.window} days`}, ${esc(first)} was taught <b>${N.chapters} ${N.chapters === 1 ? 'chapter' : 'chapters'}</b> (${[N.maths ? `${N.maths} Maths` : '', N.science ? `${N.science} Science` : ''].filter(Boolean).join(', ')}).`;
  const small = [
    C.punct != null ? [`${C.punct}%`, R.window === 'all' ? 'Joined on time, last month' : 'Joined on time'] : null, [N.missed, 'Tests and improvement classes missed in these chapters'], [N.gaps, 'Skills that need more work'], [N.untested, 'Skills taught but not tested yet'],
  ].filter(Boolean);
  const bySub = (sub) => R.plan.filter((p) => p.subject === sub).slice(0, 3).map((p) => `<b>${esc(p.chapter)}:</b> ${esc(p.doing.join('; ').replace(/; ([A-Z])/g, (_, c) => '; ' + c.toLowerCase()))}`);
  const when = (sub) => { const e = R.exam.find((x) => x.subject === sub); return e ? `Ready for the <b>${esc(e.name)}</b>, ${e.date}${e.tentative ? ' (tentative)' : ''}` : 'All listed skills clear'; };
  const rows = ['Maths', 'Science'].filter((x) => R.chapters.some((c) => c.subject === x) || R.exam.some((e) => e.subject === x)).map((x) => [x === 'Maths' ? '📐' : '🔬', x, bySub(x).length ? bySub(x) : ['Short revision tests to keep every skill clear'], when(x)]);
  if (R.silly && R.silly.n) rows.push(['🔎', 'Silly mistakes', R.silly.kinds.slice(0, 2).map((x) => esc(x.tip)), '<b>Every answer checked once</b> before it is submitted']);
  rows.push(['📝', 'Habits', ['A fixed study time each day', C.sheetsOf ? 'Every practice sheet, on time' : 'Practice after each class', ...(N.missed ? ['Make up the missed tests and classes'] : [])], '<b>90%+ attendance</b><br><b>All practice sheets</b> on time']);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;600;700;800&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet"><style>${css}</style></head><body>
<div class="top"><div><div class="eyebrow">Personal Learning Plan · ${esc(R.month)}</div><h1>${esc(first)}’s <span class="hl">${esc(mon)}</span> Plan</h1><div class="who"><b>${esc(name)}</b> · Grade ${esc(s.grade)} · ${esc(s.school)}<br>Tutor Manager: <b>${esc(s.tm)}</b></div></div><div class="logo">${logo}</div></div>
<div class="hero"><p>${lead} <b>${N.learnt} of ${N.taught} skills</b> are learnt; <b>${N.left}</b> are left.${R.workOn.length ? ` Main areas to work on: ${R.workOn.slice(0, 3).map((x) => `<b>${esc(x)}</b>`).join(', ')}.` : ''}</p>${pct != null ? `<div class="big"><b${pct < 60 ? ' style="color:var(--amber)"' : ''}>${pct}%</b><span>Skills learnt<br>${N.learnt} of ${N.taught}</span></div>` : ''}</div>
${R.talk.length ? `<div class="talk"><h4>💬 What we will discuss today</h4>${R.talk.map((t, i) => `<div><b class="n">${i + 1}</b><span><b>${esc(t.t)}.</b> ${esc(t.d)}</span></div>`).join('')}</div>` : ''}
${sec(`Where ${esc(first)} stands today`, `UPRIO reports${R.statsPeriod ? ', ' + esc(R.statsPeriod) : ''}`)}
<div class="stats">${(R.stats || []).map((x) => `<div class="stat"><b>${x.value}</b><span>${x.label}</span><i class="${x.level}">${esc(x.tag)}</i></div>`).join('')}</div>
<div class="stats" style="grid-template-columns:repeat(${small.length},1fr)">${small.map(([b, l]) => `<div class="stat s2"><b>${b}</b><span>${l}</span></div>`).join('')}</div>
<div class="two" style="margin-top:4mm"><div class="box good"><h4>⭐ ${esc(first)}’s strengths</h4><ul>${(R.strengths.length ? R.strengths : ['The next tests will show the strong areas']).map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div><div class="box focus"><h4>🎯 What we will work on</h4><ul>${(R.workOn.length ? R.workOn : ['Keep every chapter fresh with short revision']).map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div></div>
${months(R)}
${R.chapters.length ? `${part(R.older ? 'The latest chapters' : R.window === 'all' ? 'Since joining' : `The last ${R.window} days`, 'Chapters, skills learnt and skills left')}${sec(R.older ? 'Latest chapters' : 'Chapters taught', esc(R.period))}<table class="subj"><thead><tr><th style="width:41%">Subject · Chapter</th><th>Skills learnt</th><th>What it means</th></tr></thead><tbody>${R.chapters.map((c) => `<tr><td class="subj-name">${c.subject} · ${esc(c.name)}<small>${dates(c)}</small></td><td><b>${c.learnt} of ${c.taught}</b>${bar(c)}</td><td><span class="tag ${level(c)[0]}">${level(c)[1]}</span> ${says(c)}</td></tr>`).join('')}</tbody></table>
<div class="key"><span><i style="background:var(--green)"></i>Learnt</span><span><i style="background:#f0a23b"></i>Needs work</span><span><i style="background:#c3cddb"></i>Not tested</span></div><p class="note">Skills are counted from the UPRIO chapter reports and oral tests up to ${esc(R.today)}. “Not tested yet” means the skill was taught, but ${esc(first)} has not taken its test.${C.cycle && R.window !== 'all' ? ` Attendance, focus, participation and practice sheets are for ${esc(C.cycle)}.` : ''}</p>` : ''}
${open.length ? `${sec('Chapter by chapter', R.window === 'all' ? 'chapters with something left' : 'every skill, learnt or left')}${open.map((c) => chapter(c, R)).join('')}` : ''}
${part(`From ${esc(first)}’s own notebook`, 'Silly mistakes and concept gaps', true)}
${sec('Silly mistakes', 'the method was right, one step went wrong')}${sillyBox(R, first)}
${R.mistakes.length ? `${sec('The mistakes, up close')}${R.mistakes.map((m) => mistake(m, photos)).join('')}<p class="note">Photos are from ${esc(first)}’s UPRIO evaluations, made a little brighter. Red marks were added by our evaluators.</p>` : ''}
${R.mcqs.length ? `${sec('Science questions to look at again')}<table class="subj"><thead><tr><th style="width:46%">Question</th><th>${esc(first)} answered</th><th>Right answer</th></tr></thead><tbody>${R.mcqs.map((q) => `<tr><td>${esc(q.question)}<small>${esc(q.chapter)}${q.date ? ' · ' + q.date : ''}</small></td><td class="r">${q.wrote ? esc(q.wrote) : 'Left blank'}</td><td class="g">${esc(q.right)}</td></tr>`).join('')}</tbody></table>` : ''}
${part(`How ${esc(mon)} will work`, 'Our plan for the month', true)}
${sec(`Our ${esc(mon)} plan for ${esc(first)}`)}<table class="p3"><thead><tr><th>Area</th><th>What we will do</th><th>Target by month-end</th></tr></thead><tbody>${rows.map(([ic, a, pts, t]) => `<tr><td class="p3-area"><span class="ic">${ic}</span><b>${a}</b></td><td><ul>${pts.map((x) => `<li>${x}</li>`).join('')}</ul></td><td class="p3-t" style="background:#f3fbf6;color:#0c5d36">${t}</td></tr>`).join('')}</tbody></table>
${R.exam.length ? `${sec('Exam chapters, chapter by chapter')}${R.exam.map((e) => `<table class="subj keep" style="margin-bottom:3mm;table-layout:fixed"><thead><tr><th style="width:44%">${esc(e.subject)} · ${esc(e.name)}, ${e.date}${e.tentative ? ' (tentative)' : ''}</th><th style="width:21%">Where it stands</th><th>What to do</th></tr></thead><tbody>${e.rows.map((r) => `<tr><td class="subj-name">${esc(r.name)}</td><td>${examCell(r)}</td><td>${esc(r.todo)}</td></tr>`).join('')}</tbody></table>`).join('')}` : ''}
<div class="two sups"><div>${sec('Support we need from home')}${R.home.map((x) => `<div class="sup">${esc(x)}</div>`).join('')}</div><div>${sec('Support from UPRIO')}${R.ours.map((x) => `<div class="sup">${esc(x)}</div>`).join('')}</div></div>
</body></html>`;
}
// the coloured line at the top of every page
const header = '<div style="position:absolute;top:0;left:0;right:0;height:5px;background:linear-gradient(90deg,#008cff,#00bfba 60%,#00e500);-webkit-print-color-adjust:exact"></div>';
const footer = (ctx, R) => `<div style="width:100%;font-size:7px;color:#5d6b80;padding:0 12mm;display:flex;justify-content:space-between;font-family:Arial"><span>UPRIO · ${esc(ctx.student.name.replace(/ \.$/, ''))} · Personal Learning Plan · ${esc(R.month)}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`;
module.exports = { html, footer, header };
