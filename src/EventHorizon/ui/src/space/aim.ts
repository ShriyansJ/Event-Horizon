import { type V3, clamp, dot } from '../math';
import { RINGS, type Body } from '../model';
import { S } from '../state';
import { DISC, DISC_X, DISC_Y, LENS, V, type Aim, cam, live, lookFrom, panelWidth, project } from './stage';
import { seat } from './bodies';
import { width } from './faces';

/* Where the camera wants to be for what is on the screen. */

const REACH = 15.7;
/** How far back it takes for the outermost orbit, with a planet on it, to fit between the sides. */
const between = (free: number) => LENS * RINGS.at(-1)!.r / Math.max(.3, free - 150 / V.H);
interface Fit extends Aim { key: string; score: number }
let kept: Fit | null = null;
export const forgetFit = () => { kept = null; };

/**
 * A selected planet and the whole hole share the frame. This tries a few turns of the camera, backs off until both fit the space
 * the panel leaves free, and keeps the closest view in which neither covers the other.
 */
function fit(b: Body): Fit | null {
  const pw = panelWidth(), key = [b.id, V.W, V.H, pw, b.ring].join();
  if (kept?.key === key) return kept;
  const box = [36, 96, V.W - pw - 36, V.H - (V.W - pw > 760 ? 120 : 168)], aw = box[2] - box[0], ah = box[3] - box[1], p = seat(b), az0 = .18 + cam.uaz, el = clamp(.35 + cam.uel, .2, .95);
  let best: Fit | null = null;
  for (const da of [0, .2, -.2, .4, -.4, .65, -.65, .9, -.9, 1.2, -1.2, 1.6, -1.6, 2.1, -2.1, 2.7]) {
    let d = 30, q: { x0: number; x1: number; y0: number; y1: number; x: number; y: number; z: number; hid: number; R: number; h: number } | null = null;
    for (let i = 0; i < 9; i++) {
      const c = lookFrom(az0 + da, el, d);
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      const add = (x: number, y: number, rx = 0, ry = rx) => { x0 = Math.min(x0, x - rx); x1 = Math.max(x1, x + rx); y0 = Math.min(y0, y - ry); y1 = Math.max(y1, y + ry); };
      for (let k = 0; k < 16; k++) {
        const a = k / 16 * 6.2832, g = [0, 1, 2].map(j => 6.7 * (DISC_X[j] * Math.cos(a) + DISC_Y[j] * Math.sin(a))) as V3, s = project(g, c, 0, 0);
        if (s) add(s.x, s.y);
      }
      add(V.W / 2, V.H / 2, c.sh * V.H / 2 * 1.42);
      const s = project(p, c, 0, 0);
      if (!s) { d *= 1.3; continue; }
      const R = b.diaTo * clamp(s.s, 1.4, 2.3) / 2;
      add(s.x, s.y, R * Math.max(1.1, width(b)) + 6, R + 34);
      q = { x0, x1, y0, y1, x: s.x, y: s.y, z: s.z, hid: s.hid, R, h: c.sh * V.H / 2 };
      d = clamp(d * Math.pow(Math.max((x1 - x0) / aw, (y1 - y0) / ah), .9), 16.5, 70);
    }
    if (!q) continue;
    const gap = Math.hypot(q.x - V.W / 2, (q.y - V.H / 2) * 1.25) / (q.h * 1.5 + q.R * 1.3), from: V3 = [Math.cos(el) * Math.sin(az0 + da), Math.sin(el), Math.cos(el) * Math.cos(az0 + da)], edgeOn = Math.abs(dot(from, DISC));
    const fx = q.x + (box[0] + box[2] - q.x0 - q.x1) / 2, fy = q.y + (box[1] + box[3] - q.y0 - q.y1) / 2, under = fx - q.R * Math.max(1.1, width(b)) < 326 && fy + q.R + 30 > V.H - 150 ? 30 : 0;
    const score = under + d + 3.2 * Math.abs(da) + (edgeOn < .13 ? (.13 - edgeOn) * 70 : 0) + (gap < 1 ? 60 * (1 - gap) + 6 : 0) + (q.hid ? 50 : 0) - (q.z < d ? 2.5 : 0);
    if (!best || score < best.score) best = { score, key, az: az0 + da - cam.uaz, el: el - cam.uel, d, sx: (box[0] + box[2] - (q.x0 + q.x1)) / V.H, sy: (q.y0 + q.y1 - (box[1] + box[3])) / V.H, t: [0, 0, 0] };
  }
  return kept = best;
}

export function goal(): Aim {
  const pw = panelWidth(), free = Math.max(.4, (V.W - pw) / V.H), d = clamp(Math.max((pw ? 1.05 : 1) * REACH * Math.hypot(LENS / free, .9), between(free)), 21.5, 72);
  const g: Aim = { az: .18, el: .375, d, sx: -pw / V.H, sy: .10, t: [0, 0, 0] };
  if (S.view === 'galaxy') {
    const low = Math.max(0, 1 - (V.H - 170) / 640);
    g.d = Math.max(63 * (1 + low), (40 + low * 18) * LENS / free); g.el = .50; g.sy = .175 + low * .45;
  } else if (S.view === 'treemap' && live.free) {
    const c = live.free;
    g.sx = (2 * c.x - V.W) / V.H; g.sy = (V.H - 2 * c.y) / V.H; g.d = 9.6 * LENS * V.H / Math.min(c.w, c.h * 1.9); g.el = .3;
  } else if (S.sec === 'well' && !S.sel) { g.d = Math.min(d, Math.max(d * .84, between(free))); g.el = .33; g.sy = .08; }
  if (S.view === 'orbit' && S.sel) { const f = fit(S.sel); if (f) { g.az = f.az; g.el = f.el; g.d = f.d; g.sx = f.sx; g.sy = f.sy; } }
  if (live.falls.some(b => b.fall?.gone)) g.d *= .88;
  if (live.drag?.b) g.d *= .95;
  if (live.dive && live.dive.t < live.dive.d) { g.t = live.dive.pos; g.d = live.dive.z; g.sx = -pw / V.H; g.sy = 0; }
  return g;
}
export const ringRadius = (b: Body) => RINGS[b.ring].r;
