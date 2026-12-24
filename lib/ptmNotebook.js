// The notebook pages of the parent PTM report: everything about the student's mistakes that code can work out or check,
// so the AI only reads the photos. Sums the AI writes are worked out again here; a wrong one never reaches a parent.
const jpeg = require('jpeg-js');

const KINDS = {
  slip: { name: 'Silly slip', note: 'knew the method, one small error', color: '#f0a23b', easy: true },
  step: { name: 'Step left out', note: 'stopped early or skipped a line', color: '#f7c873', easy: true },
  part: { name: 'Part missed', note: 'one part of the question not answered', color: '#008cff', easy: true },
  points: { name: 'Key points missing', note: 'right idea, answer incomplete', color: '#00bfba', easy: true },
  method: { name: 'Method to re-learn', note: 'needs to be taught again', color: '#c4321f', easy: false },
};
// when the AI does not say, the evaluator's own status decides
const kindOf = (c, said) => (KINDS[said] ? said : /MISTAKE IN STEPS/.test(c.status) ? 'step' : /PARTIALLY/.test(c.status) ? 'points' : 'method');

// ---------- sums ----------
const SUP = { '⁰': 0, '¹': 1, '²': 2, '³': 3, '⁴': 4, '⁵': 5, '⁶': 6, '⁷': 7, '⁸': 8, '⁹': 9 };
// the value of a plain number expression; null when it has letters, units or anything else in it
function value(text) {
  const t = String(text)
    .replace(/<[^>]*>/g, '')
    .replace(/₹|Rs\.?/gi, '')
    .replace(/(\d),(?=\d{2,3}(?:\D|$))/g, '$1')
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (m) => '**' + [...m].map((c) => SUP[c]).join(''))
    .replace(/\^/g, '**')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/[−–]/g, '-')
    .trim()
    .replace(/[.,;]$/, '');
  if (!/\d/.test(t) || t.length > 90 || !/^[\d\s.+\-*/()]+$/.test(t) || /\d\s+\d/.test(t)) return null;
  try {
    const v = Function('"use strict";return (' + t.replace(/\b0+(?=\d)/g, '') + ')')();
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}
const near = (a, b) => Math.abs(a - b) <= Math.max(0.006, Math.abs(b) * 0.001);
// false when a line says two numbers are equal and they are not
function sumsRight(lines) {
  for (const line of [].concat(lines))
    for (const bit of String(line).split(/⇒|→|;|:|\bso\b|\band\b/)) {
      const side = bit.split(/[=≈]/).map(value);
      for (let i = 1; i < side.length; i++) if (side[i - 1] != null && side[i] != null && !near(side[i - 1], side[i])) return false;
    }
  return true;
}
// practice questions: a Maths one needs a sum that gives exactly the answer shown
const goodPractice = (list) =>
  (list || [])
    .filter((p) => p && p.q && p.a)
    .sort((a, b) => /sci/i.test(a.subject) - /sci/i.test(b.subject))
    .filter((p) => {
      if (/sci/i.test(p.subject)) return true;
      const v = value(p.calc);
      return v != null && (String(p.a).replace(/(\d),(?=\d)/g, '$1').match(/-?\d+(?:\.\d+)?/g) || []).some((n) => near(Number(n), v));
    })
    .filter((p, i, l) => l.slice(0, i).filter((x) => x.subject === p.subject).length < (/sci/i.test(p.subject) ? 1 : 3));

// ---------- which mistakes ----------
const MAX = { Maths: 3, Science: 2 };
function pickMistakes(list, candidates, kinds) {
  const by = new Map(candidates.map((c) => [c.id, c]));
  const said = new Map((kinds || []).map((k) => [k.id, k.kind]));
  const left = { ...MAX };
  const seen = new Set();
  const order = Object.keys(KINDS);
  return (list || [])
    .filter((m) => by.has(m.photo) && by.get(m.photo).photo && sumsRight(m.steps || []))
    .map((m) => {
      const c = by.get(m.photo);
      return { ...m, kind: kindOf(c, m.kind || said.get(c.id)), subject: c.subject, chapter: c.chapters || '', date: c.date };
    })
    .sort((a, b) => (a.subject === b.subject ? order.indexOf(a.kind) - order.indexOf(b.kind) : a.subject === 'Maths' ? -1 : 1))
    .filter((m) => {
      const same = by.get(m.photo).photo || m.photo; // one photo can come from two reports
      if (seen.has(same) || !(left[m.subject] > 0)) return false;
      seen.add(same);
      left[m.subject]--;
      return true;
    });
}
// how the mistakes split by kind, each photo counted once
function pattern(candidates, kinds) {
  const said = new Map((kinds || []).map((k) => [k.id, k.kind]));
  const seen = new Set();
  const n = Object.fromEntries(Object.keys(KINDS).map((k) => [k, 0]));
  let total = 0;
  for (const c of candidates) {
    const same = c.photo || c.id;
    if (seen.has(same)) continue;
    seen.add(same);
    n[kindOf(c, said.get(c.id))]++;
    total++;
  }
  if (total < 3) return null;
  const easy = Object.keys(KINDS).reduce((s, k) => s + (KINDS[k].easy ? n[k] : 0), 0);
  return { total, easy, parts: Object.keys(KINDS).filter((k) => n[k]).map((k) => ({ kind: k, n: n[k] })) };
}
// question types that went wrong before: which are clear now, which are still open (Maths chapter reports)
function journey(chapters) {
  const out = { fixed: [], open: [], steps: [] };
  for (const c of chapters || []) {
    const p = c.parsed || {};
    const steps = (p.steps || []).filter((x) => x.pct != null);
    if (steps.length < 2) continue;
    out.steps.push({ name: c.name, pcts: steps.map((x) => x.pct) });
    for (const k of p.cats || []) {
      if (k.first === 'CU') continue;
      (k.now === 'CU' ? out.fixed : out.open).push({ name: k.name, chapter: c.name });
    }
  }
  return out.steps.length ? out : null;
}

// ---------- photos ----------
// Notebook photos are often dark. Stretch the brightness (all three colours by the same amount, so red marks stay red).
function brighten(b64) {
  try {
    const im = jpeg.decode(Buffer.from(b64, 'base64'), { useTArray: true });
    const n = im.width * im.height, d = im.data, h = new Uint32Array(256);
    for (let i = 0; i < n; i++) h[(d[i * 4] * 3 + d[i * 4 + 1] * 6 + d[i * 4 + 2]) / 10 | 0]++;
    const at = (q) => {
      let s = 0;
      for (let i = 0; i < 256; i++) if ((s += h[i]) >= n * q) return i;
      return 255;
    };
    const lo = Math.min(at(0.01), 60), hi = at(0.9);
    if (hi >= 215 || hi - lo < 25) return b64;
    const k = Math.min(1.9, 225 / (hi - lo));
    for (let i = 0; i < n * 4; i++) if (i % 4 !== 3) d[i] = Math.max(0, Math.min(255, (d[i] - lo) * k));
    return jpeg.encode({ data: d, width: im.width, height: im.height }, 82).data.toString('base64');
  } catch {
    return b64;
  }
}
// width and height from the JPEG header
function size(b64) {
  const b = Buffer.from(b64 || '', 'base64');
  for (let i = 2; i + 9 < b.length && b[i] === 0xff; i += 2 + b.readUInt16BE(i + 2))
    if (b[i + 1] >= 0xc0 && b[i + 1] <= 0xc3) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
  return { w: 4, h: 3 };
}

module.exports = { KINDS, value, sumsRight, goodPractice, pickMistakes, pattern, journey, brighten, size };
