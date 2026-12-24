// Month by month: the figures of each Monthly Learning Report side by side, for reports that cover more than 30 days.
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAY = 86400000;

// "23 Nov – 23 Dec" with the report's own month (2026-12) → real dates; reports carry no year in the range
function range(cycle, reportMonth) {
  const m = String(cycle || '').match(/(\d{1,2}) ([A-Za-z]{3})[a-z]* – (\d{1,2}) ([A-Za-z]{3})/);
  if (!m) return null;
  const a = MON.indexOf(m[2]), b = MON.indexOf(m[4]);
  if (a < 0 || b < 0) return null;
  const [y, rm] = String(reportMonth || '').split('-').map(Number);
  let end = y || new Date().getFullYear();
  if (rm && b > rm - 1 + 6) end--; // a January report that ends in December
  else if (rm && b < rm - 1 - 6) end++;
  const to = Date.UTC(end, b, Number(m[3]));
  const from = Date.UTC(a > b ? end - 1 : end, a, Number(m[1]));
  return { from, to };
}

// cycles: parsed monthly reports, oldest first, each with .reportMonth when known; chapters: [{subject, name, pct, last}]
function months(cycles, chapters) {
  const rows = [];
  for (const o of cycles || []) {
    const r = range(o.cycle, o.reportMonth);
    if (!r || !o.classes) continue;
    const mid = new Date((r.from + r.to) / 2);
    rows.push({
      name: FULL[mid.getUTCMonth()], short: MON[mid.getUTCMonth()], range: o.cycle, from: r.from, to: r.to,
      attended: o.attended, classes: o.classes, pct: Math.round((100 * o.attended) / o.classes),
      onTime: o.punct, focus: o.focus == null ? null : Math.round(o.focus), part: o.part, words: o.words,
      sheetsIn: o.sheetsIn, sheetsOf: o.sheetsOf, improve: o.improve, chapters: [],
    });
  }
  if (rows.length < 2) return null;
  for (const c of chapters || []) {
    const t = Date.parse(c.last);
    const row = rows.find((r) => t >= r.from && t < r.to + DAY);
    if (row) row.chapters.push({ subject: /^sci/i.test(c.subject) ? 'Science' : 'Maths', name: c.name, pct: c.pct == null ? null : Math.round(Number(c.pct)) });
  }
  const sum = (k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
  const total = { attended: sum('attended'), classes: sum('classes'), sheetsIn: sum('sheetsIn'), sheetsOf: sum('sheetsOf') };
  total.pct = Math.round((100 * total.attended) / total.classes);
  const by = [...rows].sort((a, b) => b.pct - a.pct);
  const overlap = rows.slice(1).map((r, i) => ({ a: rows[i], b: r, days: Math.round((rows[i].to - r.from) / DAY) + 1 })).find((x) => x.days > 2);
  return { rows, total, best: by[0], low: by[by.length - 1], overlap: overlap ? { a: overlap.a.name, b: overlap.b.name } : null };
}

// two or three plain sentences a TM can read out
function story(m) {
  const first = m.rows[0], last = m.rows[m.rows.length - 1];
  const out = [];
  if (m.best.pct - m.low.pct >= 5) out.push(`Attendance was highest in <b>${m.best.name} (${m.best.pct}%)</b> and lowest in <b>${m.low.name} (${m.low.pct}%)</b>. ${last === m.low ? 'The latest month is the lowest so far.' : last.pct > m.low.pct ? `The latest month, ${last.name}, is at ${last.pct}%.` : ''}`.trim());
  else out.push(`Attendance has stayed steady, at <b>${m.total.pct}%</b> overall.`);
  if (first.part != null && last.part != null) {
    const d = last.part - first.part;
    out.push(Math.abs(d) < 0.3 ? `Participation has held at about <b>${last.part}/10</b>.` : `Participation went from <b>${first.part}/10</b> in ${first.name} to <b>${last.part}/10</b> in ${last.name}.`);
  }
  if (m.total.sheetsOf) out.push(m.total.sheetsIn ? `<b>${m.total.sheetsIn} of ${m.total.sheetsOf}</b> practice sheets came in.` : `None of the <b>${m.total.sheetsOf}</b> practice sheets has come in yet, so this is the easiest place to gain.`);
  return out;
}
// the same table as text, for the AI
const lines = (m) => m.rows.map((r) => `${r.name} (${r.range}): attended ${r.attended} of ${r.classes} classes (${r.pct}%)${r.onTime != null ? `, on time ${r.onTime}%` : ''}${r.focus != null ? `, focus ${r.focus}%` : ''}${r.part != null ? `, participation ${r.part}/10` : ''}${r.sheetsOf ? `, practice sheets ${r.sheetsIn} of ${r.sheetsOf}` : ''}${r.chapters.length ? `, chapters: ${r.chapters.map((c) => c.name + (c.pct == null ? '' : ` ${c.pct}%`)).join('; ')}` : ''}`).join('\n');
module.exports = { months, story, lines, range };
