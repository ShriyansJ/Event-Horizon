import { TAU, at, clamp, dot, mix, norm, step } from '@app/math';
import { RINGS } from '@app/model';
import { faceOf } from '@app/space/faces';
import { TONES } from '@app/space/tone';
import { makeGpu } from './gpu.js';
import { makePlain } from './plain.js';
import { coarse, fineness, keepUp } from './pace.js';
import { DISC_X, DISC_Y, LENS, V, aim, cam, drawGalaxies, drawHole, drawLines, drawPlanets, drawShade, drawStreams, glare, hole, project, redraw, setTone, useGpu } from './stage.js';
import { backup, dateAt, drive, galaxies, named, safe, sizeAt, usedAt } from './data.js';
import { amount, forget, icon, make, names, place, taken, write } from './labels.js';
import { startPlay } from './play.js';
import { startMore } from './more.js';
import { startGet } from './get.js';
import { startNav } from './nav.js';

/* The film. Every picture follows from how far the page has been scrolled and from nothing else, so it runs backwards as well as forwards.
   Only the drifting of the gas and of the planets goes on by itself. */

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const site = $('#site'), scroller = $('#scroll'), still = $('#still'), header = $('#site header'), ov = $('#ov'), ink = ov.getContext('2d'), reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
let G = makeGpu($('#gl'));
const pictures = makePlain(still, $('#win'));
useGpu(G);
// if the script took so long that the picture of the hole is there already, it stays until the film is ready
if (+getComputedStyle(still).opacity > .1) site.classList.add('wait');
site.classList.remove('nojs');
site.classList.toggle('plain', !G);
/** Pictures of the film take over. A card that comes back gets a new start: the pictures stay until it is ready. */
function giveUp() { G = null; useGpu(null); site.classList.remove('wait'); site.classList.add('plain'); wake(); }
$('#gl').addEventListener('webglcontextlost', e => { e.preventDefault(); giveUp(); });
$('#gl').addEventListener('webglcontextrestored', () => { for (const g of galaxies) g.shapes = null; G = makeGpu($('#gl')); useGpu(G); V.dpr = 0; measure(); wake(); });

const all = [...drive, ...safe, backup], laptop = named('Old laptop.zip'), home = $('#bodies');
all.forEach((b, i) => { faceOf(b, all); make(b, home); b.i = i; });

/* ---------- the chapters: where each begins and how long it stays ---------- */

const order = $$('#scroll .ch').map(e => ({ id: e.id, e, top: 0, n: 1 })), ch = Object.fromEntries(order.map(c => [c.id, c]));
const texts = $$('[data-on]').map(e => ({ e, c: ch[e.closest('.ch').id], on: e.dataset.on, o: -1 }));
let y = 0, tall = false, few = false;
/** c: how many screens past the start of a chapter. a: how far it has come in. t: how far through it. l: how far it has gone out. */
const go = id => { const q = ch[id], c = (y - q.top) / V.H, hold = Math.max(.001, q.n - 1); return { c, a: clamp(1 + c, 0, 1), t: clamp(c / hold, 0, 1), l: clamp(c - hold, 0, 1) }; };

/* ---------- the camera: a smooth line through these places ----------
   R: how much of space fits between the hole and the edge of its part of the screen. x, y: where the hole is on the screen.
   The second set is for the narrow layout, with the picture above the words. low: how much lower on a phone. mid: what is different where there is room for every planet. */

const FACE_ON = [2.53, 1.2177];
const KEYS = [
  ['hero', 0, { az: -.44, el: .055, R: 6.4, x: .69, y: .43 }, { R: 7.6, y: .33 }],
  ['hero', 1, { az: -.32, el: .085, R: 6.0, x: .69, y: .43 }, { R: 7.2, y: .33 }],
  ['size', 0, { az: .02, el: .36, R: 15.0, x: .655, y: .475 }, { el: .40, R: 15.4, y: .355, low: .05, mid: { el: .37, R: 17, y: .345 } }],
  ['size', 1, { az: .15, el: .40, R: 14.9, x: .655, y: .475 }, { el: .43, R: 15.0, y: .355, low: .05, mid: { el: .39, R: 16.8, y: .345 } }],
  ['age', 0, { az: .30, el: .60, R: 15.2, x: .655, y: .47 }, { el: .50, R: 15.6, y: .345, low: .05, mid: { el: .44, R: 17, y: .32 } }],
  ['age', 1, { az: .46, el: .54, R: 11.4, x: .655, y: .47 }, { el: .48, R: 10.4, y: .335, low: .05, mid: { el: .46, R: 11.6, y: .32 } }],
  ['drag', 0, { az: .34, el: .33, R: 9.6, x: .65, y: .45 }, { R: 8.2, y: .31, low: .06 }],
  ['drag', 1, { az: .42, el: .30, R: 9.0, x: .65, y: .45 }, { R: 7.8, y: .31, low: .03 }],
  ['play', 0, { az: .36, el: .40, R: 14.9, x: .655, y: .475 }, { el: .43, R: 15.0, y: .355, low: .03, mid: { el: .39, R: 16.8, y: .345 } }],
  ['play', 1, { az: .28, el: .42, R: 14.7, x: .655, y: .475 }, { el: .44, R: 15.0, y: .355, low: .03, mid: { el: .40, R: 16.8, y: .345 } }],
  ['free', 0, { az: .22, el: .42, R: 14.8, x: .345, y: .47 }, { el: .36, R: 15.4, y: .28, mid: { el: .34, R: 17, y: .275 } }],
  ['free', 1, { az: .34, el: .37, R: 13.6, x: .345, y: .47 }, { el: .34, R: 14.6, y: .28, mid: { el: .32, R: 16.6, y: .275 } }],
  ['time', 0, { az: .12, el: .41, R: 17, x: .665, y: .335 }, { el: .34, R: 17, y: .255, low: .02, mid: { el: .32, R: 18.6, y: .245 } }],
  ['time', 1, { az: .30, el: .41, R: 17, x: .665, y: .335 }, { el: .34, R: 17, y: .255, low: .02, mid: { el: .32, R: 18.6, y: .245 } }],
];
const lens = (k, small) => {
  const p = tall && small ? { ...k, x: .5, ...small, ...(few ? { y: small.y + (small.low ?? 0) } : small.mid) } : k, half = tall ? V.W / V.H : Math.min(V.W / V.H * .62, 1.06);
  // a squarer window has the words beside the orbits as well, so the orbits get a little smaller there
  const room = tall || k.R < 8 ? 1 : mix(1.16, 1, step(1.28, 1.6, V.W / V.H));
  return { az: p.az, el: p.el, ld: Math.log(LENS * p.R * room / half), lf: Math.log(LENS), sx: (2 * p.x - 1) * V.W / V.H, sy: 1 - 2 * p.y };
};

/* the app's own window: 1440 by 880, with the picture right of a sidebar of 232 */
const win = { e: $('#win'), k: 1, x: 0, y: 0, q: 0 };
function frameWindow(q, gone) {
  const { W, H } = V, k0 = Math.max(W / 1208, H / 880) * 1.012, k1 = tall ? Math.min((W - 32) / 1440, H * .60 / 880) : Math.min(W * .84 / 1440, H * .665 / 880);
  const e = q * q * (3 - 2 * q), k = Math.exp(mix(Math.log(k0), Math.log(k1), e)), cx = mix(W / 2, (W - 1440 * k1) / 2 + 836 * k1, e), cy = mix(H / 2, H * (few ? .24 : tall ? .10 : .225) + 440 * k1, e) - gone * H;
  Object.assign(win, { k, q, x: cx - 836 * k, y: cy - 440 * k, cx, cy });
}
const inWindow = (az, el, d, up) => { const { H, W } = V, z = 880 * win.k / H; return { az, el, ld: Math.log(d), lf: Math.log(LENS * z), sx: (2 * win.cx - W) / H, sy: 1 - 2 * win.cy / H + up * z }; };

/** A curve through the keys that never overshoots. */
function curve(xs, ys, x) {
  const n = xs.length;
  if (x <= xs[0]) return ys[0]; if (x >= xs[n - 1]) return ys[n - 1];
  let i = 0; while (x > xs[i + 1]) i++;
  const slope = j => (ys[j + 1] - ys[j]) / (xs[j + 1] - xs[j] || 1), tan = j => { if (j <= 0 || j >= n - 1) return 0; const a = slope(j - 1), b = slope(j); return a * b <= 0 ? 0 : 2 * a * b / (a + b); };
  const h = xs[i + 1] - xs[i] || 1, t = (x - xs[i]) / h, a = tan(i) * h, b = tan(i + 1) * h, t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * a + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * b;
}
const NAMES = ['az', 'el', 'ld', 'lf', 'sx', 'sy'];
let path = null;
function plan() {
  const spot = (id, end) => ch[id].top + end * (ch[id].n - 1) * V.H;
  const keys = KEYS.filter(([id]) => !ch[id].off).map(([id, end, k, small]) => [spot(id, end), lens(k, small)]);
  path = { xs: keys.map(k => k[0]), ys: Object.fromEntries(NAMES.map(n => [n, keys.map(k => k[1][n])])) };
}
const onPath = () => Object.fromEntries(NAMES.map(n => [n, curve(path.xs, path.ys[n], y)]));
/** What names keep out of once the window stands round the picture. */
function frameOf() {
  if (win.q < .3 || go('more').a >= 1) return [];
  const at = (x, y) => [win.x + x * win.k, win.y + y * win.k], [l, t] = at(232, 48), [r, b] = at(1440, 880), [a, c] = at(610, 706), far = 1e5;
  return [[-far, -far, l, far], [r, -far, far, far], [-far, -far, far, t], [-far, b, far, far], [l, c, a, b]];
}
const blend = (a, b, k) => Object.fromEntries(NAMES.map(n => [n, mix(a[n], b[n], k)]));

/* ---------- falling in ---------- */

const pathIn = (q, s) => { const u = clamp(1 - s, 0, 1); return at(1.05 + (q.r0 - 1.05) * Math.pow(u, .6), q.a0 - q.K * (Math.pow(u + .02, -.55) - .98917), q.y * u); };
/** Wound so that the last stretch crosses in front of the shadow, where it can be seen. */
const wind = (a0, az) => { const near = 1.5708 - az + .55, turn = ((a0 - near) % TAU + TAU) % TAU; return clamp((turn < .9 ? turn + TAU : turn) / (Math.pow(.13, -.55) - .98917), .42, 2.6); };
const flare = { s: 0 };
function fall(b, q, s) {
  if (s <= 0) return false;
  b.fall = { ...q, s: Math.min(s, 1.3) };
  b.pos = pathIn(q, Math.min(.999, s));
  b.size = mix(1, .62, step(0, .6, s)); b.heat = mix(q.h0 || 0, 1.03, step(.12, .60, s));
  b.op = s < .62 ? 1 : 0; b.shown = 0; b.quiet = true;
  const n = project(pathIn(q, Math.min(.999, s + .012))), m = project(pathIn(q, Math.min(.998, s))), amt = Math.max(step(.02, .55, s) * 2.1, (q.p0 || 0) * Math.pow(clamp(1 - s * 6, 0, 1), 2));
  if (n && m) { const l = Math.hypot(n.x - m.x, n.y - m.y) || 1; b.pull = [(n.x - m.x) / l, -(n.y - m.y) / l, amt]; }
  // the disc flares where it crosses the horizon
  const since = s - .93, calm = 1 - step(.20, .62, since);
  if (since > 0 && calm > 0) {
    const p = norm(pathIn(q, .93)), z = step(0, .05, since) * Math.min(2.3, 1.15 + b.gb / 22) * Math.exp(-since * 1.5) * calm;
    if (z > flare.z) Object.assign(flare, { z, a: Math.atan2(dot(p, DISC_Y), dot(p, DISC_X)) + .25 + 1.1 * since, r: 3, w: .75 + since * .8 });
    flare.ring = Math.max(flare.ring, step(0, .05, since) * 2.1 * Math.exp(-since * 4) * calm); flare.boost = Math.max(flare.boost, 1 + .16 * step(0, .05, since) * Math.exp(-since * 3) * calm);
  }
  return true;
}

const play = startPlay({ site, scroller, reduced, few: () => few, fall, wind, flare });

/* ---------- one picture ---------- */

const pic = { front: 99, glow: 1, boost: 1, hot: [0, 2.9, 0, .9], ring: 0, dim: 1, sky: 1, orbits: 0, galaxy: 0, zoom: 1, drawn: [1, 1, 1, 1], lit: [0, 0, 0, 0] };
const look = { x: 0, y: 0, tx: 0, ty: 0 }, seen = {};
let opened = -1, chosen = null;
const TOP = 61.4, fit = (gb, top = TOP) => 26 + 54 * Math.sqrt(clamp(gb / top, 0, 1));
const set = (n, v, f) => { if (seen[n] !== v) { seen[n] = v; f(v); } };

function compose(dt) {
  const size = go('size'), age = go('age'), drag = go('drag'), turn = go('play'), free = go('free'), time = go('time'), type = go('type'), app = go('app'), more = go('more'), end = go('end'), base = clamp(Math.min(V.H / 880, tall ? V.W / 620 : V.W / 1180), .58, 1.7);

  /* the camera */
  const q = app.a, shown = type.a > 0 && more.a < 1;
  frameWindow(step(.12, 1, q), more.a);
  const inOrbit = step(.10, .42, app.t), wide = blend(inWindow(.18 + .10 * (1 - type.t) - .05 * app.t, .50, 64, .175), inWindow(.18 + .12 * app.t, .375, 28.85, .10), inOrbit);
  let c;
  if (end.a > 0) {
    // from high above, straight down at the hole
    const e = end.t, reach = tall ? Math.min(.80, V.W / V.H * 1.22) : .80, far = mix(Math.log(74), Math.log(46), end.a), d1 = Math.log(LENS * 2.62 / reach);
    c = { az: FACE_ON[0] - 1.5 * Math.pow(1 - e, 1.4) - .5 * (1 - end.a), el: mix(.98, FACE_ON[1], step(0, .8, e)), ld: mix(far, d1, step(0, 1, e)), lf: Math.log(LENS), sx: 0, sy: 0 };
  } else if (type.a > 0) {
    const seen = lens({ az: .24, el: .55, R: 37, x: .665, y: .45 }, { R: 36, y: .34, low: .06, mid: { R: 40 } }), from = onPath(), there = blend(seen, wide, step(.05, 1, q));
    c = blend(from, there, step(0, 1, type.a));
  } else c = onPath();
  Object.assign(cam, { az: c.az + look.x * .05, el: c.el + look.y * .03, d: Math.exp(c.ld), F: Math.exp(c.lf), sx: c.sx, sy: c.sy });
  aim();
  const near = shown ? step(.05, 1, q) : 0;
  pic.zoom = mix(base, win.k, near); pic.words = mix(Math.max(base, .92), win.k, near);

  /* what there is to see */
  const planets = step(.15, .95, size.a) * (1 - step(.10, .60, type.a)), again = step(.10, .40, app.t) * (1 - step(.5, 1, more.a)), rings = Math.max(planets, again);
  pic.orbits = rings; pic.galaxy = step(.30, 1, type.a) * (1 - inOrbit);
  pic.dim = more.a > 0 ? Math.max(1 - step(.55, 1, more.a), step(.25, .95, end.a)) : 1;
  RINGS.forEach((_, i) => { pic.drawn[i] = again > 0 ? 1 : step(.10 + i * .16, .55 + i * .15, size.a); });
  const turnOf = i => step(.02 + (3 - i) * .22, .12 + (3 - i) * .22, age.t) * (1 - (i ? step(.24 + (3 - i) * .22, .32 + (3 - i) * .22, age.t) : 0)), inAge = step(.6, 1, age.a) * (1 - step(0, .4, age.l));
  pic.lit = RINGS.map((_, i) => turnOf(i) * inAge);

  flare.z = flare.ring = 0; flare.boost = 1;
  const travel = .55 * (size.a + size.t * .6 + age.a + age.t * .4), sway = i => reduced ? 0 : .10 * Math.sin(V.time * .085 + i * 1.7), when = time.a > 0 && type.a < 1 ? 1 - step(.04, .52, time.t) + step(.66, .98, time.t) : 1;
  // how far the chapter where you may touch things is on screen, and the planets that a phone has room for only there
  const here = step(.5, .95, turn.a) * (1 - step(.05, .5, turn.l)), guests = step(.3, .8, turn.a) * (1 - step(.1, .5, turn.l));
  const free_ = step(.35, 1, free.a) * (1 - step(.15, .75, time.a));

  for (const b of all) {
    b.pull = null; b.heat = 0; b.size = 1; b.ember = 0; b.fall = null; b.mark = ''; b.quiet = false; b.front = 0; b.hot = 0;
    const own = safe.includes(b), a = b.a - (own ? 0 : travel * .16 * Math.pow(8.6 / b.r, 1.5)) + sway(b.i), gb = b === backup || time.a > 0 ? sizeAt(b, own ? 1 : when) : b.gb;
    b.now = own ? b.gb : gb;
    b.dia = own ? fit(b.gb, 14) * .92 : fit(gb); b.big = b.now >= TOP * .34 || b.w.group;
    b.pos = at(b.r, a);
    let o = rings;
    if (own) o = free_ * step(0, .5, free.a);
    else if (b === backup) o = planets * step(.0, .02, 1 - when) * step(.3, .9, time.a);
    // they drift in from the dark, the outer orbits first
    if (!own && b !== backup && again <= 0) {
      const e = step(.12 + (3 - b.ring) * .09 + b.i % 5 * .03, .62 + (3 - b.ring) * .08 + b.i % 5 * .03, size.a), x = 1 - Math.pow(1 - e, 2.4);
      if (e < 1) { const far = 27 + b.i % 4 * 2; b.pos = at(mix(far, b.r, x), a + 1.25 * (1 - x)); }
      o = step(.02, .35, e) * (1 - step(.10, .60, type.a));
    }
    if (own) { const e = step(.30 + b.i % 6 * .05, .85 + b.i % 6 * .03, free.a), x = 1 - Math.pow(1 - e, 2.4); if (e < 1) b.pos = at(mix(24, b.r, x), a + .9 * (1 - x)); }
    else if (time.a > 0 && gb < .02) o = 0;
    else if (time.a > 0) o *= b === backup ? 1 : step(0, .12, gb / b.gb);
    if (few && !own) { if (!b.few) o *= b.turn ? guests : 0; else if (b.turn === false) o *= 1 - guests; }
    // one orbit at a time
    if (inAge > 0 && age.t > .01) o *= mix(1, .28 + .72 * Math.max(...pic.lit.map((l, i) => i === b.ring ? l : 0)), inAge * step(0, .06, age.t));
    // the rest steps back
    const back = Math.max(step(.35, 1, drag.a) * (1 - step(.1, .7, turn.a)) * (b === laptop ? 0 : 1), 0);
    if (!own) { o *= 1 - .72 * back - (free_ > 0 ? .86 * free_ * (1 - back) : 0); if (back > .4 || free_ > .3) b.quiet = b !== laptop || free_ > .3; }
    b.o = o; b.op = o; b.shown = o; b.size = 1;
  }

  /* one planet is dragged in */
  let cue = null;
  const over = drag.a > 0 && time.a < .9;
  let hand = null;
  if (over) {
    const t = drag.t, az = .38, front = 1.5708 - az, a0 = laptop.a - travel * .16 + sway(laptop.i), drop = { r0: 5.1, a0: front + .42, K: 1.02, y: .25, h0: .34, p0: .85 }, s = (t - .44) / .34;
    const u = step(.17, .40, t), carried = [mix(laptop.r, drop.r0, u), mix(a0, drop.a0, u), drop.y * u + .9 * Math.sin(Math.PI * u) * .6];
    if (t > .13 && s <= 0) { laptop.pos = at(...carried); laptop.mark = 'hot'; laptop.hot = 1; laptop.front = u > .02 ? 1 : 0; }
    if (u > .02 && s <= 0) {
      const p = project(laptop.pos), [hx, hy, hs] = hole(), dx = hx - p.x, dy = hy - p.y, l = Math.hypot(dx, dy) || 1, n = step(hs * 3, hs * .75, l);
      laptop.size = mix(1, .74, n); laptop.pull = [dx / l, -dy / l, n * .85]; laptop.heat = n * .34; laptop.quiet = n > .35;
      flare.ring = Math.max(flare.ring, mix(.45, 1.5, step(.75, .95, u)) * step(.02, .15, u));
      if (u > .5) cue = [step(.55, .8, u), u > .9];
    }
    if (s > 0) {
      fall(laptop, drop, s);
      // it waits as an ember in the closest orbit. On the way to the next chapter it goes back to its own, so that you can throw it in yourself
      const e = step(1.25, 1.6, s);
      if (s > 1.2) {
        const h = step(.05, .5, turn.a), o = laptop.o * (1 - step(.3, .8, free.a) * (1 - step(.4, .85, time.a)));
        laptop.fall = null; laptop.pos = at(mix(7.6, laptop.r, h), mix(front - .52 - .25 * drag.l + sway(3), a0, h)); laptop.pull = null; laptop.heat = 0; laptop.ember = 1 - h; laptop.size = mix(.72, 1, h);
        laptop.op = mix(.8 * e, 1, h) * o; laptop.shown = o * step(.6, 1, h); laptop.quiet = h < .6 || free_ > .3;
      }
    }
    hand = { t, u, s, seat: at(laptop.r, a0) };
  }
  pointer(hand);

  /* and in "Your turn" any of them, by the visitor's own hand */
  cue = play.step(dt, here) ?? cue;
  hint(...(cue ?? []));

  /* six more, one after the other */
  const ticked = safe.filter((_, i) => free.t > .05 + i * .062).length;
  safe.forEach((b, i) => {
    const s = (free.t - .46 - i * .045) / .19;
    if (i < ticked && free_ > .5) { b.mark = 'pick'; b.hot = .6; }
    if (free.a > .5 && s > 0) { const a0 = b.a + sway(b.i); fall(b, { r0: b.r, a0, K: wind(a0, .3), y: 0 }, s); if (s > 1.3) b.fall = null; }
  });
  const inBin = safe.filter((_, i) => free.t > .46 + i * .045 + .177).length;
  panel(ticked, inBin);
  past(time, when);
  desk(app, inOrbit, shown);
  tones(app, more);
  binned(drag.t > .765 ? 1 : 0);

  set('cover', Math.max(step(.7, .95, more.a) * (1 - step(.2, .6, end.a)), .9 * step(.45, .8, end.t)).toFixed(2), v => header.style.setProperty('--cover', v));
  pic.hot = [flare.a || 0, flare.r || 2.9, flare.z, flare.w || .9]; pic.ring = flare.ring; pic.boost = flare.boost;

  /* the opening: the ring first, then the disc from the inside out */
  if (opened >= 0) {
    const t = opened;
    pic.sky = step(0, 1.1, t); pic.glow = step(.25, 1.1, t) * (1 + 1.5 * Math.exp(-Math.pow((t - 1.05) / .35, 2)));
    pic.front = t > 3.1 ? 99 : mix(2.3, 10, Math.pow(step(.6, 3.1, t), .85));
  }

  /* onto the screen */
  for (const b of all) {
    b.p = project(b.pos); if (b.play && b.p) play.seat(b); b.clear = 1; b.drawn = !!b.p && !b.p.hid;
    if (!b.p) { b.k = 0; continue; }
    b.k = clamp(b.p.s, .7, 1.42) * pic.zoom * b.size * (1 + .10 * b.hot);
    if (b.p.hid) { b.op = 0; b.shown = 0; }
    b.op *= pic.dim; b.shown *= pic.dim;
    // nothing stands behind the words
    if (words.length && b.shown > 0 && !b.fall && !b.front) { let k = 1; for (const w of words) k = Math.min(k, step(-6, 30, Math.hypot(Math.max(w[0] - b.p.x, b.p.x - w[2], 0), Math.max(w[1] - b.p.y, b.p.y - w[3], 0)) - b.dia * b.k * .62)); b.clear = k; b.op *= mix(.16, 1, k); b.shown *= mix(.04, 1, k); }
  }
}

/* ---------- the parts that are ordinary page ---------- */

const drop = $('#drop'), arrow = $('#pointer');
const LET_GO = drop.innerHTML;
let said = null;
function hint(k, near, text = LET_GO, low = 0) { said = null; const o = k ? k.toFixed(2) : '0'; set('hint', o, v => { drop.style.opacity = v; }); if (!k) return; set('drop', text, v => { drop.innerHTML = v; }); const [x, yy, s] = hole(), top = Math.max(low, yy + s * 1.5 + 14); drop.style.transform = `translate(${x.toFixed(1)}px,${top.toFixed(1)}px) translateX(-50%)`; set('near', !!near, v => drop.classList.toggle('near', v)); if (k > .1) said = [x - 104, top - 4, x + 104, top + 46]; }
function pointer(h) {
  const on = h && h.t > .02 && h.s < .35 ? step(.02, .06, h.t) * (1 - step(.05, .35, h.s)) : 0;
  set('hand', on.toFixed(2), v => { arrow.style.opacity = v; });
  if (!on) return;
  const seat = project(h.t > .13 ? laptop.pos : h.seat), from = [seat.x + V.H * .30, seat.y + V.H * .24], k = step(.03, .14, h.t);
  const rest = h.s > 0 ? project(at(5.1, 1.5708 - .38 + .42, .25)) : seat;
  arrow.style.transform = `translate(${mix(from[0], rest.x, k).toFixed(1)}px,${mix(from[1], rest.y, k).toFixed(1)}px)`;
}

const rows = $$('#list li'), sum = $('#sum'), about = $('#about');
function panel(n, gone) {
  set('ticked', n, () => rows.forEach((e, i) => e.classList.toggle('on', i < n)));
  set('gone', gone, () => rows.forEach((e, i) => e.classList.toggle('gone', i < gone)));
  const gb = safe.slice(0, n).reduce((s, b) => s + b.gb, 0);
  set('sum', gb.toFixed(1), v => { sum.textContent = v; });
  set('about', gone === rows.length ? 'in the Recycle Bin' : 'selected', v => { about.textContent = v; });
}
const bin = $('#binned');
function binned(k) { set('bin', k, () => { bin.textContent = k ? '11.0' : '1.3'; }); }

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }), used = $('#used'), when_ = $('#when'), mark = $('#mark');
function past(t, u) {
  if (t.a <= 0 || t.l >= 1) return;
  set('used', usedAt(u).toFixed(0), v => { used.textContent = v; });
  set('when', u > .998 ? 'Now' : day.format(dateAt(u)), v => { when_.textContent = v; });
  set('mark', u.toFixed(4), () => { mark.style.left = (u * 100).toFixed(2) + '%'; mark.style.setProperty('--y', ((1 - (usedAt(u) - 185) / 175) * 100).toFixed(2) + '%'); when_.style.transform = `translateX(${(-u * 100).toFixed(1)}%)`; });
}
{ const pts = Array.from({ length: 141 }, (_, i) => { const u = i / 140; return `${(u * 1000).toFixed(1)},${((1 - (usedAt(u) - 185) / 175) * 200).toFixed(1)}`; }); $('#line').setAttribute('points', pts.join(' ')); $('#under').setAttribute('points', `0,200 ${pts.join(' ')} 1000,200`); }

function desk(app, orbit, shown) {
  const on = shown && win.q > .001;
  set('win', on, v => { win.e.style.visibility = v ? 'visible' : 'hidden'; });
  if (!on) return;
  win.e.style.transform = `translate(${win.x.toFixed(2)}px,${win.y.toFixed(2)}px) scale(${win.k.toFixed(5)})`;
  set('view', orbit > .5, v => win.e.classList.toggle('orbit', v));
  set('read', step(.72, 1, win.q).toFixed(2), v => win.e.style.setProperty('--read', v));
}

const DISCS = ['amber', 'blue', 'white', 'red'], swatches = $$('#discs button');
function tones(app, more) {
  let a = 0, b = 0, k = 0;
  if (app.a >= 1 && more.a < 1) { const x = clamp((app.t - .46) / .50, 0, 1) * 4; a = Math.min(3, Math.floor(x)); b = Math.min(4, a + 1); k = step(.55, 1, x - a); if (b === 4) b = 0; }
  if (chosen !== null && app.a > .9 && more.a < .5) { a = b = chosen; k = 0; } else if (app.a <= .9 || more.a >= .5) chosen = null;
  setTone(DISCS[a], DISCS[b], k);
  const now = k > .5 ? b : a;
  set('disc', now, v => { site.style.setProperty('--amber', TONES[DISCS[v]].css); swatches.forEach((e, i) => e.setAttribute('aria-pressed', String(i === v))); });
}
swatches.forEach((e, i) => e.addEventListener('click', () => { chosen = i; }));

/* ---------- the names of the orbits ---------- */

/** The places a name can stand, as angles from the front of its orbit: the best ones first, then everything between. The last ones are steep, so only the orbit that is lit may use them. */
const SPOTS = [.52, .3, .76, .06, -.2, -.44, ...Array.from({ length: 30 }, (_, i) => .16 + (i % 2 ? -1 : 1) * (i + 1) * .04)], LEVEL = 22, shownAs = [0, 0, 0, 0], spot = [0, 0, 0, 0], tries = [0, 0, 0, 0], letters = {}, INK = '13px Geist, "Segoe UI", sans-serif';
const angle = (n, i) => 1.5708 - cam.az + SPOTS[n] - i * .012, letter = c => letters[c] ??= ink.measureText(c).width, long = s => letters['=' + s] ??= [...s].reduce((sum, c) => sum + letter(c) + .3, 0);
function along(r, a, s, alpha, z) {
  ink.globalAlpha = alpha;
  for (const chr of s) {
    const p = project(at(r, a)), q = project(at(r, a - .01));
    if (!p || !q) return;
    const dx = q.x - p.x, dy = q.y - p.y, run = Math.hypot(dx, dy) / .01;
    ink.save(); ink.translate(p.x, p.y); ink.rotate(Math.atan2(dy, dx)); ink.scale(z, z); ink.fillText(chr, 0, -7); ink.restore();
    a -= (letter(chr) + .3) * z / run;
  }
}
/** The boxes a name fills at one of its places, or null if something is in the way or it couldn't be read there. */
function room(i, n, others, near) {
  const { W, H } = V, z = pic.words, h = 13 * z, g = near * z, { r, name } = RINGS[i], a = angle(n, i), p = project(at(r, a)), q = project(at(r, a - .02)), list = [];
  if (!p || !q) return null;
  const turn = long(name) * z * .02 / Math.hypot(q.x - p.x, q.y - p.y);
  for (let k = 0; k < 5; k++) {
    const m = project(at(r, a - k / 4 * turn));
    if (!m || m.x < 16 || m.x > W - 28 || m.y > H - 14 || glare(m.x - h, m.y - 24 * z, m.x + h, m.y)) return null;
    const y0 = m.y - 23 * z, y1 = m.y + 3 * z;
    for (const o of others) if (o[0] < m.x + g && o[2] > m.x - g && o[1] < y1 && o[3] > y0) return null;
    list.push([m.x - h, y0, m.x + h, y1]);
  }
  return list;
}
/** Finds a place for each name. The orbit that is lit goes first: the names of the planets make way for it, so its boxes are handed back. */
function settle(dt) {
  const kept = [], solid = taken.slice(0, taken.solid);
  if (pic.orbits < .02) return kept;
  ink.font = INK;
  RINGS.forEach((_, i) => {
    const lit = pic.lit[i] > .02, others = lit ? solid : taken, near = lit ? 2 : 13;
    let here = lit || spot[i] < LEVEL ? room(i, spot[i], others, near) : null;
    // a few places at a time, so that a crowded picture never costs a frame
    if (here || shownAs[i] >= .04) tries[i] = 0;
    else for (let k = 0; k < 4 && !here; k++) { const n = tries[i]; tries[i] = (n + 1) % (lit ? SPOTS.length : LEVEL); here = room(i, n, others, near); if (here) spot[i] = n; }
    const t = here ? 1 : 0;
    shownAs[i] = Math.abs(t - shownAs[i]) < .01 ? t : shownAs[i] + (t - shownAs[i]) * Math.min(1, dt * (here ? 5 : 9));
    if (lit && here) kept.push(...here);
  });
  return kept;
}
function overlay() {
  const { W, H } = V, dpr = ov.width / W, z = pic.words;
  ink.setTransform(dpr, 0, 0, dpr, 0, 0); ink.clearRect(0, 0, W, H);
  if (pic.orbits < .02) return;
  ink.font = INK; ink.textAlign = 'left';
  RINGS.forEach(({ r, name }, i) => {
    const k = pic.orbits * pic.orbits * pic.dim * shownAs[i] * mix(.78, 1, pic.lit[i]);
    if (k > .02) { ink.fillStyle = pic.lit[i] > .4 ? '#f4f1ec' : '#a3a3a8'; along(r, angle(spot[i], i), name, k, z); }
  });
}

/* ---------- galaxies have names too ---------- */

const systems = $('#systems');
galaxies.forEach(g => { const e = g.el = document.createElement('div'), [n, u] = amount(g.gb); e.className = 'sys'; e.innerHTML = `<b>${n}<i>${u}</i></b>${g.name}`; systems.append(e); });
function nameGalaxies() {
  const on = pic.galaxy > .3, z = pic.words;
  set('sys', on, v => { systems.style.visibility = v ? 'visible' : 'hidden'; });
  if (!on) return;
  systems.style.opacity = step(.84, .99, pic.galaxy).toFixed(2);
  for (const s of galaxies) {
    if (!s.p) continue;
    let low = s.p.y + 18 * z;
    for (let i = 0; i < 8; i++) { const a = i * .7854, e = project(s.pos.map((x, j) => x + s.R * .94 * (s.U[j] * Math.cos(a) + s.W[j] * Math.sin(a)))); if (e) low = Math.max(low, e.y); }
    s.el.style.transform = `translate(${(s.p.x / z).toFixed(1)}px,${((low + 2) / z).toFixed(1)}px)`;
  }
}

/* ---------- the words ---------- */

let words = [];
function say() {
  words = [];
  for (const q of texts) {
    const c = (y - q.c.top) / V.H, hold = q.c.n - 1, [a, b, d, e] = q.on ? q.on.split(' ').map(v => v.endsWith('e') ? hold + +v.slice(0, -1) : +v) : [-.40, -.06, hold + .03, hold + .33];
    const o = Math.round((q.e.dataset.on === '' && !q.c.i ? 1 : step(a, b, c)) * (1 - step(d, e, c)) * 100) / 100;
    if (o !== q.o) { q.o = o; q.e.style.opacity = o; q.e.style.pointerEvents = o < .02 ? 'none' : ''; }
    if (o > .1 && q.box) { const r = q.e.getBoundingClientRect(), s = site.getBoundingClientRect(), x = r.left - s.left, z = r.top - s.top; for (const b of q.box) words.push([x + b[0] - 12, z + b[1] - 8, x + b[2] + 12, z + b[3] + 8]); }
  }
  // lines that light up as they pass the middle of the screen
  for (const e of glows) { const one = e.dataset.glow === 'one', r = (one ? e.firstElementChild : e).getBoundingClientRect(), s = site.getBoundingClientRect(), m = ((one ? r.top + 30 : (r.top + r.bottom) / 2) - s.top) / V.H; const k = one ? step(.24, .10, Math.abs(m - (tall ? .34 : .415))) : step(.98, .70, m) * (1 - .8 * step(.30, .06, m)); const v = k.toFixed(2); if (e.k !== v) { e.k = v; e.style.setProperty('--k', v); } }
}
const glows = $$('[data-glow]');

/* ---------- the heartbeat ---------- */

/** The smallest box round the letters of each block of words, seen from the corner of the element they are in. */
const hugs = e => [...e.children].filter(b => b.offsetWidth).map(b => hug(b, e.getBoundingClientRect())).filter(Boolean);
function hug(e, from) {
  const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), range = document.createRange(), box = [1e4, 1e4, -1e4, -1e4];
  const add = r => { if (!r.width) return; box[0] = Math.min(box[0], r.left - from.left); box[1] = Math.min(box[1], r.top - from.top); box[2] = Math.max(box[2], r.right - from.left); box[3] = Math.max(box[3], r.bottom - from.top); };
  while (walk.nextNode()) if (walk.currentNode.data.trim() && !walk.currentNode.parentElement.closest('#mark')) { range.selectNodeContents(walk.currentNode); for (const r of range.getClientRects()) add(r); }
  if (e.matches('.go, .plot, #list, .total')) add(e.getBoundingClientRect());
  return box[2] > 0 ? box : null;
}
function measure() {
  const W = site.clientWidth, H = site.clientHeight;
  if (!W || !H) return;
  const sharp = Math.min(devicePixelRatio || 1, 2), dpr = fineness(W, H, sharp);
  tall = W / H < 1.22; few = W < 620;
  site.classList.toggle('tall', tall);
  if (V.W !== W || V.H !== H || V.dpr !== dpr) {
    Object.assign(V, { W, H, dpr });
    // the names of the orbits stay sharp, however finely the rest is drawn
    G?.size(Math.round(W * dpr), Math.round(H * dpr)); ov.width = Math.round(W * sharp); ov.height = Math.round(H * sharp); redraw();
  }
  tops();
  for (const q of texts) if (q.e.hasAttribute('data-keep')) { q.box = hugs(q.e); q.e.style.setProperty('--right', Math.max(0, ...q.box.map(b => b[2])).toFixed(0) + 'px'); }
  play.resize();
}
/** Where the chapters begin. */
function tops() {
  const { H } = V;
  // a chapter that is hidden takes no room, right after the one before it
  order.forEach((c, i) => { const h = c.e.offsetHeight, q = order[i - 1]; c.i = i; c.off = !h; c.top = h || !q ? c.e.offsetTop : q.top + q.n * H; c.n = h ? h / H : 1; if (!h && q && q.off) c.top = q.top; });
  plan();
}
let last = 0, begun = 0, awake = true, instant = 3, next = 0, beat = 0, busy = 0, blank = false, asleep = false, seenAt = -1;
/** Something happened, so the film goes on. */
function wake() { busy = performance.now(); if (!asleep) return; asleep = false; next = requestAnimationFrame(t => { last = beat = t - 16; frame(t); }); }
function sleep() { cancelAnimationFrame(next); asleep = true; }
function frame(now) {
  next = requestAnimationFrame(frame);
  if (document.hidden || !awake) { last = beat = now; if (!awake) sleep(); return; }
  const tick = now - beat, to = scroller.scrollTop; beat = now;
  // while only the gas drifts, a very fast screen doesn't need every picture
  if (y === to && opened > 4 && now - busy > 600 && now - last < 11) return;
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  y = reduced || Math.abs(to - y) < .4 ? to : y + (to - y) * (1 - Math.exp(-dt * 9));
  // between the film and its end the page is plain black: there is nothing to draw, and when nobody scrolls there is nothing to do at all
  const plain = site.classList.contains('plain'), dark = go('more').a >= 1 && go('end').a <= .25;
  if (y === seenAt && instant <= 0 && seen.ready && now - busy > 700 && (plain && !G || dark && blank)) return sleep();
  seenAt = y;
  if (tick > 0 && seen.ready && !dark && G && opened > 2 && keepUp(tick)) { V.slow = coarse(); measure(); }
  say();
  set('still', (1 - step(.10, .85, go('size').a)).toFixed(2), v => still.style.setProperty('--still', v));
  if (G && !G.gas) {
    // the first time, a graphics card may need a few seconds to get ready. A picture of the hole keeps its place until then
    if (G.holeReady()) { if (G.broken()) giveUp(); else G.bake(); if (site.classList.contains('wait') || !G) opened = 9; }
    else if (!plain) { site.classList.toggle('soon', now - begun > 300); if (now - begun > 700) site.classList.add('wait'); return; }
  }
  if (opened < 0) opened = 0; else opened += dt;
  V.frame++;
  if (!reduced) V.time += dt * .9;
  look.x += (look.tx - look.x) * Math.min(1, dt * 3); look.y += (look.ty - look.y) * Math.min(1, dt * 3);
  compose(dt);
  const ready = !G || G.allReady();
  if (G?.gas && ready && (plain || !seen.ready) && G.broken(true)) giveUp();
  if (!G || plain && !(G.gas && ready)) { pictures(go, V, tall, seen.disc); if (instant > 0) instant--; if (!G) set('ready', true, () => site.classList.add('ready')); return; }
  if (plain) { site.classList.remove('plain'); instant = 3; }
  if (dark && blank && ready) { if (instant > 0) instant--; return; }
  const visible = all.filter(b => b.shown > .01 || b.op > .01), z = pic.words;
  set('zoom', z.toFixed(4), v => { home.style.transform = systems.style.transform = `scale(${v})`; });
  for (const b of visible) write(b, b.now);
  const wide = tall ? 26 : 64, embers = all.filter(b => b.ember > .5 && b.p && b.op > .05).map(({ p }) => [p.x - 34, p.y - 34, p.x + 34, p.y + 34]);
  names(all, dt, z, [...words.map(w => [w[0] - wide, w[1] - wide * .5, w[2] + wide, w[3] + wide * .5]), ...embers, ...(said ? [said] : []), [0, 0, V.W, tall ? 56 : 64], ...page.keep(), ...frameOf()], instant > 0, settle(dt));
  for (const b of all) place(b, z);
  if (instant > 0) instant--;
  if (ready) set('ready', true, () => site.classList.add('ready'));
  drawHole(pic);
  if (ready) { drawShade(visible, z); drawLines(pic); drawGalaxies(galaxies, pic); drawStreams(all); drawPlanets(all, 1); }
  blank = dark;
  site.classList.remove('wait');
  overlay(); nameGalaxies();
}

// the page itself, and the parts of it that grow when something in them is opened
const sizes = new ResizeObserver(() => { if (V.W !== site.clientWidth || V.H !== site.clientHeight) { measure(); instant = 3; } else tops(); seenAt = -1; wake(); });
for (const e of [site, ...order.map(c => c.e)]) sizes.observe(e);
new IntersectionObserver(l => { awake = l[0].isIntersecting; wake(); }).observe(site);
for (const [e, n] of [[scroller, 'scroll'], ...['pointermove', 'pointerdown', 'click', 'keydown', 'focusin'].map(n => [site, n]), [document, 'visibilitychange']]) e.addEventListener(n, wake, { passive: true });
document.fonts.ready.then(() => { forget(); for (const b of all) { b.last.text = ''; write(b, b.now ?? b.gb); } for (const k in letters) delete letters[k]; measure(); seenAt = -1; wake(); });
if (matchMedia('(pointer: fine)').matches && !reduced) site.addEventListener('pointermove', e => { const r = site.getBoundingClientRect(); look.tx = (e.clientX - r.left) / r.width * 2 - 1; look.ty = (e.clientY - r.top) / r.height * 2 - 1; });
// needs the picture, so without a graphics card or without scripts the chapter stays hidden
if (G) $('#play').hidden = false;
measure();
requestAnimationFrame(t => { last = begun = t; frame(t); });
// what the rest of the page may know about the film
const page = { site, scroller, header, order, ch, V, go, reduced, get y() { return y; }, get tall() { return tall; }, get few() { return few; }, get plain() { return !G; },
  /** Boxes that names stay out of. */ keep: () => [[V.W - 14, 0, V.W, V.H]], /** Goes straight to where the page now is, without travelling there. */ jump() { y = scroller.scrollTop; instant = 3; wake(); }, wake };
startMore(page); startGet(page); startNav(page);
