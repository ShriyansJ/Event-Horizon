import { call } from '../bridge';
import type { Detail, Shots, World } from '../model';
import { S } from '../state';
import { esc, plural, say } from '../format';
import { icon } from '../icons';
import { $, V, live } from '../space/stage';
import { bodyFor, bodyOf } from '../space/bodies';
import { chosen, refusal, toggle, total } from '../pick';
import { enter, refreshScreen, select, toSection, visit } from '../app';
import { emptyBin, keep, move, remove, restore, review, tell, uninstall } from '../actions';
import { toast } from './ask';
import { pictured, view, viewAround } from './viewer';

/* The menu under the right mouse button: everything that can be done with one thing, or with everything that is chosen. */

type Item = { icon: string; label: string; run: () => void; key?: string; bad?: boolean } | null;
let items: Item[] = [], from: Element | null = null, asked = 0;

const box = () => $('#menu');
export const menuOpen = () => !box().hidden;
export function closeMenu(back = false) {
  asked++;
  if (!menuOpen()) return;
  box().hidden = true;
  live.menu = null;
  if (back && from instanceof HTMLElement && from.isConnected) from.focus({ preventScroll: true });
}

/** Looks inside, from whichever picture it was found in. */
export function lookInside(w: World) { if (S.view === 'treemap' || S.view === 'galaxy') S.view = 'orbit'; enter(bodyOf(w)); }

function forSeveral(l: World[]): Item[] {
  return [
    { icon: 'move', label: 'Move to…', run: () => void move(l) },
    { icon: 'keep', label: 'Keep, never suggest', run: () => void keep(l.filter(w => !w.key.startsWith('~')), true) }, null,
    { icon: 'close', label: 'Clear the selection', run: () => { S.pick.clear(); refreshScreen(); } },
    { icon: 'bin', label: `Delete ${plural(l.length, 'item')}…`, key: 'Del', bad: true, run: review },
  ];
}

function forOne(w: World, d: Detail | null): Item[] {
  const several = w.key.startsWith('~'), can = d ? d.guard !== 'no' : !refusal(w), on = S.pick.has(w.key), listed = S.settings.keep.some(k => k.toLowerCase() === w.key.toLowerCase());
  const l: Item[] = [];
  if (several) l.push({ icon: 'enter', label: 'See what it covers', run: () => select(bodyOf(w)) }, { icon: 'folder', label: 'Show in File Explorer', run: () => void tell('open', { ...w, key: w.in }) });
  else {
    // Windows keeps files such as the page file to itself, so there is nothing to open
    if (w.folder) l.push({ icon: 'enter', label: 'Look inside', run: () => lookInside(w) }); else if (w.lock !== 'windows') l.push({ icon: 'open', label: 'Open', run: () => void tell('open', w) });
    if (pictured(w)) l.push({ icon: 'image', label: 'Look at it here', run: () => void viewAround(w) });
    else if (w.folder && w.lock !== 'windows' && (w.cat === 1 || w.cat === 3)) l.push({ icon: 'image', label: 'Look through the photos', run: () => void call<Shots>('shots', { path: w.key }).then(s => s.count ? view(s.items, 0, s.count) : toast('There are no photos or videos in there.')) });
    l.push({ icon: 'folder', label: 'Show in File Explorer', run: () => void tell('reveal', w) });
    if (S.view !== 'explorer') l.push({ icon: 'overview', label: 'Go to the folder it is in', run: () => { if (S.view !== 'orbit') S.view = 'orbit'; visit(w.in); } });
    l.push({ icon: 'info', label: 'Properties', run: () => void tell('properties', w) });
  }
  l.push(null);
  if (can) l.push({ icon: 'check', label: on ? 'Take out of the selection' : 'Select', key: 'Ctrl click', run: () => { toggle(w); refreshScreen(); } });
  if (!several && w.lock !== 'windows' && (listed || w.kept !== 'yes')) l.push({ icon: 'keep', label: listed ? 'Take off the keep list' : 'Keep, never suggest', run: () => void keep([w], !listed) });
  if (can && !several) l.push({ icon: 'move', label: 'Move to…', run: () => void move([w]) });
  if (d?.uninstall) l.push(null, { icon: 'bin', label: 'Uninstall…', bad: true, run: () => void uninstall(w, d.uninstall!) });
  else if (can) l.push(null, { icon: 'bin', label: 'Delete…', key: 'Del', bad: true, run: () => void remove([w]) });
  return l;
}

export async function openMenu(x: number, y: number, w: World) {
  const my = ++asked, inBin = w.key.startsWith('bin:'), all = chosen();
  if (w.key.startsWith('gone:')) return;
  let title = w.name, sub = say(w.bytes), l: Item[];
  if (w.group) l = [{ icon: 'enter', label: 'Open', run: () => select(bodyFor(w.key) ?? bodyOf(w)) }, ...(w.key === '~bin' ? [{ icon: 'bin', label: 'Empty Recycle Bin…', bad: true, run: () => void emptyBin() }] : [])];
  else if (inBin) l = [{ icon: 'reset', label: 'Restore', run: () => void restore(w) }, { icon: 'bin', label: 'Show everything deleted', run: () => toSection('bin') }];
  else if (all.length > 1 && S.pick.has(w.key)) { title = `${plural(all.length, 'item')} selected`; sub = say(total(all)); l = forSeveral(all); }
  else {
    // what is possible depends on what it is, and the library knows best
    const d = await call<Detail>('describe', { key: w.key }).catch(() => null);
    if (my !== asked) return;
    l = forOne(w, d);
  }
  // a line only stands between two things
  items = l = l.filter((i, n) => i || n > 0 && !!l[n - 1] && l.slice(n + 1).some(Boolean));
  from = document.activeElement;
  const e = box();
  e.innerHTML = `<p><b>${esc(title)}</b><span>${sub}</span></p>` + l.map((i, n) => i ? `<button role="menuitem" data-do="menu" data-arg="${n}" class="${i.bad ? 'del' : ''}">${icon(i.icon)}${esc(i.label)}${i.key ? `<kbd>${i.key}</kbd>` : ''}</button>` : '<hr>').join('');
  e.hidden = false;
  const r = $('#stage').getBoundingClientRect(), left = x - r.left, top = y - r.top;
  e.style.left = Math.max(8, left + e.offsetWidth > V.W - 8 ? left - e.offsetWidth : left) + 'px';
  e.style.top = Math.max(8, Math.min(top, V.H - e.offsetHeight - 8)) + 'px';
  // what the menu is about stays put, and keeps its ring
  live.menu = S.view === 'orbit' ? bodyFor(w.key) ?? null : null;
  e.focus({ preventScroll: true });
}

export function runMenu(n: number) {
  const i = items[n];
  closeMenu();
  try { i?.run(); } catch (e) { toast(esc((e as Error).message)); }
}

export function menuKey(e: KeyboardEvent) {
  e.preventDefault();
  const l = [...box().querySelectorAll<HTMLElement>('button')], at = l.indexOf(document.activeElement as HTMLElement);
  if (e.key === 'Escape' || e.key === 'Tab') closeMenu(true);
  else if (e.key === 'ArrowDown') l[(at + 1) % l.length].focus();
  else if (e.key === 'ArrowUp') l[(at <= 0 ? l.length : at) - 1].focus();
  else if (e.key === 'Home') l[0].focus();
  else if (e.key === 'End') l.at(-1)!.focus();
  else if ((e.key === 'Enter' || e.key === ' ') && at >= 0) l[at].click();
}
addEventListener('pointerdown', e => { if (menuOpen() && !(e.target as Element).closest('#menu')) closeMenu(); }, true);
addEventListener('wheel', () => closeMenu(), { passive: true, capture: true });
addEventListener('blur', () => closeMenu());
