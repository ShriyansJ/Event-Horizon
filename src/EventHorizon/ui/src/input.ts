import { call } from './bridge';
import type { Body } from './model';
import { S } from './state';
import { type V3, at, clamp } from './math';
import { esc, escPath, exact, plural, say, untouched } from './format';
import { $, LENS, V, cam, eye, hole, live, project } from './space/stage';
import { bodyAt, bodyFor, bodyOf, locked, relabel, seat } from './space/bodies';
import { galaxies, placeOf, pointed } from './space/galaxies';
import { skipIntro } from './space/loop';
import { drawHint } from './space/overlay';
import { canGoUp, enter, facts, go, refreshScreen, reload, select, selectWorld, toCategory, toDrive, toMode, toSection, up, visit } from './app';
import { change, emptyBin, move, recycle, remove, restore, tell, undo, uninstall } from './actions';
import { asking, enlarge, settle, toast } from './panels/ask';
import { drawPanel, expand, listed } from './panels/panel';
import { drawChrome } from './panels/chrome';
import { isFolder, lineAt, sortBy, stepLine } from './panels/explorer';
import { forgetMap, tileAt } from './panels/treemap';
import { clearSearch, closeHits, focusSearch, openHit, searching, showResults, takeLiterally } from './panels/search';

/* The mouse and the keyboard. Every button says what it does with data-do, and this is the list of what that can be. */

const stage = $('#stage');
let moved = false;

const chosen = () => [...S.pick.values()];
/** Files from the list of copies are compared again before they go, so they are handled on their own. */
const review = () => {
  const spare = new Set((S.data?.bundles ?? []).filter(b => b.id === 'dup' || b.act === 'copies').flatMap(b => b.items.map(w => w.key))), all = chosen();
  void remove(all.filter(w => !spare.has(w.key)), all.filter(w => spare.has(w.key)));
};

const verbs: Record<string, (arg: string, el: HTMLElement) => void> = {
  section: a => toSection(a as typeof S.sec),
  mode: a => toMode(a as typeof S.view),
  drive: toDrive,
  category: a => toCategory(S.cat === +a && S.sec === 'storage' ? null : +a),
  visit: a => { if (a) visit(a); else if (S.cat !== null && !canGoUp()) toCategory(null); else visit(null); },
  back: () => S.sel ? go({ sel: null }) : toSection('overview'),
  pick: (_, el) => { const w = listed(el.dataset.key!); if (w) void selectWorld(w); },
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
  enlarge: a => enlarge(a, S.sel?.w.name ?? ''),

  review,
  all: a => { const b = S.data?.bundles.find(b => b.id === a); if (!b) return; const on = b.items.every(w => S.pick.has(w.key)); for (const w of b.items) if (on) S.pick.delete(w.key); else S.pick.set(w.key, w); picked(); },
  spare: () => {
    const l = (S.data?.bundles ?? []).flatMap(b => b.items.slice(1)).filter(w => !w.lock), on = l.every(w => S.pick.has(w.key));
    S.pick.clear();
    if (!on) for (const w of l) S.pick.set(w.key, w);
    picked();
  },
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

document.addEventListener('click', e => {
  const el = (e.target as Element).closest<HTMLElement>('[data-do],.b,[data-galaxy]');
  if (!(e.target as Element).closest('#find')) closeHits();
  if (!el) return;
  if (el.dataset.do !== undefined) { const f = verbs[el.dataset.do]; f?.(el.dataset.arg ?? '', el); return; }
  if (el.dataset.galaxy) { const g = galaxies[+el.dataset.galaxy]; pointed.at = null; toCategory(g.cat, { k: 'galaxy', pos: g.pos ?? placeOf(g) }); return; }
  const b = bodyAt(el.dataset.id);
  if (b && !moved) select(b);
});
document.addEventListener('dblclick', e => {
  const t = e.target as Element, b = t.closest<HTMLElement>('.b'), line = t.closest<HTMLElement>('.item');
  if (b) { const w = bodyAt(b.dataset.id); if (w) enter(w); }
  else if (line) { const f = isFolder(line.dataset.key!); if (f) enter(f); else { const w = lineAt(line.dataset.key!); if (w) void tell('open', w); } }
  else if (t.closest('.cell')) { const w = tileAt(t.closest<HTMLElement>('.cell')!.dataset.key ?? ''); if (w?.folder) { S.view = 'orbit'; enter(bodyOf(w)); } }
});

document.addEventListener('change', async e => {
  const t = e.target as HTMLInputElement;
  if (t.dataset.tick !== undefined) {
    const w = listed(t.dataset.tick), set = S.data?.bundles.find(b => b.act === 'copies' && b.items.some(i => i.key === t.dataset.tick));
    if (!w) return;
    if (!t.checked) S.pick.delete(w.key);
    else if (set && set.items.every(i => i === w || S.pick.has(i.key))) { t.checked = false; toast('One of them has to stay.'); return; }
    else S.pick.set(w.key, w);
    const key = t.dataset.tick;
    picked();
    document.querySelector<HTMLElement>(`[data-tick="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  } else if (t.dataset.set) {
    const k = t.dataset.set;
    await change({ [k]: t.checked });
    if (k === 'explorerUnits') { relabel(); forgetMap(); }
    if (k === 'showHidden') { forgetMap(); await reload(); }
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
  $('#tip').innerHTML = `<b>${esc(w.name)}</b><span class="m">${w.group ? say(w.bytes) : exact(w.bytes)}</span><span>${w.group ? 'Open to see them' : `${w.folder ? `Folder with ${plural(w.files, 'file')}` : 'File'}, ${b.st === 'bin' ? 'in the Recycle Bin' : untouched(w.days).toLowerCase()}`}</span>${w.in ? `<span>${escPath(w.in)}</span>` : ''}`;
}
const bodies = $('#bodies');
// only a mouse that moves points at something: a planet that drifts under a still one is left alone
bodies.addEventListener('pointermove', e => {
  if (!e.movementX && !e.movementY || live.drag) return;
  const b = bodyAt((e.target as Element).closest<HTMLElement>('.b')?.dataset.id);
  if (b && b !== S.hover) hover(b);
});
bodies.addEventListener('pointerout', () => hover(null));
bodies.addEventListener('focusin', e => { const t = e.target as HTMLElement; if (t.matches(':focus-visible')) hover(bodyAt(t.dataset.id)); });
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
  if (t.closest('#panel,#top,#ctl,#flat,#ask,#toast,#win,#empty button,#read button') || e.button === 1) return;
  const el = e.button === 0 && S.view === 'orbit' ? t.closest<HTMLElement>('.b') : null, b = el ? bodyAt(el.dataset.id) : undefined;
  live.drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, pan: e.button === 2 || e.shiftKey, onBody: !!t.closest('.b,.sys'), under: b?.st === 'ok' ? b : null, b: null, gx: 0, gy: 0, mx: 0, my: 0, no: false, near: false };
});
addEventListener('pointermove', e => {
  const d = live.drag;
  if (!d) return;
  if (!e.buttons) { cancelDrag(); return; }
  const dx = e.clientX - d.x, dy = e.clientY - d.y, r = stage.getBoundingClientRect();
  if (!moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 5) {
    moved = true;
    stage.classList.add('drag');
    if (d.under?.p) { const b = d.under; hover(null); d.gx = b.p!.x - (d.sx - r.left); d.gy = b.p!.y - (d.sy - r.top); d.no = locked(b); d.b = b; b.back = null; b.fly = null; }
  }
  d.x = e.clientX; d.y = e.clientY; d.mx = e.clientX - r.left; d.my = e.clientY - r.top;
  if (!moved || d.b || d.under) return;
  if (d.pan) { cam.ux += 2 * dx / V.H; cam.uy -= 2 * dy / V.H; }
  else { cam.uaz -= dx * .005; cam.uel = clamp(cam.uel + dy * .004, -.7, .95); }
});

/** Let go: over the hole it goes to the Recycle Bin, anywhere else it swings back. */
function letGo(drop: boolean) {
  const d = live.drag!, b = d.b!, p = b.p, home = project(seat(b));
  live.drag = null;
  stage.classList.remove('drag');
  drawHint();
  if (!p) return;
  const swing = () => { if (home) b.back = { t: 0, x: p.x - home.x, y: p.y - home.y }; };
  if (!drop || !d.near) return swing();
  if (d.no) { swing(); toast(b.w.lock === 'windows' ? `${esc(b.w.name)} belongs to Windows, so it stays.` : b.w.lock === 'program' ? `${esc(b.w.name)} is an installed program. Use Uninstall in its panel instead.` : b.w.group ? 'Open it first, and choose what goes.' : `Windows expects to find ${esc(b.w.name)}. You can delete what is inside it.`, 7000); return; }
  if (b.w.care) { swing(); void remove([b.w]); return; }
  // carry on from exactly where it was dropped
  const { P, X, Y, Z } = eye, x = (p.x - V.W / 2) * 2 / V.H - cam.sx, y = (V.H / 2 - p.y) * 2 / V.H - cam.sy, v = [0, 1, 2].map(i => Z[i] * LENS + X[i] * x + Y[i] * y), t = -P[1] / (v[1] || -1e-3), q: V3 = [P[0] + v[0] * t, 0, P[2] + v[2] * t];
  b.pos = t > 0 ? at(clamp(Math.hypot(q[0], q[2]), 3.6, 6.4), Math.atan2(q[2], q[0])) : at(4.2, 1.5708 - cam.az);
  const s = project(b.pos) ?? p;
  void recycle([b.w], [], false, { dur: 2.1, ox: p.x - s.x, oy: p.y - s.y, h0: b.heat, p0: b.pull });
}
function cancelDrag() { if (live.drag?.b) letGo(false); live.drag = null; stage.classList.remove('drag'); }
addEventListener('pointercancel', cancelDrag);
addEventListener('blur', cancelDrag);
addEventListener('pointerup', e => {
  const d = live.drag;
  if (!d) return;
  if (d.b) { letGo(true); return; }
  if (!moved && !d.onBody && S.view === 'orbit' && e.button === 0) {
    const r = stage.getBoundingClientRect(), [hx, hy, hs] = hole();
    if (S.sel) void go({ sel: null });
    else if (Math.hypot(e.clientX - r.left - hx, e.clientY - r.top - hy) < hs * 1.1 && S.sec !== 'well') toSection('well');
  }
  live.drag = null;
  stage.classList.remove('drag');
});
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('dragstart', e => e.preventDefault());
stage.addEventListener('wheel', e => {
  if ((e.target as Element).closest('#panel,#flat.ex,#ask,#hits')) return;
  e.preventDefault();
  if (live.intro) skipIntro();
  cam.uz = clamp(cam.uz * Math.exp(e.deltaY * .0011), .3, 2.4);
}, { passive: false });

/* ---------- keyboard ---------- */

const MODES = ['orbit', 'galaxy', 'explorer', 'treemap'] as const;
addEventListener('keydown', e => {
  const typing = e.target instanceof Element && e.target.matches('input[type=text]');
  if (e.ctrlKey && (e.key.toLowerCase() === 'k' || e.key.toLowerCase() === 'f')) { e.preventDefault(); if (!asking()) focusSearch(); return; }
  if (e.key === 'F5') { e.preventDefault(); void call('scan', { drive: S.drive }); return; }
  if (live.intro && !e.ctrlKey && !e.altKey) { skipIntro(); return; }
  if (e.key === 'Escape') {
    if (live.drag?.b) letGo(false);
    else if (asking()) settle(false);
    else if (typing) { if ((e.target as HTMLInputElement).value) clearSearch(); else (e.target as HTMLElement).blur(); }
    else if (searching()) closeHits();
    else if (S.sel) { (document.activeElement as HTMLElement | null)?.blur(); void go({ sel: null }); }
    else if (canGoUp()) up();
    else if (S.sec !== 'overview' || S.cat !== null || S.view !== 'orbit') { S.view = 'orbit'; toSection('overview'); }
    return;
  }
  if (asking()) { trap(e); return; }
  if (typing || e.ctrlKey || e.metaKey || e.altKey && e.key !== 'ArrowUp' && e.key !== 'ArrowLeft') return;
  if (e.key === 'Delete' && S.sel && S.detail && S.detail.guard !== 'no' && !S.detail.uninstall) void remove([S.sel.w]);
  else if (e.key === 'Backspace' || e.altKey) { e.preventDefault(); if (canGoUp()) up(); }
  else if (S.view === 'explorer' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); stepLine(e.key === 'ArrowDown' ? 1 : -1); }
  else if (S.view === 'explorer' && e.key === 'Enter' && (e.target as HTMLElement).dataset.key && S.sel?.w.key === (e.target as HTMLElement).dataset.key) { const f = isFolder(S.sel!.w.key); if (f) { e.preventDefault(); enter(f); } }
  else if ('1234'.includes(e.key) && e.key.length === 1) toMode(MODES[+e.key - 1]);
});
/** Tab stays inside a question until it is answered. */
function trap(e: KeyboardEvent) {
  if (e.key !== 'Tab') return;
  const l = [...document.querySelectorAll<HTMLElement>('#ask button')];
  if (!l.length) return;
  e.preventDefault();
  l[(l.indexOf(document.activeElement as HTMLElement) + (e.shiftKey ? -1 : 1) + l.length) % l.length].focus();
}
