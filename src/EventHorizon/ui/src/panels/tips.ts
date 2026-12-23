import { call } from '../bridge';
import type { Body } from '../model';
import { S } from '../state';
import { $, V, live } from '../space/stage';
import { locked, sky } from '../space/bodies';
import { asking } from './ask';
import { viewing } from './viewer';

/* Four short tips for the first time. Each one points at the real thing, and they come once. */

const TIPS: [string, string][] = [
  ['Every planet is something on your drive', 'The larger it is, the more space it takes. Click one to see what it is, and whether it is safe to delete.'],
  ['Closer to the hole means older', 'The nearer an orbit is, the longer its planets have gone unchanged.'],
  ['Drag a planet into the hole to delete it', 'It waits in the Recycle Bin, so you can undo it straight away or restore it later.'],
  ['Several at once', 'Hold Ctrl and click planets, or draw a box around them. Right-click one for everything else you can do.'],
];
let at = 0, shown = -1;

export const tipsShown = () => shown >= 0;
export function startTips() { at = 0; S.tips = true; }
export function endTips() { S.tips = false; void call('tipsDone'); }
export function nextTip() { if (++at >= TIPS.length) endTips(); }
export function lastTip() { at = Math.max(0, at - 1); }

/** The planets a tip is about: the largest one for the first, and three that could be chosen for the last. */
function about(n: number): Body[] {
  const l = sky.shown.filter(b => b.st === 'ok' && !b.w.group && b.p && !b.p.hid).sort((a, b) => b.w.bytes - a.w.bytes);
  return n === 0 ? l.slice(0, 1) : n === 3 ? l.filter(b => !locked(b)).slice(0, 3) : [];
}

export function tipTick() {
  const quiet = S.sec !== 'overview' || S.view !== 'orbit' || S.sel || S.folder || S.pick.size || live.intro || live.drag || live.falls.length || asking() || viewing() || !S.data || S.data.worlds.length < 3 || S.data.key === 'arriving' || !!live.menu;
  const n = S.tips && !quiet ? at : -1;
  if (n === shown) return;
  shown = n;
  live.tip = n;
  live.tipOn = n >= 0 ? about(n) : [];
  const e = $('#tips');
  e.classList.toggle('on', n >= 0);
  if (n < 0) return;
  e.classList.toggle('high', V.W < 1000);
  e.innerHTML = `<b>${TIPS[n][0]}</b><p>${TIPS[n][1]}</p><div><span aria-label="Tip ${n + 1} of ${TIPS.length}">${TIPS.map((_, i) => `<i class="${i === n ? 'on' : ''}"></i>`).join('')}</span><button data-do="tipsEnd">${n === TIPS.length - 1 ? '' : 'Skip'}</button>${n ? '<button data-do="tipsBack">Back</button>' : ''}<button class="go" data-do="tipsNext">${n === TIPS.length - 1 ? 'Done' : 'Next'}</button></div>`;
}
