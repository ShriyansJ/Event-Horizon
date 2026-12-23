import { type Section, type World } from '../model';
import { S, card, letter } from '../state';
import { amount, ago, count, date, esc, escPath, figure, moment, plural, say, shorten, since, untouched } from '../format';
import { icon, markOf } from '../icons';
import { total } from '../pick';
import { isNow, play, player, usedThen, whenMoved } from '../time';
import { $ } from '../space/stage';
import { thumb } from './viewer';

/* The pages that share a place in the sidebar with another one: a row of tabs leads from one to the other. */

type Page = [body: string, foot?: string];

const PAIRS: [Section, Section, string, string][] = [
  ['large', 'moveto', 'Largest', 'Could move'], ['apps', 'unused', 'All', 'Not used lately'], ['dup', 'similar', 'Identical', 'Similar photos'], ['grew', 'time', 'What grew', 'Time travel'], ['bin', 'history', 'In the bin', 'Clean-up history'],
];
const NAMES: Partial<Record<Section, string>> = { moveto: 'Could Move', unused: 'Not Used Lately', similar: 'Similar Photos', time: 'Time Travel', history: 'Clean-up History' };
/** The section in the sidebar that a page belongs to. */
export const parentOf = (s: Section): Section => PAIRS.find(p => p[1] === s)?.[0] ?? s;
export const nameOfTab = (s: Section) => NAMES[s];
export function tabs(): string {
  const p = PAIRS.find(p => p[0] === S.sec || p[1] === S.sec);
  if (!p || p[0] === 'large' && S.sec === 'large' && (S.drives.length < 2 || !card()?.system)) return '';
  return `<div class="tabs" role="group" aria-label="Pages">${[0, 1].map(i => `<button data-do="section" data-arg="${p[i]}" class="${p[i] === S.sec ? 'on' : ''}" aria-pressed="${p[i] === S.sec}">${p[i + 2]}</button>`).join('')}</div>`;
}

/* ---------- photos and films that look alike ---------- */

const looking = () => { const l = S.look!; return `<div class="grp busy"><h3><span>Looking at your photos</span><span class="m">${l.total ? Math.floor(l.done / l.total * 100) : 0}<i>%</i></span></h3><span class="share"><i style="width:${l.total ? l.done / l.total * 100 : 1}%;background:var(--amber)"></i></span><p>You can go on using the app. <button class="link" data-do="stopLooking">Stop</button></p></div>`; };
/** How far it has got, without drawing the page again. */
export function lookBar() {
  const l = S.look, e = document.querySelector('#pin .busy');
  if (!l || !e) return;
  e.querySelector('.m')!.innerHTML = `${l.total ? Math.floor(l.done / l.total * 100) : 0}<i>%</i>`;
  e.querySelector<HTMLElement>('.share i')!.style.width = `${l.total ? l.done / l.total * 100 : 1}%`;
}
export const spareLooks = () => (S.data?.bundles ?? []).flatMap(b => b.items.slice(1)).filter(w => !w.lock && !w.kept);

export function similar(more: (id: string) => boolean): Page {
  const d = S.data!, sel = [...S.pick.values()], why = 'Shots of the same moment, and the same picture in another size. Nothing leaves this PC.';
  const look = (label: string, cls = '') => S.look ? looking() : `<button class="btn ${cls}" data-do="lookAlike">${label}</button>`;
  if (!d.lookedUtc) return [`<h2>Similar photos</h2><p>Finds photos and videos that are nearly the same, so you can keep the best one. ${why}</p><p>Every photo is looked at once, so the first time can take a few minutes.</p>${look('Look for similar photos')}`];
  if (!d.bundles.length) return [`<h2>Similar photos</h2><p>No photos or videos on ${letter()} look alike. Last looked ${since(d.lookedUtc)}.</p>${look('Look again', 'gh')}`];
  const all = more('looks') ? d.bundles : d.bundles.slice(0, 12), spare = spareLooks();
  const shot = (w: World, i: number, g: number) => `<div class="shot"><button data-do="leafThrough" data-arg="${g},${i}" aria-label="Look at ${esc(w.name)}"><img alt="" loading="lazy" src="${thumb(w)}">${w.cat === 1 ? `<em>${icon('play')}</em>` : ''}${i === 0 ? '<b>Best</b>' : ''}</button><label title="${esc(w.key)}"><input type="checkbox" data-tick="${esc(w.key)}" ${S.pick.has(w.key) ? 'checked' : ''} ${w.lock ? 'disabled' : ''}><span>${amount(w.bytes)}<small>${w.kept === 'yes' ? 'On your keep list' : esc((w.note ?? '').replace(/ /g, '\u2009')) || '&nbsp;'}</small></span></label></div>`;
  return [`<span class="hero a">${figure(d.bytes)}</span><h2>in look-alikes</h2><p>${plural(d.count, 'group')} of photos and videos that are nearly the same. Click one to see it large. Nothing is selected for you.</p>${S.look ? looking() : `<button class="act" data-do="spareLooks">${icon('check')}${spare.length && spare.every(w => S.pick.has(w.key)) ? 'Clear the selection' : 'Select all but the best of each'}</button><button class="act" data-do="lookAlike">${icon('reset')}Look again<kbd>${since(d.lookedUtc)}</kbd></button>`}`
    + all.map((b, g) => `<div class="grp"><h3><span>${count(b.items.length)} ${b.text === 'film' ? 'videos' : 'photos'}, ${date(new Date(Date.now() - b.items[0].days * 864e5).toISOString())}</span></h3><p class="path">${escPath(shorten(b.items[0].in))}</p><div class="shots">${b.items.map((w, i) => shot(w, i, g)).join('')}</div></div>`).join('')
    + (all.length < d.bundles.length ? `<button class="more" data-do="expand" data-arg="${esc(S.drive + 'looks')}">Show all ${count(d.bundles.length)}</button>` : ''),
    `<span class="seg">${sel.length ? `<b>${count(sel.length)} selected</b><br>At least one of each stays` : 'Nothing selected'}</span><button class="btn" data-do="review" ${sel.length ? '' : 'disabled'}>${sel.length ? `Review ${say(total(sel))}…` : 'Review'}</button>`];
}

/* ---------- programs nobody opens ---------- */

export function unused(): Page {
  const d = S.data!;
  if (!d.compared) return ['<h2>Not used lately</h2><p>Windows is set not to remember which programs are opened, so there is nothing to go by.</p>'];
  if (!d.bundles.length) return [`<h2>Not used lately</h2><p>Everything over 50 MB on ${letter()} has been opened in the last three months.</p>`];
  const line = (w: World) => `<div class="row" data-key="${esc(w.key)}">${markOf(w)}<div>${esc(w.name)}<small>${w.usedUtc ? `Last opened ${date(w.usedUtc)}, ${ago(w.days)} ago` : untouched(w.days)}</small></div>${amount(w.bytes)}<span class="do two"><button data-do="uninstallThis" data-key="${esc(w.key)}">Uninstall…</button><button class="mt" data-do="pick" data-key="${esc(w.key)}">Details</button></span></div>`;
  const part = (id: string, title: string, text: string) => { const b = d.bundles.find(b => b.id === id); return b ? `<div class="grp"><h3><span>${title} ${amount(b.bytes, 'mt')}</span></h3><p>${text}</p>${b.items.map(line).join('')}</div>` : ''; };
  return [`<span class="hero a">${figure(d.bytes)}</span><h2>in programs you may not need</h2><p>${plural(d.count, 'program and game', 'programs and games')} you have not opened for three months or more. Uninstall starts each one’s own uninstaller.</p>`
    + part('idle', 'Not opened in a while', 'By the date Windows noted when you last opened them.')
    + part('silent', 'No sign of being opened', 'Windows has no note of you opening these. Some do their work in the background, so think before you remove one.')];
}

/* ---------- what could live on the other drive ---------- */

export function moveto(): Page {
  const d = S.data!, to = d.to?.slice(0, 2), sel = [...S.pick.values()], sum = total(sel), items = d.bundles[0]?.items ?? [], room = d.room ?? 0;
  if (!to) return [`<h2>Could move</h2><p>${card()?.system ? 'There is no other drive in this PC to move things to.' : `This is for the drive Windows is on, so that it does not fill up. ${letter()} is not that drive.`}</p>`];
  if (!items.length) return [`<h2>Could move to ${to}</h2><p>There is nothing large of your own on ${letter()} that would be better off on ${to}.</p>`];
  const on = items.every(w => S.pick.has(w.key)), fits = sum * 1.02 < room;
  return [`<span class="hero a">${figure(d.bytes)}</span><h2>could move to ${to}</h2><p>Your own large files, which work just as well from another drive. ${to} has ${say(room)} free. They go into a folder called <span class="ink">Moved from ${letter()[0]}</span>, and nothing is deleted.</p>
    <button class="act" data-do="allMoves">${icon('check')}${on ? 'Clear the selection' : 'Select all of them'}</button>`
    + items.map(w => `<label class="row" data-key="${esc(w.key)}"><input type="checkbox" data-tick="${esc(w.key)}" ${S.pick.has(w.key) ? 'checked' : ''}><div title="${esc(w.key)}">${esc(w.name)}<small>${escPath(shorten(w.in))}<br>${untouched(w.days)}</small></div>${amount(w.bytes)}</label>`).join(''),
    `<span class="seg">${sel.length ? `<b>${count(sel.length)} selected</b><br>${fits ? `${to} keeps ${say(room - sum)} free` : `${to} has no room for that`}` : 'Nothing selected'}</span><button class="btn" data-do="across" ${sel.length && fits ? '' : 'disabled'}>${sel.length ? `Move ${say(sum)}…` : `Move to ${to}`}</button>`];
}

/* ---------- what has been cleaned up ---------- */

const monthName = new Intl.DateTimeFormat('en-GB', { month: 'short' });
export function history(): Page {
  const h = S.cleaned;
  if (!h) return ['<h2>Clean-up history</h2>'];
  if (!h.entries.length) return ['<h2>Clean-up history</h2><p>Whatever you clean up from here on is written down, with how much space it gave back. The list stays on this PC.</p>'];
  const most = Math.max(1, ...h.months.map(m => m.freed)), SAY: Record<string, (n: string) => string> = { bin: n => `${n} to the Recycle Bin`, back: n => `${n} put back`, emptied: () => 'Recycle Bin emptied', gone: n => `${n} deleted for good`, moved: n => `${n} moved` };
  return [`<span class="hero a">${figure(h.freed)}</span><h2>got back so far</h2><p>${h.freed ? `${h.thisMonth ? `${say(h.thisMonth)} of it this month. ` : ''}The most in one go was ${say(h.best)}.` : 'Things in the Recycle Bin count once you empty it.'}${h.sinceUtc ? ` Kept since ${date(h.sinceUtc)}.` : ''}</p>
    ${h.freed ? `<div class="months" role="img" aria-label="${esc(h.months.map(m => `${m.month}: ${say(m.freed)}`).join(', '))}">${h.months.map((m, i) => `<div title="${say(m.freed)}"><span class="m">${m.freed ? say(m.freed) : ''}</span><i style="height:${m.freed ? Math.max(3, m.freed / most * 78) : 1}px" class="${i === h.months.length - 1 ? 'on' : ''}"></i><small>${monthName.format(new Date(m.month + '-15'))}</small></div>`).join('')}</div>` : ''}<div class="grp"></div>`
    + h.entries.map(e => { const freed = e.how === 'emptied' || e.how === 'gone' || e.how === 'moved', n = plural(e.count, 'item'); return `<div class="row">${icon({ bin: 'bin', back: 'reset', emptied: 'check', gone: 'close', moved: 'move' }[e.how], freed ? 'var(--amber)' : 'var(--mute)')}<div>${SAY[e.how](n)}${e.how === 'moved' && e.to ? ` to ${esc(e.to.slice(0, 2))}` : ''}<small>${e.names.length && e.how !== 'emptied' ? `${esc(e.names.slice(0, 3).join(', '))}${e.count > Math.min(3, e.names.length) ? ` and ${count(e.count - Math.min(3, e.names.length))} more` : ''}<br>` : ''}${moment(e.whenUtc)}, ${esc(e.drive.slice(0, 2))}</small></div>${amount(e.bytes, freed ? '' : 'mt')}</div>`; }).join(''),
    '<span class="seg">Only on this PC</span><button class="btn gh" data-do="forgetCleaned">Clear the list…</button>'];
}

/* ---------- time travel ---------- */

const W = 344, H = 120;
export function time(): Page {
  const p = S.past, n = p?.times.length ?? 0;
  if (!p || n < 2) return [`<h2>Time travel</h2><p>Every scan is remembered. After the next few you can slide back here and watch ${letter()} fill up, with each planet growing or shrinking.</p><p>So far there is only one.</p>`, `<span class="seg"></span><button class="btn gh" data-do="scan" data-arg="${esc(S.drive)}">Scan ${letter()} again</button>`];
  const low = Math.min(...p.used), high = Math.max(...p.used), gap = Math.max(high - low, high * .01), t0 = Date.parse(p.times[0]), t1 = Date.parse(p.times[n - 1]);
  const X = (i: number) => 5 + (Date.parse(p.times[i]) - t0) / Math.max(1, t1 - t0) * (W - 10), Y = (v: number) => H - 12 - (v - low) / gap * (H - 30), line = p.used.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
  const change = p.used[n - 1] - p.used[0];
  queueMicrotask(drawTime);
  return [`<h2>Time travel</h2><p>${letter()} at ${plural(n, 'scan')}, from ${date(p.times[0])} until now. It ${Math.abs(change) < 1 << 26 ? 'hardly changed' : change > 0 ? `gained ${say(change)}` : `lost ${say(-change)}`}.</p>
    <div class="then"><b></b><span class="hero"></span><small></small></div>
    <div class="trace"><svg viewBox="0 0 ${W} ${H}" aria-hidden="true"><polygon points="5,${H} ${line} ${W - 5},${H}"/><polyline points="${line}"/><line y1="0" y2="${H}"/><circle r="4.5"/></svg><input type="range" min="0" max="${n - 1}" step="1" value="${S.frame}" data-frame aria-label="Moment"></div>
    <div class="ends"><span>${date(p.times[0])}</span><span>Now</span></div>
    <div class="steps"><button class="btn gh" data-do="step" data-arg="-1" aria-label="The scan before">${icon('left')}</button><button class="btn" data-do="play"></button><button class="btn gh" data-do="step" data-arg="1" aria-label="The next scan">${icon('right')}</button></div><div class="grp" id="moved"></div>`];
}
/** Which moment a place on the chart belongs to. */
export function nearest(x: number): number {
  const p = S.past!, t0 = Date.parse(p.times[0]), t1 = Date.parse(p.times.at(-1)!), at = t0 + Math.max(0, Math.min(1, x)) * (t1 - t0);
  return p.times.reduce((best, t, i) => Math.abs(Date.parse(t) - at) < Math.abs(Date.parse(p.times[best]) - at) ? i : best, 0);
}
/** Everything on the page that changes from one moment to the next. The rest is left alone, so the slider can be held. */
export function drawTime() {
  const p = S.past, box = document.querySelector('#pin .then'), i = S.frame;
  if (S.sec !== 'time' || !p || !box) return;
  const c = card(), used = usedThen(), low = Math.min(...p.used), high = Math.max(...p.used), gap = Math.max(high - low, high * .01), t0 = Date.parse(p.times[0]), t1 = Date.parse(p.times.at(-1)!);
  const x = 5 + (Date.parse(p.times[i]) - t0) / Math.max(1, t1 - t0) * (W - 10), y = H - 12 - (p.used[i] - low) / gap * (H - 30), last = p.times.length - 1, by = p.used[last] - p.used[i];
  box.querySelector('b')!.textContent = isNow() ? 'Now' : moment(p.times[i]);
  box.querySelector('.hero')!.innerHTML = figure(used);
  box.querySelector('small')!.textContent = `used${c ? ` of ${say(c.total)}` : ''}${isNow() ? '' : Math.abs(by) < 1 << 24 ? ', about the same as now' : `, ${say(Math.abs(by))} ${by > 0 ? 'less' : 'more'} than now`}`;
  const svg = document.querySelector('#pin .trace')!, l = svg.querySelector('line')!, dot = svg.querySelector('circle')!;
  l.setAttribute('x1', x.toFixed(1)); l.setAttribute('x2', x.toFixed(1)); dot.setAttribute('cx', x.toFixed(1)); dot.setAttribute('cy', y.toFixed(1));
  svg.querySelector('input')!.value = String(i);
  svg.querySelector('input')!.setAttribute('aria-valuetext', isNow() ? 'Now' : moment(p.times[i]));
  document.querySelector('#pin [data-do=play]')!.innerHTML = player.on ? 'Pause' : isNow() ? 'Play from the start' : 'Play';
  // what is different from the scan before it
  const e = $('#moved');
  const l2 = i ? p.worlds.map(w => ({ w: w.world, by: w.bytes[i] - w.bytes[i - 1], was: w.bytes[i - 1], is: w.bytes[i] })).filter(m => Math.abs(m.by) >= 50 * 2 ** 20).sort((a, b) => Math.abs(b.by) - Math.abs(a.by)).slice(0, 5) : [];
  e.innerHTML = i ? `<h3>What changed ${isNow() ? 'since the scan before' : 'by then'}</h3>${l2.length ? l2.map(m => `<div class="row">${markOf(m.w)}<div>${esc(m.w.name)}<small>${m.was <= 0 ? 'New' : m.is <= 0 ? 'Went away' : `Was ${say(m.was)}`}</small></div><span class="m">${m.by < 0 ? '−' : '+'}${figure(Math.abs(m.by))}</span></div>`).join('') : '<p>Nothing by more than 50 MB.</p>'}` : '<h3>The first scan</h3><p>Everything after this is a change.</p>';
}
whenMoved(drawTime);
export const stopPlaying = () => { if (player.on) play(false); };
