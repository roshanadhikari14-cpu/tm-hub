// Google Gemini over plain HTTPS (free tier). Used by the PC workers in place of Claude.
// The key is GEMINI_API_KEY in Lighthouse/.env (never committed). Busy or used-up models are skipped for the next one.
const fs = require('fs');
const path = require('path');
const URL_ = 'https://generativelanguage.googleapis.com/v1beta/models/';
const STRONG = ['gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-flash-latest', 'gemini-3.5-flash'];
const LITE = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'];
const ANY = [...STRONG, ...LITE];
// short everyday writing (mails): the light models are quick and leave the strong ones' small free limit for reports
const EASY = [...LITE, ...STRONG];

function key() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY.trim();
  const f = path.join(__dirname, '..', '..', '.env');
  const m = fs.existsSync(f) && fs.readFileSync(f, 'utf8').match(/^GEMINI_API_KEY=(.+)$/m);
  return m ? m[1].trim() : '';
}
const image = (file) => ({ inlineData: { mimeType: /\.png$/i.test(file) ? 'image/png' : 'image/jpeg', data: fs.readFileSync(file).toString('base64') } });

// parts: strings or image() parts. Answers with the parsed JSON object.
// schema: a JSON schema the answer has to follow.
// think: 'low' | 'medium' | 'high', how long the model thinks before it writes (most of the waiting time).
// total: give up after this many ms in all, however many models are left.
// hedge: when a model has not answered after this many ms, the next one is asked as well and the first good answer wins
// (without it a stuck model holds everyone up for the whole timeout). A model that says "busy" is asked once more `again` ms
// later while the others are still thinking; one whose free limit is used up is not asked again in this call.
async function askJson({ system, parts, models = ANY, rounds = 3, wait = 20000, timeout = 180000, hedge = 0, again = 10000, schema, think, total = 0, fetchImpl = fetch, apiKey = key() }) {
  if (!apiKey) throw new Error('GEMINI_API_KEY is not set in Lighthouse/.env');
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: parts.map((p) => (typeof p === 'string' ? { text: p } : p)) }],
    generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 60000, ...(schema ? { responseJsonSchema: schema } : {}), ...(think ? { thinkingConfig: { thinkingLevel: think } } : {}) },
  });
  let last = '';
  const end = total ? AbortSignal.timeout(total) : null;
  const spent = new Set(); // free limit used up
  const busy = new Set(); // "high demand", usually short
  const ask = async (model, signal) => {
    try {
      const r = await fetchImpl(URL_ + model + ':generateContent', { method: 'POST', headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' }, body, signal: AbortSignal.any([signal, AbortSignal.timeout(timeout), ...(end ? [end] : [])]) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        last = `${model}: ${r.status} ${String((j.error || {}).message || '').slice(0, 160)}`;
        if (r.status === 429) spent.add(model);
        if (r.status === 503) busy.add(model);
        if (r.status === 400 || r.status === 401 || r.status === 403) throw Object.assign(new Error('Gemini refused the request. ' + last), { stop: true });
        return null;
      }
      const c = (j.candidates || [])[0] || {};
      const text = ((c.content || {}).parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
      if (c.finishReason && c.finishReason !== 'STOP') throw new Error('stopped early: ' + c.finishReason);
      return { data: JSON.parse(text), model };
    } catch (e) {
      if (e.stop) throw e;
      if (!signal.aborted) last = `${model}: ${e.message}`;
      return null;
    }
  };
  for (let round = 0; round < rounds; round++) {
    if (end && end.aborted) break;
    const queue = models.filter((m) => !spent.has(m));
    if (!queue.length) break;
    busy.clear();
    let second = 0; // when the busy ones may be asked again
    if (round) await new Promise((r) => setTimeout(r, wait * round));
    const stop = new AbortController();
    const running = new Set();
    try {
      for (let i = 0; i < queue.length || running.size; ) {
        if (end && end.aborted) break;
        if (hedge && i >= queue.length && busy.size && Date.now() >= second) {
          if (!second) second = Date.now() + again;
          else {
            queue.push(...busy);
            busy.clear();
            second = Infinity;
          }
        }
        if (i < queue.length) {
          const p = ask(queue[i++], stop.signal).then((out) => (running.delete(p), out));
          running.add(p);
        }
        // wait for an answer; with models left, only until the hedge time is up
        let timer;
        const pause = i < queue.length ? hedge : hedge && busy.size && second !== Infinity ? again : 0;
        const late = pause ? new Promise((r) => (timer = setTimeout(r, pause, 'late'))) : null;
        const out = await Promise.race([...running, ...(late ? [late] : [])]).finally(() => clearTimeout(timer));
        if (out && out !== 'late') return out;
      }
    } finally {
      for (const p of running) p.catch(() => {});
      stop.abort();
    }
  }
  throw new Error('No free Gemini model answered. Last: ' + last);
}
module.exports = { askJson, image, key, STRONG, ANY, EASY };
