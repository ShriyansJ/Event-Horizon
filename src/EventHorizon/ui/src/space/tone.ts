import { type V3, mix, rgb } from '../math';
import type { Disc } from '../model';
import { S, reduced } from '../state';

/* The colour of the disc. The picture is worked out in the amber of real hot gas, and then every colour is turned into another one. */

interface Tone { name: string; css: string; /** What red, green and blue of the light become. */ r: V3; g: V3; b: V3; /** The colour of the glow, and of the light that falls on the planets. */ glow: V3; key: V3 }
export const TONES: Record<Disc, Tone> = {
  amber: { name: 'Amber', css: '#f2b06c', r: [1, 0, 0], g: [0, 1, 0], b: [0, 0, 1], glow: [1, .84, .68], key: [1.44, 1.17, .94] },
  blue: { name: 'Blue', css: '#86b6f6', r: [.06, .10, .78], g: [.10, .88, 0], b: [1, .06, 0], glow: [.68, .84, 1], key: [1, 1.16, 1.42] },
  white: { name: 'White', css: '#e6e3de', r: [.46, .40, .14], g: [.45, .40, .15], b: [.44, .41, .18], glow: [.90, .92, .96], key: [1.18, 1.18, 1.20] },
  red: { name: 'Red', css: '#f0705c', r: [1, 0, 0], g: [.02, .34, .04], b: [.02, .06, .40], glow: [1, .60, .52], key: [1.46, 1.02, .86] },
};
const now = { r: [...TONES.amber.r] as V3, g: [...TONES.amber.g] as V3, b: [...TONES.amber.b] as V3, glow: [...TONES.amber.glow] as V3, key: [...TONES.amber.key] as V3 };
let started = false;

export const accent = () => TONES[S.settings.disc]?.css ?? TONES.amber.css;
export const accentRgb = () => rgb(accent());

/** The disc changes over about a second, the way hot gas would. */
export function toneTick(dt: number) {
  const to = TONES[S.settings.disc] ?? TONES.amber, k = reduced || !started ? 1 : Math.min(1, dt * 3.2);
  started = true;
  for (const n of ['r', 'g', 'b', 'glow', 'key'] as const) now[n] = now[n].map((v, i) => Math.abs(to[n][i] - v) < .002 ? to[n][i] : mix(v, to[n][i], k)) as V3;
}
/** For the shaders. */
export const tint = () => ({ tr: now.r, tg: now.g, tb: now.b });
export const glowOf = () => now.glow;
export const keyOf = () => now.key;
export const toned = (c: V3): V3 => [now.r, now.g, now.b].map(q => q[0] * c[0] + q[1] * c[1] + q[2] * c[2]) as V3;

/** Everything that is amber on the page follows the disc. */
export const wear = () => document.documentElement.style.setProperty('--amber', accent());
