// Keeps the data folder in a Redis database (Upstash, added from Vercel's
// Storage tab) so settings, the 11 AM baseline, history and the Google
// sign-in survive between serverless runs. Locally this does nothing.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { DATA } = require('./paths');
const { merge } = require('./merge');
const { fetchIn } = require('./net');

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
  const res = await fetchIn(25000, 'The database', `${URL_.replace(/\/$/, '')}/pipeline`, {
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
const base = new Map(); // relative path -> that same content (packed), so two servers' changes can be put together
const remember = (rel, h, packed) => {
  known.set(rel, h);
  if (rel.endsWith('.json') && packed.length < 600000) base.set(rel, packed);
  else base.delete(rel);
};
const stamp = new Map(); // relative path -> 'size:mtime' when it was last hashed, so unchanged files are not read again
// Big files that are rarely opened (saved report PDFs) are fetched only when someone asks for one. Downloading all of
// them on every fresh server instance used up the database's monthly bandwidth.
// (another team's files sit under teams/<id>/ and follow the same rules; the Chrome feed's working file is lazy too)
const LAZY = (full) => {
  const rel = full.replace(/^teams\/[a-z0-9-]+\//, '');
  return (rel.startsWith('reports/') && rel.endsWith('.pdf')) || rel.startsWith('papers/') || rel === 'feed-cache.json';
};
const hash = (buf) => crypto.createHash('md5').update(buf).digest('hex');
const unpack = (body) => zlib.gunzipSync(Buffer.from(body, 'base64'));
function put(rel, buf) {
  const full = path.join(DATA, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const tmp = full + '.part' + process.pid;
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, full);
}
// changed here and not saved yet
function unsaved(rel) {
  if (!known.has(rel)) return false;
  try {
    return hash(fs.readFileSync(path.join(DATA, rel))) !== known.get(rel);
  } catch {
    return false;
  }
}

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
      // an edit still waiting to be saved is not thrown away: push() puts the two copies together
      if (!bodies[i] || unsaved(rel)) return;
      put(rel, unpack(bodies[i]));
      remember(rel, want[rel], bodies[i]);
      stamp.delete(rel);
    });
  }
  // Files removed elsewhere (for example a Google sign-out).
  for (const rel of walk(DATA)) {
    if (!(rel in want) && known.has(rel)) {
      fs.rmSync(path.join(DATA, rel), { force: true });
      known.delete(rel);
      base.delete(rel);
    }
  }
}

// Saves whatever changed in /tmp back to the database, one save at a time. A file counts as saved only once the
// database has it, so after a failed save the next request tries again.
let queue = Promise.resolve();
function push() {
  if (!enabled) return Promise.resolve();
  const p = queue.then(save);
  queue = p.catch(() => {});
  return p;
}
async function save() {
  const changed = [];
  const seen = new Set();
  for (const rel of walk(DATA)) {
    if (/\.part\d+$/.test(rel)) continue;
    seen.add(rel);
    const c = readChange(rel);
    if (c) changed.push(c);
  }
  const gone = [...known.keys()].filter((rel) => !seen.has(rel));
  if (!changed.length && !gone.length) return;
  // another server may have saved the same file since this one read it
  const check = changed.filter((c) => !LAZY(c.rel));
  const now = check.length ? await redis(check.map((c) => ['HGET', META, c.rel])) : [];
  const clash = check.filter((c, i) => now[i] && now[i] !== known.get(c.rel) && now[i] !== c.h);
  const bodies = clash.length ? await redis(clash.map((c) => ['HGET', FILES, c.rel])) : [];
  clash.forEach((c, i) => bodies[i] && combine(c, bodies[i]));
  const cmds = [];
  for (const c of changed) {
    c.packed = zlib.gzipSync(c.buf).toString('base64');
    cmds.push(['HSET', FILES, c.rel, c.packed], ['HSET', META, c.rel, c.h]);
  }
  for (const rel of gone) cmds.push(['HDEL', FILES, rel], ['HDEL', META, rel]);
  await redis(cmds);
  for (const c of changed) {
    remember(c.rel, c.h, c.packed);
    stamp.set(c.rel, c.mark);
  }
  for (const rel of gone) {
    known.delete(rel);
    base.delete(rel);
  }
}
// the file when it differs from what the database has, else null
function readChange(rel) {
  const full = path.join(DATA, rel);
  try {
    const st = fs.statSync(full);
    const mark = st.size + ':' + st.mtimeMs;
    if (known.has(rel) && stamp.get(rel) === mark) return null;
    const buf = fs.readFileSync(full);
    const h = hash(buf);
    if (known.get(rel) === h) {
      stamp.set(rel, mark);
      return null;
    }
    return { rel, buf, h, mark };
  } catch {
    return null; // removed meanwhile
  }
}
// both copies changed: a JSON file keeps both changes, anything else keeps this server's copy
function combine(c, body) {
  if (!c.rel.endsWith('.json')) return;
  try {
    const mine = fs.readFileSync(path.join(DATA, c.rel), 'utf8');
    const start = base.get(c.rel);
    const both = merge(start ? JSON.parse(unpack(start)) : undefined, JSON.parse(mine), JSON.parse(unpack(body)));
    put(c.rel, JSON.stringify(both, null, /^[[{]\r?\n/.test(mine) ? 2 : 0));
    Object.assign(c, readChange(c.rel) || {});
    console.log(`[persist] ${c.rel} was changed on two servers: both changes kept`);
  } catch (e) {
    console.log(`[persist] ${c.rel} could not be combined: ${e.message}`);
  }
}

// Fetch one lazy file when it is actually needed
async function ensure(rel) {
  if (!enabled || fs.existsSync(path.join(DATA, rel))) return;
  const [body, h] = await redis([['HGET', FILES, rel], ['HGET', META, rel]]);
  if (!body) return;
  put(rel, unpack(body));
  if (h) known.set(rel, h);
}
// Delete a file everywhere, even one this instance never downloaded
async function forget(rel) {
  fs.rmSync(path.join(DATA, rel), { force: true });
  known.delete(rel);
  base.delete(rel);
  if (enabled) await redis([['HDEL', FILES, rel], ['HDEL', META, rel]]);
}
// One small row per job-tool mail (its opens), outside the data folder: never pulled as a hub file.
async function jobRow(id, add) {
  const rel = '.jobmail/' + id;
  if (!enabled) return null;
  const [body] = await redis([['HGET', FILES, rel]]);
  let list = [];
  try { list = JSON.parse(body || '[]'); } catch {}
  if (!add) return list;
  list = [...list, add].slice(-30);
  await redis([['HSET', FILES, rel, JSON.stringify(list)]]);
  return list;
}
async function jobRows(ids) {
  if (!enabled || !ids.length) return ids.map(() => null);
  return redis(ids.map((id) => ['HGET', FILES, '.jobmail/' + id]));
}
module.exports = { enabled, pull, push, ensure, forget, jobRow, jobRows };
