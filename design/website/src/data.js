import { at, clamp, cross, hash, norm, random, rgb } from '@app/math';
import { CATS, RINGS, ringOf } from '@app/model';

/* The invented drive: the same files as in the pictures on GitHub, so that nobody's own files are on show. */

const [GAMES, VIDEO, APPS, IMAGE, ZIP, DOC, OTHER] = [0, 1, 2, 3, 4, 5, 6], ME = 'C:\\Users\\You\\';
let last = 0;
/** a: where in its orbit it is, in degrees. 90 is nearest to you, 0 is to the right. few: also there when the screen is small. turn: there too, but only in "Your turn", so that there is enough to throw in. false: makes room for them. */
const thing = (name, dir, cat, gb, days, a, more = {}) => {
  const ring = Math.max(0, ringOf(days));
  return { id: ++last, gb, days, ring, r: RINGS[ring].r, a: a * Math.PI / 180, few: false,
    dia: 40, op: 0, ember: 0, heat: 0, hot: 0, pull: null, k: 1, pos: null, p: null, drawn: false, shown: 0, fall: null, face: null, ny: 1, h: 0, rw: 0, vh: 0, fw: 0, tw: 0, big: false, lp: null, want: null, lt: 0,
    lb: [{ x: 0, y: 0, w: 0, s: 0, dk: 0 }, { x: 0, y: 0, w: 0, s: 0, dk: 0 }], last: {}, ...more, w: { key: dir + name, name, cat, folder: !/\.\w{3,4}$/.test(name), group: false, ...more.w } };
};

export const drive = [
  thing('Starfall', 'C:\\Games\\', GAMES, 61.4, 3, 88, { few: true }), thing('Deep Harbour', 'C:\\Games\\', GAMES, 38.2, 410, 22, { few: true, turn: false }), thing('Rally Nights', 'C:\\Games\\', GAMES, 23.7, 860, 236, { few: true, turn: false }),
  thing('Holiday films', ME + 'Videos\\', VIDEO, 41.3, 480, 335, { few: true }), thing('Screen recordings', ME + 'Videos\\', VIDEO, 12.8, 64, 288, { turn: true }), thing('Raw clips', ME + 'Videos\\', VIDEO, 8.9, 790, 196, { turn: true }),
  thing('Photos 2024', ME + 'Pictures\\', IMAGE, 22.6, 520, 130, { few: true }), thing('Photos 2026', ME + 'Pictures\\', IMAGE, 14.1, 2, 105, { turn: true }),
  thing('Old laptop.zip', ME + 'Downloads\\', ZIP, 9.7, 1240, 111, { few: true }), thing('University', ME + 'Documents\\', DOC, 6.2, 900, 312, { turn: true }),
  thing('Photo Studio', 'C:\\Program Files\\', APPS, 9.4, 21, 56, { few: true }), thing('Code Workshop', 'C:\\Program Files\\', APPS, 7.6, 1, 309),
  thing('Windows', 'C:\\', OTHER, 34.8, 0, 222, { few: true }), thing('Temporary files', ME + 'AppData\\Local\\', OTHER, 9.2, 0, 254),
  thing('412 smaller items', '', OTHER, 18.3, 12, 32, { w: { group: true } }),
];
export const named = name => drive.find(b => b.w.name === name);

/** The safest things that add up to 25 GB. */
export const safe = [
  thing('Photo Studio cache', ME + 'AppData\\Local\\Photo Studio\\', OTHER, 9.1, 240, 118, { note: 'Caches' }), thing('Temporary files', ME + 'AppData\\Local\\Temp\\', OTHER, 5.8, 30, 84, { note: 'Left behind by programs' }),
  thing('Starfall logs', ME + 'AppData\\Local\\Starfall\\', OTHER, 3.4, 95, 206, { note: 'Old logs' }), thing('Holiday film (1).mp4', ME + 'Downloads\\', VIDEO, 2.9, 410, 300, { note: 'A second copy' }),
  thing('Browser cache', ME + 'AppData\\Local\\Browser\\', OTHER, 2.2, 16, 248, { note: 'Caches' }), thing('website packages', ME + 'Documents\\Code\\', OTHER, 1.6, 320, 57, { note: 'Project packages' }),
];
/** Gone since October, so it only shows when you go back. */
export const backup = thing('Old backup', ME + 'Documents\\', ZIP, 33, 60, 356, { w: { folder: true }, few: true });

/* ---------- seven months of scans: each thing arrives at some point, and grows until now ---------- */

const begun = { Starfall: .5, 'Raw clips': .05, 'Holiday films': .18, 'Photos 2026': .12, 'Screen recordings': .34, 'Deep Harbour': -.4, 'Photo Studio': .28 };
export const BACKUP_WENT = .72;
/** How large something was at a moment: 0 is 29 May 2026, 1 is now. */
export function sizeAt(b, u) {
  if (b === backup) return u < BACKUP_WENT ? 33 : 0;
  if (b.w.group) return b.gb;
  const from = begun[b.w.name] ?? -1, k = from < -.9 ? .9 + .1 * u : clamp((u - from) / .42, 0, 1);
  return b.gb * (u > .9999 ? 1 : k);
}
const REST = 338.6 - drive.reduce((n, b) => n + b.gb, 0);
export const usedAt = u => REST + sizeAt(backup, u) + drive.reduce((n, b) => n + sizeAt(b, u), 0);
export const TOTAL = 476.3, NOW = Date.UTC(2026, 11, 23), THEN = Date.UTC(2026, 4, 29);
export const dateAt = u => new Date(THEN + (NOW - THEN) * u);

/* ---------- one galaxy for each kind of file, with one star for every 70 MB ---------- */

const FORMS = [[2, 2.6, .26, .20], [2, 3.9, 0, .16], [4, 3.1, 0, .22], [3, 3.3, 0, .18], [0, 0, 0, .55], [2, 4.6, .1, .3], [-1, 0, .72, .16]];
const LEANS = [[.30, -.34], [-.52, .22], [.12, .46], [.70, .28], [-.30, -.5], [1.02, -.5], [-.62, -.30]];
const SEATS = [[26, 2.74], [26, .44], [26, 1.26], [29, 5.56], [29, 3.72], [29, 4.66], [26, 1.94]], KINDS = [123.3, 63, 22.1, 36.7, 9.7, 6.2, 70.3];
export const galaxies = CATS.map((c, k) => {
  const gb = KINDS[k], n = clamp(Math.round(gb / .07), 60, 14000), [arms, wind, bar, bulge] = FORMS[k], rnd = random(hash(c.key + 'C:\\') * 1e9), g = () => (rnd() + rnd() + rnd() - 1.5) / 1.5, stars = [], gas = [];
  for (let i = 0; i < n; i++) {
    let r, a, o = 1;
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
  const core = arms ? 1 : 1.7, [la, lb] = LEANS[k], N = norm([Math.sin(la), 1, Math.sin(lb)]), U = norm(cross(N, [0, 0, 1]));
  gas.push(0, 0, 0, Math.floor(52 * core) + .15, 0, 0, 0, Math.floor(24 * core) + .30, 0, 0, 0, Math.floor(9 * core) + .62);
  return { cat: k, gb, name: c.name, col: rgb(c.color), r: SEATS[k][0], a: SEATS[k][1], R: Math.min(9.4, 2.6 + Math.sqrt(gb) * .55), N, U, W: cross(N, U), stars: new Float32Array(stars), gas: new Float32Array(gas), count: n, pos: at(SEATS[k][0], SEATS[k][1]), p: null };
});
