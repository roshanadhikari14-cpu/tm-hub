const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
async function show() {
  const { last } = await chrome.storage.local.get('last');
  if (!last) return;
  const when = new Date(last.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  document.getElementById('last').innerHTML = `<b>Last run:</b> ${esc(when)} (${esc(last.why)})<br>` +
    last.out.map((x) => `<span class="${x.ok ? 'good' : 'bad'}">${esc(x.job)}: ${esc(x.msg)}</span>`).join('<br>');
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
