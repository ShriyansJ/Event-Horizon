import { cross, norm, random } from '@app/math';
import * as Sh from '@app/space/shaders';

/* The graphics card: the app's own shaders, prepared once. */

export function makeGpu(screen) {
  const gl = screen.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
  // without a graphics card of its own a computer would draw this far too slowly, so the page shows a picture instead
  const info = gl?.getExtension('WEBGL_debug_renderer_info'), card = gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : '';
  if (!gl || gl.isContextLost() || !(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')) || gl.getParameter(gl.MAX_TEXTURE_SIZE) < 4096 || /swiftshader|llvmpipe|softpipe|basic render/i.test(card)) return null;
  const parallel = gl.getExtension('KHR_parallel_shader_compile'), all = [];

  const program = (fragment, vertex = Sh.VS) => {
    const p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(p, h); }
    gl.bindAttribLocation(p, 0, 'p');
    gl.linkProgram(p);
    let u = null;
    const made = { p, get u() {
      if (u) return u;
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) console.error(gl.getProgramInfoLog(p), ...gl.getAttachedShaders(p).map(h => gl.getShaderInfoLog(h)));
      u = {};
      const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
      for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i).name; u[a.replace('[0]', '')] = gl.getUniformLocation(p, a); }
      if (u.lat) { gl.useProgram(p); gl.uniform1i(u.lat, 3); }
      return u;
    } };
    all.push(made);
    return made;
  };
  const shape = (data, n) => {
    const a = gl.createVertexArray(), b = gl.createBuffer();
    gl.bindVertexArray(a); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, n, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);
    return a;
  };
  const target = (w, h, format = gl.RGBA16F) => {
    w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h));
    const f = gl.createFramebuffer(), t = gl.createTexture();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, format === gl.RG8 ? 13 : 1, format, w, h);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { f, t, w, h };
  };

  // the same sky every time, with two stars in five along a faint band
  const rnd = random(7), spread = () => (rnd() + rnd() + rnd() - 1.5) / 1.5, many = (n, f) => new Float32Array(Array.from({ length: n }, (_, i) => f(i)).flat());
  const pole = norm([.42, .86, .3]), pu = norm(cross(pole, [0, 0, 1])), pq = cross(pole, pu), STARS = 4200;
  const sky = many(STARS, i => {
    const a = rnd() * 6.2832; let v;
    if (i % 5 < 2) { const h = spread() * .54; v = norm([0, 1, 2].map(j => pu[j] * Math.cos(a) + pq[j] * Math.sin(a) + pole[j] * h)); }
    else { const y = rnd() * 2 - 1, s = Math.sqrt(1 - y * y); v = [s * Math.cos(a), y, s * Math.sin(a)]; }
    return [...v, .17 + .83 * Math.pow(rnd(), 8)];
  });

  // the hole first, so that it is on the screen as early as possible; everything else is built beside it
  const g = { gl, STARS, gasBaker: program(Sh.GAS), noiseBaker: program(Sh.LAT), light: program(Sh.HOLE(1)), fine: program(Sh.HOLE(4)), down: program(Sh.DOWN), blur: program(Sh.BLUR), finish: program(Sh.COMP), star: program(Sh.SF, Sh.SV) };
  const hole = [...all];
  const each = (f, v) => [0, 1, 2, 3, 4, 5, 6].map(k => program(f.replace('uniform float rad,kind,seed;', `uniform float rad,seed;const float kind=${k}.;`), v));
  Object.assign(g, { line: program(Sh.LF, Sh.LV), dust: program(Sh.DF, Sh.DV), dark: program(Sh.KF), planet: each(Sh.PF, Sh.PV), stream: program(Sh.RF, Sh.RV), sparks: program(Sh.KS, Sh.KV), galaxy: program(Sh.GF, Sh.GV) });

  const corner = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, corner);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  Object.assign(g, {
    stars: shape(sky, 4), ribbon: shape(many(1442, i => [(i >> 1) / 720, i % 2 * 2 - 1]), 2),
    dustDots: shape(many(150, () => [8 + rnd() * 10, rnd() * 6.283, (rnd() - .5) * .8, 40 + (rnd() * 90 | 0) + .08 + rnd() * .32]), 4),
    sparkDots: shape(many(900, () => [spread() * .5, spread(), spread(), rnd()]), 4),
    shape,
  });

  const done = list => !parallel || list.every(q => gl.getProgramParameter(q.p, parallel.COMPLETION_STATUS_KHR));
  g.holeReady = () => done(hole); g.allReady = () => done(all);
  /** A shader this card can't make. Only worth asking once they are ready. */
  g.broken = every => { const bad = (every ? all : hole).find(q => !gl.getProgramParameter(q.p, gl.LINK_STATUS)); if (bad && !gl.isContextLost()) console.warn('The film needs a shader this graphics card can’t make', gl.getProgramInfoLog(bad.p)); return !!bad; };

  /** The gas is drawn once, far finer than the screen, and after that only looked up. */
  g.bake = () => {
    gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST);
    const table = target(512, 512, gl.RGBA8);
    gl.viewport(0, 0, 512, 512); gl.useProgram(g.noiseBaker.p); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, table.t);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    gl.activeTexture(gl.TEXTURE0);
    const t = g.gas = target(4096, 1024, gl.RG8);
    gl.viewport(0, 0, t.w, t.h); gl.useProgram(g.gasBaker.p); gl.uniform2f(g.gasBaker.u.R, t.w, t.h); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, t.t); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
    if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(16, gl.getParameter(sharp.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  };

  g.size = (W, H) => {
    for (const k of ['scene', 'quarter', 'a', 'b', 'c', 'd']) if (g[k]) { gl.deleteTexture(g[k].t); gl.deleteFramebuffer(g[k].f); }
    screen.width = W; screen.height = H;
    g.scene = target(W, H); g.quarter = target(W / 4, H / 4);
    g.a = target(W / 8, H / 8); g.b = target(W / 8, H / 8); g.c = target(W / 24, H / 24); g.d = target(W / 24, H / 24);
  };

  g.use = (p, values) => {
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
  };
  g.picture = (p, name, t, slot) => { gl.activeTexture(gl.TEXTURE0 + slot); gl.bindTexture(gl.TEXTURE_2D, t.t); gl.uniform1i(p.u[name], slot); };
  g.fill = t => { gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.f : null); gl.viewport(0, 0, t ? t.w : screen.width, t ? t.h : screen.height); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  return g;
}
