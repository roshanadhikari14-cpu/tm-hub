// Runs inside the signed-in Vantage "Renewal Discussion" page (see README.md here).
// Reads every student from the table (100 per page), then pushes the rows to the TM Hub with a private key.
// __KEY__ is replaced by the scheduled task from tools/vantage/.key (never committed).
(async () => {
  const HUB = 'https://tm-task-mailer.vercel.app/api/cron/renewals-push';
  const KEY = window.__TMHUB_KEY || '__KEY__';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const tbl = () => [...document.querySelectorAll('table')].sort((a, b) => b.querySelectorAll('tr').length - a.querySelectorAll('tr').length)[0];
  const sel = [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => /per page/.test(o.text)));
  if (!sel || !tbl()) return 'ERROR: the Renewal Discussion table was not found (signed out?)';
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(sel, '100');
  sel.dispatchEvent(new Event('change', { bubbles: true }));
  await sleep(2500);
  const val = (c) => {
    const s = c.querySelector('select');
    if (s) return (s.options[s.selectedIndex] || {}).text || '';
    const i = c.querySelector('input,textarea');
    return i ? i.value : c.innerText.replace(/\s+/g, ' ').trim();
  };
  const grab = () => {
    const tb = tbl();
    const leaves = [...tb.querySelectorAll('thead th')].map((h) => h.innerText.replace(/\s+/g, ' ').replace(/[⇅+−]/g, '').trim()).slice(14);
    return [...tb.querySelectorAll('tbody tr')].map((r) => {
      const o = {};
      [...r.children].forEach((c, i) => (o[leaves[i] || 'c' + i] = val(c)));
      return o;
    });
  };
  const all = [];
  const seen = new Set();
  for (let guard = 0; guard < 12; guard++) {
    let added = 0;
    for (const r of grab()) {
      if (!seen.has(r['Student ID'])) {
        seen.add(r['Student ID']);
        all.push(r);
        added++;
      }
    }
    const nb = [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Next page');
    if (!nb || nb.disabled || !added) break;
    nb.click();
    await sleep(1800);
  }
  const c = (s) => {
    s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return s === '—' ? '' : s;
  };
  const rows = all.map((r) => ({
    id: c(r['Student ID']), name: c(r['Student Name']), school: c(r['School']), grade: c(r['Grade']), batch: c(r['Batch']), tm: c(r['TM']), stm: c(r['STM']),
    office: c(r['Office']), city: c(r['City']), sam: c(r['SAM']), status: c(r['Student Status']), atStatus: c(r['Status']), pulse: c(r['AT Pulse']),
    remarks: c(r['Remarks']), poc: c(r['Next Steps POC']), issues: c(r['Identified Issues']), health: c(r['Student Health']), product: c(r['Product Type']),
    lastPaid: c(r['Last Paid Month']), sub: c(r['Subscription Category']), att: c(r['Regular attendance %']), band: c(r['Attendance band']),
    calls: c(r['TM calls over 4 min']), due: c(r['Renewal Due']), lastPay: c(r['Last Payment']), amount: c(r['Last Payment Amount']), rtype: c(r['Renewal Type']),
    tmChanges: c(r['TM changes']), tmWho: c(r['Who and when']),
  }));
  if (rows.length < 50) return 'ERROR: only ' + rows.length + ' rows were read';
  // Whose list this is: Roshan's goes to his own team, Dibya's to hers; any other senior TM's login is refused
  const TEAMS = [['main', /roshan/i], ['dibya', /dibya/i]];
  const withStm = rows.filter((r) => r.stm);
  const pick = TEAMS.find(([, re]) => withStm.length && withStm.filter((r) => re.test(r.stm)).length / withStm.length >= 0.8);
  if (!pick) return 'ERROR: WRONG TEAM, this Vantage is signed in as ' + ((withStm[0] || {}).stm || 'someone else') + ', not Roshan or Dibya. Use the other Chrome window.';
  const TEAM = pick[0];
  // Renewed or not exactly as Vantage counts it (a date extension counts too), from the Monthly Renewals export
  let joined = 0, added = 0;
  try {
    const due = (rows.find((r) => /^\d{4}-\d{2}/.test(r.due)) || {}).due;
    if (due) {
      const text = (await (await fetch('/datasets/monthly-renewals/export?month=' + due.slice(0, 7) + '-15', { credentials: 'same-origin' })).text()).replace(/^\uFEFF/, '');
      const recs = [];
      let rec = [], f = '', q = false;
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (q) { if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
        else if (ch === '"') q = true;
        else if (ch === ',') { rec.push(f); f = ''; }
        else if (ch === '\n') { rec.push(f.replace(/\r$/, '')); recs.push(rec); rec = []; f = ''; }
        else f += ch;
      }
      if (f || rec.length) { rec.push(f); recs.push(rec); }
      const h = recs[0] || [];
      const [iId, iSt, iVia] = ['Student ID', 'Renewal Status', 'Renewed Via'].map((k) => h.indexOf(k));
      const by = new Map(recs.slice(1).filter((x) => x.length > iSt).map((x) => [c(x[iId]), x]));
      if (iId >= 0 && iSt >= 0) for (const r of rows) { const x = by.get(r.id); if (x) { r.vstatus = c(x[iSt]); r.via = iVia >= 0 ? c(x[iVia]) : ''; joined++; } }
      // Students Vantage still counts this month but who have left the Renewal Discussion table
      // (renewed, offboarded or moved on): add them from the export so the totals match Vantage.
      if (iId >= 0 && iSt >= 0) {
        const col = (x, k) => { const i = h.indexOf(k); return i >= 0 ? c(x[i]) : ''; };
        const have = new Set(rows.map((r) => r.id));
        for (const [id, x] of by) {
          if (!id || have.has(id) || !col(x, 'Student Name')) continue;
          rows.push({
            id, name: col(x, 'Student Name'), school: col(x, 'School'), grade: col(x, 'Grade'), batch: col(x, 'Batch'),
            tm: col(x, 'Now With') || col(x, 'Tutor Manager'), stm: col(x, 'Senior Tutor'), office: col(x, 'Office'), city: col(x, 'City'),
            sam: col(x, 'SAM'), product: col(x, 'Product Type'), due: col(x, 'Renewal Due'), lastPay: col(x, 'Last Payment'),
            amount: col(x, 'Last Payment Amount'), vstatus: col(x, 'Renewal Status'), via: col(x, 'Renewed Via'), onlyInExport: true,
          });
          added++;
        }
      }
    }
  } catch (e) {}
  const m = document.body.innerText.match(/Renewal Cycle\s*\n?\s*([A-Za-z]+ \d{4})/i);
  await fetch(HUB, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ key: KEY, team: TEAM, source: 'Vantage · Renewal Discussion' + (m ? ' · ' + m[1] : ''), rows }) });
  return 'SENT ' + rows.length + ' rows to ' + TEAM + ' (' + joined + ' with Vantage renewal status, ' + added + ' added from Monthly Renewals)';
})();
