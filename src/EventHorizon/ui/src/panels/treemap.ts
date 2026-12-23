import { call } from '../bridge';
import { CATS, type MapPart, type World } from '../model';
import { S, card } from '../state';
import { amount, esc, say } from '../format';
import { $, V, live, panelWidth } from '../space/stage';
import { gpu } from '../space/gpu';
import { map } from '../space/draw';

/* The whole drive on one screen: every tile is as large as what it stands for. */

interface Item { v: number; world?: World; cat?: number; free?: boolean; hidden?: boolean }
interface Tile extends Item { x: number; y: number; w: number; h: number }

/** Splits a rectangle so that every piece has the right area and is as close to square as it can be. */
export function squarify(items: Item[], x: number, y: number, w: number, h: number): Tile[] {
  const list = items.filter(i => i.v > 0).sort((a, b) => b.v - a.v), out: Tile[] = [];
  let left = list.reduce((s, i) => s + i.v, 0), n = 0;
  while (n < list.length) {
    const side = Math.min(w, h), area = w * h / left, row: Item[] = [];
    let sum = 0, best = Infinity;
    while (n < list.length) {
      const next = sum + list[n].v, thick = next * area / side;
      const worst = Math.max(...[...row, list[n]].map(i => { const long = i.v * area / thick; return Math.max(long / thick, thick / long); }));
      if (row.length && worst > best) break;
      best = worst; sum = next;
      row.push(list[n++]);
    }
    const thick = sum * area / side;
    let at = 0;
    for (const i of row) { const long = i.v * area / thick; out.push(w >= h ? { ...i, x, y: y + at, w: thick, h: long } : { ...i, x: x + at, y, w: long, h: thick }); at += long; }
    if (w >= h) { x += thick; w -= thick; } else { y += thick; h -= thick; }
    left -= sum;
  }
  return out;
}

let parts: MapPart[] = [], of = '', drawn = '';
export const forgetMap = () => { of = ''; };

export async function drawTreemap() {
  const c = card(), f = $('#flat');
  if (!c) return;
  if (of !== S.drive) {
    const drive = S.drive, got = await call<MapPart[]>('map', { drive });
    if (drive !== S.drive || S.view !== 'treemap') return;
    parts = got; of = drive; drawn = '';
  }
  const pw = panelWidth(), side = 24, top = 64, w = V.W - side - (pw ? pw + 12 : side), h = V.H - top - side, key = [w, h, S.drive, S.sel?.w.key, ...S.pick.keys(), drawn && of].join();
  if (key === drawn && !f.hidden) return;
  drawn = key;
  // to scale, an almost empty drive would be one huge blank tile. The hole needs a place to sit, and no more than that
  const used = c.total - c.free, scanned = parts.reduce((s, p) => s + p.bytes, 0), hidden = Math.max(0, used - scanned), free = Math.min(c.free, used * .24), true_ = free === c.free;
  const cells: Tile[] = [];
  live.free = null;
  for (const t of squarify([{ v: Math.max(free, used * .05), free: true }, ...parts.map(p => ({ v: p.bytes, cat: p.cat })), ...(hidden > used * .004 && !c.partial && scanned ? [{ v: hidden, cat: 6, hidden: true }] : [])], 0, 0, w, h)) {
    if (t.free) { live.free = { x: t.x + t.w / 2 + side, y: t.y + t.h / 2 + top, w: t.w, h: t.h }; cells.push(t); continue; }
    if (t.hidden) { cells.push(t); continue; }
    const p = parts[t.cat!], rest = p.bytes - p.items.reduce((s, i) => s + i.bytes, 0);
    cells.push(...squarify([...p.items.map(i => ({ v: i.bytes, world: i, cat: p.cat })), ...(rest > 0 ? [{ v: rest, cat: p.cat }] : [])], t.x, t.y, t.w, t.h));
  }
  map.tiles = cells.filter(t => !t.free).map(t => ({ x: side + t.x + 1.5, y: top + t.y + 1.5, w: t.w - 3, h: t.h - 3, world: t.world, cat: t.cat! }));
  map.old = true;
  f.hidden = false;
  f.className = gpu ? '' : 'dull';
  f.style.right = (pw ? pw + 12 : side) + 'px';
  f.innerHTML = cells.map(t => {
    const lg = t.w > 150 && t.h > 84, txt = t.w > 66 && t.h > 38, lines = t.w > 62 ? Math.floor((t.h - (lg ? 52 : 40)) / 18) : 0;
    const box = `left:${t.x + 1.5}px;top:${t.y + 1.5}px;width:${Math.max(1, t.w - 3)}px;height:${Math.max(1, t.h - 3)}px;${txt ? t.w < 110 ? 'padding:10px 9px;' : '' : 'padding:0;'}`;
    if (t.free) return `<div class="cell free lg" style="${box}">${amount(c.free)}Free space${true_ ? '' : '<span class="mt" style="font-size:13px">not to scale</span>'}</div>`;
    const name = t.hidden ? 'Kept private by Windows' : t.world ? t.world.name : `${CATS[t.cat!].name}, smaller items`;
    // a word that does not fit on a line of its own is cut once, not broken over several
    const long = Math.max(...name.split(/[\s-]/).map(s => s.length)) * 7 > t.w - (t.w < 110 ? 21 : 27);
    const text = txt ? amount(t.v) + (lines > 0 ? `<span class="nm" style="-webkit-line-clamp:${long ? 1 : Math.min(3, lines)}${long ? ';word-break:break-all' : ''}">${esc(name)}</span>` : '') : '', label = `${esc(name)}, ${say(t.v)}`;
    if (t.hidden) return `<div class="cell rest" title="${label}" style="${box}--c:#5c5f68">${text}</div>`;
    return t.world ? `<button class="cell ${lg ? 'lg' : ''} ${S.sel?.w.key === t.world.key || S.pick.has(t.world.key) ? 'on' : ''}" data-do="tile" data-key="${esc(t.world.key)}" aria-label="${label}" title="${label}" style="${box}--c:${CATS[t.cat!].color}">${text}</button>`
      : `<button class="cell rest" data-do="category" data-arg="${t.cat}" title="${label}" style="${box}--c:${CATS[t.cat!].color}">${text}</button>`;
  }).join('');
}
export function leaveTreemap() {
  if (!drawn) return;
  drawn = '';
  $('#flat').hidden = true;
  $('#flat').innerHTML = '';
}
export const tileAt = (key: string) => parts.flatMap(p => p.items).find(w => w.key === key);
