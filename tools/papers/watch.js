// Paper Analysis watcher. A Windows scheduled task runs this every 5 minutes: it asks the hub whether a paper is
// waiting (no Claude usage) and starts Claude only when one is.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const WORK = path.join(ROOT, '..', 'paper-work'); // outside the repository
const LOCK = path.join(WORK, '.watch.lock');
const PAUSE = path.join(WORK, '.watch.pause');
const LOG = path.join(WORK, 'watch.log');
const HUB = 'https://tm-task-mailer.vercel.app';
const RUN_LIMIT = 40 * 60000;
const AFTER_FAILURE = 30 * 60000; // e.g. Claude usage is over: do not try again at once

const held = (file = path.join(WORK, 'hold.json')) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : []);

const age = (file) => (fs.existsSync(file) ? Date.now() - fs.statSync(file).mtimeMs : Infinity);

// true while another run is busy, or just after a failed one
const busy = (lock = LOCK, pause = PAUSE) => age(lock) < RUN_LIMIT + 60000 || age(pause) < AFTER_FAILURE;

// The uploaded pages are untrusted, so Claude gets no more than it needs: files inside paper-work only,
// the worker commands only, anything else is refused, and no connectors, plugins or personal settings.
const CLAUDE_ARGS = [
  '-p',
  '--model', 'sonnet',
  '--restricted',
  '--tools', 'Bash,Read,Write,Edit',
  '--allowedTools', 'Bash(node ../tm-hub/tools/papers/worker.js:*)', 'Read(./**)', 'Edit(./**)',
  '--permission-mode', 'dontAsk',
  '--strict-mcp-config',
  '--disable-slash-commands',
  '--no-session-persistence',
];

function prompt() {
  const guide = fs
    .readFileSync(path.join(__dirname, 'ANALYSE.md'), 'utf8')
    .replace(/Run from `[^`]*`\./, 'You are already in the working folder.')
    .replace(/node tools\/papers\/worker\.js/g, 'node ../tm-hub/tools/papers/worker.js');
  return `Make the waiting Paper Analysis reports for the TM hub, following the guide below (at most 3 jobs).
Run each worker command on its own, exactly as written: no "cd", pipes or chained commands.
If the first command prints "NOTHING waiting.", reply with one line and stop.
Never type or print any key or password. Do not edit code, send mail or open websites.
End with one short line per job: published or failed, and anything the owner should check.

${guide}`;
}

const claudeExe = () => path.join(os.homedir(), '.local', 'bin', 'claude.exe');

function runClaude(text) {
  return spawnSync(claudeExe(), CLAUDE_ARGS, { cwd: WORK, input: text, encoding: 'utf8', timeout: RUN_LIMIT, windowsHide: true, maxBuffer: 20 * 1024 * 1024 });
}

const log = (line) => {
  if (fs.existsSync(LOG) && fs.statSync(LOG).size > 1024 * 1024) fs.renameSync(LOG, LOG + '.old');
  fs.appendFileSync(LOG, `${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}  ${line}\n`);
};

async function waiting() {
  const key = fs.readFileSync(path.join(ROOT, 'tools', 'vantage', '.key'), 'utf8').trim();
  const res = await fetch(HUB + '/api/cron/papers', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ key, action: 'list' }), signal: AbortSignal.timeout(90000) });
  if (!res.ok) throw new Error('Hub: HTTP ' + res.status);
  const skip = held();
  return (await res.json()).jobs.filter((j) => !skip.includes(j.id)).length;
}

// the same five-minute run keeps the dashboard fresh: the hub decides whether Lighthouse is due to be read
async function freshenDashboard() {
  try {
    const res = await fetch(HUB + '/api/cron/refresh', { signal: AbortSignal.timeout(150000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
  } catch (e) {
    log('Dashboard refresh failed: ' + e.message);
  }
}

// ---------- automatic PTM reports (tools/ptm) ----------
// Switched on only while ../ptm-work/.on exists. Downloading and transcribing need no Claude; Claude is started
// only to write up transcripts that are ready.
const PTM = require('../ptm/worker');
const PTM_ON = path.join(PTM.WORK, '.on');
const PTM_ARGS = CLAUDE_ARGS.map((a) => (a.startsWith('Bash(node ../tm-hub/tools/papers/worker.js') ? 'Bash(node ../tm-hub/tools/ptm/worker.js:*)' : a));
function ptmPrompt() {
  const guide = fs
    .readFileSync(path.join(__dirname, '..', 'ptm', 'WRITE.md'), 'utf8')
    .replace(/Run from `[^`]*`\./, 'You are already in the working folder.')
    .replace(/node tools\/ptm\/worker\.js/g, 'node ../tm-hub/tools/ptm/worker.js');
  return `Write the waiting PTM reports for the TM hub, following the guide below (at most 3).
Run each worker command on its own, exactly as written: no "cd", pipes or chained commands.
If the first command prints "NOTHING waiting.", reply with one line and stop.
Never type or print any key or password. Do not edit code, send mail yourself or open websites.
End with one short line per PTM: done or failed.

${guide}`;
}
async function ptmRun() {
  if (!fs.existsSync(PTM_ON)) return;
  const ready = await PTM.prepare();
  if (!ready) return;
  log(`PTM: ${ready} transcript(s) ready, starting Claude`);
  const run = spawnSync(claudeExe(), PTM_ARGS, { cwd: PTM.WORK, input: ptmPrompt(), encoding: 'utf8', timeout: RUN_LIMIT, windowsHide: true, maxBuffer: 20 * 1024 * 1024 });
  log(`PTM: Claude ended (${run.status}): ${String(run.stdout || run.stderr || run.error || '').trim().slice(-800)}`);
  if (run.status !== 0) fs.writeFileSync(PAUSE, 'Claude failed, trying again in 30 minutes');
}

async function main() {
  fs.mkdirSync(WORK, { recursive: true });
  await freshenDashboard();
  if (busy()) return;
  const n = await waiting();
  fs.writeFileSync(LOCK, String(process.pid));
  try {
    if (n) {
      log(`${n} waiting, starting Claude`);
      const run = runClaude(prompt());
      log(`Claude ended (${run.status}): ${String(run.stdout || run.stderr || run.error || '').trim().slice(-800)}`);
      if (run.status === 0) fs.rmSync(PAUSE, { force: true });
      else return fs.writeFileSync(PAUSE, 'Claude failed, trying again in 30 minutes');
    }
    await ptmRun().catch((e) => log('PTM: ' + e.message));
  } finally {
    fs.rmSync(LOCK, { force: true });
  }
}

module.exports = { busy, held, prompt, runClaude, CLAUDE_ARGS, WORK };

if (require.main === module) {
  main().catch((e) => {
    log('Check failed: ' + e.message);
    process.exit(1);
  });
}
