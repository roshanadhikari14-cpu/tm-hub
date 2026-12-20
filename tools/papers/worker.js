// Paper Analysis, the PC side. Claude runs these (see ANALYSE.md):
//   node tools/papers/worker.js next            take the oldest waiting job and turn its files into page images
//   node tools/papers/worker.js rotate <id> <page> <90|180|270>   turn a sideways page clockwise
//   node tools/papers/worker.js preview <id>    check analysis.json, build the report and page pictures to look over
//   node tools/papers/worker.js publish <id>    build, send to the hub, keep a copy, delete the working files
//   node tools/papers/worker.js fail <id> "why" tell the TM it could not be done
//   node tools/papers/worker.js redo <id>       remake a finished report from its saved copy (replaced on the hub, mailed again unless 'quiet')
//   node tools/papers/worker.js pages <id>      (testing) make page images from paper-work/<id>/job.json + files/
// Working files are kept outside the repository, in ../paper-work.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const puppeteer = require('puppeteer-core');
const R = require('../../lib/paperReport');
const { PART, MAX_REPORT } = require('../../lib/papers');
const { held } = require('./watch');

const ROOT = path.join(__dirname, '..', '..');
const WORK = path.join(ROOT, '..', 'paper-work');
const COPIES = path.join(ROOT, '..', 'Backups', 'Paper reports');
const HUB = 'https://tm-task-mailer.vercel.app';

const dirOf = (id) => {
  if (!/^[a-z0-9-]+$/i.test(String(id || ''))) throw new Error('Give the job id.');
  return path.join(WORK, id);
};
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

async function hub(body) {
  const key = fs.readFileSync(path.join(ROOT, 'tools', 'vantage', '.key'), 'utf8').trim();
  let last;
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(HUB + '/api/cron/papers', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ key, ...body }), signal: AbortSignal.timeout(90000) });
      const j = await res.json().catch(() => ({}));
      if (res.ok) return j;
      last = new Error(`Hub: ${j.error || 'HTTP ' + res.status}`);
      if (res.status < 500) break;
    } catch (e) {
      last = e;
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
  throw last;
}

async function withChrome(fn) {
  const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
  if (!exe) throw new Error('No Chrome or Edge found.');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'papers-'));
  const browser = await puppeteer.launch({ executablePath: exe, headless: true, userDataDir: profile, protocolTimeout: 600000, args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions'] });
  try {
    return await fn(browser);
  } finally {
    await browser.close().catch(() => {});
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
  }
}

// a page on this PC only, so the PDF reader and the pictures can be loaded by the hidden browser
async function withServer(dir, fn) {
  const pdfjs = path.dirname(require.resolve('pdfjs-dist/package.json', { paths: [ROOT] }));
  const types = { '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.html': 'text/html', '.jpg': 'image/jpeg', '.png': 'image/png', '.pdf': 'application/pdf' };
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    const [base, rel] = url.startsWith('/lib/') ? [pdfjs, url.slice(5)] : url.startsWith('/job/') ? [dir, url.slice(5)] : [null, ''];
    const file = base && path.join(base, path.normalize(rel));
    if (url === '/') return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><title>pages</title>');
    if (!file || !file.startsWith(base) || !fs.existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    return await withChrome(async (browser) => {
      const page = await browser.newPage();
      await page.goto(`http://127.0.0.1:${server.address().port}/`);
      return fn(page);
    });
  } finally {
    server.close();
  }
}

const saveDataUrl = (file, url) => fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));

// every page of every upload as qp-01.jpg, ans-01.jpg ... (photos are turned the right way up)
async function makePages(dir) {
  const job = readJson(path.join(dir, 'job.json'));
  const out = path.join(dir, 'pages');
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const count = {};
  const pages = [];
  const add = (kind, url) => {
    count[kind] = (count[kind] || 0) + 1;
    if (pages.length >= 60) throw new Error('More than 60 pages. Upload only the question paper and the answer sheet.');
    const name = `${kind}-${String(count[kind]).padStart(2, '0')}`;
    saveDataUrl(path.join(out, name + '.jpg'), url);
    pages.push(name);
  };
  await withServer(dir, async (page) => {
    for (const [n, f] of job.files.entries()) {
      const src = `/job/files/${n}.${f.ext}`;
      if (f.ext === 'pdf') {
        const total = await page.evaluate(async (src) => {
          const pdfjs = await import('/lib/legacy/build/pdf.mjs');
          pdfjs.GlobalWorkerOptions.workerSrc = '/lib/legacy/build/pdf.worker.mjs';
          window.__doc = await pdfjs.getDocument({ url: src, wasmUrl: '/lib/wasm/', cMapUrl: '/lib/cmaps/', cMapPacked: true, standardFontDataUrl: '/lib/standard_fonts/' }).promise;
          return window.__doc.numPages;
        }, src);
        for (let p = 1; p <= total; p++) {
          add(f.kind, await page.evaluate(async (p) => {
            const pg = await window.__doc.getPage(p);
            const base = pg.getViewport({ scale: 1 });
            const viewport = pg.getViewport({ scale: 2000 / Math.max(base.width, base.height) });
            const c = Object.assign(document.createElement('canvas'), { width: Math.round(viewport.width), height: Math.round(viewport.height) });
            await pg.render({ canvas: c, canvasContext: c.getContext('2d'), viewport }).promise;
            return c.toDataURL('image/jpeg', 0.85);
          }, p));
        }
      } else {
        add(f.kind, await page.evaluate(async (src) => {
          const bmp = await createImageBitmap(await (await fetch(src)).blob(), { imageOrientation: 'from-image' });
          const s = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
          const c = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * s), height: Math.round(bmp.height * s) });
          c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
          return c.toDataURL('image/jpeg', 0.85);
        }, src));
      }
    }
  });
  fs.writeFileSync(path.join(dir, 'pages.json'), JSON.stringify(pages));
  return pages;
}

// turns one page image clockwise, so photos taken sideways can be read and cropped
async function rotatePage(dir, name, degrees) {
  if (!readJson(path.join(dir, 'pages.json')).includes(name)) throw new Error('No such page: ' + name);
  if (![90, 180, 270].includes(degrees)) throw new Error('Turn by 90, 180 or 270.');
  await withServer(dir, async (page) => {
    saveDataUrl(path.join(dir, 'pages', name + '.jpg'), await page.evaluate(async ({ src, degrees }) => {
      const bmp = await createImageBitmap(await (await fetch(src)).blob());
      const side = degrees !== 180;
      const c = Object.assign(document.createElement('canvas'), { width: side ? bmp.height : bmp.width, height: side ? bmp.width : bmp.height });
      const g = c.getContext('2d');
      g.translate(c.width / 2, c.height / 2);
      g.rotate((degrees * Math.PI) / 180);
      g.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
      return c.toDataURL('image/jpeg', 0.9);
    }, { src: `/job/pages/${name}.jpg`, degrees }));
  });
}

async function cropAll(dir, a, width, quality) {
  const crops = {};
  await withServer(dir, async (page) => {
    for (const q of a.questions) {
      for (const c of q.answer || []) {
        crops[R.cropKey(c)] = await page.evaluate(async ({ src, box, width, quality }) => {
          const bmp = await createImageBitmap(await (await fetch(src)).blob());
          const [x0, y0, x1, y1] = box;
          const w = (x1 - x0) * bmp.width;
          const h = (y1 - y0) * bmp.height;
          const s = Math.min(1, width / w);
          const cv = Object.assign(document.createElement('canvas'), { width: Math.round(w * s), height: Math.round(h * s) });
          cv.getContext('2d').drawImage(bmp, x0 * bmp.width, y0 * bmp.height, w, h, 0, 0, cv.width, cv.height);
          return cv.toDataURL('image/jpeg', quality);
        }, { src: `/job/pages/${c.page}.jpg`, box: c.box, width, quality });
      }
    }
  });
  return crops;
}

async function build(id, pictures) {
  const dir = dirOf(id);
  const job = readJson(path.join(dir, 'job.json'));
  const pages = readJson(path.join(dir, 'pages.json'));
  const a = readJson(path.join(dir, 'analysis.json'));
  const problems = R.validate(a, pages);
  if (problems.length) throw new Error('analysis.json needs fixing:\n- ' + problems.join('\n- '));
  const today = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
  const tight = [];
  for (const [width, quality] of [[900, 0.72], [700, 0.6], [550, 0.5]]) {
    const html = R.html(a, job, await cropAll(dir, a, width, quality), today);
    const pdf = await withChrome(async (browser) => {
      const page = await browser.newPage();
      await page.setViewport({ width: 1123, height: 1123 });
      await page.setContent(html, { waitUntil: 'networkidle0', timeout: 60000 });
      await page.evaluate(() => Promise.all(['16px Kalam', '700 16px Kalam', '12px Inter'].map((f) => document.fonts.load(f))));
      // shrink each handwritten solution to its panel, then rule the paper at the same size
      const scales = await page.evaluate(() => [...document.querySelectorAll('.paper')].map((p) => {
        const f = p.querySelector('.fit');
        const s = Math.min(1, (p.clientWidth - 8) / f.offsetWidth, (p.clientHeight - 6) / f.offsetHeight);
        f.style.zoom = s;
        for (let y = 30 * s; y < p.clientHeight; y += 30 * s) p.insertAdjacentHTML('afterbegin', `<div class="rule" style="top:${y - 1}px"></div>`);
        p.insertAdjacentHTML('afterbegin', `<div class="margin" style="left:${104 * s}px"></div>`);
        return { q: f.querySelector('.no').textContent, s: Math.round(s * 100) / 100 };
      }));
      tight.length = 0;
      tight.push(...scales.filter((x) => x.s < 0.7).map((x) => x.q));
      // things that run off their page
      const over = await page.evaluate(() => [...document.querySelectorAll('section')].map((s, i) => {
        const foot = s.querySelector('footer').getBoundingClientRect().top;
        return [...s.children].some((c) => c.tagName !== 'FOOTER' && c.getBoundingClientRect().bottom > foot + 2) ? i + 1 : 0;
      }).filter(Boolean));
      if (over.length) tight.push(...over.map((n) => `page ${n} runs over`));
      if (pictures) {
        const out = path.join(dir, 'preview');
        fs.rmSync(out, { recursive: true, force: true });
        fs.mkdirSync(out, { recursive: true });
        const sections = await page.$$('section');
        for (const [i, s] of sections.entries()) await s.screenshot({ path: path.join(out, `p-${String(i + 1).padStart(2, '0')}.png`) });
      }
      const file = Buffer.from(await page.pdf({ printBackground: true, preferCSSPageSize: true }));
      if (pictures) try {
        // one overview picture of every page, so a check needs one image instead of one per page
        const out = path.join(dir, 'preview');
        const shots = fs.readdirSync(out).filter((f) => /^p-\d+\.png$/.test(f)).sort();
        const cells = shots.map((f) => `<figure><img src="data:image/png;base64,${fs.readFileSync(path.join(out, f)).toString('base64')}"><figcaption>${f.slice(2, 4)}</figcaption></figure>`).join('');
        await page.setViewport({ width: 1500, height: 800 });
        await page.setContent(`<style>body{margin:0;background:#fff;font:600 14px sans-serif}main{display:grid;grid-template-columns:repeat(5,1fr);gap:6px;padding:6px}figure{margin:0;border:1px solid #ccc}img{width:100%;display:block}figcaption{text-align:center;padding:2px}</style><main>${cells}</main>`, { waitUntil: 'load' });
        await page.screenshot({ path: path.join(out, 'sheet.png'), fullPage: true });
      } catch (e) {
        console.log('(No overview picture: ' + e.message + '. Read the single pages instead.)');
      }
      return file;
    });
    if (pdf.length <= MAX_REPORT) {
      fs.writeFileSync(path.join(dir, 'report.pdf'), pdf);
      return { dir, job, a, pdf, tight };
    }
  }
  throw new Error('The report is too big even with smaller pictures. Use tighter answer boxes.');
}

const fileName = (job, a) => `${job.student} - ${a.subject} ${a.test} - Paper analysis.pdf`.replace(/[^\w .-]/g, '').replace(/\s+/g, ' ');

async function main() {
  const [cmd, id, note, turn] = process.argv.slice(2);
  if (cmd === 'next') {
    const skip = held(); // waiting for the owner to check
    const jobs = (await hub({ action: 'list' })).jobs.filter((j) => !skip.includes(j.id));
    if (!jobs.length) return console.log('NOTHING waiting.');
    const job = jobs[0];
    await hub({ action: 'take', id: job.id });
    const dir = dirOf(job.id);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(path.join(dir, 'files'), { recursive: true });
    for (const [n, f] of job.files.entries()) {
      const parts = [];
      for (let i = 0; i < f.parts; i++) parts.push(Buffer.from((await hub({ action: 'part', id: job.id, n, i })).data, 'base64'));
      fs.writeFileSync(path.join(dir, 'files', `${n}.${f.ext}`), Buffer.concat(parts));
    }
    fs.writeFileSync(path.join(dir, 'job.json'), JSON.stringify(job, null, 2));
    try {
      const pages = await makePages(dir);
      console.log(JSON.stringify({ id: job.id, student: job.student, grade: job.grade, subject: job.subject, test: job.test, pages: pages.map((p) => path.join(dir, 'pages', p + '.jpg')), write: path.join(dir, 'analysis.json'), moreWaiting: jobs.length - 1 }, null, 2));
    } catch (e) {
      await hub({ action: 'fail', id: job.id, note: 'The files could not be opened: ' + e.message.slice(0, 200) });
      throw e;
    }
  } else if (cmd === 'redo') {
    // the uploaded photos are deleted once a report is made; the saved copy of the report still has every question,
    // the student's handwriting for each answer and the marks, so it is the source for the remade report
    const { job } = await hub({ action: 'get', id });
    if (job.status !== 'ready') throw new Error('Only a finished report can be made again.');
    const copy = fs.readdirSync(COPIES).find((f) => f.startsWith(job.id + ' ') && f.endsWith('.pdf'));
    if (!copy) throw new Error('No saved copy of this report on this PC.');
    const dir = dirOf(job.id);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(path.join(dir, 'files'), { recursive: true });
    fs.copyFileSync(path.join(COPIES, copy), path.join(dir, 'files', '0.pdf'));
    fs.writeFileSync(path.join(dir, 'job.json'), JSON.stringify({ ...job, files: [{ kind: 'ans', name: copy, ext: 'pdf' }], redo: true, quiet: note === 'quiet' }, null, 2));
    const pages = await makePages(dir);
    console.log(JSON.stringify({ id: job.id, student: job.student, grade: job.grade, subject: job.subject, test: job.test, redo: true, source: 'the earlier report: take the questions, marks and the student’s handwritten answers (box the answer pictures on these pages) from it', pages: pages.map((p) => path.join(dir, 'pages', p + '.jpg')), write: path.join(dir, 'analysis.json') }, null, 2));
  } else if (cmd === 'pages') {
    console.log((await makePages(dirOf(id))).join('\n'));
  } else if (cmd === 'rotate') {
    await rotatePage(dirOf(id), note, Number(turn));
    console.log(`Turned ${note} by ${turn} degrees. Read it again.`);
  } else if (cmd === 'preview') {
    const out = await build(id, true);
    console.log(`Report: ${path.join(out.dir, 'report.pdf')} (${Math.round(out.pdf.length / 1024)} KB)\nOverview of all pages: ${path.join(out.dir, 'preview', 'sheet.png')} (single pages p-NN.png in the same folder)`);
    if (out.tight.length) console.log('Hard to read, shorten these: ' + out.tight.join(', '));
  } else if (cmd === 'publish') {
    const { dir, job, a, pdf } = await build(id, false);
    const parts = Math.ceil(pdf.length / PART);
    const s = R.stats(a);
    const name = fileName(job, a);
    // a remade report replaces the finished one and is mailed again
    const [partAction, endAction] = job.redo ? ['replace-part', 'replace'] : ['report-part', 'done'];
    for (let i = 0; i < parts; i++) await hub({ action: partAction, id: job.id, i, data: pdf.subarray(i * PART, (i + 1) * PART).toString('base64') });
    const end = await hub({ action: endAction, id: job.id, parts, bytes: pdf.length, name, score: s.got, max: s.max, estimated: a.marksFrom === 'estimated', resend: Boolean(job.redo && !job.quiet) });
    if (job.redo) console.log('Mail: ' + JSON.stringify((end && end.mail) || null));
    fs.mkdirSync(COPIES, { recursive: true });
    if (job.redo) for (const f of fs.readdirSync(COPIES)) if (f.startsWith(job.id + ' ')) fs.renameSync(path.join(COPIES, f), path.join(COPIES, 'old ' + f));
    fs.writeFileSync(path.join(COPIES, `${job.id} ${name}`), pdf);
    fs.rmSync(dir, { recursive: true, force: true }); // the question paper and answer sheet are not kept
    console.log(`${job.redo ? (job.quiet ? 'Replaced' : 'Replaced and mailed again') : 'Published'}: ${job.student}, ${s.got}/${s.max}.`);
  } else if (cmd === 'fail') {
    const dir = dirOf(id);
    await hub({ action: 'fail', id, note: String(note || '') });
    fs.rmSync(dir, { recursive: true, force: true });
    console.log('Marked as failed.');
  } else {
    console.log('Use: next | rotate <id> <page> <90|180|270> | preview <id> | publish <id> | fail <id> "why" | pages <id>');
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
