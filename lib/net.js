// fetch with a time limit, so one service that stops answering cannot hold up the whole hub.
async function fetchIn(ms, who, url, opts = {}) {
  try {
    return await fetch(url, { ...opts, signal: AbortSignal.timeout(ms) });
  } catch (e) {
    if (e.name === 'TimeoutError') throw slow(ms, who);
    throw e;
  }
}
function slow(ms, who) {
  const e = new Error(`${who} did not answer within ${Math.round(ms / 1000)} seconds. Please try again in a moment.`);
  e.timeout = true;
  return e;
}

// Express 4 does not notice an error inside an async route: the page would wait for ever and the server would stop.
// With this, such an error reaches the error handler at the end of server.js like any other.
function catchAsync(Layer) {
  Layer.prototype.handle_request = function (req, res, next) {
    const fn = this.handle;
    if (fn.length > 3) return next();
    try {
      const p = fn(req, res, next);
      if (p && typeof p.catch === 'function') p.catch((e) => next(e || new Error('Something went wrong.')));
    } catch (e) {
      next(e);
    }
  };
}
function onError(err, req, res, next) {
  const code = err.status || err.statusCode || 500;
  if (code >= 500) console.log(`[error] ${req.method} ${req.path}: ${err.stack || err.message}`);
  if (res.headersSent) return res.end();
  const text = code === 413 ? 'That file or text is too large to send.' : code < 500 ? 'The request could not be read. Reload the page and try again.' : 'Something went wrong on the hub. Please try again in a moment.';
  res.status(code).json({ error: text });
}

// Waits for the check of the database, but answers from the copy already here when that is recent and the database is
// slow or down. Resolves to true when the check finished.
async function checkOrCopy(check, { age, maxAge = 15 * 60000, wait = 2500 }) {
  if (age > maxAge) {
    await check;
    return true;
  }
  let t;
  const late = new Promise((r) => (t = setTimeout(r, wait, false)));
  const done = check.then(() => true, (e) => (console.log(`[persist] ${e.message}`), false));
  return Promise.race([done, late]).finally(() => clearTimeout(t));
}

module.exports = { fetchIn, slow, catchAsync, onError, checkOrCopy };
