import { at, clamp, easeOut, mix, step, turn } from '../math';
import { BIN_ORBIT, RINGS, type Body, type Place, type Projected } from '../model';
import { S, calm, reduced } from '../state';
import { $, LENS, V, eye, glare, haze, hole, live, panelWidth, project } from './stage';
import { seat, sky } from './bodies';
import { width } from './faces';
import { pathAt, swallow } from './falls';

/* One step of time for every planet: where it is, how large, how bright, and where its name fits. */

/** Things the rest of the app wants to know about. */
export const hooks = { swallowed: () => { /* replaced by the interface */ } };

/** Boxes on the screen that are taken: planets, names, the top bar, the readout. */
export let taken: Box[] = [];
type Box = [number, number, number, number, Body | 0, boolean?];

const held = () => live.drag?.b ?? null;

export function moveBodies(dt: number) {
  const leaving = live.falls.some(b => b.fall?.gone && !b.fall.hit) ? 1 : 0;
  sky.hush += (leaving - sky.hush) * Math.min(1, dt * (leaving ? 3 : 1.6));
  const k = reduced ? 1 : 1 - Math.exp(-dt * 4), [hx, hy, hs] = hole(), carried = held();
  for (const b of [...sky.ghosts, ...sky.shown]) {
    const gh = b.gh, f = b.fall;
    b.pull = null; b.heat = 0;
    // vis: how visible, when a movement decides that. lab: the same for its name
    let lab = 1, vis: number | null = null, size = 1;
    let orbit = RINGS[b.ring].r;
    if (b.st === 'bin') orbit = BIN_ORBIT; else if (S.sec === 'well' && S.pick.has(b.w.key)) orbit -= .75;
    b.r += (orbit - b.r) * (reduced ? 1 : 1 - Math.exp(-dt * 1.3));
    b.dia += (b.diaTo - b.dia) * (reduced ? 1 : 1 - Math.exp(-dt * 2.2));
    b.ember += ((b.st === 'bin' && !f ? 1 : 0) - b.ember) * (reduced ? 1 : Math.min(1, dt * 3));
    b.pos = seat(b);

    if (gh) {
      gh.t += dt;
      const e = clamp(gh.t / gh.d, 0, 1);
      lab = 0;
      if (gh.m === 'fade') vis = (gh.o ??= b.op) * (1 - e);
      else if (gh.m === 'open') {
        b.pos = live.dive ? live.dive.pos : b.pos;
        b.heat = step(.28, 1, e) * 1.02;
        size = 1 + 1.7 * e * e;
        vis = e < 1 ? 1 : 0;
        const burst = live.bursts.at(-1);
        if (b.p && burst) burst.r0 = b.dia * (b.k || 1) / 2 * b.p.z / (LENS * V.H / 2);
      } else if (gh.m === 'gather' && gh.from && gh.to) {
        const x = e * e * (3 - 2 * e), a0 = Math.atan2(gh.from[2], gh.from[0]), d = turn(a0, Math.atan2(gh.to[2], gh.to[0]));
        b.pos = at(mix(Math.hypot(gh.from[0], gh.from[2]), Math.hypot(gh.to[0], gh.to[2]), x), a0 + d * x, mix(gh.from[1], gh.to[1], x));
        size = 1 - .75 * x;
        vis = 1 - step(.75, 1, e);
      } else if (gh.m === 'away' && gh.from) {
        const x = e * e, a = -1.1 * x * (gh.dir ?? 1), c = Math.cos(a), s = Math.sin(a), m = 1 + 2.4 * x;
        b.pos = [(gh.from[0] * c - gh.from[2] * s) * m, gh.from[1], (gh.from[0] * s + gh.from[2] * c) * m];
        vis = (gh.o ??= b.op) * (1 - step(.35, 1, e));
      }
      if (e >= 1) { b.op = 0; b.gh = null; b.drawn = false; continue; }
    } else if (f) {
      f.t += dt;
      const s = f.t / f.d;
      lab = 0;
      if (s > 0) {
        b.pos = pathAt(f, Math.min(.999, s));
        size = mix(f.p0 ? .8 : 1, .62, step(0, .6, s));
        b.heat = mix(f.h0, 1.03, step(.12, .60, s));
        vis = s < .62 ? 1 : 0;
        f.amt = step(.02, .55, s) * 2.1;
      } else vis = b.op;
      if (s >= .94 && !f.hit) { f.hit = true; swallow(b); hooks.swallowed(); }
      if (s >= 1.18) {
        b.fall = null; b.op = 0; b.wait = .15;
        if (b.st === 'bin') b.r = BIN_ORBIT; else b.drawn = false;
        live.falls = live.falls.filter(o => o !== b);
        // it was only kept in the picture for its last journey
        if (!S.data?.bin.some(w => w === b.w) && !S.data?.worlds.some(w => w === b.w)) { sky.shown = sky.shown.filter(o => o !== b); b.el.remove(); continue; }
      }
    } else if (b.fly) {
      const y = b.fly;
      y.t += dt;
      const e = clamp(y.t / y.d, 0, 1);
      if (reduced || e >= 1) b.fly = null;
      else {
        const x = 1 - Math.pow(1 - e, 3.2), to = b.pos;
        // meet in angles and distances, so the way there is a curve and never cuts across the hole
        const aa = Math.atan2(y.from[2], y.from[0]), ab = Math.atan2(to[2], to[0]);
        let d = turn(aa, ab);
        if (y.hot) d = -(((aa - ab) % 6.2832 + 6.2832) % 6.2832);
        b.pos = y.grow ? [mix(y.from[0], to[0], x), mix(y.from[1], to[1], x) + Math.sin(e * 3.14) * .9 * (b.id % 3 - 1), mix(y.from[2], to[2], x)]
          : at(mix(Math.hypot(y.from[0], y.from[2]), Math.hypot(to[0], to[2]), x), aa + d * x, mix(y.from[1], to[1], x));
        size = y.grow ? mix(.22, 1, x) : 1;
        vis = y.t <= 0 ? 0 : step(0, .10, e);
        lab = step(.52, .80, e);
        if (y.hot) b.heat = .72 * (1 - step(.05, .6, e));
      }
    }
    if (b.pop !== null) { b.pop += dt; const e = clamp(b.pop / .55, 0, 1); size *= mix(.2, 1, easeOut(e)); if (e >= 1) b.pop = null; }

    const p: Projected | null = b.p = project(b.pos), lead = carried === b, mate = lead ? undefined : live.drag?.crew.get(b), mine = lead || !!mate;
    b.wait = Math.max(0, b.wait - dt);
    if (p && f && f.t > 0) {
      const e = Math.pow(clamp(1 - f.t / f.d * 1.6, 0, 1), 2);
      p.x += f.ox * e; p.y += f.oy * e;
      const w = f.p0 ? Math.pow(clamp(1 - f.t / .45, 0, 1), 2) : 0;
      if (f.p0 && w > .01) b.pull = [f.p0[0], f.p0[1], f.p0[2] * w];
      else if (f.amt > .02) {
        const n = project(pathAt(f, Math.min(.999, f.t / f.d + .012))), m = project(pathAt(f, Math.min(.998, f.t / f.d)));
        if (n && m) { const l = Math.hypot(n.x - m.x, n.y - m.y) || 1; b.pull = [(n.x - m.x) / l, -(n.y - m.y) / l, f.amt]; }
      }
    }
    // let go somewhere else and it swings back to its orbit
    if (p && b.back) { b.back.t += dt; const e = Math.exp(-b.back.t * 7) * (1 + b.back.t * 7); p.x += b.back.x * e; p.y += b.back.y * e; if (e < .004) b.back = null; }
    const drag = live.drag;
    if (p && mine && drag) {
      const w = Math.min(1, dt * (mate ? 11 : 22)), g = mate ?? drag, close = mate ? drag.near ? .84 : 1 : 0;
      g.gx *= 1 - w; g.gy *= 1 - w;
      if (drag.crew.size) lab = 0;
      p.x = drag.mx + g.gx + (mate ? mate.sx * close : 0); p.y = drag.my + g.gy + (mate ? mate.sy * close : 0); p.hid = 0;
      const dx = hx - p.x, dy = hy - p.y, l = Math.hypot(dx, dy) || 1, n = drag.no ? 0 : step(hs * 3.0, hs * .75, l);
      if (lead) drag.near = l < hs * 1.32;
      size *= mix(1.06, .60, n) * (mate ? .72 : 1);
      b.pull = [dx / l, -dy / l, n * (drag.crew.size ? .5 : .85)];
      b.heat = n * .34;
      p.z = 1;
    }

    const on = S.view === 'orbit' && b.st !== 'gone' && !!p && !p.hid && !b.wait && !gh;
    let o = on && p ? b.st === 'bin' ? S.sec === 'bin' ? 1 : .62 : Math.min(1, .70 + .30 * Math.max(0, 1.15 - (p.z - eye.hz) / 22)) : 0;
    if (S.sel && S.sel !== b) o *= .46;
    if (live.tip === 0 && !live.tipOn.includes(b)) o *= .6;
    if ((carried || live.tip === 2) && !mine) o *= .55;
    if (mine) o = 1;
    if (!f) o *= 1 - .62 * sky.hush;
    if (live.leaving) o = 0;
    if (b !== S.sel && !mine && p && p.x - b.dia * .7 < 322 && p.y + b.dia * .6 > V.H - 172) o *= .28;
    if (b !== S.sel && !mine && p && p.x + b.dia * .7 > V.W - panelWidth() - 130 && p.y + b.dia * .6 > V.H - 56) o *= .28;
    if (vis !== null && S.view === 'orbit') b.op = b.fly ? vis * Math.max(.001, o) : vis; else b.op += (o - b.op) * k;
    b.drawn = !!p && !p.hid;
    if (!p) continue;
    const hot = b === S.hover || b === S.sel || b === live.menu || live.tip === 0 && live.tipOn.includes(b), cap = b === S.sel ? 2.3 : 1.42;
    const s = (gh?.m === 'open' ? Math.min(4.6, p.s) : clamp(mine ? 1.1 : p.s, b === S.sel ? 1.4 : .7, cap)) * (b === S.hover ? 1.1 : 1) * (b.st === 'bin' ? mix(1, .62, b.ember) : 1) * size;
    b.k = vis !== null || mine ? mix(b.k || s, s, Math.min(1, dt * 14)) : (b.k || s) + (s - (b.k || s)) * k;
    if (b.fly && b.fly.t <= 0) b.k = s;
    if (gh) continue;

    // only touch the page for what has changed: this is what keeps it smooth
    const e = b.el, c = b.last, resting = V.rate < .12 && !mine;
    const place = resting ? `translate(${Math.round(p.x * V.dpr) / V.dpr}px,${Math.round(p.y * V.dpr) / V.dpr}px)` : `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px)`;
    const op = f && f.t > 0 ? 0 : Math.round(b.op * lab * 50) / 50, seen = op >= .02 || on && b.op > .05, d = b.dia * b.k;
    const cls = (o > .1 && !f ? 1 : 0) + (hot ? 2 : 0) + (S.pick.has(b.w.key) || live.tip === 3 && live.tipOn.includes(b) ? 4 : 0) + (mine ? 8 : 0) + (mine && drag?.near ? 16 : 0);
    if (c.v !== seen) e.style.visibility = (c.v = seen) ? 'visible' : 'hidden';
    if (seen) {
      if (c.t !== place) e.style.transform = c.t = place;
      if (c.o !== op) e.style.opacity = String(c.o = op);
      if (!(Math.abs((c.d ?? -99) - d) < (V.moving ? 6 : .6))) { c.d = d; e.style.setProperty('--d', d.toFixed(1) + 'px'); }
    }
    if (c.l !== cls) {
      c.l = cls;
      e.classList.toggle('live', (cls & 1) > 0); e.classList.toggle('hot', hot); e.classList.toggle('pick', (cls & 4) > 0); e.classList.toggle('held', mine); e.classList.toggle('near', (cls & 16) > 0);
    }
    b.shown = f || mate || b.fly && b.fly.t < b.fly.d * .5 ? 0 : o;
  }
  sky.ghosts = sky.ghosts.filter(b => b.gh);
  makeRoom(dt);
  names(dt);
  tip();
}

/** Neighbours on different orbits ease apart as they pass. */
function makeRoom(dt: number) {
  if (calm() || S.view !== 'orbit' || held() || S.sel) return;
  const list = sky.shown.filter(b => b.shown > .1 && b.p && b.st === 'ok');
  for (const b of list) {
    b.nu *= 1 - dt * .12;
    const q = project(at(b.r, Math.atan2(b.pos![2], b.pos![0]) + .02)), x = q ? q.x - b.p!.x : 0, y = q ? q.y - b.p!.y : 0, l = Math.hypot(x, y) || 1;
    b.tg = [x / l, y / l];
  }
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j], dx = b.p!.x - a.p!.x, dy = b.p!.y - a.p!.y;
      const near = Math.hypot(dx / ((a.dia * a.k * width(a) + b.dia * b.k * width(b)) / 2 + 46), dy / ((a.dia * a.k + b.dia * b.k) / 2 + 40));
      if (near > 1) continue;
      const push = dt * 1.3 * (1 - near), l = Math.hypot(dx, dy) || 1;
      // slide each one along its own orbit, whichever way opens the gap on screen
      for (const [t, m] of [[a, -1], [b, 1]] as const) t.nu = clamp(t.nu + (t.tg[0] * dx + t.tg[1] * dy) / l * m * push, -1.1, 1.1);
    }
}

/* ---------- names and sizes ----------
   std: size above, name below. rt and lf: both beside it. up and dn: both above or both below. ne, nw, se and sw: both off one
   corner. top, low, nr and nl: only the name, for when it is crowded. The name is what matters, so that is what stays. */
type Line = [x: number, y: number, w: number, h: number];
/** How far along its radius a name off a corner starts, as in the stylesheet. */
const CORNER = .3;
const PLACES: Record<Place, (b: Body) => Line[]> = {
  std: b => [[0, -(b.vh + 19), b.fw, 20], [0, b.vh + 18, b.tw, 20]],
  rt: b => [[b.rw + 12 + b.fw / 2, -10, b.fw, 20], [b.rw + 12 + b.tw / 2, 10, b.tw, 20]],
  lf: b => [[-b.rw - 12 - b.fw / 2, -10, b.fw, 20], [-b.rw - 12 - b.tw / 2, 10, b.tw, 20]],
  up: b => [[0, -(b.vh + 38), b.fw, 20], [0, -(b.vh + 18), b.tw, 20]],
  dn: b => [[0, b.vh + 18, b.fw, 20], [0, b.vh + 38, b.tw, 20]],
  ne: b => [[b.h * CORNER + b.fw / 2, -(b.vh + 38), b.fw, 20], [b.h * CORNER + b.tw / 2, -(b.vh + 18), b.tw, 20]],
  nw: b => [[-b.h * CORNER - b.fw / 2, -(b.vh + 38), b.fw, 20], [-b.h * CORNER - b.tw / 2, -(b.vh + 18), b.tw, 20]],
  se: b => [[b.h * CORNER + b.fw / 2, b.vh + 18, b.fw, 20], [b.h * CORNER + b.tw / 2, b.vh + 38, b.tw, 20]],
  sw: b => [[-b.h * CORNER - b.fw / 2, b.vh + 18, b.fw, 20], [-b.h * CORNER - b.tw / 2, b.vh + 38, b.tw, 20]],
  top: b => [[0, -(b.vh + 18), b.tw, 20]],
  low: b => [[0, b.vh + 18, b.tw, 20]],
  nr: b => [[b.rw + 10 + b.tw / 2, 0, b.tw, 20]],
  nl: b => [[-b.rw - 10 - b.tw / 2, 0, b.tw, 20]],
  none: () => [],
};
const WHOLE: Place[] = ['std', 'rt', 'lf', 'up', 'dn', 'se', 'sw', 'ne', 'nw'], BRIEF: Place[] = ['low', 'top', 'nr', 'nl'], ASIDE = new Set<Place>(['rt', 'lf', 'nr', 'nl']);

/** Centre, half width and strength of each gap that the orbit lines leave for text. */
export const gaps = { n: 0, at: new Float32Array(176) };
/** Where the words under the hole are while something is being carried. */
export const drop = { at: null as [number, number] | null };

/** No spot is free. A name over the edge of a planet still reads, one over another name does not: take the spot that covers least. */
function least(b: Body, boxes: Box[], right: number): Place {
  let best = 1.0, pick: Place = 'none';
  for (const n of [...BRIEF, 'std', 'se', 'sw', 'ne', 'nw'] as Place[]) {
    let cost = n === b.lp ? -.12 : 0;
    for (const q of PLACES[n](b)) {
      const x0 = b.p!.x + q[0] - q[2] / 2, y0 = b.p!.y + q[1] - 8, x1 = x0 + q[2], y1 = y0 + 16, all = q[2] * 16;
      if (x0 < 8 || x1 > right - 8 || y1 > V.H - 6) cost += 9;
      for (const r of boxes) if (r[4] !== b) cost += Math.max(0, Math.min(x1, r[2] + (r[5] ? 0 : 6)) - Math.max(x0, r[0] - (r[5] ? 0 : 6))) * Math.max(0, Math.min(y1, r[3]) - Math.max(y0, r[1])) / all * (r[5] ? .8 : 12);
    }
    if (cost < best) { best = cost; pick = n; }
  }
  return pick;
}

function names(dt: number) {
  const { W, H, dpr } = V, pw = panelWidth(), carried = held();
  const settled = (b: Body) => b.lp && b.lp !== 'none' ? 1 : 0, first = (b: Body) => b === S.hover || b === S.sel ? 1 : 0;
  const list = sky.shown.filter(b => b.shown > .1 && b.p && b.drawn).sort((a, b) => first(b) - first(a) || b.dia * (1 + settled(b) * .06) - a.dia * (1 + settled(a) * .06));
  for (const b of sky.shown) {
    b.h = b.dia * b.k / 2;
    b.rw = b.h * width(b);
    b.vh = b.h * b.ny;
    if (!(Math.abs((b.last.ny ?? 0) - b.ny) < .03)) { b.last.ny = b.ny; b.el.style.setProperty('--v', b.ny.toFixed(2)); }
  }
  if (V.frame % 8 === 0) {
    const up = W - pw < 500, boxes: Box[] = [[0, H - 204, 336, H, 0], ...(live.tip >= 0 ? [W < 1000 ? [W / 2 - 196, 60, W / 2 + 196, 230, 0] : [W / 2 - 196, H - 170, W / 2 + 196, H, 0]] as Box[] : []), ...(live.bar ? [[...live.bar, 0]] as Box[] : []), [0, 0, W, 56, 0], up ? [W - pw - 130, 56, W - pw, 96, 0] : [W - pw - 130, H - 58, W - pw, H, 0]];
    if (drop.at) boxes.push([drop.at[0] - 104, drop.at[1] - 4, drop.at[0] + 104, drop.at[1] + 44, 0]);
    const hit = (x: Box, b: Body, m: number, z = 0) => x[0] < 8 || x[2] > W - pw - 8 || x[3] > H - 6 || boxes.some(r => {
      if (r[4] === b) return false;
      const e = r[5] ? z : 0;
      return r[0] - m - e < x[2] && r[2] + m + e > x[0] && r[1] - m * .4 - e < x[3] && r[3] + m * .4 + e > x[1];
    });
    for (const b of list) boxes.push([b.p!.x - b.rw, b.p!.y - b.vh, b.p!.x + b.rw, b.p!.y + b.vh, b, true]);
    for (const b of list) {
      const me = !!first(b), quiet = b.st === 'bin' && S.sec !== 'bin', box = (q: Line): Box => [b.p!.x + q[0] - q[2] / 2, b.p!.y + q[1] - q[3] / 2, b.p!.x + q[0] + q[2] / 2, b.p!.y + q[1] + q[3] / 2, b];
      // on bright gas a name gets a dark patch, but a spot without gas is better
      const ok = (n: Place, m: number, onGas: boolean) => PLACES[n](b).every((q, i) => { const x = box(q); return !hit(x, b, m, ASIDE.has(n) ? 12 : 0) && (onGas || i === 0 && n === 'std' || !glare(x[0], x[1], x[2], x[3])); });
      const airy = (n: Place) => PLACES[n](b).every(q => { const x = box(q); return !haze(x[0], x[1], x[2], x[3]); });
      const now = b.lp && WHOLE.includes(b.lp) ? b.lp : null;
      let n: Place;
      if (me) n = (['std', 'up', 'dn', 'rt', 'lf'] as Place[]).find(n => ok(n, 0, true)) ?? 'std';
      else if (quiet) n = 'none';
      else {
        n = now && ok(now, 0, false) ? now : WHOLE.find(n => ok(n, n === b.lp ? 0 : 5, false)) ?? (now && ok(now, 0, true) ? now : WHOLE.find(n => ok(n, n === b.lp ? 0 : 4, true)) ?? BRIEF.find(n => ok(n, n === b.lp ? 0 : 3, false)) ?? BRIEF.find(n => ok(n, n === b.lp ? 0 : 3, true)) ?? least(b, boxes, W - pw));
        if (WHOLE.includes(n) && !airy(n)) n = (['std', 'rt', 'lf'] as Place[]).find(m => m !== n && ok(m, 5, false) && airy(m)) ?? n;
      }
      b.want = n;
      for (const q of PLACES[n](b)) boxes.push(box(q));
    }
    taken = boxes;
  }

  const put = (b: Body) => {
    for (const n in PLACES) b.el.classList.toggle('at-' + n, b.lp === n);
    b.el.classList.toggle('brief', BRIEF.includes(b.lp!));
    b.el.style.setProperty('--l', '0');
  };
  const gap = (x: number, y: number, half: number, k: number) => { if (gaps.n < 44) gaps.at.set([x * dpr, V.H * dpr - y * dpr, half * dpr, k], gaps.n++ * 4); };
  gaps.n = 0;
  for (const b of sky.shown) {
    if (b.lp === null) { b.lp = b.want ?? 'none'; b.lt = 0; put(b); }
    // fade out, move, fade in: a name never slides across the picture
    if (b.want && b.want !== b.lp) { b.lt -= dt * 7; if (b.lt <= 0) { b.lp = b.want; b.lt = 0; put(b); } else b.el.style.setProperty('--l', b.lt.toFixed(2)); }
    else if (b.lt < 1) { b.lt = Math.min(1, b.lt + dt * 5); b.el.style.setProperty('--l', b.lt.toFixed(2)); }
    const over = b === carried && live.drag?.near, on = b.shown > .1 && b.op > .05 && b.p && !b.fall && !over ? b.lt * Math.min(1, b.op * 1.5) : 0, lines = on && b.p ? PLACES[b.lp](b) : [];
    for (const q of lines) gap(b.p!.x + q[0], b.p!.y + q[1], q[2] / 2, on);
    b.lb.forEach((g, i) => {
      const q = lines[i];
      if (!q) { g.dk = 0; return; }
      const x = b.p!.x + q[0], y = b.p!.y + q[1];
      g.x = q[0]; g.y = q[1]; g.w = q[2]; g.s = on;
      g.dk += ((glare(x - q[2] / 2, y - 9, x + q[2] / 2, y + 9) ? 1 : 0) - g.dk) * Math.min(1, dt * 6);
    });
  }
  if (drop.at) for (const y of [10, 30]) gap(drop.at[0], drop.at[1] + y, 92, 1);
}

function tip() {
  const t = $('#tip'), h = S.hover;
  if (!h || h === S.sel || live.menu || !h.p || S.view !== 'orbit' || live.drag || live.intro || h.fall) { if (t.style.opacity !== '0') t.style.opacity = '0'; return; }
  const r = h.dia * h.k / 2 * width(h) + 18;
  let x = h.p.x + r;
  if (x + 296 > V.W - panelWidth()) x = h.p.x - r - 288;
  t.style.transform = `translate(${Math.max(8, x)}px,${clamp(h.p.y - 48, 60, V.H - 150)}px)`;
  t.style.opacity = '1';
}

