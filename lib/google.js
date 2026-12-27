// "Sign in with Google": used to log in to the hub and, for the owner, to
// send mail through the Gmail API. Only accounts on the allowed Workspace
// domain are accepted.
const fs = require('fs');
const MailLog = require('./mailLog');
const MailTrack = require('./mailTrack');
const path = require('path');
const crypto = require('crypto');
const { fetchIn } = require('./net');
const { dataDir, teamPaused } = require('./paths');
const auth = require('./auth');

const DOMAIN = 'uprio.com';
const FILE = () => path.join(dataDir(), 'google.json');
const TM_FILE = () => path.join(dataDir(), 'tm-mailboxes.json');
const BASE_SCOPES = ['openid', 'email', 'profile'];
const SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';
// Lets the hub put a copy without the open-marker in the Sent folder (see tidySent). Asked for only by the Mail tracker page.
const MODIFY_SCOPE = 'https://www.googleapis.com/auth/gmail.modify';
// Drive: lets "Create PTM report" save the PDF into the reports folder.
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';

const clientReady = () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
const load = () => {
  try {
    return JSON.parse(fs.readFileSync(FILE(), 'utf8'));
  } catch {
    return null;
  }
};
const allowed = (email) => typeof email === 'string' && email.toLowerCase().endsWith(`@${DOMAIN}`);
// The mailbox the hub sends from.
const account = () => {
  const g = load();
  return g && g.refresh_token && allowed(g.email) ? g : null;
};
function saveSender(email, name, refreshToken, tidy = false) {
  fs.mkdirSync(path.dirname(FILE()), { recursive: true });
  fs.writeFileSync(FILE(), JSON.stringify({ email: email.toLowerCase(), name: name || '', refresh_token: refreshToken, tidy: Boolean(tidy), at: new Date().toISOString() }, null, 2));
  cached = null;
}
// Each TM can connect their own mailbox, so a rule can send from the TM's own address.
const loadTm = () => {
  try {
    return JSON.parse(fs.readFileSync(TM_FILE(), 'utf8'));
  } catch {
    return {};
  }
};
const tmAccount = (email) => {
  const a = loadTm()[String(email || '').toLowerCase()];
  return a && a.refresh_token ? a : null;
};
function saveTm(email, name, refreshToken) {
  const db = loadTm();
  db[email.toLowerCase()] = { email: email.toLowerCase(), name: name || '', refresh_token: refreshToken, at: new Date().toISOString() };
  fs.mkdirSync(path.dirname(TM_FILE()), { recursive: true });
  fs.writeFileSync(TM_FILE(), JSON.stringify(db, null, 2));
}
function removeTm(email) {
  const db = loadTm();
  delete db[String(email || '').toLowerCase()];
  fs.writeFileSync(TM_FILE(), JSON.stringify(db, null, 2));
}
const listTm = () => Object.values(loadTm()).map((a) => ({ email: a.email, at: a.at }));
const signOut = () => {
  try {
    fs.unlinkSync(FILE());
  } catch {}
  cached = null;
};

// mode "login" only proves who you are; mode "send" also asks to send mail, "sent" also to tidy the Sent folder.
// The state is signed (no server memory needed) and tied to the browser by a cookie.
function authUrl(redirectUri, mode = 'send') {
  if (!clientReady()) throw new Error('The Google sign-in client is not set up yet.');
  const nonce = crypto.randomBytes(16).toString('hex');
  const q = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: (mode === 'sent' ? [...BASE_SCOPES, SEND_SCOPE, MODIFY_SCOPE, DRIVE_SCOPE] : mode === 'send' ? [...BASE_SCOPES, SEND_SCOPE, DRIVE_SCOPE] : mode === 'tm' ? [...BASE_SCOPES, SEND_SCOPE] : BASE_SCOPES).join(' '),
    hd: DOMAIN,
    state: auth.sign({ m: mode, n: nonce, exp: Date.now() + 10 * 60 * 1000 }),
    ...(mode === 'send' || mode === 'sent' || mode === 'tm' ? { access_type: 'offline', prompt: 'consent' } : { prompt: 'select_account' }),
  });
  return { url: `https://accounts.google.com/o/oauth2/v2/auth?${q}`, nonce };
}

async function token(params) {
  const res = await fetchIn(20000, 'Google', 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET, ...params }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(j.error_description || j.error || `Google sign-in failed (HTTP ${res.status})`);
    e.code = j.error;
    throw e;
  }
  return j;
}

// Checks the redirect from Google and returns who signed in.
async function finish(code, state, redirectUri, cookieNonce) {
  const st = auth.verify(state);
  if (!st || !cookieNonce || st.n !== cookieNonce) throw new Error('This sign-in link has expired. Please start again.');
  const t = await token({ code, redirect_uri: redirectUri, grant_type: 'authorization_code' });
  // The ID token comes straight from Google over HTTPS, so its claims can be read directly.
  const claims = JSON.parse(Buffer.from(String(t.id_token || '').split('.')[1] || '', 'base64url').toString('utf8') || '{}');
  if (!claims.email_verified || claims.hd !== DOMAIN || !allowed(claims.email))
    throw new Error(`Only @${DOMAIN} accounts can sign in. You chose ${claims.email || 'another account'}.`);
  return {
    mode: st.m,
    email: claims.email.toLowerCase(),
    name: claims.name || '',
    canSend: String(t.scope || '').includes('gmail.send'),
    canTidy: String(t.scope || '').includes('gmail.modify'),
    canDrive: String(t.scope || '').includes('auth/drive'),
    refreshToken: t.refresh_token || null,
  };
}

let cached = null;
const tokenCache = new Map();
async function tokenFor(refreshToken, who) {
  const hit = tokenCache.get(refreshToken);
  if (hit && hit.until > Date.now()) return hit.token;
  try {
    const t = await token({ refresh_token: refreshToken, grant_type: 'refresh_token' });
    tokenCache.set(refreshToken, { token: t.access_token, until: Date.now() + (t.expires_in - 60) * 1000 });
    return t.access_token;
  } catch (e) {
    if (e.code === 'invalid_grant') throw new Error(who + ' The Google connection has expired or was removed. Connect it again.');
    throw e;
  }
}
async function accessToken() {
  const g = account();
  if (!g) throw new Error('No mailbox is connected. Connect it with Google in Settings.');
  return tokenFor(g.refresh_token, 'Hub mailbox:');
}

// msg: { fromName, to, cc, subject, html }. Always sent from the connected address.
async function send(msg) {
  return sendFrom(account(), msg, true);
}
// Sends as a TM who connected their own mailbox.
async function sendAs(email, msg) {
  const a = tmAccount(email);
  if (!a) throw new Error(`${email} has not connected their mailbox.`);
  return sendFrom(a, { fromName: a.name, ...msg });
}
// tracked: the hub's own mails to TMs and tutors note when they are opened; a TM's own mailbox is never tracked
async function sendFrom(g, msg, tracked = false) {
  if (teamPaused()) throw new Error('This team is paused: no mails are sent.');
  if (!g) throw new Error('No mailbox is connected. Connect it with Google in Settings.');
  try {
    if (tracked) await MailTrack.send(msg, g.email, (m) => deliver(g, m));
    else await deliver(g, msg);
  } catch (e) {
    MailLog.record(msg, g.email, e.message);
    throw e;
  }
  MailLog.record(msg, g.email);
}
async function deliver(g, msg) {
  const at = await tokenFor(g.refresh_token, g.email + ':');
  const raw = await compose(g, msg);
  const res = await fetchIn(60000, 'Gmail', 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: { Authorization: `Bearer ${at}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw: raw.toString('base64url') }),
  });
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    throw new Error(`Gmail refused the mail: ${(j.error && j.error.message) || `HTTP ${res.status}`}`);
  }
  const sent = await res.json().catch(() => ({}));
  if (msg.clean && g.tidy) await tidySent(at, g, msg, sent);
  return { threadId: sent.threadId }; // the conversation a reply will come back in
}
function compose(g, msg, headers = {}) {
  const MailComposer = require('nodemailer/lib/mail-composer');
  const mail = new MailComposer({ from: { name: msg.fromName, address: g.email }, to: msg.to, cc: msg.cc, bcc: msg.bcc, subject: msg.subject, html: msg.html, attachments: msg.attachments, ...headers }).compile();
  mail.keepBcc = true; // Gmail reads the BCC addresses from the message itself and removes them before delivery
  return mail.build();
}
// The sender's own Sent copy carries the open-marker too, so looking at it would count as the other person's look.
// It is swapped: the same mail without the marker goes into Sent (same conversation), then the marked one into Trash.
// Only that one message, by its id, is ever touched. The mail has already gone, so a problem here is only logged.
// one request about the mailbox's messages
const askGmail = (at, path, body, ms) => askMailbox(at, 'messages' + path, body, ms);
async function askMailbox(at, path, body, ms = 15000) {
  const res = await fetchIn(ms, 'Gmail', 'https://gmail.googleapis.com/gmail/v1/users/me/' + path, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${at}`, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((j.error && j.error.message) || `HTTP ${res.status}`);
  return j;
}
// Mails that came back in the conversations the hub itself started. Gmail first gives only ids; sender, subject and
// time are then read for those conversations alone (at most 60 at once). The text of a mail is never asked for.
async function answers(threads, since) {
  const g = account();
  if (!g || !g.tidy || !threads.size) return null;
  const at = await tokenFor(g.refresh_token, g.email + ':');
  const found = [];
  let page = '';
  let n = 0;
  do {
    const q = new URLSearchParams({ q: `-from:me after:${Math.floor(since / 1000)}`, maxResults: '500', fields: 'nextPageToken,messages(id,threadId)', ...(page ? { pageToken: page } : {}) });
    const j = await askGmail(at, '?' + q, null, 6000);
    found.push(...(j.messages || []).filter((m) => threads.has(m.threadId)));
    page = j.nextPageToken || '';
  } while (page && ++n < 4);
  found.reverse(); // oldest first, so what does not fit now is taken next time
  const out = [];
  const now = found.slice(0, 60);
  const want = ['From', 'Subject', 'Auto-Submitted', 'X-Autoreply', 'X-Failed-Recipients'].map((h) => 'metadataHeaders=' + h).join('&');
  for (let i = 0; i < now.length; i += 10)
    out.push(...(await Promise.all(now.slice(i, i + 10).map(async (m) => {
      const j = await askGmail(at, `/${m.id}?format=metadata&${want}&fields=internalDate,payload/headers`, null, 6000);
      const h = Object.fromEntries(((j.payload || {}).headers || []).map((x) => [x.name.toLowerCase(), x.value]));
      return { thread: m.threadId, at: Number(j.internalDate), from: h.from || '', subject: h.subject || '', auto: Boolean(h['x-autoreply']) || /^auto-/i.test(h['auto-submitted'] || ''), failed: Boolean(h['x-failed-recipients']) };
    }))));
  return { list: out, all: now.length === found.length && !page };
}
// Reads the owner's mailbox for the Mail tracker page (lib/inbox.js). Null without the extra permission. Only ever GET.
async function reader() {
  const g = account();
  if (!g || !g.tidy) return null;
  const at = await tokenFor(g.refresh_token, g.email + ':');
  const get = (path) => askMailbox(at, path, null, 12000);
  // Gmail limits how much is asked per second: once more after a moment
  return { me: g.email, get: (path) => get(path).catch((e) => (/quota|rate|too many/i.test(e.message) ? new Promise((r) => setTimeout(r, 1200)).then(() => get(path)) : Promise.reject(e))) };
}
let tidyLast = null; // how the last swap on this server went
async function tidySent(at, g, msg, sent) {
  if (!sent.id) return;
  const gmail = (path, body) => askGmail(at, path, body);
  try {
    const meta = await gmail(`/${sent.id}?format=metadata&metadataHeaders=Message-ID`);
    const mid = (((meta.payload || {}).headers || []).find((h) => /^message-id$/i.test(h.name)) || {}).value;
    const raw = await compose(g, { ...msg, html: msg.clean }, mid ? { inReplyTo: mid, references: mid } : {});
    const copy = await gmail('?internalDateSource=dateHeader', { raw: raw.toString('base64url'), labelIds: ['SENT'], ...(sent.threadId ? { threadId: sent.threadId } : {}) });
    if (copy.id && copy.id !== sent.id) await gmail(`/${sent.id}/trash`, {});
    tidyLast = { at: new Date().toISOString(), ok: true };
  } catch (e) {
    tidyLast = { at: new Date().toISOString(), ok: false, error: e.message };
    console.log('[sent copy] ' + e.message);
  }
}

module.exports = { tidyState: () => ({ allowed: Boolean((account() || {}).tidy), connectedAt: (account() || {}).at, last: tidyLast }), DOMAIN, clientReady, allowed, account, answers, reader, saveSender, authUrl, finish, accessToken, send, sendAs, signOut, tmAccount, saveTm, removeTm, listTm };
