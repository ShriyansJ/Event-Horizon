import { type V3, at, clamp, dot, norm, TAU } from '../math';
import type { Body } from '../model';
import { DISC_X, DISC_Y, cam, live } from './stage';
import { thud } from '../sound';
import { angle, animated, seat, sky } from './bodies';

/* The way into the hole: a path that winds tighter and tighter, and the flare when something crosses the horizon. */

export const pathAt = (f: { r0: number; a0: number; K: number; y: number }, s: number): V3 => {
  const u = clamp(1 - s, 0, 1);
  return at(1.05 + (f.r0 - 1.05) * Math.pow(u, .6), f.a0 - f.K * (Math.pow(u + .02, -.55) - .98917), f.y * u);
};

interface Way { dur?: number; wait?: number; gone?: boolean; ox?: number; oy?: number; h0?: number; p0?: V3 | null }

function sendIn(b: Body, o: Way = {}) {
  const p = b.pos ?? seat(b), r0 = clamp(Math.hypot(p[0], p[2]), 3.4, 17), a0 = Math.atan2(p[2], p[0]);
  // wind the path so that its last stretch crosses in front of the shadow, where it can be seen
  const near = 1.5708 - cam.az + .55, turnTo = ((a0 - near) % TAU + TAU) % TAU, k = Math.pow(.13, -.55) - .98917;
  b.fall = { t: -(o.wait ?? 0), d: o.dur ?? 3.1, r0, a0, K: clamp((turnTo < .9 ? turnTo + TAU : turnTo) / k, .42, 2.6), y: p[1] || 0, gone: !!o.gone, ox: o.ox ?? 0, oy: o.oy ?? 0, h0: o.h0 ?? 0, p0: o.p0 ?? null, hit: false, amt: 0 };
  b.fly = null; b.gh = null;
  live.falls.push(b);
}

/** The disc flares where something has just gone in. */
export function swallow(b: Body) {
  if (!b.fall) return;
  const n = norm(pathAt(b.fall, .93)), gb = b.w.bytes / 2 ** 30;
  Object.assign(live.flare, { a: Math.atan2(dot(n, DISC_Y), dot(n, DISC_X)) + .25, r: 3, w: .75, z: Math.min(2.3, 1.15 + gb / 22), ring: 2.1 });
  live.boost = Math.max(live.boost, 1.14);
  thud(b.w.bytes);
}

/** Into the Recycle Bin: they fall in, and come back as embers in the closest orbit. */
export function fallIn(list: Body[], o: Way | ((b: Body) => Way) = {}) {
  list.forEach((b, i) => {
    b.st = 'bin'; b.wait = 0;
    if (animated() && b.p && b.op > .05 && sky.shown.includes(b)) sendIn(b, { dur: 2.7, wait: i * .32, ...(typeof o === 'function' ? o(b) : o) });
  });
}

/** Gone for good: they fall in and do not come back. */
export function vanish(list: Body[]) {
  list.forEach((b, i) => {
    b.st = 'gone';
    if (animated() && b.pos && sky.shown.includes(b)) sendIn(b, { gone: true, dur: 3.4, wait: .35 + Math.min(i, 12) * .4 });
  });
}

/** Back out of the hole, to where it was. */
export function comeBack(b: Body) {
  b.st = 'ok'; b.fall = null; b.wait = 0; b.ember = 0;
  live.falls = live.falls.filter(o => o !== b);
  if (!animated()) return;
  const a = angle(b);
  b.fly = { t: 0, d: 1.35, from: at(2.7, a + 2.3), turn: -2.3, grow: false, hot: true };
  b.op = .02;
}
