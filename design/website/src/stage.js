import { at, clamp, cross, dot, mix, norm, step, easeOut } from '@app/math';
import { RINGS } from '@app/model';
import { TONES } from '@app/space/tone';
import { faceOf } from '@app/space/faces';

/* The camera, and everything that is drawn: the hole, the stars, the orbits, the planets, the falling gas and the galaxies. */

export const LENS = 2.2;
export const DISC = norm([.2, .945, -.285]), DISC_X = norm(cross(DISC, [0, 0, 1])), DISC_Y = cross(DISC, DISC_X);
export const V = { W: 1, H: 1, dpr: 1, time: 20, sway: 0, frame: 0, slow: false };
/** F: how far it is zoomed in. sx, sy: where the middle of the picture is, in half heights of the screen. */
export const cam = { az: 0, el: .1, d: 30, F: LENS, sx: 0, sy: 0 };
export let eye = null;
export function aim() {
  const { az, el, d, F } = cam, ce = Math.cos(el), o = [ce * Math.sin(az), Math.sin(el), ce * Math.cos(az)], P = o.map(x => x * d);
  const Z = o.map(x => -x), X = norm(cross(Z, [0, 1, 0])), Y = cross(X, Z);
  eye = { P, X, Y, Z, hz: d, hx: 0, hy: 0, sh: F * 2.62 / d };
}
aim();
/** Where a point in space is on the screen, after the hole has bent its light. */
export function project(p) {
  const { P, X, Y, Z, hz } = eye, { F } = cam, d = [p[0] - P[0], p[1] - P[1], p[2] - P[2]], z = dot(d, Z);
  if (z < .5) return null;
  let x = F * dot(d, X) / z, y = F * dot(d, Y) / z, hid = 0;
  const back = z - hz, w = 4;
  if (back > -w) {
    const dz = back > w ? back : (back + w) ** 2 / (4 * w), b = Math.hypot(x, y) || 1e-4, e2 = 2 * dz / (hz * z) * F * F, th = (b + Math.sqrt(b * b + 4 * e2)) / 2;
    x = x / b * th; y = y / b * th;
    hid = back > 0 && th < eye.sh ? 1 : 0;
  }
  return { x: V.W / 2 + (x + cam.sx) * V.H / 2, y: V.H / 2 - (y + cam.sy) * V.H / 2, z, hid, s: 24 / z };
}
/** The middle of the hole and the radius of its shadow, in pixels. */
export const hole = () => [V.W / 2 + cam.sx * V.H / 2, V.H / 2 - cam.sy * V.H / 2, eye.sh * V.H / 2];
export function glare(x0, y0, x1, y1) {
  const [cx, cy, s] = hole(), dx = Math.max(x0 - cx, cx - x1, 0), dy = Math.max(y0 - cy, cy - y1, 0);
  return Math.hypot(dx, dy) < s * 1.4 || x0 < cx - .9 * s && x1 > cx - 2.4 * s && y0 < cy - .15 * s && y1 > cy - .85 * s;
}
export function haze(x0, y0, x1, y1) {
  const [cx, cy, s] = hole();
  return x1 > cx + .8 * s && x0 < cx + 2.35 * s && y1 > cy - .2 * s && y0 < cy + .75 * s;
}
export const toView = v => [dot(v, eye.X), dot(v, eye.Y), -dot(v, eye.Z)];

/* ---------- the colour of the disc ---------- */

const KEYS = ['r', 'g', 'b', 'glow', 'key'];
export const tone = Object.fromEntries(KEYS.map(n => [n, [...TONES.amber[n]]]));
export function setTone(a, b, k) { for (const n of KEYS) for (let i = 0; i < 3; i++) tone[n][i] = mix(TONES[a][n][i], TONES[b][n][i], k); }
const tint = () => ({ tr: tone.r, tg: tone.g, tb: tone.b });
const toned = c => [tone.r, tone.g, tone.b].map(q => q[0] * c[0] + q[1] * c[1] + q[2] * c[2]);

/* ---------- the hole ---------- */

let G = null, gl = null;
export function useGpu(g) { G = g; gl = g?.gl; }

/** The part of the screen the disc can reach, so that nothing is worked out for empty sky. */
function reachBox(reach) {
  const { P, X, Y, Z } = eye, { F } = cam, d = Math.hypot(...P), w = gl.canvas.width, h = gl.canvas.height;
  if (d < reach * 1.04) return [0, 0, w, h];
  const c = P.map(x => -x / d), a = Math.asin(reach / d), U = norm(cross(c, [.3, 1, .2])), Q = cross(c, U);
  let x0 = 99, x1 = -99, y0 = 99, y1 = -99;
  for (let i = 0; i < 24; i++) {
    const t = i / 24 * 6.2832, v = c.map((k, j) => k * Math.cos(a) + (U[j] * Math.cos(t) + Q[j] * Math.sin(t)) * Math.sin(a)), z = dot(v, Z);
    if (z < .1) return [0, 0, w, h];
    const x = F * dot(v, X) / z + cam.sx, y = F * dot(v, Y) / z + cam.sy;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const f = (v, m) => clamp(Math.round((v * h + m) / 2), 0, m), l = f(x0, w), b = f(y0, h);
  return [l, b, f(x1, w) - l, f(y1, h) - b];
}

let before = null;
export const redraw = () => { before = null; };
export function drawHole(o) {
  const { P, X, Y, Z } = eye, O = G.scene, w = gl.canvas.width, h = gl.canvas.height;
  gl.disable(gl.BLEND);
  const now = [...P, cam.sx * 12, cam.sy * 12, cam.F * 12], moved = before ? Math.hypot(...now.map((x, i) => x - before[i])) : 9;
  before = now;
  const wipe = (t, b) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.f : null);
    gl.disable(gl.SCISSOR_TEST); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.SCISSOR_TEST);
    gl.scissor(b[0], b[1], Math.max(0, b[2]), Math.max(0, b[3]));
  };
  if (o.dim < .004) { wipe(null, [0, 0, w, h]); gl.disable(gl.SCISSOR_TEST); before = null; return; }
  const gas = (p, b, ring) => {
    if (b[2] <= 0 || b[3] <= 0) return;
    gl.scissor(...b);
    G.use(p, { R: [O.w, O.h], shift: [cam.sx, cam.sy], cam: P, X, Y, Z, ...tint(), N: DISC, A: DISC_X, F: cam.F, T: V.time, boost: o.boost, ring, hot: o.hot, ign: [o.front, o.glow + o.ring], px: 2 * Math.hypot(...P) / (cam.F * O.h) });
    G.picture(p, 'gas', G.gas, 0);
    G.fill(O);
  };
  const box = reachBox(9.3);
  if (!V.slow || moved > 1e-4 || V.frame & 1) {
    wipe(O, box);
    gas(G.light, box, 0);
    gas(G.fine, reachBox(3.1), 1);
    wipe(G.quarter, [(box[0] >> 2) - 1, (box[1] >> 2) - 1, (box[2] >> 2) + 3, (box[3] >> 2) + 3]);
    G.use(G.down, { R: [G.quarter.w, G.quarter.h], px: [1 / O.w, 1 / O.h], cut: .5 }); G.picture(G.down, 't', O, 0); G.fill(G.quarter);
    gl.disable(gl.SCISSOR_TEST);
    const blur = (from, to, dx, dy) => { G.use(G.blur, { R: [to.w, to.h], d: [dx / to.w, dy / to.h], cut: 0 }); G.picture(G.blur, 't', from, 0); G.fill(to); };
    blur(G.quarter, G.a, 1, 0); blur(G.a, G.b, 0, 1); blur(G.b, G.c, 1, 0); blur(G.c, G.d, 0, 1);
  }
  wipe(null, [box[0] - 260, box[1] - 260, box[2] + 520, box[3] + 520]);
  G.use(G.finish, { R: [w, h], glow: tone.glow, dim: o.dim });
  G.picture(G.finish, 't', O, 0); G.picture(G.finish, 'b1', G.b, 1); G.picture(G.finish, 'b2', G.d, 2);
  G.fill(null);
  gl.disable(gl.SCISSOR_TEST);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
  G.use(G.star, { X, Y, Z, hc: [0, 0], shift: [cam.sx, cam.sy], R: [w, h], F: cam.F, hz: eye.hz, sh: eye.sh, dp: Math.max(1, V.dpr), dim: o.sky * o.dim });
  G.picture(G.star, 't', O, 0);
  gl.bindVertexArray(G.stars); gl.drawArrays(gl.POINTS, 0, G.STARS); gl.bindVertexArray(null);
}

const onTop = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, gl.canvas.width, gl.canvas.height); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); };
const space = () => ({ P: eye.P, X: eye.X, Y: eye.Y, Z: eye.Z, hc: [0, 0], shift: [cam.sx, cam.sy], R: [gl.canvas.width, gl.canvas.height], F: cam.F, hz: eye.hz, sh: eye.sh });

/* ---------- orbits ---------- */

export const gaps = { n: 0, at: new Float32Array(176) };
/** lit: how brightly each orbit shines. drawn: how much of each has been drawn, from the far side round. */
export function drawLines(o) {
  if (o.orbits < .02 && o.galaxy < .02) return;
  onTop();
  const u = space(), far = -1.5708 - cam.az, { dpr } = V;
  if (o.orbits > .02) { gl.bindVertexArray(G.dustDots); G.use(G.dust, { ...u, t: V.time, dp: dpr * o.zoom, op: o.orbits * o.sky, col: [.863, .788, .690] }); gl.drawArrays(gl.POINTS, 0, 150); }
  gl.bindVertexArray(G.ribbon);
  G.use(G.line, { ...u, far, gn: o.orbits > .5 ? gaps.n : 0, dp: dpr, gap: gaps.at });
  const line = (r, near, away, cut = [0, 7], wd = 1) => { G.use(G.line, { r, al: [near, away], wd: wd * Math.max(1, dpr), cut, col: [.957, .945, .925] }); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 1442); };
  if (o.orbits > .02) RINGS.forEach(({ r }, i) => {
    const t = o.drawn[i], k = o.lit[i];
    if (t > .001) line(r, o.orbits * (.21 + .55 * k), o.orbits * (.085 + .34 * k), t < 1 ? [1.5708 - cam.az + 3.1416 * t, 6.2832 * t] : [0, 7], 1 + .5 * k);
  });
  if (o.galaxy > .02) for (const r of [26, 29]) line(r, o.galaxy * .085, o.galaxy * .045);
  gl.bindVertexArray(null);
}

/* ---------- planets ---------- */

function planet({ f, x, y, r, L, col, col2, rn, op, ring, spin, lum, heat, pull }) {
  const { dpr } = V, w = gl.canvas.width, h = gl.canvas.height, ext = r * dpr * (ring ? f.rv[1] + .08 : 1.17) * (1 + (pull ? pull[2] : 0) * 1.3);
  G.use(G.planet[f.k], { ctr: [x * dpr, h - y * dpr], res: [w, h], ext, rad: r * dpr, key: tone.key, L, col, col2, rn, seed: f.seed, v: f.v, rv: f.rv, op, ring: ring ? 1 : 0, spin, lum, heat: heat || 0, pull: pull || [1, 0, 0] });
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}
const SWARM = [
  [0, 0, 0, .40, 1], [.62, .10, .2, .27, 0], [-.58, .22, -.1, .25, 3], [.18, -.60, .3, .23, 4], [-.38, -.48, -.3, .20, 6], [.30, .62, -.2, .19, 5], [-.86, -.14, .2, .13, 2], [.80, -.44, -.2, .12, 1], [-.12, .80, .1, .11, 0],
].map(([x, y, z, r, k], i) => ({ at: [x, y, z], r, f: faceOf({ face: null, w: { key: `swarm ${i}`, cat: k } }) }));
const EMBER = [.62, .20, .09], ASH = [.16, .03, .02];

export function drawPlanets(list, dim) {
  list = list.filter(b => b.op > .01 && b.p && b.drawn).sort((a, b) => (a.front || 0) - (b.front || 0) || b.p.z - a.p.z);
  if (!list.length || dim < .01) return;
  onTop();
  for (const b of list) {
    const f = faceOf(b), l = toView(norm(b.pos.map(x => -x))), p = b.p, cool = (c, t) => c.map((x, i) => mix(x, t[i], b.ember * .72));
    let rn = norm(toView(norm(f.tilt)));
    if (rn[2] < 0) rn = rn.map(x => -x);
    if (rn[2] < .10) rn[2] = .10;
    const ringed = b.w.folder && !b.w.group;
    b.ny = ringed ? Math.max(1, f.rv[1] * Math.sqrt(Math.max(0, 1 - rn[1] * rn[1]))) : 1;
    const L = norm([l[0], l[1] + .34, l[2] + .80]), r = b.dia * b.k / 2, op = Math.min(1, b.op) * dim, spin = V.time * f.sp * 1.3 + b.id;
    const lum = (1.25 - .026 * (b.r - 8) + (b.hot || 0) * .22) * (1 - .35 * b.ember);
    if (!b.w.group) { planet({ f, x: p.x, y: p.y, r, L, col: cool(f.col, EMBER), col2: cool(f.col2, ASH), rn, op, ring: ringed, spin, lum, heat: b.heat, pull: b.pull }); continue; }
    const turn = V.time * .11, c = Math.cos(turn), s = Math.sin(turn);
    for (const m of SWARM.map(m => ({ m, x: m.at[0] * c + m.at[2] * s, z: m.at[2] * c - m.at[0] * s })).sort((a, b) => a.z - b.z))
      planet({ f: m.m.f, x: p.x + m.x * r * 1.25, y: p.y - m.m.at[1] * r * .95, r: Math.max(2, m.m.r * r * 1.15 * (1 + m.z * .12)), L, col: m.m.f.col, col2: m.m.f.col2, rn: [0, 0, 1], op, ring: false, spin: spin + m.m.r * 20, lum, heat: 0, pull: null });
  }
}

/** Gas streaming off whatever is falling in. */
export function drawStreams(list) {
  for (const b of list) {
    const q = b.fall;
    if (!q || !b.p) continue;
    const s = q.s, spread = step(.10, .75, s) * .42, on = step(.08, .30, s) * (1 - step(1.10, 1.24, s));
    if (on < .01) continue;
    onTop(); gl.blendFunc(gl.ONE, gl.ONE);
    const f = faceOf(b), u = { ...space(), ...tint(), pa: [q.r0, q.a0, q.K, q.y], off: [0, 0], s, spread, op: on, dp: V.dpr, tint: f.col, seed: f.seed };
    gl.bindVertexArray(G.ribbon);
    G.use(G.stream, { ...u, wd: b.dia * V.dpr * (b.k || 1) * mix(1, .42, step(.1, .7, s)) });
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 1442);
    gl.bindVertexArray(G.sparkDots);
    G.use(G.sparks, { ...u, mode: 0, t: 0, at: [0, 0, 0] });
    gl.drawArrays(gl.POINTS, 0, Math.min(900, 260 + b.dia * 8 | 0));
  }
  gl.bindVertexArray(null);
}

/** A soft dark patch under text that would otherwise sit on bright gas. */
export function drawShade(list, zoom) {
  const { dpr } = V, z = dpr * zoom;
  let on = false;
  for (const b of list) for (const g of b.lb) {
    if (g.dk < .02 || !b.p) continue;
    if (!on) { onTop(); gl.blendFunc(gl.ZERO, gl.SRC_COLOR); gl.enable(gl.SCISSOR_TEST); on = true; }
    const x = b.p.x * dpr + g.x * z, y = gl.canvas.height - (b.p.y * dpr + g.y * z), w = (g.w / 2 + 2) * z, h = 9 * z, m = 34 * z;
    gl.scissor(x - w - m, y - h - m, (w + m) * 2, (h + m) * 2);
    G.use(G.dark, { rect: [x, y, w, h], a: g.dk * .80 * Math.min(1, b.op * 1.4) * g.s, dp: z });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  if (on) gl.disable(gl.SCISSOR_TEST);
}

/* ---------- galaxies ---------- */

export function drawGalaxies(list, o) {
  if (o.galaxy < .02) return;
  onTop(); gl.blendFunc(gl.ONE, gl.ONE);
  const u = space();
  for (const s of list) {
    s.pos = at(s.r, s.a - .05 * Math.sin(V.time * .1)); s.p = project(s.pos);
    if (!s.p) continue;
    s.shapes ??= [G.shape(s.stars, 4), G.shape(s.gas, 4)];
    const q = { ...u, C: s.pos, U: s.U, V: s.W, N: s.N, rg: s.R * mix(.55, 1, easeOut(o.galaxy)), turn: -V.time * .05 - (1 - o.galaxy) * 1.2, dp: V.dpr * o.zoom, op: o.galaxy * o.dim, col: s.col };
    gl.bindVertexArray(s.shapes[1]); G.use(G.galaxy, { ...q, soft: 1 }); gl.drawArrays(gl.POINTS, 0, s.gas.length / 4);
    gl.bindVertexArray(s.shapes[0]); G.use(G.galaxy, { ...q, soft: 0 }); gl.drawArrays(gl.POINTS, 0, s.count);
  }
  gl.bindVertexArray(null);
}
