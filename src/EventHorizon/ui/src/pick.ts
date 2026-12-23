import type { World } from './model';
import { S } from './state';

/* Choosing several things at once. */

/** Gravity Well, copies, look-alikes and what could move are lists of ticks. Anywhere else a choice gets a page or a bar of its own. */
export const ticking = () => S.sec === 'well' || S.sec === 'dup' || S.sec === 'similar' || S.sec === 'moveto';
export const chosen = () => [...S.pick.values()];
export const total = (l: World[]) => l.reduce((s, w) => s + w.bytes, 0);

/** Why something cannot be deleted from here, or null when it can. */
export function refusal(w: World): string | null {
  if (S.sec === 'time') return 'This is how the drive was. Click a planet to see what it is now.';
  if (w.key.startsWith('bin:')) return 'It is in the Recycle Bin already.';
  if (w.key.startsWith('gone:')) return 'It is no longer there.';
  if (w.group) return 'Open it first, and choose what goes.';
  if (w.lock === 'windows') return w.name === 'Windows' ? 'This is Windows itself, so it stays.' : `${w.name} belongs to Windows, so it stays.`;
  if (w.lock === 'program') return `${w.name} is an installed program. Use Uninstall instead.`;
  if (w.lock) return `Windows expects to find ${w.name}. You can delete what is inside it.`;
  return null;
}

/** The set of identical files, or of photos that look alike, something belongs to, on the page that lists them. */
const setOf = (w: World) => S.data?.bundles.find(b => (b.act === 'copies' || b.act === 'similar') && b.items.some(i => i.key === w.key));

/** Adds it, or takes it out again. @returns why not, or null. */
export function toggle(w: World, on = !S.pick.has(w.key)): string | null {
  if (!on) { S.pick.delete(w.key); return null; }
  const no = refusal(w), set = setOf(w);
  if (no) return no;
  if (set && set.items.every(i => i.key === w.key || S.pick.has(i.key))) return 'One of them has to stay.';
  S.pick.set(w.key, w);
  return null;
}

/** Files from a list of copies are compared again before they go, so they are handled on their own. */
export function split(all: World[]): [items: World[], copies: World[]] {
  const spare = new Set((S.data?.bundles ?? []).filter(b => b.id === 'dup' || b.act === 'copies').flatMap(b => b.items.map(w => w.key)));
  for (const w of S.plan?.data.tiers.flatMap(t => t.items) ?? []) if (w.note?.startsWith('Also in ')) spare.add(w.key);
  return [all.filter(w => !spare.has(w.key)), all.filter(w => spare.has(w.key))];
}
