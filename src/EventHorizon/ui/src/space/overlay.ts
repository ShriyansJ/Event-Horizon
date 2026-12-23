import { type V3, at, mix } from '../math';
import { RINGS } from '../model';
import { S, reduced } from '../state';
import { $, V, cam, eye, glare, hole, live, panelWidth, project } from './stage';
import { ink, overlay } from './gpu';
import { bodyFor } from './bodies';
import { galaxies } from './galaxies';
import { drop, taken } from './motion';
import { plural, say } from '../format';
import { chosen, ticking, total } from '../pick';
import { first } from '../actions';
import { accent } from './tone';

/* What is written over the picture: the names of the orbits, the lines between identical files, the galaxies' names. */

const SPOTS = [.52, .3, .76, .06, -.2, -.44];
const shownAs = [0, 0, 0, 0], spot = [0, 0, 0, 0];
const widths: Record<string, number> = {};
let was = '', on = true;

export function fade(dt: number) {
  const k = reduced ? 1 : Math.min(1, dt * 3), to = (a: number, v: boolean) => Math.abs(+v - a) < .004 ? +v : a + (+v - a) * k;
  live.galaxy = to(live.galaxy, S.view === 'galaxy');
  live.orbits = to(live.orbits, S.view === 'orbit');
  live.map = to(live.map, S.view === 'treemap');
}

function along(r: number, a: number, s: string, alpha: number) {
  ink.globalAlpha = alpha;
  for (const ch of s) {
    const p = project(at(r, a)), q = project(at(r, a - .01));
    if (!p || !q) return;
    const dx = q.x - p.x, dy = q.y - p.y, run = Math.hypot(dx, dy) / .01;
    ink.save();
    ink.translate(p.x, p.y);
    ink.rotate(Math.atan2(dy, dx));
    ink.fillText(ch, 0, -7);
    ink.restore();
    a -= ((widths[ch] ??= ink.measureText(ch).width) + .3) / run;
  }
}

export function drawOverlay(dt: number) {
  const { W, H, dpr } = V, angle = (n: number, i: number) => 1.5708 - cam.az + SPOTS[n] - i * .012;
  // each orbit keeps its name in the clearest gap along the near side
  if (live.orbits > .02) RINGS.forEach(({ r }, i) => {
    const full = (n: number) => { const m = project(at(r, angle(n, i) - .055)); return !m || m.x < 60 || m.x > W - panelWidth() - 60 || glare(m.x - 38, m.y - 24, m.x + 38, m.y) || taken.some(q => q[0] < m.x + 48 && q[2] > m.x - 48 && q[1] < m.y + 14 && q[3] > m.y - 34); };
    if (shownAs[i] < .04 && full(spot[i])) { const n = SPOTS.findIndex((_, n) => !full(n)); if (n >= 0) spot[i] = n; }
    const t = S.sel || live.intro || live.leaving || live.drag?.b || S.sec === 'bin' || full(spot[i]) ? 0 : .9;
    shownAs[i] = Math.abs(t - shownAs[i]) < .01 ? t : shownAs[i] + (t - shownAs[i]) * Math.min(1, dt * (live.drag?.b ? 14 : 4));
  });

  const links: [number, number, number, number][] = [];
  if (live.orbits > .02 && (S.sec === 'dup' || S.sec === 'similar') && !S.folder && S.data) for (const [a, b] of S.data.links) {
    const p = bodyFor(a), q = bodyFor(b);
    if (p?.p && q?.p && p.st === 'ok' && q.st === 'ok' && !p.fall && !q.fall && p.op > .3 && q.op > .3) links.push([p.p.x, p.p.y, q.p.x, q.p.y]);
  }

  for (const s of galaxies) {
    const show = S.view === 'galaxy' && live.galaxy > .3 && !!s.p;
    if (s.on !== show) { s.on = show; s.el.style.visibility = show ? 'visible' : 'hidden'; }
    if (!show || !s.p) continue;
    let low = s.p.y + 18;
    for (let i = 0; i < 8; i++) { const a = i * .7854, e = project(s.pos.map((x, j) => x + s.R * .94 * (s.U[j] * Math.cos(a) + s.W[j] * Math.sin(a))) as V3); if (e) low = Math.max(low, e.y); }
    s.el.style.transform = `translate(${s.p.x.toFixed(1)}px,${(low + 2).toFixed(1)}px)`;
    s.el.style.opacity = (1 - .6 * s.off).toFixed(2);
  }

  const text = live.orbits > .02 && shownAs.some(a => a > .02);
  if (!text && !links.length) { if (on) { on = false; overlay.style.visibility = 'hidden'; } return; }
  const key = links.length ? '' : [...eye.P, ...eye.Z, cam.sx, cam.sy].map(x => x.toFixed(4)) + '|' + shownAs.map(x => x.toFixed(2)) + spot + live.tip + live.orbits.toFixed(2) + W + 'x' + H + document.fonts.status;
  if (key && key === was && on) return;
  was = key;
  if (!on) { on = true; overlay.style.visibility = ''; }
  ink.setTransform(dpr, 0, 0, dpr, 0, 0);
  ink.clearRect(0, 0, W, H);
  if (text) {
    ink.font = '13px Geist, "Segoe UI", sans-serif';
    ink.fillStyle = live.tip === 1 ? accent() : '#a3a3a8';
    ink.textAlign = 'left';
    RINGS.forEach(({ r, name }, i) => { if (shownAs[i] > .02) along(r, angle(spot[i], i), name, live.orbits * shownAs[i]); });
  }
  if (links.length) {
    ink.globalAlpha = live.orbits;
    ink.strokeStyle = 'rgba(143,180,230,.75)';
    ink.lineWidth = 1;
    ink.setLineDash([2, 5]);
    for (const [ax, ay, bx, by] of links) { ink.beginPath(); ink.moveTo(ax, ay); ink.quadraticCurveTo(mix(ax, bx, .5) - 70, mix(ay, by, .5) + 30, bx, by); ink.stroke(); }
    ink.setLineDash([]);
  }
  ink.globalAlpha = 1;
}

let said = '';
const TIP = 'Drop here to delete';
/** While something is being carried, the shadow itself says what will happen. */
export function drawHint() {
  const b = live.drag?.b, e = $('#drop');
  e.classList.toggle('on', !!b || live.tip === 2);
  if (!b || !live.drag) {
    drop.at = null;
    if (live.tip === 2) { const [x, y, s] = hole(); drop.at = [x, y + s * 1.5 + 12]; e.style.transform = `translate(${x.toFixed(1)}px,${drop.at[1].toFixed(1)}px) translate(-50%,0)`; e.classList.add('near'); if (said !== TIP) e.innerHTML = said = TIP; }
    return;
  }
  const [x, y, s] = hole(), { near, no, crew } = live.drag, n = crew.size ? chosen().length : 1;
  drop.at = [x, y + s * 1.5 + 12];
  const why = S.sec === 'time' ? 'This is how it was' : b.w.lock === 'windows' ? 'Windows needs this' : b.w.lock === 'program' ? 'It has its own uninstaller' : b.w.group ? 'Open it and choose from inside' : 'Windows expects to find it here';
  const t = no ? `Not from here<small>${why}</small>` : near ? n > 1 ? `Let go to delete ${plural(n, 'item')}<small>${ticking() || chosen().some(w => w.care) || first(chosen()) ? 'You will be asked first' : `${say(total(chosen()))}, to the Recycle Bin`}</small>` : b.w.care ? `Let go, and you will be asked first<small>${b.w.kept ? 'You wanted to keep this' : 'A program uses this'}</small>` : 'Let go to delete<small>It waits in the Recycle Bin</small>' : TIP;
  e.style.transform = `translate(${x.toFixed(1)}px,${drop.at[1].toFixed(1)}px) translate(-50%,0)`;
  e.classList.toggle('near', near && !no);
  if (t !== said) e.innerHTML = said = t;
}
