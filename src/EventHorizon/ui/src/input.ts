import { call } from './bridge';
import type { Body } from './model';
import { S } from './state';
import { type V3, at, clamp } from './math';
import { esc, escPath, exact, plural, say, untouched } from './format';
import { $, LENS, V, cam, eye, hole, live, project } from './space/stage';
import { bodyAt, bodyFor, bodyOf, locked, relabel, seat, sky } from './space/bodies';
import { galaxies, placeOf, pointed } from './space/galaxies';
import { skipIntro } from './space/loop';
import { drawHint } from './space/overlay';
import { canGoUp, compareWith, enter, facts, freeUp, go, refreshScreen, reload, select, selectWorld, toCategory, toDrive, toMode, toSection, up, visit } from './app';
import { type Drop, across, change, emptyBin, first, keep, move, recycle, remove, restore, review, tell, undo, uninstall } from './actions';
import { chosen, refusal, split, ticking, toggle } from './pick';
import { closeMenu, menuKey, menuOpen, openMenu, runMenu } from './panels/menu';
import { endTips, lastTip, nextTip, startTips, tipsShown } from './panels/tips';
import type { Detail, HistoryPage, World } from './model';
import { ask, asking, settle, toast } from './panels/ask';
import { drawPanel, expand, goalOf, listed } from './panels/panel';
import { drawChrome } from './panels/chrome';
import { isFolder, lineAt, sortBy, stepLine, stretch } from './panels/explorer';
import { drawTime, nearest, spareLooks, stopPlaying } from './panels/more';
import { endBrief } from './panels/brief';
import { closeView, deleteShot, leaf, shown, tickShot, view, viewAround, viewKey, viewing } from './panels/viewer';
import { play, toFrame, whenMoved } from './time';
import { forgetMap, tileAt } from './panels/treemap';
import { isOut, stopUpdate, updateNow } from './update';
import { clearSearch, closeHits, focusSearch, openHit, searching, showResults, takeLiterally } from './panels/search';

/* The mouse and the keyboard. Every button says what it does with data-do, and this is the list of what that can be. */

const stage = $('#stage');
let moved = false;

/** What is under the pointer: a planet, a line, a tile, or something in the panel. */
function under(t: Element): World | undefined {
  if (S.sec === 'time' && !S.sel) return;
  const b = t.closest<HTMLElement>('.b'), k = t.closest<HTMLElement>('.item,.cell,#pin .row')?.dataset.key;
  if (b) return bodyAt(b.dataset.id)?.w;
  return k ? t.closest('.item') ? lineAt(k) : t.closest('.cell') ? tileAt(k) : listed(k) : undefined;
}

/** The last one that was chosen, where a stretch begins. */
let anchor = '';
/** With Ctrl held a click chooses, or takes back. With Shift it takes everything between, in the list. */
function choose(w: World, between: boolean) {
  // whatever is open on the right becomes the first one, as in File Explorer
  if (S.sel && !ticking()) { const open = S.sel.w; S.sel = null; S.detail = null; if (open.key !== w.key) toggle(open, true); anchor ||= open.key; void go({ sel: null }); }
  const run = between && anchor ? stretch(anchor, w.key) : [];
  let no: string | null = null;
  if (run.length > 1) for (const o of run) toggle(o, true); else { no = toggle(w); anchor = w.key; }
  if (no) toast(esc(no), 6000);
  refreshScreen();
}

const verbs: Record<string, (arg: string, el: HTMLElement) => void> = {
  section: a => toSection(a as typeof S.sec),
  mode: a => toMode(a as typeof S.view),
  drive: toDrive,
  category: a => toCategory(S.cat === +a && S.sec === 'storage' ? null : +a),
  visit: a => { if (a) visit(a); else if (S.cat !== null && !canGoUp()) toCategory(null); else visit(null); },
  back: () => S.sel ? go({ sel: null }) : toSection('overview'),
  pick: (_, el) => { const w = listed(el.dataset.key!); if (!w) return; if (/^.:\\\$recycle\.bin$/i.test(w.key)) toSection('bin'); else void selectWorld(w); },
  tile: (_, el) => { const w = tileAt(el.dataset.key!); if (w) void selectWorld(w); },
  line: (_, el) => { const w = lineAt(el.dataset.key!); if (w) void selectWorld(w); },
  inside: (_, el) => {
    const w = listed(el.dataset.key!), b = S.sel;
    if (!w || !b) return;
    // step into the folder first, so that the item is seen among its neighbours
    if (S.view === 'orbit' && !b.w.key.startsWith('~')) { enter(b); setTimeout(() => void selectWorld(w), 700); } else void selectWorld(w);
  },
  expand,
  sort: sortBy,
  hit: a => openHit(+a), results: showResults, literal: takeLiterally, unchip: takeLiterally,

  enter: () => { if (S.sel) enter(S.sel); },
  open: () => { if (S.sel) void tell('open', S.sel.w); },
  reveal: () => { if (S.sel) void tell('reveal', S.sel.w); },
  folder: () => { if (S.sel) void tell('open', { ...S.sel.w, key: S.sel.w.in }); },
  properties: () => { if (S.sel) void tell('properties', S.sel.w); },
  parent: () => { if (!S.sel) return; const w = S.sel.w; visit(w.in); },
  move: () => { if (S.sel) void move([S.sel.w]); },
  uninstall: () => { if (S.sel && S.detail?.uninstall) void uninstall(S.sel.w, S.detail.uninstall); },
  delete: () => { if (S.sel) void remove([S.sel.w]); },
  viewAround: () => { if (S.sel) void viewAround(S.sel.w); },
  viewShots: () => { if (S.shots) view(S.shots.items, 0, S.shots.count); },
  leafThrough: a => { const [g, i] = a.split(',').map(Number), b = S.data?.bundles[g]; if (b) view(b.items, i); },
  leaf: a => leaf(+a), closeView, tickShot, deleteShot: () => void deleteShot(),
  revealShot: () => void tell('reveal', shown()), openShot: () => void tell('open', shown()),

  lookAlike: () => { S.look = { done: 0, total: 0 }; void call('lookAlike'); refreshScreen(); },
  stopLooking: () => void call('stopLooking'),
  spareLooks: () => tickAll(spareLooks()),
  allMoves: () => tickAll(S.data?.bundles[0]?.items ?? []),
  across: () => void across(chosen()),
  uninstallThis: async (_, el) => {
    const w = listed(el.dataset.key!), d = w && await call<Detail>('describe', { key: w.key }).catch(() => null);
    if (w && d?.uninstall) void uninstall(w, d.uninstall); else if (w) toast(`${esc(w.name)} has no uninstaller that can be started from here.`);
  },
  forgetCleaned: async () => {
    if (!await ask({ title: 'Clear the history?', text: 'This only forgets what was written down. No file is touched.', yes: 'Clear it', no: 'Keep it' })) return;
    S.cleaned = await call<HistoryPage>('forgetCleaned');
    drawPanel();
  },
  play: () => play(), step: a => { play(false); toFrame(S.frame + +a); },
  briefEnd: endBrief,
  disc: a => void change({ disc: a }).then(() => drawPanel()),
  watchBelow: a => void change({ watchBelow: +a }).then(() => drawPanel()),

  review,
  goal: a => { if (a === 'ask') { void freeUp(0).then(() => $('#goalin')?.focus()); } else void freeUp(goalOf(a)); },
  since: a => compareWith(a),
  unpick: () => { S.pick.clear(); refreshScreen(); },
  pickMove: () => void move(chosen()),
  pickKeep: () => void keep(chosen(), true),
  keep: () => { if (S.sel) { const w = S.sel.w; void keep([w], !S.settings.keep.some(k => k.toLowerCase() === w.key.toLowerCase())); } },
  unkeep: a => void keep([{ key: a, name: a.split('\\').pop()! } as World], false),
  menu: a => runMenu(+a),
  getUpdate: () => void call('getUpdate'),
  updateNow: () => void updateNow(), updateStop: stopUpdate,
  lookForUpdate: async () => {
    if (S.fetch) return;
    toast('Asking GitHub…', 15000);
    const r = await call<{ reached: boolean; newest?: string }>('update', { now: true });
    S.newest = r.newest ?? '';
    refreshScreen();
    toast(!r.reached ? 'GitHub could not be reached. Check the internet connection and try again.' : r.newest ? isOut(r.newest) : 'This is the newest version.', 7000);
  },
  tipsNext: nextTip, tipsBack: lastTip, tipsEnd: endTips,
  tipsAgain: () => { startTips(); toSection('overview'); },
  all: a => { const b = S.data?.bundles.find(b => b.id === a); if (!b) return; const on = b.items.every(w => S.pick.has(w.key)); for (const w of b.items) if (on) S.pick.delete(w.key); else S.pick.set(w.key, w); picked(); },
  spare: () => tickAll((S.data?.bundles ?? []).flatMap(b => b.items.slice(1)).filter(w => !w.lock && !w.kept)),
  restore: (_, el) => { const w = listed(el.dataset.key!); if (w) void restore(w); },
  undo: () => void undo(),
  empty: () => void emptyBin(),
  cleanup: () => void call('windowsCleanup'),

  scan: a => void call('scan', { drive: a }),
  cancel: a => void call('cancel', { drive: a }),
  addSkip: () => void call<typeof S.settings>('addSkip').then(s => { const more = s.skip.length > S.settings.skip.length; S.settings = s; drawPanel(); if (more) toast('That folder is left out from the next scan on.'); }),
  removeSkip: a => void call<typeof S.settings>('removeSkip', { path: a }).then(s => { S.settings = s; drawPanel(); }),

  zoom: a => { cam.uz = +a ? clamp(cam.uz * +a, .3, 2.4) : 1; if (!+a) cam.uaz = cam.uel = cam.ux = cam.uy = 0; },
  window: a => void call('window', { do: a }),
  yes: () => settle(true), no: () => settle(false),
};
function picked() { drawPanel(); drawChrome(); }
/** Ticks exactly these, or nothing when they were ticked already. */
function tickAll(l: World[]) {
  const on = l.length > 0 && l.every(w => S.pick.has(w.key));
  S.pick.clear();
  if (!on) for (const w of l) S.pick.set(w.key, w);
  picked();
}

/* ---------- the chart of time travel: hold it and slide ---------- */

const pin = $('#pin');
const slide = (e: PointerEvent, chart: Element) => { const r = chart.getBoundingClientRect(), edge = r.width * 5 / 344; toFrame(nearest((e.clientX - r.left - edge) / (r.width - 2 * edge))); };
pin.addEventListener('pointerdown', e => { const c = (e.target as Element).closest('.trace'); if (!c || e.button) return; stopPlaying(); pin.setPointerCapture(e.pointerId); slide(e, c); });
pin.addEventListener('pointermove', e => { const c = pin.hasPointerCapture(e.pointerId) && pin.querySelector('.trace'); if (c) slide(e, c); });
pin.addEventListener('input', e => { const t = e.target as HTMLInputElement; if (t.dataset.frame !== undefined) { stopPlaying(); toFrame(+t.value); drawTime(); } });
whenMoved(drawChrome);

document.addEventListener('click', e => {
  const el = (e.target as Element).closest<HTMLElement>('[data-do],.b,[data-galaxy]');
  if (!(e.target as Element).closest('#find')) closeHits();
  // a box to tick has a meaning of its own, with or without a key held
  if ((e.ctrlKey || e.shiftKey) && !moved && !(e.target as Element).closest('label,#menu')) { const w = under(e.target as Element); if (w && (e.ctrlKey || S.view === 'explorer')) { e.preventDefault(); choose(w, e.shiftKey); return; } }
  if (!el) return;
  if (el.dataset.do !== undefined) { const f = verbs[el.dataset.do]; f?.(el.dataset.arg ?? '', el); return; }
  if (el.dataset.galaxy) { const g = galaxies[+el.dataset.galaxy]; pointed.at = null; toCategory(g.cat, { k: 'galaxy', pos: g.pos ?? placeOf(g) }); return; }
  const b = bodyAt(el.dataset.id);
  if (b && !moved) select(b);
});
document.addEventListener('dblclick', e => {
  if (e.ctrlKey || e.shiftKey) return;
  const t = e.target as Element, b = t.closest<HTMLElement>('.b'), line = t.closest<HTMLElement>('.item');
  if (b) { const w = bodyAt(b.dataset.id); if (w) enter(w); }
  else if (line) { const f = isFolder(line.dataset.key!); if (f) enter(f); else { const w = lineAt(line.dataset.key!); if (w) void tell('open', w); } }
  else if (t.closest('.cell')) { const w = tileAt(t.closest<HTMLElement>('.cell')!.dataset.key ?? ''); if (w?.folder) { S.view = 'orbit'; enter(bodyOf(w)); } }
});

document.addEventListener('change', async e => {
  const t = e.target as HTMLInputElement;
  if (t.dataset.tick !== undefined) {
    const w = listed(t.dataset.tick);
    if (!w) return;
    const no = toggle(w, t.checked);
    if (no) { t.checked = false; toast(esc(no)); return; }
    const key = t.dataset.tick;
    picked();
    document.querySelector<HTMLElement>(`[data-tick="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  } else if (t.dataset.set) {
    const k = t.dataset.set;
    await change({ [k]: t.checked });
    if (k === 'explorerUnits') { relabel(); forgetMap(); }
    if (k === 'updates') { S.newest = ''; if (t.checked) S.newest = (await call<{ newest?: string }>('update')).newest ?? ''; }
    if (k === 'showHidden') await reload();
    if (k === 'findDuplicates' && t.checked) void call('refresh', { minutes: 1e6, drive: S.drive });
    refreshScreen();
    void facts();
    document.querySelector<HTMLElement>(`[data-set="${k}"]`)?.focus({ preventScroll: true });
  }
});

/* ---------- pointing ---------- */

function hover(b: Body | null | undefined) {
  S.hover = b ?? null;
  if (!b) return;
  const w = b.w;
  $('#tip').innerHTML = `<b>${esc(w.name)}</b><span class="m">${w.group ? say(w.bytes) : exact(w.bytes)}</span><span>${w.group ? 'Open to see them' : `${w.folder ? `Folder with ${plural(w.files, 'file')}` : 'File'}, ${b.st === 'bin' ? 'in the Recycle Bin' : untouched(w.days).toLowerCase()}`}</span>${w.by !== undefined ? `<span>${w.by < 0 ? 'Lost' : 'Gained'} ${say(Math.abs(w.by))}</span>` : ''}${w.kept === 'yes' ? '<span>On your keep list</span>' : ''}${w.in ? `<span>${escPath(w.in)}</span>` : ''}`;
}
const bodies = $('#bodies');
// only a mouse that moves points at something: a planet that drifts under a still one is left alone
bodies.addEventListener('pointermove', e => {
  if (!e.movementX && !e.movementY || live.drag) return;
  const b = bodyAt((e.target as Element).closest<HTMLElement>('.b')?.dataset.id);
  if (b && b !== S.hover) hover(b);
});
bodies.addEventListener('pointerout', () => hover(null));
bodies.addEventListener('focusin', e => { const t = e.target as HTMLElement; if (t.matches('.keys :focus-visible')) hover(bodyAt(t.dataset.id)); });
bodies.addEventListener('focusout', () => hover(null));
$('#systems').addEventListener('pointerover', e => { const b = (e.target as Element).closest<HTMLElement>('[data-galaxy]'); pointed.at = b ? galaxies[+b.dataset.galaxy!] : null; });
$('#systems').addEventListener('pointerout', () => { pointed.at = null; });
$('#pin').addEventListener('pointerover', e => { const r = (e.target as Element).closest<HTMLElement>('.row[data-key]'); if (r && S.view === 'orbit') { const b = bodyFor(r.dataset.key!); hover(b && b.op > .05 ? b : null); } });
$('#pin').addEventListener('pointerleave', () => hover(null));

/* ---------- dragging: a planet into the hole, or the view around it ---------- */

stage.addEventListener('pointerdown', e => {
  moved = false;
  if (live.intro) skipIntro();
  const t = e.target as Element;
  if (t.closest('#panel,#top,#ctl,#flat,#ask,#toast,#win,#menu,#tips,#brief,#view,#picks,#empty button,#read button') || e.button === 1) return;
  const el = e.button === 0 && S.view === 'orbit' ? t.closest<HTMLElement>('.b') : null, b = el ? bodyAt(el.dataset.id) : undefined;
  live.drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, pan: e.button === 2 || e.shiftKey, onBody: !!t.closest('.b,.sys'), under: b?.st === 'ok' ? b : null, b: null, gx: 0, gy: 0, mx: 0, my: 0, no: false, near: false, crew: new Map() };
  if (e.ctrlKey && e.button === 0 && S.view === 'orbit' && !t.closest('.b,.sys')) lasso = { x: e.clientX, y: e.clientY };
});
/** A box drawn with Ctrl held, and where it began. */
let lasso: { x: number; y: number } | null = null;
function drawLasso(x: number, y: number) {
  const r = stage.getBoundingClientRect(), e = $('#lasso'), x0 = Math.min(x, lasso!.x) - r.left, y0 = Math.min(y, lasso!.y) - r.top, w = Math.abs(x - lasso!.x), h = Math.abs(y - lasso!.y);
  e.hidden = false;
  Object.assign(e.style, { left: x0 + 'px', top: y0 + 'px', width: w + 'px', height: h + 'px' });
  return (b: Body) => !!b.p && b.op > .1 && b.p.x > x0 && b.p.x < x0 + w && b.p.y > y0 && b.p.y < y0 + h;
}
function endLasso(x?: number, y?: number) {
  if (!lasso) return;
  if (x !== undefined && y !== undefined && moved) {
    const inside = drawLasso(x, y), l = sky.shown.filter(b => b.st === 'ok' && inside(b));
    if (S.sel) void go({ sel: null });
    for (const b of l) toggle(b.w, true);
    if (l.length && !S.pick.size) toast('None of those can be deleted from here.');
    refreshScreen();
  }
  lasso = null;
  $('#lasso').hidden = true;
}
/** The planets that come along when one of several chosen ones is picked up, each with a place of its own around it. */
function crewFor(b: Body) {
  const d = live.drag!, l = S.pick.size > 1 && S.pick.has(b.w.key) ? chosen().map(w => bodyFor(w.key)).filter((o): o is Body => !!o && o !== b && sky.shown.includes(o) && o.st === 'ok' && !!o.p) : [];
  l.forEach((o, i) => {
    const a = i * 2.4 + .6, r = (b.dia * b.k + 30) * .55 + 15 * Math.sqrt(i + 1), sx = Math.cos(a) * r * 1.25, sy = Math.sin(a) * r;
    d.crew.set(o, { gx: o.p!.x - b.p!.x - sx + d.gx, gy: o.p!.y - b.p!.y - sy + d.gy, sx, sy });
    o.back = null; o.fly = null;
  });
}
addEventListener('pointermove', e => {
  const d = live.drag;
  if (!d) return;
  if (!e.buttons) { cancelDrag(); return; }
  const dx = e.clientX - d.x, dy = e.clientY - d.y, r = stage.getBoundingClientRect();
  if (!moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 5) {
    moved = true;
    stage.classList.add('drag');
    if (d.under?.p) { const b = d.under; hover(null); d.gx = b.p!.x - (d.sx - r.left); d.gy = b.p!.y - (d.sy - r.top); d.no = locked(b); crewFor(b); d.b = b; b.back = null; b.fly = null; }
  }
  d.x = e.clientX; d.y = e.clientY; d.mx = e.clientX - r.left; d.my = e.clientY - r.top;
  if (moved && lasso) { drawLasso(e.clientX, e.clientY); return; }
  if (!moved || d.b || d.under) return;
  if (d.pan) { cam.ux += 2 * dx / V.H; cam.uy -= 2 * dy / V.H; }
  else { cam.uaz -= dx * .005; cam.uel = clamp(cam.uel + dy * .004, -.7, .95); }
});

/** Let go: over the hole it goes to the Recycle Bin, anywhere else it swings back. */
function letGo(drop: boolean) {
  const d = live.drag!, b = d.b!, p = b.p, home = project(seat(b)), all = [b, ...d.crew.keys()], several = d.crew.size > 0;
  live.drag = null;
  stage.classList.remove('drag');
  drawHint();
  if (!p) return;
  const swing = () => { for (const o of all) { const h = o === b ? home : project(seat(o)); if (h && o.p) o.back = { t: 0, x: o.p.x - h.x, y: o.p.y - h.y }; } };
  if (!drop || !d.near) return swing();
  if (d.no) { swing(); toast(esc(refusal(b.w) ?? 'Choose it in the list, and it goes from there.'), 7000); return; }
  // a list of ticks can hold more than the picture shows, and the bin can have too little room, so those are read through first
  if (several && (ticking() || chosen().some(w => w.care) || first(chosen()))) { swing(); review(); return; }
  if (!several && b.w.care) { swing(); void remove([b.w]); return; }
  // carry on from exactly where it was dropped
  const way = new Map(all.map((o, i) => [o, from(o, i)]));
  const [items, copies] = several ? split(chosen()) : [[b.w], []];
  void recycle(items, copies, false, o => way.get(o) ?? {});
}
/** Sets a planet down on the way into the hole, right under where it is on the screen. */
function from(b: Body, i: number): Drop & { wait: number } {
  const p = b.p!, { P, X, Y, Z } = eye, x = (p.x - V.W / 2) * 2 / V.H - cam.sx, y = (V.H / 2 - p.y) * 2 / V.H - cam.sy, v = [0, 1, 2].map(i => Z[i] * LENS + X[i] * x + Y[i] * y), t = -P[1] / (v[1] || -1e-3), q: V3 = [P[0] + v[0] * t, 0, P[2] + v[2] * t];
  b.pos = t > 0 ? at(clamp(Math.hypot(q[0], q[2]), 3.6, 6.4), Math.atan2(q[2], q[0])) : at(4.2, 1.5708 - cam.az);
  const s = project(b.pos) ?? p;
  return { dur: 2.1 + Math.min(i, 12) * .17, wait: 0, ox: p.x - s.x, oy: p.y - s.y, h0: b.heat, p0: b.pull };
}
function cancelDrag() { endLasso(); if (live.drag?.b) letGo(false); live.drag = null; stage.classList.remove('drag'); }
addEventListener('pointercancel', cancelDrag);
addEventListener('blur', cancelDrag);
addEventListener('pointerup', e => {
  const d = live.drag;
  if (!d) return;
  if (d.b) { letGo(true); return; }
  if (lasso) { endLasso(e.clientX, e.clientY); live.drag = null; stage.classList.remove('drag'); return; }
  if (!moved && !d.onBody && S.view === 'orbit' && e.button === 0) {
    const r = stage.getBoundingClientRect(), [hx, hy, hs] = hole();
    if (S.sel) void go({ sel: null });
    else if (S.pick.size && !ticking()) { S.pick.clear(); refreshScreen(); }
    else if (Math.hypot(e.clientX - r.left - hx, e.clientY - r.top - hy) < hs * 1.1 && S.sec !== 'well') toSection('well');
  }
  live.drag = null;
  stage.classList.remove('drag');
});
addEventListener('contextmenu', e => {
  e.preventDefault();
  // the right button also moves the view, and letting go of that is not a question
  if (moved || asking() || viewing() || live.drag?.b) return;
  const t = e.target as Element, w = t.closest('#menu') ? undefined : under(t);
  if (!w) return closeMenu();
  // the menu key has no pointer, so the menu opens beside what has the focus
  const r = t.getBoundingClientRect(), keyed = e.button !== 2 && !e.clientX && !e.clientY;
  hover(null);
  void openMenu(keyed ? r.x + 24 : e.clientX, keyed ? r.y + 24 : e.clientY, w);
});
addEventListener('dragstart', e => e.preventDefault());
stage.addEventListener('wheel', e => {
  if ((e.target as Element).closest('#panel,#flat.ex,#ask,#hits,#view')) return;
  e.preventDefault();
  if (live.intro) skipIntro();
  cam.uz = clamp(cam.uz * Math.exp(e.deltaY * .0011), .3, 2.4);
}, { passive: false });

/* ---------- keyboard ---------- */

const MODES = ['orbit', 'galaxy', 'explorer', 'treemap'] as const;
// what has the focus is only framed for somebody who gets around with the keyboard: Windows also hands out focus of its own accord
const keys = (on: boolean) => document.documentElement.classList.toggle('keys', on);
addEventListener('keydown', e => { if (!e.ctrlKey && !e.altKey && !e.metaKey && /^(Tab|Arrow.+|Home|End|Enter|Delete|ContextMenu|F10)$/.test(e.key)) keys(true); }, true);
addEventListener('pointerdown', () => keys(false), true);
addEventListener('keydown', e => {
  const typing = e.target instanceof Element && e.target.matches('input[type=text]');
  if (menuOpen()) { menuKey(e); return; }
  if (viewing() && !asking()) { viewKey(e); if (e.key !== 'Tab') return; trap(e, '#view button'); return; }
  if (typing && (e.target as Element).id === 'goalin') { if (e.key === 'Enter') { const n = goalOf((e.target as HTMLInputElement).value); if (n) void freeUp(n); } else if (e.key === 'Escape') (e.target as HTMLElement).blur(); return; }
  if (e.ctrlKey && (e.key.toLowerCase() === 'k' || e.key.toLowerCase() === 'f')) { e.preventDefault(); if (!asking()) focusSearch(); return; }
  if (e.key === 'F5') { e.preventDefault(); void call('scan', { drive: S.drive }); return; }
  if (live.intro && !e.ctrlKey && !e.altKey) { skipIntro(); return; }
  if (e.key === 'Escape') {
    if (live.drag?.b) letGo(false);
    else if (asking()) settle(false);
    else if (typing) { if ((e.target as HTMLInputElement).value) clearSearch(); else (e.target as HTMLElement).blur(); }
    else if (searching()) closeHits();
    else if (S.sel) { (document.activeElement as HTMLElement | null)?.blur(); void go({ sel: null }); }
    else if (S.plan) void freeUp(0);
    else if (S.pick.size && !ticking()) { S.pick.clear(); refreshScreen(); }
    else if (tipsShown()) endTips();
    else if (canGoUp()) up();
    else if (S.sec !== 'overview' || S.cat !== null || S.view !== 'orbit') { S.view = 'orbit'; toSection('overview'); }
    return;
  }
  if (asking()) { trap(e); return; }
  if (typing || e.ctrlKey || e.metaKey || e.altKey && e.key !== 'ArrowUp' && e.key !== 'ArrowLeft') return;
  if (e.key === 'Delete' && !S.sel && S.pick.size) review();
  else if (e.key === 'Delete' && S.sel && S.detail && S.detail.guard !== 'no' && !S.detail.uninstall) void remove([S.sel.w]);
  else if (e.key === 'Backspace' || e.altKey) { e.preventDefault(); if (canGoUp()) up(); }
  else if (S.view === 'explorer' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); stepLine(e.key === 'ArrowDown' ? 1 : -1); }
  else if (S.view === 'explorer' && e.key === 'Enter' && (e.target as HTMLElement).dataset.key && S.sel?.w.key === (e.target as HTMLElement).dataset.key) { const f = isFolder(S.sel!.w.key); if (f) { e.preventDefault(); enter(f); } }
  else if ('1234'.includes(e.key) && e.key.length === 1) toMode(MODES[+e.key - 1]);
});
/** Tab stays inside a question until it is answered. */
function trap(e: KeyboardEvent, inside = '#ask button') {
  if (e.key !== 'Tab') return;
  const l = [...document.querySelectorAll<HTMLElement>(inside)];
  if (!l.length) return;
  e.preventDefault();
  l[(l.indexOf(document.activeElement as HTMLElement) + (e.shiftKey ? -1 : 1) + l.length) % l.length].focus();
}
