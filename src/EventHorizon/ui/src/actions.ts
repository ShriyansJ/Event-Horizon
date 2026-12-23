import { call } from './bridge';
import type { Body, Done, View, World } from './model';
import { S, card, letter } from './state';
import { esc, percent, plural, say } from './format';
import { chosen, split, total } from './pick';
import { bodyFor, sky } from './space/bodies';
import { comeBack, fallIn, vanish } from './space/falls';
import type { V3 } from './math';
import { drawChrome } from './panels/chrome';
import { ask, quiet, toast } from './panels/ask';
import { go, reload, whileBusy } from './app';

/* Everything that changes files. The library checks each request again before it does anything. */

const them = (n: number) => n === 1 ? 'it' : 'them';
const planets = (l: World[]) => l.map(w => bodyFor(w.key)).filter((b): b is Body => !!b && sky.shown.includes(b));

let gone: string[] = [];

/** How it was let go, so that it carries on from there. */
export interface Drop { dur?: number; ox?: number; oy?: number; h0?: number; p0?: V3 | null }

/**
 * When everything together is more than the bin has room for: what can go first, in the order it was chosen. Nothing when even the
 * smallest is larger than the whole bin, and null when there is room for all of it.
 */
export function first(all: World[]): World[] | null {
  const limit = S.facts?.binLimit ?? 0, room = (limit - (S.facts?.bin ?? 0)) * .995;
  if (!(limit > 0) || total(all) <= room || !all.every(w => w.key.startsWith('~') || w.key.slice(0, 3).toUpperCase() === S.drive)) return null;
  const take = (most: number) => { let sum = 0; return all.filter(w => sum + w.bytes <= most && (sum += w.bytes, true)); }, now = take(room);
  return now.length ? now : take(limit);
}

/** Asks first, then moves things to the Recycle Bin. */
export async function remove(items: World[], copies: World[] = []): Promise<string[]> {
  const wanted = items.length + copies.length, now = first([...items, ...copies]);
  // what does not fit stays chosen, for when the bin has been emptied
  if (now?.length) { items = items.filter(w => now.includes(w)); copies = copies.filter(w => now.includes(w)); }
  const all = [...items, ...copies], n = all.length, c = card();
  if (!n) return [];
  const bytes = total(all), used = c ? c.total - c.free : 0, limit = S.facts?.binLimit ?? 0, one = n === 1, held = S.facts?.bin ?? 0;
  const care = (items.some(w => w.kept === 'yes') ? `${one ? 'This is' : 'Some of these are'} on your keep list. ` : items.some(w => w.kept) ? `Something on your keep list is inside${one ? '' : ' one of these'}. ` : '')
    + (items.some(w => w.care && !w.kept) ? `A program keeps ${one ? 'this' : 'some of these'} and may lose settings or saved data. Close the program first. ` : '');
  // better to say so now than after the bin has turned them down
  if (now && !now.length) {
    if (await ask({
      title: `Delete ${one ? 'this' : plural(n, 'item')} permanently?`, items: all, bad: true, yes: 'Delete permanently', no: `Keep ${them(n)}`,
      text: `${care}${one ? `This is ${say(bytes)}` : `Each of these is over ${say(limit)}`}, and the Recycle Bin on ${letter()} holds ${say(limit)} at most. So ${one ? 'it' : 'they'} cannot wait there, and cannot be restored afterwards.`,
    })) return deleteForGood(items, copies);
    return [];
  }
  const yes = await ask({
    title: `Move ${n < wanted ? `${n} of ${plural(wanted, 'item')}` : one ? 'this' : plural(n, 'item')} to the Recycle Bin?`, items: all,
    text: `${n < wanted ? `The bin on ${letter()} holds ${say(limit)} at most${held > 0 ? `, and ${say(held)} is in it already` : ''}. So ${one ? 'this goes' : 'these go'} first, and the rest stays selected until you have emptied it. ` : ''}${care}${copies.length && !items.length ? 'Each copy is compared with the one that stays, byte for byte, right before it goes. ' : ''}You can restore ${them(n)} until you empty the bin. Emptying it gives back ${say(bytes)}${c && percent(used, c.total) !== percent(used - bytes, c.total) ? ` and takes ${letter(c.root)} from ${percent(used, c.total)}% to ${percent(used - bytes, c.total)}% full` : ''}.`,
    yes: 'Move to Recycle Bin', no: `Keep ${them(n)}`,
  });
  return yes ? recycle(items, copies, true) : [];
}

/** Everything that is chosen. */
export const review = () => void remove(...split(chosen()));

/** Moves things to the Recycle Bin. They start falling at once, and come back out if Windows refuses. */
export async function recycle(items: World[], copies: World[], confirmed: boolean, drop?: (b: Body) => Drop, makeRoom = false): Promise<string[]> {
  const all = [...items, ...copies], bodies = planets(all);
  if (drop) fallIn(bodies, drop); else fallIn(bodies);
  S.sel = null; S.detail = null;
  for (const w of all) S.pick.delete(w.key);
  void go({});
  const slow = setTimeout(() => toast('Moving to the Recycle Bin…', 600000), 900);
  const done: Done = { outcome: 'Done', text: '', gone: [], bytes: 0 };
  await whileBusy(async () => {
    try {
      for (const [name, list] of [['recycle', items], ['recycleCopies', copies]] as const) {
        if (!list.length) continue;
        const r = await call<Done>(name, { keys: list.map(w => w.key), confirmed, makeRoom });
        done.gone.push(...r.gone);
        done.bytes += r.bytes;
        if (r.outcome !== 'Done') { done.outcome = r.outcome; done.text = r.text; break; }
      }
    } catch (e) { done.outcome = 'Failed'; done.text = (e as Error).message; }
  });
  clearTimeout(slow);
  quiet();
  const left = new Set(done.gone.map(p => p.toLowerCase()));
  if (done.outcome !== 'Done') for (const b of bodies) if (!left.has(b.w.key.toLowerCase())) comeBack(b);
  gone = done.gone;
  if (done.gone.length) toast(`${all.length === 1 ? `${esc(all[0].name)} is` : `${plural(all.length, 'item')}, ${say(done.bytes)}, are`} in the Recycle Bin.${done.text ? ' ' + esc(done.text) : ''}<button data-do="undo">Undo</button>`, 10000);
  await reload();
  if (done.gone.length && done.outcome !== 'TooBig' && done.outcome !== 'BinFull') return done.gone;
  const rest = (l: World[]) => l.filter(w => !left.has(w.key.toLowerCase()));
  if (done.outcome === 'TooBig') {
    if (await ask({ title: 'This cannot go to the Recycle Bin', items: rest(all), text: `${done.text} It cannot be restored afterwards.`, yes: 'Delete permanently', no: 'Keep it', bad: true })) return [...done.gone, ...await deleteForGood(rest(items), rest(copies))];
  } else if (done.outcome === 'BinFull') {
    if (await ask({ title: 'Make room in the Recycle Bin?', text: `${done.text} Those older things cannot be restored afterwards.`, yes: 'Make room', no: 'Keep everything', bad: true })) return [...done.gone, ...await recycle(rest(items), rest(copies), confirmed, undefined, true)];
  } else if (done.outcome !== 'Done') toast(esc(done.text || 'Windows could not do that.'), 9000);
  return done.gone;
}

async function deleteForGood(own: World[], copies: World[]): Promise<string[]> {
  let went: string[] = [];
  const items = [...own, ...copies];
  for (const w of items) S.pick.delete(w.key);
  vanish(planets(items));
  void go({ sel: null });
  try {
    const r = await whileBusy(() => call<Done>('deleteForGood', { keys: own.map(w => w.key), copies: copies.map(w => w.key) }));
    went = r.gone;
    if (r.outcome !== 'Done') { for (const b of planets(items)) if (!r.gone.includes(b.w.key)) comeBack(b); toast(esc(r.text), 9000); }
    else toast(`Deleted. ${say(r.bytes)} more is free.`);
  } catch (e) { planets(items).forEach(comeBack); toast(esc((e as Error).message)); }
  await reload();
  return went;
}

export async function undo() {
  quiet();
  if (!gone.length) return;
  const paths = gone;
  gone = [];
  try { const n = await whileBusy(() => call<number>('undo', { paths })); toast(n === paths.length ? `Back where ${n === 1 ? 'it was' : 'they were'}.` : `${n} of ${paths.length} are back. The others are no longer in the Recycle Bin.`); }
  catch (e) { toast(esc((e as Error).message)); }
  await reload();
}

export async function restore(w: World) {
  try {
    const [to] = await whileBusy(() => call<string[]>('restore', { ids: [w.key.slice(4)] }));
    const name = to.split('\\').pop()!;
    toast(name === w.name ? `${esc(w.name)} is back where it was.` : `${esc(w.name)} is back as ${esc(name)}, because the old place was taken.`);
  } catch (e) { toast(esc((e as Error).message)); }
  await reload();
  void call('catchUp');
}

export async function emptyBin() {
  const n = S.facts?.binCount ?? 0, bytes = S.facts?.bin ?? 0;
  if (!n) return;
  // this cannot be undone, so what is in there is always listed, from whichever page it was asked
  let rows: World[];
  try { rows = (await call<View>('view', { drive: S.drive, section: 'bin', cat: null, folder: null, skip: 0, most: 30, since: '' })).rows; }
  catch (e) { toast(esc((e as Error).message)); return; }
  if (!await ask({ title: 'Empty the Recycle Bin?', items: rows, text: `This is permanent. ${plural(n, 'item')} will be gone and ${say(bytes)} will be free on ${letter()}.`, yes: 'Delete permanently', no: 'Keep them', bad: true })) return;
  gone = [];
  vanish(sky.shown.filter(b => b.st === 'bin'));
  try { await whileBusy(() => call('emptyBin', { drive: S.drive })); toast(`The Recycle Bin on ${letter()} is empty. ${say(bytes)} more is free.`); }
  catch (e) { toast(esc((e as Error).message)); }
  await reload();
}

export async function move(items: World[]) {
  try {
    const r = await whileBusy(() => call<Done | null>('move', { keys: items.map(w => w.key) }));
    if (!r) return;
    if (r.gone.length) toast(`Moved ${items.length === 1 ? esc(items[0].name) : plural(r.gone.length, 'item')}.${r.text ? ' ' + esc(r.text) : ''}`); else if (r.text) toast(esc(r.text), 8000);
    if (r.gone.length) { S.sel = null; S.detail = null; for (const w of items) S.pick.delete(w.key); await reload(); void call('catchUp'); }
  } catch (e) { toast(esc((e as Error).message)); }
}

/** To the other drive, into a folder that says where they came from. */
export async function across(items: World[]) {
  const to = S.data?.to?.slice(0, 2), n = items.length, bytes = total(items);
  if (!to || !n) return;
  if (!await ask({ title: `Move ${n === 1 ? 'this' : plural(n, 'item')} to ${to}?`, items, text: `${n === 1 ? 'It goes' : 'They go'} into ${to}\\Moved from ${letter()[0]}, and ${letter()} gets ${say(bytes)} back. Programs and shortcuts that point to the old place will not find ${them(n)} there any more.`, yes: `Move to ${to}`, no: `Leave ${them(n)}` })) return;
  try {
    const r = await whileBusy(() => call<Done>('moveAcross', { keys: items.map(w => w.key) }));
    toast(r.gone.length ? `${r.gone.length === 1 ? `${esc(items[0].name)} is` : `${plural(r.gone.length, 'item')} are`} on ${to} now.${r.text ? ' ' + esc(r.text) : ''}` : esc(r.text || 'Nothing was moved.'), 8000);
    if (r.gone.length) for (const w of items) S.pick.delete(w.key);
  } catch (e) { toast(esc((e as Error).message), 8000); }
  await reload();
  void call('catchUp');
}

/** Puts things on the keep list, or takes them off. */
export async function keep(items: World[], on: boolean) {
  if (!items.length) return;
  try {
    S.settings = await call('keep', { paths: items.map(w => w.key), on });
    const what = items.length === 1 ? esc(items[0].name) : plural(items.length, 'item');
    toast(on ? `${what} ${items.length === 1 ? 'is' : 'are'} on your keep list. The app will not suggest ${them(items.length)}, and asks before ${items.length === 1 ? 'it goes' : 'they go'}.` : `${what} ${items.length === 1 ? 'is' : 'are'} off your keep list.`, 6500);
    if (on) for (const w of items) S.pick.delete(w.key);
  } catch (e) { toast(esc((e as Error).message)); }
  await reload();
}

/** Set while an uninstaller is probably open, so that the drive is looked at again afterwards. */
let removing = '';
export async function uninstall(w: World, how: string) {
  const text = how === 'own' ? `This starts ${w.name}’s own uninstaller, which will ask you what to do.` : how === 'settings' ? `Windows Settings will open. Find ${w.name} in the list and choose Uninstall.` : `${how} will open and ask you to confirm.`;
  if (!await ask({ title: `Uninstall ${w.name}?`, items: [w], text, yes: how === 'own' ? 'Start uninstaller' : how === 'settings' ? 'Open Settings' : `Open ${how}`, no: 'Keep it' })) return;
  try { await call('uninstall', { path: w.key }); removing = S.drive; toast('When it has finished, come back here and the figures will update.', 9000); }
  catch (e) { if ((e as Error).message) toast(esc((e as Error).message)); }
}
addEventListener('focus', () => { if (!removing) return; const drive = removing; removing = ''; setTimeout(() => void call('scan', { drive }), 1500); });

export async function tell(what: 'open' | 'reveal' | 'properties', w: World) {
  try { await call(what, { path: w.key }); } catch (e) { toast(esc((e as Error).message)); }
}
export async function change(what: Record<string, unknown>) {
  S.settings = await call('set', what);
  drawChrome();
}
