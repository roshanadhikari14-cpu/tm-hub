// The PTM discussion report as a page (data: lib/ptmSkills.js). A4, flowing: a chapter or mistake never breaks across pages.
const { logo } = require('./ptmTemplate');
const NB = require('./ptmNotebook');
const esc = (x) => String(x == null ? '' : x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const css = `
@page { size: A4; margin: 12mm 12mm 14mm; }
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: 'Inter', system-ui, sans-serif; color: #16233a; font-size: 9.4pt; line-height: 1.42; -webkit-print-color-adjust: exact; }
h1, h2, h3, .num { font-family: 'Plus Jakarta Sans', 'Inter', sans-serif; }
.top { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 0.7mm solid #0a63c9; padding-bottom: 3.5mm; }
.top h1 { font-size: 20pt; line-height: 1.15; }
.top p { color: #44546a; margin-top: 1mm; }
.top svg { width: 27mm; height: auto; display: block; }
.period { text-align: right; font-size: 8.4pt; color: #44546a; margin-top: 2mm; }
h2 { font-size: 13pt; margin: 5mm 0 2mm; break-after: avoid; }
h2 small { font: 400 8.6pt 'Inter'; color: #5d6b80; margin-left: 2mm; }
.nums { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; margin-top: 3.4mm; }
.nums > div { border: 0.3mm solid #dbe3ee; border-radius: 2.4mm; padding: 2.8mm 3.4mm; }
.nums .num { font-size: 19pt; font-weight: 800; line-height: 1.1; }
.nums b { display: block; font-size: 9.2pt; }
.nums span { color: #5d6b80; font-size: 8.2pt; line-height: 1.3; display: block; margin-top: 0.4mm; }
.g { color: #0b7a43; } .a { color: #a65300; } .r { color: #b4271a; } .u { color: #0a63c9; }
.line { margin-top: 3mm; padding: 2.2mm 3.4mm; background: #f3f7fc; border-radius: 2.4mm; font-size: 8.8pt; display: flex; flex-wrap: wrap; gap: 1mm 4.6mm; }
.line b { font-weight: 700; }
ol.talk { list-style: none; border: 0.3mm solid #dbe3ee; border-radius: 2.4mm; break-inside: avoid; }
ol.talk li { display: grid; grid-template-columns: 6mm 46mm 1fr; gap: 1.5mm; padding: 1.4mm 3.4mm; border-top: 0.3mm solid #e8edf4; }
ol.talk li:first-child { border-top: 0; }
ol.talk i { font-style: normal; font-weight: 700; color: #0a63c9; }
table { width: 100%; border-collapse: collapse; font-size: 8.9pt; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
th { text-align: left; font-weight: 600; font-size: 8.2pt; color: #44546a; background: #f3f7fc; padding: 1.7mm 2.2mm; }
td { padding: 1.4mm 2.2mm; border-top: 0.3mm solid #e3e9f1; vertical-align: top; }
td.c, th.c { text-align: center; }
td small { color: #5d6b80; font-size: 8pt; display: block; }
.bar { display: flex; height: 2.4mm; border-radius: 1.2mm; overflow: hidden; background: #e8edf4; width: 34mm; margin-top: 1.1mm; }
.bar i { display: block; height: 100%; } .bar .ok { background: #12a05c; } .bar .gap { background: #e08a1e; } .bar .un { background: #b9c5d5; }
.key { font-size: 8.2pt; color: #44546a; margin-top: 1.8mm; display: flex; gap: 5mm; }
.key i { display: inline-block; width: 2.6mm; height: 2.6mm; border-radius: 0.6mm; margin-right: 1.3mm; vertical-align: -0.2mm; }
.ch { border: 0.3mm solid #d5deea; border-radius: 2.6mm; margin-bottom: 3.4mm; break-inside: avoid; }
.ch.long { break-inside: auto; }
.keep { break-inside: avoid; }
.ch header { display: flex; justify-content: space-between; gap: 4mm; background: #f3f7fc; border-radius: 2.6mm 2.6mm 0 0; padding: 2.2mm 3.4mm; break-after: avoid; }
.ch h3 { font-size: 10.8pt; line-height: 1.25; } .ch header span { color: #44546a; font-size: 8.4pt; }
.ch .sc { text-align: right; white-space: nowrap; font-weight: 700; }
.ch .sc small { display: block; font-weight: 400; color: #44546a; font-size: 8.2pt; }
.hap { padding: 2mm 3.4mm 0; font-size: 8.6pt; display: flex; flex-wrap: wrap; gap: 1.2mm; }
.hap span { border: 0.3mm solid #d5deea; border-radius: 1.2mm; padding: 0.4mm 1.8mm; } .hap .miss { border-color: #e9b1aa; color: #b4271a; background: #fdf3f1; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 5mm; padding: 2.4mm 3.4mm 3mm; }
.two.one { grid-template-columns: 1fr; } .two.one ul { columns: 2; column-gap: 6mm; }
.two.long { grid-template-columns: 1fr; gap: 2.4mm; } .two.long ul { columns: 2; column-gap: 6mm; }
.two h4 { font-size: 8.8pt; margin-bottom: 1mm; }
.two ul, .do ul { list-style: none; }
.two li { padding-left: 4mm; position: relative; margin: 0.9mm 0; font-size: 8.8pt; line-height: 1.35; break-inside: avoid; }
.two li::before { position: absolute; left: 0; font-weight: 700; }
.yes li::before { content: '✓'; color: #0b7a43; } .no li::before { content: '○'; color: #a65300; }
.two li em { font-style: normal; font-size: 8pt; white-space: nowrap; } .two li small { display: block; color: #44546a; font-size: 8.2pt; }
.mk { border: 0.3mm solid #d5deea; border-radius: 2.6mm; padding: 3mm 3.4mm; margin-bottom: 3.4mm; break-inside: avoid; }
.mk h3 { font-size: 10.4pt; } .mk .w { color: #44546a; font-size: 8.4pt; }
.mk .q { margin: 1.5mm 0 0; } .mk img { display: block; max-width: 100%; max-height: 40mm; margin: 2mm 0; border: 0.3mm solid #dbe3ee; border-radius: 1.6mm; }
.mk .side { display: grid; grid-template-columns: 1fr 1fr; gap: 5mm; } .mk h4 { font-size: 8.8pt; margin: 0.6mm 0 0.6mm; }
.mk ol { padding-left: 4.6mm; } .mk ol li { margin: 0.4mm 0; } .mk .now { margin-top: 1.4mm; font-size: 8.7pt; color: #0b7a43; }
.do { display: grid; grid-template-columns: 1fr 1fr; gap: 5mm; break-inside: avoid; }
.do > div { border: 0.3mm solid #d5deea; border-radius: 2.6mm; padding: 2.8mm 3.4mm; } .do h3 { font-size: 10.4pt; margin-bottom: 1mm; }
.do li { padding-left: 4mm; position: relative; margin: 1mm 0; } .do li::before { content: '•'; position: absolute; left: 0.6mm; color: #0a63c9; }
.note { color: #5d6b80; font-size: 8.1pt; margin-top: 2mm; }`;

const nice = (iso) => (iso ? `${Number(iso.slice(8, 10))} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(iso.slice(5, 7)) - 1]}` : '');
const dates = (c) => (c.first === c.last || !c.first ? nice(c.last) : `${nice(c.first)} to ${nice(c.last)}`);
const word = (c, k) => (c.subject === 'Science' ? (k === 1 ? 'topic' : 'topics') : k === 1 ? 'skill' : 'skills');
const LABEL = { part: ['a', 'Partly understood'], gap: ['r', 'Not clear yet'], untested: ['u', 'Not tested yet'], slip: ['a', 'small slips in steps'] };
const bar = (c) => (c.taught ? `<div class="bar"><i class="ok" style="width:${(100 * c.learnt) / c.taught}%"></i><i class="gap" style="width:${(100 * c.gaps) / c.taught}%"></i><i class="un" style="width:${(100 * c.untested) / c.taught}%"></i></div>` : '');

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
  <div class="two${!leftList || !(okList || plain) ? ' one' : ok.length > 8 ? ' long' : ''}">${okList || plain ? `<div class="yes"><h4 class="g">Learnt</h4><ul>${okList || plain}</ul></div>` : ''}${leftList ? `<div class="no"><h4 class="a">Left</h4><ul>${leftList}</ul></div>` : ''}</div></article>`;
}

// solved: the working was worked out and checked again; otherwise it is the evaluator's own note from Lighthouse
function mistake(m, photos) {
  const p = photos[m.photo];
  return `<article class="mk"><h3>${esc(m.title)}</h3><div class="w">${m.subject}${m.chapter ? ' · ' + esc(m.chapter) : ''} · ${m.date}${m.old ? ' (earlier)' : ''}</div>
  ${m.question ? `<p class="q"><b>Question:</b> ${esc(m.question)}</p>` : ''}${p ? `<img src="data:image/jpeg;base64,${NB.brighten(p)}">` : ''}
  <div class="${m.steps.length ? 'side' : ''}"><div><h4 class="r">${m.solved ? 'What went wrong' : 'Evaluator’s note'}</h4><p>${esc(m.what)}</p></div>${m.steps.length ? `<div><h4 class="g">${m.solved ? 'The right working' : 'Steps of the right method'}</h4><ol>${m.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol></div>` : ''}</div>
  ${m.now ? `<p class="now"><b>${esc(m.now)}</b></p>` : ''}</article>`;
}

const examCell = (r) => (r.taught ? `${r.learnt} of ${r.taught} learnt` : r.pct != null ? `Last score ${r.pct}%` : r.teaching === 'completed' ? 'Taught, no result yet' : r.teaching === 'ongoing' ? 'Being taught' : 'Not started');

function html(ctx, R, photos = {}) {
  const s = ctx.student, T = R.totals, C = R.care;
  const first = String(s.name).split(' ')[0];
  const pc = (a, b) => (b ? Math.round((100 * a) / b) : 0);
  const bits = [
    C.classes ? `<span>Attendance <b class="${C.attended / C.classes < 0.75 ? 'r' : C.attended / C.classes < 0.9 ? 'a' : 'g'}">${C.attended} of ${C.classes} (${pc(C.attended, C.classes)}%)</b>${C.prev != null ? `, was ${C.prev}%` : ''}</span>` : '',
    C.sheetsOf ? `<span>Practice sheets <b class="${C.sheetsIn < C.sheetsOf / 2 ? 'r' : C.sheetsIn < C.sheetsOf ? 'a' : 'g'}">${C.sheetsIn} of ${C.sheetsOf}</b></span>` : '',
    C.focus ? `<span>Focus in class <b>${C.focus}%</b></span>` : '', C.part ? `<span>Participation <b>${C.part}/10</b></span>` : '', C.punct ? `<span>On time <b>${C.punct}%</b></span>` : '',
  ].filter(Boolean).join('');
  // since joining there are dozens of chapters: only the ones with something left are opened up
  const open = R.window === 'all' ? R.chapters.filter((c) => c.left) : R.chapters;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@600;700;800&family=Inter:wght@400;600;700&display=swap" rel="stylesheet"><style>${css}</style></head><body>
<div class="top"><div><h1>${esc(s.name.replace(/ \.$/, ''))}: learning report</h1><p>Grade ${esc(s.grade)} · ${esc(s.school)}</p><p>Tutor Manager: <b>${esc(s.tm)}</b></p></div><div>${logo}<div class="period"><b>${esc(R.title)}</b><br>${esc(R.period)}</div></div></div>
<div class="nums"><div><div class="num u">${T.chapters}</div><b>${R.older ? 'latest chapters' : T.chapters === 1 ? 'chapter taught' : 'chapters taught'}</b><span>${[T.maths ? `${T.maths} Maths` : '', T.science ? `${T.science} Science` : ''].filter(Boolean).join(', ')}</span></div>
<div><div class="num g">${T.learnt}<small style="font-size:11pt"> of ${T.taught}</small></div><b>skills learnt</b><span>${T.slips ? `${T.slips} of them with small slips` : 'tested and clear'}</span></div>
<div><div class="num a">${T.gaps}</div><b>need more work</b><span>tested, not fully clear</span></div>
<div><div class="num u">${T.untested}</div><b>not tested yet</b><span>${T.missed ? `${T.missed} ${T.missed === 1 ? 'test or class' : 'tests and classes'} missed` : 'taught, test still to come'}</span></div></div>
${bits ? `<div class="line">${bits}</div>` : ''}
${R.older ? '<p class="note">No new chapter was taught in this period, so the latest chapters are shown with their dates.</p>' : ''}
${R.talk.length ? `<h2>What to discuss</h2><ol class="talk">${R.talk.map((t, i) => `<li><i>${i + 1}</i><b>${esc(t.t)}</b><span>${esc(t.d)}</span></li>`).join('')}</ol>` : ''}
${R.chapters.length ? `<h2>${R.older ? 'Latest chapters' : 'Chapters taught'}</h2><table><thead><tr><th style="width:42%">Chapter</th><th>Classes</th><th>Learnt</th><th class="c">Needs work</th><th class="c">Not tested</th></tr></thead><tbody>${R.chapters.map((c) => `<tr><td><b>${esc(c.name)}</b> <span style="color:#5d6b80;font-size:8pt">${c.subject}</span></td><td style="white-space:nowrap">${dates(c)}</td><td>${c.learnt} of ${c.taught} ${word(c, c.taught)}${bar(c)}</td><td class="c">${c.gaps ? `<b class="a">${c.gaps}</b>` : '0'}</td><td class="c">${c.untested ? `<b class="u">${c.untested}</b>` : '0'}</td></tr>`).join('')}</tbody></table>
<div class="key"><span><i style="background:#12a05c"></i>Learnt</span><span><i style="background:#e08a1e"></i>Needs work</span><span><i style="background:#b9c5d5"></i>Not tested</span></div>` : ''}
${open.length ? `<h2>Chapter by chapter <small>what ${esc(first)} has learnt and what is left</small></h2>${open.map((c) => chapter(c, R)).join('')}` : ''}
${R.mistakes.length || R.mcqs.length ? `<h2>Mistakes to go through <small>from ${esc(first)}’s own answers</small></h2>` : ''}${R.mistakes.map((m) => mistake(m, photos)).join('')}
${R.mcqs.length ? `<table><thead><tr><th style="width:46%">Science question</th><th>${esc(first)} answered</th><th>Right answer</th></tr></thead><tbody>${R.mcqs.map((q) => `<tr><td>${esc(q.question)}<small>${esc(q.chapter)}${q.date ? ' · ' + q.date : ''}</small></td><td class="r">${q.wrote ? esc(q.wrote) : 'Left blank'}</td><td class="g">${esc(q.right)}</td></tr>`).join('')}</tbody></table>` : ''}
${R.exam.length ? `<h2>Before the next exam</h2>${R.exam.map((e) => `<table class="keep" style="margin-bottom:3mm;table-layout:fixed"><thead><tr><th style="width:44%">${esc(e.subject)}: ${esc(e.name)}, ${e.date}${e.tentative ? ' (tentative)' : ''}</th><th>Where it stands</th><th>What to do</th></tr></thead><tbody>${e.rows.map((r) => `<tr><td><b>${esc(r.name)}</b></td><td>${examCell(r)}</td><td>${esc(r.todo)}</td></tr>`).join('')}</tbody></table>`).join('')}` : ''}
${R.plan.length ? `<h2>Next steps <small>most important first</small></h2><table><thead><tr><th style="width:36%">Chapter</th><th>What we will do</th><th>Target</th></tr></thead><tbody>${R.plan.map((p) => `<tr><td><b>${esc(p.chapter)}</b><small>${p.subject}${p.exam ? ' · in the next exam' : ''}</small></td><td>${p.doing.map(esc).join('<br>')}${p.classes ? `<small>About ${p.classes} more focused ${p.classes === 1 ? 'class' : 'classes'}</small>` : ''}</td><td>${esc(p.target)}</td></tr>`).join('')}</tbody></table>` : ''}
<div class="do" style="margin-top:4mm"><div><h3>From home</h3><ul>${R.home.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div><div><h3>From UPRIO</h3><ul>${R.ours.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div></div>
<p class="note">Skills are counted from the UPRIO chapter reports and oral tests up to ${esc(R.today)}. “Not tested yet” means the skill was taught, but ${esc(first)} has not taken its test. ${C.cycle ? `Attendance and practice sheets are for ${esc(C.cycle)}.` : ''}</p>
</body></html>`;
}
const footer = (ctx, R) => `<div style="width:100%;font-size:7px;color:#5d6b80;padding:0 12mm;display:flex;justify-content:space-between;font-family:Arial"><span>UPRIO · ${esc(ctx.student.name.replace(/ \.$/, ''))} · ${esc(R.title)}, ${esc(R.today)}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`;
module.exports = { html, footer };
