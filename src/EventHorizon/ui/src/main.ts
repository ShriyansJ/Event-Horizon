import './icons';
import { call, on } from './bridge';
import type { DriveCard, Settings, World } from './model';
import { S, letter } from './state';
import { esc } from './format';
import { isOut, welcome } from './update';
import { $, V, cam, live } from './space/stage';
import { gpu } from './space/gpu';
import { fitWindow, pace, skipIntro, start, ticks } from './space/loop';
import { relabel, sky } from './space/bodies';
import { hooks } from './space/motion';
import { arriving, begin, facts, go, toDrive, toSection, refit, refreshScreen, reload } from './app';
import { drawChrome, drawScan, roll } from './panels/chrome';
import { drawPanel } from './panels/panel';
import { toast } from './panels/ask';
import { startTips, tipTick } from './panels/tips';
import { briefTick } from './panels/brief';
import { lookBar } from './panels/more';
import { rumble } from './sound';
import './panels/search';
import './input';

/* Where it all starts. */

interface Start { settings: Settings; drives: DriveCard[]; drive?: string; version: string; newest?: string; installed: boolean; tips: boolean; about?: string }

/** A quiet look at the drives when the app opens, unless that has just been done. */
const STALE_MINUTES = 10;

on<{ drive: string; files: number; folders: number; bytes: number; at: string; first: boolean }>('scan', s => {
  S.scan = { ...s, at: s.at ?? S.scan?.at ?? s.drive };
  S.compare = null;
  drawScan();
});
on<{ drive: string; worlds: World[] }>('worlds', w => { if (w.drive === S.drive) arriving(w.worlds); });
on<{ drive: string; how: string; text?: string; partial: boolean }>('scanned', async s => {
  if (S.scan?.drive === s.drive) S.scan = null;
  if (s.how === 'failed') toast(`${letter(s.drive)} could not be scanned. ${esc(s.text ?? '')}`, 9000);
  await reload();
});
on<{ done: number; total: number }>('compare', c => { S.compare = c; drawScan(); });
on<{ how: string }>('compared', async () => { S.compare = null; drawScan(); if (S.sec === 'dup' || S.sec === 'well') await reload(); else await facts(); drawPanel(); });
on('drives', () => void reload());
on<{ maximized: boolean }>('window', w => { S.maximized = w.maximized; drawChrome(); });

on<{ done: number; total: number }>('look', l => { const fresh = !S.look; S.look = l; drawScan(); if (fresh && S.sec === 'similar') drawPanel(); lookBar(); });
on<{ how: string; text?: string }>('looked', async l => {
  S.look = null;
  drawScan();
  if (l.how === 'failed') toast(`The photos could not be looked at. ${esc(l.text ?? '')}`, 9000);
  if (S.sec === 'similar') await reload();
  else if (l.how !== 'failed' && l.how !== 'cancelled') toast('Your photos have been looked at.<button data-do="section" data-arg="similar">See similar photos</button>', 12000);
  drawPanel();
});
/** A warning about a drive leads to what can be done about it. */
const help = (drive: string) => { skipIntro(); if (drive !== S.drive && S.drives.some(d => d.root === drive)) toDrive(drive); toSection('well'); };
on<{ drive: string }>('go', g => help(g.drive));

hooks.swallowed = () => void call<DriveCard[]>('drives').then(d => { S.drives = d; drawChrome(); });
ticks.push(roll, tipTick, briefTick);
setInterval(() => { drawScan(); }, 30_000);

/** At most once a day, however often this is called. A new version is mentioned once, and after that it only shows beside Settings. */
async function newer() {
  const { newest } = await call<{ newest?: string }>('update');
  S.newest = newest ?? '';
  drawChrome();
  if (!newest || S.fetch || localStorage.getItem('told') === newest) return;
  // one thing at a time: the first tips come before any news
  if (S.tips) { setTimeout(() => void newer().catch(() => { /* no news is not a problem */ }), 5000); return; }
  localStorage.setItem('told', newest);
  toast(isOut(newest), 15000);
}
setInterval(() => void newer(), 3_600_000);

let resized = 0;
new ResizeObserver(() => { fitWindow(); refreshScreen(); clearTimeout(resized); resized = window.setTimeout(() => void refit(), 250); }).observe($('#stage'));
document.fonts.ready.then(relabel);

async function open() {
  const s = await call<Start>('start');
  S.settings = s.settings;
  S.drives = s.drives;
  S.version = s.version;
  S.newest = s.newest ?? '';
  S.installed = s.installed;
  if (s.tips) startTips();
  S.drive = s.drives.find(d => d.root === s.drive)?.root ?? s.drives.find(d => d.system)?.root ?? s.drives[0]?.root ?? '';
  fitWindow();
  if (!gpu) toast('This PC cannot draw the black hole. Everything else works.', 9000);
  await document.fonts.ready;
  await begin();
  start();
  void facts();
  if (s.about) help(s.about);
  setTimeout(welcome, 2600);
  setTimeout(() => void newer().catch(() => { /* no news is not a problem */ }), 7000);
  // what the last scan found is on the screen already; look again behind it, once the opening is over
  setTimeout(() => void call('refresh', { minutes: STALE_MINUTES, drive: S.drive }), S.drives.some(d => d.scannedUtc) ? 3500 : 600);
}
void open().catch((e: Error) => { document.body.classList.add('broken'); toast(esc(e.message), 1e9); });

/** For the checks that drive the real app. */
Object.assign(window, { EH: { S, V, cam, live, sky, pace, skip: skipIntro, rumble, go } });
