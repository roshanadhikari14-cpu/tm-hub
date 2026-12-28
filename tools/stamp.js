// Vercel build step: adds ?v=<content hash> to every script and stylesheet in public/index.html, so browsers can use
// their saved copy at once (vercel.json) and still fetch a new one the moment a file changes. Not "immutable": a page opened
// while a deploy goes live can save the old file under the new name, and the check in the background puts that right. The repo copy stays untouched
// locally; only the deployed copy is stamped.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const PUB = path.join(__dirname, '..', 'public');
const file = path.join(PUB, 'index.html');
// The stylesheets are joined, in their order, into one file: one trip to the server before the page can be drawn, not eight.
function joinCss(html) {
  const links = [...html.matchAll(/<link rel="stylesheet" href="([\w.-]+\.css)(?:\?v=\w+)?">\r?\n/g)];
  if (links.length < 2) return html;
  fs.writeFileSync(path.join(PUB, 'all.css'), links.map((m) => `/* ${m[1]} */\n` + fs.readFileSync(path.join(PUB, m[1]), 'utf8').replace(/^\uFEFF/, '')).join('\n'));
  links.forEach((m, i) => (html = html.replace(m[0], i ? '' : '<link rel="stylesheet" href="all.css">\n')));
  return html;
}
const html = joinCss(fs.readFileSync(file, 'utf8')).replace(/(src|href)="([\w.-]+\.(?:js|css))(?:\?v=[\w]+)?"/g, (m, attr, name) => {
  const full = path.join(PUB, name);
  if (!fs.existsSync(full)) return m;
  const v = crypto.createHash('md5').update(fs.readFileSync(full)).digest('hex').slice(0, 10);
  return `${attr}="${name}?v=${v}"`;
});
fs.writeFileSync(file, html);
console.log('stamped', (html.match(/\?v=/g) || []).length, 'files');
