// The hub's storage on an Oracle Autonomous Database (Always Free, Mumbai), spoken to over the database's own
// REST-enabled SQL endpoint (ORDS), so no extra package is needed. Like lib/neon.js it answers the four commands
// lib/persist.js uses (HGETALL, HGET, HSET, HDEL), keeping each saved file as one row: path, packed contents, hash.
//
// Settings (Vercel → Settings → Environment Variables):
//   ORACLE_ORDS_URL  the database's ORDS address, e.g. https://abc123-tmhub.adb.ap-mumbai-1.oraclecloudapps.com
//   ORACLE_USER      the database user (ADMIN unless a separate user was made)
//   ORACLE_PASSWORD  that user's password

const { slow } = require('./net');
function config(env = process.env) {
  const url = String(env.ORACLE_ORDS_URL || '').trim().replace(/\/+$/, '').replace(/\/ords$/, '');
  const user = String(env.ORACLE_USER || 'ADMIN').trim();
  const pass = String(env.ORACLE_PASSWORD || '');
  return url && pass ? { url, user, pass } : null;
}

// how much one request may carry: Oracle's endpoint takes large bodies, but smaller batches fail less often
const MAX_BYTES = 3 * 1024 * 1024;
const MAX_STMTS = 60;
const TIMEOUT = 25000;

function client(cfg) {
  const endpoint = `${cfg.url}/ords/${encodeURIComponent(cfg.user.toLowerCase())}/_/sql`;
  const auth = 'Basic ' + Buffer.from(`${cfg.user}:${cfg.pass}`).toString('base64');

  // a read that failed on the way is asked once more; a write is repeated only by lib/persist.js, which checks first
  async function sql(statementText, binds = []) {
    if (!/^(SELECT|CREATE TABLE IF)/.test(statementText)) return once(statementText, binds);
    try {
      return await once(statementText, binds);
    } catch (e) {
      if (!e.again) throw e;
      await new Promise((r) => setTimeout(r, 300));
      return once(statementText, binds);
    }
  }
  async function once(statementText, binds) {
    let res;
    let text;
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: { Authorization: auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ statementText, binds }),
        signal: AbortSignal.timeout(TIMEOUT),
      });
      text = await res.text();
    } catch (err) {
      const e = err.name === 'TimeoutError' ? slow(TIMEOUT, 'The database') : new Error('The database could not be reached. Please try again in a moment.');
      e.again = true;
      throw e;
    }
    if (res.status >= 500 || res.status === 429) throw Object.assign(new Error(`Oracle database error (HTTP ${res.status})`), { again: true });
    if (!res.ok) throw new Error(`Oracle database error (HTTP ${res.status})${text ? ': ' + text.slice(0, 200) : ''}`);
    let j;
    try {
      j = JSON.parse(text);
    } catch {
      throw new Error('Oracle database error: unexpected answer');
    }
    const items = j.items || [];
    const bad = items.find((x) => x.errorCode || x.errorMessage);
    if (bad) throw new Error(`Oracle database error: ${bad.errorMessage || bad.errorDetails || bad.errorCode}`);
    return items;
  }
  const rowsOf = (items) => ((items[0] && items[0].resultSet && items[0].resultSet.items) || []);

  let ready = null;
  const prepare = () => {
    if (!ready)
      ready = sql('CREATE TABLE IF NOT EXISTS hub_files (rel VARCHAR2(1000) PRIMARY KEY, body CLOB, hash VARCHAR2(64))').catch((e) => {
        ready = null;
        throw e;
      });
    return ready;
  };

  // the second word of a key says which column it means: ...:files is the contents, ...:meta is the hash
  const column = (key) => (key.endsWith(':meta') ? 'hash' : 'body');

  // several file paths at once, one query per 500 paths
  async function getMany(col, rels) {
    const out = new Map();
    for (let i = 0; i < rels.length; i += 500) {
      const part = rels.slice(i, i + 500);
      const binds = part.map((r, k) => ({ name: `r${k}`, data_type: 'VARCHAR2', value: r }));
      const rows = rowsOf(await sql(`SELECT rel, ${col} AS v FROM hub_files WHERE rel IN (${part.map((_, k) => `:r${k}`).join(',')})`, binds));
      for (const row of rows) out.set(row.rel, row.v == null ? null : String(row.v));
    }
    return out;
  }

  // writes and deletes go in PL/SQL blocks, a few MB at a time
  async function writeMany(ops) {
    let parts = [];
    let binds = [];
    let size = 0;
    const flush = async () => {
      if (!parts.length) return;
      await sql(`BEGIN\n${parts.join('\n')}\nEND;`, binds);
      parts = [];
      binds = [];
      size = 0;
    };
    for (const [cmd, key, rel, value] of ops) {
      const n = parts.length;
      if (cmd === 'HDEL') {
        parts.push(`DELETE FROM hub_files WHERE rel = :d${n};`);
        binds.push({ name: `d${n}`, data_type: 'VARCHAR2', value: rel });
      } else {
        const col = column(key);
        parts.push(`MERGE INTO hub_files t USING (SELECT :k${n} AS rel FROM dual) s ON (t.rel = s.rel) WHEN MATCHED THEN UPDATE SET t.${col} = :v${n} WHEN NOT MATCHED THEN INSERT (rel, ${col}) VALUES (s.rel, :v${n});`);
        binds.push({ name: `k${n}`, data_type: 'VARCHAR2', value: rel }, { name: `v${n}`, data_type: col === 'body' ? 'CLOB' : 'VARCHAR2', value: String(value) });
        size += String(value).length;
      }
      if (parts.length >= MAX_STMTS || size >= MAX_BYTES) await flush();
    }
    await flush();
  }

  async function commands(list) {
    await prepare();
    const results = new Array(list.length).fill(1);
    // reads are answered from the state before this batch's writes, as with a Redis pipeline of reads then writes
    const gets = { body: [], hash: [] };
    for (let i = 0; i < list.length; i++) {
      const [cmd, key, rel] = list[i];
      const col = column(key);
      if (cmd === 'HGETALL') {
        const rows = rowsOf(await sql(`SELECT rel, ${col} AS v FROM hub_files WHERE ${col} IS NOT NULL`));
        results[i] = rows.flatMap((r) => [r.rel, String(r.v)]);
      } else if (cmd === 'HGET') gets[col].push(i);
      else if (cmd !== 'HSET' && cmd !== 'HDEL') throw new Error('Unknown storage command ' + cmd);
    }
    for (const col of ['body', 'hash']) {
      if (!gets[col].length) continue;
      const found = await getMany(col, [...new Set(gets[col].map((i) => list[i][2]))]);
      for (const i of gets[col]) results[i] = found.has(list[i][2]) ? found.get(list[i][2]) : null;
    }
    const writes = list.filter(([cmd]) => cmd === 'HSET' || cmd === 'HDEL');
    if (writes.length) await writeMany(writes);
    return results;
  }
  commands.count = async () => {
    await prepare();
    const rows = rowsOf(await sql('SELECT COUNT(*) AS n FROM hub_files'));
    return Number((rows[0] || {}).n || 0);
  };
  return commands;
}

module.exports = { config, client };
