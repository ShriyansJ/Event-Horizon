import { at, clamp, mix, step, turn } from '@app/math';
import { BIN_ORBIT } from '@app/model';
import { V, cam, eye, hole, project } from './stage.js';
import { drive, named } from './data.js';

/* "Your turn": the one part of the film that doesn't follow from the scroll position. Here the visitor picks up a planet and throws it in.
   Each planet that is not simply in its orbit has a b.play that says what is happening to it:
   hand: it is held. fly: it was thrown and is on its way to the hole. back: it swings back to its orbit. fall: it is falling in. bin: it waits as an ember in the closest orbit. out: it comes back out.
   How much of that shows is multiplied by how far the chapter is on screen, so in every other chapter the film looks as if nobody had touched it. */

const $ = s => document.querySelector(s), things = n => n === 1 ? '1 thing' : n + ' things';
const DROP = 'Drop here to delete', LET_GO = 'Let go to delete<small>It waits in the Recycle Bin</small>', ASKS = 'Let go to delete<small>The app would ask you first</small>';

/** What can't be thrown in, as in the app: under the hole, and as a whole sentence. */
const refusal = ({ name, cat, group }) => group ? ['Open it and choose from inside', 'In the app you open it first, and choose what goes.']
  : name === 'Windows' ? ['Windows needs this', 'This is Windows itself, so it stays.']
  : cat === 0 || cat === 2 ? ['It has its own uninstaller', `${name} is an installed program, so it goes through its own uninstaller.`] : null;

/** film: { site, scroller, reduced, few(), fall, wind, flare }. Returns what the film calls: see the end. */
export function startPlay(film) {
  const { site, scroller, reduced, flare } = film, sum = $('#play-sum'), about = $('#play-about'), back = $('#play-back'), said = $('#play-said'), list = $('#play-list'), first = named('Holiday films');
  let held = null, id = -1, rect = null, mouse = null, focus = null, tried = false, live = false, open = false;
  let crowd = 0, glow = 0, cue = null, cueK = 0, cueFor = 0, total = 0, count = 0, now = 0;

  /* ---------- the hand ---------- */

  const place = e => { rect ??= site.getBoundingClientRect(); return { x: e.clientX - rect.left, y: e.clientY - rect.top }; };
  /** The planet at a place on the screen. room: how far beside it still counts. */
  function under({ x, y }, room) {
    let best = null, least = 0;
    for (const b of drive) {
      if (!b.p || !b.drawn || b.op < .3 || b.clear < .5 || b.play && b.play.st !== 'back') continue;
      const d = Math.hypot(x - b.p.x, y - b.p.y) - Math.max(b.dia * b.k / 2 + room, room * 2.4);
      if (d < least) { least = d; best = b; }
    }
    return best;
  }
  const own = t => t.closest?.('a, button, input, select, textarea, summary');
  function down(e) {
    if (held) return;
    rect = null;
    if (!e.isPrimary || e.button || own(e.target)) return;
    const p = place(e), touch = e.pointerType === 'touch', b = under(p, touch ? 11 : 7);
    if (!b) return;
    held = b; id = e.pointerId; tried = true; cueFor = 0;
    // a finger covers what it holds, so the planet floats a little above it
    b.play = { st: 'hand', no: refusal(b.w), x: b.p.x, y: b.p.y, tx: p.x, ty: p.y, lx: p.x, ly: p.y, gx: b.p.x - p.x, gy: b.p.y - p.y, up: touch ? 30 : 0, vx: 0, vy: 0, e: 0, n: 0, near: false, touch };
    try { scroller.setPointerCapture(id); } catch { /* the pointer has gone already */ }
    site.classList.add('play-held');
  }
  function move(e) {
    if (e.pointerType !== 'touch') { if (!mouse) rect = null; mouse = place(e); mouse.off = !scroller.contains(e.target) || !!own(e.target); }
    if (!held || e.pointerId !== id) return;
    // the button was let go where the page couldn't see it
    if (e.pointerType === 'mouse' && !e.buttons && e.type === 'pointermove') return letGo(false);
    const p = place(e), m = held.play; m.tx = p.x; m.ty = p.y;
  }
  const up = e => { if (held && e.pointerId === id) { move(e); letGo(true); } }, lost = e => { if (held && e.pointerId === id) letGo(false); };
  const stop = e => { if (held && e.cancelable) e.preventDefault(); }, drop = () => letGo(false), left = () => { mouse = null; }, key = e => { if (e.key === 'Escape') letGo(false); };
  /** The page listens to the hand only while this chapter is on screen. Touching a planet doesn't scroll, touching anything else does. */
  function listen(on) {
    open = on;
    const f = on ? 'addEventListener' : 'removeEventListener';
    scroller[f]('pointerdown', down); scroller[f]('lostpointercapture', lost); scroller[f]('pointerleave', left); scroller[f]('mousedown', stop); scroller[f]('dragstart', stop);
    for (const n of ['touchstart', 'touchmove']) scroller[f](n, stop, { passive: false });
    window[f]('pointermove', move); window[f]('pointercancel', lost); window[f]('blur', drop); window[f]('keydown', key);
    // before the letting go of the capture is heard, which would count as losing the planet
    window[f]('pointerup', up, true);
    if (!on) { letGo(false); mouse = null; }
  }

  /** thrown: it may go in, if it is over the hole or on its way there. */
  function letGo(thrown) {
    if (!held) return;
    const b = held, m = b.play, [hx, hy, hs] = hole();
    held = null; id = -1; site.classList.remove('play-held');
    if (!thrown) return swing(b);
    if (m.near) return arrive(b);
    const dx = hx - m.x, dy = hy - m.y, l = Math.hypot(dx, dy) || 1, v = Math.hypot(m.vx, m.vy), ahead = v ? (dx * m.vx + dy * m.vy) / v : 0;
    if (v > V.H * .5 && ahead > 0 && Math.sqrt(Math.max(0, l * l - ahead * ahead)) < hs * 1.9 && v * .5 > l - hs * 1.5) { m.st = 'fly'; m.t = 0; } else swing(b);
  }
  /** Back to its orbit, carrying on in the direction it was moving. */
  function swing(b, vx = b.play.vx, vy = b.play.vy) {
    const m = b.play, h = project(b.pos), most = V.H * 1.5, v = Math.hypot(vx, vy), k = v > most ? most / v : 1;
    if (reduced || !h) { b.play = null; return; }
    Object.assign(m, { st: 'back', t: 0, x: m.x - h.x, y: m.y - h.y, vx: vx * k, vy: vy * k, h0: b.heat, z0: b.size, p0: b.pull });
  }
  /** It has reached the hole. */
  function arrive(b) {
    const m = b.play;
    if (m.no) {
      const [hx, hy] = hole(), l = Math.hypot(m.x - hx, m.y - hy) || 1;
      cue = [false, `Not from here<small>${m.no[0]}</small>`]; cueFor = 3.4; tell(m.no[1]);
      return swing(b, (m.x - hx) / l * V.H * 1.3, (m.y - hy) / l * V.H * 1.3);
    }
    // the place in space right under where it is on the screen, from where it winds on in
    const { P, X, Y, Z } = eye, x = (m.x - V.W / 2) * 2 / V.H - cam.sx, y = (V.H / 2 - m.y) * 2 / V.H - cam.sy, v = [0, 1, 2].map(i => Z[i] * cam.F + X[i] * x + Y[i] * y), t = -P[1] / (v[1] || -1e-3), qx = P[0] + v[0] * t, qz = P[2] + v[2] * t;
    const r0 = t > 0 ? clamp(Math.hypot(qx, qz), 3.6, 6.4) : 4.2, a0 = t > 0 ? Math.atan2(qz, qx) : 1.5708 - cam.az, s = project(at(r0, a0)) ?? m;
    sink(b, { r0, a0, y: 0, h0: b.heat, p0: .85 }, 2.1, m.x - s.x, m.y - s.y, b.size);
  }
  function sink(b, q, d, x = 0, y = 0, z0 = 1) {
    q.K = film.wind(q.a0, cam.az);
    b.play = { st: reduced ? 'bin' : 'fall', t: 0, d, q, x, y, z0, f: 0, got: false };
    if (reduced) got(b);
  }

  /* ---------- the same without a hand ----------
     One stop for the Tab key, and from there the arrow keys go round the planets. Whoever gets here from another chapter is brought to this one by nav.js. */

  let wish = null;
  const pick = e => { for (const q of buttons) q.e.tabIndex = q.e === e ? 0 : -1; };
  list.addEventListener('keydown', e => {
    const l = buttons.filter(q => !q.li.hidden).map(q => q.e), i = l.indexOf(document.activeElement), to = { ArrowRight: i + 1, ArrowLeft: i - 1 }[e.key];
    if (to === undefined || i < 0) return;
    e.preventDefault(); const n = l[(to + l.length) % l.length]; pick(n); n.focus({ preventScroll: true });
  });

  const buttons = drive.map(b => {
    const li = document.createElement('li'), e = document.createElement('button');
    e.type = 'button'; e.tabIndex = b === first ? 0 : -1; li.append(e); list.append(li);
    e.addEventListener('focus', () => { if (e.matches(':focus-visible')) focus = b; }); e.addEventListener('blur', () => { if (focus === b) focus = null; });
    e.addEventListener('click', () => {
      const m = b.play;
      // the film is still on its way here
      if (!open) { wish = e; return; }
      tried = true;
      if (m && (m.st === 'fall' || m.st === 'bin')) return putBack([b]);
      if (m && m.st !== 'back' || !b.p) return;
      const no = refusal(b.w);
      if (!no) return sink(b, { r0: b.r, a0: Math.atan2(b.pos[2], b.pos[0]), y: 0 }, 2.6);
      b.play = { st: 'fly', no, t: 0, x: b.p.x, y: b.p.y, vx: 0, vy: 0, e: 0, n: 0 };
      if (reduced) arrive(b);
    });
    return { b, li, e };
  });
  const isIn = b => b.play?.st === 'fall' || b.play?.st === 'bin';
  function relabel() {
    const few = film.few();
    for (const { b, li, e } of buttons) { li.hidden = few && !(b.turn ?? b.few); e.textContent = isIn(b) ? `Take ${b.w.name} back out` : `Throw in ${b.w.name}, ${b.gb.toFixed(1)} GB`; }
  }
  // said again when it is the same thing twice
  const tell = t => { said.textContent = said.textContent === t ? t + '\u00a0' : t; };
  function recount() {
    const l = drive.filter(b => b.play?.got);
    total = l.reduce((s, b) => s + b.gb, 0); count = l.length;
    about.textContent = count ? `${things(count)} in the Recycle Bin` : 'thrown in so far';
    back.disabled = !count;
    relabel();
  }
  function got(b) { b.play.got = true; recount(); tell(`${b.w.name} went to the Recycle Bin. ${things(count)} so far, ${total.toFixed(1)} GB.`); }
  function putBack(l) {
    const all = l.length > 1 || count <= 1, wait = clamp(.9 / l.length, .06, .16);
    l.forEach((b, i) => { b.play = reduced ? null : { st: 'out', t: -i * wait, f: b.play.f || 0 }; });
    recount();
    tell(all ? 'Everything is back in its orbit.' : `${l[0].w.name} is back in its orbit.`);
  }
  back.addEventListener('click', e => { putBack(drive.filter(isIn)); if (!e.detail) buttons.find(q => !q.e.tabIndex).e.focus({ preventScroll: true }); });
  relabel();

  /* ---------- once a frame ---------- */

  /** It waits as an ember in the closest orbit. The further the chapter goes, the more it is a planet in its own orbit again. */
  function ember(b, o, pos, f, here) {
    const k = step(0, .6, here);
    b.fall = null; b.pull = null; b.heat = 0; b.pos = at(mix(b.r, BIN_ORBIT, here), Math.atan2(pos[2], pos[0]));
    b.ember = here; b.size = mix(1, .72, here); b.op = o * mix(1, .8 * f, k); b.shown = o * (1 - k); b.quiet = k > .4;
  }
  function carry(b, m, dt, hx, hy, hs) {
    dt = Math.max(dt, .001);
    m.e = Math.min(1, m.e + dt * 6);
    if (m.st === 'hand') {
      const w = Math.min(1, dt * 22), s = Math.min(1, dt * 16);
      m.vx += ((m.tx - m.lx) / dt - m.vx) * s; m.vy += ((m.ty - m.ly) / dt - m.vy) * s; m.lx = m.tx; m.ly = m.ty;
      m.gx *= 1 - w; m.gy += (-m.up - m.gy) * w;
      m.x = m.tx + m.gx; m.y = m.ty + m.gy;
    } else {
      // it bends towards the hole, faster and faster
      const dx = hx - m.x, dy = hy - m.y, l = Math.hypot(dx, dy) || 1, v = Math.hypot(m.vx, m.vy), k = Math.min(1, dt * 7 + m.t), go = clamp(v * (1 + dt * 2), V.H * .8, V.H * 3);
      const ux = mix(v ? m.vx / v : 0, dx / l, k), uy = mix(v ? m.vy / v : 0, dy / l, k), u = Math.hypot(ux, uy) || 1, far = Math.min(go * dt, Math.max(0, l - hs * 1.05));
      m.t += dt; m.vx = ux / u * go; m.vy = uy / u * go; m.x += ux / u * far; m.y += uy / u * far;
    }
    const dx = hx - m.x, dy = hy - m.y, l = Math.hypot(dx, dy) || 1;
    m.near = l < hs * (m.touch ? 1.5 : 1.32);
    // what can't go in is pushed away, however hard it is pulled
    if (m.no && m.st === 'hand') {
      const r = hs * 2, s = l < r ? r - (r - l) * .34 : l, to = Math.atan2(-dy, -dx);
      // it stays on the side it came from, also when the hand goes straight across the hole
      m.at = m.at === undefined || l > r ? to : m.at + turn(m.at, to) * Math.min(1, dt * 14 * l / r);
      m.x = hx + Math.cos(m.at) * s; m.y = hy + Math.sin(m.at) * s;
      m.low = Math.abs(m.x - hx) < 130 ? m.y + b.dia * b.k / 2 + 12 : 0;
    }
    const n = m.no ? 0 : step(hs * 3, hs * .75, l);
    b.size = mix(1.04, .68, n); b.pull = [dx / l, -dy / l, n * .85]; b.heat = n * .34; b.quiet = n > .35; b.front = 1; b.mark = 'hot'; b.op = b.shown = 1;
    if (m.st === 'fly' && (m.near || m.t > 1.2)) arrive(b);
    return m.no ? 0 : mix(.45, 1.5, step(hs * 2.4, hs * 1.2, l)) * m.e;
  }

  return {
    /** Moves whatever the visitor has moved, after the film has put every planet in its place. here: 1 while the chapter is on screen, 0 in any other. Returns the words for under the hole. */
    step(dt, here) {
      if (here <= 0) {
        if (!live) return null;
        live = false; if (open) listen(false);
        for (const b of drive) { b.play = null; b.warm = 0; }
        crowd = glow = cueK = cueFor = now = 0; cue = null; tried = false; site.classList.remove('play-hot'); said.textContent = ''; recount(); sum.textContent = '0.0';
        return null;
      }
      live = true;
      if (open !== here > .6) listen(!open);
      if (open && wish) { const e = wish; wish = null; e.click(); }
      const [hx, hy, hs] = hole(), over = held || !open ? null : focus ?? (mouse && !mouse.off ? under(mouse, 7) : null), ease = k => Math.min(1, dt * k);
      let ring = 0;
      crowd += ((held ? 1 : 0) - crowd) * ease(8);
      for (const b of drive) {
        const m = b.play, o = b.op;
        b.warm = (b.warm || 0) + ((b === over || b === held ? 1 : 0) - (b.warm || 0)) * ease(12); b.hot = b.warm;
        if (b === over) b.mark = 'hot';
        // the one the words speak of is marked until something has been picked up, and is the first to find a place for its name
        if (b === first && !tried && here > .9) { b.hot = Math.max(b.hot, .02); if (!over) b.mark = 'hot'; }
        if (b !== held) { const k = 1 - .4 * crowd; b.op *= k; b.shown *= k; }
        if (!m) continue;
        if (m.st === 'hand' || m.st === 'fly') { ring = Math.max(ring, carry(b, m, dt, hx, hy, hs)); continue; }
        m.t += dt;
        if (m.st === 'back') {
          const k = Math.exp(-6 * m.t);
          b.heat = m.h0 * k; b.size = mix(1, m.z0, k); if (m.p0) b.pull = [m.p0[0], m.p0[1], m.p0[2] * k];
          b.front = m.t < .3 ? 1 : 0;
          if (m.t > 1.3) b.play = null;
        } else if (m.st === 'fall') {
          const s = m.t / m.d, pos = b.pos;
          if (s >= .94 && !m.got || here <= .6 && !m.got) got(b);
          film.fall(b, m.q, s); b.op *= step(.6, .95, here); b.size = mix(m.z0, .62, step(0, .6, s));
          if (s > 1.2) { m.f = Math.min(1, m.f + dt * 2.5); ember(b, o, pos, m.f, here); }
          if (s > 1.6 || here <= .6) m.st = 'bin';
        } else if (m.st === 'bin') { m.f = Math.min(1, m.f + dt * 2.5); ember(b, o, b.pos, m.f, here); }
        else if (m.t < 0) ember(b, o, b.pos, m.f, here);
        else {
          // out of the hole again, still glowing, and round to where it was
          const e = Math.max(clamp(m.t / 1.45, 0, 1), 1 - here), x = 1 - Math.pow(1 - e, 3.2), a = Math.atan2(b.pos[2], b.pos[0]);
          b.pos = at(mix(2.7, b.r, x), a + 2.3 * (1 - x)); b.heat = .72 * (1 - step(.05, .6, e)); b.op = o * step(0, .1, e); b.shown = o * step(.52, .8, e); b.quiet = e < .5;
          ring = Math.max(ring, 1.1 * (1 - step(.1, .6, e)));
          if (e >= 1) b.play = null;
        }
      }
      glow += (ring - glow) * ease(9); flare.ring = Math.max(flare.ring, glow * step(.6, 1, here));
      const hot = !!over && over !== focus; if (hot !== site.classList.contains('play-hot')) site.classList.toggle('play-hot', hot);
      if (total !== now) { now = Math.abs(total - now) < .06 || reduced ? total : now + (total - now) * ease(7); sum.textContent = now.toFixed(1); }
      if (held) { const m = held.play; cue = m.no ? m.near ? [false, `Not from here<small>${m.no[0]}</small>`, m.low] : [false, DROP] : [m.near, m.near ? held.w.name === 'Temporary files' ? ASKS : LET_GO : DROP]; }
      cueFor = Math.max(0, cueFor - dt);
      cueK = clamp(cueK + (held || cueFor ? 1 : -1) * dt * 6, 0, 1);
      return cueK > 0 && cue ? [cueK * step(.6, 1, here), ...cue] : null;
    },
    /** Something held is wherever the hand is, whatever its place in space. */
    seat(b) {
      const m = b.play, p = b.p, s = clamp(p.s, .7, 1.42);
      if (m.st === 'hand' || m.st === 'fly') { p.x = m.x; p.y = m.y; p.hid = 0; p.z = 1; p.s = mix(s, 1.1, m.e); }
      else if (m.st === 'back') { const k = Math.exp(-7 * m.t); p.x += (m.x + (m.vx + 7 * m.x) * m.t) * k; p.y += (m.y + (m.vy + 7 * m.y) * m.t) * k; p.s = mix(s, 1.1, k); if (m.t < .4) p.hid = 0; }
      else if (m.st === 'fall') { const k = Math.pow(clamp(1 - m.t / m.d * 1.6, 0, 1), 2); p.x += m.x * k; p.y += m.y * k; p.s = mix(s, 1.1, k); }
    },
    resize() { rect = null; relabel(); },
  };
}
