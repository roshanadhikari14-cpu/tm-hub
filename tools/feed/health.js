// Runs in a senior TM's own Lighthouse tab (lighthouse.uprio.com, signed in as them) and sends their team's
// Tutor Health dashboard to the TM Hub: every tutor's row, their full record (reviews and reviewer notes) and remarks.
// Run with javascript_tool as   const R = await (async () => { ...this file... })(); R
// __CODE__ is a 20-minute upload code for this one team (POST /api/cron/upload-code made on this PC); never the hub key.
const CODE = '__CODE__';
const TEAM = '__TEAM__';
const HUB = 'https://tm-task-mailer.vercel.app';
const BASE = 'https://backend.uprio.com/api/v2/';
const who = ((localStorage.getItem('siq_embed') || '').match(/"email":"([^"]+)"/) || [])[1] || '';
const tok = localStorage.getItem('authToken');
if (!tok) return 'ERROR: Lighthouse is signed out in this window';
const H = { Authorization: /^Bearer /.test(tok) ? tok : 'Bearer ' + tok };
const get = async (p) => {
  for (let i = 0; i < 2; i++) {
    const r = await fetch(BASE + p, { headers: H }).catch(() => null);
    if (r && r.ok) return r.json();
    if (r && (r.status === 401 || r.status === 403)) throw new Error('Lighthouse refused ' + p.split('?')[0] + ' (' + r.status + ')');
  }
  throw new Error('Lighthouse did not answer ' + p.split('?')[0]);
};
try {
  const first = await get('tutor-health-dashboard/summary?page=1&limit=100');
  let summary = first.docs || [];
  for (let p = 2; p <= Math.min(Number(first.totalPages) || 1, 20); p++) summary = summary.concat((await get('tutor-health-dashboard/summary?page=' + p + '&limit=100')).docs || []);
  if (!summary.length) return 'ERROR: the Tutor Health dashboard is empty for ' + (who || 'this login');
  const overview = ((await get('tutor-health-dashboard/overview?').catch(() => null)) || {}).data || null;
  const details = {}, remarks = {};
  const ids = summary.map((d) => String(d.tutorId));
  const todo = [...ids];
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (todo.length) {
      const id = todo.shift();
      try {
        details[id] = (await get('tutor-health-dashboard/tutor/' + id)).data;
        remarks[id] = (await get('ops-dashboard-remarks?entityType=tutor&entityId=' + id)).docs || [];
      } catch {}
    }
  }));
  const stream = new Blob([JSON.stringify({ summary, overview, details, remarks })]).stream().pipeThrough(new CompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
  const r = await fetch(HUB + '/api/cron/tutor-health-push', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ code: CODE, team: TEAM, who, gz: btoa(bin) }) });
  const j = await r.json().catch(() => ({ error: 'HTTP ' + r.status }));
  if (!r.ok) return 'ERROR: ' + (j.error || r.status);
  return 'SENT ' + j.tutors + ' tutors, ' + j.details + ' with full records, as ' + who;
} catch (e) {
  return 'ERROR: ' + e.message;
}
