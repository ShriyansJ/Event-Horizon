import { call } from './bridge';
import type { Answers, Body, Brief, Detail, DriveCard, Facts, HistoryPage, Shots, View, World } from './model';
import { S, card } from './state';
import type { Plan } from './model';
import { ticking } from './pick';
import { frameWorlds, timeView } from './time';
import { type How, addGuest, bodyFor, bodyOf, dropGuest, show, sky } from './space/bodies';
import { $, V, cam, live } from './space/stage';
import { makeGalaxies } from './space/galaxies';
import { openUp, skipIntro } from './space/loop';
import { drawChrome } from './panels/chrome';
import { drawPanel } from './panels/panel';
import { drawExplorer, leaveExplorer } from './panels/explorer';
import { drawTreemap, forgetMap, leaveTreemap } from './panels/treemap';
import { toast } from './panels/ask';
import { esc } from './format';

/* Going from one place to another, and keeping what is on the screen true. */

type Change = Partial<Pick<typeof S, 'drive' | 'sec' | 'view' | 'cat' | 'folder' | 'skip' | 'query' | 'literal'>> & { sel?: Body | null };

/** The way in, so that going back returns to exactly where it was. */
const trail: { folder: string | null; skip: number[]; through: Body }[] = [];

let asked = 0, here = '';
/** My Storage, Settings and the history are panels over the overview. */
export const overOverview = () => S.sec === 'storage' || S.sec === 'settings' || S.sec === 'history';
const asSection = () => overOverview() ? 'overview' : S.sec;
/** Which set of planets belongs to the place we are. */
const scene = () => S.sec === 'search' ? ['search', S.query, ...S.literal].join('|') : [S.drive, asSection(), S.cat, S.folder, S.skip.join(), S.sec === 'grew' ? S.since : '', most()].join('|');
/** Where the person is. A choice belongs to a place, and is let go on the way out, so nothing is ever chosen out of sight. */
const place = () => [S.drive, S.sec, S.view, S.cat, S.folder, S.skip.join(), S.query].join('|');
/** How many planets there is room for: fewer when a panel takes part of a small window. */
function most() { const free = V.W - (S.sec === 'overview' ? 0 : 396); return free < 560 ? 7 : free < 900 ? 11 : 17; }

export function refreshScreen() {
  drawChrome();
  drawPanel();
  if (S.view !== 'explorer') leaveExplorer();
  if (S.view !== 'treemap') leaveTreemap();
  if (S.view === 'explorer') void drawExplorer(); else if (S.view === 'treemap') void drawTreemap();
}

export async function go(change: Change, how?: How) {
  skipIntro();
  const had = S.sel, sec = S.sec, was = place();
  if (change.sec === 'history' && sec !== 'history') void call<HistoryPage>('cleaned').then(h => { S.cleaned = h; drawPanel(); }).catch((e: Error) => toast(e.message));
  Object.assign(S, change);
  S.hover = null;
  if (S.sel !== had) S.detail = null;
  if (place() !== was && !(S.sec === sec && ticking())) S.pick.clear();
  if (S.sec !== sec) S.plan = null;
  if (sec === 'search' && S.sec !== sec) $<HTMLInputElement>('#q').value = '';
  // the person's own zoom is put aside while a planet fills the view, and comes back after
  if (!had && S.sel) { cam.keep = [cam.uz, cam.ux, cam.uy]; cam.uz = 1; cam.ux = cam.uy = 0; }
  else if (had && !S.sel && cam.keep) { [cam.uz, cam.ux, cam.uy] = cam.keep; cam.keep = null; }
  if (change.view || change.sec) { cam.uz = 1; cam.uaz = cam.uel = cam.ux = cam.uy = 0; cam.keep = null; }
  if (S.guest && S.sel?.w !== S.guest) letGuestGo();
  if (S.view === 'orbit' && scene() !== here) {
    drawChrome();
    await load(how ?? { k: 'swap' });
  }
  refreshScreen();
}

/** Asks for the planets of this place and puts them in the picture. */
async function load(how: How) {
  const my = ++asked, want = scene();
  let v: View;
  try { v = S.sec === 'search' ? await searchView() : S.sec === 'time' ? await timeView(most()) : await call<View>('view', { drive: S.drive, section: asSection(), cat: S.cat, folder: S.folder, skip: S.skip.at(-1) ?? 0, most: most(), since: S.sec === 'grew' ? S.since : '' }); if (S.sec === 'well' && S.plan) S.plan.data = await planFor(S.plan.goal, S.plan.from); }
  catch (e) { toast((e as Error).message); return; }
  if (my !== asked || S.view !== 'orbit') return;
  const last = S.data;
  S.data = v;
  here = want;
  if (S.guest && !v.worlds.some(w => w.key === S.guest!.key)) v.worlds.push(S.guest);
  show(v.worlds, v.bin, v.key, how, S.sec === 'time' ? frameWorlds.top : 0);
  // the same place drawn again: what was chosen stays chosen, unless it is gone
  if (S.sel && !sky.shown.includes(S.sel)) { S.sel = null; S.detail = null; }
  if (last?.key === v.key) for (const k of S.pick.keys()) if (!everything(v).some(w => w.key === k)) S.pick.delete(k);
}
/** The window has another size now, which may have room for more planets, or fewer. */
export async function refit() {
  if (!here || S.view !== 'orbit' || live.drag?.b || scene() === here) return;
  await load({ k: 'live' });
  refreshScreen();
}
const everything = (v: View): World[] => [...v.worlds, ...v.rows, ...v.bundles.flatMap(b => b.items), ...(S.plan?.data.tiers.flatMap(b => b.items) ?? [])];

/** What has been freed since it was asked for counts towards the goal. */
const planFor = (goal: number, from: number) => call<Plan>('plan', { drive: S.drive, goal: Math.max(0, goal - Math.max(0, (card()?.free ?? 0) - from)) });
/** Makes a list that would free this much, and ticks it. 0 goes back to choosing by hand. */
export async function freeUp(goal: number) {
  if (S.sec !== 'well') await go({ sec: 'well', view: 'orbit', sel: null, cat: null, folder: null, skip: [] });
  S.pick.clear();
  S.plan = null;
  if (goal > 0) {
    const from = card()?.free ?? 0;
    try {
      const data = await planFor(goal, from), all = new Map(data.tiers.flatMap(t => t.items).map(w => [w.key, w]));
      if (S.sec !== 'well') return;
      S.plan = { goal, from, data };
      for (const k of data.chosen) { const w = all.get(k); if (w) S.pick.set(k, w); }
    } catch (e) { toast((e as Error).message); }
  }
  refreshScreen();
}
export function compareWith(since: string) { S.since = since; void go({}); }

async function searchView(): Promise<View> {
  const a = S.found = await call<Answers>('search', { text: S.query, literal: S.literal, most: 120 });
  const rows = [...a.hits], orbit = [...rows].sort((x, y) => y.bytes - x.bytes).filter(w => w.bytes > 0).slice(0, most());
  return { drive: S.drive, section: 'search', key: 'search:' + S.query, worlds: orbit, bytes: a.bytes, count: a.count, bin: [], rows, bundles: [], crumbs: [], links: [], compared: true };
}

let busy = 0, missed = false;
export const isBusy = () => busy > 0;
/** While files are being changed the picture waits for the result, so that nothing flickers back and forth. */
export async function whileBusy<T>(f: () => Promise<T>): Promise<T> {
  busy++;
  try { return await f(); } finally { if (--busy === 0 && missed) void reload(); }
}

/** Something changed underneath: look at everything again, without moving the person anywhere. */
export async function reload(how: How = { k: 'live' }) {
  if (busy) { missed = true; return; }
  missed = false;
  S.drives = await call<DriveCard[]>('drives');
  if (!card()) { S.drive = S.drives.find(d => d.system)?.root ?? S.drives[0]?.root ?? ''; S.folder = null; S.skip = []; trail.length = 0; }
  if (S.view === 'orbit') await load(how); else here = '';
  makeGalaxies();
  // the list and the treemap keep what they were given, so they are asked for again
  forgetMap();
  refreshScreen();
  if (S.view === 'explorer') void drawExplorer(true);
  if (S.sel && !S.sel.w.group) void describe(S.sel);
  if (S.sec === 'history') { S.cleaned = await call<HistoryPage>('cleaned'); drawPanel(); }
  await facts();
}
export async function facts() {
  const drive = S.drive, f = await call<Facts>('facts', { drive });
  if (drive !== S.drive) return;
  S.facts = f;
  drawChrome();
  const b = await call<Brief>('brief', { drive });
  if (drive !== S.drive) return;
  S.brief = b;
  if (S.sec === 'storage') drawPanel();
}

/* ---------- one planet ---------- */

async function describe(b: Body) {
  try {
    const d = await call<Detail>('describe', { key: b.w.key });
    if (S.sel !== b) return;
    S.detail = d;
    drawPanel();
    if (!d.world.folder || d.missing || d.world.lock === 'windows' || S.shots?.key === b.w.key) return;
    const l = await call<Shots>('shots', { path: b.w.key });
    if (S.sel !== b) return;
    S.shots = { ...l, key: b.w.key };
    if (l.count) drawPanel();
  } catch (e) { if (S.sel === b) { S.detail = null; toast((e as Error).message); } }
}

export function select(b: Body) {
  // the past is for looking at: a click goes to the thing itself, as it is now
  if (S.sec === 'time') { if (b.w.group) return; if (b.w.key.startsWith('gone:')) { toast(`${esc(b.w.name)} is no longer there.`); return; } return void reveal(b.w); }
  if (b.w.group) return openGroup(b);
  if (b.st === 'bin') return void go({ sec: 'bin', view: 'orbit', sel: null, cat: null, folder: null, skip: [] });
  if (!ticking()) S.pick.clear();
  void go({ sel: b });
  void describe(b);
}

/** Something from a list. When it is not in the picture it is brought there. */
export async function selectWorld(w: World) {
  if (w.group) { const b = bodyFor(w.key); if (b) openGroup(b); return; }
  if (w.key.startsWith('bin:') || w.key.startsWith('gone:')) return;
  if (S.view !== 'orbit') { select(bodyOf(w)); return; }
  const b = bodyOf(w), already = sky.shown.includes(b);
  if (!already) { letGuestGo(); S.guest = w; addGuest(w); S.data?.worlds.push(w); }
  select(b);
}
function letGuestGo() {
  const w = S.guest;
  S.guest = null;
  if (!w) return;
  if (S.data) S.data.worlds = S.data.worlds.filter(o => o !== w);
  const b = bodyFor(w.key);
  if (b && S.sel !== b) dropGuest(b);
}

/** Straight to a file, wherever it is, from the overview of its drive. */
export async function reveal(w: World) {
  const drive = w.key.slice(0, 3).toUpperCase();
  if (drive !== S.drive) { S.drive = drive; S.facts = null; S.brief = null; makeGalaxies(); void facts(); }
  trail.length = 0;
  await go({ sec: 'overview', view: S.view === 'explorer' ? 'orbit' : S.view, cat: null, folder: null, skip: [], sel: null });
  await selectWorld(w);
}

/* ---------- in, out, and across ---------- */

function openGroup(b: Body) {
  if (b.w.key === '~bin') return void go({ sec: 'bin', sel: null, cat: null, folder: null, skip: [] });
  const n = +b.w.key.split(':')[1];
  if (!n) return;
  trail.push({ folder: S.folder, skip: [...S.skip], through: b });
  void go({ skip: [...S.skip, n], sel: null }, { k: 'in', b });
}
export function enter(b: Body) {
  if (b.w.group) return openGroup(b);
  if (!b.w.folder || b.w.key.startsWith('~') || b.st === 'bin') return;
  trail.push({ folder: S.folder, skip: [...S.skip], through: b });
  void go({ folder: b.w.key, skip: [], sel: null }, sky.shown.includes(b) ? { k: 'in', b } : { k: 'swap' });
}
/** Straight to a folder by its path. */
export function visit(path: string | null) {
  trail.length = 0;
  void go({ folder: path && path.length > 3 ? path : null, skip: [], sel: null }, { k: 'swap' });
}
export const canGoUp = () => S.folder !== null || S.skip.length > 0;
export function up() {
  const t = trail.pop();
  if (t) return void go({ folder: t.folder, skip: t.skip, sel: null }, { k: 'out', b: t.through });
  if (S.skip.length) return void go({ skip: S.skip.slice(0, -1), sel: null }, { k: 'out' });
  if (!S.folder) return;
  const p = S.folder.replace(/\\[^\\]+$/, ''), b = bodyFor(S.folder);
  void go({ folder: p.length > 2 ? p : null, sel: null }, { k: 'out', b });
}

export function toDrive(root: string) {
  if (root === S.drive) return void go({ sec: 'storage', view: 'orbit', sel: null, cat: null, folder: null, skip: [] });
  S.plan = null;
  S.since = '';
  const dir = S.drives.findIndex(d => d.root === root) > S.drives.findIndex(d => d.root === S.drive) ? 1 : -1;
  S.pick.clear();
  S.facts = null;
  S.brief = null;
  trail.length = 0;
  S.drive = root;
  void call('set', { drive: root });
  makeGalaxies();
  void go({ sel: null, cat: null, folder: null, skip: [], ...(S.sec === 'search' ? { sec: 'overview' as const } : {}) }, { k: 'drive', dir });
  void facts();
}

export function toSection(sec: typeof S.sec) {
  trail.length = 0;
  void go({ sec, view: 'orbit', sel: null, cat: null, folder: null, skip: [] });
}
export function toMode(view: typeof S.view) {
  if (view === S.view) return;
  // the galaxy and the treemap are pictures of the whole drive, so they start from the top
  const whole = view === 'galaxy' || view === 'treemap';
  if (whole) trail.length = 0;
  live.dive = null;
  void go({ view, sec: 'overview', cat: null, skip: [], ...(whole ? { folder: null, sel: null } : { sel: view === 'explorer' ? null : S.sel }) });
}
export function toCategory(cat: number | null, how?: How) {
  trail.length = 0;
  void go({ view: 'orbit', cat, folder: null, skip: [], sel: null, sec: S.sec === 'storage' ? 'storage' : 'overview' }, how);
}
export function toSearch(query: string, literal: string[]) {
  trail.length = 0;
  void go({ sec: 'search', view: 'orbit', query, literal, sel: null, cat: null, folder: null, skip: [] });
}

/** The planets found so far, while a drive is being read for the first time. */
export function arriving(worlds: World[]) {
  if (S.view !== 'orbit' || S.sec === 'search' || S.folder || S.skip.length || S.cat !== null || live.drag?.b) return;
  S.data = { drive: S.drive, section: S.sec, key: 'arriving', worlds, bytes: 0, count: 0, bin: S.data?.bin ?? [], rows: [], bundles: [], crumbs: [], links: [], compared: false };
  here = '';
  show(worlds, S.data.bin, 'arriving', { k: 'live' });
  if (S.sel && !sky.shown.includes(S.sel)) S.sel = null;
  drawChrome();
}

export async function begin() {
  await load({ k: 'none' });
  makeGalaxies();
  refreshScreen();
  openUp();
}
