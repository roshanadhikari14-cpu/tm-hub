/* Christmas theme (interactive: click the tree, baubles, lights, sleigh and Santa hat; the pointer blows snow; type snow / santa / jingle): snowfall, twinkling lights, swinging baubles, a tree, a flying reindeer sleigh and a burst on every click.
   Light on load: one small canvas for snow (paused when the tab is hidden), everything else is CSS transforms/opacity.
   On from 1 Dec to 6 Jan unless switched off in Settings (saved for this browser). */
(function () {
  const KEY = 'xmasTheme';
  const now = new Date();
  const season = (now.getMonth() === 11) || (now.getMonth() === 0 && now.getDate() <= 6);
  const calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const COLORS = ['#ff3b5c', '#22c55e', '#facc15', '#38bdf8', '#f472b6', '#fb923c', '#a78bfa'];
  let on = false, raf = 0, sleighTimer = 0, canvas, ctx, flakes = [], W = 0, H = 0, root;
  let mx = -999, my = -999, boost = 0, boostUntil = 0;
  const GIFTS = 'xmasGifts';
  const gifts = () => +localStorage.getItem(GIFTS) || 0;

  const css = `
  body.xmas .main { padding-top: 40px; }
  .xm-layer { position: fixed; inset: 0; pointer-events: none; z-index: 18; }
  .xm-snow { position: fixed; inset: 0; width: 100vw; height: 100vh; pointer-events: none; z-index: 18; }
  .xm-lights { position: fixed; top: 0; left: var(--side, 240px); right: 0; height: 34px; pointer-events: none; z-index: 19; }
  .xm-lights svg.wire { position: absolute; inset: 0; width: 100%; height: 34px; }
  .xm-bulb { position: absolute; width: 10px; height: 15px; border-radius: 50% 50% 46% 46%; transform-origin: 50% -4px; animation: xmTw 1.6s ease-in-out infinite, xmSw 3s ease-in-out infinite; }
  .xm-bulb::before { content: ''; position: absolute; top: -5px; left: 2px; width: 6px; height: 5px; background: #4b5563; border-radius: 2px; }
  .xm-bulb::after { content: ''; position: absolute; inset: -7px; border-radius: 50%; background: inherit; filter: blur(7px); opacity: .55; }
  @keyframes xmTw { 0%,100% { opacity: 1 } 50% { opacity: .35 } }
  @keyframes xmSw { 0%,100% { transform: rotate(-6deg) } 50% { transform: rotate(6deg) } }
  .xm-baubles { position: fixed; top: 0; left: calc(var(--side, 240px) + 46%); display: flex; gap: 16px; pointer-events: none; z-index: 19; }
  .xm-bb { position: relative; transform-origin: 50% 0; animation: xmSwing 3.4s ease-in-out infinite; }
  .xm-bb i { display: block; width: 1px; margin: 0 auto; background: #9ca3af; }
  .xm-bb b { display: block; width: 24px; height: 24px; border-radius: 50%; box-shadow: inset -5px -6px 0 rgba(0,0,0,.18), inset 4px 4px 0 rgba(255,255,255,.35); position: relative; }
  .xm-bb b::before { content: ''; position: absolute; top: -5px; left: 8px; width: 8px; height: 6px; border-radius: 2px; background: #d4a017; }
  @keyframes xmSwing { 0%,100% { transform: rotate(7deg) } 50% { transform: rotate(-7deg) } }
  .xm-tree { position: fixed; right: 22px; bottom: 16px; width: 92px; pointer-events: none; z-index: 17; filter: drop-shadow(0 6px 10px rgba(0,0,0,.18)); animation: xmPop .9s cubic-bezier(.3,1.6,.5,1) both; }
  .xm-tree .tw { animation: xmTw 1.3s ease-in-out infinite; }
  .xm-tree .star { transform-origin: 46px 9px; animation: xmStar 2.4s ease-in-out infinite; }
  @keyframes xmStar { 0%,100% { transform: scale(1) rotate(0) } 50% { transform: scale(1.25) rotate(18deg) } }
  @keyframes xmPop { from { transform: translateY(40px) scale(.6); opacity: 0 } to { transform: none; opacity: 1 } }
  .xm-hat { position: absolute; left: -2px; top: -15px; width: 34px; transform: rotate(-22deg); pointer-events: none; z-index: 2; }
  .brand { position: relative; }
  .xm-hi { display: flex; align-self: flex-start; align-items: center; gap: 6px; margin: -14px 0 0 8px; padding: 4px 12px; border-radius: 999px; font-size: 12px; font-weight: 700; vertical-align: middle;
    color: #fff; background: linear-gradient(90deg,#dc2626,#16a34a,#dc2626); background-size: 200% 100%; animation: xmSlide 4s linear infinite; }
  @keyframes xmSlide { to { background-position: -200% 0 } }
  .xm-sleigh { position: fixed; left: 0; top: 0; width: 250px; pointer-events: none; z-index: 19; will-change: transform; }
  .xm-sleigh .leg { transform-box: fill-box; transform-origin: 50% 0; animation: xmRun .32s ease-in-out infinite alternate; }
  .xm-sleigh .leg.b { animation-delay: -.16s; }
  @keyframes xmRun { from { transform: rotate(28deg) } to { transform: rotate(-28deg) } }
  .xm-sleigh .bob { animation: xmBob .64s ease-in-out infinite alternate; }
  @keyframes xmBob { from { transform: translateY(-2px) } to { transform: translateY(2px) } }
  /* interactive bits */
  .xm-bulb, .xm-bb, .xm-tree, .xm-sleigh, .xm-hat { pointer-events: auto; cursor: pointer; }
  .xm-bulb { box-shadow: 0 0 0 7px transparent; }
  .xm-tree { transition: transform .25s cubic-bezier(.3,1.6,.5,1); }
  .xm-tree:hover { transform: scale(1.08) rotate(-2deg); }
  .xm-tree.party .tw { animation-duration: .25s; }
  .xm-tree.party .star { animation: xmSpin .8s linear 2; }
  @keyframes xmSpin { to { transform: rotate(360deg) scale(1.3) } }
  .xm-lights.party .xm-bulb { animation: xmRainbow .5s steps(1) infinite, xmSw .6s ease-in-out infinite; }
  @keyframes xmRainbow { 0% { background: #ff3b5c } 20% { background: #22c55e } 40% { background: #facc15 } 60% { background: #38bdf8 } 80% { background: #f472b6 } }
  .xm-bubble { position: fixed; right: 112px; bottom: 96px; max-width: 220px; padding: 9px 13px; border-radius: 14px 14px 4px 14px; background: #fff; color: #14532d;
    font: 600 13px/1.4 'Plus Jakarta Sans', sans-serif; box-shadow: 0 10px 28px rgba(0,0,0,.16); border: 2px solid #16a34a; pointer-events: none; z-index: 61; }
  .xm-gift { position: fixed; left: 0; top: 0; font-size: 22px; pointer-events: none; z-index: 61; will-change: transform; }
  .xm-tip { position: fixed; right: 24px; bottom: 150px; max-width: 240px; padding: 10px 14px; border-radius: 12px; background: linear-gradient(135deg,#b91c1c,#15803d); color: #fff;
    font: 600 12.5px/1.45 'Plus Jakarta Sans', sans-serif; box-shadow: 0 10px 28px rgba(0,0,0,.2); z-index: 61; cursor: pointer; }
  .xm-hi b { background: rgba(255,255,255,.22); padding: 0 7px; border-radius: 999px; margin-left: 2px; }
  .xm-spark { position: fixed; pointer-events: none; z-index: 60; font-size: 14px; line-height: 1; will-change: transform, opacity; }
  @media (max-width: 900px) { .xm-hi { display: none } .xm-lights { left: 0 } .xm-tree { display: none } .xm-baubles { left: 40% } .xm-sleigh { width: 170px } }
  @media print { .xm-bubble, .xm-gift, .xm-tip, .xm-layer, .xm-snow, .xm-lights, .xm-baubles, .xm-tree, .xm-sleigh, .xm-hat, .xm-hi { display: none !important } }`;

  const treeSvg = `<svg viewBox="0 0 92 120" xmlns="http://www.w3.org/2000/svg">
    <rect x="40" y="98" width="12" height="14" rx="2" fill="#7c4a1e"/>
    <rect x="22" y="104" width="16" height="13" rx="2" fill="#ef4444"/><rect x="29" y="104" width="2" height="13" fill="#fde047"/>
    <rect x="56" y="106" width="14" height="11" rx="2" fill="#3b82f6"/><rect x="62" y="106" width="2" height="11" fill="#fde047"/>
    <path d="M46 14 L80 100 L12 100 Z" fill="#15803d"/><path d="M46 14 L70 70 L22 70 Z" fill="#16a34a"/><path d="M46 14 L62 44 L30 44 Z" fill="#22c55e"/>
    <path d="M24 64 Q46 76 70 60 M18 90 Q46 100 76 84 M32 38 Q46 46 60 36" stroke="#fde047" stroke-width="2" fill="none" stroke-dasharray="3 3"/>
    <g class="tw"><circle cx="30" cy="80" r="4" fill="#ef4444"/><circle cx="58" cy="52" r="3.5" fill="#38bdf8"/><circle cx="64" cy="88" r="4" fill="#f472b6"/></g>
    <g class="tw" style="animation-delay:-.65s"><circle cx="40" cy="58" r="3.5" fill="#facc15"/><circle cx="48" cy="86" r="4" fill="#a78bfa"/><circle cx="36" cy="40" r="3" fill="#fb923c"/></g>
    <path class="star" d="M46 0 L49 7 L57 7 L51 12 L53 20 L46 15 L39 20 L41 12 L35 7 L43 7 Z" fill="#facc15" stroke="#eab308"/></svg>`;

  const hatSvg = `<svg viewBox="0 0 40 30" xmlns="http://www.w3.org/2000/svg"><path d="M4 24 Q14 0 30 4 Q36 8 34 16 L22 22 Z" fill="#dc2626"/><rect x="1" y="20" width="26" height="7" rx="3.5" fill="#fff"/><circle cx="35" cy="17" r="4" fill="#fff"/></svg>`;

  // two reindeer pulling a sleigh with Santa; legs swing, body bobs
  const deer = (x) => `<g transform="translate(${x} 0)"><g class="bob">
      <ellipse cx="22" cy="30" rx="16" ry="8" fill="#92400e"/><path d="M34 26 Q40 14 44 12" stroke="#92400e" stroke-width="6" stroke-linecap="round"/>
      <ellipse cx="46" cy="11" rx="6" ry="4.5" fill="#92400e"/><circle cx="52" cy="11" r="2.4" fill="#ef4444"/><circle cx="45" cy="9" r="1" fill="#111"/>
      <path d="M43 7 L40 0 M40 3 L36 1 M45 7 L47 0 M46 3 L50 1" stroke="#a16207" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M10 26 L6 22" stroke="#92400e" stroke-width="3" stroke-linecap="round"/></g>
      <rect class="leg" x="11" y="34" width="3" height="13" rx="1.5" fill="#78350f"/><rect class="leg b" x="16" y="34" width="3" height="13" rx="1.5" fill="#78350f"/>
      <rect class="leg b" x="28" y="34" width="3" height="13" rx="1.5" fill="#78350f"/><rect class="leg" x="33" y="34" width="3" height="13" rx="1.5" fill="#78350f"/></g>`;
  const sleighSvg = `<svg viewBox="0 0 250 64" xmlns="http://www.w3.org/2000/svg">
    <path d="M60 32 L120 30 M118 32 L180 30" stroke="#d4a017" stroke-width="1.5"/>
    <g class="bob"><path d="M8 34 Q6 52 22 54 L60 54 Q70 54 70 44 L70 30 L18 30 Z" fill="#dc2626"/><path d="M2 58 L66 58 Q76 58 74 50" stroke="#facc15" stroke-width="3" fill="none" stroke-linecap="round"/>
      <rect x="40" y="18" width="16" height="14" rx="3" fill="#16a34a"/><rect x="46" y="18" width="3" height="14" fill="#fde047"/>
      <circle cx="28" cy="18" r="10" fill="#dc2626"/><circle cx="28" cy="10" r="6" fill="#fcd9b6"/><path d="M22 12 Q28 22 34 12" fill="#fff"/>
      <path d="M22 7 Q28 -4 36 4" fill="#dc2626"/><circle cx="37" cy="4" r="2.4" fill="#fff"/><rect x="21" y="6" width="14" height="3" rx="1.5" fill="#fff"/></g>
    ${deer(118)}${deer(180)}</svg>`;

  function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; }

  function lights() {
    const box = el('div', 'xm-lights');
    const w = Math.max(320, window.innerWidth - (innerWidth > 900 ? 240 : 0));
    const n = Math.floor(w / 46);
    let d = `M0 6`;
    for (let i = 0; i < n; i++) d += ` Q${i * 46 + 23} 22 ${(i + 1) * 46} 6`;
    box.innerHTML = `<svg class="wire" preserveAspectRatio="none" viewBox="0 0 ${n * 46} 34"><path d="${d}" stroke="#374151" stroke-width="1.6" fill="none"/></svg>`;
    for (let i = 0; i < n; i++) {
      const b = el('span', 'xm-bulb');
      b.style.left = `calc(${((i * 46 + 23) / (n * 46)) * 100}% - 5px)`;
      b.style.top = '14px';
      b.style.background = COLORS[i % COLORS.length];
      b.style.animationDelay = `${-(i % 5) * 0.32}s, ${-(i % 7) * 0.4}s`;
      box.appendChild(b);
    }
    return box;
  }

  function baubles() {
    const box = el('div', 'xm-baubles');
    [[38, '#ef4444'], [62, '#facc15'], [28, '#22c55e'], [50, '#38bdf8']].forEach(([len, c], i) => {
      const b = el('div', 'xm-bb', `<i style="height:${len}px"></i><b style="background:${c}"></b>`);
      b.style.animationDelay = `${-i * 0.8}s`;
      box.appendChild(b);
    });
    return box;
  }

  // ---------- snow (one canvas) ----------
  function sizeSnow() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    W = innerWidth; H = innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const want = Math.round(Math.min(110, (W * H) / 14000));
    while (flakes.length < want) flakes.push(flake(true));
    flakes.length = want;
  }
  function flake(anywhere) {
    const r = Math.random() * 2.6 + 0.8;
    return { x: Math.random() * W, y: anywhere ? Math.random() * H : -10, r, v: r * 0.35 + 0.25, s: Math.random() * 6.28, o: Math.random() * 0.5 + 0.45, star: r > 2.8 };
  }
  let last = 0;
  function tick(t) {
    raf = requestAnimationFrame(tick);
    if (t - last < 30) return; // ~33 fps is plenty for snow
    const dt = Math.min(3, (t - last) / 16.7); last = t;
    ctx.clearRect(0, 0, W, H);
    boost = t < boostUntil ? 3 : Math.max(0, boost - 0.05 * dt);
    for (const f of flakes) {
      // the pointer pushes nearby flakes away
      const ddx = f.x - mx, ddy = f.y - my, d2 = ddx * ddx + ddy * ddy;
      if (d2 < 8100 && d2 > 1) { const d = Math.sqrt(d2), k = (90 - d) / 90; f.x += (ddx / d) * 4 * k * dt; f.y += (ddy / d) * 2.5 * k * dt; }
      f.y += f.v * (1 + boost) * dt; f.x += boost * 0.6 * dt; f.s += 0.02 * dt; f.x += Math.sin(f.s) * 0.4 * dt;
      if (f.y > H + 8 || f.x > W + 20) Object.assign(f, flake(false));
      ctx.globalAlpha = f.o;
      ctx.fillStyle = '#c7d7f5';
      if (f.star) { ctx.font = `${f.r * 4}px sans-serif`; ctx.fillText('❄', f.x, f.y); }
      else { ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.283); ctx.fill(); }
    }
  }
  function startSnow() { if (!raf && !calm && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(tick); } }
  function stopSnow() { cancelAnimationFrame(raf); raf = 0; }

  // ---------- sleigh ----------
  function flySleigh(now) {
    if (!on || document.hidden || (calm && !now)) return;
    const s = el('div', 'xm-sleigh', sleighSvg);
    const ltr = Math.random() < 0.5;
    const y = 50 + Math.random() * 110;
    // the sleigh faces right (reindeer in front), so flip it for right-to-left travel
    s.firstChild.style.transform = ltr ? 'none' : 'scaleX(-1)';
    root.appendChild(s);
    const from = ltr ? -280 : innerWidth + 30, to = ltr ? innerWidth + 30 : -280;
    s.onclick = (e) => { e.stopPropagation(); dropGifts(s); };
    const a = s.animate([
      { transform: `translate(${from}px, ${y}px)` },
      { transform: `translate(${(from + to) / 2}px, ${y - 40}px)` },
      { transform: `translate(${to}px, ${y + 10}px)` },
    ], { duration: 11000, easing: 'linear' });
    a.onfinish = () => s.remove();
  }
  function scheduleSleigh(first) {
    clearTimeout(sleighTimer);
    sleighTimer = setTimeout(() => { flySleigh(); scheduleSleigh(false); }, first ? 4000 : 35000 + Math.random() * 25000);
  }

  // ---------- click burst ----------
  const GLYPHS = ['❄', '★', '✦', '●', '❄', '✶'];
  let lastBurst = 0;
  function burst(e, count) {
    if (!on || calm) return;
    const t = performance.now();
    if (!count && t - lastBurst < 90) return;
    lastBurst = t;
    const n = count || 12;
    for (let i = 0; i < n; i++) {
      const p = el('span', 'xm-spark');
      p.textContent = GLYPHS[i % GLYPHS.length];
      p.style.left = e.clientX - 7 + 'px'; p.style.top = e.clientY - 7 + 'px';
      p.style.color = COLORS[(i + Math.floor(t)) % COLORS.length];
      p.style.fontSize = 10 + Math.random() * 10 + 'px';
      document.body.appendChild(p);
      const ang = (i / n) * 6.283 + Math.random() * 0.4, dist = 40 + Math.random() * 45;
      const dx = Math.cos(ang) * dist, dy = Math.sin(ang) * dist;
      p.animate([
        { transform: 'translate(0,0) scale(.4) rotate(0)', opacity: 1 },
        { transform: `translate(${dx}px,${dy}px) scale(1.1) rotate(160deg)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${dx * 1.1}px,${dy * 1.1 + 30}px) scale(.6) rotate(260deg)`, opacity: 0 },
      ], { duration: 800 + Math.random() * 300, easing: 'cubic-bezier(.2,.7,.3,1)' }).onfinish = () => p.remove();
    }
  }

  // ---------- interactions ----------
  let audio;
  const NOTES = [659, 659, 659, 659, 659, 659, 659, 784, 523, 587, 659]; // the opening bells, one note per click
  let note = 0;
  function chime(freq) {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
      o.type = 'triangle'; o.frequency.value = freq || NOTES[note++ % NOTES.length];
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.07, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.65);
    } catch {}
  }
  const LINES = ['Ho ho ho! 🎅 Great work today!', 'Merry Christmas from Lighthouse! 🎄', 'Every call counts, keep shining ✨', 'Santa saw those bookings. Nice list! 📜',
    'Hot chocolate break? ☕ You earned it.', 'May your tasks close themselves 🎁', 'Let it snow, let it snow! ❄', 'Jingle all the way to 100% 🔔'];
  let bubbleT = 0;
  function say(text) {
    let b = document.querySelector('.xm-bubble');
    if (!b) { b = el('div', 'xm-bubble'); document.body.appendChild(b); }
    b.textContent = text;
    b.animate([{ transform: 'scale(.4) translateY(14px)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 320, easing: 'cubic-bezier(.3,1.6,.5,1)' });
    clearTimeout(bubbleT); bubbleT = setTimeout(() => b.remove(), 3200);
  }
  function party(ms) {
    const tree = root && root.querySelector('.xm-tree'), l = root && root.querySelector('.xm-lights');
    tree && tree.classList.add('party'); l && l.classList.add('party');
    boostUntil = performance.now() + ms;
    setTimeout(() => { tree && tree.classList.remove('party'); l && l.classList.remove('party'); }, ms);
  }
  function treeClick(e) {
    e.stopPropagation();
    burst(e, 22);
    party(3500);
    say(LINES[Math.floor(Math.random() * LINES.length)]);
    [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => chime(f), i * 110));
  }
  function bulbPop(b) {
    if (b._busy) return; b._busy = true;
    b.style.background = COLORS[Math.floor(Math.random() * COLORS.length)];
    b.animate([{ transform: 'scale(1)', filter: 'brightness(1)' }, { transform: 'scale(1.9)', filter: 'brightness(1.6)' }, { transform: 'scale(1)', filter: 'brightness(1)' }], { duration: 420, easing: 'ease-out' }).onfinish = () => (b._busy = false);
  }
  function baubleClick(b, e) {
    e.stopPropagation();
    b.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(38deg)' }, { transform: 'rotate(-30deg)' }, { transform: 'rotate(18deg)' }, { transform: 'rotate(-8deg)' }, { transform: 'rotate(0)' }], { duration: 1300, easing: 'ease-out', composite: 'add' });
    burst(e, 10);
    chime();
  }
  function dropGifts(s) {
    const r = s.getBoundingClientRect();
    chime(784); setTimeout(() => chime(1047), 120);
    for (let i = 0; i < 3; i++) {
      const g = el('span', 'xm-gift'); g.textContent = ['🎁', '🎀', '🎁'][i];
      document.body.appendChild(g);
      const x0 = r.left + r.width * (0.15 + i * 0.12), y0 = r.top + r.height * 0.6, x1 = x0 + (Math.random() - 0.5) * 160, y1 = innerHeight - 40 - Math.random() * 60;
      g.animate([
        { transform: `translate(${x0}px,${y0}px) rotate(0)` },
        { transform: `translate(${(x0 + x1) / 2}px,${y0 - 30}px) rotate(120deg)`, offset: 0.25 },
        { transform: `translate(${x1}px,${y1}px) rotate(400deg)` },
      ], { duration: 1300 + i * 180, easing: 'cubic-bezier(.45,0,.9,.6)', fill: 'forwards' }).onfinish = () => {
        g.remove();
        burst({ clientX: x1 + 10, clientY: y1 + 10 }, 16);
        localStorage.setItem(GIFTS, gifts() + 1);
        paintCount();
      };
    }
  }
  function paintCount() {
    const hi = document.querySelector('.xm-hi');
    if (hi) hi.innerHTML = '🎄 Merry Christmas' + (gifts() ? ` <b title="Gifts caught from Santa's sleigh">🎁 ${gifts()}</b>` : '');
  }
  function tipOnce() {
    if (localStorage.getItem('xmasTip')) return;
    const t = el('div', 'xm-tip', '✨ Psst! Click the tree, the baubles and the lights. Catch gifts from Santa’s sleigh, click the Santa hat to call him, or type <b>snow</b> for a blizzard.');
    document.body.appendChild(t);
    const close = () => { localStorage.setItem('xmasTip', '1'); t.remove(); };
    t.onclick = close; setTimeout(close, 14000);
  }
  // type "snow" for a blizzard, "santa" for the sleigh, "jingle" for a light show (not while typing in a field)
  let typed = '';
  function onKey(e) {
    if (!on || e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
    const tg = e.target; if (tg && (tg.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName))) return;
    typed = (typed + e.key.toLowerCase()).slice(-8);
    if (typed.endsWith('snow')) { party(6000); say('Let it snow! ❄❄❄'); typed = ''; }
    else if (typed.endsWith('santa')) { flySleigh(true); say('Here comes Santa! Click the sleigh 🎁'); typed = ''; }
    else if (typed.endsWith('jingle')) { party(4000); NOTES.forEach((f, i) => setTimeout(() => chime(f), i * 170)); typed = ''; }
  }
  function wire() {
    root.querySelector('.xm-tree').addEventListener('click', treeClick);
    root.querySelector('.xm-lights').addEventListener('pointerover', (e) => e.target.classList.contains('xm-bulb') && bulbPop(e.target));
    root.querySelector('.xm-lights').addEventListener('click', (e) => { if (e.target.classList.contains('xm-bulb')) { bulbPop(e.target); chime(880 + Math.random() * 400); } });
    root.querySelectorAll('.xm-bb').forEach((b) => b.addEventListener('click', (e) => baubleClick(b, e)));
  }

  // ---------- on / off ----------
  function decorate() {
    const brand = document.querySelector('.brand');
    if (brand && !brand.querySelector('.xm-hat')) {
      const hat = el('span', 'xm-hat', hatSvg);
      hat.title = 'Call Santa';
      hat.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); flySleigh(true); say('Here comes Santa! Click the sleigh 🎁'); });
      brand.appendChild(hat);
    }
    if (brand && !document.querySelector('.xm-hi')) { brand.insertAdjacentElement('afterend', el('span', 'xm-hi')); paintCount(); }
  }
  function enable() {
    if (on) return;
    on = true;
    document.body.classList.add('xmas');
    root = el('div', 'xm-layer');
    canvas = el('canvas', 'xm-snow'); ctx = canvas.getContext('2d');
    root.append(canvas, lights(), baubles(), el('div', 'xm-tree', treeSvg));
    document.body.appendChild(root);
    decorate(); wire(); tipOnce();
    sizeSnow(); startSnow(); scheduleSleigh(true);
  }
  function disable() {
    if (!on) return;
    on = false; stopSnow(); clearTimeout(sleighTimer);
    document.body.classList.remove('xmas');
    root && root.remove(); root = null; flakes = [];
    document.querySelectorAll('.xm-hat,.xm-hi,.xm-spark,.xm-bubble,.xm-gift,.xm-tip').forEach((x) => x.remove());
  }
  function wanted() { return season && localStorage.getItem(KEY) !== 'off'; }

  const style = el('style'); style.textContent = css; document.head.appendChild(style);
  document.addEventListener('pointerdown', (e) => burst(e), { passive: true });
  document.addEventListener('pointermove', (e) => { mx = e.clientX; my = e.clientY; }, { passive: true });
  document.addEventListener('pointerleave', () => { mx = my = -999; });
  document.addEventListener('keydown', onKey);
  document.addEventListener('visibilitychange', () => { if (!on) return; document.hidden ? stopSnow() : startSnow(); });
  let rz = 0;
  addEventListener('resize', () => { if (!on) return; clearTimeout(rz); rz = setTimeout(() => { sizeSnow(); const l = root.querySelector('.xm-lights'); const nl = lights(); l.replaceWith(nl); nl.addEventListener('pointerover', (e) => e.target.classList.contains('xm-bulb') && bulbPop(e.target)); }, 200); });
  // the page title is re-rendered on navigation; keep the greeting next to it
  addEventListener('hashchange', () => on && setTimeout(decorate, 50));

  window.Xmas = {
    season, isOn: () => on,
    set(v) { localStorage.setItem(KEY, v ? 'on' : 'off'); v && season ? enable() : disable(); },
  };
  const go = () => wanted() && enable();
  if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 1500 }); else setTimeout(go, 300);
})();
