import { type V3, cross, norm } from '../math';
import { $, V } from './stage';
import * as Sh from './shaders';

/* The graphics card: programs, shapes and pictures kept there. Everything is prepared once, when the app opens. */

export const screen = $<HTMLCanvasElement>('#gl');
export const overlay = $<HTMLCanvasElement>('#ov');
export const ink = overlay.getContext('2d')!;
const context = screen.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
/** Only used where a picture is drawn, and never when `gpu` is null. */
export const gl = context as WebGL2RenderingContext;

type Value = number | readonly number[] | Float32Array;
export interface Program { p: WebGLProgram; readonly u: Record<string, WebGLUniformLocation | null> }
export interface Target { f: WebGLFramebuffer; t: WebGLTexture; w: number; h: number }
export interface Shape { a: WebGLVertexArrayObject; b: WebGLBuffer }

const parallel = context?.getExtension('KHR_parallel_shader_compile');
const programs: Program[] = [];

function program(fragment: string, vertex: string = Sh.VS): Program {
  const p = gl.createProgram();
  for (const [t, s] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const h = gl.createShader(t)!;
    gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(p, h);
  }
  gl.bindAttribLocation(p, 0, 'p');
  gl.linkProgram(p);
  let u: Record<string, WebGLUniformLocation | null> | null = null;
  const made: Program = {
    p,
    // asked for on first use, so that the driver can build all of them side by side
    get u() {
      if (u) return u;
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) console.error(gl.getProgramInfoLog(p), ...gl.getAttachedShaders(p)!.map(h => gl.getShaderInfoLog(h)));
      u = {};
      const n: number = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
      for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i)!.name; u[a.replace('[0]', '')] = gl.getUniformLocation(p, a); }
      if (u.lat) { gl.useProgram(p); gl.uniform1i(u.lat, 3); }
      return u;
    },
  };
  programs.push(made);
  return made;
}

export function shape(data: Float32Array, n: number): Shape {
  const a = gl.createVertexArray(), b = gl.createBuffer();
  gl.bindVertexArray(a);
  gl.bindBuffer(gl.ARRAY_BUFFER, b);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, n, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  return { a, b };
}
export const forget = (s?: Shape) => { if (s) { gl.deleteVertexArray(s.a); gl.deleteBuffer(s.b); } };

export function target(w: number, h: number, format: number = gl.RGBA16F): Target {
  w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h));
  const f = gl.createFramebuffer(), t = gl.createTexture();
  gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texStorage2D(gl.TEXTURE_2D, format === gl.RG8 ? 13 : 1, format, w, h);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  return { f, t, w, h };
}
const drop = (x: Target | null) => { if (x) { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.f); } };

const spread = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
const many = (n: number, f: (i: number) => number[]) => new Float32Array(Array.from({ length: n }, (_, i) => f(i)).flat());

const STARS = 4200;
function sky(): Float32Array {
  // two in five lie along a faint band, the way our own galaxy crosses the night
  const pole = norm([.42, .86, .3]), u = norm(cross(pole, [0, 0, 1])), q = cross(pole, u);
  return many(STARS, i => {
    let v: V3;
    const a = Math.random() * 6.2832;
    if (i % 5 < 2) { const h = spread() * .54; v = norm([0, 1, 2].map(j => u[j] * Math.cos(a) + q[j] * Math.sin(a) + pole[j] * h) as V3); }
    else { const y = Math.random() * 2 - 1, s = Math.sqrt(1 - y * y); v = [s * Math.cos(a), y, s * Math.sin(a)]; }
    return [...v, .17 + .83 * Math.pow(Math.random(), 8)];
  });
}

function prepare() {
  // one small program for each of the seven surfaces: side by side they build many times faster than one that holds them all
  const each = (f: string, v?: string) => [0, 1, 2, 3, 4, 5, 6].map(k => program(f.replace('uniform float rad,kind,seed;', `uniform float rad,seed;const float kind=${k}.;`), v));
  const corner = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, corner);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  return {
    stars: shape(sky(), 4), starCount: STARS,
    ribbon: shape(many(1442, i => [(i >> 1) / 720, i % 2 * 2 - 1]), 2),
    dustDots: shape(many(150, () => [8 + Math.random() * 10, Math.random() * 6.283, (Math.random() - .5) * .8, 40 + (Math.random() * 90 | 0) + .08 + Math.random() * .32]), 4),
    sparkDots: shape(many(900, () => [spread() * .5, spread(), spread(), Math.random()]), 4),
    flash: shape(new Float32Array([1, 0, 0, 100.9]), 4),
    line: program(Sh.LF, Sh.LV), dust: program(Sh.DF, Sh.DV), galaxy: program(Sh.GF, Sh.GV), stream: program(Sh.RF, Sh.RV), sparks: program(Sh.KS, Sh.KV), tile: each(Sh.TF), copy: program(Sh.MF), dark: program(Sh.KF),
    fine: program(Sh.HOLE(4)), light: program(Sh.HOLE(1)), down: program(Sh.DOWN), blur: program(Sh.BLUR), finish: program(Sh.COMP), star: program(Sh.SF, Sh.SV), planet: each(Sh.PF, Sh.PV),
    gasBaker: program(Sh.GAS), noiseBaker: program(Sh.LAT),
    gas: null as Target | null, scene: null! as Target, quarter: null! as Target, a: null! as Target, b: null! as Target, c: null! as Target, d: null! as Target, map: null as Target | null,
    on: false,
  };
}

/** Null when this PC cannot draw the picture. Everything else in the app still works then. */
export const gpu = context?.getExtension('EXT_color_buffer_float') ? prepare() : null;

export const built = () => !parallel || programs.every(q => gl.getProgramParameter(q.p, parallel.COMPLETION_STATUS_KHR));

/** Draws the gas once, far finer than the screen, and a table of noise. After this they are only looked up. */
export function bake() {
  if (!gpu || gpu.on) return;
  gpu.on = true;
  gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST);
  const table = target(512, 512, gl.RGBA8);
  gl.viewport(0, 0, 512, 512);
  gl.useProgram(gpu.noiseBaker.p);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.activeTexture(gl.TEXTURE3);
  gl.bindTexture(gl.TEXTURE_2D, table.t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.activeTexture(gl.TEXTURE0);
  const g = gpu.gas = target(4096, 1024, gl.RG8);
  gl.viewport(0, 0, g.w, g.h);
  gl.useProgram(gpu.gasBaker.p);
  gl.uniform2f(gpu.gasBaker.u.R, g.w, g.h);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindTexture(gl.TEXTURE_2D, g.t);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
  if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(16, gl.getParameter(sharp.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
}

export function sizeTo(w: number, h: number, ratio: number) {
  V.W = w; V.H = h; V.dpr = ratio;
  for (const c of [screen, overlay]) { c.width = Math.round(w * ratio); c.height = Math.round(h * ratio); }
  if (!gpu) return;
  const [W, H] = [screen.width, screen.height];
  for (const t of [gpu.scene, gpu.quarter, gpu.a, gpu.b, gpu.c, gpu.d, gpu.map]) drop(t);
  gpu.map = null;
  gpu.scene = target(W, H);
  gpu.quarter = target(W / 4, H / 4);
  gpu.a = target(W / 8, H / 8); gpu.b = target(W / 8, H / 8);
  gpu.c = target(W / 24, H / 24); gpu.d = target(W / 24, H / 24);
}

export function use(p: Program, values: Record<string, Value>) {
  gl.useProgram(p.p);
  const u = p.u;
  for (const k in values) {
    const l = u[k], v = values[k];
    if (l == null) continue;
    if (typeof v === 'number') gl.uniform1f(l, v);
    else if (v instanceof Float32Array) gl.uniform4fv(l, v);
    else if (v.length === 2) gl.uniform2f(l, v[0], v[1]);
    else if (v.length === 3) gl.uniform3f(l, v[0], v[1], v[2]);
    else gl.uniform4f(l, v[0], v[1], v[2], v[3]);
  }
}
export function picture(p: Program, name: string, t: Target, slot: number) {
  gl.activeTexture(gl.TEXTURE0 + slot);
  gl.bindTexture(gl.TEXTURE_2D, t.t);
  gl.uniform1i(p.u[name], slot);
}
export function fill(t: Target | null) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.f : null);
  gl.viewport(0, 0, t ? t.w : screen.width, t ? t.h : screen.height);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

// after a driver update or sleep the graphics card can forget everything: starting the page again brings it all back
screen.addEventListener('webglcontextlost', e => { e.preventDefault(); setTimeout(() => location.reload(), 400); });
