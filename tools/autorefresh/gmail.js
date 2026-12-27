// Runs inside Gmail. When he presses Send, a mail that goes only to people at @uprio.com and @upriotutor.com gets the
// hub's 1-pixel picture, so the Mail tracker can tell when it was opened. One outside address, a parent's say, and the
// mail goes out untouched. It never holds up or changes the sending itself: if anything here fails, the mail just goes.
(() => {
  const HUB = 'https://tm-task-mailer.vercel.app';
  const OURS = /^[^\s@]+@(uprio|upriotutor)\.com$/;
  const MARK = 'img[src*="/api/m/o/"]';
  const idOf = (img) => (/\/api\/m\/o\/(\d{8}[a-f0-9]{20})\.gif/.exec(decodeURIComponent(img.src)) || [])[1];
  const known = new WeakSet(); // pictures already told to the hub, or put in by this script
  const tell = (m) => { try { return chrome.runtime.sendMessage(m); } catch { return Promise.resolve(); } }; // after an update the old script is cut off until Gmail is reloaded
  let owner = ''; // the mailbox the hub is connected to; nothing is marked in any other
  Promise.resolve(tell({ gmail: 'who' })).then((a) => { owner = String(a || '').toLowerCase(); }).catch(() => {});

  const account = () => {
    for (const a of document.querySelectorAll('a[aria-label*="@"]')) {
      const m = /\(([^\s()]+@[^\s()]+)\)/.exec(a.getAttribute('aria-label'));
      if (m) return m[1].toLowerCase();
    }
    // a mail written in its own window has no account button; the window's title ends with the address
    return ((document.title.match(/[^\s@]+@[^\s@]+\.[a-z]+/gi) || []).pop() || '').toLowerCase();
  };
  // the compose or reply box around an element
  function boxOf(el) {
    for (let x = el; x && x !== document.body; x = x.parentElement) if (x.querySelector('[name=subjectbox]') && x.querySelector('div[contenteditable=true][g_editable=true]')) return x;
    return null;
  }
  // everybody in To, CC and BCC, or null when that is not certain
  function peopleOf(box, body) {
    const chips = [...box.querySelectorAll('[role=option][data-hovercard-id]')].filter((c) => !body.contains(c));
    const fields = [...box.querySelectorAll('input[peoplekit-id]')];
    if (fields.some((f) => f.value.trim())) return null; // an address still being typed
    const said = fields.reduce((n, f) => n + Number((/\d+/.exec(f.getAttribute('aria-description') || '') || [0])[0]), 0);
    if (!chips.length || chips.length !== said) return null;
    return [...new Set(chips.map((c) => c.getAttribute('data-hovercard-id').trim().toLowerCase()))];
  }
  function mark(box, now = new Date()) {
    const body = box.querySelector('div[contenteditable=true][g_editable=true]');
    body.querySelectorAll(MARK).forEach((i) => i.remove()); // from an undone sending, or a mail being forwarded
    const html = box.querySelector('input[name=ishtml]');
    const from = account();
    if (!owner || from !== owner || (html && html.value === '0')) return null;
    const to = peopleOf(box, body);
    if (!to || to.some((a) => !OURS.test(a)) || to.every((a) => a === from)) return null;
    const day = new Date(now.getTime() + 5.5 * 3600000).toISOString().slice(0, 10).replace(/-/g, '');
    const id = day + [...crypto.getRandomValues(new Uint8Array(10))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const img = document.createElement('img');
    img.width = img.height = 1;
    img.alt = '';
    img.src = `${HUB}/api/m/o/${id}.gif`;
    known.add(img);
    body.append(img);
    const m = { gmail: 'track', id, from, to: to.filter((a) => a !== from), subject: box.querySelector('[name=subjectbox]').value.replace(/\s+/g, ' ').trim() };
    tell(m);
    return m;
  }
  const safe = (el) => { try { const box = boxOf(el); if (box) mark(box); } catch (e) { console.warn('[TM Hub] ' + e.message); } };
  const sendButton = (t) => t instanceof Element && t.closest('[role=button].aoO, [role=button][data-tooltip^="Send"]');
  addEventListener('mousedown', (e) => { const b = e.button === 0 && sendButton(e.target); if (b) safe(b); }, true);
  addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) safe(e.target);
    else if (e.key === 'Enter' || e.key === ' ') { const b = sendButton(e.target); if (b) safe(b); }
  }, true);
  // marked mails on this screen are being looked at by him, not by the person they went to
  setInterval(() => {
    const ids = [];
    for (const img of document.querySelectorAll(MARK)) if (!known.has(img)) { known.add(img); const id = idOf(img); if (id) ids.push(id); }
    if (ids.length) tell({ gmail: 'mine', ids });
  }, 1000);
})();
