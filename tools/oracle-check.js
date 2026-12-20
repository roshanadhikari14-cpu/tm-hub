// Checks the Oracle database connection without touching real data: writes, reads and deletes one test row.
// Usage: node tools/oracle-check.js "C:\path\to\oracle-test.env"
// The file holds ORACLE_ORDS_URL, ORACLE_USER and ORACLE_PASSWORD lines (keep it outside the repo; never commit it).
const fs = require('fs');
const file = process.argv[2];
if (!file || !fs.existsSync(file)) {
  console.error('Give the path of the settings file.');
  process.exit(1);
}
const env = {};
for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
const Oracle = require('../lib/oracle');
const cfg = Oracle.config(env);
if (!cfg) {
  console.error('ORACLE_ORDS_URL or ORACLE_PASSWORD is missing in the file.');
  process.exit(1);
}
(async () => {
  const db = Oracle.client(cfg);
  const t0 = Date.now();
  const key = '__check__/test.txt';
  const big = 'x'.repeat(200000); // a large value, like a packed report
  await db([['HSET', 'tmhub:files', key, big], ['HSET', 'tmhub:meta', key, 'abc123']]);
  const [body, hash] = await db([['HGET', 'tmhub:files', key], ['HGET', 'tmhub:meta', key]]);
  const [all] = await db([['HGETALL', 'tmhub:meta']]);
  await db([['HDEL', 'tmhub:files', key]]);
  const [gone] = await db([['HGET', 'tmhub:files', key]]);
  const ok = body === big && hash === 'abc123' && all.includes(key) && gone === null;
  console.log(ok ? `OK: write, read and delete all work (${Date.now() - t0} ms for 5 round trips)` : 'FAILED: values did not match');
  console.log(`rows in the table now: ${await db.count()}`);
  process.exit(ok ? 0 : 1);
})().catch((e) => {
  console.error('FAILED:', e.message);
  process.exit(1);
});
