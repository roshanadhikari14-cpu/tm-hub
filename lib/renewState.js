// Renewed or yet to renew, for the students on the month's Vantage "Renewal Discussion" list.
// Vantage's Monthly Renewals status is used when the push brings it; else a payment dated in the due month.
const fs = require('fs');
const path = require('path');
const { dataDir, teamId, MAIN } = require('./paths');

const FILE = () => path.join(dataDir(), 'renewal-list.json');
const SEED = path.join(__dirname, '..', 'seed', 'renewal-list.json');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const LABEL = { renewed: 'Renewed', pending: 'Yet to renew' };

function load() {
  for (const p of teamId() === MAIN ? [FILE(), SEED] : [FILE()]) {
    try {
      return JSON.parse(fs.readFileSync(p, 'utf8'));
    } catch {}
  }
  return null;
}

// "2026-12-01": the first day of the month the list is due in
function cycleStart(d) {
  const due = String((((d && d.rows) || [])[0] || {}).due || '');
  if (/^\d{4}-\d{2}-\d{2}/.test(due)) return due.slice(0, 7) + '-01';
  const m = String((d && d.source) || '').match(new RegExp(`(${MONTHS.join('|')}) (\\d{4})`));
  return m ? `${m[2]}-${String(MONTHS.indexOf(m[1]) + 1).padStart(2, '0')}-01` : '';
}
const cycleName = (d) => {
  const s = cycleStart(d);
  return s ? `${MONTHS[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}` : '';
};
// Vantage's own renewal status wins when the push carried it (a renewal date extension counts as renewed there);
// otherwise: paid on or after the 1st of the due month
const stateOf = (row, start) => {
  if (!start) return '';
  if (row.vstatus) return /^renewed$/i.test(String(row.vstatus).trim()) ? 'renewed' : 'pending';
  return /^\d{4}-\d{2}-\d{2}/.test(String(row.lastPay || '')) && String(row.lastPay) >= start ? 'renewed' : 'pending';
};

// { studentId: 'renewed' | 'pending' }; students not on the list are not in it
function marks(d = load()) {
  const start = cycleStart(d);
  const out = {};
  if (start) for (const r of d.rows) out[String(r.id)] = stateOf(r, start);
  return out;
}
const label = (state) => LABEL[state] || '';
// the same words as a small coloured tag, for mails
function mailTag(m, id) {
  const state = m[String(id)];
  if (!state) return '';
  const [bg, ink] = state === 'renewed' ? ['#dcfce7', '#166534'] : ['#fef3c7', '#92400e'];
  return ` <span style="background:${bg};color:${ink};border-radius:4px;padding:1px 6px;font-size:11px;font-weight:600;white-space:nowrap">${LABEL[state]}</span>`;
}
// the id inside a Lighthouse student link, '' for any other link
const linkId = (href) => (String(href || '').match(/\/students\/view\/(\d+)$/) || [])[1] || '';

module.exports = { load, cycleStart, cycleName, stateOf, marks, label, mailTag, linkId };
