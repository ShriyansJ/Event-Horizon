export type V2 = [number, number];
export type V3 = [number, number, number];

export const TAU = Math.PI * 2;
export const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** 0 before a, 1 after b, and a smooth curve in between. */
export const step = (a: number, b: number, x: number) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
export const easeOut = (x: number) => 1 - Math.pow(1 - clamp(x, 0, 1), 3);
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
/** The shortest way round from one angle to another. */
export const turn = (from: number, to: number) => ((to - from + Math.PI) % TAU + TAU) % TAU - Math.PI;
/** A place on the plane of the orbits: how far out, which way round, how high. */
export const at = (r: number, a: number, y = 0): V3 => [r * Math.cos(a), y, r * Math.sin(a)];
export const rgb = (hex: string): V3 => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) as V3;

/** The same number between 0 and 1 for the same text, always. It gives each planet a face of its own that never changes. */
export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h ^= h >>> 13;
  h = Math.imul(h, 1540483477);
  return ((h ^ h >>> 15) >>> 0) / 4294967296;
}

/** Random numbers that come out the same for the same start. */
export function random(seed: number): () => number {
  let s = seed | 0;
  return () => { s = Math.imul(s ^ s >>> 15, 1 | s); s ^= s + Math.imul(s ^ s >>> 7, 61 | s); return ((s ^ s >>> 14) >>> 0) / 4294967296; };
}
