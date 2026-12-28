/* TM leaves and check-ins (the owner's own page). Overview: today and the leave requests, then the chosen period: figures,
   what needs attention, week by week, one row per TM.
   Day by day: every working day as a coloured cell. Requests: every leave and work-from-home request. A click on a TM opens
   their calendar in a side panel. Data: lib/tmLeaves.js. Uses the helpers of app.js ($, $$, api, esc, title, view, loader, fmtTime, photo). */
const lv = { period: '3m', tab: 'home', sort: 'flags', dir: -1, who: '', type: '', data: null, err: '', busy: false, person: null };
const LV_LINK = 'https://lighthouse.uprio.com/hr/employee-attendance?tab=leaves';
const LV_DAY = { ontime: 'On time', late: 'Late', leave: 'Leave', wfh: 'Work from home', absent: 'Absent', half: 'Half day', present: 'Present, marked by the manager', optional: 'Optional holiday', none: 'No record' };
const LV_TYPE = { casual: 'Casual leave', earned: 'Earned leave', full_day: 'Leave', half_day: 'Leave', optional: 'Optional holiday', wfh: 'Work from home', maternity: 'Maternity leave' };
const LV_PART = { first_half: 'first half', second_half: 'second half' };
const LV_STATUS = { pending: ['Pending', 'watch'], approved: ['Approved', 'clear'], rejected: ['Rejected', 'critical'], cancelled: ['Cancelled', 'mk-none'] };
const lvNum = (n) => String(Math.round(n * 100) / 100);
const lvDays = (n) => `${lvNum(n)} ${n === 1 ? 'day' : 'days'}`;
const lvDate = (d, o) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', ...o });
const lvMonth = (m, o) => new Date(m + '-15T00:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', month: 'long', ...o });
const lvClock = (t) => (t ? `${Number(t.slice(0, 2)) % 12 || 12}:${t.slice(3)} ${Number(t.slice(0, 2)) < 12 ? 'AM' : 'PM'}` : '');
const lvPhoto = (p) => (p.photo ? `<img class="lv-ph" src="${photo(p)}" alt="" loading="lazy">` : `<span class="lv-ph lv-ini">${esc(p.name.split(' ').map((w) => w[0]).slice(0, 2).join(''))}</span>`);
const lvPill = (s) => { const [t, c] = LV_STATUS[s] || [s, 'mk-none']; return `<span class="pill ${c}">${esc(t)}</span>`; };
const lvType = (r) => (LV_TYPE[r.type] || r.type) + (LV_PART[r.part] ? ` (${LV_PART[r.part]})` : '');
const lvOn = () => location.hash.replace(/^#\/?/, '').split('/')[0] === 'leaves';
const lvWhen = (s) => { const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/.exec(s || ''); return m ? `${lvDate(m[1], { weekday: undefined })}, ${lvClock(m[2])}` : ''; };
const lvReason = (r) => esc(String(r.reason || '').replace(/\s*\n\s*/g, '\n').trim()); // no empty lines
// asked on the day itself or afterwards
const lvShort = (r) => r.asked && r.asked.slice(0, 10) >= r.date;
function lvDayText(x, holiday) {
  let t = LV_DAY[x.s];
  if (x.s === 'none' && holiday) t = `Holiday: ${holiday.name}`;
  if (x.t) t += `, came at ${lvClock(x.t)}`;
  if (x.leave && (x.s !== 'leave' || x.leave < 1)) t += x.s === 'leave' ? ', half day' : ', half day of leave';
  if (x.wfh && x.wfh < 1) t += ', half day from home';
  if (x.lop) t += ', loss of pay';
  return t;
}

async function tmLeaves() {
  title('TM leaves & check-ins', 'When each TM came in, who was on leave and what waits for you. Only you can see this page');
  if (!lv.data) view.innerHTML = loader();
  await lvLoad();
}
async function lvLoad(fresh) {
  const want = lv.period;
  try {
    if (!fresh) {
      const d = await api('/api/tm-leaves?period=' + want);
      if (want !== lv.period) return;
      lv.data = d;
      if (d.at) lvShow();
      // the saved copy is shown at once and read again when it is more than ten minutes old
      if (d.at && Date.now() - Date.parse(d.at) < 600000) return;
    }
    lv.busy = true;
    lvShow();
    const d = await api('/api/tm-leaves/sync', { body: { period: want } });
    lv.err = '';
    if (want === lv.period) lv.data = d;
  } catch (e) {
    lv.err = e.message;
  }
  lv.busy = false;
  if (want === lv.period) lvShow();
}
function lvShow() {
  if (!lvOn()) return;
  const d = lv.data;
  if (!d || !d.at) {
    view.innerHTML = lv.err ? `<div class="card"><h3>Lighthouse could not be read</h3><p class="note">${esc(lv.err)}</p><button type="button" class="btn btn-primary" data-lv-fresh>Try again</button></div>` : loader();
    return;
  }
  const spans = [['3m', 'Last 3 months'], ...[...d.months].reverse().map((m) => [m, lvMonth(m)])];
  const tabs = [['home', 'Overview'], ['days', 'Day by day'], ['asks', 'Requests']];
  view.innerHTML = `
    <div class="mk-tabs" role="group" aria-label="View">${tabs.map(([k, t]) => `<button type="button" data-lv-tab="${k}" aria-pressed="${lv.tab === k}">${t}${k === 'asks' && d.pending.length ? ` (${d.pending.length} pending)` : ''}</button>`).join('')}</div>
    ${lv.err ? `<div class="callout red" style="margin-bottom:16px">${esc(lv.err)} The figures below are the last saved ones.</div>` : ''}
    ${lv.tab === 'home' ? lvNow(d) : ''}
    <div class="mk-bar lv-period"><div class="mk-seg lv-seg" role="group" aria-label="Period">${spans.map(([k, t]) => `<button type="button" data-lv-period="${k}" aria-pressed="${lv.period === k}">${t}</button>`).join('')}</div>
      <div class="mk-tools2"><span class="note">${lv.busy ? 'Reading Lighthouse…' : `Updated ${esc(fmtTime(d.at))}`}</span> <button type="button" class="btn btn-ghost" data-lv-fresh ${lv.busy ? 'disabled' : ''}>Update now</button></div></div>
    <p class="note lv-span">${lvDate(d.from, { weekday: undefined, year: 'numeric' })} to ${lvDate(d.to, { weekday: undefined, year: 'numeric' })}${d.to === d.today ? ' (today)' : ''}</p>
    ${lv.tab === 'days' ? lvGrid(d) : lv.tab === 'asks' ? lvAsks(d) : lvHome(d)}`;
  if (lv.person) lvPanel();
}

// ---------- overview: today and the requests ----------
const lvFirst = (n) => n.split(' ')[0];
// today in two or three words, with the colour of the day
function lvToday(x, d) {
  if (d.holiday) return ['none', 'Holiday', d.holiday];
  if (!x || (x.s === 'none' && !x.t)) return new Date(d.today + 'T00:00:00Z').getUTCDay() === 0 ? ['none', 'Weekly off', ''] : ['none', 'Not in yet', 'No check-in so far'];
  const half = x.s === 'leave' && x.leave < 1 ? 'Half day' : '';
  return [lvKind(x.s), LV_DAY[x.s].replace(', marked by the manager', ''), x.t ? `Came at ${lvClock(x.t)}` : half];
}
function lvNow(d) {
  const st = d.now.map((p) => ({ ...p, t: lvToday(p.day, d) }));
  const n = (f) => st.filter(f).length;
  const line = [[n((p) => p.day && p.day.t), 'in'], [n((p) => p.t[0] === 'leave'), 'on leave'], [n((p) => p.t[0] === 'wfh'), 'working from home'], [n((p) => p.t[1] === 'Not in yet'), 'not in yet']].filter(([k]) => k).map(([k, t]) => `${k} ${t}`).join(', ');
  const later = d.away.filter((r) => r.date > d.today);
  return `<section class="card lv-now"><div class="lv-head"><h3>Today, ${lvDate(d.today)}</h3><span class="note">${esc(d.holiday || line)}</span></div>
    <ul class="lv-people">${st.map((p) => `<li><button type="button" class="lv-${p.t[0]}" data-lv-person="${p.id}">${lvPhoto(p)}<span><b>${esc(p.name)}</b><em>${esc(p.t[1])}</em>${p.t[2] ? `<small>${esc(p.t[2])}</small>` : ''}</span></button></li>`).join('')}</ul></section>
  <div class="lv-duo">${lvRequests(d)}
    <section class="card lv-sec"><div class="lv-head"><h3>Coming up</h3></div>${later.length ? `<ul class="lv-next">${later.map((r) => `<li class="lv-${lvTone(r)}"><span class="lv-date"><b>${Number(r.date.slice(8))}</b>${lvDate(r.date, { day: undefined, weekday: undefined })}</span><div><b>${esc(r.name)}</b><small>${esc(lvType(r))}, ${lvDate(r.date, { weekday: 'long', day: undefined, month: undefined })}${r.cover ? `<br>Cover: ${esc(r.cover)}` : ''}</small></div></li>`).join('')}</ul>` : '<p class="note">No approved leave or work from home after today.</p>'}</section></div>`;
}
const lvTone = (r) => (r.type === 'wfh' ? 'wfh' : r.type === 'optional' ? 'rest' : 'leave');
// waiting ones first and marked, then the newest answered ones
function lvRequests(d) {
  const row = (r) => {
    const p = d.now.find((x) => x.id === r.userId) || r;
    return `<li class="lv-${lvTone(r)}${r.status === 'pending' ? ' lv-pend' : ''}">${lvPhoto(p)}<div class="lv-req"><div><b>${esc(r.name)}</b><span class="lv-kind">${esc(lvType(r))}</span><span>${lvDate(r.date)}</span></div><p title="${lvReason(r)}">${lvReason(r).replace(/\n/g, ' ') || 'No reason given'}</p><small>${r.asked ? `Asked ${esc(lvWhen(r.asked))}` : ''}${lvShort(r) ? ' · <span class="mk-bad">not a day before</span>' : ''}${r.cover ? ` · cover: ${esc(lvFirst(r.cover))}` : ''}</small></div><div class="lv-st">${lvPill(r.status)}</div></li>`;
  };
  const n = d.pending.length;
  const rows = [...d.pending, ...d.latest].slice(0, Math.max(5, n));
  return `<section class="card lv-sec lv-wait ${n ? 'on' : ''}"><div class="lv-head"><h3>Leave requests <span class="pill ${n ? 'watch' : 'clear'}">${n ? `${n} waiting for you` : 'None waiting'}</span></h3><a class="btn ${n ? 'btn-primary' : 'btn-ghost'}" href="${LV_LINK}" target="_blank" rel="noopener">${n ? 'Approve in Lighthouse' : 'Open in Lighthouse'}</a></div>
    ${rows.length ? `<ul class="lv-reqlist">${rows.map(row).join('')}</ul><button type="button" class="lv-all" data-lv-tab="asks">See all requests</button>` : '<p class="note">No requests yet.</p>'}</section>`;
}

// ---------- overview: the chosen period ----------
function lvHome(d) {
  const t = d.team;
  const figs = [
    ['ontime', 'On time', t.rate == null ? '–' : t.rate + '%', `${t.ontime} of ${t.ontime + t.late} check-ins`, (p) => p.total.rate, '%'],
    ['late', 'Late', lvNum(t.late), 'check-ins', (p) => p.total.late, ''],
    ['leave', 'Leave', lvNum(t.leave), t.leave === 1 ? 'day' : 'days', (p) => p.total.leave, ''],
    ['wfh', 'Work from home', lvNum(t.wfh), t.wfh === 1 ? 'day' : 'days', (p) => p.total.wfh, ''],
    ['absent', 'Absent', lvNum(t.absent), t.absent === 1 ? 'day' : 'days', (p) => p.total.absent, ''],
  ];
  // one bar per TM, the highest first (for "on time" the lowest first: that is the one to look at)
  const bars = (k, of, unit) => {
    const max = unit ? 100 : Math.max(...d.people.map((p) => of(p) || 0), 1);
    return [...d.people].sort((a, b) => ((of(b) || 0) - (of(a) || 0)) * (k === 'ontime' ? -1 : 1) || a.name.localeCompare(b.name)).map((p) => `<li><button type="button" data-lv-person="${p.id}" title="${esc(p.name)}"><span>${esc(lvFirst(p.name))}</span><i><u style="width:${((of(p) || 0) / max) * 100}%"></u></i><b>${of(p) == null ? '–' : lvNum(of(p)) + unit}</b></button></li>`).join('');
  };
  const bad = d.people.filter((p) => p.flags.length).sort((a, b) => (b.level === 'red') - (a.level === 'red') || b.flags.length - a.flags.length);
  const fine = d.people.filter((p) => !p.flags.length);
  return `<div class="lv-figs2">${figs.map(([k, n, v, s, of, u]) => `<section class="card lv-fig lv-${k}"><h3>${n}</h3><p><b>${v}</b> <span>${esc(s)}</span></p><ul>${bars(k, of, u)}</ul></section>`).join('')}</div>
    <section class="card lv-sec"><div class="lv-head"><h3>Needs attention</h3>${fine.length && bad.length ? `<span class="note">Nothing to note: ${esc(fine.map((p) => lvFirst(p.name)).join(', '))}</span>` : ''}</div>
      ${bad.length ? `<ul class="lv-cards">${bad.map((p) => `<li class="${p.level}"><button type="button" class="lv-who" data-lv-person="${p.id}">${lvPhoto(p)}<b>${esc(p.name)}</b></button><ul class="lv-flags">${p.flags.map((f) => `<li class="${f.level}"><i aria-hidden="true">${f.level === 'red' ? '!' : '•'}</i>${esc(f.text)}</li>`).join('')}</ul></li>`).join('')}</ul>` : '<p class="note">Nothing concerning in these dates.</p>'}
      <details class="mk-help lv-rules"><summary>What is marked here</summary><ul>
        <li><b>Red:</b> late ${d.rules.lateRed} times or more in one month, absent with no leave request, or loss of pay.</li>
        <li><b>Amber:</b> late ${d.rules.lateAmber} or ${d.rules.lateRed - 1} times in one month, came after 12 noon, more than ${d.rules.leaveMonth} days of leave in one month, asked for leave on the same day or later ${d.rules.shortNotice} times or more, or less than ${d.rules.balance} day of leave left.</li>
        <li>Late or on time is what Lighthouse marked for that day. Lighthouse also counts leave and work from home as “on time”; here they are counted separately, so this share is lower than the one in Lighthouse.</li></ul></details></section>
    <div class="lv-duo">${lvWeeks(d)}${lvLeft(d)}</div>
    ${lvTable(d)}`;
}
// every TM's working day as one unit, stacked by week (Monday to Sunday)
function lvWeeks(d) {
  const weeks = new Map();
  for (const p of d.people) for (const x of p.days) {
    if (x.s === 'none') continue;
    const t = new Date(x.d + 'T00:00:00Z');
    const mon = new Date(t.getTime() - ((t.getUTCDay() + 6) % 7) * 86400000).toISOString().slice(0, 10);
    const w = weeks.get(mon) || {};
    w[lvKind(x.s)] = (w[lvKind(x.s)] || 0) + 1;
    weeks.set(mon, w);
  }
  const list = [...weeks].sort(([a], [b]) => a.localeCompare(b)).map(([mon, w]) => ({ mon, w, all: Object.values(w).reduce((n, v) => n + v, 0) }));
  const max = Math.max(...list.map((x) => x.all), 1);
  const name = { ontime: 'on time', late: 'late', leave: 'on leave', wfh: 'from home', absent: 'absent', rest: 'other' };
  const say = (x) => `Week of ${lvDate(x.mon, { weekday: undefined })}: ${LV_PARTS.filter((k) => x.w[k]).map((k) => `${x.w[k]} ${name[k]}`).join(', ')}`;
  return `<section class="card lv-sec"><div class="lv-head"><h3>Week by week</h3>${lvLegend()}</div>
    ${list.length ? `<div class="lv-weeks" role="img" aria-label="${esc(list.map(say).join('. '))}">${list.map((x) => `<div class="lv-week" title="${esc(say(x))}"><div class="lv-col" style="height:${(x.all / max) * 100}%">${LV_PARTS.filter((k) => x.w[k]).reverse().map((k) => `<i class="lv-${k}" style="flex:${x.w[k]}">${k === 'late' ? x.w[k] : ''}</i>`).join('')}</div><small>${Number(x.mon.slice(8))}<span>${lvDate(x.mon, { weekday: undefined, day: undefined })}</span></small></div>`).join('')}</div><p class="note">All TMs together, one unit for each TM’s day. The number is how many times someone came late that week.</p>` : '<p class="note">No working days in these dates.</p>'}</section>`;
}
// what each TM has left, casual and earned
function lvLeft(d) {
  const rows = d.people.filter((p) => p.balance).map((p) => ({ p, c: Number(p.balance.casual) || 0, e: Number(p.balance.earned) || 0 })).sort((a, b) => a.c + a.e - b.c - b.e);
  if (!rows.length) return '';
  const max = Math.max(...rows.map((r) => r.c + r.e), 1);
  return `<section class="card lv-sec"><div class="lv-head"><h3>Leave left today</h3><div class="lv-legend"><span><i class="lv-cas"></i>Casual</span><span><i class="lv-ear"></i>Earned</span></div></div>
    <ul class="lv-lefts">${rows.map(({ p, c, e }) => `<li title="${esc(`${p.name}: casual ${lvNum(c)}, earned ${lvNum(e)}`)}"><span>${esc(lvFirst(p.name))}</span><div>${c ? `<i class="lv-cas" style="width:${(c / max) * 100}%"></i>` : ''}${e ? `<i class="lv-ear" style="width:${(e / max) * 100}%"></i>` : ''}</div><b class="${c + e < d.rules.balance ? 'mk-bad' : ''}">${lvNum(c + e)}</b></li>`).join('')}</ul></section>`;
}
const lvPending = (d) => (d.pending.length ? `<section class="card lv-sec lv-wait on"><div class="lv-head"><h3>${d.pending.length} ${d.pending.length === 1 ? 'request waits' : 'requests wait'} for your approval</h3><a class="btn btn-primary" href="${LV_LINK}" target="_blank" rel="noopener">Approve in Lighthouse</a></div>
  <ul class="lv-list">${d.pending.map((r) => `<li><div><b>${esc(r.name)}</b><small>${esc(lvType(r))} on ${lvDate(r.date)}</small></div><p>${lvReason(r) || '<span class="note">No reason given</span>'}</p><small class="lv-asked">${r.asked ? `Asked ${esc(lvWhen(r.asked))}` : ''}${lvShort(r) ? '<br><b class="mk-bad">Not informed a day before</b>' : ''}</small></li>`).join('')}</ul></section>` : '');
const LV_PARTS = ['ontime', 'late', 'leave', 'wfh', 'absent', 'rest'];
const lvShare = (t) => ({ ontime: t.ontime, late: t.late, leave: t.leave, wfh: t.wfh, absent: t.absent, rest: Math.max(0, t.working - t.ontime - t.late - t.leave - t.wfh - t.absent) });
const lvLegend = (extra = '') => `<div class="lv-legend">${[['ontime', 'On time'], ['late', 'Late'], ['leave', 'Leave'], ['wfh', 'Work from home'], ['absent', 'Absent'], ['rest', 'Other']].map(([k, t]) => `<span><i class="lv-${k}"></i>${t}</span>`).join('')}${extra}</div>`;
function lvTable(d) {
  const val = { name: (p) => p.name, flags: (p) => (p.level === 'red' ? 100 : 0) + p.flags.length, rate: (p) => (p.total.rate == null ? -1 : p.total.rate), usual: (p) => p.usual, left: (p) => (p.balance ? p.balance.casual + p.balance.earned : -1) };
  const of = val[lv.sort] || ((p) => p.total[lv.sort]);
  const rows = [...d.people].sort((a, b) => { const x = of(a); const y = of(b); return (x < y ? -1 : x > y ? 1 : 0) * lv.dir || a.name.localeCompare(b.name); });
  const worst = (k) => { const m = Math.max(...d.people.map((p) => p.total[k])); return (p) => (m > 0 && p.total[k] === m ? ' class="num lv-most"' : ' class="num"'); };
  const names = d.people[0] && d.people[0].months.length > 1 ? `<small>${d.people[0].months.map((m) => lvMonth(m.month, { month: 'short' })).join(' · ')}</small>` : '';
  const th = (k, t, num = true) => `<th${num ? ' class="num"' : ''} aria-sort="${lv.sort === k ? (lv.dir > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" data-lv-sort="${k}">${t}<i aria-hidden="true">${lv.sort === k ? (lv.dir > 0 ? '↑' : '↓') : ''}</i></button>${LV_PARTS.includes(k) ? names : ''}</th>`;
  const [late, leave, wfh, absent] = ['late', 'leave', 'wfh', 'absent'].map(worst);
  const by = (p, k) => (p.months.length > 1 ? `<small>${p.months.map((m) => lvNum(m[k])).join(' · ')}</small>` : '');
  return `<section class="card mk-card lv-sec0"><div class="lv-cap"><h3>TM by TM</h3>${lvLegend()}</div>
    <div class="table-wrap"><table class="tbl mk-tbl lv-tbl"><thead><tr>${th('name', 'TM', false)}<th>Working days</th>${th('rate', 'On time')}${th('late', 'Late')}${th('leave', 'Leave')}${th('wfh', 'From home')}${th('absent', 'Absent')}${th('usual', 'Usual time')}${th('left', 'Leave left')}</tr></thead><tbody>
    ${rows.map((p) => {
      const s = lvShare(p.total);
      return `<tr class="mk-row" data-lv-person="${p.id}"><td><button type="button" class="lv-who" data-lv-person="${p.id}">${lvPhoto(p)}<b>${esc(p.name)}</b></button></td>
        <td><div class="lv-bar">${LV_PARTS.filter((k) => s[k]).map((k) => `<i class="lv-${k}" style="flex:${s[k]}" title="${k === 'rest' ? 'Other' : LV_DAY[k]}: ${lvDays(s[k])}"></i>`).join('')}</div><small>${lvDays(p.total.working)}</small></td>
        <td class="num"><b>${p.total.rate == null ? '–' : p.total.rate + '%'}</b><small>${p.total.ontime} of ${p.total.ontime + p.total.late}</small></td>
        <td${late(p)}><b>${p.total.late}</b>${by(p, 'late')}</td><td${leave(p)}><b>${lvNum(p.total.leave)}</b>${by(p, 'leave')}</td><td${wfh(p)}><b>${lvNum(p.total.wfh)}</b>${by(p, 'wfh')}</td><td${absent(p)}><b>${p.total.absent}</b>${by(p, 'absent')}</td>
        <td class="num mk-time">${lvClock(p.usual) || '–'}</td><td class="num">${p.balance ? `<b>${lvNum(p.balance.casual + p.balance.earned)}</b><small>casual ${lvNum(p.balance.casual)}</small><small>earned ${lvNum(p.balance.earned)}</small>` : '–'}</td></tr>`;
    }).join('')}</tbody></table></div><p class="note lv-foot">The highest figure in a column is in bold red. Click a TM for their calendar.</p></section>`;
}

// ---------- day by day ----------
function lvGrid(d) {
  const months = d.months.filter((m) => m >= d.from.slice(0, 7) && m <= d.to.slice(0, 7)).reverse();
  return `<div class="lv-pagelegend">${lvLegend('<span><i class="lv-none"></i>Holiday or no record</span>')}</div>` + months.map((m) => {
    const all = [...new Set(d.people.flatMap((p) => p.days.map((x) => x.d)))].filter((x) => x.startsWith(m)).sort();
    return `<section class="card mk-card lv-sec0"><div class="lv-cap"><h3>${lvMonth(m, { year: 'numeric' })}</h3></div><div class="table-wrap"><table class="lv-grid"><thead><tr><th>TM</th>${all.map((x) => `<th title="${lvDate(x)}">${Number(x.slice(8))}<small>${lvDate(x, { day: undefined, month: undefined }).slice(0, 2)}</small></th>`).join('')}</tr></thead><tbody>
    ${d.people.map((p) => {
      const by = new Map(p.days.map((x) => [x.d, x]));
      return `<tr><th scope="row"><button type="button" class="lv-who" data-lv-person="${p.id}"><b>${esc(p.name)}</b></button></th>${all.map((x) => lvCell(by.get(x) || { d: x, s: 'none' }, d)).join('')}</tr>`;
    }).join('')}</tbody></table></div></section>`;
  }).join('');
}
const LV_LETTER = { late: 'L', leave: 'Lv', wfh: 'H', absent: 'A', half: '½', optional: 'OH', present: 'P' };
const lvKind = (s) => (['half', 'optional', 'present'].includes(s) ? 'rest' : s);
const lvCell = (x, d) => `<td><i class="lv-cell lv-${lvKind(x.s)}" title="${esc(`${lvDate(x.d)}: ${lvDayText(x, d.holidays[x.d])}`)}">${LV_LETTER[x.s] || ''}</i></td>`;

// ---------- requests ----------
function lvAsks(d) {
  const kinds = { leave: (r) => r.type !== 'wfh' && r.type !== 'optional', wfh: (r) => r.type === 'wfh', optional: (r) => r.type === 'optional', short: (r) => lvShort(r) && r.type !== 'optional' && r.status !== 'rejected' };
  const rows = d.requests.filter((r) => r.status !== 'pending' && (!lv.who || String(r.userId) === lv.who) && (!lv.type || kinds[lv.type](r)));
  const opt = (v, t, on) => `<option value="${v}" ${on === v ? 'selected' : ''}>${esc(t)}</option>`;
  return `${lvPending(d)}<section class="card mk-card"><div class="mk-tools"><select class="sel" data-lv-pick="who" aria-label="TM">${opt('', 'All TMs', lv.who)}${d.people.map((p) => opt(String(p.id), p.name, lv.who)).join('')}</select>
    <select class="sel" data-lv-pick="type" aria-label="Kind of request">${opt('', 'All requests', lv.type)}${opt('leave', 'Leave', lv.type)}${opt('wfh', 'Work from home', lv.type)}${opt('optional', 'Optional holiday', lv.type)}${opt('short', 'Not informed a day before', lv.type)}</select><span class="note">${rows.length} ${rows.length === 1 ? 'request' : 'requests'}</span></div>
    ${rows.length ? `<div class="table-wrap"><table class="tbl mk-tbl lv-asks"><thead><tr><th>Date</th><th>TM</th><th>Request</th><th>Reason</th><th>Asked</th><th>Status</th></tr></thead><tbody>${rows.map(lvAskRow).join('')}</tbody></table></div>` : '<p class="mk-empty">No request matches.</p>'}</section>`;
}
const lvAskRow = (r) => `<tr><td class="mk-time">${lvDate(r.date)}</td><td>${esc(r.name)}</td><td>${esc(lvType(r))}${r.cover ? `<small>Cover: ${esc(r.cover)}</small>` : ''}</td><td class="lv-why">${lvReason(r)}</td><td class="mk-time">${esc(lvWhen(r.asked))}${lvShort(r) ? '<small class="mk-bad">Not a day before</small>' : ''}</td><td>${lvPill(r.status)}${r.by ? `<small>by ${esc(r.by)}</small>` : ''}</td></tr>`;

// ---------- one TM ----------
function lvClose() {
  const back = lv.back;
  lv.person = null;
  $$('.lv-panel, .lv-panel-bg').forEach((el) => el.remove());
  if (back && back.isConnected) back.focus({ preventScroll: true });
}
function lvPanel() {
  const d = lv.data;
  const p = d.people.find((x) => x.id === lv.person);
  if (!p) return lvClose();
  let el = $('.lv-panel');
  if (!el) {
    const bg = document.createElement('div');
    bg.className = 'drawer-bg lv-panel-bg';
    bg.onclick = lvClose;
    el = document.createElement('aside');
    el.className = 'drawer lv-panel';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', p.name);
    document.body.append(bg, el);
  }
  const at = el.scrollTop;
  const late = p.days.filter((x) => x.s === 'late').reverse();
  const asks = d.requests.filter((r) => r.userId === p.id);
  el.innerHTML = `<div class="drawer-head"><button type="button" class="drawer-x" data-lv-close aria-label="Close">✕</button><div class="lv-ph-head">${lvPhoto(p)}<div><h3>${esc(p.name)}</h3><div class="sub">${lvDate(d.from, { weekday: undefined })} to ${lvDate(d.to, { weekday: undefined })}</div></div></div></div>
    <div class="drawer-body">
      <div class="lv-mini">${[['On time', p.total.rate == null ? '–' : p.total.rate + '%'], ['Late', p.total.late], ['Leave', lvNum(p.total.leave)], ['From home', lvNum(p.total.wfh)], ['Absent', p.total.absent]].map(([t, v]) => `<div><b>${v}</b><span>${t}</span></div>`).join('')}</div>
      ${p.flags.length ? `<div class="dsec"><h4>Needs attention</h4><ul class="lv-flags">${p.flags.map((f) => `<li class="${f.level}"><i aria-hidden="true">${f.level === 'red' ? '!' : '•'}</i>${esc(f.text)}</li>`).join('')}</ul></div>` : ''}
      <div class="dsec"><h4>Calendar</h4>${lvLegend()}${[...p.months].reverse().map((m) => lvCalendar(p, m.month, d)).join('')}</div>
      <div class="dsec"><h4>Late check-ins (${late.length})</h4>${late.length ? `<ul class="lv-lates">${late.map((x) => `<li><span>${lvDate(x.d)}</span><b class="${x.t >= d.rules.noon ? 'mk-bad' : ''}">${lvClock(x.t)}</b></li>`).join('')}</ul>` : '<p class="note">None in these dates.</p>'}</div>
      <div class="dsec"><h4>Requests (${asks.length})</h4>${asks.length ? `<ul class="lv-reqs">${asks.map((r) => `<li><div><b>${lvDate(r.date)}</b>${lvPill(r.status)}</div><small>${esc(lvType(r))}${r.asked ? ` · asked ${esc(lvWhen(r.asked))}` : ''}${lvShort(r) ? ' · <span class="mk-bad">not a day before</span>' : ''}</small><p>${lvReason(r)}</p></li>`).join('')}</ul>` : '<p class="note">None in these dates.</p>'}</div>
    </div>`;
  el.scrollTop = at;
}
function lvCalendar(p, m, d) {
  const by = new Map(p.days.map((x) => [x.d, x]));
  const lead = (new Date(m + '-01T00:00:00Z').getUTCDay() + 6) % 7;
  const n = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();
  const cells = Array.from({ length: n }, (_, i) => {
    const day = `${m}-${String(i + 1).padStart(2, '0')}`;
    const x = by.get(day);
    const hol = d.holidays[day];
    const text = x ? lvDayText(x, hol) : hol ? `Holiday: ${hol.name}` : '';
    const small = !x ? '' : x.t ? lvClock(x.t).replace(/ [AP]M/, '') : { leave: x.leave < 1 ? '½ leave' : 'Leave', wfh: 'Home', absent: 'Absent', optional: 'Holiday', present: 'Present' }[x.s] || (hol ? 'Holiday' : '');
    return `<span class="lv-${x ? lvKind(x.s) : 'off'}"${text ? ` title="${esc(`${lvDate(day)}: ${text}`)}"` : ''}>${i + 1}<small>${small}</small></span>`;
  });
  return `<h5>${lvMonth(m, { year: 'numeric' })}</h5><div class="lv-cal">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((x) => `<b>${x}</b>`).join('')}${'<span class="lv-off"></span>'.repeat(lead)}${cells.join('')}</div>`;
}

document.addEventListener('click', (e) => {
  const t = e.target.closest && e.target.closest('[data-lv-tab],[data-lv-period],[data-lv-fresh],[data-lv-sort],[data-lv-person],[data-lv-close]');
  if (!t) return;
  const b = t.dataset;
  if ('lvClose' in b) return lvClose();
  if (b.lvPerson) {
    lv.back = document.activeElement;
    lv.person = Number(b.lvPerson);
    lvPanel();
    $('.lv-panel').scrollTop = 0;
    $('.lv-panel .drawer-x').focus({ preventScroll: true });
    return;
  }
  if ('lvFresh' in b) return void lvLoad(true);
  if (b.lvPeriod) {
    if (b.lvPeriod === lv.period) return;
    lv.period = b.lvPeriod;
    $$('[data-lv-period]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.lvPeriod === lv.period)));
    return void lvLoad();
  }
  if (b.lvTab) lv.tab = b.lvTab;
  if (b.lvSort) {
    // the first click shows the one to look at on top: least on time, most of everything else
    const first = ['rate', 'name', 'left'].includes(b.lvSort) ? 1 : -1;
    lv.dir = lv.sort === b.lvSort ? -lv.dir : first;
    lv.sort = b.lvSort;
  }
  const y = window.scrollY;
  lvShow();
  window.scrollTo({ top: y, behavior: 'instant' });
});
document.addEventListener('change', (e) => {
  const k = e.target.dataset && e.target.dataset.lvPick;
  if (!k) return;
  lv[k] = e.target.value;
  lvShow();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && lv.person) lvClose(); });
window.addEventListener('hashchange', () => lv.person && !lvOn() && lvClose());
