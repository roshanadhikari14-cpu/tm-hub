// Vercel build step: adds ?v=<content hash> to every script and stylesheet in public/index.html, so browsers can keep
// those files for a year (vercel.json) and still fetch a new copy the moment one changes. The repo copy stays untouched
// locally; only the deployed copy is stamped.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const PUB = path.join(__dirname, '..', 'public');
const file = path.join(PUB, 'index.html');
const html = fs.readFileSync(file, 'utf8').replace(/(src|href)="([\w.-]+\.(?:js|css))(?:\?v=[\w]+)?"/g, (m, attr, name) => {
  const full = path.join(PUB, name);
  if (!fs.existsSync(full)) return m;
  const v = crypto.createHash('md5').update(fs.readFileSync(full)).digest('hex').slice(0, 10);
  return `${attr}="${name}?v=${v}"`;
});
fs.writeFileSync(file, html);
console.log('stamped', (html.match(/\?v=/g) || []).length, 'files');
