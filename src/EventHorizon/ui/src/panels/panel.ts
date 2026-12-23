import { CATS, RINGS, type Body, type Bundle, type Detail, type World, ringOf } from '../model';
import { S, card, letter } from '../state';
import { ago, amount, color, count, date, dateAgo, esc, escPath, exact, figure, moment, percent, plural, say, since, untouched, shorten } from '../format';
import { icon, markOf } from '../icons';
import { $, V, live } from '../space/stage';
import { chosen, ticking, total } from '../pick';
import { besidePanel, nameOf } from './chrome';
import { updateCard } from '../update';
import { overOverview } from '../app';
import { TONES } from '../space/tone';
import { briefBlock } from './brief';
import { history, moveto, similar, tabs, time, unused } from './more';
import { pictured, thumb } from './viewer';

/* The panel at the right: one page for each section, and one for whatever is selected. */

type Page = [body: string, foot?: string];
const share = (v: number, most: number, c: string) => `<span class="share"><i style="width:${v > 0 ? Math.max(1, Math.min(100, v / Math.max(1, most) * 100)) : 0}%;background:${c}"></i></span>`;
const row = (w: World, sub: string, extra = '') => `<button class="row ${S.pick.has(w.key) ? 'on' : ''}" data-do="pick" data-key="${esc(w.key)}">${markOf(w)}<div>${esc(w.name)}<small>${sub}</small></div>${amount(w.bytes)}${extra}</button>`;

/** Lists that were opened with "Show all". */
const open = new Set<string>();
export const expand = (id: string) => { open.add(id); drawPanel(); };
const FEW = 6;
function some(id: string, items: World[], draw: (w: World) => string, few = FEW) {
  const all = open.has(S.drive + id) || items.length <= few + 1;
  return (all ? items : items.slice(0, few)).map(draw).join('') + (all ? '' : `<button class="more" data-do="expand" data-arg="${esc(S.drive + id)}">Show all ${count(items.length)}</button>`);
}

/* ---------- sections ---------- */

const note = (w: World) => [w.note, untouched(w.days)].filter(Boolean).map(s => esc(s!)).join('. ');
const tick = (w: World, sub: string, off = false, name = esc(w.name)) => `<label class="row ${off ? 'off' : ''}" data-key="${esc(w.key)}"><input type="checkbox" data-tick="${esc(w.key)}" ${S.pick.has(w.key) ? 'checked' : ''} ${off ? 'disabled' : ''}><div title="${esc(w.key)}">${name}<small>${sub}</small></div>${amount(w.bytes)}</label>`;
const ORDER: Record<string, string> = { temp: '#8d919c', cache: '#93aab6', logs: '#7f8794', dup: '#c08468', downloads: '#e0a066', unpacked: '#d6ab84', installers: '#b4bec9', packages: '#86aee6', old: '#dcc08a' };

function bundle(b: Bundle): string {
  const all = b.items.every(w => S.pick.has(w.key)), picks = b.act === 'recycle';
  const button = picks && b.items.length > 1 ? `<button data-do="all" data-arg="${esc(b.id)}">${all ? 'Clear' : 'Select all'}</button>` : b.act === 'windows' ? '<button data-do="cleanup" title="Opens Storage in Windows Settings">Open cleanup</button>' : '';
  return `<div class="grp"><h3><span>${esc(b.title)} ${amount(b.bytes, 'mt')}</span>${button}</h3><p>${text(b)}</p>${some(b.id, b.items, w => picks ? tick(w, note(w)) : row(w, note(w)))}</div>`;
}
/** Says exactly what was found, with the real figures. */
function text(b: Bundle) {
  if (b.id === 'downloads') return `Your Downloads folder contains ${say(b.bytes)} of files that haven’t been modified in 6 months.`;
  if (b.id === 'old') return `${plural(b.count, 'item')} of your own on ${letter()} ${b.count === 1 ? 'has' : 'have'} not changed in over two years. Look before you choose.`;
  return esc(b.text);
}
function cleanup(): Page {
  const d = S.data!, act = d.bundles.filter(b => b.act === 'recycle'), other = d.bundles.filter(b => b.act !== 'recycle'), sel = [...S.pick.values()], c = card(), sum = total(sel), well = S.sec === 'well';
  if (!d.bundles.length) return [`<h2>${well ? 'Nothing left to recover' : 'Temporary files'}</h2><p>${well ? 'New suggestions appear here after the next scan.' : 'Nothing left to clear.'}</p>${well ? goals() : ''}`];
  const bar = act.length > 1 ? `<div class="split" aria-hidden="true">${act.map(b => `<i style="flex:${b.bytes};background:${ORDER[b.id] ?? '#8d919c'}"></i>`).join('')}</div>` : '';
  const head = act.length ? `<span class="hero a">${figure(d.bytes)}</span><h2>${well ? 'could be recovered' : 'of temporary files'}</h2>${bar}<p>${well ? `Nothing is selected for you. Choose what goes, and watch the ruler for the effect.${d.compared ? '' : ' Identical files are still being looked for.'}` : 'Left behind by programs and installers. Nothing is selected for you.'}</p>` : `<h2>${well ? 'Nothing to delete' : 'Temporary files'}</h2><p>A few things are worth a look all the same.</p>`;
  return [head + (well ? goals() : '') + [...act, ...other].map(bundle).join(''), act.length ? `<span class="seg">${sel.length ? `<b>${count(sel.length)} selected</b><br>${c ? `${letter()} would drop to ${percent(c.total - c.free - sum, c.total)}%` : ''}` : 'Nothing selected'}</span><button class="btn" data-do="review" ${sel.length ? '' : 'disabled'}>${sel.length ? `Review ${say(sum)}…` : 'Review'}</button>` : ''];
}

/* ---------- "I need 50 GB" ---------- */

const GOALS = [10, 25, 50, 100];
const unit = () => S.settings.explorerUnits ? 2 ** 30 : 1e9;
const goals = () => `<div class="goal" role="group" aria-label="Free up a certain amount"><span>Free up</span>${GOALS.map(g => `<button data-do="goal" data-arg="${g}" aria-label="${g} GB">${g}</button>`).join('')}<label><input id="goalin" type="text" inputmode="numeric" maxlength="4" placeholder="Other" aria-label="Another amount in gigabytes" autocomplete="off"></label><span>GB</span></div>`;
export const goalOf = (gb: string) => { const n = parseFloat(gb.replace(',', '.')); return n > 0 && n < 1e5 ? n * unit() : 0; };

const TIERS: Record<string, [string, string]> = {
  safe: ['Safe to delete', 'Leftovers, copies, and things programs make again when they need them.'],
  likely: ['Probably safe', 'Installers and archives that look like they have done their work.'],
  yours: ['For you to judge', 'Your own old things, and copies that may be needed in both places. None of these are ticked for you.'],
};
function planPage(): Page {
  const { goal, from, data } = S.plan!, sel = chosen(), sum = total(sel), c = card(), freed = Math.max(0, (c?.free ?? 0) - from), bin = data.bin, have = freed + bin + sum, there = have >= goal * .995;
  const part = (v: number, color: string) => v > 0 ? `<i style="width:${Math.min(100, v / goal * 100)}%;background:${color}"></i>` : '';
  const top = `<button class="to" data-do="goal" data-arg="0">All suggestions</button><h2>Free up ${say(goal)}</h2><div class="reach" aria-hidden="true">${part(freed, 'var(--safe)')}${part(bin, '#8d8d92')}${part(sum, 'var(--amber)')}</div>`;
  if (freed >= goal * .98) return [`${top}<p><b class="ink">Done.</b> ${letter()} has ${say(freed)} more free than when you asked.</p>`];
  const legend = [freed > 0 ? `${say(freed)} freed` : '', bin > 0 ? `${say(bin)} in the Recycle Bin` : '', sum > 0 ? `${say(sum)} selected` : ''].filter(Boolean).join(', ');
  const say_ = bin + freed >= goal * .98 ? `Everything you need is waiting in the Recycle Bin. Empty it, and ${letter()} has the space.`
    : data.found + bin + freed < goal * .995 ? `${data.found > 0 ? `Only ${say(data.found)} can go without a second thought, and it is ticked below.` : 'Nothing is left that can go without a second thought.'} The rest is for you to judge, further down.`
    : there ? `The safest things that add up to it are ticked. Nothing goes until you have looked through the list and said yes.` : 'That is not enough yet. There is more to choose from below.';
  const mine = data.tiers.filter(t => TIERS[t.id] && t.items.length), other = data.tiers.filter(t => !TIERS[t.id]);
  const list = mine.map(t => { const on = t.items.filter(w => S.pick.has(w.key)).length, few = Math.max(FEW, Math.min(14, t.items.filter(w => data.chosen.includes(w.key)).length));
    return `<div class="grp"><h3><span>${TIERS[t.id][0]} ${amount(t.bytes, 'mt')}</span>${on ? `<span class="fine">${count(on)} selected</span>` : ''}</h3><p>${TIERS[t.id][1]}</p>${some('plan' + t.id, t.items, w => tick(w, note(w)), few)}</div>`; }).join('');
  const waiting = bin > 0 ? `<div class="row set"><div>In the Recycle Bin<small>Counts once you empty it</small></div><button class="do" data-do="empty">Empty ${say(bin)}…</button></div>` : '';
  return [`${top}<p>${legend ? `<span class="ink">${legend}</span><br>` : ''}${say_}</p>${waiting}${list}${other.map(bundle).join('')}`,
    sel.length || !bin ? `<span class="seg">${sel.length ? `<b>${count(sel.length)} selected</b><br>${there ? 'Enough' : `${say(Math.max(0, goal - have))} short`}` : 'Nothing selected'}</span><button class="btn" data-do="review" ${sel.length ? '' : 'disabled'}>${sel.length ? `Review ${say(sum)}…` : 'Review'}</button>`
      : `<span class="seg">${say(bin)} to get back</span><button class="btn" data-do="empty">Empty Recycle Bin…</button>`];
}

/* ---------- several things chosen ---------- */

/**
 * Where there is no page at the side, a bar says what is chosen. A page would make room for itself, and every planet would move just
 * when the next one is about to be clicked.
 */
function drawBar(on: boolean) {
  const e = $('#picks'), l = on ? chosen() : [], orbit = S.view === 'orbit';
  live.bar = null;
  e.classList.toggle('on', on);
  $('#stage').classList.toggle('bar', on);
  if (!on) return;
  e.innerHTML = `<div><b>${count(l.length)} selected</b>${amount(total(l))}<small>${orbit ? l.length > 1 ? 'Drag one into the hole and they all go' : 'Drag it into the hole, or hold Ctrl and click more' : 'Hold Ctrl and click for more'}</small></div><button data-do="pickMove">Move to…</button><button data-do="pickKeep" title="Keep, and never suggest deleting">Keep</button><button data-do="unpick">Clear</button><button class="btn bad" data-do="review">Delete…</button>`;
  // beside the figures in the corner, and at the top of a window that has no room there
  const w = e.offsetWidth, h = e.offsetHeight, left = orbit ? Math.max((V.W - w) / 2, 350) : (V.W - w) / 2, high = orbit && left + w > V.W - 140, x = high ? (V.W - w) / 2 : left, y = high ? 68 : V.H - 24 - h;
  Object.assign(e.style, { left: x + 'px', top: y + 'px' });
  live.bar = [x - 6, y - 6, x + w + 6, y + h + 6];
}
const foot = (l: World[]) => `<span class="seg"><b>${count(l.length)} selected</b><br>${say(total(l))}</span><span class="two"><button class="btn gh" data-do="unpick">Clear</button><button class="btn bad" data-do="review">Delete…</button></span>`;

/* ---------- what grew ---------- */

const signed = (by: number, cls = '') => `<span class="m ${cls}">${by < 0 ? '−' : '+'}${figure(Math.abs(by))}</span>`;
function grew(): Page {
  const d = S.data!, f = d.difference;
  if (!f) return [`<h2>What grew</h2><p>This compares one scan with an earlier one, and there is only one so far. After the next scan you can see here what filled up ${letter()}.</p>`, `<span class="seg"></span><button class="btn gh" data-do="scan" data-arg="${esc(S.drive)}">Scan ${letter()} again</button>`];
  const others = f.others.length > 1 ? `<div class="goal" role="group" aria-label="Compare with"><span>Since</span>${f.others.map(t => `<button data-do="since" data-arg="${esc(t)}" class="${t === f.with ? 'on' : ''}" aria-pressed="${t === f.with}">${since(t).replace(' minutes', ' min').replace(' ago', '')}${/^\d/.test(since(t)) ? ' ago' : ''}</button>`).join('')}</div>` : '';
  const was = (w: World) => w.note ? esc(w.note) : `Was ${say(Math.max(0, w.bytes - w.by!))}, now ${say(w.bytes)}`, most = Math.abs(d.rows[0]?.by ?? 1);
  return [`<span class="hero a">${signed(f.net)}</span><h2>on ${letter()} since ${moment(f.with)}</h2>${others}<p>${d.rows.length ? 'These gained the most. A change under 25 MB is left out.' : f.shrank.length ? 'Nothing gained more than 25 MB.' : 'Nothing gained or lost more than 25 MB.'}</p>`
    + some('grew', d.rows, w => `<button class="row ${S.pick.has(w.key) ? 'on' : ''}" data-do="pick" data-key="${esc(w.key)}">${markOf(w)}<div>${esc(w.name)}<small>${was(w)}<br>${escPath(w.in)}</small></div>${signed(w.by!)}${share(w.by!, most, color(w))}</button>`, 14)
    + (f.shrank.length ? `<div class="grp"><h3>Got smaller, or went</h3>${some('shrank', f.shrank, w => `<div class="row">${markOf(w)}<div>${esc(w.name)}<small>${w.key.startsWith('gone:') ? 'No longer there' : was(w)}<br>${escPath(w.in)}</small></div>${signed(w.by!, 'mt')}</div>`)}</div>` : '')];
}

const PAGES: Partial<Record<typeof S.sec, () => Page>> = {
  storage() {
    const c = card();
    if (!c) return ['<h2>My Storage</h2>'];
    const used = c.total - c.free, hidden = Math.max(0, used - c.read), most = Math.max(...c.byCategory, hidden);
    return [`<h2>My Storage</h2>${briefBlock()}<p>Pick a drive to see its files in orbit, or a category to leave only that in view.</p>` + S.drives.map(d => {
      const on = d.root === S.drive, u = d.total - d.free, k = on ? 'var(--amber)' : '#8d8d92';
      return `<button class="row ${on ? 'on' : ''}" data-do="${on ? '' : 'drive'}" data-arg="${esc(d.root)}" aria-pressed="${on}">${icon('storage', k)}<div>${letter(d.root)} ${esc(d.label)}</div><span class="m">${say(u)}<i>of ${say(d.total)}</i></span><small class="under">${percent(u, d.total)}% occupied${d.scannedUtc ? `, scanned ${since(d.scannedUtc)}` : ', not scanned yet'}</small>${share(u, d.total, k)}</button>`;
    }).join('') + (c.scannedUtc ? `<div class="grp"><h3>What is on ${letter()}</h3><p>${plural(c.files, 'file')} in ${plural(c.folders, 'folder')}.${c.partial ? ' The scan was stopped early, so this is only part of it.' : ''}</p></div>` + CATS.map((k, i) => `<button class="row ${S.cat === i ? 'on' : ''}" data-do="category" data-arg="${i}" aria-pressed="${S.cat === i}">${icon(k.key, k.color)}<div>${k.name}${S.cat === i ? '<small>Showing only these. Choose again for everything</small>' : ''}</div>${amount(c.byCategory[i])}${share(c.byCategory[i], most, k.color)}</button>`).join('')
      + (hidden > used * .004 && !c.partial ? `<div class="row">${icon('info', '#8d8d92')}<div>Kept private by Windows<small>${c.denied ? `${plural(c.denied, 'folder')} that no app may read, such as restore points, and the drive’s own records` : 'The drive’s own records'}</small></div>${amount(hidden)}${share(hidden, most, '#5c5f68')}</div>` : '') : '')];
  },
  large() {
    const d = S.data!, c = card();
    return [`<h2>Large files</h2><p>${d.count ? `${plural(d.count, 'file')} over 1 GB hold${d.count === 1 ? 's' : ''} ${say(d.bytes)}, which is ${percent(d.bytes, c?.read ?? 1, 0)}% of everything that was scanned on ${letter()}.` : `No single file on ${letter()} is larger than 1 GB. These are the largest.`}</p>` + d.rows.map(w => row(w, `${escPath(w.in)}<br>${untouched(w.days)}`, share(w.bytes, d.rows[0].bytes, color(w)))).join('')];
  },
  apps() {
    const d = S.data!, own = d.rows.filter(w => w.lock === 'program'), data = d.rows.filter(w => w.lock !== 'program');
    const list = (id: string, l: World[]) => some(id, l, w => row(w, `${w.note && w.note !== 'Windows' ? esc(w.note) + '. ' : ''}${untouched(w.days)}`, share(w.bytes, d.rows[0].bytes, color(w))), 12);
    return [`<span class="hero">${figure(d.bytes)}</span><h2>of applications</h2><p>Installed programs and the data they keep. Games are counted on their own.</p>${own.length ? `<div class="grp"><h3><span>Installed ${amount(total(own), 'mt')}</span></h3><p>Removing one starts its own uninstaller.</p>${list('own', own)}</div>` : ''}${data.length ? `<div class="grp"><h3><span>Kept by programs ${amount(total(data), 'mt')}</span></h3><p>Settings, downloads and saved data. Look before you choose.</p>${list('data', data)}</div>` : ''}`];
  },
  dup() {
    const d = S.data!, sel = [...S.pick.values()];
    if (!d.bundles.length) return [`<h2>Duplicate files</h2><p>${d.compared ? `No identical files over 1 MB among your own files on ${letter()}.` : S.settings.findDuplicates ? 'Your files are being compared. This can take a minute the first time.' : 'Looking for duplicates is turned off in Settings.'}</p>`];
    const spare = d.bundles.flatMap(b => b.items.slice(1)).filter(w => !w.lock && !w.kept);
    // copies share a name, so the folder each is in goes first
    const group = (b: Bundle) => `<div class="grp"><h3><span>${esc(b.title)}</span>${amount(b.items[0].bytes, 'mt')}</h3>${b.items.map((w, i) => tick(w, [i === 0 ? 'Oldest copy' : '', w.name === b.title ? '' : esc(w.name), w.lock ? 'Belongs to a program' : w.kept === 'yes' ? 'On your keep list' : untouched(w.days)].filter(Boolean).join('. '), !!w.lock, escPath(shorten(w.in)))).join('')}</div>`;
    const many = open.has(S.drive + 'dups') ? d.bundles : d.bundles.slice(0, 12);
    return [`<span class="hero a">${figure(d.bytes)}</span><h2>held by copies</h2><p>${plural(d.count, 'file')} ${d.count === 1 ? 'exists' : 'exist'} more than once. They match byte for byte, so one of each is enough. Tick the ones to remove.</p><button class="act" data-do="spare">${icon('check')}${spare.every(w => S.pick.has(w.key)) ? 'Clear the selection' : 'Select every copy except the oldest'}</button>` + many.map(group).join('') + (many.length < d.bundles.length ? `<button class="more" data-do="expand" data-arg="${esc(S.drive + 'dups')}">Show all ${count(d.bundles.length)}</button>` : ''),
      `<span class="seg">${sel.length ? `<b>${count(sel.length)} selected</b><br>One of each stays` : 'Nothing selected'}</span><button class="btn" data-do="review" ${sel.length ? '' : 'disabled'}>${sel.length ? `Review ${say(total(sel))}…` : 'Review'}</button>`];
  },
  similar: () => similar(id => open.has(S.drive + id)),
  unused, moveto, history, time,
  temp: () => cleanup(),
  grew,
  well: () => S.plan ? planPage() : cleanup(),
  bin() {
    const d = S.data!;
    if (!d.rows.length) return ['<h2>Recently deleted</h2><p>The Recycle Bin is empty. Files you delete are held here, in the closest orbit, until you empty it.</p>'];
    return [`<h2>Recently deleted</h2><p>These wait in the Windows Recycle Bin. They still take up space on ${letter()} until you empty it, and you can restore any of them before that.</p>` + d.rows.map(w => `<div class="row" data-key="${esc(w.key)}">${markOf(w)}<div>${esc(w.name)}<small>From ${escPath(w.in)}<br>${w.days <= 0 ? 'Deleted today' : w.days === 1 ? 'Deleted yesterday' : `Deleted ${ago(w.days)} ago`}</small></div>${amount(w.bytes)}<button class="do" data-do="restore" data-key="${esc(w.key)}">Restore</button></div>`).join('') + (d.count > d.rows.length ? `<p class="mt">and ${count(d.count - d.rows.length)} more</p>` : ''),
      `<span class="seg">${amount(S.facts?.bin ?? d.bytes)} in the bin</span><button class="btn gh" data-do="empty">Empty Recycle Bin…</button>`];
  },
  settings() {
    const s = S.settings, item = (k: string, on: boolean, name: string, say: string) => `<label class="row set"><div>${name}<small>${say}</small></div><input class="switch" type="checkbox" data-set="${k}" ${on ? 'checked' : ''}></label>`;
    return ['<h2>Settings</h2>' + (S.newest ? updateCard() : '') + item('startWithWindows', s.startWithWindows, 'Start with Windows', s.startWithWindows ? 'On, so the app opens when this PC starts' : 'Off, so the app only opens when you open it')
      + item('motion', s.motion, 'Orbital motion', 'Turn off to hold every planet still') + `<div class="row set"><div>Colour of the disc<small>${TONES[s.disc].name}</small></div><div class="discs" role="group" aria-label="Colour of the disc">${Object.entries(TONES).map(([k, t]) => `<button data-do="disc" data-arg="${k}" class="${k === s.disc ? 'on' : ''}" aria-pressed="${k === s.disc}" aria-label="${t.name}" title="${t.name}" style="--c:${t.css}"></button>`).join('')}</div></div>` + item('dim', s.dim, 'Dim the disc', 'Lower brightness for long sessions') + item('sounds', s.sounds, 'Quiet sounds', 'A soft rumble when something falls into the hole')
      + item('brief', s.brief, 'Summary when the app opens', 'Once a day, when a lot has changed or a drive is nearly full') + item('showHidden', s.showHidden, 'Show hidden files', 'Things Windows hides, such as the page file') + item('explorerUnits', s.explorerUnits, 'Match File Explorer', 'Count 1 GB as 1,073,741,824 bytes, so figures agree with Windows')
      + `<div class="grp"><h3>Low space</h3></div>` + item('watch', s.watch, 'Warn me when a drive is nearly full', 'Keeps a small icon by the clock after you close the window. To be warned from the moment this PC starts, turn on Start with Windows too')
      + (s.watch ? `<div class="goal" role="group" aria-label="Warn below"><span>Below</span>${[5, 10, 25, 50].map(g => `<button data-do="watchBelow" data-arg="${g}" class="${g === s.watchBelow ? 'on' : ''}" aria-pressed="${g === s.watchBelow}">${g} GB</button>`).join('')}</div>` : '')
      + `<div class="grp"><h3>Scanning</h3><p>Only names, sizes and dates are read, and they never leave this PC.</p></div>` + item('findDuplicates', s.findDuplicates, 'Look for identical files', 'Compares your own files over 1 MB after a scan')
      + `<div class="row set"><div>Never scan${s.skip.length ? '' : '<small>No folders are left out</small>'}</div><button class="mt" data-do="addSkip">Add a folder…</button></div>${s.skip.map(f => `<div class="row">${icon('folder')}<div>${escPath(f)}</div><button class="mt" data-do="removeSkip" data-arg="${esc(f)}">Remove</button></div>`).join('')}`
      + `<div class="grp"><h3>Keep list</h3><p>${s.keep.length ? 'Never suggested, and the app asks before any of these go.' : 'Things you never want suggested for deletion. Right-click anything and choose Keep.'}</p>${s.keep.map(f => `<div class="row">${icon('keep')}<div>${escPath(f)}</div><button class="mt" data-do="unkeep" data-arg="${esc(f)}">Remove</button></div>`).join('')}</div>`
      + '<div class="grp"><h3>Drives</h3></div>' + S.drives.map(d => `<div class="row set"><div>${letter(d.root)} ${esc(d.label)}<small>${d.scannedUtc ? `${plural(d.files, 'file')}, scanned ${since(d.scannedUtc)}` : 'Not scanned yet'}</small></div><button class="mt" data-do="scan" data-arg="${esc(d.root)}">Scan now</button></div>`).join('')
      + `<div class="grp"><h3>Event Horizon ${esc(S.version)}</h3></div>`
      + item('updates', s.updates, 'Tell me about new versions', 'Asks GitHub once a day for the newest version number, and sends nothing about you or your files')
      + `<div class="row set"><div>Look for a new version<small>${S.newest ? 'There is one' : 'Asks GitHub now'}</small></div><button class="mt" data-do="lookForUpdate">Look now</button></div><div class="row set"><div>Tips<small>The four short hints from the first time</small></div><button class="mt" data-do="tipsAgain">Show again</button></div>`
      + `<div class="grp"><p>What you delete goes to the Windows Recycle Bin. Something larger than the whole bin can only go for good, and the app asks first. Windows’ own files and installed programs cannot be deleted from here.</p></div>`];
  },
  search() {
    const d = S.data!, f = S.found, chips = f?.chips.length ? `<div class="chips" style="padding:0 0 14px">${f.chips.map(c => `<button class="chip" data-do="unchip" data-arg="${esc(c.said)}" title="Search for these words instead">${esc(c.label)}${icon('close')}</button>`).join('')}</div>` : '';
    return [`<h2>${esc(S.query)}</h2>${chips}<p>${d.count ? `${plural(d.count, 'match', 'matches')}, ${say(d.bytes)} together.${d.count > d.rows.length ? ` These are the best ${count(d.rows.length)}.` : ''}` : 'Nothing matches.'}</p>` + d.rows.map(w => row(w, `${escPath(w.in)}<br>${untouched(w.days)}`)).join('')];
  },
};

/* ---------- the selected planet ---------- */

const ages = [...RINGS].reverse();
function detail(b: Body, d: Detail | null): Page {
  const w = d?.world ?? b.w, c = card(), all = c ? c.read || c.total - c.free : 1, several = w.key.startsWith('~'), src = (kind: string) => `${kind}?p=${encodeURIComponent(w.key)}`;
  let look = '';
  if (d?.preview && !d.missing) {
    if (d.preview === 'text') look = d.text ? `<div class="look"><pre>${esc(d.text)}</pre></div>` : '';
    else if (d.preview === 'audio') look = `<div class="look"><audio controls preload="none" src="${src('media')}"></audio></div>`;
    else if (d.preview === 'video') look = `<div class="look wait"><video controls preload="none" poster="${src('thumb')}" src="${src('media')}"></video></div>`;
    else look = `<button class="look wait" ${pictured(w) ? 'data-do="viewAround"' : 'data-do=""'} aria-label="Preview"><img alt="" src="${src('thumb')}" ${d.preview === 'image' ? `data-else="${src('media')}"` : ''}></button>`;
  }
  const shots = S.shots?.key === w.key && S.shots.count ? S.shots : null, few = shots ? shots.items.filter(pictured).slice(0, 4) : [];
  if (shots && few.length) look = `<button class="strip" data-do="viewShots"><span>${few.map(i => `<img alt="" src="${thumb(i)}">`).join('')}</span>${icon('image')}Look through ${plural(shots.count, 'photo or video', 'photos and videos')}</button>`;
  const listed = S.settings.keep.some(k => k.toLowerCase() === w.key.toLowerCase());
  const verdict = d?.verdict ? `<div class="verdict ${d.verdict.level}"><b>${esc(d.verdict.title)}</b><span>${esc(d.verdict.text)}</span></div>` : '';
  const kind = several ? plural(w.files, 'item') : d ? w.folder ? `Folder with ${plural(w.files, 'file')}` : d.kind : w.folder ? 'Folder' : CATS[w.cat].name;
  const inside = d?.contents.length ? `<div class="grp" style="margin-bottom:18px"><h3>${several ? 'What it covers' : 'Contents'}${several ? '' : `<button data-do="enter">Look inside</button>`}</h3>${d.contents.map(k => `<button class="row" data-do="inside" data-key="${esc(k.key)}">${markOf(k)}<div>${esc(k.name)}</div>${amount(k.bytes)}${share(k.bytes, w.bytes, color(k))}</button>`).join('')}${d.inside > d.contents.length ? `<p class="mt" style="margin:6px 0 0 31px">and ${count(d.inside - d.contents.length)} more</p>` : ''}</div>` : '';
  const act = (name: string, i: string, label: string, more = '', cls = '') => `<button class="act ${cls}" data-do="${name}">${icon(i)}${label}${more}</button>`;
  const acts = several ? act('folder', 'folder', 'Show in File Explorer') + act('delete', 'bin', 'Delete…', '<kbd>Del</kbd>', 'del')
    : (w.folder ? act('enter', 'enter', 'Look inside', '<kbd>Double-click</kbd>') : w.lock === 'windows' ? '' : act('open', 'open', 'Open')) + act('reveal', 'folder', 'Show in File Explorer') + act('parent', 'overview', 'Go to the folder it is in') + (d && d.guard !== 'no' ? act('move', 'move', 'Move to…') : '') + (w.lock !== 'windows' && (listed || w.kept !== 'yes') ? act('keep', 'keep', listed ? 'Take off the keep list' : 'Keep, never suggest') : '') + act('properties', 'info', 'Properties')
      + (d?.uninstall ? act('uninstall', 'bin', 'Uninstall…', '', 'del') : d && d.guard !== 'no' ? act('delete', 'bin', 'Delete…', '<kbd>Del</kbd>', 'del') : '');
  const at = ringOf(w.days);
  // a copied file keeps the date it was last written, which can be older than the copy itself
  const days = !w.folder && d?.modifiedUtc ? Math.max(0, Math.floor((Date.now() - Date.parse(d.modifiedUtc)) / 864e5)) : w.days;
  const changed = `${!w.folder && d?.modifiedUtc ? date(d.modifiedUtc) : dateAgo(w.days)}, ${days <= 0 ? 'today' : `${ago(days)} ago`}`;
  return [`<h2>${esc(w.name)}</h2><p style="margin-bottom:16px">${esc(kind)}${w.file && w.file !== w.name && !several ? `, <span class="m">${esc(w.file)}</span>` : ''}</p><span class="hero">${figure(w.bytes)}</span>
    <div class="fine">${d ? `<span class="m">${exact(several ? w.bytes : d.length)}</span>, ` : ''}${w.bytes / all < .0001 ? 'less than 0.01' : percent(w.bytes, all, w.bytes / all < .001 ? 2 : 1)}% of what is on ${letter(w.key.startsWith('~') ? S.drive : w.key)}${w.online ? '<br>Kept in OneDrive and takes almost no space here' : ''}</div>
    ${look}${verdict}
    <div class="age" aria-label="${esc(untouched(w.days))}">${['This month', 'This year', '1–2 years', '2+ years'].map((t, i) => `<span class="${ages[i] === RINGS[at] ? 'on' : ''}">${t}</span>`).join('')}</div>
    <dl><dt>${w.folder ? 'Changed' : 'Modified'}</dt><dd>${changed}</dd>${d?.createdUtc ? `<dt>Created</dt><dd>${date(d.createdUtc)}</dd>` : ''}<dt>Location</dt><dd class="path">${escPath(w.in)}</dd>${d?.copies.length ? `<dt>Also in</dt><dd class="path">${d.copies.map(p => escPath(p.replace(/\\[^\\]+$/, ''))).join('<br>')}</dd>` : ''}</dl>
    ${inside}<div class="acts">${acts}</div>`];
}

let was = '', before = '';
export function drawPanel() {
  const ready = S.data && (overOverview() || S.data.section === S.sec);
  let page = S.sel ? detail(S.sel, S.detail) : S.view === 'orbit' && !S.folder && !S.skip.length && PAGES[S.sec] ? ready ? PAGES[S.sec]!() : undefined : null;
  // a page with a list of its own says at the bottom what is chosen
  if (page && !S.sel && !S.plan) page = [tabs() + page[0], page[1]];
  const several = !S.sel && S.pick.size > 0 && !ticking();
  if (page && several) page = [page[0], foot(chosen())];
  if (page !== undefined) drawBar(several && !page);
  if (page === undefined) return; // still on its way: the old page stays until it is there
  const p = $('#panel');
  p.classList.toggle('on', !!page);
  if (page) {
    const pin = $('#pin'), key = S.sel ? 'd' + S.sel.id : S.sec + S.drive + (S.plan ? 'plan' : ''), html = page[0], y = pin.scrollTop;
    // the same page again keeps its place, and a film that is playing goes on playing
    // with only a tick more or less the page stays as it is, so that its pictures do not blink
    const bare = (s: string) => s.replace(/ checked/g, '');
    if (key === was && html !== before && bare(html) === bare(before)) for (const t of pin.querySelectorAll<HTMLInputElement>('[data-tick]')) t.checked = S.pick.has(t.dataset.tick!);
    else if (html !== before || key !== was) {
      pin.innerHTML = html;
      pin.scrollTop = key === was ? y : 0;
    }
    was = key; before = html;
    $('#phead').innerHTML = S.sel ? `${esc(S.sel.w.name)} ${amount(S.sel.w.bytes, 'mt')}` : esc(S.plan ? `Free up ${say(S.plan.goal)}` : S.sec === 'search' ? S.query : nameOf(S.sec));
    atTop();
    $('#pfoot').className = page[1] ? 'foot' : '';
    $('#pfoot').innerHTML = page[1] ?? '';
  }
  besidePanel();
}

const atTop = () => $('#panel').classList.toggle('down', $('#pin').scrollTop > 34);
$('#pin').addEventListener('scroll', atTop, { passive: true });

/** Everything the panel lists, to find what a click was on. */
export function listed(key: string): World | undefined {
  const d = S.data;
  return S.detail?.contents.find(w => w.key === key) ?? d?.rows.find(w => w.key === key) ?? d?.bundles.flatMap(b => b.items).find(w => w.key === key) ?? S.plan?.data.tiers.flatMap(b => b.items).find(w => w.key === key) ?? S.pick.get(key) ?? d?.worlds.find(w => w.key === key);
}

// a picture that Windows cannot make small is shown as it is, and one that cannot be shown at all leaves no hole
$('#pin').addEventListener('error', e => {
  const t = e.target as HTMLElement;
  if (t instanceof HTMLImageElement) { const other = t.dataset.else; if (other) { delete t.dataset.else; t.src = other; } else if (t.closest('.shot,.strip')) t.classList.add('none'); else t.closest('.look')?.remove(); }
  else if (t instanceof HTMLVideoElement && t.closest('.look')) t.closest('.look')!.innerHTML = '<p class="mt" style="margin:18px">This film can’t be played here. Open plays it in your usual app.</p>';
}, true);
$('#pin').addEventListener('load', e => { (e.target as HTMLElement).closest?.('.look')?.classList.remove('wait'); }, true);
