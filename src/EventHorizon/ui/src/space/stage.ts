import { S, reduced } from '../state';
import { type V3, clamp, cross, dot, norm } from '../math';
import type { Body, Projected } from '../model';

/* The camera, and where things land on the screen. The shaders, the orbits and the names all use this one description. */

export const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;

/** How the leaning disc of the hole sits in space. */
export const DISC = norm([.2, .945, -.285]), DISC_X = norm(cross(DISC, [0, 0, 1])), DISC_Y = cross(DISC, DISC_X);
export const LENS = 2.2;

/** The screen, and the clock of the picture. */
export const V = {
  W: 1, H: 1, dpr: 1,
  /** Seconds of gas flowing, and of planets orbiting. The second one stops while something is selected. */
  time: 20, orbit: 0, rate: 1,
  frame: 0,
  /** This PC needs a little help: the gas is then drawn every other frame while the camera rests. */
  slow: false,
  moving: false, last: 0,
};

/** Everything that is happening at this moment. */
export const live = {
  falls: [] as Body[],
  bursts: [] as { t: number; pos: V3; col: V3; r0: number }[],
  dive: null as { t: number; d: number; pos: V3; z: number } | null,
  intro: null as { t: number } | null,
  drag: null as Drag | null,
  /** The planet a menu is open for. */
  menu: null as Body | null,
  /** Which of the first tips is showing, and the planets it points at. */
  tip: -1, tipOn: [] as Body[],
  /** The app is about to close for an update. */
  leaving: false,
  /** Where the bar with what is chosen lies over the picture. */
  bar: null as [number, number, number, number] | null,
  /** The tile of the treemap that the hole sits in. */
  free: null as { x: number; y: number; w: number; h: number } | null,
  /** A flare in the disc where something has just gone in. */
  flare: { a: 0, r: 2.9, z: 0, w: .9, ring: 0 },
  boost: 1, front: 99, glow: 1, sky: 1,
  /** How far each of the three pictures has faded in. */
  orbits: 0, galaxy: 0, map: 0,
};

export interface Drag {
  x: number; y: number; sx: number; sy: number; pan: boolean; onBody: boolean;
  /** The planet under the pointer when it went down, and the one now being carried. */
  under: Body | null; b: Body | null;
  gx: number; gy: number; mx: number; my: number; no: boolean; near: boolean;
  /** The others that are chosen, which come along: how far each still has to go to its place beside the first. */
  crew: Map<Body, { gx: number; gy: number; sx: number; sy: number }>;
}

export interface Camera { P: V3; X: V3; Y: V3; Z: V3; hz: number; hx: number; hy: number; sh: number }

export const cam = {
  az: .18, el: .42, d: 64, tx: 0, ty: 0, tz: 0, sx: 0, sy: 0, ld: Math.log(64),
  /** What the person has added by dragging and scrolling. */
  uz: 1, uaz: 0, uel: 0, ux: 0, uy: 0,
  speed: 4.6, v: {} as Record<string, number>,
  keep: null as [number, number, number] | null,
};
export let eye: Camera = lookFrom(.18, .42, 64);

export function lookFrom(az: number, el: number, d: number, t: V3 = [0, 0, 0]): Camera {
  const ce = Math.cos(el), o: V3 = [ce * Math.sin(az), Math.sin(el), ce * Math.cos(az)], P: V3 = [t[0] + o[0] * d, t[1] + o[1] * d, t[2] + o[2] * d];
  const Z: V3 = [-o[0], -o[1], -o[2]], X = norm(cross(Z, [0, 1, 0])), Y = cross(X, Z), c: V3 = [-P[0], -P[1], -P[2]], hz = Math.max(.5, dot(c, Z));
  return { P, X, Y, Z, hz, hx: LENS * dot(c, X) / hz, hy: LENS * dot(c, Y) / hz, sh: LENS * 2.62 / hz };
}
export const aim = () => { eye = lookFrom(cam.az, cam.el, cam.d, [cam.tx, cam.ty, cam.tz]); };

/** Where a point in space is on the screen, after the hole has bent its light. */
export function project(p: V3, c: Camera = eye, sx = cam.sx, sy = cam.sy): Projected | null {
  const { P, X, Y, Z } = c, d: V3 = [p[0] - P[0], p[1] - P[1], p[2] - P[2]], z = dot(d, Z);
  if (z < .5) return null;
  let x = LENS * dot(d, X) / z, y = LENS * dot(d, Y) / z, hid = 0;
  const back = z - c.hz, w = 4;
  if (back > -w) {
    const dz = back > w ? back : (back + w) ** 2 / (4 * w), bx = x - c.hx, by = y - c.hy, b = Math.hypot(bx, by) || 1e-4, e2 = 2 * dz / (c.hz * z) * LENS * LENS, th = (b + Math.sqrt(b * b + 4 * e2)) / 2;
    x = c.hx + bx / b * th; y = c.hy + by / b * th;
    hid = back > 0 && th < c.sh ? 1 : 0;
  }
  return { x: V.W / 2 + (x + sx) * V.H / 2, y: V.H / 2 - (y + sy) * V.H / 2, z, hid, s: 24 / z };
}

/** The middle of the hole and the radius of its shadow, in pixels. */
export const hole = (): [number, number, number] => [V.W / 2 + (eye.hx + cam.sx) * V.H / 2, V.H / 2 - (eye.hy + cam.sy) * V.H / 2, eye.sh * V.H / 2];
/** The bright part of the disc, where text cannot be read. */
export function glare(x0: number, y0: number, x1: number, y1: number): boolean {
  const [cx, cy, s] = hole(), dx = Math.max(x0 - cx, cx - x1, 0), dy = Math.max(y0 - cy, cy - y1, 0);
  return Math.hypot(dx, dy) < s * 1.4 || x0 < cx - .9 * s && x1 > cx - 2.4 * s && y0 < cy - .15 * s && y1 > cy - .85 * s;
}
/** Its dimmer trailing end: text can be read there, but a clear spot is better. */
export function haze(x0: number, y0: number, x1: number, y1: number): boolean {
  const [cx, cy, s] = hole();
  return x1 > cx + .8 * s && x0 < cx + 2.35 * s && y1 > cy - .2 * s && y0 < cy + .75 * s;
}
export const toView = (v: V3): V3 => [dot(v, eye.X), dot(v, eye.Y), -dot(v, eye.Z)];

const panel = () => $('#panel');
let covered = 0;
/** Measured only when the panel or the window changes, because this is asked for many times in every frame. */
export const measurePanel = () => { covered = panel().classList.contains('on') ? panel().offsetWidth : 0; };
export const panelWidth = () => covered;

export interface Aim { az: number; el: number; d: number; sx: number; sy: number; t: V3 }

/** Springs the camera towards where it should be. It never overshoots and never jumps. */
export function moveCamera(dt: number, g: Aim) {
  const free = S.view === 'orbit' || S.view === 'galaxy';
  const want = live.intro ? 1.75 : live.dive ? live.dive.t < live.dive.d ? 6.2 : 4.2 : 4.6;
  cam.speed += (want - cam.speed) * Math.min(1, dt * 8);
  const go = (n: 'az' | 'el' | 'ld' | 'sx' | 'sy' | 'tx' | 'ty' | 'tz', t: number) => {
    if (reduced) { cam[n] = t; return; }
    const w = cam.speed, q = cam.v[n] || 0, a = q + (w * w * (t - cam[n]) - 2 * w * q) * dt;
    cam.v[n] = a;
    cam[n] += a * dt;
  };
  go('az', g.az + (free ? cam.uaz : 0));
  go('el', clamp(g.el + (free ? cam.uel : 0), -1.3, 1.3));
  go('ld', Math.log(g.d * (free ? cam.uz : 1)));
  cam.d = Math.exp(cam.ld);
  go('sx', g.sx + (free ? cam.ux : 0));
  go('sy', g.sy + (free ? cam.uy : 0));
  go('tx', g.t[0]); go('ty', g.t[1]); go('tz', g.t[2]);
  aim();
}
