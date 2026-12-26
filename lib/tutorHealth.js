const { fetchIn } = require('./net');
const DiskCache = require('./diskCache');
// Tutor Health, read live from Lighthouse (Tutoring CRM > Tutor Delivery Related > Tutor Health).
// The list answers from the last copy at once and refreshes behind it; one tutor's detail is read when it is opened.
const BASE = 'https://backend.uprio.com/api/v2/tutor-health-dashboard/';
const WINDOWS = ['2d', '5d', '10d', '30d'];

function headers() {
  const h = { Accept: 'application/json' };
  if (process.env.LIGHTHOUSE_AUTH) h.Authorization = process.env.LIGHTHOUSE_AUTH;
  if (process.env.LIGHTHOUSE_COOKIE) h.Cookie = process.env.LIGHTHOUSE_COOKIE;
  return h;
}
async function get(p) {
  const r = await fetchIn(45000, 'Lighthouse', BASE + p, { headers: headers() });
  if (!r.ok) throw new Error(`Lighthouse answered ${r.status} for tutor health`);
  return r.json();
}
const num = (v) => (v == null || v === '' || isNaN(Number(v)) ? null : Math.round(Number(v) * 100) / 100);
const pillar = (p) => (p ? { score: num(p.score), raw: num(p.rawScore), flag: p.flag || '', n: p.dataPoints == null ? null : Number(p.dataPoints) } : null);
const byWin = (o) => Object.fromEntries(WINDOWS.map((w) => [w, pillar(o && o.windows && o.windows[w])]));

// one row of the list: the four pillars for every window, the photo and the latest review score
function slim(d) {
  const dq = d.deliveryQuality || {};
  return {
    id: d.tutorId,
    name: d.tutorName || '',
    email: d.email || '',
    subject: d.subject || '',
    tm: d.managerName || '',
    photo: d.profileImage || '',
    snapshot: d.snapshotDate || null,
    score: Object.fromEntries(WINDOWS.map((w) => [w, num((d.healthScoreByWindow || {})[w])])),
    flag: Object.fromEntries(WINDOWS.map((w) => [w, (d.effectiveHealthFlagByWindow || {})[w] || (d.healthFlagByWindow || {})[w] || d.healthFlag || ''])),
    rating: byWin(d.studentRatingByWindow),
    attendance: byWin(d.attendanceReliabilityByWindow),
    hygiene: byWin(d.hygieneByWindow),
    hygieneMix: d.hygieneBreakdownByWindow || {},
    leaves: d.attendanceLeaveDaysByWindow || {},
    delivery: { score: num(dq.reviewScore), flag: dq.flag || '', reviews: Number(dq.totalCompletedReviews || 0), last3m: Number(dq.reviewsLast3Months || 0), lastAt: dq.lastCompletedAt || null, exit: !!dq.exitDiscussionFlag },
  };
}

let mem = { at: 0, data: null };
let running = null;
async function read() {
  const first = await get('summary?page=1&limit=100');
  let docs = first.docs || [];
  for (let p = 2; p <= Math.min(Number(first.totalPages) || 1, 20); p++) docs = docs.concat((await get(`summary?page=${p}&limit=100`)).docs || []);
  const ov = await get('overview?').catch(() => null);
  const data = { at: new Date().toISOString(), overview: ov && ov.data ? ov.data : null, rows: docs.map(slim) };
  mem = { at: Date.now(), data };
  DiskCache.put('tutor-health', data);
  return data;
}
async function list(fresh) {
  if (fresh) return read();
  if (!mem.data) {
    const saved = DiskCache.get('tutor-health');
    if (saved && saved.data) mem = { at: saved.at, data: saved.data };
  }
  if (!mem.data) return read();
  if (Date.now() - mem.at > 10 * 60 * 1000 && !running) running = read().catch(() => {}).finally(() => (running = null));
  return mem.data;
}

// one tutor: the row above plus every delivery review with the reviewer's notes and rubric, and the dashboard remarks
const detailMem = new Map();
async function detail(id) {
  const hit = detailMem.get(id);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.data;
  const d = ((await get(`tutor/${encodeURIComponent(id)}`)) || {}).data;
  if (!d) throw new Error('Lighthouse has no health record for this tutor.');
  let remarkDocs = [];
  try {
    const r = await fetchIn(20000, 'Lighthouse', `https://backend.uprio.com/api/v2/ops-dashboard-remarks?entityType=tutor&entityId=${encodeURIComponent(id)}`, { headers: headers() });
    if (r.ok) remarkDocs = (await r.json()).docs || [];
  } catch {}
  const data = detailFrom(d, remarkDocs);
  detailMem.set(id, { at: Date.now(), data });
  if (detailMem.size > 80) detailMem.delete(detailMem.keys().next().value);
  return data;
}
// one tutor's full record (Lighthouse's tutor answer plus its remarks) cut down to what the hub shows
function detailFrom(d, remarkDocs) {
  const remarks = (remarkDocs || []).filter((x) => x.isActive !== false).map((x) => ({ text: x.content || '', by: x.createdByName || '', at: x.createdAt || null }));
  const reviews = (d.deliveryReviews || [])
    .map((r) => ({
      id: r.id,
      by: r.reviewerName || '',
      type: r.reviewType || '',
      reason: r.triggerReason || '',
      status: r.status || '',
      due: r.scheduledFor || null,
      at: r.completedAt || null,
      rating: r.rating == null ? null : Number(r.rating),
      notes: r.ratingNotes || '',
      action: r.action || '',
      outcome: r.outcome || '',
      content: num(r.contentDeliveryScore),
      manage: num(r.classManagementScore),
      flagged: r.flaggedParams || [],
      rubric: (r.rubricScores || []).map((x) => ({ area: x.evaluationArea || '', key: x.key || '', group: x.group || '', score: x.score == null ? null : Number(x.score), comment: x.comment || '' })),
    }))
    .sort((a, b) => String(b.at || b.due || '').localeCompare(String(a.at || a.due || '')));
  return { ...slim(d), ratingClasses: Number(d.studentRatingClasses || 0), reviews, remarks };
}

module.exports = { list, detail, slim, detailFrom };
