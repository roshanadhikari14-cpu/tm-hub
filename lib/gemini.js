// Google Gemini over plain HTTPS (free tier). Used by the PC workers in place of Claude.
// The key is GEMINI_API_KEY in Lighthouse/.env (never committed). Busy or used-up models are skipped for the next one.
const fs = require('fs');
const path = require('path');
const URL_ = 'https://generativelanguage.googleapis.com/v1beta/models/';
const STRONG = ['gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-flash-latest', 'gemini-3.5-flash'];
const ANY = [...STRONG, 'gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'];

function key() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY.trim();
  const f = path.join(__dirname, '..', '..', '.env');
  const m = fs.existsSync(f) && fs.readFileSync(f, 'utf8').match(/^GEMINI_API_KEY=(.+)$/m);
  return m ? m[1].trim() : '';
}
const image = (file) => ({ inlineData: { mimeType: /\.png$/i.test(file) ? 'image/png' : 'image/jpeg', data: fs.readFileSync(file).toString('base64') } });

// parts: strings or image() parts. Answers with the parsed JSON object.
async function askJson({ system, parts, models = ANY, rounds = 3, wait = 20000, timeout = 180000, fetchImpl = fetch, apiKey = key() }) {
  if (!apiKey) throw new Error('GEMINI_API_KEY is not set in Lighthouse/.env');
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: parts.map((p) => (typeof p === 'string' ? { text: p } : p)) }],
    generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 60000 },
  });
  let last = '';
  for (let round = 0; round < rounds; round++) {
    if (round) await new Promise((r) => setTimeout(r, wait * round));
    for (const model of models) {
      try {
        const r = await fetchImpl(URL_ + model + ':generateContent', { method: 'POST', headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' }, body, signal: AbortSignal.timeout(timeout) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) {
          last = `${model}: ${r.status} ${String((j.error || {}).message || '').slice(0, 160)}`;
          if (r.status === 400 || r.status === 401 || r.status === 403) throw Object.assign(new Error('Gemini refused the request. ' + last), { stop: true });
          continue;
        }
        const c = (j.candidates || [])[0] || {};
        const text = ((c.content || {}).parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
        if (c.finishReason && c.finishReason !== 'STOP') throw new Error('stopped early: ' + c.finishReason);
        return { data: JSON.parse(text), model };
      } catch (e) {
        if (e.stop) throw e;
        last = `${model}: ${e.message}`;
      }
    }
  }
  throw new Error('No free Gemini model answered. Last: ' + last);
}
module.exports = { askJson, image, key, STRONG, ANY };
