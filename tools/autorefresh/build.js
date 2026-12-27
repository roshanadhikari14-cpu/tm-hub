// Builds the extension into tools/autorefresh/dist (gitignored): copies the code and the two Vantage
// scripts, and writes config.js with the private key from tools/vantage/.key. Run: node tools/autorefresh/build.js
// Then in Chrome: chrome://extensions → Developer mode → Load unpacked → pick the dist folder.
const fs = require('fs');
const path = require('path');
const here = __dirname;
const dist = path.join(here, 'dist');
const key = fs.readFileSync(path.join(here, '..', 'vantage', '.key'), 'utf8').trim();
if (!key) throw new Error('tools/vantage/.key is empty');
fs.mkdirSync(dist, { recursive: true });
for (const f of ['manifest.json', 'background.js', 'popup.html', 'popup.js', 'gmail.js']) fs.copyFileSync(path.join(here, f), path.join(dist, f));
for (const f of ['scrape.js', 'tutors.js']) fs.copyFileSync(path.join(here, '..', 'vantage', f), path.join(dist, f));
fs.writeFileSync(path.join(dist, 'config.js'), `self.TMHUB_KEY = ${JSON.stringify(key)};\n`);
// a plain 48px navy square, as a real PNG, for the notification icon
const zlib = require('zlib');
const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const W = 48, ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(W, 4); ihdr[8] = 8; ihdr[9] = 2;
const raw = Buffer.concat(Array.from({ length: W }, () => Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: W }, () => [31, 56, 100]).flat())])));
fs.writeFileSync(path.join(dist, 'icon.png'), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
console.log('Built ' + dist);
