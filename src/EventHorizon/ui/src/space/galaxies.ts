import { type V3, at, clamp, cross, hash, norm, random, rgb } from '../math';
import { CATS } from '../model';
import { S, card } from '../state';
import { amount } from '../format';
import { $, V } from './stage';
import { type Shape, forget } from './gpu';

/* The galaxy view: one galaxy for each kind of file, with one star for every 70 MB. */

export interface Galaxy {
  cat: number; bytes: number; col: V3; r: number; a: number; R: number; N: V3; U: V3; W: V3; stars: Float32Array; gas: Float32Array; count: number; hot: number; off: number;
  pos: V3; el: HTMLElement; shapes?: [Shape, Shape]; p: { x: number; y: number } | null; on: boolean;
}
export const galaxies: Galaxy[] = [];
export const pointed = { at: null as Galaxy | null };

/** How many arms, how tightly they wind, how long a bar, how big a bulge. No arms is a ball of stars; -1 is a ring. */
const FORMS = [[2, 2.6, .26, .20], [2, 3.9, 0, .16], [4, 3.1, 0, .22], [3, 3.3, 0, .18], [0, 0, 0, .55], [2, 4.6, .1, .3], [-1, 0, .72, .16]];
const LEANS = [[.30, -.34], [-.52, .22], [.12, .46], [.70, .28], [-.30, -.5], [1.02, -.5], [-.62, -.30]];

export const placeOf = (g: Galaxy) => at(g.r, g.a - .05 * Math.sin(V.orbit * .1));

export function makeGalaxies() {
  for (const g of galaxies) g.shapes?.forEach(forget);
  galaxies.length = 0;
  const bytes = card()?.byCategory ?? new Array<number>(7).fill(0), videos = clamp((bytes[1] / 2 ** 30 - 90) / 110, 0, 1);
  const seats = [[26, 2.74], [26, .44 + .07 * videos], [26, 1.26 + .10 * videos], [29, 5.56 - .24 * videos], [29, 3.72], [29, 4.66], [26, 1.94]];
  CATS.forEach((c, k) => {
    const gb = Math.max(.1, bytes[k] / 2 ** 30), n = clamp(Math.round(gb / .07), 60, 14000), [arms, wind, bar, bulge] = FORMS[k], rnd = random(hash(c.key + S.drive) * 1e9), g = () => (rnd() + rnd() + rnd() - 1.5) / 1.5;
    const stars: number[] = [], gas: number[] = [];
    for (let i = 0; i < n; i++) {
      let r: number, a: number, o = 1;
      if (!arms || rnd() < bulge) { r = arms ? Math.pow(rnd(), 1.6) * .30 : Math.pow(rnd(), 1.9) * .95; a = rnd() * 6.283; o = (arms ? .42 : .62) * Math.min(1, Math.pow(620 / n, .4)); }
      else if (arms < 0) { r = bar + g() * .17 + .10; a = rnd() * 6.283; o = .95; }
      else if (rnd() < .17) { r = Math.sqrt(rnd()); a = rnd() * 6.283; o = .34; }
      else { r = bar + (1 - bar) * Math.pow(rnd(), .72); const w = .34 + .30 * (1 - r); a = Math.floor(rnd() * arms) * 6.2832 / arms + (r - bar) * wind + g() * w; }
      const big = rnd() > .965;
      stars.push(r, a, g() * .07 * (1.25 - r), Math.floor((big ? 2.3 : .95 + rnd() * .7) * 100) + clamp((.20 + .62 * rnd()) * o * (big ? 1.25 : 1) * (1.12 - r * .45), .05, .97));
    }
    for (let i = 0; i < 120; i++) {
      const r = arms < 0 ? bar + .10 + g() * .12 : arms ? bar + (1 - bar) * Math.pow(rnd(), .85) * .96 : Math.pow(rnd(), 1.4) * .7;
      const a = (arms > 0 ? Math.floor(rnd() * arms) * 6.2832 / arms : rnd() * 6.283) + (arms > 0 ? (r - bar) * wind : 0) + g() * .17;
      gas.push(r, a, 0, Math.floor((.15 + rnd() * rnd() * .34) * 100) + (.042 + .048 * rnd()) * (1.15 - r * .5));
    }
    const core = arms ? 1 : 1.7;
    gas.push(0, 0, 0, Math.floor(52 * core) + .15, 0, 0, 0, Math.floor(24 * core) + .30, 0, 0, 0, Math.floor(9 * core) + .62);
    const [la, lb] = LEANS[k], N = norm([Math.sin(la), 1, Math.sin(lb)]), U = norm(cross(N, [0, 0, 1]));
    galaxies.push({ cat: k, bytes: bytes[k], col: rgb(c.color), r: seats[k][0], a: seats[k][1], R: Math.min(9.4, 2.6 + Math.sqrt(gb) * .55), N, U, W: cross(N, U), stars: new Float32Array(stars), gas: new Float32Array(gas), count: n, hot: 0, off: 0, pos: [0, 0, 0], el: null!, p: null, on: false });
  });
  $('#systems').innerHTML = galaxies.map(g => `<button class="sys" data-galaxy="${g.cat}"><span>${amount(g.bytes)}${CATS[g.cat].name}</span></button>`).join('');
  galaxies.forEach((g, i) => g.el = $('#systems').children[i] as HTMLElement);
  pointed.at = null;
}
