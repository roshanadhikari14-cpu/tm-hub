// Who the hub mailed, and when, for the owner's "Recent runs" list. Only the addresses and subject are kept, never
// the mail itself. Subjects can name a student, so the list is for the owner only (see /api/mail-log).
const fs = require('fs');
const path = require('path');
const { dataDir } = require('./paths');

const FILE = () => path.join(dataDir(), 'mail-log.json');
const KEEP = 100;

const list = (v) => (Array.isArray(v) ? v : String(v || '').split(',')).map((x) => String(x).trim()).filter(Boolean);

function load() {
  try {
    return JSON.parse(fs.readFileSync(FILE(), 'utf8'));
  } catch {
    return [];
  }
}

// msg.noLog marks the 11 AM, 5 PM and 8 PM mails: each run already has its own line with the addresses
function record(msg, from, error) {
  if (msg.noLog) return;
  try {
    const entry = { at: new Date().toISOString(), from, to: list(msg.to), cc: list(msg.cc), subject: String(msg.subject || '').slice(0, 160), ok: !error };
    if (error) entry.error = String(error).slice(0, 200);
    fs.mkdirSync(dataDir(), { recursive: true });
    fs.writeFileSync(FILE(), JSON.stringify([entry, ...load()].slice(0, KEEP)));
  } catch (e) {
    console.log('[mail log] ' + e.message); // a mail that went out is never reported as failed because of the list
  }
}

module.exports = { load, record, KEEP };
