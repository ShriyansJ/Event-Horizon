import { CATS, type Facts, type Section } from '../model';
import { S, card, letter, reduced } from '../state';
import { amount, count, esc, figure, percent, say, since, size } from '../format';
import { icon } from '../icons';
import { $, V, measurePanel, panelWidth } from '../space/stage';
import { canGoUp } from '../app';
import { isNow, usedThen } from '../time';
import { moment } from '../format';
import { nameOfTab, parentOf } from './more';
import { wear } from '../space/tone';

/* Everything around the picture: the sidebar, the bar at the top, and the readout in the corner. */

const $$ = (s: string) => [...document.querySelectorAll<HTMLElement>(s)];
export const SECTIONS: ([Section, string] | null)[] = [
  ['overview', 'Overview'], ['storage', 'My Storage'], ['large', 'Large Files'], ['apps', 'Applications'], ['dup', 'Duplicate Files'], ['temp', 'Temporary Files'], ['grew', 'What Grew'], ['bin', 'Recently Deleted'], null, ['well', 'Gravity Well'], ['settings', 'Settings'],
];
export const nameOf = (s: Section) => s === 'search' ? 'Search' : nameOfTab(s) ?? SECTIONS.find(x => x?.[0] === s)?.[1] ?? '';
const some = (bytes: number) => bytes > 0 ? figure(bytes) : '';
const FIGURES: Partial<Record<Section, (f: Facts) => string>> = {
  large: f => f.large ? count(f.large) : '', apps: f => some(f.apps), dup: f => some(f.copies), temp: f => some(f.temporary), grew: f => Math.abs(f.grew) < 50 << 20 ? '' : (f.grew < 0 ? '−' : '+') + figure(Math.abs(f.grew)), bin: f => some(f.bin), well: f => some(f.well),
};

$('#nav').insertAdjacentHTML('beforeend', SECTIONS.map(s => s ? `<button data-do="section" data-arg="${s[0]}" class="${s[0]}" title="${s[1]}">${icon(s[0])}<span>${s[1]}</span><span class="m"></span></button>` : '<div class="gap"></div>').join(''));
$('#views').innerHTML = ['Orbit', 'Galaxy', 'Explorer', 'Treemap'].map((v, i) => `<button data-do="mode" data-arg="${v.toLowerCase()}" title="${v} (${i + 1})">${v}</button>`).join('');

export function drawChrome() {
  wear();
  const c = card();
  for (const b of $$('#nav button')) {
    const s = b.dataset.arg as Section, on = s === parentOf(S.sec);
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    const html = s === 'storage' ? c ? percent(c.total - c.free, c.total, 0) + '<i>%</i>' : '' : s === 'settings' ? S.newest ? '<i class="new">Update</i>' : '' : S.facts ? FIGURES[s]?.(S.facts) ?? '' : '', e = b.lastElementChild!;
    if (e.innerHTML !== html) e.innerHTML = html;
  }
  $('#nav .settings').classList.toggle('fresh', !!S.newest);
  const at = $('#nav .on') as HTMLElement | null;
  $('#mark').style.opacity = at ? '1' : '0';
  if (at) $('#mark').style.transform = `translateY(${at.offsetTop + (at.offsetHeight - 36) / 2 + 1}px)`;
  for (const b of $$('#views button')) { const on = b.dataset.arg === S.view; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
  crumbs();
  drawScan();
  readout();
  empty();
  const flat = S.view === 'explorer' || S.view === 'treemap';
  $('#read').style.opacity = flat ? '0' : '';
  $('#read').style.pointerEvents = flat ? 'none' : '';
  $('#ctl').hidden = flat;
  $('#gl').style.visibility = S.view === 'explorer' ? 'hidden' : 'visible';
  $('#app').classList.toggle('max', S.maximized);
}

/** Makes room for the panel, which slides over the right of the stage. */
export function besidePanel() {
  measurePanel();
  const w = panelWidth(), free = V.W - w;
  $('#ctl').style.right = w + 20 + 'px';
  $('#ctl').classList.toggle('up', free < 500);
  const top = $('#top');
  top.style.right = w + 'px';
  top.classList.toggle('open', w > 0);
  top.classList.toggle('tight', free < 760);
  top.classList.toggle('mini', free < 500);
  top.classList.toggle('snug', free < 960);
  Object.assign($('#toast').style, { left: free / 2 + 'px', maxWidth: Math.min(520, free - 32) + 'px' });
  $<HTMLInputElement>('#q').placeholder = free < 760 ? 'Search' : 'Search everything';
}

function crumbs() {
  const from = S.view === 'explorer' ? S.crumbs : S.data?.section === S.sec || S.folder ? S.data?.crumbs ?? [] : [], parts: { name: string; to?: string }[] = [];
  const name = S.sec === 'search' ? `“${S.query}”` : S.cat !== null ? CATS[S.cat].name : nameOf(S.sec);
  if (!canGoUp() && S.view !== 'explorer') { if (S.cat !== null && S.sec !== 'storage') parts.push({ name: letter(), to: '' }); parts.push({ name }); }
  else {
    if (S.sec !== 'overview' || S.cat !== null) parts.push({ name, to: '' });
    const list = from.length ? from : [{ name: letter(), path: S.drive }];
    // a long way down only the start and the end are worth reading
    const short = list.length > 4 ? [list[0], null, ...list.slice(-2)] : list;
    for (const c of short) parts.push(c ? { name: c.name, to: c.path } : { name: '…', to: list.at(-3)!.path });
    if (S.skip.length && S.view !== 'explorer') parts.push({ name: 'Smaller items' });
  }
  const html = parts.map((p, i) => i === parts.length - 1 ? `<span title="${esc(p.name)}">${esc(p.name)}</span>` : `<button data-do="visit" data-arg="${esc(p.to ?? '')}" title="${esc(p.to || p.name)}">${esc(p.name)}</button><em>/</em>`).join('');
  if ($('#crumb').innerHTML !== html) $('#crumb').innerHTML = html;
}

/** The last part matters most. The bar is laid out backwards, so that when it is narrow the first parts go, whole, instead of being cut short. */
const scanLine = (end: string, ...rest: string[]) => end + rest.map(r => `<span>${r}</span>`).join('');
const stop = (drive: string) => `<button data-do="cancel" data-arg="${esc(drive)}">Cancel</button>`;

export function drawScan() {
  const s = S.scan, c = card(), e = $('#scan');
  let html: string;
  if (s && s.drive === S.drive) html = scanLine(stop(s.drive), `<span class="m">${count(s.files)}</span> files`, `Scanning <span class="m">${esc(last(s.at))}</span>,`);
  else if (s) html = scanLine(stop(s.drive), `<span class="m">${count(s.files)}</span> files`, `Scanning ${letter(s.drive)},`);
  else if (S.look && S.sec !== 'similar') html = scanLine('<button data-do="stopLooking">Stop</button>', `Looking at photos${S.look.total ? `, <span class="m">${percent(S.look.done, S.look.total, 0)}%</span>` : ''}`);
  else if (S.compare) html = scanLine(`<span>Comparing files${S.compare.total ? `, <span class="m">${percent(S.compare.done, S.compare.total, 0)}%</span>` : ''}</span>`);
  else if (!c?.scannedUtc) html = c ? `<button data-do="scan" data-arg="${esc(c.root)}">Scan ${letter()}</button>` : '';
  else html = scanLine(`<button data-do="scan" data-arg="${esc(c.root)}">Scan again</button>`, c.partial ? 'The scan was stopped, so this is only part' : `Scanned ${since(c.scannedUtc)}`);
  if (e.innerHTML !== html) e.innerHTML = html;
}
const last = (path: string) => { const p = path.split('\\').filter(Boolean), t = p.slice(0, 3).join('\\'); return t.length > 34 ? t.slice(0, 33) + '…' : t + (p.length === 1 ? '\\' : ''); };

function empty() {
  const e = $('#empty'), c = card(), d = S.data;
  let html = '';
  if (S.view === 'orbit' && !S.sel && d) {
    if (d.key === 'none' && !(S.scan?.drive === S.drive) && c) html = `<b>${letter()} has not been scanned yet</b>Scanning only reads names and sizes. Nothing is changed.<br><button class="btn" data-do="scan" data-arg="${esc(c.root)}">Scan ${letter()}</button>`;
    else if (d.key.startsWith('folder:') && !d.worlds.length) html = '<b>Nothing in here takes up space</b>';
    else if (S.cat !== null && !d.worlds.length) html = `<b>No ${CATS[S.cat].name.toLowerCase()} on ${letter()}</b>`;
    else if (S.sec === 'search' && !d.count) html = '<b>Nothing matches</b>Try fewer words, or part of a name.';
  }
  e.hidden = !html;
  if (html && e.innerHTML !== html) e.innerHTML = html;
}

let drivesShown = '';
function readout() {
  const c = card(), e = $('#read');
  if (!c) return;
  const chips = S.drives.map(d => `${d.root}${d.label}`).join();
  if (chips !== drivesShown || !$('#ticks')) {
    drivesShown = chips;
    e.innerHTML = `<div id="drv" role="group" aria-label="Drive">${S.drives.map(d => `<button data-do="drive" data-arg="${esc(d.root)}">${letter(d.root)} ${esc(d.label)}</button>`).join('')}</div><div class="n"><span></span><i></i></div><div id="ticks" aria-hidden="true">${'<i></i>'.repeat(100)}</div><p></p>`;
    rolled = '';
  }
  for (const b of $$('#drv button')) { const on = b.dataset.arg === S.drive; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.title = on ? 'My Storage' : `Switch to ${b.textContent}`; }
  const past = S.sec === 'time' && !!S.past && S.past.drive === S.drive && !isNow(), used = usedThen(), one = c.total / 100, picked = S.sec === 'well' ? [...S.pick.values()].reduce((s, w) => s + w.bytes, 0) : 0, bin = past ? 0 : S.facts?.bin ?? 0;
  const go = Math.round((picked + bin) / one), all = Math.round(used / one), colors: string[] = [];
  let sum = 0;
  c.byCategory.forEach((b, k) => { sum += b; while (colors.length < Math.round(sum / one)) colors.push(CATS[k].color); });
  $$('#ticks i').forEach((t, i) => { const color = i < all ? colors[i] ?? '#5c5f68' : ''; if (t.dataset.c !== color) { t.dataset.c = color; t.style.background = color; } t.className = i < all && i >= all - go ? 'go' : ''; });
  $('#read .n i').textContent = `used of ${say(c.total)}`;
  const html = past ? `<span class="m">${percent(used, c.total)}%</span> occupied<br>How it was, ${moment(S.past!.times[S.frame])}` : picked ? `<span class="m">${percent(used, c.total)}%</span> now, <span class="m">${percent(used - picked - bin, c.total)}%</span> after your selection`
    : `<span class="m">${percent(used, c.total)}%</span> occupied, <span class="m">${say(c.free)}</span> free${bin ? `<br>${amount(bin)} waiting in the Recycle Bin` : ''}${c.scannedUtc && S.sec !== 'well' ? '<br><button data-do="goal" data-arg="ask">Free up space…</button>' : ''}`;
  if ($('#read p').innerHTML !== html) $('#read p').innerHTML = html;
}

let value: number | null = null, rolled = '', of = '';
/** The big number rolls to its new value, so a change is seen and not just there. */
export function roll(dt: number) {
  const c = card(), e = document.querySelector('#read .n span');
  if (!c || !e) return;
  const to = S.sec === 'time' ? usedThen() : c.total - c.free;
  if (of !== c.root || value === null || reduced) { value = value === null || reduced ? to : value; of = c.root; }
  value = Math.abs(to - value) < to * .0008 ? to : value + (to - value) * Math.min(1, dt * 5);
  const t = size(value).join(' ');
  if (t !== rolled) e.textContent = rolled = t;
}
