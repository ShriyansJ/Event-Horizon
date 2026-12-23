import { call } from '../bridge';
import { CATS, type Listing, type World } from '../model';
import { S } from '../state';
import { amount, dateAgo, esc, say } from '../format';
import { icon, markOf } from '../icons';
import { $, V, panelWidth } from '../space/stage';
import { bodyOf } from '../space/bodies';
import { drawChrome } from './chrome';
import { toast } from './ask';

/* The same files as a plain list. Only the rows on screen exist, so a folder with a hundred thousand files scrolls like one with ten. */

const ROW = 44, PAGE = 120;
type Sort = 'size' | 'name' | 'age' | 'type';
const X = { path: '', sort: 'size' as Sort, down: true, count: 0, largest: 1, rows: new Map<number, World>(), asked: new Set<number>(), run: 0, shown: false, drive: '' };
const COLUMNS: [Sort | '', string, string][] = [['name', 'Name', ''], ['size', 'Size', 'r'], ['', 'Share', 'o'], ['type', 'Type', 'o'], ['age', 'Changed', '']];

const flat = () => $('#flat');

export function leaveExplorer() {
  if (!X.shown) return;
  X.shown = false;
  flat().hidden = true;
  flat().className = '';
  flat().innerHTML = '';
  S.crumbs = [];
}

export async function drawExplorer(again = false) {
  const path = S.folder ?? S.drive, f = flat();
  if (!X.shown || again || path !== X.path) {
    const fresh = !X.shown || path !== X.path, y = f.scrollTop;
    X.path = path; X.shown = true;
    X.rows.clear(); X.asked.clear();
    X.run++;
    if (!await page(0)) return;
    f.hidden = false;
    f.className = 'ex';
    f.innerHTML = `<div class="line head">${COLUMNS.map(([k, t, c]) => k ? `<button data-do="sort" data-arg="${k}" class="${c}" ${X.sort === k ? `aria-sort="${X.down ? 'descending' : 'ascending'}"` : ''}>${t}</button>` : `<span class="${c}">${t}</span>`).join('')}</div><div class="body" style="height:${X.count * ROW}px"></div>${X.count ? '' : '<p class="mt" style="padding:18px 0">This folder is empty.</p>'}`;
    f.scrollTop = fresh ? 0 : y;
    drawChrome();
  }
  const pw = panelWidth();
  f.style.right = pw + 'px';
  f.classList.toggle('slim', V.W - pw < 800);
  rows();
}

async function page(n: number): Promise<boolean> {
  if (X.asked.has(n)) return true;
  X.asked.add(n);
  const run = X.run;
  try {
    const l = await call<Listing>('list', { path: X.path, sort: X.sort, down: X.down, from: n * PAGE, count: PAGE, find: '' });
    if (run !== X.run) return false;
    X.count = l.count; X.largest = Math.max(1, l.largest);
    S.crumbs = l.crumbs;
    // the folder may be gone: the nearest one above it that is still there was sent instead
    if (l.path !== X.path && l.path !== S.drive) { X.path = l.path; S.folder = l.path; }
    l.rows.forEach((w, i) => X.rows.set(l.from + i, w));
    return true;
  } catch (e) { X.asked.delete(n); toast(esc((e as Error).message)); return false; }
}

function rows() {
  const f = flat(), body = f.querySelector<HTMLElement>('.body');
  if (!body) return;
  const first = Math.max(0, Math.floor((f.scrollTop - 42) / ROW) - 6), last = Math.min(X.count, Math.ceil((f.scrollTop + f.clientHeight) / ROW) + 6);
  for (let n = Math.floor(first / PAGE); n <= Math.floor(Math.max(first, last - 1) / PAGE); n++) if (!X.asked.has(n)) void page(n).then(ok => { if (ok) rows(); });
  const focus = (document.activeElement as HTMLElement | null)?.dataset.row;
  let html = '';
  for (let i = first; i < last; i++) {
    const w = X.rows.get(i);
    if (!w) continue;
    html += `<button class="line item ${S.sel?.w.key === w.key || S.pick.has(w.key) ? 'on' : ''}" style="top:${i * ROW}px" data-row="${i}" data-do="line" data-key="${esc(w.key)}"><span class="name">${w.folder ? icon('folder', CATS[w.cat].color) : markOf(w)}<span title="${esc(w.name)}">${esc(w.name)}</span></span><span class="r">${w.bytes ? amount(w.bytes) : `<span class="mt">${w.online ? 'Online' : say(0)}</span>`}</span><span class="o"><span class="bar" style="display:block"><i style="width:${w.bytes / X.largest * 100}%;background:${CATS[w.cat].color}"></i></span></span><span class="o mt">${esc(w.note ?? '')}</span><span class="mt">${dateAgo(w.days)}</span></button>`;
  }
  if (body.innerHTML !== html) { body.innerHTML = html; if (focus) body.querySelector<HTMLElement>(`[data-row="${focus}"]`)?.focus({ preventScroll: true }); }
}

/** Every row between two of them that has been read, for choosing a stretch. */
export function stretch(a: string, b: string): World[] {
  const at = (k: string) => [...X.rows.entries()].find(([, w]) => w.key === k)?.[0] ?? -1, i = at(a), j = at(b);
  return i < 0 || j < 0 ? [] : [...X.rows.entries()].filter(([n]) => n >= Math.min(i, j) && n <= Math.max(i, j)).sort((p, q) => p[0] - q[0]).map(([, w]) => w);
}
export const lineAt = (key: string) => [...X.rows.values()].find(w => w.key === key);
export function sortBy(k: string) {
  const sort = k as Sort;
  X.down = X.sort === sort ? !X.down : sort === 'size' || sort === 'age';
  X.sort = sort;
  void drawExplorer(true);
}
/** Up and down move through the list, wherever it has been scrolled to. */
export function stepLine(by: number) {
  const f = flat(), now = +((document.activeElement as HTMLElement | null)?.dataset.row ?? [...X.rows.entries()].find(([, w]) => w.key === S.sel?.w.key)?.[0] ?? -1), i = Math.max(0, Math.min(X.count - 1, now + by));
  if (i * ROW < f.scrollTop) f.scrollTop = i * ROW; else if ((i + 1) * ROW + 42 > f.scrollTop + f.clientHeight) f.scrollTop = (i + 1) * ROW + 42 - f.clientHeight;
  rows();
  f.querySelector<HTMLElement>(`[data-row="${i}"]`)?.focus({ preventScroll: true });
}
export const isFolder = (key: string) => { const w = lineAt(key); return w?.folder ? bodyOf(w) : null; };
flat().addEventListener('scroll', () => { if (X.shown) rows(); }, { passive: true });
