// Automatic PTM reports, the part that runs on the owner's PC (see lib/ptmNotes.js for the hub side).
//   node tools/ptm/worker.js prepare        download + transcribe finished PTMs (no Claude; the watcher runs this)
//   node tools/ptm/worker.js next           show the next transcribed PTM to write up
//   node tools/ptm/worker.js done <id>      send report.json back: saved as the remark, mailed to the TM
//   node tools/ptm/worker.js fail <id> "why"
// Recordings and transcripts live in ../ptm-work (outside the repository) and are deleted once a PTM is done.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { Readable } = require('stream');

const ROOT = path.join(__dirname, '..', '..');
const WORK = path.join(ROOT, '..', 'ptm-work');
const HUB = 'https://tm-task-mailer.vercel.app';
const PER_RUN = 4;
const CRM = 'https://lighthouse.uprio.com/tutoring-crm';

const key = () => fs.readFileSync(path.join(ROOT, 'tools', 'vantage', '.key'), 'utf8').trim();
async function hub(body, ms = 120000) {
  const res = await fetch(HUB + '/api/cron/ptm-notes', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ key: key(), ...body }), signal: AbortSignal.timeout(ms) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(j.error || 'Hub: HTTP ' + res.status), { status: res.status });
  return j;
}
const dirOf = (id) => {
  if (!/^[\w-]{6,80}$/.test(String(id || ''))) throw new Error('Bad PTM id.');
  return path.join(WORK, id);
};
const readJob = (id) => JSON.parse(fs.readFileSync(path.join(dirOf(id), 'job.json'), 'utf8'));
const held = () => {
  const f = path.join(WORK, 'hold.json');
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : [];
};

// Long recordings (100 MB+) often lose the connection part way, so curl retries and carries on from where it stopped.
async function download(url, file) {
  const run = spawnSync('curl.exe', ['-sS', '-L', '--fail', '--retry', '8', '--retry-all-errors', '--retry-delay', '3', '-C', '-', '--max-time', '1800', '-o', file, url], { encoding: 'utf8', timeout: 32 * 60000, windowsHide: true });
  if (run.status !== 0) throw new Error('Recording download: ' + String(run.stderr || run.error || 'curl failed').trim().slice(-200));
}

function transcribe(video, out) {
  const run = spawnSync('python', [path.join(__dirname, 'tx.py'), video, out], { encoding: 'utf8', timeout: 60 * 60000, windowsHide: true });
  if (run.status !== 0) throw new Error('Transcription failed: ' + String(run.stderr || run.error || '').trim().slice(-300));
}

// downloads and transcribes up to PER_RUN waiting PTMs; returns how many are ready to write up
async function prepare() {
  fs.mkdirSync(WORK, { recursive: true });
  const ready = () => fs.readdirSync(WORK).filter((d) => fs.existsSync(path.join(WORK, d, '.ready'))).length;
  // every team in the hub (teams.json); each job remembers its team for the later calls
  let teams = ['main'];
  try {
    teams = JSON.parse(fs.readFileSync(path.join(ROOT, 'teams.json'), 'utf8')).filter((t) => !t.paused).map((t) => t.id); // a paused team gets no PTM reports
  } catch {}
  const jobs = [];
  for (const team of teams) {
    try {
      jobs.push(...(await hub({ action: 'list', team })).jobs.map((j) => ({ ...j, team })));
    } catch (e) {
      console.log(`List for ${team} failed: ${e.message}`);
    }
  }
  const skip = held();
  let n = 0;
  for (const job of jobs) {
    if (n >= PER_RUN || skip.includes(job.id)) continue;
    const dir = dirOf(job.id);
    if (fs.existsSync(path.join(dir, '.ready'))) continue;
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    n++;
    try {
      const { links } = await hub({ action: 'recordings', id: job.id, team: job.team });
      const parts = [];
      for (let i = 0; i < links.length; i++) {
        const video = path.join(dir, `part-${i + 1}.mp4`);
        const txt = path.join(dir, `part-${i + 1}.txt`);
        // fast path: ffmpeg reads only the audio straight from the link; if that fails, download the file and retry
        try {
          transcribe(links[i], txt);
        } catch {
          await download(links[i], video);
          transcribe(video, txt);
          fs.rmSync(video, { force: true });
        }
        const body = fs.readFileSync(txt, 'utf8').trim();
        if (body) parts.push(`--- Recording part ${i + 1} ---\n${body}`);
        fs.rmSync(txt, { force: true });
      }
      if (!parts.length) throw new Error('The recording has no speech in it.');
      fs.writeFileSync(path.join(dir, 'transcript.txt'), parts.join('\n\n'));
      fs.writeFileSync(path.join(dir, 'job.json'), JSON.stringify(job, null, 1));
      fs.writeFileSync(path.join(dir, '.ready'), '');
      console.log(`Ready: ${job.student} (${job.tm}, ${job.date})`);
    } catch (e) {
      fs.rmSync(dir, { recursive: true, force: true });
      if (e.status === 409) {
        console.log(`Not ready yet: ${job.student}`);
        continue;
      }
      await hub({ action: 'fail', id: job.id, team: job.team, note: e.message }).catch(() => {});
      console.log(`Failed: ${job.student}: ${e.message}`);
    }
  }
  return ready();
}

function next() {
  if (!fs.existsSync(WORK)) return console.log('NOTHING waiting.');
  const id = fs.readdirSync(WORK).find((d) => fs.existsSync(path.join(WORK, d, '.ready')));
  if (!id) return console.log('NOTHING waiting.');
  const job = readJob(id);
  // everything needed to write the report in one print: the job, where to write, and the (already compact) transcript
  const { id: _i, team: _t, ...info } = job;
  console.log(`ID ${id}
WRITE ${path.join(WORK, id, 'report.json')}
${JSON.stringify(info)}
`);
  console.log(fs.readFileSync(path.join(WORK, id, 'transcript.txt'), 'utf8'));
}

const D = (iso) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const T = (hhmm) => {
  const [h, m] = String(hhmm || '').split(':').map(Number);
  return Number.isFinite(h) ? `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` : '';
};
const clean = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);

function compose(job, r) {
  // each point and action may carry a short topic, shown bold and highlighted in the mail (marked **like this** in the text)
  const topical = (topic, body) => {
    const t = clean(topic, 60).replace(/\*/g, '');
    const b = clean(body, 400).replace(/\*\*/g, '');
    return { t, b, mail: t ? `**${t}**${/^[:,.;]/.test(b) ? '' : ': '}${b}` : b, plain: t ? `${t}${/^[:,.;]/.test(b) ? '' : ': '}${b}` : b };
  };
  const points = (r.points || []).map((p) => (typeof p === 'string' ? topical('', p) : topical(p && p.topic, p && p.text))).filter((p) => p.b).slice(0, 8);
  const actions = (r.actions || []).map((a) => ({ ...topical(a.topic, a.action), due: clean(a.due, 40) })).filter((a) => a.b).slice(0, 3);
  if (points.length < 2 || !actions.length) throw new Error('report.json needs at least 2 points and 1 action.');
  const first = job.student.trim().split(/\s+/)[0];
  const subject = `PTM Discussion & Action Plan: ${job.student.replace(/\s+/g, ' ')} (${job.studentId}), ${D(job.date)}`;
  const text = [
    `Subject: ${subject}`,
    '',
    'Hi Team,',
    '',
    `Sharing the summary of ${first}'s PTM held on ${D(job.date)}${job.slot ? ` (${T(job.slot)})` : ''}.${r.stmJoined === true ? ' The STM also attended.' : ''}`,
    '',
    `Student: ${job.student.replace(/\s+/g, ' ')}`,
    `Student ID: ${job.studentId}`,
    ...(job.school ? [`School: ${job.school}`] : []),
    '',
    'Discussion points',
    ...points.map((p, i) => `${i + 1}. ${p.mail}`),
    '',
    `Action plan`,
    ...actions.map((a, i) => `${i + 1}. ${a.mail}${a.due ? ` Due: ${a.due}.` : ''}`),
    '',
    'Regards,',
    job.tm,
    'Tutor Manager, UPRIO',
  ].join('\n');
  const remark = [`Auto from the PTM recording${r.stmJoined === true ? ' (STM attended)' : ''}.`, 'Discussed:', ...points.map((p) => '• ' + p.plain), `Actions:`, ...actions.map((a) => `• ${a.plain}${a.due ? ` (due ${a.due})` : ''}`)].join('\n').slice(0, 2000);
  const check = (r.check || []).map((c) => clean(c, 200)).filter(Boolean).slice(0, 3);
  return { subject, text, remark, check };
}

async function done(id) {
  const dir = dirOf(id);
  const job = readJob(id);
  const r = JSON.parse(fs.readFileSync(path.join(dir, 'report.json'), 'utf8'));
  const out = await hub({ action: 'done', id, team: job.team, ...compose(job, r) });
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`Done: ${job.student}. ${out.mail && out.mail.sent ? 'Mailed to ' + out.mail.to : 'Mail NOT sent: ' + ((out.mail && out.mail.error) || 'unknown')}.${out.remarkKept ? ' The TM had already written a remark, so it was kept.' : ' Saved as the remark.'}`);
}

async function fail(id, why) {
  let team;
  try {
    team = readJob(id).team;
  } catch {}
  const out = await hub({ action: 'fail', id, team, note: why || 'Could not be written up.' });
  fs.rmSync(dirOf(id), { recursive: true, force: true });
  console.log(`Marked failed (${out.tries} tries${out.givenUp ? ', given up' : ''}).`);
}

module.exports = { prepare, compose, WORK };

if (require.main === module) {
  const [cmd, id, ...rest] = process.argv.slice(2);
  const run = cmd === 'prepare' ? prepare().then((n) => console.log(`${n} ready to write up.`)) : cmd === 'next' ? Promise.resolve(next()) : cmd === 'done' ? done(id) : cmd === 'fail' ? fail(id, rest.join(' ')) : Promise.resolve(console.log('Use: prepare | next | done <id> | fail <id> "why"'));
  run.catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
