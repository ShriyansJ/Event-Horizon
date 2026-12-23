import { call } from './bridge';
import type { Past, View, World } from './model';
import { S, card } from './state';
import { show } from './space/bodies';

/* Time travel: the largest things on the drive, at every scan that is remembered. */

let places = 17;

const last = () => (S.past?.times.length ?? 1) - 1;
export const isNow = () => S.frame >= last();

/** What the drive held at one moment. The same things are followed all the way, so a planet grows or shrinks and never just swaps places. */
function worldsAt(i: number): World[] {
  const p = S.past;
  if (!p) return [];
  const l = p.worlds.slice(0, places - 1), out = l.filter(w => w.bytes[i] > 0).map(w => ({ ...w.world, bytes: w.bytes[i] })), rest = p.used[i] - out.reduce((s, w) => s + w.bytes, 0);
  if (rest > 0) out.push({ key: '~more:time', name: 'Everything else', file: '', in: '', cat: 6, folder: false, bytes: rest, files: 0, days: 0, group: true, care: false, audio: false, online: false, hidden: false });
  return out;
}
/** One scale for the whole journey, or everything would look the same size at every moment. */
export const frameWorlds = { top: 1 };

export async function timeView(most: number): Promise<View> {
  const before = S.past, atEnd = !before || before.drive !== S.drive || isNow(), when = before?.times[S.frame];
  places = most;
  const p = S.past = await call<Past>('past', { drive: S.drive });
  // stay at the same moment when the drive is looked at again
  const same = atEnd ? -1 : p.times.indexOf(when!);
  S.frame = same >= 0 ? same : p.times.length - 1;
  frameWorlds.top = Math.max(1, ...p.worlds.slice(0, places - 1).flatMap(w => w.bytes));
  return { drive: S.drive, section: 'time', key: 'time:' + S.drive, worlds: worldsAt(S.frame), bytes: 0, count: p.times.length, bin: [], rows: [], bundles: [], crumbs: [], links: [], compared: true };
}

/** What was used on the whole drive then. What Windows keeps to itself is only known for now, so it is taken to be the same. */
export function usedThen(): number {
  const p = S.past, c = card(), now = c ? c.total - c.free : 0;
  return S.sec === 'time' && p && p.drive === S.drive && !isNow() ? Math.max(0, p.used[S.frame] + now - p.used[last()]) : now;
}

const drawn = new Set<() => void>();
export const whenMoved = (f: () => void) => drawn.add(f);

export function toFrame(i: number) {
  if (!S.past || !S.data || S.sec !== 'time') return;
  i = Math.max(0, Math.min(last(), i));
  if (i === S.frame) return;
  S.frame = i;
  S.data.worlds = worldsAt(i);
  show(S.data.worlds, [], S.data.key, { k: 'live' }, frameWorlds.top);
  for (const f of drawn) f();
}

/** Plays from the beginning, or from where it stands. About eight seconds for everything there is, and never a blur. */
export const player = { on: false };
let timer = 0;
export function play(on = !player.on) {
  clearInterval(timer);
  player.on = on && last() > 0;
  if (player.on) {
    if (isNow()) toFrame(0);
    timer = window.setInterval(() => { if (S.sec !== 'time' || S.view !== 'orbit' || isNow()) play(false); else toFrame(S.frame + 1); }, Math.max(260, Math.min(1100, 8000 / Math.max(1, last()))));
  }
  for (const f of drawn) f();
}
