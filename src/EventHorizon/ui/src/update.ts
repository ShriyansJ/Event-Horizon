import { call, on } from './bridge';
import { S } from './state';
import { $, V, hole, live } from './space/stage';
import { esc, say } from './format';
import { isBusy, refreshScreen, toSection } from './app';
import { asking, quiet, toast } from './panels/ask';

/* A newer version: telling of it, and replacing this one when the person says so. */

const part = () => S.fetch?.total ? S.fetch.done / S.fetch.total : 0;
const size = () => S.fetch?.total ? `${say(S.fetch.done)} of ${say(S.fetch.total)}` : 'Asking GitHub';

/** The hole with one orbit, which fills while something is on its way. */
const orbit = (p: number) => `<svg class="orbit" viewBox="0 0 44 44" aria-hidden="true"><circle class="way" cx="22" cy="22" r="18"/><circle class="gone" cx="22" cy="22" r="18" pathLength="100" style="stroke-dasharray:${p * 100} 101"/><circle class="ring" cx="22" cy="22" r="7.5"/><path d="M8.5 25.6 21 22.9 35.5 18.4 23 21.1Z"/><g style="transform:rotate(${p * 360}deg)"><circle class="moon" cx="22" cy="4" r="3"/></g></svg>`;
const news = (p: number, name: string, about: string, buttons = '') => `<div class="news">${orbit(p)}<div><b>${name}</b><small>${about}</small></div>${buttons ? `<span>${buttons}</span>` : ''}</div>`;
const more = '<button data-do="getUpdate" class="quiet">What’s new</button>', stop = '<button data-do="updateStop" class="quiet">Stop</button>';
/** A copy that was not installed cannot replace itself, so that one only leads to the page. */
const choice = () => S.installed ? more + '<button data-do="updateNow" class="btn">Update now</button>' : '<button data-do="getUpdate" class="btn">See what’s new</button>';

/** The message at the top. */
export const isOut = (v: string) => news(.125, `Event Horizon ${esc(v)}`, 'A new version is ready', choice());
const loading = () => news(part(), `Downloading ${esc(S.newest)}`, `<span class="fetched">${size()}</span>`, stop);

/** The first thing in Settings. */
export const updateCard = () => S.fetch?.closing ? news(1, `Installing ${esc(S.newest)}`, 'Closes now, and opens again by itself')
  : S.fetch ? loading()
  : news(.125, `Version ${esc(S.newest)} is ready`, S.installed ? 'The app closes, updates and opens again. Your settings stay.' : 'Read what is new and download it on GitHub', choice());

/** Every place that shows the download keeps up with it, and no other message is pushed away. */
function show() {
  if (!S.fetch || S.fetch.closing) return;
  if (!$('#toast').classList.contains('on') && S.sec !== 'settings') toast(loading(), 3_600_000);
  document.querySelectorAll<HTMLElement>('.fetched').forEach(e => { e.textContent = size(); });
  document.querySelectorAll('.fetched').forEach(e => {
    const o = e.closest('.news')!.querySelector('.orbit')!;
    o.querySelector<SVGElement>('.gone')!.style.strokeDasharray = `${part() * 100} 101`;
    o.querySelector('g')!.style.transform = `rotate(${part() * 360}deg)`;
  });
}
on<{ done: number; total: number }>('fetched', f => { if (S.fetch) { S.fetch = f; show(); } });

/** Everything steps back except the hole, so that the closing window does not come as a surprise. */
function leave(v: string) {
  toSection('overview');
  quiet();
  live.leaving = true;
  $('#app').classList.add('leaving');
  const e = document.createElement('div'), [, y, s] = hole();
  e.id = 'bye';
  e.innerHTML = `<b>Updating to ${esc(v)}</b><span>Back in a moment</span>`;
  e.style.top = Math.min(V.H - 90, y + s * 1.9 + 34) + 'px';
  $('#stage').append(e);
}
function stay() { live.leaving = false; $('#app').classList.remove('leaving'); $('#bye')?.remove(); }

const pause = (ms: number) => new Promise(r => setTimeout(r, ms));
let stopped = false;
export function stopUpdate() { stopped = true; void call('stopUpdate'); }
/** Closing waits for whatever must not be cut short: files on their way, a question, a planet in the hand. */
async function free() { while (!stopped && (isBusy() || asking() || live.drag)) await pause(200); return !stopped; }

/** One click for all of it: download, check, close, install, open again. */
export async function updateNow() {
  if (S.fetch) return;
  S.fetch = { done: 0, total: 0 };
  stopped = false;
  quiet();
  show();
  refreshScreen();
  let trouble = '';
  try {
    if (await call<boolean>('fetchUpdate') && await free()) {
      S.fetch.closing = true;
      leave(S.newest);
      await pause(2200);
      if (await free()) { await call('installUpdate'); return; }
    }
  } catch (e) { trouble = (e as Error).message; }
  stay();
  S.fetch = null;
  quiet();
  refreshScreen();
  if (trouble) toast(esc(trouble), 9000);
}

/** Said once, the first time a newer version opens. */
export function welcome() {
  const was = localStorage.getItem('version');
  localStorage.setItem('version', S.version);
  if (was && was !== S.version && !S.tips) toast(news(1, `You now have ${esc(S.version)}`, 'Event Horizon is up to date', more), 9000);
}
