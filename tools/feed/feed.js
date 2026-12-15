// Runs in a senior TM's own Lighthouse tab (lighthouse.uprio.com, signed in as them) and fills their team in the
// TM Hub: the hub says which Lighthouse answers it needs, this page fetches them with its own login and sends them
// back, round by round, until the hub has the whole team. Run with javascript_tool as
//   const R = await (async () => { ...this file... })(); R
// The scheduled task puts the private refresh key in place of the placeholder; never print the key.
const KEY = '__KEY__';
const HUB = 'https://tm-task-mailer.vercel.app';
const TEAM = 'dibya';
const BASE = 'https://backend.uprio.com/api/v2/';
const CHUNK = 2500000; // characters per upload, under the hub's 4 MB limit
const who = ((localStorage.getItem('siq_embed') || '').match(/"email":"([^"]+)"/) || [])[1] || '';
const tok = localStorage.getItem('authToken');
if (!tok) return 'ERROR: Lighthouse is signed out in this window';
const H = { Authorization: /^Bearer /.test(tok) ? tok : 'Bearer ' + tok };
const send = async (body) => {
  const r = await fetch(HUB + '/api/cron/feed', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ key: KEY, team: TEAM, who, ...body }) });
  const j = await r.json().catch(() => ({ error: 'HTTP ' + r.status }));
  if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
  return j;
};
const one = async (p) => {
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(BASE + p, { headers: H });
      if (r.status === 401 || r.status === 403) return { __status: r.status };
      if (r.ok) return await r.json();
      if (i) return { __status: r.status };
    } catch (e) {
      if (i) return { __status: 599 };
    }
  }
};
try {
  let res = await send({ start: true, answers: {} });
  let fetched = 0;
  for (let round = 0; round < 15 && res.missing && res.missing.length; round++) {
    const todo = [...res.missing];
    const answers = {};
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (todo.length) {
        const p = todo.shift();
        answers[p] = await one(p);
        fetched++;
      }
    }));
    // upload in pieces; the last piece builds the data and answers with what is still missing
    let part = {};
    let size = 0;
    for (const [k, v] of Object.entries(answers)) {
      const n = JSON.stringify(v).length + k.length;
      if (size && size + n > CHUNK) {
        await send({ more: true, answers: part });
        part = {};
        size = 0;
      }
      part[k] = v;
      size += n;
    }
    res = await send({ answers: part });
  }
  if (!res.done) return 'ERROR: still missing ' + ((res.missing || []).length) + ' answers after 15 rounds';
  return 'SENT ' + res.students + ' students, ' + fetched + ' Lighthouse answers' + (res.errors && res.errors.length ? ' | problems: ' + res.errors.join('; ').slice(0, 300) : '');
} catch (e) {
  return 'ERROR: ' + e.message;
}
