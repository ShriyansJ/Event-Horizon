import type { World } from '../model';
import { amount, count, esc, escPath, plural } from '../format';
import { markOf } from '../icons';
import { $ } from '../space/stage';

/* Questions and short messages. */

let timer = 0;
export function toast(html: string, ms = 5200) {
  if (!html) return;
  const e = $('#toast');
  e.innerHTML = html;
  e.classList.add('on');
  clearTimeout(timer);
  timer = window.setTimeout(quiet, ms);
}
export const quiet = () => $('#toast').classList.remove('on');

let answer: ((yes: boolean) => void) | null = null, from: Element | null = null;
export const asking = () => !$('#ask').hidden;

export interface Question { title: string; text: string; items?: World[]; yes: string; no?: string; bad?: boolean }
/** Asks, and waits for the answer. The safe answer has the focus. */
export function ask(q: Question): Promise<boolean> {
  settle(false);
  from = document.activeElement;
  const a = $('#ask'), items = q.items ?? [], shown = items.slice(0, 60);
  a.className = '';
  a.hidden = false;
  a.innerHTML = `<div role="alertdialog" aria-modal="true" aria-labelledby="askh"><h2 id="askh">${esc(q.title)}</h2>
    ${shown.length ? `<div class="box">${shown.map(w => `<div class="row">${markOf(w)}<div>${esc(w.name)}<small>${escPath(w.in)}${w.key.startsWith('~') ? `, ${plural(w.files, 'item')}` : ''}${w.kept === 'yes' ? '<br>On your keep list' : ''}</small></div>${amount(w.bytes)}</div>`).join('')}${items.length > shown.length ? `<div class="row"><span></span><div class="mt">and ${count(items.length - shown.length)} more</div></div>` : ''}</div>` : ''}
    <p>${esc(q.text)}</p><div class="foot"><button class="btn gh" data-do="no">${esc(q.no ?? 'Cancel')}</button><button class="btn ${q.bad ? 'bad' : ''}" data-do="yes">${esc(q.yes)}</button></div></div>`;
  a.querySelector<HTMLElement>('[data-do=no]')!.focus();
  return new Promise(yes => { answer = yes; });
}
/** A picture over the whole window. */
export function enlarge(src: string, name: string) {
  settle(false);
  from = document.activeElement;
  const a = $('#ask');
  a.className = 'full';
  a.hidden = false;
  a.innerHTML = `<img src="${esc(src)}" alt="${esc(name)}" data-do="no" tabindex="0">`;
  a.querySelector<HTMLElement>('img')!.focus();
}
export function settle(yes: boolean) {
  const a = answer;
  answer = null;
  if (asking()) { $('#ask').hidden = true; $('#ask').innerHTML = ''; if (from instanceof HTMLElement && from.isConnected) from.focus({ preventScroll: true }); }
  a?.(yes);
}
