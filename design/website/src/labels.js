import { CATS } from '@app/model';
import { faceOf } from '@app/space/faces';
import { V, gaps, glare, haze } from './stage.js';

/* The names that travel with the planets. They find a free place by themselves, the way they do in the app.
   Everything here is measured in the app's own pixels; zoom says how large one of those is on this screen. */

export const icon = name => `<svg class="i" aria-hidden="true"><use href="#${name}"/></svg>`;
const iconOf = w => w.group ? 'group' : w.folder && w.cat !== 0 && w.cat !== 2 ? 'folder' : CATS[w.cat].key;
const text = document.createElement('canvas').getContext('2d'), FACE = 'Geist, "Segoe UI", sans-serif', widths = new Map();
const wide = (s, font) => { const k = font + s; if (!widths.has(k)) { text.font = font; widths.set(k, text.measureText(s).width); } return widths.get(k); };
export const forget = () => { widths.clear(); };
export const amount = gb => gb >= 99.5 ? [gb.toFixed(0), 'GB'] : gb >= .995 ? [gb.toFixed(1), 'GB'] : [(gb * 1024).toFixed(0), 'MB'];
const width = b => b.w.folder ? faceOf(b).rv[1] : 1;

export function make(b, home) {
  const e = b.el = document.createElement('div');
  e.className = 'b'; e.style.visibility = 'hidden'; e.style.setProperty('--c', CATS[b.w.cat].color); e.style.setProperty('--w', width(b).toFixed(2));
  e.innerHTML = `<span class="g"></span><s>${icon(iconOf(b.w))}<span></span><i></i></s><u></u>`;
  e.querySelector('u').textContent = b.w.name;
  b.num = e.querySelector('s > span'); b.unit = e.querySelector('s > i');
  home.append(e);
}
export function write(b, gb) {
  const [n, unit] = amount(gb), was = n + unit + b.big;
  if (b.last.text === was) return;
  b.last.text = was;
  b.num.textContent = n; b.unit.textContent = unit; b.el.classList.toggle('big', b.big);
  b.tw = Math.min(176, wide(b.w.name, `13px ${FACE}`)) + 2;
  b.fw = (b.big ? 16 : 14) + 10 + wide(n, `500 ${b.big ? 17 : 14}px ${FACE}`) + wide(unit, `400 ${b.big ? 13 : 10.6}px ${FACE}`);
}

const CORNER = .3;
const PLACES = {
  std: b => [[0, -(b.vh + 19), b.fw, 20], [0, b.vh + 18, b.tw, 20]],
  rt: b => [[b.rw + 12 + b.fw / 2, -10, b.fw, 20], [b.rw + 12 + b.tw / 2, 10, b.tw, 20]],
  lf: b => [[-b.rw - 12 - b.fw / 2, -10, b.fw, 20], [-b.rw - 12 - b.tw / 2, 10, b.tw, 20]],
  up: b => [[0, -(b.vh + 38), b.fw, 20], [0, -(b.vh + 18), b.tw, 20]],
  dn: b => [[0, b.vh + 18, b.fw, 20], [0, b.vh + 38, b.tw, 20]],
  ne: b => [[b.h * CORNER + b.fw / 2, -(b.vh + 38), b.fw, 20], [b.h * CORNER + b.tw / 2, -(b.vh + 18), b.tw, 20]],
  nw: b => [[-b.h * CORNER - b.fw / 2, -(b.vh + 38), b.fw, 20], [-b.h * CORNER - b.tw / 2, -(b.vh + 18), b.tw, 20]],
  se: b => [[b.h * CORNER + b.fw / 2, b.vh + 18, b.fw, 20], [b.h * CORNER + b.tw / 2, b.vh + 38, b.tw, 20]],
  sw: b => [[-b.h * CORNER - b.fw / 2, b.vh + 18, b.fw, 20], [-b.h * CORNER - b.tw / 2, b.vh + 38, b.tw, 20]],
  top: b => [[0, -(b.vh + 18), b.tw, 20]],
  low: b => [[0, b.vh + 18, b.tw, 20]],
  nr: b => [[b.rw + 10 + b.tw / 2, 0, b.tw, 20]],
  nl: b => [[-b.rw - 10 - b.tw / 2, 0, b.tw, 20]],
  none: () => [],
};
const WHOLE = ['std', 'rt', 'lf', 'up', 'dn', 'se', 'sw', 'ne', 'nw'], BRIEF = ['low', 'top', 'nr', 'nl'], ASIDE = new Set(['rt', 'lf', 'nr', 'nl']);

/** Boxes that are taken, for the names of the orbits, in screen pixels: first the words and the planets (solid says how many), then all the names. */
export let taken = Object.assign([], { solid: 0 });

/** keep: boxes on the screen that names stay out of, such as the words of the chapter. kept: the same for the name of a lit orbit. */
export function names(list, dt, zoom, keep, instant, kept) {
  const W = V.W / zoom, H = V.H / zoom, { dpr } = V;
  for (const b of list) {
    b.x = b.p ? b.p.x / zoom : 0; b.y = b.p ? b.p.y / zoom : 0;
    b.h = b.dia * b.k / 2 / zoom; b.rw = b.h * width(b); b.vh = b.h * b.ny;
    if (!(Math.abs((b.last.ny ?? 0) - b.ny) < .03)) { b.last.ny = b.ny; b.el.style.setProperty('--v', b.ny.toFixed(2)); }
  }
  if (V.frame % 6 === 0 || instant) {
    const shown = list.filter(b => b.shown > .1 && b.p && b.drawn).sort((a, b) => (b.hot || 0) - (a.hot || 0) || b.dia * (b.lp && b.lp !== 'none' ? 1.06 : 1) - a.dia * (a.lp && a.lp !== 'none' ? 1.06 : 1));
    const own = q => [q[0] / zoom, q[1] / zoom, q[2] / zoom, q[3] / zoom, 0], boxes = keep.map(own);
    const hit = (x, b, m, z = 0) => x[0] < 8 || x[2] > W - 8 || x[1] < 8 || x[3] > H - 6 || boxes.some(r => {
      if (r[4] === b) return false;
      const e = r[5] ? z : 0;
      return r[0] - m - e < x[2] && r[2] + m + e > x[0] && r[1] - m * .4 - e < x[3] && r[3] + m * .4 + e > x[1];
    });
    const lit = f => (x0, y0, x1, y1) => f(x0 * zoom, y0 * zoom, x1 * zoom, y1 * zoom), bright = lit(glare), dusty = lit(haze);
    for (const b of shown) boxes.push([b.x - b.rw, b.y - b.vh, b.x + b.rw, b.y + b.vh, b, true]);
    const solid = boxes.length;
    boxes.push(...kept.map(own));
    for (const b of shown) {
      const box = q => [b.x + q[0] - q[2] / 2, b.y + q[1] - q[3] / 2, b.x + q[0] + q[2] / 2, b.y + q[1] + q[3] / 2, b];
      const ok = (n, m, onGas) => PLACES[n](b).every((q, i) => { const x = box(q); return !hit(x, b, m, ASIDE.has(n) ? 12 : 0) && (onGas || i === 0 && n === 'std' || !bright(x[0], x[1], x[2], x[3])); });
      const airy = n => PLACES[n](b).every(q => { const x = box(q); return !dusty(x[0], x[1], x[2], x[3]); });
      const now = b.lp && WHOLE.includes(b.lp) ? b.lp : null;
      let n = b.quiet ? 'none' : now && ok(now, 0, false) ? now : WHOLE.find(n => ok(n, n === b.lp ? 0 : 5, false)) ?? (now && ok(now, 0, true) ? now : WHOLE.find(n => ok(n, n === b.lp ? 0 : 4, true)) ?? BRIEF.find(n => ok(n, n === b.lp ? 0 : 3, false)) ?? BRIEF.find(n => ok(n, n === b.lp ? 0 : 3, true)) ?? 'none');
      if (WHOLE.includes(n) && !airy(n)) n = ['std', 'rt', 'lf'].find(m => m !== n && ok(m, 5, false) && airy(m)) ?? n;
      b.want = n;
      for (const q of PLACES[n](b)) boxes.push(box(q));
    }
    for (const b of list) if (!shown.includes(b)) b.want = 'none';
    taken = boxes.map(q => [q[0] * zoom, q[1] * zoom, q[2] * zoom, q[3] * zoom]);
    taken.solid = solid;
  }
  const put = b => { for (const n in PLACES) b.el.classList.toggle('at-' + n, b.lp === n); b.el.classList.toggle('brief', BRIEF.includes(b.lp)); b.el.style.setProperty('--l', '0'); };
  gaps.n = 0;
  for (const b of list) {
    if (b.lp === null || instant && b.want) { if (b.lp !== (b.want ?? 'none')) { b.lp = b.want ?? 'none'; put(b); } b.lt = instant ? 1 : 0; b.el.style.setProperty('--l', String(b.lt)); }
    // fade out, move, fade in: a name never slides across the picture
    if (b.want && b.want !== b.lp) { b.lt -= dt * 7; if (b.lt <= 0) { b.lp = b.want; b.lt = 0; put(b); } else b.el.style.setProperty('--l', b.lt.toFixed(2)); }
    else if (b.lt < 1) { b.lt = Math.min(1, b.lt + dt * 5); b.el.style.setProperty('--l', b.lt.toFixed(2)); }
    const on = b.shown > .1 && b.op > .05 && b.p ? b.lt * Math.min(1, b.shown * 1.5) : 0, lines = on ? PLACES[b.lp](b) : [];
    for (const q of lines) if (gaps.n < 44) gaps.at.set([(b.x + q[0]) * zoom * dpr, (V.H - (b.y + q[1]) * zoom) * dpr, q[2] / 2 * zoom * dpr, on], gaps.n++ * 4);
    b.lb.forEach((g, i) => {
      const q = lines[i];
      if (!q) { g.dk = 0; return; }
      const x = (b.x + q[0]) * zoom, y = (b.y + q[1]) * zoom, w = q[2] / 2 * zoom;
      g.x = q[0]; g.y = q[1]; g.w = q[2]; g.s = on;
      g.dk += ((glare(x - w, y - 9 * zoom, x + w, y + 9 * zoom) ? 1 : 0) - g.dk) * Math.min(1, dt * 6);
    });
  }
}

/** Only touches the page for what has changed: this is what keeps it smooth. */
export function place(b, zoom) {
  const e = b.el, c = b.last, op = Math.round(Math.min(1, b.shown) * 50) / 50, seen = !!b.p && b.drawn && op >= .02;
  if (c.v !== seen) e.style.visibility = (c.v = seen) ? 'visible' : 'hidden';
  if (!seen) return;
  const t = `translate(${(b.p.x / zoom).toFixed(1)}px,${(b.p.y / zoom).toFixed(1)}px)`, d = b.dia * b.k / zoom;
  if (c.t !== t) e.style.transform = c.t = t;
  if (c.o !== op) e.style.opacity = String(c.o = op);
  if (!(Math.abs((c.d ?? -99) - d) < .5)) { c.d = d; e.style.setProperty('--d', d.toFixed(1) + 'px'); }
  const mark = b.mark || '';
  if (c.m !== mark) { c.m = mark; e.classList.toggle('hot', mark === 'hot'); e.classList.toggle('pick', mark === 'pick'); }
}
