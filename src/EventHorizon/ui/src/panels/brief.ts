import type { Brief } from '../model';
import { S, card, letter } from '../state';
import { esc, figure, percent, plural, say } from '../format';
import { icon } from '../icons';
import { $, V, live } from '../space/stage';
import { asking } from './ask';
import { viewing } from './viewer';

/* The state of the drive in a few words: once a day when the app opens, and always at the top of My Storage. */

const GB = 2 ** 30;
/** Since when, as somebody would say it. */
function over(iso: string) {
  const d = Math.round((Date.now() - Date.parse(iso)) / 864e5);
  return d < 1 ? 'since earlier today' : d === 1 ? 'since yesterday' : d < 25 ? `in ${plural(d, 'day')}` : d < 45 ? 'in a month' : `in ${plural(Math.round(d / 30.4), 'month')}`;
}
const soon = (days: number) => days < 14 ? plural(Math.max(1, days), 'day') : days < 60 ? plural(Math.round(days / 7), 'week') : plural(Math.round(days / 30.4), 'month');
const full = () => { const c = card(); return c ? (c.total - c.free) / c.total : 0; };
const list = (l: string[]) => l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`;

/** The words, or nothing when there is nothing to tell. */
export function words(b: Brief): { title: string; text: string } | null {
  const c = card();
  if (!c) return null;
  const more = b.with && Math.abs(b.net) >= .1 * GB, from = b.grew.filter(w => w.by! >= .1 * GB).map(w => `${esc(w.name)} <span class="nb">(+${say(w.by!)})</span>`);
  const title = more ? `${b.net > 0 ? 'You gained' : 'You cleared'} <span class="m">${figure(Math.abs(b.net))}</span> on ${letter()} ${over(b.with!)}` : `${letter()} is <span class="m">${percent(c.total - c.free, c.total, 0)}%</span> full`;
  const text = [more && from.length ? `${b.net > 0 ? 'Mostly' : 'These still grew:'} ${list(from)}.` : '', `${more ? `${letter()} is ${percent(c.total - c.free, c.total, 0)}% full, with` : 'There is'} ${say(c.free)} free.`, b.fullIn ? `At this pace it is full in about ${soon(b.fullIn)}.` : ''].filter(Boolean).join(' ');
  return { title, text };
}
const buttons = (b: Brief) => [
  b.safe > .05 * GB ? `<button class="btn" data-do="section" data-arg="well">Free up ${say(b.safe)}</button>` : `<button class="btn" data-do="goal" data-arg="ask">Free up space</button>`,
  b.movable > GB && b.to ? `<button class="btn gh" data-do="section" data-arg="moveto">Move ${say(b.movable)} to ${b.to.slice(0, 2)}</button>` : b.with && b.grew.length ? '<button class="btn gh" data-do="section" data-arg="grew">See what grew</button>' : '',
].join('');

export function briefBlock(): string {
  const b = S.brief, w = b && b.drive === S.drive ? words(b) : null;
  return b && w ? `<div class="sum"><b>${w.title}</b><p>${w.text}</p><div>${buttons(b)}</div></div>` : '';
}

/** Waits for a quiet moment, and gives way as soon as something else is looked at. */
let state: 'wait' | 'on' | 'done' = 'wait', drawn = false;
const today = () => new Date().toDateString();
export const briefShown = () => state === 'on' && drawn;
export function endBrief() { state = 'done'; }
export function briefTick() {
  const b = S.brief, e = $('#brief');
  if (state === 'wait') {
    if (!b || live.intro || S.tips || S.scan || b.drive !== S.drive) return;
    if (!S.settings.brief || localStorage.getItem('briefed') === today() || Math.abs(b.net) < GB && full() < .85) { state = 'done'; return; }
    localStorage.setItem('briefed', today());
    state = 'on';
  }
  if (state === 'on' && b && !drawn) {
    const w = words(b);
    if (!w) { state = 'done'; return; }
    e.innerHTML = `<button class="shut" data-do="briefEnd" aria-label="Close">${icon('close')}</button><b>${w.title}</b><p>${w.text}</p><div>${buttons(b)}</div>`;
    drawn = true;
  }
  const quiet = S.sec !== 'overview' || S.view !== 'orbit' || S.sel || S.folder || S.pick.size || live.drag?.b || asking() || viewing() || !!live.menu;
  // what somebody has moved on from does not come back
  if (state === 'on' && (S.sec !== 'overview' || S.view !== 'orbit' || S.sel || S.folder)) state = 'done';
  e.classList.toggle('on', state === 'on' && !quiet);
  e.classList.toggle('high', V.W < 1000);
}
