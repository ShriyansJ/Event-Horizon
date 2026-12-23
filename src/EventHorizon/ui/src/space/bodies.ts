import { TAU, type V3, at, hash } from '../math';
import { BIN_ORBIT, CATS, RINGS, type Body, type World, ringOf } from '../model';
import { S, reduced } from '../state';
import { esc, say, size, parent } from '../format';
import { iconOf, icon } from '../icons';
import { $, V, cam, live, project } from './stage';
import { faceOf, width } from './faces';
import { comeBack } from './falls';

/* The planets: which ones there are, where they sit, and how one set gives way to the next. */

export const sky = {
  /** In the picture now, or on the way in. */
  shown: [] as Body[],
  /** On the way out. */
  ghosts: [] as Body[],
  /** Rises while something is being deleted for good, so that the rest steps back. */
  hush: 0,
};

let last = 0;
const known = new Map<string, Body>();

/** How fast an orbit turns: the closer, the faster, as in the real thing. */
export const speed = (ring: number) => .026 * Math.pow(8.6 / RINGS[ring].r, 1.5);
export const angle = (b: Body) => b.ph + b.nu - V.orbit * speed(b.ring);
/** Its place in its own orbit, whatever else is happening to it. */
export const seat = (b: Body): V3 => at(b.r, angle(b));

const keyIn = (w: World, scene: string) => w.key.startsWith('~more') ? scene + w.key : w.key;

export function bodyOf(w: World, scene = ''): Body {
  const key = keyIn(w, scene);
  let b = known.get(key);
  if (b) { b.w = w; return b; }
  const el = document.createElement('button');
  el.className = 'b';
  el.style.opacity = '0';
  el.style.visibility = 'hidden';
  const ring = Math.max(0, ringOf(w.days));
  b = {
    id: ++last, w, el, ring, st: 'ok', ph: hash(key) * TAU, nu: 0, r: RINGS[ring].r, dia: 40, diaTo: 40, op: 0, wait: 0, ember: 0, heat: 0, pull: null, pop: null, k: 0, pos: null, p: null, drawn: false, shown: 0,
    fall: null, fly: null, gh: null, back: null, face: null, ny: 1, h: 0, rw: 0, vh: 0, fw: 0, tw: 0, big: false, lp: null, want: null, lt: 0, tg: [1, 0], lb: [{ x: 0, y: 0, w: 0, s: 0, dk: 0 }, { x: 0, y: 0, w: 0, s: 0, dk: 0 }], last: {},
  };
  el.dataset.id = String(b.id);
  known.set(key, b);
  return b;
}
export const bodyFor = (key: string) => known.get(key);
export const bodyAt = (id: string | undefined) => sky.shown.find(b => String(b.id) === id);

/** The same planet under another name: a file that has gone into the bin, or come back out of it. */
export function rename(b: Body, key: string) {
  for (const [k, v] of known) if (v === b) { known.delete(k); break; }
  known.set(key, b);
}

function setRing(b: Body, ring: number) {
  if (ring === b.ring) return;
  // orbits turn at different speeds, so keep the angle the same at this moment
  b.ph += V.orbit * (speed(ring) - speed(b.ring));
  b.ring = ring;
}

const text = document.createElement('canvas').getContext('2d')!;
const wide = (s: string, font: string) => { text.font = font; return text.measureText(s).width; };
const FACE = 'Geist, "Segoe UI", sans-serif';

/** What its size on the screen stands for: how large it is, or in What Grew how much it has gained. */
const weight = (w: World) => w.by === undefined ? w.bytes : Math.abs(w.by);

/** Writes its name and size, and notes how much room they need. */
export function label(b: Body, name: string) {
  const [digits, unit] = size(weight(b.w)), n = (b.w.by === undefined ? '' : b.w.by < 0 ? '−' : '+') + digits, was = `${name}|${n}|${unit}|${b.big}|${iconOf(b.w)}|${b.w.cat}`;
  if (b.last.text !== was) {
    b.last.text = was;
    b.el.classList.toggle('big', b.big);
    b.el.style.setProperty('--c', CATS[b.w.cat].color);
    b.el.setAttribute('aria-label', `${name}, ${say(b.w.bytes)}`);
    b.el.innerHTML = `<span class="g"></span><s>${icon(iconOf(b.w))}<span>${n}</span><i>${unit}</i></s><u>${esc(name)}</u>`;
    b.last.ny = undefined;
  }
  b.tw = Math.min(176, wide(name, `13px ${FACE}`)) + 2;
  b.fw = (b.big ? 16 : 14) + 10 + wide(n, `500 ${b.big ? 17 : 14}px ${FACE}`) + wide(unit, `400 ${b.big ? 13 : 10.6}px ${FACE}`);
  b.el.style.setProperty('--w', width(b).toFixed(2));
}
export const relabel = () => { for (const b of sky.shown) { b.last.text = undefined; label(b, nameIn(b, sky.shown)); } };

/** When two in the picture share a name, the folder each is in tells them apart. */
function nameIn(b: Body, all: Body[]) {
  if (b.w.group || b.st === 'bin' || !all.some(o => o !== b && o.st === b.st && o.w.name === b.w.name)) return b.w.name;
  return `${b.w.name}, in ${b.w.in.split('\\').filter(Boolean).pop() ?? b.w.in}`;
}

/** Finds each newcomer the emptiest spot on its orbit, the largest first. */
function findSeats(fresh: Body[], all: Body[]) {
  const placed = all.filter(b => !fresh.includes(b)).map(b => ({ a: angle(b), r: b.st === 'bin' ? BIN_ORBIT : RINGS[b.ring].r, d: b.diaTo }));
  for (const b of fresh.sort((x, y) => y.diaTo - x.diaTo)) {
    const r = b.st === 'bin' ? BIN_ORBIT : RINGS[b.ring].r, start = hash(b.w.key) * TAU;
    let best = -1e9, pick = start;
    for (let i = 0; i < 90; i++) {
      const a = start + i / 90 * TAU, x = r * Math.cos(a), z = r * Math.sin(a);
      let room = 1e9;
      // names are wide and the view is from low down, so a gap sideways is worth less than it looks and one in depth less still
      for (const o of placed) room = Math.min(room, Math.hypot((x - o.r * Math.cos(o.a)) * .72, (z - o.r * Math.sin(o.a)) * .62) - (b.diaTo + o.d) * .012);
      if (room > best) { best = room; pick = a; }
    }
    b.nu = 0;
    b.ph = pick + V.orbit * speed(b.ring);
    placed.push({ a: pick, r, d: b.diaTo });
  }
}

/** What caused the change, so that the old planets can leave and the new ones arrive from the right place. */
export type How =
  | { k: 'swap' } | { k: 'live' } | { k: 'none' }
  | { k: 'in'; b: Body } | { k: 'out'; b?: Body }
  | { k: 'drive'; dir: number } | { k: 'galaxy'; pos: V3 };

export const animated = () => S.view === 'orbit' && !reduced;

/** @param scale the size the largest planet stands for. Without one it is the largest of this set. */
export function show(worlds: World[], bin: World[], scene: string, how: How, scale = 0) {
  const before = [...sky.ghosts, ...sky.shown].filter(b => b.op > .03 && b.p && !b.fall), seen = new Set(sky.shown);
  // something that has just gone into the hole turns up in the bin: it is the same planet
  for (const w of bin) {
    const path = w.in.replace(/\\$/, '') + '\\' + w.name, b = known.get(path);
    if (b?.st === 'bin' && !known.has(w.key)) rename(b, w.key);
  }
  // and something that has been put back comes out again
  for (const b of sky.shown) {
    if (b.st !== 'bin') continue;
    const waiting = b.w.key.startsWith('bin:'), path = waiting ? b.w.in.replace(/\\$/, '') + '\\' + b.w.name : b.w.key;
    if (bin.some(w => w.key === b.w.key) || !worlds.some(w => w.key === path)) continue;
    if (waiting && !known.has(path)) rename(b, path); else if (waiting) continue;
    comeBack(b);
  }
  const inOrbit = worlds.map(w => bodyOf(w, scene)), inBin = bin.map(w => bodyOf(w, scene)), next = [...new Set([...inOrbit, ...inBin])];
  const top = scale || Math.max(1, ...worlds.filter(w => !w.group).map(weight));
  const fit = (b: Body) => 26 + 54 * Math.sqrt(Math.min(b.w.group ? .55 : 1, weight(b.w) / top));
  for (const b of inOrbit) { if (!b.fall) b.st = 'ok'; setRing(b, Math.max(0, ringOf(b.w.days))); b.diaTo = fit(b); b.big = weight(b.w) >= top * .34 || b.w.group; }
  for (const b of inBin) { b.st = 'bin'; if (!b.fall) setRing(b, 0); b.diaTo = Math.min(64, fit(b)); b.big = false; }
  const fresh = next.filter(b => !seen.has(b) && !b.fall && !b.fly);
  findSeats(fresh, next);
  // whatever is still on its way in stays until it has arrived
  const going = sky.shown.filter(b => b.fall && !next.includes(b));
  const left = before.filter(b => !next.includes(b) && !going.includes(b));
  sky.shown = [...next, ...going];
  const names = next.filter(b => b.st === 'ok');
  for (const b of next) {
    if (!seen.has(b)) { b.op = 0; b.dia = b.diaTo; b.lp = b.want = null; b.gh = null; b.back = null; b.k = 0; if (!b.fly) b.r = b.st === 'bin' ? BIN_ORBIT : RINGS[b.ring].r; if (!b.fall) b.ember = b.st === 'bin' ? 1 : 0; }
    b.gh = null;
    faceOf(b, sky.shown);
    label(b, nameIn(b, names));
  }
  const focus = document.activeElement;
  $('#bodies').replaceChildren(...[...sky.shown].sort((a, b) => b.w.bytes - a.w.bytes).map(b => b.el));
  if (focus instanceof HTMLElement && focus.isConnected && focus !== document.activeElement) focus.focus({ preventScroll: true });

  sky.ghosts = [];
  if (!animated() || how.k === 'none') return;
  const leave = (b: Body, g: Body['gh']) => { b.gh = g; b.fly = null; sky.ghosts.push(b); }, newcomers = next.filter(b => !seen.has(b) && !b.fall && !b.fly);
  switch (how.k) {
    case 'in': {
      const p = how.b, pos: V3 = p.pos ? [...p.pos] : seat(p);
      for (const b of left) leave(b, b === p ? { m: 'open', t: 0, d: .84 } : { m: 'fade', t: 0, d: .30 });
      live.dive = { t: 0, d: .60, pos, z: 6.4 };
      live.bursts.push({ t: -.46, pos, col: faceOf(p).col, r0: 1 });
      newcomers.forEach((b, i) => b.fly = { t: -(.53 + i * .035), d: 1.35, from: pos, turn: 1.1, grow: true, hot: false });
      break;
    }
    case 'out': {
      const p = how.b && next.includes(how.b) ? how.b : undefined, to = p ? seat(p) : at(10, 0);
      left.forEach((b, i) => leave(b, p ? { m: 'gather', t: -i * .025, d: .60, to, from: [...b.pos!] } : { m: 'fade', t: 0, d: .3 }));
      for (const b of newcomers) b.wait = b === p ? .42 : .50 + .05 * b.ring;
      if (p) p.pop = -.42;
      live.dive = null;
      break;
    }
    case 'drive':
      for (const b of left) leave(b, { m: 'away', t: 0, d: .75, from: [...b.pos!], dir: how.dir });
      cam.v.az = (cam.v.az || 0) + how.dir * 3.4;
      arrive(newcomers, .10, how.dir);
      break;
    case 'galaxy':
      for (const b of left) leave(b, { m: 'fade', t: 0, d: .3 });
      newcomers.forEach((b, i) => b.fly = { t: -(.10 + i * .03), d: 1.3, from: how.pos, turn: .7, grow: true, hot: false });
      break;
    case 'live':
      for (const b of left) leave(b, { m: 'fade', t: 0, d: .5 });
      arrive(newcomers, 0);
      break;
    default:
      for (const b of left) leave(b, { m: 'fade', t: 0, d: .28 });
      newcomers.forEach((b, i) => b.wait = .08 + i * .012);
  }
}

/** Planets drift in from the dark, the outer orbits first. */
export function arrive(list: Body[], wait: number, dir = 1) {
  list.forEach((b, i) => {
    const s = seat(b), a = Math.atan2(s[2], s[0]);
    b.op = 0;
    b.fly = { t: -(wait + (3 - b.ring) * .11 + i % 5 * .05), d: 1.6, from: at(27 + i % 4 * 2, a + 1.25 * dir), turn: -1.25 * dir, grow: false, hot: false };
  });
}

/** One more planet, for something that was searched for and is too small to be there by itself. */
export function addGuest(w: World): Body {
  const b = bodyOf(w);
  if (sky.shown.includes(b)) return b;
  const top = Math.max(1, ...sky.shown.filter(o => o.st === 'ok' && !o.w.group).map(o => o.w.bytes));
  b.st = 'ok'; b.fall = null; b.gh = null;
  setRing(b, Math.max(0, ringOf(w.days)));
  b.dia = b.diaTo = Math.max(38, 26 + 54 * Math.sqrt(Math.min(1, w.bytes / top)));
  b.r = RINGS[b.ring].r; b.op = 0; b.k = 0; b.lp = b.want = null; b.ember = 0; b.big = false;
  findSeats([b], [...sky.shown, b]);
  faceOf(b, sky.shown);
  sky.shown = [...sky.shown, b];
  label(b, w.name);
  $('#bodies').append(b.el);
  if (animated()) arrive([b], .1);
  return b;
}
export function dropGuest(b: Body) {
  if (!sky.shown.includes(b)) return;
  sky.shown = sky.shown.filter(o => o !== b);
  b.el.remove();
  if (animated() && b.op > .03) { b.gh = { m: 'fade', t: 0, d: .35 }; sky.ghosts.push(b); }
}

/** Can the person pick it up and drop it in the hole? */
export const locked = (b: Body) => S.sec === 'time' || !!b.w.lock || b.w.group || b.w.key.startsWith('~');
export const folderOf = (b: Body) => b.w.in || parent(b.w.key);
export const onScreen = (b: Body) => project(seat(b));
