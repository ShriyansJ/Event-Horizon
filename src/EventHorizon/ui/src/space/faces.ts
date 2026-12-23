import { type V3, hash, rgb } from '../math';
import { PAIRS, type Body, type Face } from '../model';

/** What a planet looks like. It follows from its path, so it is the same one every time the app opens. */
export function faceOf(b: Body, neighbours: Iterable<Body> = []): Face {
  if (b.face) return b.face;
  const n = b.w.key.toLowerCase(), h = (i: number) => hash(n + i), k = b.w.cat, pairs = PAIRS[k];
  // not the same colours as a neighbour, as long as there are others left
  const used = new Set<V3>();
  for (const o of neighbours) if (o !== b && o.face && o.w.cat === k) used.add(o.face.col);
  let i = Math.floor(h(0) * pairs.length);
  for (let t = 0; t < pairs.length && [...used].some(c => same(c, rgb(pairs[i][0]))); t++) i = (i + 1) % pairs.length;
  const v = [
    [4.2 + h(1) * 5, 1.5 + h(2) * 1.9], [8 + h(1) * 10, 1.2 + h(2) * 2.4], [2 + Math.floor(h(1) * 3), 0], [1.5 + h(1) * 1.5, 2.1 + h(2) * 2.2], [2.2 + h(1) * 1.2, 0], [2.1 + h(1) * 1.7, 0], [1.6 + h(1) * 1.7, 0],
  ][k];
  const inner = 1.27 + h(7) * .20;
  return b.face = {
    k, seed: h(3) * 37 + 1, col: rgb(pairs[i][0]), col2: rgb(pairs[i][1]), v: [v[0], v[1], -.45 + h(4), (h(5) < .5 ? -1 : 1) * (.18 + h(6) * .42)],
    rv: [inner, inner + .40 + h(8) * .36, .30 + h(9) * .42, .72 + h(10) * .34], tilt: [(h(11) - .5) * .42, 1, (h(12) - .5) * .42], sp: .07 + h(13) * .08,
  };
}
const same = (a: V3, b: V3) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
/** Folders have rings, so they are wider than they are tall. */
export const width = (b: Body) => b.w.folder ? faceOf(b).rv[1] : 1;
