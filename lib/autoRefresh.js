// Keeps the dashboard no more than about half an hour old from 11 AM to 8 PM, Monday to Saturday. The hosted hub has no
// timer of its own, so /api/cron/refresh is called often (by the PC watcher and a GitHub workflow) and this decides
// when Lighthouse is actually read.
const AFTER_MS = 25 * 60000; // with a call every few minutes, the data stays under 30 minutes old
const FROM = '11:00';
const TO = '20:10'; // so the 8 PM figures are in

// now: { time: 'HH:MM', day: 'Mon' } in India
function due(now, fetchedAt, nowMs = Date.now()) {
  if (now.day === 'Sun' || now.time < FROM || now.time > TO) return false;
  return !fetchedAt || nowMs - Date.parse(fetchedAt) >= AFTER_MS;
}

module.exports = { due };
