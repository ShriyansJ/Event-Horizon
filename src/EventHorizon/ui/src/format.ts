import { CATS, type World } from './model';
import { S } from './state';

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: string) => s.replace(/[&<>"']/g, c => ESC[c]);
/** A path that breaks after a backslash. A name too long for a line of its own may break after a mark as well, but never inside a word. */
export const escPath = (s: string) => {
  const parts = s.split('\\');
  return parts.map((p, i) => { const e = esc(p) + (i < parts.length - 1 ? '\\' : ''); return p.length > 24 ? e.replace(/[_.,)\]]+(?=[^_.,)\]])/g, '$&<wbr>') : `<span class="nb">${e}</span>`; }).join('<wbr>');
};
/** The start and the end of a path, for where there is only one line. */
export const shorten = (path: string) => { const p = path.split('\\'); return p.length > 5 ? [p[0], '…', ...p.slice(-3)].join('\\') : path; };

const whole = new Intl.NumberFormat('en-US');
const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
export const count = (n: number) => whole.format(n);
export const plural = (n: number, one: string, many = one + 's') => `${whole.format(n)} ${n === 1 ? one : many}`;
export const date = (iso: string) => day.format(new Date(iso));
/** A day and a time, as short as it can be said. */
export function moment(iso: string): string {
  const t = new Date(iso), now = new Date(), days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 864e5), at = clock.format(t);
  return days <= 0 ? `${at} today` : days === 1 ? `${at} yesterday` : `${day.format(t).replace(` ${now.getFullYear()}`, '')}, ${at}`;
}
export const dateAgo = (days: number) => day.format(Date.now() - days * 864e5);

/** A size as a number and its unit, counted the way File Explorer does unless the person chose otherwise. */
export function size(bytes: number): [string, string] {
  const k = S.settings.explorerUnits ? 1024 : 1000, units = ['bytes', 'KB', 'MB', 'GB', 'TB'];
  let u = 0, v = bytes;
  while (u < 4 && v >= (u === 0 ? k : 999.5)) { v /= k; u++; }
  return [u === 0 ? String(v) : v >= 99.5 || u < 3 && v >= 9.95 ? v.toFixed(0) : v.toFixed(1), units[u]];
}
export const say = (bytes: number) => size(bytes).join(' ');
/** The same with the unit set smaller, for figures that stand on their own. */
export const figure = (bytes: number) => { const [n, u] = size(bytes); return `${n}<i>${u}</i>`; };
export const amount = (bytes: number, cls = '') => `<span class="m ${cls}">${figure(bytes)}</span>`;
export const exact = (bytes: number) => plural(bytes, 'byte');
export const percent = (part: number, all: number, digits = 1) => (all > 0 ? part / all * 100 : 0).toFixed(digits);

export function ago(days: number): string {
  if (days <= 0) return 'today';
  if (days < 45) return plural(days, 'day');
  if (days < 365) return plural(Math.round(days / 30.4), 'month');
  const y = (days / 365).toFixed(days < 1825 ? 1 : 0).replace('.0', '');
  return y === '1' ? '1 year' : y + ' years';
}
export const untouched = (days: number) => days <= 0 ? 'Changed today' : days === 1 ? 'Changed yesterday' : `Untouched for ${ago(days)}`;

export function since(iso: string): string {
  const m = Math.max(0, (Date.now() - Date.parse(iso)) / 6e4);
  if (m < 1.5) return 'just now';
  if (m < 60) return `${Math.round(m)} minutes ago`;
  if (m < 1440) return `${plural(Math.round(m / 60), 'hour')} ago`;
  const d = Math.round(m / 1440);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

export const parent = (path: string) => { const p = path.replace(/\\[^\\]+\\?$/, ''); return p.length === 2 ? p + '\\' : p; };
export const color = (w: World) => CATS[w.cat].color;
