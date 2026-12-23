import { call } from '../bridge';
import type { Shots, World } from '../model';
import { S } from '../state';
import { amount, count, esc, escPath } from '../format';
import { icon } from '../icons';
import { $ } from '../space/stage';
import { ticking, toggle } from '../pick';
import { remove } from '../actions';
import { drawPanel } from './panel';
import { drawChrome } from './chrome';
import { asking, toast } from './ask';

/* Leafing through photos and films over the whole window, before deciding what goes. */

let items: World[] = [], at = 0, all = 0, from: Element | null = null;
const box = () => $('#view');
export const viewing = () => !box().hidden;
/** Small pictures that Windows makes, and the file itself. */
export const thumb = (w: World) => `thumb?p=${encodeURIComponent(w.key)}&s=1`;
const src = (kind: string, w: World) => `${kind}?p=${encodeURIComponent(w.key)}`;
const isFilm = (w: World) => w.cat === 1;
/** Has a picture worth showing in a list. What is only in the cloud is left there. */
export const pictured = (w: World) => !w.folder && !w.group && !w.online && (w.cat === 1 || w.cat === 3);

export function view(list: World[], start = 0, total = list.length) {
  if (!list.length) return;
  from = document.activeElement;
  [items, at, all] = [list, Math.max(0, start), total];
  box().hidden = false;
  draw();
}
/** Everything in the folder a photo is in, starting with that photo. */
export async function viewAround(w: World) {
  const l = await call<Shots>('shots', { path: w.in }).catch(() => null), n = l?.items.findIndex(i => i.key === w.key) ?? -1;
  if (l && n >= 0) view(l.items, n, l.count); else view([w]);
}
export function closeView() {
  if (!viewing()) return;
  box().hidden = true;
  box().innerHTML = '';
  items = [];
  if (from instanceof HTMLElement && from.isConnected) from.focus({ preventScroll: true });
}
export function leaf(by: number) {
  if (items.length < 2) return;
  at = (at + by + items.length) % items.length;
  draw();
}

function draw() {
  const w = items[at], ticks = ticking(), on = S.pick.has(w.key), many = items.length > 1, near = (n: number) => items[(at + n + items.length) % items.length];
  box().innerHTML = `<div class="shown">${isFilm(w) ? `<video controls autoplay muted loop playsinline poster="${src('thumb', w)}" src="${src('media', w)}"></video>` : `<img alt="${esc(w.name)}" src="${src('media', w)}" data-else="${src('thumb', w)}">`}</div>
    ${many ? `<button class="turn back" data-do="leaf" data-arg="-1" aria-label="Previous">${icon('left')}</button><button class="turn" data-do="leaf" data-arg="1" aria-label="Next">${icon('right')}</button>` : ''}
    <button class="shut" data-do="closeView" aria-label="Close">${icon('close')}</button>
    <div class="bar"><div><b>${esc(w.name)}</b><small>${[amount(w.bytes), w.note ? esc(w.note) : '', escPath(w.in)].filter(Boolean).join('<em></em>')}</small></div>
    ${many ? `<span class="mt m">${count(at + 1)} of ${count(items.length)}${all > items.length ? `, from ${count(all)}` : ''}</span>` : ''}<button class="btn gh" data-do="revealShot">Show in folder</button>
    ${ticks ? `<button class="btn ${on ? 'on' : 'gh'}" data-do="tickShot" aria-pressed="${on}">${on ? 'Selected to delete' : 'Select to delete'}</button>` : `<button class="btn bad" data-do="deleteShot">Delete…</button>`}</div>`;
  // the ones on either side are fetched already, so that turning is instant
  if (many) for (const n of [near(1), near(-1)]) if (!isFilm(n)) new Image().src = src('media', n);
}

export const shown = () => items[at];
export function tickShot() {
  const no = toggle(shown());
  if (no) { toast(esc(no)); return; }
  drawPanel();
  drawChrome();
  draw();
}
export async function deleteShot() {
  const w = shown(), gone = await remove([w]);
  if (!viewing()) return;
  if (!gone.some(k => k.toLowerCase() === w.key.toLowerCase())) return;
  items = items.filter(i => i !== w);
  all--;
  if (!items.length) { closeView(); return; }
  at = Math.min(at, items.length - 1);
  draw();
}
export function viewKey(e: KeyboardEvent) {
  if (asking()) return false;
  const film = e.target instanceof HTMLVideoElement;
  if (e.key === 'Escape') closeView();
  else if (e.key === 'ArrowRight' && !film) leaf(1);
  else if (e.key === 'ArrowLeft' && !film) leaf(-1);
  else if (e.key === 'Delete') { if (ticking()) tickShot(); else void deleteShot(); }
  else return e.key !== 'Tab' && e.key !== 'Enter' && e.key !== ' ';
  e.preventDefault();
  return true;
}

// a kind of photo the page cannot read itself is shown the way Windows shows it
box().addEventListener('error', e => {
  const t = e.target;
  if (t instanceof HTMLImageElement && t.dataset.else) { t.src = t.dataset.else; delete t.dataset.else; }
  else if (t instanceof HTMLVideoElement && t.poster) t.outerHTML = `<div class="still"><img alt="" src="${esc(t.poster)}"><p>This film can’t be played here. <button data-do="openShot">Open it in your usual app</button></p></div>`;
  else if (t instanceof HTMLImageElement) t.outerHTML = '<p>Windows has no picture of this one.</p>';
}, true);
