/* Christmas theme (interactive: click the tree, baubles, lights, sleigh and Santa hat; the pointer blows snow; type snow / santa / jingle): snowfall, twinkling lights, swinging baubles, a tree, a flying reindeer sleigh and a burst on every click.
   Light on load: one small canvas for snow (paused when the tab is hidden), everything else is CSS transforms/opacity.
   On from 1 Dec to 6 Jan unless switched off in Settings (saved for this browser). */
(function () {
  const KEY = 'xmasTheme';
  const now = new Date();
  const season = (now.getMonth() === 11) || (now.getMonth() === 0 && now.getDate() <= 6);
  const calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const COLORS = ['#ff3b5c', '#22c55e', '#facc15', '#38bdf8', '#f472b6', '#fb923c', '#a78bfa'];
  let on = false, raf = 0, sleighTimer = 0, canvas, ctx, flakes = [], W = 0, H = 0, root, foot;
  let mx = -999, my = -999, boost = 0, boostUntil = 0;
  const GIFTS = 'xmasGifts';
  const gifts = () => +localStorage.getItem(GIFTS) || 0;

  const css = `
  body.xmas .main { padding-top: 8px; }
  body.xmas .topbar { padding-top: 36px; }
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
  .xm-bb b { display: block; width: 18px; height: 18px; border-radius: 50%; box-shadow: inset -5px -6px 0 rgba(0,0,0,.18), inset 4px 4px 0 rgba(255,255,255,.35); position: relative; }
  .xm-bb b::before { content: ''; position: absolute; top: -4px; left: 5px; width: 8px; height: 6px; border-radius: 2px; background: #d4a017; }
  @keyframes xmSwing { 0%,100% { transform: rotate(7deg) } 50% { transform: rotate(-7deg) } }
  /* the tree and the gifts stand at the end of the page, in the room kept for them, never over a table */
  .xm-foot { position: absolute; inset: 0; pointer-events: none; }
  body.xmas .main { position: relative; }
  .xm-tree { position: absolute; right: 22px; bottom: 16px; width: 92px; pointer-events: none; z-index: 17; filter: drop-shadow(0 6px 10px rgba(0,0,0,.18)); animation: xmPop .9s cubic-bezier(.3,1.6,.5,1) backwards; }
  .xm-tree .tw { animation: xmTw 1.3s ease-in-out infinite; }
  .xm-tree .star { transform-origin: 46px 9px; animation: xmStar 2.4s ease-in-out infinite; }
  @keyframes xmStar { 0%,100% { transform: scale(1) rotate(0) } 50% { transform: scale(1.25) rotate(18deg) } }
  @keyframes xmPop { from { transform: translateY(40px) scale(.6); opacity: 0 } to { transform: none; opacity: 1 } }
  .xm-hat { position: absolute; left: -2px; top: -15px; width: 34px; transform: rotate(-22deg); pointer-events: none; z-index: 2; }
  .brand { position: relative; }
  .xm-hi { display: flex; align-self: flex-start; align-items: center; gap: 6px; margin: -14px 0 0 8px; padding: 4px 12px; border-radius: 999px; font-size: 12px; font-weight: 700; vertical-align: middle;
    color: #fff; background: linear-gradient(90deg,#dc2626,#16a34a,#dc2626); background-size: 200% 100%; animation: xmSlide 4s linear infinite; }
  @keyframes xmSlide { to { background-position: -200% 0 } }
  .xm-sleigh { position: fixed; left: 0; top: 0; width: 170px; pointer-events: none; z-index: 19; will-change: transform; }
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

  /* gift pile beside the tree: click to open; every task closed adds one */
  .xm-pile { position: absolute; right: 122px; bottom: 14px; display: flex; align-items: flex-end; gap: 6px; z-index: 17; pointer-events: none; }
  .xm-box { position: relative; width: 40px; cursor: pointer; pointer-events: auto; transition: transform .2s cubic-bezier(.3,1.6,.5,1); filter: drop-shadow(0 4px 6px rgba(0,0,0,.18)); }
  .xm-box:nth-child(2n) { width: 34px; } .xm-box:nth-child(3n) { width: 46px; }
  .xm-box:hover { transform: translateY(-4px) rotate(-4deg); }
  .xm-box svg { display: block; width: 100%; overflow: visible; }
  .xm-box .lid { transform-box: fill-box; transform-origin: 50% 100%; }
  .xm-box.new { animation: xmDrop .7s cubic-bezier(.3,1.6,.5,1) both; }
  @keyframes xmDrop { from { transform: translateY(-120px) rotate(-30deg); opacity: 0 } to { transform: none; opacity: 1 } }
  .xm-box.wiggle { animation: xmWig 2.6s ease-in-out infinite; }
  @keyframes xmWig { 0%,86%,100% { transform: rotate(0) } 89% { transform: rotate(-9deg) } 92% { transform: rotate(8deg) } 95% { transform: rotate(-5deg) } }
  .xm-count { position: absolute; top: -9px; right: -7px; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 9px; background: #dc2626; color: #fff; font: 700 11px/18px 'Plus Jakarta Sans', sans-serif; text-align: center; border: 2px solid #fff; }
  .xm-note { position: fixed; z-index: 62; max-width: 250px; padding: 12px 14px 12px; border-radius: 14px; background: #fffbeb; color: #422006; border: 2px dashed #dc2626;
    font: 600 13px/1.45 'Plus Jakarta Sans', sans-serif; box-shadow: 0 14px 34px rgba(0,0,0,.22); pointer-events: auto; cursor: pointer; }
  .xm-note b { display: block; font-size: 22px; margin-bottom: 3px; }
  .xm-note small { display: block; margin-top: 6px; color: #92400e; font-weight: 500; }
  /* task closed / reopened popup */
  .xm-pop-bg { position: fixed; inset: 0; z-index: 70; display: grid; place-items: center; background: rgba(15,23,42,.35); backdrop-filter: blur(2px); }
  .xm-pop { position: relative; width: min(340px, 88vw); padding: 22px 22px 18px; border-radius: 22px; text-align: center; color: #fff; overflow: hidden;
    background: radial-gradient(circle at 50% 0, #ef4444, #991b1b 70%); box-shadow: 0 24px 60px rgba(0,0,0,.35); font-family: 'Plus Jakarta Sans', sans-serif; border: 3px solid #fde047; }
  .xm-pop.green { background: radial-gradient(circle at 50% 0, #22c55e, #14532d 70%); }
  .xm-pop .gift { width: 110px; margin: 4px auto 6px; overflow: visible; }
  .xm-pop .gift .lid { transform-box: fill-box; transform-origin: 50% 100%; animation: xmLid .9s .35s cubic-bezier(.3,1.6,.5,1) both; }
  .xm-pop .gift .body { transform-origin: 50% 100%; animation: xmShake .4s ease-in-out 1; }
  .xm-pop .gift .out { animation: xmOut .7s .7s cubic-bezier(.3,1.6,.5,1) both; transform-box: fill-box; transform-origin: 50% 100%; }
  @keyframes xmLid { to { transform: translate(-26px,-46px) rotate(-38deg); } }
  @keyframes xmShake { 0%,100% { transform: rotate(0) } 25% { transform: rotate(-6deg) } 75% { transform: rotate(6deg) } }
  @keyframes xmOut { from { transform: translateY(30px) scale(.2); opacity: 0 } to { transform: none; opacity: 1 } }
  .xm-pop h2 { margin: 4px 0 6px; font-size: 22px; font-weight: 800; color: #fff; }
  .xm-pop p { margin: 0 0 12px; font-size: 14px; line-height: 1.45; color: #fef3c7; }
  .xm-pop .t { display: inline-block; max-width: 100%; margin-bottom: 10px; padding: 3px 10px; border-radius: 999px; background: rgba(255,255,255,.16); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .xm-pop .streak { font-size: 12px; color: #fde68a; margin-bottom: 12px; }
  .xm-pop button { border: 0; border-radius: 999px; padding: 9px 22px; font: 700 14px 'Plus Jakarta Sans', sans-serif; color: #7f1d1d; background: #fde047; cursor: pointer; }
  .xm-pop.green button { color: #14532d; }
  .xm-pop .fl { position: absolute; color: #fff; opacity: .5; pointer-events: none; animation: xmFall 3s linear infinite; }
  @keyframes xmFall { from { transform: translateY(-30px) } to { transform: translateY(380px) } }
  /* keep the tree and gifts clear of the page: room at the bottom, and see-through until the pointer comes near */
  body.xmas .main { padding-bottom: 150px; }
  .xm-pile, .xm-tree { opacity: .6; transition: opacity .2s, transform .25s cubic-bezier(.3,1.6,.5,1); }
  .xm-pile:hover, .xm-tree:hover { opacity: 1; }
  @media (max-width: 900px) { .xm-pile { right: 10px; bottom: 86px; transform: scale(.8); transform-origin: right bottom } body.xmas .main { padding-bottom: 170px } .xm-hi { display: none } .xm-lights { left: 0 } .xm-tree { display: none } .xm-baubles { left: 40% } .xm-sleigh { width: 130px } }
  @media print { .xm-pile, .xm-note, .xm-pop-bg, .xm-bubble, .xm-gift, .xm-tip, .xm-layer, .xm-snow, .xm-lights, .xm-baubles, .xm-tree, .xm-sleigh, .xm-hat, .xm-hi { display: none !important } }`;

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
    [[10, '#ef4444'], [20, '#facc15'], [6, '#22c55e'], [14, '#38bdf8']].forEach(([len, c], i) => {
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
    const y = -6 + Math.random() * 4; // along the string of lights, above every button
    // the sleigh faces right (reindeer in front), so flip it for right-to-left travel
    s.firstChild.style.transform = ltr ? 'none' : 'scaleX(-1)';
    root.appendChild(s);
    const from = ltr ? -280 : innerWidth + 30, to = ltr ? innerWidth + 30 : -280;
    s.onclick = (e) => { e.stopPropagation(); dropGifts(s); };
    const a = s.animate([
      { transform: `translate(${from}px, ${y}px)` },
      { transform: `translate(${(from + to) / 2}px, ${y + 5}px)` },
      { transform: `translate(${to}px, ${y}px)` },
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
    const tree = document.querySelector('.xm-tree'), l = root && root.querySelector('.xm-lights');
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
    const t = el('div', 'xm-tip', '✨ Psst! Click the tree, the baubles and the lights. Open the gifts beside the tree (every task you close adds one), catch gifts from Santa’s sleigh, click the Santa hat to call him, or type <b>snow</b> for a blizzard.');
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
    foot.querySelector('.xm-tree').addEventListener('click', treeClick);
    root.querySelector('.xm-lights').addEventListener('pointerover', (e) => e.target.classList.contains('xm-bulb') && bulbPop(e.target));
    root.querySelector('.xm-lights').addEventListener('click', (e) => { if (e.target.classList.contains('xm-bulb')) { bulbPop(e.target); chime(880 + Math.random() * 400); } });
    root.querySelectorAll('.xm-bb').forEach((b) => b.addEventListener('click', (e) => baubleClick(b, e)));
  }


  // ---------- gift pile: 3 fresh gifts a day, +1 for every task closed (max 7) ----------
  const PILE = 'xmasPile';
  const today = () => new Date().toDateString();
  function pile() {
    let p; try { p = JSON.parse(localStorage.getItem(PILE)) || {}; } catch { p = {}; }
    if (p.day !== today()) p = { day: today(), left: 3, opened: 0, closed: 0 };
    return p;
  }
  const savePile = (p) => localStorage.setItem(PILE, JSON.stringify(p));
  const WRAPS = [['#dc2626', '#fde047'], ['#16a34a', '#fca5a5'], ['#2563eb', '#fde047'], ['#a855f7', '#fef3c7'], ['#f59e0b', '#dc2626'], ['#0ea5e9', '#fff']];
  const boxSvg = (c, r, big) => `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <g class="body"><rect x="4" y="16" width="32" height="22" rx="2" fill="${c}"/><rect x="17" y="16" width="6" height="22" fill="${r}"/><rect x="4" y="16" width="32" height="4" fill="rgba(0,0,0,.12)"/></g>
    ${big ? `<g class="out"><text x="20" y="14" text-anchor="middle" font-size="18">${big}</text></g>` : ''}
    <g class="lid"><rect x="2" y="10" width="36" height="8" rx="2" fill="${c}"/><rect x="17" y="10" width="6" height="8" fill="${r}"/>
    <path d="M20 10 C12 1 6 6 13 10 Z M20 10 C28 1 34 6 27 10 Z" fill="${r}" stroke="rgba(0,0,0,.15)" stroke-width=".6"/></g></svg>`;
  const SURPRISES = [
    ['🍪', 'A virtual cookie!', 'Stand up and stretch for one minute. Santa insists.'],
    ['☕', 'Chai coupon', 'Good for one guilt-free chai break today.'],
    ['🦌', 'Rudolph says', 'One more parent call and your nose will glow too!'],
    ['🎅', 'Santa joke', 'Why is Santa great at follow-ups? He checks his list twice!'],
    ['⛄', 'Snowman joke', 'What do snowmen eat for lunch? Brrr-gers! 🍔'],
    ['🌟', 'Gold star', 'You are on the Nice List this year. Official.'],
    ['🎶', 'Jingle time', 'Type “jingle” anywhere for a light show.'],
    ['🧦', 'Lucky sock', 'Your next call will be a happy parent. Try it!'],
    ['🍫', 'Chocolate!', 'A sweet one for clearing your board. Keep going!'],
    ['🎄', 'Tree secret', 'Click the tree for a party, type “snow” for a blizzard.'],
    ['🐧', 'Penguin joke', 'How does a penguin build its house? Igloos it together!'],
    ['💌', 'A note from Lighthouse', 'Students learn better because of the calls you make. Thank you!'],
  ];
  function renderPile(fresh) {
    if (!root) return;
    let box = foot.querySelector('.xm-pile');
    if (!box) { box = el('div', 'xm-pile'); foot.appendChild(box); }
    const p = pile(), n = Math.min(p.left, 7);
    box.innerHTML = '';
    for (let i = 0; i < n; i++) {
      const [c, r] = WRAPS[(i + p.opened) % WRAPS.length];
      const g = el('div', 'xm-box' + (i === n - 1 ? ' wiggle' : '') + (fresh && i === n - 1 ? ' new' : ''), boxSvg(c, r));
      g.title = 'Open me!';
      g.style.animationDelay = (i === n - 1 && !fresh) ? '0s' : '';
      g.addEventListener('click', (e) => openGift(g, e));
      box.appendChild(g);
    }
    if (n) box.lastChild.appendChild(el('span', 'xm-count', String(n)));
    else {
      const g = el('div', 'xm-box', boxSvg('#9ca3af', '#e5e7eb'));
      g.style.opacity = '.55'; g.title = 'No gifts left. Close a task to get one!';
      g.addEventListener('click', (e) => { e.stopPropagation();giftNote(g, '🎁', 'All opened!', 'Close a task to put a new gift under the tree.'); });
      box.appendChild(g);
    }
  }
  let noteT = 0;
  function giftNote(anchor, icon, title, text, foot) {
    document.querySelectorAll('.xm-note').forEach((x) => x.remove());
    const r = anchor.getBoundingClientRect();
    const n = el('div', 'xm-note', `<b>${icon}</b><strong>${title}</strong><br>${text}${foot ? `<small>${foot}</small>` : ''}`);
    document.body.appendChild(n);
    const w = n.offsetWidth, h = n.offsetHeight;
    n.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
    n.style.top = Math.max(8, r.top - h - 14) + 'px';
    n.animate([{ transform: 'translateY(20px) scale(.5)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 380, easing: 'cubic-bezier(.3,1.6,.5,1)' });
    n.onclick = () => n.remove();
    clearTimeout(noteT); noteT = setTimeout(() => n.remove(), 6500);
  }
  function openGift(g, e) {
    e.stopPropagation();
    if (g._busy) return; g._busy = true;
    g.classList.remove('wiggle');
    const lid = g.querySelector('.lid');
    const shake = g.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(-12deg)' }, { transform: 'rotate(12deg)' }, { transform: 'rotate(-8deg)' }, { transform: 'rotate(0)' }], { duration: 420 });
    shake.onfinish = () => {
      lid.animate([{ transform: 'none' }, { transform: 'translate(-8px,-26px) rotate(-35deg)', opacity: 1, offset: .6 }, { transform: 'translate(-14px,-34px) rotate(-60deg)', opacity: 0 }], { duration: 650, easing: 'ease-out', fill: 'forwards' });
      const r = g.getBoundingClientRect();
      burst({ clientX: r.left + r.width / 2, clientY: r.top + 6 }, 18);
      [784, 988, 1175].forEach((f, i) => setTimeout(() => chime(f), i * 90));
      const p = pile(); p.left = Math.max(0, p.left - 1); p.opened++; savePile(p);
      const [icon, title, text] = SURPRISES[(p.opened * 7 + new Date().getDate()) % SURPRISES.length];
     giftNote(g, icon, title, text, p.left ? `${p.left} more gift${p.left > 1 ? 's' : ''} waiting 🎁` : 'Close a task to earn another gift!');
      setTimeout(() => renderPile(false), 700);
    };
  }

  // ---------- popup when a task is closed or reopened ----------
  const CHEERS = [
    ['Task closed! 🎉', 'Santa just ticked it off his list too.'],
    ['Ho ho ho! Done! 🎅', 'That’s one more on the Nice List.'],
    ['Sleigh-ed it! 🛷', 'Reindeer are doing a happy dance.'],
    ['Jingle bells, task done! 🔔', 'Your board is getting lighter.'],
    ['Wrapped up! 🎁', 'Neatly tied with a bow.'],
    ['Snow-tastic! ❄', 'Cool work, keep it rolling.'],
    ['Elf-level work! 🧝', 'The North Pole is impressed.'],
  ];
  function popup(kind, title) {
    if (!on) return;
    document.querySelectorAll('.xm-pop-bg').forEach((x) => x.remove());
    const p = pile();
    let head, line, extra = '', green = false, big = '⭐';
    if (kind === 'done') {
      p.closed++; p.left = Math.min(7, p.left + 1); savePile(p);
      [head, line] = CHEERS[(p.closed + new Date().getMinutes()) % CHEERS.length];
      const streak = p.closed === 1 ? 'First task closed today! 🥇' : p.closed === 3 ? 'Hat-trick! 3 tasks closed today 🎩' : p.closed === 5 ? 'High five! 5 tasks closed today ✋' : p.closed >= 10 ? `${p.closed} tasks today. You are Santa’s favourite! 🏆` : `${p.closed} tasks closed today`;
      extra = `<div class="streak">${streak} · a new gift is under the tree 🎁</div>`;
      big = ['⭐', '🍬', '🧸', '🍪', '🏆', '🎈'][p.closed % 6];
    } else {
      green = true; head = 'Back on Santa’s list 📜'; line = 'Reopened. The elves will keep an eye on it.'; big = '🧝';
    }
    const [c, r] = green ? ['#dc2626', '#fde047'] : ['#16a34a', '#fde047'];
    const flakes = calm ? '' : Array.from({ length: 10 }, (_, i) => `<span class="fl" style="left:${i * 10 + 3}%;top:-20px;animation-delay:${-i * .31}s;font-size:${10 + (i % 3) * 4}px">❄</span>`).join('');
    const bg = el('div', 'xm-pop-bg', `<div class="xm-pop${green ? ' green' : ''}" role="dialog" aria-live="polite">${flakes}
      <div class="gift">${boxSvg(c, r, big)}</div><h2>${head}</h2>${title ? `<div class="t">${String(title).replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]))}</div>` : ''}
      <p>${line}</p>${extra}<button type="button">${kind === 'done' ? 'Yay! 🎉' : 'On it! 💪'}</button></div>`);
    document.body.appendChild(bg);
    renderPile(kind === 'done');
    const close = () => { bg.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200 }).onfinish = () => bg.remove(); };
    bg.onclick = close;
    bg.querySelector('.xm-pop').animate([{ transform: 'scale(.3) rotate(-8deg)', opacity: 0 }, { transform: 'scale(1.06)', opacity: 1, offset: .7 }, { transform: 'none' }], { duration: 520, easing: 'ease-out' });
    if (kind === 'done') { party(2500); [523, 659, 784, 1047, 1319].forEach((f, i) => setTimeout(() => chime(f), 300 + i * 100)); setTimeout(() => burst({ clientX: innerWidth / 2, clientY: innerHeight / 2 - 60 }, 26), 650); }
    else [784, 659, 523].forEach((f, i) => setTimeout(() => chime(f), i * 120));
    setTimeout(close, 5200);
  }

  // ---------- on / off ----------
  function decorate() {
    const brand = document.querySelector('.brand');
    if (brand && !brand.querySelector('.xm-hat')) {
      const hat = el('span', 'xm-hat', hatSvg);
      hat.setAttribute('aria-hidden', 'true');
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
    root.append(canvas, lights(), baubles());
    document.body.appendChild(root);
    foot = el('div', 'xm-foot'); foot.appendChild(el('div', 'xm-tree', treeSvg));
    document.querySelector('.main').appendChild(foot);
    decorate(); wire(); renderPile(false); tipOnce();
    sizeSnow(); startSnow(); scheduleSleigh(true);
  }
  function disable() {
    if (!on) return;
    on = false; stopSnow(); clearTimeout(sleighTimer);
    document.body.classList.remove('xmas');
    root && root.remove(); root = null; foot && foot.remove(); foot = null; flakes = [];
    document.querySelectorAll('.xm-hat,.xm-hi,.xm-spark,.xm-bubble,.xm-gift,.xm-tip,.xm-note,.xm-pop-bg').forEach((x) => x.remove());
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
    taskDone: (title) => popup('done', title),
    taskReopened: (title) => popup('reopen', title),
    set(v) { localStorage.setItem(KEY, v ? 'on' : 'off'); v && season ? enable() : disable(); },
  };
  const go = () => wanted() && enable();
  if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 1500 }); else setTimeout(go, 300);
})();
