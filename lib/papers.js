// Paper Analysis jobs: a question paper and an answer sheet uploaded for a student, analysed on the owner's PC
// (tools/papers/worker.js), with the report kept in the hub. Files are stored in small parts under data/papers/,
// which the database layer fetches only when asked (see persist.js), and uploads are deleted once the report is ready.
const fs = require('fs');
const path = require('path');
const { dataDir } = require('./paths');

const FILE = () => path.join(dataDir(), 'paper-jobs.json');
const PART = 3 * 1024 * 1024; // stays under the host's request and reply limit, also as base64
const MAX_FILE = 20 * 1024 * 1024;
const MAX_TOTAL = 40 * 1024 * 1024;
const MAX_FILES = 30;
const MAX_REPORT = 4 * 1024 * 1024;
const KEEP = 60; // older reports are dropped from the hub (the PC keeps a copy of every one)
const STALE_MS = 2 * 3600 * 1000; // a job the PC took and never finished is offered again
const KINDS = { qp: 'question paper', ans: 'answer sheet' };

function load() {
  try {
    return JSON.parse(fs.readFileSync(FILE(), 'utf8'));
  } catch {
    return [];
  }
}
function save(jobs) {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(FILE(), JSON.stringify(jobs));
}
function update(id, fn) {
  const jobs = load();
  const j = jobs.find((x) => x.id === id);
  if (!j) return null;
  fn(j);
  save(jobs);
  return j;
}

function cleanFiles(files) {
  const list = Array.isArray(files) ? files : [];
  if (list.length > MAX_FILES) throw new Error(`Upload at most ${MAX_FILES} files.`);
  let total = 0;
  const out = list.map((f) => {
    const kind = String((f && f.kind) || '');
    const name = String((f && f.name) || '').slice(0, 120);
    const size = Number(f && f.size) || 0;
    const ext = (name.toLowerCase().match(/\.(pdf|jpe?g|png)$/) || [])[1];
    if (!KINDS[kind]) throw new Error('Say which file is the question paper and which is the answer sheet.');
    if (!ext) throw new Error(`${name || 'That file'}: use PDF, JPG or PNG.`);
    if (size <= 0) throw new Error(`${name} is empty.`);
    if (size > MAX_FILE) throw new Error(`${name} is too big (20 MB at most).`);
    total += size;
    return { kind, name, ext: ext === 'jpeg' ? 'jpg' : ext, size, parts: Math.ceil(size / PART) };
  });
  for (const [k, label] of Object.entries(KINDS)) if (!out.some((f) => f.kind === k)) throw new Error(`Add the ${label}.`);
  if (total > MAX_TOTAL) throw new Error('The files are too big together (40 MB at most).');
  return out;
}

const MAGIC = { pdf: [0x25, 0x50, 0x44, 0x46], jpg: [0xff, 0xd8, 0xff], png: [0x89, 0x50, 0x4e, 0x47] };
const looksLike = (ext, buf) => Boolean(MAGIC[ext]) && MAGIC[ext].every((b, i) => buf[i] === b);

const partNames = (id, key, count) => Array.from({ length: count }, (_, i) => `papers/${id}/${key}-${i}`);
function writePart(root, id, key, i, buf) {
  const f = path.join(root, 'papers', id, `${key}-${i}`);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, buf);
}
// the whole file again, or null when a part is missing
function readJoined(root, id, key, count) {
  const out = [];
  for (const rel of partNames(id, key, count)) {
    const f = path.join(root, rel);
    if (!fs.existsSync(f)) return null;
    out.push(fs.readFileSync(f));
  }
  return Buffer.concat(out);
}

const queue = (jobs, now = Date.now()) =>
  jobs.filter((j) => j.status === 'waiting' || (j.status === 'working' && now - Date.parse(j.takenAt) > STALE_MS)).sort((a, b) => a.at.localeCompare(b.at));

const uploadNames = (job) => job.files.flatMap((f, n) => partNames(job.id, 'u' + n, f.parts));
// a corrected report is stored under new names, as a running server keeps the parts it has already fetched
const reportKey = (rev) => 'r' + (rev || '');
const reportNames = (job) => (job.report ? partNames(job.id, reportKey(job.report.rev), job.report.parts) : []);

module.exports = { load, save, update, cleanFiles, looksLike, partNames, writePart, readJoined, queue, uploadNames, reportKey, reportNames, PART, MAX_REPORT, KEEP };
