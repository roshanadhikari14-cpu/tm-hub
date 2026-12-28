const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
async function show() {
  const { results = {}, gmail } = await chrome.storage.local.get(['results', 'gmail']);
  const when = (at) => new Date(at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const rows = Object.entries(results).map(([job, x]) => `<div><b>${esc(job)}</b> <small>${esc(when(x.at))} (${esc(x.why)})</small><br><span class="${x.ok ? 'good' : 'bad'}">${esc(x.msg)}</span></div>`);
  if (gmail) document.getElementById('mail').innerHTML = `<b>Gmail</b> <small>${esc(when(gmail.at))}</small><br><span class="${gmail.error || gmail.skip ? 'bad' : 'good'}">${gmail.skip ? 'The last mail was sent without tracking: ' + esc(gmail.skip) : gmail.error ? 'The last mail was sent, but not tracked: ' + esc(gmail.error) : 'The last mail is tracked.'}</span>`;
  if (rows.length) document.getElementById('last').innerHTML = rows.join('');
}
document.getElementById('run').onclick = async (e) => {
  e.target.disabled = true;
  e.target.textContent = 'Running… (about a minute)';
  await chrome.runtime.sendMessage('run');
  e.target.disabled = false;
  e.target.textContent = 'Run now';
  show();
};
// Chrome keeps running the old background code after a new build, even after a restart. This popup is always read from
// the folder, so when it sees that the running code is older it reloads the whole extension (at most once in 2 minutes).
async function update() {
  const { version } = await (await fetch('manifest.json', { cache: 'no-store' })).json();
  const { bg, reloadAt = 0 } = await chrome.storage.local.get(['bg', 'reloadAt']);
  const ver = document.getElementById('ver');
  if (bg === version) return void (ver.innerHTML = `<small>Version ${esc(version)}</small>`);
  if (Date.now() - reloadAt < 120000) return void (ver.innerHTML = '<span class="bad">The new version did not load. Remove the extension and load it again.</span>');
  await chrome.storage.local.set({ reloadAt: Date.now() });
  chrome.runtime.reload();
}
show();
update().catch(() => {});
