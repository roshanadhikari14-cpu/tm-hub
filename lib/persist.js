// Keeps the data folder in a Redis database (Upstash, added from Vercel's
// Storage tab) so settings, the 11 AM baseline, history and the Google
// sign-in survive between serverless runs. Locally this does nothing.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { DATA } = require('./paths');

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
// A Neon database is used when one is connected; otherwise the Redis (Upstash) one.
const Neon = require('./neon');
const NEON = Neon.findUrl();
const neonCommands = NEON ? Neon.client(NEON) : null;
// An Oracle Autonomous Database (Always Free, Mumbai) comes first when it is set up; the older one stays as a backup.
const Oracle = require('./oracle');
const ORACLE = Oracle.config();
const oracleCommands = ORACLE ? Oracle.client(ORACLE) : null;
const enabled = Boolean(ORACLE || NEON || (URL_ && TOKEN));
const FILES = 'tmhub:files';
const META = 'tmhub:meta';

async function redis(commands) {
  if (oracleCommands) {
    await moved();
    return oracleCommands(commands);
  }
  return oldStore(commands);
}
// The database used before Oracle (Neon, else Upstash Redis). Never written to once Oracle is on, so it stays a backup.
async function oldStore(commands) {
  if (neonCommands) return neonCommands(commands);
  const res = await fetch(`${URL_.replace(/\/$/, '')}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
  });
  if (!res.ok) throw new Error(`Database error (HTTP ${res.status})`);
  const out = await res.json();
  const bad = out.find((r) => r.error);
  if (bad) throw new Error(`Database error: ${bad.error}`);
  return out.map((r) => r.result);
}

// First use of Oracle: when its table is empty, copy every saved file over from the old database (read only there).
const DONE = '.oracle-moved';
let moving = null;
function moved() {
  if (!moving)
    moving = (async () => {
      // a marker row (contents only, so it is never listed as a file) says the copy finished once
      const [done] = await oracleCommands([['HGET', FILES, DONE]]);
      if (done) return;
      if (!(neonCommands || (URL_ && TOKEN))) return oracleCommands([['HSET', FILES, DONE, new Date().toISOString()]]);
      const [meta] = await oldStore([['HGETALL', META]]);
      const rels = [];
      // never overwrite a file Oracle already holds (another server may have saved a newer copy meanwhile)
      const [have] = await oracleCommands([['HGETALL', META]]);
      const inOracle = new Set((have || []).filter((_, i) => i % 2 === 0));
      for (let i = 0; i < (meta || []).length; i += 2) if (!inOracle.has(meta[i])) rels.push([meta[i], meta[i + 1]]);
      for (let i = 0; i < rels.length; i += 20) {
        const part = rels.slice(i, i + 20);
        const bodies = await oldStore(part.map(([rel]) => ['HGET', FILES, rel]));
        const cmds = [];
        part.forEach(([rel, h], k) => {
          if (bodies[k]) cmds.push(['HSET', FILES, rel, bodies[k]], ['HSET', META, rel, h]);
        });
        if (cmds.length) await oracleCommands(cmds);
      }
      await oracleCommands([['HSET', FILES, DONE, new Date().toISOString()]]);
      console.log(`Oracle: copied ${rels.length} files from the old database`);
    })().catch((e) => {
      moving = null;
      throw e;
    });
  return moving;
}

const known = new Map(); // relative path -> content hash this instance last saw
const stamp = new Map(); // relative path -> 'size:mtime' when it was last hashed, so unchanged files are not read again
// Big files that are rarely opened (saved report PDFs) are fetched only when someone asks for one. Downloading all of
// them on every fresh server instance used up the database's monthly bandwidth.
// (another team's files sit under teams/<id>/ and follow the same rules; the Chrome feed's working file is lazy too)
const LAZY = (full) => {
  const rel = full.replace(/^teams\/[a-z0-9-]+\//, '');
  return (rel.startsWith('reports/') && rel.endsWith('.pdf')) || rel.startsWith('papers/') || rel === 'feed-cache.json';
};
const hash = (buf) => crypto.createHash('md5').update(buf).digest('hex');

function walk(dir, base = '') {
  let out = [];
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {}
  for (const n of names) {
    const full = path.join(dir, n);
    const rel = base ? `${base}/${n}` : n;
    if (fs.statSync(full).isDirectory()) out = out.concat(walk(full, rel));
    else out.push(rel);
  }
  return out;
}

// Brings /tmp up to date with the database.
async function pull() {
  if (!enabled) return;
  const [meta] = await redis([['HGETALL', META]]);
  const want = {};
  for (let i = 0; i < (meta || []).length; i += 2) want[meta[i]] = meta[i + 1];
  const stale = Object.keys(want).filter((rel) => !LAZY(rel) && (known.get(rel) !== want[rel] || !fs.existsSync(path.join(DATA, rel))));
  if (stale.length) {
    const bodies = await redis(stale.map((rel) => ['HGET', FILES, rel]));
    stale.forEach((rel, i) => {
      if (!bodies[i]) return;
      const full = path.join(DATA, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      const tmp = full + '.part' + process.pid;
      fs.writeFileSync(tmp, zlib.gunzipSync(Buffer.from(bodies[i], 'base64')));
      fs.renameSync(tmp, full);
      known.set(rel, want[rel]);
      stamp.delete(rel);
    });
  }
  // Files removed elsewhere (for example a Google sign-out).
  for (const rel of walk(DATA)) {
    if (!(rel in want) && known.has(rel)) {
      fs.rmSync(path.join(DATA, rel), { force: true });
      known.delete(rel);
    }
  }
}

// Saves whatever changed in /tmp back to the database.
async function push() {
  if (!enabled) return;
  const cmds = [];
  const seen = new Set();
  for (const rel of walk(DATA)) {
    seen.add(rel);
    const full = path.join(DATA, rel);
    let st;
    try { st = fs.statSync(full); } catch { continue; }
    const mark = st.size + ':' + st.mtimeMs;
    if (known.has(rel) && stamp.get(rel) === mark) continue;
    const buf = fs.readFileSync(full);
    const h = hash(buf);
    stamp.set(rel, mark);
    if (known.get(rel) === h) continue;
    cmds.push(['HSET', FILES, rel, zlib.gzipSync(buf).toString('base64')], ['HSET', META, rel, h]);
    known.set(rel, h);
  }
  for (const rel of [...known.keys()]) {
    if (!seen.has(rel)) {
      cmds.push(['HDEL', FILES, rel], ['HDEL', META, rel]);
      known.delete(rel);
    }
  }
  if (cmds.length) await redis(cmds);
}

// Fetch one lazy file when it is actually needed
async function ensure(rel) {
  if (!enabled || fs.existsSync(path.join(DATA, rel))) return;
  const [body, h] = await redis([['HGET', FILES, rel], ['HGET', META, rel]]);
  if (!body) return;
  const full = path.join(DATA, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, zlib.gunzipSync(Buffer.from(body, 'base64')));
  if (h) known.set(rel, h);
}
// Delete a file everywhere, even one this instance never downloaded
async function forget(rel) {
  fs.rmSync(path.join(DATA, rel), { force: true });
  known.delete(rel);
  if (enabled) await redis([['HDEL', FILES, rel], ['HDEL', META, rel]]);
}
module.exports = { enabled, pull, push, ensure, forget };
