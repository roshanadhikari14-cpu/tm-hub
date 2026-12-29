// The PTM discussion report: what was taught in the period, which skills are learnt, which are left and why, the mistakes, and
// what comes next. Everything is read from the Lighthouse reports (no AI), so it is the same every time and ready in seconds.
const PA = require('./ptmAuto');

const DAY = 86400000;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const flat = (s) => String(s || '').replace(/\u0000/g, ' ').replace(/\s+/g, ' ').trim();
const key = (s) => flat(s).toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
const spaced = (l) => String(l).replace(/\s/g, '').toUpperCase();
const n = (k, one, many) => `${k} ${k === 1 ? one : many || one + 's'}`;
const istDay = (x) => (x ? new Date(new Date(x).getTime() + 5.5 * 3600000).toISOString().slice(0, 10) : '');
const nice = (iso) => (iso ? `${Number(iso.slice(8, 10))} ${MON[Number(iso.slice(5, 7)) - 1]}` : '');
const subject = (s) => (/^sci/i.test(s) ? 'Science' : 'Maths');

// The same chapter is spelt differently in different reports ("Theroem", "The earth, the moon…")
function same(a, b) {
  const [x, y] = [a, b].map((s) => key(flat(s).toLowerCase().replace(/\b(the|and|a|of)\b/g, ' ')));
  if (!x || !y) return false;
  if (x === y) return true;
  if (Math.min(x.length, y.length) < 8) return false;
  const grams = (s) => Array.from({ length: s.length - 1 }, (_, i) => s.slice(i, i + 2));
  const g = grams(x), h = grams(y), left = [...h];
  // numbers tell chapters apart: Proportional Reasoning-1 and -2
  if (x.replace(/\D/g, '') !== y.replace(/\D/g, '')) return false;
  let hit = 0;
  for (const q of g) { const i = left.indexOf(q); if (i >= 0) { hit++; left.splice(i, 1); } }
  return (2 * hit) / (g.length + h.length) >= 0.88;
}
// "3 Dec" near a known day → 2026-12-03
function isoOf(txt, near) {
  const m = String(txt).match(/(\d{1,2}) ([A-Z][a-z]{2})/);
  const mo = m ? MON.indexOf(m[2]) : -1;
  if (mo < 0) return '';
  const base = new Date((near || istDay(Date.now())) + 'T00:00:00Z');
  return [-1, 0, 1].map((d) => new Date(Date.UTC(base.getUTCFullYear() + d, mo, Number(m[1])))).sort((a, b) => Math.abs(a - base) - Math.abs(b - base))[0].toISOString().slice(0, 10);
}

// one topic under two names: "Moon and Its Phases", "Moon and Its Different Phases"
function sameTopic(a, b) {
  if (same(a, b)) return true;
  const [x, y] = [a, b].map((s) => flat(s).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w && !/^(the|and|of|its?|a|an|in|on|to|their)$/.test(w))).sort((p, q) => p.length - q.length);
  return x.length > 1 && x.every((w) => y.includes(w));
}

// ---------- reading ----------
const MATHS = { 'COMPLETELY UNDERSTOOD': 'ok', 'FULLY UNDERSTOOD': 'ok', 'UNDERSTOOD WITH MISTAKE IN STEPS': 'slip', 'UNDERSTANDS CONCEPT, MISTAKE IN STEPS': 'slip', 'MISTAKE IN STEPS': 'slip', 'CONCEPT NOT CLEAR': 'gap', 'NOT UNDERSTOOD': 'gap', 'COULD NOT SOLVE': 'gap', 'COULD NOT ANSWER': 'gap', 'PARTIALLY UNDERSTOOD': 'part', 'NOT ATTEMPTED': 'untested' };
const TIMELINE = { CU: 'ok', UMIS: 'slip', CNC: 'gap', CNS: 'untested' };
const junk = (l) => /^UPRIO ·/.test(l) || !/[a-z]{3}/i.test(l);

// steps of the method; a line that goes on from the one before starts with a small letter
function stepsOf(lines) {
  const out = [];
  for (const raw of lines) {
    const l = flat(raw);
    // the evaluator's remarks stand between the steps
    if (junk(l) || l.length < 9 || /\bstudent|incorrect|mistake|\berror/i.test(l)) continue;
    if (out.length && /^[a-z(=]/.test(l)) out[out.length - 1] += ' ' + l;
    else out.push(l);
  }
  return [...new Set(out.map((s) => s.replace(/\bramaining\b/g, 'remaining').replace(/\s+,/g, ',').replace(/\.$/, '')))].slice(0, 7);
}

// Maths chapter report: every question category with its latest status, the evaluator's note and the method's steps
function mathsSkills(pages, cats) {
  const lines = pages.flat().map(flat).filter(Boolean);
  // a long question goes on to the next page under the same heading
  const no = (l) => (l.match(/^Question Category (\d+) of \d+:/) || [])[1];
  const at = lines.map((l, i) => (no(l) ? i : -1)).filter((i, k, a) => i >= 0 && !a.slice(0, k).some((j) => j >= 0 && no(lines[j]) === no(lines[i])));
  const seen = new Set();
  const out = at.map((a, k) => {
    const b = lines.slice(a, at[k + 1] || lines.length);
    b[0] = b[0].replace(/^Question Category \d+ of \d+:\s*/, '');
    const si = b.findIndex((l) => /^STATUS: /.test(l));
    const head = b.slice(0, si < 0 ? 1 : si);
    const cat = (cats || []).filter((c) => key(head.join(' ')).startsWith(key(c.name))).sort((x, y) => y.name.length - x.name.length)[0];
    let used = 1;
    if (cat) while (used < head.length && key(head.slice(0, used).join(' ')).length < key(cat.name).length) used++;
    const name = cat ? cat.name : head[0];
    if (cat) seen.add(cat);
    const st = si < 0 ? '' : b[si].replace(/^STATUS: /, '').toUpperCase();
    const ev = b.findIndex((l) => /^CONCEPTUAL EVALUATION/.test(l));
    const gi = b.findIndex((l) => /^Primary gap/i.test(l));
    const ti = b.findIndex((l) => /^STEPS$/.test(l));
    const gap = gi < 0 ? '' : flat(b.slice(gi, ti > gi ? ti : gi + 1).join(' ')).replace(/^Primary gap:?\s*/i, '');
    return {
      name,
      status: MATHS[st] || (cat && TIMELINE[cat.now]) || 'gap',
      question: flat(head.slice(used).join(' ')),
      what: ev < 0 ? '' : flat(b.slice(ev + 1, gi > ev ? gi : ev + 5).join(' ')).replace(/^(?:Inc|C)orrect Process Followed\s*(?:AI-Powered)?\s*/i, ''),
      gap: /^none\b/i.test(gap) ? '' : gap,
      steps: ti < 0 ? [] : stepsOf(b.slice(ti + 1)),
    };
  });
  // a category that has no evidence page still counts
  for (const c of cats || []) if (!seen.has(c) && !out.some((x) => key(x.name) === key(c.name))) out.push({ name: c.name, status: TIMELINE[c.now] || 'gap', question: '', what: '', gap: '', steps: [] });
  return out;
}

// the tests and improvement classes of a Maths chapter with their dates, missed ones too
function mathsEvents(pages) {
  const all = pages.flat().map(flat).filter(Boolean);
  const from = all.findIndex((l) => spaced(l) === 'CHAPTERJOURNEY');
  if (from < 0) return [];
  const out = [];
  let kind = '';
  for (const l of all.slice(from + 1)) {
    if (/^Across (the|this) chapter/.test(l) || spaced(l).startsWith('MISSEDSESSIONS') || spaced(l).startsWith('QUESTIONCATEGORIES')) break;
    if (l === 'Evaluation') kind = 'Test';
    else if (/^(Extra )?Improvement( Class)?$/.test(l)) kind = 'Improvement class';
    const m = kind && l.match(/^(\d{1,2} [A-Z][a-z]{2})[a-z]*(?: \((Ab|Eval missed|.*missed)\))?$/);
    if (m) out.push({ kind, date: m[1], missed: !!m[2] });
  }
  return out;
}

// multiple-choice answers that were wrong, with the right answer
function wrongMcqs(pages) {
  const out = [];
  let date = '';
  for (const p of pages) {
    if (!p.some((l) => /^MCQ Performance/.test(l))) continue;
    let buf = [];
    const done = (ok) => {
      const t = flat(buf.join(' '));
      const m = !ok && t.match(/^(?:\d+ )?(.+?) Answered: (.*?) · Correct answer: (.+?)(?: Wrong)?$/);
      if (m) out.push({ date, question: m[1], wrote: /^N\/A$/i.test(m[2]) ? '' : m[2], right: m[3] });
      buf = [];
    };
    let on = false;
    for (const raw of p) {
      const l = flat(raw);
      const d = l.match(/^(?:Evaluation|Improvement Class|Extra Improvement Class)[^·]* · (\d{1,2} [A-Z][a-z]{2})/);
      if (d) { date = d[1]; on = true; buf = []; continue; }
      if (/\d+\/\d+ correct$/.test(l) || /^\d+ \/ \d+ correct/.test(l)) { on = true; buf = []; continue; }
      if (/^UPRIO ·/.test(l)) break;
      if (!on) continue;
      if (/^(Wrong|Correct)$/.test(l)) done(l === 'Correct');
      else if (/ (Wrong|Correct)$/.test(l) && /Answered:/.test(buf.join(' ') + l) && !/Correct answer: Correct$/.test(l)) { buf.push(l.replace(/ (Wrong|Correct)$/, '')); done(/Correct$/.test(l)); }
      else buf.push(l);
    }
  }
  return out;
}
// Science chapter report: MCQ score, the topics written about, and what was never answered
const WRITTEN = /^(FULLY UNDERSTOOD|UNDERSTOOD|PARTIALLY UNDERSTOOD|CONCEPT NOT CLEAR|NOT UNDERSTOOD|COULD NOT SOLVE|COULD NOT ANSWER|NOT ATTEMPTED)$/;
function scienceSkills(pages, focus) {
  const lines = pages.flat().map(flat);
  const sc = lines.join(' ').match(/(\d+) MCQS? (\d+) correct/i);
  const bl = lines.join(' ').match(/(\d+) KNOWLEDGE BLOCKS? ((?:\d+ (?:understood|partial|not understood|unanswered)(?: · )?)+)/);
  const skills = [];
  for (const p of pages) {
    const q = p.findIndex((l) => /^Q\d+ · /.test(l));
    const si = p.findIndex((l) => WRITTEN.test(flat(l)));
    if (q < 0 || si < 0 || si < q) continue;
    const name = flat(p[q]).replace(/^Q\d+ · /, '');
    const status = p[si] === 'UNDERSTOOD' ? 'ok' : MATHS[flat(p[si])];
    const old = skills.find((x) => sameTopic(x.name, name));
    if (old) old.status = status;
    else skills.push({ name, status, note: '' });
  }
  for (const f of focus || []) if (!skills.some((x) => sameTopic(x.name, f.name))) skills.push({ name: f.name, status: MATHS[f.status] || 'gap', note: /^Not answered yet/.test(f.note || '') ? '' : flat(f.note).replace(/^\d+ descriptive answers? · /, '') });
  return { skills, mcq: sc ? { right: Number(sc[2]), of: Number(sc[1]) } : null, clear: Number((bl && bl[2].match(/(\d+) understood/) || [])[1] || 0), wrong: wrongMcqs(pages) };
}
// one evaluation report: status of every question type (it may be newer than the chapter report)
function evalSkills(pages) {
  const out = [];
  for (const p of pages) {
    const q = p.findIndex((l) => /^Q\d+ · /.test(l));
    const si = p.findIndex((l) => MATHS[flat(l)]);
    if (q < 0 || si <= q) continue;
    const name = flat(p.slice(q, Math.max(q + 1, si - 1)).join(' ')).replace(/^Q\d+ · /, '');
    out.push({ name, status: MATHS[flat(p[si])] });
  }
  return out;
}

// ---------- the monthly report's own chapter pages ----------
const ORAL = { Understood: 'ok', Partly: 'part', 'Not understood': 'gap', 'Not said': 'gap' };
const clause = (s) => { const t = flat(s).replace(/\s*·\s*asked in \d+ tests.*$/, ''); return t && t[0].toUpperCase() + t.slice(1); };
function monthlyChapters(text) {
  const out = [];
  for (const cycle of String(text || '').split('=== EARLIER CYCLE ===')) {
    const pages = cycle.split(/--- page \d+\n/).slice(1).map((p) => p.split('\n').map(flat).filter(Boolean));
    for (const p of pages) {
      const h = spaced(p[0] || '');
      if (h.startsWith('MATHEMATICS·CHAPTERPROGRESS')) {
        const e = p.findIndex((l) => spaced(l) === 'CHAPTERSUMMARY');
        const t = p.join(' ');
        const dr = t.match(/(\d{1,2} [A-Z][a-z]{2})[a-z]* [–-] (\d{1,2} [A-Z][a-z]{2})/);
        const m = t.match(/has mastered (\d+) of (\d+) question categor/);
        const more = t.match(/(\d+) more focused class/);
        if (e > 0 && dr && m) out.push({ subject: 'Maths', name: p.slice(1, e).join(' '), first: dr[1], last: dr[2], learnt: Number(m[1]), taught: Number(m[2]), events: mathsEvents([p]), more: more ? Number(more[1]) : 0 });
      } else if (h === 'SCIENCE·CHAPTERREPORT') {
        const e = p.findIndex((l) => / · Grade \d+/.test(l));
        const dr = (p[e] || '').match(/(\d{1,2} [A-Z][a-z]{2})[a-z]*(?: to (\d{1,2} [A-Z][a-z]{2}))?/);
        if (e < 1 || !dr) continue;
        const c = { subject: 'Science', name: p.slice(1, e).join(' '), first: dr[1], last: dr[2] || dr[1], skills: [], tests: [], events: [] };
        for (const l of p) {
          const o = l.match(/^(\d{1,2} [A-Z][a-z]{2}) (\d+) (\d+)% (\d+)% (\d+)$/);
          if (o) c.tests.push({ date: o[1], pct: Number(o[3]) });
        }
        const a = p.findIndex((l) => /^\d Topics asked aloud/.test(l));
        if (a >= 0) {
          let buf = [];
          for (const l of p.slice(a + 1)) {
            if (/^\d Written answers/.test(l) || /^What .+ does well/.test(l) || /^UPRIO ·/.test(l)) break;
            const last = l.split(' › ').pop();
            const more = [...buf.slice(-1), l].join(' ').match(/(\d+) more topics?, (?:also|all) understood: (.+)$/) || l.match(/(\d+) more topics?, (?:also|all) understood: (.+)$/);
            if (ORAL[last] && l.split(' › ').every((x) => ORAL[x])) {
              const about = buf.filter((x) => !/^Key points \d+%/.test(x));
              if (about.length) c.skills.push({ name: about[0], status: ORAL[last], note: ORAL[last] === 'ok' ? '' : clause(about.slice(1).join(' ')), said: last !== 'Not said' });
              buf = [];
            } else if (more) {
              for (const x of more[2].replace(/\.$/, '').split(' · ')) c.skills.push({ name: flat(x), status: 'ok', note: '' });
              buf = [];
            } else buf.push(l);
          }
        }
        // topics checked in writing only
        const w = p.findIndex((l) => /^\d Topics checked from the written answers/.test(l));
        const w2 = p.findIndex((l) => /^What the answers showed/.test(l));
        for (const s of [w, w2]) if (s >= 0) {
          let buf = '';
          for (const l of p.slice(s + 1)) {
            if (/^\d Written answers|^What .+ does well|^UPRIO ·|^The takeaway/.test(l)) break;
            const m = flat(buf + ' ' + l).match(/^(.+?) (Understood|Partly|Partly understood|Not understood|Missed the test|Not answered)$/);
            if (!m) { buf = buf ? buf + ' ' + l : l; continue; }
            buf = '';
            const st = /^Und/.test(m[2]) ? 'ok' : /^Part/.test(m[2]) ? 'part' : /^Not und/.test(m[2]) ? 'gap' : 'untested';
            if (!c.skills.some((x) => sameTopic(x.name, m[1]))) c.skills.push({ name: m[1], status: st, note: '' });
          }
        }
        out.push(c);
      }
    }
  }
  return out;
}
// "every chapter at a glance": last known score of older chapters
function glance(text) {
  const out = [];
  for (const p of String(text || '').split('=== EARLIER CYCLE ===')[0].split(/--- page \d+\n/)) {
    if (!/Every chapter at a glance/.test(p)) continue;
    let sub = '', buf = [];
    for (const l of p.split('\n').map(flat)) {
      const h = l.match(/^(Maths|Science) \d+ chapters?/);
      if (h) { sub = h[1]; buf = []; continue; }
      if (/^(Polish with practice|Strong: keep fresh)/.test(l) || (l === 'Revise first' && !buf.length)) break;
      if (!sub) continue;
      buf.push(l);
      const m = buf.join(' ').replace(/- /g, '-').match(/^(.+?) (?:(\d+)% )?(Strong|Polish|Building|Revise first|Test pending|Coming up)$/);
      if (m) { out.push({ subject: sub, name: m[1], pct: m[2] == null ? null : Number(m[2]), tag: m[3] }); buf = []; }
    }
  }
  return out;
}

// ---------- putting it together ----------
const LEFT = new Set(['part', 'gap', 'untested']);
const count = (list, ...st) => list.filter((x) => st.includes(x.status)).length;
const shortName = (s) => {
  const t = flat(s).replace(/^(?:Word )?Problems? (?:based )?(?:on|involving|related to) (?:the )?/i, '').replace(/^Questions? (?:related to|based on|on) (?:the )?/i, '');
  return t && t[0].toUpperCase() + t.slice(1);
};
const SUPS = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', n: 'ⁿ' };
const maths = (s) => flat(s).replace(/\b(?:text|mathrm)\{\s*([^}]*)\}/g, ' $1').replace(/\bpi(?=r|\b)/g, 'π').replace(/([\^_])[({]([-\dn]+)[)}]/g, '$1$2').replace(/\^(-?[\dn]+)/g, (_, e) => [...e].map((c) => SUPS[c]).join('')).replace(/([A-Za-z])_(\d+|n)/g, (_, a, b) => a + (b === 'n' ? 'ₙ' : [...b].map((d) => '₀₁₂₃₄₅₆₇₈₉'[d]).join('')));
// signs that are pictures in the Lighthouse PDF are missing from its text
const question = (s) => {
  const t = flat(String(s).replace(/\(\s*\)|\(Take \)|\[ ?ETS[^\]]*\]\.?/g, '').replace(/\s+([,.;:?])/g, '$1').replace(/(?:,\s*){2,}/g, ', '));
  return /\b(?:Let be|of and\.|values? of and|find,? and\b|find,|speed of km|in hours\?|rate of (?:km|m)\b|Express as|\bif,|sum of\.|per\.$|evaluate:?\.?$|Evaluate (?:by|using)|equation \.)/i.test(t) ? '' : t;
};

function chaptersIn(ctx, monthlyText, chapters, evals, since) {
  const out = [];
  for (const c of chapters || []) {
    const last = istDay(c.last), first = istDay(c.first);
    const x = c.skills || {};
    const sub = subject(c.subject);
    const near = last || since;
    const list = sub === 'Maths' ? (x.maths || []).map((s) => ({ ...s, name: shortName(s.name), full: s.name })) : (x.science && x.science.skills) || [];
    out.push({ clear: sub === 'Science' ? (x.science || {}).clear || 0 : 0, subject: sub, name: flat(c.name), first, last, skills: list.map((s) => ({ ...s })), taught: list.length || c.taught || 0, learnt: list.length ? count(list, 'ok', 'slip') : c.mastered || 0, events: (x.events || []).map((e) => ({ ...e, iso: isoOf(e.date, near) })), mcq: x.science ? x.science.mcq : null, wrong: x.science ? x.science.wrong : [], more: Number(((c.parsed && c.parsed.notes) || '').match(/(\d+) more focused class/)?.[1] || 0), full: true });
  }
  // a newer evaluation says more than the chapter report
  for (const e of evals || []) for (const s of e.skills || []) for (const c of out) if (c.subject === 'Maths' && e.date > c.last) {
    const k = c.skills.find((z) => key(z.full) === key(s.name));
    if (k) k.status = s.status;
  }
  for (const m of monthlyChapters(monthlyText)) {
    const lastIso = isoOf(m.last), firstIso = isoOf(m.first, lastIso);
    const c = out.find((x) => x.subject === m.subject && same(x.name, m.name));
    const ev = [...m.events.map((e) => ({ ...e, iso: isoOf(e.date, lastIso) })), ...(m.tests || []).map((t) => ({ kind: 'Oral test', date: t.date, iso: isoOf(t.date, lastIso), pct: t.pct }))];
    if (!c) out.push({ subject: m.subject, name: m.name, first: firstIso, last: lastIso, skills: m.skills || [], taught: m.skills ? m.skills.length : m.taught, learnt: m.skills ? count(m.skills, 'ok', 'slip') : m.learnt, events: ev, mcq: null, wrong: [], more: m.more || 0 });
    else {
      if (lastIso > c.last) c.last = lastIso;
      if (firstIso && firstIso < c.first) c.first = firstIso;
      // what was asked aloud in class is the later and fuller word on a Science topic
      for (const s of m.skills || []) {
        const i = c.skills.findIndex((z) => sameTopic(z.name, s.name));
        if (i >= 0) c.skills[i] = { ...c.skills[i], ...s, note: s.note || c.skills[i].note };
        else c.skills.push(s);
      }
      for (const e of ev) if (!c.events.some((z) => z.iso === e.iso && (z.kind === e.kind || e.kind !== 'Oral test'))) c.events.push(e);
    }
  }
  for (const c of out) {
    // understood blocks that Lighthouse counts but does not name; the oral test's own topics make this count unnecessary
    c.unnamed = c.events.some((e) => e.kind === 'Oral test') ? 0 : Math.max(0, (c.clear || 0) - count(c.skills, 'ok'));
    c.events.sort((a, b) => a.iso.localeCompare(b.iso));
    if (c.skills.length) Object.assign(c, { taught: c.skills.length + c.unnamed, learnt: count(c.skills, 'ok', 'slip') + c.unnamed });
    c.slips = count(c.skills, 'slip');
    c.gaps = c.skills.length ? count(c.skills, 'part', 'gap') : Math.max(0, c.taught - c.learnt);
    c.untested = count(c.skills, 'untested');
    c.left = c.gaps + c.untested;
    c.missedAll = c.events.filter((e) => e.missed);
    c.missed = c.missedAll.filter((e) => e.iso >= since);
  }
  return out;
}

function mistakes(ctx, list, chapters, since) {
  const skill = (c) => {
    for (const ch of chapters) for (const s of ch.skills) if (key(s.full || s.name) === key(c.type)) return { ch, s };
    return null;
  };
  const out = [];
  const sorted = [...(list || [])].filter((c) => c.photo).sort((a, b) => (b.date >= since) - (a.date >= since) || /AI-Powered/.test(b.text) - /AI-Powered/.test(a.text) || String(b.date).localeCompare(String(a.date)));
  for (const c of sorted) {
    if (out.some((m) => key(m.type) === key(c.type))) continue;
    const t = flat(c.text);
    const at = skill(c);
    const sci = c.subject === 'Science';
    const inEval = t.match(new RegExp(c.status.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' (.+?) SKILLS REQUIRED:'));
    const said = PA.mistakeFrom(c).what;
    const gap = ((t.match(/Primary Gap: (.+?)\.(?= |$)/i) || [])[1] || '').replace(/[.\s]+$/, '');
    let what = maths(said);
    // a note that only praises is not a mistake
    if (sci ? !/miss|omit|\bnot\b|incorrect|lack|without|only part|left blank|brief|confus|wrong|fail/i.test(what) : !/mistake|error|incorrect|wrong|miss|fail|omit|forgot|did not|didn't|instead|slip|confus|unable|not |without|misinterpret|misread/i.test(what + ' ' + gap)) continue;
    if (gap && !/^none/i.test(gap) && !key(what).includes(key(gap).slice(0, 40)) && !same(what, gap)) what += ` Main gap: ${maths(gap)[0].toLowerCase() + maths(gap).slice(1)}.`;
    const steps = at && at.s.steps && at.s.steps.length ? at.s.steps.map(maths) : [];
    const now = at && c.date < at.ch.last && (at.s.status === 'ok' || at.s.status === 'slip') ? (at.s.status === 'ok' ? 'Asked again later: now fully right.' : 'Asked again later: the method is now right, small slips remain.') : '';
    out.push({ photo: c.id, type: c.type, title: shortName(c.type), subject: c.subject, chapter: at ? at.ch.name : flat(c.chapters), date: nice(c.date), old: c.date < since, slip: /MISTAKE IN STEPS/.test(c.status), question: question((inEval && inEval[1]) || (at && at.s.question) || ''), what, steps, points: sci, now });
  }
  // recent ones first; older ones only when the period has fewer than three
  const fresh = out.filter((m) => !m.old);
  return [...fresh, ...out.filter((m) => m.old).slice(0, Math.max(0, 3 - fresh.length))].slice(0, 6);
}

// ---------- silly mistakes: the method was known, one small thing went wrong ----------
const SILLY = [
  ['Left unfinished', /complet|unfinished|incomplete|final step|second part|all parts|stopped|left out|omit|did not finish/i, 'Read the question once more before moving on: is every part answered?'],
  ['Sign slip', /\bsigns?\b|negative/i, 'Circle each minus sign while copying a line.'],
  ['Calculation slip', /arithmetic|calculat|multiplication|addition|subtraction|division/i, 'Do the last calculation a second time, or check it with an estimate.'],
  ['Conversion slip', /conver|unit|decimal/i, 'Convert units and mixed fractions first, on a line of their own.'],
  ['Substitution slip', /substitut|formula/i, 'Write the formula first, then put the values under it.'],
];
const OTHER = ['Small step slip', null, 'Write every step on its own line and read it back once.'];
const plainly = (gap) => {
  const s = maths(flat(gap)).replace(/[.\s]+$/, '').replace(/^Failure to correctly /i, 'Did not correctly ').replace(/^Failure to /i, 'Did not ');
  return s ? s[0].toUpperCase() + s.slice(1) + '.' : '';
};
function silly(list, chapters, since) {
  const rows = [];
  const add = (type, r) => {
    const old = rows.find((x) => key(x.type) === key(type));
    if (old) return;
    const kind = SILLY.find((k) => k[1].test(r.gap)) || OTHER;
    rows.push({ type, title: shortName(type), ...r, kind: kind[0], tip: kind[2], said: Boolean(plainly(r.gap)), what: plainly(r.gap) || 'The method is right. One small slip in the steps.' });
  };
  const gapOf = (c) => ((flat(c.text).match(/Primary Gap: (.+?)\.(?= |\.|$)/i) || [])[1] || '').replace(/^none.*$/i, '');
  const at = (type) => chapters.flatMap((ch) => ch.skills.map((s) => ({ ch, s }))).find((x) => key(x.s.full || x.s.name) === key(type));
  for (const c of [...(list || [])].filter((x) => /MISTAKE IN STEPS/.test(x.status) && x.date >= since).sort((a, b) => b.date.localeCompare(a.date))) {
    const x = at(c.type);
    add(c.type, { subject: c.subject, chapter: x ? x.ch.name : flat(c.chapters), date: nice(c.date), gap: gapOf(c), fixed: Boolean(x && x.s.status === 'ok') });
  }
  // slips the chapter reports show without a photo
  for (const ch of chapters) if (ch.last >= since) for (const s of ch.skills) if (s.status === 'slip') add(s.full || s.name, { subject: ch.subject, chapter: ch.name, date: '', gap: s.gap || '', fixed: false });
  const kinds = {};
  for (const r of rows) (kinds[r.kind] = kinds[r.kind] || { name: r.kind, tip: r.tip, n: 0 }).n++;
  return { n: rows.length, kinds: Object.values(kinds).sort((a, b) => b.n - a.n), rows };
}

function build(ctx, monthlyText, candidates, chaptersRead, month, today = istDay(Date.now())) {
  const s = ctx.student;
  const first = flat(s.name).split(' ')[0];
  const win = ctx.window || '30';
  const evals = (ctx.evalSkills || []).filter(Boolean);
  const back = (d) => new Date(new Date(today + 'T00:00:00Z') - d * DAY).toISOString().slice(0, 10);
  const since = win === 'all' ? '0000-00-00' : back(win === '60' ? 60 : 30);
  const all = chaptersIn(ctx, monthlyText, chaptersRead, evals, since);
  const order = (a, b) => a.subject.localeCompare(b.subject) || b.last.localeCompare(a.last);
  let list = all.filter((c) => c.last >= since && c.taught).sort(order);
  // revision months have no new chapter: the latest ones are shown, and the report says so
  const older = !list.length;
  if (older) list = [...all].filter((c) => c.taught).sort((a, b) => b.last.localeCompare(a.last)).slice(0, 5).sort(order);
  const M = PA.parseMonthly(String(monthlyText || '').split('=== EARLIER CYCLE ===')[0], first);
  const sum = (f) => list.reduce((x, c) => x + f(c), 0);
  const totals = { chapters: list.length, maths: list.filter((c) => c.subject === 'Maths').length, taught: sum((c) => c.taught), learnt: sum((c) => c.learnt), slips: sum((c) => c.slips), gaps: sum((c) => c.gaps), untested: sum((c) => c.untested), missed: sum((c) => c.missed.length) };
  totals.science = totals.chapters - totals.maths;
  totals.left = totals.gaps + totals.untested;
  const slips = mistakes(ctx, candidates, all, since);
  const small = silly(candidates, older ? list : all, older ? '0000-00-00' : since);
  for (const m of slips) m.kind = (m.slip && ((small.rows.find((r) => key(r.type) === key(m.type)) || {}).kind || OTHER[0])) || (m.points ? 'Key points missing' : 'Concept to re-learn');
  // attendance, focus, participation and practice sheets, added up over the whole period
  // since joining, these few are still the latest month's figures
  const lately = win === 'all' ? ' in the last month' : '';
  const auto = PA.write(ctx, monthlyText, []).plan;
  const mcqs = list.flatMap((c) => c.wrong.filter((w) => !w.date || isoOf(w.date, c.last) >= since).map((w) => ({ ...w, chapter: c.name }))).sort((a, b) => !a.wrote - !b.wrote).slice(0, 6);

  // the next exam's chapters: what stands in the way
  const looks = glance(monthlyText);
  const exam = Object.entries(ctx.syllabus || {}).map(([sub, v]) => ({
    subject: sub, name: v.exam, date: nice(v.date), tentative: v.status !== 'confirmed', days: Math.round((new Date(v.date) - new Date(today)) / DAY),
    rows: v.chapters.map((c) => {
      const k = all.find((x) => x.subject === sub && same(x.name, c.name));
      const g = looks.find((x) => x.subject === sub && same(x.name, c.name));
      const base = { name: flat(c.name), teaching: c.status };
      if (k && k.taught) return { ...base, learnt: k.learnt, taught: k.taught, left: k.left, untested: k.untested, gaps: k.gaps };
      if (g && g.pct != null) return { ...base, pct: g.pct };
      return { ...base, none: true };
    }),
  }));
  const todo = (r) => (r.taught ? (r.untested && r.gaps ? `Work on ${n(r.gaps, 'skill')}, then test ${r.untested} more` : r.gaps ? `Work on ${n(r.gaps, 'skill')}` : r.untested ? `Take the test on ${n(r.untested, 'skill')}` : r.teaching === 'ongoing' ? 'Finish the chapter' : 'Quick revision before the exam') : r.pct != null ? (r.pct < 75 ? 'Revise and test again' : r.pct < 90 ? 'Practise the weak part' : 'Quick revision before the exam') : r.teaching === 'completed' ? 'Taught, take the full test' : r.teaching === 'ongoing' ? 'Finish the chapter, then test' : 'To be taught');
  for (const e of exam) for (const r of e.rows) r.todo = todo(r);

  // next steps, biggest gap first
  const inExam = (c) => exam.some((e) => e.subject === c.subject && e.rows.some((r) => same(r.name, c.name)));
  const plan = list.filter((c) => c.left).sort((a, b) => inExam(b) - inExam(a) || b.left - a.left).slice(0, 5).map((c) => ({
    chapter: c.name, subject: c.subject, exam: inExam(c),
    doing: [c.gaps ? `Improvement on ${n(c.gaps, c.subject === 'Science' ? 'topic' : 'skill')}` : '', c.untested ? `Test on ${n(c.untested, c.subject === 'Science' ? 'topic' : 'skill')} not checked yet` : ''].filter(Boolean),
    classes: c.more, target: `All ${n(c.taught, c.subject === 'Science' ? 'topic' : 'skill')} clear`,
  }));

  const talk = [];
  const best = [...list].filter((c) => c.taught >= 2).sort((a, b) => b.learnt / b.taught - a.learnt / a.taught || b.taught - a.taught)[0];
  if (best && best.learnt / best.taught >= 0.75) talk.push({ t: 'Start with the good news', d: `${best.name}: ${best.learnt === best.taught ? `all ${best.taught}` : `${best.learnt} of ${best.taught}`} ${best.subject === 'Science' ? 'topics' : 'skills'} are clear.` });
  else if (M.part >= 7.5 || M.focus >= 75) talk.push({ t: 'Start with the good news', d: `${first} ${[M.part >= 7.5 ? `speaks up well in class (${M.part}/10)` : '', M.focus >= 75 ? `stays focused (${M.focus}%)` : ''].filter(Boolean).join(' and ')}.` });
  const worst = [...list].filter((c) => c.left).sort((a, b) => b.left - a.left)[0];
  if (worst) talk.push({ t: 'The biggest gap', d: `${worst.name}: ${worst.left} of ${worst.taught} ${worst.subject === 'Science' ? 'topics' : 'skills'} are left${worst.untested ? ` (${worst.untested === worst.left ? 'not tested yet' : worst.untested + ' of them not tested yet'})` : ''}.` });
  const miss = list.flatMap((c) => c.missed.map((e) => ({ ...e, chapter: c.name }))).sort((a, b) => a.iso.localeCompare(b.iso));
  if (miss.length) {
    const kinds = ['Test', 'Improvement class'].map((k) => [k, miss.filter((e) => e.kind === k).length]).filter((x) => x[1]).map(([k, v]) => (k === 'Test' ? n(v, 'test') : n(v, 'improvement class', 'improvement classes')));
    talk.push({ t: 'Missed tests and classes', d: `${first} missed ${kinds.join(' and ')} in these chapters (${[...new Set(miss.map((e) => e.date))].slice(0, 6).join(', ')}). Agree on make-up days.` });
  }
  if (slips.length || mcqs.length) talk.push({ t: 'Show the mistakes', d: slips.length ? `Go through ${first}’s own answers: ${slips.slice(0, 2).map((m) => m.title).join('; ')}.` : `${n(mcqs.length, 'wrong answer')} in Science, with the right one beside it.` });
  if (M.sheetsOf && M.sheetsIn < M.sheetsOf) talk.push({ t: 'Practice sheets', d: `${M.sheetsIn} of ${M.sheetsOf} came in${lately}. Ask for a fixed time each day.` });
  if (M.classes && M.attended / M.classes < 0.85) talk.push({ t: 'Attendance', d: `${M.attended} of ${M.classes} classes attended${lately} (${Math.round((100 * M.attended) / M.classes)}%${M.attPrev != null ? `, ${M.attPrev}% the month before` : ''}). Aim for 90%.` });
  const soon = exam.filter((e) => e.days >= 0).sort((a, b) => a.days - b.days)[0];
  if (soon) {
    const weak = soon && exam.flatMap((e) => e.rows).filter((r) => r.left || r.none || (r.pct != null && r.pct < 75)).length;
    talk.push({ t: `${soon.name}: ${soon.date}${soon.tentative ? ' (tentative)' : ''}`, d: weak ? `${n(weak, 'chapter')} of the syllabus still ${weak === 1 ? 'needs' : 'need'} work or a test.` : 'Every chapter of the syllabus is in good shape. Keep revising.' });
  }

  if (small.n) talk.splice(Math.min(talk.length, 4), 0, { t: 'Silly mistakes', d: `${n(small.n, 'answer')} where the method was right but one small step went wrong: ${small.kinds.slice(0, 3).map((k) => `${k.name.toLowerCase()} (${k.n})`).join(', ')}.` });

  const attNow = M.classes ? Math.round((100 * M.attended) / M.classes) : null;
  const clear = list.filter((c) => c.taught >= 2 && !c.left);
  const strengths = [
    clear.length ? `${n(clear.length, 'chapter')} with every skill clear` : '', M.part >= 8 ? `Speaks up confidently in class (${M.part}/10)` : '', M.focus >= 80 ? `Stays focused in class (${Math.round(M.focus)}%)` : '',
    attNow >= 90 ? `Regular in class (${attNow}%)` : M.attPrev != null && attNow > M.attPrev ? `Attendance went up from ${M.attPrev}% to ${attNow}%` : '', M.punct >= 90 ? `Joins on time (${M.punct}%)` : '',
    best && best.left && best.learnt / best.taught >= 0.6 ? `${best.name}: ${best.learnt} of ${best.taught} clear` : '', M.sheetsOf && M.sheetsIn / M.sheetsOf >= 0.9 ? `Practice sheets on time (${M.sheetsIn} of ${M.sheetsOf})` : '',
  ].filter(Boolean).slice(0, 4);
  const workOn = [
    worst ? `${worst.name} (${worst.left} of ${worst.taught} left)` : '', attNow != null && attNow < 90 ? `Attendance (${attNow}%${lately})` : '', M.sheetsOf && M.sheetsIn / M.sheetsOf < 0.9 ? `Practice sheets at home (${M.sheetsIn} of ${M.sheetsOf}${lately})` : '',
    M.punct != null && M.punct < 80 ? `Joining on time (${M.punct}%${lately})` : '', small.n ? `Silly mistakes (${small.n})` : '', M.part != null && M.part < 7 ? `Speaking up in class (${M.part}/10${lately})` : '',
  ].filter(Boolean).slice(0, 5);

  const home = [];
  if (miss.length || (M.classes && M.attended / M.classes < 0.9)) home.push(`Help ${first} join every class, above all tests and improvement classes.`);
  if (M.sheetsOf && M.sheetsIn < M.sheetsOf) home.push('Check that each practice sheet is finished and submitted.');
  home.push('Keep a fixed 30 minutes a day for the skills listed as left.');
  const ours = [];
  if (totals.gaps) ours.push(`Improvement classes on the ${n(totals.gaps, 'skill')} that need more work.`);
  if (totals.untested) ours.push(`A test on the ${n(totals.untested, 'skill')} not checked yet.`);
  ours.push('The result of each test shared with you.');

  return {
    skillsReport: true, older, window: win, month, today: nice(today) + ' ' + today.slice(0, 4),
    period: win === 'all' ? 'Since joining' : `${nice(since)} to ${nice(today)} ${today.slice(0, 4)}`,
    title: win === 'all' ? 'Since joining' : `Last ${win} days`,
    totals, chapters: list, mistakes: slips, mcqs, exam, plan, talk: talk.slice(0, 8), home, ours, silly: small, strengths, workOn, stats: auto.stats, statsPeriod: auto.period || '', months: auto.months || null,
    care: { attended: M.attended, classes: M.classes, prev: M.attPrev, sheetsIn: M.sheetsIn, sheetsOf: M.sheetsOf, focus: M.focus, part: M.part, punct: M.punct, cycle: M.cycle, attended30: attNow, improve: M.improve, blank: M.blank, basics: M.foundation || [] },
  };
}
module.exports = { build, mathsSkills, mathsEvents, scienceSkills, evalSkills, monthlyChapters, glance, same, LEFT };
