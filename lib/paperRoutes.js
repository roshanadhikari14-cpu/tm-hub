// Routes for the Paper Analysis tab. /api/papers is for the owner and TMs (a TM only for their own students),
// and for approved members from other teams, who type their student's details and see only their own uploads;
// /api/cron/papers is for the PC that makes the reports, and needs the PC's private key.
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const P = require('./papers');
const { dataDir, teamId, inTeam, MAIN } = require('./paths');
const persist = require('./persist');

// notify(job, pdf) mails the finished report and answers who it went to
// allowed(req) says who may use the tab; teams() lists every team, so the PC also gets the papers of the other teams;
// mailsOff() is true for a paused team: only its finished reports are mailed (notify says to whom), never the failures
module.exports = function paperRoutes(app, { studentAllowed, findStudent, pcKeyOk, ownerName, notify, notifyFailed, allowed = () => true, teams = () => [MAIN], mailsOff = () => false }) {
  // the database keeps another team's files under teams/<id>/
  const stored = (rel) => (teamId() === MAIN ? rel : `teams/${teamId()}/${rel}`);
  const forget = async (names) => {
    for (const rel of names) await persist.forget(stored(rel)).catch(() => {});
  };
  const ensure = async (names) => {
    for (const rel of names) await persist.ensure(stored(rel));
  };
  const staff = (req, res, next) => (['owner', 'tm', 'viewer'].includes(req.role) && allowed(req) ? next() : res.status(403).json({ error: 'Not allowed.' }));
  const lower = (v) => String(v || '').trim().toLowerCase();
  const mine = (req, job) =>
    req.role === 'owner' ||
    (req.role === 'tm' && (job.tm === req.myTm || studentAllowed(req, job.studentId))) ||
    (req.role === 'viewer' && Boolean(req.user) && lower(job.by) === lower(req.user));
  const find = (req, res) => {
    const job = P.load().find((j) => j.id === req.params.id);
    if (job && mine(req, job)) return job;
    res.status(404).json({ error: 'That analysis was not found.' });
    return null;
  };
  const view = (j) => ({
    id: j.id, studentId: j.studentId, student: j.student, grade: j.grade, school: j.school, tm: j.tm, subject: j.subject, test: j.test,
    status: j.status, by: j.by, at: j.at, doneAt: j.doneAt || '', note: j.note || '', files: j.files.length, mail: j.mail || null,
    failKind: j.status === 'failed' ? j.failKind || 'analysis' : '', failMail: j.status === 'failed' ? j.failMail || null : null,
    report: j.report ? { score: j.report.score, max: j.report.max, name: j.report.name, estimated: j.report.estimated } : null,
  });
  const text = (v, n) => String(v || '').trim().slice(0, n);
  const notes = (v) => (Array.isArray(v) ? v : []).map((x) => text(x, 300)).filter(Boolean).slice(0, 10); // marks to verify, for the mail

  // Every failure (upload or analysis) is shown on the portal and mailed to the TM with the STM in To, once per reason.
  // kind 'upload': the files did not arrive (the TM must upload again); 'analysis': the PC could not make the report.
  async function markFailed(id, note, kind) {
    const before = P.load().find((j) => j.id === id);
    if (!before) return null;
    P.update(id, (j) => Object.assign(j, { status: 'failed', note, failKind: kind }));
    if (kind === 'upload') await forget(P.uploadNames(before)); // half-uploaded files are of no use
    let mail = before.failMail && before.failMail.sent && before.failMail.note === note ? before.failMail : null;
    if (!mail && notifyFailed && !mailsOff()) {
      await persist.push();
      try {
        mail = { sent: true, note, to: await notifyFailed(P.load().find((j) => j.id === id)), at: new Date().toISOString() };
      } catch (e) {
        mail = { sent: false, note, error: String(e.message || e).slice(0, 200) };
      }
      P.update(id, (j) => Object.assign(j, { failMail: mail }));
    }
    return mail;
  }
  const STOPPED = 'The upload stopped before it finished (the page was closed or the internet dropped).';
  // uploads left unfinished for an hour count as failed (shown and mailed), not quietly cleared
  async function sweep() {
    const age = (j) => Date.now() - Date.parse(j.at);
    // older than 3 days (left before this rule): cleared quietly, as before
    const dead = P.load().filter((j) => j.status === 'uploading' && age(j) > 3 * 86400000);
    if (dead.length) {
      for (const d of dead) await forget(P.uploadNames(d));
      P.save(P.load().filter((j) => !dead.some((d) => d.id === j.id)));
    }
    const old = P.load().filter((j) => j.status === 'uploading' && age(j) > 3600000);
    for (const j of old) await markFailed(j.id, STOPPED, 'upload').catch(() => {});
  }

  app.get('/api/papers', staff, async (req, res) => {
    await sweep().catch(() => {});
    res.json({ partSize: P.PART, mails: !mailsOff(), jobs: P.load().filter((j) => j.status !== 'uploading' && mine(req, j)).sort((a, b) => b.at.localeCompare(a.at)).map(view) });
  });

  // files refused before anything was saved (too big, too many, wrong type): one failed row per student, test and reason an hour
  async function uploadRefused(req, s, b, note) {
    const test = text(b.test, 80);
    const twin = P.load().find((j) => j.status === 'failed' && j.studentId === s.id && j.student === s.name && j.test === test && j.note === note && Date.now() - Date.parse(j.at) < 3600000);
    if (twin) return;
    const job = {
      id: 'p' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
      studentId: s.id, student: s.name, grade: s.grade || '', school: s.school || '', tm: s.tm || req.myTm || '',
      subject: text(b.subject, 40) || 'Maths', test, files: [], status: 'uploading', by: req.user || ownerName(), at: new Date().toISOString(),
    };
    P.save([...P.load(), job]);
    await markFailed(job.id, note, 'upload').catch(() => {});
  }

  app.post('/api/papers', staff, async (req, res) => {
    try {
      const b = req.body || {};
      let s;
      if (req.role === 'viewer') {
        // members from other teams: their students are not in this hub, so they type the details
        const name = text(b.studentName, 80);
        const grade = text(b.grade, 4).replace(/[^0-9]/g, '');
        if (!name) return res.status(400).json({ error: "Write the student's name." });
        if (!(Number(grade) >= 1 && Number(grade) <= 12)) return res.status(400).json({ error: 'Write the class, 1 to 12.' });
        s = { id: Number(String(b.studentId || '').replace(/[^0-9]/g, '')) || 0, name, grade, school: text(b.school, 80), tm: '' };
      } else {
        s = findStudent(b.studentId);
        if (!s || !studentAllowed(req, s.id)) return res.status(400).json({ error: 'Choose one of your students from the list.' });
      }
      let files;
      try {
        files = P.cleanFiles(b.files);
      } catch (e) {
        await uploadRefused(req, s, b, e.message);
        throw e;
      }
      const job = {
        id: 'p' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
        studentId: s.id, student: s.name, grade: s.grade || '', school: s.school || '', tm: s.tm || req.myTm || '',
        subject: text(b.subject, 40) || 'Maths', test: text(b.test, 80), files, status: 'uploading',
        by: req.user || ownerName(), at: new Date().toISOString(),
      };
      await sweep().catch(() => {});
      P.save([...P.load(), job]);
      res.json({ id: job.id, partSize: P.PART, files: files.map((f) => ({ parts: f.parts })) });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  app.put('/api/papers/:id/file/:n/part/:i', staff, express.raw({ type: 'application/octet-stream', limit: P.PART + 1024 }), (req, res) => {
    const job = find(req, res);
    if (!job) return;
    const n = Number(req.params.n);
    const i = Number(req.params.i);
    const f = job.files[n];
    if (job.status !== 'uploading' || !f || !(i >= 0 && i < f.parts) || !Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'That upload cannot be saved.' });
    P.writePart(dataDir(), job.id, 'u' + n, i, req.body);
    res.json({ ok: true });
  });

  app.post('/api/papers/:id/submit', staff, async (req, res) => {
    const job = find(req, res);
    if (!job) return;
    try {
      await ensure(P.uploadNames(job));
      for (const [n, f] of job.files.entries()) {
        const buf = P.readJoined(dataDir(), job.id, 'u' + n, f.parts);
        if (!buf || buf.length !== f.size) throw new Error(`${f.name} did not upload completely. Please try again.`);
        if (!P.looksLike(f.ext, buf)) throw new Error(`${f.name} is not a real ${f.ext.toUpperCase()} file.`);
      }
      P.update(job.id, (j) => {
        j.status = 'waiting';
        j.note = '';
      });
      res.json({ ok: true });
    } catch (e) {
      if (job.status === 'uploading') await markFailed(job.id, text(e.message, 300), 'upload').catch(() => {});
      res.status(400).json({ error: e.message });
    }
  });

  // the browser reports an upload that stopped part-way (a file part was refused or the internet dropped)
  app.post('/api/papers/:id/upload-failed', staff, async (req, res) => {
    const job = find(req, res);
    if (!job) return;
    if (job.status !== 'uploading') return res.json({ ok: true });
    const mail = await markFailed(job.id, text((req.body || {}).reason, 300) || STOPPED, 'upload');
    res.json({ ok: true, mail });
  });

  app.post('/api/papers/:id/retry', staff, (req, res) => {
    const job = find(req, res);
    if (!job) return;
    if (job.status !== 'failed') return res.status(400).json({ error: 'Only a failed analysis can be tried again.' });
    if (job.failKind === 'upload' || !job.files.length) return res.status(400).json({ error: 'The files did not upload. Please upload the question paper and answer sheet again.' });
    P.update(job.id, (j) => {
      j.status = 'waiting';
      j.note = '';
      delete j.failKind;
    });
    res.json({ ok: true });
  });

  app.delete('/api/papers/:id', staff, async (req, res) => {
    const job = find(req, res);
    if (!job) return;
    await forget([...P.uploadNames(job), ...P.reportNames(job)]);
    P.save(P.load().filter((j) => j.id !== job.id));
    res.json({ ok: true });
  });

  app.get('/api/papers/:id/report', staff, async (req, res) => {
    const job = find(req, res);
    if (!job) return;
    if (job.status !== 'ready' || !job.report) return res.status(404).json({ error: 'The report is not ready yet.' });
    try {
      await ensure(P.reportNames(job));
    } catch (e) {
      return res.status(503).json({ error: e.message });
    }
    const buf = P.readJoined(dataDir(), job.id, P.reportKey(job.report.rev), job.report.parts);
    if (!buf) return res.status(404).json({ error: 'The report file is missing.' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${req.query.dl ? 'attachment' : 'inline'}; filename="${job.report.name.replace(/[^\w .-]/g, '')}"`);
    res.send(buf);
  });

  // ---------- the PC that makes the reports ----------
  const forPc = async (req, res) => {
    const b = req.pc;
    try {
      if (b.action === 'list') {
        const waiting = teams().flatMap((id) => inTeam(id, () => P.queue(P.load())));
        return res.json({ jobs: waiting.map((j) => ({ id: j.id, student: j.student, grade: j.grade, school: j.school, subject: j.subject, test: j.test, at: j.at, files: j.files })) });
      }
      const job = P.load().find((j) => j.id === b.id);
      if (!job) return res.status(404).json({ error: 'No such job.' });
      // a finished report remade on the PC (from its saved copy) reads the job details first
      if (b.action === 'get') return res.json({ job: { id: job.id, student: job.student, grade: job.grade, school: job.school, subject: job.subject, test: job.test, at: job.at, status: job.status } });
      if (b.action === 'take') {
        if (!P.queue([job]).length) return res.status(409).json({ error: 'That job is not waiting.' });
        P.update(job.id, (j) => Object.assign(j, { status: 'working', takenAt: new Date().toISOString() }));
        return res.json({ ok: true });
      }
      if (b.action === 'done' && job.status === 'ready') return res.json({ ok: true, mail: job.mail || null }); // sent again after a lost reply
      // a finished report that was wrong is swapped for a corrected one; nothing is mailed
      if (b.action === 'replace-part' || b.action === 'replace') {
        if (job.status !== 'ready' || !job.report) return res.status(409).json({ error: 'Only a finished report can be replaced.' });
        const rev = (job.report.rev || 0) + 1;
        const key = P.reportKey(rev);
        if (b.action === 'replace-part') {
          const buf = Buffer.from(String(b.data || ''), 'base64');
          if (!(b.i >= 0 && b.i < 2) || !buf.length || buf.length > P.PART) return res.status(400).json({ error: 'Bad report part.' });
          P.writePart(dataDir(), job.id, key, b.i, buf);
          return res.json({ ok: true });
        }
        const parts = Number(b.parts);
        if (!(parts >= 1 && parts <= 2)) return res.status(400).json({ error: 'Bad report.' });
        await ensure(P.partNames(job.id, key, parts));
        const buf = P.readJoined(dataDir(), job.id, key, parts);
        if (!buf || buf.length !== b.bytes || buf.length > P.MAX_REPORT || !P.looksLike('pdf', buf)) return res.status(400).json({ error: 'The report did not arrive complete.' });
        const old = P.reportNames(job);
        P.update(job.id, (j) => {
          j.report = { parts, rev, bytes: buf.length, name: text(b.name, 120) || j.report.name, score: Number(b.score), max: Number(b.max), estimated: Boolean(b.estimated), verify: b.verify === undefined ? j.report.verify : notes(b.verify), parent: b.parent === undefined ? j.report.parent : notes(b.parent).slice(0, 4) }; // a change of layout alone keeps the notes
        });
        await forget(old);
        // resend: the TM gets the corrected report by mail again
        let mail = null;
        if (b.resend && notify) {
          await persist.push();
          try {
            mail = { sent: true, to: await notify(P.load().find((j) => j.id === job.id), buf), at: new Date().toISOString(), resent: true };
          } catch (e) {
            mail = { sent: false, error: String(e.message || e).slice(0, 200), resent: true };
          }
          P.update(job.id, (j) => Object.assign(j, { mail }));
        }
        return res.json({ ok: true, mail });
      }
      // the same report mailed once more, with the points for the parent added or changed
      if (b.action === 'remail') {
        if (job.status !== 'ready' || !job.report || !notify) return res.status(409).json({ error: 'Only a finished report can be mailed again.' });
        await ensure(P.reportNames(job));
        const buf = P.readJoined(dataDir(), job.id, P.reportKey(job.report.rev), job.report.parts);
        if (!buf) return res.status(404).json({ error: 'The report file is missing.' });
        P.update(job.id, (j) => {
          j.report.parent = notes(b.parent).slice(0, 4);
        });
        await persist.push();
        let mail;
        try {
          mail = { sent: true, to: await notify(P.load().find((j) => j.id === job.id), buf), at: new Date().toISOString(), resent: true };
        } catch (e) {
          mail = { sent: false, error: String(e.message || e).slice(0, 200), resent: true };
        }
        P.update(job.id, (j) => Object.assign(j, { mail }));
        return res.json({ ok: true, mail });
      }
      // a failed job may be failed again (to send the TM a mail that was missed); the mail goes once per reason
      if (job.status !== 'working' && !(b.action === 'fail' && job.status === 'failed')) return res.status(409).json({ error: 'Take the job first.' });
      if (b.action === 'part') {
        const f = job.files[b.n];
        if (!f || !(b.i >= 0 && b.i < f.parts)) return res.status(404).json({ error: 'No such part.' });
        const rel = `papers/${job.id}/u${b.n}-${b.i}`;
        await persist.ensure(stored(rel));
        return res.json({ data: fs.readFileSync(path.join(dataDir(), rel)).toString('base64') });
      }
      if (b.action === 'report-part') {
        const buf = Buffer.from(String(b.data || ''), 'base64');
        if (!(b.i >= 0 && b.i < 2) || !buf.length || buf.length > P.PART) return res.status(400).json({ error: 'Bad report part.' });
        P.writePart(dataDir(), job.id, 'r', b.i, buf);
        return res.json({ ok: true });
      }
      if (b.action === 'done') {
        const parts = Number(b.parts);
        if (!(parts >= 1 && parts <= 2)) return res.status(400).json({ error: 'Bad report.' });
        await ensure(P.partNames(job.id, 'r', parts));
        const buf = P.readJoined(dataDir(), job.id, 'r', parts);
        if (!buf || buf.length !== b.bytes || buf.length > P.MAX_REPORT || !P.looksLike('pdf', buf)) return res.status(400).json({ error: 'The report did not arrive complete.' });
        await forget(P.uploadNames(job)); // the question paper and answer sheet are not kept
        P.update(job.id, (j) => {
          Object.assign(j, { status: 'ready', doneAt: new Date().toISOString(), note: '' });
          j.report = { parts, bytes: buf.length, name: text(b.name, 120) || 'Paper analysis.pdf', score: Number(b.score), max: Number(b.max), estimated: Boolean(b.estimated), verify: notes(b.verify), parent: notes(b.parent).slice(0, 4) };
        });
        const ready = P.load().filter((j) => j.status === 'ready').sort((x, y) => y.doneAt.localeCompare(x.doneAt));
        for (const old of ready.slice(P.KEEP)) await forget(P.reportNames(old));
        const drop = new Set(ready.slice(P.KEEP).map((j) => j.id));
        if (drop.size) P.save(P.load().filter((j) => !drop.has(j.id)));
        let mail = null;
        if (notify) {
          // saved as ready before sending, so a repeated call can never send it twice
          await persist.push();
          try {
            mail = { sent: true, to: await notify(P.load().find((j) => j.id === job.id), buf), at: new Date().toISOString() };
          } catch (e) {
            mail = { sent: false, error: String(e.message || e).slice(0, 200) };
          }
          P.update(job.id, (j) => Object.assign(j, { mail }));
        }
        return res.json({ ok: true, mail });
      }
      if (b.action === 'fail') {
        const mail = await markFailed(job.id, text(b.note, 300) || 'It could not be analysed.', 'analysis');
        return res.json({ ok: true, mail });
      }
      res.status(400).json({ error: 'Unknown action.' });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  };
  app.post('/api/cron/papers', express.text({ type: 'text/plain', limit: '5mb' }), (req, res) => {
    try {
      req.pc = JSON.parse(typeof req.body === 'string' ? req.body : '');
    } catch {}
    if (!req.pc) return res.status(400).json({ error: 'Send JSON as text.' });
    if (!pcKeyOk(req.pc.key)) return res.status(403).json({ error: 'Wrong key.' });
    // everything about one paper happens in the team it was uploaded in
    const home = teams().find((id) => inTeam(id, () => P.load().some((j) => j.id === req.pc.id))) || MAIN;
    return inTeam(home, () => forPc(req, res));
  });
};
