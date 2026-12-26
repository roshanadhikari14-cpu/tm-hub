const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
async function show() {
  const { results = {} } = await chrome.storage.local.get('results');
  const when = (at) => new Date(at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const rows = Object.entries(results).map(([job, x]) => `<div><b>${esc(job)}</b> <small>${esc(when(x.at))} (${esc(x.why)})</small><br><span class="${x.ok ? 'good' : 'bad'}">${esc(x.msg)}</span></div>`);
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
show();
