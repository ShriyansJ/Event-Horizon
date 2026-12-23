import { mix, step } from '../math';
import { S, calm, reduced } from '../state';
import { ticking } from '../pick';
import { toneTick } from './tone';
import { $, V, cam, live, measurePanel, moveCamera } from './stage';
import { bake, built, gpu, sizeTo } from './gpu';
import { arrive, sky } from './bodies';
import { forgetFit, goal } from './aim';
import { moveBodies } from './motion';
import { drawHole, drawLines, drawMap, drawPlanets, drawShade, drawStreams, map, redraw } from './draw';
import { drawHint, drawOverlay, fade } from './overlay';

/* The heartbeat: one pass for every frame the screen shows. */

let sum = 0, frames = 0, late = 0;
export const pace = { ms: 0 };
export const ticks: ((dt: number) => void)[] = [];

function frame(now: number) {
  requestAnimationFrame(frame);
  if (document.hidden || gpu && !gpu.on && !built()) { V.last = now; return; }
  if (gpu && !gpu.on) { bake(); if (wantsIntro) begin(); }
  const raw = now - V.last;
  V.last = now;
  const dt = Math.min(.05, raw / 1000), { flare } = live, held = live.drag?.b ?? null;
  V.frame++;
  // looking at something holds everything still; pointing at it nearly does
  V.rate += ((S.sel || held || live.menu ? 0 : S.hover || S.pick.size && !ticking() ? .08 : 1) - V.rate) * Math.min(1, dt * 6);
  if (!calm()) { V.time += dt * .9; V.orbit += dt * V.rate; }
  live.boost += (1 - live.boost) * Math.min(1, dt * 1.1);
  const pull = held && live.drag && !live.drag.no ? live.drag.near ? 1.5 : .45 : live.tip === 2 ? .8 : 0;
  flare.ring += (pull - flare.ring) * Math.min(1, dt * (pull > flare.ring ? 7 : 1.7));
  if (flare.z > 0) { flare.a += 2.1 * Math.pow(flare.r, -1.5) * dt * .9; flare.z *= Math.exp(-dt * .62); flare.w += dt * .30; if (flare.z < .004) flare.z = 0; }
  if (live.dive && (live.dive.t += dt) > 1.5) live.dive = null;
  for (const q of live.bursts) q.t += dt;
  if (live.bursts.length) live.bursts = live.bursts.filter(q => q.t < 2.4);
  opening(dt);
  toneTick(dt);
  moveCamera(dt, goal());
  moveBodies(dt);
  for (const f of ticks) f(dt);
  fade(dt);
  if (S.view !== 'explorer') { drawHole(); drawMap(); drawShade(); drawLines(); drawStreams(); drawPlanets(); }
  drawOverlay(dt);
  drawHint();
  // a PC that keeps missing frames gets some of the work taken away
  if (raw < 250) { sum += raw; frames++; }
  if (frames === 40) { pace.ms = sum / 40; sum = frames = 0; late = pace.ms > 21 ? late + 1 : 0; if (late > 2) V.slow = true; }
}

/* ---------- opening: the ring, then the disc from the inside out, then the planets ---------- */

let wantsIntro = false;
const app = () => $('#app').classList;
export function openUp() { wantsIntro = true; if (!gpu || gpu.on) begin(); }
function begin() {
  wantsIntro = false;
  if (reduced || S.view !== 'orbit' || !gpu) { app().remove('intro'); return; }
  live.intro = { t: 0 };
  app().add('intro');
  Object.assign(cam, { az: -.62, el: .10, d: 74, ld: Math.log(74), sx: 0, sy: .02, v: {}, speed: 1.2 });
  live.front = 2.2; live.glow = 0; live.sky = 0;
  arrive(sky.shown, 1.55);
}
function opening(dt: number) {
  if (!live.intro) return;
  const t = live.intro.t += dt;
  live.sky = step(0, 1.1, t);
  live.glow = step(.25, 1.1, t) * (1 + 1.5 * Math.exp(-Math.pow((t - 1.05) / .35, 2)));
  live.front = t > 3.1 ? 99 : mix(2.3, 10, Math.pow(step(.75, 3.1, t), .85));
  if (t > 2.35) app().remove('intro');
  if (t > 4) live.intro = null;
}
/** Any click or key gets straight to work. */
export function skipIntro() {
  wantsIntro = false;
  app().remove('intro');
  if (!live.intro) return;
  live.intro = null; live.sky = live.glow = 1; live.front = 99;
  for (const b of sky.shown) if (b.fly) b.fly.t = Math.max(b.fly.t, b.fly.d * .55);
}

export function fitWindow() {
  const r = $('#stage').getBoundingClientRect();
  if (!r.width || !r.height) return;
  // land exactly on the screen's own pixels, or everything is a little blurred
  const d = Math.min(devicePixelRatio || 1, 2), px = (a: number, b: number) => (Math.round(b * d) - Math.round(a * d)) / d;
  sizeTo(px(r.left, r.right), px(r.top, r.bottom), d);
  measurePanel();
  forgetFit();
  redraw();
  map.old = true;
}

export function start() { requestAnimationFrame(t => { V.last = t; frame(t); }); }
