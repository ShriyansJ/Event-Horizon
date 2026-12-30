/* How finely the film is drawn. Only a card that can't keep up gets a coarser picture, and it never goes to and fro. */

const STEPS = [1, .75, .56], LOOK = 90, SLOW = 24, MOST = 6e6;
let at = 0, sum = 0, n = 0, before = 0, done = false;

/** The pixels for each pixel of the page. Four times as many as on an ordinary screen looks no better in a glowing cloud, so there is a most. */
export const fineness = (W, H, dpr) => Math.max(.5, dpr * Math.min(1, Math.sqrt(MOST / (W * H * dpr * dpr))) * STEPS[at]);

/** Told how many milliseconds went by since the last refresh of the screen. True when the fineness has changed. */
export function keepUp(ms) {
  // a long pause is another window or another program, not a slow picture
  if (done || ms > 250) return false;
  sum += Math.min(ms, 80);
  if (++n < LOOK) return false;
  const mean = sum / n;
  sum = n = 0;
  // drawing less made no difference, so something else sets the speed, such as a laptop that saves its battery: back to the finer one, for good
  if (before && mean > before * .88) { at--; before = 0; done = true; return true; }
  before = 0;
  if (mean < SLOW) return false;
  if (at === STEPS.length - 1) { done = true; return false; }
  before = mean; at++;
  return true;
}
export const coarse = () => at > 0;
