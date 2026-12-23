import { type V3, clamp, cross, dot, easeOut, mix, norm, step } from '../math';
import { PAIRS, RINGS, type Body, type Face } from '../model';
import { S, calm } from '../state';
import { DISC, DISC_X, LENS, V, cam, eye, live, project, toView } from './stage';
import { fill, gl, gpu, picture, screen, shape, target, use, type Target } from './gpu';
import { bodyOf, sky } from './bodies';
import { faceOf } from './faces';
import { galaxies, placeOf, pointed } from './galaxies';
import { gaps } from './motion';
import { accentRgb, glowOf, keyOf, tint, toned } from './tone';
import { rgb } from '../math';

/* Putting the picture on the screen, back to front. */

/** The part of the screen the disc can reach, so that nothing is worked out for empty sky. */
function reachBox(reach: number): [number, number, number, number] {
  const { P, X, Y, Z } = eye, d = Math.hypot(...P), w = screen.width, h = screen.height;
  if (d < reach * 1.04) return [0, 0, w, h];
  const c: V3 = [-P[0] / d, -P[1] / d, -P[2] / d], a = Math.asin(reach / d), U = norm(cross(c, [.3, 1, .2])), Q = cross(c, U);
  let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
  for (let i = 0; i < 24; i++) {
    const t = i / 24 * 6.2832, v = c.map((k, j) => k * Math.cos(a) + (U[j] * Math.cos(t) + Q[j] * Math.sin(t)) * Math.sin(a)) as V3, z = dot(v, Z);
    if (z < .1) return [0, 0, w, h];
    const x = LENS * dot(v, X) / z + cam.sx, y = LENS * dot(v, Y) / z + cam.sy;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const f = (v: number, m: number) => clamp(Math.round((v * h + m) / 2), 0, m), l = f(x0, w), b = f(y0, h);
  return [l, b, f(x1, w) - l, f(y1, h) - b];
}

let before: number[] | null = null;
export const redraw = () => { before = null; };

/** The hole, its disc, its glow and the stars behind it. */
export function drawHole() {
  if (!gpu?.gas) return;
  const { P, X, Y, Z } = eye, O = gpu.scene, g = gpu;
  gl.disable(gl.BLEND);
  const now = [...P, ...Z.map(x => x * 20), cam.sx * 12, cam.sy * 12], moved = before ? Math.hypot(...now.map((x, i) => x - before![i])) * 24 / Math.max(24, eye.hz) : 9;
  before = now;
  V.moving = moved > .012;
  const wipe = (t: Target | null, b: number[]) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.f : null);
    gl.disable(gl.SCISSOR_TEST); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.SCISSOR_TEST);
    gl.scissor(b[0], b[1], b[2], b[3]);
  };
  const gas = (p: typeof g.light, b: number[], ring: number) => {
    gl.scissor(b[0], b[1], b[2], b[3]);
    use(p, { R: [O.w, O.h], shift: [cam.sx, cam.sy], cam: P, X, Y, Z, ...tint(), N: DISC, A: DISC_X, F: LENS, T: V.time, boost: live.boost, ring, hot: [live.flare.a, live.flare.r, live.flare.z, live.flare.w], ign: [live.front, live.glow + live.flare.ring], px: 2 * Math.hypot(...P) / (LENS * O.h) });
    picture(p, 'gas', g.gas!, 0);
    fill(O);
  };
  const box = reachBox(9.3);
  if (!V.slow || V.moving || V.frame & 1 || moved > 1e-4) {
    // one sample a pixel, since the gas map filters itself, then four where the light is thinner than a pixel
    wipe(O, box);
    gas(g.light, box, 0);
    gas(g.fine, reachBox(3.1), 1);
    wipe(g.quarter, [(box[0] >> 2) - 1, (box[1] >> 2) - 1, (box[2] >> 2) + 3, (box[3] >> 2) + 3]);
    use(g.down, { R: [g.quarter.w, g.quarter.h], px: [1 / O.w, 1 / O.h], cut: .5 });
    picture(g.down, 't', O, 0);
    fill(g.quarter);
    gl.disable(gl.SCISSOR_TEST);
    const blur = (from: Target, to: Target, dx: number, dy: number) => { use(g.blur, { R: [to.w, to.h], d: [dx / to.w, dy / to.h], cut: 0 }); picture(g.blur, 't', from, 0); fill(to); };
    blur(g.quarter, g.a, 1, 0); blur(g.a, g.b, 0, 1); blur(g.b, g.c, 1, 0); blur(g.c, g.d, 0, 1);
  }
  wipe(null, [box[0] - 260, box[1] - 260, box[2] + 520, box[3] + 520]);
  use(g.finish, { R: [screen.width, screen.height], glow: glowOf(), dim: S.settings.dim ? .5 : 1 });
  picture(g.finish, 't', O, 0); picture(g.finish, 'b1', g.b, 1); picture(g.finish, 'b2', g.d, 2);
  fill(null);
  gl.disable(gl.SCISSOR_TEST);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
  use(g.star, { X, Y, Z, hc: [eye.hx, eye.hy], shift: [cam.sx, cam.sy], R: [screen.width, screen.height], F: LENS, hz: eye.hz, sh: eye.sh, dp: Math.max(1, V.dpr), dim: (S.settings.dim ? .6 : 1) * live.sky });
  picture(g.star, 't', O, 0);
  gl.bindVertexArray(g.stars.a);
  gl.drawArrays(gl.POINTS, 0, g.starCount);
  gl.bindVertexArray(null);
}

const onTop = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, screen.width, screen.height); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); };
const space = () => ({ P: eye.P, X: eye.X, Y: eye.Y, Z: eye.Z, hc: [eye.hx, eye.hy], shift: [cam.sx, cam.sy], R: [screen.width, screen.height], F: LENS, hz: eye.hz, sh: eye.sh });

/* ---------- planets ---------- */

interface Look { f: Face; x: number; y: number; r: number; L: V3; col?: V3; col2?: V3; rn: V3; op: number; ring: boolean; spin: number; lum: number; heat?: number; pull?: V3 | null }
function planet(o: Look) {
  const { f, pull } = o, ext = o.r * V.dpr * (o.ring ? f.rv[1] + .08 : 1.17) * (1 + (pull ? pull[2] : 0) * 1.3);
  use(gpu!.planet[f.k], { ctr: [o.x * V.dpr, screen.height - o.y * V.dpr], res: [screen.width, screen.height], ext, rad: o.r * V.dpr, key: keyOf(), L: o.L, col: o.col ?? f.col, col2: o.col2 ?? f.col2, rn: o.rn, seed: f.seed, v: f.v, rv: f.rv, op: o.op, ring: o.ring ? 1 : 0, spin: o.spin, lum: o.lum, heat: o.heat ?? 0, pull: pull ?? [1, 0, 0] });
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

/** The smaller items are drawn as what they are: a handful of little worlds travelling together. */
const SWARM: { at: V3; r: number; f: Face }[] = [
  [0, 0, 0, .40, 1], [.62, .10, .2, .27, 0], [-.58, .22, -.1, .25, 3], [.18, -.60, .3, .23, 4], [-.38, -.48, -.3, .20, 6], [.30, .62, -.2, .19, 5], [-.86, -.14, .2, .13, 2], [.80, -.44, -.2, .12, 1], [-.12, .80, .1, .11, 0],
].map(([x, y, z, r, k], i) => ({ at: [x, y, z] as V3, r, f: faceOf({ face: null, w: { key: `swarm ${i}`, cat: k } } as unknown as Body) }));

const EMBER: V3 = [.62, .20, .09], ASH: V3 = [.16, .03, .02];
const depth = (b: Body) => b.p!.z - (b.gh?.m === 'open' ? 1.6 : 0);
export function drawPlanets() {
  if (!gpu) return;
  const held = live.drag?.b ?? null, list = [...sky.ghosts.filter(b => b.gh), ...sky.shown].filter(b => b.op > .01 && b.p && b.pos && b.drawn).sort((a, b) => Number(a === held) - Number(b === held) || depth(b) - depth(a));
  if (!list.length) return;
  onTop();
  for (const b of list) {
    const f = faceOf(b), l = toView(norm([-b.pos![0], -b.pos![1], -b.pos![2]])), p = b.p!;
    let rn = norm(toView(norm(f.tilt)));
    if (rn[2] < 0) rn = [-rn[0], -rn[1], -rn[2]];
    if (rn[2] < .10) rn[2] = .10;
    const ringed = b.w.folder && !b.w.group, tint = (c: V3, t: V3) => c.map((x, i) => mix(x, t[i], b.ember * .72)) as V3;
    b.ny = ringed ? Math.max(1, f.rv[1] * Math.sqrt(Math.max(0, 1 - rn[1] * rn[1]))) : 1;
    // the light is nudged up and towards the viewer, so the near worlds are never pure silhouettes
    const L = norm([l[0], l[1] + .34, l[2] + .80]), r = b.dia * b.k / 2, op = Math.min(1, b.op), lum = (1.25 - .026 * (b.r - 8) + (b === S.sel || b === S.hover ? .22 : 0)) * (1 - .35 * b.ember), spin = (calm() ? 0 : V.orbit * f.sp * 1.4) + b.id;
    if (!b.w.group) { planet({ f, x: p.x, y: p.y, r, L, col: tint(f.col, EMBER), col2: tint(f.col2, ASH), rn, op, ring: ringed, spin, lum, heat: b.heat, pull: b.pull }); continue; }
    const turn = calm() ? .4 : V.orbit * .12, c = Math.cos(turn), s = Math.sin(turn);
    for (const m of SWARM.map(m => ({ m, x: m.at[0] * c + m.at[2] * s, z: m.at[2] * c - m.at[0] * s })).sort((a, b) => a.z - b.z))
      planet({ f: m.m.f, x: p.x + m.x * r * 1.25, y: p.y - m.m.at[1] * r * .95, r: Math.max(2.5, m.m.r * r * 1.15 * (1 + m.z * .12)), L, col: tint(m.m.f.col, EMBER), col2: tint(m.m.f.col2, ASH), rn: [0, 0, 1], op, ring: false, spin: spin + m.m.r * 20, lum, heat: b.heat, pull: b.pull });
  }
}

/** Gas streaming off whatever is falling in, and the sparks when a folder bursts open. */
export function drawStreams() {
  if (!gpu || live.orbits < .3) return;
  for (const b of live.falls) {
    const f = b.fall;
    if (!f || f.t <= 0 || !b.p) continue;
    const s = f.t / f.d * 1.06, spread = step(.10, .75, s) * .42, on = step(.08, .30, s) * (1 - step(1.10, 1.24, s));
    if (on < .01) continue;
    onTop(); gl.blendFunc(gl.ONE, gl.ONE);
    const w = faceOf(b), u = { ...space(), ...tint(), pa: [f.r0, f.a0, f.K, f.y], off: [f.ox * 2 / V.H, -f.oy * 2 / V.H], s, spread, op: on, dp: V.dpr, tint: w.col, seed: w.seed };
    gl.bindVertexArray(gpu.ribbon.a);
    use(gpu.stream, { ...u, wd: b.dia * V.dpr * (b.k || 1) * mix(1, .42, step(.1, .7, s)) });
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 1442);
    gl.bindVertexArray(gpu.sparkDots.a);
    use(gpu.sparks, { ...u, mode: 0, t: 0, at: [0, 0, 0] });
    gl.drawArrays(gl.POINTS, 0, Math.min(900, 260 + b.dia * 8 | 0));
  }
  for (const q of live.bursts) if (q.t > 0) {
    onTop(); gl.blendFunc(gl.ONE, gl.ONE);
    gl.bindVertexArray(gpu.sparkDots.a);
    use(gpu.sparks, { ...space(), ...tint(), pa: [1, 0, 0, 0], off: [0, 0], s: 0, spread: 0, op: 1, dp: V.dpr, tint: q.col, mode: 1, t: q.t, at: q.pos, r0: q.r0 || 1 });
    gl.drawArrays(gl.POINTS, 0, 900);
    // one soft flash behind the sparks
    gl.bindVertexArray(gpu.flash.a);
    use(gpu.galaxy, { ...space(), C: q.pos, U: [0, 0, 0], V: [0, 0, 0], N: [0, 0, 0], rg: (q.r0 || 1) * (3.4 + 3 * q.t), turn: 0, dp: V.dpr, op: .40 * step(0, .14, q.t) * Math.exp(-q.t * 6.5), col: toned([1, .44, .13]), soft: 1 });
    gl.drawArrays(gl.POINTS, 0, 1);
  }
  gl.bindVertexArray(null);
}

/* ---------- orbits and galaxies ---------- */

const lit = [0, 0, 0, 0];
export function drawLines() {
  if (!gpu || live.orbits < .02 && live.galaxy < .02) return;
  onTop();
  const u = space(), far = -1.5708 - cam.az, { dpr } = V;
  if (live.orbits > .02) { gl.bindVertexArray(gpu.dustDots.a); use(gpu.dust, { ...u, t: V.orbit, dp: dpr, op: live.orbits * live.sky, col: [.863, .788, .690] }); gl.drawArrays(gl.POINTS, 0, 150); }
  gl.bindVertexArray(gpu.ribbon.a);
  use(gpu.line, { ...u, far, gn: live.orbits > .5 ? gaps.n : 0, dp: dpr, gap: gaps.at });
  const line = (r: number, near: number, away: number, wd = 1, cut = [0, 7], col = [.957, .945, .925]) => { use(gpu!.line, { r, al: [near, away], wd: wd * Math.max(1, dpr), cut, col }); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 1442); };
  if (live.orbits > .02) {
    const act = S.hover ?? S.sel, hot = act?.st === 'ok' ? act.ring : -1, a = live.orbits;
    // when the app opens, each orbit is drawn round from the far side
    RINGS.forEach(({ r }, i) => {
      lit[i] += ((hot === i ? 1 : 0) - lit[i]) * .14;
      const t = live.intro ? step(1.25 + i * .14, 2.5 + i * .14, live.intro.t) : 1;
      if (t > .001) line(r, a * (.21 + .29 * lit[i]), a * (.085 + .2 * lit[i]), 1, t < 1 ? [1.5708 - cam.az + 3.1416 * t, 6.2832 * t] : [0, 7]);
    });
    // a scan shows how far it has got as a bright arc around the hole
    const c = S.scan && S.drives.find(d => d.root === S.scan!.drive);
    if (S.scan && c && S.scan.drive === S.drive) { const all = c.read || (c.total - c.free) * .9; line(7.75, .9 * a, .9 * a, 1.6, [2.7708 - cam.az, clamp(S.scan.bytes / Math.max(1, all), .004, 1) * 6.2832], accentRgb()); }
  }
  if (live.galaxy > .02) {
    for (const r of [26, 29]) line(r, live.galaxy * .085, live.galaxy * .045);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (const s of galaxies) {
      s.hot += ((s === pointed.at ? 1 : 0) - s.hot) * .12;
      s.off += ((pointed.at && s !== pointed.at ? 1 : 0) - s.off) * .12;
      const C = s.pos = placeOf(s), p = s.p = project(C);
      if (!p) continue;
      s.shapes ??= [shape(s.stars, 4), shape(s.gas, 4)];
      const q = { ...u, C, U: s.U, V: s.W, N: s.N, rg: s.R * (1 + .05 * s.hot) * mix(.75, 1, easeOut(live.galaxy)), turn: -V.orbit * .05, dp: dpr, op: live.galaxy * (1 + .25 * s.hot - .55 * s.off), col: s.col };
      gl.bindVertexArray(s.shapes[1].a); use(gpu.galaxy, { ...q, soft: 1 }); gl.drawArrays(gl.POINTS, 0, s.gas.length / 4);
      gl.bindVertexArray(s.shapes[0].a); use(gpu.galaxy, { ...q, soft: 0 }); gl.drawArrays(gl.POINTS, 0, s.count);
    }
  }
  gl.bindVertexArray(null);
}

/** A soft dark patch under text that would otherwise sit on bright gas. */
export function drawShade() {
  if (!gpu || live.orbits < .05) return;
  const { dpr } = V;
  let on = false;
  for (const b of sky.shown) for (const g of b.lb) {
    if (g.dk < .02 || !b.p) continue;
    if (!on) { onTop(); gl.blendFunc(gl.ZERO, gl.SRC_COLOR); gl.enable(gl.SCISSOR_TEST); on = true; }
    const x = (b.p.x + g.x) * dpr, y = screen.height - (b.p.y + g.y) * dpr, w = (g.w / 2 + 2) * dpr, h = 9 * dpr, m = 34 * dpr;
    gl.scissor(x - w - m, y - h - m, (w + m) * 2, (h + m) * 2);
    use(gpu.dark, { rect: [x, y, w, h], a: g.dk * .80 * Math.min(1, b.op * 1.4) * g.s, dp: dpr });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  if (on) gl.disable(gl.SCISSOR_TEST);
}

/* ---------- treemap ---------- */

/** Every tile is a flat piece of its planet's surface. They are drawn when the layout changes, and after that only copied. */
export const map = { tiles: [] as { x: number; y: number; w: number; h: number; world?: Body['w']; cat: number }[], old: true };
export function drawMap() {
  if (!gpu || live.map < .01 || !map.tiles.length) return;
  const { dpr } = V, H = screen.height;
  gpu.map ??= target(screen.width, H, gl.RGBA8);
  if (map.old) {
    map.old = false;
    gl.bindFramebuffer(gl.FRAMEBUFFER, gpu.map.f);
    gl.viewport(0, 0, screen.width, H);
    gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.SCISSOR_TEST);
    const from = [(live.free?.x ?? 0) * dpr, H - (live.free?.y ?? 0) * dpr];
    for (const c of map.tiles) {
      const x = Math.round(c.x * dpr), y = Math.round(c.y * dpr), w = Math.round((c.x + c.w) * dpr) - x, h = Math.round((c.y + c.h) * dpr) - y;
      if (w < 2 || h < 2) continue;
      const pair = PAIRS[c.cat][0], f = c.world ? faceOf(bodyOf(c.world)) : { k: c.cat, seed: 3.3, col: rgb(pair[0]), col2: rgb(pair[1]), v: [4, 1.5, 0, .3] };
      gl.scissor(x, H - y - h, w, h);
      use(gpu.tile[f.k], { rect: [x, H - y - h, w, h], hole: from, R: [screen.width, H], seed: f.seed, v: f.v, rad: 90 * dpr, col: f.col, col2: f.col2, k: c.world ? 1 : .30, dp: dpr });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.SCISSOR_TEST);
  }
  onTop();
  use(gpu.copy, { a: live.map });
  picture(gpu.copy, 't', gpu.map, 0);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}
