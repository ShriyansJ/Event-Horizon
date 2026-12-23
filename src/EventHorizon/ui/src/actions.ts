import { call } from './bridge';
import type { Body, Done, World } from './model';
import { S, card, letter } from './state';
import { esc, percent, plural, say } from './format';
import { bodyFor, sky } from './space/bodies';
import { comeBack, fallIn, vanish } from './space/falls';
import type { V3 } from './math';
import { drawChrome } from './panels/chrome';
import { ask, quiet, toast } from './panels/ask';
import { go, reload, whileBusy } from './app';

/* Everything that changes files. The library checks each request again before it does anything. */

const total = (l: World[]) => l.reduce((s, w) => s + w.bytes, 0);
const them = (n: number) => n === 1 ? 'it' : 'them';
const planets = (l: World[]) => l.map(w => bodyFor(w.key)).filter((b): b is Body => !!b && sky.shown.includes(b));

let gone: string[] = [];

/** How it was let go, so that it carries on from there. */
export interface Drop { dur?: number; ox?: number; oy?: number; h0?: number; p0?: V3 | null }

/** Asks first, then moves things to the Recycle Bin. */
export async function remove(items: World[], copies: World[] = []) {
  const all = [...items, ...copies], n = all.length, c = card();
  if (!n) return;
  const bytes = total(all), care = items.some(w => w.care), used = c ? c.total - c.free : 0;
  const yes = await ask({
    title: `Move ${n === 1 ? 'this' : plural(n, 'item')} to the Recycle Bin?`, items: all,
    text: `${care ? `A program keeps ${n === 1 ? 'this' : 'some of these'} and may lose settings or saved data. Close the program first. ` : ''}${copies.length && !items.length ? 'Each copy is compared with the one that stays, byte for byte, right before it goes. ' : ''}You can restore ${them(n)} until you empty the bin. Emptying it gives back ${say(bytes)}${c && percent(used, c.total) !== percent(used - bytes, c.total) ? ` and takes ${letter(c.root)} from ${percent(used, c.total)}% to ${percent(used - bytes, c.total)}% full` : ''}.`,
    yes: 'Move to Recycle Bin', no: `Keep ${them(n)}`,
  });
  if (yes) await recycle(items, copies, true);
}

/** Moves things to the Recycle Bin. They start falling at once, and come back out if Windows refuses. */
export async function recycle(items: World[], copies: World[], confirmed: boolean, drop?: Drop, makeRoom = false) {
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
  if (done.gone.length && done.outcome !== 'TooBig' && done.outcome !== 'BinFull') return;
  const rest = (l: World[]) => l.filter(w => !left.has(w.key.toLowerCase()));
  if (done.outcome === 'TooBig') {
    if (await ask({ title: 'This cannot go to the Recycle Bin', items: rest(all), text: `${done.text} It cannot be restored afterwards.`, yes: 'Delete permanently', no: 'Keep it', bad: true })) await deleteForGood(rest(all));
  } else if (done.outcome === 'BinFull') {
    if (await ask({ title: 'Make room in the Recycle Bin?', text: `${done.text} Those older things cannot be restored afterwards.`, yes: 'Make room', no: 'Keep everything', bad: true })) await recycle(rest(items), rest(copies), confirmed, undefined, true);
  } else if (done.outcome !== 'Done') toast(esc(done.text || 'Windows could not do that.'), 9000);
}

async function deleteForGood(items: World[]) {
  vanish(planets(items));
  void go({ sel: null });
  try {
    const r = await whileBusy(() => call<Done>('deleteForGood', { keys: items.map(w => w.key) }));
    if (r.outcome !== 'Done') { for (const b of planets(items)) if (!r.gone.includes(b.w.key)) comeBack(b); toast(esc(r.text), 9000); }
    else toast(`Deleted. ${say(r.bytes)} more is free.`);
  } catch (e) { planets(items).forEach(comeBack); toast(esc((e as Error).message)); }
  await reload();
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
  if (!await ask({ title: 'Empty the Recycle Bin?', items: S.data?.rows.slice(0, 40), text: `This is permanent. ${plural(n, 'item')} will be gone and ${say(bytes)} will be free on ${letter()}.`, yes: 'Delete permanently', no: 'Keep them', bad: true })) return;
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
    if (r.gone.length) { S.sel = null; S.detail = null; await reload(); void call('catchUp'); }
  } catch (e) { toast(esc((e as Error).message)); }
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
