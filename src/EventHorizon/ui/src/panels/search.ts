import { call } from '../bridge';
import type { Answers, World } from '../model';
import { S, letter } from '../state';
import { amount, esc, plural, say, shorten } from '../format';
import { icon, markOf } from '../icons';
import { $ } from '../space/stage';
import { reveal, toSearch } from '../app';
import { toast } from './ask';

/* Finding things. Plain words look in names; "videos over 5 GB I haven't touched in a year" is understood as well. */

const box = $<HTMLInputElement>('#q'), hits = $('#hits');
let literal: string[] = [], found: Answers | null = null, at = -1, run = 0, timer = 0;

export const closeHits = () => { hits.hidden = true; at = -1; };
export const clearSearch = () => { box.value = ''; literal = []; found = null; run++; closeHits(); };
export const focusSearch = () => { box.focus(); box.select(); };
export const searching = () => !hits.hidden;

async function look() {
  const text = box.value.trim(), my = ++run;
  if (!text) { found = null; closeHits(); return; }
  try {
    const a = await call<Answers>('search', { text, literal, most: 9 });
    if (my !== run) return;
    found = a;
    at = -1;
    draw();
  } catch (e) { toast(esc((e as Error).message)); }
}

function draw() {
  if (!found) return;
  const { chips, hits: list } = found;
  hits.hidden = false;
  hits.innerHTML = (chips.length ? `<div class="chips">${chips.map(c => `<button class="chip" data-do="literal" data-arg="${esc(c.said)}" title="Search for these words instead">${esc(c.label)}${icon('close')}</button>`).join('')}</div>` : '')
    + (list.length ? list.map((w, i) => `<button class="hit ${i === at ? 'at' : ''}" data-do="hit" data-arg="${i}" tabindex="-1">${markOf(w)}<div>${esc(w.name)}<small>${esc(shorten(w.in))}</small></div>${amount(w.bytes)}</button>`).join('')
      + `<button class="all ${at === list.length ? 'at' : ''}" data-do="results" tabindex="-1"><span>${plural(found.count, 'match', 'matches')}, ${say(found.bytes)}</span><span>Show in orbit</span></button>`
      : `<p>Nothing matches “${esc(box.value.trim())}”${S.drives.some(d => !d.scannedUtc) ? `. ${S.drives.filter(d => !d.scannedUtc).map(d => letter(d.root)).join(' and ')} has not been scanned yet` : ''}.</p>`);
}

/** Whatever is still being looked up no longer matters. */
const leave = () => { clearTimeout(timer); run++; closeHits(); };
export function openHit(i: number) {
  const w: World | undefined = found?.hits[i];
  if (!w) return;
  leave();
  clearSearch();
  box.blur();
  void reveal(w);
}
export function showResults() {
  const text = box.value.trim();
  if (!text) return;
  leave();
  box.blur();
  toSearch(text, [...literal]);
}
/** Takes a phrase the search understood back to being plain words. */
export function takeLiterally(said: string) {
  literal.push(said);
  if (hits.hidden) toSearch(S.query, [...S.literal, said]); else { void look(); box.focus(); }
}

box.addEventListener('input', () => { literal = []; clearTimeout(timer); timer = window.setTimeout(() => void look(), 110); });
$('#find').addEventListener('pointerdown', e => { if (!(e.target as Element).closest('input,#hits')) { e.preventDefault(); focusSearch(); } });
box.addEventListener('focus', () => { if (found && box.value.trim()) draw(); });
box.addEventListener('keydown', e => {
  const n = found?.hits.length ?? 0;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (n) { at = (at + (e.key === 'ArrowDown' ? 1 : -1) + n + 2) % (n + 2) ; if (at === n + 1) at = -1; draw(); hits.querySelector('.at')?.scrollIntoView({ block: 'nearest' }); } }
  else if (e.key === 'Enter') { e.preventDefault(); if (at >= 0 && at < n) openHit(at); else showResults(); }
});
