// The Paper Analysis report: checks the analysis written on the PC, does all the arithmetic itself, and lays it out in
// the UPRIO style (summary, topics, each answer beside a handwritten-style model solution, practice questions).
const { logo } = require('./ptmTemplate');

const esc = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const num = (n) => String(Math.round(n * 100) / 100);
const cropKey = (c) => `${c.page}#${c.box.join(',')}`;
const isText = (v) => typeof v === 'string' && v.trim() !== '';
// the three kinds every lost mark is put under
const KINDS = {
  concept: { label: 'Conceptual gaps', one: 'Conceptual gap', means: 'The idea, formula or method is not yet clear. Needs teaching again.', col: '#e5484d' },
  silly: { label: 'Silly mistakes', one: 'Silly mistake', means: 'The idea is known, but a word, sign, option or step was missed. Needs careful checking.', col: '#f0a23c' },
  calculation: { label: 'Calculation mistakes', one: 'Calculation mistake', means: 'The method is right, but the working out, rounding or unit went wrong. Needs practice.', col: '#008CFF' },
};
const lossList = (q) => (Array.isArray(q.losses) ? q.losses : []);

// the mistake and what-could-have-been-done notes share the bottom of each answer page with the answer photo
const NOTE_MAX = 420;

// every problem found, in words that say what to fix; empty when it can be built
function validate(a, pages) {
  const bad = [];
  for (const k of ['test', 'subject', 'summary']) if (!isText(a && a[k])) bad.push(`"${k}" is missing.`);
  if (!['teacher', 'estimated'].includes(a && a.marksFrom)) bad.push('"marksFrom" must be "teacher" or "estimated".');
  for (const k of ['strengths', 'workOn', 'topics', 'practice', 'checks', 'verify']) if (!Array.isArray(a && a[k])) bad.push(`"${k}" must be a list.`);
  const qs = (a && a.questions) || [];
  if (!Array.isArray(qs) || !qs.length) return [...bad, '"questions" is empty.'];
  let sum = 0;
  for (const q of qs) {
    const n = `Q${q.no}`;
    for (const k of ['no', 'title', 'topic', 'mistake', 'better']) if (!isText(String(q[k] == null ? '' : q[k]))) bad.push(`${n}: "${k}" is missing.`);
    if (!(q.max > 0) || !(q.got >= 0)) bad.push(`${n}: "got" and "max" must be numbers.`);
    else if (q.got > q.max) bad.push(`${n}: more marks than the maximum.`);
    else {
      for (const l of lossList(q)) {
        if (!KINDS[l.kind]) bad.push(`${n}: each "losses" kind must be concept, silly or calculation.`);
        if (!(l.marks >= 0) || !isText(l.what)) bad.push(`${n}: each "losses" entry needs "marks" and "what".`);
      }
      const put = lossList(q).reduce((t, l) => t + (Number(l.marks) || 0), 0);
      if (Math.abs(put - (q.max - q.got)) > 0.001) bad.push(`${n}: "losses" add up to ${num(put)}, but ${num(q.max - q.got)} marks were lost.`);
    }
    sum += Number(q.max) || 0;
    if (!Array.isArray(q.question) || !q.question.length || !q.question.every(isText)) bad.push(`${n}: "question" must list the question as printed on the paper.`);
    for (const k of ['mistake', 'better']) if (String(q[k] || '').length > NOTE_MAX) bad.push(`${n}: "${k}" is ${String(q[k]).length} characters; keep it under ${NOTE_MAX} so it fits the page.`);
    if (!Array.isArray(q.solution) || !q.solution.length) bad.push(`${n}: "solution" is empty.`);
    for (const l of Array.isArray(q.solution) ? q.solution : []) if (String(l).startsWith('LADDER:') && !ladders(l)) bad.push(`${n}: "${String(l).slice(0, 60)}" is not a valid ladder (each divisor must divide the number left).`);
    if (q.figure && !safeFigure(q.figure)) bad.push(`${n}: "figure" may only use plain SVG shapes and text.`);
    if (!Array.isArray(q.answer)) bad.push(`${n}: "answer" must be a list (empty if the student did not answer).`);
    for (const c of Array.isArray(q.answer) ? q.answer : []) {
      if (!pages.includes(c.page)) bad.push(`${n}: there is no page "${c.page}".`);
      const b = c.box;
      if (!Array.isArray(b) || b.length !== 4 || !b.every((v) => v >= 0 && v <= 1) || b[2] - b[0] < 0.05 || b[3] - b[1] < 0.02) bad.push(`${n}: box must be [left, top, right, bottom] as fractions of the page.`);
    }
  }
  if (a.maxMarks !== undefined && Math.abs(sum - a.maxMarks) > 0.001) bad.push(`The question marks add up to ${num(sum)}, not ${a.maxMarks}.`);
  return bad;
}

function stats(a) {
  const sum = (list, k) => list.reduce((t, q) => t + Number(q[k]), 0);
  const got = sum(a.questions, 'got');
  const max = sum(a.questions, 'max');
  const by = (key) => {
    const m = new Map();
    for (const q of a.questions) if (q[key]) m.set(q[key], [...(m.get(q[key]) || []), q]);
    return m;
  };
  const advice = new Map((a.topics || []).map((t) => [t.name, t.advice]));
  let rank = 0;
  const topics = [...by('topic')]
    .map(([name, list]) => ({ name, got: sum(list, 'got'), max: sum(list, 'max'), questions: list.map((q) => 'Q' + q.no).join(', '), advice: advice.get(name) || '' }))
    .map((t) => ({ ...t, percent: Math.round((t.got / t.max) * 100) }))
    .sort((x, y) => x.percent - y.percent || y.max - x.max)
    .map((t) => ({ ...t, priority: t.percent >= 90 ? 'Maintain' : `Priority ${++rank}` }));
  const kinds = Object.keys(KINDS).map((kind) => {
    const items = a.questions.flatMap((q) => lossList(q).filter((l) => l.kind === kind).map((l) => ({ q: 'Q' + q.no, topic: q.topic, marks: Number(l.marks), what: l.what })));
    return { kind, lost: items.reduce((t, i) => t + i.marks, 0), items };
  });
  return { got, max, lost: max - got, percent: max ? Math.round((got / max) * 100) : 0, topics, kinds };
}

const frac = (s) => esc(s).replace(/\{([^{}|]+)\|([^{}|]+)\}/g, '<span class="f"><span>$1</span><span>$2</span></span>');
// short lines (the options) sit side by side
const askBox = (lines) => `<div class="ask"><label>Question</label>${lines.map((x) => `<span class="${x.length > 55 ? 'long' : ''}">${frac(x)}</span>`).join('')}</div>`;
const askSize = (q) => (q.question || []).reduce((t, x) => t + Math.max(x.length, 45), 0);

// a chosen option ("ANS: (b) ...") is read first, with the reason under it; a worked-out result stays at the end
const isOption = (line) => /^ANS: \([a-dA-D]\)/.test(line);
const optionFirst = (lines) => [...lines.filter(isOption), ...lines.filter((l) => !isOption(l))];

// "LADDER: 180 = 2, 3, 3, 2, 5; 450 = 5, 3, 3, 5, 2" draws division ladders side by side, as in school books. The
// quotients are worked out here, so a ladder is always right; null when a line is not a valid ladder.
function ladders(line) {
  const m = /^LADDER:\s*(.+)$/.exec(String(line));
  if (!m) return null;
  const out = [];
  for (const part of m[1].split(';')) {
    const p = /^\s*(\d{1,7})\s*=\s*([\d,\s]+)$/.exec(part);
    if (!p) return null;
    let n = Number(p[1]);
    const rows = [];
    for (const d of p[2].split(',').map((x) => Number(x.trim()))) {
      if (!(d > 1) || n % d) return null;
      rows.push([d, n]);
      n /= d;
    }
    if (!rows.length) return null;
    out.push({ rows, last: n });
  }
  return out.length ? out : null;
}
const ladderHtml = (list) =>
  `<div class="lad">${list
    .map((l) => `<table>${l.rows.map(([d, n]) => `<tr><td class="d">${d}</td><td class="n">${n}</td></tr>`).join('')}<tr><td class="d"></td><td class="n e">${l.last}</td></tr></table>`)
    .join('')}</div>`;

// "{a|b}" is a fraction, "# " a sub-heading, "ANS: " the final answer, "LADDER: " division ladders
// a part or option label at the start of a line goes in the red margin like "Ans 5.": "(i)", "(iv)", "(a)", and numbers
// "1.", "2)", "(3)" too (owner, 28 Dec 2026). "(2) × 4" and "1.5 + 2" are sums, not labels.
const LABEL = /^(?:\((?:[ivx]{1,4}|[a-h])\)|\d{1,2}[.)](?!\s*[-×x*+−–÷=/<>])|\(\d{1,2}\)(?!\s*[-×x*+−–÷=/<>]))(?=\s|$)\s*/i;
const mark = (label) => (label ? `<span class="mk">${esc(label)}</span>` : '');
function solutionLine(line, carried) {
  const s = String(line);
  if (s.startsWith('LADDER:')) return `<div class="l">${mark(carried)}${ladderHtml(ladders(s) || [])}</div>`;
  const kind = s.startsWith('# ') ? 'h' : s.startsWith('ANS: ') ? 'ans' : '';
  let body = kind === 'h' ? s.slice(2) : kind === 'ans' ? s.slice(5) : s;
  const m = LABEL.exec(body);
  const label = m ? m[0].trim() : carried;
  if (m) body = body.slice(m[0].length);
  const text = frac(body);
  if (!text) return `<div class="l">${mark(label)}&nbsp;</div>`;
  return `<div class="l">${mark(label)}${kind ? `<span class="${kind}">${text}</span>` : text}</div>`;
}
// lines to html; a label standing alone ("# (ii)") moves down onto the line after it
function solutionHtml(lines) {
  const out = [];
  let held = '';
  for (const line of lines) {
    const s = String(line);
    const bare = s.replace(/^(# |ANS: )/, '');
    const m = LABEL.exec(bare);
    if (m && !bare.slice(m[0].length).trim()) { held = m[0].trim(); continue; }
    out.push(solutionLine(s, held));
    held = '';
  }
  if (held) out.push(solutionLine('', held));
  return out.join('');
}

const SVG_TAGS = ['svg', 'g', 'path', 'line', 'circle', 'ellipse', 'rect', 'polyline', 'polygon', 'text', 'tspan'];
const SVG_ATTRS = ['viewbox', 'width', 'height', 'd', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'points', 'transform', 'text-anchor', 'font-size', 'stroke-width', 'stroke-dasharray', 'dx', 'dy'];
// the figure as given when it holds nothing but plain shapes and text, else ''
function safeFigure(svg) {
  const s = String(svg || '').trim();
  if (!s.startsWith('<svg') || !s.endsWith('</svg>') || s.length > 8000 || /[&](?!(lt|gt|amp|minus|times|deg);)/.test(s)) return '';
  const tags = s.match(/<[^>]*>/g) || [];
  if (s.replace(/<[^>]*>/g, '').includes('<')) return '';
  for (const t of tags) {
    const m = t.match(/^<\/?([a-zA-Z]+)((?:\s+[a-zA-Z0-9-]+="[^"<>]*")*)\s*\/?>$/);
    if (!m || !SVG_TAGS.includes(m[1].toLowerCase())) return '';
    for (const at of m[2].matchAll(/([a-zA-Z0-9-]+)="([^"]*)"/g)) if (!SVG_ATTRS.includes(at[1].toLowerCase()) || /url\(|:/i.test(at[2])) return '';
  }
  return s;
}

const tone = (got, max) => (got >= max ? 'g' : got > 0 ? 'b' : 'o');
const colour = (p) => (p >= 85 ? '#13b76a' : p >= 60 ? '#008CFF' : '#f0a23c');
const bar = (pct, col) => `<span class="bar"><i style="width:${pct}%;background:${col}"></i></span>`;
const chunk = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
// two short questions share a page
const short = (q) => q.solution.length <= 7 && askSize(q) <= 360 && !q.figure && (q.answer || []).length <= 1;
function answerPages(qs) {
  const out = [];
  for (let i = 0; i < qs.length; i++) {
    if (short(qs[i]) && qs[i + 1] && short(qs[i + 1])) out.push([qs[i], qs[++i]]);
    else out.push([qs[i]]);
  }
  return out;
}

const CSS = `
@page{size:A4;margin:0}@page land{size:297mm 210mm;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Inter,'Segoe UI',sans-serif;color:#111a2e;font-size:10.5px;line-height:1.5;-webkit-print-color-adjust:exact;print-color-adjust:exact}
h1,h2,h3,.num{font-family:'Plus Jakarta Sans',Inter,sans-serif}
.page,.land{position:relative;overflow:hidden;break-after:page}
.page{width:210mm;height:296.6mm;padding:34px 40px 0}
.land{page:land;width:297mm;height:209.6mm;padding:20px 30px 0}
.page:before,.land:before{content:"";position:absolute;left:0;top:0;right:0;height:4px;background:linear-gradient(90deg,#008CFF,#00BFBA,#00E500)}
header{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:14px}
.logo svg{width:92px;height:auto;display:block}
.eyebrow{color:#008CFF;font-weight:700;font-size:8.5px;letter-spacing:.14em;text-transform:uppercase}
h1{font-size:24px;line-height:1.2;margin-top:3px}h1 span{color:#008CFF}
.land header{margin-bottom:8px}.land h1{font-size:18px}
.sub{color:#4a5670;margin-top:4px;font-size:11px}.sub b{color:#111a2e}
.hero{display:flex;border:1px solid #d5e6fb;background:linear-gradient(90deg,#eaf4ff,#e8faf8);border-radius:14px;padding:14px 18px;font-size:11.5px;gap:18px;align-items:center}
.hero p{flex:1}.score{border-left:1px solid #cfdcee;padding-left:22px;text-align:center;min-width:150px}
.score .num{font-size:32px;font-weight:800;color:#13b76a;line-height:1.1}.score div+div{font-size:8.5px;font-weight:700;letter-spacing:.06em;color:#4a5670;text-transform:uppercase}
.warn{margin-top:8px;background:#fff8ee;border:1px solid #fbe2bd;border-radius:10px;padding:7px 12px;color:#8a4b0a}
h2{font-size:13.5px;display:flex;align-items:center;gap:9px;margin:14px 0 8px}
h2 i{font-style:normal;background:#008CFF;color:#fff;border-radius:6px;width:21px;height:21px;font-size:10.5px;display:flex;align-items:center;justify-content:center}
table{width:100%;border-collapse:separate;border-spacing:0;border:1px solid #e3e8f1;border-radius:11px;overflow:hidden}
th{background:#f4f7fc;text-align:left;font-size:8.5px;letter-spacing:.07em;color:#4a5670;padding:6px 12px;text-transform:uppercase}
td{padding:4px 12px;border-top:1px solid #e3e8f1;font-size:9.8px;vertical-align:middle}
.roomy td{padding:8px 12px}
.bar{display:inline-block;width:70px;height:6px;border-radius:6px;background:#e9edf4;vertical-align:middle;margin-right:8px;overflow:hidden}.bar i{display:block;height:100%}
.tag{display:inline-block;border-radius:20px;padding:1.5px 9px;font-size:8.5px;font-weight:700;white-space:nowrap}
.g{background:#e7f8ef;color:#0b7a46}.b{background:#eaf4ff;color:#0a66c8}.o{background:#fff2e3;color:#b9500a}
.two{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.box{border-radius:12px;padding:11px 15px;border:1px solid}.box h3{font-size:11px;margin-bottom:3px}.box ul{padding-left:14px}
.green{background:#f2fbf6;border-color:#cfeedd}.amber{background:#fff8ee;border-color:#fbe2bd}
.tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
.tile{border:1px solid #e3e8f1;border-top:4px solid;border-radius:12px;padding:9px 14px;text-align:center}.tile .num{font-size:28px;font-weight:800;line-height:1.15}
.tile b{display:block;font-size:11px}.tile span{color:#8590a6;font-size:9px}
.means{color:#4a5670;margin:-4px 0 7px}
footer{position:absolute;left:40px;right:40px;bottom:20px;border-top:1px solid #dde3ee;padding-top:7px;display:flex;justify-content:space-between;color:#8590a6;font-size:8.5px}
.land footer{left:30px;right:30px;bottom:14px}
.entries{height:664px;display:flex;flex-direction:column;gap:10px}
.entry{flex:1;min-height:0;display:flex;flex-direction:column;gap:6px}
.eh{display:flex;justify-content:space-between;align-items:center}.eh h3{font-size:12px}
.ask{background:#f4f7fc;border:1px solid #e3e8f1;border-radius:9px;padding:5px 11px;display:flex;flex-wrap:wrap;column-gap:22px;font-size:10px;line-height:1.45}
.ask label,.ask .long{flex-basis:100%}.ask label{margin-bottom:1px;color:#4a5670}
.ask .f{display:inline-block;vertical-align:middle;text-align:center;font-size:8.5px;line-height:10px;margin:0 2px}.ask .f span{display:block;padding:0 3px}.ask .f span+span{border-top:1px solid currentColor}
.cols{flex:1;min-height:0;display:grid;grid-template-columns:46% 1fr;grid-template-rows:100%;gap:12px}
.col{display:flex;flex-direction:column;min-height:0;min-width:0;border:1px solid #e3e8f1;border-radius:11px;padding:7px 9px}
label{display:block;font-size:8px;font-weight:700;letter-spacing:.09em;margin-bottom:3px;text-transform:uppercase}
.lw{color:#b9500a}.lg{color:#0b7a46}
.shot{flex:1;min-height:0;display:flex;flex-direction:column;gap:6px}
.shot img{width:100%;flex:1 1 0;min-height:0;object-fit:contain}
.none{color:#8590a6;margin:auto}
.paper{flex:1;min-height:0;position:relative;overflow:hidden;background:#fffef9;border-radius:7px}
.rule{position:absolute;left:0;right:0;border-top:1px solid #c5d1e4}.margin{position:absolute;top:0;bottom:0;border-left:1.5px solid #e08a8a}
.fit{position:absolute;left:0;top:0;width:max-content;max-width:680px;padding:0 10px 0 112px;font-family:Kalam,'Segoe Print',cursive;color:#1c2f8f;font-size:15.5px}
.fit .l{min-height:30px;line-height:30px;position:relative}
.fit .mk{position:absolute;right:calc(100% + 14px);top:0;white-space:nowrap;font-weight:700;color:#c62828}
.fit .no{position:absolute;left:8px;white-space:nowrap;font-weight:700;color:#c62828}
.fit .h{font-weight:700;text-decoration:underline;text-underline-offset:3px}
.fit .lad{display:flex;gap:44px;align-items:flex-start}
.fit .lad table{width:auto;border:0;border-radius:0;overflow:visible;background:none;border-collapse:collapse}
.fit .lad td{height:30px;line-height:30px;padding:0 10px;font-size:16px;border-top:0;background:none}
.fit .lad td.d{padding:0 8px 0 0;min-width:22px}
.fit .lad .d{text-align:right;border-right:2px solid #1c2f8f}
.fit .lad .n{border-bottom:1.5px solid #1c2f8f;min-width:44px}
.fit .lad .n.e{border-bottom:0}
.fit .ans{font-weight:700;border-bottom:2px solid #c62828}
.fit .f{display:inline-block;vertical-align:middle;text-align:center;font-size:12px;line-height:13px;margin:0 2px}
.fit .f span{display:block;padding:0 3px}.fit .f span+span{border-top:1.3px solid currentColor}
.fit svg{display:block;max-width:420px;max-height:270px;fill:none;stroke:#1c2f8f;stroke-width:1.5;font-family:Kalam,'Segoe Print',cursive}
.fit svg text{fill:#1c2f8f;stroke:none}
.notes{display:grid;grid-template-columns:46% 1fr;gap:12px}
.notes>div{border-radius:9px;padding:6px 11px;min-height:44px}
.mis{background:#fdeeee}.mis label{color:#b42318}.way{background:#eefaf3}.way label{color:#0b7a46}
`;

function html(a, job, crops, today) {
  const s = stats(a);
  const first = String(job.student || 'Student').split(' ')[0];
  const who = [job.grade && `Class ${job.grade}`, job.school].filter(Boolean).map(esc).join(' · ');
  const head = (eyebrow, title, extra = '') => `<header><div><div class="eyebrow">${esc(eyebrow)}</div><h1>${title}</h1>${extra}</div><div class="logo">${logo}</div></header>`;
  const h2 = (n, t) => `<h2><i>${n}</i>${t}</h2>`;
  const pages = []; // [class, body]

  const rows = a.questions.map((q) => `<tr><td><b>Q${esc(q.no)}</b></td><td>${esc(q.title)}</td><td style="white-space:nowrap">${bar((q.got / q.max) * 100, q.got >= q.max ? '#13b76a' : '#008CFF')}<b>${num(q.got)} / ${num(q.max)}</b></td><td><span class="tag ${tone(q.got, q.max)}">${q.got >= q.max ? 'Full marks' : q.got > 0 ? 'Partly correct' : 'Needs work'}</span></td></tr>`);
  const table = (r) => `<table><tr><th>Q</th><th>Topic</th><th>Marks</th><th>Result</th></tr>${r.join('')}</table>`;
  const estimated = a.marksFrom === 'estimated';
  pages.push([
    'page',
    head(`Answer sheet review · ${a.test}`, `${esc(first)}’s <span>${esc(a.subject)} Test</span> Report`, `<p class="sub"><b>${esc(job.student)}</b>${who ? ' · ' + who : ''}<br>${esc(a.subject)} · ${esc(a.test)} · Maximum marks ${num(s.max)} · ${esc(today)}</p>`) +
      `<div class="hero"><p>${esc(a.summary)}</p><div class="score"><div class="num">${num(s.got)}/${num(s.max)}</div><div>${s.percent}% ${estimated ? 'estimated' : 'scored'} · ${num(s.lost)} marks lost</div></div></div>` +
      (estimated ? '<div class="warn">The answer sheet was not marked by a teacher, so these marks are <b>estimated</b>.</div>' : '') +
      ((a.verify || []).length ? `<div class="warn"><b>Please verify the marks before sharing</b>${a.verify.map((x) => `<div>• ${esc(x)}</div>`).join('')}</div>` : '') +
      h2(1, 'Question by question') + table(rows.slice(0, 22)),
  ]);
  for (const more of chunk(rows.slice(22), 28)) pages.push(['page', head('Question by question', 'Continued') + table(more)]);

  const topics = s.topics
    .map((t) => `<tr><td><b>${esc(t.name)}</b><br><span style="color:#8590a6">${esc(t.questions)}</span></td><td style="white-space:nowrap">${bar(t.percent, colour(t.percent))}<b>${num(t.got)} / ${num(t.max)}</b> · ${t.percent}%</td><td><span class="tag ${t.priority === 'Maintain' ? 'g' : t.percent < 60 ? 'o' : 'b'}">${t.priority}</span></td><td style="width:40%">${esc(t.advice)}</td></tr>`)
    .join('');
  pages.push([
    'page',
    head('Topic analysis', `Where ${esc(first)} <span>needs to work</span>`) +
      h2(1, 'Topic-wise score') + `<table class="roomy"><tr><th>Topic</th><th>Score</th><th>Priority</th><th>What to work on</th></tr>${topics}</table>`,
  ]);

  const tiles = s.kinds.map((k) => `<div class="tile" style="border-top-color:${KINDS[k.kind].col}"><div class="num">${num(k.lost)}</div><b>${KINDS[k.kind].label}</b><span>${k.lost === 1 ? 'mark' : 'marks'} lost</span></div>`).join('');
  // a section cannot grow, so the list is cut into pages by the height each row is likely to take (px)
  const ROOM = 940;
  const title = `Why the <span>${num(s.lost)} marks</span> were lost`;
  let body = `<div class="tiles">${tiles}</div>`;
  let used = 100;
  let eyebrow = title;
  const turn = () => {
    pages.push(['page', head('Mistake analysis', eyebrow) + body]);
    [body, used, eyebrow] = ['', 0, 'Continued'];
  };
  s.kinds.forEach((k, i) => {
    const rows = k.items.map((x) => ({
      h: 10 + 14 * Math.max(1, Math.ceil(String(x.topic).length / 24), Math.ceil(String(x.what).length / 80)),
      tr: `<tr><td style="width:44px"><b>${esc(x.q)}</b></td><td style="width:140px">${esc(x.topic)}</td><td>${esc(x.what)}</td><td style="width:74px;white-space:nowrap">${x.marks ? `<b>−${num(x.marks)}</b>` : 'no marks lost'}</td></tr>`,
    }));
    let table = [];
    let label = KINDS[k.kind].label;
    const open = () => h2(i + 1, label) + `<p class="means">${KINDS[k.kind].means}</p>`;
    const close = () => {
      body += open() + `<table>${table.join('')}</table>`;
      table = [];
    };
    if (used + 60 + (rows[0] ? rows[0].h : 40) > ROOM) turn();
    used += 60;
    if (!rows.length) {
      body += open() + '<div class="box green">None in this paper.</div>';
      used += 40;
    }
    for (const row of rows) {
      if (used + row.h > ROOM) {
        close();
        turn();
        used = 60;
        label = `${KINDS[k.kind].label} (continued)`;
      }
      table.push(row.tr);
      used += row.h;
    }
    if (table.length) close();
  });
  turn();

  const entry = (q) => {
    const photos = (q.answer || []).map((c) => crops[cropKey(c)]).filter(Boolean).map((src) => `<img src="${src}" alt="">`).join('');
    const sol = `<span class="no">Ans ${esc(q.no)}.</span>${solutionHtml(optionFirst(q.solution))}${q.figure ? safeFigure(q.figure) : ''}`;
    return `<div class="entry"><div class="eh"><h3>Q${esc(q.no)} · ${esc(q.title)}</h3><span class="tag ${tone(q.got, q.max)}">${num(q.got)} / ${num(q.max)}</span></div>
${askBox(q.question || [])}
<div class="cols"><div class="col"><label class="lw">${esc(first)}’s answer</label><div class="shot">${photos || '<span class="none">Not attempted</span>'}</div></div><div class="col"><label class="lg">Model solution</label><div class="paper"><div class="fit">${sol}</div></div></div></div>
<div class="notes"><div class="mis"><label>${['Mistake made', ...new Set(lossList(q).map((l) => KINDS[l.kind].one))].join(' · ')}</label>${esc(q.mistake)}</div><div class="way"><label>What could have been done</label>${esc(q.better)}</div></div></div>`;
  };
  for (const group of answerPages(a.questions)) {
    pages.push(['land', head('Answer by answer', `${esc(first)}’s answer <span>and the model solution</span>`) + `<div class="entries">${group.map(entry).join('')}</div>`]);
  }

  const list = (items) => `<ul>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
  const practice = a.practice.map((p) => `<tr><td><b>${esc(p.topic)}</b></td><td>${esc(p.question)}</td><td>${esc(p.answer)}</td></tr>`).join('');
  pages.push([
    'page',
    head('Strengths and next steps', 'How we <span>move forward</span>') +
      `<div class="two"><div class="box green"><h3>What ${esc(first)} did well</h3>${list(a.strengths)}</div><div class="box amber"><h3>What we will work on</h3>${list(a.workOn)}</div></div>` +
      (practice ? h2(1, 'Try these next') + `<table class="roomy"><tr><th>Topic</th><th>Question</th><th>Answer</th></tr>${practice}</table>` : ''),
  ]);

  const foot = (n) => `<footer><span>UPRIO · Test Report · ${esc(a.test)}</span><span>${esc(job.student)} · Page ${n} of ${pages.length}</span></footer>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(job.student)} – Paper analysis – UPRIO</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=Plus+Jakarta+Sans:wght@700;800&family=Kalam:wght@400;700&display=swap" rel="stylesheet">
<style>${CSS}</style></head><body>${pages.map(([cls, body], i) => `<section class="${cls}">${body}${foot(i + 1)}</section>`).join('')}</body></html>`;
}

module.exports = { validate, stats, solutionLine, solutionHtml, ladders, safeFigure, cropKey, html };
