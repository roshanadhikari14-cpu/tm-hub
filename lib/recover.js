// Copies the PTM remarks back from the old Redis (Upstash) database, which was suspended for its monthly bandwidth
// limit, once it answers again. Runs with the daily backup; stops trying after the first success.
// A remark written since the move is never overwritten.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { dataDir, teamId, MAIN } = require('./paths');
const Remarks = require('./ptmRemarks');

const DONE = () => path.join(dataDir(), 'old-remarks-restored.json');

// the old database's remarks as { id: remark }, or an object with .state when it cannot be read
async function oldRemarks(url, token) {
  const res = await fetch(url.replace(/\/$/, '') + '/pipeline', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify([['HGET', 'tmhub:files', 'ptm-remarks.json']]),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) return { state: `old database still locked (HTTP ${res.status})` };
  const out = await res.json();
  if (out[0] && out[0].error) return { state: 'old database still locked: ' + out[0].error };
  return { old: out[0] && out[0].result ? JSON.parse(zlib.gunzipSync(Buffer.from(out[0].result, 'base64')).toString('utf8')) : {} };
}

// The old database only ever held the main team's remarks. Another team never takes them; a copy made there by
// mistake (15 Dec 2026) is taken out again: only entries still exactly as copied, so a remark written since stays.
async function undoForTeam(url, token) {
  if (!fs.existsSync(DONE())) return { state: 'not for this team' };
  const info = JSON.parse(fs.readFileSync(DONE(), 'utf8'));
  if (info.undone || !info.added) return { state: 'not for this team' };
  const got = await oldRemarks(url, token);
  if (!got.old) return got;
  const now = Remarks.load();
  let removed = 0;
  for (const [id, r] of Object.entries(got.old))
    if (now[id] && JSON.stringify(now[id]) === JSON.stringify(r)) {
      delete now[id];
      removed++;
    }
  fs.writeFileSync(path.join(dataDir(), 'ptm-remarks.json'), JSON.stringify(now));
  fs.writeFileSync(DONE(), JSON.stringify({ ...info, undone: new Date().toISOString(), removed }));
  return { state: 'copies from the main team taken out', removed };
}

async function restoreRemarks(env = process.env) {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return { state: 'no old database connected' };
  if (teamId() !== MAIN) return undoForTeam(url, token);
  if (fs.existsSync(DONE())) return { state: 'already restored', ...JSON.parse(fs.readFileSync(DONE(), 'utf8')) };
  const got = await oldRemarks(url, token);
  if (!got.old) return got;
  const old = got.old;
  const now = Remarks.load();
  let added = 0;
  for (const [id, r] of Object.entries(old))
    if (!now[id]) {
      now[id] = r;
      added++;
    }
  fs.mkdirSync(dataDir(), { recursive: true });
  if (added) fs.writeFileSync(path.join(dataDir(), 'ptm-remarks.json'), JSON.stringify(now));
  const info = { at: new Date().toISOString(), found: Object.keys(old).length, added };
  fs.writeFileSync(DONE(), JSON.stringify(info));
  return { state: 'restored now', ...info };
}

module.exports = { restoreRemarks };
